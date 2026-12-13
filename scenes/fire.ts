// The fire's checks on the default world (npm test). Plans the city's history once (the great fire and its rebuild are
// planned inside it), then asserts:
//   - the great fire follows the wind: it runs downwind of the bakery much further than upwind;
//   - it follows the materials: the same night with the old town in brick and tile, far fewer houses burn (four fires each), and in the real
//     old town its timber houses burned at a higher share than its stone ones;
//   - firebreaks stop it: almost nothing beyond the band of houses pulled down burns, where without the break most does;
//   - the rebuild obeys the new rules: nothing built after them has timber walls or thatch, every street built after them
//     is at least the rules' width, the rebuilt quarter's houses stand behind the building line, its streets are straight
//     and on the grid's angle;
//   - the response time decides the outcome: the same warehouse fire found at once burns less than one found an hour
//     late, and less again than with no one coming; modern fires stay in one building;
//   - each era has its stations, each on a building of its own;
//   - the baked collapses come down: the timber house to a heap under five metres, a roof's pieces to its floor.
import { graph } from 'daedala';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildBuildings, distToSegment, centroid } from 'daedala/city';
import { readPack } from '../web/src/world/packio.js';
import { planCity } from '../web/src/city/plan.js';
import { runFire } from '../web/src/city/fire/history.js';
import { GREAT_FIRE, SERVICES, fireRules, wallOf, roofOf, withWall, withRoof, greatStartYear } from '../web/src/city/fire/rules.js';
import { cook } from 'daedala';
import { timber as collapseTimber, roof as collapseRoof } from './fire.bake.ts';

const base = fileURLToPath(new URL('../web/public/data/world-default', import.meta.url));
let stats: Record<string, number> | null = null;
if (existsSync(base + '.json') && existsSync(base + '.bin')) {
  const j = JSON.parse(readFileSync(base + '.json', 'utf8')), b = readFileSync(base + '.bin');
  const pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const plan: any = await planCity(pack, { seed: 11 });
  const B = plan.buildings, g = plan.fire.great, w = plan.site.wind, net = plan.net;
  const s0 = Array.from(g.b as Int32Array).indexOf(g.start), bx = g.G[s0 * 4], bz = g.G[s0 * 4 + 1];
  const along = (m: number) => (g.G[m * 4] - bx) * w[0] + (g.G[m * 4 + 1] - bz) * w[1];
  const n = g.b.length, burnedM: number[] = [];
  for (let m = 0; m < n; m++) if (g.T[m * 8] < 1e8 && g.how !== undefined && !g.saved.includes(g.b[m])) burnedM.push(m);
  // the wind: how far it ran each way from the bakery, and where the burned houses lie on average
  const ups = burnedM.map(along), downReach = Math.max(...ups), upReach = -Math.min(...ups), meanAlong = ups.reduce((a, v) => a + v, 0) / ups.length;
  // materials: the share of each wall that burned, of the houses standing that night
  const startY = greatStartYear(), stood = B.map((x: any, k: number) => [x, k]).filter(([x]: any) => x.lot && x.born <= startY && x.died > startY);
  const burnedSet = new Set(g.burned), share = (wall: string) => { const s = stood.filter(([x]: any) => wallOf(x.style) === wall); return s.filter(([, k]: any) => burnedSet.has(k)).length / Math.max(1, s.length); };
  const timberShare = share('timber'), stoneShare = share('stone');
  // the same night with the old town in brick and tile (a copy of the plan's buildings, the same fire)
  const brickPlan = { ...plan, buildings: B.map((x: any) => (x.born <= startY && x.died > startY ? { ...x, style: withRoof(withWall(x.style, 'brick'), 'tile') } : x)) };
  const run = (p: any, opts: any = {}) => runFire({ plan: p, net, year: startY, start: g.start, wind: { speed: GREAT_FIRE.weather[0][1], toward: w }, weather: GREAT_FIRE.weather, seed: 11 + 1690, radius: 2000, great: true, service: SERVICES[0], maxHours: 110, ...opts });
  // (both without firebreaks or chains, over the first six hours; four fires each, as one fire is one draw of the brands
  // and the gusts: the same town gives 0.34 to 0.67 of the timber town's losses by the seed alone)
  const seeds = [11 + 1690, 1, 2, 3], mean = (f: (sd: number) => number) => seeds.reduce((a, sd) => a + f(sd), 0) / seeds.length;
  const brick = { burned: { length: mean(sd => run(brickPlan, { great: false, maxHours: 6, seed: sd }).burned.length) } }, timber6 = { burned: { length: mean(sd => run(plan, { great: false, maxHours: 6, seed: sd }).burned.length) } };
  // the firebreak: beyond the first band, burned with it (the record) and without it (the same fire, no break)
  const brk = g.breaks[0], bandM = brk.ids.map((k: number) => Array.from(g.b as Int32Array).indexOf(k)).filter((m: number) => m >= 0), bandFar = Math.max(...bandM.map(along));
  const beyondIdx = stood.filter(([x]: any) => { const c = x.lot[0]; return (c[0] - bx) * w[0] + (c[1] - bz) * w[1] > bandFar + 8; }).map(([, k]: any) => k);
  const beyondBurned = beyondIdx.filter((k: number) => burnedSet.has(k)).length;
  const noBreak = run(plan, { great: false });
  const nbSet = new Set(noBreak.burned), beyondNoBreak = beyondIdx.filter((k: number) => nbSet.has(k)).length;
  // the rules
  const rules: any = fireRules(GREAT_FIRE.year + 2);
  // (a change of use keeps the walls of the building it continues: a record with reuseOf whose building stood before the
  // rules is not new building, so the rules do not reach it, as they did not reach the old town's surviving timber houses)
  const grandfathered = (x: any) => x.reuseOf !== undefined && B[x.reuseOf] && B[x.reuseOf].born < rules.from;
  let badStyle = 0; for (const x of B) if (x.born >= rules.from && !grandfathered(x) && (!rules.walls.includes(wallOf(x.style)) || !rules.roofs.includes(roofOf(x.style)))) badStyle++;
  let badStreet = 0, planned = 0, offAngle = 0, plannedLen = 0;
  const ga = plan.gridAngle ?? 0;
  for (const e of net.edges()) {
    const a = net.attr[e]; if (a.kind < 1 || (a.year ?? 0) < rules.from || a.bridge) continue;
    if (a.width < rules.minStreetWidth - 1e-9) badStreet++;
    if (a.planned) { planned++; plannedLen += net.length(e); const ang = Math.atan2(net.z[net.b[e]] - net.z[net.a[e]], net.x[net.b[e]] - net.x[net.a[e]]); let d = Math.abs(((ang - ga) % (Math.PI / 2) + Math.PI) % (Math.PI / 2)); d = Math.min(d, Math.PI / 2 - d); if (d > 0.07) offAngle += net.length(e); }
  }
  // the building line: each rebuilt house's footprint stands behind its street's kerb by the line
  const rebuilt = B.map((x: any, k: number) => [x, k]).filter(([x]: any) => x.rebuilt && x.lot0 !== undefined && x.born < 1720);
  const { footprints } = buildBuildings(rebuilt.map(([x, k]: any) => ({ ...x, id: k })), { ground: () => 0 });
  const lotOf = new Map(plan.lots.map((l: any) => [l.id, l]));
  let lineBad = 0, lineChecked = 0;
  for (const f of footprints) {
    const x = B[f.id], l: any = lotOf.get(x.lot0); if (!l || !l.rebuilt) continue;
    const e = l.street, a = net.attr[e]; if (!a) continue; lineChecked++;
    const dmin = Math.min(...f.poly.map((p: number[]) => distToSegment(p[0], p[1], [net.x[net.a[e]], net.z[net.a[e]]], [net.x[net.b[e]], net.z[net.b[e]]]).d));
    if (dmin < a.width / 2 + rules.buildingLine - 0.5) lineBad++;
  }
  // the response time: the warehouse event again, found at once, an hour late, and with no one coming
  const ev = plan.fire.events.find((e: any) => e.cause === 'warehouse') ?? plan.fire.events[1];
  const again = (opts: any) => runFire({ plan, net, year: ev.year, start: ev.start, wind: ev.wind, seed: 77, radius: 420, stations: plan.fire.stations, maxHours: 30, ...opts });
  const quick = again({ detectX: 0.05 }), late = again({ detectX: 8 }), none = again({ stations: [] });
  const modern = plan.fire.events.filter((e: any) => e.service === 'modern').map((e: any) => e.burned.length + e.saved.length);
  // stations by era
  const kinds = ['parish', 'steam', 'motor', 'modern'].map(k => plan.fire.stations.filter((s: any) => s.kind === k).length);
  const stationBuildings = plan.fire.stations.filter((s: any) => s.kind !== 'buckets' && s.kind !== 'parish').every((s: any) => B[s.building]?.station === s.id && B[s.building]?.use === 'civic') ? 1 : 0;
  // the baked collapses (fracture, rigid): the timber house down to a heap, the roof's pieces on the floor of its shell
  const topOf = async (G: any) => { const { values } = await cook(G); const P = values.get('fall').points.data('P'); let my = -1e9; for (let i = 1; i < P.length; i += 3) my = Math.max(my, P[i]); const v = values.get('vat'); return { top: my, err: v.detail.vat.error.max }; };
  const ct = await topOf(collapseTimber), cr = await topOf(collapseRoof);
  stats = {
    timberHeap: ct.top, roofHeap: cr.top, vatErr: Math.max(ct.err, cr.err),
    burned: g.burned.length, demolished: g.demolished.length, hours: g.hours, downReach, upReach, meanAlong,
    timberShare, stoneShare, brickBurned: brick.burned.length, timber6: timber6.burned.length,
    beyond: beyondIdx.length, beyondBurned, beyondNoBreak,
    badStyle, badStreet, planned, offAngle, plannedLen, lineBad, lineChecked,
    quick: quick.burned.length, late: late.burned.length, none: none.burned.length,
    modernMax: Math.max(0, ...modern), modernFires: modern.length,
    parish: kinds[0], steam: kinds[1], motor: kinds[2], modernStations: kinds[3], stationBuildings,
  };
}

export default graph('fire', g => {
  const s = g.generate('plan', { params: { stats: stats ?? { missing: 1 } }, code: ({ params, detail }: any) => { Object.assign(detail, params.stats); return { P: [0, 0, 0] }; } });
  const known = stats ? '' : '2026-12-13: no default world baked (run tools/worldpack.mjs)';
  g.assert('great_fire_follows_the_wind', s, { expect: ['detail.meanAlong > 40', 'detail.downReach > 2 * detail.upReach'], values: ['detail.downReach', 'detail.upReach', 'detail.meanAlong', 'detail.burned', 'detail.hours'], known });
  g.assert('great_fire_follows_materials', s, { expect: ['detail.brickBurned < 0.5 * detail.timber6', 'detail.timberShare > detail.stoneShare'], values: ['detail.timber6', 'detail.brickBurned', 'detail.timberShare', 'detail.stoneShare'], known });
  g.assert('firebreaks_stop_it', s, { expect: ['detail.beyond >= 20', 'detail.beyondBurned <= 0.05 * detail.beyond', 'detail.beyondNoBreak >= 0.5 * detail.beyond'], values: ['detail.beyond', 'detail.beyondBurned', 'detail.beyondNoBreak', 'detail.demolished'], known });
  g.assert('rebuild_obeys_the_rules', s, { expect: ['detail.badStyle == 0', 'detail.badStreet == 0', 'detail.planned >= 6', 'detail.offAngle <= 0.03 * detail.plannedLen', 'detail.lineChecked >= 50', 'detail.lineBad <= 0.02 * detail.lineChecked'], values: ['detail.planned', 'detail.offAngle', 'detail.plannedLen', 'detail.lineChecked', 'detail.lineBad', 'detail.badStyle', 'detail.badStreet'], known });
  g.assert('response_time_matters', s, { expect: ['detail.quick < detail.late', 'detail.late <= detail.none', 'detail.quick <= 1'], values: ['detail.quick', 'detail.late', 'detail.none'], known });
  g.assert('modern_fires_stay_in_one_building', s, { expect: ['detail.modernFires >= 1', 'detail.modernMax <= 1'], values: ['detail.modernMax'], known });
  g.assert('buildings_fall_in', s, { expect: ['detail.timberHeap < 5', 'detail.roofHeap < 2', 'detail.vatErr < 0.01'], values: ['detail.timberHeap', 'detail.roofHeap', 'detail.vatErr'], known });
  g.assert('stations_by_era', s, { expect: ['detail.parish >= 1', 'detail.steam >= 1', 'detail.motor >= 2', 'detail.modernStations >= 3', 'detail.stationBuildings == 1'], values: ['detail.steam', 'detail.motor', 'detail.modernStations'], known });
});
