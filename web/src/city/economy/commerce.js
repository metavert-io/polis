// Commercial life by era: shops where people pass. Footfall on every street (Daedala's footfall: the trips through it,
// sampled betweenness, and the people drawn to the market square, the gates, the station and the quays) decides which
// fronts are shops: the busiest stretches of the old town from the walled town on, the grid's high streets later, with
// the quiet streets left to houses. Then, by era:
//   - inns at the gates and pubs on the busiest corners (lit evening to late: use 'night');
//   - an arcade and covered market behind the shopfronts of a busy block by the old town (about 1870);
//   - a department store taking a whole busy block (about 1900), and a theatre near the centre;
//   - restaurants in the old town's shops from the 1980s (night use), and mixed use: the busiest streets' new blocks get
//     shopfronts on their ground floors.
// The out-of-town retail park and mall are economy sites (plan.js), on the modern edge's open blocks.
import { centroid, inset, signedArea, pointInPolygon, distToSegment, styleOf, WALL, ROOFS, WINDOWS, hash01 } from 'daedala/city';

export async function planCommerce(plan, { C, seed = 11, station, harbour, Rw, footfallOf, addB, takeLot, yieldNow = async () => {} }) {
  const net = plan.net, sq = plan.squares[0], mk = sq ? centroid(sq.poly) : C;
  const attractors = [{ x: mk[0], z: mk[1], weight: 1, reach: 260 }];
  for (const g of plan.walls?.gates ?? []) attractors.push({ x: g[0], z: g[1], weight: 0.35, reach: 120 });
  if (station) attractors.push({ x: station[0], z: station[1], weight: 0.7, reach: 320 });
  for (const q of plan.quays) { const m = q.line[Math.floor(q.line.length / 2)]; attractors.push({ x: m[0], z: m[1], weight: 0.25, reach: 200 }); }
  const ff = footfallOf({ samples: 90, seed: seed + 41, attractors, include: a => a.kind >= 1 && !a.bridge && !a.track, mix: 0.55 });
  await yieldNow();
  const lotById = new Map(plan.lots.map(l => [l.id, l]));
  const ffOfLot = l => (l && l.street >= 0 ? ff[l.street] ?? 0 : 0);
  const winOf = s => Math.floor(s / 256) % 16, wallOf = s => s % 16, roofOf = s => Math.floor(s / 16) % 16;
  const restyle = (b, win) => { b.style = styleOf(wallOf(b.style), roofOf(b.style), WINDOWS[win]); };
  const LAND = new Set(['church', 'market', 'station', 'tower']);
  const fair = b => b.lot0 !== undefined && !b.site && !LAND.has(b.type) && b.station === undefined && !b.village && (b.type === 'row' || b.type === 'block');

  // ---------------------------------------------------------------- shops by footfall
  // the share of fronts that are shops: in the old town about two in five, in the grid one in five (ranked by footfall);
  // the threshold is the footfall at that rank among each layer's lots
  const rank = layer => { const v = plan.lots.filter(l => l.layer === layer).map(ffOfLot).sort((a, b) => b - a); return q => v[Math.min(v.length - 1, Math.floor(v.length * q))] ?? 1; };
  const oldT = rank('old')(0.42), gridT = rank('grid')(0.2), mixedT = rank('grid')(0.08);
  let shops = 0, homes = 0, mixed = 0;
  for (const b of plan.buildings) {
    if (!fair(b)) continue;
    const l = lotById.get(b.lot0); if (!l) continue;
    const f = ffOfLot(l), layer = l.layer;
    if (layer !== 'old' && layer !== 'grid') continue;
    const busy = layer === 'old' ? f >= oldT : f >= gridT;
    const modern = b.born >= 1950 || b.use === 'office';
    if (modern) { if (f >= mixedT && (b.use === 'office' || b.use === 'home')) { b.shopFront = true; mixed++; } continue; }
    if (busy && b.use !== 'shop') { b.use = 'shop'; restyle(b, 'shop'); shops++; }
    else if (!busy && b.use === 'shop') { b.use = 'home'; restyle(b, layer === 'old' && b.born < 1700 ? 'cottage' : 'sash'); homes++; }
  }
  await yieldNow();

  // ---------------------------------------------------------------- inns, pubs and restaurants: the night economy
  let pubs = 0, restaurants = 0;
  const gates = plan.walls?.gates ?? [];
  const nightCands = plan.buildings.map((b, i) => [b, i]).filter(([b]) => fair(b) && b.use === 'shop').map(([b, i]) => { const l = lotById.get(b.lot0); return { b, i, l, f: ffOfLot(l) }; }).filter(o => o.l);
  // inns: the shop nearest each gate (from the walled town); pubs: busy corners, about one in twelve shops
  for (const g of gates) { let best = null, bd = 90; for (const o of nightCands) { const d = Math.hypot(o.l.cx - g[0], o.l.cz - g[1]); if (d < bd && o.b.use !== 'night') { bd = d; best = o; } } if (best) { best.b.use = 'night'; pubs++; } }
  for (const o of nightCands) if (o.b.use === 'shop' && (o.l.corner || o.l.onSquare) && hash01(seed, o.l.id, 61) < 0.22) { o.b.use = 'night'; pubs++; }
  // restaurants: from the 1980s a share of the old town's shops become restaurants and bars (a second record)
  for (const o of nightCands) {
    if (o.l.layer !== 'old' || o.b.use !== 'shop' || (o.b.died ?? 1e9) < 1990 || hash01(seed, o.l.id, 62) > 0.3) continue;
    const y = 1982 + Math.floor(hash01(seed, o.l.id, 63) * 30); if (y <= o.b.born) continue;
    const died = o.b.died ?? 1e9; o.b.died = y; addB({ ...o.b, born: y, died, use: 'night', reuseOf: o.i }); restaurants++;   // (the same walls: a change of use, not a new building)
  }
  await yieldNow();

  // ---------------------------------------------------------------- arcade and covered market, department store, theatre
  const GB = plan.gridBlocks ?? [], towers = plan.buildings.filter(b => b.type === 'tower').map(b => centroid(b.lot));
  const blockFF = blk => { let s = 0, n = 0; for (const p of blk.poly) { const q = net.nearestEdge(p[0], p[1], 30); if (q.edge >= 0) { s += ff[q.edge]; n++; } } return n ? s / n : 0; };
  const freeBlock = blk => !towers.some(t => pointInPolygon(t[0], t[1], blk.poly)) && !plan.buildings.some(b => b.site && b.lot && pointInPolygon(...centroid(b.lot), blk.poly)) && !plan.buildings.some(b => b.station !== undefined && b.lot && pointInPolygon(...centroid(b.lot), blk.poly));
  const scored = GB.map(blk => ({ blk, f: blockFF(blk), d: Math.hypot(blk.cx - C[0], blk.cz - C[1]) })).filter(o => o.d < Rw + 1400).sort((a, b) => b.f - a.f);
  const used = new Set(), out = { arcade: null, dept: null, theatre: null };
  const lotsIn = blk => plan.lots.filter(l => l.block === blk.id).map(l => l.id);
  // the covered market: behind the shopfronts of a busy block near the old town (the frontage houses stay)
  for (const o of scored) {
    if (o.d > Rw + 700 || o.blk.area < 4000 || o.blk.area > 16000 || !freeBlock(o.blk)) continue;
    const core = inset(o.blk.poly, 21)[0]; if (!core || signedArea(core) < 700) continue;
    const year = Math.max(1866, ...plan.lots.filter(l => l.block === o.blk.id).map(l => l.from + 10));
    if (year > 1905) continue;
    // its front: the core's edge nearest the busiest street
    let fr = null, fb = -1; for (let k = 0; k < core.length; k++) { const a = core[k], c = core[(k + 1) % core.length], m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], q = net.nearestEdge(m[0], m[1], 40); const f = q.edge >= 0 ? ff[q.edge] : 0; if (f > fb && Math.hypot(c[0] - a[0], c[1] - a[1]) > 12) { fb = f; fr = [a, c]; } }
    addB({ type: 'covered', lot: core, front: fr, born: year, died: 1e9, style: styleOf(WALL.brick, ROOFS.glass, WINDOWS.hall), use: 'shop', seed: 700 + o.blk.id, commerce: 'arcade' });
    plan.insides = (plan.insides ?? []).filter(q => !pointInPolygon(...centroid(q.poly), core));
    used.add(o.blk.id); out.arcade = { block: o.blk.id, year, pos: centroid(core).map(Math.round) }; break;
  }
  // the department store: the busy corner of a block, about 1900 (sixty-odd metres of frontage, thirty deep)
  for (const o of scored) {
    if (used.has(o.blk.id) || o.blk.area < 2500 || o.blk.area > 12000 || !freeBlock(o.blk) || !o.blk.front) continue;
    const [a, c] = o.blk.front, L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 40) continue;
    const t = [(c[0] - a[0]) / L, (c[1] - a[1]) / L], cen = centroid(o.blk.poly); let n = [-t[1], t[0]];
    if ((cen[0] - a[0]) * n[0] + (cen[1] - a[1]) * n[1] < 0) n = [-n[0], -n[1]];
    const w = Math.min(L, 64), dep = 28, sub = [a, [a[0] + t[0] * w, a[1] + t[1] * w], [a[0] + t[0] * w + n[0] * dep, a[1] + t[1] * w + n[1] * dep], [a[0] + n[0] * dep, a[1] + n[1] * dep]];
    if (!sub.every(p => pointInPolygon(p[0], p[1], o.blk.poly) || Math.hypot(p[0] - a[0], p[1] - a[1]) < 1e-6 || distToSegment(p[0], p[1], a, c).d < 0.5)) continue;
    const year = 1896 + Math.floor(hash01(seed, o.blk.id, 71) * 14);
    for (const l of plan.lots) if (l.block === o.blk.id && pointInPolygon(l.cx, l.cz, sub)) takeLot(l.id, year, 1e9);
    const lot = signedArea(sub) < 0 ? sub.slice().reverse() : sub;
    addB({ type: 'deptstore', lot, front: [a, [a[0] + t[0] * w, a[1] + t[1] * w]], born: year, died: 1e9, style: styleOf(WALL.sandstone, ROOFS.slate, WINDOWS.shop), use: 'shop', seed: 800 + o.blk.id, storeys: 5, commerce: 'department store' });
    used.add(o.blk.id); out.dept = { block: o.blk.id, year, pos: centroid(lot).map(Math.round) }; break;
  }
  // the theatre: a small busy block near the centre, about 1885
  for (const o of scored) {
    if (used.has(o.blk.id) || o.blk.area < 1800 || o.blk.area > 7000 || o.d > Rw + 900 || !freeBlock(o.blk)) continue;
    const year = 1882 + Math.floor(hash01(seed, o.blk.id, 72) * 12);
    for (const id of lotsIn(o.blk)) takeLot(id, year, 1e9);
    addB({ type: 'theatre', lot: o.blk.poly, front: o.blk.front, born: year, died: 1e9, style: styleOf(WALL.stucco, ROOFS.slate, WINDOWS.hall), use: 'night', seed: 900 + o.blk.id, commerce: 'theatre' });
    used.add(o.blk.id); out.theatre = { block: o.blk.id, year, pos: [Math.round(o.blk.cx), Math.round(o.blk.cz)] }; break;
  }
  // how busy the shops' streets are against the houses' (before the modern era): the measure that shops follow footfall
  const ffMean = use => { let t = 0, n = 0; for (const b of plan.buildings) { if (!fair(b) || b.use !== use || b.born >= 1950) continue; const l = lotById.get(b.lot0); if (!l || (l.layer !== 'grid' && l.layer !== 'old')) continue; t += ffOfLot(l); n++; } return n ? t / n : 0; };
  const ffShops = ffMean('shop'), ffHomes = ffMean('home');
  return { shops, homes, mixed, pubs, restaurants, ffShops: +ffShops.toFixed(3), ffHomes: +ffHomes.toFixed(3), oldThreshold: +oldT.toFixed(3), gridThreshold: +gridT.toFixed(3), ...out, footfall: null };
}
