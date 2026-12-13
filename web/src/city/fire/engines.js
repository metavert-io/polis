// The people and engines answering a fire, by era: bucket chains (a line of people from the nearest water), a parish
// engine (a hand pump on wheels, run out by its crew), a horse-drawn steam pump (a brass boiler, its chimney smoking), a
// motor engine with a ladder, a modern engine with its light bar. Each comes along its route over the year's streets
// (the record's, from the worker: the quickest way from its station) in story time, parks at the fire, runs out a hose
// and puts water on it: an arc of water from the branch to the building, drawn in real time.
// Models are a few boxes, cylinders and wheels each (one draw per era, instanced); nothing is sent while nothing moves.
import * as THREE from 'three/webgpu';
import { attribute, uniform, vec3, vec4, float, uv, time, smoothstep, sin, fract, mix, step, positionGeometry, cameraPosition, normalize, cross } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RED = 0x9c1c14, BRASS = 0xb08a3a, DARK = 0x1c1a18, WOOD = 0x6b4a2a, HORSE = 0x4a3524, STEEL = 0x8a8d90, YEL = 0xd8c040, WHITE = 0xd8d8d2, GLASS = 0x1c2630, CHROME = 0xb8bcc0, TYRE = 0x141414, BLUE = 0x2040ff, AMBER = 0xff9a20, LEATHER = 0x2a1a10;
function part(geo, color, m) { const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(m); const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); return g; }
const T = (x, y, z, ry = 0, rz = 0, rx = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r0, r1, h, n = 12) => new THREE.CylinderGeometry(r0, r1, h, n);
const wheel = (r, w) => cyl(r, r, w, 14).rotateX(Math.PI / 2);
// models face +x, stand on y = 0. Old wheels: an iron tyre on a wooden rim, turned spokes, a hub; motor wheels: a tyre and
// a steel disc with its hub
function spoked(P, x, r, z, spokes = 10) {
  P.push(part(new THREE.TorusGeometry(r - 0.04, 0.05, 6, 20), TYRE, T(x, r, z)), part(new THREE.TorusGeometry(r - 0.1, 0.035, 5, 20), WOOD, T(x, r, z)), part(cyl(0.09, 0.09, 0.22, 8).rotateX(Math.PI / 2), BRASS, T(x, r, z)));
  for (let k = 0; k < spokes; k++) P.push(part(box(0.035, r * 1.8, 0.035), RED, T(x, r, z, 0, k / spokes * Math.PI)));
}
function tyred(P, x, r, z, w = 0.3) { P.push(part(wheel(r, w), TYRE, T(x, r, z)), part(wheel(r * 0.6, w + 0.02), CHROME, T(x, r, z)), part(wheel(r * 0.22, w + 0.06), DARK, T(x, r, z))); }
// a horse in harness: body, neck and head, legs in two pairs, tail, collar and traces
function horse(P, x, z) {
  P.push(part(box(1.7, 0.72, 0.46), HORSE, T(x, 1.42, z)), part(box(0.7, 0.32, 0.26), HORSE, T(x + 1.05, 1.9, z, 0, 0.75)), part(box(0.5, 0.22, 0.2), HORSE, T(x + 1.4, 2.12, z, 0, -0.35)));
  for (const [dx, dz] of [[0.65, -0.13], [0.65, 0.13], [-0.6, -0.13], [-0.6, 0.13]]) P.push(part(box(0.13, 1.08, 0.13), HORSE, T(x + dx, 0.55, z + dz)), part(box(0.16, 0.08, 0.16), DARK, T(x + dx, 0.04, z + dz)));
  P.push(part(box(0.12, 0.6, 0.1), DARK, T(x - 0.92, 1.25, z, 0, -0.35)), part(new THREE.TorusGeometry(0.28, 0.07, 5, 10).rotateY(Math.PI / 2), LEATHER, T(x + 0.7, 1.72, z)), part(box(1.9, 0.05, 0.05), LEATHER, T(x - 1.2, 1.35, z + 0.24)), part(box(1.9, 0.05, 0.05), LEATHER, T(x - 1.2, 1.35, z - 0.24)));
}
function model(kind) {
  const P = [];
  if (kind === 'parish') {
    // a hand pump: the wooden cistern on its carriage, the pumping beams (brakes) both sides, the air vessel, a hose reel
    P.push(part(box(2.4, 0.85, 1.15), WOOD, T(0, 1.05, 0)), part(box(2.5, 0.08, 1.25), BRASS, T(0, 1.5, 0)), part(box(2.6, 0.12, 0.9), DARK, T(0, 0.6, 0)));
    P.push(part(cyl(0.18, 0.2, 0.9, 12), BRASS, T(0, 1.9, 0)), part(new THREE.SphereGeometry(0.2, 10, 6), BRASS, T(0, 2.35, 0)));
    for (const z of [-0.85, 0.85]) P.push(part(box(3.4, 0.07, 0.07), WOOD, T(0, 1.75, z)), part(box(0.07, 0.4, 0.07), WOOD, T(0, 1.55, z * 0.85)));
    P.push(part(box(1.4, 0.08, 0.08), WOOD, T(1.85, 0.72, 0)), part(cyl(0.3, 0.3, 0.5, 12).rotateX(Math.PI / 2), RED, T(-1.05, 1.2, 0)));
    for (const z of [-0.72, 0.72]) { spoked(P, -0.8, 0.5, z, 8); spoked(P, 0.8, 0.42, z, 8); }
  } else if (kind === 'steam') {
    // a horse-drawn steam pump: the brass boiler with its bands and the flared chimney, the pump and its air vessel, the
    // driver's box and the stoker's step, big wheels behind, a pair of horses in harness
    P.push(part(box(3.4, 0.28, 1.3), RED, T(0, 1.0, 0)), part(box(0.9, 0.55, 1.25), RED, T(1.1, 1.4, 0)), part(box(0.8, 0.08, 1.3), WOOD, T(1.2, 1.72, 0)), part(box(0.5, 0.1, 1.1), DARK, T(-1.75, 0.55, 0)));
    P.push(part(cyl(0.5, 0.56, 1.5, 16), BRASS, T(-0.85, 1.95, 0)));
    for (const y of [1.4, 1.95, 2.5]) P.push(part(cyl(0.585, 0.585, 0.07, 16), DARK, T(-0.85, y, 0)));
    P.push(part(cyl(0.14, 0.18, 1.1, 10), DARK, T(-0.85, 3.25, 0)), part(cyl(0.26, 0.14, 0.25, 10), DARK, T(-0.85, 3.9, 0)), part(cyl(0.16, 0.16, 0.6, 10), BRASS, T(0.15, 1.6, 0)), part(new THREE.SphereGeometry(0.18, 10, 6), BRASS, T(0.15, 1.95, 0)));
    P.push(part(cyl(0.22, 0.22, 0.9, 12).rotateX(Math.PI / 2), RED, T(0.45, 1.35, 0)), part(box(0.05, 0.05, 1.5), BRASS, T(1.55, 2.0, 0)), part(box(2.2, 0.08, 0.08), WOOD, T(2.6, 1.15, 0)));
    for (const z of [-0.78, 0.78]) { spoked(P, -1.0, 0.68, z, 12); spoked(P, 1.05, 0.5, z, 10); }
    for (const z of [-0.45, 0.45]) horse(P, 3.6, z);
  } else if (kind === 'motor') {
    // a motor pump of the 1920s-50s: the bonnet and radiator, the open cab with its windscreen, the crew bench down the
    // middle, the wheeled escape ladder over it, the hose reel, the bell
    P.push(part(box(6.6, 0.3, 2.1), DARK, T(0, 0.85, 0)), part(box(4.4, 1.15, 2.05), RED, T(-1.0, 1.55, 0)), part(box(1.5, 0.85, 1.4), RED, T(2.75, 1.45, 0)), part(box(0.1, 0.9, 1.3), CHROME, T(3.52, 1.45, 0)));
    for (let k = -5; k <= 5; k++) P.push(part(box(0.03, 0.8, 0.03), DARK, T(3.58, 1.45, k * 0.11)));
    P.push(part(box(0.08, 0.6, 1.9), GLASS, T(1.95, 2.25, 0, 0, -0.1)), part(box(0.9, 0.12, 1.9), LEATHER, T(1.4, 1.85, 0)), part(box(3.6, 0.35, 0.7), LEATHER, T(-1.0, 2.25, 0)));
    for (const z of [-1.08, 1.08]) P.push(part(box(1.3, 0.12, 0.45), RED, T(2.4, 1.0, z)), part(box(1.3, 0.12, 0.45), RED, T(-2.3, 1.0, z)), part(box(4.4, 0.05, 0.05), CHROME, T(-1.0, 2.05, z)));
    // the ladder: two strings with rungs, its carriage wheels at the back
    for (const z of [-0.32, 0.32]) P.push(part(box(6.8, 0.1, 0.08), WOOD, T(-0.6, 2.75, z, 0, 0.04)));
    for (let k = 0; k < 18; k++) P.push(part(box(0.05, 0.05, 0.64), WOOD, T(-3.6 + k * 0.38, 2.75 + (k * 0.38 - 3) * 0.04, 0)));
    spoked(P, -3.9, 0.7, -0.5, 10); spoked(P, -3.9, 0.7, 0.5, 10);
    P.push(part(cyl(0.35, 0.35, 0.5, 14).rotateX(Math.PI / 2), RED, T(-3.1, 1.55, 0)), part(cyl(0.16, 0.12, 0.2, 10), BRASS, T(2.0, 2.0, 0.9)), part(cyl(0.12, 0.12, 0.12, 8).rotateZ(Math.PI / 2), YEL, T(3.6, 1.9, 0.6)), part(cyl(0.12, 0.12, 0.12, 8).rotateZ(Math.PI / 2), YEL, T(3.6, 1.9, -0.6)));
    for (const z of [-0.98, 0.98]) { tyred(P, -2.2, 0.52, z, 0.26); tyred(P, 2.1, 0.5, z, 0.22); }
  } else {
    // a modern appliance: the cab forward and glazed, the crew cab behind it, lockers with roll-up shutters down the body
    // (reflective stripes), the light bar and the ladder on the roof, chrome bumper and steps
    P.push(part(box(8.6, 0.4, 2.45), DARK, T(0, 0.75, 0)), part(box(2.4, 2.0, 2.5), RED, T(3.15, 1.95, 0)), part(box(2.1, 1.75, 2.48), RED, T(1.0, 2.0, 0)), part(box(4.4, 2.1, 2.45), RED, T(-2.2, 2.0, 0)));
    P.push(part(box(0.06, 1.0, 2.2), GLASS, T(4.36, 2.4, 0, 0, -0.08)), part(box(1.9, 0.75, 2.52), GLASS, T(2.6, 2.45, 0)), part(box(1.6, 0.6, 2.5), GLASS, T(0.95, 2.5, 0)));
    for (const z of [-1.24, 1.24]) for (let k = 0; k < 4; k++) P.push(part(box(0.95, 1.6, 0.04), 0xc8c8c4, T(-3.8 + k * 1.08, 1.95, z)));
    for (const z of [-1.25, 1.25]) P.push(part(box(8.7, 0.16, 0.05), YEL, T(0, 1.05, z)), part(box(8.7, 0.08, 0.05), WHITE, T(0, 2.95, z)));
    P.push(part(box(0.22, 0.25, 2.2), DARK, T(4.4, 0.75, 0)), part(box(0.15, 0.12, 2.0), CHROME, T(4.48, 0.95, 0)), part(box(0.28, 0.18, 1.7), BLUE, T(3.4, 3.05, 0)), part(box(0.2, 0.16, 0.5), BLUE, T(-4.25, 3.1, 0.8)), part(box(0.2, 0.16, 0.5), BLUE, T(-4.25, 3.1, -0.8)), part(box(0.18, 0.1, 0.25), AMBER, T(4.42, 1.3, 1.0)), part(box(0.18, 0.1, 0.25), AMBER, T(4.42, 1.3, -1.0)));
    for (const z of [-0.35, 0.35]) P.push(part(box(6.0, 0.14, 0.1), STEEL, T(-1.4, 3.25, z)));
    for (let k = 0; k < 15; k++) P.push(part(box(0.05, 0.05, 0.7), STEEL, T(-4.2 + k * 0.4, 3.25, 0)));
    for (const z of [-1.12, 1.12]) { tyred(P, 3.0, 0.55, z, 0.34); tyred(P, -1.9, 0.55, z, 0.34); tyred(P, -3.15, 0.55, z, 0.34); }
  }
  return mergeGeometries(P);
}

export function createEngines({ ground, capacity = 24 } = {}) {
  const group = new THREE.Group(); group.name = 'fire-engines';
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  const kinds = ['parish', 'steam', 'motor', 'modern'], meshes = {};
  for (const k of kinds) { const m = new THREE.InstancedMesh(model(k), mat, capacity); m.count = 0; m.castShadow = true; m.frustumCulled = false; m.name = `fire-engine-${k}`; meshes[k] = m; group.add(m); }
  // the crews of the bucket chains: little dark figures in a line, passing buckets
  const person = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.22, 1.1, 2, 6), new THREE.MeshStandardNodeMaterial({ color: 0x2a241e, roughness: 0.9 }), 600);
  person.count = 0; person.frustumCulled = false; person.name = 'fire-chain'; group.add(person);
  // water: arcs of drops from the branch to the building (real time), and the hoses on the ground
  const JET = 64, DROPS = 26;
  const jg = new THREE.InstancedBufferGeometry();
  jg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  jg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); jg.setIndex([0, 1, 2, 0, 2, 3]);
  const ja = new THREE.InstancedBufferAttribute(new Float32Array(JET * DROPS * 4), 4), jb = new THREE.InstancedBufferAttribute(new Float32Array(JET * DROPS * 4), 4);
  jg.setAttribute('jA', ja); jg.setAttribute('jB', jb); jg.instanceCount = 0; jg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const jm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const JA = attribute('jA', 'vec4'), JB = attribute('jB', 'vec4');
  // each drop runs along its jet's parabola: from JA.xyz with velocity JB.xyz, its own phase in JA.w, size JB.w
  const ph = fract(time.mul(0.55).add(JA.w)), tt = ph.mul(1.6);
  const p = JA.xyz.add(JB.xyz.mul(tt)).add(vec3(0, -4.9, 0).mul(tt.mul(tt)));
  const toCam = normalize(cameraPosition.sub(p)), right = normalize(cross(vec3(0, 1, 0), toCam)), up = cross(toCam, right);
  const sz = JB.w.mul(ph.mul(2.5).add(0.6));
  jm.positionNode = p.add(right.mul(positionGeometry.x.mul(sz))).add(up.mul(positionGeometry.y.mul(sz)));
  const r2 = uv().sub(0.5).length().mul(2);
  jm.colorNode = vec4(vec3(0.82, 0.86, 0.9), smoothstep(1.0, 0.2, r2).mul(0.55).mul(smoothstep(0.0, 0.08, ph)).mul(smoothstep(1.0, 0.7, ph)));
  const jets = new THREE.Mesh(jg, jm); jets.frustumCulled = false; jets.renderOrder = 9; jets.name = 'fire-water'; group.add(jets);
  const hoseMat = new THREE.LineBasicNodeMaterial({ color: 0xc8b890 });
  let hoses = null;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), V = new THREE.Vector3(), up0 = new THREE.Vector3(0, 1, 0);
  let units = [], lastKey = '';
  // a route's point at arc length s
  function along(r, s) {
    let acc = 0;
    for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc + L >= s || i === r.pts.length - 1) { const f = L > 0 ? Math.min(1, (s - acc) / L) : 0; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0])]; } acc += L; }
    const q = r.pts[r.pts.length - 1]; return [q[0], q[1], 0];
  }
  return {
    group,
    // a record's responders: [{ kind, depart, arrive, route: [[x, z]...], flow }] and where it burns (centre)
    set(rec) {
      units = (rec?.responders ?? []).map((r, k) => {
        const pts = r.route ?? null; let L = 0, Lroad = 0; if (pts) for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); L += d; if (i < pts.length - 1) Lroad += d; }
        return { ...r, pts, L, Lroad, k, park: k % 2 ? 1 : -1 };
      });
      lastKey = '';
    },
    // t: story seconds; burning: [{ x, z, top, base }] now (the jets aim at the nearest); returns what is moving (for the sound)
    update(t, burning, { night = 0 } = {}) {
      const counts = { parish: 0, steam: 0, motor: 0, modern: 0 };
      let chain = 0, jn = 0, moving = [], hoseP = [];
      const target = (x, z) => { let best = null, bd = Infinity; for (const b of burning) { const d = (b.x - x) ** 2 + (b.z - z) ** 2; if (d < bd) { bd = d; best = b; } } return best; };
      for (const u of units) {
        if (t < u.depart) continue;
        if (u.kind === 'buckets') {
          if (t < u.arrive || !burning.length) continue;
          // a chain of people from the fire back toward the nearest water (here: back along the wind's other side)
          const b = burning[u.k % burning.length], a = (u.k * 2.39) % (Math.PI * 2), dx = Math.cos(a), dz = Math.sin(a);
          for (let s = 0; s < 18 && chain < 600; s++) { const x = b.x + dx * (b.r + 3 + s * 1.3), z = b.z + dz * (b.r + 3 + s * 1.3), y = ground(x, z) + 0.8; M.compose(V.set(x, y, z), Q.identity(), S.set(1, 1, 1)); person.setMatrixAt(chain++, M); }
          if (jn < JET) { const y0 = ground(b.x + dx * (b.r + 2), b.z + dz * (b.r + 2)) + 1.6; ja.array.set([b.x + dx * (b.r + 2), y0, b.z + dz * (b.r + 2), u.k * 0.37], jn * DROPS * 4); jn = addJet(jn, [b.x + dx * (b.r + 2), y0, b.z + dz * (b.r + 2)], [b.x, y0 + 2, b.z], 0.25); }
          continue;
        }
        if (!u.pts || !meshes[u.kind]) continue;
        const f = Math.min(1, (t - u.depart) / Math.max(1, u.arrive - u.depart));
        let [x, z, yaw] = along(u, f * u.Lroad);
        // parked on the street: at the route's last junction (its last point is the burning building itself), back along
        // the street by its place in the line, to the side
        if (f >= 1) { const n = u.pts.length, last = u.pts[Math.max(0, n - 2)], e = u.pts[Math.max(0, n - 3)], d = Math.hypot(last[0] - e[0], last[1] - e[1]) || 1, back = 6 + (u.k % 4) * 10; x = last[0] - (last[0] - e[0]) / d * back - (last[1] - e[1]) / d * 2.5 * u.park; z = last[1] - (last[1] - e[1]) / d * back + (last[0] - e[0]) / d * 2.5 * u.park; yaw = Math.atan2(last[1] - e[1], last[0] - e[0]); }
        else moving.push({ kind: u.kind, x, z });
        const y = ground(x, z);
        M.compose(V.set(x, y, z), Q.setFromAxisAngle(up0, -yaw), S.set(1, 1, 1));
        meshes[u.kind].setMatrixAt(counts[u.kind]++, M);
        if (f >= 1 && burning.length) {
          const b = target(x, z);
          if (b && Math.hypot(b.x - x, b.z - z) < 160) {
            const dx = b.x - x, dz = b.z - z, dl = Math.hypot(dx, dz) || 1, stand = Math.max(6, dl - b.r - 9);
            const nx = x + dx / dl * stand, nz = z + dz / dl * stand, ny = ground(nx, nz) + 1.4;
            hoseP.push(x, y + 0.6, z, nx, ny - 1.2, nz);
            if (jn < JET) { ja.array.set([nx, ny, nz, u.k * 0.37], jn * DROPS * 4); jn = addJet(jn, [nx, ny, nz], [b.x, Math.min(b.top, ny + 14), b.z], u.kind === 'parish' ? 0.35 : 0.6); }
            // a ladder up for the motor and modern engines: drawn as a second jet higher up
            if ((u.kind === 'motor' || u.kind === 'modern') && jn < JET && b.top - y > 10) { const lx = x + dx / dl * 3, lz = z + dz / dl * 3; jn = addJet(jn, [lx, y + Math.min(24, b.top - y), lz], [b.x, b.top - 2, b.z], 0.7); }
          }
        }
      }
      for (const k of Object.keys(meshes)) { const m = meshes[k]; m.count = counts[k]; if (counts[k]) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, counts[k] * 16); m.instanceMatrix.needsUpdate = true; } }
      person.count = chain; if (chain) { person.instanceMatrix.clearUpdateRanges(); person.instanceMatrix.addUpdateRange(0, chain * 16); person.instanceMatrix.needsUpdate = true; }
      jg.instanceCount = jn * DROPS;
      // (the jets only change when the set of engines at work changes)
      const key = `${jn}:${hoseP.length}:${hoseP.slice(0, 6).map(v => v.toFixed(0)).join(',')}`;
      if (key !== lastKey) { lastKey = key; for (const a of [ja, jb]) { a.clearUpdateRanges(); a.addUpdateRange(0, jn * DROPS * 4); a.needsUpdate = true; } if (hoses) { group.remove(hoses); hoses.geometry.dispose(); hoses = null; } if (hoseP.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(hoseP), 3)); hoses = new THREE.LineSegments(g, hoseMat); hoses.frustumCulled = false; group.add(hoses); } }
      this.moving = moving.length + (chain ? 1 : 0);
      return { moving, atWork: jn };
      // one jet: DROPS drops along the parabola from a to b (their phases spread over the arc)
      function addJet(j, a, b, size) {
        const T = 1.6, vx = (b[0] - a[0]) / T, vz = (b[2] - a[2]) / T, vy = (b[1] - a[1] + 4.9 * T * T) / T;
        for (let d = 0; d < DROPS; d++) { ja.array.set([a[0], a[1], a[2], d / DROPS + j * 0.13], (j * DROPS + d) * 4); jb.array.set([vx, vy, vz, size], (j * DROPS + d) * 4); }
        return j + 1;
      }
    },
    dispose() { group.traverse(o => o.geometry?.dispose?.()); },
  };
}
