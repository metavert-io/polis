// A quick look at the airfields: node tools/airlook.mjs <out.png> <year> <tod> <cam x,y,z,tx,ty,tz> [airT] [wait]
import { chromium } from 'playwright';
const [out, year, tod, cam, airT, wait = '7000'] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 600)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 900)));
await p.goto(`${process.env.URL ?? 'http://127.0.0.1:5173/'}?go=explore&shot&scale=1&year=${year}&tod=${tod}&airspeed=${process.env.SPEED ?? 0.02}`);
await p.waitForFunction(() => window.__cityStats && window.__demo?.ready, null, { timeout: 240000 });
await p.evaluate(([c]) => { const v = c.split(',').map(Number), V = __cam.position.constructor; __nav.lookAt(new V(v[0], v[1], v[2]), new V(v[3], v[4], v[5])); }, [cam]);
await p.waitForFunction(() => window.__city?.air?.day, null, { timeout: 60000 }).catch(() => console.log('no air day'));
if (airT) await p.evaluate(t => { __city.air.t = +t; }, airT);
// FRAME=parked|moving[:type]: the camera on the first such aircraft (from its side and a little above)
if (process.env.FRAME) { await p.waitForTimeout(800); await p.evaluate(spec => {
  const [what, type] = spec.split(':'), ps = __city.air.poses().filter(q => (what === 'parked' ? q.parked : !q.parked) && (!type || q.type === type)).sort((a, b) => a.dist - b.dist), q = ps[0]; if (!q) return;
  const f = [Math.sin(q.heading), -Math.cos(q.heading)], r = [-f[1], f[0]], L = 30 + q.dist * 0, V = __cam.position.constructor, k = +(new URLSearchParams(location.search).get('k') ?? 1);
  __nav.lookAt(new V(q.x + f[0] * L * 1.6 * k - r[0] * L * 0.9 * k, q.y + L * 0.5 * k, q.z + f[1] * L * 1.6 * k - r[1] * L * 0.9 * k), new V(q.x, q.y + 3, q.z)); }, process.env.FRAME); }
await p.waitForTimeout(+wait);
console.log(JSON.stringify(await p.evaluate(() => ({ stats: __city.air.stats, fields: __city.air.fields(), notes: __city.air.plan?.notes, fps: __demo.fps }))));
if (process.env.EVAL) console.log('eval', JSON.stringify(await p.evaluate(process.env.EVAL)));
await p.screenshot({ path: out }); await b.close();
