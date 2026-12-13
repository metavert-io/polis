// The trees and shrubs, scattered as ecosystems by Daedala's ecoscatter: the pack's tree cover sets how many, its biome
// which species (oak, beech, birch, alder and willow; spruce, fir and pine; shrubs and juniper), the ground where they
// stand. None where the city has built or levelled.
// - Near the camera (within 150 m) every tree is its grown geometry (bark and cards, fewer and larger past 50 m) and casts
//   a shadow, those in view only (the near set is rebuilt as the camera moves or turns): tiles of
//   256 m scattered on the CPU as the camera comes near (the scatter is tile-free: they always agree), dropped as it leaves.
// - Beyond, to 3.5 km, the same trees are impostors (Daedala's nodes/impostor: each variant baked here from its geometry
//   into a hemi-octahedral atlas of 8 x 8 views) drawn entirely on the GPU (nodes/forest: the same lattice, the same hashes,
//   so the same trees, bit for bit), in rings that keep every tree out to 600 m, a quarter of them (each larger) to 1.5 km
//   and a sixteenth beyond.
// - The hand-over: between 110 and 150 m each tree dissolves from geometry to impostor by its own hash, so nothing pops.
// - Beyond the forest's reach, the terrain's own canopy colour carries the forest to the horizon.
import * as THREE from 'three/webgpu';
import { Fn, attribute, positionLocal, normalWorld, vec2, vec3, vec4, float, int, time, sin, mix, smoothstep, max, dot, fract, floor, instanceIndex, uniform, uniformArray, select, length, texture, uv, storage } from 'three/tsl';
import { scatterArea, pickSpecies, SPECIES, ECOSYSTEMS } from 'daedala/solvers/ecoscatter';
import { createTileCache } from 'daedala/nodes/terrain';
import { bakeImpostors, captureMaterials } from 'daedala/nodes/impostor';
import { createForest, hash01 } from 'daedala/nodes/forest';
import { sampleBL } from '../world/detail.js';
import { bankOffset } from '../world/channels.js';
import { loadTrees, treeMaterials } from './trees.js';

const TILE = 256, NEAR = [110, 150], LOW = 50, SPACING = 3.6, JITTER = 0.85, CLUMP = { size: 30, amount: 0.5 }, DENSITY = 0.06;
const KIND = { oak: 'broad', beech: 'broad', birch: 'broad', alder: 'broad', willow: 'broad', pine: 'conifer', spruce: 'conifer', fir: 'conifer', shrub: 'shrub', juniper: 'shrub' };
// height (m) and crown colour per species
const LOOK = {
  oak: [17, 0x3d5a24], beech: [20, 0x4a6a26], birch: [15, 0x6a8a34], alder: [13, 0x3e5a2a], willow: [11, 0x6f8a45],
  pine: [18, 0x34502c], spruce: [24, 0x1f3a22], fir: [26, 0x223f27], shrub: [2.2, 0x4f6230], juniper: [3, 0x3a5030],
};

// ---- the simple shapes (each part tagged: 0 trunk, 1 crown): shrubs and juniper always, the trees until the grown ones load
function merge(parts) {
  const P = [], N = [], T = [], I = []; let base = 0;
  for (const [g, tag] of parts) {
    const pos = g.attributes.position, nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) { P.push(pos.getX(i), pos.getY(i), pos.getZ(i)); N.push(nor.getX(i), nor.getY(i), nor.getZ(i)); T.push(tag); }
    if (g.index) for (let i = 0; i < g.index.count; i++) I.push(base + g.index.getX(i)); else for (let i = 0; i < pos.count; i++) I.push(base + i);
    base += pos.count;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('part', new THREE.Float32BufferAttribute(T, 1)); g.setIndex(I);
  return g;
}
const lumpy = (r, detail, seed) => { const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i), n = 1 + 0.22 * Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 2.7 + seed * 2) * Math.sin(v.z * 3.3 - seed); v.multiplyScalar(n); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; };
function shapes() {
  const trunkC = new THREE.CylinderGeometry(0.005, 0.012, 0.55, 6); trunkC.translate(0, 0.275, 0);
  const tiers = []; for (let t = 0; t < 8; t++) { const h = 0.2 - t * 0.012, r = 0.17 - t * 0.019, y = 0.2 + t * 0.095; const c = new THREE.ConeGeometry(r, h, 14, 2, true); c.rotateY(t * 0.7); c.computeVertexNormals(); c.translate(0, y + h / 2, 0); tiers.push([c, 1]); }
  const trunkB = new THREE.CylinderGeometry(0.011, 0.02, 0.52, 7); trunkB.translate(0, 0.26, 0);
  const crowns = [[0, 0.68, 0, 0.24], [0.15, 0.6, 0.06, 0.17], [-0.14, 0.62, -0.05, 0.18], [0.03, 0.82, -0.1, 0.15], [-0.05, 0.75, 0.15, 0.16]].map(([x, y, z, r], k) => { const g = lumpy(r, 2, k); g.translate(x, y, z); return [g, 1]; });
  return { conifer: merge([[trunkC, 0], ...tiers]), broad: merge([[trunkB, 0], ...crowns]), shrub: merge([[lumpy(0.5, 1, 7).translate(0, 0.4, 0), 1]]) };
}

// the near trees dissolve out across NEAR by each tree's own hash (the impostors dissolve in by the same): `site` is the
// instance's (x, y, z, hash), measured from the eye (U.eye: the camera's, not the light's in a shadow pass)
const dissolve = (U, pos) => { const s = attribute('site', 'vec4'), d = length(s.xyz.sub(U.eye)); return select(s.w.greaterThanEqual(smoothstep(NEAR[0], NEAR[1], d)), pos, vec3(0, -1e6, 0)); };

function shapeMaterial(U) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
  const part = attribute('part', 'float'), tint = attribute('tint', 'vec3');
  const ph = float(instanceIndex).mul(1.37), h01 = attribute('position', 'vec3').y;
  m.positionNode = dissolve(U, positionLocal.add(vec3(sin(time.mul(1.1).add(ph)), 0, sin(time.mul(0.9).add(ph.mul(1.7)))).mul(h01.mul(h01).mul(0.35)).mul(part)));
  m.colorNode = Fn(() => {
    const up = normalWorld.y.mul(0.5).add(0.5), depth = smoothstep(0.1, 0.9, attribute('position', 'vec3').y);
    const speck = fract(sin(dot(attribute('position', 'vec3').mul(97.0), vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
    return vec4(mix(vec3(0.16, 0.13, 0.1), tint.mul(1.05).mul(up.mul(0.5).add(0.6)).mul(depth.mul(0.4).add(0.7)).mul(speck.mul(0.35).add(0.8)), part), 1);
  })();
  return m;
}

// which grown variants stand for which species, and their crown tints
const VARIANTS = { spruce: ['spruce_0', 'spruce_1'], fir: ['fir_0'], pine: ['pine_0'], oak: ['broad_0', 'broad_1'], beech: ['broad_0', 'broad_1'], alder: ['broad_1'], willow: ['broad_1'], birch: ['broad_2'] };
const TINT = { spruce: [0.22, 0.33, 0.24], fir: [0.24, 0.36, 0.25], pine: [0.34, 0.42, 0.26], oak: [0.42, 0.52, 0.3], beech: [0.46, 0.58, 0.3], alder: [0.38, 0.5, 0.3], willow: [0.55, 0.62, 0.38], birch: [0.55, 0.66, 0.34] };
// the city's land-cover codes that have no wild trees (field, pasture, yard, square, built, street)
const CLEARED = [0, 1, 1, 0, 1, 0, 1, 1, 1];
const coverAt = (g, x, z) => { const i = Math.floor((x - g.origin[0]) / g.dx), k = Math.floor((z - g.origin[1]) / g.dx); return i >= 0 && k >= 0 && i < g.nx && k < g.nz ? g.data[k * g.nx + i] : 0; };
const variantOf = (sp, turn) => { const list = VARIANTS[sp]; return list[Math.floor((turn / (Math.PI * 2)) * 997) % list.length]; };
const tintOf = (sp, turn, s) => { const t = TINT[sp], v = 0.85 + 0.3 * ((turn * 7.3) % 1); return [t[0] * v, t[1] * v * (0.95 + 0.1 * ((s * 13) % 1)), t[2] * v]; };

export function createVegetation(renderer, { world, U: PU, terrain }) {
  const group = new THREE.Group(); group.name = 'vegetation';
  const U = { eye: uniform(new THREE.Vector3()), seed: uniform(1, 'uint') };
  const geo = shapes(), mat = shapeMaterial(U), dummy = new THREE.Object3D(), col = new THREE.Color(), dir = new THREE.Vector3();
  let pack = null, clear = null, cover = null, lastBuild = new THREE.Vector3(1e9, 0, 0), frame = 0, seed = 1, forest = null, obst = null;
  // ---- the simple shapes (near only): shrubs, and the trees until the grown ones load
  const CAP = { conifer: 20000, broad: 20000, shrub: 12000 }, meshes = {};
  for (const kind of Object.keys(CAP)) {
    const g = geo[kind].clone(), tint = new THREE.InstancedBufferAttribute(new Float32Array(CAP[kind] * 3), 3), site = new THREE.InstancedBufferAttribute(new Float32Array(CAP[kind] * 4), 4);
    g.setAttribute('tint', tint); g.setAttribute('site', site);
    const m = new THREE.InstancedMesh(g, mat, CAP[kind]); m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.name = kind;
    group.add(m); meshes[kind] = m;
  }
  // ---- the obstacles (the city's buildings and walls) on the GPU, for the far trees' clearings
  const OB = { on: uniform(0), nx: uniform(1, 'int'), nz: uniform(1, 'int'), dx: uniform(1), ox: uniform(0), oz: uniform(0) };
  const OMAX = 2048 * 2048, obstBuf = new THREE.StorageBufferAttribute(new Float32Array(OMAX), 1), obstNode = storage(obstBuf, 'float', OMAX);
  // ---- the grown trees: near geometry, and the impostors baked from it
  let grown = null, gmesh = null;
  const tm = treeMaterials(PU);
  for (const m of [tm.bark, tm.leaves, tm.needles]) m.positionNode = dissolve(U, positionLocal);
  loadTrees().then(t => {
    if (!t) return; grown = t; gmesh = {};
    const names = Object.keys(t);
    for (const name of names) {
      const v = t[name], fol = v.kind === 'broad' ? tm.leaves : tm.needles;
      gmesh[name] = [[v.cards, 1500], [v.cardsLow, 5000]].map(([cg, cap]) => {
        const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3), site = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
        const cards = cg.clone(); cards.setAttribute('tint', tint); cards.setAttribute('site', site);
        const wood = v.wood.clone(); wood.setAttribute('site', site);
        const mc = new THREE.InstancedMesh(cards, fol, cap), mw = new THREE.InstancedMesh(wood, tm.bark, cap);
        for (const m of [mc, mw]) { m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; group.add(m); }
        return { cards: mc, wood: mw, tint, site, cap };
      });
    }
    meshes.conifer.visible = meshes.broad.visible = false;
    // the impostors: each variant's bark and cards, unlit, from 64 directions
    const barkC = new THREE.Color(0x4a3c30);
    const items = names.map(name => {
      const v = t[name], o = new THREE.Group(), cell = v.kind === 'broad' ? 1 : 0;
      const leaf = texture(tm.texture, vec2(uv().x.mul(0.5).add(cell * 0.5), uv().y));
      const bark = new THREE.Mesh(v.wood, tm.bark), cards = new THREE.Mesh(v.cards, tm.leaves);
      bark.userData.impostor = captureMaterials({ colorNode: vec4(barkC.r, barkC.g, barkC.b, 1) });
      cards.userData.impostor = captureMaterials({ colorNode: vec4(leaf.rgb.mul(1.45).mul(float(1).sub(attribute('depth', 'float').mul(0.55))), 1), opacityNode: leaf.a, alphaTest: 0.5, side: THREE.DoubleSide, translucency: 0.6 });
      o.add(bark, cards);
      const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2 * 0.92;
      return { object: o, center: [c.x, c.y, c.z], radius: r, height: v.height };
    });
    const atlas = bakeImpostors(renderer, items, { frames: 8, size: 128, columns: 4 });
    makeForest(atlas, items.map(it => ({ centre: it.center[1] / it.height, radius: it.radius / it.height })), names);
    window.__impostors = atlas;
    lastBuild.set(1e9, 0, 0);
  });

  // ---- the far trees on the GPU: the same scatter as scatterTile's, as TSL over the terrain's own buffers
  function makeForest(atlas, slots, names) {
    // the species tables: per biome its species' cumulative shares (ecoscatter's ECOSYSTEMS); per species its height,
    // tint and up to two grown variants (atlas slots)
    const spx = [], cum = [];
    for (let b = 0; b < 13; b++) { const list = ECOSYSTEMS[b] ?? []; let acc = 0; for (let j = 0; j < 5; j++) { const e = list[Math.min(j, list.length - 1)]; if (j < list.length) acc += e[1]; spx.push(list.length ? SPECIES.indexOf(e[0]) : -1); cum.push(j < list.length ? acc : 2); } }
    const SPX = uniformArray(spx, 'float'), CUM = uniformArray(cum, 'float');
    const H = uniformArray(SPECIES.map(s => LOOK[s][0]), 'float'), T = uniformArray(SPECIES.map(s => new THREE.Vector3(...(TINT[s] ?? [0, 0, 0]))), 'vec3');
    const VA = uniformArray(SPECIES.map(s => (VARIANTS[s] ? names.indexOf(VARIANTS[s][0]) : -1)), 'float'), VB = uniformArray(SPECIES.map(s => (VARIANTS[s] ? names.indexOf(VARIANTS[s][VARIANTS[s].length - 1]) : -1)), 'float'), VN = uniformArray(SPECIES.map(s => (VARIANTS[s] ? VARIANTS[s].length : 0)), 'float');
    const ob = xz => { const i = floor(xz.x.sub(OB.ox).div(OB.dx)), k = floor(xz.y.sub(OB.oz).div(OB.dx)), inside = i.greaterThanEqual(0).and(k.greaterThanEqual(0)).and(i.lessThan(float(OB.nx))).and(k.lessThan(float(OB.nz))).and(OB.on.greaterThan(0.5));
      return select(inside, obstNode.element(int(max(k, 0)).mul(OB.nx).add(int(max(i, 0)))), float(0)); };
    const density = xz => { const c = terrain.cellAt(xz), d = terrain.vegBL(xz).mul(DENSITY).add(select(c.biome.round().equal(3), float(0.0008), float(0)));
      const cv = terrain.coverNearest(xz).round(), cleared = cv.equal(1).or(cv.equal(2)).or(cv.equal(4)).or(cv.equal(6)).or(cv.equal(7)).or(cv.equal(8));
      // (and none in a river's bed: the grid's water cells mark only its middle)
      const rv = terrain.riverNode(xz), inRiver = rv.z.greaterThan(0.5).and(rv.x.lessThan(1.5));
      return select(c.wet.greaterThan(0.5).or(c.slope.greaterThan(1.1)).or(terrain.editWeightNearest(xz).greaterThan(0.4)).or(ob(xz).greaterThan(0)).or(cleared).or(inRiver), float(0), d); };
    const species = (xz, u, site) => {
      const base = int(terrain.cellAt(xz).biome.round()).mul(5); let sp = float(-1);
      for (let j = 4; j >= 0; j--) sp = select(u.lessThan(CUM.element(base.add(j))), SPX.element(base.add(j)), sp);
      const s = int(max(sp, 0)), n = VN.element(s), pick = floor(site.turn.div(Math.PI * 2).mul(997)).mod(max(n, 1));
      const slot = select(sp.lessThan(0).or(n.lessThan(0.5)), float(-1), select(pick.lessThan(0.5), VA.element(s), VB.element(s)));
      const v = fract(site.turn.mul(7.3)).mul(0.3).add(0.85), t = T.element(s);
      return { slot, height: H.element(s), tint: vec3(t.x.mul(v), t.y.mul(v).mul(fract(site.scale.mul(13)).mul(0.1).add(0.95)), t.z.mul(v)) };
    };
    forest = createForest({ atlas, slots, rings: [{ to: 600, every: 1, grow: 1, parallax: 6 }, { to: 1500, every: 2, grow: 1.3 }, { to: 3500, every: 4, grow: 1.6, blend: 1 }],
      spacing: SPACING, jitter: JITTER, seed: U.seed, clump: CLUMP, density, species, ground: xz => terrain.groundBL(xz), near: NEAR, fade: 70, viewPos: U.eye, albedoScale: 0.85 });
    group.add(forest.group);
    forest.group.visible = !!pack;
  }
  function scatterTile(ti, tk) {
    const g = pack.grid, F = pack.fields, x0 = ti * TILE, z0 = tk * TILE;
    const cellOf = (x, z) => Math.min(g.nz - 1, Math.max(0, Math.floor((z - g.origin[1]) / g.dx))) * g.nx + Math.min(g.nx - 1, Math.max(0, Math.floor((x - g.origin[0]) / g.dx)));
    const r = scatterArea({ x0, z0, x1: x0 + TILE, z1: z0 + TILE, spacing: SPACING, jitter: JITTER, seed, clump: CLUMP,
      density: (x, z) => { const c = cellOf(x, z); if (F.water[c] || F.slope[c] > 1.1) return 0; if (clear && clear(x, z)) return 0; if (world.channels && bankOffset(world.channels, g, x, z) < 1.5) return 0; if (cover && CLEARED[coverAt(cover, x, z)]) return 0; return sampleBL(F.vegetation, g, x, z) * DENSITY + (F.biome[c] === 3 ? 0.0008 : 0); },
      pick: (x, z, u) => pickSpecies(F.biome[cellOf(x, z)], u) });
    const out = [];
    for (let i = 0; i < r.count; i++) { const x = r.x[i], z = r.z[i]; out.push({ x, z, y: world.heightAt(x, z), sp: SPECIES[r.species[i]], s: r.scale[i], turn: r.turn[i], hk: hash01(seed, Math.floor(x / SPACING), Math.floor(z / SPACING), 9) }); }
    return out;
  }
  const tiles = createTileCache({ produce: key => { const [i, k] = key.split(',').map(Number); return scatterTile(i, k); }, capacity: 64, perCall: 4 });
  // (only the trees in view, with a margin: a sphere round each against the view frustum widened by 25 m, so a turn of the
  // head or a shadow from just behind is covered until the next rebuild)
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sph = new THREE.Sphere(), lastDir = new THREE.Vector3();
  function rebuild(camera) {
    const c = camera.position, n = { conifer: 0, broad: 0, shrub: 0 }, gn = {};
    camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); camera.getWorldDirection(lastDir);
    if (gmesh) for (const k of Object.keys(gmesh)) gn[k] = [0, 0];
    for (const [, t] of tiles.entries()) for (const tr of t) {
      const d = Math.hypot(tr.x - c.x, tr.z - c.z, tr.y - c.y); if (d > NEAR[1] + 10) continue;
      const kind = KIND[tr.sp], [h, hex] = LOOK[tr.sp];
      sph.center.set(tr.x, tr.y + h * 0.5, tr.z); sph.radius = h * 0.6 + 25; if (d > 30 && !frustum.intersectsSphere(sph)) continue;
      if (gmesh && VARIANTS[tr.sp]) {
        const name = variantOf(tr.sp, tr.turn), lv = d < LOW ? 0 : 1, G = gmesh[name][lv], k = gn[name][lv]; if (k >= G.cap) continue; gn[name][lv]++;
        const sc = h * tr.s / grown[name].height;
        dummy.position.set(tr.x, tr.y - 0.25, tr.z); dummy.rotation.set(0, tr.turn, 0); dummy.scale.set(sc, sc, sc); dummy.updateMatrix();
        G.cards.setMatrixAt(k, dummy.matrix); G.wood.setMatrixAt(k, dummy.matrix);
        G.tint.setXYZ(k, ...tintOf(tr.sp, tr.turn, tr.s)); G.site.setXYZW(k, tr.x, tr.y, tr.z, tr.hk);
        continue;
      }
      const m = meshes[kind]; if (n[kind] >= CAP[kind]) continue;
      const sc = h * tr.s;
      dummy.position.set(tr.x, tr.y - 0.2, tr.z); dummy.rotation.set(0, tr.turn, 0); dummy.scale.set(sc, sc, sc); dummy.updateMatrix();
      const k = n[kind]++; m.setMatrixAt(k, dummy.matrix);
      col.setHex(hex).offsetHSL(((tr.turn % 0.1) - 0.05) * 0.5, ((tr.s * 7) % 0.2) - 0.14, ((tr.turn * 3) % 0.1) - 0.05);
      m.geometry.attributes.tint.setXYZ(k, col.r, col.g, col.b);
      // (shrubs are never impostors: they stay to the edge of the near range)
      m.geometry.attributes.site.setXYZW(k, tr.x, tr.y, tr.z, kind === 'shrub' ? 2 : tr.hk);
    }
    for (const kind of Object.keys(meshes)) { const m = meshes[kind]; m.count = n[kind]; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.tint.needsUpdate = true; m.geometry.attributes.site.needsUpdate = true; }
    if (gmesh) for (const [name, L] of Object.entries(gmesh)) L.forEach((G, lv) => { G.cards.count = G.wood.count = gn[name][lv]; G.cards.instanceMatrix.needsUpdate = G.wood.instanceMatrix.needsUpdate = true; G.tint.needsUpdate = G.site.needsUpdate = true; });
    lastBuild.copy(c);
  }
  const hideNear = () => { for (const m of Object.values(meshes)) m.count = 0; if (gmesh) for (const L of Object.values(gmesh)) for (const G of L) G.cards.count = G.wood.count = 0; };
  const api = {
    group, enabled: true, get forest() { return forest; },
    setPack(p) { pack = p; seed = (p.settings.seed | 0) + 11; U.seed.value = seed; tiles.clear(); lastBuild.set(1e9, 0, 0); hideNear(); if (forest) forest.group.visible = true; },
    clear() { pack = null; tiles.clear(); hideNear(); if (forest) forest.group.visible = false; },
    // the city's land cover: no wild trees on its fields, pasture, yards, squares, built land or streets
    setCover(cv) { cover = cv?.grid ?? null; tiles.clear(); lastBuild.set(1e9, 0, 0); },
    // the city's land: no trees where it has built (obstacles) or levelled the ground (the GPU forest reads both too)
    setClearings(o, e) {
      obst = { o, e };
      const at = (g, x, z) => { const i = Math.floor((x - g.origin[0]) / g.dx), k = Math.floor((z - g.origin[1]) / g.dx); return i >= 0 && k >= 0 && i < g.nx && k < g.nz ? g.data[k * g.nx + i] : 0; };
      clear = (o || e) ? (x, z) => (o && at(o, x, z) > 0) || (e && at(e.weight, x, z) > 0.4) : null;
      if (o && o.nx * o.nz <= OMAX) { obstBuf.array.fill(0); obstBuf.array.set(o.data); obstBuf.needsUpdate = true; OB.on.value = 1; OB.nx.value = o.nx; OB.nz.value = o.nz; OB.dx.value = o.dx; OB.ox.value = o.origin[0]; OB.oz.value = o.origin[1]; }
      else { if (o) console.warn('obstacles grid too big for the far trees', o.nx, o.nz); OB.on.value = 0; }
      tiles.clear(); lastBuild.set(1e9, 0, 0);
    },
    update(camera) {
      U.eye.value.copy(camera.position);
      if (!api.enabled) { group.visible = false; return; }
      const c = camera.position, above = c.y - world.heightAt(c.x, c.z);
      group.visible = above < 4000;
      if (forest) forest.update(camera);
      if (!pack || ++frame % 6 || !group.visible) return;
      // the near tiles (nearest first, scattered a few a frame, the rest dropped); none when the camera is above their reach
      if (above > NEAR[1] + 30) { if (lastBuild.x < 1e8) { hideNear(); lastBuild.set(1e9, 0, 0); } return; }
      const want = [], r = Math.ceil((NEAR[1] + 30) / TILE), ci = Math.floor(c.x / TILE), ck = Math.floor(c.z / TILE);
      for (let k = ck - r; k <= ck + r; k++) for (let i = ci - r; i <= ci + r; i++) {
        const cx = (i + 0.5) * TILE, cz = (k + 0.5) * TILE, d = Math.hypot(cx - c.x, cz - c.z);
        if (d > NEAR[1] + TILE || Math.abs(cx) > 10240 || Math.abs(cz) > 10240) continue;
        want.push([d, `${i},${k}`]);
      }
      want.sort((a, b) => a[0] - b[0]);
      const keys = want.map(w => w[1]), made = tiles.want(keys); tiles.keepOnly(keys);
      if (made || lastBuild.distanceTo(c) > 15 || camera.getWorldDirection(dir).dot(lastDir) < 0.97) rebuild(camera);
    },
  };
  return api;
}
