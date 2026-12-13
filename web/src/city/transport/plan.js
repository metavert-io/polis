// Transport planned on the city's history, in the city's worker right after planCity:
//   - junction control by era and volume: the traffic on each street from its betweenness on the year's streets (a
//     snapshot every few decades, scaled by how much traffic the era had), then each junction's control from Daedala's
//     controlByVolume (give way, stop, all-way stop, signals, roundabouts where there is room), done the era's way:
//     nothing before the 1830s, a constable on point duty at the busiest junctions until the 1920s, early signals and
//     enamel signs to the 1960s, modern signals with pedestrian crossings and roundabouts after; signals timed by Webster
//     from their arms' traffic, and green waves along the arterials;
//   - the transit lines by era from demand (lines.js), the canal (canal.js), freight ends (freight.js).
// Everything here is plain data with the page's ids for nodes and edges (the rank among live ones, as Network.toJSON
// numbers them), so it crosses to the page as it is.
import { Network, betweenness, controlByVolume, signalPlan, greenWaveOffsets, arms, hash01, pointInPolygon } from 'daedala/city';
import { planLines } from './lines.js';
import { planCanal } from './canal.js';

export const eraOf = y => (y < 1830 ? 'none' : y < 1920 ? 'hand' : y < 1960 ? 'early' : 'modern');
// the traffic on the busiest streets (vehicles an hour), by year
const PEAK = [[1100, 20], [1450, 60], [1700, 120], [1830, 260], [1895, 520], [1930, 850], [1960, 1350], [2020, 1800]];
const peakAt = y => { for (let i = 1; i < PEAK.length; i++) if (y <= PEAK[i][0]) { const [a, va] = PEAK[i - 1], [b, vb] = PEAK[i]; return va + (vb - va) * Math.max(0, (y - a) / (b - a)); } return PEAK[PEAK.length - 1][1]; };
// when control changes: the eras' turns, and the years volumes are measured
const BREAKS = [1100, 1830, 1880, 1920, 1950, 1960, 1975, 2000];
const SNAPS = [1830, 1895, 1930, 1960, 1990, 2020];
const alive = (a, y) => (a.year ?? 0) <= y && (a.until ?? 1e9) > y;

// the page's numbering of the network's live nodes and edges
export function pageIds(net) {
  const edge = new Int32Array(net.a.length).fill(-1), node = new Int32Array(net.x.length).fill(-1);
  let k = 0; for (let e = 0; e < net.a.length; e++) if (net.live[e]) edge[e] = k++;
  k = 0; for (let n = 0; n < net.x.length; n++) if (net.nodeLive[n]) node[n] = k++;
  return { edge, node };
}

// a year's streets as their own network (low level: the same geometry, no planarity work), and back
function yearNet(net, y) {
  const sub = new Network({ snap: net.snap, cell: net.cell }), nmap = new Map(), emap = [];
  const nd = n => { let m = nmap.get(n); if (m === undefined) { m = sub._newNode(net.x[n], net.z[n]); nmap.set(n, m); } return m; };
  for (const e of net.edges()) { const a = net.attr[e]; if (a.kind < 1 || !alive(a, y)) continue; sub._newEdge(nd(net.a[e]), nd(net.b[e]), a); emap.push(e); }
  return { sub, emap };
}

// the junctions' controls through the years: [{ node, x, z, periods: [{ from, to, control, era, major, phases, cycle,
// offset, crossings, radius }] }] in page ids
export function planJunctions(plan, ids, { onProgress = () => {} } = {}) {
  const net = plan.net, C = plan.site.centre, ring = plan.walls?.ring;
  // volumes per snapshot: betweenness on the year's streets, as vehicles an hour (the busiest 2% at the era's peak)
  const vols = SNAPS.map((y, k) => {
    onProgress(k / SNAPS.length, `traffic ${y}`);
    const { sub, emap } = yearNet(net, y), bt = betweenness(sub, { samples: 48, seed: 7 + k, weight: a => [3, 1.2, 0.8, 0.5][a.kind] ?? 1 });
    const v = new Float32Array(net.a.length), sorted = Float64Array.from(bt.edge).sort(), p98 = sorted[Math.floor(sorted.length * 0.98)] || 1;
    emap.forEach((e, i) => { v[e] = peakAt(y) * Math.min(1.6, bt.edge[i] / p98) * (net.attr[e].kind === 2 ? 1 : 0.8); });
    return { y, v };
  });
  // the latest snapshot by then, scaled to the year's own traffic
  const volAt = y => { let best = vols[0]; for (const s of vols) if (s.y <= y + 1) best = s; const k = peakAt(y) / peakAt(best.y), v = best.v; return e => v[e] * k; };
  // room for a roundabout: no lot's middle within its reach
  const lotGrid = new Map(), cell = 40, key = (i, k) => i * 100003 + k;
  for (const l of plan.lots) { const k = key(Math.floor(l.cx / cell), Math.floor(l.cz / cell)); let a = lotGrid.get(k); if (!a) lotGrid.set(k, (a = [])); a.push(l); }
  const roomFor = (x, z, r) => { for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) for (let k = Math.floor((z - r) / cell); k <= Math.floor((z + r) / cell); k++) for (const l of lotGrid.get(key(i, k)) ?? []) if (Math.hypot(l.cx - x, l.cz - z) < r) return false; return true; };
  const halfCarriage = a => Math.max(1.2, (a.width ?? 8) / 2 - ([0, 2.6, 4.2, 0][a.kind] ?? 0));
  const out = [], P = id => ids.edge[id];
  const nodes = net.nodes().filter(n => net.adj[n].filter(e => net.attr[e].kind >= 1).length >= 3);
  const R3 = 2300;
  for (const n of nodes) {
    const adj = net.adj[n].filter(e => net.attr[e].kind >= 1 && !net.attr[e].bridge);
    const changes = new Set(BREAKS);
    for (const e of adj) { const a = net.attr[e]; if (a.year > 1100 && a.year < 2021) changes.add(a.year); if (a.until && a.until < 2021) changes.add(a.until); }
    const years = [...changes].sort((p, q) => p - q), periods = [];
    const old = !!ring && pointInPolygon(net.x[n], net.z[n], ring);
    for (let i = 0; i < years.length; i++) {
      const y0 = years[i], y1 = years[i + 1] ?? 1e9, use = e => alive(net.attr[e], y0) && net.attr[e].kind >= 1 && !net.attr[e].bridge;
      const A = arms(net, n, use); if (A.length < 3) continue;
      const era = eraOf(y0), vol = volAt(y0);
      let radius = 3; for (const a of A) radius = Math.max(radius, halfCarriage(net.attr[a.e]) + 1.5); radius = Math.min(12, radius);
      let r = { control: 'none', major: [] };
      if (era !== 'none') {
        const pick = hash01(n, 41);
        r = controlByVolume(net, n, vol, { year: era === 'hand' ? 1925 : y0, since: 0, signals: 1920, roundabouts: 1975, pick, roundaboutShare: 0, use });
        // roundabouts by volume, not by lot (from 1975, where there is room, below): a junction of balanced flows within a
        // single-lane roundabout's capacity (500 to 2,400 vehicles an hour entering, the minor arms bringing a third or more);
        // the busiest junctions keep their signals, the quiet ones their signs
        if (y0 >= 1975 && (r.control === 'signal' || r.control === 'allstop') && r.volume >= 500 && r.volume <= 2400 && (r.minor ?? 0) >= r.volume / 3) r = { ...r, control: 'roundabout' };
        // before signals: a constable on point duty at the busiest crossings (the era's peak through both ways), else none
        if (era === 'hand') r = (r.volume ?? 0) > peakAt(y0) * 1.25 && (r.minor ?? 0) > (r.volume ?? 0) * 0.2 ? { ...r, control: 'signal' } : { control: 'none', major: [] };
        // the old town inside the walls: narrow lanes, no signals or all-way stops; a give-way where a lane meets a street
        if (old && r.control !== 'none') r = { ...r, control: (r.volume ?? 0) > 150 && !A.every(a => net.attr[a.e].kind === net.attr[A[0].e].kind) ? 'giveway' : 'none' };
        if (r.control === 'roundabout') {
          const rr = Math.max(10, radius + 5);
          if (old || A.length > 5 || !roomFor(net.x[n], net.z[n], rr + 9) || A.some(a => armLen(net, n, a.e, use) < rr + 8)) r.control = r.volume > 900 ? 'signal' : 'allstop';
          else radius = rr;
        }
      }
      const per = { from: y0, to: y1, control: r.control, era, major: r.major.map(P), radius: Math.round(radius * 10) / 10 };
      if (r.control === 'signal') {
        const sp = signalPlan(net, n, { use, flow: e => vol(e) / 3600, sat: 0.5, first: r.major[0] ?? -1, maxCycle: era === 'hand' ? 90 : 80, minGreen: era === 'hand' ? 20 : 8 });
        per.phases = sp.phases.map(p => ({ edges: p.edges.map(P), green: Math.round(p.green * 10) / 10, amber: era === 'hand' ? 4 : p.amber, allRed: p.allRed })); per.cycle = per.phases.reduce((s, p) => s + p.green + p.amber + p.allRed, 0); per.offset = 0;
        per._first = r.major[0];
      }
      // pedestrian crossings: at signals from the 1950s, zebras on the main arms of busy town junctions
      per.crossings = [];
      if (y0 >= 1950 && era !== 'none' && !old) {
        if (r.control === 'signal') for (const a of A) { if (armLen(net, n, a.e, use) > radius + 14) per.crossings.push({ edge: P(a.e), s: Math.round((radius + 2.6) * 10) / 10, kind: 'signal' }); }
        else if (r.control !== 'roundabout' && Math.hypot(net.x[n] - C[0], net.z[n] - C[1]) < R3 && (r.volume ?? 0) > 500) for (const a of A) if (net.attr[a.e].kind === 2 && armLen(net, n, a.e, use) > radius + 25) per.crossings.push({ edge: P(a.e), s: Math.round((radius + 3) * 10) / 10, kind: 'zebra' });
      }
      const prev = periods[periods.length - 1];
      if (prev && prev.to === y0 && prev.control === per.control && prev.era === per.era && prev.control !== 'signal' && prev.major.join() === per.major.join() && prev.crossings.length === per.crossings.length) { prev.to = y1; continue; }
      periods.push(per);
    }
    if (periods.length) out.push({ node: ids.node[n], x: Math.round(net.x[n] * 100) / 100, z: Math.round(net.z[n] * 100) / 100, periods, _n: n });
  }
  greenWaves(net, out, ids);
  for (const j of out) { delete j._n; for (const p of j.periods) delete p._first; }
  return out;
}

// green waves: along each arterial (main streets carried on straight through junctions), the signals of a period share
// the longest cycle among them and their offsets put a platoon at 11 m/s through every green
function greenWaves(net, junctions, ids) {
  const byNode = new Map(junctions.map(j => [j._n, j]));
  const pageEdge = new Map(); for (let e = 0; e < ids.edge.length; e++) if (ids.edge[e] >= 0) pageEdge.set(ids.edge[e], e);
  for (const y of [1925, 1960, 1990, 2015]) {
    const at = j => j.periods.find(p => p.from <= y && p.to > y && p.control === 'signal');
    const seen = new Set();
    for (const j of junctions) {
      const p0 = at(j); if (!p0 || seen.has(j._n)) continue;
      // walk the arterial both ways from this junction along its major arm
      const first = pageEdge.get(p0.major[0]); if (first === undefined) continue;
      const line = [[j._n, 0]];
      for (const dir of [0, 1]) {
        let n = j._n, e = dir === 0 ? first : (net.adj[n].find(f => f !== first && net.attr[f].kind === 2 && (() => { const u = unit(net, first, n), v = unit(net, f, n); return u[0] * v[0] + u[1] * v[1] < -0.85; })()) ?? -1), d = 0;
        for (let g = 0; g < 60 && e >= 0; g++) {
          const m = net.other(e, n); d += net.length(e);
          const jm = byNode.get(m); if (jm && at(jm)) line.push([m, dir === 0 ? d : -d]);
          const u = unit(net, e, m); let best = -1, bd = -0.85;
          for (const f of net.adj[m]) { if (f === e || net.attr[f].kind !== 2 || !alive(net.attr[f], y)) continue; const v = unit(net, f, m), dot = u[0] * v[0] + u[1] * v[1]; if (dot < bd) { bd = dot; best = f; } }
          n = m; e = best;
        }
      }
      if (line.length < 3) continue;
      line.sort((a, b) => a[1] - b[1]);
      const ps = line.map(([n]) => at(byNode.get(n))), C = Math.min(90, Math.max(...ps.map(p => p.cycle)));
      const offs = greenWaveOffsets(line.map(([, d]) => d - line[0][1]), { speed: 11, cycle: C });
      line.forEach(([n], k) => {
        if (seen.has(n)) return; seen.add(n);
        const p = ps[k], lost = p.phases.reduce((s, q) => s + q.amber + q.allRed, 0), g = p.phases.reduce((s, q) => s + q.green, 0);
        for (const q of p.phases) q.green = Math.round(Math.max(6, q.green * (C - lost) / g) * 10) / 10;
        p.cycle = p.phases.reduce((s, q) => s + q.green + q.amber + q.allRed, 0);
        // the arterial's phase starts its green when the platoon arrives: offset = -(travel time) mod cycle
        p.offset = Math.round((((-offs[k]) % p.cycle) + p.cycle) % p.cycle * 10) / 10; p.wave = 1;
      });
    }
  }
}
// the length of a street from node n along edge e to the next junction or end (through bends), up to cap
export function armLen(net, n, e, use, cap = 80) {
  let L = 0, cur = n, ed = e;
  for (let g = 0; g < 60 && L < cap; g++) {
    L += net.length(ed); const m = net.other(ed, cur), adj = net.adj[m].filter(use);
    if (adj.length !== 2) break;
    ed = adj[0] === ed ? adj[1] : adj[0]; cur = m;
  }
  return L;
}
// the multi-storey: on a grid lot of a fair size 500-1100 m from the centre near a main street, from 1968
function planDepot(plan, lines, ids, parking = null) {
  const tram = lines.find(l => l.kind === 'tram'); if (!tram) return null;
  const C = plan.site.centre, ends = [tram.path[0], tram.path[tram.path.length - 1]].sort((a, b) => Math.hypot(b[0] - C[0], b[1] - C[1]) - Math.hypot(a[0] - C[0], a[1] - C[1]));
  const end = ends[0], lotsOf = new Map(), onLot = new Map();
  for (const l of plan.lots) { if (!lotsOf.has(l.block)) lotsOf.set(l.block, []); lotsOf.get(l.block).push(l.id); }
  for (const b of plan.buildings) if (b.lot0 !== undefined) { if (!onLot.has(b.lot0)) onLot.set(b.lot0, []); onLot.get(b.lot0).push(b); }
  let best = null, bs = Infinity;
  for (const gb of plan.gridBlocks ?? []) {
    if (gb.area < 1800 || gb.area > 7000) continue;
    const d = Math.hypot(gb.cx - end[0], gb.cz - end[1]); if (d > 450 || d >= bs) continue;
    const bl = (lotsOf.get(gb.id) ?? []).flatMap(id => onLot.get(id) ?? []);
    if (bl.some(b => b.use === 'civic' || b.site || ['church', 'station', 'market'].includes(b.type))) continue;
    if (parking?.block === gb.id) continue;
    bs = d; best = { gb, bl };
  }
  if (!best) return null;
  const from = 1900, to = 1963;
  for (const b of best.bl) { if (b.born < from && (b.died ?? 1e9) > from) b.died = from; else if (b.born >= from && b.born < to) b.died = b.born; }
  return { poly: best.gb.poly, from, to, block: best.gb.id, line: tram.id, cleared: best.bl.length };
}
function planParking(plan) {
  // a whole grid block (its lots are narrow strips) of a fair size 450-1200 m from the centre, nothing civic on it
  const C = plan.site.centre, year = 1968, lotsOf = new Map();
  for (const l of plan.lots) { if (!lotsOf.has(l.block)) lotsOf.set(l.block, []); lotsOf.get(l.block).push(l.id); }
  const onLot = new Map(); for (const b of plan.buildings) if (b.lot0 !== undefined) { if (!onLot.has(b.lot0)) onLot.set(b.lot0, []); onLot.get(b.lot0).push(b); }
  let best = null, bs = -Infinity;
  for (const gb of plan.gridBlocks ?? []) {
    if (gb.area < 1400 || gb.area > 4200) continue;
    const d = Math.hypot(gb.cx - C[0], gb.cz - C[1]); if (d < 450 || d > 1200) continue;
    const bl = (lotsOf.get(gb.id) ?? []).flatMap(id => onLot.get(id) ?? []);
    if (bl.some(b => b.use === 'civic' || b.site || ['church', 'station', 'market'].includes(b.type))) continue;
    const s = -Math.abs(d - 750) / 100 - Math.abs(gb.area - 2600) / 1000;
    if (s > bs) { bs = s; best = { gb, bl }; }
  }
  if (!best) return null;
  for (const b of best.bl) { if ((b.died ?? 1e9) > year) b.died = Math.max(b.born, year); if (b.born >= year) b.died = b.born; }
  return { poly: best.gb.poly, front: best.gb.front, year, levels: 5, block: best.gb.id, cleared: best.bl.length };
}
const unit = (net, e, n) => { const m = net.other(e, n), L = net.length(e) || 1; return [(net.x[m] - net.x[n]) / L, (net.z[m] - net.z[n]) / L]; };

export async function planTransport(plan, { world = null, econ = null, onProgress = () => {} } = {}) {
  const t0 = performance.now(), ids = pageIds(plan.net), times = {};
  const junctions = planJunctions(plan, ids, { onProgress: (v, w) => onProgress(v * 0.6, w) }); times.junctions = Math.round(performance.now() - t0);
  let lines = [], canals = [];
  try { lines = planLines(plan, ids, { econ, world }); } catch (e) { console.warn('transport lines', e); }
  times.lines = Math.round(performance.now() - t0);
  try { canals = planCanal(plan, { econ, world }); } catch (e) { console.warn('transport canal', e); }
  times.canals = Math.round(performance.now() - t0);
  // a multi-storey car park near the centre from the late 1960s (what stood on its lot comes down)
  let parking = null, depot = null;
  try { parking = planParking(plan); } catch (e) { console.warn('transport parking', e); }
  // the tram depot by the first electric tram line's outer end (1900 to the trams' end)
  try { depot = planDepot(plan, lines, ids, parking); } catch (e) { console.warn('transport depot', e); }
  return { junctions, lines, canals, parking, depot, times };
}
