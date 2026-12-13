// usage: node tools/floodshot.mjs <query> <out.png> [seconds] — start the 100-year storm over the city-air view and
// screenshot it after that many seconds (the storm runs at 120x: 40 s is past the peak); prints the flooded hectares

import { chromium } from 'playwright';
import { VIEWS, goTo } from './viewlib.mjs';
const [query, out, secs = '45'] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto((process.env.URL ?? 'http://127.0.0.1:5173/') + '?shot&go=explore' + query);
await p.waitForFunction(() => window.__demo?.ready && window.__pack?.(), null, { timeout: 300000 });
await goTo(p, VIEWS['city-air']);
await p.evaluate(() => window.__act({ flood: true }));
for (let t = 0; t < +secs; t += 15) { await p.waitForTimeout(15000); console.log(await p.evaluate(() => ({ t: __flood.time, ha: __flood.flooded() / 1e4, q: __flood.peakQ(), win: __flood.window }))); }
await p.screenshot({ path: out });
await b.close();
