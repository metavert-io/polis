// usage: node tools/tourshots.mjs <outDir> [query] — the tour from the start screen, a screenshot a few seconds into each
// shot (and mid-way through deep time), with the frame rate and caption, then a few views outside the tour
import { chromium } from 'playwright';
const out = process.argv[2] ?? 'out/shots', query = process.argv[3] ?? '';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto((process.env.URL ?? 'http://127.0.0.1:5173/') + query);
await p.waitForFunction(() => !document.getElementById('go-tour').disabled, null, { timeout: 240000 });
await p.click('#go-tour');
const state = () => p.evaluate(() => ({ shot: window.__director.shot, t: +window.__director.time.toFixed(1), active: window.__director.active, fps: window.__demo.fps, cap: document.querySelector('#caption .k')?.textContent, progress: +(window.__demo.progress ?? 0).toFixed(2), phase: window.__demo.phase }));
let last = -2, n = 0, deepShots = 0;
for (;;) {
  const s = await state(); if (!s.active) break;
  if (s.shot !== last) { last = s.shot; await p.waitForFunction(t => window.__director.time >= t || !window.__director.active, s.t + (s.shot === 1 ? 1 : 3.5), { timeout: 120000, polling: 100 }); const s2 = await state(); const f = `${out}/tour-${String(++n).padStart(2, '0')}-${(s2.cap ?? 'x').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`; await p.screenshot({ path: f }); console.log(f.split('/').pop(), JSON.stringify(s2)); }
  if (s.shot === 1 && deepShots < 3 && s.progress > [0.3, 0.6, 0.85][deepShots]) { const f = `${out}/tour-deep-${deepShots + 1}.png`; await p.screenshot({ path: f }); console.log(f.split('/').pop(), JSON.stringify(s)); deepShots++; }
  await p.waitForTimeout(250);
}
await b.close();
