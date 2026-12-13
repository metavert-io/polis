// The harbour as ships use it, from the world and the city's plan (pure: the city's worker runs it, and so do the tests):
//   - the water ships may use: the sea and the main river's mouth, off the land, the piers and the other structures
//     (a cost grid: dearer near the shore), and a field over it to the roads (the sheltered anchorage the city's plan calls
//     its harbour): Daedala's shoreCost, seaField and seaRoute;
//   - offings (where ships come over the horizon), fishing grounds, anchorage spots;
//   - berths, each with its years, its kind, the line along its quay face, the side the water is, and its route out to the
//     roads: boats drawn up on the beach and moored in the river mouth (the village); the town's timber wharf (1250-1690)
//     and stone quay (1680 until the city's quays); the city's quays and both sides of its piers; a container pier with
//     its gantry cranes (from 1968); the ferry's two piers; a marina's pontoons (from 1965); a cruise berth (from 1990);
//   - the structures ships need that the city does not draw (the wharf, the old quay, the container pier, the ferry's far
//     pier, the marina, a lighthouse), for the page to draw.
import { shoreCost, seaField, seaRoute, routeClear, pointInPolygon, distToPolyline, polylineLength } from 'daedala/city';

const V2 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1]], add: (a, b) => [a[0] + b[0], a[1] + b[1]], mul: (a, k) => [a[0] * k, a[1] * k], len: a => Math.hypot(a[0], a[1]), norm: a => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; } };
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
// the point and direction at arclength s along a polyline
function along(line, s) {
  let acc = 0;
  for (let i = 1; i < line.length; i++) { const L = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); if (acc + L >= s || i === line.length - 1) { const t = L ? Math.min(1, Math.max(0, (s - acc) / L)) : 0; return { p: lerp2(line[i - 1], line[i], t), d: V2.norm(V2.sub(line[i], line[i - 1])), i }; } acc += L; }
  return { p: line[0], d: [1, 0], i: 0 };
}
function rect(a, b, w) { const d = V2.norm(V2.sub(b, a)), n = [-d[1], d[0]]; return [V2.add(a, V2.mul(n, w / 2)), V2.add(b, V2.mul(n, w / 2)), V2.sub(b, V2.mul(n, w / 2)), V2.sub(a, V2.mul(n, w / 2))]; }

export function planHarbour(pack, world, plan, { window: W = 6500 } = {}) {
  const H0 = plan.harbour; if (!H0) return null;
  const g = pack.grid, dx = g.dx, E = g.nx * dx / 2;
  const sea = (x, z) => world.waterAt(x, z);
  const C = plan.site.centre, mainRiver = pack.rivers.find(r => r.id === pack.flood?.river);
  let mouth = null, mouthDir = null, mouthW = 30, mouthLevel = 0;
  if (mainRiver) { const P = mainRiver.points, n = P.length / 3; mouth = [P[(n - 1) * 3], P[(n - 1) * 3 + 2]]; const q = [P[(n - 4) * 3], P[(n - 4) * 3 + 2]]; mouthDir = V2.norm(V2.sub(mouth, q)); mouthW = mainRiver.width[n - 1]; mouthLevel = P[(n - 1) * 3 + 1]; }
  const structures = [], berths = [];
  // ---------------------------------------------------------------- structures in the water (obstacles for the routes)
  const piers = (plan.piers ?? []).map(p => { const d = V2.norm(V2.sub(p.to, p.from)); return { ...p, poly: rect(p.from, V2.add(p.to, V2.mul(d, 16)), p.width + 30) }; });   // (a margin of more than half a cell's diagonal: a route between cell centres never clips the pier)
  const obstacles = piers.map(p => ({ poly: p.poly, year: p.year }));
  // (what really stands in the water, for the checks: the routes keep a margin round it, the obstacles above)
  const footprints = piers.map(p => ({ poly: rect(p.from, p.to, p.width), year: p.year }));
  // the quay line ships use: the city's (or the coast nearest the harbour)
  const quays = (plan.quays ?? []).filter(q => q.line.length > 4);
  // ---- the container pier (1968): out from the northern part of the quays, square to them, into deep water, clear of
  // the city's piers
  let container = null;
  for (const q of quays) {
    const L = polylineLength(q.line);
    for (let s = L * 0.45; s < L - 60; s += 20) {
      const { p, d } = along(q.line, s); let n = [-d[1], d[0]]; if (!sea(p[0] + n[0] * 30, p[1] + n[1] * 30).kind) n = [-n[0], -n[1]];
      const tip = V2.add(p, V2.mul(n, 300));
      if (piers.some(pr => Math.min(V2.len(V2.sub(pr.from, p)), V2.len(V2.sub(pr.to, tip))) < 120 || distToPolyline(pr.to[0], pr.to[1], [p, tip]).d < 80 || distToPolyline(pr.from[0], pr.from[1], [p, tip]).d < 80)) continue;
      let ok = true, dsum = 0; for (let t = 30; t <= 300; t += 15) { const w = sea(p[0] + n[0] * t, p[1] + n[1] * t); if (w.kind !== 'sea') { ok = false; break; } dsum += w.depth; }
      for (const side of [-1, 1]) for (let t = 40; t <= 300 && ok; t += 30) { const o = [p[0] + n[0] * t - d[0] * side * 60, p[1] + n[1] * t - d[1] * side * 60]; if (sea(o[0], o[1]).kind !== 'sea') ok = false; }
      if (!ok) continue;
      const score = dsum + s * 0.01;
      if (!container || score > container.score) container = { from: p, to: tip, n, d, width: 64, score, year: 1968 };
    }
  }
  if (container) { container.poly = rect(container.from, container.to, container.width); footprints.push({ poly: container.poly, year: 1968 }); obstacles.push({ poly: rect(V2.sub(container.from, V2.mul(container.n, 4)), V2.add(container.to, V2.mul(container.n, 16)), container.width + 30), year: 1968 }); structures.push({ kind: 'terminal', years: [1968, 1e9], from: container.from, to: container.to, width: container.width, top: 2.6 }); }

  // ---- what the harbour dredges (the city's ground edits lower the bed there from the year): round the piers, along the
  // quays' water side, the container pier, the town's wharf and old quay; the marina and the ferry's pier are added below
  const dredge = [];
  // (one basin along the whole frontage out past the pier heads, not holes round each pier)
  const reach = piers.length ? Math.max(...piers.map(p => Math.hypot(p.to[0] - p.from[0], p.to[1] - p.from[1]))) + 70 : 120;
  for (const q of quays) for (let i = 0; i + 1 < q.line.length; i += 3) {
    const a = q.line[i], b = q.line[Math.min(q.line.length - 1, i + 3)], d = V2.norm(V2.sub(b, a)); let n = [-d[1], d[0]]; if (!sea(a[0] + n[0] * 30, a[1] + n[1] * 30).kind) n = [-n[0], -n[1]];
    dredge.push({ year: q.year, a: V2.add(a, V2.mul(n, reach / 2)), b: V2.add(b, V2.mul(n, reach / 2)), r: reach / 2 + 10, depth: 8, feather: 120 });
  }
  for (const p of piers) dredge.push({ year: p.year, a: p.from, b: p.to, r: p.width / 2 + 40, depth: 8, feather: 90 });
  if (container) dredge.push({ year: 1968, a: container.from, b: V2.add(container.to, V2.mul(container.n, 40)), r: container.width / 2 + 75, depth: 12, feather: 140 });
  // (each shape's box first: most cells are nowhere near the harbour's works)
  const inDredge = (x, z) => { let d = 0; for (const s of dredge) { if (x < Math.min(s.a[0], s.b[0]) - s.r || x > Math.max(s.a[0], s.b[0]) + s.r || z < Math.min(s.a[1], s.b[1]) - s.r || z > Math.max(s.a[1], s.b[1]) + s.r) continue; if (distToPolyline(x, z, [s.a, s.b]).d < s.r) d = Math.max(d, s.depth); } return d; };
  // ---- the cost grid over a window round the harbour, the river's mouth in it
  const x0 = Math.max(-E, H0[0] - W), x1 = Math.min(E, H0[0] + W), z0 = Math.max(-E, H0[1] - W), z1 = Math.min(E, H0[1] + W);
  const nx = Math.floor((x1 - x0) / dx), nz = Math.floor((z1 - z0) / dx), origin = [x0, z0];
  const water = { nx, nz, dx, origin, data: new Uint8Array(nx * nz) };
  const inObstacle = (x, z, before = 1e9) => obstacles.some(o => o.year < before && pointInPolygon(x, z, o.poly));
  const depthAt = new Float32Array(nx * nz);
  // (the pack's own water codes and bed at each cell: 1 sea, 3 the river's channel; the river only by its mouth)
  const obsBox = obstacles.map(o => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of o.poly) { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); } return [a, b, c, d]; });
  const inObstacleFast = (x, z) => obstacles.some((o, k) => x >= obsBox[k][0] && x <= obsBox[k][2] && z >= obsBox[k][1] && z <= obsBox[k][3] && pointInPolygon(x, z, o.poly));
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * dx, z = z0 + (k + 0.5) * dx, code = world.sample('water', x, z);
    if (code !== 1 && code !== 3) continue;
    if (code === 3 && (!mouth || Math.hypot(x - mouth[0], z - mouth[1]) > 450 || sea(x, z).kind !== 'river')) continue;
    if (inObstacleFast(x, z)) continue;
    const dep = code === 3 ? Math.max(0, mouthLevel - world.baseHeightAt(x, z)) : Math.max(0, -world.baseHeightAt(x, z));
    water.data[k * nx + i] = 1; depthAt[k * nx + i] = Math.max(dep, inDredge(x, z));
  }
  const cellDepth = (x, z) => { const i = Math.floor((x - x0) / dx), k = Math.floor((z - z0) / dx); return i < 0 || k < 0 || i >= nx || k >= nz ? 0 : depthAt[k * nx + i]; };
  const shoreDist = (x, z) => { const w = sea(x, z); if (w.kind === 'river') return 12; return Math.max(0, -world.sample('coastDist', x, z)); };
  // (shallow water counts as near the shore: ships keep to the deep water and boats may still reach a beach)
  const cost = shoreCost(water, { shoreDist: (x, z) => Math.min(shoreDist(x, z), cellDepth(x, z) * 25), clearance: 170, penalty: 6 });
  // ships may not leave the water, the piers or the structures, nor the window
  const passable = (x, z, before = 1e9) => { if (x < x0 || z < z0 || x >= x1 || z >= z1) return false; const w = sea(x, z); if (!w.kind || w.kind === 'lake') return false; return !inObstacle(x, z, before); };
  const costAt = (x, z) => { const i = Math.floor((x - x0) / dx), k = Math.floor((z - z0) / dx); return i < 0 || k < 0 || i >= nx || k >= nz ? Infinity : cost.data[k * nx + i]; };
  // the roads: the plan's harbour, or the nearest open water to it
  let roads = H0.slice();
  if (!(costAt(...roads) < 3)) { let bd = Infinity; for (let k = 0; k < nz; k += 2) for (let i = 0; i < nx; i += 2) { const c = cost.data[k * nx + i]; if (!(c < 1.5)) continue; const x = x0 + (i + 0.5) * dx, z = z0 + (k + 0.5) * dx, d = Math.hypot(x - H0[0], z - H0[1]); if (d < bd) { bd = d; roads = [x, z]; } } }
  const field = seaField(cost, [roads]);
  const fieldAt = (x, z) => { const i = Math.floor((x - x0) / dx), k = Math.floor((z - z0) / dx); return i < 0 || k < 0 || i >= nx || k >= nz ? Infinity : field.dist[k * nx + i]; };
  const route = from => { const r = seaRoute(field, from, { passable, step: 15 }); return r.ok ? r.points : null; };

  // ---------------------------------------------------------------- offings: open water at the window's far edge
  const offCand = [];
  for (let k = 0; k < nz; k += 3) for (let i = 0; i < nx; i += 3) {
    const edge = Math.min(i, k, nx - 1 - i, nz - 1 - k); if (edge > 12) continue;
    const x = x0 + (i + 0.5) * dx, z = z0 + (k + 0.5) * dx; if (!(field.dist[k * nx + i] < Infinity) || shoreDist(x, z) < 900) continue;
    offCand.push([x, z, Math.hypot(x - roads[0], z - roads[1])]);
  }
  offCand.sort((a, b) => b[2] - a[2]);
  // the farthest, then the far ones most apart in bearing from those already chosen
  const offings = [], bearing = c => Math.atan2(c[1] - roads[1], c[0] - roads[0]), dAng = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const far = offCand.filter(c => c[2] > (offCand[0]?.[2] ?? 0) * 0.6);
  if (far.length) offings.push(far[0]);
  while (offings.length < 3) { let best = null, bs = 0.35; for (const c of far) { const s = Math.min(...offings.map(o => dAng(bearing(o), bearing(c)))); if (s > bs) { bs = s; best = c; } } if (!best) break; offings.push(best); }
  for (const o of offings) o.length = 2;
  const offRoutes = offings.map(o => route(o)).filter(Boolean);
  // fishing grounds: open water 2.5 to 6 km out
  const grounds = [];
  for (let k = 0; k < nz && grounds.length < 10; k += 7) for (let i = 0; i < nx && grounds.length < 10; i += 7) {
    const x = x0 + (i + 0.5) * dx, z = z0 + (k + 0.5) * dx, d = Math.hypot(x - roads[0], z - roads[1]);
    if (d < 2500 || d > 6000 || !(field.dist[k * nx + i] < Infinity) || shoreDist(x, z) < 500) continue;
    if (grounds.every(q => Math.hypot(q.at[0] - x, q.at[1] - z) > 700)) { const r = route([x, z]); if (r) grounds.push({ at: [x, z], route: r }); }
  }
  // ---------------------------------------------------------------- berths
  let nextId = 0;
  const addBerth = (b, off = 35) => {
    const mid = lerp2(b.a, b.b, 0.5), len = V2.len(V2.sub(b.b, b.a));
    // (its approach: on the water and clear of what stands there in its years)
    let approach = null;
    for (let t = off; t < off + 90; t += 10) { const q = V2.add(mid, V2.mul(b.n, t)); if (fieldAt(...q) < Infinity && passable(...q, b.years[1])) { approach = q; break; } }
    if (!approach) return null;
    const r = b.route ?? route(approach); if (!r) return null;
    const w = sea(...V2.add(mid, V2.mul(b.n, 8)));
    const out = { id: nextId++, len, mid, depth: w.depth ?? 0, level: w.kind === 'river' ? w.level : 0, approach, route: r, ...b };
    berths.push(out); return out;
  };
  const waterSide = (p, d, probe = 25) => { const n = [-d[1], d[0]], a = world.sample('coastDist', p[0] + n[0] * probe, p[1] + n[1] * probe), b = world.sample('coastDist', p[0] - n[0] * probe, p[1] - n[1] * probe); return a < b ? n : [-n[0], -n[1]]; };
  // slots along a stretch of a quay line [s0, s1]: as many of `slot` m as fit
  const slots = (line, s0, s1, slot, extra) => {
    const out = [];
    for (let s = s0; s + slot <= s1 + 1e-6; s += slot) {
      const A = along(line, s), B = along(line, s + slot), d = V2.norm(V2.sub(B.p, A.p)), n = waterSide(lerp2(A.p, B.p, 0.5), d);
      out.push({ a: A.p, b: B.p, n, ...extra });
    }
    return out;
  };
  // the quay line nearest the old town, run from its end nearest the town
  const oldEnd = q => { const a = q.line[0], b = q.line[q.line.length - 1]; return Math.hypot(a[0] - C[0], a[1] - C[1]) <= Math.hypot(b[0] - C[0], b[1] - C[1]) ? q.line : q.line.slice().reverse(); };
  const main = quays.length ? quays.slice().sort((a, b) => Math.min(...[a.line[0], a.line[a.line.length - 1]].map(p => Math.hypot(p[0] - C[0], p[1] - C[1]))) - Math.min(...[b.line[0], b.line[b.line.length - 1]].map(p => Math.hypot(p[0] - C[0], p[1] - C[1]))))[0] : null;
  const cityYear = main ? main.year : 1863;
  if (main) {
    const line = oldEnd(main), L = polylineLength(line);
    // where the piers meet the line (they and the container pier cut it into stretches)
    const cuts = [...piers.map(p => p.from), ...(container ? [container.from] : [])].map(p => distToPolyline(p[0], p[1], line)).map(q => { let acc = 0; for (let i = 1; i <= q.i; i++) acc += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); return acc + q.t * Math.hypot(line[q.i + 1]?.[0] - line[q.i][0] || 0, line[q.i + 1]?.[1] - line[q.i][1] || 0); }).sort((a, b) => a - b);
    // the timber wharf (1250-1690) and the stone quay (1680 until the city's) on the stretch nearest the town
    const wharfL = Math.min(L, 240), oldL = Math.min(L, cuts.length ? Math.max(300, cuts[0] - 20) : 480);
    structures.push({ kind: 'wharf', years: [1250, 1690], line: line.filter((_, i) => along(line, 0) && i <= along(line, wharfL).i + 1).slice(), s1: wharfL });
    structures.push({ kind: 'oldquay', years: [1680, cityYear], line, s1: oldL });
    { const A0 = along(line, 0), A1 = along(line, Math.max(wharfL, oldL)), n0 = waterSide(A0.p, A0.d, 25);
      dredge.push({ year: 1250, a: V2.add(A0.p, V2.mul(n0, 22)), b: V2.add(along(line, wharfL).p, V2.mul(n0, 22)), r: 22, depth: 3.5, feather: 40 }, { year: 1680, a: V2.add(A0.p, V2.mul(n0, 30)), b: V2.add(A1.p, V2.mul(n0, 30)), r: 32, depth: 6, feather: 60 }); }
    // (ships lie along the wharf's outer edge, 7 m out over the water; along the old quay's wall)
    for (const b of slots(line, 10, wharfL - 5, 38, { kind: 'wharf', years: [1250, 1690], small: false, off: 7 })) addBerth(b, 36);
    for (const b of slots(line, 10, oldL - 10, 52, { kind: 'quay', years: [1680, cityYear], off: 1.2 })) addBerth(b, 38);
    // the city's quays: stretches between the piers, long slots for steamers, short ones left over for small craft; the
    // stretch nearest the town is the fishing harbour and (later) the cruise berth
    const edges = [0, ...cuts, L];
    for (let j = 0; j + 1 < edges.length; j++) {
      const s0 = edges[j] + (j ? 16 : 8), s1 = edges[j + 1] - (j + 1 < edges.length - 1 ? 16 : 8); if (s1 - s0 < 30) continue;
      if (j === 0) {
        // the fishing harbour: short slots; then the cruise berth over the same stretch from 1990
        for (const b of slots(line, s0, s1, 30, { kind: 'fishing', years: [Math.min(cityYear, 1700), 1e9], small: true })) addBerth(b, 25);
        continue;
      }
      if (j === 1 && s1 - s0 >= 150) { const len = Math.min(170, s1 - s0); for (const b of slots(line, s0, s0 + len, len, { kind: 'cruise', years: [1990, 1e9] })) addBerth(b, 45); for (const b of slots(line, s0, s1, Math.min(110, s1 - s0), { kind: 'quay', years: [cityYear, 1990] })) addBerth(b, 40); continue; }
      const big = Math.floor((s1 - s0) / 100);
      for (const b of slots(line, s0, s0 + big * ((s1 - s0) / Math.max(1, big)), (s1 - s0) / Math.max(1, big), { kind: 'quay', years: [cityYear, 1e9] })) if (big) addBerth(b, 40);
      if (!big) for (const b of slots(line, s0, s1, 32, { kind: j === 2 ? 'tug' : 'fishing', years: [cityYear, 1e9], small: true })) addBerth(b, 25);
    }
    // the river mouth's end of the line: tugs wait there before the city's quays
  }
  // both sides of each pier; cranes on them from 25 years after the pier
  for (const p of piers) {
    const d = V2.norm(V2.sub(p.to, p.from)), n = [-d[1], d[0]], L = V2.len(V2.sub(p.to, p.from));
    for (const s of [1, -1]) {
      const off = V2.mul(n, s * p.width / 2), a = V2.add(V2.add(p.from, V2.mul(d, 14)), off), b = V2.add(V2.add(p.from, V2.mul(d, L - 4)), off);
      addBerth({ a, b, n: V2.mul(n, s), kind: 'pier', years: [p.year, 1e9], cranes: p.year + 20, pier: p }, 40);
    }
  }
  // the container pier: the deeper side for the container ship (gantry cranes), the other for coasters
  if (container) {
    const { from, to, n: out, width } = container, d = V2.norm(V2.sub(to, from)), n = [-d[1], d[0]];
    const sides = [1, -1].map(s => { const o = V2.mul(n, s * width / 2), a = V2.add(V2.add(from, V2.mul(d, 40)), o), b = V2.add(V2.add(from, V2.mul(d, 296)), o); let dep = 0; for (let t = 0.1; t < 1; t += 0.2) dep += sea(...V2.add(lerp2(a, b, t), V2.mul(n, s * 40))).depth ?? 0; return { a, b, n: V2.mul(n, s), dep }; }).sort((p, q) => q.dep - p.dep);
    addBerth({ ...sides[0], kind: 'container', years: [1968, 1e9], gantries: 3 }, 55);
    addBerth({ ...sides[1], kind: 'quay', years: [1968, 1e9] }, 45);
  }
  // the ferry: a pier at the quays (the cruise stretch's far end, or the first pier) and one across the bay
  let ferry = null;
  {
    const homeB = berths.find(b => b.kind === 'pier') ?? berths.find(b => b.kind === 'quay' && b.years[0] >= cityYear);
    if (homeB && pack.coast) {
      const A = homeB.approach, portPts = [...quays.flatMap(q => q.line), ...piers.map(p => p.to), ...(container ? [container.to] : [])];
      let best = null;
      for (const c of pack.coast) for (let i = 0; i < c.points.length; i += 8) {
        // another shore across open water: far from the port, the straight line over to it on the water
        const p = [c.points[i], c.points[i + 1]], dA = V2.len(V2.sub(p, A)); if (dA < 1200 || dA > 4500) continue;
        if (portPts.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 900)) continue;
        let wet = 0, all = 0; for (let t = 0.05; t < 0.95; t += 0.03) { all++; if (sea(...lerp2(A, p, t)).kind === 'sea') wet++; } if (wet < all * 0.88) continue;
        // a jetty from the shore out 70 m into water at least 3 m deep
        const n = V2.norm([-world.sample('coastDist', p[0] + 5, p[1]) + world.sample('coastDist', p[0] - 5, p[1]), -world.sample('coastDist', p[0], p[1] + 5) + world.sample('coastDist', p[0], p[1] - 5)]);
        let tip = null; for (let t = 40; t <= 200; t += 10) { const q = V2.add(p, V2.mul(n, t)), w = sea(...q); if (w.kind !== 'sea') break; if (w.depth >= 1.2) { tip = q; break; } }
        if (!tip || !passable(...V2.add(tip, V2.mul(n, 30)))) continue;
        const score = Math.abs(dA - 2200) + Math.hypot(p[0] - C[0], p[1] - C[1]) * 0.25;
        if (!best || score < best.score) best = { p, tip, n, score };
      }
      if (best) {
        structures.push({ kind: 'jetty', years: [1878, 1e9], from: best.p, to: best.tip, width: 9, top: 1.8 });
        const d = best.n, side = [-d[1], d[0]];
        const a = V2.add(V2.sub(best.tip, V2.mul(d, 45)), V2.mul(side, 4.5)), b = V2.add(best.tip, V2.mul(side, 4.5));
        dredge.push({ year: 1878, a: best.p, b: V2.add(best.tip, V2.mul(d, 40)), r: 45, depth: 4.5 });
        const fB = seaField(cost, [V2.add(best.tip, V2.mul(d, 30))]);
        const rAB = seaRoute(fB, homeB.approach, { passable, step: 15 });
        const far = addBerth({ a, b, n: side, kind: 'ferry', years: [1878, 1e9], small: true }, 30);
        if (far && rAB.ok) ferry = { home: homeB.id, far: far.id, path: rAB.points };
      }
    }
  }
  // the marina (1965): pontoons off a sheltered shore near the town, away from the quays and the river's mouth
  {
    let best = null;
    const quayPts = quays.flatMap(q => q.line), mainRoutes = offRoutes.flat();
    for (const c of pack.coast ?? []) for (let i = 0; i < c.points.length; i += 4) {
      const p = [c.points[i], c.points[i + 1]], dc = Math.hypot(p[0] - C[0], p[1] - C[1]); if (dc > 2600 || dc < 300) continue;
      if (quayPts.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 350) || (mouth && Math.hypot(mouth[0] - p[0], mouth[1] - p[1]) < 250)) continue;
      const n = V2.norm([world.sample('coastDist', p[0] - 5, p[1]) - world.sample('coastDist', p[0] + 5, p[1]), world.sample('coastDist', p[0], p[1] - 5) - world.sample('coastDist', p[0], p[1] + 5)]);
      let ok = true; for (const t of [20, 60, 100]) for (const s of [-75, 0, 75]) { const q = [p[0] + n[0] * t - n[1] * s, p[1] + n[1] * t + n[0] * s], w = sea(...q); if (w.kind !== 'sea' || inObstacle(...q)) ok = false; }
      if (!ok || mainRoutes.some(q => Math.hypot(q[0] - p[0] - n[0] * 60, q[1] - p[1] - n[1] * 60) < 160)) continue;
      const shelter = world.sample('shelter', p[0] + n[0] * 60, p[1] + n[1] * 60), score = shelter * 3 - dc / 1500;
      if (!best || score > best.score) best = { p, n, score };
    }
    if (best) {
      const { p, n } = best, t = [-n[1], n[0]], fingers = [];
      for (let f = -2; f <= 2; f++) {
        const a = V2.add(V2.add(p, V2.mul(n, 12)), V2.mul(t, f * 30)), b = V2.add(a, V2.mul(n, 85));
        fingers.push([a, b]); obstacles.push({ poly: rect(V2.sub(a, V2.mul(n, 6)), b, 6), year: 1965 }); footprints.push({ poly: rect(a, b, 2.4), year: 1965 });
        for (const s of [-1, 1]) for (let u = 14; u < 82; u += 7.5) { const q0 = V2.add(V2.add(a, V2.mul(n, u)), V2.mul(t, s * 2)), q1 = V2.add(q0, V2.mul(n, 6.5)); berths.push({ id: nextId++, a: q0, b: q1, n: V2.mul(t, s), len: 6.5, mid: lerp2(q0, q1, 0.5), kind: 'marina', years: [1965, 1e9], small: true, depth: 3, level: 0, approach: null, route: null, marina: true }); }
      }
      // the marina's way out: from its mouth to the roads
      const gate = V2.add(V2.add(p, V2.mul(n, 115)), V2.mul(t, 0)), r = route(gate);
      dredge.push({ year: 1965, a: V2.add(p, V2.mul(n, 5)), b: V2.add(p, V2.mul(n, 110)), r: 80, depth: 3.5 });
      if (r) { structures.push({ kind: 'marina', years: [1965, 1e9], fingers, base: [V2.add(p, V2.mul(t, -75)), V2.add(p, V2.mul(t, 75))], n, gate, route: r }); for (const b of berths) if (b.marina) { b.approach = gate; b.route = r; } }
      else for (let i = berths.length - 1; i >= 0; i--) if (berths[i].marina) berths.splice(i, 1);
    }
  }
  // the village's boats: drawn up on the beach near the river's mouth, moored in the river
  if (mouth) {
    const beach = [];
    for (const c of pack.coast ?? []) for (let i = 0; i < c.points.length; i += 2) {
      const p = [c.points[i], c.points[i + 1]], dm = Math.hypot(p[0] - mouth[0], p[1] - mouth[1]); if (dm > 700 || dm < 60) continue;
      const n = V2.norm([world.sample('coastDist', p[0] + 5, p[1]) - world.sample('coastDist', p[0] - 5, p[1]), world.sample('coastDist', p[0], p[1] + 5) - world.sample('coastDist', p[0], p[1] - 5)]);   // toward the land
      const up = V2.add(p, V2.mul(n, 7)), hUp = world.heightAt(...up); if (hUp > 1.6 || hUp < 0.1) continue;
      if (beach.some(b => Math.hypot(b.p[0] - p[0], b.p[1] - p[1]) < 9)) continue;
      const launch = V2.add(p, V2.mul(n, -25)); if (!passable(...launch)) continue;
      beach.push({ p, up, n, launch });
    }
    beach.sort((a, b) => Math.hypot(a.p[0] - mouth[0], a.p[1] - mouth[1]) - Math.hypot(b.p[0] - mouth[0], b.p[1] - mouth[1]));
    for (const b of beach.slice(0, 12)) { const r = route(b.launch); if (!r) continue; const t = [-b.n[1], b.n[0]]; berths.push({ id: nextId++, a: V2.add(b.up, V2.mul(t, -2.5)), b: V2.add(b.up, V2.mul(t, 2.5)), n: V2.mul(b.n, -1), len: 9, mid: b.up, beach: true, ground: world.heightAt(...b.up), kind: 'beach', years: [1000, 1520], small: true, depth: 0, level: 0, approach: b.launch, route: r }); }
    // moorings along the river's last reach, by both banks
    if (mainRiver) {
      const P = mainRiver.points, n = P.length / 3;
      for (let k = n - 2; k > 0 && k > n - 40; k -= 2) {
        const p = [P[k * 3], P[k * 3 + 2]], q = [P[(k + 1) * 3], P[(k + 1) * 3 + 2]], d = V2.norm(V2.sub(q, p)), nn = [-d[1], d[0]], w = mainRiver.width[k];
        if (Math.hypot(p[0] - mouth[0], p[1] - mouth[1]) > 380 || w < 18) continue;
        for (const s of [-1, 1]) {
          const c = V2.add(p, V2.mul(nn, s * (w / 2 - 5))), a = V2.sub(c, V2.mul(d, 4)), b = V2.add(c, V2.mul(d, 4));
          if (sea(...c).kind !== 'river') continue;
          const out = V2.add(p, V2.mul(nn, s * (w / 2 - 14)));
          addBerth({ a, b, n: V2.mul(nn, -s), kind: 'mooring', years: [1000, 1720], small: true, river: true }, 0) ?? null;
          const last = berths[berths.length - 1]; if (last && last.kind === 'mooring') { last.approach = out; last.route = route(out) ?? last.route; last.level = sea(...c).level; }
        }
      }
    }
  }
  // anchorage spots round the roads, off the routes in
  const routesIn = [...offRoutes.flat(), ...berths.filter(b => b.route).flatMap(b => b.route)];
  const anchorage = [];
  for (let r = 260; r < 1800 && anchorage.length < 12; r += 110) for (let a = 0; a < 32 && anchorage.length < 12; a++) {
    const p = [roads[0] + Math.cos(a / 32 * 6.283) * r, roads[1] + Math.sin(a / 32 * 6.283) * r], w = sea(...p);
    if (w.kind !== 'sea' || w.depth < 4 || shoreDist(...p) < 160 || !(fieldAt(...p) < Infinity)) continue;
    if (routesIn.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 70) || anchorage.some(q => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 150)) continue;
    const rt = route(p); if (rt) anchorage.push({ at: p, route: rt });
  }
  // a lighthouse on the headland ships pass nearest on the way in (from 1700), lights at the pier heads (from 1880)
  if (offRoutes[0]) {
    let near = null;
    for (const q of offRoutes[0]) { if (Math.hypot(q[0] - roads[0], q[1] - roads[1]) < 1500) continue; const s = shoreDist(...q); if (!near || s < near.s) near = { q, s }; }
    if (near) {
      // the land nearest that point: walk outward until dry and a few metres up
      let best = null;
      for (let a = 0; a < 48; a++) { const d = [Math.cos(a / 48 * 6.283), Math.sin(a / 48 * 6.283)]; for (let t = 20; t < near.s + 400; t += 10) { const p = V2.add(near.q, V2.mul(d, t)); if (!sea(...p).kind && world.heightAt(...p) > 3) { if (!best || t < best.t) best = { p, t }; break; } } }
      if (best) structures.push({ kind: 'lighthouse', years: [1700, 1e9], at: V2.add(best.p, V2.mul(V2.norm(V2.sub(best.p, near.q)), 15)) });
    }
  }
  return {
    roads, offings, offRoutes, grounds, anchorage, berths, structures, ferry, container, dredge, piers: piers.map(p => ({ from: p.from, to: p.to, width: p.width, year: p.year })), mouth, mouthLevel, cityYear,
    grid: { nx, nz, dx, origin, cost: cost.data, dist: field.dist, water: water.data },
    obstacles, footprints,
  };
}
// a route's check: every metre on the water and off the structures (the tests use it)
export function harbourPassable(world, H, year = 1e9) { return (x, z) => { const w = world.waterAt(x, z); if (!w.kind || w.kind === 'lake') return false; return !(H.footprints ?? H.obstacles).some(o => o.year <= year && pointInPolygon(x, z, o.poly)); }; }
export { routeClear };
