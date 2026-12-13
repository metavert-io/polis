// usage: node tools/views.mjs <outPrefix> [name,name,...|all] [query] [waitMs]
// Screenshots of named views of the default world (tools/viewlib.mjs) at 1600 x 900, from the dev server (npm run dev).
import { chromium } from 'playwright';
import { VIEWS, goTo } from './viewlib.mjs';
const out = process.argv[2] ?? 'out/view', names = (process.argv[3] ?? 'all') === 'all' ? Object.keys(VIEWS) : process.argv[3].split(','), query = process.argv[4] ?? '', wait = +(process.argv[5] ?? 7000);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
await p.goto((process.env.URL ?? 'http://127.0.0.1:5173/') + '?shot&go=explore' + query);
await p.waitForFunction(() => window.__demo?.ready && window.__pack?.(), null, { timeout: 300000 });
await p.waitForTimeout(2000);
for (const n of names) { await goTo(p, VIEWS[n]); await p.waitForTimeout(wait); await p.screenshot({ path: `${out}-${n}.png` }); console.log(n, JSON.stringify(await p.evaluate(() => ({ fps: window.__demo.fps, cam: [__cam.position.x, __cam.position.y, __cam.position.z].map(Math.round) })))); }
await b.close();
