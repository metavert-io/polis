// The baked trees (scenes/trees.ts: Daedala's conifer presets and space colonisation), as instanced meshes: each variant's
// bark, and its foliage as cards (quads along each spray or twig, facing out of the crown) cut from a leaf atlas drawn here
// (needle sprays for the conifers, leaf clusters for the broadleaves). Two levels: near, half the cards; farther (from
// 50 m), a sixth of them, twice the size. Beyond, impostors (render/vegetation.js).
import * as THREE from 'three/webgpu';
import { Fn, attribute, uv, vec2, vec3, vec4, float, texture, mix, smoothstep, normalize, normalWorld, transformNormalToView, positionLocal, positionWorld, cameraPosition, time, sin, instanceIndex, fract, dot, max, pow, atan } from 'three/tsl';
import { noise2 } from './noise.js';

function atlas() {
  // two cells side by side: 0 a needle spray, 1 a cluster of broad leaves; RGB a little variation, A the shape
  const S = 512, c = document.createElement('canvas'); c.width = S * 2; c.height = S; const g = c.getContext('2d');
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // spray: a central shoot with side shoots, each with needles both sides
  g.lineCap = 'round';
  const shoot = (x0, y0, ang, len, w) => {
    const x1 = x0 + Math.cos(ang) * len, y1 = y0 + Math.sin(ang) * len;
    g.strokeStyle = 'rgba(70,55,35,1)'; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    for (let t = 0.05; t < 1; t += 0.035) { const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, nl = len * 0.11 * (1 - t * 0.6); for (const s of [-1, 1]) { const a = ang + s * (1.0 + rnd() * 0.3); const sh = 120 + rnd() * 70; g.strokeStyle = `rgba(${sh * 0.55 | 0},${sh | 0},${sh * 0.5 | 0},1)`; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * nl, y + Math.sin(a) * nl); g.stroke(); } }
  };
  const mid = -Math.PI / 2; shoot(S / 2, S * 0.97, mid, S * 0.9, 5);
  for (let k = 0; k < 9; k++) { const t = 0.12 + k * 0.09, y = S * 0.97 - S * 0.9 * t; for (const s of [-1, 1]) shoot(S / 2, y, mid + s * (0.75 + rnd() * 0.25), S * 0.38 * (1 - t * 0.6), 3); }
  // leaf cluster: overlapping ovate leaves on short stalks round the cell
  for (let k = 0; k < 70; k++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * S * 0.4, x = S + S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r * 0.9, rot = rnd() * Math.PI, L = S * (0.08 + rnd() * 0.05);
    const sh = 0.75 + rnd() * 0.5; g.save(); g.translate(x, y); g.rotate(rot);
    g.fillStyle = `rgba(${95 * sh | 0},${150 * sh | 0},${70 * sh | 0},1)`; g.beginPath(); g.ellipse(0, 0, L, L * 0.48, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `rgba(${60 * sh | 0},${100 * sh | 0},${45 * sh | 0},1)`; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.stroke(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function cardGeometry(A, keep = 1, grow = 1) {
  const n = A.cSize.length, idx = [];
  const pos = [], nor = [], nc = [], uvs = [], dep = [], cell = [];
  for (let i = 0; i < n; i += keep) {
    const P = A.cP.subarray(i * 3, i * 3 + 3), X = A.cAxis.subarray(i * 3, i * 3 + 3), N = A.cN.subarray(i * 3, i * 3 + 3), L = A.cSize[i] * grow, W = L * 0.75;
    let sx = X[1] * N[2] - X[2] * N[1], sy = X[2] * N[0] - X[0] * N[2], sz = X[0] * N[1] - X[1] * N[0]; const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const b = pos.length / 3;
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      pos.push(P[0] + sx * W / 2 * u + X[0] * L * v, P[1] + sy * W / 2 * u + X[1] * L * v, P[2] + sz * W / 2 * u + X[2] * L * v);
      // (the normal is mostly the crown's own there, so the crown shades as one mass; in 'normal' so the instance turns it too)
      const cx = A.cNc[i * 3] * 0.75 + N[0] * 0.25, cy = A.cNc[i * 3 + 1] * 0.75 + N[1] * 0.25, cz = A.cNc[i * 3 + 2] * 0.75 + N[2] * 0.25, cl = Math.hypot(cx, cy, cz) || 1;
      nor.push(cx / cl, cy / cl, cz / cl); nc.push(A.cNc[i * 3], A.cNc[i * 3 + 1], A.cNc[i * 3 + 2]); uvs.push((u + 1) / 2, v); dep.push(A.cDepth[i]);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('nc', new THREE.Float32BufferAttribute(nc, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('depth', new THREE.Float32BufferAttribute(dep, 1));
  g.setIndex(idx); g.computeBoundingSphere();
  return g;
}

export async function loadTrees(base = './data/trees/') {
  let manifest;
  try { const res = await fetch(base + 'manifest.json'); if (!res.ok) return null; manifest = await res.json(); } catch { return null; }   // (not baked yet)
  const TYPES = { Float32Array, Uint32Array };
  const out = {};
  await Promise.all(Object.entries(manifest.variants).map(async ([name, v]) => {
    const buf = await (await fetch(base + v.file)).arrayBuffer();
    const A = Object.fromEntries(Object.entries(v.arrays).map(([k, a]) => [k, new TYPES[a.type](buf, a.offset, a.length)]));
    const wood = new THREE.BufferGeometry(); wood.setAttribute('position', new THREE.BufferAttribute(A.position, 3)); wood.setAttribute('normal', new THREE.BufferAttribute(A.normal, 3)); wood.setIndex(new THREE.BufferAttribute(A.index, 1)); wood.computeBoundingSphere();
    // (cardsMid: a tenth of the cards, larger: the city's street trees use it for their middle distance)
    out[name] = { ...v, wood, cards: cardGeometry(A, 2, 1.35), cardsLow: cardGeometry(A, 6, 2.1), cardsMid: cardGeometry(A, 10, 2.8) };
  }));
  return out;
}

// the two materials every variant shares: bark, and foliage (cell 0 needles, 1 leaves)
export function treeMaterials(U) {
  const tex = atlas();
  const sway = (k) => { const ph = float(instanceIndex).mul(1.37), h = positionLocal.y; return vec3(sin(time.mul(1.1).add(ph)), 0, sin(time.mul(0.85).add(ph.mul(1.7)))).mul(h.mul(h).mul(k)); };
  // bark: furrowed (streaks round and along each limb), lighter where it faces the sky, a little moss on the damp side
  const bark = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
  bark.colorNode = Fn(() => {
    const p = positionLocal, a = atan(p.z, p.x), fur = noise2(a.mul(5), p.y.mul(2.2), 41).mul(0.5).add(0.5), fine = noise2(a.mul(19), p.y.mul(9), 42).mul(0.5).add(0.5);
    const base = mix(vec3(0.07, 0.055, 0.04), vec3(0.2, 0.17, 0.13), fur.mul(0.7).add(fine.mul(0.3)));
    const moss = smoothstep(0.35, 0.85, noise2(p.x.mul(3), p.y.mul(0.8), 43).mul(0.5).add(0.5)).mul(smoothstep(0.2, -0.3, normalWorld.x.add(normalWorld.z))).mul(0.45);
    return vec4(mix(base, vec3(0.16, 0.22, 0.08), moss), 1);
  })();
  const leaves = cell => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, side: THREE.DoubleSide, alphaTest: 0.5 });
    const t = texture(tex, vec2(uv().x.mul(0.5).add(cell * 0.5), uv().y));
    const tint = attribute('tint', 'vec3'), depth = attribute('depth', 'float');
    m.colorNode = Fn(() => {
      // the crown's mass: darker inside (depth) and underneath, a little lighter where it faces up
      const up = normalWorld.y.mul(0.5).add(0.5);
      return vec4(t.rgb.mul(tint).mul(1.45).mul(up.mul(0.45).add(0.6)).mul(float(1).sub(depth.mul(0.55))), t.a);
    })();
    m.opacityNode = t.a;
    // light through the leaves: a little always, and a glow where the eye looks toward the sun through them
    if (U?.sunLight) { const v = normalize(positionWorld.sub(cameraPosition)), back = pow(max(dot(v, U.sunDir), 0), 3); m.emissiveNode = t.rgb.mul(tint).mul(U.sunLight).mul(back.mul(0.3).add(0.04)).mul(float(1).sub(U.night)); }
    return m;
  };
  return { bark, needles: leaves(0), leaves: leaves(1), texture: tex };
}
