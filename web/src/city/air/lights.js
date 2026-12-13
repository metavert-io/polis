// The airfields' lights and the aircraft's, in one instanced draw of camera-facing glows (additive):
//   static (sent when the year's set changes): runway edge lights (the last 600 m amber on the jet runways), centreline
//   lights (white, then alternating red and white over the last 900 m, red over the last 300), green threshold bars facing
//   the approach and red end bars facing the runway, touchdown-zone barrettes and an approach lighting system at the
//   precision end (a centreline of barrettes 900 m out with a crossbar at 300 m, and sequenced flashers running toward the
//   runway twice a second), the PAPI (four boxes beside the touchdown point, each white above its angle and red below as
//   the eye sees it), blue taxiway edge lights, green taxiway centrelines in the jet age, sodium floodlights on masts
//   over the aprons, the aerodrome's rotating beacon (white and green sweeps), red obstruction lights on the towers;
//   the 1930s aerodrome's amber boundary lights; the seaplane lane's buoys;
//   dynamic (each frame, only while something moves): the aircraft's navigation lights (red to port, green to starboard,
//   white at the tail), red anti-collision beacons flashing, white wingtip strobes double-flashing on the runway and in
//   the air, landing lights on approach and take-off, a taxi light on the ground.
// Each light: lA (x, y, z, size m), lB (r, g, b, strength), lC (kind, a, b, c): 0 steady, 1 flashing (period, phase,
// duty), 2 rotating beacon (period, phase), 3 PAPI (angle, facing x, facing z), 4 directional (facing x, facing z,
// spread), 5 sequenced flasher (index, count).
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, cameraPosition, vec3, vec4, float, mix, step, smoothstep, select, fract, abs, max, min, length, normalize, cross, time, cos, sin, atan, sqrt, floor } from 'three/tsl';
import { levelOf, mainOf } from './ground.js';
import { dirOf, headingOf, runwayLength } from 'daedala/city';
import { TYPES } from './types.js';

export function createLights({ U, air, ground, cap = 6000 }) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), Cc = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
  geo.setAttribute('lA', A); geo.setAttribute('lB', B); geo.setAttribute('lC', Cc);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const a = attribute('lA', 'vec4'), b = attribute('lB', 'vec4'), c = attribute('lC', 'vec4'), kind = floor(c.x.add(0.5));
  const toCamV = cameraPosition.sub(a.xyz), d = length(toCamV), toCam = normalize(toCamV);
  // (at least a few pixels across however far, and a soft halo round the core so a runway's lights read from the air)
  const size = max(a.w.mul(1.6), d.mul(0.0055)).mul(2);
  const right = normalize(cross(vec3(0, 1, 0), toCam)), up = cross(toCam, right);
  // (drawn a little toward the eye, so a light on the ground is not cut by the ground it stands on)
  m.positionNode = a.xyz.add(toCam.mul(max(float(0.6), size.mul(1.1)))).add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)));
  const r = length(positionGeometry.xy).mul(4), core = smoothstep(1.0, 0.0, r).pow(2.0).add(smoothstep(2.0, 0.0, r).pow(3.0).mul(0.22));
  // animation by kind
  const t = time;
  const flash = step(fract(t.div(max(c.y, 0.01)).add(c.z)), c.w);
  // the beacon's sweep: two beams half a turn apart (white, green) seen as the beam passes the eye
  const az = atan(toCam.z, toCam.x), sweep = fract(az.div(6.2832).sub(t.div(max(c.y, 0.01))).add(c.z));
  const beam = smoothstep(0.035, 0.0, min(abs(sweep), abs(sweep.sub(1)))), beam2 = smoothstep(0.035, 0.0, abs(sweep.sub(0.5)));
  // PAPI: the eye's elevation over the light against the box's angle: white above, red below (a soft change)
  const elev = atan(toCamV.y, length(vec3(toCamV.x, 0, toCamV.z))).mul(57.2958), facing = step(0, toCam.x.mul(c.z).add(toCam.z.mul(c.w)));
  const papiWhite = smoothstep(c.y.sub(0.08), c.y.add(0.08), elev);
  // directional: only toward its facing (within its spread)
  const dirK = smoothstep(c.w.mul(-1).add(0.2), float(0.7), toCam.x.mul(c.y).add(toCam.z.mul(c.z)));
  // the sequenced flashers: one at a time running toward the runway, twice a second
  const seqK = step(abs(fract(t.mul(2)).mul(c.z).sub(c.y)), 0.55);
  const kOn = select(kind.equal(1), flash, select(kind.equal(2), max(beam, beam2), select(kind.equal(3), facing, select(kind.equal(4), dirK, select(kind.equal(5), seqK, float(1))))));
  const col = select(kind.equal(2), mix(b.rgb, vec3(0.2, 1.0, 0.45), beam2.div(max(max(beam, beam2), 0.001))), select(kind.equal(3), mix(vec3(1.0, 0.08, 0.05), vec3(1.0, 0.97, 0.92), papiWhite), b.rgb));
  // airfield lights (strength above 0) shine at dusk and at night; aircraft lights (below 0) always
  const strength = abs(b.w), nightK = select(b.w.lessThan(0), mix(float(0.35), float(1), U.night), smoothstep(0.15, 0.55, U.night));
  const k = min(float(1), a.w.mul(1.6).div(max(d.mul(0.0055), 0.001))).mul(0.6).add(0.4);
  m.colorNode = vec4(col.mul(strength).mul(1.8).mul(core).mul(kOn).mul(nightK).mul(k), core);
  const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.name = 'air-lights';

  let nStatic = 0, n = 0, key = null;
  const add = (x, y, z, size, rgb, s, kd = 0, p1 = 0, p2 = 0, p3 = 0) => { if (n >= cap) return; A.array.set([x, y, z, size], n * 4); B.array.set([rgb[0], rgb[1], rgb[2], s], n * 4); Cc.array.set([kd, p1, p2, p3], n * 4); n++; };
  const WHITE = [1, 0.95, 0.85], AMBER = [1, 0.7, 0.25], RED = [1, 0.08, 0.04], GREEN = [0.15, 1, 0.35], BLUE = [0.2, 0.35, 1], SODIUM = [1, 0.62, 0.3];
  // ---- the static set for a year
  function build(y) {
    n = 0;
    for (const f of air.fields) {
      if (f.from > y || f.to <= y) continue;
      if (f.kind === 'water') { for (const l of air.lanes.filter(q => q.field === f.id)) { add(l.a[0], 1, l.a[1], 0.8, RED, 3, 1, 2, 0, 0.5); add(l.b[0], 1, l.b[1], 0.8, GREEN, 3, 1, 2, 0.5, 0.5); } for (const q of air.moorings.filter(q => q.field === f.id)) add(q.x, 1.2, q.z, 0.5, WHITE, 1.5); continue; }
      const main = mainOf(air, f, y), lvl = (x, z) => (main ? levelOf(main, x, z) : ground(x, z));
      const jet = y >= 1972, era54 = y >= 1954;
      for (const rw of air.runways) {
        if (rw.field !== f.id || rw.from > y || rw.to <= y || rw.surface === 'grass' || (rw.lights ?? 1e9) > y) continue;
        const L = runwayLength(rw), u = [(rw.b[0] - rw.a[0]) / L, (rw.b[1] - rw.a[1]) / L], nn = [-u[1], u[0]], hw = rw.width / 2 + 1.5;
        const at = (s, dd, h = 0.4) => { const x = rw.a[0] + u[0] * s + nn[0] * dd, z = rw.a[1] + u[1] * s + nn[1] * dd; return [x, lvl(x, z) + h, z]; };
        const step60 = era54 ? 60 : 90;
        for (let s = 0; s <= L + 0.1; s += step60) for (const sd of [-1, 1]) { const p = at(s, sd * hw); add(...p, 0.5, jet && (s > L - 600 || s < 600) ? AMBER : WHITE, era54 ? 3 : 2); }
        if (jet) for (let s = 15; s < L; s += 15) { const e = Math.min(s, L - s), red = e < 300 || (e < 900 && Math.floor(s / 15) % 2), p = at(s, 0, 0.1); add(...p, 0.35, red ? RED : WHITE, 2.2); }
        // threshold green (toward the approach) and end red (toward the runway), across each end
        for (const [s0, out] of [[0, -1], [L, 1]]) for (let dd = -hw; dd <= hw + 0.1; dd += 3) { const p = at(s0, dd, 0.3); add(...p, 0.45, GREEN, 3.5, 4, u[0] * out, u[1] * out, 0.3); add(p[0] + u[0] * out * 0.5, p[1], p[2] + u[1] * out * 0.5, 0.45, RED, 3, 4, -u[0] * out, -u[1] * out, 0.3); }
        // the precision end: TDZ barrettes, the approach lights, the PAPI
        const pe = rw.precision;
        if (pe && jet) {
          const inS = pe === 'a' ? 1 : -1, s0 = pe === 'a' ? 0 : L, away = [-u[0] * inS, -u[1] * inS], side = [nn[0] * inS, nn[1] * inS];
          for (let e = 60; e <= 900; e += 60) for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) { const p = at(s0 + inS * e, sd * (9 + k * 1.5), 0.1); add(...p, 0.3, WHITE, 1.8); }
          const T = [rw.a[0] + u[0] * s0, rw.a[1] + u[1] * s0], yT = lvl(T[0], T[1]);
          for (let e = 30; e <= 900; e += 30) {
            const c0 = [T[0] + away[0] * e, T[1] + away[1] * e], gy = Math.max(ground(c0[0], c0[1]), yT - 2), hh = Math.max(yT + 0.6 + e * 0.0, gy + 0.6);
            for (let k = -2; k <= 2; k++) add(c0[0] + side[0] * k * 1.0, hh, c0[1] + side[1] * k * 1.0, 0.5, WHITE, 3.2, 4, away[0], away[1], 0.5);
            if (e === 300) for (let k = -15; k <= 15; k += 1.5) if (Math.abs(k) > 3) add(c0[0] + side[0] * k, hh, c0[1] + side[1] * k, 0.5, WHITE, 3, 4, away[0], away[1], 0.5);
            if (e >= 330) add(c0[0], hh + 0.6, c0[1], 0.9, WHITE, 9, 5, (900 - e) / 30, (900 - 330) / 30 + 1, 0);
          }
          // PAPI: four boxes 15 m to the left of the runway edge, 330 m in; angles 2.5, 2.83, 3.17, 3.5 (inner high)
          for (let k = 0; k < 4; k++) { const p = at(s0 + inS * 330, -inS * (hw + 15 + k * 9), 0.8); add(...p, 0.7, WHITE, 4, 3, [3.5, 3.17, 2.83, 2.5][k], -u[0] * inS, -u[1] * inS); }
        }
        // the 1930s aerodrome: a floodlight at the downwind end (the landing direction's start)
        if (!era54) { const p = at(-40, -hw - 20, 4); add(...p, 2.5, AMBER, 8, 4, u[0], u[1], 0.4); }
      }
      // taxiways: blue edges (from 1954), green centrelines (from 1972)
      if (era54) for (const t of air.taxiways) {
        if (t.field !== f.id || t.from > y || t.to <= y) continue;
        for (let i = 0; i + 1 < t.pts.length; i++) { const p = t.pts[i], q = t.pts[i + 1], L = Math.hypot(q[0] - p[0], q[1] - p[1]), uu = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], nn = [-uu[1], uu[0]];
          for (let s = 0; s <= L; s += t.lane ? 30 : 45) { const x = p[0] + uu[0] * s, z = p[1] + uu[1] * s; if (!t.lane) for (const sd of [-1, 1]) add(x + nn[0] * sd * (t.width / 2 + 1), lvl(x, z) + 0.3, z + nn[1] * sd * (t.width / 2 + 1), 0.35, BLUE, 1.6); if (jet && (s % 30 === 0 || t.lane)) add(x, lvl(x, z) + 0.1, z, 0.25, GREEN, 1.2); } }
      }
      // floodlight masts along the aprons' landside edges
      for (const ap of air.aprons) { if (ap.field !== f.id || ap.from > y || ap.to <= y) continue; const p = ap.poly, e0 = p[2], e1 = p[3], L = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]); for (let s = 20; s < L; s += 90) { const x = e0[0] + (e1[0] - e0[0]) * s / L, z = e0[1] + (e1[1] - e0[1]) * s / L; add(x, lvl(x, z) + 25, z, 1.6, y < 1990 ? SODIUM : [1, 0.9, 0.78], 5); } }
      // the beacon (rotating, a turn every 4 s) and the boundary lights of the aerodrome
      const bc = f.beacon ?? (y < 1954 && f.terminal !== undefined ? null : null);
      if (f.beacon && y >= Math.max(f.from, 1931)) add(f.beacon[0], lvl(f.beacon[0], f.beacon[1]) + (y >= 1954 ? 34 : 26), f.beacon[1], 2.2, WHITE, 26, 2, 4, 0, 0);
      void bc;
      if (y >= 1931 && y < 1954 && f.boundary) for (let i = 0; i < f.boundary.length; i++) { const p = f.boundary[i], q = f.boundary[(i + 1) % f.boundary.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); for (let s = 0; s < L; s += 80) { const x = p[0] + (q[0] - p[0]) * s / L, z = p[1] + (q[1] - p[1]) * s / L; add(x, ground(x, z) + 1, z, 0.6, AMBER, 2.4); } }
    }
    nStatic = n;
    for (const at of [A, B, Cc]) { at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, n) * 4); at.needsUpdate = true; }
  }
  // the towers' obstruction lights (from the plan's tower buildings)
  const towers = [];
  return {
    mesh,
    setYear(y) { const k = Math.floor(y); if (k === key) return; key = k; build(k); },
    addTower(x, y, z, from, to) { towers.push({ x, y, z, from, to }); },
    // the aircraft: each frame (only when something has moved) after the static set
    aircraft(poses, still) {
      if (still && n > nStatic) { mesh.count = n; return; }
      n = nStatic;
      for (const tw of towers) if (tw.from <= key && tw.to > key) add(tw.x, tw.y, tw.z, 0.9, RED, 6, 1, 1.5, 0, 0.5);
      for (const p of poses) {
        const T = TYPES[p.type], fr = p.frame; if (!fr || p.lod > 1 || p.dist > 12000) continue;
        if (T.years[0] < 1928 && !p.cruise) continue;
        const h = p.heading, f = dirOf(h), rgt = [-f[1], f[0]], cp = Math.cos(p.pitch), sp = Math.sin(p.pitch), cr = Math.cos(p.roll), sr = Math.sin(p.roll);
        // model (x fwd, y up, z starboard) to world, with pitch and roll
        const W = (mx, my, mz) => { const y1 = my * cr - mz * sr, z1 = my * sr + mz * cr, x2 = mx * cp - y1 * sp, y2 = mx * sp + y1 * cp; return [p.x + f[0] * x2 + rgt[0] * z1, p.y + y2, p.z + f[1] * x2 + rgt[1] * z1]; };
        const air = !p.parked && p.phase !== 'stand' && p.phase !== 'moored';
        const flying = air && p.phase !== 'taxi' && p.phase !== 'pushback';
        add(...W(...fr.navPort), 0.35, RED, -4); add(...W(...fr.navStarboard), 0.35, GREEN, -4); add(...W(...fr.tail), 0.3, WHITE, -3);
        if (air && T.years[0] > 1945) { add(...W(...fr.beacon), 0.4, RED, -6, 1, 1.1, p.phase0 ?? 0, 0.12); add(...W(...fr.beaconBelow), 0.4, RED, -6, 1, 1.1, (p.phase0 ?? 0) + 0.5, 0.12); }
        if (flying && T.years[0] > 1960) { add(...W(...fr.navPort), 0.6, WHITE, -18, 1, 1.2, (p.phase0 ?? 0) + 0.2, 0.05); add(...W(...fr.navStarboard), 0.6, WHITE, -18, 1, 1.2, (p.phase0 ?? 0) + 0.2, 0.05); }
        // landing lights: low on approach and on the take-off and climb; a taxi light on the ground (forward)
        const landing = (p.phase === 'final' || p.phase === 'flare' || p.phase === 'rollout' || p.phase === 'roll' || p.phase === 'rotate' || p.phase === 'approach' || (p.phase === 'climb' && p.agl < 3000)) && T.years[0] > 1935;
        if (landing && fr.landing) { for (const sd of [-1, 1]) add(...W(fr.landing[0], fr.landing[1], fr.landing[2] * sd), 1.1, WHITE, -40, 4, f[0], f[1], 0.6); }
        else if (p.phase === 'taxi' && T.years[0] > 1950) add(...W(T.frame.fuselage.x0 - 2, 1.5, 0), 0.6, WHITE, -10, 4, f[0], f[1], 0.4);
      }
      mesh.count = n; mesh.visible = n > 0;
      for (const at of [A, B, Cc]) { at.clearUpdateRanges(); at.addUpdateRange(nStatic * 4, Math.max(1, n - nStatic) * 4); at.needsUpdate = true; }
      return (n - nStatic) * 48;
    },
    get count() { return n; }, get staticCount() { return nStatic; },
  };
}
