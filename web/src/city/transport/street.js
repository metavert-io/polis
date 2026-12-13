// Modern streets near the camera: cars parked along the kerbs of town streets from the 1950s (half on the pavement in
// narrow ones, gaps at junctions and driveways), a multi-storey car park near the centre from 1968 (open decks on
// columns, parapets, a ramp, cars on every deck), and cyclists from the 1970s (more from the 1990s) riding the kerbside
// of the streets round the camera, waiting at red lights. Instanced, picked again as the camera moves; the cars are the
// city's own bodies (cars.js).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, vec3, float, step, select, positionLocal, instancedBufferAttribute, positionGeometry, sin, cos, time } from 'three/tsl';
import { TYPES, bodyGeometry, bodyMaterial, plateAtlas, wheelGeometry } from '../cars.js';
import { inset, centroid, minAreaRect, pointInPolygon, signalState } from 'daedala/city';

const alive = (a, y) => (a.year ?? 0) <= y && (a.until ?? 1e9) > y;
const PAINT = [[0.7, 0.71, 0.72], [0.9, 0.9, 0.88], [0.05, 0.05, 0.055], [0.55, 0.06, 0.05], [0.08, 0.18, 0.42], [0.35, 0.36, 0.37], [0.2, 0.3, 0.22], [0.6, 0.5, 0.3]];
const typeFor = (y, r) => (y < 1960 ? 'saloon30' : y < 1982 ? (r < 0.75 ? 'saloon60' : 'hatch') : r < 0.5 ? 'hatch' : r < 0.75 ? 'suv' : r < 0.9 ? 'saloon60' : 'van');
const rnd = s => { const v = Math.sin(s * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };

export function createStreet(plan, { look, ground, lite, api, net, inOld }) {
  const U = look.U, group = new THREE.Group(); group.name = 'city-street-modern';
  const P = lite.transport?.parking;
  // ---------------------------------------------------------------- parked cars (bodies by type, wheels)
  const plates = plateAtlas(), CAP = 160, kinds = {};
  for (const name of ['saloon30', 'saloon60', 'hatch', 'suv', 'van']) {
    const T = TYPES[name], geo = bodyGeometry(T), A = { paint: new Float32Array(CAP * 3), metal: new Float32Array(CAP), seed: new Float32Array(CAP) };
    for (const [k, arr] of Object.entries(A)) geo.setAttribute(k, new THREE.InstancedBufferAttribute(arr, k === 'paint' ? 3 : 1));
    const body = new THREE.InstancedMesh(geo, bodyMaterial(T, plates, U), CAP); body.count = 0; body.frustumCulled = false; body.castShadow = true; body.receiveShadow = true; body.name = 'city-parked-' + name;
    const wheels = new THREE.InstancedMesh(wheelGeometry(T.R), new THREE.MeshStandardNodeMaterial({ color: 0x111112, roughness: 0.8 }), CAP * 4); wheels.count = 0; wheels.frustumCulled = false; wheels.name = 'city-parked-wheels';
    group.add(body, wheels); kinds[name] = { T, body, wheels, A, n: 0 };
  }
  // beyond 70 m a parked car is a box of its colour (two boxes, 24 triangles)
  const farBox = (() => {
    const geo = mergeGeometries([new THREE.BoxGeometry(4.2, 0.75, 1.75).translate(0, 0.6, 0), new THREE.BoxGeometry(2.2, 0.55, 1.55).translate(-0.2, 1.25, 0)].map(g => { g.deleteAttribute('uv'); return g; }));
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardNodeMaterial({ roughness: 0.45 }), 1500); mesh.count = 0; mesh.frustumCulled = false; mesh.name = 'city-parked-far';
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(1500 * 3), 3); group.add(mesh); return { mesh, n: 0 };
  })();
  const NEAR = 70, C3 = new THREE.Color();
  let camX = 0, camZ = 0;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  function park(name, x, z, yaw, k, y0 = null) {
    if (Math.hypot(x - camX, z - camZ) > NEAR) {
      if (farBox.n >= 1500) return; const T = TYPES[name]; Q.setFromAxisAngle(UP, -yaw); V.set(x, y0 ?? ground(x, z), z); S.set(T.L / 4.2, 1, T.W / 1.75); M4.compose(V, Q, S); S.set(1, 1, 1);
      farBox.mesh.setMatrixAt(farBox.n, M4); C3.setRGB(...PAINT[Math.floor(rnd(k) * PAINT.length)]); farBox.mesh.setColorAt(farBox.n, C3); farBox.n++; return;
    }
    const K = kinds[name]; if (!K || K.n >= CAP) return;
    const T = K.T, i = K.n++, y = y0 ?? ground(x, z);
    Q.setFromAxisAngle(UP, -yaw); V.set(x, y, z); M4.compose(V, Q, S); K.body.setMatrixAt(i, M4);
    K.A.paint.set(PAINT[Math.floor(rnd(k) * PAINT.length)], i * 3); K.A.metal[i] = rnd(k * 3.1) > 0.5 ? 0.6 : 0.1; K.A.seed[i] = k % 16;
    for (const [fx, fz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const p = new THREE.Vector3(fx * T.wb, T.R, fz * (T.W / 2 - 0.13)).applyQuaternion(Q).add(V); K.wheels.setMatrixAt(i * 4 + (fx > 0 ? 0 : 2) + (fz > 0 ? 0 : 1), M4.compose(p, Q, S)); }
    M4.identity();
  }
  // ---------------------------------------------------------------- the multi-storey (static, from its year)
  let deckY = [];
  if (P) {
    const poly = inset(P.poly, 1.0)[0] ?? P.poly, g0 = Math.min(...poly.map(p => ground(p[0], p[1]))), H = 3.0, parts = [];
    const shape = new THREE.Shape(poly.map(p => new THREE.Vector2(p[0], -p[1])));
    for (let k = 1; k <= P.levels; k++) { const slab = new THREE.ExtrudeGeometry(shape, { depth: 0.35, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, g0 + k * H - 0.35, 0); parts.push([slab, 0]); deckY.push(g0 + k * H); }
    deckY.unshift(g0 + 0.05);
    const box = minAreaRect(poly);
    for (let a = -box.hl + 2; a <= box.hl - 2; a += 8) for (let b = -box.hw + 2; b <= box.hw - 2; b += 8) { const x = box.cx + box.ux * a - box.uz * b, z = box.cz + box.uz * a + box.ux * b; if (!pointInPolygon(x, z, poly)) continue; parts.push([new THREE.BoxGeometry(0.5, P.levels * H, 0.5).translate(x, g0 + P.levels * H / 2, z), 1]); }
    // parapets: a band round every deck (open between)
    for (let k = 1; k <= P.levels; k++) for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); parts.push([new THREE.BoxGeometry(L, 1.0, 0.25).rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0])).translate((a[0] + b[0]) / 2, g0 + k * H + 0.5, (a[1] + b[1]) / 2), 2]); }
    // a stair tower at one corner and a ramp along the front
    const c0 = poly[0]; parts.push([new THREE.BoxGeometry(4, P.levels * H + 2.5, 4).translate(c0[0] + (box.cx - c0[0]) * 0.08, g0 + (P.levels * H + 2.5) / 2, c0[1] + (box.cz - c0[1]) * 0.08), 3]);
    const gs = parts.map(([g, k]) => { const h = g.index ? g.toNonIndexed() : g; h.deleteAttribute('uv'); h.computeVertexNormals(); h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(h.attributes.position.count).fill(k), 1)); return h; });
    const geo = mergeGeometries(gs);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
    const part = attribute('part', 'float');
    m.positionNode = positionLocal.mul(step(P.year, U.year));
    m.colorNode = select(part.equal(3), vec3(0.5, 0.48, 0.45), select(part.equal(2), vec3(0.62, 0.6, 0.56), vec3(0.56, 0.55, 0.53)));
    const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'city-multistorey'; group.add(mesh);
  }
  // ---------------------------------------------------------------- cyclists: a bicycle and its rider
  const BCAP = 120, BA = new THREE.InstancedBufferAttribute(new Float32Array(BCAP * 4), 4), BB = new THREE.InstancedBufferAttribute(new Float32Array(BCAP * 4), 4);
  const bikes = (() => {
    const parts = [[new THREE.TorusGeometry(0.34, 0.025, 5, 18).translate(0.52, 0.34, 0), 0], [new THREE.TorusGeometry(0.34, 0.025, 5, 18).translate(-0.52, 0.34, 0), 0], [new THREE.BoxGeometry(1.05, 0.04, 0.04).rotateZ(0.12).translate(0, 0.62, 0), 1], [new THREE.BoxGeometry(0.04, 0.5, 0.04).translate(-0.18, 0.55, 0), 1], [new THREE.BoxGeometry(0.04, 0.45, 0.04).translate(0.45, 0.62, 0), 1],
      [new THREE.CylinderGeometry(0.16, 0.18, 0.62, 7).rotateZ(-0.35).translate(-0.08, 1.2, 0), 2], [new THREE.SphereGeometry(0.11, 8, 6).translate(0.08, 1.62, 0), 3], [new THREE.BoxGeometry(0.1, 0.55, 0.1).translate(-0.12, 0.72, 0.12), 4], [new THREE.BoxGeometry(0.1, 0.55, 0.1).translate(-0.12, 0.72, -0.12), 4], [new THREE.BoxGeometry(0.5, 0.06, 0.06).rotateZ(-0.6).translate(0.22, 1.18, 0.14), 2], [new THREE.BoxGeometry(0.5, 0.06, 0.06).rotateZ(-0.6).translate(0.22, 1.18, -0.14), 2]];
    const gs = parts.map(([g, k]) => { const h = g.toNonIndexed(); h.deleteAttribute('uv'); h.computeVertexNormals(); h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(h.attributes.position.count).fill(k), 1)); return h; });
    const geo = mergeGeometries(gs), ia = instancedBufferAttribute(BA), ib = instancedBufferAttribute(BB), g = positionGeometry, part = attribute('part', 'float');
    const c = cos(ia.w), s = sin(ia.w), leg = select(part.equal(4), sin(time.mul(ib.y.mul(3)).add(g.z.mul(20))).mul(0.12), float(0));
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
    const lx = g.x.add(leg), ly = g.y;
    m.positionNode = ia.xyz.add(vec3(lx.mul(c).sub(g.z.mul(s)), ly, lx.mul(s).add(g.z.mul(c))));
    m.colorNode = select(part.equal(0), vec3(0.05), select(part.equal(1), vec3(0.15, 0.25, 0.45).mul(ib.x.add(0.5)), select(part.equal(2), vec3(0.6, 0.15, 0.1).mul(ib.x.mul(1.5).add(0.3)), select(part.equal(3), vec3(0.7, 0.55, 0.42), vec3(0.1, 0.12, 0.2)))));
    const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.name = 'city-cyclists'; group.add(mesh); return mesh;
  })();
  const riders = [];
  function seedRiders(camera, y) {
    riders.length = 0;
    if (y < 1972) return;
    const cx = camera.position.x, cz = camera.position.z, R = 450, want = y < 1990 ? 12 : y < 2010 ? 30 : 50;
    const es = [...net.edgesNear(cx - R, cz - R, cx + R, cz + R)].filter(e => { const a = net.attr[e]; return a.kind >= 1 && a.kind <= 2 && alive(a, y) && !a.bridge; });
    for (let k = 0; k < want && es.length; k++) { const e = es[Math.floor(rnd(k + y) * es.length)], from = rnd(k * 7) < 0.5 ? net.a[e] : net.b[e]; riders.push({ e, from, s: rnd(k * 3) * net.length(e), v: 4 + rnd(k * 5) * 2, wait: 0, k }); }
  }
  function stepRider(r, dt, y) {
    if (r.wait > 0) { r.wait -= dt; return; }
    const L = net.length(r.e); r.s += r.v * dt;
    if (r.s < L) return;
    const n = net.other(r.e, r.from), p = api.periodAt(n, y);
    // a red light: wait for the green
    if (p?.control === 'signal' && p.phases) { const st = signalState(p, r.e, api.now()); if (st[0] !== 'green') { r.s = L; r.wait = Math.min(st[1], 40); return; } }
    const opts = net.adj[n].filter(f => f !== r.e && net.attr[f].kind >= 1 && net.attr[f].kind <= 2 && alive(net.attr[f], y));
    if (!opts.length) { r.from = n; r.s = 0; return; }
    r.e = opts[Math.floor(Math.random() * opts.length)]; r.from = n; r.s = 0;
  }
  // ---------------------------------------------------------------- where not to park, and driveways
  // (no car on a bridge over the canal or its approaches: 16 m either side of where a street crosses it)
  const canals = (lite.transport?.canals ?? []).map(c => ({ from: c.from ?? 0, to: c.to ?? 1e9, path: c.path }));
  const crossCache = new Map();
  function canalCrossings(e, y) {
    let out = crossCache.get(e); if (out === undefined) {
      out = []; const A = [net.x[net.a[e]], net.z[net.a[e]]], B = [net.x[net.b[e]], net.z[net.b[e]]], L = net.length(e) || 1;
      for (const c of canals) for (let i = 0; i + 1 < c.path.length; i++) { const p = c.path[i], q = c.path[i + 1], d = (B[0] - A[0]) * (q[1] - p[1]) - (B[1] - A[1]) * (q[0] - p[0]); if (Math.abs(d) < 1e-9) continue; const t = ((p[0] - A[0]) * (q[1] - p[1]) - (p[1] - A[1]) * (q[0] - p[0])) / d, u = ((p[0] - A[0]) * (B[1] - A[1]) - (p[1] - A[1]) * (B[0] - A[0])) / d; if (t >= -0.05 && t <= 1.05 && u >= 0 && u <= 1) out.push({ s: t * L, from: c.from, to: c.to }); }
      crossCache.set(e, out);
    }
    return out.filter(q => q.from <= y && q.to > y);
  }
  // the suburbs' detached houses (by 120 m cell): a car on the drive in front of about two in three, off the street
  const homes = new Map(), HC = 120;
  (lite.buildings ?? []).forEach((b, k) => {
    if (b.type !== 'house' || !b.front || !b.lot) return;
    let cx = 0, cz = 0; for (const p of b.lot) { cx += p[0]; cz += p[1]; } cx /= b.lot.length; cz /= b.lot.length;
    let [a, c] = b.front; if ((c[0] - a[0]) * (cz - a[1]) - (c[1] - a[1]) * (cx - a[0]) < 0) [a, c] = [c, a];
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, t = [(c[0] - a[0]) / L, (c[1] - a[1]) / L], n = [-t[1], t[0]];
    const key = `${Math.floor(cx / HC)},${Math.floor(cz / HC)}`; if (!homes.has(key)) homes.set(key, []);
    homes.get(key).push({ k, born: b.born, died: b.died ?? 1e9, a, t, n, L });
  });
  // ---------------------------------------------------------------- picking
  const last = new THREE.Vector3(1e9, 0, 0); let lastYear = -1;
  function pickParked(camera, y) {
    for (const K of Object.values(kinds)) K.n = 0;
    farBox.n = 0;
    const cx = camera.position.x, cz = camera.position.z, R = 200; let k = 0; camX = cx; camZ = cz;
    if (y < 1950) { flush(); return; }
    for (const e of net.edgesNear(cx - R, cz - R, cx + R, cz + R)) {
      const a = net.attr[e]; if (a.kind !== 1 || !alive(a, y) || a.bridge || a.suburb && y < 1965) continue;
      const na = net.a[e], nb = net.b[e], L = net.length(e); if (L < 8) continue;
      const mx = (net.x[na] + net.x[nb]) / 2, mz = (net.z[na] + net.z[nb]) / 2; if (Math.hypot(mx - cx, mz - cz) > R) continue;
      if (inOld(mx, mz) && y < 1990) continue;
      const u = [(net.x[nb] - net.x[na]) / L, (net.z[nb] - net.z[na]) / L], hc = api.halfCarriage(a), yaw = Math.atan2(u[1], u[0]);
      // gaps near junctions (12 m) and the canal's bridges, a car every 5.8 m or so, some spaces empty; in the suburbs few at
      // the kerb (they stand on the drives)
      const da = net.adj[na].length >= 3 ? 12 : 0, db = net.adj[nb].length >= 3 ? 12 : 0, cx2 = canalCrossings(e, y), empty = a.suburb ? 0.9 : y < 1970 ? 0.55 : 0.3;
      for (const side of [1, -1]) for (let s = da + 3; s < L - db - 3; s += 5.8) {
        if (cx2.some(q => Math.abs(q.s - s) < 16)) continue;
        const h = rnd(e * 13.1 + s * 0.7 + side); if (h < empty) continue;
        const o = side * (hc + 0.45), x = net.x[na] + u[0] * s - u[1] * o, z = net.z[na] + u[1] * s + u[0] * o;
        park(typeFor(y, rnd(h * 91)), x, z, side > 0 ? yaw : yaw + Math.PI, k++);
      }
    }
    // the drives: in front of the house, beside its middle, nose toward it
    if (y >= 1960) for (let i = Math.floor((cx - R) / HC); i <= Math.floor((cx + R) / HC); i++) for (let j = Math.floor((cz - R) / HC); j <= Math.floor((cz + R) / HC); j++) {
      for (const hm of homes.get(`${i},${j}`) ?? []) {
        if (hm.born > y || hm.died <= y || rnd(hm.k * 1.7 + 3) > 0.66) continue;
        const side = rnd(hm.k * 2.3) < 0.5 ? -1 : 1, along = hm.L / 2 + side * (hm.L / 2 - 2.8), x = hm.a[0] + hm.t[0] * along + hm.n[0] * 2.6, z = hm.a[1] + hm.t[1] * along + hm.n[1] * 2.6;
        if (Math.hypot(x - cx, z - cz) > R) continue;
        park(typeFor(y, rnd(hm.k * 5.1)), x, z, Math.atan2(hm.n[1], hm.n[0]), k++);
      }
    }
    // the multi-storey's decks, full by day
    if (P && y >= P.year) {
      const box = minAreaRect(P.poly), yaw = Math.atan2(box.uz, box.ux);
      deckY.forEach((dy, lv) => { for (let a = -box.hl + 4; a <= box.hl - 4; a += 2.6) for (const b of [-box.hw + 4, box.hw - 4]) { if (rnd(a * 3 + b + lv) < 0.25) continue; const x = box.cx + box.ux * a - box.uz * b, z = box.cz + box.uz * a + box.ux * b; if (!pointInPolygon(x, z, P.poly)) continue; park(typeFor(y, rnd(a + lv)), x, z, yaw + Math.PI / 2, k++, dy + (lv ? 0.0 : 0)); } });
    }
    flush();
  }
  function flush() {
    farBox.mesh.count = farBox.n; farBox.mesh.visible = farBox.n > 0; for (const at of [farBox.mesh.instanceMatrix, farBox.mesh.instanceColor]) { at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, farBox.n) * at.itemSize); at.needsUpdate = true; }
    for (const K of Object.values(kinds)) { K.body.count = K.n; K.wheels.count = K.n * 4; K.body.visible = K.wheels.visible = K.n > 0; for (const at of [K.body.instanceMatrix, K.wheels.instanceMatrix, ...Object.values(K.body.geometry.attributes).filter(q => q.isInstancedBufferAttribute)]) { at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, at === K.wheels.instanceMatrix ? K.n * 4 : K.n) * at.itemSize); at.needsUpdate = true; } }
  }
  return {
    group,
    update(dt, camera) {
      const y = Math.round(U.year.value), above = camera.position.y - ground(camera.position.x, camera.position.z);
      group.visible = above < 400; if (!group.visible) return;
      if (camera.position.distanceTo(last) > 25 || y !== lastYear) { if (camera.position.distanceTo(last) > 300 || y !== lastYear) seedRiders(camera, y); last.copy(camera.position); lastYear = y; pickParked(camera, y); }
      let n = 0;
      for (const r of riders) {
        stepRider(r, dt, y);
        const e = r.e, L = net.length(e) || 1, a = r.from, b = net.other(e, a), u = [(net.x[b] - net.x[a]) / L, (net.z[b] - net.z[a]) / L], o = api.halfCarriage(net.attr[e]) - 0.5;
        const x = net.x[a] + u[0] * r.s - u[1] * o, z = net.z[a] + u[1] * r.s + u[0] * o;
        if (n < BCAP) { BA.array.set([x, ground(x, z) + 0.1, z, Math.atan2(u[1], u[0])], n * 4); BB.array.set([rnd(r.k), r.wait > 0 ? 0 : r.v, 0, 0], n * 4); n++; }
      }
      bikes.count = n; bikes.visible = n > 0; for (const at of [BA, BB]) { at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, n) * 4); at.needsUpdate = true; }
    },
    stats: () => ({ parked: Object.values(kinds).reduce((s, K) => s + K.n, 0), parkedFar: farBox.n, cyclists: riders.length, multistorey: !!P }),
  };
}
