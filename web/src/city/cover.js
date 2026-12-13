// The city's land cover in a year, for the world's terrain to draw (fields and hedgerows, gardens, parks): a Uint8 grid of
// 10 m cells round the town (its landCover). Runs in the city's worker.
//   0 none (the world's own cover: wild land, woods, water; woodlots inside the farmland too)
//   1 field (arable: flat, fertile ground in the farmland round the town)
//   2 pasture (the farmland's steeper or poorer ground)
//   3 garden (house plots round their houses)
//   4 yard (the courtyards and back yards of blocks and terraces)
//   5 park
//   6 square (paved)
//   7 built (a building stands on it)
//   8 street
// The farmland grows with the town: round the village's houses and fields, a ring round the walled town, and beyond the
// edge of the 19th- and 20th-century city, never on what the town has built. It is a patchwork of plots on a turned, warped
// grid; a fifth or so of it stays wooded (code 0, for the world's trees): steep ground, thin soil, the streams' banks,
// hilltop copses and some whole plots.
import { pointInPolygon, distToSegment } from 'daedala/city';
import { airCover } from './air/ground.js';
export const COVER = ['none', 'field', 'pasture', 'garden', 'yard', 'park', 'square', 'built', 'street'];

export function landCoverAt(plan, footprints, year, { world }) {
  const C = plan.site.centre, R = 6000, dx = 10, n = Math.ceil(2 * R / dx), origin = [C[0] - R, C[1] - R], data = new Uint8Array(n * n);
  const centre = (i, k) => [origin[0] + (i + 0.5) * dx, origin[1] + (k + 0.5) * dx];
  const box = (poly, pad = 0) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } return [Math.max(0, Math.floor((x0 - pad - origin[0]) / dx)), Math.max(0, Math.floor((z0 - pad - origin[1]) / dx)), Math.min(n - 1, Math.floor((x1 + pad - origin[0]) / dx)), Math.min(n - 1, Math.floor((z1 + pad - origin[1]) / dx))]; };
  const fill = (poly, code, over = () => true) => { const [i0, k0, i1, k1] = box(poly); for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const p = centre(i, k), j = k * n + i; if (over(data[j]) && pointInPolygon(p[0], p[1], poly)) data[j] = code; } };
  const standing = (b, d) => b <= year && year < (d ?? 1e9);
  // the farmland's reach in this year: the village's discs, then rings round the town as it grows
  const Rw = Math.max(...(plan.walls?.ring ?? [C]).map(p => Math.hypot(p[0] - C[0], p[1] - C[1])));
  const discs = [[C, 520]], fields = plan.village?.fields ?? [];
  for (const f of fields) discs.push([[f.x, f.z], 280]);
  if (year >= 1300) discs.push([C, Rw + 800]);
  if (year >= 1780) discs.push([C, Rw + 800 + Math.min(1, (year - 1780) / 120) * 2000]);
  if (year >= 1900) discs.push([C, Rw + 2800 + Math.min(1, (year - 1900) / 120) * 2200]);
  const F = world.pack.fields, g = world.pack.grid;
  // the farmland's plots: a turned grid (the valley's angle) warped a little, each plot a field, a pasture or a wood;
  // woods kept where farming is poor (steep ground, thin soil), along the streams, on the hilltops, and a share of plots
  const ang = plan.gridAngle ?? 0.3, ca = Math.cos(ang), sa = Math.sin(ang);
  const vn = (x, z) => { const i = Math.floor(x), k = Math.floor(z), fx = x - i, fz = z - k, h = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); }, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz); return (h(i, k) * (1 - sx) + h(i + 1, k) * sx) * (1 - sz) + (h(i, k + 1) * (1 - sx) + h(i + 1, k + 1) * sx) * sz; };
  const hh = (a, b, c = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); };
  // the ground's height round each cell (a hilltop stands above it): a box mean of the pack's height over about 300 m
  const rr = Math.max(2, Math.round(300 / g.dx)), meanH = (() => { const H = world.pack.height, nx = g.nx, nz = g.nz, a = new Float32Array(H.length), b = new Float32Array(H.length);
    for (let k = 0; k < nz; k++) { let t = 0; const row = k * nx; for (let i = -rr; i <= rr; i++) t += H[row + Math.max(0, Math.min(nx - 1, i))]; for (let i = 0; i < nx; i++) { a[row + i] = t / (2 * rr + 1); t += H[row + Math.min(nx - 1, i + rr + 1)] - H[row + Math.max(0, i - rr)]; } }
    for (let i = 0; i < nx; i++) { let t = 0; for (let k = -rr; k <= rr; k++) t += a[Math.max(0, Math.min(nz - 1, k)) * nx + i]; for (let k = 0; k < nz; k++) { b[k * nx + i] = t / (2 * rr + 1); t += a[Math.min(nz - 1, k + rr + 1) * nx + i] - a[Math.max(0, k - rr) * nx + i]; } }
    return b; })();
  const PW = 140, PD = 95;   // a plot's size (m) along and across the grid
  const stats = { farmed: 0, wood: 0 };
  for (const [c, r] of discs) {
    const [i0, k0, i1, k1] = box([[c[0] - r, c[1] - r], [c[0] + r, c[1] + r]]);
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const j = k * n + i; if (data[j] || data[j] === 255) continue;
      const p = centre(i, k), d = Math.hypot(p[0] - c[0], p[1] - c[1]); if (d > r) continue;
      // a ragged edge: the wood comes and goes
      if (d > r * 0.85 && ((i * 73856093) ^ (k * 19349663)) % 7 < 3) continue;
      const gi = Math.min(g.nx - 1, Math.max(0, Math.floor((p[0] - g.origin[0]) / g.dx))), gk = Math.min(g.nz - 1, Math.max(0, Math.floor((p[1] - g.origin[1]) / g.dx))), q = gk * g.nx + gi;
      if (F.water[q] || F.slope[q] > 0.3) continue;   // (too steep to farm: the world's own cover, not a woodlot)
      // the plot this cell is in (its own warp, so boundaries wander like hedges)
      const u = p[0] * ca + p[1] * sa + (vn(p[0] / 260, p[1] / 260) - 0.5) * 60, v = -p[0] * sa + p[1] * ca + (vn(p[0] / 260 + 7.3, p[1] / 260) - 0.5) * 60;
      const pu = Math.floor(u / PW), pv = Math.floor(v / PD), plot = hh(pu, pv), plot2 = hh(pu, pv, 1);
      const slope = F.slope[q], fert = F.fertility[q], river = F.riverDist?.[q] ?? 1e9, top = world.pack.height[q] - meanH[q];
      // woods: steep or poor ground, a strip along the streams, hilltop copses, and about one plot in seven
      const steep = slope > 0.19 + (vn(p[0] / 90, p[1] / 90) - 0.5) * 0.06, poor = fert < 0.17, stream = river < 18 + vn(p[0] / 40, p[1] / 40) * 22 && (F.discharge?.[q] ?? 1) > 0.05;
      const hill = top > 14 + vn(p[0] / 120 + 3.1, p[1] / 120) * 8, plotWood = plot < 0.17 || (plot < 0.24 && (slope > 0.11 || fert < 0.32));
      if (steep || poor || stream || hill || plotWood) { data[j] = 255; stats.wood++; continue; }
      // fields and pasture by plot (the patchwork), pasture more on steeper or poorer plots
      data[j] = plot2 < (slope < 0.1 && fert > 0.35 ? 0.62 : 0.3) ? 1 : 2; stats.farmed++;
    }
  }
  for (let j = 0; j < data.length; j++) if (data[j] === 255) data[j] = 0;
  // what the town has made: lots as gardens or yards, then parks, squares, buildings and streets over them
  const byLot = new Map(); for (const b of plan.buildings) if (b.lot0 !== undefined && standing(b.born, b.died)) byLot.set(b.lot0, true);
  for (const l of plan.lots ?? []) {
    if (l.from > year || (l.until ?? 1e9) <= year || !byLot.has(l.id)) continue;
    fill(l.poly, l.layer === 'suburb' || l.layer === 'edge' ? 3 : 4);
  }
  for (const b of plan.buildings) if (b.village && standing(b.born, b.died)) fill(b.lot, 3);
  for (const q of plan.insides ?? []) if (q.year <= year) fill(q.poly, 4);
  for (const p of plan.parks) if (p.year <= year) fill(p.poly, 5);
  for (const s of plan.squares) if (s.year <= year) fill(s.poly, 6);
  for (const c of plan.economy?.cover ?? []) if (c.from <= year && year < c.to) fill(c.poly, c.code);   // pits, heaps, clearings, yards
  for (const c of (plan.airCover ??= airCover(plan.air))) if (c.from <= year && year < c.to) fill(c.poly, c.code);   // the fields' grass, runways, aprons
  for (const f of footprints) if (standing(f.born, f.died)) fill(f.poly, 7);
  const net = plan.net;
  for (const e of net.edges()) {
    const a = net.attr[e]; if (a.bridge || !standing(a.year ?? 0, a.until)) continue;
    const A = [net.x[net.a[e]], net.z[net.a[e]]], B = [net.x[net.b[e]], net.z[net.b[e]]], r = Math.max(1.5, a.width / 2);
    const [i0, k0, i1, k1] = box([A, B], r);
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const p = centre(i, k); if (distToSegment(p[0], p[1], A, B).d <= r) data[k * n + i] = 8; }
  }
  // the railway's verges (outside its tunnels), the station's surroundings and the canal's banks and towpath kept clear of
  // trees from their years (pasture where the world would grow a wood): trains and boats in the open, not lost in a wood
  const clear = (A, B, r) => {
    const [i0, k0, i1, k1] = box([A, B], r);
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const j = k * n + i; if (data[j] !== 0) continue; const p = centre(i, k); if (distToSegment(p[0], p[1], A, B).d <= r && !world.waterAt(p[0], p[1]).kind) data[j] = 2; }
  };
  for (const rl of plan.rails ?? []) { if ((rl.year ?? 0) > year) continue; for (let q = 0; q + 1 < rl.pts.length; q++) if ((rl.kind?.[q] ?? 0) !== 2 && (rl.kind?.[q + 1] ?? 0) !== 2) clear(rl.pts[q], rl.pts[q + 1], 14); }
  if (plan.station && Math.min(...(plan.rails ?? []).map(r => r.year ?? 1e9)) <= year) clear(plan.station, plan.station, 160);
  for (const c of plan.transport?.canals ?? []) { if ((c.from ?? 0) > year || (c.to ?? 1e9) <= year) continue; for (let q = 0; q + 1 < c.path.length; q++) clear(c.path[q], c.path[q + 1], (c.width ?? 8) / 2 + 14); }
  return { grid: { nx: n, nz: n, dx, origin, data }, codes: COVER, year, woodShare: +(stats.wood / Math.max(1, stats.wood + stats.farmed)).toFixed(3) };
}
