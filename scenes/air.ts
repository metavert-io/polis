// The airfields' checks on the default world (npm test): the city planned with its airfields (web/src/city/air), the
// ground drawn as the page draws it (the world's ground with the city's edit layers for the year), then:
//   - every runway lies within its code's grade limits on the drawn ground (the effective grade, and every 30 m part);
//   - the approach and take-off climb surfaces of every runway are clear of the drawn terrain and of every building
//     standing, in every year the runway works (buildings' real tops from Daedala's typologies);
//   - through a day of flights in each era (sampled every second), aircraft never go into the ground, into a building or
//     into each other (their footprints on the ground, a wingspan's sphere in the air), and never more than one aircraft is
//     on a runway (inside its edges, below 60 m) at once;
//   - the arrivals fly a 3 degree glide slope and touch down in the touchdown zone; the departures climb away;
//   - the schedule is deterministic: the same day from the same plan twice, and after the plan's trip to the page (a
//     structured clone, as the worker sends it);
//   - no housing is built inside the loud contour (Lden 65 dB) once the airport works;
//   - a field that closes is reused (the first hangar a museum, a park, housing over the rest);
//   - every era has its airfield and its aircraft (the grass field and biplanes, flying boats, the aerodrome's
//     airliners, propliners, jets, the modern terminal).
// Needs web/public/data/world-default.{json,bin}; without it the checks are reported as known (not built).
import { graph } from 'daedala';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildBuildings, surfaceLimit, surfaceClearance, gradesOf, runwayLength, RUNWAY_CODES, codeOf, centroid, pointInPolygon, sampleTrack, TRACK_STRIDE } from 'daedala/city';
import { readPack } from '../web/src/world/packio.js';
import { createWorld } from '../web/src/world/access.js';
import { planCity } from '../web/src/city/plan.js';
import { createEdits, makeGround } from '../web/src/city/edits.js';
import { daySchedule, posesAt, footprint, quadsOverlap, onGround, DAY } from '../web/src/city/air/flights.js';
import { sampleGrid, AIR } from '../web/src/city/air/plan.js';
import { TYPES } from '../web/src/city/air/types.js';

const base = fileURLToPath(new URL('../web/public/data/world-default', import.meta.url));
let stats: Record<string, any> | null = null;
if (existsSync(base + '.json') && existsSync(base + '.bin')) {
  const j = JSON.parse(readFileSync(base + '.json', 'utf8')), b = readFileSync(base + '.bin');
  const pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const plan: any = await ((globalThis as any).__polisPlan ??= planCity(pack, { seed: 11 }));
  const world: any = createWorld(); world.setPack(pack);
  const air = plan.air, g = pack.grid, X1 = g.origin[0] + g.nx * g.dx, Z1 = g.origin[1] + g.nz * g.dx;
  const inRegion = (x: number, z: number) => x > g.origin[0] + 250 && z > g.origin[1] + 250 && x < X1 - 250 && z < Z1 - 250;
  const edits = createEdits(plan, { baseHeight: world.baseHeightAt });
  const groundAt = (y: number) => makeGround(world, () => edits.at(y));
  const t0 = performance.now();

  // ---- grades on the drawn ground
  let badGrade = 0, worstEff = 0, worstLocal = 0;
  for (const r of air.runways) {
    const y = Math.min(2020, Math.max(r.from, Math.min(r.to - 1, r.from + 1))), G = groundAt(y), L = runwayLength(r), u = [(r.b[0] - r.a[0]) / L, (r.b[1] - r.a[1]) / L], h: number[] = [];
    for (let s = 0; s <= L + 1e-6; s += 30) h.push(G(r.a[0] + u[0] * s, r.a[1] + u[1] * s));
    const gr = gradesOf(h, 30), lim = RUNWAY_CODES[r.code];
    worstEff = Math.max(worstEff, gr.effective / lim.effective); worstLocal = Math.max(worstLocal, gr.local / lim.local);
    if (gr.effective > lim.effective + 1e-4 || gr.local > lim.local + 1e-4) { badGrade++; console.log('air: grade', r.name, r.from, gr); }
  }

  // ---- surfaces: terrain (drawn) and the buildings standing, every year each runway works
  const fpCache = new Map<number, any[]>();
  const fpOf = (i: number) => { if (!fpCache.has(i)) fpCache.set(i, buildBuildings([{ ...plan.buildings[i], id: i }], { ground: world.baseHeightAt }).footprints); return fpCache.get(i)!; };
  let terrainHits = 0, buildingHits = 0, yearsChecked = 0; const hitList: string[] = [];
  for (const r of air.runways) {
    const y0 = Math.max(1912, r.from), y1 = Math.min(2020, r.to - 1);
    // terrain: at the opening and at the end (the ground changes only with the edit layers)
    for (const y of [y0, y1]) { const c = surfaceClearance(r, { ground: groundAt(y), inside: inRegion, tolerance: 0.1 }); if (!c.clear) { terrainHits++; hitList.push(`${r.name}@${y} terrain ${c.worst.by.toFixed(1)}`); } }
    // the buildings under its surfaces (any of their corners), their real tops
    const under: number[] = [];
    plan.buildings.forEach((bb: any, i: number) => { if (!bb.lot || (bb.died ?? 1e9) <= bb.born || bb.born >= r.to || (bb.died ?? 1e9) <= r.from) return; const c = centroid(bb.lot); if (Math.abs(c[0] - (r.a[0] + r.b[0]) / 2) > 16500 || Math.abs(c[1] - (r.a[1] + r.b[1]) / 2) > 16500) return; if ([c, ...bb.lot].some((p: number[]) => surfaceLimit(r, p[0], p[1]) < Infinity)) under.push(i); });
    for (let y = y0; y <= y1; y++) {
      yearsChecked++;
      for (const i of under) {
        const bb = plan.buildings[i]; if (bb.born > y || (bb.died ?? 1e9) <= y) continue;
        for (const f of fpOf(i)) { const top = f.base + f.height, lim = Math.min(...[...f.poly, centroid(f.poly)].map((p: number[]) => surfaceLimit(r, p[0], p[1]))); if (top > lim + 0.01) { buildingHits++; if (hitList.length < 8) hitList.push(`${r.name}@${y} ${bb.type} ${i} by ${(top - lim).toFixed(1)}`); break; } }
      }
    }
  }
  if (hitList.length) console.log('air: surfaces', hitList.join('; '));

  // ---- a day in each era
  const ERA_YEARS = [1915, 1928, 1936, 1949, 1962, 1977, 1992, 2008, 2020];
  let groundHits = 0, bldHits = 0, pairHits = 0, doubleRunway = 0, samples = 0, maxOnRunway = 0, glideBad = 0, tdzBad = 0, climbBad = 0, arrivals = 0;
  const kinds: Record<number, Set<string>> = {}; const sig: string[] = [];
  const nearB = new Map<string, number[]>();
  plan.buildings.forEach((bb: any, i: number) => { if (!bb.lot || (bb.died ?? 1e9) <= bb.born) return; const c = centroid(bb.lot); const k = `${Math.floor(c[0] / 200)},${Math.floor(c[1] / 200)}`; if (!nearB.has(k)) nearB.set(k, []); nearB.get(k)!.push(i); });
  for (const y of ERA_YEARS) {
    const G = groundAt(y), day: any = daySchedule(air, y, { ground: G });
    if (day.stats.unresolved) console.log('air: unresolved', y, JSON.stringify(day.stats));
    kinds[y] = new Set(day.rotations.map((r: any) => r.type));
    sig.push(`${y}:${day.movements.length}:${day.movements.reduce((s: number, m: any) => s + Math.round(m.t0), 0)}`);
    const runways = air.runways.filter((r: any) => r.from <= y && r.to > y && r.surface !== 'grass');
    const P: any[] = [];
    for (let t = 0; t < DAY; t += 1) {
      posesAt(day, t, P);
      const moving = P.filter(p => !p.parked && p.m?.kind !== 'over');
      if (!moving.length) continue;
      samples++;
      for (const p of moving) {
        const T = TYPES[p.type], gy = p.m?.water ? 0 : G(p.x, p.z), f = [Math.sin(p.heading), -Math.cos(p.heading)], r = [-f[1], f[0]];
        // the wheels and the wingtips (their height on the model, banked) above the ground
        const W0 = T.frame.wings[0], tipH = W0.y + T.span / 2 * Math.tan((W0.dihedral ?? 0) * Math.PI / 180), tipDy = Math.sin(Math.abs(p.roll)) * T.span / 2 - tipH * Math.cos(p.roll);
        if (p.y < gy - 0.5) { groundHits++; if (groundHits < 6) console.log('air: ground', y, t, p.type, p.phase, p.m?.kind, p.m?.field, (p.y - gy).toFixed(1)); }
        else if (p.y - tipDy < Math.max(G(p.x + r[0] * T.span / 2, p.z + r[1] * T.span / 2), G(p.x - r[0] * T.span / 2, p.z - r[1] * T.span / 2)) - 0.5) { groundHits++; if (groundHits < 6) { const F = air.fields.find((q: any) => q.id === p.m?.field)?.frame; const sd = F ? [Math.round((p.x - F.c[0]) * F.u[0] + (p.z - F.c[1]) * F.u[1]), Math.round((p.x - F.c[0]) * F.n[0] + (p.z - F.c[1]) * F.n[1])] : null; console.log('air: tip', y, t, p.type, p.phase, p.m?.kind, sd, 'tips', (G(p.x + r[0] * T.span / 2, p.z + r[1] * T.span / 2) - p.y).toFixed(1), (G(p.x - r[0] * T.span / 2, p.z - r[1] * T.span / 2) - p.y).toFixed(1), 'tipH', tipH.toFixed(1)); } }
        // buildings: only low enough to meet one
        if (p.y - gy < 120) {
          const quad = footprint(p.type, p.x, p.z, p.heading, 0);
          for (const k of [`${Math.floor(p.x / 200)},${Math.floor(p.z / 200)}`, `${Math.floor(p.x / 200) + 1},${Math.floor(p.z / 200)}`, `${Math.floor(p.x / 200) - 1},${Math.floor(p.z / 200)}`, `${Math.floor(p.x / 200)},${Math.floor(p.z / 200) + 1}`, `${Math.floor(p.x / 200)},${Math.floor(p.z / 200) - 1}`]) for (const i of nearB.get(k) ?? []) {
            const bb = plan.buildings[i]; if (bb.born > y || (bb.died ?? 1e9) <= y) continue;
            for (const fp of fpOf(i)) { if (p.y > fp.base + fp.height) continue; if (fp.poly.some((q: number[]) => pointInPolygon(q[0], q[1], quad)) || quad.some((q: number[]) => pointInPolygon(q[0], q[1], fp.poly))) { bldHits++; if (bldHits < 4) { const F = air.fields.find((f: any) => f.frame && f.from <= y && f.to > y)?.frame, sd = (x: number, z: number) => F ? [Math.round((x - F.c[0]) * F.u[0] + (z - F.c[1]) * F.u[1]), Math.round((x - F.c[0]) * F.n[0] + (z - F.c[1]) * F.n[1])] : null; console.log('air: building', y, t, p.type, p.phase, p.m?.id, sd(p.x, p.z), bb.type, bb.name, i, sd(...centroid(bb.lot))); } } }
          }
        }
      }
      // each other: footprints on the ground; in the air a sphere of each one's span
      for (let a = 0; a < moving.length; a++) for (const q of P) {
        const p = moving[a]; if (p === q || (!q.parked && moving.indexOf(q) < a) || q.m?.kind === 'over') continue;
        if (p.m?.kind === 'display' && q.m?.kind === 'display') {
          if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < (TYPES[p.type].span + TYPES[q.type].span) / 2) pairHits++;
          continue;
        }
        const d = Math.hypot(p.x - q.x, p.z - q.z); if (d > 200) continue;
        if (onGround(p) && onGround(q) && Math.abs(p.y - q.y) < 15) { if (quadsOverlap(footprint(p.type, p.x, p.z, p.heading), footprint(q.type, q.x, q.z, q.heading))) { pairHits++; if (pairHits < 4) console.log('air: pair', y, t, p.type, p.phase, q.type, q.phase); } }
        else if (Math.hypot(d, p.y - q.y) < (TYPES[p.type].span + TYPES[q.type].span) / 2) { pairHits++; if (pairHits < 6) console.log('air: pair (air)', y, t, p.type, p.phase, p.m?.id, q.type, q.phase, q.m?.id ?? 'parked', d.toFixed(0), (p.y - q.y).toFixed(0)); }
      }
      // one on each runway at a time
      for (const rw of runways) {
        const L = runwayLength(rw), u = [(rw.b[0] - rw.a[0]) / L, (rw.b[1] - rw.a[1]) / L]; let n = 0;
        for (const p of moving) { const s = (p.x - rw.a[0]) * u[0] + (p.z - rw.a[1]) * u[1], d = Math.abs(-(p.x - rw.a[0]) * u[1] + (p.z - rw.a[1]) * u[0]); if (s >= 0 && s <= L && d <= rw.width / 2 + 3 && p.y - G(p.x, p.z) < 60) n++; }
        maxOnRunway = Math.max(maxOnRunway, n); if (n > 1) doubleRunway++;
      }
    }
    // the approach and the climb
    for (const m of day.movements) {
      const T = m.track, D = T.data, S = TRACK_STRIDE;
      if (m.kind === 'arr') {
        arrivals++;
        for (let i = 1; i < T.n; i++) { if (D[i * S + 7] !== 10 || D[(i - 1) * S + 7] !== 10) continue; const ang = Math.atan2(D[(i - 1) * S + 1] - D[i * S + 1], Math.hypot(D[i * S] - D[(i - 1) * S], D[i * S + 2] - D[(i - 1) * S + 2])) * 180 / Math.PI; if (Math.abs(ang - (TYPES[m.type].perf.glide ?? 3)) > 0.1) { glideBad++; break; } }
        const L = m.water ? 1500 : runwayLength(air.runways.find((r: any) => r.id === m.runway));
        if (!(T.touchdownS > 60 && T.touchdownS < Math.min(900, L * 0.45))) { tdzBad++; if (tdzBad < 4) console.log('air: touchdown', y, m.type, T.touchdownS.toFixed(0), L); }
      }
      if (m.kind === 'dep' && T.events.liftoff !== undefined) { const a = sampleTrack(T, T.events.liftoff + 30, {}), b0 = sampleTrack(T, T.events.liftoff, {}); if (!(a.y > b0.y + 30)) climbBad++; }
    }
  }
  // ---- determinism: the same day twice, and from the plan as the page gets it
  const again = ERA_YEARS.map(y => { const d: any = daySchedule(air, y, { ground: groundAt(y) }); return `${y}:${d.movements.length}:${d.movements.reduce((s: number, m: any) => s + Math.round(m.t0), 0)}`; });
  const cloned = structuredClone(air);
  const fromPage = ERA_YEARS.map(y => { const d: any = daySchedule(cloned, y, { ground: groundAt(y) }); return `${y}:${d.movements.length}:${d.movements.reduce((s: number, m: any) => s + Math.round(m.t0), 0)}`; });
  const sameTwice = again.join('|') === sig.join('|') ? 1 : 0, samePage = fromPage.join('|') === sig.join('|') ? 1 : 0;

  // ---- no housing in the loud contour after the airport opens
  const port = air.fields.find((f: any) => f.kind === 'land' && f.to >= 1e9);
  let loudHomes = 0, homesChecked = 0;
  for (const bb of plan.buildings) {
    if (bb.use !== 'home' || !bb.lot || (bb.died ?? 1e9) <= bb.born || !port || bb.born < port.from) continue;
    const dec = Math.min(2020, Math.floor(bb.born / 10) * 10), Gd = air.noise.find((q: any) => q.decade === dec); if (!Gd) continue;
    const c = centroid(bb.lot); homesChecked++;
    if (sampleGrid(Gd, c[0], c[1]) >= AIR.LOUD) loudHomes++;
  }
  // ---- reuse
  const closed = air.fields.filter((f: any) => f.to < 2020);
  let reuseMissing = 0, museum = 0, park = 0, housing = 0;
  for (const f of closed) {
    const R = air.reuse.find((r: any) => r.field === f.id); if (!R) { reuseMissing++; continue; }
    if (f.kind === 'land') {
      if (plan.buildings.some((bb: any) => bb.reuse === 'museum' && bb.born >= f.to)) museum++;
      if (R.park) park++;
      housing += plan.buildings.filter((bb: any) => bb.afterField === f.id && bb.use === 'home' && (bb.died ?? 1e9) > bb.born).length;
    }
  }
  // ---- every era
  const has = (y: number, t: string) => (kinds[y]?.has(t) ? 1 : 0);
  const fieldAt = (y: number) => air.fields.filter((f: any) => f.from <= y && f.to > y).map((f: any) => f.phases.find((p: any) => p.from <= y && p.to > y)?.id).join(',');
  stats = {
    runways: air.runways.length, badGrade, worstEff: +worstEff.toFixed(3), worstLocal: +worstLocal.toFixed(3),
    terrainHits, buildingHits, yearsChecked,
    groundHits, bldHits, pairHits, doubleRunway, maxOnRunway, samples, arrivals, glideBad, tdzBad, climbBad,
    sameTwice, samePage, loudHomes, homesChecked, converted: air.zoning.converted, dropped: air.zoning.dropped,
    closed: closed.length, reuseMissing, museum, park, housing,
    grass1915: fieldAt(1915) === 'grass' ? 1 : 0, sea1936: fieldAt(1936).includes('seaplane') ? 1 : 0, aero1936: fieldAt(1936).includes('aerodrome') ? 1 : 0, port1962: fieldAt(1962) === 'airport' ? 1 : 0, jet1977: fieldAt(1977) === 'jet' ? 1 : 0, modern2008: fieldAt(2008) === 'modern' ? 1 : 0,
    biplanes: has(1915, 'biplane'), boats: has(1936, 'flyingboat'), liners30s: has(1936, 'trimotor') + has(1936, 'twin') > 0 ? 1 : 0, propliners: has(1962, 'propliner'), jets: has(1977, 'trijet') + has(1977, 'jet1') + has(1977, 'jumbo') > 0 ? 1 : 0, jets2020: has(2020, 'twinjet'),
    ms: Math.round(performance.now() - t0),
  };
  console.log('air:', JSON.stringify(stats));
}

export default graph('air', g => {
  const s = g.generate('air', { params: { stats: stats ?? { missing: 1 } }, code: ({ params, detail }: any) => { Object.assign(detail, params.stats); return { P: [0, 0, 0] }; } });
  const known = stats ? '' : '2026-12-13: no default world baked (npm run bake)';
  g.assert('runways_within_grades', s, { expect: ['detail.badGrade == 0', 'detail.runways >= 4'], values: ['detail.worstEff', 'detail.worstLocal'], known });
  g.assert('surfaces_clear_every_year', s, { expect: ['detail.terrainHits == 0', 'detail.buildingHits == 0', 'detail.yearsChecked > 100'], values: ['detail.yearsChecked', 'detail.terrainHits', 'detail.buildingHits'], known });
  g.assert('aircraft_never_intersect', s, { expect: ['detail.groundHits == 0', 'detail.bldHits == 0', 'detail.pairHits == 0', 'detail.samples > 10000'], values: ['detail.samples', 'detail.groundHits', 'detail.bldHits', 'detail.pairHits'], known });
  g.assert('runway_one_at_a_time', s, { expect: ['detail.doubleRunway == 0', 'detail.maxOnRunway == 1'], values: ['detail.maxOnRunway'], known });
  g.assert('approach_and_climb', s, { expect: ['detail.glideBad == 0', 'detail.tdzBad == 0', 'detail.climbBad == 0', 'detail.arrivals > 100'], values: ['detail.arrivals'], known });
  g.assert('schedule_deterministic', s, { expect: ['detail.sameTwice == 1', 'detail.samePage == 1'], known });
  g.assert('no_housing_in_the_loud_contour', s, { expect: ['detail.loudHomes == 0', 'detail.homesChecked > 1000'], values: ['detail.homesChecked', 'detail.converted', 'detail.dropped'], known });
  g.assert('reuse_when_a_field_closes', s, { expect: ['detail.closed >= 1', 'detail.reuseMissing == 0', 'detail.museum >= 1', 'detail.park >= 1', 'detail.housing > 20'], values: ['detail.housing'], known });
  g.assert('every_era', s, { expect: ['detail.grass1915 == 1', 'detail.sea1936 == 1', 'detail.aero1936 == 1', 'detail.port1962 == 1', 'detail.jet1977 == 1', 'detail.modern2008 == 1', 'detail.biplanes == 1', 'detail.boats == 1', 'detail.liners30s == 1', 'detail.propliners == 1', 'detail.jets == 1', 'detail.jets2020 == 1'], known });
});
