// The airfields on the page (air/): what the city's worker planned (plan.air: fields by era, runways, taxiways, aprons,
// stands, lanes, noise by decade) drawn and flown:
//   - the ground and its furniture (field.js): paved surfaces with their markings by era, windsocks, jet bridges;
//   - the day's flights for the year (flights.js, made in the city's worker and sent with their tracks): every aircraft's
//     state at the airfields' clock from the shared posesAt, drawn instanced by type and level (draw.js);
//   - lights (lights.js), contrails and early jets' smoke (trails.js), a card for the aircraft under a click (card.js);
//   - the noise overlay (Lden by decade) and the panel's Airports section.
//   createAir(host, { look, request }) -> { group, setPlan(lite), onDay(msg), setYear(y), update(dt, { camera, tod, night
//     }), pick(ray), overlay(), api (city.air), stats }
// The clock: the time of day the page shows (tod) and real seconds since it was set, at `speed` (?airspeed=, default 1),
// so a scrubbed day jumps the flights to that hour and a still day runs on.
import * as THREE from 'three/webgpu';
import { posesAt, airYear, DAY, wrapIn } from './flights.js';
import { createAircraft, TYPE_INDEX } from './draw.js';
import { createField } from './field.js';
import { createLights } from './lights.js';
import { createTrails } from './trails.js';
import { createCard } from './card.js';
import { TYPES, AIRLINES, hashN } from './types.js';
import { NOISE_DECADES } from './flights.js';
import { floatOn } from '../ships/draw.js';
import { createContours } from './contours.js';

const AIRLINE_INDEX = Object.fromEntries(AIRLINES.map((a, i) => [a.name, i]));
const GEAR_DOWN = new Set(['stand', 'moored', 'taxi', 'pushback', 'lineup', 'roll', 'rotate', 'rollout', 'flare', 'final']);

export function createAir(host, { look, request, getCity = () => null }) {
  const q = new URLSearchParams(location.search), speed = +(q.get('airspeed') ?? 1);
  const group = new THREE.Group(); group.name = 'city-air';
  const U = look.U, world = host.world;
  let contours = null, overlayOn = false, lite = null, field = null, lights = null, craft = null, trails = null, year = 2020, day = null, dayYear = null, asked = null, key = 0;
  let todSet = null, tSet = 0, tNow = 12 * 3600, lastSig = '', lastFrameKey = '';
  const card = createCard();
  const frames = {};   // per type: marks for lights (model frame)
  const stats = { aircraft: 0, moving: 0, drawn: [0, 0, 0], tris: 0, lights: 0, trails: 0, cpu: 0, uploads: 0, still: 0 };
  const ground = (x, z) => world.heightAt(x, z);
  let poses = [];
  const P = [];

  function setPlan(l) {
    lite = l;
    for (const o of [...group.children]) group.remove(o);
    field?.dispose(); craft?.dispose(); field = lights = craft = trails = null; day = null; dayYear = null; asked = null;
    if (!lite) return;
    field = createField({ U, air: lite, ground }); group.add(field.group);
    lights = createLights({ U, air: lite, ground }); group.add(lights.mesh);
    craft = createAircraft({ U, group });
    for (const [n] of Object.entries(TYPES)) frames[n] = craft.models[n][0].marks;
    trails = createTrails({ U, climate: world.pack?.climate, wind: lite.wind.toward }); group.add(trails.mesh);
    contours = createContours({ ground }); group.add(contours.mesh);
    // obstruction lights on the towers (from the plan's buildings flagged as towers)
    setYear(year);
  }
  function setYear(y) {
    year = y; if (!lite) return;
    field?.setYear(y); lights?.setYear(y);
    const yy = Math.floor(y);
    if (dayYear !== yy && asked !== yy) { asked = yy; request(yy, ++key); }
  }
  function onDay(msg) { if (msg.key !== key) return; day = msg.day; dayYear = msg.year; asked = null; lastSig = ''; craft?.markDirty(); }
  // the airfields' clock (s of the day)
  function clock(dt, tod) {
    if (tod !== undefined && (todSet === null || Math.abs(tod - todSet) > 1e-4)) { todSet = tod; tSet = tod * 3600; tNow = tSet; }
    else tNow += dt * speed;
    return ((tNow % DAY) + DAY) % DAY;
  }
  function update(dt, { camera, tod, night }) {
    const t0 = performance.now();
    if (!lite || !craft) return;
    const t = clock(dt, tod);
    if (!day || dayYear !== Math.floor(year)) { craft.begin(); craft.end(); lights?.aircraft([], false); return; }
    posesAt(day, t, P);
    const cam = camera.position, PM = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), fr = new THREE.Frustum().setFromProjectionMatrix(PM), sph = new THREE.Sphere();
    craft.begin();
    poses = [];
    let moving = 0, sig = '';
    for (const p of P) {
      const T = TYPES[p.type], dx = p.x - cam.x, dz = p.z - cam.z, dist = Math.hypot(dx, p.y - cam.y, dz);
      if (dist > 60000) continue;
      const lod = dist < Math.max(500, T.span * 14) ? 0 : dist < 4000 + T.span * 40 ? 1 : 2;
      const g0 = p.parked ? p.y : ground(p.x, p.z), agl = p.y - g0;
      if (!p.parked) moving++;
      // gear down on the ground and below 450 m on the way in; up 40 m after lift-off
      const climbing = p.phase === 'climb' || p.phase === 'turn';
      const gear = GEAR_DOWN.has(p.phase) || p.parked || (p.phase === 'approach' && agl < 600) ? 1 : climbing && agl < 40 ? 1 : 0;
      const spin = p.parked ? 0 : 1, liv = (AIRLINE_INDEX[p.r?.airline ?? p.m?.airline] ?? 0) + (hashN(p.r?.id ?? p.m?.id ?? 'x', 9) * 0.99);
      const tt = p.m ? wrapIn(t, p.m.t0, p.m.track.duration) : 0;
      // on the water (a flying boat moored, taxiing or on its run): riding the sea's own waves, sitting into them
      if ((p.m?.water || p.r?.water) && (p.parked || p.y < 1.5)) { const fp = floatOn(host.sea, world, { L: T.length * 0.8, B: 3.2 }, p.x, p.z, p.heading - Math.PI / 2, cam.x, cam.z, dist); p.y = fp.y - 0.35 + Math.max(0, p.y); p.pitch += Math.max(-0.05, Math.min(0.05, fp.pitch)); p.roll += Math.max(-0.06, Math.min(0.06, fp.roll)); }
      const pose = { ...p, dist, lod, agl, ground: g0, frame: frames[p.type], tt: tt ?? 0, cruise: p.m?.kind === 'over', phase0: hashN(p.r?.id ?? p.m?.id ?? 'x', 3) };
      poses.push(pose);
      sph.center.set(p.x, p.y + T.span * 0.15, p.z); sph.radius = T.span * 0.7 + 5;
      if (!fr.intersectsSphere(sph)) continue;
      craft.add(p.type, lod, p.x, p.y, p.z, p.heading, p.pitch, p.roll, liv, gear, spin, night > 0.3 ? 1 : 0);
      if (!p.parked) sig += `${p.x.toFixed(1)},${p.z.toFixed(1)};`;
      else sig += `${p.r?.id}|`;
    }
    sig += `${lod0(cam)}|${night > 0.3}`;
    const still = sig === lastSig; lastSig = sig; stats.still = still ? 1 : 0;
    craft.end(still);
    stats.uploads = craft.stats.uploads; craft.stats.uploads = 0;
    stats.uploads += lights.aircraft(poses, still) ?? 0;
    stats.lights = lights.count;
    // jet bridges out to the doors of the aircraft at pier stands
    const doors = new Map();
    for (const p of poses) {
      if (!p.parked || !p.r || p.r.stand === undefined) continue;
      const st = lite.stands.filter(s => s.field === p.r.field && s.from <= year && s.to > year)[p.r.stand]; if (!st || st.kind !== 'bridge') continue;
      const F = TYPES[p.type].frame.fuselage, f = [Math.sin(p.heading), -Math.cos(p.heading)], rgt = [-f[1], f[0]], dxm = F.x0 - F.length * 0.13, side = -(F.width / 2 + 0.3);
      doors.set(lite.stands.indexOf(st), [p.x + f[0] * dxm + rgt[0] * side, p.y + F.y + F.height * 0.05, p.z + f[1] * dxm + rgt[1] * side]);
    }
    if (field.setBridges(year, doors)) stats.uploads += doors.size * 48;
    // trails: today's upper air moist or dry (by the year: about two days in five)
    stats.uploads += trails.update(poses.filter(p => p.m && (p.cruise || p.phase === 'roll' || p.phase === 'rotate' || p.phase === 'climb' || p.phase === 'turn')).sort((a, b) => a.dist - b.dist), t, camera, hashN(`humid${Math.floor(year)}`, 1) < 0.42) ?? 0;
    stats.trails = trails.count;
    card.update(camera, poses);
    groundTransport(dt);
    // the noise contours while the noise overlay is up (the shell's terrain says whether any overlay shows)
    contours?.set(api.noise(year), overlayOn && (window.__terrain?.U?.overlayMix?.value ?? 1) > 0.5);
    Object.assign(stats, { aircraft: poses.length, moving, drawn: craft.stats.drawn, tris: craft.stats.tris, cpu: +(performance.now() - t0).toFixed(2), t });
  }
  // ground transport by transport's vehicles (transport.spawn): airport buses from the station to the terminal and back, taxis
  // in from the town, and lorries between the cargo sheds and the logistics parks (and out to the port); a few at a time,
  // on the city's own clock, while the airport works
  const ground_ = { next: { bus: 0, taxi: 0, lorry: 0 }, live: [] };
  function groundTransport(dt) {
    const city = getCity(), T = city?.transport; if (!T?.spawn || !lite) return;
    const y = Math.floor(year), port = lite.fields.find(f => f.kind === 'land' && f.to >= 1e9 && f.from <= y); if (!port || !port.road?.length) return;
    const now = T.now?.() ?? 0, kerb = port.road[0], plan = city.plan, station = plan?.station ?? plan?.site?.centre, C = plan?.site?.centre;
    ground_.live = ground_.live.filter(id => { const v = T.vehicle?.(id); return v && v.state !== 'arrived' && v.state !== 'cancelled'; });
    if (ground_.live.length > 24) return;
    const go = spec => { const id = T.spawn(spec); if (id >= 0) ground_.live.push(id); };
    if (now >= ground_.next.bus && y >= 1954) { const out = (Math.floor(now / 600) % 2) === 0; go({ kind: 'bus', from: out ? station : kerb, to: out ? kerb : station, tag: 'air:bus', paint: [0.86, 0.86, 0.84] }); ground_.next.bus = now + 600; }
    if (now >= ground_.next.taxi && y >= 1935) { const a = Math.random() * Math.PI * 2, r = 400 + Math.random() * 1500, from = [C[0] + Math.cos(a) * r, C[1] + Math.sin(a) * r]; go({ kind: 'car', from, to: kerb, tag: 'air:taxi', paint: y < 1980 ? [0.08, 0.08, 0.08] : [0.85, 0.65, 0.08] }); ground_.next.taxi = now + 120; }
    const cargo = (port.buildings ?? []).map(i => plan?.buildings?.[i]).filter(b => b?.lot && b.born <= y && (b.died ?? 1e9) > y && b.type === 'bigbox');
    if (now >= ground_.next.lorry && cargo.length >= 2 && y >= 1975) {
      const a = cargo[Math.floor(Math.random() * cargo.length)], b = cargo[Math.floor(Math.random() * cargo.length)], c0 = a.lot[0], c1 = b === a ? (plan.harbour ?? C) : b.lot[0];
      go({ kind: 'lorry', from: c0, to: c1, tag: 'air:cargo', cargo: { good: 'air cargo', tonnes: 18 } }); ground_.next.lorry = now + 300;
    }
  }
  const lod0 = cam => `${Math.round(cam.x / 50)},${Math.round(cam.y / 50)},${Math.round(cam.z / 50)}`;
  // the aircraft under a click: the nearest whose bounding sphere the ray passes through
  function pick(ray) {
    let best = null, bt = Infinity;
    for (const p of poses) { const T = TYPES[p.type], c = new THREE.Vector3(p.x, p.y + T.span * 0.1, p.z), r = Math.max(6, T.span * 0.45); const d = ray.distanceSqToPoint(c); if (d > r * r) continue; const tt = ray.origin.distanceTo(c); if (tt < bt) { bt = tt; best = p; } }
    if (best) card.show(best, ctx); else card.hide();
    return !!best;
  }
  const ctx = {
    fieldName: id => lite?.fields.find(f => f.id === id)?.name ?? '',
    runwayName: id => day?.inUse?.[id]?.name ?? '',
    standName: r => { if (!r || r.stand === undefined) return ''; const st = lite.stands.filter(s => s.field === r.field && s.from <= year && s.to > year)[r.stand]; return st?.name ?? `${r.stand + 1}`; },
  };
  // the noise overlay: the decade's Lden (dB), as 0..1 from 45 to 80 dB for the terrain's colour ramp
  function overlay(name = 'noise') {
    overlayOn = name === 'noise';
    if (!overlayOn || !lite?.noise?.length) return null;
    const dec = Math.min(NOISE_DECADES[NOISE_DECADES.length - 1], Math.max(NOISE_DECADES[0], Math.floor(year / 10) * 10)), G = lite.noise.find(g => g.decade === dec);
    if (!G) return null;
    const data = new Float32Array(G.data.length); for (let i = 0; i < data.length; i++) { const v = G.data[i]; data[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, (v - 45) / 35)) : 0; }
    return { nx: G.nx, nz: G.nz, dx: G.dx, origin: G.origin, data };
  }
  // what the city exposes
  const api = {
    get plan() { return lite; },
    fields: (y = year) => (lite ? airYear(lite, Math.floor(y)).map(A => ({ id: A.field.id, name: A.field.name, kind: A.field.kind, phase: A.phase, runway: A.main?.name ?? A.lane?.name, inUse: day?.inUse?.[A.field.id]?.name ?? null })) : []),
    get day() { return day; },
    poses: () => poses,
    noise: (y = year) => lite?.noise?.find(g => g.decade === Math.min(2020, Math.max(1930, Math.floor(y / 10) * 10))) ?? null,
    get t() { return tNow; }, set t(v) { tNow = v; },
    get speed() { return speed; },
    stats,
    // for the tools and the panel: the next arrival's movement after time t (s of the day), and where to watch it from
    nextArrival(t = tNow % DAY, kind = 'arr') { if (!day) return null; let best = null, bt = Infinity; for (const m of day.movements) { if (m.kind !== kind) continue; const tt = ((m.t0 - t) % DAY + DAY) % DAY; if (tt < bt) { bt = tt; best = m; } } return best && { m: best, in: bt }; },
  };
  return { group, setPlan, onDay, setYear, update, pick, overlay, api, stats, card, dispose() { card.dispose(); field?.dispose(); craft?.dispose(); group.clear(); } };
}
