// Streets as draped ribbons: one per network edge, mitred where a street bends so nothing gaps, a disc at every junction,
// kerbs and pavements along town streets (stopping short of junctions); highways along their own graded heights; squares
// paved, parks grassed. Each vertex carries road = [kind, built, until, paved], roadOld (old-town setts) and roadW.
// (Runs in the city's worker: chunked plain arrays out, so the camera culls the streets chunk by chunk.)
import { earClip, pointInPolygon, minAreaRect, clipHalfPlane, signedArea } from 'daedala/city';
import { KIND } from './plan.js';
import { CH, BOX } from './consts.js';

const SIDEWALK = [0, 2.6, 4.2, 0];
const LIFT = [0.06, 0.09, 0.11, 0.13];

export function buildRoadArrays(plan, { ground, inOld }) {
  let net = plan.net; const C = plan.site.centre, cs = 2 * BOX / CH;
  const chunks = Array.from({ length: CH * CH }, () => ({ P: [], UV: [], RD: [], OLD: [], RW: [], I: [] }));
  let cur = chunks[0];
  const use = (x, z) => { const i = Math.max(0, Math.min(CH - 1, Math.floor((x - C[0] + BOX) / cs))), k = Math.max(0, Math.min(CH - 1, Math.floor((z - C[1] + BOX) / cs))); cur = chunks[k * CH + i]; };
  const vert = (x, y, z, u, v, road, old, w) => { cur.P.push(x, y, z); cur.UV.push(u, v); cur.RD.push(...road); cur.OLD.push(old); cur.RW.push(w); return cur.P.length / 3 - 1; };
  const quad = (a, b, c, d) => cur.I.push(a, b, c, a, c, d);
  const half = a => Math.max(1.2, a.width / 2 - (SIDEWALK[a.kind] ?? 0));
  const roadOf = a => [a.kind, a.year ?? 0, a.until ?? 1e9, a.paved ?? (a.kind === KIND.path ? 1e9 : a.kind >= KIND.main ? a.year + 30 : a.year + 60)];
  // the mitre where a street bends at a node of degree two: the offset (from the node) of the left side, for travel from tIn
  // to tOut, scaled so its component along each edge's left normal is exactly one
  const mitre = (tIn, tOut) => {
    const n1 = [-tIn[1], tIn[0]], n2 = [-tOut[1], tOut[0]]; let m = [n1[0] + n2[0], n1[1] + n2[1]]; const ml = Math.hypot(...m);
    if (ml < 1e-6) return null; m = [m[0] / ml, m[1] / ml];
    const c = m[0] * n1[0] + m[1] * n1[1]; return c < 0.4 ? null : [m[0] / c, m[1] / c];
  };
  const otherAt = (n, e) => { const adj = net.adj[n].filter(f => !net.attr[f].bridge); if (adj.length !== 2) return -1; const f = adj[0] === e ? adj[1] : adj[0]; return Math.abs(net.attr[f].width - net.attr[e].width) > 0.5 ? -1 : f; };
  const away = (g, n) => { const o = net.other(g, n), L = net.length(g) || 1; return [(net.x[o] - net.x[n]) / L, (net.z[o] - net.z[n]) / L]; };
  let u0 = 0;
  for (net of [plan.net, plan.fire?.lostNet].filter(Boolean)) {   // and the old town's lanes the great fire took, until they are cleared
  for (const e of net.edges()) {
    const a = net.attr[e]; if (a.bridge) continue;
    const na = net.a[e], nb = net.b[e], ax = net.x[na], az = net.z[na], bx = net.x[nb], bz = net.z[nb], L = net.length(e); if (L < 0.2) continue;
    use((ax + bx) / 2, (az + bz) / 2);
    const t = [(bx - ax) / L, (bz - az) / L], nl = [-t[1], t[0]], hw = half(a), road = roadOf(a), old = inOld(ax, az) ? 1 : 0, lift = LIFT[a.kind] ?? 0.1;
    const fa = otherAt(na, e), fb = otherAt(nb, e);
    const oa = (fa >= 0 && mitre(away(fa, na).map(v => -v), t)) || nl, ob = (fb >= 0 && mitre(t, away(fb, nb))) || nl;
    const steps = Math.max(1, Math.ceil(L / 7)), left = [], right = [];
    for (let k = 0; k <= steps; k++) {
      const s = k / steps, cx = ax + (bx - ax) * s, cz = az + (bz - az) * s, o = [oa[0] + (ob[0] - oa[0]) * s, oa[1] + (ob[1] - oa[1]) * s];
      const lx = cx + o[0] * hw, lz = cz + o[1] * hw, rx = cx - o[0] * hw, rz = cz - o[1] * hw;
      left.push(vert(lx, ground(lx, lz) + lift, lz, u0 + s * L, 0, road, old, hw * 2));
      right.push(vert(rx, ground(rx, rz) + lift, rz, u0 + s * L, 1, road, old, hw * 2));
    }
    // (left_k, left_k+1, right_k+1, right_k) faces up
    for (let k = 0; k < steps; k++) quad(left[k], left[k + 1], right[k + 1], right[k]);
    // pavements and kerbs (town streets), cut short at junctions
    // (town pavements run on under the fronts of the houses: the lots start 0.9 m past the street's width)
    const sw = (SIDEWALK[a.kind] ?? 0) + (a.suburb || old ? 0 : 0.95);
    if (sw > 0 && !a.suburb) {
      const cutA = net.degree(na) > 2 ? hw * 1.6 + sw : 0, cutB = net.degree(nb) > 2 ? hw * 1.6 + sw : 0;
      if (L - cutA - cutB > 1) {
        const pave = [9, Math.max(a.year ?? 0, 1780), a.until ?? 1e9, 0], kerb = [10, Math.max(a.year ?? 0, 1780), a.until ?? 1e9, 0];
        for (const side of [1, -1]) {
          const st2 = Math.max(1, Math.ceil((L - cutA - cutB) / 7)), inner = [], outer = [], kb = [];
          for (let k = 0; k <= st2; k++) {
            const s = (cutA + (L - cutA - cutB) * k / st2) / L, cx = ax + (bx - ax) * s, cz = az + (bz - az) * s, o = [oa[0] + (ob[0] - oa[0]) * s, oa[1] + (ob[1] - oa[1]) * s];
            const ix = cx + o[0] * hw * side, iz = cz + o[1] * hw * side, ox = cx + o[0] * (hw + sw) * side, oz = cz + o[1] * (hw + sw) * side, gi = ground(ix, iz);
            inner.push(vert(ix, gi + lift + 0.15, iz, u0 + s * L, 0, pave, old, sw)); outer.push(vert(ox, ground(ox, oz) + lift + 0.15, oz, u0 + s * L, 1, pave, old, sw));
            kb.push([vert(ix, gi + lift - 0.05, iz, u0 + s * L, 0, kerb, old, 0.2), vert(ix, gi + lift + 0.15, iz, u0 + s * L, 1, kerb, old, 0.2)]);
          }
          for (let k = 0; k < st2; k++) {
            if (side > 0) { quad(outer[k], outer[k + 1], inner[k + 1], inner[k]); quad(kb[k][0], kb[k][1], kb[k + 1][1], kb[k + 1][0]); }
            else { quad(inner[k], inner[k + 1], outer[k + 1], outer[k]); quad(kb[k][0], kb[k + 1][0], kb[k + 1][1], kb[k][1]); }
          }
        }
      }
    }
    u0 += L + 3.7;
  }
  // junction discs
  for (const n of net.nodes()) {
    const es = net.adj[n].filter(f => !net.attr[f].bridge && net.attr[f].kind >= KIND.local); if (es.length < 3) continue;
    let k = 0, best = es[0], built = 1e9, until = 0, paved = 1e9;
    for (const f of es) { const a = net.attr[f]; if (a.kind > net.attr[best].kind || (a.kind === net.attr[best].kind && a.width > net.attr[best].width)) best = f; built = Math.min(built, a.year ?? 0); until = Math.max(until, a.until ?? 1e9); }
    // (a disc only once its streets are paved: on dirt roads it would show as a round patch)
    use(net.x[n], net.z[n]);
    const a = net.attr[best], r = half(a) * 1.18, road = [a.kind, Math.max(built, roadOf(a)[3]), until, roadOf(a)[3]], old = inOld(net.x[n], net.z[n]) ? 1 : 0, lift = (LIFT[a.kind] ?? 0.1) + 0.005;
    // (width 0: no markings on a junction)
    const c = vert(net.x[n], ground(net.x[n], net.z[n]) + lift, net.z[n], 0, 0.5, road, old, 0), ring = [];
    for (k = 0; k < 12; k++) { const ang = k / 12 * Math.PI * 2, x = net.x[n] + Math.cos(ang) * r, z = net.z[n] + Math.sin(ang) * r; ring.push(vert(x, ground(x, z) + lift, z, 0, 0.5, road, old, 0)); }
    for (k = 0; k < 12; k++) cur.I.push(c, ring[(k + 1) % 12], ring[k]);
  }
  }   // (the networks)
  // highways on their own graded heights (bridges and tunnels are drawn elsewhere)
  for (const h of plan.highways) {
    const road = [KIND.highway, h.year, 1e9, h.year], hw = 12.5;
    let u = 0;
    const side = i => { const p = h.pts[i], q = h.pts[Math.min(h.pts.length - 1, i + 1)], o = h.pts[Math.max(0, i - 1)], tx = q[0] - o[0], tz = q[1] - o[1], tl = Math.hypot(tx, tz) || 1; return [p, -tz / tl, tx / tl, h.road[i] + 0.15]; };
    for (let i = 1; i < h.pts.length; i++) {
      const du = Math.hypot(h.pts[i][0] - h.pts[i - 1][0], h.pts[i][1] - h.pts[i - 1][1]);
      if (h.kind[i] === 0 && h.kind[i - 1] === 0) {
        const [p0, nx0, nz0, y0] = side(i - 1), [p1, nx1, nz1, y1] = side(i); use((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
        const l0 = vert(p0[0] + nx0 * hw, y0, p0[1] + nz0 * hw, u, 0, road, 0, hw * 2), r0 = vert(p0[0] - nx0 * hw, y0, p0[1] - nz0 * hw, u, 1, road, 0, hw * 2);
        const l1 = vert(p1[0] + nx1 * hw, y1, p1[1] + nz1 * hw, u + du, 0, road, 0, hw * 2), r1 = vert(p1[0] - nx1 * hw, y1, p1[1] - nz1 * hw, u + du, 1, road, 0, hw * 2);
        quad(l0, l1, r1, r0);
      }
      u += du;
    }
  }
  // the old town's ground inside the wall, cobbled from when its streets were paved: a draped grid of 4 m cells
  const ring = plan.walls?.ring;
  if (ring) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const cs4 = 4, road = [12, 1300, 1e9, 1390], idx = new Map();
    for (let z = z0; z < z1; z += cs4) for (let x = x0; x < x1; x += cs4) {
      if (!pointInPolygon(x + cs4 / 2, z + cs4 / 2, ring)) continue;
      use(x, z);
      const key = c => `${cur === chunks[0] ? 0 : chunks.indexOf(cur)}:${c[0]},${c[1]}`;
      const v = (xx, zz) => { const k = key([xx, zz]); let i = idx.get(k); if (i === undefined) { i = vert(xx, ground(xx, zz) + 0.03, zz, xx, zz, road, 1, 4); idx.set(k, i); } return i; };
      const a0 = v(x, z), b0 = v(x + cs4, z), c0 = v(x + cs4, z + cs4), d0 = v(x, z + cs4);
      cur.I.push(a0, c0, b0, a0, d0, c0);
    }
  }
  // the port's made ground behind the quays: setts from when its quay was built
  for (const pl of plan.portLand ?? []) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of pl.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const q = plan.quays.find(qq => qq.top === pl.top) ?? plan.quays[0], yr = q?.year ?? 1870, road = [12, yr, 1e9, yr];
    for (let z = z0; z < z1; z += 4) for (let x = x0; x < x1; x += 4) {
      if (!pointInPolygon(x + 2, z + 2, pl.poly)) continue;
      use(x, z);
      const a0 = vert(x, ground(x, z) + 0.05, z, x, z, road, 1, 4), b0 = vert(x + 4, ground(x + 4, z) + 0.05, z, x + 4, z, road, 1, 4), c0 = vert(x + 4, ground(x + 4, z + 4) + 0.05, z + 4, x + 4, z + 4, road, 1, 4), d0 = vert(x, ground(x, z + 4) + 0.05, z + 4, x, z + 4, road, 1, 4);
      cur.I.push(a0, c0, b0, a0, d0, c0);
    }
  }
  // squares (paved) and parks (grass) draped on the ground
  for (const sq of plan.squares) {
    use(sq.poly[0][0], sq.poly[0][1]);
    const pave = [12, sq.year, 1e9, sq.year], base = cur.P.length / 3;
    for (const p of sq.poly) vert(p[0], ground(p[0], p[1]) + 0.14, p[1], p[0], p[1], pave, 1, 4);
    for (const [i, j, k] of earClip(sq.poly)) cur.I.push(base + i, base + k, base + j);
  }
  for (const pk of plan.parks) {
    use(pk.poly[0][0], pk.poly[0][1]);
    const lawn = [11, pk.year, 1e9, 0], box = minAreaRect(pk.poly), cs = 6;
    // (the outline in the box's own frame, for clipping the cells along the edge to it)
    const local = pk.poly.map(p => { const dx = p[0] - box.cx, dz = p[1] - box.cz; return [dx * box.ux + dz * box.uz, -dx * box.uz + dz * box.ux]; });
    const world = ([a, b]) => [box.cx + box.ux * a - box.uz * b, box.cz + box.uz * a + box.ux * b];
    // (a little over the old town's cobbles, which lie at 0.05: a churchyard sits among them)
    const V = p => vert(p[0], ground(p[0], p[1]) + 0.08, p[1], p[0], p[1], lawn, 0, 6);
    for (let s = -box.hl; s < box.hl; s += cs) for (let d = -box.hw; d < box.hw; d += cs) {
      const pts = [[s, d], [s + cs, d], [s + cs, d + cs], [s, d + cs]].map(world);
      if (pts.every(p => pointInPolygon(p[0], p[1], pk.poly))) { const vs = pts.map(V); cur.I.push(vs[0], vs[2], vs[1], vs[0], vs[3], vs[2]); continue; }
      // a cell on the edge: the outline clipped to it, so the lawn ends on the park's own line (not in 6 m steps)
      let q = clipHalfPlane(local, -1, 0, -s); q = clipHalfPlane(q, 1, 0, s + cs); q = clipHalfPlane(q, 0, -1, -d); q = clipHalfPlane(q, 0, 1, d + cs);
      if (q.length < 3 || Math.abs(signedArea(q)) < 0.5) continue;
      const w = q.map(world), vs = w.map(V);
      for (const [i, j, k] of earClip(w)) { const A = w[i], B = w[j], C = w[k], cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); cur.I.push(...(cr < 0 ? [vs[i], vs[j], vs[k]] : [vs[i], vs[k], vs[j]])); }
    }
  }
  let verts = 0, tris = 0;
  const out = chunks.map(c => {
    if (!c.I.length) return null;
    verts += c.P.length / 3; tris += c.I.length / 3;
    return { position: new Float32Array(c.P), uv: new Float32Array(c.UV), road: new Float32Array(c.RD), roadOld: new Float32Array(c.OLD), roadW: new Float32Array(c.RW), index: new Uint32Array(c.I) };
  });
  return { chunks: out, verts, tris };
}
