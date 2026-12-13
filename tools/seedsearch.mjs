// usage: node --import ./tools/register.mjs tools/seedsearch.mjs <candidates.json | code,code,... | pack:<base>> [steps]
// The default world's check: does the main river run through the town the city founds? For each candidate world (a share
// code, or { seed, ...sliders } over the defaults) it runs deep time headless, builds the pack, finds the city's site the
// way the city does (web/src/city/site.js: suitability, then chooseSite) and measures:
//   river     - metres from the town's centre to the main river's lowest reach (the one the flood test runs)
//   through   - share of that reach's length within 2.5 km of the centre (the river runs through town, not past its edge)
//   floodHa   - hectares of the 100-year flood within 2 km of the centre (what the storm can drown)
//   mouth     - where the main reach ends ('sea' wanted), and metres from its mouth to the harbour the city picks
//   lakesOn   - lakes the main river's last 15 km pass through (each one swallows the flood before it reaches town)
//   harbour   - the harbour's shelter (0..1) and metres to it; relief - metres of hills within 5 km (max - centre)
// PLAN=1 also plans the city's history (planCity) and counts the modern city's buildings on the 100-year floodplain.
// Q=low runs at 512^2 (a quick pre-filter; the default world is made at 1024^2). Output: one JSON line per candidate, and
// a score (higher is better; a pass needs river < 900 m, through > 0.25, mouth 'sea', floodHa > 40 and a harbour).
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { getGpu, closeGpu } from 'daedala';
import { decode, encode, DEFAULTS } from '../web/src/world/params.js';
import { seedWorld } from '../web/src/world/seed.js';
import { createDeepTime } from '../web/src/world/deeptime.js';
import { buildPack } from '../web/src/world/build.js';
import { readPack } from '../web/src/world/packio.js';
import { suitability, chooseSite } from '../web/src/city/site.js';
import { measure } from './worldcheck.mjs';
import { writePack } from '../web/src/world/packio.js';
import { pathToFileURL } from 'node:url';
import { DAEDALA_DIR } from './daedala-dir.mjs';

const arg = process.argv[2] ?? encode(DEFAULTS), steps = +(process.argv[3] ?? 3600), quality = process.env.Q ?? 'high';
let cands;
if (arg.startsWith('pack:')) cands = [{ pack: arg.slice(5) }];
else if (arg.endsWith('.json') && existsSync(arg)) cands = JSON.parse(readFileSync(arg, 'utf8'));
else cands = arg.split(',').map(code => ({ code }));

async function planStats(pack) {
  const { planCity } = await import('../web/src/city/plan.js');
  const plan = await planCity(pack, { seed: 11 });
  const F = pack.fields, { nx, nz, dx, origin } = pack.grid, last = plan.eras[plan.eras.length - 1].year;
  let all = 0, wet = 0;
  for (const b of plan.buildings) {
    if (b.born > last || (b.died ?? 1e9) <= last) continue; all++;
    const c = b.lot ?? b.poly; const p = Array.isArray(c) && c.length ? c.reduce((s, q) => [s[0] + q[0] / c.length, s[1] + q[1] / c.length], [0, 0]) : b.at ?? b.c ?? null; if (!p) continue;
    const i = Math.floor((p[0] - origin[0]) / dx), k = Math.floor((p[1] - origin[1]) / dx); if (i >= 0 && k >= 0 && i < nx && k < nz && F.flood100[k * nx + i] > 0.2) wet++;
  }
  return { buildings: all, onFloodplain: wet, wetShare: +(wet / Math.max(1, all)).toFixed(3) };
}

const gpu = cands.some(c => !c.pack) ? await getGpu() : null;
const out = [];
for (const c of cands) {
  const t0 = performance.now();
  let pack, code;
  if (c.pack) { const j = JSON.parse(readFileSync(c.pack + '.json', 'utf8')), b = readFileSync(c.pack + '.bin'); pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); code = pack.code; }
  else {
    const d = c.code ? decode(c.code) : { settings: { ...DEFAULTS, ...c }, strokes: c.strokes ?? [] };
    code = encode(d.settings, d.strokes);
    const q = decode(code), world = seedWorld(q.settings, q.strokes, quality), dtm = createDeepTime(gpu.renderer, world, { steps });
    while (!dtm.done) { await dtm.tick(); dtm.step(40); await gpu.device.queue.onSubmittedWorkDone(); }
    pack = buildPack(world, await dtm.finish());
  }
  const m = measure(pack, process.env.PLAN === '1' ? await planStats(pack) : null);
  if (process.env.SAVE) { const f = `${process.env.SAVE}/${code}`; const { json, bin } = writePack(pack); writeFileSync(f + '.json', JSON.stringify(json)); writeFileSync(f + '.bin', bin); await map(pack, m, f + '.png'); }
  const row = { code, settings: { seed: pack.settings.seed, land: +pack.settings.land.toFixed(2), mountains: +pack.settings.mountains.toFixed(2), sea: +pack.settings.sea.toFixed(2), age: +pack.settings.age.toFixed(2), wind: pack.settings.wind }, ...m, s: +((performance.now() - t0) / 1000).toFixed(1) };
  out.push(row); console.log(JSON.stringify(row));
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
}
if (gpu) await closeGpu();

// a map of the world for judging candidates: relief and sea, the 100-year flood in red, rivers by flow, the main river's
// lowest reach in yellow, the town's centre (white) and 2 km round it, the harbour (cyan)
async function map(pack, m, file) {
  const { encodePNG } = await import(pathToFileURL(DAEDALA_DIR + '/src/host/png.js').href);
  const { nx, nz, dx, origin } = pack.grid, H = pack.height, F = pack.fields, S = 2, W = nx / S, img = new Uint8Array(W * W * 4);
  for (let k = 0; k < W; k++) for (let i = 0; i < W; i++) {
    const c = (k * S) * nx + i * S, h = H[c], at = (a, b) => H[Math.min(nz - 1, Math.max(0, b)) * nx + Math.min(nx - 1, Math.max(0, a))];
    const gx = (at(i * S + 1, k * S) - at(i * S - 1, k * S)) / (2 * dx), gz = (at(i * S, k * S + 1) - at(i * S, k * S - 1)) / (2 * dx), sh = Math.max(0.25, Math.min(1.3, 0.85 + (gx + gz) * -1.5));
    let col = F.water[c] === 1 ? [30, 60, 110] : F.water[c] === 2 ? [60, 110, 170] : F.water[c] === 3 ? [70, 130, 210] : h < 150 ? [110, 140, 80] : h < 500 ? [140, 140, 95] : h < 1100 ? [150, 130, 110] : [200, 200, 200];
    if (!F.water[c]) col = col.map(v => v * sh);
    if (!F.water[c] && F.flood100[c] > 0.3) col = [col[0] * 0.5 + 120, col[1] * 0.5, col[2] * 0.5];
    img.set([...col.map(v => Math.max(0, Math.min(255, v))), 255], (k * W + i) * 4);
  }
  const dot = (x, z, r, rgb) => { const ci = Math.round((x - origin[0]) / dx / S), ck = Math.round((z - origin[1]) / dx / S); for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { if (a * a + b * b > r * r) continue; const i = ci + a, k = ck + b; if (i >= 0 && k >= 0 && i < W && k < W) img.set([...rgb, 255], (k * W + i) * 4); } };
  for (const r of pack.rivers) { const P = r.points, main = r.id === pack.flood.river; for (let q = 0; q < P.length; q += 3) dot(P[q], P[q + 2], main ? 2 : r.order > 2 ? 1 : 0, main ? [255, 230, 0] : [90, 160, 255]); }
  const C = m.centre; for (let a = 0; a < 360; a += 1) dot(C[0] + Math.cos(a * Math.PI / 180) * 2000, C[1] + Math.sin(a * Math.PI / 180) * 2000, 0, [255, 255, 255]);
  dot(C[0], C[1], 5, [255, 255, 255]);
  const site = chooseSite(pack, suitability(pack)); if (site.harbour) dot(site.harbour[0], site.harbour[1], 4, [0, 255, 255]);
  writeFileSync(file, encodePNG(img, W, W));
}
