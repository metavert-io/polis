// usage: node tools/lookfps.mjs <name=url> [name=url ...]   (SIZE=1600x900, SECONDS=10)
// What the page shows in real time at the close views: the frame rate the page itself counts (__demo.fps, vsync-capped at 60)
// and, where it has one, the dynamic resolution's scale, after SECONDS at each view. No ?shot, no ?perfapi: the page as a visitor
// opens it (?go=explore so the start panel is out of the way). Builds one after the other (other load on the GPU varies: read them as
// a pair measured minutes apart).
import { chromium } from 'playwright';
import { VIEWS } from './viewlib.mjs';
import { LOOK } from './lookshots-views.mjs';
const builds = process.argv.slice(2).map(s => { const i = s.indexOf('='); return { name: s.slice(0, i), url: s.slice(i + 1) }; });
const [W, H] = (process.env.SIZE ?? '1600x900').split('x').map(Number), S = +(process.env.SECONDS ?? 10);
const cases = [['landing', null], ['air', VIEWS['city-air']], ['low', VIEWS['city-low']], ['street', VIEWS.street], ['river', LOOK['river-bank']], ['field', LOOK['field-close']]];
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
for (const build of builds) {
  const p = await b.newPage({ viewport: { width: W, height: H } });
  await p.goto(`${build.url}${build.url.includes('?') ? '&' : '?'}scale=1&go=explore&tod=14`);
  await p.waitForFunction(() => window.__demo?.ready && window.__pack?.() && window.__city?.plan, null, { timeout: 600000 });
  await p.waitForTimeout(5000);
  const row = [];
  for (const [name, js] of cases) {
    if (js) await p.evaluate(js => { const [pos, tgt, walk] = eval(js); __nav.setMode(walk ? 'walk' : 'fly'); const V = __cam.position.constructor; __nav.lookAt(new V(...pos), new V(...tgt)); }, js);
    await p.waitForTimeout(S * 1000);
    const r = await p.evaluate(() => ({ fps: window.__demo.fps, scale: window.__demo.scale ?? 1 }));
    row.push(`${name} ${r.fps} fps @${r.scale}`);
  }
  console.log(build.name.padEnd(8), row.join(' | '));
  await p.close();
}
await b.close();
