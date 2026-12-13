// The harbour's own structures and machines, by year (from harbour.js): the town's timber wharf on its piles with a
// treadwheel crane (1250-1690), the stone quay after it (1680 until the city's quays), the container pier (1968) with its
// stacks, light masts and three ship-to-shore gantry cranes, the ferry's far pier, the marina's pontoons, a lighthouse;
// and the cranes that work the ships: portal cranes along the city's piers (from a generation after the piers), slewing
// from the hold of a ship lying alongside to the pier and back with a load on the hook, and the gantries running their
// trolley out over the container ship and back with a box. Lights for all of it at night.
import * as THREE from 'three/webgpu';
import { attribute, vec3, mix, float, select, positionGeometry, hash, floor } from 'three/tsl';

// boxes into one geometry with a colour per vertex
function builder() {
  const pos = [], nor = [], col = [], idx = [];
  const api = {
    // a box centred at (x, y, z), sizes (lx along yaw, ly, lz across), turned by yaw (radians from +x toward +z)
    box(x, y, z, lx, ly, lz, yaw, c) {
      const cs = Math.cos(yaw), sn = Math.sin(yaw), b = pos.length / 3;
      const P = (u, v, w) => [x + cs * u - sn * w, y + v, z + sn * u + cs * w];
      const F = [[[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]], [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]], [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]], [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]], [[0, 0, 1], [[1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, 1]]], [[0, 0, -1], [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]]]];
      let k = 0;
      for (const [n, q] of F) {
        for (const [a, bb, cc] of q) { pos.push(...P(a * lx / 2, bb * ly / 2, cc * lz / 2)); nor.push(cs * n[0] - sn * n[2], n[1], sn * n[0] + cs * n[2]); col.push(...c); }
        const o = b + k * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3); k++;
      }
    },
    // a box along a segment a -> b (2D), width w, from y0 to y1, its middle moved `off` across (left +)
    seg(a, b, w, y0, y1, c, off = 0) { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L; api.box((a[0] + b[0]) / 2 + nx * off, (y0 + y1) / 2, (a[1] + b[1]) / 2 + nz * off, L, y1 - y0, w, Math.atan2(dz, dx), c); },
    geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g; },
    get empty() { return !pos.length; },
  };
  return api;
}
const TIMBER = [0.3, 0.22, 0.14], PILE = [0.16, 0.12, 0.08], STONE = [0.42, 0.4, 0.36], CONCRETE = [0.5, 0.5, 0.48], ASPHALT = [0.16, 0.16, 0.17], STEEL = [0.08, 0.08, 0.09], WHITE = [0.86, 0.86, 0.84], RED = [0.6, 0.08, 0.05], YELLOW = [0.75, 0.55, 0.08], BOXC = [[0.5, 0.08, 0.05], [0.08, 0.2, 0.45], [0.12, 0.35, 0.2], [0.65, 0.35, 0.06], [0.4, 0.42, 0.42], [0.75, 0.74, 0.7], [0.35, 0.08, 0.1], [0.08, 0.35, 0.38]];
const rnd = s => { const v = Math.sin(s * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };
const along = (line, s) => { let acc = 0; for (let i = 1; i < line.length; i++) { const L = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); if (acc + L >= s) { const t = L ? (s - acc) / L : 0; return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]; } acc += L; } return line[line.length - 1]; };

export function createWorks({ look, world, group }) {
  const U = look.U;
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05 });
  // (a little grain so flat colours do not read as plastic)
  mat.colorNode = attribute('color', 'vec3').mul(hash(floor(positionGeometry.x.mul(0.7)).add(floor(positionGeometry.z.mul(0.7)).mul(7.3)).add(floor(positionGeometry.y.mul(2)).mul(3.1))).mul(0.12).add(0.94));
  const root = new THREE.Group(); root.name = 'harbour-works'; group.add(root);
  let structs = [], cranes = null, H = null, year = 2020, lightsList = [];
  // (the sea's side by the world's own distance to the coast, not the drawn ground: the city's quays raise that)
  const waterSide = (p, d) => { const n = [-d[1], d[0]], a = world.sample('coastDist', p[0] + n[0] * 25, p[1] + n[1] * 25), b = world.sample('coastDist', p[0] - n[0] * 25, p[1] - n[1] * 25); return a < b ? n : [-n[0], -n[1]]; };

  function build(harbour) {
    for (const s of structs) { root.remove(s.mesh); s.mesh.geometry.dispose(); }
    structs = []; lightsList = [];
    for (const S of harbour.structures) {
      const B = builder();
      if (S.kind === 'wharf' || S.kind === 'oldquay') {
        const line = S.line, s1 = S.s1, stone = S.kind === 'oldquay';
        for (let s = 0; s < s1; s += stone ? 6 : 3.5) {
          const a = along(line, s), b = along(line, Math.min(s1, s + (stone ? 6 : 3.5))), d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d) || 1, n = waterSide(a, [d[0] / l, d[1] / l]);
          const yaw = Math.atan2(d[1], d[0]), g = Math.min(world.heightAt(a[0], a[1]), 0.5);
          if (stone) {
            // a battered stone wall on the line, its top a paved strip on the land side, bollards along the edge
            B.seg(a, b, 2.2, g - 3.5, 2.2, STONE, 0); B.seg([a[0] - n[0] * 6, a[1] - n[1] * 6], [b[0] - n[0] * 6, b[1] - n[1] * 6], 10, Math.min(world.heightAt(a[0] - n[0] * 6, a[1] - n[1] * 6), 1.8) - 0.6, 2.1, [0.36, 0.35, 0.32]);
            if (Math.round(s / 6) % 3 === 0) B.box(a[0] + n[0] * 0.4, 2.45, a[1] + n[1] * 0.4, 0.45, 0.5, 0.45, yaw, STEEL);
          } else {
            // planks on stringers 6 m out over the water, piles under them
            B.seg([a[0] + n[0] * 3, a[1] + n[1] * 3], [b[0] + n[0] * 3, b[1] + n[1] * 3], 6.5, 1.25, 1.55, TIMBER);
            for (const o of [0.6, 3.2, 5.8]) B.box(a[0] + n[0] * o, -1.5, a[1] + n[1] * o, 0.32, 6.0, 0.32, yaw, PILE);
          }
        }
        if (!stone) {
          // the treadwheel crane: a timber house, its great wheel, a jib out over the water
          const m = along(line, s1 * 0.5), m2 = along(line, s1 * 0.5 + 2), d = [m2[0] - m[0], m2[1] - m[1]], l = Math.hypot(...d) || 1, n = waterSide(m, [d[0] / l, d[1] / l]), yaw = Math.atan2(d[1], d[0]);
          const c = [m[0] - n[0] * 4, m[1] - n[1] * 4];
          B.box(c[0], 4.5, c[1], 5, 8, 5, yaw, TIMBER); B.box(c[0], 10, c[1], 6, 0.4, 6, yaw, [0.2, 0.15, 0.1]);
          B.box(c[0] - d[0] / l * 3.0, 4.2, c[1] - d[1] / l * 3.0, 0.5, 6, 6, yaw, [0.24, 0.17, 0.1]);
          B.seg(c, [c[0] + n[0] * 12, c[1] + n[1] * 12], 0.45, 9.5, 10.1, TIMBER);
          lightsList.push({ at: [c[0] + n[0] * 5, 3.5, c[1] + n[1] * 5], c: [1, 0.68, 0.3], s: 0.4, k: 2.5, years: S.years });
        }
      } else if (S.kind === 'terminal' || S.kind === 'jetty') {
        const { from: a, to: b, width: w, top } = S, d = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...d), u = [d[0] / L, d[1] / L], n = [-u[1], u[0]], yaw = Math.atan2(d[1], d[0]);
        if (S.kind === 'terminal') {
          B.seg(a, b, w, -13, top, CONCRETE); B.seg(a, b, w - 6, top, top + 0.05, ASPHALT);
          for (const sg of [-1, 1]) for (const o of [w / 2 - 3, w / 2 - 33]) B.seg([a[0] + u[0] * 30, a[1] + u[1] * 30], b, 0.4, top + 0.05, top + 0.15, STEEL, sg * o);
          // stacks of boxes on the landward half, in blocks
          for (let s = 50; s < L - 30; s += 13.4) for (let r = 0; r < 6; r++) {
            const off = -w / 2 + 6 + r * 2.6 + (r > 2 ? 3 : 0), hgt = 1 + Math.floor(rnd(s * 3.1 + r) * 4);
            for (let k = 0; k < hgt; k++) B.box(a[0] + u[0] * s + n[0] * off, top + 1.3 + k * 2.6, a[1] + u[1] * s + n[1] * off, 12.2, 2.55, 2.45, yaw, BOXC[Math.floor(rnd(s + r * 7 + k * 13) * 8)]);
          }
          for (const s of [60, 150, 240]) { const p = [a[0] + u[0] * s - n[0] * (w / 2 - 12), a[1] + u[1] * s - n[1] * (w / 2 - 12)]; B.box(p[0], top + 15, p[1], 0.8, 30, 0.8, yaw, [0.55, 0.56, 0.55]); B.box(p[0], top + 30, p[1], 4, 0.6, 1.2, yaw, [0.3, 0.3, 0.3]); lightsList.push({ at: [p[0], top + 29.5, p[1]], c: [1, 0.9, 0.75], s: 2.2, k: 9, years: S.years }); }
          lightsList.push({ at: [b[0] + n[0] * w / 2, top + 4, b[1] + n[1] * w / 2], c: [0.1, 1, 0.3], s: 0.6, k: 6, years: S.years }, { at: [b[0] - n[0] * w / 2, top + 4, b[1] - n[1] * w / 2], c: [1, 0.1, 0.05], s: 0.6, k: 6, years: S.years });
        } else {
          B.seg(a, b, w, top - 0.3, top, TIMBER);
          for (let s = 0; s < L; s += 4) for (const o of [-w / 2 + 0.5, w / 2 - 0.5]) B.box(a[0] + u[0] * s + n[0] * o, top - 4, a[1] + u[1] * s + n[1] * o, 0.35, 8, 0.35, yaw, PILE);
          const t = [b[0] - u[0] * 6, b[1] - u[1] * 6]; B.box(t[0], top + 1.4, t[1], 5, 2.8, 4, yaw, [0.55, 0.5, 0.42]); B.box(t[0], top + 2.95, t[1], 6, 0.3, 5, yaw, [0.25, 0.12, 0.08]);
          lightsList.push({ at: [b[0], top + 4, b[1]], c: [1, 0.85, 0.6], s: 0.5, k: 5, years: S.years });
        }
      } else if (S.kind === 'marina') {
        B.seg(S.base[0], S.base[1], 3, 0.2, 0.55, [0.5, 0.45, 0.38]);
        for (const [a, b] of S.fingers) { B.seg(a, b, 2.4, 0.15, 0.45, [0.55, 0.52, 0.47]); const d = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...d); for (let s = 0; s < L; s += 14) B.box(a[0] + d[0] / L * s, 0.5, a[1] + d[1] / L * s, 0.35, 5, 0.35, 0, [0.25, 0.25, 0.25]); lightsList.push({ at: [b[0], 1.2, b[1]], c: [1, 0.95, 0.85], s: 0.3, k: 2.5, years: S.years }); }
      } else if (S.kind === 'lighthouse') {
        const g = world.heightAt(S.at[0], S.at[1]), x = S.at[0], z = S.at[1];
        for (let k = 0; k < 9; k++) { const w = 4.2 - k * 0.22; B.box(x, g + 1 + k * 2, z, w, 2.05, w, k * 0.2, k === 6 || k === 3 ? RED : WHITE); }
        B.box(x, g + 19, z, 3.4, 0.4, 3.4, 0, STEEL); B.box(x, g + 20.4, z, 2.4, 2.4, 2.4, 0.4, [0.2, 0.25, 0.28]); B.box(x, g + 21.9, z, 2.8, 0.6, 2.8, 0.4, RED);
        lightsList.push({ at: [x, g + 20.4, z], c: [1, 0.95, 0.8], s: 2.0, k: 14, years: S.years, beam: true });
      }
      if (B.empty) continue;
      const mesh = new THREE.Mesh(B.geometry(), mat); mesh.castShadow = S.kind !== 'marina'; mesh.receiveShadow = true; mesh.name = 'harbour-' + S.kind;
      root.add(mesh); structs.push({ S, mesh });
    }
    // pier-head lights on the city's piers (from 1880): red and green on the outermost, white on the rest
    harbour.piers.forEach((p, i) => { const last = i === harbour.piers.length - 1, first = i === 0; lightsList.push({ at: [p.to[0], 7, p.to[1]], c: first ? [1, 0.12, 0.05] : last ? [0.1, 1, 0.3] : [1, 0.85, 0.6], s: 0.6, k: first || last ? 7 : 3.5, years: [Math.max(1880, p.year), 1e9] }); });
    cranes = buildCranes(harbour);
  }

  // ---------------------------------------------------------------- cranes: instanced parts, posed every frame
  function partMesh(geo, cap, name) { const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.name = name; root.add(m); return m; }
  const geoOf = fill => { const B = builder(); fill(B); return B.geometry(); };
  function buildCranes(harbour) {
    if (cranes) for (const m of Object.values(cranes.meshes)) { root.remove(m); m.geometry.dispose(); }
    const list = [];
    // portal cranes on each pier, three along its middle; each serves the berths on both sides
    for (const p of harbour.piers) {
      const d = [p.to[0] - p.from[0], p.to[1] - p.from[1]], L = Math.hypot(...d), u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
      const sides = harbour.berths.filter(b => b.kind === 'pier' && b.pier && Math.hypot(b.pier.from[0] - p.from[0], b.pier.from[1] - p.from[1]) < 1);
      for (const s of [30, 85, 140]) if (s < L - 15) list.push({ kind: 'portal', at: [p.from[0] + u[0] * s, p.from[1] + u[1] * s], yaw: Math.atan2(u[1], u[0]), n, years: [p.year + 20, 1992], berths: sides.map(b => b.id), phase: rnd(s + p.from[0]) * 100, top: 2.6 });
    }
    // gantries along the container berth
    const cb = harbour.berths.find(b => b.kind === 'container');
    if (cb) { const d = [cb.b[0] - cb.a[0], cb.b[1] - cb.a[1]], L = Math.hypot(...d), u = [d[0] / L, d[1] / L]; for (const f of [0.25, 0.5, 0.75]) list.push({ kind: 'gantry', at: [cb.a[0] + d[0] * f - cb.n[0] * 18, cb.a[1] + d[1] * f - cb.n[1] * 18], u, n: cb.n, yaw: Math.atan2(u[1], u[0]), years: [1968, 1e9], berths: [cb.id], phase: f * 37, top: 2.6, home: f }); }
    const caps = { portal: Math.max(1, list.filter(c => c.kind === 'portal').length), gantry: Math.max(1, list.filter(c => c.kind === 'gantry').length) };
    const meshes = {
      portalBase: partMesh(geoOf(B => { for (const [a, b] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) B.box(a, 7, b, 0.7, 14, 0.7, 0, [0.32, 0.3, 0.28]); B.box(0, 14.5, 0, 7.4, 1.2, 7.4, 0, [0.3, 0.28, 0.26]); }), caps.portal, 'crane-portal'),
      portalTop: partMesh(geoOf(B => { B.box(0, 2.2, 0, 6, 4, 4.4, 0, [0.42, 0.18, 0.08]); B.box(-1.5, 4.6, 0, 3, 0.8, 4.6, 0, [0.2, 0.2, 0.2]); B.seg([-4, 0], [24, 0], 1.1, 4.2, 5.4, [0.42, 0.18, 0.08]); B.seg([-4, 0], [14, 0], 0.4, 5.4, 8.5, [0.4, 0.17, 0.08]); B.box(-4.5, 1.6, 0, 2, 3, 3.6, 0, [0.2, 0.2, 0.2]); }), caps.portal, 'crane-portal-jib'),
      gantryBase: partMesh(geoOf(B => {
        for (const [x, z] of [[-8, -15], [8, -15], [-8, 15], [8, 15]]) B.box(x, 21, z, 1.6, 42, 1.6, 0, [0.78, 0.55, 0.12]);
        for (const z of [-15, 15]) B.box(0, 41, z, 18, 2, 1.8, 0, [0.78, 0.55, 0.12]);
        B.box(0, 43, 0, 4, 3, 78, Math.PI / 2 * 0, [0.8, 0.58, 0.14]);   // the boom along z: out over the water (+z) and back
        B.seg([0, -20], [0, 58], 3.2, 42, 45, [0.8, 0.58, 0.14]); B.box(0, 47, -12, 5, 5, 8, 0, [0.82, 0.82, 0.8]);
        for (const z of [-15, 15]) B.box(0, 2.5, z, 18, 1.2, 2.2, 0, [0.3, 0.3, 0.3]);
      }), caps.gantry, 'crane-gantry'),
      trolley: partMesh(geoOf(B => { B.box(0, 0, 0, 4.4, 2.2, 3.2, 0, [0.3, 0.3, 0.32]); B.box(0, -1.6, 1.2, 2.2, 1.6, 2, 0, [0.82, 0.82, 0.8]); }), caps.gantry, 'crane-trolley'),
      cable: partMesh(geoOf(B => { B.box(0, -0.5, 0, 0.12, 1, 0.12, 0, STEEL); }), caps.gantry + caps.portal, 'crane-cable'),
      load: partMesh(geoOf(B => { B.box(0, -1.4, 0, 12.2, 2.55, 2.45, 0, [0.6, 0.6, 0.6]); B.box(0, 0.1, 0, 12.4, 0.4, 2.6, 0, YELLOW); }), caps.gantry, 'crane-box'),
      crate: partMesh(geoOf(B => { B.box(0, -0.9, 0, 2.6, 1.6, 2.0, 0, [0.42, 0.32, 0.2]); B.box(0, 0.05, 0, 0.2, 0.3, 0.2, 0, STEEL); }), caps.portal, 'crane-crate'),
    };
    return { list, meshes };
  }
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  const put = (mesh, k, x, y, z, yaw, sy = 1) => { Q.setFromAxisAngle(UP, -yaw); V.set(x, y, z); S1.set(1, sy, 1); M4.compose(V, Q, S1); mesh.setMatrixAt(k, M4); };
  const sm = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  function poseCranes(tau, fleet) {
    if (!cranes) return;
    const cnt = { portalBase: 0, portalTop: 0, gantryBase: 0, trolley: 0, cable: 0, load: 0, crate: 0 }, M = cranes.meshes;
    // which berths have a ship working at them now
    const working = new Map();
    for (const it of lastPoses) if (it.p.working && it.p.berth !== null) working.set(it.p.berth, it);
    for (const c of cranes.list) {
      if (year < c.years[0] || year >= c.years[1]) continue;
      const ship = c.berths.map(id => working.get(id)).find(Boolean);
      const T = 64, ph = ((tau + c.phase * 7) % T) / T;
      if (c.kind === 'portal') {
        put(M.portalBase, cnt.portalBase++, c.at[0], c.top, c.at[1], c.yaw);
        // slew: from over the ship's hold (out over its side of the pier) round to the pier and back
        let slew = c.phase, hook = 8, carry = 0;
        if (ship) {
          const sb = H.berths.find(b => b.id === ship.p.berth), side = sb ? Math.sign(sb.n[0] * c.n[0] + sb.n[1] * c.n[1]) : 1;
          const over = Math.atan2(c.n[1] * side, c.n[0] * side), home = over + 1.9;
          // 0-.2 lower into the hold, .2-.35 hoist, .35-.6 slew to the pier, .6-.75 lower, .75-1 slew back empty
          const a = ph < 0.35 ? 0 : ph < 0.6 ? sm((ph - 0.35) / 0.25) : ph < 0.75 ? 1 : 1 - sm((ph - 0.75) / 0.25);
          slew = over + angd(over, home) * a; hook = ph < 0.2 ? 8 + 10 * sm(ph / 0.2) : ph < 0.35 ? 18 - 10 * sm((ph - 0.2) / 0.15) : ph < 0.6 ? 8 : ph < 0.75 ? 8 + 6 * sm((ph - 0.6) / 0.15) * (1 - sm((ph - 0.7) / 0.05)) : 8;
          carry = ph > 0.2 && ph < 0.72 ? 1 : 0;
        }
        const top = c.top + 15.1;
        put(M.portalTop, cnt.portalTop++, c.at[0], top, c.at[1], slew);
        const tip = [c.at[0] + Math.cos(slew) * 23.5, c.at[1] + Math.sin(slew) * 23.5], ty = top + 5.2;
        put(M.cable, cnt.cable++, tip[0], ty, tip[1], 0, hook);
        if (carry) put(M.crate, cnt.crate++, tip[0], ty - hook, tip[1], slew);
      } else {
        // the gantry runs along the berth between bays; its trolley goes out over the ship and back with a box
        const bay = ship ? Math.floor((tau + c.phase * 13) / (T * 3)) % 5 - 2 : 0;
        const at = [c.at[0] + c.u[0] * bay * 13.4, c.at[1] + c.u[1] * bay * 13.4];
        const yawG = c.n[0] * -c.u[1] + c.n[1] * c.u[0] >= 0 ? c.yaw : c.yaw + Math.PI;   // (its boom, along its own z, out over the water)
        put(M.gantryBase, cnt.gantryBase++, at[0], c.top, at[1], yawG);
        let out = 10, hook = 12, carry = 0;
        if (ship) {
          out = ph < 0.3 ? 46 : ph < 0.5 ? 46 - 52 * sm((ph - 0.3) / 0.2) : ph < 0.7 ? -6 : -6 + 52 * sm((ph - 0.7) / 0.3);
          hook = ph < 0.12 ? 12 + 22 * sm(ph / 0.12) : ph < 0.25 ? 34 - 22 * sm((ph - 0.12) / 0.13) : ph < 0.5 ? 12 : ph < 0.6 ? 12 + 24 * sm((ph - 0.5) / 0.1) : ph < 0.7 ? 36 - 24 * sm((ph - 0.6) / 0.1) : 12;
          carry = ph > 0.12 && ph < 0.6 ? 1 : 0;
        }
        // (the boom runs along the gantry's own z: out toward the water)
        const ox = -Math.sin(yawG) * 0, wx = at[0] + c.n[0] * out + ox, wz = at[1] + c.n[1] * out, ty = c.top + 41;
        put(M.trolley, cnt.trolley++, wx, ty, wz, yawG);
        put(M.cable, cnt.cable++, wx, ty - 1, wz, 0, hook);
        if (carry || !ship) put(M.load, cnt.load++, wx, ty - 1 - hook, wz, yawG);
      }
    }
    for (const [k, m] of Object.entries(M)) { m.count = cnt[k]; m.visible = cnt[k] > 0; if (cnt[k]) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, cnt[k] * 16); m.instanceMatrix.needsUpdate = true; } }
  }
  const angd = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  let lastPoses = [];
  return {
    setPlan(harbour) { H = harbour; if (H) build(H); },
    setYear(y) { year = y; for (const s of structs) s.mesh.visible = y >= s.S.years[0] && y < s.S.years[1]; },
    update(dt, { tau, camera, lights, glows, fleet, poses }) {
      lastPoses = poses ?? [];
      poseCranes(tau, fleet);
      if (lights > 0) for (const L of lightsList) {
        if (year < L.years[0] || year >= L.years[1]) continue;
        let k = L.k;
        // the lighthouse's beam sweeps round (it flashes as it passes the camera)
        if (L.beam) { const a = (tau / 3) % (Math.PI * 2), dirc = Math.atan2(camera.position.z - L.at[2], camera.position.x - L.at[0]); k *= 0.35 + 2.5 * Math.pow(Math.max(0, Math.cos(a - dirc)), 40); }
        glows.add(L.at[0], L.at[1], L.at[2], L.s, L.c[0], L.c[1], L.c[2], k * lights, L.beam ? null : 0);
      }
    },
  };
}
