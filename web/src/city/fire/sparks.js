// Embers off burning roofs: Daedala's embers on the GPU (burning flakes lifted by the fire's updraft and carried by the
// wind, glowing as they fly and cooling: daedala/solvers/embers), the air an analytic plume (a buoyant updraft over the
// hottest burning, the wind across it, stronger aloft); thrown up from roofs that are open, near the camera only. Drawn
// as a soft glow round a short stretch of each one's motion, coloured by its temperature, at least
// a pixel across so streams of them read from a few hundred metres.
import * as THREE from 'three/webgpu';
import { createEmbers } from 'daedala/solvers/embers';
import { blackbodyChroma } from 'daedala/nodes/fire';
import { instanceIndex, positionGeometry, cameraPosition, vec3, float, normalize, cross, length, smoothstep, mix, max, uniform, time, sin, exp, dot } from 'three/tsl';

export function createSparks(renderer, { count = 4096 } = {}) {
  const U = { wind: uniform(new THREE.Vector3(3, 0, 0)), centre: uniform(new THREE.Vector3(0, -1e5, 0)), lift: uniform(0), ground: uniform(-1e4), gain: uniform(1) };
  // the air: the wind (stronger with height) and a plume over the fire's centre rising at up to `lift` m/s, a hundred
  // metres across, weaker higher up
  const flow = p => {
    const d = p.xz.sub(U.centre.xz), r2 = dot(d, d), h = max(p.y.sub(U.centre.y), 0);
    const up = U.lift.mul(exp(r2.div(-9000))).mul(exp(h.div(-350)));
    return U.wind.mul(h.div(200).add(1)).add(vec3(0, up, 0));
  };
  const em = createEmbers(renderer, { count, flow, ground: () => U.ground, ignitionK: 2000, flutter: 0.9, burnRate: 0.1 });
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.instanceCount = count; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const P = em.buffers.pos.element(instanceIndex), V = em.buffers.vel.element(instanceIndex), Bd = em.buffers.body.element(instanceIndex);
  const v = V.xyz, sp = length(v), along = normalize(v.add(vec3(0, 1e-4, 0))), view = normalize(cameraPosition.sub(P.xyz)), across = normalize(cross(along, view));
  const dist = length(cameraPosition.sub(P.xyz)), core = max(Bd.x.mul(0.6).add(0.004), dist.mul(0.0009)), seg = sp.mul(0.03);
  const W = core.mul(3.0), Ltot = seg.add(W), g = positionGeometry;
  m.positionNode = P.xyz.add(across.mul(g.x.mul(W))).add(along.mul(g.y.sub(0.5).mul(Ltot)));
  const T = P.w, twinkle = sin(time.mul(23.0).add(Bd.w.mul(60.0))).mul(0.25).add(0.85);
  const a = g.x.mul(W), b = g.y.sub(0.5).mul(Ltot), half = seg.mul(0.5), bb = b.clamp(half.negate(), half);
  const dd = a.mul(a).add(b.sub(bb).mul(b.sub(bb))).div(core.mul(core)), glow = dd.mul(-1.6).exp();
  m.colorNode = blackbodyChroma(T.add(290.0)).mul(smoothstep(380.0, 900.0, T).mul(5.0).add(0.15)).mul(twinkle).mul(smoothstep(0.0, 0.5, V.w)).mul(glow).mul(U.gain).mul(smoothstep(1.5, 4.0, dist));
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.name = 'fire-embers'; mesh.visible = false;
  let acc = 0, active = 0;
  return {
    mesh, U,
    // sources: burning buildings near the camera [[x, yTop, z, MW]]; wind [x, z] m/s; centre of the fire [x, y, z]
    step(dt, sources, wind, centre, camera) {
      U.wind.value.set(wind[0], 0, wind[1]);
      if (centre) { U.centre.value.set(centre[0], centre[1], centre[2]); U.ground.value = centre[1] - 20; }
      let total = 0; for (const s of sources) total += s[3];
      U.lift.value = Math.min(14, 3 + Math.sqrt(total) * 0.4);
      // a few throws a frame from the roofs nearest the camera
      const near = sources.filter(s => Math.hypot(s[0] - camera.position.x, s[2] - camera.position.z) < 700);
      if (near.length) {
        acc += dt * Math.min(6, 1 + near.length * 0.15);
        while (acc >= 1) { acc -= 1; const s = near[Math.floor(Math.random() * near.length)], k = Math.min(1, s[3] / 60); em.emit({ at: [s[0], s[1] + 2, s[2]], spread: [5, 2, 5], velocity: [wind[0] * 0.5, 7 + 8 * k, wind[1] * 0.5], velocitySpread: [3, 3, 3], size: [0.008, 0.05], temperature: 1000, life: [4, 12], n: Math.round(30 + 90 * k) }); }
      }
      // (stepped while any could still be flying)
      if (near.length) active = 13;
      if (active > 0) { em.step(Math.min(dt, 0.05)); active -= dt; }
      mesh.visible = active > 0;
    },
  };
}
