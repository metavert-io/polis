// The living city: street trees and park trees, lamps (gas, then electric), cars driving the streets of the year by the
// Intelligent Driver Model (Daedala's traffic), people on the pavements near the centre, gulls over the harbour and river
// and pigeons over the old town (Daedala's boids). Trees and lamps are drawn as instances keyed by year; cars and people
// are moved every frame.
import * as THREE from 'three/webgpu';
import { instancedBufferAttribute, positionGeometry, normalGeometry, vec3, vec4, float, step, mix, hash, smoothstep, abs, max, sin, cos, instanceIndex, attribute, normalize, length, cross, clamp, transformNormalToView, mx_noise_float, time, select } from 'three/tsl';
import { Network, createTraffic } from 'daedala/city';
import { createBoids } from 'daedala/solvers/boids';
import { KIND } from './plan.js';

const merge = parts0 => {
  const parts = parts0.map(g0 => { const g = g0.index ? g0.toNonIndexed() : g0; g.computeVertexNormals(); g.userData.part = g0.userData.part; return g; });
  let n = 0; for (const g of parts) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), T = new Float32Array(n); let o = 0;
  for (const [k, g] of parts.entries()) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); T.fill(g.userData.part ?? k, o, o + g.attributes.position.count); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(P.slice(0, o * 3), 3)); out.setAttribute('normal', new THREE.BufferAttribute(N.slice(0, o * 3), 3)); out.setAttribute('part', new THREE.BufferAttribute(T.slice(0, o), 1));
  return out;
};
const tag = (g, part) => { g.userData.part = part; return g; };

export function createLife(plan, { look, ground, renderer, scene }) {
  const U = look.U, group = new THREE.Group(); group.name = 'city-life';

  // (trees and lamps: dress.js)

  // (cars: cars.js)

  // (people: people.js)
  const C = plan.site.centre;

  // ---------------------------------------------------------------- birds: gulls over the harbour, pigeons over the old town
  let birds = null;
  try {
    const H = plan.harbour ?? C, gy = Math.max(0, ground(H[0], H[1])), oy = ground(C[0], C[1]);
    const gull = (at) => ({ count: 90, cruise: 9, minSpeed: 6, maxSpeed: 15, maxForce: 7, speedRate: 0.8, radius: 14, separation: 4, separate: 1.4, cohere: 0.12, align: 0.35, goal: at, goalWeight: 0.8, goalRadius: 160, vortex: at, vortexRadius: 120, vortexSpeed: 6, vortexHeight: 25, vortexWeight: 0.3, floor: at[1] - 18, ceiling: at[1] + 50, wander: 2.5, beat: 0.7, idleBeat: 4, drift: 0.4 });
    const pigeon = (at) => ({ count: 60, cruise: 8, minSpeed: 5, maxSpeed: 13, maxForce: 10, speedRate: 1, radius: 7, separation: 1.6, separate: 1.5, cohere: 0.5, align: 0.7, goal: at, goalWeight: 1.2, goalRadius: 70, vortex: at, vortexRadius: 60, vortexSpeed: 8, vortexHeight: 10, vortexWeight: 0.7, floor: at[1] - 10, ceiling: at[1] + 25, wander: 1.5, beat: 1.4, idleBeat: 8, drift: 0.2 });
    const spec = [gull([H[0], gy + 40, H[1]]), pigeon([C[0], oy + 40, C[1]])], count = 150, pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { const sp = i < 90 ? 0 : 1, at = spec[sp].goal; pos.set([at[0] + (Math.random() - 0.5) * 80, at[1] + (Math.random() - 0.5) * 10, at[2] + (Math.random() - 0.5) * 80], i * 3); }
    const boids = createBoids(renderer, { species: spec, positions: pos, seed: 7 });
    // a bird: a body and two long wings that beat with the solver's phase (gulls white, pigeons grey)
    const geo = (() => {
      const P = [0, 0, 0.35, -0.06, 0, -0.3, 0.06, 0, -0.3, 0, 0, 0.12, 0.9, 0.05, -0.05, 0, 0, -0.12, 0, 0, 0.12, -0.9, 0.05, -0.05, 0, 0, -0.12];
      const W = [0, 0, 0, 0, 1, 0, 0, 1, 0];
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('wing', new THREE.Float32BufferAttribute(W, 1)); g.computeVertexNormals(); return g;
    })();
    const bp = boids.buffers.pos.element(instanceIndex), bv = boids.buffers.vel.element(instanceIndex);
    const fwd = normalize(bv.xyz.add(vec3(0, 1e-4, 0))), right = normalize(cross(fwd, vec3(0, 1, 0))), up = cross(right, fwd);
    const Lp = positionGeometry.mul(2.2), wing = attribute('wing', 'float'), flap = sin(bv.w).mul(0.7).mul(wing).mul(abs(Lp.x));
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, side: THREE.DoubleSide });
    m.positionNode = bp.xyz.add(right.mul(Lp.x)).add(up.mul(Lp.y.add(flap))).add(fwd.mul(Lp.z));
    m.colorNode = mix(vec3(0.92, 0.92, 0.9), vec3(0.42, 0.44, 0.48), step(0.5, bp.w));
    const mesh = new THREE.Mesh(geo, m); mesh.count = count; mesh.frustumCulled = false; mesh.name = 'city-birds';
    group.add(mesh);
    birds = { boids, mesh };
  } catch (e) { console.warn('birds unavailable', e); }

  return {
    group,
    setYear() {},
    update(dt, { camera, night }) {
      if (birds) birds.boids.step(Math.min(dt, 1 / 30));
    },
  };
}
