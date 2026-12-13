// What the economy shows on the page (group 'city-econ'), from plan.economy (economy/plan.js):
//   - smoke and steam from every working stack, kiln, cupola and charcoal clamp (Daedala's nodes/plumes: one draw, all on
//     the GPU), by the year and the shift (works with a night shift smoke round the clock);
//   - water wheels turning beside the mills and the sheaves on the headframes winding;
//   - the yards: log piles, stone blocks and the quarry's derrick swinging, mine carts running on their tracks and the
//     conveyors' belts, coal heaps, brick stacks, the docks' cranes slewing, containers and their gantry cranes, trailers at
//     the logistics sheds, cars on the retail parks, fishing boats on their grounds, a hull on the slip;
//   - log rafts floated down the river to the town in the log drives' years;
//   - the flooded quarries' and clay pits' lakes;
//   - the shift change: workers streaming out of the big works' gates at six, two and ten.
// The yards are instanced and only near the camera (each kind within its reach, picked again when the camera has moved or
// the year has changed); the rafts are moved on the CPU (a few dozen); everything else moves in its shader.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, instancedBufferAttribute, positionGeometry, vec3, float, step, mix, smoothstep, sin, cos, uniformArray, int, select, time, fract, hash, max, abs, floor } from 'three/tsl';
const abs1 = x => abs(x), floor2 = v => floor(v);
import { createPlumes, PLUME_KINDS } from 'daedala/nodes/plumes';
import { minAreaRect, earClip, inset } from 'daedala/city';
import { pitWater } from './ground.js';

const rnd = s => { const v = Math.sin(s * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };
const box = (sx, sy, sz, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y + sy / 2, z);
const cyl = (r0, r1, h, x = 0, y = 0, z = 0, n = 8) => new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z);
const logX = (r, L, x, y, z) => new THREE.CylinderGeometry(r, r, L, 7).rotateZ(Math.PI / 2).translate(x, y + r, z);
function model(parts) {
  const gs = parts.map(([g, k]) => { const h = g.index ? g.toNonIndexed() : g.clone(); h.deleteAttribute('uv'); h.computeVertexNormals(); h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(h.attributes.position.count).fill(k), 1)); return h; });
  return mergeGeometries(gs);
}
// a wheel round local x: rim, spokes, paddles (water wheels) or a plain grooved rim (sheaves); radius 1
function wheel(paddles) {
  const parts = [], n = 16;
  for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, b = (k + 1) / n * Math.PI * 2, m = (a + b) / 2; parts.push([new THREE.BoxGeometry(0.18, 0.08, 2 * Math.sin(Math.PI / n) * 1.0).rotateX(-m).translate(0, Math.cos(m), Math.sin(m)), 0]); }
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI; parts.push([new THREE.BoxGeometry(0.06, 2, 0.05).rotateX(a), 0]); }
  if (paddles) for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; parts.push([new THREE.BoxGeometry(0.5, 0.22, 0.03).rotateX(-a).translate(0, Math.cos(a) * 0.95, Math.sin(a) * 0.95), 1]); }
  return model(parts);
}

// the yard models: parts with a palette; anim 0 still, 1 a jib slewing (part 1), 2 shuttling along x, 3 a belt (part 2
// stripes running), 4 bobbing on water
const MODELS = {
  logs: { parts: () => [...[0, 1, 2, 3].map(k => [logX(0.32, 7, 0, 0, (k - 1.5) * 0.66), 0]), ...[0, 1, 2].map(k => [logX(0.3, 7, 0.2, 0.55, (k - 1) * 0.66), 0]), [logX(0.28, 6.6, -0.1, 1.08, 0), 0]], pal: [[0.42, 0.3, 0.18]], reach: 700 },
  clamp: { parts: () => [[new THREE.SphereGeometry(4, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), 0], [cyl(0.4, 0.3, 0.6, 0, 2.1), 1]], pal: [[0.16, 0.14, 0.12], [0.3, 0.26, 0.2]], reach: 900 },
  derrick: { parts: () => [[cyl(0.22, 0.16, 13), 0], [box(0.3, 0.3, 11, 0, 9.5, 5), 1], [box(0.05, 5, 0.05, 0, 5, 10), 1], [box(1.4, 1.2, 1.2, 0, 4.0, 10), 1]], pal: [[0.36, 0.26, 0.16], [0.4, 0.3, 0.18]], anim: 1, reach: 1200 },
  blocks: { parts: () => [[box(1.6, 1.0, 1.1, 0, 0, 0), 0], [box(1.4, 0.9, 1.0, 1.9, 0, 0.3), 0], [box(1.5, 0.9, 1.1, 0.8, 1.0, 0.1), 0], [box(1.2, 0.8, 0.9, -1.6, 0, -0.6), 0]], pal: [[0.66, 0.62, 0.54]], reach: 600 },
  adit: { parts: () => [[box(0.35, 2.6, 0.35, -1.1), 0], [box(0.35, 2.6, 0.35, 1.1), 0], [box(2.9, 0.4, 0.45, 0, 2.6), 0], [box(2.0, 2.4, 0.1, 0, 0, -0.2), 1]], pal: [[0.34, 0.24, 0.14], [0.02, 0.02, 0.02]], reach: 500 },
  rails: { parts: () => [[box(1, 0.12, 0.08, 0, 0, -0.55), 0], [box(1, 0.12, 0.08, 0, 0, 0.55), 0], ...[-0.4, 0, 0.4].map(x => [box(0.16, 0.08, 1.6, x, -0.04), 1])], pal: [[0.3, 0.27, 0.25], [0.3, 0.22, 0.14]], reach: 700 },
  cart: { parts: () => [[box(1.7, 0.9, 1.1, 0, 0.35), 0], [box(1.6, 0.25, 1.0, 0, 1.25), 2], ...[[-0.55, -0.5], [0.55, -0.5], [-0.55, 0.5], [0.55, 0.5]].map(([x, z]) => [new THREE.CylinderGeometry(0.22, 0.22, 0.1, 10).rotateX(Math.PI / 2).translate(x, 0.24, z), 1])], pal: [[0.32, 0.2, 0.12], [0.08, 0.08, 0.08], [0.22, 0.2, 0.18]], anim: 2, reach: 600 },
  conveyor: { parts: () => [[box(1, 0.3, 1.6, 0, 0, 0), 0], [box(1, 0.06, 1.3, 0, 0.3, 0), 2], [box(1, 1.1, 0.1, 0, 0.3, 0.75), 0], [box(1, 1.1, 0.1, 0, 0.3, -0.75), 0]], pal: [[0.36, 0.34, 0.3], [0.1, 0.1, 0.1], [0.12, 0.12, 0.12]], anim: 3, reach: 900 },
  dockcrane: { parts: () => [...[[-3, -3], [3, -3], [-3, 3], [3, 3]].map(([x, z]) => [box(0.6, 12, 0.6, x, 0, z), 0]), [box(7, 1.2, 7, 0, 12), 0], [box(4, 4, 5, 0, 13.2, -0.5), 1], [box(1.2, 1.2, 24, 0, 16.5, 10), 1], [box(0.08, 9, 0.08, 0, 7.5, 21.5), 1]], pal: [[0.25, 0.27, 0.3], [0.55, 0.24, 0.12]], anim: 1, reach: 2000 },
  container: { parts: () => [[box(12, 2.6, 2.45), 0]], pal: [[0.6, 0.2, 0.12]], tint: 1, reach: 1800 },
  gantry: { parts: () => [...[[-10, -14], [10, -14], [-10, 14], [10, 14]].map(([x, z]) => [box(1.4, 38, 1.4, x, 0, z), 0]), [box(22, 2.5, 2, 0, 36, -14), 0], [box(22, 2.5, 2, 0, 36, 14), 0], [box(3, 3, 80, 0, 39, 20), 1], [box(4, 3, 5, 0, 35, 30), 1]], pal: [[0.15, 0.32, 0.55], [0.82, 0.8, 0.76]], reach: 3500 },
  trailer: { parts: () => [[box(13.5, 2.9, 2.5, 0, 1.1), 0], ...[-5.5, -4.3].map(x => [new THREE.CylinderGeometry(0.5, 0.5, 2.4, 10).rotateX(Math.PI / 2).translate(x, 0.5, 0), 1])], pal: [[0.85, 0.85, 0.82], [0.08, 0.08, 0.08]], tint: 1, reach: 900 },
  crates: { parts: () => [[box(1.2, 1.2, 1.2, 0, 0, 0), 0], [box(1.0, 1.0, 1.0, 1.4, 0, 0.3), 0], [cyl(0.4, 0.4, 1.0, -1.2, 0, 0.4, 10), 1], [cyl(0.4, 0.4, 1.0, -1.3, 0, -0.6, 10), 1], [box(1.1, 1.1, 1.1, 0.4, 1.2, 0), 0]], pal: [[0.5, 0.38, 0.22], [0.36, 0.22, 0.12]], reach: 400 },
  coalheap: { parts: () => [[new THREE.ConeGeometry(14, 7, 12).translate(0, 3.5, 0).scale(1.6, 1, 1), 0]], pal: [[0.06, 0.06, 0.06]], reach: 1500 },
  bricks: { parts: () => [[box(2.2, 1.4, 1.1, 0, 0, 0), 0], [box(2.2, 1.4, 1.1, 0, 0, 1.6), 0], [box(2.2, 1.4, 1.1, 2.8, 0, 0), 0], [box(2.2, 1.4, 1.1, 2.8, 0, 1.6), 0]], pal: [[0.6, 0.27, 0.17]], reach: 600 },
  car: { parts: () => [[box(4.4, 0.75, 1.8, 0, 0.3), 0], [box(2.3, 0.6, 1.6, -0.2, 1.05), 1], ...[[-1.4, -0.85], [1.4, -0.85], [-1.4, 0.85], [1.4, 0.85]].map(([x, z]) => [new THREE.CylinderGeometry(0.32, 0.32, 0.2, 10).rotateX(Math.PI / 2).translate(x, 0.32, z), 2])], pal: [[0.5, 0.5, 0.52], [0.15, 0.18, 0.22], [0.05, 0.05, 0.05]], tint: 1, reach: 700 },
  smack: { parts: () => [[box(10, 1.4, 3.2, 0, -0.6), 0], [cyl(0.12, 0.08, 9, 0.5, 0.8), 1], [new THREE.BoxGeometry(0.04, 6, 4).translate(1.8, 4.5, 0).rotateY(Math.PI / 2), 2]], pal: [[0.28, 0.2, 0.12], [0.3, 0.24, 0.16], [0.62, 0.42, 0.3]], anim: 4, reach: 2500 },
  trawler: { parts: () => [[box(22, 2.6, 6, 0, -1.2), 0], [box(5, 3, 4.6, -4, 1.4), 1], [cyl(0.15, 0.1, 10, 4, 1.4), 2], [box(0.2, 6, 0.2, 9, 1.4), 2]], pal: [[0.14, 0.22, 0.3], [0.85, 0.83, 0.78], [0.5, 0.5, 0.5]], anim: 4, reach: 3000 },
  vats: { parts: () => [...[0, 1, 2, 3, 4, 5].map(k => [box(2.4, 0.5, 2.4, (k % 3) * 3, 0, Math.floor(k / 3) * 3), 0]), ...[0, 1, 2, 3, 4, 5].map(k => [box(2.0, 0.06, 2.0, (k % 3) * 3, 0.45, Math.floor(k / 3) * 3), 1])], pal: [[0.36, 0.28, 0.2], [0.2, 0.14, 0.06]], reach: 400 },
  hull: { parts: () => [[box(34, 6, 8, 0, 0, 0).scale(1, 1, 1), 0], [box(4, 3, 7, -12, 6), 1], ...[-8, 0, 8].map(x => [cyl(0.25, 0.15, 14, x, 6), 2])], pal: [[0.35, 0.24, 0.14], [0.45, 0.34, 0.2], [0.32, 0.24, 0.16]], reach: 1800 },
  steelhull: { parts: () => [[box(70, 9, 12, 0, 0, 0), 0], [box(10, 6, 11, -26, 9), 1], ...[-12, 0, 12, 24].map(x => [box(0.4, 0.4, 13, x, 9.5), 2])], pal: [[0.4, 0.18, 0.12], [0.8, 0.78, 0.72], [0.3, 0.3, 0.3]], reach: 2500 },
  raft: { parts: () => [...Array.from({ length: 9 }, (_, k) => [logX(0.3, 11, 0, -0.3, (k - 4) * 0.6), 0]), [box(1.5, 1.2, 1.5, 2, 0.1, 0.5), 1]], pal: [[0.4, 0.29, 0.17], [0.3, 0.2, 0.12]], anim: 4, reach: 3500 },
};
const PALETTE_TINTS = [[0.62, 0.18, 0.12], [0.16, 0.36, 0.58], [0.82, 0.62, 0.12], [0.22, 0.48, 0.3], [0.85, 0.85, 0.82], [0.48, 0.48, 0.5], [0.62, 0.32, 0.12], [0.2, 0.22, 0.26]];

export function createEconomyLayer(plan, { look, ground, world }) {
  const E = plan.economy, U = look.U, group = new THREE.Group(); group.name = 'city-econ';
  if (!E) return { group, update() {}, stats: () => ({}) };
  const base = (x, z) => world.baseHeightAt(x, z), onPage = (x, y, z) => y - base(x, z) + ground(x, z);
  const siteById = new Map(E.sites.map(s => [s.id, s]));

  // ---------------------------------------------------------------- smoke and steam
  const emitters = [];
  for (const m of E.marks) if (m.kind === 'stack') emitters.push({ x: m.x, y: onPage(m.x, m.y, m.z) + 0.5, z: m.z, kind: PLUME_KINDS[m.smoke] ?? 0, born: m.born, died: m.died, shift: m.shift ?? 0, scale: m.smoke === 'kiln' ? 0.8 : m.y - base(m.x, m.z) > 30 ? 1.1 : 0.85 });
  for (const d of E.dress) {
    if (d.kind === 'clamp') emitters.push({ x: d.at[0], y: ground(d.at[0], d.at[1]) + 2.4, z: d.at[1], kind: PLUME_KINDS.wood, born: d.from, died: d.to, shift: 1, scale: 0.7 });
    if (d.kind === 'smoke') emitters.push({ x: d.at[0], y: ground(d.at[0], d.at[1]) + 10, z: d.at[1], kind: PLUME_KINDS[d.smoke] ?? 4, born: d.from, died: d.to, shift: 0, scale: 0.6 });
  }
  const plumes = createPlumes({ capacity: Math.max(1, emitters.length), puffs: 12 });
  emitters.forEach((e, k) => plumes.set(k, { ...e, seed: k * 1.618 + 0.3, rate: 1 }));
  plumes.count = emitters.length; plumes.commit();
  const wind = plan.site?.wind ?? [1, 0], ws = 3.5;
  plumes.U.wind.value.set(wind[0] * ws, 0.15, wind[1] * ws);
  group.add(plumes.mesh);

  // ---------------------------------------------------------------- wheels: water wheels turning, headframe sheaves winding
  const wheels = E.marks.filter(m => m.kind === 'wheel' || m.kind === 'sheave');
  if (wheels.length) {
    for (const [paddles, list] of [[1, wheels.filter(m => m.kind === 'wheel')], [0, wheels.filter(m => m.kind === 'sheave')]]) {
      if (!list.length) continue;
      const geo = wheel(paddles), A = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
      list.forEach((m, i) => { A.array.set([m.x, onPage(m.x, m.y, m.z), m.z, m.r], i * 4); B.array.set([Math.atan2(m.axis[1], m.axis[0]), m.born, m.died, rnd(i + paddles)], i * 4); });
      geo.setAttribute('wa', A); geo.setAttribute('wb', B);
      const wa = instancedBufferAttribute(A), wb = instancedBufferAttribute(B), g = positionGeometry;
      // turn round local x (paddles: steadily, with the stream; sheaves: winding one way, then the other)
      const ang = paddles ? time.mul(0.9).add(wb.w.mul(6)) : sin(time.mul(0.12).add(wb.w.mul(6))).mul(40);
      const ca = cos(ang), sa = sin(ang), ry = g.y.mul(ca).sub(g.z.mul(sa)), rz = g.y.mul(sa).add(g.z.mul(ca));
      const cy = cos(wb.x), sy = sin(wb.x), alive = step(wb.y, U.year).mul(step(U.year, wb.z.sub(0.001)));
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
      m.positionNode = wa.xyz.add(vec3(g.x.mul(cy).sub(rz.mul(sy)), ry, g.x.mul(sy).add(rz.mul(cy))).mul(wa.w).mul(alive));
      m.colorNode = paddles ? mix(vec3(0.34, 0.25, 0.15), vec3(0.28, 0.2, 0.12), attribute('part', 'float')) : vec3(0.2, 0.21, 0.22);
      const mesh = new THREE.Mesh(geo, m); mesh.count = list.length; mesh.frustumCulled = false; mesh.castShadow = true; mesh.name = 'city-econ-wheels'; group.add(mesh);
    }
  }

  // ---------------------------------------------------------------- the yards: what stands and moves, by kind
  const items = [], add = (kind, x, z, yaw, born, until, extra = {}) => items.push({ kind, x, z, y: extra.y ?? ground(x, z), yaw, born, until, s: extra.s ?? 1, v: extra.v ?? rnd(items.length * 1.7), anim: extra.anim ?? 0, len: extra.len ?? 0 });
  const frameOf = s => { const r = minAreaRect(s.lot ?? [[s.pos[0] - 20, s.pos[1] - 20], [s.pos[0] + 20, s.pos[1] - 20], [s.pos[0] + 20, s.pos[1] + 20], [s.pos[0] - 20, s.pos[1] + 20]]); return { c: [r.cx, r.cz], u: [r.ux, r.uz], v: [-r.uz, r.ux], hl: r.hl, hw: r.hw, yaw: Math.atan2(r.uz, r.ux) }; };
  const P = (F, a, b) => [F.c[0] + F.u[0] * a + F.v[0] * b, F.c[1] + F.u[1] * a + F.v[1] * b];
  for (const d of E.dress) {
    const s = siteById.get(d.site), F = s ? frameOf(s) : null, from = d.from, to = d.to ?? 1e9, h = k => rnd(d.site.length * 7.1 + k + (d.at?.[0] ?? 0) * 0.01);
    switch (d.kind) {
      case 'logpile': for (let k = 0; k < (d.n ?? 1); k++) { const p = [d.at[0] + (h(k) - 0.5) * 30, d.at[1] + (h(k + 9) - 0.5) * 30]; add('logs', p[0], p[1], h(k + 3) * 6.28, from, to); } break;
      case 'clamp': add('clamp', d.at[0], d.at[1], 0, from, to); break;
      case 'derrick': add('derrick', d.at[0], d.at[1], h(1) * 6.28, from, to, { anim: 1 }); break;
      case 'blocks': for (let k = 0; k < (d.n ?? 2); k++) add('blocks', d.at[0] + k * 5, d.at[1] + (h(k) - 0.5) * 8, h(k + 2) * 6.28, from, to); break;
      case 'adit': add('adit', d.at[0], d.at[1], F?.yaw ?? 0, from, to); break;
      case 'carts': if (F) { const L = Math.min(d.len ?? 40, F.hl * 2 + 20), a = P(F, -L / 2, F.hw * 0.4), yaw = F.yaw; for (let s0 = 0; s0 < L; s0 += 1) { const p = [a[0] + F.u[0] * s0, a[1] + F.u[1] * s0]; add('rails', p[0], p[1], yaw, from, to); } for (let k = 0; k < 2; k++) { const p = [a[0] + F.u[0] * L * (0.3 + 0.4 * k), a[1] + F.u[1] * L * (0.3 + 0.4 * k)]; add('cart', p[0], p[1], yaw, from, to, { anim: 2, len: L * 0.3, v: h(k + 5) }); } } break;
      case 'conveyor': if (F) { const L = d.len ?? 60; for (let s0 = 0; s0 < L; s0 += 1) { const p = P(F, -F.hl * 0.2 + s0 * 0.7, -F.hw * 0.3 + s0 * 0.7 * 0.2); add('conveyor', p[0], p[1], F.yaw + 0.28, from, to, { y: ground(p[0], p[1]) + 1 + s0 * 0.22, anim: 3 }); } } break;
      case 'cranes': if (F) for (let k = 0; k < (d.n ?? 3); k++) { const p = P(F, (k - ((d.n ?? 3) - 1) / 2) * 26, -F.hw + 6); add('dockcrane', p[0], p[1], F.yaw + Math.PI / 2, from, Math.min(to, 1995), { anim: 1, v: h(k) }); } break;
      case 'containers': if (F) for (let a = -F.hl + 12; a < F.hl - 12; a += 13.5) for (let b = -F.hw * 0.2; b < F.hw - 8; b += 3.2) { if (h(a * 3 + b) < 0.25) continue; const p = P(F, a, b), n = 1 + Math.floor(h(a + b * 7) * 4); for (let q = 0; q < n; q++) add('container', p[0], p[1], F.yaw, from + Math.floor(h(a - b) * 15), to, { y: ground(p[0], p[1]) + q * 2.6, v: h(a * 1.3 + b + q) }); } break;
      case 'gantry': if (F) for (let k = 0; k < 2; k++) { const p = P(F, (k - 0.5) * 60, -F.hw + 4); add('gantry', p[0], p[1], F.yaw, from, to); } break;
      case 'trailers': if (F) for (let k = 0; k < 10; k++) { if (h(k) < 0.3) continue; const p = P(F, -F.hl + 20 + k * 9, -F.hw + 8); add('trailer', p[0], p[1], F.yaw + Math.PI / 2, from, to, { v: h(k + 1) }); } break;
      case 'crates': add('crates', d.at[0], d.at[1], h(1) * 6.28, from, to); break;
      case 'coalheap': if (F) { const p = P(F, F.hl * 0.5, F.hw * 0.5); add('coalheap', p[0], p[1], F.yaw, from, to); } break;
      case 'bricks': if (F) for (let k = 0; k < (d.n ?? 4); k++) { const p = P(F, -F.hl * 0.6 + k * 6, -F.hw + 6); add('bricks', p[0], p[1], F.yaw, from, to); } break;
      case 'parking': if (F) for (let a = -F.hl + 8; a < F.hl - 8; a += 2.7) for (const b of [-F.hw + 6, -F.hw + 12, -F.hw + 19, -F.hw + 25]) { if (h(a * 2.1 + b) < 0.35) continue; const p = P(F, a, b); add('car', p[0], p[1], F.yaw + Math.PI / 2, from + Math.floor(h(a + b) * 6), to, { v: h(a * 3.3 + b) }); } break;
      case 'fleet': {
        const H = plan.harbour ?? s?.pos; if (!H) break;
        for (let k = 0; k < 14; k++) { const r = 250 + h(k) * 1300, a = h(k + 30) * 6.28, x = H[0] + Math.cos(a) * r, z = H[1] + Math.sin(a) * r, w = world.waterAt(x, z); if (w.kind !== 'sea' || w.depth < 3) continue; add('smack', x, z, h(k + 60) * 6.28, from, 1905, { y: w.level, anim: 4 }); add('trawler', x + 40, z + 25, h(k + 61) * 6.28, 1900, to, { y: w.level, anim: 4 }); }
        break;
      }
      default: break;
    }
  }
  for (const m of E.marks) {
    if (m.kind === 'pits') add('vats', m.x, m.z, Math.atan2(m.dir[1], m.dir[0]), m.born, m.died);
    if (m.kind === 'slip') add(m.born < 1870 ? 'hull' : 'steelhull', m.x, m.z, Math.atan2(m.dir[1], m.dir[0]), m.born, m.died, { y: onPage(m.x, m.y, m.z) + 3 });
    if (m.kind === 'logyard') add('logs', m.x, m.z, Math.atan2(m.dir[1], m.dir[0]), m.born, m.died);
    if (m.kind === 'dock') add('trailer', m.x + m.dir[0] * 9, m.z + m.dir[1] * 9, Math.atan2(m.dir[1], m.dir[0]), m.born, m.died, { v: rnd(m.x) });
  }
  const meshes = {};
  const tints = uniformArray(PALETTE_TINTS.map(p => new THREE.Vector3(...p)), 'vec3');
  for (const [kind, M] of Object.entries(MODELS)) {
    const list = items.filter(it => it.kind === kind); if (!list.length && kind !== 'raft') continue;
    const cap = kind === 'raft' ? 120 : Math.min(list.length, 8000), geo = model(M.parts());
    const A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const ia = instancedBufferAttribute(A), ib = instancedBufferAttribute(B), part = attribute('part', 'float'), g = positionGeometry;
    // anim 1: part 1 slews round the instance's axis; 2: the whole thing shuttles along x; 4: bobbing
    const slew = select(part.greaterThan(0.5).and(ib.w.equal(1)), sin(time.mul(0.18).add(ib.y.mul(40))).mul(1.4), float(0));
    const cs = cos(slew), ss = sin(slew), gx = g.x.mul(cs).sub(g.z.mul(ss)), gz = g.x.mul(ss).add(g.z.mul(cs));
    const shuttle = select(ib.w.equal(2), sin(time.mul(0.22).add(ib.y.mul(17))).mul(ib.z), float(0));
    const bob = select(ib.w.equal(4), sin(time.mul(0.8).add(ib.y.mul(31))).mul(0.25), float(0));
    const c = cos(ia.w), s = sin(ia.w), lx = gx.add(shuttle);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: ['dockcrane', 'gantry', 'container', 'trailer', 'car'].includes(kind) ? 0.25 : 0.02 });
    m.positionNode = ia.xyz.add(vec3(lx.mul(c).sub(gz.mul(s)), g.y.add(bob), lx.mul(s).add(gz.mul(c))).mul(ib.x));
    const pal = uniformArray(M.pal.map(p => new THREE.Vector3(...p)), 'vec3');
    let col = pal.element(int(part.min(M.pal.length - 1)));
    if (M.tint) col = select(part.lessThan(0.5), tints.element(int(ib.y.mul(7.99))), col);
    // a belt's stripes running along it
    if (M.anim === 3) col = select(part.equal(2), col.mul(step(0.5, fract(g.x.mul(2).sub(time.mul(0.8)))).mul(0.6).add(0.5)), col);
    m.colorNode = col.mul(ib.y.mul(0.16).add(0.92));
    const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = ['dockcrane', 'gantry', 'derrick', 'hull', 'steelhull', 'coalheap', 'container'].includes(kind); mesh.receiveShadow = true; mesh.name = 'city-econ-' + kind;
    group.add(mesh);
    geo.computeBoundingSphere();
    meshes[kind] = { mesh, A, B, list, cap, reach: M.reach ?? 800, anim: M.anim ?? 0, size: geo.boundingSphere.radius * 1.5 + 10 };
  }

  // ---------------------------------------------------------------- spoil heaps: piled while the works goes on, greening after
  const heaps = (E.edits ?? []).filter(e => e.kind === 'heap');
  if (heaps.length) {
    const P3 = [], I = [], H1 = [], H2 = [];
    for (const e of heaps) {
      const t = e.t, n = [-t[1], t[0]], RS = 7, SEG = 22, o = P3.length / 3, site = siteById.get(e.site), dark = site?.kind === 'deepmine' || site?.kind === 'mine' ? 1 : 0;
      for (let r = 0; r <= RS; r++) for (let k = 0; k < SEG; k++) {
        const q = r / RS, a = k / SEG * Math.PI * 2, wob = 1 + 0.12 * Math.sin(a * 3 + e.r) + 0.06 * Math.sin(a * 7 + e.height);
        const u = Math.cos(a) * q * wob * e.r, v = Math.sin(a) * q * wob * e.r * 0.6, x = e.at[0] + t[0] * u + n[0] * v, z = e.at[1] + t[1] * u + n[1] * v;
        const top = e.height * Math.pow(Math.max(0, 1 - q * q), 0.8) * (1 + 0.08 * Math.sin(a * 5 + q * 9));
        P3.push(x, base(x, z) - 0.8, z); H1.push(top, e.from, e.until ?? 2020, dark); H2.push(rnd(x * 0.1 + z));
      }
      for (let r = 0; r < RS; r++) for (let k = 0; k < SEG; k++) { const a = o + r * SEG + k, b = o + r * SEG + (k + 1) % SEG, c = a + SEG, d = b + SEG; I.push(a, c, b, b, c, d); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); geo.setAttribute('heap', new THREE.Float32BufferAttribute(H1, 4)); geo.setAttribute('hn', new THREE.Float32BufferAttribute(H2, 1)); geo.setIndex(I);
    // (normals of the grown heap, so the lighting is right at full height)
    const full = new Float32Array(P3); for (let i = 0; i < H1.length / 4; i++) full[i * 3 + 1] += H1[i * 4]; const gn = new THREE.BufferGeometry(); gn.setAttribute('position', new THREE.BufferAttribute(full, 3)); gn.setIndex(I); gn.computeVertexNormals(); geo.setAttribute('normal', gn.getAttribute('normal'));
    geo.computeBoundingSphere(); geo.boundingSphere.radius += 60;
    const hp = attribute('heap', 'vec4'), grow = smoothstep(hp.y, hp.z, U.year).mul(0.75).add(0.25).mul(step(hp.y, U.year));
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
    m.positionNode = positionGeometry.add(vec3(0, hp.x.mul(grow), 0));
    const green = smoothstep(hp.z.add(15), hp.z.add(70), U.year), hn = attribute('hn', 'float');
    const spoil = mix(vec3(0.5, 0.48, 0.44), vec3(0.2, 0.19, 0.18), hp.w).mul(hn.mul(0.3).add(0.8));
    m.colorNode = mix(spoil, mix(vec3(0.24, 0.32, 0.13), vec3(0.3, 0.36, 0.16), hn), green.mul(smoothstep(0.2, 0.6, hn.add(green.mul(0.6)))));
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'city-econ-heaps'; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
  }

  // ---------------------------------------------------------------- the modern estates' car parks and yards: asphalt with
  // painted bays, draped on the ground (6 m cells), from the year the estate opens
  const paved = E.sites.filter(s => ['retail', 'mall', 'logistics', 'business', 'plant', 'terminal'].includes(s.kind) && s.lot);
  if (paved.length) {
    const P3 = [], I = [], Y = [], UVp = [];
    for (const s of paved) {
      const r = minAreaRect(s.lot), u = [r.ux, r.uz], v = [-r.uz, r.ux], cell = 6, nu = Math.ceil(r.hl * 2 / cell), nv = Math.ceil(r.hw * 2 / cell), o = P3.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = -r.hl + i * cell, b = -r.hw + j * cell, x = r.cx + u[0] * a + v[0] * b, z = r.cz + u[1] * a + v[1] * b; P3.push(x, ground(x, z) + 0.12, z); Y.push(s.from); UVp.push(a, b + r.hw); }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = o + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; I.push(a, c, b, b, c, d); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); geo.setAttribute('born', new THREE.Float32BufferAttribute(Y, 1)); geo.setAttribute('puv', new THREE.Float32BufferAttribute(UVp, 2)); geo.setIndex(I); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 }), puv = attribute('puv', 'vec2');
    m.positionNode = positionGeometry.mul(step(attribute('born', 'float'), U.year));
    // bays: white lines every 2.6 m across two rows of bays along the front, an aisle between
    const rowA = step(4, puv.y).mul(step(puv.y, 10)), rowB = step(16, puv.y).mul(step(puv.y, 22)), bay = step(fract(puv.x.div(2.6)), 0.05).mul(rowA.add(rowB));
    const edge = step(abs1(puv.y.sub(10)), 0.06).add(step(abs1(puv.y.sub(16)), 0.06)).mul(step(-1000, puv.x));
    m.colorNode = mix(vec3(0.17, 0.17, 0.18).mul(hash(floor2(puv.mul(0.5))).mul(0.08).add(0.96)), vec3(0.82, 0.82, 0.78), bay.add(edge).min(1).mul(0.85));
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'city-econ-parking'; mesh.receiveShadow = true; group.add(mesh);
  }

  // ---------------------------------------------------------------- the flooded pits' lakes
  const lakes = (E.edits ?? []).filter(e => e.kind === 'pit' && e.lake);
  if (lakes.length) {
    const P3 = [], I = [], Y = [];
    for (const e of lakes) {
      const level = pitWater(e, base), t = e.t, n = [-t[1], t[0]], o = P3.length / 3, R = e.r * 0.78;
      P3.push(e.at[0], level, e.at[1]); Y.push(e.lake);
      for (let k = 0; k <= 28; k++) { const a = k / 28 * Math.PI * 2; P3.push(e.at[0] + (t[0] * Math.cos(a) + n[0] * Math.sin(a) * 0.72) * R, level, e.at[1] + (t[1] * Math.cos(a) + n[1] * Math.sin(a) * 0.72) * R); Y.push(e.lake); }
      for (let k = 0; k < 28; k++) I.push(o, o + 1 + k + 1, o + 1 + k);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); geo.setAttribute('lake', new THREE.Float32BufferAttribute(Y, 1)); geo.setIndex(I); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.06, metalness: 0.0 });
    // (full lakes a few years after the pumps stop)
    const lk = attribute('lake', 'float');
    m.positionNode = positionGeometry.sub(vec3(0, float(1).sub(smoothstep(lk, lk.add(6), U.year)).mul(4), 0)).mul(step(lk, U.year));
    m.colorNode = vec3(0.06, 0.13, 0.14);
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'city-econ-lakes'; mesh.receiveShadow = true; group.add(mesh);
  }

  // ---------------------------------------------------------------- the shift change: workers streaming out of the big works'
  // gates along the street at six, two and ten (from the steam era; a few minutes either side), only near the camera
  const gates = [];
  for (const s of E.sites) {
    if (s.jobs < 150 || s.from > 1970 || !s.lot || ['deepmine', 'terminal', 'logistics', 'retail', 'mall', 'business', 'plant'].includes(s.kind)) continue;
    const q = plan.net.nearestEdge(s.pos[0], s.pos[1], 160); if (q.edge < 0) continue;
    const e = q.edge, ax = plan.net.x[plan.net.a[e]], az = plan.net.z[plan.net.a[e]], bx = plan.net.x[plan.net.b[e]], bz = plan.net.z[plan.net.b[e]], L = Math.hypot(bx - ax, bz - az) || 1;
    gates.push({ x: q.x, z: q.z, t: [(bx - ax) / L, (bz - az) / L], w: plan.net.attr[e].width ?? 10, from: Math.max(s.from, 1840), to: Math.min(s.to ?? 1980, 1980), n: Math.min(70, Math.round(s.jobs / 12)) });
  }
  const shift = (() => {
    if (!gates.length) return null;
    const cap = gates.reduce((t, g) => t + g.n, 0);
    const parts = [[new THREE.CylinderGeometry(0.2, 0.23, 1.0, 6).translate(0, 1.05, 0), 0], [new THREE.CylinderGeometry(0.12, 0.12, 0.85, 5).translate(-0.1, 0.42, 0), 1], [new THREE.CylinderGeometry(0.12, 0.12, 0.85, 5).translate(0.1, 0.42, 0), 1], [new THREE.SphereGeometry(0.13, 6, 4).translate(0, 1.72, 0), 2], [new THREE.CylinderGeometry(0.16, 0.16, 0.1, 6).translate(0, 1.86, 0), 3]];
    const geo = model(parts), A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    let k = 0; for (const g of gates) for (let i = 0; i < g.n; i++, k++) { const side = (rnd(k) - 0.5) * (g.w - 3), dir = rnd(k + 0.5) < 0.5 ? 1 : -1; A.array.set([g.x - g.t[1] * side, ground(g.x, g.z), g.z + g.t[0] * side, Math.atan2(g.t[1] * dir, g.t[0] * dir)], k * 4); B.array.set([g.from, g.to, rnd(k + 0.25), dir], k * 4); }
    geo.setAttribute('sa', A); geo.setAttribute('sb', B);
    const sa = instancedBufferAttribute(A), sb = instancedBufferAttribute(B), g0 = positionGeometry, part = attribute('part', 'float');
    // hours since the last change (6, 14, 22): out of the gate for the first half hour; walking on along the street, looping
    const since = fract(U.tod.sub(6).div(8)).mul(8), on = step(since, 0.45).mul(step(sb.x, U.year)).mul(step(U.year, sb.y));
    const L = 140, s0 = fract(time.mul(1.25).add(sb.z.mul(L)).div(L)).mul(L);
    const swing = sin(time.mul(7).add(sb.z.mul(40))).mul(0.35).mul(select(part.equal(1), float(1), float(0))).mul(select(g0.x.lessThan(0), float(1), float(-1)));
    const lx = g0.x, ly = g0.y, lz = g0.z.add(swing.mul(ly.sub(0.85).negate()));
    const c = cos(sa.w), sn = sin(sa.w), fwd = vec3(c, 0, sn);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    m.positionNode = sa.xyz.add(fwd.mul(s0)).add(vec3(lz.mul(c).sub(lx.mul(sn)), ly, lz.mul(sn).add(lx.mul(c)))).mul(on);
    const coat = mix(vec3(0.08, 0.08, 0.09), vec3(0.22, 0.2, 0.18), hash(sb.z.mul(91)));
    m.colorNode = select(part.equal(2), vec3(0.7, 0.52, 0.4), select(part.equal(3), vec3(0.06, 0.06, 0.06), select(part.equal(1), vec3(0.1, 0.1, 0.11), coat)));
    const mesh = new THREE.Mesh(geo, m); mesh.count = cap; mesh.frustumCulled = false; mesh.name = 'city-econ-shift'; mesh.visible = false; group.add(mesh);
    return { mesh, gates };
  })();

  // ---------------------------------------------------------------- picking what is near; the rafts moved along the river
  const last = new THREE.Vector3(1e9, 0, 0); let lastYear = -1;
  const rafts = (E.rafts ?? []).map(r => { const pts = r.path; let L = 0; const acc = [0]; for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); acc.push(L); } return { ...r, L, acc }; });
  function pick(camera) {
    const cx = camera.position.x, cz = camera.position.z, yr = U.year.value, above = camera.position.y - ground(cx, cz);
    for (const [kind, G] of Object.entries(meshes)) {
      if (kind === 'raft') continue;
      const R = G.reach * (above > 800 ? 0.6 : 1); let n = 0; const A = G.A.array, B = G.B.array;
      for (const it of G.list) {
        if (it.born > yr || it.until <= yr) continue;
        if (Math.hypot(it.x - cx, it.z - cz) > R || n >= G.cap) continue;
        A[n * 4] = it.x; A[n * 4 + 1] = it.y; A[n * 4 + 2] = it.z; A[n * 4 + 3] = it.yaw; B[n * 4] = it.s; B[n * 4 + 1] = it.v; B[n * 4 + 2] = it.len; B[n * 4 + 3] = it.anim; n++;
      }
      G.mesh.count = n; G.mesh.visible = n > 0; send(n, G.A, G.B);
      // a bounding sphere round the instances picked, so a kind wholly off screen (or out of the shadow's frustum) is culled
      if (n) { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < n; i++) { const x = A[i * 4], y = A[i * 4 + 1], z = A[i * 4 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
        const bs = G.mesh.geometry.boundingSphere ?? (G.mesh.geometry.boundingSphere = new THREE.Sphere()); bs.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); bs.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + G.size; G.mesh.frustumCulled = true; }
    }
  }
  function moveRafts(camera, t) {
    const G = meshes.raft; if (!G) return;
    const yr = U.year.value; let n = 0;
    for (const r of rafts) {
      if (yr < r.from || yr >= r.to) continue;
      // a raft every 120 m or so along the drive, drifting with the stream
      const nR = Math.min(40, Math.ceil(r.L / 120));
      for (let k = 0; k < nR && n < G.cap; k++) {
        const s = ((t * 0.9 + k * r.L / nR + rnd(k * 3.1) * 40) % r.L + r.L) % r.L; let i = 1; while (i < r.acc.length - 1 && r.acc[i] < s) i++;
        const a = r.path[i - 1], b = r.path[i], f = (s - r.acc[i - 1]) / Math.max(1e-6, r.acc[i] - r.acc[i - 1]), x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f;
        if (Math.hypot(x - camera.position.x, z - camera.position.z) > G.reach) continue;
        const w = world.waterAt(x, z), y = (w.kind ? w.level : ground(x, z)) + 0.15;
        G.A.array.set([x, y, z, Math.atan2(b[1] - a[1], b[0] - a[0])], n * 4); G.B.array.set([1, rnd(k + r.L), 0, 4], n * 4); n++;
      }
    }
    G.mesh.count = n; G.mesh.visible = n > 0; send(n, G.A, G.B);
  }
  let raftT = 0, raftEvery = 0;
  return {
    group, emitters: emitters.length,
    update(dt, camera) {
      const yr = U.year.value;
      plumes.U.year.value = yr; plumes.U.tod.value = U.tod.value; plumes.U.night.value = U.night.value; plumes.U.time.value += dt;
      if (camera.position.distanceTo(last) > 15 || Math.abs(yr - lastYear) >= 1) { last.copy(camera.position); lastYear = yr; pick(camera); }
      // the shift's crowds drawn only when a works gate is within 450 m and the hour is near a change
      if (shift) { const t = ((U.tod.value - 6) % 8 + 8) % 8, near = t < 0.5 && camera.position.y - ground(camera.position.x, camera.position.z) < 300 && shift.gates.some(g => yr >= g.from && yr < g.to && Math.hypot(g.x - camera.position.x, g.z - camera.position.z) < 450); shift.mesh.visible = near; }
      raftT += dt; raftEvery += dt;
      if (rafts.length && raftEvery > 0.1) { raftEvery = 0; moveRafts(camera, raftT); }
    },
    stats() { const o = { plumes: emitters.length }; for (const [k, G] of Object.entries(meshes)) o[k] = G.mesh.count; return o; },
  };
}
// instance buffers sent once when they change, only the instances in use
function send(n, ...attrs) { for (const a of attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n) * a.itemSize); a.needsUpdate = true; } }
