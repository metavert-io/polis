// Drawing the ships: the baked models (scenes/ships.ts: three levels each) as instanced meshes, one material for every
// ship (a palette by type and part, liveries for the steel ones), each instance placed by the fleet and floated on the
// world's own sea (Daedala's floatPose over the ocean the page draws, faded where the page fades the waves).
// The material: wooden hulls planked and tarred or oiled, coppered below the waterline in the age of sail; steel hulls
// painted, antifouling red below the waterline and a boot-top band, rust weeping from the plates; everything darker and
// glossier where the sea has wet it (the actual sea surface at each pixel, from the ocean's baked displacement), dim
// below it; windows lit at night, more on passenger ships.
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, positionWorld, vec3, vec4, float, int, ivec2, mix, step, smoothstep, select, hash, floor, fract, abs, max, min, texture, textureLoad, varying, mx_noise_float, uniform, sin } from 'three/tsl';
import { floatPose } from 'daedala/solvers/ocean';
import { TYPES, PART, FINISH } from './types.js';

export const NAMES = Object.keys(TYPES);
const TYPE_INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const NP = 18;   // palette slots per type: the 16 parts, then the bottom and the boot-top/band
const C = (r, g, b) => [r, g, b];
const FIN = { [FINISH.tar]: C(0.045, 0.04, 0.035), [FINISH.oak]: C(0.32, 0.22, 0.13), [FINISH.copper]: C(0.42, 0.24, 0.13), [FINISH.steelBlack]: C(0.035, 0.037, 0.04), [FINISH.steelGrey]: C(0.32, 0.34, 0.35), [FINISH.white]: C(0.78, 0.78, 0.75), [FINISH.red]: C(0.32, 0.06, 0.04), [FINISH.blue]: C(0.04, 0.09, 0.2), [FINISH.green]: C(0.06, 0.16, 0.1), [FINISH.grp]: C(0.86, 0.87, 0.86) };
// steel ships' liveries: topsides and funnels (invented lines' colours)
const LIV_HULL = [C(0.035, 0.037, 0.04), C(0.04, 0.09, 0.2), C(0.3, 0.32, 0.33), C(0.06, 0.15, 0.1), C(0.035, 0.037, 0.04), C(0.36, 0.08, 0.05), C(0.75, 0.75, 0.72), C(0.035, 0.037, 0.04)];
const LIV_FUN = [C(0.6, 0.35, 0.08), C(0.55, 0.06, 0.04), C(0.08, 0.16, 0.35), C(0.75, 0.72, 0.6), C(0.12, 0.3, 0.2), C(0.04, 0.04, 0.04), C(0.62, 0.48, 0.1), C(0.45, 0.05, 0.08)];
const BOXES = [C(0.5, 0.08, 0.05), C(0.08, 0.2, 0.45), C(0.12, 0.35, 0.2), C(0.65, 0.35, 0.06), C(0.4, 0.42, 0.42), C(0.75, 0.74, 0.7), C(0.35, 0.08, 0.1), C(0.08, 0.35, 0.38)];

function paletteOf(name) {
  const T = TYPES[name], wood = !!T.wood, modern = T.years[0] >= 1940, P = new Array(NP).fill(null).map(() => C(0.5, 0.5, 0.5));
  P[PART.hull] = FIN[T.finish?.[1] ?? FINISH.steelBlack];
  P[PART.deck] = wood || T.small ? C(0.42, 0.33, 0.22) : modern ? C(0.28, 0.32, 0.27) : C(0.36, 0.24, 0.17);
  P[PART.house] = wood ? C(0.36, 0.25, 0.15) : C(0.72, 0.68, 0.6);
  P[PART.funnel] = modern ? C(0.75, 0.75, 0.73) : C(0.6, 0.35, 0.08); P[PART.funnelTop] = C(0.03, 0.03, 0.03);
  P[PART.spar] = wood ? C(0.33, 0.24, 0.15) : modern ? C(0.8, 0.8, 0.78) : C(0.62, 0.5, 0.32);
  P[PART.glass] = C(0.04, 0.055, 0.07); P[PART.box] = C(0.5, 0.1, 0.05); P[PART.dark] = C(0.035, 0.033, 0.03);
  P[PART.boat] = modern ? C(0.85, 0.32, 0.05) : C(0.82, 0.8, 0.74); P[PART.rail] = wood ? C(0.3, 0.21, 0.13) : C(0.75, 0.74, 0.7);
  P[PART.wood] = C(0.4, 0.29, 0.17); P[PART.canvas] = C(0.74, 0.7, 0.6); P[PART.accent] = C(0.5, 0.07, 0.05);
  P[PART.hatch] = modern ? C(0.2, 0.25, 0.2) : C(0.17, 0.18, 0.13); P[PART.white] = C(0.84, 0.84, 0.81);
  P[16] = FIN[T.finish?.[0] ?? FINISH.red]; P[17] = T.boot ? C(0.035, 0.035, 0.04) : T.band ? C(0.75, 0.7, 0.55) : P[PART.hull];
  return P;
}
// flags per type: wood, a livery may repaint it, a boot-top, a painted band below the rail (old ships)
const flagsOf = name => { const T = TYPES[name]; return [T.wood ? 1 : 0, !T.wood && !T.small && T.years[0] < 1990 && T.role !== 'yacht' ? 1 : 0, T.boot ? 1 : 0, T.band ? 1 : 0]; };

// one material for every ship: the instance says which type (iA.x), its livery (iA.y), how much the sea's waves reach it
// there (iA.z) and its wear (iA.w); iB.x its lights (0..1, at night)
export function shipMaterial({ U, sea }) {
  // (the palettes in a small texture, sent once: uniform arrays would go up again with every mesh drawn)
  const W = 24, Ht = NAMES.length + 1, data = new Float32Array(W * Ht * 4);
  const put = (x, y, v) => data.set([v[0], v[1], v[2], v[3] ?? 1], (y * W + x) * 4);
  NAMES.forEach((n, t) => { paletteOf(n).forEach((c, k) => put(k, t, c)); put(18, t, flagsOf(n)); put(19, t, [0, 0, 0, 0]); });
  LIV_HULL.forEach((c, k) => put(k, NAMES.length, c)); LIV_FUN.forEach((c, k) => put(8 + k, NAMES.length, c)); BOXES.forEach((c, k) => put(16 + k, NAMES.length, c));
  const tex = new THREE.DataTexture(data, W, Ht, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
  const at = (x, y) => textureLoad(tex, ivec2(x, y));
  const DECK = { set(k, v) { data[(k * W + 19) * 4] = v; tex.needsUpdate = true; } };
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0.02 });
  const ia = attribute('iA', 'vec4'), ib = attribute('iB', 'vec4'), part = floor(attribute('part', 'float').add(0.5)), P = positionGeometry;
  const ti = int(ia.x), fl = at(18, ti), deckY = at(19, ti).x, LR = NAMES.length;
  const pal = k => at(k, ti).rgb;
  let c = at(int(part), ti).rgb;
  // the hull: topsides (or a line's livery), a band below the rail, the boot-top, the bottom below the waterline
  const k8 = int(ia.y.mul(7.99)), top = mix(pal(PART.hull), at(k8, LR).rgb, fl.y);
  const yM = P.y, below = yM.lessThan(-0.03), boot = fl.z.greaterThan(0.5).and(yM.lessThan(0.5)), band = fl.w.greaterThan(0.5).and(yM.greaterThan(deckY.sub(1.5))).and(yM.lessThan(deckY.sub(0.85)));
  let hull = select(below, pal(16), select(boot, pal(17), select(band, pal(17), top)));
  // planks on wooden hulls (seams along the strakes), plates on steel ones (welded or riveted seams), rust weeping down
  const seam = select(fl.x.greaterThan(0.5), smoothstep(0.08, 0.0, abs(fract(yM.mul(3.2)).sub(0.5)).sub(0.42)).mul(0.35), smoothstep(0.03, 0.0, abs(fract(P.x.mul(0.18)).sub(0.5)).sub(0.47)).mul(0.25));
  const streak = smoothstep(0.35, 0.75, mx_noise_float(vec3(P.x.mul(1.1), yM.mul(0.06), P.z.mul(0.4)))).mul(smoothstep(-0.2, 1.2, yM)).mul(float(1).sub(fl.x)).mul(ia.w);
  hull = mix(hull.mul(float(1).sub(seam)), vec3(0.26, 0.12, 0.05), streak.mul(0.55));
  // grime and weed along the waterline
  hull = mix(hull, vec3(0.08, 0.09, 0.05), smoothstep(0.9, 0.0, abs(yM.sub(0.1))).mul(0.35).mul(ia.w.add(0.3)));
  const isHull = part.equal(PART.hull);
  c = select(isHull, hull, c);
  c = select(part.equal(PART.funnel), mix(pal(PART.funnel), at(k8.add(8), LR).rgb, fl.y), c);
  // containers: a colour per box (their bays 13.4 m apart, rows of 2.6, tiers of 2.6)
  const box = at(int(hash(floor(P.x.div(13.4)).add(floor(P.z.div(2.5)).mul(17.3)).add(floor(P.y.div(2.6)).mul(5.1)).add(ia.y.mul(31))).mul(7.99)).add(16), LR).rgb;
  c = select(part.equal(PART.box), box.mul(float(0.8).add(hash(floor(P.x.div(13.4)).mul(3.1)).mul(0.3))), c);
  // decks: planks along the ship on wooden decks
  c = select(part.equal(PART.deck).and(fl.x.greaterThan(0.5)), c.mul(float(0.85).add(step(0.08, fract(P.z.mul(5.5))).mul(0.15))), c);
  // the sea on it: wet (darker, glossier) to a little above the surface at each pixel, dim and green below it
  const disp = sea?.baked?.displacement, waveK = varying(ia.z, 'vShipWave');
  const surf = disp ? float(0).add(texture(disp, positionWorld.xz.div(512)).y.mul(waveK)) : float(0);
  const wet = smoothstep(surf.add(1.1), surf.add(0.05), positionWorld.y), under = smoothstep(surf, surf.sub(0.4), positionWorld.y);
  c = mix(c.mul(float(1).sub(wet.mul(0.4))), c.mul(vec3(0.35, 0.5, 0.45)), under.mul(0.7));
  m.colorNode = c;
  const isGlass = part.equal(PART.glass);
  m.roughnessNode = select(isGlass, float(0.12), select(isHull, mix(float(0.55), float(0.2), wet), select(part.equal(PART.box), float(0.5), float(0.72))));
  m.metalnessNode = select(isGlass, float(0.4), float(0.03));
  // lit windows at night: about half of them, warm, a few cool
  const win = hash(floor(P.x.mul(0.75)).add(floor(P.y.mul(0.5)).mul(13.7)).add(step(0, P.z).mul(7.3)).add(ia.y.mul(57)));
  m.emissiveNode = select(isGlass, mix(vec3(1.0, 0.72, 0.4), vec3(0.75, 0.85, 1.0), step(0.85, win)).mul(step(0.42, win)).mul(ib.x).mul(2.4), vec3(0));
  return { material: m, DECK };
}

// the models: three levels per type, as the bake wrote them
export async function loadShipModels(base = './data/ships/') {
  let manifest; try { const r = await fetch(base + 'manifest.json'); if (!r.ok) return null; manifest = await r.json(); } catch { return null; }
  const TYPES_ = { Float32Array, Int8Array, Uint8Array, Uint16Array, Uint32Array }, out = {};
  await Promise.all(Object.entries(manifest.types).map(async ([name, t]) => {
    if (!TYPES[name]) return;
    const buf = await (await fetch(base + t.file)).arrayBuffer(), A = {};
    for (const [k, v] of Object.entries(t.arrays)) A[k] = new TYPES_[v.type](buf, v.offset, v.length);
    const lods = [0, 1, 2].map(l => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(A[`p${l}`], 3));
      g.setAttribute('normal', new THREE.BufferAttribute(A[`n${l}`], 3, true));
      g.setAttribute('part', new THREE.BufferAttribute(Float32Array.from(A[`c${l}`]), 1));
      g.setIndex(new THREE.BufferAttribute(A[`i${l}`], 1));
      g.computeBoundingSphere();
      return g;
    });
    out[name] = { ...t, lods };
  }));
  return { manifest, models: out };
}

// instanced meshes for every type and level, a pool of instances each frame
export function createShipMeshes(models, material, group) {
  const meshes = {};
  for (const [name, M] of Object.entries(models)) {
    const T = TYPES[name], cap = T.role === 'yacht' ? 110 : T.role === 'fishing' ? 30 : 48;
    meshes[name] = M.lods.map((geo, l) => {
      const g = geo.clone(), iA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), iB = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      // (not DynamicDrawUsage: three's WebGPU renderer would send them whole on every render call; sent once a frame, the
      // instances in use)
      g.setAttribute('iA', iA); g.setAttribute('iB', iB);
      const mesh = new THREE.InstancedMesh(g, material, cap); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = l === 0; mesh.receiveShadow = l < 2; mesh.name = `ship-${name}-${l}`; mesh.visible = false;
      group.add(mesh);
      return { mesh, iA, iB, cap, n: 0 };
    });
  }
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YZX'), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  return {
    meshes,
    begin() { for (const L of Object.values(meshes)) for (const m of L) m.n = 0; },
    // one ship: its type, level, place, heading (radians from +x toward +z), pitch (bow up), roll (starboard down), look
    add(name, l, x, y, z, yaw, pitch, roll, look, lights) {
      const m = meshes[name]?.[l]; if (!m || m.n >= m.cap) return false;
      E.set(roll, -yaw, pitch); Q.setFromEuler(E); V.set(x, y, z); M4.compose(V, Q, S); m.mesh.setMatrixAt(m.n, M4);
      m.iA.array.set(look, m.n * 4); m.iB.array.set(lights, m.n * 4); m.n++; return true;
    },
    end() {
      for (const L of Object.values(meshes)) for (const m of L) {
        m.mesh.count = m.n; m.mesh.visible = m.n > 0; if (!m.n) continue;
        const im = m.mesh.instanceMatrix; im.clearUpdateRanges(); im.addUpdateRange(0, m.n * 16); im.needsUpdate = true;
        for (const a of [m.iA, m.iB]) { a.clearUpdateRanges(); a.addUpdateRange(0, m.n * 4); a.needsUpdate = true; }
      }
    },
    typeIndex: TYPE_INDEX,
  };
}

// how a ship floats here and now: the sea's waves as the page draws them (faded in shallow water and far off), the hull's
// heave, pitch and roll over its waterplane (more samples near the camera)
export function floatOn(sea, world, ship, x, z, yaw, camX, camZ, dCam) {
  if (!sea?.ocean) return { y: 0, pitch: 0, roll: 0, waveK: 0 };
  const w = world.waterAt(x, z);
  if (w.kind === 'river') return { y: w.level, pitch: 0, roll: 0, waveK: 0 };
  const depth = w.kind ? w.depth : 0;
  const kFar = 1 - smoothstepJS(4000, 30000, Math.hypot(x - camX, z - camZ)), waveK = smoothstepJS(0.2, 4, depth) * kFar;
  const t = sea.time, lvl = sea.level ?? 0;
  if (waveK < 0.01 || dCam > 6000) return { y: lvl, pitch: 0, roll: 0, waveK };
  const h = (px, pz) => sea.ocean.displacement(px, pz, t)[1] * waveK;
  const samples = dCam < 1500 ? [3, 2] : [2, 1];
  const p = floatPose(h, x, z, yaw, { length: ship.L * 0.92, beam: ship.B * 0.9, samples });
  return { y: lvl + p.y, pitch: p.pitch, roll: p.roll, waveK };
}
const smoothstepJS = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
