// The street's furniture and what stands on the water, all instanced and only near the camera (a spatial grid of every
// item; the instances within each kind's reach and standing in the year are picked again when the camera has moved or the
// year has changed):
//   - trees: the world's grown broadleaf variants within 280 m (bark and leaf cards), with an iron grate round the boulevard
//     trees from the 1880s; beyond that a simple crown, chunked so the camera culls it, hidden near (no double trees);
//   - lamps by period: cast-iron gas columns with lanterns (1840-1915), electric swan-necks (1915-1965), slim modern
//     columns after; heritage lanterns in the old town after 1965;
//   - benches on boulevards, in parks and round the square, bins by them after 1950, signposts at main junctions after
//     1930, mooring bollards on the quays;
//   - the market's stalls in the square (awnings, trestles, produce), the village well and the square's fountain;
//   - barges and rowing boats on the river by the bridges (the ships in the harbour are ships/).
import * as THREE from 'three/webgpu';
import { bankOffset } from '../world/channels.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, instancedBufferAttribute, positionGeometry, normalGeometry, vec3, vec4, float, step, mix, hash, smoothstep, sin, cos, uniformArray, int, floor, length, cameraPosition, time, select, instanceIndex, mx_noise_float, positionWorld, max } from 'three/tsl';
import { pointInPolygon, distToPolyline, inset, minAreaRect, centroid, signedArea } from 'daedala/city';
import { loadTrees, treeMaterials } from '../render/trees.js';
import { KIND } from './plan.js';
import { CH, BOX } from './consts.js';

const rnd = s => { const v = Math.sin(s * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };
// a model from parts: each part a geometry and a palette index (attribute 'part'); merged, normals kept
function model(parts) {
  const gs = parts.map(([g, k]) => { const h = g.index ? g.toNonIndexed() : g.clone(); h.deleteAttribute('uv'); if (!h.attributes.normal) h.computeVertexNormals(); const n = h.attributes.position.count; h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n).fill(k), 1)); return h; });
  return mergeGeometries(gs);
}
const box = (sx, sy, sz, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y + sy / 2, z);
const cyl = (r0, r1, h, x = 0, y = 0, z = 0, n = 8) => new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z);
// a boat's hull: stations along x (bow at +L/2), a pointed bow and a rounded stern, deck at D above the waterline's keel
function hull(L, B, D, { sheer = 0.15, draft = 0.45 } = {}) {
  const st = 12, ring = 7, P = [], I = [];
  for (let i = 0; i <= st; i++) {
    const t = i / st, x = -L / 2 + t * L, w = B / 2 * Math.pow(Math.sin(Math.min(1, t * 1.15 + 0.08) * Math.PI), 0.55) * (t > 0.85 ? (1 - t) / 0.15 * 0.85 + 0.15 : 1);
    const top = D + sheer * D * (Math.abs(t - 0.5) * 2) ** 2, kd = -draft * D;
    for (let k = 0; k < ring; k++) { const a = k / (ring - 1) * Math.PI, y = kd + (top - kd) * (1 - Math.sin(a)), z = Math.cos(a) * w * (0.35 + 0.65 * (1 - Math.sin(a) * 0.6)); P.push(x, k === 0 || k === ring - 1 ? top : y, z * (k === 0 || k === ring - 1 ? 1 : 1)); }
  }
  for (let i = 0; i < st; i++) for (let k = 0; k + 1 < ring; k++) { const a = i * ring + k, b = a + ring; I.push(a, b, a + 1, a + 1, b, b + 1); }
  // the deck
  for (let i = 0; i < st; i++) { const a = i * ring, b = a + ring; I.push(a, a + ring - 1, b, b, a + ring - 1, b + ring - 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
  return g;
}

// the models, each with its palette: [part colours], and which parts glow at night
const MODELS = {
  gas: { parts: () => [[cyl(0.2, 0.16, 0.55), 0], [cyl(0.075, 0.06, 2.9, 0, 0.55), 0], [box(0.55, 0.035, 0.035, 0, 3.15), 0], [cyl(0.17, 0.24, 0.5, 0, 3.35, 0, 4), 1], [new THREE.ConeGeometry(0.28, 0.28, 4).translate(0, 3.99, 0), 0]], pal: [[0.05, 0.07, 0.06], [1, 0.9, 0.7]], glow: 1 },
  electric: { parts: () => [[cyl(0.13, 0.08, 6.6), 0], [box(0.08, 0.08, 1.25, 0, 6.55, 0.6), 0], [new THREE.SphereGeometry(0.26, 8, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, 6.5, 1.2), 1], [cyl(0.27, 0.1, 0.18, 0, 6.5, 1.2), 0]], pal: [[0.3, 0.31, 0.3], [1, 0.95, 0.85]], glow: 1 },
  modern: { parts: () => [[cyl(0.09, 0.06, 8), 0], [box(0.7, 0.1, 0.28, 0, 7.92, 0.3), 0], [box(0.6, 0.02, 0.22, 0, 7.9, 0.3), 1]], pal: [[0.42, 0.44, 0.45], [1, 1, 0.96]], glow: 1 },
  heritage: { parts: () => [[cyl(0.22, 0.17, 0.6), 0], [cyl(0.085, 0.065, 3.2, 0, 0.6), 0], [cyl(0.19, 0.27, 0.55, 0, 3.8, 0, 6), 1], [new THREE.ConeGeometry(0.31, 0.32, 6).translate(0, 4.5, 0), 0]], pal: [[0.04, 0.05, 0.05], [1, 0.92, 0.8]], glow: 1 },
  bench: { parts: () => [[box(1.8, 0.05, 0.42, 0, 0.42), 0], [box(1.8, 0.4, 0.04, 0, 0.5, -0.22), 0], [box(0.06, 0.45, 0.48, -0.8, 0), 1], [box(0.06, 0.45, 0.48, 0.8, 0), 1]], pal: [[0.36, 0.24, 0.14], [0.06, 0.06, 0.06]] },
  bin: { parts: () => [[cyl(0.24, 0.26, 0.85, 0, 0, 0, 10), 0], [cyl(0.27, 0.27, 0.06, 0, 0.85, 0, 10), 1]], pal: [[0.12, 0.2, 0.14], [0.08, 0.08, 0.08]] },
  sign: { parts: () => [[cyl(0.035, 0.035, 2.6), 0], [cyl(0.32, 0.32, 0.03, 0, 2.55, 0, 16).rotateX(Math.PI / 2).translate(0, 2.55, 0), 1]], pal: [[0.5, 0.52, 0.52], [0.85, 0.85, 0.82]] },
  bollard: { parts: () => [[cyl(0.2, 0.15, 0.55, 0, 0, 0, 10), 0], [cyl(0.26, 0.26, 0.12, 0, 0.55, 0, 10), 0]], pal: [[0.06, 0.06, 0.07]] },
  grate: { parts: () => [[box(1.3, 0.04, 1.3), 0]], pal: [[0.05, 0.05, 0.05]] },
  stall: { parts: () => [[box(2.6, 0.06, 1.3, 0, 0.82), 0], ...[[-1.2, -0.6], [1.2, -0.6], [-1.2, 0.6], [1.2, 0.6]].map(([x, z]) => [box(0.06, 2.2, 0.06, x, 0, z), 0]), [new THREE.BoxGeometry(2.9, 0.03, 1.0).rotateX(-0.38).translate(0, 2.25, -0.42), 1], [new THREE.BoxGeometry(2.9, 0.03, 1.0).rotateX(0.38).translate(0, 2.25, 0.42), 1], [new THREE.BoxGeometry(2.9, 0.35, 0.02).translate(0, 1.92, 0.9), 1], [box(0.5, 0.25, 0.4, -0.8, 0.88), 2], [box(0.6, 0.2, 0.45, 0.1, 0.88), 3], [box(0.45, 0.3, 0.4, 0.85, 0.88), 2]], pal: [[0.36, 0.25, 0.15], [0.85, 0.85, 0.8], [0.6, 0.15, 0.1], [0.45, 0.55, 0.15]], stripes: 1 },
  well: { parts: () => [[cyl(0.95, 0.95, 0.8, 0, 0, 0, 12), 0], [box(0.12, 2.0, 0.12, -0.85), 1], [box(0.12, 2.0, 0.12, 0.85), 1], [box(2.2, 0.1, 1.4, 0, 2.0), 2]], pal: [[0.48, 0.46, 0.42], [0.3, 0.2, 0.12], [0.42, 0.3, 0.18]] },
  fountain: { parts: () => [[cyl(2.6, 2.6, 0.55, 0, 0, 0, 20), 0], [cyl(2.35, 2.35, 0.05, 0, 0.5, 0, 20), 1], [cyl(0.3, 0.22, 2.0, 0, 0.5, 0, 10), 0], [cyl(0.9, 0.7, 0.2, 0, 2.3, 0, 12), 0], [cyl(0.12, 0.08, 0.8, 0, 2.5, 0, 8), 0]], pal: [[0.62, 0.6, 0.55], [0.2, 0.32, 0.36]] },
  rowboat: { parts: () => [[hull(4.6, 1.5, 0.6), 0]], pal: [[0.35, 0.22, 0.12]], boat: 1 },
  cog: { parts: () => [[hull(14, 4.5, 2.2, { sheer: 0.4 }), 0], [cyl(0.18, 0.12, 13, 0, 2), 1], [box(0.15, 0.15, 7, 0, 11), 1], [cyl(0.25, 0.25, 6.6, 0, 11, 0, 6).rotateX(Math.PI / 2).translate(0, 11, 0), 2]], pal: [[0.3, 0.2, 0.12], [0.28, 0.2, 0.12], [0.8, 0.76, 0.66]], boat: 1 },
  ship: { parts: () => [[hull(32, 8, 3.6, { sheer: 0.25 }), 0], ...[-9, 0, 8].flatMap((x, k) => [[cyl(0.3, 0.18, 22 - k * 2, x, 3), 1], [box(0.2, 0.2, 12 - k, x, 12), 1], [box(0.2, 0.2, 9 - k, x, 18 - k * 2), 1]]), [box(9, 0.3, 0.3, 19.5, 4.5).rotateZ(0.25), 1]], pal: [[0.12, 0.1, 0.08], [0.3, 0.22, 0.14]], boat: 1 },
  steamer: { parts: () => [[hull(46, 8.5, 4.2, { sheer: 0.1 }), 0], [box(16, 2.6, 6.2, -2, 4.2), 2], [box(6, 2.2, 5, -1, 6.8), 2], [cyl(1.0, 0.95, 7, 3, 6.8, 0, 12), 3], [cyl(0.2, 0.12, 15, 14, 4.2), 1], [cyl(0.2, 0.12, 13, -15, 4.2), 1]], pal: [[0.08, 0.08, 0.09], [0.25, 0.2, 0.14], [0.85, 0.83, 0.78], [0.55, 0.14, 0.08]], boat: 1 },
  cargo: { parts: () => [[hull(96, 16, 8, { sheer: 0.06, draft: 0.5 }), 0], [box(10, 9, 14, -38, 8), 2], [box(6, 4, 10, -38, 17), 2], ...Array.from({ length: 6 }, (_, k) => [box(9, 2.6 * (1 + (k % 3)), 13, -26 + k * 11, 8), 3 + (k % 2)]), [cyl(0.3, 0.2, 10, 40, 8), 1]], pal: [[0.12, 0.16, 0.24], [0.6, 0.6, 0.6], [0.9, 0.9, 0.88], [0.62, 0.2, 0.12], [0.2, 0.42, 0.55]], boat: 1 },
  tug: { parts: () => [[hull(22, 7, 3, { sheer: 0.25 }), 0], [box(7, 2.8, 4.5, 1, 3), 2], [box(4, 1.8, 3.6, 1.5, 5.8), 2], [cyl(0.7, 0.6, 3.5, -2.5, 3), 3]], pal: [[0.08, 0.08, 0.09], [0.5, 0.5, 0.5], [0.85, 0.83, 0.78], [0.7, 0.15, 0.08]], boat: 1 },
  yacht: { parts: () => [[hull(11, 3.4, 1.3, { sheer: 0.12 }), 0], [box(3.4, 0.8, 2.2, -0.8, 1.3), 0], [cyl(0.08, 0.06, 15, 0.8, 1.3), 1]], pal: [[0.92, 0.92, 0.9], [0.75, 0.76, 0.78]], boat: 1 },
  barge: { parts: () => [[hull(30, 5.5, 2, { sheer: 0.04 }), 0], [box(4, 2.2, 4.6, -11, 2), 2], [box(18, 0.8, 5, 2, 2), 1]], pal: [[0.12, 0.1, 0.08], [0.25, 0.22, 0.18], [0.7, 0.62, 0.48]], boat: 1 },
};
const REACH = { gas: 320, electric: 360, modern: 360, heritage: 320, bench: 220, bin: 160, sign: 260, bollard: 220, grate: 220, stall: 400, well: 500, fountain: 600, rowboat: 900, cog: 1600, ship: 2400, steamer: 2400, cargo: 3200, tug: 1800, yacht: 1400, barge: 1800 };

export function createDress(plan, { look, ground, world, inOld, lite }) {
  const U = look.U, group = new THREE.Group(); group.name = 'city-dress';
  // ---------------------------------------------------------------- what stands where: items { kind, x, y, z, yaw, born, until, s, v }
  const items = [], add = (kind, x, z, yaw, born, until = 1e9, extra = {}) => { items.push({ kind, x, z, y: extra.y ?? ground(x, z), yaw, born, until, s: extra.s ?? 1, v: extra.v ?? rnd(items.length * 1.7) }); };
  const net = plan.net;
  for (const L of plan.lamps) {
    const [x, z, born, dx, dz, until] = L, yaw = Math.atan2(dx, dz), old = inOld(x, z);
    // the same post through the periods: gas, then electric, then modern (heritage lanterns stay in the old town)
    const a = Math.max(born, 1840), u = until ?? 1e9;
    if (a < 1915) add('gas', x, z, yaw, a, Math.min(u, old ? 1e9 : 1915));
    if (!old && u > 1915) { add('electric', x, z, yaw, Math.max(a, 1915), Math.min(u, 1965)); add('modern', x, z, yaw, Math.max(a, 1965), u); }
    if (old && u > 1965 && a < 1915) { /* the old gas column carries on as a heritage lantern */ }
    else if (old && u > 1915) add('heritage', x, z, yaw, Math.max(a, 1915), u);
  }
  // benches and bins on boulevards and grid main streets, signposts at main junctions
  for (const e of net.edges()) {
    const a = net.attr[e]; if (a.bridge || a.kind !== KIND.main || !(a.grid || a.boulevard)) continue;
    const ax = net.x[net.a[e]], az = net.z[net.a[e]], bx = net.x[net.b[e]], bz = net.z[net.b[e]], L = net.length(e); if (L < 30) continue;
    const t = [(bx - ax) / L, (bz - az) / L], n = [-t[1], t[0]];
    for (let s = 20 + rnd(e) * 20; s < L - 15; s += 75) {
      const side = rnd(e * 3 + s) < 0.5 ? 1 : -1, off = a.width / 2 - 2.0, x = ax + t[0] * s + n[0] * off * side, z = az + t[1] * s + n[1] * off * side, yaw = Math.atan2(-n[0] * side, -n[1] * side);
      add('bench', x, z, yaw, Math.max(1870, a.year + 10), a.until ?? 1e9);
      add('bin', x + t[0] * 1.5, z + t[1] * 1.5, yaw, Math.max(1950, a.year), a.until ?? 1e9);
    }
  }
  for (const nd of net.nodes()) {
    if (net.degree(nd) < 3) continue;
    const es = net.adj[nd]; if (!es.some(f => net.attr[f].kind === KIND.main)) continue;
    const f = es[0], a = net.attr[f], o = net.other(f, nd), L = net.length(f) || 1, d = [(net.x[o] - net.x[nd]) / L, (net.z[o] - net.z[nd]) / L], n = [-d[1], d[0]];
    const x = net.x[nd] + d[0] * (a.width * 0.9) + n[0] * (a.width / 2 - 0.6), z = net.z[nd] + d[1] * (a.width * 0.9) + n[1] * (a.width / 2 - 0.6);
    add('sign', x, z, Math.atan2(d[0], d[1]), Math.max(1930, a.year), a.until ?? 1e9);
  }
  // parks: benches along their edges
  for (const p of plan.parks) { const P = p.poly; for (let k = 0; k < P.length; k++) { const A = P[k], B = P[(k + 1) % P.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]); for (let s = 15; s < L - 10; s += 40) { const t = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = signedArea(P) > 0 ? [-t[1], t[0]] : [t[1], -t[0]]; add('bench', A[0] + t[0] * s + n[0] * 3, A[1] + t[1] * s + n[1] * 3, Math.atan2(n[0], n[1]), Math.max(1870, p.year)); } } }
  // mooring bollards on the quays (on the water's side)
  for (const q of plan.quays) {
    for (let i = 1; i < q.line.length; i += 2) {
      const a = q.line[i - 1], b = q.line[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
      const side = world.sample('coastDist', a[0] + n[0] * 25, a[1] + n[1] * 25) < world.sample('coastDist', a[0] - n[0] * 25, a[1] - n[1] * 25) ? 1 : -1;
      // (on the quay's top, a metre in from its edge: the deck lies on the land's side of the line)
      add('bollard', b[0] - n[0] * 1.2 * side, b[1] - n[1] * 1.2 * side, 0, q.year, 1e9, { y: q.top });
    }
  }
  // the market's stalls round the hall in the square; the village well, the square's fountain
  const sq = plan.squares[0];
  if (sq) {
    const hall = lite.marketFootprint, box = minAreaRect(sq.poly), inner = inset(sq.poly, 3.5)[0] ?? sq.poly;
    for (let s = -box.hl + 3; s < box.hl - 3; s += 3.6) for (let d = -box.hw + 3; d < box.hw - 3; d += 5.2) {
      const x = box.cx + box.ux * s - box.uz * d, z = box.cz + box.uz * s + box.ux * d;
      if (!pointInPolygon(x, z, inner)) continue;
      if (hall && (pointInPolygon(x, z, hall) || distToPolyline(x, z, hall, true).d < 4)) continue;
      if (rnd(x * 0.3 + z) < 0.25) continue;
      add('stall', x, z, Math.atan2(box.ux, box.uz), 1150 + Math.round(rnd(x + z) * 300), 1e9);
    }
    if (!hall || !pointInPolygon(...centroid(sq.poly), hall)) { const c = centroid(sq.poly); add('fountain', c[0], c[1], 0, 1680); }
  }
  const W = plan.village?.well; if (W) { add('well', W.x, W.z, 0.4, 1060, 1720); if (!sq) add('fountain', W.x, W.z, 0, 1720); }
  // boats: moored along the quays (by period), at anchor in the harbour, barges on the river by the bridges
  const BOATS = [[1100, 1700, ['rowboat', 'cog']], [1700, 1880, ['rowboat', 'ship', 'ship']], [1860, 1960, ['steamer', 'tug', 'ship']], [1955, 1e9, ['cargo', 'tug', 'yacht']]];
  const water = (x, z) => world.waterAt(x, z), deep = (x, z, d) => { const w = water(x, z); return w.kind && w.depth > d; };
  // (the ships at the quays and at anchor are the harbour's own now: ships/)
  for (const b of plan.bridgeSites) for (const s of [-1, 1]) {
    const m = [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2], d = [b.b[0] - b.a[0], b.b[1] - b.a[1]], dl = Math.hypot(...d) || 1, along = [-d[1] / dl, d[0] / dl];
    const x = m[0] + along[0] * 60 * s, z = m[1] + along[1] * 60 * s, w = water(x, z); if (!w.kind || w.kind === 'sea') continue;
    add(rnd(x) < 0.5 ? 'barge' : 'rowboat', x, z, Math.atan2(along[1], along[0]) * -1, 1300, 1e9, { y: w.level });
  }

  // ---------------------------------------------------------------- the instanced meshes, one per kind
  const meshes = {};
  for (const [kind, M] of Object.entries(MODELS)) {
    const list = items.filter(it => it.kind === kind); if (!list.length) continue;
    const cap = Math.min(list.length, 6000), geo = model(M.parts());
    const A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    // (not DynamicDrawUsage: three's WebGPU renderer sends such a buffer whole on every render call, shadow passes too)
    const ia = instancedBufferAttribute(A), ib = instancedBufferAttribute(B), part = attribute('part', 'float'), g = positionGeometry, nG = normalGeometry;
    const c = cos(ia.w), s = sin(ia.w), sc = ib.x;
    // boats ride the swell a little
    const bob = M.boat ? sin(time.mul(0.9).add(ib.z.mul(40))).mul(0.12) : float(0), roll = M.boat ? sin(time.mul(0.7).add(ib.z.mul(17))).mul(0.025) : float(0);
    const gy = g.y.add(g.z.mul(roll));
    const m = new THREE.MeshStandardNodeMaterial({ roughness: M.boat ? 0.6 : 0.55, metalness: kind === 'modern' || kind === 'sign' ? 0.4 : 0.1 });
    m.positionNode = ia.xyz.add(vec3(g.x.mul(c).add(g.z.mul(s)), gy.add(bob), g.z.mul(c).sub(g.x.mul(s))).mul(sc));
    const pal = uniformArray(M.pal.map(p => new THREE.Vector3(...p)), 'vec3');
    let col = pal.element(int(part.min(M.pal.length - 1)));
    // stalls' and awnings' stripes, a tint per instance
    if (M.stripes) col = select(part.equal(1), mix(mix(vec3(0.62, 0.12, 0.1), vec3(0.15, 0.3, 0.55), step(0.5, ib.y)), vec3(0.88, 0.86, 0.8), step(0.5, sin(g.x.mul(10)).mul(0.5).add(0.5))), col);
    col = col.mul(ib.y.mul(0.18).add(0.91));
    m.colorNode = col;
    if (M.glow) m.emissiveNode = select(part.equal(1), mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.9, 0.75), smoothstep(1910, 1970, U.year)).mul(U.night).mul(5), vec3(0));
    if (M.boat) m.emissiveNode = vec3(1.0, 0.8, 0.5).mul(U.night).mul(step(0.97, hash(floor(positionWorld.x.mul(0.8)).add(floor(positionWorld.y.mul(1.2)).mul(7.1)))).mul(step(2.5, g.y)).mul(2.0));
    const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = ['stall', 'fountain', 'well', 'cargo', 'ship', 'steamer'].includes(kind); mesh.receiveShadow = true; mesh.name = 'city-dress-' + kind;
    group.add(mesh);
    meshes[kind] = { mesh, A, B, list, cap, reach: REACH[kind] ?? 300 };
  }

  // ---------------------------------------------------------------- trees: grown near, simple crowns far (chunked, hidden near)
  let farTrees = null;
  // (none drawn standing in water: a park laid across a river, its trees scattered over the whole of it, keeps them on its banks)
  const inWater = (x, z) => (world.channels && bankOffset(world.channels, world.pack.grid, x, z) < 1) || !!world.waterAt(x, z).kind;
  const NEAR_T = 220, treeList = plan.trees.map(([x, z, born, kind], i) => ({ x, z, y: ground(x, z), born, kind, h: Math.abs(rnd(i * 1.3)), turn: rnd(i * 2.9) * Math.PI * 2 })).filter(t => !inWater(t.x, t.z));
  {
    const C = plan.site.centre, cs = 2 * BOX / CH, bins = Array.from({ length: CH * CH }, () => []);
    treeList.forEach(t => { const i = Math.max(0, Math.min(CH - 1, Math.floor((t.x - C[0] + BOX) / cs))), k = Math.max(0, Math.min(CH - 1, Math.floor((t.z - C[1] + BOX) / cs))); bins[k * CH + i].push(t); });
    const geo = model([[new THREE.CylinderGeometry(0.18, 0.28, 4, 4, 1, true).translate(0, 2, 0), 0], [new THREE.IcosahedronGeometry(3.2, 0).scale(1, 1.15, 1).translate(0, 6.2, 0), 1]]);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const far = new THREE.Group(); far.name = 'city-trees'; group.add(far); farTrees = far;
    for (const bin of bins) {
      if (!bin.length) continue;
      const A = new Float32Array(bin.length * 4), B = new Float32Array(bin.length * 4); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      bin.forEach((t, i) => { A.set([t.x, t.y, t.z, (t.kind === 2 ? 1.1 : 0.85) * (0.8 + t.h * 0.45)], i * 4); B.set([t.born, t.kind, t.h, 0], i * 4); x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); z0 = Math.min(z0, t.z); z1 = Math.max(z1, t.z); y0 = Math.min(y0, t.y); y1 = Math.max(y1, t.y); });
      const g = geo.clone(); g.setAttribute('ta', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('tb', new THREE.InstancedBufferAttribute(B, 4));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2 + 5, (z0 + z1) / 2), Math.hypot(x1 - x0, z1 - z0, y1 - y0) / 2 + 15);
      const mesh = new THREE.Mesh(g, m); mesh.count = bin.length; mesh.frustumCulled = true; mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'city-trees-far'; far.add(mesh);
    }
    const ta = attribute('ta', 'vec4'), tb = attribute('tb', 'vec4'), grow = tb.x.sub(U.year).negate().div(25).clamp(0, 1), alive = step(tb.x, U.year);
    const dCam = length(ta.xz.sub(cameraPosition.xz)), farOnly = step(NEAR_T, dCam).mul(step(dCam, 3500));
    const part = attribute('part', 'float');
    const p = positionGeometry.add(normalGeometry.mul(mx_noise_float(positionGeometry.mul(0.6).add(tb.z.mul(40))).mul(0.6)).mul(part));
    m.positionNode = ta.xyz.add(p.mul(ta.w.mul(grow.mul(0.7).add(0.3)))).mul(alive).mul(farOnly);
    m.colorNode = mix(vec3(0.24, 0.17, 0.11), mix(vec3(0.12, 0.2, 0.06), vec3(0.2, 0.27, 0.08), tb.z), part).mul(mx_noise_float(positionGeometry.mul(1.3)).mul(0.2).add(0.9));
  }
  let grown = null;
  loadTrees().then(t => {
    if (!t) return;
    const tm = treeMaterials(U), names = Object.keys(t).filter(k => t[k].kind === 'broad'); if (!names.length) return;
    // two levels: every leaf card within 90 m, the world's sparser, larger cards beyond (to 280 m); bark for both
    grown = names.map(name => {
      const v = t[name];
      return { name, v, lod: [[v.cards, 500], [v.cardsMid, 1500]].map(([geo, cap], l) => {
        const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3), cards = geo.clone(); cards.setAttribute('tint', tint);
        const mc = new THREE.InstancedMesh(cards, tm.leaves, cap), mw = new THREE.InstancedMesh(v.wood, tm.bark, cap);
        for (const mm of [mc, mw]) { mm.count = 0; mm.frustumCulled = false; mm.castShadow = l === 0; mm.receiveShadow = true; mm.name = 'city-trees-near'; group.add(mm); }
        return { mc, mw, tint, cap };
      }) };
    });
    last.set(1e9, 0, 0);
  }).catch(e => console.warn('city trees', e));

  // ---------------------------------------------------------------- picking what is near
  const last = new THREE.Vector3(1e9, 0, 0); let lastYear = -1;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Pv = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  function pick(camera) {
    const cx = camera.position.x, cz = camera.position.z, yr = U.year.value, above = camera.position.y - ground(cx, cz);
    for (const k of Object.keys(meshes)) {
      const G = meshes[k], R = G.reach * (above > 600 ? 0.6 : 1); let n = 0;
      const A = G.A.array, B = G.B.array;
      for (const it of G.list) {
        if (it.born > yr || it.until <= yr) continue;
        const d = Math.hypot(it.x - cx, it.z - cz); if (d > R) continue;
        if (n >= G.cap) break;
        A[n * 4] = it.x; A[n * 4 + 1] = it.y; A[n * 4 + 2] = it.z; A[n * 4 + 3] = it.yaw; B[n * 4] = it.s; B[n * 4 + 1] = it.v; B[n * 4 + 2] = rnd(it.x + it.z); n++;
      }
      G.mesh.count = n; G.mesh.visible = n > 0; sendInstances(n, G.A, G.B);
    }
    // grown trees within NEAR_T, standing; their grates (boulevard trees after the 1880s) with them
    if (grown) {
      const cnt = grown.map(() => [0, 0]);
      for (const t of treeList) {
        const dd = Math.hypot(t.x - cx, t.z - cz); if (t.born > yr || dd > NEAR_T) continue;
        const gi = Math.floor(t.h * 977) % grown.length, l = dd < 60 ? 0 : 1, G = { v: grown[gi].v, ...grown[gi].lod[l] }, k = cnt[gi][l]; if (k >= G.cap) continue; cnt[gi][l]++;
        const age = Math.min(1, (yr - t.born) / 25), sc = (t.kind === 2 ? 1.0 : 0.72) * (0.75 + t.h * 0.4) * (0.35 + 0.65 * age) * 13 / G.v.height;
        Q.setFromAxisAngle(UP, t.turn); S.setScalar(sc); Pv.set(t.x, t.y - 0.2, t.z); M4.compose(Pv, Q, S);
        G.mc.setMatrixAt(k, M4); G.mw.setMatrixAt(k, M4);
        col.setRGB(0.85 + t.h * 0.2, 0.95 + t.h * 0.1, 0.8 + t.h * 0.15); G.tint.setXYZ(k, col.r, col.g, col.b);
      }
      grown.forEach((G, i) => G.lod.forEach((L, l) => { L.mc.count = L.mw.count = cnt[i][l]; L.mc.instanceMatrix.needsUpdate = L.mw.instanceMatrix.needsUpdate = true; L.tint.needsUpdate = true; }));
    }
    if (meshes.grate) { const G = meshes.grate; let n = 0; for (const t of treeList) { if (t.kind !== 1 || t.born > yr || Math.max(t.born, 1880) > yr || Math.hypot(t.x - cx, t.z - cz) > G.reach || n >= G.cap) continue; G.A.array.set([t.x, t.y + 0.12, t.z, t.turn], n * 4); G.B.array.set([1, 0.5, 0, 0], n * 4); n++; } G.mesh.count = n; G.mesh.visible = n > 0; G.A.needsUpdate = G.B.needsUpdate = true; }
  }
  // the grates are items of their own (one per boulevard tree), so they need a mesh even when no other item made one
  if (!meshes.grate) {
    const boul = treeList.filter(t => t.kind === 1).length;
    if (boul) { const M = MODELS.grate, cap = Math.min(boul, 4000), geo = model(M.parts()), A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); const ia = instancedBufferAttribute(A), m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.6 }); const g = positionGeometry, c = cos(ia.w), s = sin(ia.w); m.positionNode = ia.xyz.add(vec3(g.x.mul(c).add(g.z.mul(s)), g.y, g.z.mul(c).sub(g.x.mul(s)))); const r = max(positionGeometry.x.abs(), positionGeometry.z.abs()); m.colorNode = mix(vec3(0.05), vec3(0.12, 0.09, 0.06), step(r, 0.25)).mul(step(0.5, sin(positionGeometry.x.mul(60)).mul(0.5).add(0.5)).mul(0.5).add(0.5)); const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.name = 'city-dress-grate'; group.add(mesh); meshes.grate = { mesh, A, B, list: [], cap, reach: REACH.grate }; }
  }
  return {
    group, items,
    update(camera) {
      const yr = U.year.value;
      // from high up the far crowns are too small to matter (the terrain's own colour carries the green)
      farTrees.visible = camera.position.y - ground(camera.position.x, camera.position.z) < 2500;
      if (camera.position.distanceTo(last) > 15 || Math.abs(yr - lastYear) >= 1) { last.copy(camera.position); lastYear = yr; pick(camera); }
    },
    stats() { const o = {}; for (const [k, G] of Object.entries(meshes)) o[k] = G.mesh.count; if (grown) o.grown = grown.map(G => G.lod.map(L => L.mc.count)); return o; },
  };
}

// instance buffers sent to the GPU once when they change, only the instances in use
function sendInstances(n, ...attrs) { for (const a of attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n) * a.itemSize); a.needsUpdate = true; } }
