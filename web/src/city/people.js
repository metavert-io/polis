// People on the streets near the camera: Daedala's crowd figures (body's shapes on a skeleton, clothing as shapes), their
// walk baked once from gait in the city's worker and played by distance walked, so the feet stay put while they stand.
// Clothes and colours by period (tunics, hose and long dresses; coats, hats and skirts; jeans and bright colours), some
// children, some standing at the market's stalls. Three levels: the full body within 40 m, a coarser body to 180 m, a
// coloured card to 420 m, none beyond. Walkers live only round the camera: those left far behind start again near it.
import * as THREE from 'three/webgpu';
import { storage, attribute, instancedBufferAttribute, vec3, vec4, float, int, floor, fract, mix, step, sin, cos, hash, select, uniformArray, positionGeometry, cameraPosition, normalize, transformNormalToView, length, smoothstep, vertexIndex } from 'three/tsl';
import { KIND } from './plan.js';

const v3 = (r, g, b) => new THREE.Vector3(r, g, b);
// palettes by period (0 before 1600, 1 to 1850, 2 to 1945, 3 after) and part: 8 colours each
const PAL = {
  top: [[v3(.35, .24, .15), v3(.45, .2, .12), v3(.55, .5, .42), v3(.2, .28, .15), v3(.2, .25, .38), v3(.4, .33, .22), v3(.3, .3, .28), v3(.5, .4, .3)],
    [v3(.12, .15, .28), v3(.3, .2, .12), v3(.35, .08, .08), v3(.35, .35, .33), v3(.15, .25, .18), v3(.55, .5, .42), v3(.2, .2, .22), v3(.4, .3, .18)],
    [v3(.06, .06, .07), v3(.15, .15, .16), v3(.25, .18, .12), v3(.1, .12, .22), v3(.3, .3, .3), v3(.35, .3, .25), v3(.22, .12, .1), v3(.8, .78, .72)],
    [v3(.15, .3, .6), v3(.6, .12, .1), v3(.85, .85, .83), v3(.8, .7, .2), v3(.2, .45, .25), v3(.08, .08, .09), v3(.45, .45, .47), v3(.8, .45, .55)]],
  bottom: [[v3(.3, .22, .14), v3(.35, .33, .3), v3(.2, .26, .15), v3(.25, .2, .3), v3(.42, .32, .2), v3(.2, .25, .38), v3(.45, .2, .12), v3(.3, .3, .28)],
    [v3(.1, .1, .12), v3(.25, .18, .12), v3(.3, .3, .3), v3(.35, .08, .1), v3(.12, .15, .28), v3(.4, .35, .25), v3(.2, .28, .2), v3(.5, .45, .4)],
    [v3(.05, .05, .06), v3(.3, .08, .12), v3(.1, .12, .22), v3(.25, .25, .26), v3(.2, .15, .1), v3(.35, .3, .26), v3(.15, .2, .15), v3(.4, .38, .35)],
    [v3(.2, .28, .42), v3(.55, .5, .38), v3(.08, .08, .09), v3(.4, .4, .42), v3(.25, .32, .5), v3(.7, .2, .2), v3(.78, .72, .6), v3(.15, .2, .35)]],
};
const SKIN = [v3(.85, .66, .52), v3(.75, .55, .4), v3(.6, .42, .3), v3(.45, .3, .2), v3(.32, .22, .15), v3(.9, .72, .6), v3(.7, .5, .38), v3(.55, .38, .26)];
const HAIR = [v3(.05, .04, .03), v3(.15, .1, .06), v3(.3, .2, .1), v3(.6, .48, .28), v3(.55, .55, .55), v3(.25, .12, .06), v3(.08, .07, .06), v3(.4, .3, .18)];
export const VARIANTS = ['trousers', 'coat', 'longdress', 'skirt'];
const NEAR = 22, MID = 130, FAR = 380, CAP = [60, 320, 900];

export function createPeople(plan, { look, ground, worker, stalls }) {
  const U = look.U, group = new THREE.Group(); group.name = 'city-people';
  const flat = (arr) => uniformArray(arr, 'vec3');
  const pTop = PAL.top.map(flat), pBot = PAL.bottom.map(flat), pSkin = flat(SKIN), pHair = flat(HAIR);
  let ready = false; const levels = [];   // [variant][lod] -> { mesh, A, B, count }
  const walkers = [], standers = [], net = plan.net, C = plan.site.centre;
  // the period's palette: four uniform arrays chosen by the year (a select between them per colour)
  const byEra = (pals, k) => { const e = select(U.year.lessThan(1600), int(0), select(U.year.lessThan(1850), int(1), select(U.year.lessThan(1945), int(2), int(3)))); return select(e.equal(0), pals[0].element(k), select(e.equal(1), pals[1].element(k), select(e.equal(2), pals[2].element(k), pals[3].element(k)))); };
  function colour(tag, seed, variant) {
    const k = i => int(floor(hash(seed.add(i)).mul(8)));
    const top = byEra(pTop, k(1.1)), bot = byEra(pBot, k(2.3)), skin = pSkin.element(k(3.7)), hair = pHair.element(k(4.9));
    const shoes = select(U.year.greaterThan(1960).and(hash(seed.add(5.5)).greaterThan(0.6)), vec3(0.85, 0.85, 0.83), vec3(0.08, 0.06, 0.05));
    const hatC = select(U.year.lessThan(1600), vec3(0.78, 0.75, 0.68), mix(vec3(0.06), vec3(0.3, 0.22, 0.14), step(0.5, hash(seed.add(6.6)))));
    // (cloth reads lighter than it is under the open sky: older, plant-dyed cloth a little darker still)
    const dye = select(U.year.lessThan(1945), float(0.72), float(0.85));
    return select(tag.equal(0), skin, select(tag.equal(1), hair, select(tag.equal(2), top.mul(dye), select(tag.equal(3), bot.mul(dye), select(tag.equal(4), shoes, hatC)))));
  }
  // a mesh for a baked walk: positions from the frames (two blended), turned to the walker's heading
  function walkMesh(w, cap, variant) {
    const n = w.count, F = w.frames, pos = storage(new THREE.StorageBufferAttribute(w.positions, 4), 'vec4', w.positions.length / 4).toReadOnly(), nor = storage(new THREE.StorageBufferAttribute(w.normals, 4), 'vec4', w.normals.length / 4).toReadOnly();
    const g = new THREE.BufferGeometry();
    const rest = new Float32Array(n * 3); for (let v = 0; v < n; v++) { rest[v * 3] = w.positions[(F * n + v) * 4]; rest[v * 3 + 1] = w.positions[(F * n + v) * 4 + 1]; rest[v * 3 + 2] = w.positions[(F * n + v) * 4 + 2]; }
    g.setAttribute('position', new THREE.BufferAttribute(rest, 3)); g.setAttribute('tag', new THREE.BufferAttribute(Float32Array.from(w.tag), 1)); g.setIndex(new THREE.BufferAttribute(w.indices, 1));
    const A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); // (not DynamicDrawUsage: three's WebGPU renderer sends such a buffer whole on every render call, shadow passes too)
    const ia = instancedBufferAttribute(A), ib = instancedBufferAttribute(B);
    const ph = ib.x, standing = step(ph, -0.5), fr = fract(ph).mul(F), f0 = floor(fr), t = fr.sub(f0), f1 = f0.add(1).mod(F);
    const i0 = select(standing.greaterThan(0.5), int(F * n).add(int(vertexIndex)), int(f0).mul(n).add(int(vertexIndex))), i1 = select(standing.greaterThan(0.5), i0, int(f1).mul(n).add(int(vertexIndex)));
    const p = mix(pos.element(i0).xyz, pos.element(i1).xyz, standing.oneMinus().mul(t)), nn = mix(nor.element(i0).xyz, nor.element(i1).xyz, t);
    // a hat only when the period and the person wear one (else it shrinks into the head)
    const tag = attribute('tag', 'float'), seed = ib.z;
    const hatOn = select(U.year.lessThan(1600), step(0.4, hash(seed.add(9.1))), select(U.year.lessThan(1945), step(0.3, hash(seed.add(9.1))), step(0.92, hash(seed.add(9.1)))));
    const pp = select(tag.equal(5).and(hatOn.lessThan(0.5)), vec3(0, 1.62, 0), p);
    const c = cos(ia.w), s = sin(ia.w), sc = ib.y;
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
    m.positionNode = ia.xyz.add(vec3(pp.x.mul(c).add(pp.z.mul(s)), pp.y, pp.z.mul(c).sub(pp.x.mul(s))).mul(sc));
    m.normalNode = transformNormalToView(normalize(vec3(nn.x.mul(c).add(nn.z.mul(s)), nn.y, nn.z.mul(c).sub(nn.x.mul(s)))));
    m.colorNode = colour(tag, seed, variant);
    const mesh = new THREE.Mesh(g, m); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = cap <= 100; mesh.receiveShadow = true; mesh.name = 'city-people-' + variant;
    group.add(mesh);
    return { mesh, A, B, cap, cycle: w.cycle, n: 0 };
  }
  // far: a card standing up, facing the camera, coloured top and bottom
  function cardMesh(cap) {
    const g = new THREE.PlaneGeometry(0.55, 1.72).translate(0, 0.86, 0); const v = new Float32Array(g.attributes.position.count); for (let i = 0; i < v.length; i++) v[i] = g.attributes.position.getY(i);
    const A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); // (not DynamicDrawUsage: three's WebGPU renderer sends such a buffer whole on every render call, shadow passes too)
    const ia = instancedBufferAttribute(A), ib = instancedBufferAttribute(B), P = positionGeometry;
    const toCam = normalize(vec3(cameraPosition.x.sub(ia.x), 0, cameraPosition.z.sub(ia.z))), right = vec3(toCam.z, 0, toCam.x.negate());
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    // a person's outline: narrow at the head, the legs apart below (alpha by shape)
    const y = P.y.div(1.72), half = select(y.greaterThan(0.86), float(0.14), select(y.greaterThan(0.5), float(0.45), float(0.3)));
    m.positionNode = ia.xyz.add(right.mul(P.x.mul(half.mul(2.0)).mul(ib.y))).add(vec3(0, P.y.mul(ib.y), 0));
    m.colorNode = select(y.greaterThan(0.86), pSkin.element(int(floor(hash(ib.z.add(3.7)).mul(8)))), select(y.greaterThan(0.48), byEra(pTop, int(floor(hash(ib.z.add(1.1)).mul(8)))), byEra(pBot, int(floor(hash(ib.z.add(2.3)).mul(8))))));
    const mesh = new THREE.Mesh(g, m); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.name = 'city-people-cards'; group.add(mesh);
    return { mesh, A, B, cap, n: 0 };
  }
  let cards = null;
  worker.postMessage({ type: 'crowd' });
  function onCrowd(m) {
    // m.walks[variant] = [near, mid]
    VARIANTS.forEach((v, i) => { levels[i] = m.walks[v].map((w, l) => walkMesh(w, CAP[l], v)); });
    cards = cardMesh(CAP[2]); ready = true;
  }

  // ---------------------------------------------------------------- the walkers
  const rnd = (() => { let s = 12345; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const alive = (a, y) => (a.year ?? 0) <= y && y < (a.until ?? 1e9);
  function variantFor(y, r) {
    if (y < 1600) return r < 0.45 ? 2 : r < 0.75 ? 0 : 1;
    if (y < 1914) return r < 0.45 ? 2 : r < 0.8 ? 1 : 0;
    if (y < 1960) return r < 0.4 ? 3 : r < 0.75 ? 1 : 0;
    return r < 0.55 ? 0 : r < 0.75 ? 3 : r < 0.9 ? 1 : 2;
  }
  function spawn(w, cx, cz, y, minD) {
    for (let k = 0; k < 30; k++) {
      const a = rnd() * Math.PI * 2, r = minD + rnd() * (FAR * 0.8 - minD), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const q = net.nearestEdge(x, z, 60); if (q.edge < 0) continue;
      const at = net.attr[q.edge]; if (!alive(at, y) || at.bridge || (at.kind === KIND.path && y > 1400) || at.kind > KIND.main) continue;
      // fewer people away from the centre and in the suburbs
      const d = Math.hypot(x - C[0], z - C[1]); if (rnd() > Math.exp(-d / 1800) * 0.9 + 0.1) continue;
      Object.assign(w, { e: q.edge, s: q.t * net.length(q.edge), dir: rnd() < 0.5 ? 1 : -1, side: rnd() < 0.5 ? 1 : -1, v: 1.05 + rnd() * 0.5, ph: rnd(), variant: variantFor(y, rnd()), scale: rnd() < 0.1 ? 0.68 + rnd() * 0.1 : 0.94 + rnd() * 0.12, seed: Math.floor(rnd() * 9999), live: true });
      return true;
    }
    w.live = false; return false;
  }
  const TARGET = y => (y < 1300 ? 40 : y < 1700 ? 160 : y < 1900 ? 300 : 380);
  // people per km of street by period, fewer away from the centre: how many walk round the camera depends on how much street
  // there is round it (a village's few paths carry a few people, not a queue)
  const PER_KM = y => (y < 1300 ? 5 : y < 1700 ? 28 : y < 1900 ? 45 : 50);
  let lastYear = -1, want = 0, areaAt = null;
  function wantHere(cx, cz, y) {
    let L = 0; for (const e of net.edgesNear(cx - 300, cz - 300, cx + 300, cz + 300)) { const a = net.attr[e]; if (!alive(a, y) || a.bridge || a.kind > KIND.main || (a.kind === KIND.path && y > 1400)) continue; L += net.length(e); }
    const d = Math.hypot(cx - C[0], cz - C[1]), central = 0.25 + 0.75 * Math.exp(-d / 1500);
    return Math.min(TARGET(y), Math.round(L / 1000 * PER_KM(y) * central * 1.6));
  }
  return {
    group, onCrowd,
    get count() { return walkers.filter(w => w.live).length; },
    update(dt, camera, show = true) {
      if (!ready) return;
      const y = U.year.value, cx = camera.position.x, cz = camera.position.z, above = camera.position.y - ground(cx, cz);
      const on = show && above < 600 && y >= 1080;
      for (const L of levels) for (const G of L) { G.n = 0; }
      cards.n = 0;
      if (on) {
        // as many walkers as the period has, round the camera; the market's people standing at the stalls
        if (!areaAt || Math.hypot(cx - areaAt[0], cz - areaAt[1]) > 120 || Math.abs(y - areaAt[2]) > 3) { areaAt = [cx, cz, y]; want = wantHere(cx, cz, y); }
        while (walkers.length < want) { const w = {}; spawn(w, cx, cz, y, 0); walkers.push(w); }
        walkers.forEach((w, i) => { w.off = i >= want; });
        if (Math.abs(y - lastYear) > 3) { lastYear = y; for (const w of walkers) spawn(w, cx, cz, y, 0); standers.length = 0;
          for (const it of stalls?.() ?? []) if (it.kind === 'stall' && it.born <= y && it.until > y) for (let k = 0; k < 2; k++) { const a = rnd() * 6.28; standers.push({ x: it.x + Math.cos(a) * 1.8, z: it.z + Math.sin(a) * 1.8, yaw: a + Math.PI, variant: variantFor(y, rnd()), scale: 0.95 + rnd() * 0.1, seed: Math.floor(rnd() * 9999) }); } }
        const put = (x, z, yaw, ph, variant, scale, seed) => {
          const d = Math.hypot(x - cx, z - cz); if (d > FAR || d < 2.5) return;
          const G = d < NEAR ? levels[variant][0] : d < MID ? levels[variant][1] : cards;
          if (G.n >= G.cap) return;
          const gy = ground(x, z); G.A.array.set([x, gy, z, yaw], G.n * 4); G.B.array.set([ph, scale, seed, 0], G.n * 4); G.n++;
        };
        for (const w of walkers) {
          if (w.off) continue;
          if (!w.live) { if (rnd() < 0.05) spawn(w, cx, cz, y, MID); continue; }
          const L = net.length(w.e) || 1; w.s += w.dir * w.v * dt;
          if (w.s < 0 || w.s > L) {
            const nd = w.s < 0 ? net.a[w.e] : net.b[w.e], opts = net.adj[nd].filter(f => { const a = net.attr[f]; return alive(a, y) && !a.bridge && a.kind <= KIND.main && (a.kind > KIND.path || y < 1400); });
            const f = opts.length > 1 ? opts.filter(o => o !== w.e)[Math.floor(rnd() * (opts.length - 1))] : opts[0] ?? w.e;
            w.dir = net.a[f] === nd ? 1 : -1; w.s = w.dir > 0 ? 0 : net.length(f); w.e = f;
          }
          const a = net.a[w.e], b = net.b[w.e], at = net.attr[w.e], LL = net.length(w.e) || 1, t = Math.max(0, Math.min(1, w.s / LL)), ux = (net.x[b] - net.x[a]) / LL, uz = (net.z[b] - net.z[a]) / LL;
          const off = Math.max(0.6, at.width / 2 - (at.kind === KIND.path ? 0.9 : 1.3)) * w.side;
          const x = net.x[a] + (net.x[b] - net.x[a]) * t - uz * off, z = net.z[a] + (net.z[b] - net.z[a]) * t + ux * off;
          if (Math.hypot(x - cx, z - cz) > FAR * 1.1) { spawn(w, cx, cz, y, MID); continue; }
          const cyc = levels[w.variant][0].cycle * w.scale; w.ph = (w.ph + w.v * dt / cyc) % 1;
          put(x, z, Math.atan2(ux * w.dir, uz * w.dir), w.ph, w.variant, w.scale, w.seed);
        }
        for (const s of standers) put(s.x, s.z, s.yaw, -1, s.variant, s.scale, s.seed);
      }
      for (const L of levels) for (const G of L) { G.mesh.count = G.n; G.mesh.visible = G.n > 0; sendInstances(G.n, G.A, G.B); }
      cards.mesh.count = cards.n; cards.mesh.visible = cards.n > 0; sendInstances(cards.n, cards.A, cards.B);
    },
  };
}

// instance buffers sent to the GPU once when they change, only the instances in use
function sendInstances(n, ...attrs) { for (const a of attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n) * a.itemSize); a.needsUpdate = true; } }
