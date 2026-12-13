// The airfields' ground and furniture on the page:
//   - one mesh for every paved surface of every year (runways, taxiways, aprons, the slipway, the stands' lead-in lines,
//     the grass field's chalk circle and corner marks, the old runway as a promenade through its park), each vertex
//     carrying its years (setYear only moves a uniform) and its place on its surface (s along, d across), so one shader
//     draws the markings by ICAO Annex 14: threshold bars, the runway designators (from the runway's heading, read by a
//     pilot landing over them), centreline dashes, touchdown-zone bars and aiming points, edge lines, tyre marks where
//     wheels touch down, concrete slabs, yellow taxiway centrelines and lead-ins; older and weathered by era;
//   - windsocks (striped cones flying downwind from the world's wind, fluttering);
//   - jet bridges at the pier stands, reaching to the door of the aircraft parked there, folded along the pier when none.
import * as THREE from 'three/webgpu';
import { attribute, positionLocal, positionWorld, cameraPosition, vec3, vec4, float, int, mix, step, smoothstep, select, floor, fract, abs, min, max, length, clamp, mx_noise_float, hash, mod, time, sin, cos, exp } from 'three/tsl';
import { levelOf, mainOf } from './ground.js';
import { dirOf, headingOf } from 'daedala/city';

const SEG = [0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F];
export const KIND = { strip: 0, asphalt: 1, concrete: 2, taxiway: 3, apron: 4, chalk: 5, paint: 6, slipway: 7, promenade: 8 };

export function createField({ U, air, ground }) {
  const group = new THREE.Group(); group.name = 'air-field';
  const P = [], UV = [], META = [], LIFE = [], MARK = [], IDX = [];
  const vert = (x, y, z, s, d, meta, life, mark = [0, 0, 0, 0]) => { P.push(x, y, z); UV.push(s, d); META.push(...meta); LIFE.push(...life); MARK.push(...mark); return P.length / 3 - 1; };
  const fieldOf = id => air.fields.find(f => f.id === id);
  const levelAt = (fid, x, z, y) => { const f = fieldOf(fid), r = f && mainOf(air, f, y); return r ? levelOf(r, x, z) : ground(x, z); };
  // a grid over a quad in a frame: o + u s + n d, s in [0, L], d in [-w/2, w/2]
  const sheet = (o, u, L, w, meta, life, mark, hAt, ds = 25, cols = 4, lift = 0.05) => {
    const n = [-u[1], u[0]], ns = Math.max(1, Math.ceil(L / ds)), base = P.length / 3;
    for (let i = 0; i <= ns; i++) for (let j = 0; j <= cols; j++) { const s = L * i / ns, d = -w / 2 + w * j / cols, x = o[0] + u[0] * s + n[0] * d, z = o[1] + u[1] * s + n[1] * d; vert(x, hAt(x, z) + lift, z, s, d, meta, life, mark); }
    for (let i = 0; i < ns; i++) for (let j = 0; j < cols; j++) { const a = base + i * (cols + 1) + j, b = a + 1, c = a + cols + 1, e = c + 1; IDX.push(a, b, c, b, e, c); }
  };
  const ribbon = (pts, w, meta, life, hAt, lift = 0.07) => { let acc = 0; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.2) continue; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; const before = P.length / 3; sheet([a[0] - u[0] * (i ? 0 : 0), a[1] - u[1] * (i ? 0 : 0)], u, L, w, meta, life, [0, 0, 0, 0], hAt, 25, 2, lift); for (let k = before; k < P.length / 3; k++) UV[k * 2] += acc; acc += L; } };
  // ---- runways
  for (const r of air.runways) {
    const f = fieldOf(r.field), L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]), u = [(r.b[0] - r.a[0]) / L, (r.b[1] - r.a[1]) / L];
    const hd = headingOf(u[0], u[1]), da = +r.ends[0], db = +r.ends[1];
    const mark = [SEG[Math.floor(da / 10)], SEG[da % 10], SEG[Math.floor(db / 10)], SEG[db % 10]];
    const kind = r.surface === 'grass' ? null : r.surface === 'asphalt' ? KIND.asphalt : KIND.concrete;
    if (kind !== null) sheet(r.a, u, L, r.width, [kind, L, r.width, r.precision === 'a' ? 1 : r.precision === 'b' ? 2 : 0], [r.from, r.to], mark, (x, z) => levelOf(r, x, z), 25, 6);
    // the old runway through its park: a promenade, worn and greening at the joints
    if (r.promenade) sheet(r.a, u, L, r.width, [KIND.promenade, L, r.width, 0], [r.to, 1e9], mark, (x, z) => levelOf(r, x, z), 30, 4, 0.08);
    // the grass strip: white corner marks and the chalk circle at the field's middle
    if (r.surface === 'grass') {
      const nn = [-u[1], u[0]], hw = r.width / 2;
      for (const [s0, side] of [[0, 1], [0, -1], [L, 1], [L, -1]]) { const c = [r.a[0] + u[0] * s0 + nn[0] * side * hw, r.a[1] + u[1] * s0 + nn[1] * side * hw], dirS = s0 ? -1 : 1; sheet(c, [u[0] * dirS, u[1] * dirS], 12, 2, [KIND.chalk, 12, 2, 0], [r.from, r.to], [0, 0, 0, 0], ground, 6, 1, 0.08); sheet(c, [nn[0] * -side, nn[1] * -side], 12, 2, [KIND.chalk, 12, 2, 0], [r.from, r.to], [0, 0, 0, 0], ground, 6, 1, 0.08); }
      if (f?.circle) { const c = f.circle, R = 28, base = P.length / 3; for (let k = 0; k <= 48; k++) { const a = k / 48 * Math.PI * 2; for (const rr of [R - 1, R + 1]) { const x = c[0] + Math.cos(a) * rr, z = c[1] + Math.sin(a) * rr; vert(x, ground(x, z) + 0.08, z, a * R, rr - R, [KIND.chalk, 1, 2, 0], [r.from, r.to], [0, 0, 0, 0]); } } for (let k = 0; k < 48; k++) { const a = base + k * 2; IDX.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
    }
  }
  // ---- taxiways (taxilanes on the aprons as painted lines only), aprons, the slipway, lead-in lines
  for (const t of air.taxiways) {
    const hAt = (x, z) => levelAt(t.field, x, z, t.from);
    if (t.lane) { ribbon(t.pts, 0.3, [KIND.paint, 0, 0.3, 0], [t.from, t.to], hAt, 0.11); continue; }
    ribbon(t.pts, t.width, [KIND.taxiway, 0, t.width, 0], [t.from, t.to], hAt, 0.09);
  }
  for (const a of air.aprons) {
    const p = a.poly, u0 = [p[1][0] - p[0][0], p[1][1] - p[0][1]], L = Math.hypot(...u0), u = [u0[0] / L, u0[1] / L], wv = [p[3][0] - p[0][0], p[3][1] - p[0][1]], w = Math.hypot(...wv);
    const o = [p[0][0] + wv[0] / 2, p[0][1] + wv[1] / 2];
    // (mark.x: which side of the sheet the landside edge is, where lights.js stands the floodlight masts)
    const side = -u[1] * wv[0] + u[0] * wv[1] > 0 ? 1 : -1;
    sheet(o, u, L, w, [KIND.apron, L, w, a.cargo ? 1 : 0], [a.from, a.to], [side, 0, 0, 0], (x, z) => levelAt(a.field, x, z, a.from), 30, Math.ceil(w / 30), 0.06);
  }
  for (const s of air.stands) { if (!s.lead) continue; const pts = [s.entry ?? s.lead, s.lead, [s.x, s.z]].filter((q, i, A) => i === 0 || Math.hypot(q[0] - A[i - 1][0], q[1] - A[i - 1][1]) > 1); if (s.kind === 'grass') continue; ribbon(pts, 0.25, [KIND.paint, 0, 0.25, 1], [s.from, s.to], (x, z) => levelAt(s.field, x, z, s.from), 0.12); }
  for (const s of air.slipways ?? []) { const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), u = [(s.b[0] - s.a[0]) / L, (s.b[1] - s.a[1]) / L], top = ground(s.a[0], s.a[1]); sheet(s.a, u, L, s.width, [KIND.slipway, L, s.width, 0], [s.from, 1e9], [0, 0, 0, 0], (x, z) => top + (-2.5 - top) * Math.min(1, Math.max(0, ((x - s.a[0]) * u[0] + (z - s.a[1]) * u[1]) / L)), 6, 2, 0.06); }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('sfMeta', new THREE.Float32BufferAttribute(META, 4)); g.setAttribute('sfLife', new THREE.Float32BufferAttribute(LIFE, 2)); g.setAttribute('sfMark', new THREE.Float32BufferAttribute(MARK, 4));
  g.setIndex(IDX); g.computeVertexNormals(); g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, surfaceMaterial(U)); mesh.name = 'air-surfaces'; mesh.receiveShadow = true; mesh.renderOrder = 1;
  group.add(mesh);

  // ---- windsocks: a pole and a striped cone, flying downwind (the world's wind), fluttering
  const socks = [];
  for (const f of air.fields) for (const w of [f.windsock, ...(f.windsocks ?? [])]) if (w) socks.push({ p: w, from: f.from, to: f.to });
  if (socks.length) {
    const wd = air.wind.toward, yaw = Math.atan2(wd[1], -wd[0]);
    const pole = new THREE.CylinderGeometry(0.06, 0.08, 6, 6).translate(0, 3, 0), cone = new THREE.CylinderGeometry(0.15, 0.45, 3.6, 10, 5, true).rotateZ(Math.PI / 2).translate(-1.95, 6, 0);
    const mats = [new THREE.MeshStandardNodeMaterial({ color: 0x777777, roughness: 0.6 }), sockMaterial(U)];
    for (const s of socks) {
      const y = ground(s.p[0], s.p[1]);
      const pm = new THREE.Mesh(pole, mats[0]); pm.position.set(s.p[0], y, s.p[1]); pm.userData.life = [s.from, s.to];
      const cm = new THREE.Mesh(cone, mats[1]); cm.position.set(s.p[0], y, s.p[1]); cm.rotation.y = yaw; cm.userData.life = [s.from, s.to];
      group.add(pm, cm);
    }
  }
  // ---- jet bridges: a rotunda at the pier, a telescoping tunnel, a cab at the door (instanced boxes: a tunnel and a
  // cab per bridge stand)
  const bridgeStands = air.stands.filter(s => s.kind === 'bridge');
  const bm = new THREE.MeshStandardNodeMaterial({ color: 0xb8bcc0, roughness: 0.5, metalness: 0.3 });
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0, 0);
  const tunnels = new THREE.InstancedMesh(box, bm, Math.max(1, bridgeStands.length)); tunnels.name = 'air-bridges'; tunnels.count = 0; tunnels.frustumCulled = false; tunnels.castShadow = true;
  const rot = new THREE.InstancedMesh(new THREE.CylinderGeometry(2.2, 2.2, 3.6, 10), bm, Math.max(1, bridgeStands.length)); rot.count = 0; rot.frustumCulled = false;
  const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1, 0.5).translate(0, 0.5, 0), bm, Math.max(1, bridgeStands.length * 2)); legs.count = 0; legs.frustumCulled = false;
  group.add(tunnels, rot, legs);
  const M4 = new THREE.Matrix4(), Qn = new THREE.Quaternion(), V3 = new THREE.Vector3(), S3 = new THREE.Vector3(), E = new THREE.Euler();
  let bridgeKey = '';
  return {
    group, mesh, stats: { tris: IDX.length / 3 },
    setYear(y) { for (const o of group.children) if (o.userData.life) o.visible = o.userData.life[0] <= y && y < o.userData.life[1]; },
    // the bridges for the year's stands and who is parked at them ({ stand index in air.stands -> door [x, y, z] })
    setBridges(y, doors) {
      const key = `${Math.floor(y)}|${[...doors.keys()].join(',')}`; if (key === bridgeKey) return false; bridgeKey = key;
      let k = 0, l = 0;
      for (const s of bridgeStands) {
        if (s.from > y || s.to <= y) continue;
        const si = air.stands.indexOf(s), hAt = levelAt(s.field, s.pier[0], s.pier[1], y), root = [s.pier[0], hAt + 4.6, s.pier[1]];
        // folded: along the pier; out: to the door
        const dH = dirOf(s.heading), along = [-dH[1], dH[0]];
        const door = doors.get(si) ?? [root[0] + along[0] * 14 - dH[0] * 6, hAt + 4.2, root[2] + along[1] * 14 - dH[1] * 6];
        const dx = door[0] - root[0], dz = door[2] - root[2], L = Math.max(4, Math.hypot(dx, dz) - 1.5), yaw = Math.atan2(-dz, dx), pitch = Math.atan2(door[1] - root[1], L);
        E.set(0, yaw, pitch, 'YZX'); Qn.setFromEuler(E); V3.set(root[0], root[1], root[2]); S3.set(L, 3.0, 2.8); M4.compose(V3, Qn, S3); tunnels.setMatrixAt(k, M4);
        Qn.identity(); S3.set(1, 1, 1); V3.set(root[0], root[1], root[2]); M4.compose(V3, Qn, S3); rot.setMatrixAt(k, M4);
        const mid = [root[0] + dx * 0.7, root[2] + dz * 0.7]; S3.set(1, (root[1] + (door[1] - root[1]) * 0.7) - hAt - 1.5, 1); for (const sd of [-1, 1]) { V3.set(mid[0] + Math.sin(yaw) * 1.6 * sd, hAt, mid[1] + Math.cos(yaw) * 1.6 * sd); M4.compose(V3, Qn, S3); legs.setMatrixAt(l++, M4); }
        k++;
      }
      tunnels.count = rot.count = k; legs.count = l;
      for (const im of [tunnels, rot, legs]) { im.instanceMatrix.needsUpdate = true; im.visible = im.count > 0; }
      return true;
    },
    dispose() { g.dispose(); },
  };
}

// the surfaces' material: markings by kind, weathered by age
function surfaceMaterial(U) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const uvv = attribute('uv', 'vec2'), meta = attribute('sfMeta', 'vec4'), life = attribute('sfLife', 'vec2'), mark = attribute('sfMark', 'vec4');
  const kind = floor(meta.x.add(0.5)), Lr = meta.y, Wd = meta.z, s = uvv.x, d = uvv.y, ad = abs(d), hw = Wd.div(2);
  const alive = step(life.x, U.year).mul(step(U.year, life.y.sub(0.001)));
  const camD = length(cameraPosition.sub(positionLocal));
  m.positionNode = positionLocal.add(vec3(0, clamp(camD.mul(0.0025).sub(0.5), 0, 9).add(kind.toFloat().mul(0.004)), 0)).mul(alive);
  const Pw = positionWorld, n1 = mx_noise_float(Pw.mul(0.08)), n2 = mx_noise_float(Pw.mul(0.9)), n3 = mx_noise_float(vec3(Pw.x.mul(0.02), 0, Pw.z.mul(0.02)));
  const age = clamp(U.year.sub(life.x).div(40), 0, 1);
  // pavements: asphalt dark (greying with age), concrete pale in slabs
  const asphalt = mix(vec3(0.075, 0.075, 0.08), vec3(0.16, 0.16, 0.16), age.mul(0.6)).mul(n2.mul(0.12).add(0.96)).mul(n3.mul(0.1).add(1));
  const slab = step(fract(s.div(7.5)), 0.012).max(step(fract(d.div(5).add(0.5)), 0.02));
  const concrete = mix(vec3(0.3, 0.3, 0.29), vec3(0.24, 0.24, 0.235), age.mul(0.5)).mul(n2.mul(0.1).add(0.96)).mul(n3.mul(0.18).add(1)).mul(float(1).sub(slab.mul(0.3))).mul(hash(floor(s.div(7.5)).add(floor(d.div(5)).mul(31.7))).mul(0.12).add(0.94));
  // the runway's markings: distance from the nearer end, which end, reading direction
  const atA = s.lessThan(Lr.div(2)), e = min(s, Lr.sub(s)), white = vec3(0.82, 0.82, 0.8);
  const keys = step(6, e).mul(step(e, 36)).mul(step(ad, hw.sub(3))).mul(step(fract(ad.add(0.9).div(3.6)), 0.5));
  // the designator: two seven-segment digits 3 m wide and 9 m tall from 48 m in, upright for the pilot landing over them
  const vv = e.sub(48).div(9), rd = select(atA, d, d.negate());
  const digit = (mask, x0) => {
    const uu = rd.sub(x0).div(3), inCell = step(0, uu).mul(step(uu, 1)).mul(step(0, vv)).mul(step(vv, 1));
    const bit = k => mod(floor(mask.div(float(2 ** k))), 2);
    const hz = (y0, y1) => step(0.12, uu).mul(step(uu, 0.88)).mul(step(y0, vv)).mul(step(vv, y1));
    const vt = (u0, u1, y0, y1) => step(u0, uu).mul(step(uu, u1)).mul(step(y0, vv)).mul(step(vv, y1));
    const segs = bit(0).mul(hz(0.89, 1)).add(bit(1).mul(vt(0.78, 1, 0.5, 1))).add(bit(2).mul(vt(0.78, 1, 0, 0.5))).add(bit(3).mul(hz(0, 0.11))).add(bit(4).mul(vt(0, 0.22, 0, 0.5))).add(bit(5).mul(vt(0, 0.22, 0.5, 1))).add(bit(6).mul(hz(0.445, 0.555)));
    return min(segs, 1).mul(inCell);
  };
  const tens = select(atA, mark.x, mark.z), ones = select(atA, mark.y, mark.w);
  const desig = max(digit(tens, -3.75), digit(ones, 0.75));
  const centre = step(ad, 0.45).mul(step(62, e)).mul(step(fract(s.sub(62).div(50)), 0.6));
  const edge = step(hw.sub(1.5), ad).mul(step(ad, hw.sub(0.6)));
  const tdzBar = (e0, n) => step(e0, e).mul(step(e, e0.add(22.5))).mul(step(9, ad)).mul(step(ad, float(9).add(n * 3.3 - 1.5))).mul(step(fract(ad.sub(9).div(3.3)), 0.55));
  const precise = kind.equal(2);
  const tdz = select(precise, max(max(tdzBar(float(150), 3), tdzBar(float(300), 3)), max(max(tdzBar(float(600), 2), tdzBar(float(750), 2)), tdzBar(float(900), 1))), float(0));
  const aim = select(precise, step(400, e).mul(step(e, 450)).mul(step(9, ad)).mul(step(ad, 18)), float(0));
  const paint = max(max(keys, desig), max(max(centre, edge), max(tdz, aim))).mul(float(1).sub(age.mul(0.25)));
  // tyre marks: dark streaks where the main gear touches down and rolls out
  const tyre = step(220, e).mul(step(e, 1100)).mul(smoothstep(1, 3, ad)).mul(smoothstep(9, 5, ad)).mul(smoothstep(0.1, 0.7, mx_noise_float(vec3(Pw.x.mul(0.04), d.mul(1.3), Pw.z.mul(0.04))))).mul(smoothstep(1100, 300, e)).mul(age.mul(0.6).add(0.4));
  let rw = select(kind.equal(1), asphalt, concrete);
  rw = mix(rw, vec3(0.035, 0.035, 0.035), tyre.mul(0.75));
  rw = mix(rw, white, paint.mul(select(kind.equal(1), float(0.85), float(1))));
  // taxiways: asphalt, a yellow centreline, darker shoulders
  const yellow = vec3(0.75, 0.55, 0.06);
  let tw = mix(asphalt, yellow, step(ad, 0.15));
  tw = mix(tw, asphalt.mul(0.8), step(hw.sub(3), ad));
  // aprons: concrete in 5 m slabs, oil stains; cargo aprons darker
  const stain = smoothstep(0.45, 0.8, mx_noise_float(Pw.mul(0.12))).mul(0.25);
  const ap = concrete.mul(float(1).sub(stain)).mul(select(meta.w.greaterThan(0.5), float(0.92), float(1)));
  // the old runway as a promenade: weathered asphalt, grass in the joints, faded centreline
  const crack = step(fract(s.div(15)), 0.02).max(smoothstep(0.62, 0.66, n2));
  const prom = mix(mix(vec3(0.22, 0.22, 0.21), vec3(0.17, 0.25, 0.1), crack.mul(0.8)), white.mul(0.7), centre.mul(0.5));
  let c = select(kind.equal(1).or(kind.equal(2)), rw, select(kind.equal(3), tw, select(kind.equal(4), ap, select(kind.equal(6), select(meta.w.greaterThan(0.5), yellow, yellow), select(kind.equal(5), vec3(0.85, 0.85, 0.82), select(kind.equal(7), concrete.mul(float(0.85).add(step(fract(s.div(0.6)), 0.15).mul(0.1))), prom))))));
  m.colorNode = c;
  // at night, the pools of the apron floodlights on the concrete: masts every 90 m along the landside edge from 20 m in
  // (as lights.js stands them), each lighting a long oval out over the stands; sodium orange until 1990, white after
  const sm = Lr.sub(s).sub(20), kk = floor(sm.div(90).add(0.5)), ds = sm.sub(kk.mul(90)), dl = hw.sub(d.mul(mark.x));
  const pool = exp(ds.mul(ds).div(-2 * 34 * 34).sub(dl.mul(dl).div(2 * 70 * 70))).mul(step(-0.5, kk)).mul(step(kk, Lr.sub(20).div(90)));
  const lamp = select(U.year.lessThan(1990), vec3(1.0, 0.6, 0.28), vec3(0.95, 0.9, 0.8));
  m.emissiveNode = select(kind.equal(4), lamp.mul(pool).mul(smoothstep(0.2, 0.6, U.night)).mul(0.22), vec3(0));
  m.roughnessNode = select(kind.equal(2).or(kind.equal(4)), float(0.8), float(0.9)).sub(paint.mul(0.15));
  return m;
}
function sockMaterial(U) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  // red-orange and white bands along the cone, a flutter that runs down it
  const P = positionLocal, band = step(0.5, fract(P.x.mul(-1).sub(0.15).div(0.72)));
  m.colorNode = mix(vec3(0.85, 0.25, 0.04), vec3(0.9, 0.9, 0.88), band);
  m.positionNode = P.add(vec3(0, sin(time.mul(9).add(P.x.mul(3))).mul(0.05).mul(P.x.negate().sub(0.15)), cos(time.mul(7).add(P.x.mul(2.5))).mul(0.06).mul(P.x.negate().sub(0.15))));
  void U; return m;
}
