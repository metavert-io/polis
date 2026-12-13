// Transport's checks on the default world (npm test): plans the city and its transport, then asserts
//   - junction control by era: nothing before the 1830s, constables at the busiest crossings before signals, a mix of
//     signals, stop signs, give-ways and all-way stops in the 1940s and today, roundabouts and pedestrian crossings
//     today, green waves along the arterials;
//   - every signal's phases give each of its arms a green, its cycle within 30-120 s;
//   - lines by era from demand (horse omnibus, horse tram, electric tram, bus, light rail, a ferry, commuter trains),
//     each a connected route with stops at sensible spacings;
//   - the canal: level pounds climbing by locks of at most 3.2 m, the water in a shallow cut;
//   - the traffic obeys: the year's streets round a busy signal junction with the plan's controls, run for four minutes
//     with Daedala's traffic: no two conflicting movements in any junction's box, nobody entering on red, nobody running
//     into the car ahead, and cars getting through.
// Needs web/public/data/world-default.{json,bin}; without it the checks are reported as known (not built).
import { graph } from 'daedala';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Network, createTraffic, IDM_URBAN, junctionTable, signalState, arms } from 'daedala/city';
import { readPack } from '../web/src/world/packio.js';
import { createWorld } from '../web/src/world/access.js';
import { planCity } from '../web/src/city/plan.js';
import { planTransport } from '../web/src/city/transport/plan.js';
import { localControls } from '../web/src/city/transport/micro.js';
import { economyAPI } from '../web/src/city/economy/api.js';

const base = fileURLToPath(new URL('../web/public/data/world-default', import.meta.url));
let stats: Record<string, number> | null = null;
if (existsSync(base + '.json') && existsSync(base + '.bin')) {
  const j = JSON.parse(readFileSync(base + '.json', 'utf8')), b = readFileSync(base + '.bin');
  const pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const plan: any = await planCity(pack, { seed: 11 });
  const world: any = createWorld(); world.setPack(pack);
  const tp: any = await planTransport(plan, { world, econ: plan.economy ? economyAPI(plan.economy) : null });
  const net = Network.fromJSON(plan.net.toJSON());   // the page's numbering, as the plan's ids are
  const byNode = new Map(tp.junctions.map((q: any) => [q.node, q]));
  const periodAt = (n: number, y: number) => { const q: any = byNode.get(n); if (!q) return null; return q.periods.find((p: any) => p.from <= y && p.to > y) ?? null; };
  const count = (y: number, f: (p: any) => boolean) => tp.junctions.filter((q: any) => { const p = periodAt(q.node, y); return p && f(p); }).length;
  stats = {
    j1450: count(1450, p => p.control !== 'none'),
    hand1880: count(1880, p => p.control === 'signal' && p.era === 'hand'), other1880: count(1880, p => p.control !== 'none' && p.control !== 'signal'),
    sig1940: count(1940, p => p.control === 'signal'), stop1940: count(1940, p => p.control === 'stop'), give1940: count(1940, p => p.control === 'giveway'),
    sig2020: count(2020, p => p.control === 'signal'), stop2020: count(2020, p => p.control === 'stop'), give2020: count(2020, p => p.control === 'giveway'), all2020: count(2020, p => p.control === 'allstop'), round2020: count(2020, p => p.control === 'roundabout'),
    cross2020: tp.junctions.reduce((s: number, q: any) => s + (periodAt(q.node, 2020)?.crossings?.length ?? 0), 0), wave2020: count(2020, p => !!p.wave),
  };
  // signal plans: each arm standing then green in exactly one phase; sane cycles
  let badPhase = 0, badCycle = 0;
  for (const q of tp.junctions as any[]) for (const p of q.periods) {
    if (p.control !== 'signal') continue;
    const y = p.from, use = (e: number) => { const a = net.attr[e]; return a.kind >= 1 && (a.year ?? 0) <= y && (a.until ?? 1e9) > y && !a.bridge; };
    for (const a of arms(net, q.node, use)) if (p.phases.filter((ph: any) => ph.edges.includes(a.e)).length !== 1) badPhase++;
    if (p.cycle < 30 || p.cycle > 120) badCycle++;
  }
  Object.assign(stats, { badPhase, badCycle });
  // lines
  const kinds = (y: number) => new Set(tp.lines.filter((l: any) => l.from <= y && l.to > y).map((l: any) => l.kind));
  let badLine = 0, badStops = 0;
  for (const l of tp.lines) {
    if (!l.edges) continue;
    for (let i = 0; i < l.edges.length; i++) { const e = l.edges[i], s = new Set([net.a[e], net.b[e]]); if (!s.has(l.nodes[i]) || !s.has(l.nodes[i + 1])) badLine++; }
    if (l.stops.length < 2) badStops++;
    for (let i = 1; i < l.stops.length; i++) { const g = l.stops[i].s - l.stops[i - 1].s; if (g < 120 || g > 1100) badStops++; }
  }
  Object.assign(stats, { omnibus: +kinds(1850).has('omnibus'), horsetram: +kinds(1885).has('horsetram'), tram: +kinds(1920).has('tram'), bus: +kinds(1970).has('bus'), lightrail: +kinds(2010).has('lightrail'), ferry: +kinds(1900).has('ferry'), commuter: +kinds(1950).has('commuter'), lines: tp.lines.length, badLine, badStops });
  // the canal
  const c = tp.canals[0];
  if (c) {
    let down = 0, high = 0; for (let i = 1; i < c.level.length; i++) if (c.level[i] < c.level[i - 1] - 1e-9) down++;
    for (let i = 0; i < c.path.length; i++) { const g = world.baseHeightAt(c.path[i][0], c.path[i][1]); if (c.level[i] > g + 1.5) high++; }
    Object.assign(stats, { canal: 1, locks: c.locks.length, maxRise: Math.max(...c.locks.map((l: any) => l.rise)), down, highShare: high / c.path.length });
  } else Object.assign(stats, { canal: 0, locks: 0, maxRise: 0, down: 0, highShare: 0 });
  // the traffic obeys: the year's streets within 600 m of the busiest signal junction near the centre, as cars.js makes them
  const y = 2020, C = plan.site.centre;
  const sig = (tp.junctions as any[]).filter(q => periodAt(q.node, y)?.control === 'signal').sort((p, q) => Math.hypot(p.x - C[0], p.z - C[1]) - Math.hypot(q.x - C[0], q.z - C[1]))[2];
  const tnet = new Network({ snap: 1.5, cell: 80 }), R = 600;
  for (const e of net.edgesNear(sig.x - R, sig.z - R, sig.x + R, sig.z + R)) { const a = net.attr[e]; if (a.kind < 1 || a.bridge || (a.year ?? 0) > y || (a.until ?? 1e9) <= y) continue; tnet.addSegment(net.x[net.a[e]], net.z[net.a[e]], net.x[net.b[e]], net.z[net.b[e]], { kind: a.kind, width: a.width, year: a.year, until: a.until ?? 1e9 }); }
  const L = localControls(tnet, net, periodAt, y);
  const tr = createTraffic(tnet, { cars: 260, seed: 5, idm: IDM_URBAN, ...L.options });
  const juncs = tnet.nodes().map((n: number) => [n, tr.junction(n)]).filter(([, q]: any) => q);
  const tables = new Map(juncs.map(([n, q]: any) => [n, junctionTable(tnet, n, { radius: q.radius })]));
  let conflicts = 0, redRuns = 0, through = 0, overlap = 0; const seen = new Set();
  const P0 = [0, 0], P1 = [0, 0];
  for (let s = 0; s < 2400; s++) {
    tr.step(0.1);
    if (s % 2) continue;
    for (const [n, q] of juncs as any[]) {
      const inside: any[] = [];
      for (const car of tr.cars as any[]) {
        if (Math.abs(car.x - tnet.x[n]) > 40 || Math.abs(car.z - tnet.z[n]) > 40) continue;
        tr.pointAt(car, 0, P0); tr.pointAt(car, car.len, P1);
        if (Math.hypot(P0[0] - tnet.x[n], P0[1] - tnet.z[n]) > q.radius && Math.hypot(P1[0] - tnet.x[n], P1[1] - tnet.z[n]) > q.radius) continue;
        // its movement: the one it holds, else the last time it came through this node
        let k = -1; for (let i = car.hist.length - 1; i >= 0; i--) if (tnet.other(car.hist[i][0], car.hist[i][1]) === n) { k = i; break; }
        const m = q.res.get(car) ?? (k >= 0 ? [car.hist[k][0], car.hist[k + 1]?.[0] ?? car.e] : null);
        if (!m) continue;
        inside.push(m);
        const key = car.id * 100000 + n; if (!seen.has(key)) { seen.add(key); through++; if (q.kind === 'signal') { const st = tr.signalOf(n, m[0]); if (st && st[0] === 'red' && k < 0 && st[1] < (q.plan?.cycle ?? 60) - 4) redRuns++; } }
      }
      const t: any = tables.get(n);
      for (let a = 0; a < inside.length; a++) for (let b = a + 1; b < inside.length; b++) if (inside[a][0] !== inside[b][0] && t.conflicts(inside[a][0], inside[a][1], inside[b][0], inside[b][1])) { conflicts++; if (process.env.TDBG && conflicts < 6) console.log('conflict', q.kind, n, JSON.stringify(inside[a]), JSON.stringify(inside[b]), q.radius.toFixed(1), tnet.adj[n].length, [...q.res.values()].map(m => m.join('>')).join(' ')); }
    }
    // nobody into the car ahead in a lane
    const lanes = new Map(); for (const car of tr.cars as any[]) { const key = car.e * 2 + (tnet.a[car.e] === car.from ? 0 : 1); if (!lanes.has(key)) lanes.set(key, []); lanes.get(key).push(car); }
    for (const l of lanes.values()) { l.sort((p: any, q: any) => p.s - q.s); for (let i = 1; i < l.length; i++) if (l[i].s - l[i].len - l[i - 1].s < -0.5 && !(l[i].yieldUntil > tr.now())) overlap++; }
  }
  Object.assign(stats, { simJunctions: juncs.length, conflicts, redRuns, through, overlap });
}

export default graph('transport', g => {
  const s = g.generate('plan', { params: { stats: stats ?? { missing: 1 } }, code: ({ params, detail }: any) => { Object.assign(detail, params.stats); return { P: [0, 0, 0] }; } });
  const known = stats ? '' : '2026-12-13: no default world baked (run tools/worldpack.mjs)';
  g.assert('no_control_before_1830', s, { expect: 'detail.j1450 == 0', known });
  g.assert('constables_before_signals', s, { expect: ['detail.hand1880 >= 2', 'detail.other1880 == 0'], values: ['detail.hand1880'], known });
  g.assert('a_mix_in_1940', s, { expect: ['detail.sig1940 >= 15', 'detail.stop1940 >= 50', 'detail.give1940 >= 50'], values: ['detail.sig1940', 'detail.stop1940', 'detail.give1940'], known });
  g.assert('a_mix_today', s, { expect: ['detail.sig2020 >= 50', 'detail.stop2020 >= 100', 'detail.give2020 >= 100', 'detail.all2020 >= 5', 'detail.round2020 >= 2', 'detail.cross2020 >= 200', 'detail.wave2020 >= 20'], values: ['detail.sig2020', 'detail.stop2020', 'detail.give2020', 'detail.all2020', 'detail.round2020', 'detail.cross2020', 'detail.wave2020'], known });
  g.assert('signal_plans', s, { expect: ['detail.badPhase == 0', 'detail.badCycle == 0'], known });
  g.assert('lines_by_era', s, { expect: ['detail.omnibus == 1', 'detail.horsetram == 1', 'detail.tram == 1', 'detail.bus == 1', 'detail.lightrail == 1', 'detail.ferry == 1', 'detail.commuter == 1', 'detail.badLine == 0', 'detail.badStops == 0'], values: ['detail.lines'], known });
  g.assert('the_canal', s, { expect: ['detail.canal == 1', 'detail.locks >= 3', 'detail.maxRise <= 3.2', 'detail.down == 0', 'detail.highShare < 0.05'], values: ['detail.locks', 'detail.maxRise', 'detail.highShare'], known });
  g.assert('traffic_obeys', s, { expect: ['detail.conflicts == 0', 'detail.redRuns == 0', 'detail.overlap == 0', 'detail.through > 300'], values: ['detail.simJunctions', 'detail.through', 'detail.conflicts', 'detail.redRuns', 'detail.overlap'], known });
});
