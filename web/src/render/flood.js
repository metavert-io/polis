// The 100-year storm: Daedala's shallow water (second order, Manning friction) over a window round the main river's lowest
// reach and the city. The bed is the ground as drawn plus the city's buildings and walls (its obstacles): water goes round
// them and piles against them. The river comes in at the window's upstream edge with the storm's hydrograph (from its mean
// flow up to the 100-year peak and back), the tributaries with theirs, rain falls on the window, and the sea, a metre up with
// the surge, takes what reaches it. Drawn as muddy water where it is deeper than a few centimetres.
import * as THREE from 'three/webgpu';
import { createSWE } from 'daedala/solvers/swe';
import { Fn, float, int, vec2, vec3, vec4, attribute, varying, vertexIndex, positionWorld, cameraPosition, normalize, max, min, mix, smoothstep, select, clamp, pow, dot, reflect, length, time, transformNormalToView, uniform, abs } from 'three/tsl';
import { nearestRiver } from '../world/access.js';
import { noise2 } from './noise.js';
import { skyRadiance } from 'daedala/nodes/sky';

export function createFlood(renderer, { world, U, skyU }) {
  const group = new THREE.Group(); group.name = 'flood'; group.visible = false;
  let sim = null, mesh = null, win = null, t = 0, running = false, snap = null, reading = false, inflow = [], frame = 0, wet0 = null;
  const F = { rain: uniform(0), level: uniform(0) };
  function setup({ centre, size = 5120, dx = 8, obstacles = null }) {
    const n = Math.round(size / dx), x0 = centre[0] - size / 2, z0 = centre[1] - size / 2, N = n * n;
    win = { n, dx, x0, z0 };
    const bed = new Float32Array(N), water = new Float32Array(N), hold = new Float32Array(N).fill(-1);
    const pack = world.pack;
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * dx, z = z0 + (k + 0.5) * dx, c = k * n + i;
      let b = world.heightAt(x, z);
      if (obstacles) { const ob = gridMax(obstacles, x, z, dx); b += ob; }
      bed[c] = b;
      const w = world.waterAt(x, z);
      if (w.kind === 'sea') { hold[c] = Math.max(0, 1.0 - b); water[c] = Math.max(0, 0 - b); }
      else if (w.kind) water[c] = Math.max(0, w.level - b);
    }
    // where rivers cross into the window: their inflow cells (across the channel), each with its mean flow
    inflow = [];
    for (const r of pack.rivers) {
      const P = r.points, m = P.length / 3; let prevIn = null;
      for (let q = 0; q < m; q++) {
        const x = P[q * 3], z = P[q * 3 + 2], inside = x > x0 + dx * 2 && x < x0 + size - dx * 2 && z > z0 + dx * 2 && z < z0 + size - dx * 2;
        if (inside && prevIn === false) {
          const half = Math.max(dx, r.width[q] / 2), cells = [];
          for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const cx = x0 + (i + 0.5) * dx, cz = z0 + (k + 0.5) * dx; if (Math.hypot(cx - x, cz - z) <= half + dx) cells.push(k * n + i); }
          if (cells.length) inflow.push({ cells, Q: r.Q[q] });
        }
        prevIn = inside;
      }
    }
    // a river may also begin inside the window carrying water from beyond it (out of a lake, or the river from beyond the
    // region): a reach that starts inside with a real flow and no reach feeding it gets its inflow at its first point
    for (const r of pack.rivers) {
      const x = r.points[0], z = r.points[2], inside = x > x0 + dx * 2 && x < x0 + size - dx * 2 && z > z0 + dx * 2 && z < z0 + size - dx * 2;
      if (!inside || r.Q[0] < 3 || pack.rivers.some(o => o.to === r.id)) continue;
      const half = Math.max(dx, r.width[0] / 2), cells = [];
      for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const cx = x0 + (i + 0.5) * dx, cz = z0 + (k + 0.5) * dx; if (Math.hypot(cx - x, cz - z) <= half + dx) cells.push(k * n + i); }
      if (cells.length) inflow.push({ cells, Q: r.Q[0] });
    }
    wet0 = Uint8Array.from(water, v => (v > 0.05 ? 1 : 0));
    sim = createSWE(renderer, { nx: n, nz: n, dx, bed, water, hold, source: new Float32Array(N), manning: 0.045, order: 2, dry: 2e-3, origin: [x0, z0] });
    // the surface: a vertex per cell at bed + depth (dry cells tucked under the ground)
    const P = new Float32Array(N * 3), idx = new Uint32Array((n - 1) * (n - 1) * 6);
    for (let c = 0; c < N; c++) { P[c * 3] = x0 + ((c % n) + 0.5) * dx; P[c * 3 + 2] = z0 + (Math.floor(c / n) + 0.5) * dx; P[c * 3 + 1] = bed[c]; }
    let o = 0; for (let k = 0; k + 1 < n; k++) for (let i = 0; i + 1 < n; i++) { const a = k * n + i; idx.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], o); o += 6; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setAttribute('seaCell', new THREE.BufferAttribute(Float32Array.from(hold, v => (v >= 0 ? 1 : 0)), 1));
    geo.setAttribute('h0', new THREE.BufferAttribute(Float32Array.from(water), 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(centre[0], 0, centre[1]), size);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const vi = int(vertexIndex), w = sim.watA.element(vi), h = w.x, b = sim.bed.element(vi), wet = h.greaterThan(0.03);
    const at = (a, c) => clamp(vi.add(int(a)).add(int(c).mul(n)), 0, N - 1);
    const lev = j => sim.bed.element(j).add(sim.watA.element(j).x);
    const gx = lev(at(1, 0)).sub(lev(at(-1, 0))).div(2 * dx), gz = lev(at(0, n > 0 ? 1 : 0)).sub(lev(at(0, -1))).div(2 * dx);
    const vH = varying(h, 'vFH'), vV = varying(select(wet, w.yz.div(max(h, 0.05)), vec2(0)), 'vFV'), vG = varying(vec2(gx, gz), 'vFG');
    // (the sea draws itself: the flood's water is drawn on land)
    const onSea = attribute('seaCell', 'float').greaterThan(0.5);
    // (lakes and rivers draw themselves until the flood stands well above them)
    const risen = h.greaterThan(attribute('h0', 'float').add(0.35)).or(attribute('h0', 'float').lessThan(0.05));
    mat.positionNode = vec3(attribute('position').x, select(wet.and(onSea.not()).and(risen), b.add(h), b.sub(2)), attribute('position').z);
    const nrm = Fn(() => { const q = positionWorld.xz.sub(vV.mul(time)); const r = vec2(noise2(q.x.div(3), q.y.div(3), 5), noise2(q.x.div(3).add(9), q.y.div(3), 6)).mul(0.25); return normalize(vec3(vG.x.negate().add(r.x), 1, vG.y.negate().add(r.y))); })();
    mat.colorNode = Fn(() => {
      const v = normalize(cameraPosition.sub(positionWorld)), fres = pow(float(1).sub(max(dot(nrm, v), 0)), 5).mul(0.8).add(0.03);
      const speed = length(vV), body = mix(vec3(0.2, 0.15, 0.09), vec3(0.13, 0.1, 0.07), smoothstep(0.5, 3, vH));
      const foam = smoothstep(1.2, 2.8, speed).mul(noise2(positionWorld.x.div(1.5).sub(time.mul(vV.x)), positionWorld.z.div(1.5).sub(time.mul(vV.y)), 8).mul(0.5).add(0.5));
      const irr = U.sunLight.mul(max(U.sunDir.y, 0)).add(U.skyLight), r = reflect(v.negate(), nrm);
      const skyC = mix(skyRadiance(vec3(r.x, abs(r.y).max(0.005), r.z), skyU), U.haze, U.hazeMix);
      let c = mix(body.mul(irr), skyC, fres); c = mix(c, vec3(0.55, 0.5, 0.44).mul(irr), foam.mul(0.6));
      return vec4(c, smoothstep(0.03, 0.25, vH).mul(0.92));
    })();
    if (mesh) { group.remove(mesh); mesh.geometry.dispose(); }
    mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 6; group.add(mesh);
    t = 0;
  }
  // the hydrograph: mean flow, rising over `rise` seconds of storm to the 100-year peak, holding, falling
  const hydro = (q, s) => { const qp = 12 * Math.pow(Math.max(q, 0.05), 0.92), rise = 1800, hold = 1500, fall = 3000; const f = s < rise ? 0.5 - 0.5 * Math.cos(Math.PI * s / rise) : s < rise + hold ? 1 : Math.max(0, 1 - (s - rise - hold) / fall); return q + (qp - q) * f; };
  function inputs() {
    const n = win.n, src = new Float32Array(n * n), rainMs = F.rain.value / 3.6e6;
    for (let c = 0; c < n * n; c++) src[c] = rainMs;
    for (const f of inflow) { const q = hydro(f.Q, t), per = q / (f.cells.length * win.dx * win.dx); for (const c of f.cells) src[c] += per; }
    sim.setInputs(src, null);
  }
  return {
    group, U: F, get running() { return running; }, get time() { return t; }, get window() { return win; },
    start(opts) { setup(opts); running = true; group.visible = true; F.rain.value = 45; inputs(); },
    stop() { running = false; group.visible = false; snap = null; },
    // advance `seconds` of storm per call (sub-stepped for stability by the solver's own stepping)
    step(seconds) {
      if (!running || !sim) return;
      const sub = Math.max(4, Math.ceil(seconds / 0.12));
      sim.step(seconds, sub + (sub % 2)); t += seconds;
      if (++frame % 6 === 0) inputs();
      if (frame % 20 === 0 && !reading) { reading = true; sim.readback().then(r => { snap = r; reading = false; }); }
      F.rain.value = t < 3300 ? 45 : Math.max(0, 45 - (t - 3300) / 40);
    },
    peakQ() { return inflow.reduce((m, f) => Math.max(m, hydro(f.Q, t)), 0); },
    depthAt(x, z) {
      if (!snap || !win) return 0;
      const i = Math.floor((x - win.x0) / win.dx), k = Math.floor((z - win.z0) / win.dx);
      if (i < 0 || k < 0 || i >= win.n || k >= win.n) return 0;
      return snap.h[k * win.n + i];
    },
    // land under water (not the sea, lakes or rivers it started with)
    flooded(threshold = 0.3) { if (!snap) return 0; let a = 0; for (let i = 0; i < snap.h.length; i++) if (!wet0[i] && snap.h[i] > threshold) a++; return a * win.dx * win.dx; },
  };
}
// the most a grid has over a square cell of size dx round (x, z) (obstacles: a wall thinner than the cell still blocks it)
function gridMax(g, x, z, dx) {
  const r = Math.max(0, Math.ceil(dx / g.dx / 2)), ci = Math.floor((x - g.origin[0]) / g.dx), ck = Math.floor((z - g.origin[1]) / g.dx); let m = 0;
  for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const i = ci + a, k = ck + b; if (i >= 0 && k >= 0 && i < g.nx && k < g.nz) m = Math.max(m, g.data[k * g.nx + i]); }
  return m;
}
