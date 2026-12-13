// Flames at city scale: cards standing on burning buildings, each turned to the camera about its own axis and leaning
// down the wind, their shape and colour drawn in the fragment (fractal noise rising through a tapering tongue, coloured by
// Planck's law from yellow-white at the base to deep red at the tips). Out of the windows while a building grows, over
// the roof once it is open (Heskestad's height from how hard it burns, Thomas' lean with the wind), low over the rubble
// once it has fallen in. Every card's numbers are written once when a fire's record is shown; the story time and the wind
// are uniforms, so nothing is sent per frame.
import * as THREE from 'three/webgpu';
import { attribute, uniform, float, vec2, vec3, vec4, step, smoothstep, clamp, max, min, mix, sin, cos, normalize, cross, positionGeometry, cameraPosition, uv, time, mx_fractal_noise_float, select, abs, pow, length } from 'three/tsl';
import { blackbodyChroma } from 'daedala/nodes/fire';

export function createFlames({ capacity = 4096 } = {}) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  const mk = () => new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  const iA = mk(), iB = mk(), iC = mk(), iD = mk();
  geo.setAttribute('iA', iA); geo.setAttribute('iB', iB); geo.setAttribute('iC', iC); geo.setAttribute('iD', iD);
  geo.instanceCount = 0; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const U = { t: uniform(-1e9), wind: uniform(new THREE.Vector2(1, 0)), speed: uniform(0), night: uniform(0), gain: uniform(1) };
  const A = attribute('iA', 'vec4'), B = attribute('iB', 'vec4'), C = attribute('iC', 'vec4'), D = attribute('iD', 'vec4');
  // how hard it burns now (0..1), as fire/look.js has it
  const since = U.t.sub(B.x), grow = clamp(since.div(max(B.y.sub(B.x), 60)), 0, 1), fade = float(1).sub(clamp(U.t.sub(B.z).div(max(B.w.sub(B.z), 60)), 0, 1));
  const s = step(0, since).mul(step(U.t, B.w)).mul(grow.mul(grow)).mul(fade);
  const Q = s.mul(C.z).mul(1000).max(1), Dm = A.w;
  // Heskestad's height; the roof open, fallen in, or not yet (out of the windows)
  const Lroof = max(float(0.235).mul(pow(Q, 0.4)).sub(Dm.mul(1.02)), Dm.mul(0.35)).min(60);
  const roofOpen = step(C.x, U.t), fallen = step(C.y, U.t), kind = D.x;
  const top = select(kind.lessThan(0.5), float(1), float(0));
  const L = select(fallen.greaterThan(0.5), Lroof.mul(0.5).mul(top.mul(0.6).add(0.6)), select(roofOpen.greaterThan(0.5), Lroof.mul(top.mul(0.7).add(0.45)), Lroof.mul(0.3).mul(float(1).sub(top).mul(0.8).add(0.6)))).mul(D.w.mul(0.5).add(0.75));
  const base = select(fallen.greaterThan(0.5), vec3(A.x, D.y.add(0.8), A.z), select(top.greaterThan(0.5).and(roofOpen.greaterThan(0.5)), vec3(A.x, A.y.sub(1.5), A.z), vec3(A.x, D.y.add(D.z.mul(0.55)), A.z)));
  // the lean (Thomas-like: stronger winds lay it over more), its axis and the card turned about it to the camera
  const lean = clamp(U.speed.mul(0.13), 0, 1.25).mul(select(top.greaterThan(0.5), float(1), float(0.6)));
  const axis = normalize(vec3(U.wind.x.mul(sin(lean)), cos(lean), U.wind.y.mul(sin(lean))));
  const toCam = normalize(cameraPosition.sub(base)), right = normalize(cross(axis, toCam));
  const W = Dm.mul(select(top.greaterThan(0.5), float(1.05), float(0.7))).mul(s.pow(0.3)).max(3);
  const visible = step(0.015, s).mul(step(0.5, L));
  const g = positionGeometry;
  // (the upper part waves a little in real time)
  const sway = sin(time.mul(2.3).add(D.w.mul(30))).mul(g.y).mul(L).mul(0.06);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  m.positionNode = base.add(right.mul(g.x.mul(W).add(sway))).add(axis.mul(g.y.mul(L))).mul(visible);
  // the tongue: noise rising through a shape that tapers to the tip
  const q = uv(), x = q.x.sub(0.5).mul(2), y = q.y;
  const rise = time.mul(1.6);
  // the outline wanders (a domain warp growing with height) and the top breaks into tongues
  const warp = mx_fractal_noise_float(vec3(x.mul(1.1).add(D.w.mul(7)), y.mul(1.4).sub(rise.mul(1.2)), time.mul(0.25)), 3, 2.0, 0.5).mul(0.6).mul(y.add(0.15));
  const xw = x.add(warp);
  const nn = mx_fractal_noise_float(vec3(xw.mul(2.4).add(D.w.mul(13)), y.mul(3.0).sub(rise.mul(1.5)), time.mul(0.3).add(D.w)), 4, 2.0, 0.55).mul(0.5).add(0.5);
  const width = float(1).sub(y).pow(1.1).mul(0.85).add(0.1);
  const body = smoothstep(width, width.mul(0.3), abs(xw)).mul(smoothstep(0.0, 0.08, y));
  const dens = smoothstep(0.36, 0.8, nn.mul(body).mul(1.25).add(body.mul(0.22)).sub(y.mul(0.55)));
  const T = mix(float(1450), float(850), y.pow(0.8)).add(nn.mul(120));
  const col = blackbodyChroma(T).mul(dens).mul(mix(float(1.3), float(2.6), U.night)).mul(U.gain).mul(smoothstep(0, 0.2, s).mul(0.6).add(0.4));
  m.colorNode = vec4(col, dens);
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 8; mesh.name = 'fire-flames';
  return {
    mesh, U,
    // cards for a record's buildings: [{ x, yTop, z, D, ignite, full, fade, out, roof, collapse, Qmw, seed, base, height }]
    set(list) {
      let n = 0;
      for (const b of list) {
        const cards = b.D > 14 ? 6 : b.D > 8 ? 4 : 3;
        for (let k = 0; k < cards && n < capacity; k++) {
          const top = k < 2 || (k < 3 && b.D > 14);
          const r = (k === 0 ? 0.05 : 0.3) * b.D, a = b.seed * 6.28 + k * 2.4;
          iA.array.set([b.x + Math.cos(a) * r, b.yTop, b.z + Math.sin(a) * r, b.D], n * 4);
          iB.array.set([b.ignite, b.full, b.fade, b.out], n * 4);
          iC.array.set([b.roof, b.collapse, b.Qmw, b.seed], n * 4);
          iD.array.set([top ? 0 : 1, b.base, b.height, ((b.seed * 7.13 + k * 0.37) % 1)], n * 4);
          n++;
        }
      }
      for (const a of [iA, iB, iC, iD]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
      geo.instanceCount = n;
      return n;
    },
    get count() { return geo.instanceCount; },
  };
}
