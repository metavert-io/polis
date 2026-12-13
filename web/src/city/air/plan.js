// The airfields, planned with the city's history (planAir, called from planCity after the economy, in the city's worker):
//   1912 a grass flying field on flat, dry land a couple of kilometres out, its landing strip into the prevailing wind, a
//        timber hangar and a clubhouse, a lane to the nearest street;
//   1924 a seaplane station in the bay: a slipway, a hangar on the shore, moorings, and a water lane into the wind clear of
//        the port; closed when the flying boats go (1951);
//   1931 the municipal aerodrome, the field grown if the field can take a hard runway with clear approaches (else a new
//        site): a hard runway and a cross runway, a moderne terminal with its control cab and beacon, steel hangars;
//   1954 the airport, on a new site when the town has boxed the old field in (the land for a 3 km runway bought at once):
//        a long paved runway, a parallel taxiway, an apron, a terminal and tower of the time, hangars, an airport road;
//   1972 the jet airport: the runway lengthened to 3 km with a precision approach (ILS) on the main landing direction and
//        its approach lights, a cross runway if the wind needs one, a terminal with piers and jet bridges, a tower, cargo
//        sheds, maintenance hangars, a multi-storey car park; 1985-2005 logistics parks by the cargo end; 1998 the
//        light-rail link (a transport line); 2003 a second terminal and a new tower;
//   the old field reused when it closes: a park along its old runway (a promenade), the terminal as offices, the first
//        hangar kept as a museum, a business park, and the town's own housing over the rest.
// Siting: Daedala's siteRunway (crosswind coverage from the world's wind, ICAO grades and obstacle surfaces, earthworks,
// land and distance), every runway graded into the ground (edit layers by year). Safeguarding: while a runway works,
// nothing new is built through its surfaces, and what stood there when it opened comes down. Noise: Lden from the year's
// flights (flights.js) by decade; no new housing inside the loud contour (65 dB) once the airport works: industry, logistics
// and open land instead. Everything lands on plan.air as plain data.
import { siteRunway, windRose, surfaceClearance, surfaceLimit, runwayProfile, runwayLength, crosswindCoverage, crosswindLimit, codeOf, dirOf, headingOf, designator, centroid, pointInPolygon, distToPolyline, signedArea, styleOf, WALL, ROOFS, WINDOWS, hash01, leastCostRoute, chaikin, simplifyLine, resample, minAreaRect } from 'daedala/city';
import { noiseGrids, NOISE_DECADES } from './flights.js';
import { peopleIn } from '../economy/chains.js';
import { economyAPI } from '../economy/api.js';

export const AIR = {
  field: { from: 1912, length: 650, code: 1, name: 'Polis Flying Field' },
  aerodrome: { from: 1931, length: 1100, cross: 800, code: 2, name: 'Polis Municipal Aerodrome' },
  airport: { from: 1954, length: 2200, reserve: 3000, code: 4, name: 'Polis Airport' },
  jet: { from: 1972, length: 3000, cross: 1800 },
  modern: { from: 2003 },
  seaplane: { from: 1924, to: 1951, name: 'Polis Seaplane Station' },
  LOUD: 65, MODERATE: 55,
};
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rectPoly = (P, s0, s1, d0, d1) => [P(s0, d0), P(s1, d0), P(s1, d1), P(s0, d1)];
const ccw = p => (signedArea(p) < 0 ? p.slice().reverse() : p);

// The siting kit shared by the early and the late passes: the wind, the region, the town's reach (from its streets: the
// radius holding 95% of the streets standing in a year, to 100 m, at least the planned grid's radius R3), runway frames and profiles, siting and the check that a
// field's whole layout keeps clear of the railways and highways.
export function siteKit(plan, pack, { T, C, R3 = 2300 }) {
  const net = plan.net;
  const wind = pack.climate?.wind ?? plan.site.wind ?? [1, 0], wspeed = pack.climate?.windSpeed ?? 6;
  const rose = windRose({ toward: wind, speed: wspeed, spread: 0.5, uniform: 0.12, calm: 0.05 });
  const g = pack.grid, X1 = g.origin[0] + g.nx * g.dx, Z1 = g.origin[1] + g.nz * g.dx;
  const inRegion = (x, z) => x > g.origin[0] + 250 && z > g.origin[1] + 250 && x < X1 - 250 && z < Z1 - 250;
  const inGrid = (x, z) => Math.abs(x - C[0]) < 5050 && Math.abs(z - C[1]) < 5050;
  const H = (x, z) => T.h(x, z), dC = (x, z) => Math.hypot(x - C[0], z - C[1]);
  const water = (x, z) => T.wet(x, z) || T.h(x, z) < 0.6;
  const townR = (() => { const cache = new Map(); return y => { if (cache.has(y)) return cache.get(y); const d = []; for (const e of net.edges()) { const a = net.attr[e]; if (a.kind < 1 || (a.year ?? 0) > y || (a.until ?? 1e9) <= y) continue; d.push(dC((net.x[net.a[e]] + net.x[net.b[e]]) / 2, (net.z[net.a[e]] + net.z[net.b[e]]) / 2)); } d.sort((p, q) => p - q); const r = Math.max(R3, Math.round((d[Math.floor(d.length * 0.95)] ?? 1000) / 100) * 100); cache.set(y, r); return r; }; })();
  const frameOf = s => { const u = [(s.b[0] - s.a[0]), (s.b[1] - s.a[1])], L = Math.hypot(...u); u[0] /= L; u[1] /= L; const c = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], n0 = [-u[1], u[0]], sg = (C[0] - c[0]) * n0[0] + (C[1] - c[1]) * n0[1] >= 0 ? 1 : -1, n = [n0[0] * sg, n0[1] * sg]; return { c, u, n, L, P: (sd, d) => [c[0] + u[0] * sd + n[0] * d, c[1] + u[1] * sd + n[1] * d] }; };
  // the railways (built before `until`) a field's whole layout keeps clear of: the runway, its ends, the land on the town's
  // side out to `deep` (a highway the plan holds across an airport's land goes under it in a tunnel: tunnelHighways)
  const lineSegs = until => [...plan.rails.filter(r => r.year < until)].flatMap(l => l.pts.slice(1).map((p, i) => [l.pts[i], p, (l.kind[i] ?? 0) === 2 && (l.kind[i + 1] ?? 0) === 2]).filter(q => !q[2]));
  // (450 m past each end: the runway end safety area and a margin; 950 m past the end landed over into the prevailing
  // wind, where the approach lights stand)
  const layoutClear = (s, until, deep) => {
    const F = frameOf(s), segs = lineSegs(until), L = F.L, intoA = (s.b[0] - s.a[0]) * wind[0] + (s.b[1] - s.a[1]) * wind[1] < 0;
    const sMin = -L / 2 - (intoA ? 950 : 450), sMax = L / 2 + (intoA ? 450 : 950);
    for (const [a, b] of segs) { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20)); for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n, dx = x - F.c[0], dz = z - F.c[1], ss = dx * F.u[0] + dz * F.u[1], dd = dx * F.n[0] + dz * F.n[1]; if (ss > sMin && ss < sMax && dd > -170 && dd < deep) return false; } }
    return true;
  };
  // siting reads only the land, the wind, the town's centre and its reach: not any one building or street (the page's
  // plan and Node's may differ by a few, and must pick the same field); what stands in the way is bought and taken down
  // afterwards, what would come later kept out
  const times = {};
  const site = (name, year, length, { code = codeOf(length), dist, box = null, precision = false, strip = null, extra = () => true, keep = 1, step = 150, check = 200, lines = null }) => {
    const tt = performance.now(), Rt = townR(year);
    const allowed = (x, z) => inRegion(x, z) && inGrid(x, z) && !water(x, z) && T.flood(x, z) <= 0 && extra(x, z);
    const r = siteRunway({ ground: H, length, rose, code, precision, strip, keep, check, step, box: box ?? [C[0] - 4900, C[1] - 4900, C[0] + 4900, C[1] + 4900], allowed, distance: dist, inside: inRegion, cost: (x, z) => (T.F.vegetation?.[T.idx(x, z)] ?? 0) * 3 + (dC(x, z) < Rt + 250 ? 400 : 0), obstacles: [] });
    times[name] = Math.round(performance.now() - tt);
    if (globalThis.process?.env?.AIRDBG) console.log('site', name, 'tried', r.tried, 'sites', r.sites.length, r.sites.slice(0, 25).map(q => `${q.centre.map(Math.round)} ${designator(q.heading)} cost ${(q.cost.total / 1e6).toFixed(1)}M dC ${Math.round(dC(...q.centre))} ${lines ? (layoutClear(q, lines.until, lines.deep) ? 'OK' : 'lines') : ''}`).join('\n  '));
    return lines ? r.sites.filter(q => layoutClear(q, lines.until, lines.deep)) : r.sites;
  };
  return { wind, wspeed, rose, inRegion, inGrid, H, dC, water, townR, frameOf, layoutClear, site, times };
}

// The sites: the flying field (sited for the aerodrome it will become) and the airport (the aerodrome's site if it can take
// a 3 km runway, else a new one, clear of the railways), and the land they hold by year (plan.airReserve(x, z, year)).
export function planAirSites(plan, pack, ctx) {
  const K = siteKit(plan, pack, ctx), { dC } = K, notes = [];
  const fs0 = K.site('field', AIR.field.from, AIR.aerodrome.length, { code: 2, dist: (x, z) => Math.max(0, Math.abs(dC(x, z) - 2700) - 400) * 300, strip: 240, keep: 12, lines: { until: AIR.airport.from, deep: 260 } })[0] ?? null;
  const ac = fs0 ? [(fs0.a[0] + fs0.b[0]) / 2, (fs0.a[1] + fs0.b[1]) / 2] : null;
  let as = ac ? K.site('airport@aerodrome', AIR.airport.from, AIR.airport.reserve, { code: 4, box: [ac[0] - 900, ac[1] - 900, ac[0] + 900, ac[1] + 900], step: 100, dist: (x, z) => Math.hypot(x - ac[0], z - ac[1]) * 100, strip: 160, keep: 8, lines: { until: 2021, deep: 720 } })[0] : null;
  const same = !!as;
  if (!as) as = K.site('airport', AIR.airport.from, AIR.airport.reserve, { code: 4, strip: 160, check: 2500, keep: 400, lines: { until: 2021, deep: 720 }, dist: (x, z) => Math.max(0, dC(x, z) - 3600) * 150, extra: (x, z) => !ac || Math.hypot(x - ac[0], z - ac[1]) > 900 })[0] ?? null;
  if (!fs0) notes.push('no site for the flying field'); if (!as) notes.push('no site for the airport');
  // the land held: rectangles in each field's frame, by years
  const holds = [];
  if (fs0) holds.push({ F: K.frameOf(fs0), s: AIR.aerodrome.length / 2 + 150, d0: -230, d1: 270, from: AIR.field.from, to: same ? 1e9 : AIR.airport.from });
  if (as && !same) holds.push({ F: K.frameOf(as), s: AIR.airport.reserve / 2 + 600, d0: -330, d1: 760, from: AIR.airport.from, to: 1e9 });
  plan.airSites = { fs0, as, same, notes, times: K.times, holds: holds.map(h => ({ c: h.F.c, u: h.F.u, n: h.F.n, s: h.s, d0: h.d0, d1: h.d1, from: h.from, to: h.to })) };
  const inHold = (h, x, z) => { const dx = x - h.F.c[0], dz = z - h.F.c[1], ss = dx * h.F.u[0] + dz * h.F.u[1], dd = dx * h.F.n[0] + dz * h.F.n[1]; return Math.abs(ss) < h.s && dd > h.d0 && dd < h.d1; };
  plan.airReserve = (x, z, y) => holds.some(h => h.from <= y && h.to > y && inHold(h, x, z));
}

export function planAir(plan, pack, ctx) {
  const t0 = performance.now(), { T, C, seed = 11, KIND = { path: 0, local: 1, main: 2, highway: 3 } } = ctx, net = plan.net;
  const K = siteKit(plan, pack, ctx), { wind, wspeed, rose, inRegion, inGrid, H, dC, water, frameOf } = K;
  planAirSites(plan, pack, ctx);
  const sites = plan.airSites;
  const air = { wind: { toward: wind, speed: wspeed }, fields: [], runways: [], taxiways: [], aprons: [], stands: [], roads: [], lanes: [], moorings: [], slipways: [], cover: [], edits: [], reuse: [], safeguarded: 0, demolished: 0, zoning: { converted: 0, dropped: 0, checked: 0 }, notes: [], times: {} };
  plan.air = air;
  air.notes.push(...sites.notes); Object.assign(air.times, sites.times);
  // the city's people by five years (the flights' volume)
  { const P = new Map(); for (let yy = 1910; yy <= 2020; yy += 5) P.set(yy, 0); for (const b of plan.buildings) { if (b.use !== 'home') continue; const pp = peopleIn(b); for (const yy of P.keys()) if (b.born <= yy && (b.died ?? 1e9) > yy) P.set(yy, P.get(yy) + pp); } air.people = [...P].map(([yy, p]) => [yy, Math.round(p / 1000) * 1000]); }
  // and the economy's jobs (the trade a town does brings its business travel and air cargo)
  try { const E = economyAPI(plan.economy); air.jobs = air.people.map(([yy]) => [yy, Math.round((E.jobs(yy)?.total ?? 0) / 1000) * 1000]); } catch { air.jobs = []; }

  // ---------------------------------------------------------------- the buildings, by cell (for land and obstacles)
  const CELL = 60, bcell = new Map();
  const centres = plan.buildings.map(b => (b.lot ? centroid(b.lot) : null));
  plan.buildings.forEach((b, i) => { const c = centres[i]; if (!c) return; const k = `${Math.floor(c[0] / CELL)},${Math.floor(c[1] / CELL)}`; let l = bcell.get(k); if (!l) bcell.set(k, (l = [])); l.push(i); });
  const near = (x, z, r, f) => { const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), k0 = Math.floor((z - r) / CELL), k1 = Math.floor((z + r) / CELL); for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) { const l = bcell.get(`${i},${k}`); if (l) for (const j of l) { const c = centres[j]; if ((c[0] - x) ** 2 + (c[1] - z) ** 2 <= r * r && f(j)) return true; } } return false; };
  const stands = (b, y0, y1 = y0 + 1) => b.born < y1 && (b.died ?? 1e9) > y0 && (b.died ?? 1e9) > b.born;
  const standingNear = (x, z, y, r = 25) => near(x, z, r, j => stands(plan.buildings[j], y));
  const countNear = (x, z, y, r) => { let n = 0; near(x, z, r, j => { if (stands(plan.buildings[j], y)) n++; return false; }); return n; };
  // a building's top (conservative: chimneys, spires and stacks as tall as they come)
  const TALL = { works: 55, mill: 55, foundry: 55, brewery: 50, brickworks: 55, steammill: 55, gasholder: 55, headframe: 50, enginehouse: 35, station: 38, church: 66, theatre: 30, deptstore: 32, mall: 20, bigbox: 16, warehouse: 26, shipyard: 40, market: 22, hangar: 22, terminal: 26, controltower: 70, carpark: 16, pier: 10, sawmill: 14, watermill: 16, tannery: 14, ropewalk: 10, covered: 18, arcade: 18, kiln: 30 };
  const heightOf = b => {
    if (b.type === 'tower') return (b.storeys ?? 20) * (b.floor ?? 3.7) + 2 * 4.2 + 4;
    if (b.type === 'controltower') return b.era === '1955' ? 36 : b.era === '1972' ? 52 : 68;
    if (b.type === 'shed') return b.factory ? 60 : (b.height ?? 14) + 6;
    if (TALL[b.type]) return TALL[b.type];
    return (b.storeys ?? ({ cottage: 1.6, house: 2, row: 3, block: 5 }[b.type] ?? 3)) * (b.floor ?? 3.2) + 7;
  };
  const topOf = i => H(centres[i][0], centres[i][1]) + heightOf(plan.buildings[i]);
  // the buildings standing in [y0, y1) within a box, as obstacles
  // (the standing set for a span of years is made once; each candidate then takes those in its box)
  const standingCache = new Map();
  const obstaclesIn = (y0, y1, x0, z0, x1, z1) => {
    const key = `${y0},${y1}`; let all = standingCache.get(key);
    if (!all) { all = []; plan.buildings.forEach((b, i) => { const c = centres[i]; if (c && stands(b, y0, y1)) all.push({ x: c[0], z: c[1], top: topOf(i), index: i, poly: b.lot }); }); standingCache.set(key, all); }
    return all.filter(o => o.x >= x0 && o.x <= x1 && o.z >= z0 && o.z <= z1);
  };
  const boxAround = (s, pad) => [Math.min(s.a[0], s.b[0]) - pad, Math.min(s.a[1], s.b[1]) - pad, Math.max(s.a[0], s.b[0]) + pad, Math.max(s.a[1], s.b[1]) + pad];
  // the streets alive in a year near a point
  const streetNear = (x, z, y, r, minKind = 1) => { let best = null, bd = r; for (const e of net.edgesNear(x - r, z - r, x + r, z + r)) { const a = net.attr[e]; if (a.kind < minKind || a.bridge || (a.year ?? 0) > y || (a.until ?? 1e9) <= y) continue; const A = [net.x[net.a[e]], net.z[net.a[e]]], B = [net.x[net.b[e]], net.z[net.b[e]]], q = distToPolyline(x, z, [A, B]); if (q.d < bd) { bd = q.d; best = { e, d: q.d, p: [A[0] + (B[0] - A[0]) * q.t, A[1] + (B[1] - A[1]) * q.t] }; } } return best; };
  const roadD = (x, z, y) => { for (const r of [150, 400, 900, 1800]) { const q = streetNear(x, z, y, r); if (q) return q.d; } return 2500; };

  const prof = (a, b, code, width) => { const C4 = { 1: [0.02, 0.02], 2: [0.02, 0.02], 3: [0.01, 0.015], 4: [0.01, 0.0125] }[code]; return runwayProfile(H, a, b, { width, effective: C4[0] * 0.9, local: C4[1] * 0.9 }); };
  let rwId = 0;
  const addRunway = (field, a, b, o) => {
    const P = prof(a, b, o.code, o.width * 2.5);
    const hd = headingOf(b[0] - a[0], b[1] - a[1]);
    const r = { id: `R${++rwId}`, field, a, b, ya: P.level[0], yb: P.level[P.level.length - 1], profile: P, width: o.width, surface: o.surface, code: o.code, precision: o.precision ?? null, from: o.from, to: o.to ?? 1e9, lights: o.lights ?? null, exits: o.exits ?? { a: [], b: [] }, name: `${designator(hd)}/${designator(hd + Math.PI)}`, ends: [designator(hd), designator(hd + Math.PI)], main: !!o.main, coverage: crosswindCoverage(hd, rose, crosswindLimit(Math.hypot(b[0] - a[0], b[1] - a[1]))) };
    air.runways.push(r); return r;
  };

  // ---------------------------------------------------------------- 1912: the grass field
  const F0 = AIR.field;
  // (the town's flying club buys a field big enough to grow: sited for the aerodrome's hard runway, clear of what stands
  // there up to the aerodrome's day; the grass strip lies along the middle of that line)
  const A0 = AIR.aerodrome;
  const fs0 = sites.fs0;
  const fs = fs0 && (() => { const c = [(fs0.a[0] + fs0.b[0]) / 2, (fs0.a[1] + fs0.b[1]) / 2], u = dirOf(fs0.heading), h = F0.length / 2; return { ...fs0, a: [c[0] - u[0] * h, c[1] - u[1] * h], b: [c[0] + u[0] * h, c[1] + u[1] * h] }; })();
  if (!fs) { air.notes.push('no site for the grass field'); return air; }
  const FF = frameOf(fs);
  const field = { id: 'field', kind: 'land', name: F0.name, from: F0.from, to: AIR.airport.from, centre: FF.c, heading: fs.heading, phases: [{ id: 'grass', from: F0.from, to: AIR.aerodrome.from }], buildings: [] };
  air.fields.push(field);
  addRunway('field', fs.a, fs.b, { width: 60, surface: 'grass', code: 1, from: F0.from, to: AIR.aerodrome.from, main: true, exits: { a: [], b: [] } });
  field.boundary = rectPoly(FF.P, -F0.length / 2 - 70, F0.length / 2 + 70, -200, 190);

  // ---------------------------------------------------------------- 1931: the aerodrome (the field grown)
  const ae = fs0, aeSame = true;
  let aero = field;
  if (ae) {
    if (!aeSame) { aero = { id: 'aerodrome', kind: 'land', name: A0.name, from: A0.from, to: AIR.airport.from, phases: [], buildings: [] }; air.fields.push(aero); field.to = A0.from; }
    aero.name = A0.name; aero.phases.push({ id: 'aerodrome', from: A0.from, to: AIR.airport.from });
    const AF = frameOf(ae);
    aero.centre = AF.c; aero.heading = ae.heading; aero.frame = { c: AF.c, u: AF.u, n: AF.n };
    const main = addRunway(aero.id, ae.a, ae.b, { width: 30, surface: 'asphalt', code: 2, from: A0.from, to: AIR.airport.from, main: true, lights: 1938, exits: { a: [A0.length - 30], b: [A0.length - 30] } });
    // a cross runway where the wind needs one: across the main near its middle, clear of the buildings' side
    let cross = null;
    if (main.coverage < 0.95) {
      let best = null;
      for (let dh = 40; dh <= 90; dh += 10) for (const sg of [1, -1]) {
        const h = ae.heading + sg * dh * DEG, u = dirOf(h), c = AF.P(sg * 120, -60), L = A0.cross, a = [c[0] - u[0] * L / 2, c[1] - u[1] * L / 2], b = [c[0] + u[0] * L / 2, c[1] + u[1] * L / 2];
        let ok = true; for (let t = 0; t <= 1 && ok; t += 0.05) { const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; if (!inRegion(x, z) || water(x, z) || standingNear(x, z, A0.from, 30)) ok = false; }
        if (!ok) continue;
        const P = prof(a, b, 2, 75), rw = { a, b, ya: P.level[0], yb: P.level[P.level.length - 1], code: 2 };
        if (!surfaceClearance(rw, { ground: H, inside: inRegion, obstacles: obstaclesIn(A0.from, A0.from + 1, ...boxAround(rw, 3000)) }).clear) continue;
        // the pair's coverage: a wind is usable if either runway takes it
        let cov = 0; const r1 = dirOf(ae.heading), r2 = dirOf(h), lim = crosswindLimit(L);
        for (const q of rose) { const c1 = q.speed * Math.abs(q.toward[0] * r1[1] - q.toward[1] * r1[0]), c2 = q.speed * Math.abs(q.toward[0] * r2[1] - q.toward[1] * r2[0]); if (Math.min(c1, c2) <= lim) cov += q.p; }
        if (!best || cov > best.cov) best = { a, b, cov };
      }
      if (best) { cross = addRunway(aero.id, best.a, best.b, { width: 30, surface: 'asphalt', code: 2, from: A0.from + 3, to: AIR.airport.from, exits: { a: [], b: [] } }); aero.coverage = best.cov; }
    }
    aero.coverage = aero.coverage ?? main.coverage;
    // the apron, terminal and hangars on the side toward the town
    const P = AF.P, Lh = A0.length / 2;
    air.taxiways.push({ field: aero.id, pts: [P(-Lh + 30, 0), P(-Lh + 30, 80), P(Lh - 30, 80), P(Lh - 30, 0)], width: 15, from: A0.from, to: AIR.airport.from });
    air.taxiways.push({ field: aero.id, pts: [P(0, 80), P(0, 132)], width: 15, from: A0.from, to: AIR.airport.from });
    air.taxiways.push({ field: aero.id, pts: [P(-70, 132), P(70, 132)], width: 15, from: A0.from, to: AIR.airport.from, lane: true });
    const apron = { field: aero.id, poly: rectPoly(P, -70, 70, 125, 185), from: A0.from, to: AIR.airport.from }; air.aprons.push(apron);
    for (let k = 0; k < 4; k++) addStand(aero.id, P, -60 + k * 40, 178, AF, { size: 33, kind: 'open', from: A0.from, to: AIR.airport.from, lane: 132 });
    aero.terminal = addBuilding({ type: 'terminal', era: '1930', lot: rectPoly(P, -45, 45, 190, 228), front: [P(45, 228), P(-45, 228)], born: A0.from, style: styleOf(WALL.render, ROOFS.flat, WINDOWS.office), use: 'works', field: aero.id, name: 'terminal' });
    aero.hangars = [
      addBuilding({ type: 'hangar', roofKind: 'arched', width: 42, depth: 40, lot: rectPoly(P, 95, 145, 128, 175), front: [P(95, 128), P(145, 128)], born: A0.from, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'industry', field: aero.id, name: 'hangar' }),
      addBuilding({ type: 'hangar', roofKind: 'arched', width: 42, depth: 40, lot: rectPoly(P, 152, 202, 128, 175), front: [P(152, 128), P(202, 128)], born: A0.from + 6, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'industry', field: aero.id, name: 'hangar' }),
    ];
    aero.beacon = P(0, 209);
    aero.boundary = (() => { const pts = [...rectPoly(P, -Lh - 120, Lh + 120, -170, 240)]; if (cross) for (const p of [cross.a, cross.b]) { pts.push([p[0] + 60, p[1] + 60], [p[0] - 60, p[1] - 60], [p[0] + 60, p[1] - 60], [p[0] - 60, p[1] + 60]); } const r = minAreaRect(pts); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [r.cx + r.ux * r.hl * a - r.uz * r.hw * b, r.cz + r.uz * r.hl * a + r.ux * r.hw * b]); })();
    aero.road = connect(P(0, 245), A0.from, aero.id, KIND.local, { c: AF.c, n: AF.n, d: 230 });
    aero.windsock = P(-Lh + 60, -40);
  }
  // the field's own buildings (1912): a timber hangar and a clubhouse by the lane in; the windsock and the landing circle
  {
    const P = FF.P;
    field.firstHangar = addBuilding({ type: 'hangar', roofKind: 'timber', width: 22, depth: 18, annex: false, lot: rectPoly(P, -150, -124, 194, 216), front: [P(-150, 194), P(-124, 194)], born: F0.from, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'industry', field: 'field', name: 'the first hangar' });   // (corrugated iron: the town's rules since the great fire allow no timber walls)
    field.clubhouse = addBuilding({ type: 'cottage', storeys: 1, lot: rectPoly(P, -112, -94, 196, 214), front: [P(-94, 214), P(-112, 214)], born: F0.from + 1, style: styleOf(WALL.render, ROOFS.tile, WINDOWS.cottage), use: 'night', field: 'field', name: 'the clubhouse' });
    field.windsock = P(F0.length / 2 - 40, 150); field.circle = P(0, 0);
    for (let k = 0; k < 6; k++) addStand('field', P, -190 + k * 17, 186, FF, { size: 12, kind: 'grass', from: F0.from, to: AIR.airport.from, lane: 150 });
    field.road = connect(P(-120, 240), F0.from, 'field', KIND.local, { c: FF.c, n: FF.n, d: 225 });
  }

  // ---------------------------------------------------------------- 1954: the airport (the aerodrome's site, or a new one)
  const AP = AIR.airport, J = AIR.jet;
  // can the aerodrome's site take the jet age's runway (the land bought for 3 km in 1954)?
  const as = sites.as, asSame = sites.same;
  if (!as) { finish(); return air; }
  if (!asSame) air.notes.push('the old field cannot take a 3 km runway (the town, the coast and the hills hem it in): the airport on a new site');
  const AF = frameOf(as), P = AF.P;
  const port = asSame ? aero : { id: 'airport', kind: 'land', name: AP.name, from: AP.from, to: 1e9, phases: [], buildings: [] };
  if (!asSame) { air.fields.push(port); aero.to = AP.from; if (aero !== field) field.to = Math.min(field.to, AP.from); }
  port.name = AP.name; port.centre = AF.c; port.heading = as.heading; port.frame = { c: AF.c, u: AF.u, n: AF.n }; port.to = 1e9;
  port.phases.push({ id: 'airport', from: AP.from, to: J.from }, { id: 'jet', from: J.from, to: AIR.modern.from }, { id: 'modern', from: AIR.modern.from, to: 1e9 });
  // the main landing direction: into the prevailing wind; its threshold gets the precision approach and approach lights
  const into = (as.b[0] - as.a[0]) * wind[0] + (as.b[1] - as.a[1]) * wind[1] < 0 ? 'a' : 'b';   // (landing from end a runs a -> b)
  const L1 = AP.length / 2, L2 = J.length / 2;
  const r54 = addRunway(port.id, P(-L1, 0), P(L1, 0), { width: 45, surface: 'asphalt', code: 4, from: AP.from, to: J.from, main: true, lights: AP.from, exits: { a: [1250, 1650, 2080], b: [1250, 1650, 2080] } });
  const ils = (() => { for (const e of [into, into === 'a' ? 'b' : 'a']) { const rw = { a: P(-L2, 0), b: P(L2, 0), ya: as.ya, yb: as.yb, code: 4, precision: e, profile: as.profile }; if (surfaceClearance(rw, { ground: H, inside: inRegion }).clear) return e; } air.notes.push('no end clear for a precision approach'); return null; })();
  const r72 = addRunway(port.id, P(-L2, 0), P(L2, 0), { width: 60, surface: 'concrete', code: 4, precision: ils, from: J.from, to: 1e9, main: true, lights: J.from, exits: { a: [1550, 2050, 2400, 2880], b: [1550, 2050, 2400, 2880] } });
  // (the jet runway's profile is the one siting graded for the whole reserve; the 1954 one lies on it)
  r72.profile = as.profile; r72.ya = as.ya; r72.yb = as.yb;
  { const S = as.profile, off = (L2 - L1) / S.step, lv = []; for (let i = 0; i < S.level.length; i++) { const s = i * S.step; if (s >= L2 - L1 - 1e-6 && s <= L2 + L1 + 1e-6) lv.push(S.level[i]); } r54.profile = { ...S, s: lv.map((_, i) => i * S.step), level: lv, ground: lv }; r54.ya = lv[0]; r54.yb = lv[lv.length - 1]; void off; }
  // taxiways: the parallel one (180 m off), its ends and exits; rapid exits angled for the jets
  const TW = 180;
  air.taxiways.push({ field: port.id, pts: [P(-L1, 0), P(-L1, TW)], width: 23, from: AP.from, to: J.from }, { field: port.id, pts: [P(L1, 0), P(L1, TW)], width: 23, from: AP.from, to: J.from });
  air.taxiways.push({ field: port.id, pts: [P(-L1, TW), P(L1, TW)], width: 23, from: AP.from, to: J.from });
  air.taxiways.push({ field: port.id, pts: [P(-L2, TW), P(L2, TW)], width: 23, from: J.from, to: 1e9 }, { field: port.id, pts: [P(-L2, 0), P(-L2, TW)], width: 23, from: J.from, to: 1e9 }, { field: port.id, pts: [P(L2, 0), P(L2, TW)], width: 23, from: J.from, to: 1e9 });
  for (const [r, list, y0, y1] of [[r54, [1250, 1650, 2080], AP.from, J.from], [r72, [1550, 2050, 2400, 2880], J.from, 1e9]]) {
    const Lr = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]), sA = -Lr / 2;
    for (const e of list) {
      // landing from a (s rises): an exit at s = sA + e running forward at 30 degrees to the taxiway; from b the mirror
      for (const dir of [1, -1]) { const s = dir > 0 ? sA + e : -sA - e, run = TW / Math.tan(30 * DEG); if (Math.abs(s + dir * run) > Lr / 2 + 5) continue; air.taxiways.push({ field: port.id, pts: [P(s - dir * 40, 0), P(s, 0), P(s + dir * run * 0.5, TW * 0.5), P(s + dir * run, TW)], width: 23, from: y0, to: y1, exit: { runway: r.id, from: dir > 0 ? 'a' : 'b', s: e } }); }
    }
    // (the exits a landing can use: those with a taxiway; the runway's far-end turn-off last)
    for (const end of ['a', 'b']) r.exits[end] = [...air.taxiways.filter(t => t.exit?.runway === r.id && t.exit.from === end).map(t => t.exit.s), Lr - 5];
  }
  // the apron's taxilane runs 70 m inside the taxiway (wide-bodies pass each other on the two); stands start far enough in
  // that an aircraft on the taxilane clears the wings and tails of those parked
  const LN = TW + 70;
  // 1954: the apron, the terminal and tower of the time, two hangars, the stands (open, with steps)
  air.aprons.push({ field: port.id, poly: rectPoly(P, -320, 320, TW + 22, 365), from: AP.from, to: J.from });
  air.taxiways.push({ field: port.id, pts: [P(0, TW), P(0, LN)], width: 23, from: AP.from, to: J.from });
  air.taxiways.push({ field: port.id, pts: [P(-320, LN), P(320, LN)], width: 23, from: AP.from, to: J.from, lane: true });
  for (let k = 0; k < 7; k++) addStand(port.id, P, -276 + k * 92, 350, AF, { size: 46, kind: 'open', from: AP.from, to: J.from, lane: LN });
  port.terminal54 = addBuilding({ type: 'terminal', era: '1955', width: 130, depth: 26, lot: rectPoly(P, -80, 80, 368, 418), front: [P(80, 418), P(-80, 418)], born: AP.from, died: J.from, style: styleOf(WALL.render, ROOFS.flat, WINDOWS.curtain), use: 'works', field: port.id, name: 'the 1954 terminal' });
  addBuilding({ type: 'controltower', era: '1955', lot: rectPoly(P, 110, 150, 368, 408), front: [P(150, 408), P(110, 408)], born: AP.from, died: J.from, style: styleOf(WALL.concrete, ROOFS.flat, WINDOWS.office), use: 'works', field: port.id, name: 'the 1954 tower' });
  for (const [s0, y] of [[380, AP.from], [460, AP.from + 4]]) addBuilding({ type: 'hangar', roofKind: 'arched', width: 64, depth: 50, lot: rectPoly(P, s0, s0 + 72, LN + 40, LN + 100), front: [P(s0, LN + 40), P(s0 + 72, LN + 40)], born: y, died: J.from, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'industry', field: port.id, name: 'hangar' });
  // 1972: the jet airport
  air.aprons.push({ field: port.id, poly: rectPoly(P, -560, 560, TW + 22, 462), from: J.from, to: 1e9 });
  for (const s of [-300, 300]) air.taxiways.push({ field: port.id, pts: [P(s, TW), P(s, LN)], width: 23, from: J.from, to: 1e9 });
  air.taxiways.push({ field: port.id, pts: [P(-560, LN), P(560, LN)], width: 23, from: J.from, to: 1e9, lane: true });
  port.terminal72 = addBuilding({ type: 'terminal', era: '1972', width: 260, depth: 60, lot: rectPoly(P, -140, 140, 466, 536), front: [P(140, 536), P(-140, 536)], born: J.from, style: styleOf(WALL.concrete, ROOFS.flat, WINDOWS.curtain), use: 'works', field: port.id, name: 'Terminal 1' });
  // piers: stands both sides, nose in, each entered from the alley beside it (an aircraft at a stand reaches 85 m out from
  // its pier at most); their jet bridges reach from the pier to the door; pushed back into the alley
  const pier = (s, y0, y1, name, alleys) => {
    addBuilding({ type: 'pier', width: 14, lot: rectPoly(P, s - 9, s + 9, 300, 462), front: null, born: y0, died: y1, style: styleOf(WALL.glass, ROOFS.flat, WINDOWS.curtain), use: 'works', field: port.id, name });
    for (const side of [-1, 1]) [[330, 66], [388, 42], [434, 37]].forEach(([d, size], k) => { const nose = P(s + side * 13, d), al = alleys[side < 0 ? 0 : 1]; air.stands.push({ field: port.id, x: nose[0], z: nose[1], heading: headingOf(-AF.u[0] * side, -AF.u[1] * side), size, from: y0, to: y1, kind: 'bridge', pier: P(s + side * 9, d), lead: P(al, d), entry: P(al, LN), push: [P(al, d), P(al, d + 12)], name: `${name.slice(-1)}${side < 0 ? 2 * k + 1 : 2 * k + 2}` }); });
  };
  pier(-230, J.from, 1e9, 'Pier A', [-470, 0]); pier(230, J.from + 6, 1e9, 'Pier B', [0, 470]);
  addBuilding({ type: 'controltower', era: '1972', lot: rectPoly(P, 170, 214, 476, 526), front: [P(214, 526), P(170, 526)], born: J.from, died: AIR.modern.from + 2, style: styleOf(WALL.concrete, ROOFS.flat, WINDOWS.office), use: 'works', field: port.id, name: 'the tower' });
  addBuilding({ type: 'carpark', storeys: 4, width: 110, depth: 50, lot: rectPoly(P, -60, 60, 576, 636), front: [P(60, 576), P(-60, 576)], born: 1976, style: styleOf(WALL.concrete, ROOFS.flat, WINDOWS.none), use: 'industry', field: port.id, name: 'the car park' });
  // maintenance hangars (portal frames) at the far end; the cargo apron and sheds at the near end
  addBuilding({ type: 'hangar', roofKind: 'portal', width: 96, depth: 80, lot: rectPoly(P, -1250, -1140, LN + 30, LN + 125), front: [P(-1250, LN + 30), P(-1140, LN + 30)], born: J.from, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'works', field: port.id, name: 'maintenance hangar' });
  addBuilding({ type: 'hangar', roofKind: 'portal', width: 96, depth: 80, lot: rectPoly(P, -1120, -1010, LN + 30, LN + 125), front: [P(-1120, LN + 30), P(-1010, LN + 30)], born: 1989, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'works', field: port.id, name: 'maintenance hangar' });
  air.aprons.push({ field: port.id, poly: rectPoly(P, 600, 920, TW + 22, 380), from: 1975, to: 1e9, cargo: true });
  air.taxiways.push({ field: port.id, pts: [P(760, TW), P(760, LN)], width: 23, from: 1975, to: 1e9 }, { field: port.id, pts: [P(560, LN), P(920, LN)], width: 23, from: 1975, to: 1e9, lane: true });
  for (let k = 0; k < 3; k++) addStand(port.id, P, 650 + k * 100, 372, AF, { size: 70, kind: 'cargo', from: 1975, to: 1e9, lane: LN });
  port.cargo = [];
  for (const [s0, y] of [[610, 1975], [770, 1988]]) port.cargo.push(addBuilding({ type: 'bigbox', length: 130, depth: 50, lot: rectPoly(P, s0, s0 + 140, 386, 451), front: [P(s0 + 140, 451), P(s0, 451)], born: y, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'works', field: port.id, name: 'air cargo', cargo: true }));
  // 2003: a second terminal with its own pier, a new tower, a second car park, a hotel
  air.aprons.push({ field: port.id, poly: rectPoly(P, -920, -560, TW + 22, 462), from: AIR.modern.from, to: 1e9 });
  port.terminal03 = addBuilding({ type: 'terminal', era: '2000', width: 230, depth: 85, lot: rectPoly(P, -860, -580, 466, 576), front: [P(-580, 576), P(-860, 576)], born: AIR.modern.from, style: styleOf(WALL.glass, ROOFS.metal, WINDOWS.curtain), use: 'works', field: port.id, name: 'Terminal 2' });
  air.taxiways.push({ field: port.id, pts: [P(-730, TW), P(-730, LN)], width: 23, from: AIR.modern.from, to: 1e9 }, { field: port.id, pts: [P(-920, LN), P(-560, LN)], width: 23, from: AIR.modern.from, to: 1e9, lane: true });
  pier(-720, AIR.modern.from, 1e9, 'Pier C', [-880, -470]);
  addBuilding({ type: 'controltower', era: '2000', lot: rectPoly(P, 240, 290, 556, 611), front: [P(290, 611), P(240, 611)], born: AIR.modern.from, style: styleOf(WALL.concrete, ROOFS.flat, WINDOWS.curtain), use: 'works', field: port.id, name: 'the tower' });
  addBuilding({ type: 'carpark', storeys: 6, width: 120, depth: 55, lot: rectPoly(P, -780, -650, 596, 661), front: [P(-650, 596), P(-780, 596)], born: 2006, style: styleOf(WALL.concrete, ROOFS.flat, WINDOWS.none), use: 'industry', field: port.id, name: 'the car park' });
  addBuilding({ type: 'tower', storeys: 9, floor: 3.4, lot: rectPoly(P, -420, -360, 596, 646), front: [P(-360, 646), P(-420, 646)], born: 1998, style: styleOf(WALL.concrete, ROOFS.flat, WINDOWS.office), towerStyle: styleOf(WALL.glass, ROOFS.flat, WINDOWS.curtain), use: 'works', field: port.id, name: 'the hotel' });
  port.beacon = P(260, 516);
  port.windsocks = [P(-L2 + 300, -110), P(L2 - 300, -110)];
  // the land the airport holds, its fence
  port.boundary = rectPoly(P, -L2 - 320, L2 + 320, -260, 690);
  port.road = connect(P(0, 676), AP.from, port.id, KIND.main, { c: AF.c, n: AF.n, d: 660 });
  // a highway the plan holds across the airport's land (the ring road) goes under it: a cut-and-cover tunnel from the fence
  // to the fence, ramps down to it 150 m either side
  tunnelHighways(port);
  // the logistics parks by the cargo end, outside the fence (in the noise: logistics, not homes)
  port.logistics = [];
  for (let k = 0; k < 4; k++) {
    const s0 = 1060 + (k % 2) * 210, d0 = 380 + Math.floor(k / 2) * 150, lot = rectPoly(P, s0, s0 + 190, d0, d0 + 130);
    if (!lot.every(p => inRegion(p[0], p[1]) && !water(p[0], p[1]))) continue;
    port.logistics.push(addBuilding({ type: 'bigbox', length: 160, depth: 90, lot, front: [P(s0 + 190, d0), P(s0, d0)], born: 1985 + k * 5, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'works', field: port.id, name: 'logistics park', logistics: true }));
  }

  // ---------------------------------------------------------------- the seaplane station (1924-1951)
  planSeaplanes();

  // ---------------------------------------------------------------- the land: what the fields take, and the reuse
  // the airfields' land: what stood there when each opened comes down; nothing else is built there while it works; streets
  // across it are cut (or wait for its closing)
  const holds = [];
  for (const f of air.fields) if (f.boundary) holds.push({ poly: f.boundary, from: f.from, to: f.to, field: f.id });
  if (aero !== field && aero.boundary) {/* (both held, each its own years) */}
  // (the aerodrome on the field: the field's land is the aerodrome's from 1931)
  const ownB = new Set(air.fields.flatMap(f => f.buildings));
  for (const h of holds) {
    const bx = boxOf(h.poly, 40);
    plan.buildings.forEach((b, i) => {
      if (ownB.has(i) || !b.lot) return; const c = centres[i]; if (!c || c[0] < bx[0] || c[0] > bx[2] || c[1] < bx[1] || c[1] > bx[3]) return;
      if (!(pointInPolygon(c[0], c[1], h.poly) || b.lot.some(p => pointInPolygon(p[0], p[1], h.poly)))) return;
      const died = b.died ?? 1e9;
      if (b.born < h.from && died > h.from) { b.died = h.from; air.demolished++; }
      else if (b.born >= h.from && b.born < h.to) {
        // built while the field works: after it closes (the town grows over the old field), or never (an airport that stays)
        if (h.to < 1e9) { const nb = h.to + 2 + Math.floor(hash01(seed, i, 41) * 12); if (nb < died) { b.born = nb; b.afterField = h.field; } else { b.died = b.born; } }
        else b.died = b.born;
      }
    });
    // (the town's planted trees on the field's land: none while it works, the park's own after it closes)
    plan.trees = plan.trees.filter(t => t[2] >= h.to || !pointInPolygon(t[0], t[1], h.poly));
    plan.lamps = plan.lamps.filter(l => !(pointInPolygon(l[0], l[1], h.poly) && (l[5] ?? 1e9) > h.from && h.to >= 1e9));
    for (const e of net.edges()) {
      const a = net.attr[e], m = [(net.x[net.a[e]] + net.x[net.b[e]]) / 2, (net.z[net.a[e]] + net.z[net.b[e]]) / 2];
      if (a.air || !pointInPolygon(m[0], m[1], h.poly)) continue;
      const y = a.year ?? 0, u = a.until ?? 1e9;
      if (y < h.from && u > h.from) net.attr[e] = { ...a, until: h.from };
      else if (y >= h.from && y < h.to) net.attr[e] = h.to < 1e9 ? { ...a, year: h.to + 2 } : { ...a, until: y };
    }
  }
  // the reuse of the old field (closed when the airport opened elsewhere)
  for (const f of air.fields) {
    if (f.to >= 1e9 || f.kind !== 'land') continue;
    const close = f.to, R = { field: f.id, year: close, as: [] };
    // the first hangar kept as a museum of flight; the 1930s terminal as offices; the steel hangars: one kept (a sports
    // hall), one down
    const keep = (bi, as, use, style) => { if (bi === undefined || bi === null) return; const b = plan.buildings[bi]; if ((b.died ?? 1e9) < close) return; b.died = close + 3; plan.buildings.push({ ...b, born: close + 3, died: 1e9, use, style: style ?? b.style, reuseOf: bi, reuse: as, name: `${b.name} (${as})` }); R.as.push(as); };
    keep(field.firstHangar, 'museum', 'civic');
    if (f === aero || f === field) { keep(aero.terminal, 'offices', 'office'); if (aero.hangars) { keep(aero.hangars[0], 'sports hall', 'civic'); const h2 = plan.buildings[aero.hangars[1]]; if (h2) h2.died = Math.min(h2.died ?? 1e9, close + 2); } }
    // the park along the old runway (a promenade down its middle), its trees round the edge
    const main = air.runways.filter(r => r.field === f.id && r.main && r.to <= close + 0.5).sort((p, q) => q.from - p.from)[0];
    if (main) {
      const u = [main.b[0] - main.a[0], main.b[1] - main.a[1]], L = Math.hypot(...u); u[0] /= L; u[1] /= L; const n = [-u[1], u[0]], c = [(main.a[0] + main.b[0]) / 2, (main.a[1] + main.b[1]) / 2];
      const Pp = (s, d) => [c[0] + u[0] * s + n[0] * d, c[1] + u[1] * s + n[1] * d];
      const poly = rectPoly(Pp, -L / 2 - 20, L / 2 + 20, -110, 110);
      plan.parks.push({ poly, year: close + 4, air: f.id }); R.park = poly; R.as.push('park');
      main.promenade = close + 4;
      // what the town would have built on the park comes down
      plan.buildings.forEach((b, i) => { if (!b.lot || ownB.has(i) || b.reuseOf !== undefined) return; const cc = centroid(b.lot); if (b.born >= close && pointInPolygon(cc[0], cc[1], poly)) b.died = b.born; });
      // trees round the park's edge
      for (let s = -L / 2; s <= L / 2; s += 18) for (const d of [-100, 100]) { const p = Pp(s + hash01(seed, s, d) * 6, d + (hash01(seed, d, s) - 0.5) * 8); plan.trees.push([p[0], p[1], close + 6 + Math.round(hash01(seed, s, 3) * 8), 2]); }
      // a business park by the old terminal: offices on the field's landside
      const FB = f.frame; if (FB) { const Q = (s, d) => [FB.c[0] + FB.u[0] * s + FB.n[0] * d, FB.c[1] + FB.u[1] * s + FB.n[1] * d]; for (let k = 0; k < 3; k++) { const s0 = -230 - k * 70, lot = rectPoly(Q, s0 - 55, s0, 150, 215); if (lot.some(p => standingNear(p[0], p[1], close + 8, 12))) continue; addBuilding({ type: 'block', storeys: 4 + (k % 2), floor: 3.4, roofKind: 'flat', depth: 16, lot, front: [Q(s0, 215), Q(s0 - 55, 215)], born: close + 8 + k * 5, style: styleOf(k % 2 ? WALL.concrete : WALL.glass, ROOFS.flat, WINDOWS.office), use: 'office', field: f.id, name: 'business park', reuseOf: -1 }); } R.as.push('business park'); }
    }
    // housing on the rest of the field: a street along its far side, two-storey houses off it
    if (main && f.frame) {
      const FB = f.frame, Lm = runwayLength(main), Q = (s, d) => [FB.c[0] + FB.u[0] * s + FB.n[0] * d, FB.c[1] + FB.u[1] * s + FB.n[1] * d], y0 = close + 6;
      const st = [Q(-Lm / 2 - 60, -128), Q(Lm / 2 + 60, -128)];
      if (st.every(p => inRegion(p[0], p[1]) && !water(p[0], p[1]))) {
        net.addPolyline(resample(st, 40), { kind: KIND.local, width: 9, year: y0, air: f.id, paved: y0 });
        air.roads.push({ field: f.id, pts: st, year: y0, kind: KIND.local, width: 9 });
        let k = 0;
        for (let s0 = -Lm / 2 - 40; s0 < Lm / 2 + 40; s0 += 17) {
          const lot = rectPoly(Q, s0, s0 + 15, -134, -164); if (lot.some(p => !inRegion(p[0], p[1]) || water(p[0], p[1]) || standingNear(p[0], p[1], y0 + 10, 6))) continue;
          addBuilding({ type: 'house', storeys: 2, lot, front: [Q(s0 + 15, -134), Q(s0, -134)], born: y0 + (k % 6), style: styleOf(k % 3 ? WALL.brick : WALL.render, ROOFS.tile, WINDOWS.sash), use: 'home', field: f.id, name: 'housing on the old field', afterField: f.id });
          k++;
        }
        R.housing = k;
      }
    }
    R.as.push('housing');
    air.reuse.push(R);
  }

  // ---------------------------------------------------------------- the lines: what the airfields build keeps off the railways and
  // highways as the town's buildings do (planCity's corridors: what stands within a line's reach comes down the year it
  // is built, nothing is built there after); the airfields' streets stop short of a highway built across them
  {
    const lines = [...plan.rails.map(r => ({ pts: r.pts, kind: r.kind, year: r.year, reach: (r.name === 'main line' ? 6 : 3.5) + 4 })), ...plan.highways.map(h => ({ pts: h.pts, kind: h.kind, year: h.year, reach: 13 + 5 }))];
    const mine = new Set([...air.fields.flatMap(f => f.buildings), ...(air.loose ?? [])]);
    for (const i of mine) {
      const b = plan.buildings[i]; if (!b?.lot) continue;
      for (const L of lines) { const c = centroid(b.lot), q = distToPolyline(c[0], c[1], L.pts); if (q.d > 150 || (L.kind[q.i] ?? 0) === 2) continue; if (b.lot.some(p => { const r = distToPolyline(p[0], p[1], L.pts); return r.d < L.reach + 2 && (L.kind[r.i] ?? 0) !== 2; }) || q.d < L.reach + 2) { if (b.born >= L.year) b.died = b.born; else b.died = Math.min(b.died ?? 1e9, L.year); } }
    }
    for (const e of net.edges()) { const a = net.attr[e]; if (!a.air) continue; const m = [(net.x[net.a[e]] + net.x[net.b[e]]) / 2, (net.z[net.a[e]] + net.z[net.b[e]]) / 2]; for (const h of plan.highways) if (distToPolyline(m[0], m[1], h.pts).d < 24 && (a.until ?? 1e9) > h.year) net.attr[e] = { ...a, until: Math.max(a.year ?? 0, h.year) }; }
  }

  // ---------------------------------------------------------------- safeguarding: nothing through a working runway's surfaces
  for (const r of air.runways) {
    const bx = boxOf([r.a, r.b], r.code > 2 ? 15200 : r.code > 1 ? 2600 : 1700);
    plan.buildings.forEach((b, i) => {
      const c = centres[i] ?? (b.lot ? centroid(b.lot) : null); if (!c || c[0] < bx[0] || c[0] > bx[2] || c[1] < bx[1] || c[1] > bx[3]) return;
      if (b.field) return;
      if (!stands(b, r.from, r.to)) return;
      const lim = Math.min(...[c, ...b.lot].map(p => surfaceLimit(r, p[0], p[1]))); if (lim === Infinity) return;
      const top = H(c[0], c[1]) + heightOf(b); if (top <= lim - 0.5) return;
      if (b.born <= r.from) { b.died = Math.min(b.died ?? 1e9, r.from); air.demolished++; }
      else { b.died = b.born; air.safeguarded++; }
    });
  }

  // ---------------------------------------------------------------- noise and zoning
  finish();
  return air;

  // ---------------------------------------------------------------- helpers (hoisted)
  // an open stand: nose toward the landside (+n), its stop at (s, d); entered from the taxilane at d = lane straight up the
  // lead-in line; pushed back down it and round to face the way departures taxi
  function addStand(fid, P, sAt, d, F, { size, kind, from, to, lane, push = 'open', sideways = false }) {
    const nose = P(sAt, d), hd = headingOf(F.n[0], F.n[1]);
    if (sideways) { air.stands.push({ field: fid, x: P(sAt + 40, d)[0], z: P(sAt + 40, d)[1], heading: headingOf(F.u[0], F.u[1]), size, from, to, kind, lead: P(sAt - 40, d), entry: P(sAt - 40, lane), push: [P(sAt - 40, d), P(sAt - 40, d + 25)] }); return; }
    air.stands.push({ field: fid, x: nose[0], z: nose[1], heading: hd, size, from, to, kind, lead: P(sAt, lane + Math.min(25, (d - lane) * 0.3)), entry: P(sAt, lane), push: push === 'open' ? 'open' : null });
  }
  function tunnelHighways(f) {
    for (const h of plan.highways) {
      if (h.year < f.from) continue;
      const inside = h.pts.map(p => pointInPolygon(p[0], p[1], f.boundary));
      if (!inside.some(Boolean)) continue;
      const n = h.pts.length, dep = 13, ramp = 10;   // (10 points of 15 m: the ramp)
      for (let i = 0; i < n; i++) if (inside[i]) h.kind[i] = 2;
      // heights: under the field's ground in the tunnel, eased down the ramps either side
      const lvl = i => { const p = h.pts[i]; return H(p[0], p[1]); };
      for (let i = 0; i < n; i++) {
        let dIn = Infinity; for (let k = Math.max(0, i - ramp); k <= Math.min(n - 1, i + ramp); k++) if (inside[k]) dIn = Math.min(dIn, Math.abs(k - i));
        if (dIn === Infinity) continue;
        const t = inside[i] ? 1 : 1 - dIn / (ramp + 1), target = lvl(i) - dep;
        h.road[i] = h.road[i] + (Math.min(h.road[i], target) - h.road[i]) * t;
      }
      (air.tunnels ??= []).push({ highway: h.name, field: f.id, points: inside.filter(Boolean).length });
    }
  }
  function boxOf(pts, pad) { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } return [x0 - pad, z0 - pad, x1 + pad, z1 + pad]; }
  function addBuilding(o) {
    const lot = ccw(o.lot), b = { seed: 7000 + plan.buildings.length, ...o, lot, born: o.born, died: o.died ?? 1e9, air: true };
    delete b.name; b.name = o.name; delete b.field; b.field = o.field;
    plan.buildings.push(b); const i = plan.buildings.length - 1; centres[i] = centroid(lot);
    const f = air.fields.find(q => q.id === o.field) ?? (o.field === 'field' ? field : null); if (f) f.buildings.push(i); else (air.loose ??= []).push(i);
    return i;
  }
  // a road from a point to the nearest street of the year (local lane, or a main road with kind): its route by least
  // cost over the ground, added to the city's streets from the year
  function connect(from, year, fid, kind = KIND.local, away = null) {
    // (away: { c, n, d }: only streets on the landside, at least d from the field's line along n, so the road never
    // crosses the field)
    const ok = q => !away || ((q.p[0] - away.c[0]) * away.n[0] + (q.p[1] - away.c[1]) * away.n[1]) > away.d;
    const nearOk = (x, z, y, r, mk) => { let best = null, bd = r; for (const e of net.edgesNear(x - r, z - r, x + r, z + r)) { const a = net.attr[e]; if (a.kind < mk || a.bridge || (a.year ?? 0) > y || (a.until ?? 1e9) <= y) continue; const A = [net.x[net.a[e]], net.z[net.a[e]]], B = [net.x[net.b[e]], net.z[net.b[e]]], q = distToPolyline(x, z, [A, B]), p = [A[0] + (B[0] - A[0]) * q.t, A[1] + (B[1] - A[1]) * q.t]; if (q.d < bd && ok({ p })) { bd = q.d; best = { e, d: q.d, p }; } } return best; };
    let to = null; for (const r of [300, 800, 1600, 3000]) { to = nearOk(from[0], from[1], year, r, kind === KIND.main ? 2 : 1) ?? (kind === KIND.main ? nearOk(from[0], from[1], year, r, 1) : null); if (to) break; }
    if (!to) return null;
    // (end on the street's nearer node when it is close: the street is not split)
    { const A = [net.x[net.a[to.e]], net.z[net.a[to.e]]], B = [net.x[net.b[to.e]], net.z[net.b[to.e]]], dA = Math.hypot(A[0] - to.p[0], A[1] - to.p[1]), dB = Math.hypot(B[0] - to.p[0], B[1] - to.p[1]); if (Math.min(dA, dB) < 90) to.p = dA < dB ? A : B; }
    let pts;
    if (Math.hypot(to.p[0] - from[0], to.p[1] - from[1]) < 250) pts = [from, to.p];
    else { const r = leastCostRoute(T.coarse, from, to.p, { reach: 3, maxGrade: 0.07, slopeWeight: 8, steepCost: 3, water: T.cwater, bridgeCost: 8 }); pts = r.ok ? chaikin(simplifyLine([from, ...r.points.slice(1, -1), to.p], 20), 2) : [from, to.p]; }
    pts = resample(pts, 40); pts[pts.length - 1] = to.p;
    const width = kind === KIND.main ? 14 : 9;
    net.addPolyline(pts, { kind, width, year, air: fid, paved: year });
    air.roads.push({ field: fid, pts, year, kind, width });
    return pts;
  }
  function planSeaplanes() {
    const S = AIR.seaplane, Hb = plan.harbour; if (!Hb) return;
    const deep = (x, z) => T.wet(x, z) && T.h(x, z) < -2.5;
    const portD = (x, z) => Math.min(Math.hypot(x - Hb[0], z - Hb[1]), ...plan.quays.map(q => distToPolyline(x, z, q.line).d), ...plan.piers.map(p => distToPolyline(x, z, [p.from ?? p[0], p.to ?? p[1]]).d || 1e9));
    let best = null;
    // the water lane: 1500 m of deep water into the wind (within 35 degrees of it), 150 m clear of the shore either side,
    // its middle within 3.5 km of the harbour and well off the port
    const wh = headingOf(-wind[0], -wind[1]);
    for (let dh = -35; dh <= 35; dh += 5) for (let r = 600; r <= 3500; r += 150) for (let a = 0; a < 24; a++) {
      const c = [Hb[0] + Math.cos(a / 24 * Math.PI * 2) * r, Hb[1] + Math.sin(a / 24 * Math.PI * 2) * r];
      if (!deep(c[0], c[1]) || !inGrid(c[0], c[1])) continue;
      const u = dirOf(wh + dh * DEG), L = 1500, ok = (() => { for (let s = -L / 2 - 200; s <= L / 2 + 200; s += 50) for (const d of [-150, 0, 150]) { const x = c[0] + u[0] * s - u[1] * d, z = c[1] + u[1] * s + u[0] * d; if (!deep(x, z) || portD(x, z) < 500) return false; } return true; })();
      if (!ok) continue;
      // a shore for the station: the nearest dry, buildable, unbuilt ground to the lane's middle, on the side away from the port
      let shore = null; for (let rr = 150; rr <= 1500 && !shore; rr += 50) for (let k = 0; k < 32; k++) { const q = [c[0] + Math.cos(k / 32 * Math.PI * 2) * rr, c[1] + Math.sin(k / 32 * Math.PI * 2) * rr]; if (T.wet(q[0], q[1]) || T.h(q[0], q[1]) < 1.5 || T.slope(q[0], q[1]) > 0.12 || standingNear(q[0], q[1], S.from, 45) || portD(q[0], q[1]) < 400 || !inGrid(q[0], q[1])) continue; shore = q; break; }
      if (!shore) continue;
      const sc = Math.abs(dh) * 8 + r * 0.2 + Math.hypot(shore[0] - c[0], shore[1] - c[1]) * 0.6;
      if (!best || sc < best.sc) best = { c, u, h: wh + dh * DEG, shore, sc, L };
    }
    if (!best) { air.notes.push('no water lane for the seaplanes'); return; }
    const { c, u, shore, L } = best, lane = { id: 'W1', field: 'seaplane', a: [c[0] - u[0] * L / 2, c[1] - u[1] * L / 2], b: [c[0] + u[0] * L / 2, c[1] + u[1] * L / 2], width: 120, from: S.from, to: S.to, heading: best.h, name: `Lane ${designator(best.h)}` };
    air.lanes.push(lane);
    // the station: a hangar facing the water at the shore, the slipway down from its doors into the water, moorings off it
    let wdir = [c[0] - shore[0], c[1] - shore[1]]; const wl = Math.hypot(...wdir); wdir = [wdir[0] / wl, wdir[1] / wl];
    // (walk from the shore point to the water's edge)
    let edge = shore; for (let s = 0; s < 600; s += 5) { const q = [shore[0] + wdir[0] * s, shore[1] + wdir[1] * s]; if (T.wet(q[0], q[1])) { edge = q; break; } }
    const nn = [-wdir[1], wdir[0]], Q = (s, d) => [edge[0] - wdir[0] * d + nn[0] * s, edge[1] - wdir[1] * d + nn[1] * s];
    const sp = { id: 'seaplane', kind: 'water', name: S.name, from: S.from, to: S.to, centre: edge, heading: best.h, phases: [{ id: 'seaplane', from: S.from, to: S.to }], buildings: [], lane: lane.id };
    air.fields.push(sp);
    sp.hangar = addBuilding({ type: 'hangar', roofKind: 'arched', width: 44, depth: 36, annex: false, lot: [Q(-24, 12), Q(24, 12), Q(24, 54), Q(-24, 54)], front: [Q(-24, 12), Q(24, 12)], born: S.from, died: S.to + 1, style: styleOf(WALL.metal, ROOFS.metal, WINDOWS.industrial), use: 'industry', field: 'seaplane', name: 'the seaplane hangar' });
    sp.office = addBuilding({ type: 'house', storeys: 2, lot: [Q(34, 14), Q(52, 14), Q(52, 36), Q(34, 36)], front: [Q(34, 14), Q(52, 14)], born: S.from, style: styleOf(WALL.render, ROOFS.tile, WINDOWS.sash), use: 'office', field: 'seaplane', name: 'the seaplane station' });
    air.slipways.push({ field: 'seaplane', a: Q(0, 12), b: Q(0, -60), width: 16, from: S.from, to: S.to });
    for (let k = 0; k < 3; k++) { const m = [edge[0] + wdir[0] * (160 + k * 70) + nn[0] * (k - 1) * 90, edge[1] + wdir[1] * (160 + k * 70) + nn[1] * (k - 1) * 90]; if (T.wet(m[0], m[1])) air.moorings.push({ field: 'seaplane', x: m[0], z: m[1], from: S.from, to: S.to }); }
    sp.road = connect(Q(0, 70), S.from, 'seaplane');
    sp.boundary = [Q(-40, 0), Q(60, 0), Q(60, 70), Q(-40, 70)];
    // reuse: the hangar a sailing club's boat shed
    const b = plan.buildings[sp.hangar]; plan.buildings.push({ ...b, born: S.to + 1, died: 1e9, use: 'shop', reuseOf: sp.hangar, reuse: 'sailing club', name: 'the sailing club (the seaplane hangar)' });
    air.reuse.push({ field: 'seaplane', year: S.to, as: ['sailing club'] });
  }
  // the noise by decade from the flights, and the zoning that follows
  function finish() {
    const tt = performance.now();
    try {
      const grids = noiseGrids(plan, air, { ground: H });
      air.noise = grids;
      const homes = new Set(['house', 'cottage', 'row', 'block']);
      for (const [i, b] of plan.buildings.entries()) {
        if (b.use !== 'home' || b.air || !b.lot || (b.died ?? 1e9) <= b.born) continue;
        const port = air.fields.find(f => f.kind === 'land' && f.to >= 1e9); if (!port || b.born < port.from) continue;
        const Gd = grids.find(q => q.decade === Math.min(NOISE_DECADES[NOISE_DECADES.length - 1], Math.floor(b.born / 10) * 10)); if (!Gd) continue;
        const c = centroid(b.lot), L = sampleGrid(Gd, c[0], c[1]); air.zoning.checked++;
        if (L < AIR.LOUD) continue;
        // in the loud contour: light industry and logistics on the bigger lots, the rest left open (parking, grass)
        const area = Math.abs(signedArea(b.lot));
        if (area > 450 && homes.has(b.type) && hash01(seed, i, 53) < 0.6) { Object.assign(b, { type: 'shed', use: 'industry', style: styleOf(hash01(seed, i, 5) < 0.5 ? WALL.metal : WALL.concrete, ROOFS.metal, WINDOWS.industrial), height: 7 + hash01(seed, i, 6) * 4, storeys: 1, factory: false, noise: 1 }); air.zoning.converted++; }
        else { b.died = b.born; b.noise = 2; air.zoning.dropped++; }
        (air.zoning.at ??= []).push([Math.round(c[0]), Math.round(c[1]), b.born, b.noise]);
      }
    } catch (e) { air.notes.push(`noise: ${e?.message ?? e}`); }
    air.times.noise = Math.round(performance.now() - tt);
    air.times.total = Math.round(performance.now() - t0);
  }
}
export function sampleGrid(G, x, z) { const i = Math.floor((x - G.origin[0]) / G.dx), k = Math.floor((z - G.origin[1]) / G.dx); if (i < 0 || k < 0 || i >= G.nx || k >= G.nz) return -Infinity; return G.data[k * G.nx + i]; }
