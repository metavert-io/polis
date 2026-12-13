// Deep time: millions of years of uplift, rivers, ice and sea on the GPU (Daedala's streampower solver), with the climate
// worked out again every so often from the land as it is (rain falls on the windward side and the rivers there cut harder).
//
// The story, as a share f of the steps:
//   0.00-0.06  the plates start to push (uplift ramps on)
//   ... until fEnd (later for a young world, earlier for an old one) the land rises and the rivers cut back into it;
//              then the uplift dies away and the land wears down
//   0.58-0.86  an ice age, if glaciation is on: the snowline comes down, glaciers fill the high valleys; the sea falls
//              (water locked up in ice) and the rivers cut down to it
//   0.84-0.92  the ice melts and the sea rises past today's level by the sea-level setting: the valleys drown (rias,
//              fjords where the glaciers cut below the sea)
//   0.92-1.00  today: rivers build deltas and fill their floodplains
// createDeepTime(renderer, world (seedWorld), { steps }) -> { sp, step(n), phase(), progress, years, tick(), done, finish() }
import { createStreamPower } from 'daedala/solvers/streampower';
import { seaTempAt } from 'daedala/solvers/climate';
import { erodibility } from './seed.js';
import { climateFields } from './climatefields.js';
export { CLIMATE_RES } from './climatefields.js';

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function schedule(s) {
  const fEnd = Math.min(0.97, 0.9 - 0.55 * s.age), glacial = s.ice > 0.03;
  const seaLow = -80 * s.ice, seaFinal = (s.sea - 0.5) * 120;
  return {
    fEnd, glacial, seaLow, seaFinal,
    uplift: f => smooth(0, 0.06, f) * (1 - smooth(fEnd, fEnd + 0.12, f)) * 1 + (s.age < 0.3 ? 0.25 * smooth(fEnd, fEnd + 0.12, f) : 0),
    ice: f => (glacial ? smooth(0.58, 0.64, f) * (1 - smooth(0.82, 0.88, f)) : 0),
    sea: f => (glacial ? seaLow * smooth(0.58, 0.66, f) * (1 - smooth(0.84, 0.92, f)) : 0) + seaFinal * smooth(0.84, 0.92, f),
    label(f) {
      if (f < 0.06) return 'The plates begin to push';
      if (f < Math.min(fEnd, 0.58)) return 'The land rises; rivers cut their valleys';
      if (glacial && f >= 0.58 && f < 0.84) return 'An ice age: snow and ice come down the mountains, the sea falls';
      if (glacial && f >= 0.84 && f < 0.92) return 'The ice goes back; the sea rises into the valleys';
      if (f < 0.92) return f < fEnd + 0.1 ? 'The mountains stop rising and wear down' : 'Rivers wear the land down';
      return 'Today: deltas and floodplains build';
    },
  };
}

// the open sea's edge: edge cells already deep at the start let sediment out of the region (nothing else leaves)
function deepEdges(world) {
  const { nx, nz } = world.grid, o = new Uint8Array(nx * nz);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) if ((i === 0 || k === 0 || i === nx - 1 || k === nz - 1) && world.height[k * nx + i] < -40) o[k * nx + i] = 1;
  return o;
}
export const STEPS = 3600;
// the climate is worked out again at step CLIMATE_FIRST and every CLIMATE_EVERY steps after, exactly there (deep time waits
// for it), and the solver's phase is set every 8 steps from step 0: so any way of stepping it (a page a few steps a frame,
// a bake 40 at a time) makes the same world
export const CLIMATE_FIRST = 40, CLIMATE_EVERY = 120;
// climate: optional { init(world) -> Promise<er>, update(h, sea) -> Promise<{ rel, er }> } (the page's worker); without it
// the climate is worked out in line (a bake)
export function createDeepTime(renderer, world, { steps = STEPS, climate = null } = {}) {
  const { grid: { nx, nz, dx }, settings: s } = world, N = nx * nz, area = dx * dx;
  const years = 4.5e6 + 1.1e7 * s.age, dt = years / steps;
  const sch = schedule(s);
  // (with a worker the first erodibility comes from it: deep time waits for it before its first step)
  const er = climate ? new Float32Array(N).fill(1) : erodibility(world, world.height, new Float32Array(N));
  let ready = !climate;
  const rain = new Float32Array(N).fill(1);
  const inflow = world.entry ? world.catchment / area : 0;
  if (world.entry) rain[world.entry.cell] += inflow;
  const T0 = seaTempAt(world.latitude), ela0 = (T0 + 4) / 6.5 * 1000 + 200, elaIce = Math.max(150, ela0 - 1900 * s.ice);
  const sp = createStreamPower(renderer, {
    // no outlets but the sea: the region is a window on a larger land, but its rivers are made to reach its own coast
    nx, nz, dx, height: world.height, uplift: world.uplift, erodibility: er, rain, sea: 0, outlet: deepEdges(world),
    fillIters: 2, accIters: 2, iceIters: 2,
    K: 3.5e-5, m: 0.45, G: 1, kd: 0.02, kdSea: 0.6, talus: 38, Acrit: 8e3,
    lateral: { Amin: 1.5e7, width: 0.009, max: 1300, rate: 2e-4, rise: 0.003 }, waveBase: 4, seaShare: 0.06,
    ice: { beta: 0.005, maxAcc: 1.5, maxAbl: 8, Kg: 8e-5, cH: 3.2, cW: 0.32, lambda: 0.05 },
  });
  sp.U.dt.value = dt;
  // the river from beyond brings its catchment's sediment too (denudation of 0.08 mm a year over it)
  // (only after the ice, as the sea comes back up: it builds a bayhead delta into the drowned valley, the Holocene's fill;
  // scaled so it fills a few kilometres of it in the compressed time the run gives the present)
  const sedSrc = new Float32Array(N); if (world.entry) sedSrc[world.entry.cell] = world.catchment * 1.2e-6;
  let sedOn = false;
  let k = 0, lastClimate = -1e9, climateBusy = false, rainField = null;
  const wind = s.wind * Math.PI / 180;
  function setPhase() {
    const f = k / steps;
    sp.U.upliftScale.value = sch.uplift(f);
    const ice = sch.ice(f);
    sp.U.iceOn.value = ice > 0.02 ? 1 : 0;
    sp.U.ela.value = elaIce + (1 - ice) * 2500;
    sp.U.sea.value = sch.sea(f);
    sp.U.G.value = f > 0.9 ? 1.4 : 1;
    if (!sedOn && f > 0.86 && world.entry) { sp.setSedimentSource(sedSrc); sedOn = true; }
  }
  async function updateClimate() {
    const h = new Float32Array(await renderer.getArrayBufferAsync(sp.buffers.height.value)).slice(0, N), sea = sp.U.sea.value;
    const c = climate ? await climate.update(h, sea) : climateFields(world, h, sea);
    rainField = c;
    sp.setRain(c.rel);
    sp.setErodibility(c.er);
  }
  if (climate) climate.init(world).then(e => { sp.setErodibility(e); ready = true; });
  return {
    sp, steps, years, dt, schedule: sch, ela: () => sp.U.ela.value, iceOn: () => sp.U.iceOn.value,
    get k() { return k; }, get ready() { return ready; }, get progress() { return k / steps; }, get done() { return k >= steps; },
    get modelYears() { return k * dt; }, get label() { return sch.label(k / steps); }, get seaNow() { return sp.U.sea.value; },
    get climate() { return rainField; },
    // run up to n steps (in chunks of 8 from step 0, each with the phase current), never past a climate that is due
    // (STEPS, CLIMATE_FIRST and CLIMATE_EVERY are multiples of 8)
    step(n) {
      n = Math.min(n, steps - k);
      // (always whole chunks of 8: the solver's own passes per call, lake filling and the like, then run the same way
      // however the page paces it; a remainder waits for the next call)
      while (n >= 8 && ready && !this.climateDue) { setPhase(); sp.step(8); k += 8; n -= 8; }
    },
    // a climate is due at step CLIMATE_FIRST and every CLIMATE_EVERY after (until tick() has done it)
    get climateDue() { return k >= CLIMATE_FIRST && k < steps && (k - CLIMATE_FIRST) % CLIMATE_EVERY === 0 && lastClimate !== k; },
    // the climate when due (await it: it reads the GPU back)
    async tick(force = false) {
      if (climateBusy || k === 0 || (!force && !this.climateDue)) return false;
      climateBusy = true; lastClimate = k;
      try { await updateClimate(); } finally { climateBusy = false; }
      return true;
    },
    // the end state, read back: heights shifted so today's sea is at 0
    async finish() {
      const r = await sp.readback(), shift = sch.seaFinal;
      for (let i = 0; i < N; i++) { r.height[i] -= shift; r.filled[i] -= shift; }
      return { ...r, seaShift: shift, years: k * dt, climate: rainField };
    },
  };
}
