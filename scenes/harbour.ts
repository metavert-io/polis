// The harbour's checks on the default world (npm test): plans the city and its harbour (ships/harbour.js), then runs the
// fleet (ships/fleet.js) through six hours of the harbour's clock in each period, and asserts:
//   - every route (in from the offings, out to each berth, the fishing grounds, the anchorage, the ferry's crossing) stays
//     on the water and off the piers and structures standing in its years, checked every 2 m;
//   - every ship afloat stays on the water every 10 s of the run (berthing alongside included; boats drawn up on the beach
//     aside, where they are meant to be ashore);
//   - no berth holds two ships at once (their berthed stays and the calendar's bookings);
//   - floating ships sit at their waterline: each one's heave is the mean of the sea's surface over its waterplane (the
//     page's own ocean), within a centimetre, and big ships pitch and roll no more than a few degrees in the page's sea (Hs about a metre with the swell);
//   - each period has traffic: ships of its own types, and trade at the berths.
// Needs web/public/data/world-default.{json,bin}; without it the checks are reported as known (not built).
import { graph } from 'daedala';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createOcean, floatPose } from 'daedala/solvers/ocean';
import { readPack } from '../web/src/world/packio.js';
import { createWorld } from '../web/src/world/access.js';
import { planCity } from '../web/src/city/plan.js';
import { planHarbour, harbourPassable, routeClear } from '../web/src/city/ships/harbour.js';
import { createFleet } from '../web/src/city/ships/fleet.js';
import { TYPES, PERIODS } from '../web/src/city/ships/types.js';

const base = fileURLToPath(new URL('../web/public/data/world-default', import.meta.url));
let stats: Record<string, number> | null = null;
if (existsSync(base + '.json') && existsSync(base + '.bin')) {
  const j = JSON.parse(readFileSync(base + '.json', 'utf8')), b = readFileSync(base + '.bin');
  const pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const world = createWorld(); world.setPack(pack);
  const plan = await planCity(pack, { seed: 11 });
  const H: any = planHarbour(pack, world, plan);
  // routes, by the years they are used in
  let routeBad = 0, routes = 0;
  const check = (pts: number[][], year: number) => { routes++; if (!routeClear(pts, harbourPassable(world, H, year), 2)) routeBad++; };
  for (const r of H.offRoutes) check(r, 1e9);
  for (const g of H.grounds) check(g.route, 1e9);
  for (const a of H.anchorage) check(a.route, 1e9);
  for (const br of H.berths) if (br.route && br.kind !== 'beach') check(br.route, br.years[1] - 1);
  if (H.ferry) check(H.ferry.path, 2020);
  // the sea the page draws (render/sea.js's ocean)
  const ocean = createOcean({ wind: 7, heading: 0.6, fetch: 40000, swell: { height: 0.8, period: 10, heading: 0.9 }, choppiness: 0.6, components: 40, swellComponents: 6, tile: 512, seed: 5 });
  let shipsBad = 0, samples = 0, overlaps = 0, bookOver = 0, floatErr = 0, tilt = 0, periodsWithTraffic = 0, ownTypes = 1, berthed = 0;
  for (const year of [1100, 1450, 1830, 1895, 2020]) {
    const ok = harbourPassable(world, H, year), F = createFleet(H, { year, tau: 40000, tod: 13 });
    const seen = new Set<string>();
    for (let tau = 40000; tau < 40000 + 6 * 3600; tau += 10) {
      if (tau % 600 === 0) F.update(tau, 13);
      for (const p of F.posesAt(tau)) {
        seen.add(p.ship.type);
        if (p.state === 'drawn up on the beach' || p.state === 'putting out' && p.ship.home?.kind === 'beach' || p.ship.home?.kind === 'beach' && p.state === 'coming home' && p.leg.kind !== 'path') continue;
        samples++; if (!ok(p.x, p.z)) shipsBad++;
        if (p.state === 'berthed') berthed++;
        // floating: a sample of them on the sea
        if (samples % 97 === 0) {
          const L = p.ship.L, B = p.ship.B, h = (x: number, z: number) => ocean.displacement(x, z, tau)[1];
          const fp = floatPose(h, p.x, p.z, p.yaw, { length: L * 0.92, beam: B * 0.9, samples: [3, 2] });
          // the waterline: the mean of the surface at the same samples (the plane through them passes through their mean)
          let m = 0, n = 0; for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) { const u = (i / 2 - 0.5) * L * 0.92 * 0.9, v0 = (k - 0.5) * B * 0.9 * 0.9, v = v0 * Math.sqrt(Math.max(0, 1 - (2 * u / (L * 0.92)) ** 2)), c = Math.cos(p.yaw), s = Math.sin(p.yaw); m += h(p.x + c * u - s * v, p.z + s * u + c * v); n++; }
          floatErr = Math.max(floatErr, Math.abs(fp.y - m / n));
          if (L > 40) tilt = Math.max(tilt, Math.abs(fp.pitch), Math.abs(fp.roll));
        }
      }
    }
    // berths: the berthed stays on each, and the calendar
    const occ = new Map<number, number[][]>();
    for (const s of F.ships) for (const l of s.legs) if (l.kind === 'hold' && l.berth !== undefined) { if (!occ.has(l.berth)) occ.set(l.berth, []); occ.get(l.berth)!.push([l.t0, l.t1]); }
    for (const [, L] of occ) { L.sort((a, c) => a[0] - c[0]); for (let i = 1; i < L.length; i++) if (L[i][0] < L[i - 1][1] - 1e-6) overlaps++; }
    for (const br of F.berths) { const L = F.calendar.bookings(br.id); for (let i = 1; i < L.length; i++) if (L[i].t0 < L[i - 1].t1 - 1e-6) bookOver++; }
    const P = PERIODS.find(q => year >= q.from && year < q.to)!;
    if (seen.size >= 2) periodsWithTraffic++;
    for (const t of seen) if (!(year >= TYPES[t].years[0] - 1 && year < TYPES[t].years[1] + 1)) ownTypes = 0;
    void P;
  }
  stats = { routes, routeBad, samples, shipsBad, overlaps, bookOver, floatErr, tiltDeg: tilt * 180 / Math.PI, periodsWithTraffic, ownTypes, berthed, berths: H.berths.length };
}

export default graph('harbour', g => {
  const s = g.generate('fleet', { params: { stats: stats ?? { missing: 1 } }, code: ({ params, detail }: any) => { Object.assign(detail, params.stats); return { P: [0, 0, 0] }; } });
  const known = stats ? '' : '2026-12-13: no default world baked (run tools/worldpack.mjs)';
  g.assert('routes_on_the_water', s, { expect: ['detail.routeBad == 0', 'detail.routes > 50'], values: ['detail.routes', 'detail.routeBad'], known });
  g.assert('ships_never_cross_land', s, { expect: ['detail.shipsBad == 0', 'detail.samples > 100000'], values: ['detail.samples', 'detail.shipsBad'], known });
  g.assert('berths_not_double_booked', s, { expect: ['detail.overlaps == 0', 'detail.bookOver == 0', 'detail.berthed > 1000'], values: ['detail.overlaps', 'detail.bookOver', 'detail.berthed'], known });
  g.assert('ships_float_at_their_waterline', s, { expect: ['detail.floatErr < 0.01', 'detail.tiltDeg < 7'], values: ['detail.floatErr', 'detail.tiltDeg'], known });
  g.assert('traffic_by_era', s, { expect: ['detail.periodsWithTraffic == 5', 'detail.ownTypes == 1'], values: ['detail.periodsWithTraffic'], known });
});
