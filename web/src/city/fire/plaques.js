// Fire insurance plaques: after the great fire, the insurance offices that grew out of it marked the houses they insured
// with a cast plaque on the front, above the door (their own brigades put out only those). On the houses rebuilt after it,
// from when each was built until the city's brigade took over (rules.js: the steam era) and for a good while after (they
// stayed on the walls); near the camera only, a small painted plaque with a gilt emblem, one draw for all.
import * as THREE from 'three/webgpu';
import { vec3, mix, smoothstep, uv, length } from 'three/tsl';

export function createPlaques({ lite, ground, capacity = 600, reach = 260 }) {
  const B = lite.buildings;
  // each rebuilt house's plaque: the middle of its front, turned to the street, its emblem by office
  const items = [];
  B.forEach((b, k) => {
    if (!b.rebuilt || !b.front || b.type !== 'row' || b.born > 1850) return;
    const [p, q] = b.front, mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, tx = q[0] - p[0], tz = q[1] - p[1], tl = Math.hypot(tx, tz) || 1;
    // the outward normal: away from the lot's middle
    let nx = -tz / tl, nz = tx / tl; const c = b.lot.reduce((s, v) => [s[0] + v[0] / b.lot.length, s[1] + v[1] / b.lot.length], [0, 0]);
    if ((c[0] - mx) * nx + (c[1] - mz) * nz > 0) { nx = -nx; nz = -nz; }
    const off = tl * 0.18 * ((k % 2) ? 1 : -1);
    items.push({ x: mx + tx / tl * off + nx * 0.06, z: mz + tz / tl * off + nz * 0.06, yaw: Math.atan2(nx, nz), born: b.born, died: Math.min(b.died ?? 1e9, 1930), office: k % 4 });
  });
  const geo = new THREE.BoxGeometry(0.42, 0.52, 0.05);
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0.35 });
  // a plate of painted lead, a gilt emblem on it (a ring and a crest)
  const q = uv().sub(0.5), r = length(q.mul(vec3(1, 0.82, 1).xy));
  const emblem = smoothstep(0.2, 0.17, r).mul(smoothstep(0.1, 0.13, r)).add(smoothstep(0.07, 0.05, r)).min(1);
  m.colorNode = mix(vec3(0.1, 0.13, 0.24), vec3(0.78, 0.62, 0.24), emblem);
  const mesh = new THREE.InstancedMesh(geo, m, capacity); mesh.count = 0; mesh.name = 'fire-plaques'; mesh.frustumCulled = false;
  const M = new THREE.Matrix4(), Qn = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), V = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const last = new THREE.Vector3(1e9, 0, 0); let lastYear = -1;
  return {
    mesh, count: items.length,
    update(camera, year) {
      if (camera.position.distanceTo(last) < 20 && Math.abs(year - lastYear) < 1) return;
      last.copy(camera.position); lastYear = year;
      let n = 0;
      if (camera.position.y - ground(camera.position.x, camera.position.z) < 200) for (const it of items) {
        if (n >= capacity || year < it.born || year >= it.died) continue;
        if (Math.hypot(it.x - camera.position.x, it.z - camera.position.z) > reach) continue;
        M.compose(V.set(it.x, ground(it.x, it.z) + 3.6, it.z), Qn.setFromAxisAngle(Y, it.yaw), S); mesh.setMatrixAt(n, M); n++;
      }
      mesh.count = n;
      if (n) { mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, n * 16); mesh.instanceMatrix.needsUpdate = true; }
    },
  };
}
