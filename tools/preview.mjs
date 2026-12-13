// usage: node --import ./tools/register.mjs tools/preview.mjs [code] [out.png] [steps]
// Run deep time headless (Daedala's GPU solver through Dawn) and write a shaded relief map: hypsometric tint, the sea by
// depth, rivers by drainage, ice. For tuning the world without the page.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { getGpu, closeGpu } from 'daedala';
import { DAEDALA_DIR } from './daedala-dir.mjs';
import { decode, encode, DEFAULTS } from '../web/src/world/params.js';
import { seedWorld } from '../web/src/world/seed.js';
import { createDeepTime } from '../web/src/world/deeptime.js';
const { encodePNG } = await import(pathToFileURL(DAEDALA_DIR + '/src/host/png.js').href);

const code = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : encode(DEFAULTS);
const out = process.argv[3] ?? 'out/preview.png', steps = +(process.argv[4] ?? 3600);
const { settings, strokes } = decode(code);
const gpu = await getGpu();
const t0 = performance.now();
const world = seedWorld(settings, strokes, process.env.Q ?? 'high');
const t1 = performance.now();
const dtm = createDeepTime(gpu.renderer, world, { steps });
const snaps = (process.env.SNAPS ?? '').split(',').filter(Boolean).map(Number);
while (!dtm.done) {
  await dtm.tick();
  dtm.step(40);
  if (snaps.length && dtm.k >= snaps[0] * steps) { snaps.shift(); const r = await dtm.sp.readback(); shade(r.height, r, out.replace('.png', `-${Math.round(dtm.progress * 100)}.png`), dtm.seaNow); }
  await gpu.device.queue.onSubmittedWorkDone();
}
const t2 = performance.now();
const r = await dtm.finish();
console.log(`code ${code}  seed ${(t1 - t0).toFixed(0)} ms, deep time ${dtm.years.toExponential(2)} yr in ${steps} steps: ${((t2 - t1) / 1000).toFixed(1)} s (${((t2 - t1) / steps).toFixed(2)} ms/step)`);
let hmin = 1e9, hmax = -1e9, land = 0; for (const h of r.height) { hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); if (h > 0) land++; }
console.log(`height ${hmin.toFixed(0)} .. ${hmax.toFixed(0)} m, land ${(land / r.height.length * 100).toFixed(0)} %, exported ${r.exported.toExponential(2)} m3, transit ${r.transit.toExponential(2)}`);
shade(r.height, r, out, 0);
await closeGpu();

function shade(h, r, file, sea) {
  const { nx, nz, dx } = world.grid, img = new Uint8Array(nx * nz * 4);
  const tint = e => { const st = [[-300, [20, 40, 80]], [-40, [40, 80, 130]], [0, [70, 120, 160]], [0.01, [96, 130, 80]], [150, [120, 150, 90]], [500, [150, 140, 100]], [1100, [140, 120, 100]], [1800, [170, 165, 160]], [2600, [245, 245, 250]]]; for (let k = 1; k < st.length; k++) if (e <= st[k][0]) { const t = (e - st[k - 1][0]) / (st[k][0] - st[k - 1][0]); return st[k - 1][1].map((v, c) => v + (st[k][1][c] - v) * t); } return st[st.length - 1][1]; };
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const c = k * nx + i, at = (a, b) => h[Math.min(nz - 1, Math.max(0, b)) * nx + Math.min(nx - 1, Math.max(0, a))];
    const gx = (at(i + 1, k) - at(i - 1, k)) / (2 * dx), gz = (at(i, k + 1) - at(i, k - 1)) / (2 * dx);
    const nl = Math.hypot(gx, gz, 1), shadeV = Math.max(0, (-gx * -0.6 + -gz * -0.6 + 1 * 0.55) / nl / 1.0);
    let col = tint(h[c] - sea);
    if (h[c] >= sea) { const s2 = 0.35 + 0.85 * shadeV; col = col.map(v => v * s2); }
    const A = r.area[c];
    if (h[c] >= sea && A > 2e6) { const w = Math.min(1, 0.4 + Math.log10(A / 2e6) / 2); col = col.map((v, q) => v * (1 - w) + [60, 110, 200][q] * w); }
    if (h[c] >= sea && r.filled[c] - h[c] > 0.5) col = [70, 120, 180];
    if (r.iceDepth && r.iceDepth[c] > 2) col = col.map(v => v * 0.4 + 230 * 0.6);
    img.set([...col.map(v => Math.max(0, Math.min(255, v))), 255], c * 4);
  }
  writeFileSync(file, encodePNG(img, nx, nz));
}
