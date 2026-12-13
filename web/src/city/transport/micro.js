// The local streets near the camera made ready for Daedala's car-following traffic: each node mapped back to the city's
// node at the same place, each junction given its control for the year (signal phases, the priority road, crossings
// placed along the arm on whichever short edge they fall), roundabouts turned into rings (in the local network only),
// and the options createTraffic takes for them. Shared by the page (index.js makeTraffic) and the scene checks.
import { makeRoundabout } from 'daedala/city';

export const halfCarriage = a => Math.max(1.2, (a.width ?? 8) / 2 - ([0, 2.6, 4.2, 0][a.kind] ?? 0));

export function localControls(tnet, net, periodAt, y) {
  const n2p = new Int32Array(tnet.x.length).fill(-1);
  for (const n of tnet.nodes()) n2p[n] = net.nearestNode(tnet.x[n], tnet.z[n], 0.8);
  const tedge = (pe, n) => { for (const e of tnet.adj[n]) { const m = tnet.other(e, n); if (net.edgeBetween(n2p[n], n2p[m]) === pe) return e; } return -1; };
  const specs = new Map(), rings = [], crossings = [];
  for (const n of tnet.nodes()) {
    if (tnet.adj[n].length < 3 || n2p[n] < 0) continue;
    const p = periodAt(n2p[n], y); if (!p) continue;
    const spec = { control: p.control, major: p.major.map(e => tedge(e, n)).filter(e => e >= 0), radius: p.radius };
    if (p.phases) { spec.phases = p.phases.map(ph => ({ ...ph, edges: ph.edges.map(e => tedge(e, n)).filter(e => e >= 0) })); spec.cycle = p.cycle; spec.offset = p.offset; }
    // a crossing s metres out along the arm: on whichever short edge of the arm that falls
    for (const c of p.crossings ?? []) {
      let e = tedge(c.edge, n), cur = n, acc = 0;
      for (let g = 0; g < 30 && e >= 0; g++) { const L = tnet.length(e); if (acc + L > c.s) { crossings.push({ edge: e, node: cur, s: c.s - acc, kind: c.kind, rate: y > 1990 ? 0.05 : 0.03 }); break; } acc += L; const m = tnet.other(e, cur), adj = tnet.adj[m]; if (adj.length !== 2) break; e = adj[0] === e ? adj[1] : adj[0]; cur = m; }
    }
    specs.set(n, spec);
  }
  // roundabouts: the node becomes a ring (only in this local network: the city's streets keep their junction)
  for (const [n, spec] of [...specs]) {
    if (spec.control !== 'roundabout') continue;
    const ra = makeRoundabout(tnet, n, { radius: Math.max(7, spec.radius - 3) });
    specs.delete(n);
    if (!ra) continue;
    for (const [rn, s] of ra.controls) specs.set(rn, { ...s, radius: 3 });
    rings.push({ node: n2p[n], centre: ra.centre, radius: ra.radius, ring: ra.ringEdges, arms: ra.arms.map(a => ({ edge: a.edge, node: a.node, outer: tnet.other(a.edge, a.node) })) });
    for (let k = 0; k < crossings.length; k++) if (crossings[k].node === n) crossings.splice(k--, 1);
  }
  // the local net grew (ring nodes): extend the map
  const n2p2 = new Int32Array(tnet.x.length).fill(-1); n2p2.set(n2p.subarray(0, Math.min(n2p.length, n2p2.length)));
  const options = {
    control: n => specs.get(n) ?? (tnet.adj[n].some(e => tnet.attr[e].kind === 3) && tnet.adj[n].length >= 3 ? { control: 'giveway', major: tnet.adj[n].filter(e => tnet.attr[e].kind === 3) } : null),
    junctionRadius: n => specs.get(n)?.radius ?? Math.min(12, Math.max(3, ...tnet.adj[n].map(e => halfCarriage(tnet.attr[e]) + 1.5))),
    lane: a => (a.oneway ? 0 : Math.max(0.9, Math.min(1.9, halfCarriage(a) * 0.55))),
    crossings,
  };
  return { n2p: n2p2, tedge, specs, rings, crossings, options };
}
