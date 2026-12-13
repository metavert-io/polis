// The city's economy, planned with its history (called from planCity, in the city's worker): what the land holds
// (Daedala's resourceFields on the world pack), where works could stand (candidates: open country, river banks with fast
// water, the old town's lots, the grid's industrial lots, the quays, the harbour's shore, the open blocks at the modern
// edge), the chains stepped decade by decade (Daedala's runEconomy: sites chosen by access, opened as the town's demand
// grows, closed when their era passes or their resource is worked out, reused), and what that makes in the city:
//   - each site's buildings (Daedala's typologies: mills, works, kilns, gasholders, headframes, big boxes...), replacing
//     what stood on its lot while it works; reused buildings as a second record from the reuse year (lofts' new windows);
//   - workers' terraces pulled up near the big works (jobs drive housing);
//   - quarries, clay pits and spoil heaps as ground edits layered by year, their land cover bare while worked and greening
//     after; tracks out to the country sites; the flooded quarry's lake;
//   - marks for the page: chimney tops that smoke (by shift), water wheels and headframe sheaves that turn, log piles,
//     rafts on the river, mine carts, cranes, containers;
//   - the goods' flows by decade for transport to carry.
// Everything lands on plan.economy as plain data.
import { resourceFields, sampleField, runEconomy, networkCost, footfall, flowBalance, siteHash, buildBuildings, MeshBuilder, styleOf, WALL, ROOFS, WINDOWS, pointInPolygon, distToPolyline, distToSegment, centroid, minAreaRect, inset, signedArea, obbParcels, hash01, rng, resample, simplifyLine, polylineLength } from 'daedala/city';
import { KINDS, IMPORTS, EXPORTS, demandOf, reuseOf, peopleIn } from './chains.js';
import { planCommerce } from './commerce.js';
import { distanceGrid } from './grids.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ex = (d, s) => Math.exp(-d / s);
const rect = (c, t, w, d) => { const n = [-t[1], t[0]]; return [[c[0] - t[0] * w / 2 - n[0] * d / 2, c[1] - t[1] * w / 2 - n[1] * d / 2], [c[0] + t[0] * w / 2 - n[0] * d / 2, c[1] + t[1] * w / 2 - n[1] * d / 2], [c[0] + t[0] * w / 2 + n[0] * d / 2, c[1] + t[1] * w / 2 + n[1] * d / 2], [c[0] - t[0] * w / 2 + n[0] * d / 2, c[1] - t[1] * w / 2 + n[1] * d / 2]]; };
const ccw = p => (signedArea(p) < 0 ? p.slice().reverse() : p);

// points in a grid, for 'anything within r?' and 'nearest within r'
class Pts {
  constructor(cell) { this.c = cell; this.m = new Map(); }
  k(i, j) { return (i + 32768) * 65536 + (j + 32768); }
  add(x, z, v = null) { const k = this.k(Math.floor(x / this.c), Math.floor(z / this.c)); let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push([x, z, v]); }
  near(x, z, r) { const i0 = Math.floor((x - r) / this.c), i1 = Math.floor((x + r) / this.c), j0 = Math.floor((z - r) / this.c), j1 = Math.floor((z + r) / this.c); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = this.m.get(this.k(i, j)); if (l) for (const p of l) if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < r * r) return p; } return null; }
}

export async function planEconomy(plan, pack, ctx) {
  const { T, C, seed = 11, R3, Rw, station, harbour, buildable, yieldNow = async () => {} } = ctx;
  const t0 = performance.now(), net = plan.net, KIND = { path: 0, local: 1, main: 2, highway: 3 }, times = {}, tick = name => { times[name] = Math.round(performance.now() - t0); };
  const wind = plan.site.wind ?? [1, 0], dC = (x, z) => Math.hypot(x - C[0], z - C[1]);
  const H = (x, z) => T.h(x, z);
  const sea = pack.seaLevel ?? 0;

  // ---------------------------------------------------------------- what the land holds
  const res = resourceFields({ grid: pack.grid, height: pack.height, ...pack.fields }, { seed: pack.settings?.seed ?? seed, seaLevel: sea, near: { x: C[0], z: C[1], r: 3600, count: 2 } });
  const resAt = (name, x, z, r = 60) => { let s = 0, n = 0; for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) { s += sampleField(res.grid, res[name], x + a, z + b); n++; } return s / n; };

  tick('resources');
  // ---------------------------------------------------------------- the town's people and building by year
  const decades = []; for (let y = 1080; y <= 2020; y += 10) decades.push(y);
  const P = new Map(), B = new Map();
  for (const y of decades) P.set(y, 0);
  for (const b of plan.buildings) {
    const pp = peopleIn(b); const area = b.lot ? Math.abs(signedArea(b.lot)) : 100, floor = area * 0.6 * (b.storeys ?? (b.type === 'shed' ? 1 : 2));
    for (const y of decades) { if (b.born <= y && (b.died ?? 1e9) > y) P.set(y, P.get(y) + pp); }
    const d = Math.floor((b.born - 1080) / 10) * 10 + 1080; if (B.has(d)) B.set(d, B.get(d) + floor / 10); else B.set(d, floor / 10);
  }
  const atDecade = (M, y) => M.get(Math.floor((y - 1080) / 10) * 10 + 1080) ?? 0;
  // the great fire of about 1690 (plan.fire, planned before this): the floor it rebuilt a year drives the brickworks'
  // boom; without it, a third of the old town rebuilt over 1692-1715
  const great = plan.fire?.great, gr = great?.rebuilt;
  const rebuild = gr ? (y => { const a = Math.floor(gr.from), b = Math.max(a + 1, Math.ceil(gr.to)); return y + 10 > a && y < b ? gr.floorArea / (b - a) * Math.max(0, Math.min(y + 10, b) - Math.max(y, a)) / 10 : 0; })
    : (y => (y + 10 > 1692 && y < 1715 ? 9000 * Math.max(0, Math.min(y + 10, 1715) - Math.max(y, 1692)) / 10 : 0));
  const demand = demandOf({ P: y => atDecade(P, y), B: y => atDecade(B, y), rebuild });
  // after the great fire no timber walls or thatch on anything new (the fire's rules; the same rule without them)
  const fireFrom = great ? (great.year ?? 1690) : 1690;
  const safe = (year, wall, roof) => (year >= fireFrom ? [wall === 'timber' ? 'brick' : wall, roof === 'thatch' ? 'tile' : roof] : [wall, roof]);

  tick('people');
  // ---------------------------------------------------------------- where things could stand
  const lotPts = new Pts(40); for (const l of plan.lots) { lotPts.add(l.cx, l.cz); for (const p of l.poly) lotPts.add(p[0], p[1]); }
  for (const b of plan.buildings) if (b.lot && b.lot0 === undefined) for (const p of b.lot) lotPts.add(p[0], p[1]);
  const edgePts = new Pts(30); for (const e of net.edges()) { const a = net.attr[e]; const L = net.length(e); for (let s = 0; s <= L; s += 12) edgePts.add(net.x[net.a[e]] + (net.x[net.b[e]] - net.x[net.a[e]]) * s / (L || 1), net.z[net.a[e]] + (net.z[net.b[e]] - net.z[net.a[e]]) * s / (L || 1), a); }
  const linePts = new Pts(40); for (const l of [...plan.rails, ...plan.highways]) for (const p of resample(l.pts, 15)) linePts.add(p[0], p[1]);
  const roadPts = new Pts(60); for (const e of net.edges()) { const a = net.attr[e]; if (a.kind < KIND.main && !a.old) continue; const L = net.length(e); for (let s = 0; s <= L; s += 20) roadPts.add(net.x[net.a[e]] + (net.x[net.b[e]] - net.x[net.a[e]]) * s / (L || 1), net.z[net.a[e]] + (net.z[net.b[e]] - net.z[net.a[e]]) * s / (L || 1), e); }
  const nearestRoad = (x, z, r = 900) => { let best = null, bd = r; for (const e of net.edgesNear(x - r, z - r, x + r, z + r)) { const a = net.attr[e]; if (a.bridge || (a.kind < KIND.main && !a.old)) continue; const q = distToSegment(x, z, [net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]); if (q.d < bd) { bd = q.d; best = { e, x: q.x, z: q.z, d: q.d, year: a.year ?? 0 }; } } return best; };
  // distance fields (30 m cells) to the old roads and main streets, the railways, the highways, the quays
  const mains = []; for (const e of net.edges()) { const a = net.attr[e]; if (a.bridge || (a.kind < KIND.main && !a.old)) continue; mains.push([[net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]]); }
  const roadD = distanceGrid(C, 5800, 30, mains), railD = distanceGrid(C, 5800, 30, plan.rails.map(r => r.pts)), hwD = distanceGrid(C, 5800, 30, plan.highways.map(h => h.pts));
  const quayD = plan.quays.length ? distanceGrid(C, 5800, 30, plan.quays.map(q => q.line)) : () => 1e9;
  const portD = (x, z) => (harbour ? Math.min(Math.hypot(x - harbour[0], z - harbour[1]), quayD(x, z) * 1.5) : 1e9);
  const downw = (x, z) => clamp(((x - C[0]) * wind[0] + (z - C[1]) * wind[1]) / (dC(x, z) || 1), -1, 1) * 0.5 + 0.5;
  const river = (pack.rivers ?? []).slice().sort((a, b) => b.order - a.order || b.length - a.length)[0];
  const riverLine = river ? Array.from({ length: river.points.length / 3 }, (_, i) => [river.points[i * 3], river.points[i * 3 + 2]]) : [];
  const clearOf = (poly, { lots = 14, streets = 6, lines = 18, wet = true } = {}) => {
    for (const p of [...poly, centroid(poly)]) {
      if (lots && lotPts.near(p[0], p[1], lots)) return false;
      if (lines && linePts.near(p[0], p[1], lines)) return false;
      if (streets) { const q = edgePts.near(p[0], p[1], streets + 12); if (q && net.nearestEdge(p[0], p[1], streets + 10).edge >= 0) { const e = net.nearestEdge(p[0], p[1], streets + 10); if (e.d < (net.attr[e.edge].width ?? 6) / 2 + streets) return false; } }
      if (wet && T.wet(p[0], p[1])) return false;
    }
    return true;
  };
  const cands = [], candLot = new Map();
  const access = (x, z, extra = {}) => ({
    road: ex(roadD(x, z), 250), rail: ex(railD(x, z), 300), port: ex(portD(x, z), 400), highway: ex(hwD(x, z), 350),
    labour: ex(dC(x, z), 1600), downwind: downw(x, z), water: ex(T.F.riverDist[T.idx(x, z)], 160), power: 0, footfall: 0,
    timber: resAt('timber', x, z), stone: resAt('stone', x, z, 40), ore: resAt('ore', x, z, 40), clay: resAt('clay', x, z, 40), ...extra,
  });
  // (a) open country: every 150 m from 0.8 to 5 km, clear of every lot, street, railway and highway, on dry ground
  for (let k = 0, gx = C[0] - 5000; gx <= C[0] + 5000; gx += 150) for (let gz = C[1] - 5000; gz <= C[1] + 5000; gz += 150) {
    const x = gx + (hash01(seed, k, 1) - 0.5) * 60, z = gz + (hash01(seed, k++, 2) - 0.5) * 60, d = dC(x, z);
    if (d < 800 || d > 5000 || T.wet(x, z) || H(x, z) < sea + 1.5 || T.slope(x, z) > 0.32) continue;
    const a = access(x, z);
    if (Math.max(a.timber, a.stone, a.ore, a.clay) < 0.18) continue;
    const box = rect([x, z], [1, 0], 110, 110);
    if (!clearOf(box, { lots: 30, streets: 15, lines: 30 })) continue;
    cands.push({ id: `w${cands.length}`, x, z, tags: ['wild'], access: a, resource: { timber: a.timber, stone: a.stone, ore: a.ore, clay: a.clay } });
  }
  const riverAt = (x, z) => T.F.riverDist[T.idx(x, z)];
  // where along the main river a point is (0 its source end, 1 its mouth), to tell below the town from above it
  const alongRiver = (x, z) => { if (!riverLine.length) return 0; const q = distToPolyline(x, z, riverLine); return q.i / riverLine.length; };
  const townAlong = alongRiver(C[0], C[1]);
  // (b) river banks with fast water: along the larger rivers within 4.5 km, beside the channel, clear of lots and streets
  for (const rv of pack.rivers ?? []) {
    if (rv.order < 2 && rv.Q[0] < 1) continue;
    for (let i = 2; i + 2 < rv.points.length / 3; i += 3) {
      const x = rv.points[i * 3], z = rv.points[i * 3 + 2], d = dC(x, z); if (d > 4500) continue;
      const a0 = [rv.points[(i - 2) * 3], rv.points[(i - 2) * 3 + 2]], b0 = [rv.points[(i + 2) * 3], rv.points[(i + 2) * 3 + 2]], tl = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) || 1, t = [(b0[0] - a0[0]) / tl, (b0[1] - a0[1]) / tl];
      const fall = Math.max(0, rv.points[(i - 2) * 3 + 1] - rv.points[(i + 2) * 3 + 1]) / tl, q = rv.Q[i] ?? 1, kw = 9.81 * Math.min(q, 40) * Math.min(4, fall * 200);
      const power = clamp(kw / 300, 0, 1) * (q < 120 ? 1 : 0.3);
      if (power < 0.06) continue;
      for (const side of [1, -1]) {
        // the lot runs from the bank (its back, where the wheel turns in the water) inland
        const off = (rv.width[i] ?? 10) / 2 + 8, c = [x - t[1] * off * side, z + t[0] * off * side];
        if (!buildable(c[0], c[1], 0.2)) continue;
        const lot = ccw(rect(c, t, 26, 18));
        const front = side > 0 ? [lot[2], lot[3]] : [lot[0], lot[1]];   // the side away from the water
        if (T.wet(front[0][0], front[0][1]) || T.wet(front[1][0], front[1][1]) || !clearOf(lot, { lots: 6, streets: 4, lines: 20, wet: false })) continue;
        const id = `r${cands.length}`; candLot.set(id, { poly: lot, front, toWater: [t[1] * side, -t[0] * side] });
        // below the town (and near it): tanneries, wharves before the quays
        const below = rv === river && alongRiver(c[0], c[1]) > townAlong && d < 2200;
        cands.push({ id, x: c[0], z: c[1], tags: below ? ['river', 'riverdown', 'wharf'] : ['river'], access: access(c[0], c[1], { power, water: 1 }), resource: {} });
        break;
      }
    }
  }
  // (c) lots: the old town's (early trades), the grid's industrial lots and the port's, the river below the town
  const lotById = new Map(plan.lots.map(l => [l.id, l]));
  const firstOn = new Map(); for (const b of plan.buildings) if (b.lot0 !== undefined) firstOn.set(b.lot0, Math.min(firstOn.get(b.lot0) ?? 1e9, b.born));
  for (const l of plan.lots) {
    if (l.area < 120 || (l.clear ?? 1e9) < 1e9) continue;   // (a railway or a highway takes it some day: no works there)
    const tags = [];
    // (the old town's lots, and those of the quarter rebuilt after the great fire: the fire's 'rebuilt' layer, from 1692)
    if ((l.layer === 'old' || l.layer === 'rebuilt') && l.area < 900) tags.push('town');
    if (l.layer === 'industry' || l.layer === 'port') tags.push('works');
    if (l.quay < 140 && (l.layer === 'industry' || l.layer === 'port' || l.layer === 'grid')) tags.push('quay', 'wharf');
    if (riverAt(l.cx, l.cz) < 90 && alongRiver(l.cx, l.cz) > townAlong && dC(l.cx, l.cz) < 1600 && l.layer !== 'suburb') tags.push('riverdown', 'wharf');
    if (!tags.length) continue;
    const id = `l${l.id}`; candLot.set(id, { poly: l.poly, front: l.front, lot0: l.id, layer: l.layer });
    cands.push({ id, x: l.cx, z: l.cz, tags, access: access(l.cx, l.cz, { water: ex(riverAt(l.cx, l.cz), 90), footfall: l.kind >= 2 ? 1 : 0.4, flat: 1 }), resource: {}, capScale: tags.includes('works') ? clamp(l.area / 3000, 0.5, 1.6) : 1, from: l.from, until: l.until });
  }
  // (d) the modern edge's open blocks: estates cut into big lots
  plan.estates = [];
  for (const ob of plan.openBlocks ?? []) {
    const [cx, cz] = centroid(ob.poly); if (dC(cx, cz) < R3 * 0.75 || dC(cx, cz) > 5200 || ob.area < 60000) continue;
    const hw = hwD(cx, cz); if (hw > 1400) continue;
    let halfW = 0; for (const e of ob.edges) halfW = Math.max(halfW, (net.attr[e]?.width ?? 8) / 2);
    const kerb = inset(ob.poly, halfW + 2)[0]; if (!kerb) continue;
    const parts = obbParcels(kerb, { maxArea: 40000, minWidth: 90, seed: seed + ob.id }).lots;
    for (const l of parts) {
      if (!l.front || l.area < 9000) continue;
      const c = centroid(l.poly); if (!buildable(c[0], c[1], 0.12) || T.flood(c[0], c[1]) > 0.5 || !clearOf(l.poly, { lots: 8, streets: 0, lines: 25 })) continue;
      const id = `e${cands.length}`; candLot.set(id, { poly: l.poly, front: l.front, estate: ob.id });
      cands.push({ id, x: c[0], z: c[1], tags: ['estate'], access: access(c[0], c[1], { flat: 1 }), resource: {}, capScale: clamp(l.area / 30000, 0.6, 1.4), from: ob.year });
    }
  }
  // (d') open land at the modern edge, by a highway and a main road: estates with their own access street (the ring road
  // goes round fields and woods the suburbs never filled)
  for (let k = 0, gx = C[0] - 5200; gx <= C[0] + 5200; gx += 170) for (let gz = C[1] - 5200; gz <= C[1] + 5200; gz += 170) {
    const x = gx + (hash01(seed, k, 3) - 0.5) * 80, z = gz + (hash01(seed, k++, 4) - 0.5) * 80, d = dC(x, z);
    if (d < R3 * 0.6 || d > 5200 || hwD(x, z) > 1500 || roadD(x, z) > 420 || !buildable(x, z, 0.07) || T.flood(x, z) > 0.2) continue;
    const r = nearestRoad(x, z, 500); if (!r) continue;
    const dx = r.x - x, dz = r.z - z, dl = Math.hypot(dx, dz) || 1, t = [dz / dl, -dx / dl];
    const lot = ccw(rect([x, z], t, 200, 160));
    if (!lot.every(p => buildable(p[0], p[1], 0.1)) || !clearOf(lot, { lots: 25, streets: 10, lines: 30 })) continue;
    // the front: the edge facing the road; the access street from its middle to the road
    let fr = null, fd = Infinity; for (let i = 0; i < 4; i++) { const a = lot[i], b = lot[(i + 1) % 4], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dd = Math.hypot(m[0] - r.x, m[1] - r.z); if (dd < fd) { fd = dd; fr = [a, b]; } }
    const fm = [(fr[0][0] + fr[1][0]) / 2, (fr[0][1] + fr[1][1]) / 2], acc = resample([fm, [r.x, r.z]], 10);
    if (acc.some(p => T.wet(p[0], p[1]) || lotPts.near(p[0], p[1], 12) || linePts.near(p[0], p[1], 14))) continue;
    if (cands.some(c => c.tags.includes('estate') && Math.hypot(c.x - x, c.z - z) < 215)) continue;
    const id = `e${cands.length}`; candLot.set(id, { poly: lot, front: fr, estate: true, access: { from: fm, to: [r.x, r.z], year: r.year } });
    cands.push({ id, x, z, tags: ['estate'], access: access(x, z, { flat: 1 }), resource: {}, capScale: 1, from: Math.max(1950, r.year) });
  }
  // (e) the harbour's shore: a yard half on land, its slip into the water, clear of the quays
  if (harbour) for (const c0 of pack.coast ?? []) {
    const pts = Array.from({ length: c0.points.length / 2 }, (_, i) => [c0.points[i * 2], c0.points[i * 2 + 1]]);
    for (let i = 3; i + 3 < pts.length; i += 4) {
      const p = pts[i], dh = Math.hypot(p[0] - harbour[0], p[1] - harbour[1]); if (dh > 2200 || dh < 250 || quayD(p[0], p[1]) < 120) continue;
      const a = pts[i - 3], b = pts[i + 3], tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = [(b[0] - a[0]) / tl, (b[1] - a[1]) / tl];
      let n = [-t[1], t[0]]; if (T.wet(p[0] + n[0] * 30, p[1] + n[1] * 30)) n = [-n[0], -n[1]];   // n: inland
      const lotC = [p[0] + n[0] * 30, p[1] + n[1] * 30], lot = ccw(rect(lotC, t, 200, 140));
      const land = rect([p[0] + n[0] * 70, p[1] + n[1] * 70], t, 200, 60);
      if (!land.every(q => !T.wet(q[0], q[1])) || !clearOf(land, { lots: 10, streets: 6, lines: 25 })) continue;
      const id = `h${cands.length}`;
      // the front: the inland edge (the yard's buildings on land, its slip running out to the water)
      const fr = [[lotC[0] + n[0] * 70 - t[0] * 100, lotC[1] + n[1] * 70 - t[1] * 100], [lotC[0] + n[0] * 70 + t[0] * 100, lotC[1] + n[1] * 70 + t[1] * 100]];
      candLot.set(id, { poly: lot, front: fr, shore: true });
      if (cands.some(c => c.tags.includes('shore') && Math.hypot(c.x - p[0], c.z - p[1]) < 200)) continue;
      cands.push({ id, x: p[0], z: p[1], tags: ['shore'], access: access(p[0], p[1], { port: ex(dh, 600) }), resource: {} });
    }
  }
  // lots not yet laid out when a kind would open there: the candidate exists only from its street's year
  const year0 = new Map(cands.filter(c => c.from).map(c => [c.id, c.from]));
  await yieldNow();

  tick('candidates');
  // ---------------------------------------------------------------- the chains, decade by decade
  // goods go by the main roads: costs over the trunk network (main streets, old roads, highways' junction roads), the
  // ends joining it by the shortest way across (paid at 2.5 times)
  const trunk = net.clone(); for (const e of trunk.edges()) { const a = trunk.attr[e]; if (!(a.kind >= KIND.main || a.old)) trunk.removeEdge(e); }
  const cost0 = networkCost(trunk, { weight: a => (a.bridge ? 1.2 : 1), offroad: 2.5, snap: 700, cache: 200 });
  const IMPORT = { default: station ?? C, coal: harbour ?? C, wool: harbour ?? C, hemp: harbour ?? C, goods: harbour ?? C, grain: [C[0] + 2500, C[1]], hides: [C[0] + 2500, C[1]], logs: harbour ?? C, ore: station ?? C, iron: station ?? C, stock: station ?? C };
  const kinds = {};
  for (const [k, K] of Object.entries(KINDS)) kinds[k] = { ...K };
  const econ = runEconomy({
    kinds, candidates: cands.map(c => ({ ...c, tags: c.tags })), demand, imports: IMPORTS, markets: EXPORTS, start: 1080, end: 2020, step: 10,
    market: plan.squares[0] ? centroid(plan.squares[0].poly) : C, exportAt: harbour ?? C, importAt: IMPORT,
    cost: (a, b) => cost0(a, b),
    reuse: (s, y) => reuseOf(s, y, siteHash(s.id, 5)),
  });
  // a candidate on a lot that has no street yet cannot have held a site: such sites wait (their kind's capacity is the
  // same; the choice is the solver's). Checked, not changed: counted in the stats.
  let early = 0; for (const s of econ.sites) if ((year0.get(s.cand) ?? -1e9) > s.from + 10) early++;
  await yieldNow();

  tick('chains');
  // ---------------------------------------------------------------- what the sites build
  const sites = [], built = [], marks = [], editShapes = [], cover = [], tracks = [], lakes = [], dress = [];
  let stYear = 2020;
  const st = (wall, roof, win) => { const [w2, r2] = safe(stYear, wall, roof); return styleOf(WALL[w2], ROOFS[r2], WINDOWS[win]); };
  const B0 = plan.buildings.length;
  const addB = (b) => { plan.buildings.push(b); return plan.buildings.length - 1; };
  // the lots a site takes: what stood there while it works comes down (and is not built until it closes, unless reused)
  const takeLot = (lot0, from, until) => {
    for (const b of plan.buildings) {
      if (b.lot0 !== lot0 || b.site || b.station !== undefined) continue;
      const d = b.died ?? 1e9;
      if (b.born < from) { if (d > from) b.died = from; continue; }
      if (b.born < until) b.died = b.born;   // never stands (dropped below)
    }
  };
  // a site's own lot in the open: a rectangle facing the nearest road (or the river, the shore) with room for the works
  const ownLot = (c, w, d) => {
    const r = nearestRoad(c.x, c.z, 1200), t = r ? (() => { const dx = r.x - c.x, dz = r.z - c.z, l = Math.hypot(dx, dz) || 1; return [dz / l, -dx / l]; })() : [1, 0];
    const lot = ccw(rect([c.x, c.z], t, w, d)), n = [-t[1], t[0]];
    // the front: the edge nearest the road
    let best = null, bd = Infinity; for (let i = 0; i < 4; i++) { const a = lot[i], b = lot[(i + 1) % 4], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dd = r ? Math.hypot(m[0] - r.x, m[1] - r.z) : i; if (dd < bd) { bd = dd; best = [a, b]; } }
    return { poly: lot, front: best, road: r, t, n };
  };
  const towardRoad = (c, r) => r && r.d > 25 && r.d < 1100 ? { from: [c.x, c.z], to: [r.x, r.z] } : null;
  const endOf = s => (s.to ?? 1e9);
  const look = KLOOK;
  for (const s of econ.sites) {
    const K = KINDS[s.kind], c = cands.find(q => q.id === s.cand), L = look[s.kind] ?? look.default, h = r => siteHash(s.id, r);
    const site = { id: s.id, kind: s.kind, name: L.name, from: s.from, to: s.to, pos: [Math.round(s.x), Math.round(s.z)], lot: null, out: { [s.make]: +(s.peak).toFixed(2) }, in: Object.fromEntries(Object.entries(s.use).map(([g, r]) => [g, +(s.peak * r).toFixed(2)])), jobs: s.jobs, power: K.power ?? 'hand', access: Object.fromEntries(Object.entries(K.weights ?? {}).map(([k2]) => [k2, +((c.access[k2] ?? c.resource?.[k2] ?? 0)).toFixed(2)])), buildings: [], reuse: s.reuse ?? null, why: s.why };
    sites.push(site);
    const end = endOf(s), rEnd = s.reuse ? Math.min(1e9, s.reuse.year) : end;
    let lot = candLot.get(s.cand) ?? null, front = lot?.front ?? null;
    // the open country's works make their own lots and their tracks
    if (!lot) {
      const size = L.lot ?? [70, 60], o = ownLot(c, size[0], size[1]);
      lot = { poly: o.poly, front: o.front }; front = o.front;
      cover.push({ poly: o.poly, code: 4, from: s.from, to: (s.to ?? 1e9) + 25, site: s.id });   // the works' yard
      const tr = towardRoad(c, o.road);
      if (tr) tracks.push({ ...tr, year: s.from, until: s.reuse?.as === 'nature' || !s.reuse ? end + 40 : 1e9, site: s.id });
    }
    site.lot = lot.poly;
    if (lot.access) tracks.push({ from: lot.access.from, to: lot.access.to, year: s.from, until: 1e9, site: s.id, street: true });
    if (lot.lot0 !== undefined) takeLot(lot.lot0, s.from, s.reuse ? 1e9 : end);
    // the buildings by era (the kind's look), then the reuse
    const born = Math.max(s.from, year0.get(s.cand) ?? -1e9);
    stYear = born;
    const parts = L.build ? L.build({ s, h, born, end, lot, front, st, steam: (K.power === 'steam' || (K.power === 'water' && born > 1850)), river: lot.toWater }) : [];
    for (const p of parts) {
      const died = Math.min(p.died ?? (s.reuse && !L.keep ? s.reuse.year : end), end < 1e9 && !s.reuse ? end : 1e9);
      const bi = addB({ lot: lot.poly, front, born: p.born ?? born, died: Math.max(p.born ?? born, Math.min(died, p.died ?? 1e9)), seed: Math.floor(h(9) * 1e6), site: s.id, lot0: lot.lot0, ...p.b });
      site.buildings.push(bi);
    }
    // reuse: the same walls, a new life
    if (s.reuse) {
      const R = s.reuse;
      if (R.as === 'lofts' || R.as === 'museum' || R.as === 'offices' || R.as === 'retail' || R.as === 'waterfront') {
        for (const bi of site.buildings.slice()) {
          const b = plan.buildings[bi]; if (b.died < R.year - 25 || !CONVERTIBLE.has(b.type)) continue;
          b.died = R.year;
          const use = R.as === 'museum' ? 'civic' : R.as === 'offices' ? 'office' : R.as === 'retail' ? 'shop' : 'home';
          const win = R.as === 'museum' ? 'mill' : R.as === 'retail' ? 'shop' : 'loft';
          const wall = Math.floor(b.style % 16), roof = Math.floor(b.style / 16) % 16;
          const nb = addB({ ...b, born: R.year, died: 1e9, use, style: styleOf(wall, roof, WINDOWS[win]), converted: true, reuseOf: bi, steam: false, factory: false, stacks: 0, frameOnly: undefined });
          site.buildings.push(nb);
        }
        if (R.as === 'waterfront') { plan.parks.push({ poly: inset(lot.poly, 2)[0] ?? lot.poly, year: R.year + 3, waterfront: 1 }); }
      }
      if (R.as === 'park') {
        // the gasholder's frame kept in a park; the rest cleared
        plan.parks.push({ poly: inset(lot.poly, 3)[0] ?? lot.poly, year: R.year });
        const g = site.buildings.map(bi => plan.buildings[bi]).find(b => b.type === 'gasholder');
        if (g) site.buildings.push(addB({ ...g, born: R.year, died: 1e9, frameOnly: true, use: 'civic' }));
      }
      if (R.as === 'works') {
        // a water mill outgrown: a steam mill on the same bank
        site.buildings.push(addB({ lot: lot.poly, front, born: R.year, died: Math.max(R.year + 40, 1925 + Math.round(h(4) * 40)), seed: Math.floor(h(11) * 1e6), site: s.id, lot0: lot.lot0, type: 'mill', style: st(h(2) < 0.7 ? 'brick' : 'darkbrick', 'slate', 'mill'), storeys: 4, steam: true, use: 'works' }));
      }
    }
    // the ground: pits and heaps grow while it works and green after
    if (L.pit || L.heap) {
      const o = minAreaRect(lot.poly), t = [o.ux, o.uz], n = [-t[1], t[0]], cE = end < 1e9 ? end : 2020;
      const kind = s.kind, depth = L.pit?.depth ?? 0, r0 = L.pit?.r ?? 0;
      if (L.pit) editShapes.push({ kind: 'pit', at: [s.x - n[0] * 10, s.z - n[1] * 10], t, from: s.from, until: cE, r: r0 * (0.9 + 0.3 * h(3)), depth: depth * (0.8 + 0.4 * h(4)), benches: L.pit.benches ?? 3, site: s.id, lake: s.reuse?.as === 'lake' ? s.reuse.year : null });
      if (L.heap) editShapes.push({ kind: 'heap', at: [s.x + n[0] * (r0 * 1.25 + L.heap.r * 1.1 + 12) + t[0] * 20 * (h(5) - 0.5), s.z + n[1] * (r0 * 1.25 + L.heap.r * 1.1 + 12) + t[1] * 20 * (h(5) - 0.5)], t, from: s.from, until: cE, r: L.heap.r * (0.85 + 0.3 * h(6)), height: L.heap.h * (0.8 + 0.4 * h(7)), site: s.id });
    }
    for (const d of L.dress?.(s, lot, h) ?? []) {
      dress.push({ ...d, site: s.id });
      // a logging camp's clearing: the woods felled round it while it works (rough grass, no trees), growing back after
      if (d.kind === 'clearing') cover.push({ poly: Array.from({ length: 12 }, (_, k) => [d.at[0] + Math.cos(k / 12 * Math.PI * 2) * d.r * (0.8 + 0.4 * h(20 + k)), d.at[1] + Math.sin(k / 12 * Math.PI * 2) * d.r * (0.8 + 0.4 * h(40 + k))]), code: 2, from: d.from, to: d.to, site: s.id });
    }
    // the modern estates' car parks and yards: paved round their sheds
    if (lot.estate) cover.push({ poly: lot.poly, code: 6, from: s.from, to: 1e9, site: s.id });
    else if (lot.toWater || lot.shore) cover.push({ poly: lot.poly, code: 4, from: s.from, to: (s.to ?? 1e9) + 25, site: s.id });
    // the woods cleared round a country works while it goes on (they grow back after)
    if (L.clear) { const R = L.clear; cover.push({ poly: Array.from({ length: 14 }, (_, k) => [s.x + Math.cos(k / 14 * Math.PI * 2) * R * (0.85 + 0.3 * h(60 + k)), s.z + Math.sin(k / 14 * Math.PI * 2) * R * (0.85 + 0.3 * h(80 + k))]), code: 2, from: s.from, to: (s.to ?? 1e9) + 30, site: s.id }); }
  }
  // pits and heaps as shapes for the ground edits and the cover; the lake in a flooded pit
  for (const e of editShapes) {
    const poly = Array.from({ length: 14 }, (_, k) => { const a = k / 14 * Math.PI * 2; return [e.at[0] + Math.cos(a) * e.r * (1 + 0.2 * Math.sin(a * 3 + e.r)), e.at[1] + Math.sin(a) * e.r * 0.75 * (1 + 0.15 * Math.cos(a * 2 + e.r))]; });
    e.poly = poly;
    // bare while worked and for a generation after, then rough grass; pits then the world's own cover (trees come back),
    // heaps stay grass (no trees through the heap's mesh)
    cover.push({ poly, code: 4, from: e.from, to: e.until + 30, site: e.site }, { poly, code: 2, from: e.until + 30, to: e.kind === 'heap' ? 1e9 : e.until + 60, site: e.site });
    if (e.kind === 'pit' && e.lake) lakes.push({ poly: inset(poly, e.r * 0.18)[0] ?? poly, year: e.lake, site: e.site, level: null, depth: e.depth });
  }
  // the tracks to the country works: paths on the network (planar), from the year the works opens
  for (const tr of tracks) {
    const L = Math.hypot(tr.to[0] - tr.from[0], tr.to[1] - tr.from[1]); if (L < 20) continue;
    const pts = resample([tr.from, tr.to], 20);
    if (!tr.street && pts.some(p => T.wet(p[0], p[1]) || lotPts.near(p[0], p[1], 8) || linePts.near(p[0], p[1], 10))) continue;
    net.addPolyline(pts, tr.street ? { kind: KIND.local, width: 10, year: tr.year, paved: tr.year, estate: 1, site: tr.site } : { kind: KIND.path, width: 4, year: tr.year, until: tr.until, track: 1, site: tr.site });
  }
  tick('marks');
  // the log drives: from logging camps near a river, rafts floated down to the town's mills and yards
  const rafts = [];
  for (const s of econ.sites.filter(q => q.kind === 'logging')) {
    let best = null, bd = 1400; for (const rv of pack.rivers ?? []) { if (rv.order < 2 && rv.Q[0] < 1) continue; for (let i = 0; i < rv.points.length / 3; i += 2) { const d = Math.hypot(rv.points[i * 3] - s.x, rv.points[i * 3 + 2] - s.z); if (d < bd) { bd = d; best = { rv, i }; } } }
    if (!best) continue;
    const path = []; let rv = best.rv, i = best.i, guard = 0;
    while (rv && guard++ < 20) { for (; i < rv.points.length / 3; i++) { const x = rv.points[i * 3], z = rv.points[i * 3 + 2]; path.push([x, z]); if (dC(x, z) < Rw + 200) break; } if (dC(...path[path.length - 1]) < Rw + 200) break; const nx = (pack.rivers ?? []).find(r => r.id === rv.to); rv = nx; i = 0; }
    if (path.length > 10 && dC(...path[path.length - 1]) < Rw + 400) rafts.push({ site: s.id, from: s.from, to: Math.min(s.to ?? 1910, 1910), path: simplifyLine(path, 8) });
  }
  await yieldNow();

  tick('sites');
  // ---------------------------------------------------------------- the grid's other works (lots zoned industry the chains did
  // not name): sheds, works with chimneys, warehouses; when they close, some are converted (lofts) instead of pulled down
  let generic = 0, convertedGeneric = 0;
  for (const [bk, b] of plan.buildings.slice().entries()) {
    if (b.site || b.use !== 'industry' || b.type !== 'shed' || b.lot0 === undefined) continue;
    const l = lotById.get(b.lot0), hh = hash01(seed, b.lot0, 91), wall = b.style % 16, roof = Math.floor(b.style / 16) % 16;
    if ((l?.area ?? 0) > 1500 && hh < 0.42) { b.type = 'works'; b.use = 'works'; b.stacks = 1; b.steam = true; generic++; }
    else if ((l?.quay ?? 1e9) < 220 || hh < 0.62) { b.type = 'warehouse'; b.style = styleOf(wall, roof, WINDOWS.mill); generic++; }
    if ((b.died ?? 1e9) < 1e9 && (l?.clear ?? 1e9) > b.died + 5 && (l?.until ?? 1e9) > b.died + 5 && CONVERTIBLE.has(b.type) && hash01(seed, b.lot0, 92) < 0.45) {
      const next = plan.buildings.find(o => o.lot0 === b.lot0 && o !== b && !o.site && o.born >= b.died && o.born <= b.died + 3);
      if (next) next.died = next.born;
      stYear = b.died;
      addB({ ...b, born: b.died, died: 1e9, use: hash01(seed, b.lot0, 93) < 0.7 ? 'home' : 'office', style: styleOf(wall, roof, WINDOWS.loft), converted: true, reuseOf: bk, steam: false, stacks: 0 });
      convertedGeneric++;
    }
  }

  tick('generic');
  // ---------------------------------------------------------------- jobs pull workers' housing near the big works
  let pulled = 0;
  {
    const big = sites.filter(s => s.jobs >= 150 && s.from >= 1780);
    const lotsNear = new Pts(80); for (const l of plan.lots) if (l.layer === 'grid' || l.layer === 'suburb' || l.layer === 'edge') lotsNear.add(l.cx, l.cz, l);
    const byLot = new Map(); plan.buildings.forEach(b => { if (b.lot0 !== undefined && !b.site) { if (!byLot.has(b.lot0)) byLot.set(b.lot0, []); byLot.get(b.lot0).push(b); } });
    for (const s of big) {
      const want = Math.round(s.jobs * 0.35), x = s.pos[0], z = s.pos[1]; let n = 0;
      const cand2 = [];
      for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) { const l = lotsNear.m.get(lotsNear.k(Math.floor(x / 80) + i, Math.floor(z / 80) + j)); if (l) for (const p of l) cand2.push(p[2]); }
      cand2.sort((a, b) => Math.hypot(a.cx - x, a.cz - z) - Math.hypot(b.cx - x, b.cz - z));
      for (const l of cand2) {
        if (n >= want || Math.hypot(l.cx - x, l.cz - z) > 700) break;
        const bs = byLot.get(l.id); if (!bs || !bs.length) continue;
        const first = bs.reduce((a, b) => (b.born < a.born ? b : a));
        if (first.use !== 'home' || first.station !== undefined || first.rebuilt || first.pulledBy || first.born <= s.from + 4 || l.from > s.from + 6) continue;
        const nb = Math.max(l.from, s.from + 2 + Math.floor(siteHash(s.id, l.id) * 8)); stYear = nb;
        if (nb >= first.born) continue;
        // the first house on the lot comes earlier, as a workers' terrace (two storeys, brick, slate)
        if (first.type === 'row' || first.type === 'block') { first.born = nb; first.type = 'row'; first.storeys = 2; first.floor = 2.9; first.roofKind = 'gable'; first.style = st(siteHash(s.id, l.id + 1) < 0.7 ? 'brick' : 'darkbrick', 'slate', 'sash'); first.pulledBy = s.id; first.use = 'home'; n++; pulled++; }
      }
    }
  }

  tick('pull');
  // ---------------------------------------------------------------- commerce: shops where people pass, by era
  const commerce = await planCommerce(plan, { T, C, seed, station, harbour, R3, Rw, footfallOf: (o) => footfall(net, o), addB, st, takeLot, sites, yieldNow });
  tick('commerce');
  // what never stood (taken lots' houses that would have come during a works' life) goes; the sites' lists by index again
  // (indices change: records kept by building index elsewhere, the fire's for one, are mapped through ctx.reindex)
  {
    const map = new Map(), keep = []; plan.buildings.forEach((b, k) => { if ((b.died ?? 1e9) > b.born) { map.set(k, keep.length); keep.push(b); } });
    if (keep.length !== plan.buildings.length) {
      for (const b of keep) if (b.reuseOf !== undefined) { const r = map.get(b.reuseOf); if (r === undefined) delete b.reuseOf; else b.reuseOf = r; }
      plan.buildings = keep;
      ctx.reindex?.(map);
    }
  }
  const bySite = new Map(); plan.buildings.forEach((b, i) => { if (b.site) { if (!bySite.has(b.site)) bySite.set(b.site, []); bySite.get(b.site).push(i); } });
  for (const s of sites) s.buildings = bySite.get(s.id) ?? [];
  // the works' smoke, wheels, sheaves...: marks from the typologies (built once here on a throwaway builder)
  const withMarks = new Set(['works', 'shed', 'mill', 'brickworks', 'headframe', 'enginehouse', 'watermill', 'brewery', 'shipyard', 'sawmill', 'tannery', 'warehouse', 'bigbox']);
  plan.buildings.forEach((b, bi) => { if (!b.site && b.lot && (b.type === 'works' || (b.type === 'shed' && b.factory))) for (const k of buildBuildings([{ ...b, id: bi }], { ground: H, mb: new MeshBuilder({ normals: false, extra: false }) }).marks) marks.push({ ...k, id: undefined, b: bi, site: null, born: b.born, died: b.died ?? 1e9, use: b.use, shift: b.use === 'works' ? 1 : 0 }); });
  for (const s of sites) for (const bi of s.buildings) {
    const b = plan.buildings[bi]; if (!withMarks.has(b.type)) continue;
    const m = buildBuildings([{ ...b, id: bi }], { ground: H, mb: new MeshBuilder({ normals: false, extra: false }) }).marks;
    for (const k of m) marks.push({ ...k, id: undefined, b: bi, site: s.id, born: b.born, died: b.died ?? 1e9, use: b.use, shift: b.use === 'works' ? 1 : 0, kindOf: s.kind });
  }

  tick('rafts');
  // ---------------------------------------------------------------- flows by decade, with their modes
  const siteById = new Map(econ.sites.map(s => [s.id, s]));
  const riverNear = (x, z) => T.F.riverDist[T.idx(x, z)] < 250;
  const railYear = Math.min(...plan.rails.map(r => r.year), 1e9), railServed = (p) => railD(p[0], p[1]) < 500;
  const posOf = id => (id === 'market' ? (plan.squares[0] ? centroid(plan.squares[0].poly) : C) : id === 'export' || id === 'import' ? null : [siteById.get(id).x, siteById.get(id).z]);
  const flows = {};
  for (const y of econ.decades) {
    flows[y] = econ.flows[y].map(f => {
      const a = f.from === 'import' ? (IMPORT[f.good] ?? IMPORT.default) : posOf(f.from), b = f.to === 'export' ? (harbour ?? C) : posOf(f.to);
      const from = f.from === 'import' ? (a === harbour || a === (harbour ?? C) ? 'import:port' : a === station ? 'import:rail' : 'import:land') : f.from;
      const to = f.to === 'export' ? 'export:port' : f.to;
      const dist = a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
      let mode = y < 1930 ? (dist > 4000 && y < 1700 ? 'pack' : 'cart') : 'truck';
      if (from === 'import:port' || to === 'export:port') mode = y >= 1930 && f.good !== 'coal' ? 'truck' : 'cart';
      if (y >= railYear && a && b && railServed(a) && railServed(b) && dist > 1500 && y < 1990) mode = 'rail';
      if (y >= railYear && (from === 'import:rail')) mode = y < 1960 ? 'rail' : 'truck';
      if (from === 'import:port' && (f.good === 'coal' || f.good === 'ore') && y >= railYear) mode = 'rail';
      if (f.good === 'logs' && y < 1900 && a && b && riverNear(a[0], a[1]) && riverNear(b[0], b[1])) mode = 'float';
      const out = { from, to, good: f.good, tonnesPerDay: +f.tonnesPerDay.toFixed(3), mode };
      if (mode === 'float') { const r = rafts.find(q => q.site === f.from); if (r) out.path = r.path; }
      return out;
    });
  }
  const jobs = {}; for (const y of econ.decades) { const w = econ.work[y]; let t = 0; const by = {}; for (const [id, u] of Object.entries(w)) { const s = siteById.get(id), j = Math.round(s.jobs * (0.25 + 0.75 * u)); by[id] = j; t += j; } jobs[y] = { total: t, bySite: by }; }
  const balance = Math.max(...econ.decades.map(y => flowBalance(econ, y).worst));
  const events = econ.events.map(e => ({ site: e.site, year: e.year, kind: e.kind, ...(e.as ? { as: e.as } : {}), ...(e.why ? { why: e.why } : {}) }));
  // where the flows' ends that are not sites are: the market (the square), the port, the railway, the farms round the town
  const ends = { market: posOf('market').map(Math.round), 'import:port': (harbour ?? C).map(Math.round), 'export:port': (harbour ?? C).map(Math.round), 'import:rail': (station ?? C).map(Math.round), 'import:land': IMPORT.grain.map(Math.round) };
  plan.economy = {
    sites, flows, events, jobs, ends, ledger: econ.ledger, decades: econ.decades, balance, edits: editShapes, cover, lakes, rafts, marks, dress, tracks: tracks.length,
    resources: { bodies: res.bodies.map(b => ({ x: Math.round(b.x), z: Math.round(b.z), len: Math.round(b.len), grade: +b.grade.toFixed(2) })) },
    commerce, stats: { times, generic, convertedGeneric, candidates: cands.length, byTag: Object.fromEntries(['wild', 'river', 'town', 'works', 'quay', 'estate', 'shore', 'riverdown'].map(t => [t, cands.filter(c => c.tags.includes(t)).length])), sites: sites.length, pulled, early, ms: Math.round(performance.now() - t0) },
  };
  return plan.economy;
}

// buildings that can be converted (their walls kept, new windows)
const CONVERTIBLE = new Set(['mill', 'warehouse', 'works', 'brewery', 'shed', 'watermill', 'shipyard', 'tannery']);

// how each kind looks: its name, its lot in the open (w, d), the buildings it puts up by era, its pit and heap
// (radius, depth / height in m), and the things the page dresses it with. b(...) gives a building record's fields.
const KLOOK = {
  default: { name: 'works', build: ({ born, st, h }) => [{ b: { type: 'shed', style: st('brick', 'slate', 'industrial'), use: 'industry' } }] },
  logging: { name: 'logging camp', lot: [40, 30], build: ({ st }) => [{ b: { type: 'cottage', style: st('timber', 'thatch', 'cottage'), storeys: 1, use: 'industry' } }],
    dress: (s, lot) => [{ kind: 'logpile', at: [s.x + 12, s.z + 6], n: 3, from: s.from, to: s.to ?? 1e9 }, { kind: 'clearing', at: [s.x, s.z], r: 220, from: s.from, to: (s.to ?? 1910) + 40 }] },
  charcoal: { name: 'charcoal burners', lot: [30, 30], clear: 55, build: () => [],
    dress: (s) => Array.from({ length: 4 }, (_, k) => ({ kind: 'clamp', at: [s.x + Math.cos(k * 1.7) * 25, s.z + Math.sin(k * 1.7) * 25], from: s.from, to: s.to ?? 1e9, smoke: 'wood' })) },
  quarry: { name: 'quarry', lot: [50, 40], clear: 150, pit: { r: 85, depth: 26, benches: 4 }, heap: { r: 30, h: 12 },
    build: ({ born, end, st }) => [{ b: { type: 'cottage', style: st('stone', 'slate', 'cottage'), storeys: 1, use: 'industry' } }],
    dress: (s) => [{ kind: 'derrick', at: [s.x, s.z], from: s.from, to: Math.min(s.to ?? 1e9, 1930) }, { kind: 'blocks', at: [s.x + 14, s.z - 8], n: 3, from: s.from, to: s.to ?? 1e9 }] },
  mine: { name: 'hill mine', lot: [44, 34], clear: 80, heap: { r: 26, h: 12 },
    build: ({ born, st }) => [{ born: Math.max(born, 1710), b: { type: 'enginehouse', style: st('stone', 'slate', 'industrial'), use: 'industry' } }, { died: Math.max(born + 1, 1710), b: { type: 'cottage', style: st('stone', 'thatch', 'cottage'), storeys: 1, use: 'industry' } }],
    dress: (s) => [{ kind: 'adit', at: [s.x, s.z], from: s.from, to: s.to ?? 1e9 }, { kind: 'carts', at: [s.x, s.z], len: 40, from: s.from, to: s.to ?? 1e9 }] },
  deepmine: { name: 'colliery and ore mine', lot: [110, 90], clear: 190, heap: { r: 75, h: 42 },
    build: ({ st, born }) => [{ b: { type: 'headframe', style: st('brick', 'slate', 'industrial'), use: 'works', timber: born < 1880 } }],
    dress: (s) => [{ kind: 'carts', at: [s.x, s.z], len: 90, from: s.from, to: s.to ?? 1e9 }, { kind: 'conveyor', at: [s.x, s.z], len: 70, from: Math.max(s.from, 1920), to: s.to ?? 1e9 }] },
  claypit: { name: 'clay pit', lot: [30, 24], pit: { r: 60, depth: 7, benches: 1 }, build: () => [], dress: (s) => [{ kind: 'carts', at: [s.x, s.z], len: 30, from: Math.max(s.from, 1800), to: s.to ?? 1e9 }] },
  fishery: { name: 'fish quay', build: ({ st }) => [{ b: { type: 'shed', style: st('timber', 'slate', 'industrial'), height: 6, use: 'industry' } }], dress: (s) => [{ kind: 'fleet', at: [s.x, s.z], from: s.from, to: s.to ?? 1e9 }] },
  sawpit: { name: 'sawyers', build: ({ st }) => [{ b: { type: 'sawmill', style: st('timber', 'tile', 'cottage'), use: 'industry' } }], dress: (s) => [{ kind: 'logpile', at: [s.x, s.z], n: 1, from: s.from, to: s.to ?? 1e9 }] },
  watermill: { name: 'watermill', build: ({ st, h }) => [{ b: { type: 'watermill', style: st(h(1) < 0.6 ? 'stone' : 'timber', h(2) < 0.5 ? 'tile' : 'thatch', 'cottage'), use: 'industry' } }] },
  tannery: { name: 'tannery', build: ({ st }) => [{ b: { type: 'tannery', style: st('timber', 'tile', 'cottage'), use: 'industry' } }] },
  smithy: { name: 'forge and bloomery', build: ({ st }) => [{ b: { type: 'watermill', style: st('stone', 'slate', 'industrial'), storeys: 2, use: 'industry' } }], dress: (s) => [{ kind: 'smoke', at: [s.x, s.z], from: s.from, to: s.to ?? 1e9, smoke: 'fire' }] },
  alehouse: { name: 'brewhouse', build: ({ st, h }) => [{ b: { type: 'row', style: st(h(1) < 0.5 ? 'timber' : 'stone', 'tile', 'shop'), storeys: 3, use: 'night', roofKind: 'gablefront' } }] },
  weaver: { name: 'weavers', build: ({ st }) => [{ b: { type: 'row', style: st('timber', 'tile', 'cottage'), storeys: 3, use: 'industry', roofKind: 'gablefront' } }] },
  sawmill: { name: 'sawmill', build: ({ st, born }) => [{ b: { type: 'sawmill', style: st('timber', born < 1800 ? 'tile' : 'slate', 'industrial'), use: 'industry' } }], dress: (s) => [{ kind: 'logpile', at: [s.x, s.z], n: 4, from: s.from, to: s.to ?? 1e9 }] },
  brickworks: { name: 'brickworks', lot: [80, 60], clear: 110, pit: { r: 60, depth: 7, benches: 1 },
    build: ({ st }) => [{ b: { type: 'brickworks', kiln: 'bottle', style: st('brick', 'tile', 'industrial'), use: 'industry' } }],
    dress: (s) => [{ kind: 'bricks', at: [s.x, s.z], n: 4, from: s.from, to: s.to ?? 1e9 }] },
  ringkiln: { name: 'brick and tile works', lot: [100, 80], clear: 150, pit: { r: 95, depth: 12, benches: 2 },
    build: ({ st }) => [{ b: { type: 'brickworks', kiln: 'ring', style: st('brick', 'slate', 'industrial'), use: 'works' } }],
    dress: (s) => [{ kind: 'bricks', at: [s.x, s.z], n: 8, from: s.from, to: s.to ?? 1e9 }, { kind: 'carts', at: [s.x, s.z], len: 60, from: s.from, to: s.to ?? 1e9 }] },
  ropewalk: { name: 'ropewalk', build: ({ st }) => [{ b: { type: 'ropewalk', style: st('brick', 'tile', 'industrial'), use: 'industry' } }] },
  // a timber yard (sheerlegs over its slips, wooden hulls) until iron and steel ships, then a brick yard with gantries
  shipyard: { name: 'shipyard', build: ({ st, born, end }) => (born >= 1870 || end <= 1875
    ? [{ b: { type: 'shipyard', style: st(born < 1850 ? 'timber' : 'brick', born < 1850 ? 'tile' : 'metal', 'industrial'), use: born > 1880 ? 'works' : 'industry', water: 0, gantry: born >= 1870 } }]
    : [{ died: 1870, b: { type: 'shipyard', style: st('timber', 'tile', 'industrial'), use: 'industry', water: 0, gantry: false } },
      { born: 1870, b: { type: 'shipyard', style: st('brick', 'metal', 'industrial'), use: 'works', water: 0, gantry: true } }]) },
  warehouse: { name: 'warehouse', build: ({ st, h, born }) => [{ b: { type: 'warehouse', style: st(born < 1750 ? 'stone' : h(1) < 0.7 ? 'brick' : 'darkbrick', 'slate', born < 1750 ? 'cottage' : 'mill'), use: 'industry' } }], dress: (s) => [{ kind: 'crates', at: [s.x, s.z], from: s.from, to: s.to ?? 1e9 }] },
  textile: { name: 'textile mill', build: ({ st, h }) => [{ b: { type: 'mill', style: st(h(1) < 0.5 ? 'stone' : 'brick', 'slate', 'mill'), storeys: 4, roofKind: 'gable', use: 'industry', steam: false } }] },
  brewery: { name: 'brewery', build: ({ st }) => [{ b: { type: 'brewery', style: st('brick', 'slate', 'mill'), use: 'works' } }] },
  steammill: { name: 'cotton and wool mill', build: ({ st, h }) => [{ b: { type: 'mill', style: st(h(1) < 0.75 ? 'brick' : 'darkbrick', 'slate', 'mill'), storeys: 5 + Math.floor(h(2) * 2), roofKind: h(3) < 0.5 ? 'flat' : 'gable', use: 'works', steam: true } }] },
  steamsaw: { name: 'timber yard and saw mills', build: ({ st }) => [{ b: { type: 'shed', style: st('brick', 'metal', 'industrial'), factory: true, use: 'works' } }], dress: (s) => [{ kind: 'logpile', at: [s.x, s.z], n: 6, from: s.from, to: s.to ?? 1e9 }] },
  gasworks: { name: 'gasworks', build: ({ st }) => [{ b: { type: 'gasholder', style: st('metal', 'metal', 'none'), use: 'works' } }], dress: (s) => [{ kind: 'coalheap', at: [s.x, s.z], from: s.from, to: s.to ?? 1e9 }] },
  foundry: { name: 'foundry and engineering works', build: ({ st }) => [{ b: { type: 'works', foundry: true, style: st('darkbrick', 'slate', 'industrial'), use: 'works' } }] },
  factory: { name: 'factory', build: ({ st, h }) => [{ b: { type: 'works', style: st(h(1) < 0.6 ? 'brick' : 'darkbrick', h(2) < 0.6 ? 'slate' : 'metal', 'industrial'), use: 'works' } }] },
  dock: { name: 'docks', build: ({ st, h }) => [{ b: { type: 'warehouse', style: st('brick', 'slate', 'mill'), storeys: 6, use: 'works' } }], dress: (s) => [{ kind: 'cranes', at: [s.x, s.z], n: 3, from: s.from, to: s.to ?? 1e9 }] },
  terminal: { name: 'container terminal', build: ({ st }) => [{ b: { type: 'bigbox', style: st('metal', 'flat', 'none'), height: 9, length: 70, depth: 30, use: 'works' } }], dress: (s) => [{ kind: 'containers', at: [s.x, s.z], from: s.from, to: 1e9 }, { kind: 'gantry', at: [s.x, s.z], from: s.from, to: 1e9 }] },
  logistics: { name: 'logistics park', build: ({ st }) => [{ b: { type: 'bigbox', style: st('metal', 'flat', 'none'), use: 'works' } }], dress: (s) => [{ kind: 'trailers', at: [s.x, s.z], from: s.from, to: 1e9 }] },
  plant: { name: 'works', build: ({ st }) => [{ b: { type: 'bigbox', style: st('metal', 'flat', 'curtain'), height: 12, use: 'works' } }] },
  retail: { name: 'retail park', build: ({ st }) => [{ b: { type: 'bigbox', style: st('render', 'flat', 'curtain'), use: 'shop' } }], dress: (s) => [{ kind: 'parking', at: [s.x, s.z], from: s.from, to: 1e9 }] },
  mall: { name: 'shopping centre', build: ({ st }) => [{ b: { type: 'mall', style: st('render', 'flat', 'curtain'), use: 'shop' } }], dress: (s) => [{ kind: 'parking', at: [s.x, s.z], from: s.from, to: 1e9 }] },
  business: { name: 'business park', build: ({ st, h }) => [{ b: { type: 'tower', style: st('glass', 'flat', 'curtain'), towerStyle: st('glass', 'flat', 'curtain'), storeys: 4 + Math.floor(h(1) * 4), podium: 1, podiumDepth: 40, use: 'office' } }], dress: (s) => [{ kind: 'parking', at: [s.x, s.z], from: s.from, to: 1e9 }] },
};
