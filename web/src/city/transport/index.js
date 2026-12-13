// Transport on the page: the junctions' controls by year, the vehicle API (spawn, vehicle,
// cancel, on), lines, canals and ferries, and the car-following traffic near the camera made with the junctions it must
// obey (makeTraffic, which the city's cars.js calls in place of createTraffic). Vehicles spawned here move everywhere on
// the network along their routes (mesoscopic: the streets' limits and the junctions' delays, on their own clock), and
// join the car-following traffic when they come near the camera, where they obey the junctions like everyone else.
import * as THREE from 'three/webgpu';
import { createTraffic, IDM_URBAN, signalState, networkDijkstra } from 'daedala/city';
import { localControls, halfCarriage } from './micro.js';
import { createSigns } from './signs.js';
import { createTransit } from './transit.js';
import { createCanal } from './canalview.js';
import { createFreight } from './freight.js';
import { createBodies } from './bodies.js';
import { createTools } from './tools.js';
import { createStreet } from './street.js';
import { pointInPolygon } from 'daedala/city';

const LIMIT = [8, 11, 14, 25];

export function createTransport(plan, { look, ground, world, host, lite, getCity }) {
  const T = lite.transport ?? { junctions: [], lines: [], canals: [] }, net = plan.net, U = look.U;
  const group = new THREE.Group(); group.name = 'city-transport';
  let clock = 0, year = U.year.value;
  const listeners = { arrive: [], depart: [], stop: [] }, emit = (k, ev) => { for (const f of listeners[k]) { try { f(ev); } catch (e) { console.warn('transport listener', e); } } };

  // ---------------------------------------------------------------- junctions by year (and the ones a person changed)
  const jByNode = new Map(T.junctions.map(j => [j.node, j]));
  const overrides = new Map();   // node -> { from (year), control, ... }: the junction tool
  let jVersion = 0;
  function periodAt(node, y) {
    const o = overrides.get(node); if (o && o.from <= y) return o;
    const j = jByNode.get(node); if (!j) return null;
    for (const p of j.periods) if (p.from <= y && p.to > y) return p;
    return null;
  }
  const jCache = new Map();
  function junctions(y = year) {
    const key = Math.round(y) * 1000 + jVersion; if (jCache.has(key)) return jCache.get(key);
    const out = [];
    for (const j of T.junctions) { const p = periodAt(j.node, y); if (p) out.push({ node: j.node, x: j.x, z: j.z, control: p.control, era: p.era, major: p.major, phases: p.phases, cycle: p.cycle, offset: p.offset, crossings: p.crossings, radius: p.radius, changed: overrides.has(j.node) }); }
    for (const [node, o] of overrides) if (!jByNode.has(node) && o.from <= y) out.push({ node, x: net.x[node], z: net.z[node], ...o, changed: true });
    if (jCache.size > 40) jCache.clear();
    jCache.set(key, out); return out;
  }
  function setJunction(node, spec) {
    // spec: { control, era?, phases?, ... } from the year now on; null to undo
    if (!spec) overrides.delete(node); else overrides.set(node, { from: Math.round(year), era: year < 1920 ? 'hand' : year < 1960 ? 'early' : 'modern', major: periodAt(node, year)?.major ?? [], crossings: periodAt(node, year)?.crossings ?? [], radius: periodAt(node, year)?.radius ?? 8, ...spec });
    jVersion++; jCache.clear(); routeCache.clear();
    micro.dirty = true;
    for (const v of vehicles.values()) if (v.state === 'moving' && !v.fixedRoute) v.reroute = true;
  }

  // ---------------------------------------------------------------- the car-following traffic near the camera
  const micro = { tnet: null, traffic: null, n2p: null, e2p: null, p2e: null, centre: [0, 0], radius: 0, year: 0, dirty: false, rings: [] };
  function makeTraffic(tnet, opts = {}) {
    const y = U.year.value, L = localControls(tnet, net, periodAt, y), { n2p: n2p2, rings, tedge } = L;
    const tr = createTraffic(tnet, {
      ...opts, idm: { ...IDM_URBAN, ...(opts.idm ?? {}) }, time: clock, ...L.options,
      onArrive: c => onMicroArrive(c), onStop: (c, st) => onMicroStop(c, st),
    });
    // hand back what was in the old one to the network's own movement; the new one takes them in on the next update
    if (micro.traffic) for (const v of vehicles.values()) if (v.car) leaveMicro(v);
    Object.assign(micro, { tnet, traffic: tr, n2p: n2p2, centre: opts.centre ?? [tnet.x[0] ?? 0, tnet.z[0] ?? 0], radius: opts.radius ?? 1000, year: y, dirty: false, rings, tedge });
    // edges: local -> city
    micro.e2p = new Int32Array(tnet.a.length).fill(-1); micro.p2e = new Map();
    for (const e of tnet.edges()) { const a = n2p2[tnet.a[e]], b = n2p2[tnet.b[e]]; if (a < 0 || b < 0) continue; const pe = net.edgeBetween(a, b); if (pe >= 0) { micro.e2p[e] = pe; micro.p2e.set(pe, e); } }
    signs?.onTraffic(micro);
    return tr;
  }

  // ---------------------------------------------------------------- vehicles (the spawn API)
  const vehicles = new Map(); let nextId = 1;
  const KIND = { car: { len: 4.4, v: 1 }, van: { len: 4.6, v: 1 }, lorry: { len: 7.5, v: 0.85, idm: { a: 0.9 } }, bus: { len: 11, v: 0.9, idm: { a: 1.0 } }, omnibus: { len: 6.5, v: 0.25, horse: 1 }, horsetram: { len: 7, v: 0.28, horse: 1 }, tram: { len: 14, v: 0.85, idm: { a: 1.1 } }, cart: { len: 5.5, v: 0.2, horse: 1 }, wagon: { len: 6.5, v: 0.18, horse: 1 }, engine: { len: 8, v: 1.05, idm: { a: 1.4 } } };
  const speedOf = (v, e) => { const a = net.attr[e], k = KIND[v.kind] ?? KIND.car, horse = k.horse || year < 1905; return Math.max(1.2, (LIMIT[a.kind] ?? 11) * (horse ? Math.min(k.v, 0.22) : k.v)) * (v.priority >= 2 ? 1.25 : 1); };
  const aliveE = (e, y) => { const a = net.attr[e]; return a.kind >= 1 && (a.year ?? 0) <= y && (a.until ?? 1e9) > y; };
  // a junction's expected delay (s) for routing
  const delayAt = (n, y) => { const p = periodAt(n, y); if (!p) return 0.5; return { none: 1.5, giveway: 3, stop: 7, allstop: 9, signal: (p.cycle ?? 60) * 0.3, roundabout: 4 }[p.control] ?? 1; };
  const routeCache = new Map();
  function quickest(fromNode, toNode, y, kind = 'car') {
    const key = `${fromNode},${toNode},${Math.round(y / 5)},${jVersion},${kind}`; if (routeCache.has(key)) return routeCache.get(key);
    const vt = { kind, priority: 0 }, dly = new Map();
    const d = networkDijkstra(net, [fromNode], (a, e) => { if (!aliveE(e, y)) return Infinity; const L = net.length(e) || 1; let w = L / speedOf(vt, e); for (const n of [net.a[e], net.b[e]]) { if (!dly.has(n)) dly.set(n, delayAt(n, y)); w += dly.get(n) / 2; } return w / L; });
    if (!isFinite(d.dist[toNode])) { routeCache.set(key, null); return null; }
    const route = []; let n = toNode; while (n !== fromNode) { const e = d.prev[n]; route.push(e); n = net.other(e, n); }
    route.reverse(); if (routeCache.size > 300) routeCache.clear(); routeCache.set(key, route); return route;
  }
  function nearestNode(p, y) {
    for (const r of [30, 80, 200, 500]) {
      let best = -1, bd = Infinity;
      for (const e of net.edgesNear(p[0] - r, p[1] - r, p[0] + r, p[1] + r)) { if (!aliveE(e, y)) continue; for (const n of [net.a[e], net.b[e]]) { const d = Math.hypot(net.x[n] - p[0], net.z[n] - p[1]); if (d < bd) { bd = d; best = n; } } }
      if (best >= 0) return best;
    }
    return -1;
  }
  // a route's node sequence (the first node and where each edge leads)
  const nodesOf = (route, first) => { const out = [first]; let n = first; for (const e of route) { n = net.other(e, n); out.push(n); } return out; };
  function firstNodeOf(route) { if (route.length < 2) return net.a[route[0]]; const s = net.a[route[1]] === net.a[route[0]] || net.b[route[1]] === net.a[route[0]] ? net.b[route[0]] : net.a[route[0]]; return s; }
  function spawn(spec) {
    const y = year, kind = spec.kind ?? 'car';
    let route = spec.route ? spec.route.slice() : null, first = -1;
    const clk = spec.clock ?? (spec.timeScale ? (() => spec.timeScale * clock) : null);
    if (!route) {
      const a = nearestNode(spec.from, y), b = nearestNode(spec.to, y);
      if (a < 0 || b < 0) return -1;
      route = a === b ? [] : quickest(a, b, y, kind); first = a;
      if (!route) return -1;
    } else first = spec.fromNode ?? firstNodeOf(route);
    const id = nextId++, now = clk ? clk() : clock;
    const v = { id, kind, route, first, nodes: route.length ? nodesOf(route, first) : [first], i: 0, s: 0, v: 0, state: 'waiting', depart: spec.depart === undefined || spec.depart === 'now' ? now : spec.depart, clock: clk, last: now, rate: 1,
      priority: spec.priority ?? 0, draw: spec.draw !== false, tag: spec.tag, cargo: spec.cargo, loop: !!spec.loop, fixedRoute: !!spec.route, stops: spec.stops ?? null, si: 0, dwell: 0, wait: 0, x: net.x[first], z: net.z[first], y: 0, yaw: 0, target: spec.to ?? null, len: (KIND[kind] ?? KIND.car).len, paint: spec.paint, car: null, line: spec.line };
    vehicles.set(id, v);
    if (!route.length) { v.state = 'arrived'; emit('arrive', ev(v)); }
    return id;
  }
  const ev = v => ({ id: v.id, kind: v.kind, tag: v.tag, x: v.x, z: v.z, t: v.clock ? v.clock() : clock });
  function vehicle(id) { const v = vehicles.get(id); if (!v) return null; return { id, kind: v.kind, x: v.x, y: v.y, z: v.z, yaw: v.yaw, v: v.v, state: v.state, edge: v.route[v.i] ?? -1, eta: etaOf(v), tag: v.tag, cargo: v.cargo, line: v.line }; }
  // (an emergency vehicle waits at no junction: stepMeso lets it through)
  function etaOf(v) { let t = 0; for (let k = v.i; k < v.route.length; k++) t += (net.length(v.route[k]) - (k === v.i ? v.s : 0)) / speedOf(v, v.route[k]) + (v.priority >= 2 ? 0 : delayAt(v.nodes[k + 1], year) * 0.5); return t; }
  function cancel(id) { const v = vehicles.get(id); if (!v) return; if (v.car) { micro.traffic?.remove(v.car); v.car = null; } v.state = 'cancelled'; vehicles.delete(id); }

  // ---------------------------------------------------------------- moving them
  // a point along the route: edge k at s metres from its first node, on the right of the street
  const P2 = [0, 0, 0];
  function along(v, k, s, out = P2) {
    const e = v.route[k], a = v.nodes[k], b = v.nodes[k + 1], L = net.length(e) || 1, ux = (net.x[b] - net.x[a]) / L, uz = (net.z[b] - net.z[a]) / L, lane = Math.max(0.9, Math.min(1.9, halfCarriage(net.attr[e]) * 0.55));
    out[0] = net.x[a] + ux * s - uz * lane; out[1] = net.z[a] + uz * s + ux * lane; out[2] = Math.atan2(uz, ux); return out;
  }
  const inMicro = (x, z) => micro.traffic && Math.hypot(x - micro.centre[0], z - micro.centre[1]) < micro.radius * 0.8;
  // the rest of a vehicle's route in the local network, as far as it goes: [{ edges, complete }]; through a roundabout made
  // here, in by its arm, round the ring and out by the arm the route leaves by
  function mapRoute(v) {
    const te = micro.p2e.get(v.route[v.i]); if (te === undefined) return null;
    const tn = micro.tnet, tfrom = (() => { const n = v.nodes[v.i]; for (const m of [tn.a[te], tn.b[te]]) if (micro.n2p[m] === n) return m; return -1; })(); if (tfrom < 0) return null;
    const troute = [te]; let n = tn.other(te, tfrom), k = v.i + 1;
    while (k < v.route.length) {
      const next = micro.p2e.get(v.route[k]);
      if (next !== undefined && (tn.a[next] === n || tn.b[next] === n)) { troute.push(next); n = tn.other(next, n); k++; continue; }
      // a roundabout: this node is the outer end of one of its arms
      const R = micro.rings.find(q => q.arms.some(a => a.outer === n)); if (!R) break;
      const inArm = R.arms.find(a => a.outer === n);
      let k2 = k, outArm = null;
      for (; k2 < v.route.length && k2 < k + 40; k2++) { const pn = v.nodes[k2 + 1]; outArm = R.arms.find(a => a !== inArm && micro.n2p[a.outer] === pn); if (outArm) break; }
      if (!outArm) break;
      troute.push(inArm.edge);
      let m = inArm.node; for (let g = 0; g < 24 && m !== outArm.node; g++) { const e = tn.adj[m].find(f => tn.attr[f].oneway && tn.a[f] === m); if (e === undefined) break; troute.push(e); m = tn.b[e]; }
      if (m !== outArm.node) break;
      troute.push(outArm.edge); n = outArm.outer; k = k2 + 1;
    }
    return { troute, tfrom, te, complete: k >= v.route.length };
  }
  function enterMicro(v) {
    const mr = mapRoute(v); if (!mr) return false;
    const { troute, tfrom, te, complete } = mr, k = KIND[v.kind] ?? KIND.car, lastT = troute[troute.length - 1];
    const stops = v.stops ? v.stops.filter((st, i) => i >= v.si).map(st => ({ e: micro.p2e.get(v.route[st.k]), s: st.s, dwell: st.dwell, name: st.name, k: st.k })).filter(st => st.e !== undefined) : null;
    const car = micro.traffic.add({ e: te, from: tfrom, s: Math.max(v.len + 0.2, v.s), v: v.v, len: v.len, kind: v.kind, priority: v.priority, route: troute, endS: complete ? (v.endS ?? micro.tnet.length(lastT) - 3) : micro.tnet.length(lastT) - 1, idm: { ...(k.idm ?? {}), v0: speedOf(v, v.route[v.i]) }, stops, tag: v.id });
    if (!car) return false;
    car.vid = v.id; car.complete = complete; v.car = car; return true;
  }
  function leaveMicro(v) {
    const c = v.car; if (!c) return;
    // where it got to: the city edge it is on, how far along
    const pe = micro.e2p[c.e];
    if (pe >= 0) { const k = v.route.indexOf(pe, v.i); if (k >= 0) { v.i = k; const pa = micro.n2p[c.from]; v.s = pa === v.nodes[k] ? c.s : net.length(pe) - c.s; } }
    v.v = c.v; if (!c.removed) micro.traffic?.remove(c); v.car = null;
  }
  function onMicroArrive(c) {
    const v = vehicles.get(c.vid); if (!v) return;
    v.car = null;
    if (c.complete) { v.i = v.route.length - 1; v.s = net.length(v.route[v.i]); arrive(v); }
    else { const pe = micro.e2p[c.e], k = pe >= 0 ? v.route.indexOf(pe, v.i) : -1; if (k >= 0) { v.i = k; v.s = Math.max(0, net.length(pe) - 2); } v.cool = 3; }
  }
  function onMicroStop(c, st) { const v = vehicles.get(c.vid); if (!v) return; v.si = (v.stops?.findIndex(q => q.k === st.k && q.name === st.name) ?? -1) + 1; emit('stop', { ...ev(v), stop: st.name }); }
  function arrive(v) {
    if (v.loop && v.route.length) { v.i = 0; v.s = 0; v.si = 0; v.state = 'moving'; emit('arrive', ev(v)); return; }
    v.state = 'arrived'; emit('arrive', ev(v)); vehicles.delete(v.id);
  }
  function stepMeso(v, dt) {
    if (!v.route.length) return;
    let e = v.route[v.i], L = net.length(e);
    if (v.wait > 0) { v.wait -= dt; v.v = 0; return; }
    // a transit stop on this edge
    const st = v.stops?.[v.si];
    const target = speedOf(v, e); v.v += Math.max(-3 * dt, Math.min(1.5 * dt, target - v.v));
    let ds = v.v * dt;
    if (st && st.k === v.i && v.s <= st.s && v.s + ds >= st.s) { v.s = st.s; v.wait = st.dwell ?? 20; v.si++; v.v = 0; emit('stop', { ...ev(v), stop: st.name }); return; }
    while (v.s + ds > L) {
      ds -= L - v.s;
      if (v.i + 1 >= v.route.length) { v.s = L; arrive(v); return; }
      v.i++; v.s = 0; e = v.route[v.i]; L = net.length(e);
      // the junction it crossed: a wait as its control has it (a signal: until green; emergency vehicles none)
      const n = v.nodes[v.i], p = periodAt(n, year);
      if (p && v.priority < 2) {
        if (p.control === 'signal' && p.phases) { const st2 = signalState(p, v.route[v.i - 1], v.clock ? v.clock() : clock); if (st2[0] !== 'green') v.wait = Math.min(st2[1], 60); }
        else v.wait = { stop: 3, allstop: 4, giveway: 1, roundabout: 1.5, none: 0.5 }[p.control] ?? 0;
      }
      if (v.reroute && !v.fixedRoute && v.target) { const b = nearestNode(v.target, year), r = quickest(v.nodes[v.i], b, year, v.kind); if (r && r.length) { v.route = [...v.route.slice(0, v.i), ...r]; v.nodes = nodesOf(v.route, v.first); } v.reroute = false; }
      if (v.wait > 0) { v.v *= 0.3; break; }
    }
    v.s += Math.max(0, ds);
  }
  function update(dt, camera) {
    clock += dt; year = U.year.value;
    for (const v of [...vehicles.values()]) {
      const t = v.clock ? v.clock() : clock, vdt = Math.max(0, Math.min(t - v.last, 3600)); v.rate = dt > 0 ? (t - v.last) / dt : 1; v.last = t;
      if (v.state === 'waiting') { if (t >= v.depart) { v.state = 'moving'; emit('depart', ev(v)); } else continue; }
      if (v.state !== 'moving') continue;
      if (v.car) {
        const c = v.car;
        if (Math.abs(v.rate - 1) > 0.25 || !inMicro(c.x, c.z) || micro.dirty) { leaveMicro(v); }
        else { v.x = c.x; v.z = c.z; v.yaw = c.yaw; v.v = c.v; const pe = micro.e2p[c.e]; if (pe >= 0) { const k = v.route.indexOf(pe, v.i); if (k >= 0) { v.i = k; v.s = micro.n2p[c.from] === v.nodes[k] ? c.s : net.length(pe) - c.s; } } v.y = ground(v.x, v.z); continue; }
      }
      stepMeso(v, vdt);
      if (v.state !== 'moving') continue;
      along(v, v.i, v.s); v.x = P2[0]; v.z = P2[1]; v.yaw = P2[2]; v.y = ground(v.x, v.z);
      if (v.cool > 0) { v.cool -= dt; continue; }
      if (Math.abs(v.rate - 1) <= 0.25 && inMicro(v.x, v.z) && v.wait <= 0) enterMicro(v);
      else if (v.priority >= 2 && micro.traffic && inMicro(v.x, v.z)) ghost(v);
    }
    transit?.update(dt, camera); freight?.update(dt, camera); canal?.update(dt, camera); signs?.update(camera, micro); tools?.update(camera); street?.update(dt, camera);
    // the transport's own vehicles near the camera
    bodies.begin();
    transit?.draw(camera, Math.round(year)); canal?.draw?.(camera, bodies);
    const cx = camera.position.x, cz = camera.position.z;
    for (const v of vehicles.values()) {
      if (v.kind !== 'engine' || !v.draw || v.state !== 'moving' || Math.hypot(v.x - cx, v.z - cz) > 700) continue;
      const horse = year < 1912, name = horse ? 'engineHorse' : 'engineMotor', L = bodies.kinds[name].M.L, off = horse ? 3.0 : 0.2;
      pointBehind(v, off, F3); pointBehind(v, off + L, R3); bodies.put(name, F3, R3, [0.62, 0.06, 0.04]);
      if (horse) { pointBehind(v, 0, F3); pointBehind(v, 2.6, R3); const sd = [-(F3[2] - R3[2]), F3[0] - R3[0]], sl = Math.hypot(...sd) || 1; for (const o of [-0.55, 0.55]) bodies.put('horse', [F3[0] + sd[0] * o / sl, F3[1], F3[2] + sd[1] * o / sl], [R3[0] + sd[0] * o / sl, R3[1], R3[2] + sd[1] * o / sl]); }
    }
    bodies.end();
  }
  const F3 = [0, 0, 0], R3 = [0, 0, 0];
  // a point `back` metres behind a vehicle's front along its path: [x, y, z] (the local traffic's own path when it is in
  // it, else back along its route)
  const PB = [0, 0];
  function pointBehind(v, back, out = [0, 0, 0]) {
    if (v.car && !v.car.removed && micro.traffic) { micro.traffic.pointAt(v.car, back, PB); out[0] = PB[0]; out[2] = PB[1]; out[1] = ground(PB[0], PB[1]); return out; }
    let k = v.i, s = v.s - back;
    while (s < 0 && k > 0) { k--; s += net.length(v.route[k]); }
    if (!v.route.length) { out[0] = v.x; out[2] = v.z; out[1] = ground(v.x, v.z); return out; }
    along(v, k, Math.max(0, s)); out[0] = P2[0]; out[2] = P2[1]; out[1] = ground(P2[0], P2[1]); return out;
  }
  // a fast-clock emergency vehicle passing near the camera: along its route for the next 150 m (a fast clock moves it
  // tens of metres a frame) the junctions pre-empt for it and the cars heading its way on those streets pull over
  function ghost(v) {
    const tr = micro.traffic, tn = micro.tnet, now = tr.now(); let d = -v.s;
    for (let k = v.i; k < v.route.length && d < 150; k++) {
      d += net.length(v.route[k]);
      const te = micro.p2e.get(v.route[k]); if (te === undefined) continue;
      const ahead = v.nodes[k + 1]; let n = -1; for (const m of [tn.a[te], tn.b[te]]) if (micro.n2p[m] === ahead) n = m;
      if (n < 0) continue;
      const j = tr.junction(n); if (j) j.preempt = { edge: te, until: now + 2 };
      for (const c of tr.cars) if (c.e === te && tn.other(c.e, c.from) === n && c.priority < 2) c.yieldUntil = now + 2.5;
    }
  }
  // for cars.js: the spawned road vehicles it draws (cars, vans, lorries, buses, carts, wagons) as its own entries
  const drawTypes = { car: 'hatch', van: 'van', lorry: 'lorry', bus: 'bus', cart: 'cart', wagon: 'wagon' };
  function extraCars() {
    const out = [];
    for (const v of vehicles.values()) {
      if (!v.draw || v.state !== 'moving') continue; let type = drawTypes[v.kind]; if (!type) continue;
      if (type === 'hatch') type = year < 1930 ? 'tourer' : year < 1960 ? 'saloon30' : year < 1985 ? 'saloon60' : 'hatch';
      if (type === 'lorry' && year < 1915) type = 'wagon';
      if (type === 'bus' && year < 1910) continue;
      const c = v.car ?? { x: v.x, z: v.z, yaw: v.yaw, v: v.v, e: -1 };
      out.push(v.entry ??= { c, type, paint: v.paint ?? [0.55, 0.12, 0.08], metal: 0.2, seed: v.id % 16, roll: 0, horse: type === 'cart' || type === 'wagon', ext: 1 });
      v.entry.c = c; v.entry.type = type; v.entry.horse = type === 'cart' || type === 'wagon';
    }
    return out;
  }

  const signs = createSigns({ net, look, ground, junctions, getClock: () => clock, micro });
  group.add(signs.group);
  const bodies = createBodies({ look, caps: { wagon: 300, coach: 60, unit: 60, horse: 120 } });
  group.add(bodies.group);
  const api = { group, junctions, setJunction, periodAt, spawn, vehicle, cancel, on: (k, f) => { listeners[k]?.push(f); return () => { const l = listeners[k]; const i = l.indexOf(f); if (i >= 0) l.splice(i, 1); }; },
    now: () => clock, update, makeTraffic, extraCars, micro, groundAt: ground, parking: T.parking ?? null, depot: T.depot ?? null, signsStats: () => signs.stats(), bodyStats: () => bodies.stats(), pointBehind, halfCarriage, vehicles, quickest, nearestNode, lines: y => transit?.lines(y ?? year) ?? [], canals: y => canal?.canals(y ?? year) ?? [], ferries: t => transit?.ferries(t) ?? [], freight: y => freight?.carried(y ?? year) ?? [],
    get year() { return year; } };
  const transit = createTransit(plan, { look, ground, world, lite, api, net, bodies, getCity });
  group.add(transit.group);
  const canal = createCanal(plan, { look, ground, world, lite, api, bodies });
  group.add(canal.group);
  const freight = createFreight(plan, { lite, api, getCity, net });
  let street = null; try { const ring = plan.walls?.ring; street = createStreet(plan, { look, ground, lite, api, net, inOld: (x, z) => !!ring && pointInPolygon(x, z, ring) }); group.add(street.group); } catch (e) { console.warn('transport street', e); }
  api._transit = transit; api._canal = canal; api._freight = freight; api._street = street;   // (for the shot and probe tools)
  let tools = null; try { if (host?.ui?.section) tools = createTools(host, { api, net, transit, group }); } catch (e) { console.warn('transport tools', e); }
  api.tools = tools;
  api.dispose = () => { tools?.dispose(); };
  // (cars.js asks: has a junction changed so the local traffic must be remade?)
  api.wantsReset = () => micro.dirty;
  return api;
}
