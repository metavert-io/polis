// Public transport by era, laid from demand (Daedala's demandLoads / layLines / placeStops: trips from homes to jobs on the
// year's streets, lines along the busiest corridors): horse omnibuses from the 1830s, horse trams from the 1870s, electric
// trams with overhead wires from 1900 to the 1960s, buses from the 1920s (taking over the tram routes in the 1960s), a
// light-rail line through the centre from the late 1990s; a ferry across the bay from the 1850s; commuter trains on the
// main line with suburban stations from the 1890s. Jobs are the economy's when it has them, else the city's
// shops, offices, works and civic buildings. Plain data in the page's ids.
import { demandLoads, layLines, placeStops, centroid } from 'daedala/city';

const ERAS = [
  { kind: 'omnibus', from: 1835, to: 1890, year: 1845, count: 2, spacing: 450, minLength: 1000, maxLength: 3000, headway: 900, colour: [0.45, 0.12, 0.1] },
  { kind: 'horsetram', from: 1872, to: 1903, year: 1880, count: 3, spacing: 400, minLength: 1300, maxLength: 3500, headway: 600, colour: [0.15, 0.32, 0.2] },
  { kind: 'tram', from: 1900, to: 1963, year: 1910, count: 5, spacing: 380, minLength: 1600, maxLength: 5200, headway: 300, colour: [0.7, 0.12, 0.08] },
  { kind: 'bus', from: 1925, to: 1963, year: 1930, count: 2, spacing: 380, minLength: 1500, maxLength: 5000, headway: 900, colour: [0.15, 0.25, 0.45] },
  { kind: 'bus', from: 1963, to: 1e9, year: 1965, count: 6, spacing: 360, minLength: 1500, maxLength: 6500, headway: 420, colour: [0.82, 0.28, 0.08] },
  { kind: 'lightrail', from: 1998, to: 1e9, year: 2000, count: 1, spacing: 600, minLength: 2500, maxLength: 7500, headway: 360, colour: [0.1, 0.45, 0.55], main: true },
];
const alive = (a, y) => (a.year ?? 0) <= y && (a.until ?? 1e9) > y;

export function planLines(plan, ids, { econ = null, world = null } = {}) {
  const net = plan.net, C = plan.site.centre, out = [];
  const W = (b) => { if (!b.lot) return 0; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of b.lot) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } return Math.max(20, (x1 - x0) * (z1 - z0)) * (b.storeys ?? 2); };
  const named = (x, z) => {
    if (plan.station && Math.hypot(x - plan.station[0], z - plan.station[1]) < 250) return 'Station';
    if (plan.harbour && Math.hypot(x - plan.harbour[0], z - plan.harbour[1]) < 700) return 'Harbour';
    if (Math.hypot(x - C[0], z - C[1]) < 160) return 'Market';
    return null;
  };
  let lineId = 0;
  for (const era of ERAS) {
    const y = era.year, use = e => { const a = net.attr[e]; return a.kind >= 1 && a.kind <= 2 && alive(a, y) && (!era.main || a.kind === 2); };
    const origins = [], dests = [];
    for (const b of plan.buildings) {
      if (b.born > y || (b.died ?? 1e9) <= y || !b.lot) continue;
      const c = centroid(b.lot), w = W(b);
      if (b.use === 'home') origins.push({ x: c[0], z: c[1], w }); else dests.push({ x: c[0], z: c[1], w: w * (b.use === 'office' ? 2 : 1) });
    }
    // the economy's jobs where it has them
    // (econ: economyAPI(plan.economy) when the economy is planned; a plain object with the same fields also works)
    try { const J = typeof econ?.jobs === 'function' ? econ.jobs(y) : null, sites = typeof econ?.sites === 'function' ? econ.sites() : Array.isArray(econ?.sites) ? econ.sites : []; if (J) for (const s of sites) { const j = J.bySite?.[s.id]; if (j && s.pos) dests.push({ x: s.pos[0], z: s.pos[1], w: j * 40 }); } } catch (e) { void e; }
    if (origins.length < 50 || dests.length < 10) continue;
    const d = demandLoads(net, { origins, dests, use, cost: a => (a.kind === 2 ? 0.7 : 1), scale: y < 1900 ? 1200 : 2500, zones: 28 });
    const lines = layLines(net, d.load, { count: era.count, minLength: era.minLength, maxLength: era.maxLength, use, turn: 0.1, fade: 0.1 });
    for (const l of lines) {
      const stops = placeStops(net, l, { spacing: era.spacing, snap: 70 }).map((s, k) => { const n = l.nodes[s.k]; return { x: net.x[n], z: net.z[n], s: Math.round(s.s * 10) / 10, k: s.k, name: named(net.x[n], net.z[n]) ?? `Stop ${k + 1}` }; });
      out.push({ id: `L${++lineId}`, kind: era.kind, name: `${{ omnibus: 'Omnibus', horsetram: 'Horse tram', tram: 'Tram', bus: 'Bus', lightrail: 'Light rail' }[era.kind]} ${lineId}`, from: era.from, to: era.to, edges: l.edges.map(e => ids.edge[e]), nodes: l.nodes.map(n => ids.node[n]), path: l.nodes.map(n => [Math.round(net.x[n] * 10) / 10, Math.round(net.z[n] * 10) / 10]), length: Math.round(l.length), stops, headway: era.headway, colour: era.colour, demand: Math.round(l.served) });
    }
  }
  // the ferry across the bay
  try { const f = planFerry(plan, world); if (f) out.push({ id: `L${++lineId}`, ...f }); } catch (e) { console.warn('ferry', e); }
  // commuter trains on the main line, goods trains on the main line and the port branch
  plan.rails.forEach((r, ri) => {
    const L = []; let acc = 0; for (let i = 0; i < r.pts.length; i++) { if (i) acc += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); L.push(acc); }
    if (r.name === 'main line') {
      // suburban stations: at grade, where the town is, about every 1.8 km out from the station
      const stops = [{ x: r.pts[0][0], z: r.pts[0][1], s: 0, i: 0, name: 'Station' }];
      let last = 0;
      for (let i = 1; i < r.pts.length - 1; i++) {
        if (L[i] - last < 1600 || r.kind[i] !== 0 || L[i] > 9000) continue;
        const [x, z] = r.pts[i]; let near = 0; for (const l of plan.lots) if (Math.abs(l.cx - x) < 400 && Math.abs(l.cz - z) < 400) near++;
        if (near < 40) continue;
        stops.push({ x, z, s: Math.round(L[i]), i, name: `Halt ${stops.length}` }); last = L[i];
      }
      if (stops.length >= 2) out.push({ id: `L${++lineId}`, kind: 'commuter', name: 'Commuter line', from: Math.max(1890, r.year + 15), to: 1e9, rail: ri, stops, end: stops[stops.length - 1].s, path: r.pts.slice(0, stops[stops.length - 1].i + 1), headway: 1200, colour: [0.2, 0.2, 0.22] });
    }
    out.push({ id: `L${++lineId}`, kind: 'goods', name: r.name === 'main line' ? 'Goods: main line' : 'Goods: to the port', from: r.year + 2, to: 1e9, rail: ri, stops: [{ x: r.pts[0][0], z: r.pts[0][1], s: 0, i: 0, name: 'Yard' }], end: Math.round(acc), headway: r.name === 'main line' ? 2400 : 1800, colour: [0.25, 0.2, 0.16] });
  });
  return out;
}

// A ferry: from the quay nearest the harbour across open water to the far shore (1.2 to 4.5 km, nine tenths of the way
// over water), landing near a street
function planFerry(plan, world) {
  if (!plan.harbour || !world || !plan.quays.length) return null;
  const H = plan.harbour, net = plan.net;
  let A = null, ad = Infinity; for (const q of plan.quays) for (const p of q.line) { const d = Math.hypot(p[0] - H[0], p[1] - H[1]); if (d < ad) { ad = d; A = p; } }
  if (!A) return null;
  const wet = (x, z) => !!world.waterAt(x, z).kind;
  // step A out to the water's edge on its seaward side
  let Aw = null; for (let a = 0; a < 16 && !Aw; a++) { const d = [Math.cos(a / 8 * Math.PI), Math.sin(a / 8 * Math.PI)]; if (wet(A[0] + d[0] * 30, A[1] + d[1] * 30) && wet(A[0] + d[0] * 60, A[1] + d[1] * 60)) Aw = [A[0] + d[0] * 18, A[1] + d[1] * 18]; }
  if (!Aw) return null;
  let best = null, bs = -Infinity;
  for (const c of world.pack?.coast ?? []) for (let i = 0; i < c.points.length; i += 6) {
    const B = [c.points[i], c.points[i + 1]], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 1200 || L > 4500) continue;
    let w = 0, n = 0; for (let t = 0.05; t < 0.95; t += 0.02) { n++; if (wet(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t)) w++; }
    if (w / n < 0.9) continue;
    const e = net.nearestEdge(B[0], B[1], 350); if (e.edge < 0) continue;
    const s = L - e.d * 2; if (s > bs) { bs = s; best = B; }
  }
  if (!best) return null;
  // the far pier: just off the land on the water side, facing back across
  const dir = [best[0] - Aw[0], best[1] - Aw[1]], dl = Math.hypot(...dir), u = [dir[0] / dl, dir[1] / dl];
  let Bw = best; for (let s = 0; s < 200 && !wet(Bw[0], Bw[1]); s += 5) Bw = [best[0] - u[0] * s, best[1] - u[1] * s];
  Bw = [Bw[0] - u[0] * 12, Bw[1] - u[1] * 12];
  // the path: a gentle curve between the piers
  const path = [], n = 24, side = [-u[1], u[0]], bow = Math.min(200, dl * 0.08);
  for (let k = 0; k <= n; k++) { const t = k / n, b = Math.sin(t * Math.PI) * bow; path.push([Math.round((Aw[0] + (Bw[0] - Aw[0]) * t + side[0] * b) * 10) / 10, Math.round((Aw[1] + (Bw[1] - Aw[1]) * t + side[1] * b) * 10) / 10]); }
  const length = path.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0), 0), speed = 6;
  return { kind: 'ferry', name: 'Ferry across the bay', from: 1850, to: 1e9, path, length: Math.round(length), piers: [{ x: Aw[0], z: Aw[1], yaw: Math.atan2(u[1], u[0]) + Math.PI }, { x: Bw[0], z: Bw[1], yaw: Math.atan2(u[1], u[0]) }], stops: [{ x: Aw[0], z: Aw[1], s: 0, name: 'Harbour pier' }, { x: Bw[0], z: Bw[1], s: Math.round(length), name: 'Far shore pier' }], headway: 1800, crossing: Math.round(length / speed + 60), dwell: 240, speed, demand: 120, colour: [0.9, 0.9, 0.86] };
}
