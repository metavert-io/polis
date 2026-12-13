// The city's fires as history (runs in the city's worker and in the tests; no three.js). Called from planCity once the
// buildings stand on their lots and before the street furniture, so everything after it (the meshes, the economy, transport) sees
// the town the fire left:
//   1. The great fire (about 1690): the old town as it stood that night (its timber houses, some still thatched), a fire
//      in a bakery, Daedala's urbanfire over the buildings' footprints with the night's gale turning and dropping over
//      three days; bucket chains on the newest fires and the houses next to them; on the second day houses pulled down
//      and blown up in a band ahead of the fire (and a second band if it gets past the first).
//   2. The rebuild: the blocks it mostly burned are replanned. Their lanes come out of the network (kept as plan.fire
//      .lostNet, drawn until they are cleared), new straight streets are laid on the angle the 1830s grid later takes,
//      wider, with lots behind a building line, and brick and stone houses go up over twenty years. Elsewhere what burned
//      is rebuilt on its own lot. From then on growth obeys the rules (rules.js: no timber walls, no thatch).
//   3. Stations by era (parish engines at the churches and the market hall; then stations sited by coverage).
//   4. Later fires: seeded events in later eras, each answered by that year's service, engines routed over the streets.
// simulateFire() is the same machinery for any building in any year (the start-a-fire tool).
import { createUrbanFire, STAGE } from 'daedala/solvers/urbanfire';
import { buildBuildings, networkDijkstra, Network, pointInPolygon, centroid, signedArea, inset, simplifyPolygon, stripParcels, distToSegment, segIntersect, distToPolyline, convexHull, hash01, rng, styleOf, WALL, ROOFS, WINDOWS } from 'daedala/city';
import { GREAT_FIRE, greatStartYear, SECONDS_PER_YEAR, fireRules, obey, fireWall, fireRoof, wallOf, roofOf, withRoof, serviceAt, SERVICES, STATIONS_PER_ERA, useOf, sprinkled } from './rules.js';

const INF = 1e9;
const standing = (b, y) => b.born <= y && (b.died ?? INF) > y;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rot = (v, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };

// footprints of buildings (plan indices) from Daedala's typologies: the main body (largest) and the tallest height
export function footprintsOf(plan, idxs) {
  const { footprints } = buildBuildings(idxs.map(k => ({ ...plan.buildings[k], id: k })), { ground: () => 0 });
  const out = new Map();
  for (const f of footprints) {
    const A = Math.abs(signedArea(f.poly)), o = out.get(f.id);
    if (!o) out.set(f.id, { poly: f.poly, height: f.height, area: A }); else { o.height = Math.max(o.height, f.height); if (A > o.area) { o.poly = f.poly; o.area = A; } }
  }
  return out;
}
// the urbanfire list for some buildings (plan indices) with their footprints
function fireList(plan, idxs, fp) {
  const list = [], idx = [];
  for (const k of idxs) {
    const f = fp.get(k); if (!f || f.area < 6) continue;
    const b = plan.buildings[k];
    list.push({ poly: f.poly, height: f.height, storeys: b.storeys ?? Math.max(1, Math.round(f.height / 3.2)), wall: fireWall(b.style), roof: fireRoof(b.style), use: useOf(b), sprinklers: sprinkled(b) });
    idx.push(k);
  }
  return { list, idx };
}

// ---------------------------------------------------------------- running a fire with the people answering it
// opts: { plan, net, year (start), start (plan index), wind: { speed, toward }, weather?: [[h, speed, turn]...], seed,
// radius, fp (footprints Map, or made here), stations ([{ id, pos, kind, from, to, engines }]), great: bool, maxHours }
export function runFire(o) {
  const { plan, net, year } = o, svc = o.service ?? serviceAt(year), R = rng(o.seed ?? 1);
  const p0 = plan.buildings[o.start], c0 = centroid(p0.lot), radius = o.radius ?? 480;
  const idxs = []; plan.buildings.forEach((b, k) => { if (b.lot && standing(b, year)) { const c = b.lot[0]; if (Math.hypot(c[0] - c0[0], c[1] - c0[1]) < radius) idxs.push(k); } });
  const fp = o.fp ?? footprintsOf(plan, idxs);
  const { list, idx } = fireList(plan, idxs, fp);
  const local = new Map(idx.map((k, i) => [k, i])), si = local.get(o.start);
  if (si === undefined) return null;
  const wind0 = o.wind.toward, windAt = h => {
    if (!o.weather) return o.wind;
    const W = o.weather; let a = W[0], b = W[W.length - 1];
    for (let i = 0; i + 1 < W.length; i++) if (h >= W[i][0] && h <= W[i + 1][0]) { a = W[i]; b = W[i + 1]; break; }
    const f = b[0] > a[0] ? clamp((h - a[0]) / (b[0] - a[0]), 0, 1) : 0;
    return { speed: a[1] + (b[1] - a[1]) * f, toward: rot(wind0, a[2] + (b[2] - a[2]) * f) };
  };
  const F = createUrbanFire({ buildings: list, wind: windAt(0), seed: (o.seed ?? 1) * 7 + 3, dt: o.dt ?? 30 });
  F.ignite(si, 0);
  // the alarm and who comes
  const detect = svc.detect * (o.detectX ?? 1) * (0.7 + 0.6 * R()), responders = [];
  const centre = list[si].poly.reduce((s, p) => [s[0] + p[0] / list[si].poly.length, s[1] + p[1] / list[si].poly.length], [0, 0]);
  if (svc.kind === 'buckets') {
    for (let k = 0; k < svc.units; k++) responders.push({ kind: 'buckets', station: null, units: 1, flow: svc.flow, depart: detect, arrive: detect + svc.turnout * (0.7 + 0.6 * R()), route: null });
  } else if (net && o.stations?.length) {
    const live = o.stations.filter(s => s.from <= year && s.to > year);
    const routes = routeFrom(net, centre, live.map(s => s.pos), year, svc.speed);
    const order = live.map((s, i) => ({ s, r: routes[i] })).filter(q => q.r).sort((a, b) => a.r.time - b.r.time);
    // first alarm: the nearest two stations (one for the parish engines); a second alarm later if it has spread
    order.forEach((q, n) => {
      const second = n >= (svc.kind === 'parish' ? 1 : 2); if (n >= 4) return;
      const depart = detect + svc.turnout + (second ? 1200 : 0);
      for (let u = 0; u < (q.s.engines ?? svc.units); u++) responders.push({ kind: svc.kind, station: q.s.id, units: 1, flow: svc.flow, depart: depart + u * 20, arrive: depart + u * 20 + q.r.time, route: q.r.pts, edges: q.r.edges, second });
    });
  }
  // firebreaks (the great fire): pulled down in a band across the wind ahead of the front, nearest the fire first
  const breaks = [], pull = [];
  const cx = Float64Array.from(list, b => b.poly.reduce((s, p) => s + p[0], 0) / b.poly.length), cz = Float64Array.from(list, b => b.poly.reduce((s, p) => s + p[1], 0) / b.poly.length);
  function orderBreak(t, ahead) {
    const w = windAt(t / 3600).toward, along = i => (cx[i] - cx[si]) * w[0] + (cz[i] - cz[si]) * w[1], across = i => -(cx[i] - cx[si]) * w[1] + (cz[i] - cz[si]) * w[0];
    // (the front: the 85th percentile of how far downwind what has caught lies, so a spot fire a brand started far ahead
    // does not count as the front)
    let a0 = Infinity, a1 = -Infinity; const caught = [];
    for (let i = 0; i < list.length; i++) if (F.ignitedAt[i] < Infinity) { caught.push(along(i)); a0 = Math.min(a0, across(i)); a1 = Math.max(a1, across(i)); }
    caught.sort((a, b) => a - b); let front = caught.length ? caught[Math.floor((caught.length - 1) * 0.85)] : 0;
    // the band: ahead of the front by ahead[0], or at 55 % of the town's reach downwind if that is further (a line the
    // pullers can finish before the fire gets there), as deep as ahead's span
    let reachD = 0; for (let i = 0; i < list.length; i++) reachD = Math.max(reachD, along(i));
    const d0 = Math.max(front + ahead[0], Math.min(reachD - (ahead[1] - ahead[0]) - 60, reachD * 0.55)), d1 = d0 + (ahead[1] - ahead[0]);
    const band = [];
    for (let i = 0; i < list.length; i++) { if (F.stage[i] !== STAGE.sound) continue; const d = along(i), c = across(i); if (d > d0 && d < d1 && c > a0 - 260 && c < a1 + 260) band.push([d - front, i]); }
    front = d0 - ahead[0];
    band.sort((a, b) => a[0] - b[0]);
    const span = GREAT_FIRE.pulling * 3600, ids = [];
    band.forEach(([, i], n) => { pull.push([t + span * n / Math.max(1, band.length), i]); ids.push(i); });
    pull.sort((a, b) => a[0] - b[0]);
    breaks.push({ at: t, ids, front, ahead });
  }
  const maxT = (o.maxHours ?? 96) * 3600, stepT = 60;
  let t = 0, pi = 0, firstArrive = Infinity, secondDone = false;
  const timeline = [];
  while (t < maxT) {
    const h = t / 3600, w = windAt(h); F.setWind(w);
    if (o.great) {
      // the order comes once the fire has run a third of the way across the town (or at firebreakAt hours, if sooner)
      if (!breaks.length) {
        let rc = 0; const wt = w.toward, caught = [];
        for (let i = 0; i < list.length; i++) { const a = (cx[i] - cx[si]) * wt[0] + (cz[i] - cz[si]) * wt[1]; rc = Math.max(rc, a); if (F.ignitedAt[i] < Infinity) caught.push(a); }
        caught.sort((a, b) => a - b); const fr = caught.length ? caught[Math.floor((caught.length - 1) * 0.85)] : 0;
        if (h >= GREAT_FIRE.firebreakAt || fr > rc * 0.3) orderBreak(t, GREAT_FIRE.breakAhead);
      }
      // a second band if the fire has caught beyond the first one's middle
      if (breaks.length === 1 && h >= GREAT_FIRE.firebreakAt + GREAT_FIRE.pulling + 4) {
        const b = breaks[0], wt = w.toward; let beyond = 0;
        for (let i = 0; i < list.length; i++) if (F.ignitedAt[i] > b.at && F.ignitedAt[i] < Infinity && (cx[i] - cx[si]) * wt[0] + (cz[i] - cz[si]) * wt[1] > b.front + b.ahead[1]) beyond++;
        if (beyond > 3) orderBreak(t, [40, 100]); else breaks.push(null);
      }
      while (pi < pull.length && pull[pi][0] <= t) { F.demolish(pull[pi][1], pull[pi][0]); pi++; }
    }
    // water: the units that have come share their flow, the newest (smallest) fires first where it can hold them, the
    // rest on the walls of the houses next to the fire (downwind first)
    let flow = 0; for (const r of responders) if (r.arrive <= t) { flow += r.flow; firstArrive = Math.min(firstArrive, r.arrive); }
    const burning = F.burning();
    if (!secondDone && burning.length < 3) for (const r of responders) if (r.second && r.depart > t) { r.cancelled = true; }
    if (burning.length >= 3) secondDone = true;
    for (let i = 0; i < list.length; i++) { F.suppress(i, 0); F.protect(i, 0); }
    if (flow > 0 && burning.length) {
      // (bucket chains take ten minutes to form at a new fire, engines reach it as they can; once a firebreak is made,
      // watchers beyond it put out the spot fires the brands start there, within a few minutes, before anything else)
      const b0 = breaks[0], beyond = i => !!b0 && (cx[i] - cx[si]) * w.toward[0] + (cz[i] - cz[si]) * w.toward[1] > b0.front + b0.ahead[1] - 10;
      const byQ = burning.slice().sort((a, b) => (beyond(b) - beyond(a)) || F.hrr(a) - F.hrr(b));
      let left = flow;
      for (const i of byQ) { const reachAfter = svc.kind !== 'buckets' ? 0 : beyond(i) ? 150 : 600; if (t - F.ignitedAt[i] < reachAfter) continue; const grow = F.stage[i] === STAGE.growing ? 2.2 : 1.15, need = Math.max(0.3, F.hrr(i) * grow * 0.55 / 1040); if (need <= left) { F.suppress(i, need); left -= need; } }
      if (left > 0.5) {
        const ex = [], seen = new Set();
        for (const i of burning) for (const j of F.neighbours(i)) if (F.stage[j] === STAGE.sound && !seen.has(j)) { seen.add(j); const dw = (cx[j] - cx[i]) * w.toward[0] + (cz[j] - cz[i]) * w.toward[1]; ex.push([-dw, j]); }
        ex.sort((a, b) => a[0] - b[0]);
        for (const [, j] of ex) { if (left <= 0.3) break; const f = Math.min(left, 3); F.protect(j, f); left -= f; }
        // what is left goes on the biggest fire
        if (left > 0.5) F.suppress(byQ[byQ.length - 1], left);
      }
    }
    F.advance(t + stepT); t += stepT;
    if (t % 600 === 0) { let mw = 0; for (const i of burning) mw += F.hrr(i) / 1000; timeline.push(burning.length, mw); }
    if (!F.active() && pi >= pull.length && t > 1800) break;
  }
  // the record: every building that caught or was pulled down. T per building: [ignite, full, roof open, collapse, out,
  // pulled down, Q_max (kW), fade] (s from the start; 1e9 never); G: [x, z, footprint m^2, height m]
  const inv = [];
  for (let i = 0; i < list.length; i++) if (F.ignitedAt[i] < Infinity || F.demolishedAt[i] < Infinity) inv.push(i);
  const n = inv.length, T = new Float32Array(n * 8), G = new Float32Array(n * 4), how = new Uint8Array(n), from = new Int32Array(n), saved = new Uint8Array(n), b = new Int32Array(n);
  const fin = v => (v === Infinity ? INF : v);
  inv.forEach((i, m) => {
    b[m] = idx[i];
    // (fade: when its fire started dying away: the decay, water bringing it under control, or pulled down burning)
    const fade = Math.min(F.decayAt[i], F.controlledAt[i], F.demolishedAt[i] > F.ignitedAt[i] ? F.demolishedAt[i] : Infinity);
    T.set([fin(F.ignitedAt[i]), fin(F.fullAt[i]), fin(F.roofAt[i] < F.outAt[i] || F.outAt[i] === Infinity ? F.roofAt[i] : Infinity), fin(F.collapseAt[i] < (F.controlledAt[i] ?? Infinity) ? F.collapseAt[i] : Infinity), fin(F.outAt[i]), fin(F.demolishedAt[i]), F.Qmax[i], fin(fade)], m * 8);
    G.set([cx[i], cz[i], list[i].poly.length ? Math.abs(signedArea(list[i].poly)) : 0, list[i].height], m * 4);
    how[m] = F.how[i]; from[m] = F.cause[i] >= 0 ? idx[F.cause[i]] : -1; saved[m] = F.saved(i) ? 1 : 0;
  });
  const burned = [], demolished = [];
  inv.forEach((i, m) => { if (F.ignitedAt[i] < Infinity && !saved[m]) burned.push(idx[i]); else if (F.demolishedAt[i] < Infinity && F.ignitedAt[i] === Infinity) demolished.push(idx[i]); });
  const brands = F.brands.filter(q => q.t >= 0).slice(-800), BR = new Float32Array(brands.length * 6);
  brands.forEach((q, m) => BR.set([q.t, q.x0, q.z0, q.x1, q.z1, q.lit ? 1 : 0], m * 6));
  const s = F.summary(), outline = burned.length ? convexHull(burned.flatMap(k => (fp.get(k)?.poly ?? [])).map(p => [p[0], p[1]])) : [];
  let floor = 0; for (const k of burned) { const f = fp.get(k), bb = plan.buildings[k]; if (f) floor += f.area * (bb.storeys ?? Math.max(1, Math.round(f.height / 3.2))); }
  const arrived = responders.filter(r => !r.cancelled && r.arrive < Infinity);
  return {
    year, start: o.start, pos: centre, wind: o.wind, service: svc.kind, hours: s.hours, burned, demolished, saved: inv.filter((i, m) => saved[m]).map(i => idx[i]),
    footprint: outline, floorArea: floor, b, T, G, how, from, brands: BR, timeline: Float32Array.from(timeline),
    responders: arrived.map(r => ({ kind: r.kind, station: r.station, depart: r.depart, arrive: r.arrive, route: r.route, edges: r.edges ?? null, flow: r.flow, second: !!r.second })),
    response: firstArrive < Infinity ? { minutes: firstArrive / 60, engines: arrived.length, station: arrived.slice().sort((a, b) => a.arrive - b.arrive)[0]?.station ?? null } : null,
    detect, breaks: breaks.filter(Boolean).map(q => ({ at: q.at, ids: q.ids.map(i => idx[i]) })),
  };
}

// routes over the streets standing in `year` from each station to the fire (one search from the fire): [{ time, pts, edges }]
function routeFrom(net, at, stations, year, speed) {
  const node = nearestNode(net, at[0], at[1], year); if (node < 0) return stations.map(() => null);
  const ok = a => (a.year ?? 0) <= year && (a.until ?? INF) > year && (a.kind ?? 1) >= 1;
  const { dist, prev } = networkDijkstra(net, [node], (a) => (ok(a) ? (a.kind >= 2 ? 1 : 1.25) : Infinity));
  return stations.map(p => {
    const s = nearestNode(net, p[0], p[1], year); if (s < 0 || !(dist[s] < Infinity)) return null;
    const pts = [[net.x[s], net.z[s]]], edges = []; let u = s, guard = 0;
    while (u !== node && prev[u] >= 0 && guard++ < 100000) { const e = prev[u]; edges.push(e); u = net.other(e, u); pts.push([net.x[u], net.z[u]]); }
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    L += Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) + Math.hypot(at[0] - pts[pts.length - 1][0], at[1] - pts[pts.length - 1][1]);
    return { time: L / speed, pts: [[p[0], p[1]], ...pts, [at[0], at[1]]], edges, length: L };
  });
}
function nearestNode(net, x, z, year) {
  let best = -1, bd = Infinity;
  for (const r of [60, 200, 600]) {
    for (const e of net.edgesNear(x - r, z - r, x + r, z + r)) {
      const a = net.attr[e]; if ((a.year ?? 0) > year || (a.until ?? INF) <= year || (a.kind ?? 1) < 1) continue;
      for (const n of [net.a[e], net.b[e]]) { const d = Math.hypot(net.x[n] - x, net.z[n] - z); if (d < bd) { bd = d; best = n; } }
    }
    if (best >= 0) return best;
  }
  return best;
}

// ---------------------------------------------------------------- the great fire, the rebuild, stations and later fires
// ctx: { net, blocks, C, seed, inWall, squareBi, gridAngle, valueOfLot, KIND, buildable }
export function planFires(plan, ctx) {
  const t0 = performance.now(), { net, blocks, seed, KIND } = ctx;
  const startY = greatStartYear(), wind = plan.site.wind ?? [1, 0];
  const B = plan.buildings, H = (a, b2) => hash01(seed, a, b2);
  const fire = { great: null, events: [], stations: [], lostNet: null, ruleFixes: 0, rebuildByYear: {}, ms: 0 };
  plan.fire = fire;
  // ---- the old town that night: the timber houses of the back lanes still thatched
  const old = []; B.forEach((b, k) => { if (b.lot && standing(b, startY)) old.push(k); });
  for (const k of old) { const b = B[k]; if (b.type !== 'row' || wallOf(b.style) !== 'timber') continue; const c = centroid(b.lot); if (Math.hypot(c[0] - ctx.C[0], c[1] - ctx.C[1]) > 140 && H(k, 31) < 0.14) b.style = withRoof(b.style, 'thatch'); }
  // ---- the bakery: a timber house on the upwind side of the old town, not far from the market
  let bakery = -1, bs = -Infinity;
  for (const k of old) {
    const b = B[k]; if (b.type !== 'row' || wallOf(b.style) !== 'timber') continue;
    const c = centroid(b.lot), dx = c[0] - ctx.C[0], dz = c[1] - ctx.C[1], along = dx * wind[0] + dz * wind[1], across = -dx * wind[1] + dz * wind[0], d = Math.hypot(dx, dz);
    if (d < 50 || d > 230) continue;
    const sc = -along - 0.7 * Math.abs(across) + 40 * H(k, 7);
    if (sc > bs) { bs = sc; bakery = k; }
  }
  if (bakery < 0) { fire.ms = Math.round(performance.now() - t0); return fire; }
  B[bakery].use = 'shop'; B[bakery].bakery = 1;
  const fp = footprintsOf(plan, old);
  const g = runFire({ plan, net, year: startY, start: bakery, wind: { speed: GREAT_FIRE.weather[0][1], toward: wind }, weather: GREAT_FIRE.weather, seed: seed + 1690, radius: 2000, fp, great: true, service: SERVICES[0], maxHours: 110 });
  g.id = 'great'; g.kind = 'great'; g.cause = 'bakery'; g.hour = GREAT_FIRE.hour; g.year = startY;
  fire.great = g;

  // ---- what came down: cleared over the next year; the blocks it mostly took are replanned
  const lost = new Set([...g.burned, ...g.demolished]);
  const clearAt = k => GREAT_FIRE.cleared[0] + (GREAT_FIRE.cleared[1] - GREAT_FIRE.cleared[0]) * H(k, 41);
  const blockOf = k => { const b = B[k]; if (b.lot0 !== undefined) return plan.lots.find(l => l.id === b.lot0)?.block ?? -1; return -1; };
  const lotById = new Map(plan.lots.map(l => [l.id, l]));
  const perBlock = new Map();
  for (const k of old) { const l = lotById.get(B[k].lot0); if (!l || l.block < 0 || l.layer !== 'old') continue; const e = perBlock.get(l.block) ?? { n: 0, lost: 0 }; e.n++; if (lost.has(k)) e.lost++; perBlock.set(l.block, e); }
  const Z = [...perBlock].filter(([bi, e]) => e.lost / e.n >= 0.35 && bi !== ctx.squareBi).map(([bi]) => bi);
  const Zset = new Set(Z), zpolys = Z.map(bi => blocks[bi].poly);
  const inZ = (x, z) => zpolys.some(p => pointInPolygon(x, z, p));
  const rules = fireRules(GREAT_FIRE.year + 2);
  const zoneBuilt = [];
  if (Z.length) {
    // the edges inside the zone (between two of its blocks, or inside one) come out of the network
    const count = new Map(); for (const bi of Z) for (const e of blocks[bi].edges) count.set(e, (count.get(e) ?? 0) + 1);
    const boundary = new Set([...count].filter(([, c]) => c === 1).map(([e]) => e));
    const lostNet = new Network({ snap: 1.5, cell: 60 });
    const gone = [];
    for (const e of net.edges()) {
      const a = net.attr[e]; if (boundary.has(e) || a.old || a.bridge) continue;
      const mx = (net.x[net.a[e]] + net.x[net.b[e]]) / 2, mz = (net.z[net.a[e]] + net.z[net.b[e]]) / 2;
      if ((count.get(e) ?? 0) >= 2 || inZ(mx, mz)) gone.push(e);
    }
    const clearY = Math.round(GREAT_FIRE.cleared[1] * 10) / 10;
    for (const e of gone) { const a = net.attr[e]; lostNet.addSegment(net.x[net.a[e]], net.z[net.a[e]], net.x[net.b[e]], net.z[net.b[e]], { ...a, until: Math.min(a.until ?? INF, clearY), lost: 1 }); net.removeEdge(e); }
    fire.lostNet = lostNet;
    // the zone's outline edges, for clipping the new streets to it
    const bEdges = [...boundary].filter(e => net.attr[e]).map(e => [[net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]]);
    const keepRoads = net.edges().filter(e => net.attr[e].old && inZ((net.x[net.a[e]] + net.x[net.b[e]]) / 2, (net.z[net.a[e]] + net.z[net.b[e]]) / 2)).map(e => [[net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]]);
    const nearB = (x, z, r) => bEdges.some(s => distToSegment(x, z, s[0], s[1]).d < r);
    // the new streets: a grid on the valley's angle (the 1830s grid's), through the zone's middle
    const th = ctx.gridAngle ?? 0, u = [Math.cos(th), Math.sin(th)], v = [-u[1], u[0]];
    let zc = [0, 0], za = 0; for (const p of zpolys) { const A = Math.abs(signedArea(p)), c = centroid(p); zc = [zc[0] + c[0] * A, zc[1] + c[1] * A]; za += A; } zc = [zc[0] / za, zc[1] / za];
    const Rz = Math.max(...zpolys.flat().map(p => Math.hypot(p[0] - zc[0], p[1] - zc[1]))) + 20;
    const lines = [];
    for (let s = -Rz; s <= Rz; s += 58) lines.push({ o: [zc[0] + v[0] * (s + 12), zc[1] + v[1] * (s + 12)], d: u, width: 12, kind: KIND.main });
    for (let s = -Rz; s <= Rz; s += 92) lines.push({ o: [zc[0] + u[0] * s, zc[1] + u[1] * s], d: v, width: 10, kind: KIND.local });
    const crossB = (p, q) => { let best = null; for (const s of bEdges) { const r = segIntersect(p, q, s[0], s[1]); if (r && (!best || r.t < best.t)) best = { t: r.t, x: r.x, z: r.z, s }; } return best; };
    // where a run may end on the outline: at the outline street's own node when the crossing is within 6.5 m of it and the
    // street stays on the grid's angle (no second junction a few metres from the first); not at all when another street
    // passes within 6.5 m of the crossing (an old lane hugging the street it crosses: the junction's box would take that
    // lane in too, and its traffic would meet in it)
    const onOutline = (e, s2) => [net.a[e], net.b[e]].every(n => distToSegment(net.x[n], net.z[n], s2[0], s2[1]).d < 0.6);
    const endOn = (r, other) => {
      if (!r?.s) return r;
      const len = Math.hypot(r.x - other.x, r.z - other.z) || 1;
      for (const c of r.s.slice(0, 2)) { const d = Math.hypot(c[0] - r.x, c[1] - r.z); if (d < 6.5) return d / len < 0.03 ? { x: c[0], z: c[1], t: r.t, s: r.s } : r; }
      const corner = n => r.s.slice(0, 2).some(c => Math.hypot(net.x[n] - c[0], net.z[n] - c[1]) < 0.6);
      for (const e of net.edgesNear(r.x - 7, r.z - 7, r.x + 7, r.z + 7)) {
        if (net.attr[e].kind < 1 || onOutline(e, r.s) || corner(net.a[e]) || corner(net.b[e])) continue;
        if (distToSegment(r.x, r.z, [net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]).d < 6.5) return null;
      }
      return r;
    };
    let dropped = 0;
    let added = 0;
    for (const L of lines) {
      const pts = []; for (let t = -Rz; t <= Rz; t += 2) pts.push([L.o[0] + L.d[0] * t, L.o[1] + L.d[1] * t]);
      const ins = pts.map(p => inZ(p[0], p[1]));
      for (let i = 0; i < pts.length; i++) {
        if (!ins[i] || (i > 0 && ins[i - 1])) continue;
        let j = i; while (j + 1 < pts.length && ins[j + 1]) j++;
        // the ends on the zone's outline (the exact crossing), runs of 30 m or more, not hugging the outline
        const a = i > 0 ? (crossB(pts[i], pts[i - 1]) ?? { x: pts[i][0], z: pts[i][1] }) : { x: pts[i][0], z: pts[i][1] };
        const b2 = j + 1 < pts.length ? (crossB(pts[j], pts[j + 1]) ?? { x: pts[j][0], z: pts[j][1] }) : { x: pts[j][0], z: pts[j][1] };
        const ea = endOn(a, b2), eb = endOn(b2, a);
        if (!ea || !eb) { dropped++; continue; }
        a.x = ea.x; a.z = ea.z; b2.x = eb.x; b2.z = eb.z;
        const len = Math.hypot(b2.x - a.x, b2.z - a.z);
        if (len < 30) continue;
        let close = 0, nS = 0; for (let q = i; q <= j; q += 3) { nS++; if (nearB(pts[q][0], pts[q][1], 13) || keepRoads.some(s => distToSegment(pts[q][0], pts[q][1], s[0], s[1]).d < 11)) close++; }
        if (close / Math.max(1, nS) > 0.45) continue;
        net.addSegment(a.x, a.z, b2.x, b2.z, { kind: L.kind, width: Math.max(L.width, rules.minStreetWidth), year: 1692, paved: 1694, planned: 1, rebuilt: 1 });
        added++;
      }
    }
    // the new blocks, their lots behind the building line, and brick and stone houses on them
    let lotId = plan.lots.reduce((m, l) => Math.max(m, l.id), 0) + 1;
    const nb = net.blocks({ minArea: 250 }).filter(b2 => { const c = centroid(b2.poly); return inZ(c[0], c[1]) && pointInPolygon(c[0], c[1], b2.poly); });
    const zcount = nb.length;
    nb.forEach((blk, bi) => {
      let halfW = 0; for (const e of blk.edges) halfW = Math.max(halfW, (net.attr[e].width ?? 8) / 2);
      // (a block whose outline passes a point twice, a street out to a little loop of lanes and back, is cut into its simple
      // loops first; every piece of the inset kerb is parcelled, not just the first)
      // (each simplified by 0.25 m first, and inset 0.25 m further to make up for it: Daedala's straight skeleton gives up on
      // some long outlines of nearly straight runs, and its fallback inset crosses itself)
      const kerbs = simpleLoops(blk.poly).flatMap(loop => inset(simplifyPolygon(loop, 0.25), halfW + 0.9 + rules.buildingLine + 0.25).filter(q => q.length >= 3 && Math.abs(signedArea(q)) > 60));
      kerbs.forEach((kerb, ki) => {
      const strips = stripParcels(kerb, { depth: 15, width: [7, 10.5], seed: seed + 9100 + bi + 97 * ki, simplify: 0.4 });
      for (const q of strips.inner) plan.insides.push({ poly: q, year: 1705 });
      for (const l of strips.lots) {
        if (!l.front || l.area < 40) continue;
        const c = centroid(l.poly); if (!ctx.buildable(c[0], c[1], 0.3)) continue;
        // (behind the building line of every street of the block, the ones inside a cut outline too)
        if (!blk.edges.every(e => { const a = net.attr[e]; if (!a || a.kind < 1) return true; const A = [net.x[net.a[e]], net.z[net.a[e]]], Bq = [net.x[net.b[e]], net.z[net.b[e]]]; return l.poly.every(p => distToSegment(p[0], p[1], A, Bq).d >= (a.width ?? 8) / 2 + rules.buildingLine + 0.3); })) continue;
        const fm = [(l.front[0][0] + l.front[1][0]) / 2, (l.front[0][1] + l.front[1][1]) / 2];
        let fe = blk.edges[0], fd = Infinity; for (const e of blk.edges) { const q = distToSegment(fm[0], fm[1], [net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]); if (q.d < fd) { fd = q.d; fe = e; } }
        const fa = net.attr[fe], id = lotId++;
        const lot = { id, poly: l.poly, front: l.front, area: l.area, layer: 'rebuilt', block: -1, from: 1692, zone: plan.zoneAt?.(c[0], c[1]) ?? 0, street: fe, kind: fa.kind, cx: c[0], cz: c[1], corner: !!l.corner, onSquare: false, village: false, rail: 1e9, quay: 1e9, down: 0, value: y => ctx.valueOfLot(c[0], c[1], fe, y), rebuilt: 1 };
        plan.lots.push(lot);
        const r = n2 => H(id + 50000, n2);
        // rebuilt over twenty years, the streets near the market first
        const dm = Math.hypot(c[0] - ctx.C[0], c[1] - ctx.C[1]), born = Math.round(GREAT_FIRE.rebuild[0] + clamp(dm / 300, 0, 1) * 12 + r(1) * 9);
        const main = fa.kind >= 2, shop = main || dm < 120;
        const wallName = r(2) < 0.55 ? 'brick' : r(2) < 0.8 ? 'stone' : 'darkbrick', roofName = r(3) < 0.5 ? 'tile' : 'slate';
        const later = lot.value(1880) > 0.55 && r(4) < 0.4 ? Math.round(1850 + r(5) * 60) : INF;
        const k = B.length;
        B.push({ type: 'row', lot: l.poly, front: l.front, seed: id, lot0: id, corner: !!l.corner, born, died: later, style: styleOf(WALL[wallName], ROOFS[roofName], WINDOWS[shop ? 'shop' : 'sash']), storeys: main ? 4 : 3, floor: 3.0, roofKind: 'gable', use: shop ? 'shop' : 'home', rebuilt: 1 });
        zoneBuilt.push(k);
        if (later < INF) B.push({ type: 'row', lot: l.poly, front: l.front, seed: id + 1, lot0: id, corner: !!l.corner, born: later, style: styleOf(WALL[r(6) < 0.6 ? 'stucco' : 'sandstone'], ROOFS.slate, WINDOWS.shop), storeys: 4 + Math.floor(r(7) * 2), floor: 3.4, roofKind: 'mansard', use: 'shop', rebuilt: 1 });
      }
      });
    });
    fire.great.zone = zpolys; fire.great.streets = added; fire.great.blocks = zcount; fire.great.droppedRuns = dropped;
    // what stood in the zone comes down: burned ruins cleared, the rest pulled down for the new streets; nothing built on
    // the old lots later stands there; its old gardens' trees and insides go too
    const keep = [];
    B.forEach((b, k) => {
      if (b.rebuilt || !b.lot) { keep.push(b); return; }
      const c = centroid(b.lot), inside = inZ(c[0], c[1]) && (b.lot0 === undefined || Zset.has(lotById.get(b.lot0)?.block ?? -2) || inZ(c[0], c[1]));
      if (!inside || b.type === 'church' || b.type === 'market') { keep.push(b); return; }
      if (b.born >= startY) return;   // (a later building on an old lot: there is no such lot now)
      b.died = Math.min(b.died ?? INF, lost.has(k) ? clearAt(k) : GREAT_FIRE.cleared[1] - 0.15 * H(k, 43));
      keep.push(b);
    });
    // (indices change: the fire's records are by building, so map them through)
    const kept = new Set(keep), map = new Map(); let n = 0; B.forEach((b, k) => { if (kept.has(b)) map.set(k, n++); });
    remap(fire.great, map); fire.great.start = map.get(fire.great.start);
    B.length = 0; for (const b of keep) B.push(b);
    for (let i = 0; i < zoneBuilt.length; i++) zoneBuilt[i] = map.get(zoneBuilt[i]);
    plan.trees = plan.trees.filter(t => !(t[2] < 1700 && inZ(t[0], t[1])));
    plan.insides = plan.insides.filter(q => q.year >= 1700 || !inZ(...centroid(q.poly)));
    plan.lots = plan.lots.filter(l => l.rebuilt || !Zset.has(l.block));
  }
  // ---- elsewhere, what burned is rebuilt on its own lot (brick or stone), until whatever followed it there
  const Bn = plan.buildings, lostNow = new Set([...fire.great.burned, ...fire.great.demolished]);
  const later = new Map(); Bn.forEach((b, k) => { if (b.lot0 !== undefined && b.born > startY) { const p = later.get(b.lot0); if (p === undefined || Bn[p].born > b.born) later.set(b.lot0, k); } });
  const infill = [];
  for (const k of lostNow) {
    const b = Bn[k]; if (!b || b.rebuilt) continue;
    const c = centroid(b.lot); if (Z.length && inZ(c[0], c[1])) continue;
    const next = b.lot0 !== undefined ? later.get(b.lot0) : undefined, end = next !== undefined ? Bn[next].born : (b.died < INF && b.died > startY + 2 ? b.died : INF);
    b.died = Math.min(b.died ?? INF, clearAt(k));
    if (b.type === 'cottage' && !b.lot0) continue;   // (a village cottage outside the town: not rebuilt)
    const born = Math.round(GREAT_FIRE.rebuild[0] + H(k, 51) * 8);
    if (born >= end) continue;
    const isChurch = b.type === 'church', isMarket = b.type === 'market';
    infill.push({ ...b, born: isChurch ? 1697 : born, died: end, rebuilt: 1, seed: (b.seed ?? k) + 777, bakery: undefined,
      style: isChurch ? styleOf(WALL.sandstone, ROOFS.slate, WINDOWS.church) : isMarket ? styleOf(WALL.stone, ROOFS.slate, WINDOWS.hall) : styleOf(WALL[H(k, 52) < 0.6 ? 'brick' : 'stone'], ROOFS[H(k, 53) < 0.5 ? 'tile' : 'slate'], WINDOWS[(b.use === 'shop') ? 'shop' : 'sash']),
      roofKind: b.type === 'row' ? 'gable' : b.roofKind });
  }
  const infillAt = Bn.length; Bn.push(...infill);
  // the rebuilding's floor area by year (for the brickworks)
  for (const b of [...zoneBuilt.map(k => Bn[k]), ...infill]) { if (!b) continue; const y = Math.round(b.born); fire.rebuildByYear[y] = (fire.rebuildByYear[y] ?? 0) + Math.abs(signedArea(b.lot)) * 0.8 * (b.storeys ?? 3); }
  fire.great.rebuilt = { from: GREAT_FIRE.rebuild[0], to: GREAT_FIRE.rebuild[1], buildings: [...zoneBuilt.filter(k => k !== undefined), ...infill.map((_, i) => infillAt + i)], floorArea: Object.values(fire.rebuildByYear).reduce((a, v) => a + v, 0) };
  // ---- the rules from now on: no timber walls, no thatch, for anything built after them
  for (const b of Bn) {
    if (b.born < rules.from) continue;
    const s0 = b.style, t0s = b.towerStyle; b.style = obey(b.style, b.born); if (b.towerStyle !== undefined) b.towerStyle = obey(b.towerStyle, b.born);
    if (s0 !== b.style || t0s !== b.towerStyle) fire.ruleFixes++;
  }
  // ---- stations
  fire.stations = siteStations(plan, net, seed);
  // ---- later fires: one an era (two in the modern city), each answered by its year's service
  fire.events = laterFires(plan, net, seed, fire.stations);
  fire.ms = Math.round(performance.now() - t0);
  return fire;
}

// A face's outline as simple loops: where it passes the same point twice (a street out to a pendant loop of lanes and back),
// the excursion is cut off. Loops turning the other way round from the main one (pendant loops seen from outside, the
// bridge out to them) are not part of the face and are dropped, as are slivers.
function simpleLoops(poly) {
  const key = p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`, out = [], stack = [], pos = new Map();
  for (const p of poly) {
    const k = key(p);
    if (pos.has(k)) { const i = pos.get(k), loop = stack.splice(i + 1); for (const q of loop) pos.delete(key(q)); if (loop.length >= 2) out.push([stack[i], ...loop]); continue; }
    pos.set(k, stack.length); stack.push(p);
  }
  out.push(stack);
  const loops = out.filter(l => l.length >= 3 && Math.abs(signedArea(l)) > 40);
  if (loops.length < 2) return loops.length ? loops : [poly];
  const main = loops.reduce((a, l) => (Math.abs(signedArea(l)) > Math.abs(signedArea(a)) ? l : a)), sgn = Math.sign(signedArea(main));
  return loops.filter(l => Math.sign(signedArea(l)) === sgn);
}

// map a record's building indices through an old -> new map (dropping those gone)
function remap(rec, map) {
  const m = k => map.get(k);
  rec.burned = rec.burned.map(m).filter(v => v !== undefined); rec.demolished = rec.demolished.map(m).filter(v => v !== undefined); rec.saved = rec.saved.map(m).filter(v => v !== undefined);
  rec.b = Int32Array.from(rec.b, k => m(k) ?? -1); rec.from = Int32Array.from(rec.from, k => (k >= 0 ? m(k) ?? -1 : -1));
  for (const q of rec.breaks ?? []) q.ids = q.ids.map(m).filter(v => v !== undefined);
}
// Whoever drops buildings from plan.buildings after planFires (the economy drops the ones that never stood) maps the fire's
// records through the same old -> new index map: the great fire (its start, what burned, the rebuilt houses), the later
// fires and the stations' own buildings.
export function reindexFire(fire, map) {
  if (!fire) return;
  const g = fire.great;
  if (g) {
    remap(g, map); g.start = map.get(g.start) ?? -1;
    if (g.rebuilt?.buildings) g.rebuilt.buildings = g.rebuilt.buildings.map(k => map.get(k)).filter(v => v !== undefined);
  }
  for (const e of fire.events ?? []) { remap(e, map); e.start = map.get(e.start) ?? -1; }
  for (const s of fire.stations ?? []) s.building = map.get(s.building) ?? -1;
}

// Stations by era. Parish engines (and before them the bucket brigade) at the churches and the market hall; from the
// steam engines on, stations sited by coverage: greedy maximal covering of the era's buildings within its target response
// time (straight-line distance times 1.35 for the streets' detours), each on the lot of a house it replaces.
function siteStations(plan, net, seed) {
  const B = plan.buildings, out = [];
  let id = 0;
  const civic = (y) => B.map((b, k) => [b, k]).filter(([b]) => (b.type === 'church' || b.type === 'market') && standing(b, y));
  for (const [b, k] of civic(1600)) out.push({ id: `s${id++}`, pos: frontOf(b), building: k, from: -INF, to: 1700, kind: 'buckets', engines: 0, label: b.type === 'church' ? 'church' : 'market' });
  for (const [b, k] of civic(1750)) out.push({ id: `s${id++}`, pos: frontOf(b), building: k, from: 1700, to: 1845, kind: 'parish', engines: 1, label: b.type === 'church' ? 'church' : 'market' });
  const eras = SERVICES.filter(s => STATIONS_PER_ERA[s.kind]);
  eras.forEach((svc, ei) => {
    const from = svc.from, to = eras[ei + 1]?.from ?? INF, mid = Math.min(2020, from + 25);
    const demand = [], cand = [];
    B.forEach((b, k) => { if (!b.lot || !standing(b, mid)) return; const c = b.lot[0]; if (k % 3 === 0) demand.push(c); });
    B.forEach((b, k) => { if (!b.lot || !standing(b, from) || b.type !== 'row' && b.type !== 'block' || b.station || b.rebuilt && b.born > from - 5 || b.site !== undefined || b.died < from + 30 || hash01(seed, k, 61) > 0.25) return; cand.push(k); });
    const [lo, hi] = STATIONS_PER_ERA[svc.kind], n = hi, reach = (svc.travel ?? svc.target) * svc.speed / 1.35;
    const covered = new Uint8Array(demand.length), pick = [];
    // a coarse grid of the demand for quick counts
    for (let s = 0; s < n && cand.length; s++) {
      let best = -1, bc = 0;
      for (let ci = 0; ci < cand.length; ci += Math.max(1, Math.floor(cand.length / 300))) {
        const p = B[cand[ci]].lot[0]; let c = 0;
        for (let d = 0; d < demand.length; d++) if (!covered[d] && Math.abs(demand[d][0] - p[0]) < reach && Math.abs(demand[d][1] - p[1]) < reach && Math.hypot(demand[d][0] - p[0], demand[d][1] - p[1]) < reach) c++;
        if (c > bc) { bc = c; best = cand[ci]; }
      }
      // (all covered, or nothing more within reach: stop, unless the era still wants more: then spread them out)
      if (best < 0 || bc < demand.length * 0.01) {
        if (pick.length >= lo) break;
        let far = -1, fd = -1; for (let ci = 0; ci < cand.length; ci += Math.max(1, Math.floor(cand.length / 300))) { const p = B[cand[ci]].lot[0], d = Math.min(...pick.map(k => Math.hypot(B[k].lot[0][0] - p[0], B[k].lot[0][1] - p[1])), 1e9); if (d > fd) { fd = d; far = cand[ci]; } }
        if (far < 0) break; best = far;
      }
      const p = B[best].lot[0]; for (let d = 0; d < demand.length; d++) if (Math.hypot(demand[d][0] - p[0], demand[d][1] - p[1]) < reach) covered[d] = 1;
      pick.push(best); cand.splice(cand.indexOf(best), 1);
    }
    for (const k of pick) {
      const b = B[k], sid = `s${id++}`, died0 = b.died ?? INF, until = Math.min(to, died0);
      const born = from;
      b.died = born;
      const nk = B.length;
      B.push({ type: 'row', lot: b.lot, front: b.front, seed: (b.seed ?? k) + 4242, lot0: b.lot0, corner: b.corner, born, died: until, style: styleOf(WALL[svc.kind === 'modern' ? 'concrete' : 'brick'], ROOFS[svc.kind === 'modern' ? 'flat' : 'slate'], WINDOWS.shop), storeys: svc.kind === 'modern' ? 2 : 3, floor: 3.6, roofKind: svc.kind === 'modern' ? 'flat' : 'gable', use: 'civic', station: sid });
      // when the station moves on, the lot takes a house like the one it replaced, until that one's own end
      if (until < died0) B.push({ ...b, born: until, died: died0, seed: (b.seed ?? k) + 4243, style: obey(b.style, until), towerStyle: b.towerStyle !== undefined ? obey(b.towerStyle, until) : undefined });
      out.push({ id: sid, pos: frontOf(B[nk]), building: nk, from: born, to: until, kind: svc.kind, engines: svc.units, label: `Station ${out.filter(q => q.kind !== 'buckets' && q.kind !== 'parish').length + 1}` });
    }
  });
  return out;
}
const frontOf = b => (b.front ? [(b.front[0][0] + b.front[1][0]) / 2, (b.front[0][1] + b.front[1][1]) / 2] : centroid(b.lot));

// Later fires: seeded, one per era after the great fire (two in the modern city). Each picks a building of its kind
// standing then: a timber house left in the old town, a warehouse or works, a factory or block, an office block, a new
// sprinklered building.
function laterFires(plan, net, seed, stations) {
  const B = plan.buildings, out = [], R = rng(seed + 31);
  // (hour: when it starts; detect: how much later than usual anyone notices: an empty warehouse at night)
  const want = [
    { y: [1752, 1788], cause: 'chimney', hour: 23.5, detect: 1, pick: b => wallOf(b.style) === 'timber' },
    { y: [1868, 1898], cause: 'warehouse', hour: 2.5, detect: 4, pick: b => b.type === 'shed' },
    { y: [1921, 1954], cause: 'factory', hour: 21, detect: 2, pick: b => b.type === 'shed' || b.use === 'industry' },
    { y: [1976, 1996], cause: 'electrical', hour: 15, detect: 1, pick: b => (b.type === 'block' || b.type === 'tower') && !sprinkled(b) },
    { y: [2006, 2018], cause: 'kitchen', hour: 19.5, detect: 1, pick: b => sprinkled(b) },
  ];
  want.forEach((w, n) => {
    const year = Math.floor(w.y[0] + R() * (w.y[1] - w.y[0])) + (Math.floor(200 + R() * 120) + w.hour / 24) / 365.25;
    let cands = []; B.forEach((b, k) => { if (b.lot && standing(b, year) && w.pick(b) && !b.station) cands.push(k); });
    if (!cands.length) B.forEach((b, k) => { if (b.lot && standing(b, year) && b.type === 'row' && !b.station) cands.push(k); });
    if (!cands.length) return;
    const wind = { speed: 2 + R() * 7, toward: rot(plan.site.wind ?? [1, 0], (R() - 0.5) * 80) };
    // (a building the typologies could not fit on its lot has no footprint and cannot burn: try another)
    let rec = null, start = -1;
    for (let tries = 0; tries < 8 && !rec; tries++) { start = cands[Math.floor(R() * cands.length)]; rec = runFire({ plan, net, year, start, wind, seed: seed + 500 + n, radius: 420, stations, maxHours: 30, detectX: w.detect }); }
    if (!rec) return;
    rec.id = `e${n}`; rec.kind = 'event'; rec.cause = w.cause; rec.hour = w.hour;
    out.push(rec);
  });
  return out;
}

// The start-a-fire tool and random fires on the page: any building, any year (plan index). fpOf: footprints by plan index
export function simulateFire(plan, net, { year, start, wind, seed = 1, fp = null }) {
  const stations = plan.fire?.stations ?? [];
  const rec = runFire({ plan, net, year, start, wind: wind ?? { speed: 5, toward: plan.site.wind ?? [1, 0] }, seed, radius: 420, stations, fp, maxHours: 48 });
  if (rec) { rec.id = `t${seed}`; rec.kind = 'tool'; rec.cause = 'tool'; }
  return rec;
}
// the fire API over a plan's record (worker, tests; the page wraps the same data): fires(y0, y1), rules, stations, rebuild
export function fireAPI(fire) {
  const all = () => [fire.great, ...fire.events].filter(Boolean);
  return {
    fires: (y0, y1 = y0) => all().filter(f => f.year >= y0 && f.year <= y1 + 1e-9),
    rules: fireRules,
    stations: y => fire.stations.filter(s => s.from <= y && s.to > y),
    service: serviceAt,
    rebuild: y => fire.rebuildByYear[Math.round(y)] ?? 0,
  };
}
export { SECONDS_PER_YEAR };
