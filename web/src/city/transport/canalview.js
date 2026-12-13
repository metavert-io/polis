// The canal on the page: its water as level pounds (a flat ribbon at each pound's level), the lock chambers with their
// own water rising and falling, mitre gates that swing open and shut and balance beams, stone chamber walls, the
// towpath (gravel, then paved with benches and lamps when the canalside is done up), bridges where streets cross, and
// the boats: working narrowboats and barges from the 1790s (horse-drawn on the towpath until about 1900, motor after),
// few in the decline, leisure boats from the 1970s and boats moored along the done-up stretch. Each lock works its boats
// through in turn with Daedala's createLock (Torricelli filling, gates shut before the paddles draw). canals(year) for
// the other modules.
import * as THREE from 'three/webgpu';
import { attribute, vec3, float, step, mix, select, positionLocal, positionWorld, mx_noise_float, time, instancedBufferAttribute, positionGeometry, sin, cos } from 'three/tsl';
import { createLock } from 'daedala/city';

export function createCanal(plan, { look, ground, lite, api, bodies }) {
  const U = look.U, group = new THREE.Group(); group.name = 'city-canal';
  const canals = (lite.transport?.canals ?? []);
  const C = canals[0];
  if (!C) return { group, update() {}, draw() {}, canals: () => [] };
  const pts = C.path, s = C.s, total = s[s.length - 1];
  const at = (d) => { d = Math.max(0, Math.min(total, d)); let lo = 0, hi = s.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= d) lo = m; else hi = m; } const t = (d - s[lo]) / ((s[hi] - s[lo]) || 1); return { x: pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, z: pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t, i: lo, yaw: Math.atan2(pts[hi][1] - pts[lo][1], pts[hi][0] - pts[lo][0]) }; };
  const levelAt = d => { for (const p of C.pounds) if (d >= p.s0 && d <= p.s1) return p.level; return C.level[C.level.length - 1]; };
  const bankAt = d => { let m = levelAt(d); for (const l of C.locks) if (Math.abs(l.s - d) < 42) m = Math.max(m, l.upper); return m; };
  const life = [C.from, 1e9];

  // ---------------------------------------------------------------- static: water of the pounds, walls, towpath, bridges
  {
    const P = [], PART = [], LIFE = [];
    const push = (p, part, lf = life) => { P.push(p[0], p[1], p[2]); PART.push(part); LIFE.push(lf[0], lf[1]); };
    const quad = (a, b, c, d, part, lf) => { for (const q of [a, b, c, a, c, d]) push(q, part, lf); };
    const box = (x, y, z, sx, sy, sz, yaw, part, lf = life) => { const g = new THREE.BoxGeometry(sx, sy, sz).rotateY(-yaw).translate(x, y + sy / 2, z).toNonIndexed(), a = g.attributes.position.array; for (let i = 0; i < a.length; i += 3) push([a[i], a[i + 1], a[i + 2]], part, lf); };
    const lockAt = d => C.locks.find(l => Math.abs(l.s - d) < l.length / 2 + 1);
    // water: the pounds, gaps at the lock chambers (their water is drawn moving), a basin at the top
    for (let d = 0; d + 2 <= total; d += 2) {
      if (lockAt(d + 1)) continue;
      const a = at(d), b = at(d + 2), la = levelAt(d), w = C.water;
      const na = [-Math.sin(a.yaw), Math.cos(a.yaw)], nb = [-Math.sin(b.yaw), Math.cos(b.yaw)];
      quad([a.x + na[0] * w, la, a.z + na[1] * w], [b.x + nb[0] * w, la, b.z + nb[1] * w], [b.x - nb[0] * w, la, b.z - nb[1] * w], [a.x - na[0] * w, la, a.z - na[1] * w], 0);
    }
    { const e = at(total), lv = levelAt(total); box(e.x + Math.cos(e.yaw) * 20, lv - 0.02, e.z + Math.sin(e.yaw) * 20, 46, 0.02, 30, e.yaw, 0); }
    // stone edges along the water (coping), the towpath on its right bank
    for (let d = 0; d + 4 <= total; d += 4) {
      const a = at(d), b = at(d + 4), la = levelAt(d);
      for (const side of [1, -1]) { const o = side * (C.water + 0.25), na = [-Math.sin(a.yaw), Math.cos(a.yaw)], nb = [-Math.sin(b.yaw), Math.cos(b.yaw)]; quad([a.x + na[0] * o, la - 1.2, a.z + na[1] * o], [b.x + nb[0] * o, la - 1.2, b.z + nb[1] * o], [b.x + nb[0] * o, la + 0.4, b.z + nb[1] * o], [a.x + na[0] * o, la + 0.4, a.z + na[1] * o], 2); }
      const ba = bankAt(d) + 0.84, bb = bankAt(d + 4) + 0.84;
      const tw = (o0, o1, part, lf) => { const na = [-Math.sin(a.yaw), Math.cos(a.yaw)], nb = [-Math.sin(b.yaw), Math.cos(b.yaw)]; quad([a.x - na[0] * o0, ba, a.z - na[1] * o0], [b.x - nb[0] * o0, bb, b.z - nb[1] * o0], [b.x - nb[0] * o1, bb, b.z - nb[1] * o1], [a.x - na[0] * o1, ba, a.z - na[1] * o1], part, lf); };
      tw(C.water + 0.4, C.water + 3.4, 3, [C.from, C.regeneration]); tw(C.water + 0.4, C.water + 3.4, 4, [C.regeneration, 1e9]);
      // the done-up canalside: lamps and benches along the towpath
      if (Math.round(d / 4) % 8 === 0) { const n = [-Math.sin(a.yaw), Math.cos(a.yaw)], x = a.x - n[0] * (C.water + 3.6), z = a.z - n[1] * (C.water + 3.6); box(x, la + 0.84, z, 0.12, 4.2, 0.12, a.yaw, 5, [C.regeneration, 1e9]); box(x - n[0] * 0.3, la + 4.9, z - n[1] * 0.3, 0.5, 0.12, 0.3, a.yaw, 7, [C.regeneration, 1e9]); }
      if (Math.round(d / 4) % 8 === 4) { const n = [-Math.sin(a.yaw), Math.cos(a.yaw)], x = a.x - n[0] * (C.water + 3.0), z = a.z - n[1] * (C.water + 3.0); box(x, la + 0.84, z, 1.8, 0.45, 0.45, a.yaw, 6, [C.regeneration, 1e9]); }
    }
    // lock chambers: walls, coping, the gate recesses and the paddle gear
    for (const l of C.locks) {
      const c = at(l.s), n = [-Math.sin(c.yaw), Math.cos(c.yaw)], u = [Math.cos(c.yaw), Math.sin(c.yaw)];
      for (const side of [1, -1]) { const o = side * (l.width / 2 + 0.5); box(c.x + n[0] * o, l.lower - 2.0, c.z + n[1] * o, l.length + 4, l.upper - l.lower + 2.85, 1.0, c.yaw, 2); }
      // the step between the pounds: a cill wall across under the upper gates
      box(c.x + u[0] * (l.length / 2 - 0.4), l.lower - 2, c.z + u[1] * (l.length / 2 - 0.4), 0.8, l.upper - l.lower + 1.2, l.width + 1, c.yaw, 2);
      for (const e of [-1, 1]) for (const side of [1, -1]) { const x = c.x + u[0] * e * (l.length / 2 + 1) + n[0] * side * (l.width / 2 + 1.6), z = c.z + u[1] * e * (l.length / 2 + 1) + n[1] * side * (l.width / 2 + 1.6); box(x, (e > 0 ? l.upper : l.lower) + 0.82, z, 0.35, 0.9, 0.35, c.yaw, 8); }
    }
    // bridges: a stone face either side of the street over the water, with a parapet
    for (const br of C.bridges) {
      const yaw = br.yaw, n = [-Math.sin(yaw), Math.cos(yaw)], g = ground(br.x, br.z);
      for (const side of [1, -1]) { const o = side * (br.half + 0.3); box(br.x + n[0] * o, br.level - 1.8, br.z + n[1] * o, C.water * 2 + 3, g - br.level + 1.8 + 0.9, 0.6, yaw, 2, [br.year, 1e9]); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('part', new THREE.Float32BufferAttribute(PART, 1)); geo.setAttribute('life', new THREE.Float32BufferAttribute(LIFE, 2)); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, side: THREE.DoubleSide });
    const lf = attribute('life', 'vec2'), part = attribute('part', 'float'), on = step(lf.x, U.year).mul(step(U.year, lf.y.sub(0.001)));
    m.positionNode = positionLocal.mul(on);
    const ripple = mx_noise_float(positionWorld.xz.mul(0.6).add(time.mul(0.15))).mul(0.04);
    const water = mix(vec3(0.035, 0.055, 0.04), vec3(0.05, 0.075, 0.055), ripple.add(0.5)).mul(select(U.year.greaterThan(C.regeneration), float(1.25), float(1)));
    m.colorNode = select(part.equal(0), water, select(part.equal(2), vec3(0.3, 0.27, 0.23).mul(mx_noise_float(positionWorld.mul(1.7)).mul(0.15).add(0.92)), select(part.equal(3), vec3(0.36, 0.32, 0.26), select(part.equal(4), vec3(0.5, 0.48, 0.45), select(part.equal(5), vec3(0.12, 0.13, 0.13), select(part.equal(6), vec3(0.32, 0.22, 0.14), select(part.equal(7), vec3(0.9, 0.85, 0.7), vec3(0.1, 0.1, 0.1))))))));
    m.roughnessNode = select(part.equal(0), float(0.3), float(0.85));
    m.metalnessNode = select(part.equal(0), float(0.05), float(0));
    m.emissiveNode = select(part.equal(7), vec3(1, 0.85, 0.6).mul(U.night).mul(4), vec3(0));
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'city-canal-statics'; mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---------------------------------------------------------------- locks: their water and gates, moving
  const locks = C.locks.map(l => ({ l, lock: createLock({ upper: l.upper, lower: l.lower, length: l.length - 2, width: l.width, sluice: 0.8, gate: 14, move: 28 }), c: at(l.s) }));
  const lockGeo = (() => { const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); return g; })();
  const LA = new THREE.InstancedBufferAttribute(new Float32Array(locks.length * 4 + 4), 4), LB = new THREE.InstancedBufferAttribute(new Float32Array(locks.length * 4 + 4), 4);
  const lockWater = (() => {
    const ia = instancedBufferAttribute(LA), ib = instancedBufferAttribute(LB), g = positionGeometry, c = cos(ia.w), sn = sin(ia.w);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0.05 });
    const lx = g.x.mul(ib.x), lz = g.z.mul(ib.y);
    m.positionNode = ia.xyz.add(vec3(lx.mul(c).sub(lz.mul(sn)), 0, lx.mul(sn).add(lz.mul(c)))).mul(step(C.from, U.year));
    m.colorNode = vec3(0.035, 0.055, 0.04).add(mx_noise_float(positionWorld.xz.mul(0.9).add(time.mul(ib.z.mul(2).add(0.1)))).mul(ib.z.mul(0.08).add(0.02)));
    const mesh = new THREE.Mesh(lockGeo, m); mesh.count = locks.length; mesh.frustumCulled = false; mesh.name = 'city-canal-lockwater'; group.add(mesh); return mesh;
  })();
  // gates: two leaves at each end of each chamber, with balance beams
  const gateGeo = (() => { const leaf = new THREE.BoxGeometry(1, 1, 0.3).translate(0.5, 0.5, 0), beam = new THREE.BoxGeometry(5, 0.3, 0.3).translate(-2.5, 0, 0); const a = leaf.toNonIndexed(), b = beam.toNonIndexed(); a.setAttribute('gpart', new THREE.Float32BufferAttribute(new Float32Array(a.attributes.position.count).fill(0), 1)); b.setAttribute('gpart', new THREE.Float32BufferAttribute(new Float32Array(b.attributes.position.count).fill(1), 1)); a.deleteAttribute('uv'); b.deleteAttribute('uv'); const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'gpart']) g.setAttribute(k, new THREE.Float32BufferAttribute([...a.attributes[k].array, ...b.attributes[k].array], a.attributes[k].itemSize)); return g; })();
  const GA = new THREE.InstancedBufferAttribute(new Float32Array(locks.length * 16 + 4), 4), GB = new THREE.InstancedBufferAttribute(new Float32Array(locks.length * 16 + 4), 4);
  const gates = (() => {
    const ia = instancedBufferAttribute(GA), ib = instancedBufferAttribute(GB), g = positionGeometry, gp = attribute('gpart', 'float');
    // GA = (hinge x, y, z, yaw of the leaf), GB = (leaf length, height, beam y, 0)
    const lx = select(gp.lessThan(0.5), g.x.mul(ib.x), g.x), ly = select(gp.lessThan(0.5), g.y.mul(ib.y), g.y.add(ib.z));
    const c = cos(ia.w), sn = sin(ia.w);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
    m.positionNode = ia.xyz.add(vec3(lx.mul(c).sub(g.z.mul(sn)), ly, lx.mul(sn).add(g.z.mul(c)))).mul(step(C.from, U.year));
    m.colorNode = select(gp.lessThan(0.5), vec3(0.16, 0.12, 0.08), mix(vec3(0.9, 0.9, 0.88), vec3(0.06), step(0.5, positionGeometry.x.mul(-0.6).fract())));
    const mesh = new THREE.Mesh(gateGeo, m); mesh.count = locks.length * 4; mesh.frustumCulled = false; mesh.castShadow = true; mesh.name = 'city-canal-gates'; group.add(mesh); return mesh;
  })();
  function drawLocks() {
    locks.forEach(({ l, lock, c }, i) => {
      const st = lock.state;
      LA.array.set([c.x, st.level, c.z, c.yaw], i * 4); LB.array.set([l.length - 1, l.width - 0.1, st.paddles, 0], i * 4);
      const n = [-Math.sin(c.yaw), Math.cos(c.yaw)], u = [Math.cos(c.yaw), Math.sin(c.yaw)];
      [[-1, st.lowerGate, l.lower], [1, st.upperGate, l.upper]].forEach(([e, open, lv], k) => {
        for (const side of [1, -1]) {
          const hx = c.x + u[0] * e * (l.length / 2 - 0.6) + n[0] * side * (l.width / 2), hz = c.z + u[1] * e * (l.length / 2 - 0.6) + n[1] * side * (l.width / 2);
          // a leaf shut points into the chamber's middle at a mitre (it closes toward the upper pound); open, it lies along the wall
          const shut = Math.atan2(-n[1] * side, -n[0] * side) + side * e * -0.35, opened = Math.atan2(u[1] * -e, u[0] * -e);
          const yaw = shut + (((opened - shut + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * open;
          const j = (i * 4 + k * 2 + (side > 0 ? 0 : 1)) * 4;
          GA.array.set([hx, (e > 0 ? l.lower + 0.0 : l.lower - 1.8), hz, -yaw], j); GB.array.set([l.width / 2 / Math.cos(0.35), (e > 0 ? l.upper : l.lower) + 0.9 - (e > 0 ? l.lower : l.lower - 1.8), (e > 0 ? l.upper - l.lower : 1.8) + 1.3, 0], j);
          void lv;
        }
      });
    });
    for (const a of [LA, LB, GA, GB]) a.needsUpdate = true;
  }

  // ---------------------------------------------------------------- boats: working ones, then leisure; through the locks
  const boats = [];
  const PAINT = [[0.1, 0.25, 0.15], [0.45, 0.08, 0.08], [0.08, 0.15, 0.35], [0.12, 0.1, 0.08], [0.55, 0.35, 0.08]];
  function fleet(y) {
    boats.length = 0;
    // working boats for the freight the canal carries that year (the economy's flows between it and the port or the river:
    // a boat more for every 35 t a day, three at least while it carries anything, two when it carries nothing; one in three
    // a barge); leisure boats from the 1970s
    const tonnes = (api.freight?.(y) ?? []).filter(c => c.mode === 'canal').reduce((t, c) => t + (c.tonnesPerDay ?? 0), 0);
    const working = Math.max(tonnes > 0 ? 3 : 2, Math.min(12, Math.round(tonnes / 35) + 2));
    const n = y < C.decline ? working : y < C.leisure ? Math.min(working, 2) : 6;
    for (let k = 0; k < n; k++) boats.push({ s: total * (k + 0.5) / n, dir: k % 2 ? -1 : 1, v: 0, kind: y < C.leisure && k % 3 === 2 ? 'barge' : 'narrowboat', paint: PAINT[k % PAINT.length], wait: null, inLock: null });
    // moored boats along the done-up stretch
    if (y >= C.regeneration) for (let k = 0; k < 8; k++) boats.push({ s: total * 0.1 + k * 24, moored: true, dir: 1, v: 0, kind: 'narrowboat', paint: PAINT[(k + 2) % PAINT.length] });
  }
  let lastYear = -1;
  function stepBoat(b, dt, y) {
    if (b.moored) return;
    const horse = y < 1900, vmax = horse ? 1.1 : 1.7;
    if (b.inLock) { const L = b.inLock, st = L.lock.state; if (b.ticket.done) { b.inLock = null; b.s = L.l.s + b.dir * (L.l.length / 2 + 2); b.v = 0; } else if (st.boat === b.ticket) { const p = st.boat.pos ?? 0; b.s = L.l.s - b.dir * (L.l.length / 2 + 2) + b.dir * Math.min(1, p) * (L.l.length / 2 + 2) + b.dir * Math.max(0, p - 1) * (L.l.length / 2 + 2); } return; }
    // the next lock ahead
    const ahead = locks.filter(L => (L.l.s - b.s) * b.dir > 0).sort((p, q) => Math.abs(p.l.s - b.s) - Math.abs(q.l.s - b.s))[0];
    const stopAt = ahead ? ahead.l.s - b.dir * (ahead.l.length / 2 + 2) : b.dir > 0 ? total - 6 : 6, d = (stopAt - b.s) * b.dir;
    b.v = Math.min(vmax, Math.sqrt(Math.max(0, d) * 0.3), b.v + 0.2 * dt);
    b.s += b.dir * Math.min(Math.max(0, d), b.v * dt);
    if (d < 0.3) { if (ahead) { b.inLock = ahead; b.ticket = ahead.lock.arrive({ dir: b.dir }); } else { b.dir = -b.dir; b.v = 0; } }
  }
  const F = [0, 0, 0], R = [0, 0, 0];
  return {
    group,
    canals: y => (y >= C.from ? [{ id: C.id, name: C.name, from: C.from, to: C.to, path: C.path, level: C.level, width: C.width, towpath: C.towpath, pounds: C.pounds, locks: C.locks, ends: C.ends }] : []),
    update(dt, camera) {
      const y = Math.round(U.year.value);
      const on = y >= C.from; group.visible = on; if (!on) return;
      if (y !== lastYear) { lastYear = y; fleet(y); }
      // locks near the camera at full rate; the rest in bigger steps (they keep time, nobody watches)
      for (const L of locks) L.lock.step(dt);
      for (const b of boats) stepBoat(b, dt, y);
      if (Math.hypot(camera.position.x - pts[0][0], camera.position.z - pts[0][1]) < total + 1500) drawLocks();
    },
    draw(camera) {
      const y = Math.round(U.year.value); if (y < C.from) return;
      const cx = camera.position.x, cz = camera.position.z;
      for (const b of boats) {
        const c = at(b.s); if (Math.hypot(c.x - cx, c.z - cz) > 900) continue;
        const L = bodies.kinds[b.kind].M.L, lv = b.inLock ? b.inLock.lock.state.level : levelAt(b.s), side = b.moored ? C.water - 1.6 : (b.dir > 0 ? -1.4 : 1.4);
        const n = [-Math.sin(c.yaw), Math.cos(c.yaw)], f = at(b.s + b.dir * L / 2), r = at(b.s - b.dir * L / 2);
        bodies.put(b.kind, [f.x + n[0] * side, lv + 0.5, f.z + n[1] * side], [r.x + n[0] * side, lv + 0.5, r.z + n[1] * side], b.paint);
        // a horse on the towpath ahead, before engines
        if (y < 1900 && !b.moored && !b.inLock) { const h = at(b.s + b.dir * (L / 2 + 18)), h2 = at(b.s + b.dir * (L / 2 + 15.4)), o = -(C.water + 1.8), g = levelAt(b.s) + 0.84; bodies.put('horse', [h.x + n[0] * o, g, h.z + n[1] * o], [h2.x + n[0] * o, g, h2.z + n[1] * o]); }
      }
      void F; void R;
    },
    boats, locks,
  };
}
