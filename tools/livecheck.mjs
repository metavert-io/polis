// usage: node tools/livecheck.mjs [seconds] — make the default world live in the page (?nobake: deep time on the page's
// GPU, as the tour does) and compare it with the baked default: the heights (largest and mean difference), the rivers, and
// where the city founds its town. The page's Dawn and Node's Dawn compile the same shaders, so the two should agree to
// rounding; the tour uses the baked pack at the end either way.
import { chromium } from 'playwright';
const secs = process.argv[2] ?? '20';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto(`${process.env.URL ?? 'http://127.0.0.1:5173/'}?shot&nobake&keeplive&seconds=${secs}`);
await p.waitForFunction(() => window.__demo?.phase === 'world' && window.__pack?.() && window.__city?.focus?.(), null, { timeout: 600000, polling: 500 });
console.log(JSON.stringify(await p.evaluate(async () => {
  const { fetchPack } = await import('/src/world/packio.js');
  const live = __pack(), baked = await fetchPack('./data/world-default');
  let mx = 0, sum = 0; for (let i = 0; i < live.height.length; i++) { const d = Math.abs(live.height[i] - baked.height[i]); mx = Math.max(mx, d); sum += d; }
  return { code: live.code, bakedCode: baked.code, maxDiff: +mx.toFixed(3), meanDiff: +(sum / live.height.length).toFixed(4), rivers: [live.rivers.length, baked.rivers.length], qMean: [live.flood.qMean, baked.flood.qMean].map(v => +v.toFixed(2)), site: __city.focus().oldTown };
})));
await b.close();
