// The city's traffic near the camera: cars (bodies lofted from a side profile: cross-sections rounded at the
// corners, tumblehome above the belt, arches over the wheels; a skin shader for glass and pillars, lamps, grille, bumpers,
// plates, door seams and handles, grime low down; clearcoat paint), with invented neutral plates, and the types a period
// had: tourers (1905-35), round-backed saloons (1930-60), three-box saloons (1955-90), hatchbacks (1975-), SUVs (1995-),
// vans, lorries and buses; before them, horse-drawn carts and wagons (the horse's legs swing as it walks). Cars drive by the
// Intelligent Driver Model (Daedala's traffic) on the streets within about a kilometre of the camera, made again when the
// camera has gone far or the years have moved; distant cars are a box of their colour.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { positionGeometry, normalGeometry, attribute, vec2, vec3, float, mix, step, smoothstep, abs, fract, texture, mx_noise_float, max, time, sin, cos, atan, length, select, instancedBufferAttribute, int, floor, hash, uniformArray } from 'three/tsl';
import { Network, createTraffic } from 'daedala/city';
import { KIND } from './plan.js';

// x forward (metres from the middle), y up from the ground; `top` the roof line front to back
export const TYPES = {
  tourer: { cr: 0.12, L: 3.9, W: 1.62, R: 0.38, wb: 1.38, belt: 1.0, sill: 0.48, headLamp: [0.82, 0.98, 0.5, 0.72], tailLamp: [0.75, 0.88, 0.55, 0.7], pillars: [0.55, -1.45], doors: [0.3, -0.6],
    top: [[1.95, 0.72], [1.9, 1.02], [1.0, 1.06], [0.6, 1.72], [-1.45, 1.76], [-1.9, 1.3], [-1.95, 0.72]] },
  saloon30: { cr: 0.38, L: 4.3, W: 1.7, R: 0.36, wb: 1.4, belt: 0.95, sill: 0.4, headLamp: [0.7, 0.86, 0.5, 0.78], tailLamp: [0.7, 0.84, 0.5, 0.76], pillars: [0.12, -0.6, -1.1], doors: [0.1, -0.62],
    top: [[2.15, 0.7], [2.1, 0.95], [0.6, 1.04], [0.12, 1.5], [-1.1, 1.52], [-1.95, 1.05], [-2.15, 0.7]] },
  saloon60: { cr: 0.18, L: 4.4, W: 1.72, R: 0.32, wb: 1.35, belt: 0.86, sill: 0.3, headLamp: [0.62, 0.76, 0.48, 0.8], tailLamp: [0.66, 0.8, 0.5, 0.8], pillars: [0.3, -0.35, -0.92], doors: [0.78, -0.36],
    top: [[2.2, 0.6], [2.18, 0.82], [0.85, 0.88], [0.3, 1.36], [-0.92, 1.38], [-1.5, 0.95], [-2.2, 0.9], [-2.22, 0.6]] },
  hatch: { cr: 0.32, L: 3.95, W: 1.69, R: 0.3, wb: 1.25, belt: 0.88, sill: 0.3, headLamp: [0.66, 0.8, 0.5, 0.8], tailLamp: [0.7, 0.86, 0.5, 0.8], pillars: [0.16, -0.42, -1.18], doors: [0.82, -0.4],
    top: [[1.98, 0.6], [1.92, 0.78], [1.62, 0.85], [0.75, 0.92], [0.16, 1.47], [-1.18, 1.46], [-1.88, 1.05], [-1.98, 0.6]] },
  suv: { cr: 0.25, L: 4.6, W: 1.86, R: 0.37, wb: 1.42, belt: 1.02, sill: 0.4, headLamp: [0.75, 0.92, 0.55, 0.85], tailLamp: [0.8, 1.0, 0.6, 0.85], pillars: [0.75, -0.2, -1.4, -2.1], doors: [1.1, -0.2],
    top: [[2.3, 0.7], [2.26, 1.0], [1.45, 1.08], [0.75, 1.7], [-2.15, 1.72], [-2.3, 1.52], [-2.3, 0.7]] },
  van: { cr: 0.1, L: 4.6, W: 1.85, R: 0.34, wb: 1.55, belt: 1.05, sill: 0.35, headLamp: [0.72, 0.9, 0.52, 0.8], tailLamp: [0.5, 0.9, 0.7, 0.85], pillars: [1.55, 0.6, -2.2], doors: [1.5, 0.55],
    top: [[2.3, 0.6], [2.28, 1.0], [2.0, 1.12], [1.55, 2.2], [-2.25, 2.24], [-2.3, 2.1], [-2.31, 0.6]] },
  lorry: { cr: 0.08, L: 7.5, W: 2.3, R: 0.48, wb: 2.6, belt: 1.35, sill: 0.55, headLamp: [0.75, 0.95, 0.75, 1.05], tailLamp: [0.6, 0.85, 0.85, 1.1], pillars: [3.3, 2.2], doors: [3.25, 2.2], bed: 2.05,
    top: [[3.75, 0.8], [3.72, 1.4], [3.5, 1.5], [3.3, 2.6], [2.15, 2.62], [2.1, 0.95], [-3.75, 0.95], [-3.76, 0.7]] },
  bus: { cr: 0.12, L: 11, W: 2.5, R: 0.5, wb: 3.0, belt: 1.25, sill: 0.4, headLamp: [0.6, 0.8, 0.85, 1.15], tailLamp: [0.6, 0.85, 0.9, 1.15], pillars: [5.2, 3.8, 2.4, 1.0, -0.4, -1.8, -3.2, -4.6], doors: [4.6, -0.2],
    top: [[5.5, 0.5], [5.48, 1.2], [5.35, 3.0], [-5.45, 3.05], [-5.5, 2.9], [-5.5, 0.5]] },
};
// which types a year has, with their shares
const MIX = y => (y < 1905 ? [['cart', 0.6], ['wagon', 0.4]] : y < 1930 ? [['cart', Math.max(0, (1930 - y) / 50)], ['wagon', Math.max(0, (1930 - y) / 60)], ['tourer', 0.7], ['lorry', 0.1], ['bus', 0.04]]
  : y < 1955 ? [['saloon30', 0.75], ['tourer', Math.max(0, (1945 - y) / 40)], ['lorry', 0.12], ['van', y > 1945 ? 0.06 : 0], ['bus', 0.05]]
  : y < 1980 ? [['saloon60', 0.65], ['saloon30', Math.max(0, (1972 - y) / 40)], ['van', 0.1], ['lorry', 0.08], ['bus', 0.04], ['hatch', y > 1972 ? 0.2 : 0]]
  : [['hatch', 0.45], ['saloon60', Math.max(0.1, (2010 - y) / 60)], ['suv', y > 1995 ? 0.25 : 0], ['van', 0.1], ['lorry', 0.05], ['bus', 0.03]]);
// paint by period
const PAINTS = [[[0.04, 0.04, 0.045], [0.08, 0.16, 0.1], [0.25, 0.05, 0.05], [0.06, 0.08, 0.2], [0.18, 0.16, 0.14]],
  [[0.85, 0.82, 0.68], [0.45, 0.62, 0.75], [0.62, 0.1, 0.08], [0.25, 0.45, 0.3], [0.08, 0.08, 0.09], [0.75, 0.72, 0.65]],
  [[0.7, 0.71, 0.72], [0.9, 0.9, 0.88], [0.05, 0.05, 0.055], [0.55, 0.06, 0.05], [0.08, 0.18, 0.42], [0.35, 0.36, 0.37], [0.2, 0.3, 0.22]]];
const paintFor = (y, r) => { const P = PAINTS[y < 1950 ? 0 : y < 1978 ? 1 : 2]; return P[Math.floor(r * P.length) % P.length]; };
const topAt = (T, x) => { const t = T.top; for (let k = 0; k + 1 < t.length; k++) { const [x0, y0] = t[k], [x1, y1] = t[k + 1]; if (x <= x0 && x >= x1) return x0 === x1 ? Math.max(y0, y1) : y0 + (y1 - y0) * (x - x0) / (x1 - x0); } return t[t.length - 1][1]; };

// the body shell: stations front to back, each a ring of 24 points round the cross-section, capped
export function bodyGeometry(T) {   // (exported for transport: parked cars)
  const xs = new Set(); for (let k = 0; k <= 60; k++) xs.add(+(T.L / 2 - T.L * k / 60).toFixed(4)); for (const [x] of T.top) if (Math.abs(x) <= T.L / 2) xs.add(x);
  const stations = [...xs].sort((a, b) => b - a), pos = [], rings = [], r = T.cr;
  for (const x of stations) {
    const ax = Math.abs(x), w0 = ax > T.L / 2 - r ? T.W / 2 - r + Math.sqrt(Math.max(0, r * r - (ax - (T.L / 2 - r)) ** 2)) : T.W / 2;
    let b = T.sill;
    for (const axle of [T.wb, -T.wb]) { const dx = x - axle, A = T.R + 0.07; if (Math.abs(dx) < A) b = Math.max(b, T.R + Math.sqrt(A * A - dx * dx)); }
    const t = Math.max(topAt(T, x), b + 0.1), belt = Math.min(T.belt, t - 0.02), g = t - belt, s = Math.min(1, Math.max(0, (g - 0.1) / 0.3));
    const half = [[0, b], [w0 - 0.06, b], [w0, b + 0.07], [w0, Math.max(b + 0.08, belt - 0.05)], [w0 - 0.01, belt], [w0 - 0.04 - 0.02 * s, belt + Math.min(0.03, g * 0.3)],
      [w0 - 0.04 - 0.055 * s, belt + g * 0.5], [w0 - 0.04 - 0.085 * s, belt + g * 0.82], [w0 - 0.055 - 0.11 * s, t - 0.035], [w0 - 0.09 - 0.13 * s, t - 0.008], [w0 * 0.5, t], [0, t]];
    const ring = [...half, ...half.slice().reverse().map(([z, y]) => [-z, y])], base = pos.length / 3;
    ring.forEach(([z, y]) => pos.push(x, y, z)); rings.push(base);
  }
  const idx = [], RN = 24;
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j + 1 < RN; j++) { const a = rings[i] + j, b2 = rings[i + 1] + j; idx.push(a, a + 1, b2, a + 1, b2 + 1, b2); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  const cap = (base, dir) => {
    const P = []; let cx = 0, cy = 0, cz = 0; for (let j = 0; j < RN; j++) { cx += pos[(base + j) * 3]; cy += pos[(base + j) * 3 + 1]; cz += pos[(base + j) * 3 + 2]; }
    cx /= RN; cy /= RN; cz /= RN;
    for (let j = 0; j + 1 < RN; j++) {
      const a = [pos[(base + j) * 3], pos[(base + j) * 3 + 1], pos[(base + j) * 3 + 2]], c = [pos[(base + j + 1) * 3], pos[(base + j + 1) * 3 + 1], pos[(base + j + 1) * 3 + 2]];
      const n = new THREE.Vector3().subVectors(new THREE.Vector3(...a), new THREE.Vector3(cx, cy, cz)).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(cx, cy, cz)));
      if (n.x * dir >= 0) P.push(cx, cy, cz, ...a, ...c); else P.push(cx, cy, cz, ...c, ...a);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); return g;
  };
  const parts = [geo.toNonIndexed(), cap(rings[0], 1), cap(rings[rings.length - 1], -1)];
  const mx = T.pillars[0] - 0.05;
  for (const sz of [1, -1]) parts.push(new THREE.BoxGeometry(0.1, 0.11, 0.16).translate(mx, T.belt + 0.1, sz * (T.W / 2 + 0.08)).toNonIndexed(), new THREE.BoxGeometry(0.05, 0.03, 0.08).translate(mx, T.belt + 0.06, sz * (T.W / 2 + 0.02)).toNonIndexed());
  for (const sx of [1, -1]) parts.push(new THREE.BoxGeometry(0.14, 0.2, T.W - 0.04).translate(sx * (T.L / 2 - 0.03), T.sill + 0.13, 0).toNonIndexed());
  if (T.bed !== undefined) {
    const x0 = T.bed - 0.02, x1 = -T.L / 2 + 0.01, bl = x0 - x1, bx = (x0 + x1) / 2, fy = T.sill + 0.45;
    parts.push(new THREE.BoxGeometry(bl, 0.05, T.W - 0.02).translate(bx, fy, 0).toNonIndexed());
    for (const sz of [1, -1]) parts.push(new THREE.BoxGeometry(bl, 0.6, 0.04).translate(bx, fy + 0.3, sz * (T.W / 2 - 0.02)).toNonIndexed());
    parts.push(new THREE.BoxGeometry(0.04, 0.6, T.W - 0.02).translate(x1 + 0.02, fy + 0.3, 0).toNonIndexed());
  }
  for (const p of parts) { p.deleteAttribute('uv'); p.deleteAttribute('normal'); }
  const all = mergeGeometries(parts); all.computeVertexNormals();
  return all;
}
export function wheelGeometry(R, spokes = false) {   // (exported for transport)
  const prof = [[R * 0.62, -0.095], [R * 0.93, -0.1], [R, -0.07], [R, 0.07], [R * 0.93, 0.1], [R * 0.62, 0.095]].map(([r, z]) => new THREE.Vector2(r, z));
  const tyre = new THREE.LatheGeometry(prof, 20).rotateX(Math.PI / 2), rim = new THREE.CylinderGeometry(R * 0.63, R * 0.63, 0.17, 20).rotateX(Math.PI / 2);
  return mergeGeometries([tyre.toNonIndexed(), rim.toNonIndexed()].map(p => { p.deleteAttribute('uv'); return p; }), true);
}
// number plates: an atlas of 16 invented registrations (letters and figures, no country), black plates before 1950
export function plateAtlas() {   // (exported for transport)
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'), L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  for (let k = 0; k < 16; k++) {
    const x = (k % 4) * 256, y = Math.floor(k / 4) * 128, old = k >= 12;
    g.fillStyle = old ? '#141414' : k % 2 ? '#f4f1e6' : '#e9c43c'; g.fillRect(x + 4, y + 4, 248, 120);
    g.strokeStyle = old ? '#bbb' : '#222'; g.lineWidth = 4; g.strokeRect(x + 7, y + 7, 242, 114);
    g.fillStyle = old ? '#e8e6de' : '#151515'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 58px "Helvetica Neue", Arial, sans-serif';
    g.fillText(`${L[(k * 7) % L.length]}${L[(k * 5 + 3) % L.length]} ${String(10 + k * 37 % 90).padStart(2, '0')} ${L[(k * 11 + 1) % L.length]}${L[(k * 3 + 7) % L.length]}${L[(k * 13 + 2) % L.length]}`, x + 128, y + 66);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// the skin: glass, pillars, lamps, grille, bumpers, plates, seams, handles, grime
export function bodyMaterial(T, plates, U) {   // (exported for transport)
  const m = new THREE.MeshPhysicalNodeMaterial({ clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
  const g = positionGeometry, n = normalGeometry, az = abs(g.z), y = g.y, L2 = T.L / 2;
  const paint = attribute('paint', 'vec3'), metal = attribute('metal', 'float'), seed = attribute('seed', 'float');
  const front = step(L2 - 0.16, g.x), back = step(g.x, -L2 + 0.16), end = max(front, back), side = step(0.55, abs(n.z));
  let pillar = float(0); for (const p of T.pillars) pillar = pillar.add(step(abs(g.x.sub(p)), 0.045).mul(side));
  let glass = step(T.belt + 0.035, y).mul(step(n.y, 0.82)).mul(float(1).sub(pillar.min(1)));
  if (T.bed !== undefined) glass = glass.mul(step(T.bed + 0.01, g.x));
  const band = ([y0, y1, z0, z1]) => step(y0, y).mul(step(y, y1)).mul(step(z0, az)).mul(step(az, z1));
  const lampBand = band(T.headLamp).mul(front).add(band(T.tailLamp).mul(back));
  const grille = front.mul(step(T.headLamp[0] - 0.02, y)).mul(step(y, T.headLamp[1])).mul(step(az, T.headLamp[2] - 0.03));
  const bumper = end.mul(step(y, T.sill + 0.27)).max(step(y, T.sill + 0.06).mul(side));
  const plate = end.mul(step(az, 0.17)).mul(step(T.sill + 0.08, y)).mul(step(y, T.sill + 0.25));
  let seam = float(0), handle = float(0);
  for (const d of T.doors) { seam = seam.add(step(abs(g.x.sub(d)), 0.005)); handle = handle.add(step(abs(g.x.sub(d - 0.2)), 0.055).mul(step(abs(y.sub(T.belt - 0.1)), 0.016))); }
  seam = seam.add(step(abs(y.sub(T.belt - 0.015)), 0.003)).min(1).mul(side).mul(step(y, T.belt)); handle = handle.min(1).mul(side);
  const pu = g.z.mul(float(1).sub(front.mul(2))).add(0.17).div(0.34), pv = y.sub(T.sill + 0.08).div(0.17), cell = select(U.year.lessThan(1950), seed.mod(4).add(12), seed.mod(12));
  const plateC = texture(plates, vec2(pu.add(cell.mod(4)).div(4), float(1).sub(float(1).sub(pv).add(cell.div(4).floor()).div(4)))).rgb;
  const grime = smoothstep(T.sill + 0.4, T.sill, y).mul(0.55);
  let col = mix(paint, vec3(0.05, 0.04, 0.035), grime);
  col = mix(col, select(U.year.lessThan(1960), vec3(0.6, 0.6, 0.62), vec3(0.02, 0.021, 0.024)), bumper);
  col = mix(col, vec3(0.008), seam.max(handle.mul(0.7)));
  col = mix(col, vec3(0.012, 0.012, 0.014).mul(step(0.5, fract(y.mul(60)))).add(0.006), grille);
  col = mix(col, plateC, plate);
  col = mix(col, vec3(0.03, 0.035, 0.04), glass);
  // a tourer's soft top: black canvas over the cabin
  if (T === TYPES.tourer) col = mix(col, vec3(0.03, 0.03, 0.028), step(1.6, y).mul(step(0.5, n.y)));
  col = mix(col, mix(vec3(0.85), vec3(0.6, 0.05, 0.03), back), lampBand);
  m.colorNode = col;
  m.roughnessNode = mix(mix(float(0.32), float(0.6), max(bumper, grime)), float(0.04), glass).mul(float(1).sub(plate)).add(plate.mul(0.4));
  m.metalnessNode = mix(metal, float(0), max(max(glass, bumper.mul(step(1960, U.year))), max(plate, lampBand)));
  m.clearcoatNode = float(1).sub(max(bumper, plate));
  const lamps = smoothstep(0.25, 0.5, U.night);
  const head = vec3(5.2, 4.9, 4.3).mul(lamps), tail = vec3(2.8, 0.06, 0.03).mul(lamps.mul(0.75).add(0.1));
  m.emissiveNode = mix(head, tail, back).mul(lampBand).add(vec3(0.3, 0.32, 0.3).mul(plate).mul(back).mul(lamps));
  return m;
}
// a horse with a cart or wagon behind it: the horse's legs swing from the shoulder and hip as it walks (attribute leg 1-4)
function horseGeometry() {
  const parts = [], add = (g, leg = 0, k = 0) => { const h = g.toNonIndexed(); h.deleteAttribute('uv'); const n = h.attributes.position.count; h.setAttribute('leg', new THREE.Float32BufferAttribute(new Float32Array(n).fill(leg), 1)); h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n).fill(k), 1)); parts.push(h); };
  add(new THREE.SphereGeometry(0.5, 10, 7).scale(1.6, 0.85, 0.75).translate(0, 1.45, 0));
  add(new THREE.CylinderGeometry(0.2, 0.3, 0.9, 7).rotateZ(-0.75).translate(0.95, 1.85, 0));
  add(new THREE.BoxGeometry(0.62, 0.26, 0.24).rotateZ(-0.45).translate(1.42, 2.08, 0));
  add(new THREE.BoxGeometry(0.06, 0.55, 0.12).rotateZ(0.6).translate(-0.85, 1.35, 0), 0, 1);
  for (const [k, x, z] of [[1, 0.55, 0.22], [2, 0.55, -0.22], [3, -0.6, 0.22], [4, -0.6, -0.22]]) add(new THREE.CylinderGeometry(0.07, 0.09, 1.25, 6).translate(x, 0.62, z), k, k > 0 ? 2 : 0);
  return mergeGeometries(parts);
}
function cartGeometry(wagon) {
  const parts = [], add = (g, k) => { const h = g.toNonIndexed(); h.deleteAttribute('uv'); const n = h.attributes.position.count; h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n).fill(k), 1)); parts.push(h); };
  const L = wagon ? 3.6 : 2.4, x0 = -1.2 - L / 2;
  add(new THREE.BoxGeometry(L, 0.08, 1.4).translate(x0, 0.9, 0), 0);
  for (const s of [1, -1]) add(new THREE.BoxGeometry(L, 0.42, 0.06).translate(x0, 1.15, s * 0.7), 0);
  add(new THREE.BoxGeometry(0.06, 0.42, 1.4).translate(x0 - L / 2, 1.15, 0), 0);
  for (const s of [1, -1]) add(new THREE.BoxGeometry(1.6, 0.07, 0.07).translate(-0.6, 1.05, s * 0.45), 0);   // the shafts
  const wheel = r => new THREE.TorusGeometry(r, 0.05, 5, 16).add ? null : null; void wheel;
  for (const [x, r] of wagon ? [[x0 + L * 0.32, 0.55], [x0 - L * 0.32, 0.6]] : [[x0, 0.65]]) for (const s of [1, -1]) { add(new THREE.TorusGeometry(r, 0.045, 5, 18).translate(x, r, s * 0.78), 1); add(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8).rotateX(Math.PI / 2).translate(x, r, s * 0.78), 1); for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(0.03, r * 2, 0.03).rotateZ(k * Math.PI / 6).translate(x, r, s * 0.78), 1); }
  return mergeGeometries(parts);
}

export function createCars(plan, { look, ground, transport = null }) {   // transport (junction control, its vehicles)
  const U = look.U, group = new THREE.Group(); group.name = 'city-cars';
  const plates = plateAtlas(), CAP = 260, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const kinds = {};
  for (const [name, T] of Object.entries(TYPES)) {
    const geo = bodyGeometry(T), A = { paint: new Float32Array(CAP * 3), metal: new Float32Array(CAP), seed: new Float32Array(CAP) };
    for (const [k, arr] of Object.entries(A)) geo.setAttribute(k, new THREE.InstancedBufferAttribute(arr, k === 'paint' ? 3 : 1));
    const body = new THREE.InstancedMesh(geo, bodyMaterial(T, plates, U), CAP); body.count = 0; body.castShadow = true; body.receiveShadow = true; body.frustumCulled = false; group.add(body);
    const wm = [new THREE.MeshStandardNodeMaterial({ color: 0x111112, roughness: 0.8 }), (() => { const rm = new THREE.MeshStandardNodeMaterial({ metalness: 0.8, roughness: 0.35 }), g = positionGeometry, a = atan(g.y, g.x), r = length(g.xy).div(T.R * 0.63); const old = name === 'tourer' || name === 'saloon30';
      // old cars: thin wire spokes over a dark wheel and a bright hub; later ones: five spokes of a cast wheel
      rm.colorNode = old ? mix(vec3(0.05), vec3(0.75, 0.72, 0.6), max(step(0.82, fract(a.mul(16 / (2 * Math.PI)))).mul(step(0.25, r)), step(r, 0.25))) : mix(vec3(0.55, 0.56, 0.58), vec3(0.02), step(0.5, fract(a.mul(5 / (2 * Math.PI)))).mul(step(0.35, r)).mul(step(r, 0.85)).mul(step(0.06, abs(g.z)))); return rm; })()];
    const wheels = new THREE.InstancedMesh(wheelGeometry(T.R), wm, CAP * (name === 'bus' || name === 'lorry' ? 6 : 4)); wheels.count = 0; wheels.frustumCulled = false; wheels.castShadow = true; group.add(wheels);
    kinds[name] = { T, body, wheels, A, n: 0 };
  }
  // horses and their carts
  const horse = (() => {
    const geo = horseGeometry(), m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 });
    const A = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); // (not DynamicDrawUsage: three's WebGPU renderer sends such a buffer whole on every render call, shadow passes too)
    const ia = instancedBufferAttribute(A), ib = instancedBufferAttribute(B);
    const leg = attribute('leg', 'float'), ph = ib.x, g = positionGeometry, isLeg = step(0.5, leg);
    // legs swing about their tops (y 1.25), diagonal pairs together (a walk's look at a distance)
    const off = select(leg.equal(1).or(leg.equal(4)), float(0), float(Math.PI)), a = sin(ph.mul(Math.PI * 2).add(off)).mul(0.38).mul(isLeg), dy = g.y.sub(1.25);
    const lp = vec3(g.x.add(dy.mul(sin(a)).mul(isLeg)), float(1.25).add(dy.mul(cos(a))).mul(isLeg).add(g.y.mul(float(1).sub(isLeg))), g.z), c = cos(ia.w), s = sin(ia.w);
    m.positionNode = ia.xyz.add(vec3(lp.x.mul(c).add(lp.z.mul(s)), lp.y, lp.z.mul(c).sub(lp.x.mul(s))));
    const coat = mix(vec3(0.28, 0.17, 0.09), vec3(0.1, 0.07, 0.05), step(0.5, hash(ib.y)));
    m.colorNode = select(attribute('part', 'float').greaterThan(0.5), coat.mul(0.6), coat);
    const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.visible = false; mesh.castShadow = true; mesh.frustumCulled = false; group.add(mesh);
    return { mesh, A, B, n: 0 };
  })();
  const carts = Object.fromEntries(['cart', 'wagon'].map(k => { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 }); m.colorNode = select(attribute('part', 'float').greaterThan(0.5), vec3(0.2, 0.14, 0.08), vec3(0.42, 0.32, 0.2)); const mesh = new THREE.InstancedMesh(cartGeometry(k === 'wagon'), m, CAP); mesh.count = 0; mesh.castShadow = true; mesh.frustumCulled = false; group.add(mesh); return [k, { mesh, n: 0 }]; }));
  // far: a box of the car's colour
  const far = (() => {
    const geo = mergeGeometries([new THREE.BoxGeometry(4.2, 0.75, 1.75).translate(0, 0.6, 0), new THREE.BoxGeometry(2.2, 0.55, 1.55).translate(-0.2, 1.25, 0)].map(g => { g.deleteAttribute('uv'); return g; }));
    const col = new THREE.InstancedBufferAttribute(new Float32Array(1200 * 3), 3); geo.setAttribute('fcol', col);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.4 }); m.colorNode = attribute('fcol', 'vec3');
    m.emissiveNode = select(positionGeometry.x.greaterThan(2.0), vec3(3.0, 2.8, 2.4), select(positionGeometry.x.lessThan(-2.0), vec3(2.0, 0.05, 0.03), vec3(0))).mul(smoothstep(0.25, 0.5, U.night));
    const mesh = new THREE.InstancedMesh(geo, m, 1200); mesh.count = 0; mesh.frustumCulled = false; group.add(mesh);
    return { mesh, col, n: 0 };
  })();

  // ---------------------------------------------------------------- traffic round the camera
  const net = plan.net, R = 1100;
  let traffic = null, tnet = null, centre = new THREE.Vector3(1e9, 0, 0), tYear = -1, cars = [], resetAt = 0;
  const carY = (c) => { const a = tnet.attr[c.e]; if (a?.kind === KIND.highway && a.y0 !== undefined) { const L = tnet.length(c.e) || 1, t = Math.min(1, c.s / L), fromA = tnet.a[c.e] === c.from; return (fromA ? a.y0 + (a.y1 - a.y0) * t : a.y1 + (a.y0 - a.y1) * t) + 0.15; } return ground(c.x, c.z) + 0.12; };
  const perKm = y => (y < 1100 ? 0 : y < 1905 ? 1 + (y - 1100) / 400 : y < 1950 ? 4 + (y - 1905) / 45 * 12 : 16 + Math.min(1, (y - 1950) / 60) * 30);
  function reset(camera, y) {
    centre.copy(camera.position); tYear = y; resetAt = performance.now();
    tnet = new Network({ snap: 1.5, cell: 80 }); let km = 0;
    const cx = camera.position.x, cz = camera.position.z;
    for (const e of net.edgesNear(cx - R, cz - R, cx + R, cz + R)) {
      const a = net.attr[e]; if (a.bridge && a.kind < KIND.main) continue; if ((a.kind < KIND.local && y > 1500) || (a.year ?? 0) > y || (a.until ?? 1e9) <= y) continue;
      tnet.addSegment(net.x[net.a[e]], net.z[net.a[e]], net.x[net.b[e]], net.z[net.b[e]], { kind: a.kind, year: a.year, until: a.until ?? 1e9 }); km += net.length(e) / 1000;
    }
    for (const h of plan.highways) { if (h.year > y) continue; for (let i = 0; i + 1 < h.pts.length; i++) { const p = h.pts[i]; if (Math.abs(p[0] - cx) > R || Math.abs(p[1] - cz) > R) continue; tnet.addSegment(p[0], p[1], h.pts[i + 1][0], h.pts[i + 1][1], { kind: KIND.highway, year: h.year, until: 1e9, y0: h.road[i], y1: h.road[i + 1] }); km += 0.015; } }
    const n = Math.min(CAP * 3, Math.round(perKm(y) * km));
    const horses = y < 1930, slow = y < 1905;
    const topt = { cars: n, seed: Math.round(cx + cz) & 1023, limit: a => (slow ? [1.6, 2.2, 2.4, 2.4] : [8, 11, 14, 24])[a.kind] ?? 11 };
    traffic = transport ? transport.makeTraffic(tnet, { ...topt, centre: [cx, cz], radius: R }) : n ? createTraffic(tnet, topt) : null;   // the junctions' controls
    const mix = MIX(y), tot = mix.reduce((s, m) => s + m[1], 0);
    cars = (traffic?.cars ?? []).map((c, i) => { let r = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * tot, type = mix[0][0]; for (const [t, w] of mix) { if (r < w) { type = t; break; } r -= w; } const p2 = ((Math.sin(i * 3.17) * 999) % 1 + 1) % 1; return { c, type, paint: paintFor(y, p2), metal: y > 1975 && p2 > 0.5 ? 0.6 : 0.1, seed: i % 16, roll: 0, horse: type === 'cart' || type === 'wagon' }; });
    void horses;
  }
  return {
    group,
    get count() { return cars.length; },
    update(dt, camera, show = true) {
      const y = U.year.value;
      group.visible = show;
      if (!show) return;
      if ((camera.position.distanceTo(centre) > R * 0.45 || Math.abs(y - tYear) >= 4 || transport?.wantsReset?.()) && performance.now() - resetAt > 400) reset(camera, Math.round(y));   // a junction changed
      const cx = camera.position.x, cz = camera.position.z;
      // (cars more than 250 m off step every second frame, beyond 600 m every fourth: Daedala's level of detail)
      if (traffic) traffic.step(Math.min(dt, 0.1), { lod: { x: cx, z: cz, near: 250, far: 600 } });
      for (const k of Object.values(kinds)) k.n = 0;
      horse.n = 0; carts.cart.n = carts.wagon.n = 0; far.n = 0;
      for (const car of transport ? cars.concat(transport.extraCars()) : cars) {   // its road vehicles drawn here too
        const c = car.c, d = Math.hypot(c.x - cx, c.z - cz), yy = carY(c);
        car.roll += c.v * dt;
        if (car.horse) {
          if (d > 600) continue;
          const H = horse; if (H.n >= CAP) continue;
          Q.setFromAxisAngle(UP, -c.yaw); V.set(c.x, yy - 0.12, c.z); M4.compose(V, Q, S);
          H.A.array.set([c.x, yy - 0.12, c.z, -c.yaw], H.n * 4); H.B.array.set([car.roll / 2.2, car.seed, 0, 0], H.n * 4); H.n++;
          const K = carts[car.type]; K.mesh.setMatrixAt(K.n++, M4);
          continue;
        }
        if (d < 160) {
          const K = kinds[car.type]; if (!K || K.n >= CAP) continue; const T = K.T, k = K.n++;
          Q.setFromAxisAngle(UP, -c.yaw); V.set(c.x, yy, c.z); M4.compose(V, Q, S); K.body.setMatrixAt(k, M4);
          K.A.paint.set(car.paint, k * 3); K.A.metal[k] = car.metal; K.A.seed[k] = car.seed;
          const spin = new THREE.Quaternion().setFromAxisAngle(Z, -car.roll / T.R), axles = car.type === 'bus' || car.type === 'lorry' ? [[1, 1], [1, -1], [-1, 1], [-1, -1], [-0.6, 1], [-0.6, -1]] : [[1, 1], [1, -1], [-1, 1], [-1, -1]];
          axles.forEach(([fx, fz], w) => { const p = new THREE.Vector3(fx * T.wb, T.R, fz * (T.W / 2 - 0.13)).applyQuaternion(Q).add(V); K.wheels.setMatrixAt(k * axles.length + w, M4.compose(p, Q.clone().multiply(spin), S)); });
        } else if (d < 1100 && far.n < 1200) {
          const T = TYPES[car.type] ?? TYPES.hatch; Q.setFromAxisAngle(UP, -c.yaw); V.set(c.x, yy, c.z); S.set(T.L / 4.2, (T.top.reduce((m, t) => Math.max(m, t[1]), 0)) / 1.55, T.W / 1.75); far.mesh.setMatrixAt(far.n, M4.compose(V, Q, S)); S.set(1, 1, 1);
          far.col.setXYZ(far.n, ...car.paint); far.n++;
        }
      }
      for (const K of Object.values(kinds)) { K.body.count = K.n; K.wheels.count = K.n * (K.T === TYPES.bus || K.T === TYPES.lorry ? 6 : 4); sendInstances(K.n, K.body.instanceMatrix); sendInstances(K.wheels.count, K.wheels.instanceMatrix); for (const a of Object.values(K.body.geometry.attributes)) if (a.isInstancedBufferAttribute) sendInstances(K.n, a); }
      horse.mesh.count = horse.n; horse.mesh.visible = horse.n > 0; sendInstances(horse.n, horse.A, horse.B);
      for (const K of Object.values(carts)) { K.mesh.count = K.n; sendInstances(K.n, K.mesh.instanceMatrix); }
      far.mesh.count = far.n; sendInstances(far.n, far.mesh.instanceMatrix, far.col);
    },
  };
}

// instance buffers sent to the GPU once when they change, only the instances in use
function sendInstances(n, ...attrs) { for (const a of attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n) * a.itemSize); a.needsUpdate = true; } }
