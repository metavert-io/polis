// usage: node --import ./tools/register.mjs tools/worldpack.mjs [code|-] [out (no extension)] [steps]
// Make a world headless (deep time on the GPU through Dawn, then the pack) and write out.json + out.bin.
// Default: the default world into web/public/data/world-default.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as daedala from 'daedala';
const { getGpu, closeGpu } = daedala;
import { decode, encode, DEFAULTS } from '../web/src/world/params.js';
import { seedWorld } from '../web/src/world/seed.js';
import { createDeepTime } from '../web/src/world/deeptime.js';
import { buildPack } from '../web/src/world/build.js';
import { writePack } from '../web/src/world/packio.js';

const code = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : encode(DEFAULTS);
const out = process.argv[3] ?? new URL('../web/public/data/world-default', import.meta.url).pathname;
const steps = +(process.argv[4] ?? 3600);
const { settings, strokes } = decode(code);
const gpu = await getGpu();
const t0 = performance.now();
const world = seedWorld(settings, strokes, process.env.Q ?? 'high');
const dtm = createDeepTime(gpu.renderer, world, { steps });
while (!dtm.done) { await dtm.tick(); dtm.step(40); await gpu.device.queue.onSubmittedWorkDone(); }
const end = await dtm.finish();
const t1 = performance.now();
const pack = buildPack(world, end, step => process.stdout.write(`${step}… `));
const t2 = performance.now();
const { json, bin } = writePack(pack);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out + '.json', JSON.stringify(json));
writeFileSync(out + '.bin', bin);
// output provenance (`daedala outputs`): deep time is run here directly, not cooked from a graph
for (const f of [out + '.json', out + '.bin']) daedala.recordOutput?.(f, [], { note: 'deep time and the pack (web/src/world), not a graph' });
console.log(`\n${code}: deep time ${((t1 - t0) / 1000).toFixed(1)} s, pack ${((t2 - t1) / 1000).toFixed(1)} s, ${(bin.length / 1e6).toFixed(1)} MB; ${pack.rivers.length} reaches, ${pack.lakes.length} lakes, ${pack.coast.length} coast lines; main river ${pack.flood.qMean.toFixed(1)} m3/s (Q100 ${pack.flood.q100.toFixed(0)})`);
await closeGpu();
