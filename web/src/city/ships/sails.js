// Sails: square sails on their yards, lug, gaff, lateen and Bermuda sails, jibs on their stays, one instanced mesh per
// shape. Each sail is a sheet in its own frame (x along its head or luff, y down from it, the wind filling it toward +z);
// the shape's motion is Daedala cloth baked as a vertex animation (scenes/ships.ts: data/ships/sails/<shape>.json, the
// cloth op in a gusting wind, pinned along its head or luff, its clews held by sheets; daedala/nodes/vat plays it) when
// it is baked, else a filled sheet with a flutter along its free edge. A sail taken in is drawn furled up to its yard
// or down to its boom. Per instance: where it hangs on the ship (the ship's pose times the sail's place and size), how
// full it is (0 furled .. 1 drawing), which side the wind is on, its own phase.
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, normalGeometry, vec3, vec4, float, mix, sin, cos, time, uv, smoothstep, select, transformNormalToView, max, abs, hash, floor, dot, normalize } from 'three/tsl';
import { loadVat, vatNodes } from 'daedala/nodes/vat';

// each shape's outline in its frame (y up, the head at y = 0; x across the ship for a square sail, aft from the mast or
// the stay's foot for the others), in units of the sail's width and height; the head (pinned) edge first
export const SHAPES = {
  square: { quad: [[-0.5, 0], [0.5, 0], [0.47, -1], [-0.47, -1]], furl: 'up' },
  lug: { quad: [[-0.35, 0.02], [0.65, 0.16], [0.62, -1], [-0.38, -1]], furl: 'up' },
  gaff: { quad: [[0, 0], [1, 0.34], [0.96, -1], [0, -1]], furl: 'down' },
  bermuda: { quad: [[0, 0], [0, 0], [0.98, -1], [0, -1]], furl: 'down' },
  jib: { quad: [[0.85, 0], [0.85, 0], [0.95, -0.92], [0, -1]], furl: 'luff' },
  lateen: { quad: [[-0.45, -0.55], [0.55, 0.25], [0.55, 0.25], [0.08, -1]], furl: 'luff' },
};
const NU = 10, NV = 10;
function sheet(shape) {
  const [a, b, c, d] = SHAPES[shape].quad, P = [], UV = [], I = [];
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const u = i / NU, v = j / NV, top = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], bot = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u];
    P.push(top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v, 0); UV.push(u, v);
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const k = j * (NU + 1) + i; I.push(k, k + NU + 1, k + 1, k + 1, k + NU + 1, k + NU + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I); g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

export function createSails({ U, group }) {
  const shapes = {}, CAP = 220, M4 = new THREE.Matrix4(), Mt = new THREE.Matrix4(), Ms = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'YZX'), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  for (const shape of Object.keys(SHAPES)) {
    // (a plain mesh drawn `count` times, each instance's transform in three rows of attributes: a node position on an
    // InstancedMesh would replace its instance transform)
    const geo = sheet(shape), iS = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); geo.setAttribute('iS', iS);
    const rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4)); rows.forEach((r, k) => geo.setAttribute('iR' + k, r));
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    const ia = attribute('iS', 'vec4'), fill = ia.x, side = ia.y, ph = ia.z, P = positionGeometry, t = uv();
    // full: bellied out in the middle, the free edges fluttering; furled: gathered to its yard, boom or stay
    const belly = sin(t.x.mul(Math.PI)).mul(sin(t.y.mul(Math.PI * 0.92).add(0.2))).mul(0.16);
    const flutter = sin(time.mul(7.5).add(ph).add(t.y.mul(9))).mul(0.012).mul(smoothstep(0.6, 1, t.x).add(smoothstep(0.75, 1, t.y)));
    const z = belly.add(flutter).mul(fill).mul(side);
    const f = SHAPES[shape].furl, keep = mix(float(0.05), float(1), fill);
    const pos = f === 'up' ? vec3(P.x.mul(mix(float(0.98), float(1), fill)), P.y.mul(keep), z.add(float(1).sub(fill).mul(0.02)))
      : f === 'down' ? vec3(P.x, P.y.add(1).mul(keep).sub(1), z)
      : vec3(mix(P.x.mul(0.05), P.x, fill), mix(P.y.mul(0.8), P.y, fill), z);
    const R0 = attribute('iR0', 'vec4'), R1 = attribute('iR1', 'vec4'), R2 = attribute('iR2', 'vec4'), xf = q => vec3(dot(R0, vec4(q, 1)), dot(R1, vec4(q, 1)), dot(R2, vec4(q, 1)));
    m.positionNode = xf(pos);
    m.normalNode = transformNormalToView(normalize(vec3(R0.z, R1.z, R2.z)).mul(side));
    // canvas, weathered: patched panels, darker at the foot
    const cloth = mix(vec3(0.62, 0.57, 0.48), vec3(0.78, 0.74, 0.65), hash(floor(t.x.mul(6)).add(ia.w.mul(13))).mul(0.6).add(0.2)).mul(float(1).sub(t.y.mul(0.12)));
    m.colorNode = mix(cloth.mul(0.68), cloth.mul(0.8), smoothstep(0.02, 0.0, abs(t.x.mul(6).fract().sub(0.5)).sub(0.47)).oneMinus().mul(0.2).add(0.8));
    const mesh = new THREE.Mesh(geo, m); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'ship-sails-' + shape; group.add(mesh);
    shapes[shape] = { mesh, iS, rows, n: 0 };
  }
  // optional: the cloth's own motion baked as a VAT (when the bake wrote it), replacing the procedural belly
  for (const shape of Object.keys(SHAPES)) loadVat(`./data/ships/sails/${shape}.json`).then(vat => {
    const S0 = shapes[shape]; if (!vat) return;
    const geo = vat.geometry.clone(), iS = S0.iS; geo.setAttribute('iS', iS); S0.rows.forEach((r, k) => geo.setAttribute('iR' + k, r));
    const m = S0.mesh.material.clone(), ia = attribute('iS', 'vec4'), fill = ia.x, side = ia.y;
    const Vn = vatNodes({ vat, time, offset: ia.z, loop: 'pingpong' });
    // (baked filled; furled toward its rest as fill drops, z mirrored for the wind's side)
    const rest = positionGeometry, p = mix(rest, Vn.position, fill), f = SHAPES[shape].furl, keep = mix(float(0.05), float(1), fill);
    const R0 = attribute('iR0', 'vec4'), R1 = attribute('iR1', 'vec4'), R2 = attribute('iR2', 'vec4'), xf = q => vec3(dot(R0, vec4(q, 1)), dot(R1, vec4(q, 1)), dot(R2, vec4(q, 1))), xn = q => vec3(dot(R0.xyz, q), dot(R1.xyz, q), dot(R2.xyz, q));
    m.positionNode = xf(f === 'up' ? vec3(p.x, p.y.mul(keep), p.z.mul(side)) : f === 'down' ? vec3(p.x, p.y.add(1).mul(keep).sub(1), p.z.mul(side)) : vec3(mix(p.x.mul(0.05), p.x, fill), p.y, p.z.mul(side)));
    m.normalNode = transformNormalToView(normalize(xn(vec3(Vn.normal.x, Vn.normal.y, Vn.normal.z.mul(side)))));
    S0.mesh.geometry = geo; S0.mesh.material = m; S0.vat = true;
  }).catch(() => {});
  return {
    begin() { for (const s of Object.values(shapes)) s.n = 0; },
    // a ship's sails at its pose; fill 0..1
    add(ship, T, x, y, z, yaw, pitch, roll, fill, lod) {
      E.set(roll, -yaw, pitch); Q.setFromEuler(E); V.set(x, y, z); M4.compose(V, Q, S);
      // which side the wind fills the fore-and-aft sails: alternate by ship (both tacks are sailed)
      const lee = ship.id % 2 ? 1 : -1;
      for (const [shape, sx, sy, w, h] of T.sails) {
        const s = shapes[shape]; if (!s || s.n >= CAP) continue;
        if (lod > 0 && (w < 4 || h < 4)) continue;
        // placement in the ship's frame: square sails across the ship (filling forward), the rest along it (filling to lee)
        if (shape === 'square') { Mt.makeTranslation(sx + 0.4, sy, 0); Ms.makeRotationY(Math.PI / 2); Mt.multiply(Ms); Ms.makeScale(w, h, Math.min(w, h)); Mt.multiply(Ms); s.iS.array.set([fill, 1, ship.id * 1.7, ship.id], s.n * 4); }
        else if (shape === 'lug') { Mt.makeTranslation(sx, sy, 0); Ms.makeRotationY(Math.PI); Mt.multiply(Ms); Ms.makeScale(w, h, Math.min(w, h)); Mt.multiply(Ms); s.iS.array.set([fill, lee, ship.id * 1.7, ship.id], s.n * 4); }
        else { Mt.makeTranslation(sx, sy, 0); Ms.makeRotationY(Math.PI); Mt.multiply(Ms); Ms.makeScale(w, h, Math.min(w, h)); Mt.multiply(Ms); s.iS.array.set([fill, lee, ship.id * 1.7, ship.id], s.n * 4); }
        Mt.premultiply(M4); const e = Mt.elements; s.rows[0].array.set([e[0], e[4], e[8], e[12]], s.n * 4); s.rows[1].array.set([e[1], e[5], e[9], e[13]], s.n * 4); s.rows[2].array.set([e[2], e[6], e[10], e[14]], s.n * 4); s.n++;
      }
    },
    end() { for (const s of Object.values(shapes)) { s.mesh.count = s.n; s.mesh.visible = s.n > 0; if (!s.n) continue; for (const a of [s.iS, ...s.rows]) { a.clearUpdateRanges(); a.addUpdateRange(0, s.n * 4); a.needsUpdate = true; } } },
  };
}
