// The smoke over a burning town, and its light at night: soft puffs released over what burns
// (more and bigger the harder it burns), rising fast and slowing as they take in air, growing, carried down the wind that
// strengthens with height, so the column leans and spreads into a pall; dark grey-brown by day, lit orange from below by
// the fire at night. The fire's own light: two point lights over the strongest burning, and a glow in the air above it
// that a town miles off would see. Puffs move in real time (the story's clock only decides what is burning).
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, cameraPosition, uv, vec3, vec4, float, normalize, cross, dot, mix, smoothstep, max, uniform, time, select, mx_fractal_noise_float } from 'three/tsl';

export function createPlume({ capacity = 420 } = {}) {
  const CAP = capacity;
  const U = { ambient: uniform(new THREE.Color(0.5, 0.5, 0.52)), fire: uniform(0), night: uniform(0), glow: uniform(new THREE.Color(1.0, 0.36, 0.08)) };
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  const iP = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), iQ = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
  geo.setAttribute('iP', iP); geo.setAttribute('iQ', iQ); geo.instanceCount = 0; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const P = attribute('iP', 'vec4'), Q = attribute('iQ', 'vec4'), c = P.xyz, R = P.w, f = Q.x, seed = Q.y, heat = Q.z, low = Q.w;
  const toCam = normalize(cameraPosition.sub(c)), right = normalize(cross(vec3(0, 1, 0), toCam)), up = cross(toCam, right);
  m.positionNode = c.add(right.mul(positionGeometry.x.mul(R))).add(up.mul(positionGeometry.y.mul(R)));
  const q = uv().mul(2).sub(1), r2 = dot(q, q);
  const n = mx_fractal_noise_float(vec3(q.mul(1.5).add(seed.mul(17.0)), time.mul(0.05).add(seed)), 4, 2.0, 0.55).mul(0.5).add(0.5);
  const dens = smoothstep(0.25, 0.75, n.sub(r2.mul(0.55))).mul(smoothstep(1.0, 0.55, r2));
  const fadeIn = smoothstep(0.0, 0.05, f), fadeOut = smoothstep(1.0, 0.6, f);
  // lit from below by the fire: low in the column, on the puffs' undersides, far stronger at night
  const under = smoothstep(0.4, -0.8, q.y).mul(0.6).add(0.4);
  const lit = vec3(U.glow).mul(U.fire).mul(max(heat, 0.0)).mul(low).mul(under).mul(mix(float(0.4), float(2.6), U.night));
  const smoke = mix(vec3(0.16, 0.14, 0.12), vec3(0.34, 0.32, 0.3), n).mul(vec3(U.ambient).mul(1.3).add(0.02));
  // (thin smoke off the ruins: a sixth as dense; a puff the camera is inside fades away)
  const thin = heat.lessThan(0.1), camIn = smoothstep(R.mul(0.7), R.mul(1.8), cameraPosition.sub(c).length());
  m.colorNode = vec4(smoke.add(lit), dens.mul(fadeIn).mul(fadeOut).mul(select(thin, float(0.1), float(0.62))).mul(camIn));
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.name = 'fire-plume';
  // the glow in the air over the fire: a soft additive disc, seen from afar at night
  const gm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const gq = uv().mul(2).sub(1), gr = dot(gq, gq);
  gm.colorNode = vec4(vec3(U.glow).mul(smoothstep(1.0, 0.0, gr).pow(2.2)).mul(U.fire).mul(U.night).mul(0.12), 1);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), gm); glow.frustumCulled = false; glow.renderOrder = 6; glow.name = 'fire-skyglow';
  const lights = [new THREE.PointLight(0xff7a2a, 0, 500, 2), new THREE.PointLight(0xff9a40, 0, 300, 2)];
  lights.forEach(l => { l.castShadow = false; });
  const group = new THREE.Group(); group.name = 'fire-plume-group'; group.add(mesh, glow, ...lights);
  const puffs = [];
  let acc = 0;
  return {
    group, mesh, U, lights,
    get count() { return puffs.length; },
    reset() { puffs.length = 0; geo.instanceCount = 0; },
    // sources: [[x, yTop, z, MW]] burning now; wind [x, z] m/s at the ground; returns the light's centre
    step(dt, sources, wind, camera, { night = 0, smoulder = [] } = {}) {
      let total = 0, cx = 0, cy = 0, cz = 0, w = 0;
      for (const s of sources) { total += s[3]; const k = s[3] * s[3]; cx += s[0] * k; cy += s[1] * k; cz += s[2] * k; w += k; }
      U.fire.value = Math.min(1.6, Math.sqrt(total / 400)); U.night.value = night;
      // puffs: released at a rate set by how much burns, from a source picked by its heat
      acc += dt * Math.min(9, 0.6 + Math.sqrt(total) * 0.35) * (sources.length ? 1 : 0);
      const cum = []; let run = 0; for (const s of sources) { run += Math.sqrt(s[3]); cum.push(run); }
      while (acc > 1 && puffs.length < CAP) {
        acc -= 1;
        const pick = Math.random() * run; let k = 0; while (k < cum.length - 1 && cum[k] < pick) k++;
        const s = sources[k], big = Math.min(1, Math.sqrt(s[3]) / 12);
        puffs.push({ x: s[0] + (Math.random() - 0.5) * 14, y: s[1] + 6, z: s[2] + (Math.random() - 0.5) * 14, y0: s[1], age: 0, life: 50 + Math.random() * 40, r: 10 + big * 22 + Math.random() * 8, seed: Math.random(), heat: 0.4 + 0.6 * big, rise: 10 + 26 * big });
      }
      // the ruins smoking after: thin, low, slow
      for (const s of smoulder) if (Math.random() < dt * 0.25 && puffs.length < CAP) puffs.push({ x: s[0] + (Math.random() - 0.5) * 10, y: s[1] + 2, z: s[2] + (Math.random() - 0.5) * 10, y0: s[1], age: 0, life: 40 + Math.random() * 20, r: 5 + Math.random() * 5, seed: Math.random(), heat: 0.05, rise: 2.5, thin: true });
      if (!sources.length) acc = 0;
      for (let k = puffs.length - 1; k >= 0; k--) {
        const p = puffs[k]; p.age += dt; if (p.age > p.life) { puffs.splice(k, 1); continue; }
        const h = p.y - p.y0, rise = p.thin ? 1.2 * Math.exp(-p.age / 25) + 0.4 : p.rise * Math.exp(-p.age / 18) + 1.5, aloft = 1 + h / 300;
        p.y += rise * dt; p.x += wind[0] * aloft * dt * 1.6; p.z += wind[1] * aloft * dt * 1.6;
        p.r = p.thin ? Math.min(14, p.r + dt * 0.2) : Math.min(240, p.r + dt * (2.2 + h * 0.018));
      }
      const C = camera.position; for (const p of puffs) p.d = (p.x - C.x) ** 2 + (p.y - C.y) ** 2 + (p.z - C.z) ** 2;
      const order = puffs.slice().sort((a, b) => b.d - a.d);
      let n = 0;
      for (const p of order) { iP.array.set([p.x, p.y, p.z, p.r], n * 4); iQ.array.set([p.age / p.life, p.seed, p.heat, Math.exp(-(p.y - p.y0) / 260)], n * 4); n++; }
      geo.instanceCount = n;
      for (const a of [iP, iQ]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
      // the light and the glow over the hottest part
      const on = w > 0, L = Math.min(1, total / 300);
      if (on) {
        const x = cx / w, y = cy / w, z = cz / w, fl = 0.85 + 0.1 * Math.sin(performance.now() * 0.011) + 0.05 * Math.sin(performance.now() * 0.023);
        lights[0].position.set(x, y + 10, z); lights[0].intensity = 1.6e4 * L * fl * night;
        lights[1].position.set(x + wind[0] * 8, y + 8, z + wind[1] * 8); lights[1].intensity = 0.6e4 * L * (1.9 - fl) * night;
        const R = 140 + Math.sqrt(total) * 22; glow.position.set(x + wind[0] * 15, y + R * 0.55, z + wind[1] * 15); glow.scale.set(R, R, 1); glow.quaternion.copy(camera.quaternion); glow.visible = true;
      } else { for (const l of lights) l.intensity = 0; glow.visible = false; }
      return on ? { pos: [cx / w, cy / w, cz / w], power: total } : null;
    },
  };
}
