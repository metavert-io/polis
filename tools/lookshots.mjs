// usage: PORT=5173 node tools/lookshots.mjs <dir> [names] [query]
// Close views of the ground and the water: the landing view (the page's own first view), a grassy field from mid
// distance and close up, the main river from its bank and from a bridge, the street, the city from the air, and the tour's
// first frames (deep time from high up). One PNG per view in <dir> (1600 x 900, ?scale=1 unless the query says otherwise).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { goTo } from './viewlib.mjs';
const [dir, names, extra = ''] = process.argv.slice(2);
if (!dir) { console.error('usage: node tools/lookshots.mjs <dir> [names,comma-separated] [query]'); process.exit(1); }
mkdirSync(dir, { recursive: true });
import { LOOK } from './lookshots-views.mjs';
const list = names ? names.split(',') : Object.keys(LOOK);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
const base = `http://127.0.0.1:${process.env.PORT ?? 5173}/?shot&scale=1${extra}`;
await p.goto(base);
await p.waitForFunction(() => window.__demo?.ready && window.__pack?.() && window.__city, null, { timeout: 400000 });
await p.waitForTimeout(5000);
for (const name of list) {
  if (name === 'tour') {
    // the tour's first frames: the seed, then deep time from high up
    await p.evaluate(() => window.__start('tour')); await p.waitForTimeout(3000); await p.screenshot({ path: `${dir}/tour-seed.png` });
    await p.waitForFunction(() => (window.__dtm?.()?.progress ?? 0) > 0.35, null, { timeout: 120000 }).catch(() => {}); await p.screenshot({ path: `${dir}/tour-deeptime.png` });
    console.log('tour'); continue;
  }
  if (LOOK[name]) await goTo(p, LOOK[name]);
  await p.waitForTimeout(+(process.env.WAIT ?? 7000));
  await p.screenshot({ path: `${dir}/${name}.png` });
  console.log(name, JSON.stringify(await p.evaluate(() => ({ cam: __cam.position.toArray().map(v => Math.round(v)), fps: __demo.fps }))));
}
await b.close();
