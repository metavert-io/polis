// The transport's own vehicles, drawn as instanced sections placed along their paths (a section is set by the points of
// its front and rear on the path, so long vehicles bend round corners): horse omnibuses and horse trams with their
// horses, electric trams with a trolley pole, light-rail sets of three sections with a pantograph, fire engines by era,
// steam locomotives, coaches, diesel and electric units, goods wagons, narrowboats and barges. Shading is by part
// (body colour, a cream band, windows, roof, running gear), windows lit at night. Only what is near the camera is drawn.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, instancedBufferAttribute, positionGeometry, vec3, float, step, mix, sin, cos, select, fract, hash, floor, time } from 'three/tsl';

const box = (sx, sy, sz, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y + sy / 2, z);
const cyl = (r0, r1, h, x = 0, y = 0, z = 0, n = 10) => new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z);
function model(parts) {
  const gs = parts.map(([g, k]) => { const h = g.index ? g.toNonIndexed() : g.clone(); h.deleteAttribute('uv'); h.computeVertexNormals(); h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(h.attributes.position.count).fill(k), 1)); return h; });
  return mergeGeometries(gs);
}
// parts: 0 body (instance colour), 1 band (cream), 2 windows, 3 roof, 4 running gear (dark), 5 metal, 6 horse, 7 lamp/red
// x along the vehicle (front +), y up, z across; each model spans its length L centred on 0
const W = (L, H, y0, h) => [box(L * 0.92, h, 0.04, 0, y0, 0), 2];
export const MODELS = {
  omnibus: { L: 5, parts: () => [[box(4.4, 1.7, 1.95, -0.2, 0.9), 0], [box(4.42, 0.25, 1.97, -0.2, 2.6), 1], [box(3.8, 0.7, 1.97, -0.3, 1.75), 2], [box(4.6, 0.08, 2.05, -0.2, 2.85), 3], [box(3.6, 0.5, 0.06, -0.3, 2.93), 5], ...[-1.6, 1.3].map(x => [cyl(0.55, 0.55, 0.08, x, 0.55, 1.0).rotateX(Math.PI / 2).translate(0, 0, 0), 4])], horses: 2 },
  horsetram: { L: 6.6, parts: () => [[box(6.2, 1.9, 2.0, 0, 0.75), 0], [box(6.22, 0.3, 2.02, 0, 2.65), 1], [box(5.4, 0.75, 2.03, 0, 1.55), 2], [box(6.6, 0.1, 2.1, 0, 2.95), 3], [box(3.6, 0.35, 1.4, 0, 3.05), 3], [box(6.6, 0.35, 1.6, 0, 0.35), 4]], horses: 1 },
  tram: { L: 11, parts: () => [[box(10.6, 2.2, 2.25, 0, 0.45), 0], [box(10.62, 0.35, 2.27, 0, 2.6), 1], [box(9.4, 0.85, 2.28, 0, 1.6), 2], [box(10.6, 0.14, 2.2, 0, 3.0), 3], [box(5, 0.3, 1.2, 0, 3.12), 3], [box(10.4, 0.45, 1.9, 0, 0.05), 4], [new THREE.BoxGeometry(5.2, 0.07, 0.07).translate(-2.6, 0, 0).rotateZ(-0.45).translate(1.5, 3.3, 0), 5]], pole: 1 },
  lrv: { L: 10, parts: () => [[box(9.8, 2.5, 2.6, 0, 0.35), 0], [box(9.82, 0.4, 2.62, 0, 2.85), 1], [box(9.0, 1.25, 2.63, 0, 1.5), 2], [box(9.8, 0.12, 2.5, 0, 3.2), 3], [box(9.6, 0.4, 2.3, 0, 0.0), 4]] },
  pantograph: { L: 2, parts: () => [[box(1.6, 0.05, 0.05, 0, 4.25), 5], [box(0.05, 0.9, 0.05, -0.4, 3.35).rotateZ(0.35), 5], [box(0.05, 0.9, 0.05, 0.4, 3.35).rotateZ(-0.35), 5]] },
  loco: { L: 12, parts: () => [[cyl(0.8, 0.8, 7.2, 0, 0, 0, 14).rotateZ(Math.PI / 2).translate(1.2, 2.3, 0), 0], [box(3.2, 2.8, 2.6, -3.6, 1.2), 0], [box(3.3, 0.15, 2.7, -3.6, 4.0), 3], [cyl(0.32, 0.38, 1.1, 4.2, 3.0, 0), 4], [cyl(0.4, 0.4, 0.6, 2.0, 3.05, 0), 5], [box(11.4, 0.5, 2.6, 0, 0.9), 4], ...[-2.5, -0.3, 1.9].map(x => [new THREE.CylinderGeometry(0.85, 0.85, 2.3, 16).rotateX(Math.PI / 2).translate(x, 0.85, 0), 4]), [box(0.6, 0.6, 2.5, 5.7, 0.6), 7]] },
  tender: { L: 7, parts: () => [[box(6.4, 2.4, 2.6, 0, 1.0), 0], [box(6.4, 0.5, 2.6, 0, 0.5), 4], [box(5.8, 0.4, 2.3, 0, 3.4), 4]] },
  coach: { L: 20, parts: () => [[box(19.4, 2.6, 2.8, 0, 1.0), 0], [box(18.6, 0.85, 2.82, 0, 2.0), 2], [box(19.4, 0.3, 2.84, 0, 3.0), 1], [box(19.6, 0.25, 2.7, 0, 3.6), 3], [box(19, 0.6, 2.4, 0, 0.4), 4]] },
  unit: { L: 21, parts: () => [[box(20.6, 2.9, 2.85, 0, 0.9), 0], [box(19.6, 1.0, 2.87, 0, 1.9), 2], [box(20.6, 0.2, 2.86, 0, 3.0), 1], [box(20.6, 0.25, 2.75, 0, 3.8), 3], [box(20, 0.55, 2.4, 0, 0.35), 4]] },
  wagon: { L: 10, parts: () => [[box(9.4, 1.6, 2.7, 0, 1.1), 0], [box(9.6, 0.25, 2.75, 0, 0.9), 4], [box(9.2, 0.9, 2.5, 0, 2.2), 6], [box(9.4, 0.5, 2.2, 0, 0.35), 4]] },
  engineHorse: { L: 5.5, parts: () => [[box(3.6, 1.1, 1.8, -0.3, 0.9), 0], [cyl(0.42, 0.42, 1.5, 0.4, 1.9, 0, 12), 5], [cyl(0.12, 0.14, 1.1, 0.4, 3.3, 0), 5], ...[-1.6, 1.2].map(x => [cyl(0.6, 0.6, 0.08, x, 0.6, 0.95).rotateX(Math.PI / 2), 4])], horses: 2 },
  engineMotor: { L: 8, parts: () => [[box(7.6, 1.9, 2.45, 0, 0.85), 0], [box(2.2, 1.0, 2.47, 2.6, 2.0), 2], [box(5.0, 0.35, 2.3, -1.2, 2.75), 5], [box(7.6, 0.25, 2.47, 0, 1.5), 1], [box(0.3, 0.2, 1.6, 2.6, 3.1), 7], [box(7.2, 0.55, 2.2, 0, 0.3), 4]] },
  narrowboat: { L: 20, parts: () => [[box(19.6, 0.9, 2.05, 0, -0.5), 0], [box(14, 0.9, 1.85, -2.2, 0.4), 1], [box(13.5, 0.25, 1.86, -2.2, 0.8), 2], [box(14.2, 0.08, 1.95, -2.2, 1.3), 3], [box(2.0, 0.6, 1.4, 8.6, 0.4), 4]] },
  barge: { L: 24, parts: () => [[box(23.4, 1.3, 4.4, 0, -0.9), 0], [box(17, 0.6, 4.2, 1.6, 0.4), 6], [box(3.2, 1.8, 3.4, -9.5, 0.4), 1], [box(3.3, 0.1, 3.5, -9.5, 2.2), 3]] },
  horse: { L: 2.6, parts: () => [[new THREE.SphereGeometry(0.5, 10, 7).scale(1.6, 0.85, 0.75).translate(0, 1.45, 0), 6], [new THREE.CylinderGeometry(0.2, 0.3, 0.9, 7).rotateZ(-0.75).translate(0.95, 1.85, 0), 6], [box(0.62, 0.26, 0.24, 1.3, 1.95).rotateZ(-0.45), 6], ...[[0.55, 0.22], [0.55, -0.22], [-0.6, 0.22], [-0.6, -0.22]].map(([x, z]) => [cyl(0.08, 0.08, 1.25, x, 0, z, 6), 4])] },
};

export function createBodies({ look, caps = {} }) {
  const U = look.U, group = new THREE.Group(); group.name = 'city-transport-vehicles';
  const kinds = {};
  for (const [name, M] of Object.entries(MODELS)) {
    const cap = caps[name] ?? 160, geo = model(M.parts());
    const A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const ia = instancedBufferAttribute(A), ib = instancedBufferAttribute(B), part = attribute('part', 'float'), g = positionGeometry;
    // A = (x, y, z, yaw), B = (r, g, b colour packed as r, g, b; w = pitch)
    const yaw = ia.w, pitch = ib.w, cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch);
    const px = g.x.mul(cp).sub(g.y.mul(sp)), py = g.x.mul(sp).add(g.y.mul(cp));
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.55 });
    m.positionNode = ia.xyz.add(vec3(px.mul(cy).sub(g.z.mul(sy)), py, px.mul(sy).add(g.z.mul(cy))));
    const body = ib.xyz, win = vec3(0.05, 0.06, 0.07);
    let col = select(part.lessThan(0.5), body, select(part.lessThan(1.5), vec3(0.86, 0.82, 0.68), select(part.lessThan(2.5), win, select(part.lessThan(3.5), body.mul(0.35).add(0.1), select(part.lessThan(4.5), vec3(0.05, 0.05, 0.055), select(part.lessThan(5.5), vec3(0.5, 0.5, 0.52), select(part.lessThan(6.5), mix(vec3(0.3, 0.2, 0.12), vec3(0.12, 0.08, 0.05), step(0.5, hash(floor(ia.x.add(ia.z))))), vec3(0.6, 0.05, 0.03))))))));
    if (name === 'wagon' || name === 'barge') col = select(part.equal(6), mix(vec3(0.1, 0.1, 0.1), vec3(0.45, 0.32, 0.2), step(0.5, fract(ia.x.mul(0.37).add(ia.z.mul(0.11))))), col);
    m.colorNode = col;
    m.roughnessNode = select(part.equal(2), float(0.1), float(0.55));
    m.emissiveNode = select(part.equal(2), vec3(1.0, 0.82, 0.55).mul(U.night.mul(1.6)), select(part.equal(7), vec3(1.2, 0.1, 0.05).mul(sin(ia.x.add(ia.z).add(time.mul(6))).mul(0.5).add(0.5)), vec3(0)));
    const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'city-transport-' + name;
    group.add(mesh);
    kinds[name] = { mesh, A, B, cap, n: 0, M };
  }
  return {
    group, kinds,
    begin() { for (const K of Object.values(kinds)) K.n = 0; },
    // one section: from its front point to its rear point (x, y, z each)
    put(name, f, r, colour = [0.5, 0.1, 0.08]) {
      const K = kinds[name]; if (!K || K.n >= K.cap) return;
      const cx = (f[0] + r[0]) / 2, cy = (f[1] + r[1]) / 2, cz = (f[2] + r[2]) / 2, dx = f[0] - r[0], dz = f[2] - r[2], dh = Math.hypot(dx, dz) || 1e-6;
      const i = K.n++; K.A.array.set([cx, cy, cz, Math.atan2(dz, dx)], i * 4); K.B.array.set([colour[0], colour[1], colour[2], Math.atan2(f[1] - r[1], dh)], i * 4);
    },
    end() { for (const K of Object.values(kinds)) { K.mesh.count = K.n; K.mesh.visible = K.n > 0; for (const a of [K.A, K.B]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, K.n) * 4); a.needsUpdate = true; } } },
    stats() { return Object.fromEntries(Object.entries(kinds).map(([k, K]) => [k, K.n])); },
  };
}
