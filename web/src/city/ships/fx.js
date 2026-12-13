// What ships leave on the water and in the air, and their lights:
//   - wakes: each moving ship's track kept as a ribbon on the sea (its points every few metres), widening behind it to the
//     Kelvin wedge's half-angle (19.5 degrees), foam on its arms and in the propeller's wash, fading with age; drawn on the
//     sea's own waves (the ocean's baked displacement), one draw for all;
//   - funnel smoke from steamers: Daedala's GPU particles (rising, drifting downwind, swelling and thinning), drawn as soft
//     camera-facing puffs, only near the camera;
//   - lights: navigation lights (red to port, green to starboard, white masthead and stern), deck and cabin lights, the
//     harbour's own (pier heads, the lighthouse, the container pier's masts): camera-facing glows kept at least a couple of
//     pixels across far off, so a harbour at night reads as points of light.
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, positionWorld, cameraPosition, vec3, vec4, float, mix, smoothstep, abs, max, min, texture, uniform, mx_noise_float, time, instanceIndex, normalize, cross, length, select, Fn, hash, vec2, sin, cos } from 'three/tsl';
import { createParticles } from 'daedala/solvers/particles';

// ---------------------------------------------------------------- wakes
export function createWakes({ sea, U, maxShips = 14, maxPts = 36, reach = 1600 }) {
  // (three points across each station: the ribbon follows the waves across it too; only the wakes within `reach` of the
  // camera are drawn, the nearest first, and only the stations in use are sent each frame)
  const NA = 3, cap = maxShips * maxPts * NA, pos = new Float32Array(cap * 3), wk = new Float32Array(cap * 4), wh = new Float32Array(cap * 2), idx = [];
  for (let s = 0; s < maxShips; s++) for (let i = 0; i + 1 < maxPts; i++) for (let j = 0; j + 1 < NA; j++) { const a = (s * maxPts + i) * NA + j, b = a + NA; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(pos, 3), W = new THREE.BufferAttribute(wk, 4), WH = new THREE.BufferAttribute(wh, 2);
  g.setAttribute('position', P); g.setAttribute('wake', W); g.setAttribute('wakeH', WH); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const w = attribute('wake', 'vec4'), wH = attribute('wakeH', 'vec2');   // (age 0..1, across -1..1, the ship's speed, metres behind the stern; the half-width there and the ship's beam, m)
  // on the sea's surface where the sea draws it
  const disp = sea?.baked?.displacement;
  const yS = disp ? texture(disp, positionGeometry.xz.div(512), 0).y.mul(smoothstep(30000, 4000, length(positionGeometry.xz.sub(cameraPosition.xz)))) : float(0);
  m.positionNode = vec3(positionGeometry.x, yS.add(0.15), positionGeometry.z);
  const age = w.x, ax = abs(w.y), v = w.z, behind = w.w;
  const q = positionWorld.xz, n1 = mx_noise_float(vec3(q.mul(0.9), time.mul(0.6))), n2 = mx_noise_float(vec3(q.mul(2.7), time.mul(1.1).add(7)));
  const froth = n1.mul(0.6).add(n2.mul(0.4)).mul(0.5).add(0.5);
  // the propeller's wash down the middle (wide and white close behind, breaking into streaks), the wedge's two arms
  // (thin lines of broken water at its edges), and a bow wave's spread close to the ship
  // (in metres across: the wash as wide as the ship, the arms a few metres wide however far the wedge has spread)
  const half = wH.x, beam = wH.y, xm = ax.mul(half);
  const wash = smoothstep(beam.mul(0.75), beam.mul(0.1), xm).mul(float(1).sub(age).pow(2.5)).mul(smoothstep(0.35, 0.6, froth));
  const armW = behind.mul(0.03).add(2.5), arms = smoothstep(armW, 0, abs(half.sub(xm))).mul(float(1).sub(age).pow(2)).mul(smoothstep(0.4, 0.65, froth.add(0.1)));
  const near = smoothstep(60, 0, behind).mul(smoothstep(beam.mul(1.4), beam.mul(0.4), xm)).mul(smoothstep(0.5, 0.75, froth)).mul(0.5);
  // (the ribbon's own edges soft, and its first metres: no square patch where a track has only begun)
  const foam = max(max(wash, near).mul(smoothstep(1.0, 0.6, ax)), arms).mul(smoothstep(0.4, 2.5, v)).mul(smoothstep(0, 12, behind).mul(0.7).add(0.3));
  const irr = vec3(1).mul(max(U.sunDir.y, 0).mul(0.6).add(0.35)).mul(float(1).sub(U.night.mul(0.93)));
  m.colorNode = vec4(vec3(1.1, 1.14, 1.16).mul(irr), foam.mul(0.85).mul(float(1).sub(U.night.mul(0.7))));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.name = 'ship-wakes';
  const tracks = new Map();
  return {
    mesh,
    // each frame: the ships moving (id, x, z, yaw, v, beam, length); their tracks grow behind them and age
    update(dt, list, camX, camZ, camY = 0) {
      const seen = new Set();
      for (const s of list) {
        seen.add(s.id); let T = tracks.get(s.id);
        if (!T) { T = { pts: [], v: s.v, B: s.B, L: s.L }; tracks.set(s.id, T); }
        T.v = s.v; T.B = s.B; T.L = s.L;
        // the stern's place, where the wake starts
        const sx = s.x - Math.cos(s.yaw) * s.L * 0.45, sz = s.z - Math.sin(s.yaw) * s.L * 0.45, last = T.pts[0];
        // (the first point rides at the stern; a new one is left behind every few metres)
        const step = Math.max(3, s.L * 0.12), prev = T.pts[1];
        // (a jump, not a voyage: the scrubbed clock or a plan made again; the old track is left)
        if (last && Math.hypot(sx - last.x, sz - last.z) > 40 + s.v * 3) { T.pts.length = 0; }
        if (!last) T.pts.unshift({ x: sx, z: sz, t: 0, v: s.v }, { x: sx, z: sz, t: 0, v: s.v });
        else { last.x = sx; last.z = sz; last.v = s.v; last.t = 0; if (!prev || Math.hypot(sx - prev.x, sz - prev.z) > step) T.pts.splice(1, 0, { x: sx, z: sz, t: 0, v: s.v }); }
      }
      for (const [id, T] of tracks) {
        const life = 60 + T.L * 0.8;
        for (const p of T.pts) p.t += dt / life;
        while (T.pts.length && (T.pts[T.pts.length - 1].t > 1 || T.pts.length > maxPts)) T.pts.pop();
        if (!seen.has(id) && !T.pts.length) tracks.delete(id);
      }
      // the ribbons: widening behind at the wedge's angle
      let s = 0;
      const tan = Math.tan(19.5 * Math.PI / 180);
      const near = [...tracks.values()].filter(T => T.pts.length > 1).map(T => [Math.hypot(T.pts[0].x - camX, T.pts[0].z - camZ, camY), T]).filter(([d]) => d < reach).sort((a, b) => a[0] - b[0]);
      for (const [, T] of near) {
        if (s >= maxShips) break;
        const n = T.pts.length;
        let dist = 0;
        for (let i = 0; i < maxPts; i++) {
          const k = Math.min(i, n - 1), p = T.pts[k], q2 = T.pts[Math.min(n - 1, k + 1)], r = T.pts[Math.max(0, k - 1)];
          if (i > 0 && i < n) dist += Math.hypot(p.x - T.pts[k - 1].x, p.z - T.pts[k - 1].z);
          const dx = r.x - q2.x, dz = r.z - q2.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
          const half = T.B * 0.6 + dist * tan * Math.min(1, p.v / 2.5);
          for (let j = 0; j < NA; j++) {
            const a = j / (NA - 1) * 2 - 1, o = (s * maxPts + i) * NA + j;
            pos[o * 3] = p.x + nx * half * a; pos[o * 3 + 1] = 0; pos[o * 3 + 2] = p.z + nz * half * a;
            wk[o * 4] = i < n ? p.t : 1; wk[o * 4 + 1] = a; wk[o * 4 + 2] = p.v; wk[o * 4 + 3] = dist; wh[o * 2] = half; wh[o * 2 + 1] = T.B;
          }
        }
        s++;
      }
      g.setDrawRange(0, s * (maxPts - 1) * (NA - 1) * 6);
      for (const a of [P, W, WH]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, s * maxPts * NA) * a.itemSize); a.needsUpdate = true; }
      mesh.visible = s > 0;
    },
    clear() { tracks.clear(); },
  };
}

// ---------------------------------------------------------------- funnel smoke
export function createSmoke(renderer, { U, count = 6000 }) {
  const ps = createParticles(renderer, { count, gravity: -0.35, drag: 0.6, wind: [3, 0.2, 1.5], batch: 512 });
  const geo = new THREE.PlaneGeometry(1, 1);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const P = ps.buffers.pos.element(instanceIndex), Vv = ps.buffers.vel.element(instanceIndex);
  const age = P.w, life = max(Vv.w, 0.001), f = age.div(life), alive = select(Vv.w.greaterThan(0), float(1), float(0));
  const size = float(1.6).add(f.mul(13)).mul(alive);
  // facing the camera
  const toCam = normalize(cameraPosition.sub(P.xyz)), right = normalize(cross(vec3(0, 1, 0), toCam)), up = cross(toCam, right);
  m.positionNode = P.xyz.add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)));
  const r = length(positionGeometry.xy).mul(2), puff = smoothstep(1.0, 0.2, r).mul(mx_noise_float(vec3(positionGeometry.xy.mul(2.2), hash(instanceIndex).mul(9).add(age.mul(0.25)))).mul(0.4).add(0.7));
  const irr = vec3(1).mul(max(U.sunDir.y, 0).mul(0.6).add(0.4)).mul(float(1).sub(U.night.mul(0.9)));
  const shade = mix(vec3(0.07, 0.065, 0.06), vec3(0.42, 0.41, 0.4), smoothstep(0.0, 0.7, f));
  m.colorNode = vec4(shade.mul(irr), puff.mul(float(1).sub(f).pow(1.6)).mul(0.62).mul(alive));
  const mesh = new THREE.Mesh(geo, m); mesh.count = count; mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.name = 'ship-smoke';
  let acc = 0;
  return {
    mesh,
    // funnels: [{ at: [x, y, z], rate (puffs per second), heat (exit speed) }]
    update(dt, funnels, wind) {
      if (wind) ps.U.wind.value.set(wind[0], 0.3, wind[1]);
      acc += dt;
      for (const fn of funnels) {
        const n = Math.floor(acc * fn.rate + Math.random());
        if (n > 0) ps.emit({ at: fn.at, spread: [fn.r * 0.5, 0.2, fn.r * 0.5], velocity: [0, fn.heat, 0], velocitySpread: [0.4, 0.4, 0.4], life: [14, 26], n: Math.min(n, 8) });
      }
      acc = 0;
      ps.step(Math.min(dt, 0.05));
      mesh.visible = true;
    },
  };
}

// ---------------------------------------------------------------- lights
export function createGlows({ U, cap = 4000 }) {
  const geo = new THREE.PlaneGeometry(1, 1), A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), C = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
  geo.setAttribute('gA', A); geo.setAttribute('gB', B); geo.setAttribute('gC', C);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const a = attribute('gA', 'vec4'), b = attribute('gB', 'vec4'), stretch = attribute('gC', 'float');   // (place, size in m; colour, strength; how tall: a reflection is a streak)
  const d = length(cameraPosition.sub(a.xyz));
  // never smaller than about two pixels (at 50 degrees over 900 px: 0.0011 rad a pixel)
  const size = max(a.w, d.mul(0.0034));
  const toCam = normalize(cameraPosition.sub(a.xyz)), right = normalize(cross(vec3(0, 1, 0), toCam)), up = cross(toCam, right);
  m.positionNode = a.xyz.add(toCam.mul(0.3)).add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size).mul(stretch)));
  const r = length(positionGeometry.xy).mul(2), core = smoothstep(1.0, 0.0, r).pow(2.2);
  // far off a light keeps its strength in its smaller share of the pixel (dimmer as it shrinks below its own size)
  const k = min(float(1), a.w.div(max(d.mul(0.0034), 0.001))).mul(0.5).add(0.5);
  m.colorNode = vec4(b.rgb.mul(b.w).mul(core).mul(k), core);
  const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 8; mesh.name = 'ship-lights';
  let n = 0;
  return {
    mesh,
    begin() { n = 0; },
    // a light; with `water` (the surface's height), its reflection too: as deep below as it stands above, a dimmer,
    // taller streak (the water's ripples smear it)
    add(x, y, z, size, r, g, bb, strength, water = null) {
      if (n >= cap) return; A.array.set([x, y, z, size], n * 4); B.array.set([r, g, bb, strength], n * 4); C.array[n] = 1; n++;
      if (water !== null && n < cap && y > water) { A.array.set([x, 2 * water - y, z, size], n * 4); B.array.set([r, g, bb, strength * 0.3], n * 4); C.array[n] = 5; n++; }
    },
    end() { mesh.count = n; mesh.visible = n > 0; for (const at of [A, B, C]) { at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, n) * at.itemSize); at.needsUpdate = true; } },
    get count() { return n; },
  };
}
