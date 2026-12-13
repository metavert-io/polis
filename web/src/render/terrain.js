// The ground, drawn from GPU buffers on the world's grid: a CDLOD quadtree (Strugar 2009) of instanced 64 x 64 patches from
// the whole region down to 1 m quads near the camera, each vertex morphing toward the coarser level before it hands over (no
// cracks; skirts as a second guard). Heights: Catmull-Rom over the grid plus the fine detail of world/detail.js (the TSL twin
// here), plus the city's levelled ground. During deep time the buffers are filled each frame from the solver's own.
//   createTerrain(renderer, { grid, sun... }) -> { mesh, U, buffers, setPack(pack), syncDeep(sp), update(camera), heightAt? }
import * as THREE from 'three/webgpu';
import { Fn, If, float, int, vec2, vec3, vec4, uniform, instancedArray, instanceIndex, attribute, positionLocal, positionWorld, cameraPosition,
  clamp, max, min, mix, smoothstep, fract, floor, length, normalize, abs, select, sqrt, log, exp, pow, dot, cross, transformNormalToView, varying, texture, sin, cos, dFdx, dFdy, mat4 } from 'three/tsl';
import { noise2, fbm2, fbm2d, fbm2dPart } from './noise.js';
import { noiseTexture, noise4, untiled, untiledWith, heightBlend, aaStep, aaSquare, categoryWeights, smoothEdge } from 'daedala/nodes/ground';
import { DETAIL_SEED } from '../world/detail.js';
import { selectNodes, patchGeometry, createHeightBounds } from 'daedala/nodes/terrain';

export const PATCH = 64;

export function createTerrain(renderer, { grid, textures, canopyLight = null }) {
  const { nx, nz, dx } = grid, [ox, oz] = grid.origin, N = nx * nz;
  const hDisp = instancedArray(N, 'float'), nrm = instancedArray(N, 'vec4');
  // beyond the region: a coarse grid (seed.outerWorld) blended in across the first 1.5 km outside the edge
  // river channels (world/channels.js): per cell the nearest river segment, per segment its line, levels, half-widths, depths
  const MAXSEG = 30000, cellSeg = instancedArray(new Float32Array(N).fill(-1), 'float'), segBuf = instancedArray(MAXSEG * 3, 'vec4');
  // the city's levelled ground (its groundEdits): target height and weight on the city's own grid (at most 2048^2)
  const EMAX = 2048 * 2048, editBuf = instancedArray(EMAX, 'vec2'), E = { on: uniform(0), nx: uniform(1, 'int'), nz: uniform(1, 'int'), dx: uniform(1), ox: uniform(0), oz: uniform(0) };
  const ON = 512, outerBuf = instancedArray(ON * ON, 'float'), OS = grid.nx * grid.dx * 12, odx = OS / ON;
  const surf = instancedArray(N, 'vec4'), cls = instancedArray(N, 'vec4'), ovl = instancedArray(N, 'vec4');
  // the city's land cover (its landCover: its own grid, at most 2048^2, codes 1 field .. 8 street; 0 none)
  const CMAX = 2048 * 2048, coverBuf = instancedArray(CMAX, 'float'), CV = { on: uniform(0), nx: uniform(1, 'int'), nz: uniform(1, 'int'), dx: uniform(10), ox: uniform(0), oz: uniform(0) };
  const coverAt = xz => { const i = floor(xz.x.sub(CV.ox).div(CV.dx)), k = floor(xz.y.sub(CV.oz).div(CV.dx)), inside = i.greaterThanEqual(0).and(k.greaterThanEqual(0)).and(i.lessThan(float(CV.nx))).and(k.lessThan(float(CV.nz))).and(CV.on.greaterThan(0.5));
    return select(inside, coverBuf.element(clamp(int(k), 0, CV.nz.sub(1)).mul(CV.nx).add(clamp(int(i), 0, CV.nx.sub(1)))), float(0)); };
  const U = {
    mode: uniform(0),            // 0 deep time, 1 the finished world
    sea: uniform(0), lodK: uniform(2.2), camPos: uniform(new THREE.Vector3()),
    overlay: uniform(0), overlayMix: uniform(0), iceShow: uniform(1), detail: uniform(1), seed: uniform(1),
    sunDir: uniform(new THREE.Vector3(0.4, 0.8, 0.3)), night: uniform(0), riverShow: uniform(1),
    town: uniform(new THREE.Vector3(0, 0, 0)),   // (x, z, radius) of the town: farmland round it
    ela: uniform(5000),   // deep time's snowline (the glaciers' equilibrium line, m): snow lies a few hundred metres below it
    canopyLight: canopyLight ?? uniform(new THREE.Color(0, 0, 0)),   // light through and off the leaves onto the floor under trees
  };
  // ---- sampling helpers (cell centres; clamped at the edges)
  const cellOf = (i, k) => clamp(int(k), 0, nz - 1).mul(nx).add(clamp(int(i), 0, nx - 1));
  const gridF = xz => vec2(xz.x.sub(ox).div(dx).sub(0.5), xz.y.sub(oz).div(dx).sub(0.5));
  const bilinear = (buf, xz, comp) => {
    const f = gridF(xz), i = floor(f.x), k = floor(f.y), u = f.x.sub(i), v = f.y.sub(k);
    const g = (a, b) => { const e = buf.element(cellOf(i.add(a), k.add(b))); return comp ? e[comp] : e; };
    return mix(mix(g(0, 0), g(1, 0), u), mix(g(0, 1), g(1, 1), u), v);
  };
  const crW = t => [t.negate().add(2).mul(t).sub(1).mul(t).div(2), t.mul(3).sub(5).mul(t).mul(t).add(2).div(2), t.mul(-3).add(4).mul(t).add(1).mul(t).div(2), t.sub(1).mul(t).mul(t).div(2)];
  const catmull = (buf, xz) => {
    const f = gridF(xz), i = floor(f.x), k = floor(f.y), wx = crW(f.x.sub(i)), wz = crW(f.y.sub(k));
    let s = float(0);
    for (let b = 0; b < 4; b++) { let r = float(0); for (let a = 0; a < 4; a++) r = r.add(buf.element(cellOf(i.add(a - 1), k.add(b - 1))).mul(wx[a])); s = s.add(r.mul(wz[b])); }
    return s;
  };
  // the fine detail (world/detail.js): its strength from slope, alluvium and water
  const detailAt = (xz, sf) => {
    const amp = float(0.35).add(smoothstep(0.12, 0.8, sf.x).mul(5.5)).mul(float(1).sub(smoothstep(0.3, 2.5, sf.y).mul(0.85))).mul(float(1).sub(sf.z));
    const n = fbm2(xz.x.div(170), xz.y.div(170), DETAIL_SEED, 5).add(fbm2(xz.x.div(23), xz.y.div(23), DETAIL_SEED + 9, 2).mul(0.18));
    return amp.mul(n).mul(U.detail).mul(U.mode);
  };
  const half = nx * dx / 2;
  const outside = xz => max(max(abs(xz.x), abs(xz.y)).sub(half), 0);
  // the region hands over to the land beyond over its last 1.2 km (inside it: the outer grid there is the region's own,
  // averaged, so the seam is a blur of the same land, not an edge)
  const beyond = xz => smoothstep(-1200, 0, max(abs(xz.x), abs(xz.y)).sub(half));
  const outerAt = xz => {
    const fx = xz.x.add(OS / 2).div(odx).sub(0.5), fz = xz.y.add(OS / 2).div(odx).sub(0.5), i = floor(fx), k = floor(fz), u = fx.sub(i), v = fz.sub(k);
    const c = (a, b) => outerBuf.element(clamp(int(k.add(b)), 0, ON - 1).mul(ON).add(clamp(int(i.add(a)), 0, ON - 1)));
    return mix(mix(c(0, 0), c(1, 0), u), mix(c(0, 1), c(1, 1), u), v);
  };
  // the far land's own relief, finer than its grid: hills and valleys from noise, none under the sea
  // (rising from nothing over the first 3 km past the edge: the region's own land, and lakes carried on past it, stay as
  // they are where they meet)
  const outerDetail = xz => { const o = outerAt(xz); return o.add(fbm2(xz.x.div(1400), xz.y.div(1400), 77, 5).mul(60).add(fbm2(xz.x.div(300), xz.y.div(300), 78, 3).mul(9)).mul(smoothstep(0, 60, o)).mul(smoothstep(0, 3000, outside(xz)))); };
  // its slope (for the normal): the outer grid's within its cell, the noise's analytic (one evaluation each, not four)
  const outerSlope = xz => {
    const fx = xz.x.add(OS / 2).div(odx).sub(0.5), fz = xz.y.add(OS / 2).div(odx).sub(0.5), i = floor(fx), k = floor(fz), u = fx.sub(i), v = fz.sub(k);
    const c = (a, b) => outerBuf.element(clamp(int(k.add(b)), 0, ON - 1).mul(ON).add(clamp(int(i.add(a)), 0, ON - 1)));
    const c00 = c(0, 0), c10 = c(1, 0), c01 = c(0, 1), c11 = c(1, 1), o = mix(mix(c00, c10, u), mix(c01, c11, u), v);
    const go = vec2(mix(c10.sub(c00), c11.sub(c01), v), mix(c01.sub(c00), c11.sub(c10), u)).div(odx);
    const a = fbm2d(xz.x.div(1400), xz.y.div(1400), 77, 5), b = fbm2d(xz.x.div(300), xz.y.div(300), 78, 3);
    return go.add(a.yz.mul(60 / 1400).add(b.yz.mul(9 / 300)).mul(smoothstep(0, 60, o)).mul(smoothstep(0, 3000, outside(xz))));
  };
  // the nearest river segment's water at a point: (distance from its bank, + outside; its water level; 1 if there is one)
  const riverAt = xz => {
    const f = gridF(xz), sid = cellSeg.element(cellOf(f.x.round(), f.y.round())), b = int(max(sid, 0)).mul(3);
    const A = segBuf.element(b), B = segBuf.element(b.add(1));
    const e = A.zw.sub(A.xy), t = clamp(dot(xz.sub(A.xy), e).div(max(dot(e, e), 1e-6)), 0, 1), d = length(xz.sub(A.xy).sub(e.mul(t)));
    return vec3(d.sub(mix(B.z, B.w, t)), mix(B.x, B.y, t), select(sid.greaterThanEqual(0).and(U.mode.greaterThan(0.5)), float(1), float(0)));
  };
  const carveAt = (xz, h) => {
    const f = gridF(xz), sid = cellSeg.element(cellOf(f.x.round(), f.y.round())), b = int(max(sid, 0)).mul(3);
    const A = segBuf.element(b), B = segBuf.element(b.add(1)), C = segBuf.element(b.add(2));
    const e = A.zw.sub(A.xy), t = clamp(dot(xz.sub(A.xy), e).div(max(dot(e, e), 1e-6)), 0, 1), d = length(xz.sub(A.xy).sub(e.mul(t)));
    const y = mix(B.x, B.y, t), halfW = mix(B.z, B.w, t), dep = mix(C.x, C.y, t), u = min(d.div(halfW), 1);
    const cut = select(d.lessThan(halfW), y.sub(dep.mul(float(1).sub(u.mul(u)))), y.add(0.15).add(d.sub(halfW).mul(0.35)));
    return select(sid.greaterThanEqual(0).and(U.mode.greaterThan(0.5)), min(h, cut), h);
  };
  const editAt = xz => {
    const fx = xz.x.sub(E.ox).div(E.dx).sub(0.5), fz = xz.y.sub(E.oz).div(E.dx).sub(0.5), i = floor(fx), k = floor(fz), u = fx.sub(i), v = fz.sub(k);
    const c = (a, b) => editBuf.element(clamp(int(k).add(b), 0, E.nz.sub(1)).mul(E.nx).add(clamp(int(i).add(a), 0, E.nx.sub(1))));
    const inside = fx.greaterThanEqual(0).and(fz.greaterThanEqual(0)).and(fx.lessThan(float(E.nx).sub(1))).and(fz.lessThan(float(E.nz).sub(1)));
    const e = mix(mix(c(0, 0), c(1, 0), u), mix(c(0, 1), c(1, 1), u), v);
    return vec2(e.x, select(inside, e.y, float(0)).mul(E.on));
  };
  // (detailOn: a bool node, false for patches so coarse the metre detail would be lost between their vertices anyway)
  const heightAt = (xz, detailOn = null) => {
    const ed = editAt(xz);
    const det = detailOn ? Fn(() => { const d = float(0).toVar(); If(detailOn, () => { d.assign(detailAt(xz, bilinear(surf, xz))); }); return d; })() : detailAt(xz, bilinear(surf, xz));
    const inner = mix(carveAt(xz, catmull(hDisp, xz).add(det)), ed.x, clamp(ed.y, 0, 1));
    // (the far land's relief only where it shows: across the hand-over and beyond)
    // (during deep time the region rises and wears while the land beyond keeps its first shape: there the region's own
    // edge is carried out over 5 km into the far land, so the region never stands up as a block)
    return Fn(() => { const b = beyond(xz), h = inner.toVar(); If(b.greaterThan(0.001), () => {
      const far = outerDetail(xz), o = select(U.mode.lessThan(0.5), mix(bilinear(hDisp, xz), far, smoothstep(0, 5000, outside(xz))), far);
      h.assign(mix(inner, o, b)); }); return h; })();
  };

  // ---- normals of the grid (central differences), refreshed when the heights change
  const normalPass = Fn(() => {
    const i = int(instanceIndex).mod(nx), k = int(instanceIndex).div(nx);
    const hx = hDisp.element(cellOf(i.add(1), k)).sub(hDisp.element(cellOf(i.sub(1), k))), hz = hDisp.element(cellOf(i, k.add(1))).sub(hDisp.element(cellOf(i, k.sub(1))));
    const h0 = hDisp.element(instanceIndex), lap = hDisp.element(cellOf(i.add(1), k)).add(hDisp.element(cellOf(i.sub(1), k))).add(hDisp.element(cellOf(i, k.add(1)))).add(hDisp.element(cellOf(i, k.sub(1)))).sub(h0.mul(4));
    nrm.element(instanceIndex).assign(vec4(normalize(vec3(hx.negate(), 2 * dx, hz.negate())), lap.div(dx * dx)));
  })().compute(N);

  // ---- sun shadows of the relief: from each cell, march toward the sun over the grid; the steepest rise of the ground above
  //      the sun's line (over the distance) gives a soft edge (a mountain's shadow over the valley at golden hour)
  const shadowBuf = instancedArray(new Float32Array(N).fill(1), 'float');
  const shadowPass = Fn(() => {
    const i = int(instanceIndex).mod(nx), k = int(instanceIndex).div(nx), h0 = hDisp.element(instanceIndex).add(2);
    const sd = U.sunDir, horiz = max(length(sd.xz), 1e-4), dir = sd.xz.div(horiz), tanAlt = sd.y.div(horiz);
    const worst = float(-1e9).toVar(), t = float(dx).toVar();
    for (let s = 0; s < 56; s++) {
      const x = float(i).add(0.5).mul(dx).add(ox).add(dir.x.mul(t)), z = float(k).add(0.5).mul(dx).add(oz).add(dir.y.mul(t));
      const hh = bilinear(hDisp, vec2(x, z));
      worst.assign(max(worst, hh.sub(h0.add(t.mul(tanAlt))).div(t)));
      t.mulAssign(1.115); t.addAssign(dx * 0.5);
    }
    // worst > 0: something stands above the line to the sun; soft over a few hundredths of a radian
    shadowBuf.element(instanceIndex).assign(smoothstep(0.03, -0.01, worst).mul(smoothstep(-0.02, 0.06, sd.y)));
  })().compute(N);

  // ---- the patch: (P + 1)^2 grid vertices and a skirt round the edge (Daedala's terrain LOD)
  const P = PATCH, patch = patchGeometry(P);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(patch.position, 3));
  geo.setAttribute('guv', new THREE.BufferAttribute(patch.guv, 3));
  geo.setIndex(new THREE.BufferAttribute(patch.index, 1));
  const MAXN = 2500, nodeArr = new Float32Array(MAXN * 4), nodeAttr = new THREE.InstancedBufferAttribute(nodeArr, 4);
  // (not DynamicDrawUsage: three's WebGPU renderer sends such a buffer whole on every render call, shadow passes too)
  geo.setAttribute('inode', nodeAttr); geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  // ---- vertex: place, morph, lift
  const node = attribute('inode', 'vec4'), g = attribute('guv', 'vec3');
  const xz0 = node.xy.add(g.xy.div(P).mul(node.z));
  const hb = bilinear(hDisp, xz0);
  const d = length(vec3(xz0.x, hb, xz0.y).sub(U.camPos)), size = node.z;
  const morph = clamp(d.sub(size.mul(U.lodK).mul(1.6)).div(size.mul(U.lodK).mul(0.4)), 0, 1);
  const xz = xz0.sub(fract(g.xy.mul(0.5)).mul(2 / P).mul(size).mul(morph));
  const hFinal = heightAt(xz, size.lessThanEqual(1024));
  const skirt = g.z.mul(size.mul(0.03).add(2));
  const vXZ = varying(xz, 'vXZ');
  const vH = varying(hFinal, 'vH');
  // (the river's bank and level for the fragment: wet banks, the bed under the water)
  const vRiver = varying(riverAt(xz), 'vRiver');

  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  mat.positionNode = vec3(xz.x, hFinal.sub(skirt), xz.y);

  // ---- fragment
  const tex = textures;   // array textures, a layer a material: { color, normal, avg: { name: Color }, layer: { name: index } }
  // the photo-scanned materials as the shader blends them: their mean colours (tinted as the land wants them) give the
  // colour from afar; near, their textures, sampled so their tiles never show, give the detail as a ratio to that mean
  const MATS = ['grass', 'forest', 'rock', 'scree', 'sand', 'soil', 'gravel', 'snow'];
  const TINT = { grass: [0.85, 1.0, 0.7], forest: [0.85, 0.85, 0.85], rock: [0.82, 0.84, 0.86], sand: [1.08, 1.02, 0.9], snow: [1.05, 1.05, 1.05] };
  // (metres a tile near the camera; the far scale is six times that)
  const TILE = { grass: 1.7, forest: 2.4, rock: 5, scree: 3.5, sand: 2.5, soil: 2.6, gravel: 1.6, snow: 3 };
  const AV = Object.fromEntries(MATS.map(k => { const t = TINT[k] ?? [1, 1, 1], a = tex.avg[k]; return [k, vec3(a.r * t[0], a.g * t[1], a.b * t[2])]; }));
  const NT = noiseTexture({ size: 256, cells: 32, seed: 23 });
  const lum = c => dot(c, vec3(0.2126, 0.7152, 0.0722));
  // the fine detail's slope (world/detail.js's noise, its gradient analytic: one evaluation, not four)
  // (the fine octaves only within a kilometre: beyond, their slopes are finer than a pixel and only cost)
  const detailGrad = (xz, sf, camD) => {
    const amp = float(0.35).add(smoothstep(0.12, 0.8, sf.x).mul(5.5)).mul(float(1).sub(smoothstep(0.3, 2.5, sf.y).mul(0.85))).mul(float(1).sub(sf.z)).mul(U.detail).mul(U.mode);
    const g = fbm2dPart(xz.x.div(170), xz.y.div(170), DETAIL_SEED, 0, 3, 5).yz.div(170).toVar();
    If(camD.lessThan(1100), () => {
      const fine = fbm2dPart(xz.x.div(170), xz.y.div(170), DETAIL_SEED, 3, 5, 5).yz.div(170).add(fbm2d(xz.x.div(23), xz.y.div(23), DETAIL_SEED + 9, 2).yz.mul(0.18 / 23));
      g.addAssign(fine.mul(smoothstep(1100, 700, camD)));
    });
    return g.mul(amp);
  };
  // the ground's normal, once per pixel for both the colours and the lighting: the grid's; beyond the region the far land's
  // own (the region's grid would be stretched from its edge); within a few kilometres the fine detail's, from the same
  // noise the vertices carry (each only where it counts)
  const groundNormal = Fn(() => {
    const p = vXZ, camD = length(positionWorld.sub(cameraPosition)), ob = beyond(p), n = normalize(bilinear(nrm, p).xyz).toVar();
    If(ob.greaterThan(0.001), () => {
      const g = outerSlope(p), nOut = normalize(vec3(g.x.negate(), 1, g.y.negate()));
      n.assign(normalize(mix(n, nOut, ob)));
    });
    If(camD.lessThan(3200).and(ob.lessThan(0.999)), () => {
      const dh = detailGrad(p, bilinear(surf, p), camD);
      n.assign(normalize(n.add(vec3(dh.x.negate(), 0, dh.y.negate()).mul(smoothstep(3200, 1200, camD)).mul(float(1).sub(ob)))));
    });
    return n;
  });
  const gN = groundNormal();
  // the city's land cover, smooth: each class's share of the four 10 m cells round the point (codes 1 field, 2 pasture,
  // 3 garden, 4 yard, 5 park, 6 square, 7 built, 8 street)
  const coverCode = (i, k) => coverBuf.element(clamp(int(k), 0, CV.nz.sub(1)).mul(CV.nx).add(clamp(int(i), 0, CV.nx.sub(1))));
  const coverInside = xz => { const f = xz.sub(vec2(CV.ox, CV.oz)).div(CV.dx); return select(CV.on.greaterThan(0.5).and(f.x.greaterThan(1)).and(f.y.greaterThan(1)).and(f.x.lessThan(float(CV.nx).sub(1))).and(f.y.lessThan(float(CV.nz).sub(1))), float(1), float(0)); };
  // (streets and buildings are drawn over the ground: a thin lane or a house rasterised on the 10 m grid would punch a
  // stair-stepped hole in the field or garden round it, so the surfaces' shares are taken among the cells that are not
  // street or building)
  const coverShares = xz => {
    const w = categoryWeights(coverCode, xz.sub(vec2(CV.ox, CV.oz)).div(CV.dx).sub(0.5), { farm: [1, 2], pasture: [2], garden: [3], yard: [4], lawn: [3, 5], cleared: [1, 2, 4, 6, 7, 8], over: [7, 8] });
    const open = max(float(1).sub(w.over), 0.25);
    return { farm: w.farm.div(open), pasture: w.pasture.div(open), garden: w.garden.div(open), yard: w.yard.div(open), lawn: w.lawn.div(open), cleared: w.cleared };
  };
  // a material's colour near the camera: its texture at two scales (untiled), tinted as its mean is; and its normal map
  const sampleMat = (k, i, p, dpx, dpy, nearK) => {
    const T = TILE[k], t = TINT[k] ?? [1, 1, 1], layer = tex.layer[k];
    const far = untiled(tex.color, p.div(T * 6), { grad: [dpx.div(T * 6), dpy.div(T * 6)], seed: i + 1, layer }).color.rgb;
    const col = far.toVar(), nt = vec3(0, 0, 1).toVar();
    If(nearK.greaterThan(0.001), () => {
      const near = untiled(tex.color, p.div(T), { grad: [dpx.div(T), dpy.div(T)], seed: i + 11, layer });
      col.assign(mix(far, near.color.rgb, nearK));
      nt.assign(mix(vec3(0, 0, 1), untiledWith(tex.normal, near).xyz.mul(2).sub(1), nearK));
    });
    return [col.mul(vec3(...t)), nt];
  };
  const surface = Fn(() => {
    const p = vXZ, h = vH, sf0 = bilinear(surf, p), cl = bilinear(cls, p), nb = bilinear(nrm, p), ov = bilinear(ovl, p);
    const camD = length(positionWorld.sub(cameraPosition));
    const dpx = dFdx(p), dpy = dFdy(p), foot = max(length(dpx), length(dpy)).max(1e-3);
    // the shading's noise: four channels at each of six sizes, one texture sample each (in uniform flow: the texture's mips
    // fade each noise to its mean where it would be finer than a pixel, so nothing shimmers from afar)
    const nA = noise4(NT, p, 3.5), nB = noise4(NT, p.add(vec2(517, 211)), 11), nC = noise4(NT, p.add(vec2(-1300, 770)), 40);
    const nD = noise4(NT, p.add(vec2(2900, -4100)), 140), nE = noise4(NT, p.add(vec2(-7700, 3300)), 800), nF = noise4(NT, p.add(vec2(13000, 9000)), 3000);
    // the city's cover: shares sampled a few metres off by noise (so edges run like hedges and garden walls, not along the
    // 10 m grid), each cut at its wobbling half-way line, antialiased over the pixel
    const inCover = coverInside(p), cs = coverShares(p.add(nA.zw.mul(1.4)).add(nB.xy.mul(2.2))), wob = nA.x.mul(0.12);
    const edge = k => smoothEdge(cs[k].mul(inCover), wob);
    const isFarm = edge('farm'), isPasture = edge('pasture'), isGarden = edge('garden'), isYard = edge('yard'), isLawn = edge('lawn'), cleared = edge('cleared');
    const sf = vec4(sf0.xyz, sf0.w.mul(float(1).sub(cleared)));
    const N0 = gN;
    const slope = sqrt(max(float(1).sub(N0.y.mul(N0.y)), 0)).div(max(N0.y, 0.05));
    const alt = h.sub(U.sea), steep = smoothstep(0.55, 1.05, slope);
    // what each pixel is made of (weights of the eight materials: W0 grass, forest, rock, scree; W1 sand, soil, gravel, snow)
    // and its colour from afar; both follow every rule below together
    const c0 = vec3(0).toVar(), W0 = vec4(0).toVar(), W1 = vec4(0).toVar();
    const avgOf = (w0, w1) => AV.grass.mul(w0.x).add(AV.forest.mul(w0.y)).add(AV.rock.mul(w0.z)).add(AV.scree.mul(w0.w)).add(AV.sand.mul(w1.x)).add(AV.soil.mul(w1.y)).add(AV.gravel.mul(w1.z)).add(AV.snow.mul(w1.w));
    const toward = (colour, w0, w1, k) => { c0.assign(mix(c0, colour, k)); W0.assign(mix(W0, w0, k)); W1.assign(mix(W1, w1, k)); };
    // (biome shares: meadows, heath, open country, land that could be farmed)
    const bMeadow = float(0).toVar(), bHeath = float(0).toVar(), bOpen = float(0).toVar(), bFarmable = float(0).toVar();
    If(U.mode.lessThan(0.5), () => {
      // deep time: bare ground (sediment ochre, rock grey), the land as it would look then: woods and meadows low down,
      // thinning with height to scree, rock where steep
      const sed = smoothstep(0.3, 3.0, sf.y), hi = smoothstep(500, 1400, alt);
      const ws = sed.mul(0.8).mul(float(1).sub(hi)), wr = steep.mul(1.8);
      c0.assign(mix(mix(AV.grass.mul(0.75), vec3(0.09, 0.14, 0.07), 0.55), mix(AV.scree, vec3(0.46, 0.42, 0.36), 0.4), hi).add(mix(AV.grass, AV.sand, 0.25).mul(ws)).add(AV.rock.mul(0.9).mul(wr)).div(ws.add(wr).add(1)));
      W0.assign(vec4(1, 0, 0, 0));
    }).Else(() => {
      // biomes are categories: each of the four cells round the pixel gives its own colour and materials, and they are
      // blended (blending the codes would pass through the biomes numbered in between); the lookup wanders a few metres by
      // noise, so a biome's edge runs as such edges do and not along the 20 m grid
      const pw = p.add(nB.zw.mul(6)).add(nC.xy.mul(9)), f = gridF(pw), i0 = floor(f.x), k0 = floor(f.y), u = f.x.sub(i0), v = f.y.sub(k0), veg = sf.w;
      const corner = (a, b, wt) => {
        const c = cls.element(cellOf(i0.add(a), k0.add(b))).x.round(), is = q => select(c.equal(q), float(1), float(0));
        const woods = is(4).add(is(5)).add(is(6)).add(is(7));
        const w0 = vec4(is(3).add(is(9)).add(woods.mul(float(1).sub(veg))).add(is(2).mul(0.65)).add(is(8).mul(0.7)).add(is(10).mul(0.5)), woods.mul(veg), 0, is(8).mul(0.3).add(is(10).mul(0.5)).add(is(11)));
        const w1 = vec4(is(1), is(2).mul(0.35), is(0), is(12));
        const tint = mix(vec3(1), vec3(0.85, 0.9, 0.75), is(2)).mul(mix(vec3(1), vec3(0.95, 0.9, 0.8), is(8)));
        c0.addAssign(avgOf(w0, w1).mul(tint).mul(wt)); W0.addAssign(w0.mul(wt)); W1.addAssign(w1.mul(wt));
        bMeadow.addAssign(is(3).mul(wt)); bHeath.addAssign(is(8).mul(wt)); bOpen.addAssign(is(3).add(is(8)).add(is(9)).mul(wt));
        bFarmable.addAssign(is(3).add(is(4)).add(is(5)).add(is(9)).add(is(2)).mul(wt));
      };
      corner(0, 0, float(1).sub(u).mul(float(1).sub(v))); corner(1, 0, u.mul(float(1).sub(v))); corner(0, 1, float(1).sub(u).mul(v)); corner(1, 1, u.mul(v));
      // river gravel, and rock where it is steep (blended as weights, as before)
      const wg = smoothstep(2.6, 3, cl.y).mul(2), wr = steep.mul(2.0).mul(smoothstep(11.5, 11.0, cl.x)), tot = float(1).add(wg).add(wr);
      c0.assign(c0.add(AV.gravel.mul(wg)).add(AV.rock.mul(wr)).div(tot));
      W0.assign(W0.add(vec4(0, 0, wr, 0)).div(tot)); W1.assign(W1.add(vec4(0, 0, wg, 0)).div(tot));
    });
    // the land's own variety, seen from afar: drier and greener patches, darker damp hollows, sunburnt south slopes
    If(U.mode.greaterThan(0.5), () => {
      const big = nE.x.add(nF.x.mul(0.5)).mul(0.8), mid = nD.x;
      const dry = smoothstep(-0.2, 0.5, big.add(mid.mul(0.3))).mul(smoothstep(1800, 700, ov.x.mul(3000)));
      c0.assign(c0.mul(mix(vec3(1), vec3(1.18, 1.08, 0.78), dry.mul(0.55))).mul(mid.mul(0.12).add(0.97)));
      c0.assign(c0.mul(mix(float(1), float(0.82), smoothstep(0.02, 0.12, nb.w.mul(dx)))));
      // aspect: south-facing slopes (+z) drier and paler, north-facing greener and darker
      c0.assign(c0.mul(mix(vec3(0.92, 0.96, 0.9), vec3(1.08, 1.03, 0.88), smoothstep(-0.25, 0.25, N0.z.div(max(slope, 0.05)).mul(smoothstep(0.03, 0.2, slope))))));
      // steep grass breaks open into rock and scree in patches
      toward(mix(AV.rock, AV.scree, 0.5), vec4(0, 0, 0.5, 0.5), vec4(0), smoothstep(0.45, 0.75, slope.add(nC.y.mul(0.25))).mul(smoothstep(11.5, 10.5, cl.x)).mul(0.8));
      // open country from the air: meadows (hay and pasture in patches), heath in its purples and browns, and scrub (dark
      // olive bushes over grassland and heath)
      const big2 = nE.y;
      c0.assign(mix(c0, mix(vec3(0.27, 0.4, 0.14), vec3(0.55, 0.5, 0.27), smoothstep(-0.1, 0.5, big2)), bMeadow.mul(0.35).mul(smoothstep(0.35, 0.05, sf.w))));
      toward(mix(vec3(0.3, 0.22, 0.24), vec3(0.38, 0.3, 0.18), smoothstep(-0.3, 0.3, big2)), vec4(0.55, 0, 0, 0.15), vec4(0, 0.3, 0, 0), bHeath.mul(0.45));
      const scrub = smoothstep(0.35, 0.6, nB.y.add(nD.y.mul(0.5))).mul(bOpen);
      toward(vec3(0.09, 0.12, 0.06), vec4(0.4, 0.6, 0, 0), vec4(0), scrub.mul(0.6));
      // farmland: where the city says it farms (its land cover), else the fertile, flat, open lowland round
      // the town (its hinterland, out to three and a half times its radius, the best soil first), never in woods or on
      // the town's own ground: fields of different crops and states (a warped, turned grid of plots), hedgerows between
      // them with a tree here and there
      const fert = ov.w;
      const td = length(p.sub(U.town.xy)), hinter = smoothstep(U.town.z.mul(3.5), U.town.z.mul(1.2), td).mul(smoothstep(0.3, 0.55, fert.add(smoothstep(U.town.z.mul(2), U.town.z, td).mul(0.25))));
      // (where the city gives its cover, it decides: its fields and pasture are farmland, the rest is not)
      const covered = CV.on.greaterThan(0.5).and(length(p.sub(vec2(CV.ox, CV.oz).add(vec2(float(CV.nx), float(CV.nz)).mul(CV.dx).mul(0.5)))).lessThan(float(CV.nx).mul(CV.dx).mul(0.48)));
      const farm = select(covered, isFarm, hinter).mul(smoothstep(0.12, 0.05, slope)).mul(smoothstep(260, 120, alt))
        .mul(max(isFarm, smoothstep(0.45, 0.2, sf.w))).mul(max(bFarmable, isFarm)).mul(float(1).sub(smoothstep(0.6, 0.8, editAt(p).y)));
      If(farm.greaterThan(0.01), () => {
        const ang = nF.y.mul(1.2), ca = cos(ang), sa = sin(ang), w = nE.zw.mul(40);
        const qx = p.x.mul(ca).sub(p.y.mul(sa)).add(w.x), qz = p.x.mul(sa).add(p.y.mul(ca)).add(w.y);
        const cx = floor(qx.div(190)), cz = floor(qz.div(120)), fx = qx.div(190).sub(cx), fz = qz.div(120).sub(cz);
        const crop = fract(sin(cx.mul(12.9898).add(cz.mul(78.233))).mul(43758.5453));
        // pasture, wheat, barley, ploughed, young crops, rapeseed, hay and stubble (pasture where the city says pasture)
        const pick = mix(crop, float(0.1), isPasture);
        const fieldC = select(pick.lessThan(0.22), vec3(0.2, 0.36, 0.11), select(pick.lessThan(0.38), vec3(0.62, 0.53, 0.25), select(pick.lessThan(0.5), vec3(0.7, 0.64, 0.4), select(pick.lessThan(0.62), vec3(0.33, 0.24, 0.15),
          select(pick.lessThan(0.8), vec3(0.33, 0.46, 0.16), select(pick.lessThan(0.86), vec3(0.74, 0.68, 0.18), vec3(0.55, 0.5, 0.3)))))));
        const ploughed = select(pick.greaterThanEqual(0.5).and(pick.lessThan(0.62)), float(1), float(0));
        // rows in the crop, close up (each row a square wave, filtered to its share where a pixel holds several); a field's
        // own unevenness from the air
        const rows = aaSquare(qx.div(2.86), 0.45, foot.div(2.86)).sub(0.45).mul(0.16).mul(smoothstep(0.45, 0.12, foot)), patchy = nC.z.mul(0.08).add(1);
        // the hedges between plots and the odd tree in them: bands by distance to the plot's edge, filtered over the pixel
        // (a hedge thinner than a pixel is its share of the pixel, never a crawling line)
        // (a hedge 1.5 to 2.5 m each side of the boundary, broken now and then; a hedgerow tree's crown here and there, from
        // the air only: close up the trees themselves would have to stand there)
        const edgeD = min(min(fx, float(1).sub(fx)).mul(190), min(fz, float(1).sub(fz)).mul(120)), fw = max(foot, 0.25);
        const hedge = float(1).sub(aaStep(nC.y.mul(0.4).add(1.6), edgeD, fw)).mul(smoothstep(-0.8, -0.6, nC.w)).mul(0.8);
        const tree = float(1).sub(aaStep(5.0, edgeD, fw)).mul(smoothstep(0.62, 0.72, nB.z.mul(0.5).add(0.5))).mul(smoothstep(700, 1400, camD));
        const fcol = mix(mix(fieldC.mul(float(0.9).add(rows)).mul(patchy), vec3(0.09, 0.14, 0.05).mul(nA.z.mul(0.25).add(1)), hedge), vec3(0.05, 0.085, 0.035), tree);
        const fw0 = mix(vec4(float(1).sub(ploughed), 0, 0, 0), vec4(0.3, 0.7, 0, 0), max(hedge, tree)), fw1 = vec4(0, ploughed.mul(float(1).sub(max(hedge, tree))), 0, 0);
        toward(fcol, fw0, fw1, farm.mul(0.92));
      });
      // the city's gardens and parks (lawns, beds, a darker hedge here and there), its yards (beaten earth and gravel)
      const lawn = vec3(0.2, 0.34, 0.11).mul(nC.w.mul(0.1).add(1)), bedK = smoothstep(0.3, 0.6, nA.y).mul(isGarden);
      toward(mix(lawn, vec3(0.3, 0.24, 0.15), bedK), vec4(float(1).sub(bedK), 0, 0, 0), vec4(0, bedK, 0, 0), isLawn.mul(0.75));
      toward(mix(AV.soil, AV.gravel, 0.5).mul(0.85), vec4(0), vec4(0, 0.5, 0.5, 0), isYard.mul(0.6));
    });
    // beyond the region: grass and woods by noise, rock where steep
    const out = beyond(p);
    If(out.greaterThan(0.001), () => {
      // (woods by noise far off; near the edge, the region's own tree cover at its edge carried on, so the far land does
      // not show as a lighter rectangle)
      const edgeVeg = sf0.w, nearE = smoothstep(7000, 500, outside(p)).mul(U.mode);
      const woods = mix(smoothstep(-0.25, 0.35, nF.w.mul(0.7).add(nE.w.mul(0.3))), clamp(edgeVeg.mul(1.1).add(nF.z.mul(0.3)), 0, 1), nearE);
      const oc = mix(mix(AV.grass.mul(0.85), vec3(0.07, 0.115, 0.055), woods.mul(0.85)), AV.rock, steep);
      const ocd = select(U.mode.lessThan(0.5), mix(oc, vec3(0.09, 0.14, 0.07), 0.45), oc);
      toward(mix(ocd, AV.sand, smoothstep(6, 1, h)), vec4(float(1).sub(steep), 0, steep, 0), vec4(0), out);
    });
    // snow on the cold heights (from the temperature: the snowline), less on steep faces
    If(U.mode.greaterThan(0.5), () => { toward(AV.snow, vec4(0), vec4(0, 0, 0, 1), smoothstep(-2, -6, ov.y).mul(float(1).sub(steep.mul(0.7)))); });
    // forest from afar: a darker, rougher canopy colour by the tree cover
    If(U.mode.greaterThan(0.5), () => {
      const canopy = sf.w.mul(smoothstep(220, 700, camD));
      const crowns = nA.w.mul(0.5).add(0.5).mul(0.5).add(nC.x.mul(0.25).add(0.5));
      const conifer = smoothstep(5.5, 6.5, cl.x).mul(smoothstep(7.5, 6.5, cl.x));
      c0.assign(mix(c0, mix(vec3(0.07, 0.12, 0.05), vec3(0.05, 0.09, 0.06), conifer).mul(crowns.mul(0.6).add(0.7)), canopy.mul(0.85)));
    });
    // water's edges: the river's bed under its water (silt and gravel, dark), the banks wet for a little above the water,
    // the sea's shore wet below the swash line (darker, glossier)
    const wet = float(0).toVar();
    If(U.mode.greaterThan(0.5), () => {
      const off = vRiver.x, y = vRiver.y, has = vRiver.z.greaterThan(0.5);
      const bed = smoothstep(1.5, -1, off).mul(select(has, float(1), float(0))).mul(smoothstep(0.05, -0.15, h.sub(y)));
      toward(mix(AV.soil, AV.gravel, 0.45).mul(0.55), vec4(0), vec4(0, 0.55, 0.45, 0), bed.mul(0.85));
      const bank = smoothstep(0.9, 0.05, h.sub(y)).mul(smoothstep(16, 3, off)).mul(select(has, float(1), float(0)));
      const shore = smoothstep(1.3, 0.15, alt).mul(smoothstep(-3, -0.2, alt)).mul(float(1).sub(out));
      wet.assign(max(max(bank, bed), shore.mul(nC.z.mul(0.25).add(0.85))).clamp(0, 1));
    });
    // ---- near: the materials' textures, only those present (each through untiled(): no tile shows; two scales, the fine
    //      one and the normal maps close up), blended by their own relief (grass between stones, earth in the cracks)
    const detailK = smoothstep(2600, 1700, camD).mul(U.mode), nearK = smoothstep(150, 45, camD);
    const albedo = c0.toVar(), tn = vec3(0, 0, 1).toVar();
    If(detailK.greaterThan(0.001), () => {
      const ws = [W0.x, W0.y, W0.z, W0.w, W1.x, W1.y, W1.z, W1.w];
      const cols = [], nts = [];
      MATS.forEach((k, i) => {
        const c = AV[k].toVar(), n = vec3(0, 0, 1).toVar();
        If(ws[i].greaterThan(0.015), () => { const [sc, sn] = sampleMat(k, i, p, dpx, dpy, nearK); c.assign(sc); n.assign(sn); });
        cols.push(c); nts.push(n);
      });
      // (each material's relief from its own picture: brighter grains stand proud)
      const hb = heightBlend(ws.map((w, i) => ({ weight: w, height: lum(cols[i]).div(max(lum(AV[MATS[i]]), 1e-3)).mul(0.35) })), { depth: 0.12 });
      let mixS = vec3(0), avgMix = vec3(0), nMix = vec3(0);
      for (let i = 0; i < 8; i++) { mixS = mixS.add(cols[i].mul(hb[i])); avgMix = avgMix.add(AV[MATS[i]].mul(ws[i])); nMix = nMix.add(nts[i].mul(hb[i])); }
      const wsum = W0.dot(vec4(1)).add(W1.dot(vec4(1)));
      avgMix = avgMix.div(max(wsum, 1e-3));
      const rgb = mixS.div(max(avgMix, vec3(1e-3))), l = lum(mixS).div(max(lum(avgMix), 1e-3));
      const ratio = clamp(mix(vec3(l), rgb, 0.5), 0.2, 2.6);
      albedo.assign(c0.mul(mix(vec3(1), ratio, detailK)));
      tn.assign(normalize(nMix));
    });
    // wet ground: darker and glossier
    albedo.assign(albedo.mul(mix(float(1), float(0.55), wet)));
    // deep time: rivers as they form (drainage), lakes, ice
    If(U.mode.lessThan(0.5), () => {
      const A = cl.x, river = smoothstep(6.3, 7.4, A).mul(U.riverShow);
      albedo.assign(mix(albedo, vec3(0.08, 0.2, 0.32), river.mul(0.85)));
      albedo.assign(mix(albedo, vec3(0.1, 0.22, 0.3), smoothstep(0.2, 2, cl.z)));
      albedo.assign(mix(albedo, vec3(0.86, 0.9, 0.95), smoothstep(1, 25, cl.y).mul(U.iceShow)));
      // the snow that comes down the mountains in an ice age and goes back after (the winter snow, well below deep time's
      // equilibrium line), less on steep faces
      albedo.assign(mix(albedo, vec3(0.9, 0.93, 0.97), smoothstep(U.ela.sub(1800), U.ela.sub(1200), alt).mul(float(1).sub(steep.mul(0.55))).mul(U.iceShow)));
    });
    // overlays (geology, rain, biome, flood, the city's): a colour ramp over the ground
    If(U.overlayMix.greaterThan(0.001), () => {
      const o = U.overlay, ramp = t => mix(mix(vec3(0.15, 0.25, 0.6), vec3(0.2, 0.75, 0.45), smoothstep(0, 0.5, t)), vec3(0.98, 0.85, 0.2), smoothstep(0.5, 1, t));
      const geoC = (code) => { const c = code.round(); return select(c.equal(0), vec3(0.85, 0.75, 0.45), select(c.equal(1), vec3(0.9, 0.6, 0.35), select(c.equal(2), vec3(0.45, 0.45, 0.55), select(c.equal(3), vec3(0.85, 0.85, 0.7), select(c.equal(4), vec3(0.85, 0.35, 0.4), select(c.equal(5), vec3(0.25, 0.25, 0.3), select(c.equal(6), vec3(0.55, 0.4, 0.65), vec3(0.6, 0.6, 0.6)))))))); };
      const biomeC = b => { const c = b.round(); return select(c.equal(1), vec3(0.95, 0.88, 0.6), select(c.equal(2), vec3(0.45, 0.6, 0.55), select(c.equal(3), vec3(0.6, 0.8, 0.35), select(c.equal(4), vec3(0.2, 0.55, 0.2), select(c.equal(5), vec3(0.2, 0.45, 0.25), select(c.equal(6), vec3(0.1, 0.35, 0.25), select(c.equal(7), vec3(0.05, 0.4, 0.3), select(c.equal(8), vec3(0.65, 0.55, 0.45), select(c.equal(9), vec3(0.85, 0.75, 0.45), select(c.equal(10), vec3(0.65, 0.75, 0.6), select(c.equal(11), vec3(0.55, 0.52, 0.5), select(c.equal(12), vec3(0.97, 0.97, 1), vec3(0.2, 0.35, 0.6))))))))))))); };
      const oc = select(o.equal(1), geoC(cl.z), select(o.equal(2), ramp(ov.x), select(o.equal(3), biomeC(cl.x), select(o.equal(4), mix(vec3(0.75, 0.75, 0.7), vec3(0.1, 0.35, 0.95), smoothstep(0, 3, cl.w)), ramp(ov.z)))));
      // (the flood zone and the city's overlays only where they say something: elsewhere the land shows through)
      const k = select(o.equal(4), smoothstep(0.01, 0.2, cl.w).mul(0.85).add(0.15), select(o.equal(5), smoothstep(0.02, 0.25, ov.z).mul(0.8), float(0.85)));
      albedo.assign(mix(albedo, oc, U.overlayMix.mul(k)));
    });
    // the normal: the ground's, bent by the materials' own maps close up (top-down mapping: x along x, the map's y along -z)
    const bump = nearK.mul(0.75).mul(float(1).sub(wet.mul(0.5)));
    const N = normalize(N0.add(vec3(tn.x, 0, tn.y.negate()).mul(bump)));
    // under trees: how much of the sky the canopy hides (for the ambient light and the light through the leaves)
    const under = sf.w.mul(float(1).sub(sf.z)).mul(U.mode);
    const rough = mix(float(0.93), float(0.38), wet).sub(W1.w.mul(0.2));
    return mat4(vec4(albedo, rough), vec4(N, under), vec4(0), vec4(0));
  });
  const S = surface();
  const albedo = S.element(int(0)).xyz;
  mat.colorNode = vec4(albedo, 1);
  // under trees: the sky is mostly hidden (occlusion of the sky's light), and what light there is comes green through the
  // leaves and off the trunks (the canopy's light, from the sun's): so a forest floor on foot is lit, dim and green, not
  // black and not sky-blue
  const under = S.element(int(1)).w;
  mat.aoNode = float(1).sub(under.mul(0.6));
  mat.emissiveNode = albedo.mul(U.canopyLight).mul(under);
  mat.normalNode = transformNormalToView(S.element(int(1)).xyz);
  mat.roughnessNode = S.element(int(0)).w;
  // the relief's own shadow on the sun's light (the near shadow map does trees and buildings)
  mat.receivedShadowNode = Fn(([shadow]) => shadow.mul(mix(bilinear(shadowBuf, vXZ), float(1), beyond(vXZ))));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; mesh.name = 'terrain';

  // ---- the CPU's copy of the heights (for choosing the patches and for picking)
  let hCPU = new Float32Array(N), fertility = null;
  const hAtCPU = (x, z) => { const fx = Math.min(nx - 1.001, Math.max(0, (x - ox) / dx - 0.5)), fz = Math.min(nz - 1.001, Math.max(0, (z - oz) / dx - 0.5)), i = Math.floor(fx), k = Math.floor(fz), u = fx - i, v = fz - k, c = k * nx + i; return (hCPU[c] * (1 - u) + hCPU[c + 1] * u) * (1 - v) + (hCPU[c + nx] * (1 - u) + hCPU[c + nx + 1] * u) * v; };
  // ---- choosing the patches: the quadtree from a 32.768 km root round the region's centre, split while the camera is
  //      within K sizes of a node
  //      (and only nodes the camera can see: each node's box, its heights from a min/max pyramid of the grid, against the
  //      view frustum; during deep time the land is still moving, so the boxes span everything it could reach)
  const ROOT = 262144, LEAF = P;
  let cull = true, bounds = null; const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), box = new THREE.Box3();
  const visible = (x0, z0, x1, z1) => {
    let lo = -900, hi = 1200;
    if (U.mode.value < 0.5) { lo = -500; hi = 3200; }
    else if (bounds && x1 > ox && z1 > oz && x0 < ox + nx * dx && z0 < oz + nz * dx) {
      const r = bounds.range(Math.floor((x0 - ox) / dx) - 1, Math.floor((z0 - oz) / dx) - 1, Math.ceil((x1 - ox) / dx), Math.ceil((z1 - oz) / dx));
      const inside = x0 >= ox && z0 >= oz && x1 <= ox + nx * dx && z1 <= oz + nz * dx;
      lo = inside ? r[0] - 40 : Math.min(r[0] - 40, -900); hi = inside ? r[1] + 40 : Math.max(r[1] + 40, 1200);
    }
    box.min.set(x0, lo - (x1 - x0) * 0.03 - 2, z0); box.max.set(x1, hi, z1);
    return frustum.intersectsBox(box);
  };
  function choose(camera) {
    const c = camera.position; U.camPos.value.copy(c);
    camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv);
    const nodes = selectNodes({ root: [-ROOT / 2, -ROOT / 2, ROOT], leaf: LEAF, K: U.lodK.value, camera: [c.x, c.y, c.z], heightAt: hAtCPU, maxNodes: MAXN, visible: cull ? visible : null });
    nodeArr.set(nodes); nodeAttr.clearUpdateRanges(); nodeAttr.addUpdateRange(0, Math.max(4, nodes.length)); nodeAttr.needsUpdate = true; geo.instanceCount = nodes.length / 4;
    return nodes.length / 4;
  }
  // ---- fill from the deep-time solver: heights, and per cell (log10 drainage, ice depth, lake depth) for the colours
  let deepPass = null, deepSim = null;   // (never set properties on a node: TSL reads them as assignments)
  function makeDeepPass(sp) {
    const B = sp.buffers;
    return Fn(() => {
      const i = instanceIndex, h = B.height.element(i), rt = B.route.element(i), ac = B.acc.element(i), so = B.soil.element(i), ic = B.ice.element(i);
      hDisp.element(i).assign(h);
      surf.element(i).assign(vec4(0, so.x, select(h.lessThan(U.sea).or(rt.x.greaterThan(0.3)), float(1), float(0)), 0));
      // (ice depth: the seed's surface less the drop over the distance to it, less the ground; the solver's own formula)
      const q = int(ic.x), qx = q.mod(nx), qz = q.div(nx), ix = int(i).mod(nx), iz = int(i).div(nx);
      const dist = sqrt(float(ix.sub(qx)).mul(float(ix.sub(qx))).add(float(iz.sub(qz)).mul(float(iz.sub(qz))))).mul(dx);
      const ice = select(ic.x.greaterThanEqual(0), max(ic.y.sub(sp.U.lambda.mul(dist)).sub(h), 0), float(0)).mul(sp.U.iceOn);
      cls.element(i).assign(vec4(log(max(ac.x, 1)).div(Math.LN10), ice, rt.x, 0));
    })().compute(N);
  }
  return {
    mesh, U, buffers: { hDisp, surf, cls, ovl, nrm }, grid,
    sampleHeight: xz => mix(bilinear(hDisp, xz), outerAt(xz), beyond(xz)),
    // the same with the city's ground edits blended in (its quays above the water, its harbour's dredged basins below)
    sampleHeightEdited: xz => { const ed = editAt(xz); return mix(mix(bilinear(hDisp, xz), outerAt(xz), beyond(xz)), ed.x, clamp(ed.y, 0, 1)); },
    // for the GPU forest (render/vegetation.js), the same fields the CPU scatter reads: the pack's heights (bilinear), tree
    // cover (bilinear), and the nearest cell's slope, water, biome; the city's edit weight at the nearest edit cell
    groundBL: xz => bilinear(hDisp, xz), vegBL: xz => bilinear(surf, xz, 'w'),
    cellAt: xz => { const c = cellOf(floor(xz.x.sub(ox).div(dx)), floor(xz.y.sub(oz).div(dx))), sv = surf.element(c), cv = cls.element(c); return { slope: sv.x, wet: sv.z, biome: cv.x }; },
    coverNearest: xz => coverAt(xz),
    // the nearest river's (distance outside its bank, + on land; its water level; 1 if there is one)
    riverNode: xz => riverAt(xz),
    // for the grass (render/grass.js), compute-safe: each reads only its own buffers
    grassFields: {
      biome: xz => cls.element(cellOf(gridF(xz).x.round(), gridF(xz).y.round())).x.round(), veg: xz => bilinear(surf, xz, 'w'), slope: xz => bilinear(surf, xz, 'x'), wet: xz => bilinear(surf, xz, 'z'),
      cover: xz => coverAt(xz).round(), bank: xz => { const r = riverAt(xz); return select(r.z.greaterThan(0.5), r.x, float(99)); }, edit: xz => editAt(xz).y,
      rain: xz => bilinear(ovl, xz, 'x'), inside: xz => float(1).sub(beyond(xz)),
    },
    editWeightNearest: xz => { const i = floor(xz.x.sub(E.ox).div(E.dx)), k = floor(xz.y.sub(E.oz).div(E.dx)), inside = i.greaterThanEqual(0).and(k.greaterThanEqual(0)).and(i.lessThan(float(E.nx))).and(k.lessThan(float(E.nz)));
      return select(inside, editBuf.element(clamp(int(k), 0, E.nz.sub(1)).mul(E.nx).add(clamp(int(i), 0, E.nx.sub(1)))).y, float(0)).mul(E.on); },
    // 1 where the finished world says this is land or inland water, not the sea (0 during deep time and outside the region)
    notSeaAt: xz => { const f = gridF(xz), c = cls.element(cellOf(f.x.round(), f.y.round())); return select(U.mode.greaterThan(0.5).and(outside(xz).lessThan(1)).and(c.y.notEqual(1)).and(hDisp.element(cellOf(f.x.round(), f.y.round())).greaterThan(-0.5)), float(1), float(0)); },
    setOuter(o) { outerBuf.value.array.set(o.height); outerBuf.value.needsUpdate = true; }, sampleSurf: xz => bilinear(surf, xz), sampleCls: xz => bilinear(cls, xz), heightNode: xz => heightAt(xz),
    get hCPU() { return hCPU; }, heightAtBase: hAtCPU,
    update(camera) { return choose(camera); },
    get nodes() { return geo.instanceCount; }, set cull(v) { cull = v; }, get cull() { return cull; },
    // deep time: every frame, copy from the solver
    syncDeep(sp, readHeights = null) {
      if (!deepPass || deepSim !== sp) { deepPass = makeDeepPass(sp); deepSim = sp; }
      U.mode.value = 0; U.sea.value = sp.U.sea.value; U.ela.value = sp.U.ela.value;
      renderer.compute([deepPass, normalPass]);
      if (readHeights) hCPU = readHeights;
    },
    // the finished world
    setPack(pack, overlayFields = null) {
      const F = pack.fields; U.mode.value = 1; U.sea.value = 0;
      hCPU = Float32Array.from(pack.height); bounds = createHeightBounds(hCPU, nx, nz);
      const set = (buf, fill) => { const a = buf.value.array; fill(a); buf.value.needsUpdate = true; };
      set(hDisp, a => a.set(pack.height));
      set(surf, a => { for (let i = 0; i < N; i++) { a[i * 4] = F.slope[i]; a[i * 4 + 1] = F.alluvium[i]; a[i * 4 + 2] = F.water[i] ? 1 : 0; a[i * 4 + 3] = F.vegetation[i]; } });
      set(cls, a => { for (let i = 0; i < N; i++) { a[i * 4] = F.biome[i]; a[i * 4 + 1] = F.water[i]; a[i * 4 + 2] = F.geology[i]; a[i * 4 + 3] = F.flood100[i]; } });
      // (w: fertility, for the farmland round the town where the city gives no cover)
      set(ovl, a => { for (let i = 0; i < N; i++) { a[i * 4] = F.rain[i] / 3000; a[i * 4 + 1] = F.temperature[i]; a[i * 4 + 2] = overlayFields?.[i] ?? 0; a[i * 4 + 3] = Math.min(0.999, F.fertility[i]); } });
      fertility = F.fertility;
      renderer.compute(normalPass);
    },
    // the relief's sun shadows again (after the sun or the ground moves)
    updateShadows(sunDir) { U.sunDir.value.copy(sunDir); renderer.compute(shadowPass); },
    setEdits(e) {
      if (!e) { E.on.value = 0; return; }
      const g = e.grid, w = e.weight, n = g.nx * g.nz; if (n > EMAX) { console.warn('groundEdits grid too big', g.nx, g.nz); E.on.value = 0; return; }
      const a = editBuf.value.array; for (let i = 0; i < n; i++) { a[i * 2] = g.data[i]; a[i * 2 + 1] = w.data[i]; }
      editBuf.value.needsUpdate = true; Object.assign(E.nx, { value: g.nx }); E.nz.value = g.nz; E.dx.value = g.dx; E.ox.value = g.origin[0]; E.oz.value = g.origin[1]; E.on.value = 1;
    },
    setChannels(ch, packSegments) {
      cellSeg.value.array.set(ch.cellSeg); cellSeg.value.needsUpdate = true;
      const a = packSegments(ch.segs.slice(0, MAXSEG)); segBuf.value.array.set(a.subarray(0, Math.min(a.length, MAXSEG * 12))); segBuf.value.needsUpdate = true;
    },
    // the city's land cover: { grid: Grid (Uint8 codes) }, or null
    setLandCover(cover) {
      const g = cover?.grid; if (!g || g.nx * g.nz > CMAX) { if (g) console.warn('landCover grid too big', g.nx, g.nz); CV.on.value = 0; return; }
      coverBuf.value.array.set(g.data); coverBuf.value.needsUpdate = true;
      CV.nx.value = g.nx; CV.nz.value = g.nz; CV.dx.value = g.dx; CV.ox.value = g.origin[0]; CV.oz.value = g.origin[1]; CV.on.value = 1;
    },
    // a city overlay (0..1 on the world grid) into the overlay buffer's third channel
    setOverlayField(values) { const a = ovl.value.array; for (let i = 0; i < N; i++) a[i * 4 + 2] = values ? values[i] : 0; ovl.value.needsUpdate = true; },
  };
}
