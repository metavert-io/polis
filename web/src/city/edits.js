// The city's changes to the ground (its groundEdits): levelled under streets, squares, quays and buildings (the
// fine detail gone), and the railway's and ring road's beds at their graded heights with cuttings and embankments battered
// at 1 in 1.5. Those two appear only once built: the edits are layered by year and editsVersion changes when a layer does.
// And the flood's obstacles: buildings and walls standing in a year, as heights above the ground.
import { pointInPolygon, distToSegment, bilinear } from 'daedala/city';
import { canalEdits } from './transport/canal.js';
import { econEditLayers } from './economy/ground.js';
import { airEditLayers } from './air/ground.js';
// THE ONE PLACE the city decides how its edits change the ground, to match the world's drawing:
//   drawn = h + (target - h) * clamp(weight, 0, 1), with target and weight bilinear on their grids, and h the world's ground
//   before the city's edits (pack height + fine detail). If the world exposes that ground without edits
//   (world.heightNoEditsAt), it is used; else world.heightAt (which may still hold a previous build's edits).
// Change this function (and only this one) when the world's formula is settled.
export const blendEdit = (h, target, weight) => h + (target - h) * Math.min(1, Math.max(0, weight));
export function makeGround(world, getEdits) {
  const raw = world.heightNoEditsAt ? (x, z) => world.heightNoEditsAt(x, z) : (x, z) => world.heightAt(x, z);
  return (x, z) => {
    const h = raw(x, z), e = getEdits(); if (!e) return h;
    const G = e.weight, fx = (x - G.origin[0]) / G.dx - 0.5, fz = (z - G.origin[1]) / G.dx - 0.5;
    if (fx < 0 || fz < 0 || fx > G.nx - 1 || fz > G.nz - 1) return h;
    const w = bilinear(G, x, z); return w > 0 ? blendEdit(h, bilinear(e.grid, x, z), w) : h;
  };
}

// farmed(era index, x, z): whether the land cover farms that ground in that era (woodlots are left to the world's trees)
export function createEdits(plan, { baseHeight, farmed = null, dredge = null }) {
  const C = plan.site.centre, R = 5400, dx = 6, n = Math.ceil(2 * R / dx), origin = [C[0] - R, C[1] - R];
  const grid = () => ({ nx: n, nz: n, dx, origin, data: new Float32Array(n * n) });
  const cellOf = (x, z) => [Math.floor((x - origin[0]) / dx), Math.floor((z - origin[1]) / dx)];
  const centre = (i, k) => [origin[0] + (i + 0.5) * dx, origin[1] + (k + 0.5) * dx];
  // the base layer: streets, squares, quays, building plots (levelled to the smooth ground)
  const base = { t: grid(), w: grid() };
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const p = centre(i, k); base.t.data[k * n + i] = baseHeight(p[0], p[1]); }
  // a layer is dense ({ t, w } grids) or sparse ({ map: cell -> [height, weight] })
  const put = (L, j, h, w) => { if (L.map) { const o = L.map.get(j); if (!o || w > o[1]) L.map.set(j, [h, w]); return; } if (w > L.w.data[j]) { L.w.data[j] = w; L.t.data[j] = h; } };
  const capsule = (L, a, b, r, feather, hAt) => {
    const [i0, k0] = cellOf(Math.min(a[0], b[0]) - r - feather, Math.min(a[1], b[1]) - r - feather), [i1, k1] = cellOf(Math.max(a[0], b[0]) + r + feather, Math.max(a[1], b[1]) + r + feather);
    for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
      const p = centre(i, k), q = distToSegment(p[0], p[1], a, b); if (q.d > r + feather) continue;
      const w = q.d <= r ? 1 : 1 - (q.d - r) / feather;
      put(L, k * n + i, hAt(p, q), w);
    }
  };
  const net = plan.net;
  for (const e of net.edges()) {
    const a = net.attr[e]; if (a.bridge) continue;
    const A = [net.x[net.a[e]], net.z[net.a[e]]], B = [net.x[net.b[e]], net.z[net.b[e]]];
    capsule(base, A, B, a.width / 2, 3, p => baseHeight(p[0], p[1]));
  }
  const fill = (L, poly, hAt, w = 1) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const [i0, k0] = cellOf(x0, z0), [i1, k1] = cellOf(x1, z1);
    for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) { const p = centre(i, k); if (pointInPolygon(p[0], p[1], poly)) put(L, k * n + i, hAt(p), w); }
  };
  for (const sq of plan.squares) { let m = 0; for (const p of sq.poly) m += baseHeight(p[0], p[1]); m /= sq.poly.length; fill(base, sq.poly, () => m, 1); }
  for (const b of plan.buildings) if (b.lot && b.type !== 'shed') fill(base, b.lot, p => baseHeight(p[0], p[1]), 0.7);
  // (the quays and the port's made ground from the year each quay is built: before it the shore is the world's own)
  const quayLayers = (plan.quays ?? []).map(q => {
    const L = { map: new Map(), year: q.year };
    for (let i = 0; i + 1 < q.line.length; i++) capsule(L, q.line[i], q.line[i + 1], 9, 4, () => q.top);
    for (const pl of plan.portLand ?? []) if (pl.top === q.top && pl.poly.some(p => q.line.some(r => Math.hypot(r[0] - p[0], r[1] - p[1]) < 120))) fill(L, pl.poly, () => pl.top, 1);
    return L;
  });
  // graded beds: per line, from the year it is built
  const lines = [...plan.rails.map(r => ({ ...r, w: r.name === 'main line' ? 6 : 3.5 })), ...plan.highways.map(h => ({ ...h, w: 13 }))].sort((a, b) => a.year - b.year);
  const layers = lines.map(l => {
    // the batters as an envelope: the ground is held between the highest of the beds' lower batters (fills) and the lowest
    // of their upper batters (cuts), so overlapping segments agree and no segment's end shows
    const lo = new Map(), hi = new Map();
    for (let i = 0; i + 1 < l.pts.length; i++) {
      if (l.kind[i] !== 0 || l.kind[i + 1] !== 0) continue;
      const a = l.pts[i], b = l.pts[i + 1], ya = l.road[i], yb = l.road[i + 1];
      // how far out the batter runs before it meets the ground (marching across the line on both sides, at both ends)
      const L0 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L0, nz = (b[0] - a[0]) / L0;
      let reach = l.w + 4;
      for (const t of [0, 0.5, 1]) for (const side of [1, -1]) {
        const y = ya + (yb - ya) * t, cx = a[0] + (b[0] - a[0]) * t, cz = a[1] + (b[1] - a[1]) * t;
        for (let d = l.w; d <= 160; d += 4) { const g = baseHeight(cx + nx * side * d, cz + nz * side * d); if (Math.abs(g - y) <= (d - l.w) / 1.5) { reach = Math.max(reach, d + 6); break; } if (d + 4 > 160) reach = 166; }
      }
      const [i0, k0] = cellOf(Math.min(a[0], b[0]) - reach, Math.min(a[1], b[1]) - reach), [i1, k1] = cellOf(Math.max(a[0], b[0]) + reach, Math.max(a[1], b[1]) + reach);
      for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let ii = Math.max(0, i0); ii <= Math.min(n - 1, i1); ii++) {
        const p = centre(ii, k), q = distToSegment(p[0], p[1], a, b); if (q.d > reach) continue;
        const y = ya + (yb - ya) * q.t, off = Math.max(0, q.d - l.w) / 1.5, j = k * n + ii;
        lo.set(j, Math.max(lo.get(j) ?? -Infinity, y - off)); hi.set(j, Math.min(hi.get(j) ?? Infinity, y + off));
      }
    }
    const L = { map: new Map(), year: l.year };
    for (const [j, a] of lo) {
      const i = j % n, k = (j - i) / n, p = centre(i, k), g = baseHeight(p[0], p[1]), b = hi.get(j);
      const t = a > b ? (a + b) / 2 : Math.min(Math.max(g, a), b);
      if (Math.abs(t - g) > 0.02) L.map.set(j, [t, 1]);
    }
    return L;
  });
  layers.push(...canalEdits(plan, { n, dx, origin, baseHeight }));   // the canal's cut
  // quarries, clay pits and spoil heaps growing by the half century (economy/ground.js)
  for (const L of econEditLayers(plan, { n, dx, origin, baseHeight })) layers.push(L);
  layers.push(...airEditLayers(plan, { n, dx, origin, baseHeight }));   // the airfields graded, the slipway
  // the harbour's dredged water (ships/harbour.js): the bed lowered to each shape's depth from its year, only under water
  // and never under a quay or the port's made ground (the base layer holds those)
  for (const d of dredge ?? []) {
    const L = { map: new Map(), year: d.year }, feather = d.feather ?? 30, r = d.r;
    const [i0, k0] = cellOf(Math.min(d.a[0], d.b[0]) - r - feather, Math.min(d.a[1], d.b[1]) - r - feather), [i1, k1] = cellOf(Math.max(d.a[0], d.b[0]) + r + feather, Math.max(d.a[1], d.b[1]) + r + feather);
    for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
      const j = k * n + i; if (base.w.data[j] > 0.02) continue;   // (a quay of the same year or later is laid after: it stands on the dredged bed)
      const p = centre(i, k), g = baseHeight(p[0], p[1]); if (g > 0.5) continue;
      const q = distToSegment(p[0], p[1], d.a, d.b); if (q.d > r + feather) continue;
      const w = (q.d <= r ? 1 : Math.pow(1 - (q.d - r) / feather, 1.5)) * Math.min(1, (0.5 - g) / 0.6);
      const o = L.map.get(j); if (-d.depth < g && (!o || o[1] < w)) L.map.set(j, [-d.depth, w]);
    }
    layers.push(L);
  }
  // (after the dredging of the same year: a quay stands on the bed the dredging leaves)
  layers.push(...quayLayers);
  layers.sort((a, b) => a.year - b.year);
  // built-up land, era by era: every lot from the era its first building stands in, at a weight just past the world's
  // clearing threshold (no wild trees in yards and courtyards: the city plants its own), levelled toward the smooth ground
  const firstBorn = new Map(); for (const b of plan.buildings) if (b.lot0 !== undefined) firstBorn.set(b.lot0, Math.min(firstBorn.get(b.lot0) ?? 1e9, b.born));
  const eraLayers = plan.eras.map(e => ({ map: new Map(), year: e.year }));
  const LAND_W = 0.46;
  for (const l of plan.lots) {
    const born = firstBorn.get(l.id); if (born === undefined) continue;
    const ei = plan.eras.findIndex(e => e.year >= born); if (ei < 0) continue;
    const L = eraLayers[ei];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of l.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const [i0, k0] = cellOf(x0 - 3, z0 - 3), [i1, k1] = cellOf(x1 + 3, z1 + 3);
    for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) { const p = centre(i, k); if (pointInPolygon(p[0], p[1], l.poly)) { const j = k * n + i; if (!L.map.has(j)) L.map.set(j, [baseHeight(p[0], p[1]), LAND_W]); } }
  }
  // farmland: the village clears its fields (round the houses and each field), the walled town a wider ring of them
  {
    const C = plan.site.centre, Rw = Math.max(...(plan.walls?.ring ?? [C]).map(p => Math.hypot(p[0] - C[0], p[1] - C[1])));
    const discs = [[0, C, 480], ...((plan.village?.fields) ?? []).map(f => [0, [f.x, f.z], 260]), [1, C, Rw + 750]];
    for (const [ei, c, r] of discs) {
      const L = eraLayers[ei], [i0, k0] = cellOf(c[0] - r, c[1] - r), [i1, k1] = cellOf(c[0] + r, c[1] + r);
      for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
        const p = centre(i, k), d = Math.hypot(p[0] - c[0], p[1] - c[1]); if (d > r) continue;
        // a ragged edge: the wood comes and goes; and no clearing where the land cover keeps a woodlot
        if (d > r * 0.8 && ((i * 73856093) ^ (k * 19349663)) % 7 < 3) continue;
        if (farmed && !farmed(ei, p[0], p[1])) continue;
        const j = k * n + i; if (!L.map.has(j)) L.map.set(j, [baseHeight(p[0], p[1]), LAND_W]);
      }
    }
  }
  for (const q of plan.insides ?? []) {
    const ei = plan.eras.findIndex(e => e.year >= q.year); if (ei < 0) continue;
    const L = eraLayers[ei];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of q.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const [i0, k0] = cellOf(x0, z0), [i1, k1] = cellOf(x1, z1);
    for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) { const p = centre(i, k); if (pointInPolygon(p[0], p[1], q.poly)) { const j = k * n + i; if (!L.map.has(j)) L.map.set(j, [baseHeight(p[0], p[1]), LAND_W]); } }
  }
  for (const b of plan.buildings) if (b.village && b.lot) { const ei = plan.eras.findIndex(e => e.year >= b.born); if (ei >= 0) { const L = eraLayers[ei]; let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of b.lot) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } const [i0, k0] = cellOf(x0, z0), [i1, k1] = cellOf(x1, z1); for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) { const p = centre(i, k); if (pointInPolygon(p[0], p[1], b.lot)) L.map.set(k * n + i, [baseHeight(p[0], p[1]), LAND_W]); } } }
  let cacheYear = null, cache = null;
  return {
    // the edits standing in a year (layers composed over the base), and a version that changes only when a layer does
    at(year) {
      const key = layers.filter(l => l.year <= year).length * 100 + eraLayers.filter(l => l.year <= year).length;
      if (cache && cacheYear === key) return cache;
      const t = Float32Array.from(base.t.data), w = Float32Array.from(base.w.data);
      for (const l of eraLayers) { if (l.year > year) continue; for (const [j, o] of l.map) if (w[j] < o[1]) { t[j] = o[0]; w[j] = o[1]; } }
      for (const l of layers) { if (l.year > year) continue; for (const [j, o] of l.map) { t[j] = o[0]; w[j] = Math.max(w[j], o[1]); } }
      // the weight reaches 0 before the grid's border: a fade over the outer 10 cells
      for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const e = Math.min(i, k, n - 1 - i, n - 1 - k); if (e < 10) w[k * n + i] *= Math.max(0, (e - 1) / 9); }
      cache = { grid: { nx: n, nz: n, dx, origin, data: t }, weight: { nx: n, nz: n, dx, origin, data: w } }; cacheYear = key;
      return cache;
    },
    versionAt(year) { return layers.filter(l => l.year <= year).length * 100 + eraLayers.filter(l => l.year <= year).length; },
    // the years its layers start (the page works out versionAt from them without the layers)
    years: { lines: layers.map(l => l.year), eras: eraLayers.map(l => l.year) },
  };
}

// heights of buildings and walls standing in a year above the ground, on a 6 m grid over the city (the flood's obstacles)
export function obstaclesAt(plan, footprints, year, ground) {
  const C = plan.site.centre, R = 5400, dx = 6, n = Math.ceil(2 * R / dx), origin = [C[0] - R, C[1] - R], data = new Float32Array(n * n);
  const raster = (poly, h) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const i0 = Math.max(0, Math.floor((x0 - origin[0]) / dx)), i1 = Math.min(n - 1, Math.floor((x1 - origin[0]) / dx)), k0 = Math.max(0, Math.floor((z0 - origin[1]) / dx)), k1 = Math.min(n - 1, Math.floor((z1 - origin[1]) / dx));
    let any = false;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const x = origin[0] + (i + 0.5) * dx, z = origin[1] + (k + 0.5) * dx; if (pointInPolygon(x, z, poly)) { data[k * n + i] = Math.max(data[k * n + i], h); any = true; } }
    // a building smaller than a cell still blocks its cell
    if (!any) { const i = Math.floor((poly[0][0] - origin[0]) / dx), k = Math.floor((poly[0][1] - origin[1]) / dx); if (i >= 0 && k >= 0 && i < n && k < n) data[k * n + i] = Math.max(data[k * n + i], h); }
  };
  for (const f of footprints) { if (f.born > year || f.died <= year) continue; const g = ground(f.poly[0][0], f.poly[0][1]); raster(f.poly, Math.max(0, f.base + f.height - g)); }
  const W = plan.walls;
  if (W && year >= W.built && year < W.demolished) for (let k = 0; k < W.ring.length; k++) { const a = W.ring[k], b = W.ring[(k + 1) % W.ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s < L; s += 3) { const x = a[0] + (b[0] - a[0]) * s / L, z = a[1] + (b[1] - a[1]) * s / L, i = Math.floor((x - origin[0]) / dx), kk = Math.floor((z - origin[1]) / dx); if (i >= 0 && kk >= 0 && i < n && kk < n) data[kk * n + i] = 9; } }
  return { nx: n, nz: n, dx, origin, data };
}
