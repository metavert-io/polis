// The world's checks on the default world (npm test): the main river runs through the town the city founds, so the
// 100-year storm goes through town (tools/worldcheck.mjs, the check tools/seedsearch.mjs searched the seeds with): the town's
// centre within 900 m of the main river's lowest reach, that reach mostly within 2.5 km of it, at least 40 ha of the
// 100-year flood within 2 km, the river ending in the sea, a sheltered harbour within 4 km; and hills behind the town.
// Needs web/public/data/world-default.{json,bin} (npm run bake); without it the checks are reported as known (not built).
import { graph } from 'daedala';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../web/src/world/packio.js';
import { encode, DEFAULTS } from '../web/src/world/params.js';
import { measure } from '../tools/worldcheck.mjs';

const base = fileURLToPath(new URL('../web/public/data/world-default', import.meta.url));
let stats: Record<string, any> | null = null;
if (existsSync(base + '.json') && existsSync(base + '.bin')) {
  const j = JSON.parse(readFileSync(base + '.json', 'utf8')), b = readFileSync(base + '.bin');
  const pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const m = measure(pack);
  stats = { ...m, isDefault: pack.code === encode(DEFAULTS) ? 1 : 0, seaMouth: m.mouth === 'sea' ? 1 : 0, pass: m.pass ? 1 : 0 };
}

export default graph('world', g => {
  const s = g.generate('check', { params: { stats: stats ?? { missing: 1 } }, code: ({ params, detail }: any) => { Object.assign(detail, params.stats); return { P: [0, 0, 0] }; } });
  const known = stats ? '' : '2026-12-12: no default world baked (npm run bake)';
  g.assert('baked_is_the_default', s, { expect: 'detail.isDefault == 1', known });
  g.assert('river_through_town', s, { expect: ['detail.river < 900', 'detail.through > 0.25', 'detail.seaMouth == 1'], values: ['detail.river', 'detail.through'], known });
  g.assert('the_flood_reaches_town', s, { expect: 'detail.floodHa > 40', values: ['detail.floodHa'], known });
  g.assert('a_sheltered_harbour', s, { expect: ['detail.shelter > 0.3', 'detail.harbourD < 4000'], values: ['detail.shelter', 'detail.harbourD'], known });
  g.assert('hills_behind_the_town', s, { expect: 'detail.relief > 200', values: ['detail.relief'], known });
});
