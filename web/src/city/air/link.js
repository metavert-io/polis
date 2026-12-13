// The airport's rail link (in the city's worker, right after transport is planned): a light-rail line from the station
// through the centre to the terminal (1998), laid as transport lays its own (the quickest way over the year's main streets and
// the airport road, stops by placeStops), so transport draws its rails, wires, stops and trams and runs it like any other
// line.
import { networkDijkstra, placeStops } from 'daedala/city';
import { pageIds } from '../transport/plan.js';

export const LINK_YEAR = 1998;
export function airLink(plan) {
  const air = plan.air, port = air?.fields.find(f => f.kind === 'land' && f.to >= 1e9);
  if (!port || !plan.transport || !port.road?.length) return null;
  const net = plan.net, y = LINK_YEAR, ids = pageIds(net);
  const alive = a => a.kind >= 1 && a.kind <= 2 && (a.year ?? 0) <= y && (a.until ?? 1e9) > y && !a.bridge;
  const nearestNode = (p, r = 400) => { let best = -1, bd = r; for (const n of net.nodesNear(p[0], p[1], r)) { if (!net.adj[n].some(e => alive(net.attr[e]))) continue; const d = Math.hypot(net.x[n] - p[0], net.z[n] - p[1]); if (d < bd) { bd = d; best = n; } } return best; };
  const from = nearestNode(plan.station ?? plan.site.centre, 500), to = nearestNode(port.road[0], 300);
  if (from < 0 || to < 0) return null;
  // the quickest way: main streets and the airport road favoured
  const { prev } = networkDijkstra(net, [from], (a) => (alive(a) ? (a.kind === 2 || a.air ? 0.7 : 1.4) : Infinity));
  const edges = [], nodes = [to];
  for (let n = to, guard = 0; n !== from && guard++ < 20000; ) { const e = prev[n]; if (e < 0) return null; edges.push(e); n = net.other(e, n); nodes.push(n); }
  edges.reverse(); nodes.reverse();
  if (edges.length < 3) return null;
  let length = 0; for (const e of edges) length += net.length(e);
  const stops = placeStops(net, { edges, nodes }, { spacing: 650, snap: 80 }).map((s, k, all) => { const n = nodes[s.k]; return { x: net.x[n], z: net.z[n], s: Math.round(s.s * 10) / 10, k: s.k, name: k === 0 ? 'Station' : k === all.length - 1 ? 'Airport' : `Stop ${k + 1}` }; });
  const line = { id: 'AIR1', kind: 'lightrail', name: 'Airport line', from: y, to: 1e9, edges: edges.map(e => ids.edge[e]), nodes: nodes.map(n => ids.node[n]), path: nodes.map(n => [Math.round(net.x[n] * 10) / 10, Math.round(net.z[n] * 10) / 10]), length: Math.round(length), stops, headway: 600, colour: [0.45, 0.16, 0.5], demand: 1400, air: true };
  plan.transport.lines.push(line);
  air.link = { line: line.id, from: y, length: line.length, stops: stops.length };
  return line;
}
