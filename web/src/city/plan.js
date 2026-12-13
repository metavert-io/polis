// The city's history as data: every street, lot, building, wall, bridge, railway, quay and tree, each with the years it
// stands. Built era by era on the world pack with Daedala's city modules:
//   village  - houses round a well and a market; walkers wear paths between them (active walkers); old roads out of the
//              valley by least cost
//   walled   - a wall round the hill just above where the ground falls away, gates where the roads meet it, lanes grown
//              inside it (rule-grown, organic), narrow lots and gable-fronted houses, a church, a market square and hall
//   grid     - main streets and then local streets traced along a tensor field (the river, the coast, the wall, the
//              contours, a grid at the valley's angle), bridges where main streets meet the river, the wall replaced by a
//              ring boulevard; terraces and perimeter blocks with courtyards
//   rail     - a railway on gentle gradients from the edge of the region to a station, tunnels where it must, a branch to a
//              port of quays and piers in the drowned valley; warehouses and factories downwind by the rail and the quays
//   modern   - a ring road by least cost (bridges and tunnels), suburbs grown along it (rule-grown, curving), towers where
//              land is worth most (land value from access, water, view, slope and nuisance; growth by demand)
// Painted zones and drawn highways change what is built from the era they apply to.
import { buildBuildings, Network, TensorField, traceStreamlines, growStreets, wornPaths, tidyNetwork, leastCostRoute, profile, bilinear, stripParcels, obbParcels, inset, betweenness, growLandUse, signedArea, pointInPolygon, distToPolyline, distToSegment, simplifyLine, simplifyPolygon, chaikin, resample, centroid, minAreaRect, polylineLength, isSimple, rng, hash01, styleOf, WALL, ROOFS, WINDOWS, segIntersect } from 'daedala/city';
import { suitability, chooseSite, boxMean } from './site.js';
import { planEconomy } from './economy/plan.js';
import { industrialBlock } from './economy/zoning.js';
import { planFires, reindexFire } from './fire/history.js';
import { planAir } from './air/plan.js';
export const ERAS = [
  { year: 1100, name: 'Village', caption: 'Footpaths worn between the houses, the well, the fields and the market become the first streets' },
  { year: 1450, name: 'Walled town', caption: 'A walled town on the hill above the floodplain' },
  { year: 1830, name: 'Planned grid', caption: 'A planned grid bent to the coast, the river and the slope, with bridges' },
  { year: 1895, name: 'Rail and port', caption: 'A railway on gentle gradients, a tunnel where it must, a port in the drowned valley' },
  { year: 2020, name: 'Modern city', caption: 'A ring road, suburbs, towers where land is worth most, industry downwind by the rail and the port' },
];
export const KIND = { path: 0, local: 1, main: 2, highway: 3 };
export const ZONES = ['homes', 'shops', 'industry', 'parks', 'civic'];

const yieldNow = () => new Promise(r => setTimeout(r, 0));

// helpers over the pack's grid
function gridTools(pack) {
  const { nx, nz, dx, origin } = pack.grid, F = pack.fields;
  const idx = (x, z) => Math.max(0, Math.min(nz - 1, Math.floor((z - origin[1]) / dx))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((x - origin[0]) / dx)));
  const G = name => ({ nx, nz, dx, origin, data: name === 'height' ? pack.height : F[name] });
  const H = G('height');
  const h = (x, z) => bilinear(H, x, z);
  const slope = (x, z) => bilinear(G('slope'), x, z);
  const wet = (x, z) => F.water[idx(x, z)] > 0;
  const flood = (x, z) => bilinear(G('flood100'), x, z);
  // a coarser height grid for long routes (cells of 40 m or more)
  const f = Math.max(1, Math.round(40 / dx)), cx = Math.floor(nx / f), cz = Math.floor(nz / f);
  const coarse = { nx: cx, nz: cz, dx: dx * f, origin, data: new Float32Array(cx * cz) }, cwater = { ...coarse, data: new Float32Array(cx * cz) };
  for (let k = 0; k < cz; k++) for (let i = 0; i < cx; i++) {
    let s = 0, w = 0; for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) { const j = (k * f + b) * nx + i * f + a; s += pack.height[j]; if (F.water[j]) w++; }
    coarse.data[k * cx + i] = s / (f * f); cwater.data[k * cx + i] = w / (f * f) > 0.4 ? 1 : 0;
  }
  return { idx, G, h, slope, wet, flood, coarse, cwater, F, nx, nz, dx, origin };
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Build the whole history. settings: { seed, drop: [x, z] | null, zones: { grid, names } | null, highways: [[[x, z]...]] }
export async function planCity(pack, settings = {}, onProgress = () => {}) {
  const T = gridTools(pack), seed = settings.seed ?? 11, R = rng(seed);
  const t0 = performance.now(), times = {};
  const mark = (name, p) => { times[name] = Math.round(performance.now() - t0); onProgress(p, name); };
  const suit = suitability(pack);
  const site = chooseSite(pack, suit, settings.drop ?? null), C = site.centre;
  const wind = pack.climate?.wind ?? [1, 0];
  mark('site', 0.04); await yieldNow();
  const buildable = (x, z, maxSlope = 0.2) => !T.wet(x, z) && T.h(x, z) > 1.2 && T.slope(x, z) < maxSlope;
  const dC = (x, z) => Math.hypot(x - C[0], z - C[1]);
  const net = new Network({ snap: 1.5, cell: 60 });
  const plan = { site: { ...site, wind }, eras: ERAS, suit, net, lots: [], buildings: [], walls: null, bridges: [], rails: [], highways: [], quays: [], piers: [], trees: [], lamps: [], parks: [], squares: [], times };

  // ---------------------------------------------------------------- old roads out of the valley (least cost, 1080)
  const regionEdge = (dir) => { const [x0, z0] = T.origin, x1 = x0 + T.nx * T.dx, z1 = z0 + T.nz * T.dx; let t = 1e9; for (const [o, d, lo, hi] of [[C[0], dir[0], x0 + 200, x1 - 200], [C[1], dir[1], z0 + 200, z1 - 200]]) { if (d > 1e-9) t = Math.min(t, (hi - o) / d); else if (d < -1e-9) t = Math.min(t, (lo - o) / d); } return [C[0] + dir[0] * t, C[1] + dir[1] * t]; };
  const cand = [];
  for (let a = 0; a < 16; a++) {
    const dir = [Math.cos(a / 16 * Math.PI * 2), Math.sin(a / 16 * Math.PI * 2)];
    let p = regionEdge(dir);
    // pull it back onto land
    for (let k = 0; k < 40 && T.wet(p[0], p[1]); k++) p = [lerp(p[0], C[0], 0.03), lerp(p[1], C[1], 0.03)];
    if (T.wet(p[0], p[1])) continue;
    cand.push({ a: a / 16 * Math.PI * 2, p });
  }
  const routes = [];
  for (const c of cand) {
    const r = leastCostRoute(T.coarse, C, c.p, { reach: 3, maxGrade: 0.08, slopeWeight: 10, steepCost: 6, water: T.cwater, bridgeCost: 6 });
    if (r.ok) routes.push({ ...c, r, ease: r.cost / Math.hypot(c.p[0] - C[0], c.p[1] - C[1]) });
  }
  routes.sort((p, q) => p.ease - q.ease);
  const oldRoads = [];
  for (const r of routes) { if (oldRoads.length >= 3) break; if (oldRoads.every(o => Math.abs(Math.atan2(Math.sin(o.a - r.a), Math.cos(o.a - r.a))) > 1.2)) oldRoads.push(r); }
  for (const r of oldRoads) {
    const pts = chaikin(simplifyLine(r.r.points, T.coarse.dx * 0.7), 3);
    r.pts = pts;
    net.addPolyline(pts, { kind: KIND.main, width: 9, year: 1080, old: 1 });
  }
  plan.oldRoads = oldRoads.map(r => r.pts);
  mark('old roads', 0.1); await yieldNow();

  // ---------------------------------------------------------------- the village: houses, the well, worn paths (1060-1200)
  const houses = [];
  for (let k = 0; k < 4000 && houses.length < 46; k++) {
    const rr = Math.abs((R() + R() + R() - 1.5) / 1.5) * 330, a = R() * Math.PI * 2, x = C[0] + Math.cos(a) * rr, z = C[1] + Math.sin(a) * rr;
    if (!buildable(x, z, 0.16) || T.flood(x, z) > 0) continue;
    if (houses.some(p => Math.hypot(p.x - x, p.z - z) < 24)) continue;
    houses.push({ x, z, weight: 1 });
  }
  // the well: dry ground at the water's edge nearest the centre (or the centre); the church on the high point by the market
  let well = null;
  for (let k = 0; k < 200; k++) { const a = R() * Math.PI * 2, rr = 60 + R() * 500, x = C[0] + Math.cos(a) * rr, z = C[1] + Math.sin(a) * rr; if (!buildable(x, z) || T.F.riverDist[T.idx(x, z)] > 90) continue; if (!well || dC(x, z) < dC(well.x, well.z)) well = { x, z, weight: 4 }; }
  well = well ?? { x: C[0] + 40, z: C[1] + 30, weight: 4 };
  const market = { x: C[0], z: C[1], weight: 5 };
  const fields = [];
  for (let k = 0; k < 300 && fields.length < 5; k++) { const a = R() * Math.PI * 2, rr = 450 + R() * 300, x = C[0] + Math.cos(a) * rr, z = C[1] + Math.sin(a) * rr; if (!buildable(x, z, 0.1) || T.F.fertility[T.idx(x, z)] < 0.3) continue; if (fields.some(f => Math.hypot(f.x - x, f.z - z) < 350)) continue; fields.push({ x, z, weight: 2 }); }
  // where the old roads leave the village
  const exits = oldRoads.map(r => { const p = r.pts.find(q => dC(q[0], q[1]) > 520) ?? r.pts[r.pts.length - 1]; return { x: p[0], z: p[1], weight: 3 }; });
  const places = [...houses, well, market, ...fields, ...exits];
  const trips = [];
  houses.forEach((_, i) => { trips.push([i, houses.length, 3], [i, houses.length + 1, 3]); fields.forEach((__, f) => trips.push([i, houses.length + 2 + f, 1])); exits.forEach((__, e) => trips.push([i, houses.length + 2 + fields.length + e, 1])); });
  // the worn trails read out: each house to the market and the well, the market to the fields and the roads out
  const iW = houses.length, iM = houses.length + 1, routesOut = [];
  houses.forEach((_, i) => routesOut.push([i, iM], [i, iW]));
  routesOut.push([iW, iM]); fields.forEach((_, f) => routesOut.push([iM, houses.length + 2 + f])); exits.forEach((_, e) => routesOut.push([iM, houses.length + 2 + fields.length + e]));
  const worn = wornPaths({ places, trips, routes: routesOut, box: [C[0] - 800, C[1] - 800, C[0] + 800, C[1] + 800], cell: 5, walkers: 60, steps: 4000, attraction: 2.2, decay: 4000, seed: seed + 1, ground: T.h });
  for (const e of worn.network.edges()) {
    const a = [worn.network.x[worn.network.a[e]], worn.network.z[worn.network.a[e]]], b = [worn.network.x[worn.network.b[e]], worn.network.z[worn.network.b[e]]];
    if (T.wet((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) continue;
    const wv = bilinear(worn.wear, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    net.addSegment(a[0], a[1], b[0], b[1], { kind: KIND.path, width: 3.5, year: Math.round(1060 + (1 - Math.min(1, wv * 1.6)) * 80), worn: 1 }, { merge: (o) => o });
  }
  plan.village = { houses, well, market, fields, wear: worn.wear };
  mark('village', 0.18); await yieldNow();

  // ---------------------------------------------------------------- the wall round the hill (1300-1330)
  const hd = houses.map(p => dC(p.x, p.z)).sort((a, b) => a - b), R0 = clamp(hd[Math.floor(hd.length * 0.8)] * 1.25, 230, 420);
  const nA = 72, radius = [];
  const wob = [0, 1, 2].map(() => [R() * Math.PI * 2, 0.06 + R() * 0.06]);
  for (let k = 0; k < nA; k++) {
    const a = k / nA * Math.PI * 2, dir = [Math.cos(a), Math.sin(a)];
    const Rk = R0 * (1 + wob.reduce((t, [ph, amp], i) => t + amp * Math.sin(a * (i + 2) + ph), 0));
    let best = Rk, bs = -Infinity;
    for (let r = Rk * 0.75; r <= Rk * 1.35; r += 10) {
      const x = C[0] + dir[0] * r, z = C[1] + dir[1] * r;
      if (!buildable(x, z, 0.3) || T.flood(x, z) > 0) break;
      const drop = T.h(x, z) - T.h(C[0] + dir[0] * (r + 60), C[1] + dir[1] * (r + 60));
      const s = drop - Math.abs(r - Rk) * 0.04;
      if (s > bs) { bs = s; best = r; }
    }
    // never out over water or the floodplain
    for (let r = best; r > 60; r -= 10) { const x = C[0] + dir[0] * r, z = C[1] + dir[1] * r; if (buildable(x, z, 0.3) && T.flood(x, z) <= 0) { best = r; break; } }
    radius.push(best);
  }
  for (let pass = 0; pass < 4; pass++) { const r0 = radius.slice(); for (let k = 0; k < nA; k++) radius[k] = (r0[(k + nA - 1) % nA] + 2 * r0[k] + r0[(k + 1) % nA]) / 4; }
  let wall = radius.map((r, k) => [C[0] + Math.cos(k / nA * Math.PI * 2) * r, C[1] + Math.sin(k / nA * Math.PI * 2) * r]);
  wall = simplifyPolygon(wall, 3);
  if (signedArea(wall) < 0) wall.reverse();
  const inWall = (x, z, m = 0) => pointInPolygon(x, z, wall) && distToPolyline(x, z, wall, true).d >= m;
  // gates: where the old roads cross the wall
  const gates = [];
  for (const r of oldRoads) for (let i = 0; i + 1 < r.pts.length; i++) for (let k = 0; k < wall.length; k++) {
    const q = segIntersect(r.pts[i], r.pts[i + 1], wall[k], wall[(k + 1) % wall.length]);
    if (q) gates.push([q.x, q.z]);
  }
  plan.walls = { ring: wall, gates, built: 1310, demolished: 1862, keep: [] };
  // the lane inside the wall (the pomerium) and the streets of the old town
  const lane = inset(wall, 9)[0];
  if (lane) net.addPolyline([...lane, lane[0]], { kind: KIND.local, width: 6, year: 1320 });
  // paths inside the wall become streets (paved, wider); paths outside stay paths until the grid comes
  for (const e of net.edges()) {
    const a = net.attr[e], mx = (net.x[net.a[e]] + net.x[net.b[e]]) / 2, mz = (net.z[net.a[e]] + net.z[net.b[e]]) / 2;
    if (a.kind === KIND.path && inWall(mx, mz)) net.attr[e] = { ...a, kind: KIND.local, width: 6, paved: 1380 };
    else if (a.kind === KIND.path) net.attr[e] = { ...a, until: 1700 + Math.round(R() * 100) };
  }
  // lanes grown inside the wall from the old town's streets
  const seeds = [];
  for (const e of net.edges()) {
    const mx = (net.x[net.a[e]] + net.x[net.b[e]]) / 2, mz = (net.z[net.a[e]] + net.z[net.b[e]]) / 2;
    if (!inWall(mx, mz, 30) || net.length(e) < 20 || R() > 0.35) continue;
    const ang = Math.atan2(net.z[net.b[e]] - net.z[net.a[e]], net.x[net.b[e]] - net.x[net.a[e]]);
    seeds.push({ x: mx, z: mz, angle: ang + (R() < 0.5 ? 1 : -1) * Math.PI / 2 });
  }
  growStreets(net, { seeds, rule: 'organic', segment: 24, blockLength: 48, branch: 0.35, snap: 9, domain: (x, z) => inWall(x, z, 12) && buildable(x, z, 0.3), maxSegments: 160, kind: KIND.local, width: 5.5, year: 1360, seed: seed + 2, wander: 0.25 });
  splitBigBlocks(net, { maxArea: 5200, field: null, domain: (x, z) => inWall(x, z, 10), attr: { kind: KIND.local, width: 5, year: 1360, paved: 1420, lane: 1 }, passes: 4, wander: 0.35, rand: R });
  for (const e of net.edges()) if (net.attr[e].year === 1360) net.attr[e].year = 1330 + Math.round(R() * 90);
  tidyNetwork(net, { reach: 14, spur: 6 });
  mark('walled town', 0.28); await yieldNow();

  // ---------------------------------------------------------------- the grid: tensor-field streets (1780-1910)
  const R3 = 2300, Rw = Math.max(...wall.map(p => dC(p[0], p[1])));
  const floodOK = settings.floodplain ?? true;
  // the edge of the 19th-century city: a radius that wanders with direction (and the land decides the rest)
  const edgeW = [0, 1, 2, 3].map(i => [R() * Math.PI * 2, 0.12 / (i + 1)]);
  const R3at = (x, z) => { const a = Math.atan2(z - C[1], x - C[0]); return R3 * (0.86 + edgeW.reduce((t, [ph, amp], i) => t + amp * Math.sin(a * (i + 1) + ph), 0)); };
  const gridDomain = (x, z) => { const d = dC(x, z); return d < R3at(x, z) && buildable(x, z, 0.14) && (floodOK || T.flood(x, z) <= 0) && !inWall(x, z) && distToPolyline(x, z, wall, true).d > 22; };
  // the valley's angle: the river (or the coast) nearest the centre
  const river = (pack.rivers ?? []).slice().sort((a, b) => b.order - a.order || b.length - a.length)[0];
  const near = (pts, r) => pts.filter(p => dC(p[0], p[1]) < r);
  const riverPts = river ? near(Array.from({ length: river.points.length / 3 }, (_, i) => [river.points[i * 3], river.points[i * 3 + 2]]), R3 + 800) : [];
  let gridAngle = 0.3;
  if (riverPts.length > 4) { const q = riverPts.reduce((b, p) => (dC(p[0], p[1]) < dC(b[0], b[1]) ? p : b), riverPts[0]), i = riverPts.indexOf(q), a = riverPts[Math.max(0, i - 3)], b = riverPts[Math.min(riverPts.length - 1, i + 3)]; gridAngle = Math.atan2(b[1] - a[1], b[0] - a[0]); }
  const field = new TensorField().grid({ angle: gridAngle, weight: 0.7 }).radial({ center: C, size: Rw * 2.6, weight: 1.1 });
  if (riverPts.length > 4) field.line({ points: simplifyLine(riverPts, 15), size: 170, weight: 2.2 });
  for (const c of pack.coast ?? []) { const pts = near(Array.from({ length: c.points.length / 2 }, (_, i) => [c.points[i * 2], c.points[i * 2 + 1]]), R3 + 600); if (pts.length > 4) field.line({ points: simplifyLine(pts, 15), size: 220, weight: 2.2 }); }
  field.line({ points: wall, closed: true, size: 150, weight: 2.4 }).contours({ height: T.G('height'), weight: 1.3, minSlope: 0.045 });
  plan.field = field; plan.gridAngle = gridAngle;
  const yearAt = (x, z, early = 0, jit = 0) => Math.round(1785 + clamp((dC(x, z) - Rw) / (R3 - Rw), 0, 1) * 115 - early + jit);
  // the ring boulevard where the wall stood (after 1862), just outside it
  const ringB = (() => { const o = []; for (const p of wall) { const d = dC(p[0], p[1]); o.push([C[0] + (p[0] - C[0]) * (d + 16) / d, C[1] + (p[1] - C[1]) * (d + 16) / d]); } return o; })();
  net.addPolyline([...ringB, ringB[0]], { kind: KIND.main, width: 24, year: 1864, boulevard: 1 });
  const existing = net.chains().map(c => ({ points: c.pts, family: 0, both: true }));
  // seeds: out from the gates and the ring, and spread over the land the grid may take
  const out = (p, m) => { const d = dC(p[0], p[1]) || 1; return [C[0] + (p[0] - C[0]) * (d + m) / d, C[1] + (p[1] - C[1]) * (d + m) / d]; };
  const gateSeeds = [...gates.map(g => out(g, 70)), ...ringB.filter((_, i) => i % 2 === 0).map(p => out(p, 60))];
  for (let r = Rw + 350; r < R3; r += 300) for (let a = 0; a < Math.PI * 2; a += 260 / r) gateSeeds.push([C[0] + Math.cos(a) * r, C[1] + Math.sin(a) * r]);
  const mainL = traceStreamlines(field, { seeds: gateSeeds, dsep: [260, 210], dtest: [110, 90], step: 12, domain: gridDomain, existing, maxLines: 120, minLength: 120 }).lines;
  for (const l of mainL) { const pts = l.points; net.addPolyline(pts, { kind: KIND.main, width: 18, year: 0, grid: 1, jit: Math.round(R() * 6) }); }
  for (const e of net.edges()) { const a = net.attr[e]; if (a.grid && !a.year) { const mx = (net.x[net.a[e]] + net.x[net.b[e]]) / 2, mz = (net.z[net.a[e]] + net.z[net.b[e]]) / 2; a.year = yearAt(mx, mz, 12, a.jit ?? 0); a.paved = a.year + 5; } }
  mark('main streets', 0.36); await yieldNow();
  const existing2 = net.chains().map(c => ({ points: c.pts, family: 0, both: true }));
  // local seeds: either side of every main street, half a local spacing off it, and over the whole grid
  const localSeeds = [];
  for (const l of mainL) for (let i = 2; i + 2 < l.points.length; i += 5) { const a = l.points[i - 2], b = l.points[i + 2], t = [b[0] - a[0], b[1] - a[1]], tl = Math.hypot(...t) || 1; for (const s2 of [1, -1]) localSeeds.push([l.points[i][0] - t[1] / tl * 52 * s2, l.points[i][1] + t[0] / tl * 52 * s2]); }
  for (let r = Rw + 120; r < R3; r += 90) for (let a = 0; a < Math.PI * 2; a += 90 / r) localSeeds.push([C[0] + Math.cos(a) * r, C[1] + Math.sin(a) * r]);
  const localL = traceStreamlines(field, { seeds: localSeeds, dsep: [104, 78], dtest: [46, 34], step: 8, domain: gridDomain, existing: existing2, maxLines: 1400, minLength: 50 }).lines;
  for (const l of localL) net.addPolyline(l.points, { kind: KIND.local, width: 11, year: 0, grid: 1, jit: Math.round(R() * 8) });
  tidyNetwork(net, { reach: 40, spur: 18, attr: { kind: KIND.local, width: 11, year: 0, grid: 1 } });
  // blocks the streamlines left too big get a street across their long way (snapped to the field's directions)
  splitBigBlocks(net, { maxArea: 16000, field, domain: gridDomain, attr: { kind: KIND.local, width: 11, year: 0, grid: 1 }, passes: 4 });
  for (const e of net.edges()) { const a = net.attr[e]; if (a.grid && !a.year) { const mx = (net.x[net.a[e]] + net.x[net.b[e]]) / 2, mz = (net.z[net.a[e]] + net.z[net.b[e]]) / 2; a.year = yearAt(mx, mz, 0, a.jit ?? 4); a.paved = a.year + 8; } }
  for (const e of net.edges()) if (!net.attr[e].year) net.attr[e].year = 1850;
  mark('local streets', 0.46); await yieldNow();

  // ---------------------------------------------------------------- bridges: where main streets and old roads meet the river
  const crossWater = (p, dir, maxLen = 520) => {
    // walk from p along dir: into water and out the other side
    let inW = false, start = null;
    for (let s = 2; s < maxLen; s += 4) {
      const x = p[0] + dir[0] * s, z = p[1] + dir[1] * s, w = T.wet(x, z);
      if (w && !inW) { inW = true; start = s; }
      if (!w && inW) { const e = s + 18; return { a: [p[0] + dir[0] * Math.max(0, start - 22), p[1] + dir[1] * Math.max(0, start - 22)], b: [p[0] + dir[0] * e, p[1] + dir[1] * e], span: s - start + 40 }; }
      if (!w && !inW && s > 60) return null;
    }
    return null;
  };
  const bridges = [];
  // the old road's bridge (or bridges) first: where an old road runs over water
  for (const r of oldRoads) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      if (!T.wet(...r.pts[i + 1]) || T.wet(...r.pts[i])) continue;
      const dir = (() => { const a = r.pts[i], b = r.pts[Math.min(r.pts.length - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; })();
      const c = crossWater(r.pts[i], dir, 900); if (c && dC(...c.a) < R3 + 3000) bridges.push({ ...c, year: dC(...c.a) < Rw + 600 ? 1240 : 1600, width: 9, old: 1 });
    }
  }
  for (const n of net.nodes()) {
    if (net.degree(n) !== 1) continue;
    const e = net.adj[n][0], a = net.attr[e]; if (a.kind !== KIND.main) continue;
    const m = net.other(e, n), L = net.length(e) || 1, dir = [(net.x[n] - net.x[m]) / L, (net.z[n] - net.z[m]) / L];
    const c = crossWater([net.x[n], net.z[n]], dir); if (!c || c.span > 480) continue;
    if (bridges.some(b => Math.hypot(b.a[0] - c.a[0], b.a[1] - c.a[1]) < 450)) continue;
    bridges.push({ ...c, year: Math.max(1800, a.year + 15), width: 16 });
  }
  for (const b of bridges) { net.addSegment(b.a[0], b.a[1], b.b[0], b.b[1], { kind: KIND.main, width: b.width, year: b.year, bridge: 1 }); }
  // connect each far end into the streets there (straight on to the nearest street)
  tidyNetwork(net, { reach: 60, spur: 10, attr: { kind: KIND.main, width: 14, year: 1850 } });
  plan.bridgeSites = bridges;
  mark('bridges', 0.5); await yieldNow();

  // ---------------------------------------------------------------- rail and port (1860-1890)
  const harbour = site.harbour;
  // the station: on flat ground at the edge of the 1860 city, toward the inland old road
  // the railway leaves by the gentlest way out: the old road whose far end climbs least for its length (not toward the sea)
  const inland = oldRoads.slice().filter(r => !harbour || Math.hypot(r.p[0] - harbour[0], r.p[1] - harbour[1]) > 3000).sort((a, b) => Math.abs(T.h(...a.p)) / dC(...a.p) - Math.abs(T.h(...b.p)) / dC(...b.p))[0] ?? oldRoads[0];
  let station = null;
  if (inland) {
    const dir = (() => { const p = inland.pts.find(q => dC(q[0], q[1]) > Rw + 700) ?? inland.p; const l = dC(p[0], p[1]) || 1; return [(p[0] - C[0]) / l, (p[1] - C[1]) / l]; })();
    let bs = -Infinity;
    for (let k = 0; k < 400; k++) {
      const rr = Rw + 450 + R() * 700, a = Math.atan2(dir[1], dir[0]) + (R() - 0.5) * 1.6, x = C[0] + Math.cos(a) * rr, z = C[1] + Math.sin(a) * rr;
      if (!buildable(x, z, 0.04) || T.flood(x, z) > 0) continue;
      let flat = 0; for (let q = -60; q <= 60; q += 30) for (let w = -60; w <= 60; w += 30) flat += Math.abs(T.h(x + q, z + w) - T.h(x, z)) + (buildable(x + q, z + w, 0.06) ? 0 : 20);
      const s = -flat - Math.abs(rr - Rw - 700) * 0.01;
      if (s > bs) { bs = s; station = [x, z]; }
    }
  }
  // nowhere flat enough that way: the flattest dry ground anywhere in a band round the town
  if (!station) {
    let bs = -Infinity;
    for (let k = 0; k < 900; k++) {
      const rr = Rw + 300 + R() * 1400, a = R() * Math.PI * 2, x = C[0] + Math.cos(a) * rr, z = C[1] + Math.sin(a) * rr;
      if (!buildable(x, z, 0.08) || T.flood(x, z) > 0) continue;
      let flat = 0; for (let q = -60; q <= 60; q += 30) for (let w = -60; w <= 60; w += 30) flat += Math.abs(T.h(x + q, z + w) - T.h(x, z)) + (buildable(x + q, z + w, 0.1) ? 0 : 20);
      const s2 = -flat - Math.abs(rr - Rw - 700) * 0.01;
      if (s2 > bs) { bs = s2; station = [x, z]; }
    }
  }
  plan.station = station;
  // the main line from the station out of the region (inland), and the branch to the port
  const cityCost = { ...T.coarse, data: new Float32Array(T.coarse.data.length) };
  for (let k = 0; k < cityCost.nz; k++) for (let i = 0; i < cityCost.nx; i++) { const x = T.origin[0] + (i + 0.5) * cityCost.dx, z = T.origin[1] + (k + 0.5) * cityCost.dx; cityCost.data[k * cityCost.nx + i] = dC(x, z) < Rw + 300 ? 30 : dC(x, z) < R3 * 0.6 ? 2 : 0; }
  const railLine = (from, to, grade, year, name) => {
    const r = leastCostRoute(T.coarse, from, to, { reach: 4, maxGrade: grade, slopeWeight: 40, steepCost: 6, water: T.cwater, bridgeCost: 3, cost: cityCost });
    if (!r.ok) return null;
    const pts = resample(chaikin(simplifyLine(r.points, T.coarse.dx * 0.6), 4), 15);
    const pr = profile(pts, (x, z) => T.h(x, z), { maxGrade: grade, tunnelDepth: 12, viaduct: 14, clearance: 7, waterLevel: (x, z) => (T.wet(x, z) ? Math.max(0, T.h(x, z) + 1.5) : null) });
    const line = { name, pts, road: pr.road, kind: pr.kind, year, maxGrade: pr.maxGrade };
    plan.rails.push(line); return line;
  };
  if (station && inland) {
    const far = inland.p;
    railLine(station, far, 0.022, 1868, 'main line');
    if (harbour) {
      // the port branch ends on the quay nearest the harbour
      let q = harbour; for (let s = 0; s < 3000 && T.wet(q[0], q[1]); s += 20) q = [lerp(q[0], station[0], 0.01), lerp(q[1], station[1], 0.01)];
      railLine(station, q, 0.02, 1882, 'port branch');
    }
  }
  // the port: quays along the shore nearest the harbour water, piers out into it
  if (harbour) {
    const coastLines = (pack.coast ?? []).map(c => Array.from({ length: c.points.length / 2 }, (_, i) => [c.points[i * 2], c.points[i * 2 + 1]]));
    for (const line of coastLines) {
      const keep = line.filter(p => Math.hypot(p[0] - harbour[0], p[1] - harbour[1]) < 1100);
      if (keep.length < 6) continue;
      // contiguous runs
      let run = [];
      const flush = () => { if (run.length > 6) { const pts = resample(chaikin(simplifyLine(run, 6), 2), 10); plan.quays.push({ line: pts, top: 2.6, year: 1862 + Math.round(R() * 20) }); } run = []; };
      for (const p of line) { if (Math.hypot(p[0] - harbour[0], p[1] - harbour[1]) < 1100) run.push(p); else flush(); }
      flush();
    }
    // piers: every ~220 m along the quays, straight out into the water
    for (const q of plan.quays) {
      const L = polylineLength(q.line);
      for (let s = 110; s < L - 60; s += 220) {
        let acc = 0, i = 0; for (; i + 1 < q.line.length; i++) { const d = Math.hypot(q.line[i + 1][0] - q.line[i][0], q.line[i + 1][1] - q.line[i][1]); if (acc + d >= s) break; acc += d; }
        const a = q.line[i], b = q.line[Math.min(q.line.length - 1, i + 1)], t = [b[0] - a[0], b[1] - a[1]], tl = Math.hypot(...t) || 1;
        for (const side of [1, -1]) { const n = [-t[1] / tl * side, t[0] / tl * side], tip = [a[0] + n[0] * 160, a[1] + n[1] * 160]; if (T.wet(tip[0], tip[1]) && T.wet(a[0] + n[0] * 40, a[1] + n[1] * 40)) { plan.piers.push({ from: a, to: tip, width: 22, year: q.year + 8 }); break; } }
      }
    }
    // a road along the quays
    for (const q of plan.quays) { const back = q.line.map((p, i) => { const a = q.line[Math.max(0, i - 1)], b = q.line[Math.min(q.line.length - 1, i + 1)], t = [b[0] - a[0], b[1] - a[1]], tl = Math.hypot(...t) || 1; const n1 = [-t[1] / tl, t[0] / tl], s = T.wet(p[0] + n1[0] * 20, p[1] + n1[1] * 20) ? -1 : 1; return [p[0] + n1[0] * 18 * s, p[1] + n1[1] * 18 * s]; }); if (back.every(p => !T.wet(p[0], p[1]))) net.addPolyline(simplifyLine(back, 4), { kind: KIND.main, width: 14, year: q.year, quay: 1 }); }
  }
  // the port quarter: behind the quay road, lots for warehouses every ~70 m along it, 30-90 m back from the water; the land
  // made up to the quay's height
  plan.portLand = []; plan.portLots = [];
  for (const q of plan.quays) {
    const L = polylineLength(q.line), pts = resample(q.line, 70);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], t = [b[0] - a[0], b[1] - a[1]], tl = Math.hypot(...t) || 1, n1 = [-t[1] / tl, t[0] / tl];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], sgn = T.wet(mid[0] + n1[0] * 25, mid[1] + n1[1] * 25) ? -1 : 1, n = [n1[0] * sgn, n1[1] * sgn];
      const lot = [[a[0] + n[0] * 30, a[1] + n[1] * 30], [b[0] + n[0] * 30, b[1] + n[1] * 30], [b[0] + n[0] * 90, b[1] + n[1] * 90], [a[0] + n[0] * 90, a[1] + n[1] * 90]];
      const c = centroid(lot); if (T.wet(c[0], c[1]) || T.slope(c[0], c[1]) > 0.15 || dC(c[0], c[1]) < Rw + 60) continue;
      const poly = signedArea(lot) < 0 ? lot.slice().reverse() : lot;
      plan.portLand.push({ poly: [[a[0] + n[0] * 14, a[1] + n[1] * 14], [b[0] + n[0] * 14, b[1] + n[1] * 14], [b[0] + n[0] * 96, b[1] + n[1] * 96], [a[0] + n[0] * 96, a[1] + n[1] * 96]], top: q.top });
      plan.portLots.push({ poly, front: [poly[0], poly[1]], year: q.year + 4 + Math.round(R() * 20) });
    }
  }
  plan.harbour = harbour;
  mark('rail and port', 0.56); await yieldNow();

  // ---------------------------------------------------------------- modern: the ring road (1966-1974) and drawn highways
  const R4 = R3 * 0.82 + 500, ringPts = [];
  // each waypoint where the land is lowest and flattest within a band round the radius: the ring keeps to the valleys
  const hC = T.h(C[0], C[1]);
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2; let best = null, bs = Infinity;
    for (let r = R4 * 0.72; r <= R4 * 1.3; r += R4 * 0.04) {
      const x = C[0] + Math.cos(a) * r, z = C[1] + Math.sin(a) * r; if (!buildable(x, z, 0.25)) continue;
      const sc = T.slope(x, z) * 300 + Math.abs(T.h(x, z) - hC) * 0.25 + Math.abs(r - R4) * 0.03;
      if (sc < bs) { bs = sc; best = [x, z, a]; }
    }
    if (best) ringPts.push(best);
  }
  const hwy = (pts3, kinds, year, name) => { plan.highways.push({ name, pts: pts3.map(p => [p[0], p[2]]), road: pts3.map(p => p[1]), kind: kinds, year }); };
  // a highway keeps to its line (gentle curves, viaducts and tunnels where the land is in the way, never switchbacks); a drawn
  // one also pays for straying from the stroke
  const routeHighway = (way, year, name, closed = false, stroke = null) => {
    const all = [];
    const legs = closed ? way.length : way.length - 1;
    let cost = cityCost;
    if (stroke) { cost = { ...cityCost, data: Float32Array.from(cityCost.data) }; for (let k = 0; k < cost.nz; k++) for (let i = 0; i < cost.nx; i++) { const x = T.origin[0] + (i + 0.5) * cost.dx, z = T.origin[1] + (k + 0.5) * cost.dx; cost.data[k * cost.nx + i] += Math.min(6, distToPolyline(x, z, stroke).d / 120); } }
    for (let k = 0; k < legs; k++) {
      const a = way[k], b = way[(k + 1) % way.length];
      const r = leastCostRoute(T.coarse, a, b, { reach: 4, maxGrade: 0.05, slopeWeight: 8, steepCost: 2.4, water: T.cwater, bridgeCost: 5, cost });
      if (!r.ok) continue;
      all.push(...(all.length ? r.points.slice(1) : r.points));
    }
    if (all.length < 3) return null;
    if (closed) all.push(all[0]);
    const pts = resample(chaikin(simplifyLine(all, T.coarse.dx * 0.7), 4), 15);
    const pr = profile(pts, (x, z) => T.h(x, z), { maxGrade: 0.05, tunnelDepth: 14, viaduct: 12, clearance: 9, waterLevel: (x, z) => (T.wet(x, z) ? Math.max(0, T.h(x, z) + 1.5) : null) });
    hwy(pts.map((p, i) => [p[0], pr.road[i], p[1]]), pr.kind, year, name);
    return pts;
  };
  // a whole ring if the land goes round; an arc from shore to shore if the sea breaks it (the widest gap left open)
  if (ringPts.length >= 5) {
    let gap = 0, gi = 0;
    for (let k = 0; k < ringPts.length; k++) { const a0 = ringPts[k][2], a1 = ringPts[(k + 1) % ringPts.length][2] + (k + 1 === ringPts.length ? Math.PI * 2 : 0); if (a1 - a0 > gap) { gap = a1 - a0; gi = k; } }
    if (gap > Math.PI * 2 / 16 * 2.5) {
      // an arc: its two ends run on to the nearest old road (a junction there), not into the hills
      const way = [...ringPts.slice(gi + 1), ...ringPts.slice(0, gi + 1)].map(p => [p[0], p[1]]);
      const join = p => { let best = null, bd = 2500; for (const r of oldRoads) for (const q of r.pts) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd && dC(q[0], q[1]) > R3 * 0.7) { bd = d; best = q; } } return best; };
      const a = join(way[0]), b = join(way[way.length - 1]);
      routeHighway([...(a ? [a] : []), ...way, ...(b ? [b] : [])], 1971, 'ring road', false);
    }
    else routeHighway(ringPts.map(p => [p[0], p[1]]), 1971, 'ring road', true);
  }
  for (const [k, stroke] of (settings.highways ?? []).entries()) {
    const way = resample(stroke, Math.max(200, polylineLength(stroke) / 8));
    routeHighway(way, settings.highwayYear ?? 1995, `highway ${k + 1}`, false, stroke);
  }
  // highways join the streets where they cross main streets (junctions); local streets under them stop short
  const hwNear = (x, z, r) => plan.highways.some(h => distToPolyline(x, z, h.pts).d < r);
  for (const e of net.edges()) { const a = net.attr[e]; if (a.kind === KIND.local && !a.old) { const mx = (net.x[net.a[e]] + net.x[net.b[e]]) / 2, mz = (net.z[net.a[e]] + net.z[net.b[e]]) / 2; if (hwNear(mx, mz, 16)) net.attr[e] = { ...a, until: plan.highways.find(h => distToPolyline(mx, mz, h.pts).d < 16)?.year ?? 1971 }; } }
  mark('ring road', 0.62); await yieldNow();

  // ---------------------------------------------------------------- suburbs: rule-grown along the ring and the old roads
  const R5 = R4 + 1500;
  const subDomain = (x, z) => { const d = dC(x, z); return d > R3 * 0.92 && d < R5 && buildable(x, z, 0.16) && T.flood(x, z) <= 0 && !hwNear(x, z, 30) && !(station && Math.hypot(x - station[0], z - station[1]) < 250) && !(harbour && Math.hypot(x - harbour[0], z - harbour[1]) < 900); };
  const subSeeds = [];
  for (const r of oldRoads) for (const p of r.pts) { const d = dC(p[0], p[1]); if (d > R3 * 0.95 && d < R5 - 200 && R() < 0.08) { const i = r.pts.indexOf(p), b = r.pts[Math.min(r.pts.length - 1, i + 1)], ang = Math.atan2(b[1] - p[1], b[0] - p[0]); subSeeds.push({ x: p[0], z: p[1], angle: ang + Math.PI / 2 }, { x: p[0], z: p[1], angle: ang - Math.PI / 2 }); } }
  for (const h of plan.highways) for (let i = 0; i < h.pts.length; i += 14) { const p = h.pts[i], b = h.pts[Math.min(h.pts.length - 1, i + 1)], ang = Math.atan2(b[1] - p[1], b[0] - p[0]); for (const s of [1, -1]) { const q = [p[0] + Math.cos(ang + s * Math.PI / 2) * 45, p[1] + Math.sin(ang + s * Math.PI / 2) * 45]; if (subDomain(q[0], q[1])) subSeeds.push({ x: q[0], z: q[1], angle: ang + s * Math.PI / 2 }); } }
  growStreets(net, { seeds: subSeeds, rule: 'suburb', segment: 42, blockLength: 115, branch: 0.55, snap: 14, domain: subDomain, maxSegments: 2600, kind: KIND.local, width: 9, year: 1955, seed: seed + 3, deadEnds: 0.05 });
  for (const e of net.edges()) { const a = net.attr[e]; if (a.year === 1955 && !a.suburb) { const mx = (net.x[net.a[e]] + net.x[net.b[e]]) / 2, mz = (net.z[net.a[e]] + net.z[net.b[e]]) / 2; a.year = Math.round(1950 + clamp((dC(mx, mz) - R3) / (R5 - R3), 0, 1) * 62); a.paved = a.year; a.suburb = 1; } }
  // worn paths that later streets cut across were gone before those streets came: drop them (the network stays planar)
  for (const [e, f] of net.crossings()) {
    const A = net.attr[e], B = net.attr[f]; if (!A || !B) continue;
    const old = (A.until ?? 1e9) <= (B.year ?? 0) ? e : (B.until ?? 1e9) <= (A.year ?? 0) ? f : -1;
    if (old >= 0 && net.attr[old].kind === KIND.path) net.removeEdge(old);
  }
  mark('suburbs', 0.7); await yieldNow();

  // ---------------------------------------------------------------- blocks, lots and what stands on them
  const zoneAt = settings.zones ? (x, z) => { const Z = settings.zones; const i = Math.floor((x - Z.origin[0]) / Z.dx), k = Math.floor((z - Z.origin[1]) / Z.dx); return i >= 0 && k >= 0 && i < Z.nx && k < Z.nz ? Z.data[k * Z.nx + i] : 0; } : () => 0;
  plan.zoneAt = zoneAt;
  const access = betweenness(net, { samples: 120, seed });
  let amax = 0; for (const e of net.edges()) amax = Math.max(amax, access.edge[e]);
  const railNear = (x, z) => Math.min(...plan.rails.map(r => distToPolyline(x, z, r.pts).d), 1e9);
  const quayNear = (x, z) => Math.min(...plan.quays.map(q => distToPolyline(x, z, q.line).d), 1e9);
  const downwind = (x, z) => ((x - C[0]) * wind[0] + (z - C[1]) * wind[1]) / (dC(x, z) || 1);
  const blocks = net.blocks({ minArea: 250 });
  // the market square: the most compact old-town block of a fair size nearest the centre (one, not every small block)
  let squareBi = -1;
  { let best = -Infinity; blocks.forEach((b, bi) => { const [cx, cz] = centroid(b.poly), d = dC(cx, cz); if (d > 160 || b.area < 1500 || b.area > 9000 || !inWall(cx, cz)) return; const r = minAreaRect(b.poly), compact = b.area / Math.max(1, 4 * r.hl * r.hw), sc = compact * 2 - d / 80 - Math.abs(b.area - 4000) / 4000; if (compact > 0.6 && sc > best) { best = sc; squareBi = bi; } }); }
  const squarePoly = squareBi >= 0 ? (inset(blocks[squareBi].poly, 3.4)[0] ?? blocks[squareBi].poly) : null;
  plan.blockCount = blocks.length; plan.gridBlocks = []; plan.insides = [];
  let lotId = 0;
  const valueOfLot = (cx, cz, e, year) => {
    const acc = e >= 0 ? Math.log1p(access.edge[e]) / Math.log1p(amax) : 0;
    const centre = Math.exp(-dC(cx, cz) / 1400) + (station ? 0.5 * Math.exp(-Math.hypot(cx - station[0], cz - station[1]) / 500) * (year > 1870 ? 1 : 0) : 0);
    const waterView = Math.exp(-T.F.riverDist[T.idx(cx, cz)] / 250) * 0.5 + Math.exp(-Math.abs(T.F.coastDist[T.idx(cx, cz)]) / 350) * 0.5;
    const view = clamp((T.h(cx, cz) - suit.meanH[T.idx(cx, cz)]) / 30, 0, 1);
    const slopeP = clamp(T.slope(cx, cz) / 0.15, 0, 1), floodP = T.flood(cx, cz) > 0 && year > 1950 ? 0.25 : 0;
    const nuis = (year > 1868 ? Math.exp(-railNear(cx, cz) / 120) * 0.35 : 0) + (year > 1970 ? Math.exp(-Math.min(...plan.highways.map(h => distToPolyline(cx, cz, h.pts).d), 1e9) / 90) * 0.3 : 0);
    return clamp(0.38 * acc + 0.3 * centre + 0.12 * waterView + 0.1 * view + 0.1 - 0.12 * slopeP - floodP - nuis, 0, 1);
  };
  const inBlock = new Set(); for (const b of blocks) if (b.area <= 400000) for (const e of b.edges) inBlock.add(e);
  for (const [bi, b] of blocks.entries()) {
    if (bi % 200 === 0) { onProgress(0.7 + 0.12 * bi / blocks.length, 'lots'); await yieldNow(); }
    const [cx, cz] = centroid(b.poly), d = dC(cx, cz);
    // the street round it: the block's oldest and newest edges, its busiest edge
    let yMax = 0, yMin = 1e9, best = -1, bacc = -1, kindMax = 0, untilMin = 1e9;
    for (const e of b.edges) { const a = net.attr[e]; yMax = Math.max(yMax, a.year ?? 0); yMin = Math.min(yMin, a.year ?? 0); kindMax = Math.max(kindMax, a.kind); if (a.until) untilMin = Math.min(untilMin, a.until); if (access.edge[e] > bacc) { bacc = access.edge[e]; best = e; } }
    const old = inWall(cx, cz), village = old && b.edges.some(e => net.attr[e].worn);
    const layer = old ? 'old' : d < R3 * 0.98 && net.attr[b.edges[0]].kind !== undefined && b.edges.some(e => net.attr[e].grid || net.attr[e].boulevard) ? 'grid' : b.edges.some(e => net.attr[e].suburb) ? 'suburb' : b.edges.some(e => net.attr[e].quay) ? 'port' : 'edge';
    if (b.area > 400000 || (layer === 'edge' && b.area > 120000)) { (plan.openBlocks ??= []).push({ id: bi, poly: b.poly, area: b.area, edges: b.edges, year: yMax, layer }); continue; }   // fields and open country (kept for the modern estates)
    // the church takes a whole old-town block near the market (once)
    if (old && !plan.churchBlock && bi !== squareBi && b.area > 1400 && b.area < 9000 && dC(cx, cz) > 50 && dC(cx, cz) < 230) {
      let hw0 = 0; for (const e of b.edges) hw0 = Math.max(hw0, (net.attr[e].width ?? 6) / 2);
      const poly = inset(b.poly, hw0 + 1)[0];
      if (poly) { let fr = null, fd = Infinity; for (let q = 0; q < poly.length; q++) { const a = poly[q], c = poly[(q + 1) % poly.length], m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], d = dC(m[0], m[1]); if (d < fd && Math.hypot(c[0] - a[0], c[1] - a[1]) > 12) { fd = d; fr = [a, c]; } } plan.churchBlock = { poly, front: fr }; continue; }
    }
    const zone = zoneAt(cx, cz);
    const isSquare = bi === squareBi;
    if (isSquare) { plan.squares.push({ poly: squarePoly, year: 1300 }); continue; }
    const park = zone === 4 || (!zone && layer === 'grid' && T.flood(cx, cz) > 0.6 && T.F.riverDist[T.idx(cx, cz)] < 300 && hash01(seed, bi, 3) < 0.7);
    if (park) { plan.parks.push({ poly: inset(b.poly, 6)[0] ?? b.poly, year: Math.max(1870, yMax + 10) }); continue; }
    const avail = Math.max(yMin, yMax - 25);
    // lots start at the street's edge: the block drawn in by its widest street's half width (blocks are traced on centrelines)
    let halfW = 0; for (const e of b.edges) halfW = Math.max(halfW, (net.attr[e].width ?? 8) / 2);
    const kerbPoly = inset(b.poly, halfW + 0.9)[0];
    if (!kerbPoly) continue;
    // industry takes whole blocks: by the railway or the quays, on the downwind side
    const industrial = industrialBlock({ layer, zone, rail: railNear(cx, cz), quay: quayNear(cx, cz), river: T.F.riverDist[T.idx(cx, cz)], down: downwind(cx, cz), flood: T.flood(cx, cz), dC: d, Rw, h: hash01(seed, bi, 7) });   // (economy/zoning.js)
    // lots: narrow and deep in the old town, wider in the grid, boxes in the suburbs and the port
    const strips = layer === 'old' ? stripParcels(kerbPoly, { depth: 15, width: [5, 8.5], seed: seed + bi, simplify: 0.4 })
      : layer === 'grid' && !industrial ? stripParcels(kerbPoly, { depth: 15 + 4 * hash01(seed, bi, 1), width: [9, 15], seed: seed + bi, simplify: 0.5 }) : null;
    // the insides: gardens and courtyards (kept clear of wild trees from when the block fills), with trees of their own
    if (strips) for (const q of strips.inner) {
      const A = signedArea(q);
      plan.insides.push({ poly: q, year: avail + 15 });
      if (A < 400) continue;
      const box = minAreaRect(q), nT = Math.min(14, Math.floor(A / 260));
      for (let t = 0; t < nT * 3 && t < 60; t++) { const x = box.cx + (R() - 0.5) * 2 * box.hl * box.ux - (R() - 0.5) * 2 * box.hw * box.uz, z = box.cz + (R() - 0.5) * 2 * box.hl * box.uz + (R() - 0.5) * 2 * box.hw * box.ux; if (pointInPolygon(x, z, q) && distToPolyline(x, z, q, true).d > 3) plan.trees.push([x, z, avail + 20 + Math.round(R() * 40), 3]); }
    }
    const lotsOf = strips ? strips.lots
      : layer === 'port' || zone === 3 || industrial ? obbParcels(kerbPoly, { maxArea: 4000, minWidth: 30, seed: seed + bi }).lots
      : obbParcels(kerbPoly, { maxArea: 750, minWidth: 16, seed: seed + bi }).lots;
    if (layer === 'grid' && zone !== 1 && zone !== 3 && b.area > 2500) {
      const poly = inset(b.poly, halfW + 0.4)[0];
      if (poly) { let fr = null, fl = 0; for (let k = 0; k < poly.length; k++) { const a = poly[k], c = poly[(k + 1) % poly.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L > fl) { fl = L; fr = [a, c]; } } plan.gridBlocks.push({ id: bi, poly, front: fr, area: signedArea(poly), cx, cz, zone, until: untilMin < 1e9 ? untilMin : undefined, value: y => valueOfLot(cx, cz, best, y) }); }
    }
    for (const l of lotsOf) {
      if (!l.front || l.area < 40) continue;
      l.onSquare = !!squarePoly && distToPolyline(...centroid(l.poly), squarePoly, true).d < 22;
      const [lx, lz] = centroid(l.poly);
      if (!buildable(lx, lz, 0.3)) continue;
      // the street it fronts: the block edge nearest its frontage midpoint
      const fm = [(l.front[0][0] + l.front[1][0]) / 2, (l.front[0][1] + l.front[1][1]) / 2];
      let fe = best, fd = Infinity; for (const e of b.edges) { const q = distToSegment(fm[0], fm[1], [net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]); if (q.d < fd) { fd = q.d; fe = e; } }
      const fa = net.attr[fe];
      plan.lots.push({ id: lotId++, poly: l.poly, front: l.front, area: l.area, layer: industrial ? 'industry' : layer, block: bi, from: Math.max(avail, fa.year ?? avail), until: untilMin < 1e9 ? untilMin : undefined, zone, street: fe, kind: fa.kind, cx: lx, cz: lz, corner: !!l.corner, onSquare: !!l.onSquare, village, rail: railNear(lx, lz), quay: quayNear(lx, lz), down: downwind(lx, lz), value: (y) => valueOfLot(lx, lz, fe, y) });
    }
  }
  // streets that enclose no block (dead ends on a hillside, a road out of town): houses along them, both sides, where there
  // is room (ribbon development)
  {
    const lotPts = new PointGridLite(20); for (const l of plan.lots) lotPts.add(l.cx, l.cz);
    const sameStreet = (p, q) => p.kind === q.kind && Math.abs((p.width ?? 0) - (q.width ?? 0)) < 0.5;
    for (const ch of net.chains(sameStreet)) {
      const a = ch.attr; if (a.bridge || a.kind < KIND.local || a.kind > KIND.main || a.old || ch.edges.every(e => inBlock.has(e))) continue;
      const own = new Set(ch.edges), pts = resample(ch.pts, 2), Ltot = polylineLength(ch.pts); if (Ltot < 15) continue;
      const far = a.suburb || dC(...ch.pts[0]) > R3, W = far ? 18 : 11, D = far ? 30 : 18;
      // stations along the chain every W metres: the lot's front from there to W metres on
      let acc = 0, last = -Infinity;
      for (let i = 1; i < pts.length; i++) {
        acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (acc - last < W || acc < 3 || acc > Ltot - W - 2) continue;
        const j = Math.min(pts.length - 1, i + Math.round(W / 2)), p0 = pts[i], p1 = pts[j], tl = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (tl < W * 0.7) continue;
        const e = ch.edges[Math.min(ch.edges.length - 1, Math.floor((i / pts.length) * ch.edges.length))];
        if (inBlock.has(e)) continue;
        last = acc;
        const t = [(p1[0] - p0[0]) / tl, (p1[1] - p0[1]) / tl], n = [-t[1], t[0]];
        for (const side of [1, -1]) {
          const off = a.width / 2 + 1.5, o = [p0[0] + n[0] * off * side, p0[1] + n[1] * off * side];
          const lot = [o, [o[0] + t[0] * W, o[1] + t[1] * W], [o[0] + t[0] * W + n[0] * D * side, o[1] + t[1] * W + n[1] * D * side], [o[0] + n[0] * D * side, o[1] + n[1] * D * side]];
          const poly = signedArea(lot) < 0 ? lot.slice().reverse() : lot, c = centroid(poly);
          if (!poly.every(p => buildable(p[0], p[1], 0.3)) || (T.flood(c[0], c[1]) > 1.5 && a.year > 1950)) continue;
          if (lotPts.near(c[0], c[1], Math.min(W, D) * 0.9)) continue;
          // clear of every other street
          if (poly.some(p => { const q = net.nearestEdge(p[0], p[1], off - 0.5); return q.edge >= 0 && !own.has(q.edge); })) continue;
          if ((() => { const q = net.nearestEdge(c[0], c[1], D / 2 + 3); return q.edge >= 0 && !own.has(q.edge); })()) continue;
          lotPts.add(c[0], c[1]);
          const front = side > 0 ? [lot[0], lot[1]] : [lot[1], lot[0]], layer = far ? 'suburb' : 'grid';
          plan.lots.push({ id: lotId++, poly, front, area: W * D, layer, block: -1, from: a.year ?? 1850, zone: zoneAt(c[0], c[1]), street: e, kind: a.kind, cx: c[0], cz: c[1], corner: false, village: false, rail: railNear(c[0], c[1]), quay: quayNear(c[0], c[1]), down: downwind(c[0], c[1]), value: (y) => valueOfLot(c[0], c[1], e, y), ribbon: 1 });
        }
      }
    }
  }
  // corridors: what stands within a railway's or a highway's reach comes down the year it is built (nothing is built there after)
  const corridors = [...plan.rails.map(r => ({ pts: r.pts, kind: r.kind, year: r.year, reach: (r.name === 'main line' ? 6 : 3.5) + 4 })), ...plan.highways.map(h => ({ pts: h.pts, kind: h.kind, year: h.year, reach: 13 + 5 }))];
  for (const c of corridors) { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of c.pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } c.box = [x0 - 60, z0 - 60, x1 + 60, z1 + 60]; }
  for (const l of plan.lots) {
    for (const c of corridors) {
      if (l.cx < c.box[0] || l.cx > c.box[2] || l.cz < c.box[1] || l.cz > c.box[3]) continue;
      // (underground in a tunnel, or high on a bridge over the lot, the line takes nothing)
      const q = distToPolyline(l.cx, l.cz, c.pts); if (q.d > 80) continue;
      const k = c.kind[q.i] ?? 0; if (k === 2) continue;
      if (l.poly.some(p => distToPolyline(p[0], p[1], c.pts).d < c.reach) || q.d < c.reach || crossesLot(c, l.poly)) l.clear = Math.min(l.clear ?? 1e9, c.year);
    }
  }
  mark('lots', 0.82); await yieldNow();
  assignBuildings(plan, { C, R, seed, station, harbour, Rw, R3, zoneAt, T });
  retireVillage(plan);
  {
    const keep = [];
    for (const b of plan.buildings) {
      if (!b.lot) { keep.push(b); continue; }
      const [bx, bz] = centroid(b.lot); let clear = 1e9;
      for (const c of corridors) {
        if (bx < c.box[0] || bx > c.box[2] || bz < c.box[1] || bz > c.box[3]) continue;
        const q = distToPolyline(bx, bz, c.pts); if (q.d > 150 || (c.kind[q.i] ?? 0) === 2) continue;
        if (q.d < c.reach || b.lot.some(p => { const r = distToPolyline(p[0], p[1], c.pts); return r.d < c.reach && (c.kind[r.i] ?? 0) !== 2; }) || crossesLot(c, b.lot)) clear = Math.min(clear, c.year);
      }
      if (b.born >= clear) continue;
      if (clear < 1e9) b.died = Math.min(b.died ?? 1e9, clear);
      keep.push(b);
    }
    plan.buildings = keep;
  }
  // last: no building on a street standing at the same time (spurs and stubs no block outline knew of); landmarks stay
  {
    const keep = [], LAND = new Set(['church', 'market', 'station']);
    for (const b of plan.buildings) {
      // (village cottages stay: each villager's worn path starts at their own door, through their own garden)
      if (!b.lot || LAND.has(b.type) || b.village) { keep.push(b); continue; }
      const pts = [...b.lot, ...b.lot.map((p, i) => { const q = b.lot[(i + 1) % b.lot.length]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; })];
      let bad = false;
      for (const p of pts) {
        for (const e of net.edgesNear(p[0] - 14, p[1] - 14, p[0] + 14, p[1] + 14)) {
          const a = net.attr[e]; if (a.kind < KIND.local || a.bridge || (a.until ?? 1e9) <= b.born || (a.year ?? 0) >= (b.died ?? 1e9)) continue;
          if (distToSegment(p[0], p[1], [net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]).d < a.width / 2 - 0.3) { bad = true; break; }
        }
        if (bad) break;
      }
      if (!bad) keep.push(b);
    }
    plan.droppedOnStreets = plan.buildings.length - keep.length;
    plan.buildings = keep;
  }
  // the great fire, its rebuild, stations, later fires (before the economy, which reads plan.fire.great.rebuilt)
  planFires(plan, { net, blocks, C, seed, inWall, squareBi, gridAngle, valueOfLot, KIND, buildable });
  // the economy (resources, chains by era, works and their reuse, jobs pulling housing, shops by footfall)
  // (the economy drops the buildings that never stood: the fire's records, kept by building index, are mapped through the same map)
  await planEconomy(plan, pack, { T, C, seed, R3, Rw, station, harbour, buildable, yieldNow, reindex: map => reindexFire(plan.fire, map) });
  // the airfields by era (siting, runways and buildings, safeguarding, reuse, noise and zoning)
  try { planAir(plan, pack, { T, C, seed, KIND }); } catch (e) { console.warn('air', e); plan.air = null; }
  mark('buildings', 0.9); await yieldNow();
  // trees on the boulevards and main streets, lamps along the streets
  for (const e of net.edges()) {
    const a = net.attr[e]; if (a.bridge) continue;
    const ax = net.x[net.a[e]], az = net.z[net.a[e]], bx = net.x[net.b[e]], bz = net.z[net.b[e]], L = net.length(e); if (L < 1) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
    if (a.kind === KIND.main && (a.boulevard || a.grid)) for (let s = 6; s < L - 4; s += 11) for (const side of [1, -1]) plan.trees.push([ax + tx * s + nx * side * (a.width / 2 - 1.2), az + tz * s + nz * side * (a.width / 2 - 1.2), Math.max(1870, a.year + 5), 1]);
    if (a.kind >= KIND.local) for (let s = 10 + hash01(e, 1) * 10; s < L - 4; s += 32) { const side = (Math.floor(s / 32) % 2) ? 1 : -1; plan.lamps.push([ax + tx * s + nx * side * (a.width / 2 + 0.6), az + tz * s + nz * side * (a.width / 2 + 0.6), Math.max(1840, a.year), -nx * side, -nz * side, a.until ?? 1e9]); }
  }
  // churchyards: a church's lot round it is grass with a few trees, from the first church's year (the rebuilt church after
  // the great fire stands on the same lot): not one sheet of cobbles with the market's. Their trees keep 4 m off the church.
  for (const b of plan.buildings) {
    if (b.type !== 'church' || !b.lot || plan.parks.some(q => q.churchyard && q.lot0 === b.lot[0].join())) continue;
    const poly = inset(b.lot, 1.2)[0]; if (!poly) continue;
    const fp = buildBuildings([{ ...b, id: 0 }], { ground: () => 0 }).footprints.map(f => f.poly);
    const yard = { poly, year: Math.min(...plan.buildings.filter(c => c.type === 'church' && c.lot?.[0].join() === b.lot[0].join()).map(c => c.born)), churchyard: 1, lot0: b.lot[0].join() };
    plan.parks.push(yard);
    const box = minAreaRect(poly); let n = Math.round(Math.min(14, Math.abs(signedArea(poly)) / 260));
    for (let k = 0; k < 60 && n > 0; k++) {
      const x = box.cx + (hash01(seed, k, 801) - 0.5) * 2 * box.hl * box.ux - (hash01(seed, k, 802) - 0.5) * 2 * box.hw * box.uz, z = box.cz + (hash01(seed, k, 801) - 0.5) * 2 * box.hl * box.uz + (hash01(seed, k, 802) - 0.5) * 2 * box.hw * box.ux;
      if (!pointInPolygon(x, z, poly) || fp.some(f => pointInPolygon(x, z, f) || distToPolyline(x, z, f, true).d < 4)) continue;
      plan.trees.push([x, z, yard.year + 20 + Math.round(hash01(seed, k, 803) * 30), 2]); if (--n <= 0) break;
    }
  }
  for (const p of plan.parks) { if (p.churchyard) continue; const box = minAreaRect(p.poly); for (let k = 0; k < Math.min(400, signedArea(p.poly) / 220); k++) { const x = box.cx + (R() - 0.5) * 2 * box.hl * box.ux - (R() - 0.5) * 2 * box.hw * box.uz, z = box.cz + (R() - 0.5) * 2 * box.hl * box.uz + (R() - 0.5) * 2 * box.hw * box.ux; if (pointInPolygon(x, z, p.poly)) plan.trees.push([x, z, p.year + Math.round(R() * 15), 2]); } }
  plan.value = valueGrid(plan, T, C, 2020);
  plan.times = times;
  mark('done', 1);
  return plan;
}

// does a line (in the open: not in a tunnel) run through a lot, or within its reach of the lot's edges?
function crossesLot(c, poly) {
  for (let i = 0; i < c.pts.length; i++) {
    if ((c.kind[i] ?? 0) === 2) continue;
    const p = c.pts[i]; if (pointInPolygon(p[0], p[1], poly) || distToPolyline(p[0], p[1], poly, true).d < c.reach) return true;
  }
  return false;
}
// points in a grid, for quick 'anything within r?' tests
class PointGridLite {
  constructor(cell) { this.c = cell; this.m = new Map(); }
  k(i, j) { return (i + 32768) * 65536 + (j + 32768); }
  add(x, z) { const k = this.k(Math.floor(x / this.c), Math.floor(z / this.c)); let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(x, z); }
  near(x, z, r) { const i0 = Math.floor((x - r) / this.c), i1 = Math.floor((x + r) / this.c), j0 = Math.floor((z - r) / this.c), j1 = Math.floor((z + r) / this.c); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = this.m.get(this.k(i, j)); if (l) for (let q = 0; q < l.length; q += 2) if ((l[q] - x) ** 2 + (l[q + 1] - z) ** 2 < r * r) return true; } return false; }
}

// Streets across blocks bigger than maxArea: through the block's centroid, across its long axis (or along the nearest of
// the tensor field's directions to that), from edge to edge; repeated a few passes.
function splitBigBlocks(net, { maxArea, field, domain, attr, passes = 3, wander = 0, rand = Math.random }) {
  for (let pass = 0; pass < passes; pass++) {
    let added = 0;
    for (const b of net.blocks({ minArea: maxArea })) {
      const [cx, cz] = centroid(b.poly); if (!domain(cx, cz) || !pointInPolygon(cx, cz, b.poly)) continue;
      const box = minAreaRect(b.poly);
      let dir = [-box.uz, box.ux];
      if (wander) { const a = Math.atan2(dir[1], dir[0]) + (rand() - 0.5) * 2 * wander; dir = [Math.cos(a), Math.sin(a)]; }
      if (field) { const [ex, ez] = field.dir(cx, cz, 0); const cands = [[ex, ez], [-ez, ex]]; dir = cands.reduce((best, c) => (Math.abs(c[0] * dir[0] + c[1] * dir[1]) > Math.abs(best[0] * dir[0] + best[1] * dir[1]) ? c : best)); }
      const far = 2 * Math.hypot(box.hl, box.hw) + 10, a = [cx - dir[0] * far, cz - dir[1] * far], b2 = [cx + dir[0] * far, cz + dir[1] * far];
      const hits = []; for (let i = 0; i < b.poly.length; i++) { const q = segIntersect(a, b2, b.poly[i], b.poly[(i + 1) % b.poly.length]); if (q) hits.push(q.t); }
      const below = hits.filter(t => t < 0.5).sort((x, y) => y - x), above = hits.filter(t => t > 0.5).sort((x, y) => x - y);
      if (!below.length || !above.length) continue;
      const p0 = [a[0] + (b2[0] - a[0]) * below[0], a[1] + (b2[1] - a[1]) * below[0]], p1 = [a[0] + (b2[0] - a[0]) * above[0], a[1] + (b2[1] - a[1]) * above[0]];
      if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 30) continue;
      net.addSegment(p0[0], p0[1], p1[0], p1[1], { ...attr }); added++;
    }
    if (!added) break;
  }
}

// What each lot gets over the centuries, by its layer, its value, the era and any painted zone.
function assignBuildings(plan, { C, R, seed, station, harbour, Rw, R3, zoneAt, T }) {
  const B = plan.buildings, lots = plan.lots;
  const st = (wall, roof, win) => styleOf(WALL[wall], ROOFS[roof], WINDOWS[win]);
  const h = (k, s) => hash01(seed, k, s);
  // landmarks first: the church on the biggest old-town lot near the centre; the station; a grid church
  const near = (pt, r, f = () => true) => lots.filter(l => !l.taken && Math.hypot(l.cx - pt[0], l.cz - pt[1]) < r && f(l)).sort((a, b) => b.area - a.area);
  if (plan.churchBlock) B.push({ type: 'church', lot: plan.churchBlock.poly, front: plan.churchBlock.front, born: 1215, died: 1e9, style: st('stone', 'slate', 'church'), seed: 1, use: 'civic', floor: 11 });
  const sq = plan.squares[0];
  // a market hall on one side of the square (open arcades below, a hall above), the rest of the square left for the stalls
  if (sq) B.push({ type: 'market', lot: sq.poly, front: null, born: 1460, died: 1e9, style: st('stone', 'tile', 'hall'), seed: 2, use: 'civic', hallWidth: 22, hallDepth: 11, floor: 8 });
  if (station) {
    // the station takes a big lot near where the rail ends, or gets its own
    const sl = near(station, 260, l => l.area > 1500)[0];
    if (sl) { sl.taken = 1; B.push({ type: 'station', lot: sl.poly, front: sl.front, born: 1872, died: 1e9, style: st('sandstone', 'slate', 'hall'), seed: 3, use: 'civic', lot0: sl.id }); }
  }
  // the village's houses: a cottage in its garden at each place the walkers came from, facing the nearest path, until the
  // town's houses fill the ground (the first row house built near it)
  for (const [k, p] of plan.village.houses.entries()) {
    let best = null, bd = 40;
    for (const e of plan.net.edges()) { const a = plan.net.attr[e]; if (!a.worn && !a.old) continue; const q = distToSegment(p.x, p.z, [plan.net.x[plan.net.a[e]], plan.net.z[plan.net.a[e]]], [plan.net.x[plan.net.b[e]], plan.net.z[plan.net.b[e]]]); if (q.d < bd) { bd = q.d; best = q; } }
    const t = best ? [p.x - best.x, p.z - best.z] : [1, 0], tl = Math.hypot(...t) || 1, n = [t[0] / tl, t[1] / tl], u = [-n[1], n[0]];
    const o = best ? [best.x + n[0] * 3, best.z + n[1] * 3] : [p.x, p.z];
    const lot = [[o[0] - u[0] * 9, o[1] - u[1] * 9], [o[0] + u[0] * 9, o[1] + u[1] * 9], [o[0] + u[0] * 9 + n[0] * 24, o[1] + u[1] * 9 + n[1] * 24], [o[0] - u[0] * 9 + n[0] * 24, o[1] - u[1] * 9 + n[1] * 24]];
    plan.village.lots = plan.village.lots ?? []; plan.village.lots.push(lot);
    B.push({ type: 'cottage', lot, front: [lot[0], lot[1]], born: Math.round(1052 + h(k, 9) * 46), died: 1e9, style: st(h(k, 4) < 0.6 ? 'timber' : 'stone', 'thatch', 'cottage'), storeys: 1, seed: 5000 + k, use: 'home', village: 1 });
  }
  const gc = near([C[0] + (R3 * 0.45), C[1]], 900, l => l.layer === 'grid' && l.area > 600)[0];
  if (gc) { gc.taken = 1; B.push({ type: 'church', lot: gc.poly, front: gc.front, born: 1858, died: 1e9, style: st('darkbrick', 'slate', 'church'), seed: 4, use: 'civic', lot0: gc.id }); }

  // the modern era's demand: offices where land is worth most. Growth (growLandUse) over whole grid blocks, 1955-2020: a
  // block chosen is assembled into one site, its houses come down, a podium and a tower go up (taller as the century goes on)
  const GB = plan.gridBlocks;
  const growth = growLandUse({
    lots: GB.map((b, i) => ({ i, area: b.area, from: 1955, until: b.until, zone: b.zone === 2 || b.zone === 5 ? 'office' : undefined })),
    uses: ['office'],
    score: (lot, u, y) => GB[lot.i].value(y),
    demand: (u, y) => 40000 + Math.pow(Math.max(0, y - 1955), 1.7) * 1400,   // (Math.pow: deterministic in the worker; ** is not)
    storeys: (lot, u, v, y) => 8 + v * v * (y > 1985 ? 46 : 22),
    coverage: () => 0.3, start: 1955, end: 2020, step: 5, minAge: 25, rebuildFactor: 1.8,
  });
  const towerAt = new Map();   // block id -> the year its houses come down
  GB.forEach((b, i) => {
    const hst = growth.history[i]; if (!hst.length) return;
    towerAt.set(b.id, hst[0].year);
    // the tower rises from the block's courtyard; modern office blocks replace the houses along its streets
    const core = inset(b.poly, 17)[0], site = core && signedArea(core) > 700 ? core : b.poly;
    let fr = null, fl = 0; for (let q = 0; q < site.length; q++) { const a = site[q], c = site[(q + 1) % site.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L > fl) { fl = L; fr = [a, c]; } }
    for (const [k, o] of hst.entries()) {
      const glass = h(b.id, k) < 0.65;
      B.push({ type: 'tower', lot: site, front: fr, born: o.year, died: hst[k + 1]?.year ?? 1e9, style: st('concrete', 'flat', 'office'), towerStyle: st(glass ? 'glass' : 'concrete', 'flat', glass ? 'curtain' : 'office'), storeys: Math.round(o.storeys), floor: 3.7, podium: 2, podiumDepth: 80, use: 'office', seed: 9000 + b.id * 7 + k });
    }
  });
  for (const [k, pl] of (plan.portLots ?? []).entries()) {
    const r = () => h(k, 77 + Math.floor(R() * 1e6));
    B.push({ type: 'shed', lot: pl.poly, front: pl.front, born: pl.year, died: r() < 0.3 ? Math.round(1975 + r() * 30) : 1e9, style: st(r() < 0.7 ? 'brick' : 'darkbrick', r() < 0.5 ? 'slate' : 'metal', 'industrial'), height: 10 + r() * 6, seed: 7000 + k, use: 'industry' });
  }
  for (const l of lots) {
    if (l.taken) continue;
    const r = () => h(l.id, Math.floor(R() * 1e6)), v = y => l.value(y), zone = l.zone;
    const until = Math.min(l.until ?? 1e9, l.clear ?? 1e9);
    const push = (o) => { if (o.born < until && o.born < (o.died ?? 1e9)) B.push({ lot: l.poly, front: l.front, seed: l.id, lot0: l.id, corner: l.corner || l.onSquare, ...o, died: Math.min(o.died ?? 1e9, until) }); };
    if (zone === 4) continue;   // painted parks stay open
    if (l.layer === 'old') {
      // cottages along the village paths, then gable-fronted houses wall to wall; some rebuilt grand in the 1800s
      const tRow = Math.round(1330 + (1 - v(1400)) * 120 + r() * 30);
      const rebuilt = v(1880) > 0.55 && r() < 0.5 ? Math.round(1850 + r() * 60) : 1e9;
      const shopFront = l.kind >= 1 && Math.hypot(l.cx - C[0], l.cz - C[1]) < 160;
      push({ type: 'row', born: tRow, died: rebuilt, style: st(r() < 0.55 ? 'timber' : 'stone', r() < 0.6 ? 'tile' : 'slate', shopFront ? 'shop' : 'cottage'), storeys: 3 + Math.floor(r() * 2), floor: 2.9, roofKind: 'gablefront', use: shopFront ? 'shop' : 'home' });
      if (rebuilt < 1e9) push({ type: 'row', born: rebuilt, style: st(r() < 0.6 ? 'stucco' : 'sandstone', 'slate', 'shop'), storeys: 4 + Math.floor(r() * 2), floor: 3.4, roofKind: 'mansard', use: 'shop' });
      continue;
    }
    if (l.layer === 'grid') {
      const t0 = Math.round(Math.max(l.from, 1790) + (1 - v(1880)) * 12 + r() * 6);
      const industry = false;
      if (industry) {
        const fac = l.rail < 200 && r() < 0.5, end = zone === 3 ? 1e9 : (r() < 0.5 ? Math.round(1965 + r() * 35) : 1e9);
        push({ type: 'shed', born: Math.max(t0, 1862), died: end, style: st(r() < 0.7 ? 'brick' : 'darkbrick', 'slate', 'industrial'), factory: fac, use: 'industry' });
        if (end < 1e9) push({ type: 'block', born: end + 3, style: st('concrete', 'flat', 'office'), storeys: 6 + Math.floor(r() * 4), floor: 3.4, roofKind: 'flat', use: 'office' });
        continue;
      }
      const grand = v(1880) > 0.56 || l.kind >= 2;
      const first = grand ? { type: 'block', style: st(r() < 0.5 ? 'stucco' : r() < 0.5 ? 'sandstone' : 'brick', 'slate', l.kind >= 2 || l.corner ? 'shop' : 'sash'), storeys: 4 + Math.floor(r() * 3), floor: 3.4, roofKind: 'mansard', use: l.kind >= 2 ? 'shop' : 'home' }
        : { type: 'row', style: st(r() < 0.6 ? 'brick' : 'darkbrick', r() < 0.5 ? 'slate' : 'tile', 'sash'), storeys: 3, floor: 3.1, roofKind: 'gable', use: 'home' };
      const assembled = towerAt.get(l.block);
      let died = assembled ?? 1e9;
      if (!assembled && zone !== 1 && v(1960) > 0.55 && r() < 0.3) died = Math.round(1955 + r() * 50);
      push({ ...first, born: t0, died });
      if (assembled) push({ type: 'block', born: assembled, style: st(r() < 0.5 ? 'concrete' : r() < 0.5 ? 'render' : 'glass', 'flat', 'office'), storeys: 7 + Math.floor(r() * 4), floor: 3.5, roofKind: 'flat', use: 'office' });
      if (!assembled && died < 1e9) push({ type: 'block', born: died, style: st(r() < 0.5 ? 'concrete' : 'render', 'flat', 'office'), storeys: 6 + Math.floor(r() * 4), floor: 3.2, roofKind: 'flat', use: zone === 2 ? 'office' : 'home' });
      continue;
    }
    if (l.layer === 'industry') {
      const born = Math.round(Math.max(l.from, 1862) + r() * 30), fac = r() < 0.3, end = zone === 3 ? 1e9 : r() < 0.45 ? Math.round(1965 + r() * 40) : 1e9;
      push({ type: 'shed', born, died: end, style: st(r() < 0.6 ? 'brick' : 'darkbrick', r() < 0.6 ? 'slate' : 'metal', 'industrial'), factory: fac, use: 'industry' });
      if (end < 1e9) push({ type: 'block', born: end + 2, style: st(r() < 0.5 ? 'concrete' : 'glass', 'flat', 'office'), storeys: 6 + Math.floor(r() * 5), floor: 3.5, roofKind: 'flat', use: r() < 0.5 ? 'office' : 'home' });
      continue;
    }
    if (l.layer === 'port') { push({ type: 'shed', born: Math.round(Math.max(l.from, 1862) + r() * 25), died: r() < 0.4 ? Math.round(1975 + r() * 30) : 1e9, style: st('brick', r() < 0.5 ? 'slate' : 'metal', 'industrial'), use: 'industry' }); continue; }
    if (l.layer === 'suburb' || l.layer === 'edge') {
      const t0 = Math.round(Math.max(l.from, 1900) + r() * 15);
      if (zone === 3 || (l.layer === 'edge' && l.rail < 400 && l.down > 0.1)) { push({ type: 'shed', born: Math.max(t0, 1900), style: st(r() < 0.5 ? 'metal' : 'concrete', 'metal', 'industrial'), factory: r() < 0.3, use: 'industry' }); continue; }
      if (zone === 2 && l.area > 600) { push({ type: 'tower', born: Math.max(t0, 1975), style: st('glass', 'flat', 'curtain'), storeys: 10 + Math.floor(r() * 12), floor: 3.6, podium: 2, use: 'office', towerStyle: st('glass', 'flat', 'curtain') }); continue; }
      if (l.layer === 'edge' && t0 < 1940 && r() < 0.6) { push({ type: 'cottage', born: Math.round(1700 + r() * 200), style: st(r() < 0.5 ? 'stone' : 'brick', 'tile', 'cottage'), use: 'home' }); continue; }
      push({ type: 'house', born: Math.max(t0, 1935), style: st(r() < 0.5 ? 'render' : 'brick', 'tile', 'sash'), storeys: r() < 0.3 ? 1 : 2, use: 'home' });
      // a tree or two in the back garden
      const F = l.front, fm = [(F[0][0] + F[1][0]) / 2, (F[0][1] + F[1][1]) / 2], back = [l.cx + (l.cx - fm[0]) * 0.55, l.cz + (l.cz - fm[1]) * 0.55];
      for (let t = 0; t < 1 + Math.floor(r() * 2); t++) { const x = back[0] + (r() - 0.5) * 8, z = back[1] + (r() - 0.5) * 8; if (pointInPolygon(x, z, l.poly)) plan.trees.push([x, z, Math.max(t0, 1935) + 5 + Math.round(r() * 15), 3]); }
    }
  }
}

// a village cottage lasts until a later building's lot covers it
function retireVillage(plan) {
  const later = plan.buildings.filter(b => !b.village && b.lot);
  for (const b of plan.buildings) {
    if (!b.village) continue;
    const c = centroid(b.lot);
    let end = 1e9;
    for (const o of later) { if (o.born >= end || o.born < b.born) continue; if (pointInPolygon(c[0], c[1], o.lot) || b.lot.some(p => pointInPolygon(p[0], p[1], o.lot))) end = o.born; }
    b.died = end;
  }
}

// land value on a grid over the city (for the overlay), at a year
export function valueGrid(plan, T, C, year) {
  const dx = 40, R = 5200, n = Math.ceil(2 * R / dx), G = { nx: n, nz: n, dx, origin: [C[0] - R, C[1] - R], data: new Float32Array(n * n) };
  const bins = new Map();
  for (const l of plan.lots) { const i = Math.floor((l.cx - G.origin[0]) / dx), k = Math.floor((l.cz - G.origin[1]) / dx); if (i < 0 || k < 0 || i >= n || k >= n) continue; const key = k * n + i, v = l.value(year); bins.set(key, Math.max(bins.get(key) ?? 0, v)); }
  for (const [k, v] of bins) G.data[k] = v;
  // spread a little so streets between lots read
  const sm = boxMean(G.data, n, n, 1); let mx = 0; for (const v of sm) mx = Math.max(mx, v);
  G.data = Float32Array.from(sm, v => v / (mx || 1));
  return G;
}
