// usage: node tools/errcheck.mjs [query] — load the page, print every error and warning with its stack, and the state after 15 s
import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1200, height: 700 } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 3000)); });
p.on('pageerror', e => console.log('[pageerror]', String(e.stack ?? e).slice(0, 3000)));
await p.goto((process.env.URL ?? 'http://127.0.0.1:5173/') + (process.argv[2] ?? '?nobake&go=shape'));
await p.waitForTimeout(15000);
console.log(JSON.stringify(await p.evaluate(() => ({ phase: window.__demo.phase, progress: window.__demo.progress, fps: window.__demo.fps }))));
await b.close();
