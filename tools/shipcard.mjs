// Click a ship and shoot its name card: node tools/shipcard.mjs <out.png> [year] [type]
import { chromium } from 'playwright';
const [out = 'card.png', year = '1895', type = 'steamer'] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 800)));
await p.goto(`${process.env.URL ?? 'http://127.0.0.1:5173/'}?go=explore&scale=1&year=${year}&tod=11`);
await p.waitForFunction(() => window.__cityStats && window.__demo?.ready && window.__city?.ships?.fleet, null, { timeout: 240000 });
await p.evaluate(() => document.querySelector('#start')?.classList.add('gone'));
await p.evaluate(t => { const it = __city.ships.poses.find(x => x.s.type === t && x.p.state === 'berthed') ?? __city.ships.poses.find(x => x.s.type === t); const b = __city.ships.harbour.berths.find(x => x.id === it.p.berth), n = b ? b.n : [0, 1], V = __cam.position.constructor; window.__pickId = it.s.id;
  __nav.lookAt(new V(it.p.x + n[0] * 160 + 40, 60, it.p.z + n[1] * 160 + 30), new V(it.p.x, 4, it.p.z)); }, type);
await p.waitForTimeout(2500);
const xy = await p.evaluate(() => { const it = __city.ships.poses.find(x => x.s.id === window.__pickId), V = __cam.position.clone().set(it.p.x, it.fp.y + 3, it.p.z).project(__cam); return [(V.x * 0.5 + 0.5) * innerWidth, (-V.y * 0.5 + 0.5) * innerHeight]; });
await p.mouse.click(xy[0], xy[1]);
await p.waitForTimeout(1200);
console.log('clicked', xy.map(Math.round), await p.evaluate(() => [...document.querySelectorAll('div')].find(d => d.style.zIndex === '6' && d.style.display === 'block')?.innerText ?? 'no card'));
await p.screenshot({ path: out });
await b.close();
