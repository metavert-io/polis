// What a junction's control looks like, near the camera only (instanced, picked again when the camera moves or the year
// or a junction changes), by era:
//   - before the 1830s nothing; to the 1920s a constable on point duty on a little stand in the busiest crossings, turning
//     to face the traffic he holds as the phases change;
//   - from the 1920s early signals (three lamps on a slender green pole) and enamel signs; from the 1960s modern signals
//     (black heads with backboards, a mast arm over main roads) and pedestrian signals at their crossings, stop signs,
//     give-way triangles, an all-way plaque under the stop sign;
//   - markings: stop lines, give-way dashes, zebra stripes with flashing beacons (from the 1950s), studded lines at
//     signal crossings; roundabouts as a ring of asphalt round a kerbed grass island with their signs.
// The lamps change on the GPU: each head carries its arm's cycle, offset and green and amber times, and the shader works
// out red, amber or green from the clock (a uniform), so nothing is sent per frame.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { armLen } from './plan.js';
import { attribute, instancedBufferAttribute, positionGeometry, vec2, vec3, float, step, mix, sin, cos, uniformArray, int, select, uniform, mod, texture, fract, max, abs, time, smoothstep, floor } from 'three/tsl';

const halfCarriage = a => Math.max(1.2, (a.width ?? 8) / 2 - ([0, 2.6, 4.2, 0][a.kind] ?? 0));
const alive = (a, y) => (a.year ?? 0) <= y && (a.until ?? 1e9) > y && a.kind >= 1 && !a.bridge;
const R = 340;

// sign faces: 0 stop, 1 give way, 2 early stop (yellow disc), 3 roundabout, 4 pedestrian crossing, 5 all-way plaque,
// 6 early give way ('SLOW'), 7 a plate's back
function faceAtlas() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d');
  const cell = (k, f) => { g.save(); g.translate((k % 4) * 128, Math.floor(k / 4) * 128); f(); g.restore(); };
  const poly = (n, r, rot, cx = 64, cy = 64) => { g.beginPath(); for (let i = 0; i < n; i++) { const a = rot + i / n * Math.PI * 2; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } g.closePath(); };
  const text = (t, size, col, y = 66) => { g.fillStyle = col; g.font = `700 ${size}px "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 64, y); };
  cell(0, () => { poly(8, 60, Math.PI / 8); g.fillStyle = '#fff'; g.fill(); poly(8, 54, Math.PI / 8); g.fillStyle = '#b3171a'; g.fill(); text('STOP', 34, '#fff'); });
  cell(1, () => { poly(3, 62, Math.PI / 2, 64, 52); g.fillStyle = '#c21b1b'; g.fill(); poly(3, 44, Math.PI / 2, 64, 52); g.fillStyle = '#fff'; g.fill(); });
  cell(2, () => { g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fillStyle = '#e8c21e'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#151515'; g.stroke(); text('STOP', 32, '#151515'); });
  cell(3, () => { g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fillStyle = '#1e5aa8'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 9; for (let k = 0; k < 3; k++) { const a0 = k * 2.09 + 0.3; g.beginPath(); g.arc(64, 64, 32, a0, a0 + 1.35); g.stroke(); const a1 = a0 + 1.35, tx = 64 + Math.cos(a1) * 32, ty = 64 + Math.sin(a1) * 32; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(tx + Math.cos(a1) * 12, ty + Math.sin(a1) * 12); g.lineTo(tx - Math.cos(a1) * 12, ty - Math.sin(a1) * 12); g.lineTo(tx - Math.sin(a1) * 13, ty + Math.cos(a1) * 13); g.closePath(); g.fill(); } });
  cell(4, () => { g.fillStyle = '#1e5aa8'; g.fillRect(6, 6, 116, 116); poly(3, 50, -Math.PI / 2, 64, 72); g.fillStyle = '#fff'; g.fill(); g.fillStyle = '#151515'; g.beginPath(); g.arc(64, 52, 6, 0, 7); g.fill(); g.fillRect(60, 58, 8, 20); g.fillRect(54, 78, 6, 16); g.fillRect(68, 78, 6, 16); g.fillRect(38, 96, 52, 5); });
  cell(5, () => { g.fillStyle = '#fff'; g.fillRect(4, 34, 120, 60); g.strokeStyle = '#151515'; g.lineWidth = 3; g.strokeRect(6, 36, 116, 56); text('ALL WAY', 26, '#b3171a', 64); });
  cell(6, () => { poly(3, 62, Math.PI / 2, 64, 52); g.fillStyle = '#c21b1b'; g.fill(); poly(3, 46, Math.PI / 2, 64, 52); g.fillStyle = '#f3efe2'; g.fill(); text('SLOW', 18, '#151515', 44); });
  cell(7, () => { g.fillStyle = '#7d7f80'; g.fillRect(0, 0, 128, 128); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const box = (sx, sy, sz, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y + sy / 2, z);
const cyl = (r0, r1, h, x = 0, y = 0, z = 0, n = 8) => new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z);
function model(parts, keepUv = false) {
  const gs = parts.map(([g, k]) => { const h = g.index ? g.toNonIndexed() : g.clone(); if (!keepUv || !h.attributes.uv) { h.deleteAttribute('uv'); h.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(h.attributes.position.count * 2), 2)); } if (!h.attributes.normal) h.computeVertexNormals(); h.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(h.attributes.position.count).fill(k), 1)); return h; });
  return mergeGeometries(gs);
}

export function createSigns({ net, look, ground, junctions, getClock, micro }) {
  const U = look.U, group = new THREE.Group(); group.name = 'city-junctions';
  const tclock = uniform(0), atlas = faceAtlas();
  const kinds = {};
  // one instanced layer: A = (x, y, z, yaw), B and C free per kind
  function layer(name, geo, cap, make) {
    const A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), C = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const ia = instancedBufferAttribute(A), ib = instancedBufferAttribute(B), ic = instancedBufferAttribute(C);
    const m = make({ ia, ib, ic, part: attribute('part', 'float'), g: positionGeometry });
    const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.name = 'city-junction-' + name; mesh.receiveShadow = true;
    group.add(mesh); kinds[name] = { mesh, A, B, C, cap, n: 0 };
  }
  const place = (ia, local) => { const c = cos(ia.w), s = sin(ia.w); return ia.xyz.add(vec3(local.x.mul(c).add(local.z.mul(s)), local.y, local.z.mul(c).sub(local.x.mul(s)))); };
  // the state of an arm at the clock: 0 red, 1 amber, 2 green (C = cycle, offset, green start, amber start; B.x amber)
  const lampState = (ib, ic) => {
    const tc = mod(tclock.add(ic.y), max(ic.x, 1)), g0 = ic.z, a0 = ic.w, r0 = a0.add(ib.x);
    const green = step(g0, tc).mul(step(tc, a0.sub(0.001))), amber = step(a0, tc).mul(step(tc, r0.sub(0.001)));
    const st = green.mul(2).add(amber);
    return select(ib.z.greaterThan(1.5), float(0), select(ib.z.greaterThan(0.5), float(2), st));   // forced: 1 green, 2 red
  };

  // ---------------------------------------------------------------- signs: pole and a face from the atlas
  {
    const plate = new THREE.PlaneGeometry(0.78, 0.78).translate(0, 2.15, 0.06), back = new THREE.PlaneGeometry(0.78, 0.78).rotateY(Math.PI).translate(0, 2.15, 0.045);
    const geo = model([[cyl(0.035, 0.035, 2.2), 0], [plate, 1], [back, 2]], true);
    layer('sign', geo, 600, ({ ia, ib, part, g }) => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.2, alphaTest: 0.5, side: THREE.DoubleSide });
      // B = (face cell, scale, plate height, 0)
      const uv = attribute('uv', 'vec2'), cell = ib.x, cu = uv.x.add(cell.mod(4)).div(4), cv = float(1).sub(float(1).sub(uv.y).add(floor(cell.div(4))).div(4));
      const face = texture(atlas, vec2(cu, cv));
      const lifted = vec3(g.x.mul(ib.y), select(part.greaterThan(0.5), g.y.sub(2.15).mul(ib.y).add(ib.z), g.y.mul(ib.z.div(2.15))), g.z);
      m.positionNode = place(ia, lifted);
      m.colorNode = select(part.lessThan(0.5), vec3(0.55, 0.56, 0.56), select(part.lessThan(1.5), face.rgb, vec3(0.45, 0.46, 0.47)));
      m.opacityNode = select(part.lessThan(0.5), float(1), face.a);
      return m;
    });
  }
  // ---------------------------------------------------------------- signal heads: a pole and a head of three lamps
  {
    const parts = [[cyl(0.07, 0.06, 3.3), 0], [box(0.34, 0.98, 0.26, 0, 2.55, 0), 4], [box(0.62, 1.2, 0.03, 0, 2.44, -0.14), 5]];
    [[3.25, 1], [2.94, 2], [2.63, 3]].forEach(([y, k]) => { parts.push([new THREE.CylinderGeometry(0.11, 0.11, 0.04, 14).rotateX(Math.PI / 2).translate(0, y, 0.14), k]); parts.push([new THREE.CylinderGeometry(0.13, 0.13, 0.16, 14, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, y + 0.02, 0.2), 4]); });
    // a mast arm (modern main roads) as part 6: drawn only when B.w is 1
    parts.push([box(0.08, 0.08, 1, 0, 5.4, 0).scale(1, 1, 1), 6]);
    const geo = model(parts);
    layer('head', geo, 500, ({ ia, ib, ic, part, g }) => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0.0 });
      // B = (amber s, era: 0 early 1 modern, forced, mast length m); C = (cycle, offset, green start, amber start)
      const st = lampState(ib, ic), early = ib.y.lessThan(0.5), mast = ib.w;
      // with a mast the head hangs over the road at mast length: everything above 2.1 m moves out along the arm (local -x)
      const hang = select(mast.greaterThan(0.5).and(part.greaterThan(0.5)).and(part.lessThan(5.5)), float(1), float(0));
      let p = vec3(g.x.sub(mast.mul(hang)), g.y.add(hang.mul(2.4)), g.z);
      p = select(part.equal(6), vec3(g.z.sub(0.5).mul(mast).add(0.04), g.y, g.x), p);
      m.positionNode = place(ia, p.mul(select(part.equal(6).and(mast.lessThan(0.5)), float(0), float(1))));
      const lamp = part.greaterThan(0.5).and(part.lessThan(3.5)), which = part.sub(1);   // 0 red, 1 amber, 2 green
      const on = select(which.equal(0), step(st, 0.5), select(which.equal(1), step(0.5, st).mul(step(st, 1.5)), step(1.5, st)));
      const lampCol = select(which.equal(0), vec3(1, 0.08, 0.04), select(which.equal(1), vec3(1, 0.55, 0.02), vec3(0.1, 1, 0.45)));
      const housing = select(early, vec3(0.08, 0.2, 0.12), vec3(0.03, 0.03, 0.035)), pole = select(early, vec3(0.1, 0.24, 0.14), vec3(0.42, 0.43, 0.44));
      m.colorNode = select(lamp, lampCol.mul(on.mul(0.6).add(0.08)), select(part.lessThan(0.5).or(part.equal(6)), pole, select(part.equal(5), select(early, vec3(0.08, 0.2, 0.12), vec3(0.02)), housing)));
      m.emissiveNode = select(lamp, lampCol.mul(on).mul(U.night.mul(5).add(2.2)), vec3(0));
      return m;
    });
  }
  // ---------------------------------------------------------------- pedestrian signals: a red figure over a green one
  {
    const parts = [[cyl(0.06, 0.05, 2.4), 0], [box(0.3, 0.62, 0.2, 0, 2.2, 0), 4], [box(0.2, 0.22, 0.02, 0, 2.55, 0.11), 1], [box(0.2, 0.22, 0.02, 0, 2.27, 0.11), 3]];
    layer('ped', model(parts), 800, ({ ia, ib, ic, part, g }) => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0.0 });
      // walk when the arm crossed is red (and long enough to cross): B = (amber, 0, forced, 0); C as for heads
      const st = lampState(ib, ic), walk = step(st, 0.5), lamp = part.equal(1).or(part.equal(3));
      const on = select(part.equal(1), float(1).sub(walk), walk), col = select(part.equal(1), vec3(1, 0.1, 0.05), vec3(0.15, 1, 0.5));
      // the figure drawn into the lamp: a little body
      const fx = abs(g.x).div(0.1), fy = g.y.sub(select(part.equal(1), float(2.55), float(2.27))).div(0.11);
      const figure = step(fx, 0.35).mul(step(fy.abs(), 0.8)).max(step(fx.mul(fx).add(fy.sub(0.65).mul(fy.sub(0.65))), 0.08));
      m.positionNode = place(ia, g);
      m.colorNode = select(lamp, col.mul(on.mul(figure).mul(0.6).add(0.05)), select(part.lessThan(0.5), vec3(0.42, 0.43, 0.44), vec3(0.03)));
      m.emissiveNode = select(lamp, col.mul(on.mul(figure)).mul(U.night.mul(4).add(1.6)), vec3(0));
      return m;
    });
  }
  // ---------------------------------------------------------------- a constable on point duty: on a round stand, in a long
  // coat and a tall helmet, arm raised; he turns a quarter at each change of phase
  {
    const parts = [[cyl(0.75, 0.75, 0.25, 0, 0, 0, 16), 7], [cyl(0.2, 0.26, 0.9, 0, 0.25, 0, 10), 1], [cyl(0.2, 0.17, 0.62, 0, 1.15, 0, 10), 1], [new THREE.SphereGeometry(0.11, 10, 8).translate(0, 1.88, 0), 2], [new THREE.SphereGeometry(0.13, 10, 8).scale(1, 1.6, 1).translate(0, 2.02, 0), 1],
      [box(0.62, 0.09, 0.09, 0.36, 1.62, 0), 1], [box(0.09, 0.09, 0.09, 0.69, 1.62, 0), 3], [box(0.09, 0.55, 0.09, -0.24, 1.15, 0), 1], [cyl(0.03, 0.03, 0.04, 0, 2.06, 0.12, 6).rotateX(1.2).translate(0, 0.0, 0), 4]];
    layer('constable', model(parts), 40, ({ ia, ic, part, g }) => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7 });
      const tc = mod(tclock.add(ic.y), max(ic.x, 1)), turn = smoothstep(ic.w.sub(1.5), ic.w.add(1.0), tc).mul(1.5708).add(ia.w);
      const c = cos(turn), s = sin(turn), stand = part.equal(7);
      const p = select(stand, g, vec3(g.x.mul(c).add(g.z.mul(s)), g.y, g.z.mul(c).sub(g.x.mul(s))));
      m.positionNode = ia.xyz.add(p);
      m.colorNode = select(stand, vec3(0.62, 0.6, 0.55), select(part.equal(2), vec3(0.75, 0.55, 0.42), select(part.equal(3), vec3(0.92), select(part.equal(4), vec3(0.75, 0.65, 0.3), vec3(0.04, 0.05, 0.1)))));
      return m;
    });
  }
  // ---------------------------------------------------------------- beacons by the zebras: a striped pole, a flashing globe
  layer('beacon', model([[cyl(0.06, 0.06, 2.6, 0, 0, 0, 8), 0], [new THREE.SphereGeometry(0.2, 12, 9).translate(0, 2.75, 0), 1]]), 300, ({ ia, part, g }) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.4 });
    const flash = step(0, sin(time.mul(Math.PI * 1.6)));
    m.positionNode = place(ia, g);
    m.colorNode = select(part.equal(1), vec3(0.95, 0.5, 0.08), mix(vec3(0.02), vec3(0.9), step(0.5, fract(g.y.div(0.35)))));
    m.emissiveNode = select(part.equal(1), vec3(1.0, 0.45, 0.05).mul(flash.mul(2.5).add(0.15)), vec3(0));
    return m;
  });
  // ---------------------------------------------------------------- markings: white quads on the road (B = length, width, dash)
  layer('mark', model([[new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), 0]]), 3000, ({ ia, ib, g }) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    m.positionNode = place(ia, vec3(g.x.mul(ib.x), g.y, g.z.mul(ib.y)));
    const along = g.x.add(0.5).mul(ib.x), dash = select(ib.z.greaterThan(0), step(fract(along.div(max(ib.z, 0.01))), 0.5), float(1));
    m.colorNode = vec3(0.86, 0.86, 0.82).mul(ib.w.mul(-0.1).add(1)); m.opacityNode = dash; m.alphaTest = 0.5;
    return m;
  });
  // ---------------------------------------------------------------- roundabouts: an asphalt ring, a kerbed grass island
  layer('ring', model([[new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), 0]]), 40, ({ ia, ib, g }) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    m.positionNode = ia.xyz.add(vec3(g.x.mul(ib.x), 0, g.z.mul(ib.x)));
    m.colorNode = vec3(0.13, 0.13, 0.135);
    return m;
  });
  layer('island', model([[new THREE.CylinderGeometry(1, 1, 1, 40, 1, false), 0], [new THREE.CylinderGeometry(0.97, 0.97, 1, 40).translate(0, 0.02, 0), 1]]), 40, ({ ia, ib, part, g }) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    m.positionNode = ia.xyz.add(vec3(g.x.mul(ib.x), g.y.add(0.5).mul(0.2), g.z.mul(ib.x)));
    m.colorNode = select(part.greaterThan(0.5), vec3(0.18, 0.28, 0.09), vec3(0.55, 0.54, 0.5));
    return m;
  });

  // ---------------------------------------------------------------- picking what is near
  const last = new THREE.Vector3(1e9, 0, 0); let lastYear = -1, lastVersion = null, nearList = [];
  const put = (k, x, y, z, yaw, b = [0, 0, 0, 0], c = [0, 0, 0, 0]) => { const K = kinds[k]; if (K.n >= K.cap) return -1; const i = K.n++; K.A.array.set([x, y, z, yaw], i * 4); K.B.array.set(b, i * 4); K.C.array.set(c, i * 4); return i; };
  // C for an arm under a plan: (cycle, offset, green start, amber start); B.x the amber
  function armTiming(j, e) {
    let acc = 0; for (const p of j.phases ?? []) { if (p.edges.includes(e)) return [[p.amber, 0], [j.cycle, j.offset ?? 0, acc, acc + p.green]]; acc += p.green + p.amber + p.allRed; }
    return [[3, 0], [j.cycle ?? 60, 0, 0, 0]];
  }
  function pick(camera, yr) {
    for (const K of Object.values(kinds)) K.n = 0;
    const cx = camera.position.x, cz = camera.position.z;
    nearList = [];
    for (const j of junctions(yr)) {
      if (Math.abs(j.x - cx) > R || Math.abs(j.z - cz) > R || j.control === 'none') continue;
      const d = Math.hypot(j.x - cx, j.z - cz); if (d > R) continue;
      nearList.push(j);
      const n = j.node, gy = ground(j.x, j.z);
      const use = e => alive(net.attr[e], yr), arms = net.adj[n].filter(use).map(e => { const m = net.other(e, n), L = net.length(e) || 1, u = [(net.x[m] - net.x[n]) / L, (net.z[m] - net.z[n]) / L]; return { e, u, a: net.attr[e], L: armLen(net, n, e, use, 40) }; });
      const modern = j.era === 'modern', early = j.era === 'early';
      const r = j.control === 'roundabout' ? Math.max(7, j.radius - 3) + 3.5 : j.radius;
      if (j.control === 'roundabout') {
        const island = Math.max(7, j.radius - 3) - 3.5;
        put('ring', j.x, gy + 0.16, j.z, 0, [island + 7.2, 0, 0, 0]);
        put('island', j.x, gy + 0.12, j.z, 0, [island, 0, 0, 0]);
      }
      if (j.control === 'signal' && j.era === 'hand') { const [b, c] = armTiming(j, j.phases?.[0]?.edges[0]); const a0 = arms.find(q => q.e === j.phases?.[0]?.edges[0]) ?? arms[0]; put('constable', j.x, gy + 0.1, j.z, Math.atan2(a0.u[0], a0.u[1]), [0, 0, 0, 0], [c[0], c[1], 0, c[3] + b[0]]); continue; }
      for (const arm of arms) {
        if (arm.L < r + 8) continue;   // (a stub of a street: its signs would crowd the next junction's)
        const { u, a } = arm, hc = halfCarriage(a), rgt = [u[1], -u[0]];   // the right of a car coming in (toward the node)
        const yaw = Math.atan2(u[0], u[1]);   // local +z (a face) toward the traffic coming in
        const at = (s, off) => [j.x + u[0] * s + rgt[0] * off, j.z + u[1] * s + rgt[1] * off];
        const isMajor = j.major?.includes(arm.e);
        const lineYaw = Math.atan2(-rgt[1], rgt[0]);   // local x across the approach lane
        const sl = at(r + 0.5, hc / 2), slY = ground(sl[0], sl[1]) + 0.14;
        const kerb = at(r + 1.2, hc + 0.55), ky = ground(kerb[0], kerb[1]) + 0.15;
        if (j.control === 'stop' && !isMajor || j.control === 'allstop') {
          put('sign', kerb[0], ky, kerb[1], yaw, [early ? 2 : 0, 1, 2.15, 0]);
          if (j.control === 'allstop') put('sign', kerb[0], ky, kerb[1], yaw, [5, 0.7, 1.55, 0]);
          put('mark', sl[0], slY, sl[1], lineYaw, [hc, 0.4, 0, 0]);
        } else if (j.control === 'giveway' && !isMajor) {
          put('sign', kerb[0], ky, kerb[1], yaw, [early ? 6 : 1, 1, 2.15, 0]);
          put('mark', sl[0], slY, sl[1], lineYaw, [hc, 0.25, 0.9, 0]);
          if (modern) put('mark', sl[0], slY, sl[1], lineYaw + 0.0001, [hc, 0.25, 0.9, 0]);
        } else if (j.control === 'roundabout') {
          put('sign', kerb[0], ky, kerb[1], yaw, [3, 1, 2.15, 0]);
          put('sign', kerb[0], ky, kerb[1], yaw, [1, 0.8, 1.45, 0]);
          put('mark', sl[0], slY, sl[1], lineYaw, [hc, 0.25, 0.9, 0]);
        } else if (j.control === 'signal') {
          const [b, c] = armTiming(j, arm.e), mast = modern && a.kind >= 2 ? Math.min(5, hc * 0.9) : 0;
          put('head', kerb[0], ky, kerb[1], yaw, [b[0], modern ? 1 : 0, 0, mast], c);
          if (modern && a.kind >= 2) { const far = at(r + 1.2, -hc - 0.55); put('head', far[0], ground(far[0], far[1]) + 0.15, far[1], yaw, [b[0], 1, 0, 0], c); }
          put('mark', sl[0], slY, sl[1], lineYaw, [hc, 0.35, 0, 0]);
        }
        // crossings on this arm
        for (const x of j.crossings ?? []) {
          if (x.edge !== arm.e) continue;
          const mid = at(x.s, 0), my = ground(mid[0], mid[1]) + 0.14;
          if (x.kind === 'zebra') {
            for (let o = -hc + 0.45; o <= hc - 0.4; o += 1.0) { const p = at(x.s, o); put('mark', p[0], ground(p[0], p[1]) + 0.14, p[1], yaw + Math.PI / 2, [2.8, 0.5, 0, 0]); }
            for (const sd of [1, -1]) { const p = at(x.s, sd * (hc + 0.5)); put('beacon', p[0], ground(p[0], p[1]) + 0.15, p[1], 0); }
          } else {
            for (const dd of [-1.6, 1.6]) { const p = at(x.s + dd, 0); put('mark', p[0], my, p[1], lineYaw, [hc * 2, 0.18, 0.5, 0]); }
            const [b, c] = armTiming(j, arm.e);
            for (const sd of [1, -1]) { const p = at(x.s, sd * (hc + 0.6)); put('ped', p[0], ground(p[0], p[1]) + 0.15, p[1], Math.atan2(-rgt[0] * sd, -rgt[1] * sd), [b[0], 0, 0, 0], c); }
          }
        }
      }
    }
    for (const K of Object.values(kinds)) { K.mesh.count = K.n; K.mesh.visible = K.n > 0; for (const a of [K.A, K.B, K.C]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, K.n) * 4); a.needsUpdate = true; } }
  }
  return {
    group,
    get near() { return nearList; },
    onTraffic() { last.set(1e9, 0, 0); },
    update(camera, micro2) {
      tclock.value = getClock();
      const yr = Math.round(U.year.value), above = camera.position.y - ground(camera.position.x, camera.position.z);
      group.visible = above < 600;
      if (!group.visible) return;
      const v = junctions(yr);
      if (camera.position.distanceTo(last) > 15 || yr !== lastYear || v !== lastVersion) { last.copy(camera.position); lastYear = yr; lastVersion = v; pick(camera, yr); }
      void micro2;
    },
    stats() { return Object.fromEntries(Object.entries(kinds).map(([k, K]) => [k, K.n])); },
  };
}
