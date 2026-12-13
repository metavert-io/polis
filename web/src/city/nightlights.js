// The city's street lamps as lights seen from afar: every lamp of the plan (plan.lamps) as a small glow at its head, all
// of them in one draw, its colour by era (oil lanterns, gas, electric, sodium, white LEDs), standing in its years and lit
// at night; kept a pixel or two across far off, dimmer as it shrinks (so a street reads as a string of lights and a district
// as a haze of them, not a carpet of squares); lamps by the water mirrored in it as a soft streak. The street's own pools
// of light are the road material's (look.js); the close-up lamp posts are the street dressing's (dress.js).
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, cameraPosition, vec2, vec3, vec4, float, mix, smoothstep, step, max, min, length, normalize, cross, select, hash, sin, time, exp } from 'three/tsl';
import { lampColour } from './look.js';

export function createLampGlows(plan, { look, ground, world }) {
  const U = look.U, list = plan.lamps ?? [];
  const n = list.length, A = new Float32Array(n * 2 * 4), B = new Float32Array(n * 2 * 4);
  let k = 0;
  const put = (x, y, z, born, until, refl, r) => { A.set([x, y, z, born], k * 4); B.set([until, refl, r, 0], k * 4); k++; };
  for (let i = 0; i < n; i++) {
    const [x, z, born, , , until] = list[i], g = ground(x, z), r = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    // (the head's height: the post of its era is drawn by the dressing; a middling height reads right from afar)
    put(x, g + 5.5, z, born, until ?? 1e9, 0, r);
    // by the water: its reflection, as deep below the surface as it stands above it
    let wet = null; for (const [dx, dz] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) { const w = world.waterAt(x + dx, z + dz); if (w.kind) { wet = w; break; } }
    if (wet) put(x, (wet.level ?? 0) * 2 - (g + 5.5), z, born, until ?? 1e9, 1, r);
  }
  const geo = new THREE.PlaneGeometry(1, 1), lA = new THREE.InstancedBufferAttribute(A.subarray(0, k * 4), 4), lB = new THREE.InstancedBufferAttribute(B.subarray(0, k * 4), 4);
  geo.setAttribute('lA', lA); geo.setAttribute('lB', lB);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const a = attribute('lA', 'vec4'), b = attribute('lB', 'vec4'), yr = U.year;
  const alive = step(a.w, yr).mul(step(yr, b.x.sub(0.001))).mul(step(1700, yr));
  const d = length(cameraPosition.sub(a.xyz)), refl = b.y;
  // its size: half a metre, never under ~1.4 px (0.0011 rad a pixel at this view); a reflection a tall soft streak
  const size = max(float(0.8), d.mul(0.0022)), stretch = mix(float(1), float(5), refl);
  const toCam = normalize(cameraPosition.sub(a.xyz)), right = normalize(cross(vec3(0, 1, 0), toCam)), up = vec3(0, 1, 0);
  const shimmer = mix(float(1), sin(time.mul(2.2).add(b.z.mul(40)).add(positionGeometry.y.mul(6))).mul(0.3).add(0.7), refl);
  m.positionNode = a.xyz.add(toCam.mul(0.5)).add(right.mul(positionGeometry.x.mul(size).mul(mix(float(1), float(0.7), refl)))).add(up.mul(positionGeometry.y.mul(size).mul(stretch))).mul(alive);
  const r = length(positionGeometry.xy).mul(2), core = smoothstep(1.0, 0.0, r).pow(2.0);
  const lampC = lampColour(yr, vec2(a.x, a.z));
  // far off its light spread over its bigger quad: dimmer; old lamps dimmer still
  const far = min(float(1), float(0.8).div(max(d.mul(0.0022), 0.001))).mul(0.6).add(0.4);
  const era = smoothstep(1700, 1850, yr).mul(0.5).add(smoothstep(1850, 1930, yr).mul(0.5));
  m.colorNode = vec4(lampC.mul(core).mul(far).mul(era).mul(U.night).mul(mix(float(5), float(1.1), refl)).mul(shimmer).mul(b.z.mul(0.4).add(0.8)), core);
  const mesh = new THREE.Mesh(geo, m); mesh.count = k; mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.name = 'city-lamp-glows';
  return { mesh, count: k, update(night) { mesh.visible = night > 0.05; } };
}

// The pools of light the street lamps throw on the ground near the camera (within 350 m): a soft disc under each lamp of the
// plan standing that year, its light falling off as the lamp's does (a Gaussian about 7 m wide, a little ahead of the post
// over the carriageway), on the road, the pavement and the front gardens alike, so no pool ends at a kerb. Each is a 4 x 4
// grid lying on the ground (heights from the page's ground, made again when the camera has moved 40 m or the year 5), one
// draw, additive. Brighter and wider on main roads; oil lanterns dim, gas brighter, electric and after brighter again.
export function createLampPools(plan, { look, ground }) {
  const U = look.U, list = plan.lamps ?? [], net = plan.net, CAP = 700, G = 4, R = 11;
  const pos = new Float32Array(CAP * G * G * 3), lp = new Float32Array(CAP * G * G * 4), idx = [];
  for (let k = 0; k < CAP; k++) for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) { const a = k * G * G + j * G + i; idx.push(a, a + G, a + 1, a + 1, a + G, a + G + 1); }
  const geo = new THREE.BufferGeometry();
  const pa = new THREE.BufferAttribute(pos, 3), la = new THREE.BufferAttribute(lp, 4);
  geo.setAttribute('position', pa); geo.setAttribute('lp', la); geo.setIndex(idx); geo.setDrawRange(0, 0);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
  // lp: (u, v) across the disc in metres from the lamp's foot (its light's centre), the lamp's strength, its born year
  const L = attribute('lp', 'vec4'), r2 = L.x.mul(L.x).add(L.y.mul(L.y)), yr = U.year;
  const era = smoothstep(1700, 1850, yr).mul(0.35).add(smoothstep(1840, 1930, yr).mul(0.65));
  const fall = exp(r2.mul(-0.028)).sub(0.035).max(0);   // (to nothing at the disc's edge)
  const d = length(cameraPosition.sub(attribute('position', 'vec3')));
  m.colorNode = vec4(lampColour(yr, attribute('position', 'vec3').xz).mul(fall).mul(L.z).mul(era).mul(U.night).mul(smoothstep(350, 250, d)).mul(step(L.w, yr)).mul(1.1), 1);
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.name = 'city-lamp-pools';
  let at = null, atYear = -1;
  function rebuild(cx, cz, y) {
    at = [cx, cz]; atYear = y;
    const near = [];
    for (const l of list) { const [x, z, born, nx, nz, until] = l; if (born > y || (until ?? 1e9) <= y) continue; const dd = (x - cx) ** 2 + (z - cz) ** 2; if (dd < 360 * 360) near.push([dd, l]); }
    near.sort((p, q) => p[0] - q[0]);
    let n = 0;
    for (const [, l] of near) {
      if (n >= CAP) break;
      const [x, z, born, nx, nz] = l;
      // the light's centre a little out over the carriageway from the post; main streets' lamps stronger (wider poles)
      const e = net.nearestEdge ? net.nearestEdge(x, z, 14) : null, kind = e && e.edge >= 0 ? net.attr[e.edge].kind : 1;
      const k = kind >= 2 ? 1.3 : 0.9, cx2 = x + nx * 1.8, cz2 = z + nz * 1.8, rr = R * (kind >= 2 ? 1.15 : 1);
      for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
        const u = (i / (G - 1) * 2 - 1) * rr, v = (j / (G - 1) * 2 - 1) * rr, px = cx2 + u, pz = cz2 + v, q = (n * G * G + j * G + i);
        pos[q * 3] = px; pos[q * 3 + 1] = ground(px, pz) + 0.06; pos[q * 3 + 2] = pz;
        lp[q * 4] = u; lp[q * 4 + 1] = v; lp[q * 4 + 2] = k; lp[q * 4 + 3] = born;
      }
      n++;
    }
    for (const a of [pa, la]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n * G * G) * a.itemSize); a.needsUpdate = true; }
    geo.setDrawRange(0, n * (G - 1) * (G - 1) * 6);
    return n;
  }
  return {
    mesh, get count() { return geo.drawRange.count / ((G - 1) * (G - 1) * 6); },
    update(camera, night) {
      mesh.visible = night > 0.05 && U.year.value >= 1700;
      if (!mesh.visible) return;
      const c = camera.position, y = U.year.value, above = c.y - ground(c.x, c.z);
      if (above > 600) { mesh.visible = false; return; }
      if (!at || Math.hypot(c.x - at[0], c.z - at[1]) > 40 || Math.abs(y - atYear) >= 5) rebuild(c.x, c.z, y);
    },
  };
}
