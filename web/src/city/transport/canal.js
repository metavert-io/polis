// The industrial canal (planned in the city's worker, after the history): about 1795, from the main river at the edge of
// the town up to a basin inland where the industry is (the economy's heavy works when it has them, else the most reachable
// gentle ground 2.5-6 km out, 10-60 m higher), by the least-cost route over the land (slopes and the town's lots costly,
// so it keeps to the contours and the town's edge), its water as level pounds joined by locks (Daedala canalProfile:
// a flight where the land is steep). Its cut is a layer of the city's ground edits from its year (canalEdits, called by
// edits.js); streets that cross it get a bridge; buildings in its way come down when it is dug. Plain data.
import { leastCostRoute, resample, chaikin, simplifyLine, canalProfile, distToPolyline, segIntersect, bilinear, pointInPolygon } from 'daedala/city';

export const CANAL = { year: 1795, width: 12, water: 5.6, bank: 9.5, lockLength: 26, lockWidth: 5.2, decline: 1935, leisure: 1972, regeneration: 1992 };

export function planCanal(plan, { econ = null, world = null } = {}) {
  if (!world) return [];
  const pack = world.pack, G = pack.grid, net = plan.net, C = plan.site.centre;
  const H = { nx: G.nx, nz: G.nz, dx: G.dx, origin: G.origin, data: pack.height }, h = (x, z) => bilinear(H, x, z);
  const wet = (x, z) => !!world.waterAt(x, z).kind;
  // a coarse cost grid (as the city's routes use): 40 m cells, water marked, the 1800 town's lots dear
  const f = Math.max(1, Math.round(40 / G.dx)), cx = Math.floor(G.nx / f), cz = Math.floor(G.nz / f);
  const coarse = { nx: cx, nz: cz, dx: G.dx * f, origin: G.origin, data: new Float32Array(cx * cz) }, water = { ...coarse, data: new Float32Array(cx * cz) }, cost = { ...coarse, data: new Float32Array(cx * cz) };
  for (let k = 0; k < cz; k++) for (let i = 0; i < cx; i++) { let s = 0, w = 0; for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) { const j = (k * f + b) * G.nx + i * f + a; s += pack.height[j]; if (pack.fields.water[j]) w++; } coarse.data[k * cx + i] = s / (f * f); water.data[k * cx + i] = w / (f * f) > 0.4 ? 1 : 0; }
  const lotCell = new Map(); for (const l of plan.lots) { if (l.from > 1800) continue; const i = Math.floor((l.cx - G.origin[0]) / coarse.dx), k = Math.floor((l.cz - G.origin[1]) / coarse.dx); lotCell.set(k * cx + i, (lotCell.get(k * cx + i) ?? 0) + 1); }
  for (const [j, c] of lotCell) cost.data[j] = Math.min(40, c * 4);
  // streets of any year are dear too (the town grows over the land later: a canal kept clear of its streets keeps clear of
  // what is built along them); crossing one is cheap enough, running along one is not
  { const ec = new Map(); for (const e of net.edges()) { if (net.attr[e].kind < 1) continue; const mx = (net.x[net.a[e]] + net.x[net.b[e]]) / 2, mz = (net.z[net.a[e]] + net.z[net.b[e]]) / 2, i = Math.floor((mx - G.origin[0]) / coarse.dx), k = Math.floor((mz - G.origin[1]) / coarse.dx); ec.set(k * cx + i, (ec.get(k * cx + i) ?? 0) + net.length(e)); }
    for (const [j, L] of ec) cost.data[j] = Math.min(60, cost.data[j] + L / 12); }
  // the economy's works on their lots are dearer still (the canal goes round the shipyard, the warehouses and the docks rather than
  // through them: it took the shipyard's sheds in 1795, and the yard never stood again); not the heavy works it is dug to
  // serve, which are its targets
  try {
    const all = typeof econ?.sites === 'function' ? econ.sites() : [];
    for (const st of all) {
      if (!st.lot || ['mine', 'quarry', 'brickworks', 'mill', 'foundry', 'factory', 'sawmill'].includes(st.kind)) continue;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const q of st.lot) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
      for (let k = Math.max(0, Math.floor((z0 - 20 - G.origin[1]) / coarse.dx)); k <= Math.min(cz - 1, Math.floor((z1 + 20 - G.origin[1]) / coarse.dx)); k++) for (let i = Math.max(0, Math.floor((x0 - 20 - G.origin[0]) / coarse.dx)); i <= Math.min(cx - 1, Math.floor((x1 + 20 - G.origin[0]) / coarse.dx)); i++) {
        const px = G.origin[0] + (i + 0.5) * coarse.dx, pz = G.origin[1] + (k + 0.5) * coarse.dx;
        if (pointInPolygon(px, pz, st.lot) || distToPolyline(px, pz, st.lot, true).d < 30) cost.data[k * cx + i] = Math.max(cost.data[k * cx + i], 80);
      }
    }
  } catch (e) { console.warn('canal: the works\' lots', e); }
  // the river: the main one's points near the town (where the canal leaves it)
  const river = (pack.rivers ?? []).find(r => r.id === pack.flood?.river) ?? (pack.rivers ?? []).slice().sort((a, b) => b.order - a.order)[0];
  if (!river) return [];
  const rpts = []; for (let i = 0; i < river.points.length; i += 3) { const x = river.points[i], z = river.points[i + 2]; if (Math.hypot(x - C[0], z - C[1]) < 2600) rpts.push([x, river.points[i + 1], z]); }
  if (!rpts.length) return [];
  // the target: the economy's heavy works open about 1800 if any; else candidates round the town
  const targets = [];
  try { const sites = typeof econ?.sites === 'function' ? econ.sites() : Array.isArray(econ?.sites) ? econ.sites : []; for (const s of sites) if (['mine', 'quarry', 'brickworks', 'mill', 'foundry', 'factory', 'sawmill'].includes(s.kind) && s.from <= 1830 && (s.to ?? 1e9) > 1800 && s.pos) targets.push({ p: s.pos, econ: s.id }); } catch (e) { void e; }
  for (let a = 0; a < 16; a++) for (const r of [2400, 3100, 3900]) { const ang = a / 16 * Math.PI * 2, p = [C[0] + Math.cos(ang) * r, C[1] + Math.sin(ang) * r]; targets.push({ p }); }
  let best = null;
  for (const t of targets) {
    const [x, z] = t.p; if (wet(x, z)) continue;
    const ht = h(x, z), sl = world.sample('slope', x, z); if (sl > 0.06) continue;
    // the river point to start from: the nearest one to the target that is near the town
    const s = rpts.reduce((b, p) => (Math.hypot(p[0] - x, p[2] - z) < Math.hypot(b[0] - x, b[2] - z) ? p : b), rpts[0]);
    const rise = ht - s[1]; if (rise < 10 || rise > 60) continue;
    // start on the bank, a little off the river toward the target
    const d = [x - s[0], z - s[2]], dl = Math.hypot(...d); let st = [s[0], s[2]]; for (let k = 0; k < 60 && wet(st[0], st[1]); k++) st = [st[0] + d[0] / dl * 5, st[1] + d[1] / dl * 5];
    if (Math.hypot(x - st[0], z - st[1]) < 2000) continue;
    const r = leastCostRoute(coarse, st, [x, z], { reach: 3, maxGrade: 0.04, slopeWeight: 60, steepCost: 10, water, bridgeCost: 50, cost });
    if (!r.ok) continue;
    // (a canal by the town's edge is one people see: the route's nearest approach to the centre counts)
    let near = Infinity; for (const p of r.points) near = Math.min(near, Math.hypot(p[0] - C[0], p[1] - C[1]));
    const score = r.cost / Math.hypot(x - st[0], z - st[1]) - (t.econ ? 5 : 0) - rise * 0.01 + Math.max(0, near - 900) / 400 + Math.hypot(x - C[0], z - C[1]) / 3000;
    if (!best || score < best.score) best = { score, r, start: st, river: s, target: [x, z], econ: t.econ };
  }
  if (!best) return [];
  const pts = resample(chaikin(simplifyLine(best.r.points, coarse.dx * 0.5), 3), 10);
  const prof = canalProfile(pts, (x, z) => h(x, z), { start: best.river[1] + 0.4, depth: 1.6, maxRise: 3.2, minPound: 50, lockLength: CANAL.lockLength });
  // streets crossing it: a bridge each (the ground under the street left alone)
  const bridges = [];
  for (const e of net.edges()) {
    const a = net.attr[e]; if (a.kind < 1 || (a.until ?? 1e9) <= CANAL.year) continue;
    const A = [net.x[net.a[e]], net.z[net.a[e]]], B = [net.x[net.b[e]], net.z[net.b[e]]];
    if (distToPolyline((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, pts).d > net.length(e) + 20) continue;
    for (let i = 0; i + 1 < pts.length; i++) { const q = segIntersect(A, B, pts[i], pts[i + 1]); if (q) bridges.push({ x: q.x, z: q.z, i, half: (a.width ?? 9) / 2, yaw: Math.atan2(B[1] - A[1], B[0] - A[0]), year: Math.max(CANAL.year, a.year ?? 0), level: prof.level[i] }); }
  }
  // buildings in its way come down when it is dug (or are never built)
  let cleared = 0;
  for (const b of plan.buildings) {
    if (!b.lot || (b.died ?? 1e9) <= CANAL.year) continue;
    if (b.lot.some(p => distToPolyline(p[0], p[1], pts).d < CANAL.bank + 2)) { b.died = Math.max(b.born, CANAL.year); if (b.born >= CANAL.year) b.died = b.born; cleared++; }
  }
  return [{ id: 'C1', name: 'The canal', from: CANAL.year, to: 1e9, path: pts.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]), level: prof.level.map(v => Math.round(v * 100) / 100), s: prof.s, width: CANAL.width, water: CANAL.water, bank: CANAL.bank, towpath: 'right',
    pounds: prof.pounds, locks: prof.locks.map(l => ({ ...l, length: CANAL.lockLength, width: CANAL.lockWidth })), ends: [pts[0], pts[pts.length - 1]], rise: Math.round(prof.rise * 10) / 10, length: Math.round(prof.length), bridges, econ: best.econ ?? null, cleared,
    decline: CANAL.decline, leisure: CANAL.leisure, regeneration: CANAL.regeneration }];
}

// the canal's cut as layers of the city's ground edits from its year: the bed 2 m below the water in the channel, the
// banks and towpath 0.8 m above it, battered back to the land at 1 in 1.5; bridges keep their streets' ground
export function canalEdits(plan, { n, dx, origin, baseHeight }) {
  const out = [];
  for (const c of plan.transport?.canals ?? []) {
    const L = { map: new Map(), year: c.from };
    const pts = c.path, half = c.bank, reachMax = half + 40;
    // the banks stand at the higher pound's level along a lock and a little either side (a lock is cut into the rise)
    const bankLv = c.level.map((_, i) => { let m = c.level[i]; for (let j = Math.max(0, i - 4); j <= Math.min(c.level.length - 1, i + 4); j++) m = Math.max(m, c.level[j]); return m; });
    const cellOf = (x, z) => [Math.floor((x - origin[0]) / dx), Math.floor((z - origin[1]) / dx)];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], lv = Math.min(c.level[i], c.level[i + 1]);
      const [i0, k0] = cellOf(Math.min(a[0], b[0]) - reachMax, Math.min(a[1], b[1]) - reachMax), [i1, k1] = cellOf(Math.max(a[0], b[0]) + reachMax, Math.max(a[1], b[1]) + reachMax);
      const L0 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let ii = Math.max(0, i0); ii <= Math.min(n - 1, i1); ii++) {
        const x = origin[0] + (ii + 0.5) * dx, z = origin[1] + (k + 0.5) * dx;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (L0 * L0))), px = a[0] + (b[0] - a[0]) * t, pz = a[1] + (b[1] - a[1]) * t, d = Math.hypot(x - px, z - pz);
        if (d > reachMax) continue;
        if (c.bridges.some(br => Math.hypot(x - br.x, z - br.z) < br.half + 1.5)) continue;
        const g = baseHeight(x, z), bank = Math.max(bankLv[i], bankLv[i + 1]) + 0.8;
        // (along a lock its bank is built up 7 m wider: the ground's 6 m cells would otherwise miss the narrow flat beside the
        // chamber, and its walls would stand above the land at the lower end)
        const flat = bank > lv + 1.2 ? half + 7 : half;
        let target, w = 1;
        if (d < c.water + 0.6) target = lv - 2.0;
        else if (d < flat) target = bank;
        else { const off = (d - flat) / 1.5; target = g > bank ? Math.min(g, bank + off) : Math.max(g, bank - off); if (Math.abs(target - g) < 0.05) continue; w = 1; }
        const j = k * n + ii, o = L.map.get(j);
        // where segments overlap: the deepest channel, else the bank
        if (!o || (d < c.water + 0.6 ? target < o[0] : o[0] > lv - 1 && target > o[0] && d < flat)) L.map.set(j, [target, w]);
      }
    }
    out.push(L);
  }
  return out;
}
