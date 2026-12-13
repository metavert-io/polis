// The ground, drawn from GPU buffers on the world's grid: a CDLOD quadtree (Strugar 2009) of instanced 64 x 64 patches from
// the whole region down to 1 m quads near the camera, each vertex morphing toward the coarser level before it hands over (no
// cracks; skirts as a second guard). Heights: Catmull-Rom over the grid plus the fine detail of world/detail.js (the TSL twin
// here), plus the city's levelled ground. During deep time the buffers are filled each frame from the solver's own.
//   createTerrain(renderer, { grid, sun... }) -> { mesh, U, buffers, setPack(pack), syncDeep(sp), update(camera), heightAt? }
import * as THREE from 'three/webgpu';
import { Fn, If, float, int, vec2, vec3, vec4, uniform, instancedArray, instanceIndex, attribute, positionLocal, positionWorld, cameraPosition,
  clamp, max, min, mix, smoothstep, fract, floor, length, normalize, abs, select, sqrt, log, exp, pow, dot, cross, transformNormalToView, varying, texture, sin, cos } from 'three/tsl';
import { noise2, fbm2 } from './noise.js';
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

  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  mat.positionNode = vec3(xz.x, hFinal.sub(skirt), xz.y);

  // ---- fragment
  const tex = textures;   // { rock, scree, grass, forest, sand, soil, gravel, snow }: { color, normal, orm }
  const near3or8 = b => select(b.round().equal(3).or(b.round().equal(8)).or(b.round().equal(9)), float(1), float(0));
  // the ground's normal, once per pixel for both the colours and the lighting: the grid's; beyond the region the far land's
  // own (the region's grid would be stretched from its edge); within a few kilometres the fine detail's, from the same
  // noise the vertices carry (each only where it counts)
  const groundNormal = Fn(() => {
    const p = vXZ, camD = length(positionWorld.sub(cameraPosition)), ob = beyond(p), n = normalize(bilinear(nrm, p).xyz).toVar();
    If(ob.greaterThan(0.001), () => {
      const eo = float(90), nOut = normalize(vec3(outerDetail(p.sub(vec2(eo, 0))).sub(outerDetail(p.add(vec2(eo, 0)))), eo.mul(2), outerDetail(p.sub(vec2(0, eo))).sub(outerDetail(p.add(vec2(0, eo))))));
      n.assign(normalize(mix(n, nOut, ob)));
    });
    If(camD.lessThan(3200).and(ob.lessThan(0.999)), () => {
      const sf = bilinear(surf, p), e = float(1.5).add(camD.mul(0.002));
      const dh = vec2(detailAt(p.add(vec2(e, 0)), sf).sub(detailAt(p.sub(vec2(e, 0)), sf)), detailAt(p.add(vec2(0, e)), sf).sub(detailAt(p.sub(vec2(0, e)), sf))).div(e.mul(2));
      n.assign(normalize(n.add(vec3(dh.x.negate(), 0, dh.y.negate()).mul(smoothstep(3200, 1200, camD)).mul(float(1).sub(ob)))));
    });
    return n;
  });
  const gN = groundNormal();
  // the tree cover as drawn: the pack's, none where the city's land cover clears the wild trees (fields, pasture, yards,
  // squares, built land, streets: what the vegetation leaves out too)
  const clearedAt = xz => { const c = coverAt(xz).round(); return select(c.equal(1).or(c.equal(2)).or(c.equal(4)).or(c.equal(6)).or(c.equal(7)).or(c.equal(8)), float(1), float(0)); };
  const shade = Fn(() => {
    const p = vXZ, h = vH, sf0 = bilinear(surf, p), sf = vec4(sf0.xyz, sf0.w.mul(float(1).sub(clearedAt(p)))), cl = bilinear(cls, p), nb = bilinear(nrm, p);
    const camD = length(positionWorld.sub(cameraPosition));
    const N0 = gN;
    const slope = sqrt(max(float(1).sub(N0.y.mul(N0.y)), 0)).div(max(N0.y, 0.05));
    const alt = h.sub(U.sea);
    // ---- the palette (seen from afar) and the photo-scanned materials (near): blended by weights
    const uvA = p.div(7.0), uvB = p.div(41.0);
    // (the photo-scanned colour near; far off, its mean, so the far land samples nothing: the same colour either way)
    const far = smoothstep(1800, 2600, camD);
    const sampleSet = (set) => { const c = vec3(set.avg.r, set.avg.g, set.avg.b).toVar(); If(far.lessThan(0.999), () => { c.assign(mix(mix(texture(set.color, uvA).rgb, texture(set.color, uvB).rgb, 0.45), c, far)); }); return c; };
    const rockC = sampleSet(tex.rock).mul(vec3(0.82, 0.84, 0.86)), screeC = sampleSet(tex.scree), grassC = sampleSet(tex.grass).mul(vec3(0.85, 1.0, 0.7)), forestC = sampleSet(tex.forest).mul(0.85);
    const sandC = sampleSet(tex.sand).mul(vec3(1.08, 1.02, 0.9)), soilC = sampleSet(tex.soil), gravelC = sampleSet(tex.gravel), snowC = sampleSet(tex.snow).mul(1.05);
    const col = vec3(0).toVar(), wsum = float(0).toVar();
    const add = (c, w) => { col.addAssign(c.mul(w)); wsum.addAssign(w); };
    const steep = smoothstep(0.55, 1.05, slope);
    If(U.mode.lessThan(0.5), () => {
      // deep time: bare ground (sediment ochre, rock grey), the drainage (rivers forming), lakes and ice
      // (the land as it would look then: woods and meadows low down, thinning with height to scree, rock where steep)
      const sed = smoothstep(0.3, 3.0, sf.y), hi = smoothstep(500, 1400, alt);
      add(mix(mix(grassC.mul(0.75), vec3(0.09, 0.14, 0.07), 0.55), mix(screeC, vec3(0.46, 0.42, 0.36), 0.4), hi), float(1));
      add(mix(grassC, sandC, 0.25), sed.mul(0.8).mul(float(1).sub(hi)));
      add(rockC.mul(0.9), steep.mul(1.8));
    }).Else(() => {
      // biomes are categories: each of the four cells round the pixel gives its own colour, and the colours are blended
      // (blending the codes would pass through the biomes numbered in between)
      const f = gridF(p), i0 = floor(f.x), k0 = floor(f.y), u = f.x.sub(i0), v = f.y.sub(k0), veg = sf.w;
      const palette = (b) => {
        const is = (c) => select(b.equal(c), float(1), float(0));
        return sandC.mul(is(1)).add(mix(grassC, soilC, 0.35).mul(vec3(0.85, 0.9, 0.75)).mul(is(2))).add(grassC.mul(is(3).add(is(9))))
          .add(mix(grassC, forestC, veg).mul(is(4).add(is(5)).add(is(6)).add(is(7)))).add(mix(grassC, screeC, 0.3).mul(vec3(0.95, 0.9, 0.8)).mul(is(8)))
          .add(mix(grassC, screeC, 0.5).mul(is(10))).add(screeC.mul(is(11))).add(snowC.mul(is(12))).add(gravelC.mul(is(0)));
      };
      const at = (a, b) => palette(cls.element(cellOf(i0.add(a), k0.add(b))).x.round());
      add(mix(mix(at(0, 0), at(1, 0), u), mix(at(0, 1), at(1, 1), u), v), float(1));
      add(gravelC, smoothstep(2.6, 3, cl.y).mul(2));
      add(rockC, steep.mul(2.0).mul(smoothstep(11.5, 11.0, cl.x)));
    });
    const c0 = col.div(max(wsum, 1e-3)).toVar();
    // the land's own variety, seen from afar: drier and greener patches, darker damp hollows, sunburnt south slopes
    If(U.mode.greaterThan(0.5), () => {
      const big = fbm2(p.x.div(900), p.y.div(900), 31, 3), mid = noise2(p.x.div(140), p.y.div(140), 32);
      const dry = smoothstep(-0.2, 0.5, big.add(mid.mul(0.3))).mul(smoothstep(1800, 700, ovl.element(cellOf(gridF(p).x.round(), gridF(p).y.round())).x.mul(3000)));
      c0.assign(c0.mul(mix(vec3(1), vec3(1.18, 1.08, 0.78), dry.mul(0.55))).mul(mid.mul(0.12).add(0.97)));
      c0.assign(c0.mul(mix(float(1), float(0.82), smoothstep(0.02, 0.12, nb.w.mul(dx)))));
      // aspect: south-facing slopes (+z) drier and paler, north-facing greener and darker
      c0.assign(c0.mul(mix(vec3(0.92, 0.96, 0.9), vec3(1.08, 1.03, 0.88), smoothstep(-0.25, 0.25, N0.z.div(max(slope, 0.05)).mul(smoothstep(0.03, 0.2, slope))))));
      // steep grass breaks open into rock and scree in patches
      c0.assign(mix(c0, mix(rockC, screeC, 0.5), smoothstep(0.45, 0.75, slope.add(noise2(p.x.div(35), p.y.div(35), 33).mul(0.25))).mul(smoothstep(11.5, 10.5, cl.x)).mul(0.8)));
      // open country from the air: meadows (hay and pasture in patches), heath in its purples and browns, and scrub (dark
      // olive bushes over grassland and heath)
      const bc = cl.x.round(), big2 = noise2(p.x.div(700), p.y.div(700), 44);
      c0.assign(mix(c0, mix(vec3(0.27, 0.4, 0.14), vec3(0.55, 0.5, 0.27), smoothstep(-0.1, 0.5, big2)), select(bc.equal(3), float(0.35), float(0)).mul(smoothstep(0.35, 0.05, sf.w))));
      c0.assign(mix(c0, mix(vec3(0.3, 0.22, 0.24), vec3(0.38, 0.3, 0.18), smoothstep(-0.3, 0.3, big2)), select(bc.equal(8), float(0.45), float(0))));
      const scrub = smoothstep(0.35, 0.6, noise2(p.x.div(18), p.y.div(18), 34).add(noise2(p.x.div(160), p.y.div(160), 35).mul(0.5))).mul(near3or8(cl.x));
      c0.assign(mix(c0, vec3(0.09, 0.12, 0.06), scrub.mul(0.6)));
      // farmland: where the city says it farms (its land cover), else the fertile, flat, open lowland round
      // the town (its hinterland, out to three and a half times its radius, the best soil first), never in woods or on
      // the town's own ground: fields of different crops and states (a warped, turned grid of plots), hedgerows between
      // them with a tree here and there
      const fert = ovl.element(cellOf(gridF(p).x.round(), gridF(p).y.round())).w, code = coverAt(p).round();
      const td = length(p.sub(U.town.xy)), hinter = smoothstep(U.town.z.mul(3.5), U.town.z.mul(1.2), td).mul(smoothstep(0.3, 0.55, fert.add(smoothstep(U.town.z.mul(2), U.town.z, td).mul(0.25))));
      // (where the city gives its cover, it decides: its fields and pasture are farmland, the rest is not)
      const farm = select(CV.on.greaterThan(0.5).and(length(p.sub(vec2(CV.ox, CV.oz).add(vec2(float(CV.nx), float(CV.nz)).mul(CV.dx).mul(0.5)))).lessThan(float(CV.nx).mul(CV.dx).mul(0.48))), select(code.equal(1).or(code.equal(2)), float(1), float(0)), hinter).mul(smoothstep(0.12, 0.05, slope)).mul(smoothstep(260, 120, alt))
        .mul(select(code.equal(1).or(code.equal(2)), float(1), smoothstep(0.45, 0.2, sf.w))).mul(select(bc.equal(3).or(bc.equal(4)).or(bc.equal(5)).or(bc.equal(9)).or(bc.equal(2)).or(code.equal(1)).or(code.equal(2)), float(1), float(0))).mul(float(1).sub(smoothstep(0.6, 0.8, editAt(p).y)));
      If(farm.greaterThan(0.01), () => {
        const ang = noise2(p.x.div(3000), p.y.div(3000), 36).mul(1.2), ca = cos(ang), sa = sin(ang);
        const w = vec2(noise2(p.x.div(400), p.y.div(400), 37), noise2(p.x.div(400).add(5), p.y.div(400), 38)).mul(40);
        const qx = p.x.mul(ca).sub(p.y.mul(sa)).add(w.x), qz = p.x.mul(sa).add(p.y.mul(ca)).add(w.y);
        const cx = floor(qx.div(190)), cz = floor(qz.div(120)), fx = qx.div(190).sub(cx), fz = qz.div(120).sub(cz);
        const crop = fract(sin(cx.mul(12.9898).add(cz.mul(78.233))).mul(43758.5453));
        // pasture, wheat, barley, ploughed, young crops, rapeseed, hay and stubble (pasture where the city says pasture)
        const pick = select(code.equal(2), float(0.1), crop);
        const fieldC = select(pick.lessThan(0.22), vec3(0.2, 0.36, 0.11), select(pick.lessThan(0.38), vec3(0.62, 0.53, 0.25), select(pick.lessThan(0.5), vec3(0.7, 0.64, 0.4), select(pick.lessThan(0.62), vec3(0.33, 0.24, 0.15),
          select(pick.lessThan(0.8), vec3(0.33, 0.46, 0.16), select(pick.lessThan(0.86), vec3(0.74, 0.68, 0.18), vec3(0.55, 0.5, 0.3)))))));
        // rows in the crop, close up; a field's own unevenness from the air
        const rows = sin(qx.mul(2.2)).mul(0.5).add(0.5).mul(0.12).mul(smoothstep(400, 60, camD)), patchy = noise2(qx.div(60), qz.div(60), 45).mul(0.08).add(1);
        const edge = min(min(fx, float(1).sub(fx)).mul(190), min(fz, float(1).sub(fz)).mul(120));
        const hedge = smoothstep(4.5, 2.0, edge).mul(smoothstep(-0.3, 0.1, noise2(qx.div(25), qz.div(25), 39)));
        const tree = smoothstep(9, 4, edge).mul(smoothstep(0.62, 0.72, noise2(qx.div(11), qz.div(11), 46)));
        const fcol = mix(mix(fieldC.mul(float(0.9).add(rows)).mul(patchy), vec3(0.06, 0.1, 0.04), hedge), vec3(0.05, 0.085, 0.035), tree);
        c0.assign(mix(c0, fcol, farm.mul(0.92)));
      });
      // the city's gardens and parks (lawns, beds, a darker hedge here and there), its yards (beaten earth and gravel)
      const lawn = vec3(0.2, 0.34, 0.11).mul(noise2(p.x.div(30), p.y.div(30), 47).mul(0.1).add(1)), bed = mix(lawn, vec3(0.3, 0.24, 0.15), smoothstep(0.3, 0.6, noise2(p.x.div(6), p.y.div(6), 48)));
      c0.assign(mix(c0, select(code.equal(3), bed, lawn), select(code.equal(3).or(code.equal(5)), float(0.75), float(0))));
      c0.assign(mix(c0, mix(soilC, gravelC, 0.5).mul(0.85), select(code.equal(4), float(0.6), float(0))));
    });
    // beyond the region: grass and woods by noise, rock where steep
    const out = beyond(p);
    If(out.greaterThan(0.001), () => {
      // (woods by noise far off; near the edge, the region's own tree cover at its edge carried on, so the far land does
      // not show as a lighter rectangle)
      const edgeVeg = bilinear(surf, p).w, near = smoothstep(7000, 500, outside(p)).mul(U.mode);
      const woods = mix(smoothstep(-0.25, 0.35, fbm2(p.x.div(2600), p.y.div(2600), 91, 4)), clamp(edgeVeg.mul(1.1).add(fbm2(p.x.div(1800), p.y.div(1800), 92, 3).mul(0.3)), 0, 1), near);
      const oc = mix(mix(grassC.mul(0.85), vec3(0.07, 0.115, 0.055), woods.mul(0.85)), rockC, steep);
      const ocd = select(U.mode.lessThan(0.5), mix(oc, vec3(0.09, 0.14, 0.07), 0.45), oc);
      c0.assign(mix(c0, mix(ocd, sandC, smoothstep(6, 1, h)), out));
    });
    // snow on the cold heights (from the temperature: the snowline), less on steep faces
    If(U.mode.greaterThan(0.5), () => { c0.assign(mix(c0, snowC, smoothstep(-2, -6, ovl.element(cellOf(gridF(p).x.round(), gridF(p).y.round())).y).mul(float(1).sub(steep.mul(0.7))))); });
    // forest from afar: a darker, rougher canopy colour by the tree cover
    If(U.mode.greaterThan(0.5), () => {
      const canopy = sf.w.mul(smoothstep(220, 700, camD));
      const crowns = noise2(p.x.div(7), p.y.div(7), 17).mul(0.5).add(0.5).mul(0.5).add(noise2(p.x.div(60), p.y.div(60), 18).mul(0.25).add(0.5));
      const conifer = smoothstep(5.5, 6.5, cl.x).mul(smoothstep(7.5, 6.5, cl.x));
      c0.assign(mix(c0, mix(vec3(0.07, 0.12, 0.05), vec3(0.05, 0.09, 0.06), conifer).mul(crowns.mul(0.6).add(0.7)), canopy.mul(0.85)));
    });
    // deep time: rivers as they form (drainage), lakes, ice
    If(U.mode.lessThan(0.5), () => {
      const A = cl.x, river = smoothstep(6.3, 7.4, A).mul(U.riverShow);
      c0.assign(mix(c0, vec3(0.08, 0.2, 0.32), river.mul(0.85)));
      c0.assign(mix(c0, vec3(0.1, 0.22, 0.3), smoothstep(0.2, 2, cl.z)));
      c0.assign(mix(c0, vec3(0.86, 0.9, 0.95), smoothstep(1, 25, cl.y).mul(U.iceShow)));
      // the snow that comes down the mountains in an ice age and goes back after (the winter snow, well below deep time's
      // equilibrium line), less on steep faces
      c0.assign(mix(c0, vec3(0.9, 0.93, 0.97), smoothstep(U.ela.sub(1800), U.ela.sub(1200), alt).mul(float(1).sub(steep.mul(0.55))).mul(U.iceShow)));
    });
    // overlays (geology, rain, biome, flood, the city's): a colour ramp over the ground
    If(U.overlayMix.greaterThan(0.001), () => {
      const o = U.overlay, ov = bilinear(ovl, p), ramp = t => mix(mix(vec3(0.15, 0.25, 0.6), vec3(0.2, 0.75, 0.45), smoothstep(0, 0.5, t)), vec3(0.98, 0.85, 0.2), smoothstep(0.5, 1, t));
      const geoC = (code) => { const c = code.round(); return select(c.equal(0), vec3(0.85, 0.75, 0.45), select(c.equal(1), vec3(0.9, 0.6, 0.35), select(c.equal(2), vec3(0.45, 0.45, 0.55), select(c.equal(3), vec3(0.85, 0.85, 0.7), select(c.equal(4), vec3(0.85, 0.35, 0.4), select(c.equal(5), vec3(0.25, 0.25, 0.3), select(c.equal(6), vec3(0.55, 0.4, 0.65), vec3(0.6, 0.6, 0.6)))))))); };
      const biomeC = b => { const c = b.round(); return select(c.equal(1), vec3(0.95, 0.88, 0.6), select(c.equal(2), vec3(0.45, 0.6, 0.55), select(c.equal(3), vec3(0.6, 0.8, 0.35), select(c.equal(4), vec3(0.2, 0.55, 0.2), select(c.equal(5), vec3(0.2, 0.45, 0.25), select(c.equal(6), vec3(0.1, 0.35, 0.25), select(c.equal(7), vec3(0.05, 0.4, 0.3), select(c.equal(8), vec3(0.65, 0.55, 0.45), select(c.equal(9), vec3(0.85, 0.75, 0.45), select(c.equal(10), vec3(0.65, 0.75, 0.6), select(c.equal(11), vec3(0.55, 0.52, 0.5), select(c.equal(12), vec3(0.97, 0.97, 1), vec3(0.2, 0.35, 0.6))))))))))))); };
      const oc = select(o.equal(1), geoC(cl.z), select(o.equal(2), ramp(ov.x), select(o.equal(3), biomeC(cl.x), select(o.equal(4), mix(vec3(0.75, 0.75, 0.7), vec3(0.1, 0.35, 0.95), smoothstep(0, 3, cl.w)), ramp(ov.z)))));
      // (the flood zone and the city's overlays only where they say something: elsewhere the land shows through)
      const k = select(o.equal(4), smoothstep(0.01, 0.2, cl.w).mul(0.85).add(0.15), select(o.equal(5), smoothstep(0.02, 0.25, ov.z).mul(0.8), float(0.85)));
      c0.assign(mix(c0, oc, U.overlayMix.mul(k)));
    });
    return vec4(c0, 1);
  });
  const albedo = shade();
  mat.colorNode = albedo;
  // under trees: the sky is mostly hidden (occlusion of the sky's light), and what light there is comes green through the
  // leaves and off the trunks (the canopy's light, from the sun's): so a forest floor on foot is lit, dim and green, not
  // black and not sky-blue
  const under = Fn(() => bilinear(surf, vXZ).w.mul(float(1).sub(bilinear(surf, vXZ).z)).mul(float(1).sub(clearedAt(vXZ))).mul(U.mode))();
  mat.aoNode = float(1).sub(under.mul(0.6));
  mat.emissiveNode = albedo.rgb.mul(U.canopyLight).mul(under);
  // the normal: the grid's, plus the detail's within a few kilometres, plus the materials' own bumps near
  mat.normalNode = Fn(() => {
    const p = vXZ, camD = length(positionWorld.sub(cameraPosition)), n = gN;
    // a material bump near the camera: the rock and grass maps' normals, triplanar-free (top-down), faded with distance
    const tn = texture(tex.rock.normal, p.div(7)).xyz.mul(2).sub(1), bump = smoothstep(220, 30, camD).mul(0.6);
    return transformNormalToView(normalize(n.add(vec3(tn.x, 0, tn.y.negate()).mul(bump))));
  })();
  mat.roughnessNode = float(0.92);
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
