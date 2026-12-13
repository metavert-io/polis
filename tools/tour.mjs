// usage: node tools/tour.mjs <outPrefix> [t1,t2,...] [query] — the tour from the start screen, a screenshot at each tour
// time (s), with the frame rate, the caption and the phase there
import { chromium } from 'playwright';
const out = process.argv[2] ?? 'out/tour', times = (process.argv[3] ?? '3,20,40,60,75,90,105,120,135,150').split(',').map(Number), query = process.argv[4] ?? '';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 400)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto((process.env.URL ?? 'http://127.0.0.1:5173/') + query);
await p.waitForFunction(() => !document.getElementById('go-tour').disabled, null, { timeout: 240000 });
await p.click('#go-tour');
for (const t of times) {
  await p.waitForFunction(t => (window.__director?.time ?? 0) >= t || !window.__director?.active, t, { timeout: 600000, polling: 100 });
  await p.screenshot({ path: `${out}-${t}.png` });
  console.log(t, JSON.stringify(await p.evaluate(() => ({ fps: window.__demo.fps, shot: window.__director.shot, active: window.__director.active, cap: document.querySelector('#caption .k')?.textContent, sub: document.querySelector('#caption .t')?.textContent?.slice(0, 80), phase: window.__demo.phase, progress: window.__demo.progress, tod: window.__demo.tod, time: +window.__director.time.toFixed(1) }))));
  if (!(await p.evaluate(() => window.__director.active))) break;
}
await b.close();
