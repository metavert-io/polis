// Public transport on the page: the lines of the year run (vehicles spawned at each end at the line's headway, stopping at
// its stops; buses drawn by the city's cars, the rest here), commuter and goods trains run along the railway with their
// halts, the ferry shuttles between its piers (the ships draw the boat; `ferries(t)` says where it is), people
// wait at the stops and board. What the lines leave in the street is built once, with the years each part stands:
// tram rails in the carriageway, the overhead line on poles and span wires (its sag from Daedala's cables), stop poles,
// shelters and light-rail platforms, halts' platforms and the main line's catenary.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, vec3, float, step, mix, select, positionLocal } from 'three/tsl';
import { createCables } from 'daedala/solvers/cables';
import { minAreaRect } from 'daedala/city';

const ROADKIND = { omnibus: 'omnibus', horsetram: 'horsetram', tram: 'tram', bus: 'bus', lightrail: 'lightrail' };
const RAILED = new Set(['horsetram', 'tram', 'lightrail']), WIRED = new Set(['tram', 'lightrail']);
const DWELL = { omnibus: 25, horsetram: 20, tram: 15, bus: 14, lightrail: 20 };

// the sag of a contact wire between two suspension points, settled once with Daedala's cables: a 30 m span of 31 nodes,
// its ends held, 0.15% slack: the shape as a fraction of the span's sag, and the sag itself
function settledSpan() {
  const n = 31, span = 30, P = new Float32Array(n * 3), inv = new Float32Array(n).fill(1), links = [], rest = [];
  for (let i = 0; i < n; i++) P[i * 3] = i * span / (n - 1);
  inv[0] = inv[n - 1] = 0;
  for (let i = 0; i + 1 < n; i++) { links.push(i, i + 1); rest.push(span / (n - 1) * 1.0015); }
  const c = createCables({ P, invMass: inv, links: Int32Array.from(links), rest: Float32Array.from(rest), compliance: 0, damping: 4, iterations: 4 });
  for (let k = 0; k < 400; k++) c.step(1 / 60, 10);
  const y = Array.from({ length: n }, (_, i) => c.P[i * 3 + 1]), sag = -Math.min(...y);
  return { shape: y.map(v => (sag > 1e-6 ? v / sag : 0)), sag };
}

export function createTransit(plan, { look, ground, world, lite, api, net, bodies, getCity = null }) {
  // goods trains as often as the economy's rail freight needs (its flows by rail that year, the port's on the port branch):
  // a train carries about 250 t before 1920, 450 t to 1960, 1,000 t after, and comes back empty; shown three times as busy,
  // as the streets' freight is. The main line also carries freight that only passes through (4 trains a day before 1870, 8
  // to 1965, 4 after); the port branch only the town's, none when nothing goes by rail. Without the economy, the line's own
  // headway.
  function goodsHeadway(l, y) {
    const flows = getCity?.()?.economy?.flows?.(y); if (!flows) return l.headway;
    const port = /port/.test(l.name ?? ''), tonnes = flows.filter(f => f.mode === 'rail' && (/port/.test(f.from + f.to) === port)).reduce((t, f) => t + f.tonnesPerDay, 0);
    const cap = y < 1920 ? 250 : y < 1960 ? 450 : 1000, through = port ? 0 : y < 1870 ? 4 : y < 1965 ? 8 : 4, perDay = through + 2 * tonnes / cap * 3;
    if (perDay <= 0) return Infinity;
    return Math.max(900, Math.min(7200, 86400 / perDay));
  }
  const U = look.U, group = new THREE.Group(); group.name = 'city-transit';
  const lines = (lite.transport?.lines ?? []).map(l => ({ ...l }));
  const active = (l, y) => l.from <= y && l.to > y;
  const halfC = a => api.halfCarriage(a);
  const pageEdge = e => e;   // (lines carry the page's ids already)
  const laneOff = a => Math.max(0.9, Math.min(1.9, halfC(a) * 0.55));

  // ---------------------------------------------------------------- street lines: their routes both ways, stops on them
  function prepLine(l) {
    if (!ROADKIND[l.kind]) return;
    l.fwd = { route: l.edges.map(pageEdge), first: l.nodes[0] };
    l.back = { route: l.edges.slice().reverse(), first: l.nodes[l.nodes.length - 1] };
    const cum = [0]; for (const e of l.edges) cum.push(cum[cum.length - 1] + net.length(e));
    const total = cum[cum.length - 1];
    // a stop stands 12 m past its node along the way the vehicle goes (clear of the junction), the last one short of the end
    const toKS = (dir, d) => { const route = dir.route, c2 = [0]; for (const e of route) c2.push(c2[c2.length - 1] + net.length(e)); d = Math.max(4, Math.min(total - 4, d)); let k = 0; while (k + 1 < route.length && c2[k + 1] < d) k++; return { k, s: d - c2[k] }; };
    l.fwd.stops = l.stops.map((st, i) => ({ ...toKS(l.fwd, i === l.stops.length - 1 ? total - 8 : cum[st.k] + 12), dwell: DWELL[l.kind], name: st.name, idx: i }));
    l.back.stops = l.stops.slice().reverse().map((st, i) => ({ ...toKS(l.back, i === l.stops.length - 1 ? total - 8 : total - cum[st.k] + 12), dwell: DWELL[l.kind], name: st.name, idx: l.stops.length - 1 - i }));
    l.next = [0, l.headway / 2]; l.ids = new Set(); l.waiting = new Float32Array(l.stops.length);
  }
  for (const l of lines) prepLine(l);

  // ---------------------------------------------------------------- trains: commuter and goods along the railway
  const rails = lite.rails ?? [];
  const railPts = ri => { const r = rails[ri]; return r.pts.map((p, i) => [p[0], r.road[i] + 0.9, p[1]]); };
  const railPath = new Map(); rails.forEach((r, ri) => { const P = railPts(ri), s = [0]; for (let i = 1; i < P.length; i++) s.push(s[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2])); railPath.set(ri, { P, s }); });
  const railAt = (ri, d, out = [0, 0, 0]) => { const { P, s } = railPath.get(ri); d = Math.max(0, Math.min(s[s.length - 1], d)); let lo = 0, hi = s.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= d) lo = m; else hi = m; } const t = (d - s[lo]) / ((s[hi] - s[lo]) || 1); for (let k = 0; k < 3; k++) out[k] = P[lo][k] + (P[hi][k] - P[lo][k]) * t; return out; };
  const trains = [];
  // a train runs out and back between its line's ends, stopping at its halts
  function runTrain(l, dir) { trains.push({ l, ri: l.rail, s: dir > 0 ? 0 : l.end, v: 0, dir, dwell: 30, stopAt: null }); }
  function stepTrain(t, dt, y) {
    const vmax = t.l.kind === 'goods' ? (y < 1950 ? 11 : 16) : (y < 1950 ? 17 : 26), a = t.l.kind === 'goods' ? 0.25 : 0.6;
    if (t.dwell > 0) { t.dwell -= dt; t.v = 0; return; }
    // the next stop ahead (halts for passenger trains; the far end for all)
    const ahead = t.l.kind === 'commuter' ? t.l.stops.map(s => s.s).concat([t.l.end]) : [0, t.l.end];
    const nxt = t.dir > 0 ? Math.min(...ahead.filter(s => s > t.s + 1)) : Math.max(...ahead.filter(s => s < t.s - 1));
    if (!isFinite(nxt)) { t.dir = -t.dir; t.dwell = 60; return; }
    const d = Math.abs(nxt - t.s), vStop = Math.sqrt(2 * a * Math.max(0, d - 1));
    t.v = Math.min(vmax, vStop, t.v + a * dt);
    const ds = Math.min(d, t.v * dt); t.s += t.dir * ds;
    if (d - ds < 0.5 && t.v < 1.5) { t.v = 0; t.s = nxt; t.dwell = t.l.kind === 'goods' ? 240 : 40; if (nxt === 0 || nxt === t.l.end) t.dir = nxt === 0 ? 1 : -1; t.board = true; }
  }

  // ---------------------------------------------------------------- the ferry: berthed, departing, underway, arriving
  const ferries = [];
  for (const l of lines) if (l.kind === 'ferry') {
    const s = [0]; for (let i = 1; i < l.path.length; i++) s.push(s[i - 1] + Math.hypot(l.path[i][0] - l.path[i - 1][0], l.path[i][1] - l.path[i - 1][1]));
    l.sPath = s; l.timetable = []; for (let t = 6 * 3600; t <= 23 * 3600; t += l.headway) l.timetable.push({ depart: t, from: 0, to: 1 }, { depart: t + l.headway / 2, from: 1, to: 0 });
    // one boat per half headway the round trip needs
    const boats = Math.max(1, Math.ceil(2 * (l.crossing + l.dwell) / l.headway));
    for (let b = 0; b < boats; b++) ferries.push({ id: `${l.id}-${b}`, line: l.id, l, s: b % 2 ? l.length : 0, dir: b % 2 ? -1 : 1, state: 'berthed', t: b * (l.headway / boats), aboard: 0, v: 0, x: 0, z: 0, yaw: 0, pier: b % 2 });
  }
  const ferryAt = (l, d) => { const s = l.sPath, P = l.path; d = Math.max(0, Math.min(s[s.length - 1], d)); let k = 0; while (k + 2 < s.length && s[k + 1] < d) k++; const t = (d - s[k]) / ((s[k + 1] - s[k]) || 1); return [P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t, Math.atan2(P[k + 1][1] - P[k][1], P[k + 1][0] - P[k][0])]; };
  function stepFerry(f, dt) {
    const l = f.l, L = l.length, acc = 0.08, vmax = l.speed ?? 6;
    f.t += dt;
    if (f.state === 'berthed') { f.v = 0; if (f.t >= l.dwell) { f.state = 'departing'; f.t = 0; f.aboard = Math.round(l.demand * l.headway / 3600 * (0.5 + Math.random())); } }
    else {
      const left = f.dir > 0 ? L - f.s : f.s, vStop = Math.sqrt(2 * acc * Math.max(0, left - 2));
      f.v = Math.min(vmax, vStop, f.v + acc * dt); f.s += f.dir * f.v * dt;
      f.state = left < 120 ? 'arriving' : f.v >= vmax * 0.95 ? 'underway' : f.state === 'departing' ? 'departing' : 'underway';
      if (left < 1 && f.v < 0.4) { f.s = f.dir > 0 ? L : 0; f.dir = -f.dir; f.state = 'berthed'; f.t = 0; f.pier = f.dir > 0 ? 0 : 1; f.aboard = 0; }
    }
    const p = ferryAt(l, f.s); f.x = p[0]; f.z = p[1]; f.yaw = p[2] + (f.dir < 0 ? Math.PI : 0);
  }

  // ---------------------------------------------------------------- what stands in the street, built once with its years
  const span = settledSpan();
  // (a mesh per line, so the camera culls each and a line not running in the year is not drawn at all)
  for (const l of lines) { const m = buildStatics([l]); if (m) { l.mesh = m; group.add(m); } }
  function buildStatics(list) {
    const P = [], N = [], PART = [], LIFE = [];
    const quad = (a, b, c, d, part, life) => { for (const q of [a, b, c, a, c, d]) { P.push(q[0], q[1], q[2]); PART.push(part); LIFE.push(life[0], life[1]); } };
    const boxAt = (x, y, z, sx, sy, sz, yaw, part, life) => { const g = new THREE.BoxGeometry(sx, sy, sz).rotateY(-yaw).translate(x, y + sy / 2, z).toNonIndexed(); const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) { P.push(p[i], p[i + 1], p[i + 2]); PART.push(part); LIFE.push(life[0], life[1]); } };
    const cylAt = (x, y, z, r, h, part, life) => { const g = new THREE.CylinderGeometry(r, r * 1.15, h, 6, 1, true).translate(x, y + h / 2, z).toNonIndexed(); const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) { P.push(p[i], p[i + 1], p[i + 2]); PART.push(part); LIFE.push(life[0], life[1]); } };
    // a thin wire from a to b (two crossed ribbons)
    const wire = (a, b, w, part, life) => { const d = [b[0] - a[0], b[2] - a[2]], dl = Math.hypot(...d) || 1, n = [-d[1] / dl * w, d[0] / dl * w]; quad([a[0] + n[0], a[1], a[2] + n[1]], [b[0] + n[0], b[1], b[2] + n[1]], [b[0] - n[0], b[1], b[2] - n[1]], [a[0] - n[0], a[1], a[2] - n[1]], part, life); quad([a[0], a[1] + w, a[2]], [b[0], b[1] + w, b[2]], [b[0], b[1] - w, b[2]], [a[0], a[1] - w, a[2]], part, life); };
    for (const l of list) {
      if (!ROADKIND[l.kind]) continue;
      const life = [l.from, l.to], railed = RAILED.has(l.kind), wired = WIRED.has(l.kind);
      // walk the line: a sample every few metres, with the street's direction, its carriageway and its lanes
      const samples = [];
      for (let i = 0; i < l.edges.length; i++) {
        const e = l.edges[i], a = net.attr[e], n0 = l.nodes[i], n1 = l.nodes[i + 1], L = net.length(e) || 1, u = [(net.x[n1] - net.x[n0]) / L, (net.z[n1] - net.z[n0]) / L];
        const steps = Math.max(1, Math.ceil(L / 4));
        for (let k = 0; k < steps; k++) { const t = k / steps; samples.push({ x: net.x[n0] + u[0] * L * t, z: net.z[n0] + u[1] * L * t, u, lane: laneOff(a), hc: halfC(a), kind: a.kind }); }
      }
      const lastN = l.nodes[l.nodes.length - 1]; if (samples.length) samples.push({ ...samples[samples.length - 1], x: net.x[lastN], z: net.z[lastN] });
      // rails in the carriageway: a track in each lane
      if (railed) for (const side of [1, -1]) for (const rail of [-0.7175, 0.7175]) {
        for (let i = 0; i + 1 < samples.length; i++) {
          const p = samples[i], q = samples[i + 1], off = (s0) => side * s0.lane + rail, w = 0.045;
          const pt = (s0, o) => { const x = s0.x - s0.u[1] * o, z = s0.z + s0.u[0] * o; return [x, ground(x, z) + 0.135, z]; };
          const n = [-p.u[1], p.u[0]], a0 = pt(p, off(p) - w), a1 = pt(p, off(p) + w), b0 = pt(q, off(q) - w), b1 = pt(q, off(q) + w);
          void n; quad(a0, b0, b1, a1, 1, life);
        }
      }
      // the overhead line: poles at both kerbs every 30 m, a span wire across, a contact wire over each track sagging
      // between the span wires as the settled cable does
      if (wired) {
        let acc = 0, lastPole = null;
        for (let i = 0; i < samples.length; i++) {
          if (i) acc += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z);
          if (lastPole && acc - lastPole.acc < 30 && i < samples.length - 1) continue;
          const s0 = samples[i], top = 6.4, rgt = [-s0.u[1], s0.u[0]];
          const poleAt = side => { const o = side * (s0.hc + 0.6), x = s0.x + rgt[0] * o, z = s0.z + rgt[1] * o; return [x, ground(x, z), z]; };
          const pl = poleAt(1), pr = poleAt(-1);
          cylAt(pl[0], pl[1], pl[2], 0.12, top + 0.4, 2, life); cylAt(pr[0], pr[1], pr[2], 0.12, top + 0.4, 2, life);
          wire([pl[0], pl[1] + top, pl[2]], [pr[0], pr[1] + top, pr[2]], 0.012, 3, life);
          const g = ground(s0.x, s0.z);
          const hang = side => { const o = side * s0.lane, x = s0.x + rgt[0] * o, z = s0.z + rgt[1] * o; return [x, g + 5.7, z]; };
          const cur = [hang(1), hang(-1)];
          if (lastPole) for (const k of [0, 1]) {
            const a = lastPole.hang[k], b = cur[k], n = span.shape.length;
            for (let j = 0; j + 1 < n; j++) { const t0 = j / (n - 1), t1 = (j + 1) / (n - 1), sagK = 0.18 / Math.max(span.sag, 1e-3); const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0 + span.shape[j] * span.sag * sagK, a[2] + (b[2] - a[2]) * t0], p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1 + span.shape[j + 1] * span.sag * sagK, a[2] + (b[2] - a[2]) * t1]; wire(p0, p1, 0.01, 3, life); }
          }
          lastPole = { acc, hang: cur };
        }
      }
      // stops: a pole and flag on each side (a shelter for buses and light rail after 1960, a platform for light rail)
      for (const [i, st] of l.stops.entries()) {
        const e = l.edges[Math.min(st.k, l.edges.length - 1)], a = net.attr[e], n0 = l.nodes[Math.min(st.k, l.nodes.length - 2)], n1 = l.nodes[Math.min(st.k, l.nodes.length - 2) + 1], L = net.length(e) || 1, u = [(net.x[n1] - net.x[n0]) / L, (net.z[n1] - net.z[n0]) / L];
        for (const dir of [1, -1]) {
          const along = 12 * dir, o = dir * (halfC(a) + 1.1), x = st.x + u[0] * along - u[1] * o, z = st.z + u[1] * along + u[0] * o, g = ground(x, z), yaw = Math.atan2(u[1], u[0]);
          cylAt(x, g, z, 0.04, 2.6, 2, life); boxAt(x, g + 2.3, z, 0.5, 0.45, 0.05, yaw + Math.PI / 2, 4, life);
          if ((l.kind === 'bus' && l.from >= 1960) || l.kind === 'lightrail') { const xs = x + u[1] * dir * 0.9, zs = z - u[0] * dir * 0.9; boxAt(xs, g, zs, 3.6, 0.06, 1.5, yaw, 5, [Math.max(1965, l.from), l.to]); boxAt(xs, g + 2.4, zs, 3.8, 0.08, 1.7, yaw, 5, [Math.max(1965, l.from), l.to]); boxAt(xs + u[1] * dir * 0.7, g, zs - u[0] * dir * 0.7, 3.6, 2.4, 0.05, yaw, 6, [Math.max(1965, l.from), l.to]); }
          if (l.kind === 'lightrail') { const xp = st.x + u[0] * along - u[1] * dir * (halfC(a) + 0.5), zp = st.z + u[1] * along + u[0] * dir * (halfC(a) + 0.5); boxAt(xp, ground(xp, zp), zp, 30, 0.32, 1.4, yaw, 7, life); }
          void i;
        }
      }
    }
    // the commuter line's halts: two platforms by the tracks and a shelter; the main line's catenary from 1990
    for (const l of list) {
      if (l.kind !== 'commuter') continue;
      const R = railPath.get(l.rail); if (!R) continue;
      for (const st of l.stops) {
        if (st.name === 'Station') continue;
        const p = railAt(l.rail, st.s), q = railAt(l.rail, st.s + 5), u = [q[0] - p[0], q[2] - p[2]], ul = Math.hypot(...u) || 1, yaw = Math.atan2(u[1] / ul, u[0] / ul);
        for (const side of [1, -1]) { const o = side * 4.6, x = p[0] - u[1] / ul * o, z = p[2] + u[0] / ul * o; boxAt(x, p[1] - 1.0, z, 90, 1.0, 3, yaw, 7, [l.from, 1e9]); boxAt(x - u[1] / ul * side * 0.8, p[1] + 2.6, z + u[0] / ul * side * 0.8, 16, 0.12, 2.4, yaw, 5, [l.from, 1e9]); }
      }
      // catenary along the electrified line: masts every 50 m, a contact wire 5.5 m over the rail
      let last = null;
      for (let d = 0; d <= R.s[R.s.length - 1]; d += 50) {
        const p = railAt(l.rail, d), q = railAt(l.rail, d + 2), u = [q[0] - p[0], q[2] - p[2]], ul = Math.hypot(...u) || 1, o = 3.4, x = p[0] - u[1] / ul * o, z = p[2] + u[0] / ul * o;
        cylAt(x, p[1] - 0.9, z, 0.11, 7.0, 2, [1990, 1e9]);
        const hang = [p[0], p[1] + 5.5, p[2]];
        wire([x, p[1] + 5.9, z], hang, 0.03, 3, [1990, 1e9]);
        if (last) wire(last, hang, 0.012, 3, [1990, 1e9]);
        last = hang;
      }
    }
    if (!P.length) return null;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('part', new THREE.Float32BufferAttribute(PART, 1)); geo.setAttribute('life', new THREE.Float32BufferAttribute(LIFE, 2)); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const life = attribute('life', 'vec2'), part = attribute('part', 'float'), on = step(life.x, U.year).mul(step(U.year, life.y.sub(0.001)));
    m.positionNode = positionLocal.mul(on);
    m.colorNode = select(part.equal(1), vec3(0.16, 0.15, 0.14), select(part.equal(2), vec3(0.22, 0.24, 0.23), select(part.equal(3), vec3(0.08, 0.07, 0.06), select(part.equal(4), vec3(0.85, 0.75, 0.2), select(part.equal(5), vec3(0.35, 0.37, 0.38), select(part.equal(6), vec3(0.3, 0.38, 0.42), vec3(0.55, 0.54, 0.5)))))));
    m.metalnessNode = select(part.equal(1).or(part.equal(3)), float(0.7), float(0.1));
    m.roughnessNode = select(part.equal(6), float(0.05), float(0.6));
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'city-transit-statics'; mesh.receiveShadow = true; mesh.castShadow = true;
    return mesh;
  }

  // ---------------------------------------------------------------- the tram depot: a brick shed of three bays with arched doors
  {
    const D = lite.transport?.depot;
    if (D) {
      const box = minAreaRect(D.poly), L = Math.min(box.hl * 2 - 6, 64), W = Math.min(box.hw * 2 - 6, 26), yaw = Math.atan2(box.uz, box.ux), g = Math.min(...D.poly.map(p => ground(p[0], p[1])));
      const parts = [], bay = W / 3;
      for (let k = 0; k < 3; k++) {
        const off = -W / 2 + bay * (k + 0.5);
        parts.push([new THREE.BoxGeometry(L, 6.5, bay - 0.3).translate(0, 3.25, off), 0]);
        const roof = new THREE.CylinderGeometry(bay / 2, bay / 2, L, 3, 1, false).rotateZ(Math.PI / 2).rotateX(Math.PI / 6).scale(1, 0.55, 1).translate(0, 6.5 + bay * 0.14, off); parts.push([roof, 1]);
        parts.push([new THREE.BoxGeometry(0.2, 4.6, bay * 0.62).translate(L / 2 + 0.05, 2.3, off), 2]);
      }
      const gs = parts.map(([q, k]) => { const h = q.index ? q.toNonIndexed() : q; h.deleteAttribute('uv'); h.computeVertexNormals(); h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(h.attributes.position.count).fill(k), 1)); return h; });
      const geo = mergeGeometries(gs); geo.rotateY(-yaw); geo.translate(box.cx, g, box.cz);
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 }), part = attribute('part', 'float');
      m.positionNode = positionLocal.mul(step(D.from, U.year).mul(step(U.year, D.to - 0.001)));
      m.colorNode = select(part.equal(1), vec3(0.22, 0.24, 0.26), select(part.equal(2), vec3(0.08, 0.07, 0.06), vec3(0.45, 0.2, 0.14)));
      const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'city-tram-depot'; group.add(mesh);
    }
  }

  // ---------------------------------------------------------------- people waiting at the stops
  const waitMesh = (() => {
    const g = mergeGeometries([new THREE.CylinderGeometry(0.2, 0.17, 1.35, 7).translate(0, 0.68, 0), new THREE.SphereGeometry(0.12, 8, 6).translate(0, 1.5, 0)].map(q => { q.deleteAttribute('uv'); return q.toNonIndexed(); }));
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
    const mesh = new THREE.InstancedMesh(g, m, 400); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.name = 'city-transit-waiting';
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(400 * 3), 3);
    group.add(mesh); return mesh;
  })();

  // ---------------------------------------------------------------- running
  let lastYear = -1;
  api.on('stop', ev => { const l = lines.find(q => q.id === ev.tag); if (!l || !l.waiting) return; const i = l.stops.findIndex(s => s.name === ev.stop); if (i >= 0) { l.boarded = (l.boarded ?? 0) + Math.floor(l.waiting[i]); l.waiting[i] = 0; } });
  function update(dt, camera) {
    const y = Math.round(U.year.value), now = api.now();
    if (y !== lastYear) {
      // lines that stopped running take their vehicles with them; trains and ferries for the year's lines
      for (const l of lines) if (l.ids && !active(l, y)) { for (const id of l.ids) api.cancel(id); l.ids.clear(); l.seeded = false; }
      for (const l of lines) if (l.mesh) l.mesh.visible = active(l, y) || (l.kind === 'commuter' && y >= 1990);
      trains.length = 0;
      for (const l of lines) if ((l.kind === 'commuter' || l.kind === 'goods') && active(l, y)) {
        const hw = l.kind === 'goods' ? goodsHeadway(l, y) : l.headway; l.goodsHeadway = l.kind === 'goods' ? hw : undefined;
        if (!isFinite(hw)) continue;
        const n = Math.max(1, Math.round((l.end / 14 + 120) * 2 / hw)); for (let k = 0; k < n; k++) { runTrain(l, k % 2 ? -1 : 1); const t = trains[trains.length - 1]; t.s = (k / n) * l.end; }
      }
      lastYear = y;
    }
    for (const l of lines) {
      if (!l.fwd || !active(l, y)) continue;
      for (const id of [...l.ids]) { const v = api.vehicle(id); if (!v || v.state === 'arrived' || v.state === 'cancelled') l.ids.delete(id); }
      // a line that has just started running (or the year was scrubbed to it): its vehicles spread along it already
      if (!l.seeded) {
        l.seeded = true;
        const v0 = { omnibus: 2.6, horsetram: 3, tram: 8, bus: 8, lightrail: 10 }[l.kind] ?? 8, n = Math.max(1, Math.min(6, Math.floor(l.length / (v0 * l.headway) + 0.5)));
        for (const dir of [l.fwd, l.back]) for (let k = 0; k < n; k++) {
          const kind = l.kind === 'lightrail' ? 'tram' : l.kind, id = api.spawn({ kind, route: dir.route, fromNode: dir.first, stops: dir.stops, tag: l.id, line: l.id, paint: l.colour, draw: true });
          if (id <= 0) continue; l.ids.add(id);
          const v = api.vehicles.get(id); if (!v) continue;
          v.transit = l; v.len = l.kind === 'lightrail' ? 31 : l.kind === 'tram' ? 11 : l.kind === 'bus' ? 11 : 7;
          const at = Math.floor(dir.route.length * (k + 0.5) / n); v.i = at; v.s = 0; v.state = 'moving'; v.si = dir.stops.findIndex(st => st.k >= at); if (v.si < 0) v.si = dir.stops.length;
        }
        l.next = [now + l.headway, now + l.headway];
      }
      // dispatch at the headway from each end (no more than the line can hold)
      for (const [d, dir] of [[0, l.fwd], [1, l.back]]) {
        if (now < l.next[d]) continue;
        l.next[d] = now + l.headway;
        if (l.ids.size > Math.ceil(l.length / 250) + 2) continue;
        const kind = l.kind === 'lightrail' ? 'tram' : l.kind;
        const id = api.spawn({ kind, route: dir.route, fromNode: dir.first, stops: dir.stops, tag: l.id, line: l.id, paint: l.colour, draw: true });
        if (id > 0) { l.ids.add(id); const v = api.vehicles.get(id); if (v) { v.transit = l; v.len = l.kind === 'lightrail' ? 31 : l.kind === 'tram' ? 11 : l.kind === 'bus' ? 11 : 7; } }
      }
      // people gather at the stops
      for (let i = 0; i < l.stops.length; i++) l.waiting[i] = Math.min(14, l.waiting[i] + dt * (l.demand ? Math.min(0.05, l.demand / 4e5) : 0.01) + dt * 0.004);
    }
    for (const t of trains) stepTrain(t, dt, y);
    for (const f of ferries) if (active(f.l, y)) stepFerry(f, dt);
    drawWaiting(camera, y);
  }
  // the transit vehicles near the camera, drawn as sections along their paths
  const F = [0, 0, 0], R = [0, 0, 0], H1 = [0, 0, 0], H2 = [0, 0, 0];
  function draw(camera, y) {
    const cx = camera.position.x, cz = camera.position.z, far = 900;
    for (const v of api.vehicles.values()) {
      if (!v.transit || v.state !== 'moving' || Math.hypot(v.x - cx, v.z - cz) > far) continue;
      const l = v.transit, col = l.colour;
      if (l.kind === 'bus') continue;   // (drawn by the city's cars)
      if (l.kind === 'lightrail') { for (let k = 0; k < 3; k++) { api.pointBehind(v, k * 10.4 + 0.2, F); api.pointBehind(v, k * 10.4 + 10.2, R); bodies.put('lrv', F, R, col); if (k === 1) bodies.put('pantograph', F, R, col); } continue; }
      if (l.kind === 'tram') { api.pointBehind(v, 0.2, F); api.pointBehind(v, 11, R); bodies.put('tram', F, R, col); continue; }
      // horse-drawn: the horses ahead of the car
      const name = l.kind === 'omnibus' ? 'omnibus' : 'horsetram', M = bodies.kinds[name].M;
      api.pointBehind(v, 3.2, F); api.pointBehind(v, 3.2 + M.L, R); bodies.put(name, F, R, col);
      api.pointBehind(v, 0, H1); api.pointBehind(v, 2.6, H2);
      const side = [-(H1[2] - H2[2]), H1[0] - H2[0]], sl = Math.hypot(...side) || 1;
      for (let h = 0; h < (M.horses ?? 1); h++) { const o = (M.horses > 1 ? (h ? 0.55 : -0.55) : 0) / sl; bodies.put('horse', [H1[0] + side[0] * o, H1[1], H1[2] + side[1] * o], [H2[0] + side[0] * o, H2[1], H2[2] + side[1] * o], col); }
    }
    // trains
    for (const t of trains) {
      const head = railAt(t.ri, t.s, H1); if (Math.hypot(head[0] - cx, head[2] - cz) > 2500) continue;
      const consist = t.l.kind === 'goods' ? (y < 1960 ? ['loco', 'tender', ...Array(12).fill('wagon')] : ['unit', ...Array(16).fill('wagon')]) : y < 1955 ? ['loco', 'tender', 'coach', 'coach', 'coach', 'coach'] : y < 1990 ? ['unit', 'unit', 'unit'] : ['unit', 'unit', 'unit', 'unit'];
      const colOf = k => (k === 'loco' || k === 'tender' ? [0.06, 0.07, 0.06] : k === 'coach' ? [0.35, 0.12, 0.08] : k === 'wagon' ? [0.28, 0.2, 0.14] : t.l.kind === 'goods' ? [0.12, 0.28, 0.16] : y < 1990 ? [0.15, 0.32, 0.2] : [0.85, 0.86, 0.88]);
      let back = 0;
      for (const k of consist) { const L = bodies.kinds[k].M.L; const f = railAt(t.ri, t.s - t.dir * back, F), r = railAt(t.ri, t.s - t.dir * (back + L), R); if (t.dir < 0) { bodies.put(k, f, r, colOf(k)); } else bodies.put(k, f, r, colOf(k)); back += L + 0.6; }
    }
    if (debugFerry) for (const f of ferries) if (active(f.l, y)) bodies.put('barge', [f.x + Math.cos(f.yaw) * 12, 0.5, f.z + Math.sin(f.yaw) * 12], [f.x - Math.cos(f.yaw) * 12, 0.5, f.z - Math.sin(f.yaw) * 12], [0.9, 0.9, 0.9]);
  }
  const debugFerry = typeof location !== 'undefined' && /[?&]transdebug/.test(location.search);
  const M4 = new THREE.Matrix4(), C3 = new THREE.Color();
  function drawWaiting(camera, y) {
    const cx = camera.position.x, cz = camera.position.z; let n = 0;
    for (const l of lines) {
      if (!l.fwd || !active(l, y)) continue;
      for (let i = 0; i < l.stops.length; i++) {
        const st = l.stops[i]; if (Math.abs(st.x - cx) > 250 || Math.abs(st.z - cz) > 250) continue;
        const e = l.edges[Math.min(st.k, l.edges.length - 1)], a = net.attr[e], n0 = l.nodes[Math.min(st.k, l.nodes.length - 2)], n1 = l.nodes[Math.min(st.k, l.nodes.length - 2) + 1], L = net.length(e) || 1, u = [(net.x[n1] - net.x[n0]) / L, (net.z[n1] - net.z[n0]) / L];
        const k = Math.floor(l.waiting[i]);
        for (let p = 0; p < k && n < 400; p++) {
          const dir = p % 2 ? -1 : 1, o = dir * (halfC(a) + 1.6 + (p % 3) * 0.5), along = 12 * dir + ((p * 0.73) % 2.5) - 1.2, x = st.x + u[0] * along - u[1] * o, z = st.z + u[1] * along + u[0] * o;
          M4.makeTranslation(x, ground(x, z) + 0.15, z); waitMesh.setMatrixAt(n, M4);
          const h = (i * 7 + p * 13) % 6; C3.setRGB(...[[0.2, 0.22, 0.3], [0.4, 0.15, 0.12], [0.3, 0.3, 0.28], [0.12, 0.12, 0.14], [0.45, 0.4, 0.3], [0.15, 0.3, 0.25]][h]); waitMesh.setColorAt(n, C3); n++;
        }
      }
    }
    waitMesh.count = n; waitMesh.instanceMatrix.clearUpdateRanges(); waitMesh.instanceMatrix.addUpdateRange(0, Math.max(1, n) * 16); waitMesh.instanceMatrix.needsUpdate = true;
    waitMesh.instanceColor.clearUpdateRanges(); waitMesh.instanceColor.addUpdateRange(0, Math.max(1, n) * 3); waitMesh.instanceColor.needsUpdate = true;
  }
  return {
    group, update, draw, trains, railAt,
    lines: y => lines.filter(l => active(l, y)).map(l => ({ id: l.id, kind: l.kind, name: l.name, from: l.from, to: l.to, path: l.path, edges: l.edges, stops: l.stops, headway: l.headway, colour: l.colour, piers: l.piers, timetable: l.timetable, crossing: l.crossing, dwell: l.dwell, demand: l.demand, drawn: !!l.drawn })),
    ferries: () => ferries.filter(f => active(f.l, Math.round(U.year.value))).map(f => ({ id: f.id, line: f.line, x: f.x, z: f.z, yaw: f.yaw, v: f.v, state: f.state, pier: f.pier, aboard: f.aboard })),
    // a line a person drew (the tool): its vehicles run from now, its rails, wires and stops built
    addLine(l) { lines.push(l); prepLine(l); const m = buildStatics([l]); if (m) { m.name = 'city-transit-drawn'; group.add(m); l.mesh = m; } return l; },
    removeDrawn() { for (const l of lines.filter(q => q.drawn)) { for (const id of l.ids ?? []) api.cancel(id); if (l.mesh) { group.remove(l.mesh); l.mesh.geometry.dispose(); } lines.splice(lines.indexOf(l), 1); } },
    linesAll: lines,
  };
}
