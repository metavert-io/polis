// The airfields' determinism across engines: node --import ./tools/register.mjs tools/aircheck.mjs (env URL=). The page's
// worker (Chromium) makes each year's day of flights from its plan; Node makes the day from the same plan.air (taken from
// the page): the two must match movement for movement. Also prints where the page and Node put the airfields (Node
// planning its own city from the same pack).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../web/src/world/packio.js';
import { createWorld } from '../web/src/world/access.js';
import { planCity } from '../web/src/city/plan.js';
import { daySchedule } from '../web/src/city/air/flights.js';
import { createEdits, makeGround } from '../web/src/city/edits.js';

const base = process.env.URL ?? 'http://127.0.0.1:5173/', YEARS = [1915, 1936, 1949, 1962, 1977, 1992, 2008, 2020];
const sig = d => `${d.movements.length}:${d.movements.reduce((s, m) => s + Math.round(m.t0), 0)}:${d.rotations.map(r => r.type[0] + r.stand).join('')}`;
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
await p.goto(`${base}?go=explore&shot&scale=0.5&year=1915`);
await p.waitForFunction(() => window.__cityStats && window.__demo?.ready && window.__city?.air?.plan, null, { timeout: 300000 });
const page = {};
for (const y of YEARS) {
  await p.evaluate(yy => __act({ year: yy }), y);
  await p.waitForFunction(yy => __city.air.day?.year === yy, y, { timeout: 60000 });
  page[y] = await p.evaluate(() => { const d = __city.air.day; return `${d.movements.length}:${d.movements.reduce((s, m) => s + Math.round(m.t0), 0)}:${d.rotations.map(r => r.type[0] + r.stand).join('')}`; });
}
const air = JSON.parse(await p.evaluate(() => JSON.stringify(__city.air.plan, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v))));
await b.close();
const j = JSON.parse(readFileSync(fileURLToPath(new URL('../web/public/data/world-default.json', import.meta.url)), 'utf8')), bin = readFileSync(fileURLToPath(new URL('../web/public/data/world-default.bin', import.meta.url)));
const pack = readPack(j, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength)), world = createWorld(); world.setPack(pack);
// (the ground the page's worker gives the day: the year's graded ground, from the city's edits)
const plan = await planCity(pack, { seed: 11 }), edits = createEdits(plan, { baseHeight: world.baseHeightAt }), groundAt = y => makeGround(world, () => edits.at(y));
let same = 0;
for (const y of YEARS) { const n = sig(daySchedule(air, y, { ground: groundAt(y) })); const ok = n === page[y]; same += ok ? 1 : 0; console.log(y, ok ? 'same' : 'DIFFERENT', page[y].slice(0, 40), ok ? '' : n.slice(0, 40)); }
console.log('sites, page:', air.fields.map(f => `${f.id} ${f.centre.map(Math.round)} ${Math.round(f.heading * 180 / Math.PI)}`).join('; '));
console.log('sites, Node:', plan.air.fields.map(f => `${f.id} ${f.centre.map(Math.round)} ${Math.round(f.heading * 180 / Math.PI)}`).join('; '));
console.log(`${same} of ${YEARS.length} days the same`);
process.exit(same === YEARS.length ? 0 : 1);
