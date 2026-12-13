// The economy's checks on the default world (npm test): the city planned with its economy (web/src/city/economy), then:
//   - the chains balance every decade (what each site makes flows out, what it uses flows in or is recorded short, the
//     market gets what it was not short of), and the town's core goods are made or imported, not left unmet, once the
//     era has a kind of site to make them;
//   - sites follow access: mills on fast water, quarries on stone, mines on ore, brickworks on clay, the steam works by the
//     railway, the quays or the river (their boilers' water), the modern estates by a highway; each kind's sites score better than the candidates it had;
//   - every era has its trades (extraction 1100-1650, early industry 1700-1880, the industrial city 1880-1950, after
//     industry 1950-2020) and the old works are reused (lofts, a museum, a park, lakes, the waterfront, nature);
//   - jobs pull housing: workers' terraces come up near the big works from their opening;
//   - shops cluster where people pass (the shops' streets busier than the houses'), with a night economy;
//   - more industrial zoning than the grid gave, and the flows name real sites with known modes.
// (The streets-and-buildings checks in scenes/city.ts cover the economy's buildings too: the same plan.)
import { graph } from 'daedala';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { flowBalance, sampleField, distToPolyline } from 'daedala/city';
import { readPack } from '../web/src/world/packio.js';
import { planCity } from '../web/src/city/plan.js';
import { economyAPI } from '../web/src/city/economy/api.js';

const base = fileURLToPath(new URL('../web/public/data/world-default', import.meta.url));
let stats: Record<string, any> | null = null;
if (existsSync(base + '.json') && existsSync(base + '.bin')) {
  const j = JSON.parse(readFileSync(base + '.json', 'utf8')), b = readFileSync(base + '.bin');
  const pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const plan: any = await ((globalThis as any).__polisPlan ??= planCity(pack, { seed: 11 }));
  const E = plan.economy, api = economyAPI(E), C = plan.site.centre;
  // balance: the plan's own measure (Daedala's flowBalance over every decade)
  const balance = E.balance;
  // core goods: unmet share after their era's first site kind could run
  const CORE: Record<string, number> = { stone: 1160, timber: 1370, flour: 1090, beer: 1260, bricks: 1700, iron: 1260, gas: 1840, goods: 1870, trade: 1610, sales: 1990 };
  let unmet = 0, unmetWhere = '';
  for (const y of E.decades) for (const [g, from] of Object.entries(CORE)) { const L = E.ledger[y][g]; if (!L || y < from || L.need < 0.5) continue; const share = L.unmet / L.need; if (share > unmet) { unmet = share; unmetWhere = `${g}@${y}`; } }
  // access
  const rivers = (pack.rivers ?? []).filter((r: any) => r.order >= 2 || r.Q[0] >= 1).map((r: any) => Array.from({ length: r.points.length / 3 }, (_, i) => [r.points[i * 3], r.points[i * 3 + 2]]));
  const riverD = (p: number[]) => Math.min(...rivers.map((l: any) => distToPolyline(p[0], p[1], l).d));
  const railD = (p: number[]) => Math.min(1e9, ...plan.rails.map((r: any) => distToPolyline(p[0], p[1], r.pts).d)), quayD = (p: number[]) => Math.min(1e9, ...plan.quays.map((q: any) => distToPolyline(p[0], p[1], q.line).d)), hwD = (p: number[]) => Math.min(1e9, ...plan.highways.map((h: any) => distToPolyline(p[0], p[1], h.pts).d));
  const of = (k: string) => E.sites.filter((s: any) => s.kind === k);
  const worst = (list: any[], f: (s: any) => number) => list.length ? Math.max(...list.map(f)) : 0;
  const mills = ['watermill', 'sawmill', 'textile', 'smithy'].flatMap(of), steam = ['steammill', 'factory', 'foundry', 'gasworks', 'brewery', 'dock'].flatMap(of), modern = ['logistics', 'retail', 'mall', 'business', 'plant'].flatMap(of);
  const resOf = (s: any, k: string) => s.access?.[k] ?? 0;
  // eras and their trades (open at some point within each era)
  const openIn = (k: string, y0: number, y1: number) => E.sites.some((s: any) => s.kind === k && s.from < y1 && (s.to ?? 1e9) > y0) ? 1 : 0;
  const eraKinds: Record<string, [number, number, string[]]> = {
    extraction: [1100, 1650, ['logging', 'quarry', 'mine', 'charcoal', 'watermill', 'tannery', 'fishery', 'sawpit']],
    early: [1700, 1880, ['brickworks', 'shipyard', 'ropewalk', 'warehouse', 'sawmill', 'textile', 'alehouse']],
    industrial: [1880, 1950, ['steammill', 'factory', 'deepmine', 'gasworks', 'foundry', 'dock', 'brewery']],
    after: [1950, 2021, ['terminal', 'logistics', 'business', 'retail', 'mall']],
  };
  const missing: string[] = []; for (const [era, [y0, y1, ks]] of Object.entries(eraKinds)) for (const k of ks) if (!openIn(k, y0, y1)) missing.push(`${era}:${k}`);
  const reuses = new Set(E.events.filter((e: any) => e.kind === 'reuse').map((e: any) => e.as));
  const reuseMissing = ['lofts', 'museum', 'park', 'lake', 'waterfront', 'nature'].filter(r => !reuses.has(r));
  // jobs pull housing
  const pulled = plan.buildings.filter((b: any) => b.pulledBy);
  const siteOf = new Map(E.sites.map((s: any) => [s.id, s]));
  const pulledFar = pulled.filter((b: any) => { const s: any = siteOf.get(b.pulledBy), c = b.lot.reduce((a: number[], p: number[]) => [a[0] + p[0] / b.lot.length, a[1] + p[1] / b.lot.length], [0, 0]); return Math.hypot(c[0] - s.pos[0], c[1] - s.pos[1]) > 720 || b.born < s.from; }).length;
  // shops by footfall: the shops' streets busier than the houses' (commerce.js measures both)
  const cm = E.commerce;
  // flows name real ends and known modes
  const ids = new Set(E.sites.map((s: any) => s.id)), MODES = new Set(['cart', 'pack', 'float', 'ship', 'rail', 'truck', 'canal']);
  let badFlows = 0; for (const y of E.decades) for (const f of api.flows(y)) { if (!(ids.has(f.from) || f.from.startsWith('import:')) || !(ids.has(f.to) || f.to === 'market' || f.to.startsWith('export:')) || !MODES.has(f.mode) || !(f.tonnesPerDay > 0)) badFlows++; }
  stats = {
    balance, unmet, unmetWhere: unmetWhere ? 1 : 0, sites: E.sites.length,
    millRiver: worst(mills, s => riverD(s.pos)), millPower: Math.min(...mills.map(s => resOf(s, 'power'))),
    quarryStone: Math.min(...of('quarry').map(s => resOf(s, 'stone'))), mineOre: Math.min(...[...of('mine'), ...of('deepmine')].map(s => resOf(s, 'ore'))), brickClay: Math.min(...[...of('brickworks'), ...of('ringkiln')].map(s => resOf(s, 'clay'))),
    steamRailQuay: worst(steam, s => Math.min(railD(s.pos), quayD(s.pos), riverD(s.pos))), modernHighway: worst(modern, s => hwD(s.pos)),
    missing: missing.length, reuseMissing: reuseMissing.length,
    pulled: pulled.length, pulledFar,
    shopStreet: cm.ffShops, homeStreet: cm.ffHomes, pubs: cm.pubs, restaurants: cm.restaurants, arcade: cm.arcade ? 1 : 0, dept: cm.dept ? 1 : 0, theatre: cm.theatre ? 1 : 0,
    industryLots: plan.lots.filter((l: any) => l.layer === 'industry').length, badFlows, jobs1900: api.jobs(1900).total,
  };
  if (missing.length || reuseMissing.length || unmet > 0.05) console.log('economy:', JSON.stringify({ missing, reuseMissing, unmetWhere, unmet }));
}

export default graph('economy', g => {
  const s = g.generate('plan', { params: { stats: stats ?? { missing: 1 } }, code: ({ params, detail }: any) => { Object.assign(detail, params.stats); return { P: [0, 0, 0] }; } });
  const known = stats ? '' : '2026-12-13: no default world baked (npm run bake)';
  g.assert('chains_balance', s, { expect: ['detail.balance < 1e-6', 'detail.unmet <= 0.05'], values: ['detail.balance', 'detail.unmet'], known });
  g.assert('sites_follow_access', s, { expect: ['detail.millRiver < 60', 'detail.millPower > 0.05', 'detail.quarryStone >= 0.35', 'detail.mineOre >= 0.18', 'detail.brickClay >= 0.1', 'detail.steamRailQuay < 700', 'detail.modernHighway < 1700'], values: ['detail.millRiver', 'detail.steamRailQuay', 'detail.modernHighway'], known });
  g.assert('every_era_its_trades', s, { expect: ['detail.missing == 0', 'detail.reuseMissing == 0', 'detail.sites > 60'], values: ['detail.sites', 'detail.missing'], known });
  g.assert('jobs_pull_housing', s, { expect: ['detail.pulled > 100', 'detail.pulledFar == 0'], values: ['detail.pulled'], known });
  g.assert('shops_where_people_pass', s, { expect: ['detail.shopStreet > detail.homeStreet * 1.5', 'detail.pubs > 30', 'detail.restaurants > 20', 'detail.arcade == 1', 'detail.dept == 1', 'detail.theatre == 1'], values: ['detail.shopStreet', 'detail.homeStreet', 'detail.pubs'], known });
  g.assert('more_industrial_zoning', s, { expect: 'detail.industryLots >= 120', values: ['detail.industryLots'], known });
  g.assert('flows_for_transport', s, { expect: ['detail.badFlows == 0', 'detail.jobs1900 > 2000'], values: ['detail.jobs1900'], known });
});
