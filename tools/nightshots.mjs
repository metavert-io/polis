// The city at night, shot by shot: node tools/nightshots.mjs <prefix>   (env URL=, VIEWS=air,street,harbour, TODS=21,23,3,
// YEARS=1890,2020). From the air over the city, at street level in the old town, and over the harbour; each at each hour and year.
import { chromium } from 'playwright';
const prefix = process.argv[2] ?? 'out/night', base = process.env.URL ?? 'http://127.0.0.1:5173/';
const VIEWS = {
  air: `(() => { const f = __city.focus(), c = f.centre, g = __world.heightAt(c[0], c[1]); return [[c[0] - 2200, g + 1600, c[1] + 2200], [c[0], g, c[1]]]; })()`,
  street: `(() => { const c = __city.focus().oldTown ?? __city.focus().centre, g = __world.heightAt(c[0] + 30, c[1]); return [[c[0] + 30, g + 1.7, c[1]], [c[0] + 230, g + 1.7, c[1] + 60], true]; })()`,
  harbour: `(() => { const pl = __city.plan, r = pl.harbour, p = pl.piers[Math.floor(pl.piers.length / 2)] ?? { to: r }; return [[r[0] - 300, 380, r[1] + 900], [p.to[0] + 300, 0, p.to[1] + 500]]; })()`,
};
const views = (process.env.VIEWS ?? 'air,street,harbour').split(','), tods = (process.env.TODS ?? '21,23,3').split(',').map(Number), years = (process.env.YEARS ?? '1890,2020').split(',').map(Number);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
await p.goto(`${base}?go=explore&shot&scale=1&year=${years[0]}&tod=${tods[0]}`);
await p.waitForFunction(() => window.__cityStats && window.__demo?.ready, null, { timeout: 240000 });
for (const year of years) {
  await p.evaluate(y => __act({ year: y }), year); await p.waitForTimeout(1500);
  for (const view of views) {
    await p.evaluate(js => { const [pos, tgt, walk] = eval(js); __nav.setMode(walk ? 'walk' : 'fly'); const V = __cam.position.constructor; __nav.lookAt(new V(...pos), new V(...tgt)); }, VIEWS[view]);
    for (const tod of tods) {
      await p.evaluate(t => __setTime(t), tod); await p.waitForTimeout(+(process.env.WAIT ?? 3500));
      const f = `${prefix}-${year}-${view}-${String(tod).padStart(2, '0')}.png`; await p.screenshot({ path: f }); console.log(f.split('/').pop());
    }
  }
}
await b.close();
