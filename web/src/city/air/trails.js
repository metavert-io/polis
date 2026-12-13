// What aircraft leave in the air: contrails at cruising height and the smoke of early jets climbing out.
//   - contrails form where the air is cold enough for the exhaust's water to freeze (Schmidt-Appleman: about -40 C for
//     the jets' bypass ratios; the air's temperature from the world's sea temperature and lapse rate); they persist and
//     spread where the upper air is moist (a deterministic share of days), otherwise they fade within a few hundred
//     metres; they drift with the wind and spread as they age;
//   - the turbojets and early turbofans of the 1960s and 70s trail dark smoke on take-off and the climb.
// Each trail is a camera-facing ribbon back along the aircraft's own track (sampled from it, so nothing is kept frame to
// frame), in one draw; only rebuilt while a trail is in view.
import * as THREE from 'three/webgpu';
import { attribute, vec3, vec4, float, mix, smoothstep, abs, mx_noise_float, positionWorld } from 'three/tsl';
import { sampleTrack } from 'daedala/city';
import { TYPES } from './types.js';

export function contrailAltitude(climate) {
  // the height where the air reaches -40 C (sea temperature less the lapse rate), at least 6 km
  const t0 = climate?.seaTemp ?? 12, lapse = (climate?.lapse ?? 0.0065) > 0.5 ? climate.lapse / 1000 : (climate?.lapse ?? 0.0065);
  return Math.max(6000, (t0 + 40) / Math.max(0.004, lapse));
}
const SMOKY = new Set(['jet1', 'trijet']);

export function createTrails({ U, climate, wind, cap = 12, pts = 48 }) {
  const NV = cap * pts * 2, pos = new Float32Array(NV * 3), tr = new Float32Array(NV * 4), idx = [];
  for (let k = 0; k < cap; k++) for (let i = 0; i + 1 < pts; i++) { const a = (k * pts + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(pos, 3), TR = new THREE.BufferAttribute(tr, 4);
  g.setAttribute('position', P); g.setAttribute('tr', TR); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const a = attribute('tr', 'vec4');   // (age 0..1, across -1..1, kind: 0 contrail, 1 smoke, alpha)
  const edge = smoothstep(1.0, 0.35, abs(a.y)), puff = mx_noise_float(positionWorld.mul(0.004)).mul(0.25).add(0.85);
  const sun = vec3(1, 0.97, 0.94).mul(float(1).sub(U.night.mul(0.85)));
  const col = mix(sun, vec3(0.16, 0.14, 0.12).mul(float(1).sub(U.night.mul(0.8))), a.z);
  m.colorNode = vec4(col, edge.mul(a.w).mul(puff));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.name = 'air-trails';
  const hC = contrailAltitude(climate), q = {};
  let used = 0;
  return {
    mesh, altitude: hC,
    // poses: the aircraft this frame (with their movement); t the day's clock; humid: does the upper air hold trails today
    update(poses, t, camera, humid) {
      let k = 0;
      const cam = camera.position, wv = [wind[0], wind[1]];
      for (const p of poses) {
        if (k >= cap || !p.m) continue;
        const T = TYPES[p.type], contrail = p.y > hC && T.years[0] > 1955 && p.type !== 'turboprop', smoke = SMOKY.has(p.type) && (p.phase === 'roll' || p.phase === 'rotate' || p.phase === 'climb' || p.phase === 'turn') && p.y - (p.ground ?? 0) < 1800;
        if (!contrail && !smoke) continue;
        const life = contrail ? (humid ? 600 : 25) : 40, dt = life / (pts - 1), tt = p.tt;
        for (let i = 0; i < pts; i++) {
          // (before the track began there is no trail: the rest of the ribbon folds onto its last point, unseen)
          const age = i / (pts - 1), back = tt - age * life; sampleTrack(p.m.track, Math.max(0, back), q);
          // (the trail starts a wingspan behind; drifts with the wind; spreads with age)
          const drift = age * life * (contrail ? 12 : 3), x = q.x + wv[0] * drift, y = q.y - (contrail ? age * 60 : -age * 40), z = q.z + wv[1] * drift;
          const w = contrail ? 14 + age * (humid ? 520 : 50) : 4 + age * 30;
          // across: at right angles to the trail and the view
          const tx = Math.sin(q.heading), tz = -Math.cos(q.heading), vx = cam.x - x, vy = cam.y - y, vz = cam.z - z;
          const sx = -(tz * vy), sy = tz * vx - tx * vz, sz = tx * vy, sl = Math.hypot(sx, sy, sz) || 1;
          const o = (k * pts + i) * 2;
          for (const s of [-1, 1]) { const j = o + (s > 0 ? 1 : 0); pos[j * 3] = x + sx / sl * w / 2 * s; pos[j * 3 + 1] = y + sy / sl * w / 2 * s; pos[j * 3 + 2] = z + sz / sl * w / 2 * s; tr[j * 4] = age; tr[j * 4 + 1] = s; tr[j * 4 + 2] = contrail ? 0 : 1; tr[j * 4 + 3] = (contrail ? (humid ? 0.75 : 0.6) : 0.35) * (1 - age) ** (contrail && humid ? 0.6 : 1.4) * Math.min(1, i / 2) * (age > 0.999 || back < 0 ? 0 : 1); }
          void dt;
        }
        k++;
      }
      // (unused ribbons collapsed)
      if (k < used) for (let j = k * pts * 2; j < used * pts * 2; j++) { tr[j * 4 + 3] = 0; pos[j * 3] = pos[j * 3 + 1] = pos[j * 3 + 2] = 0; }
      const n = Math.max(k, used); used = k;
      if (n) { for (const at of [P, TR]) { at.clearUpdateRanges(); at.addUpdateRange(0, n * pts * 2 * at.itemSize); at.needsUpdate = true; } }
      mesh.visible = k > 0;
      return n ? n * pts * 2 * 28 : 0;
    },
    get count() { return used; },
  };
}
