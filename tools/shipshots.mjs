// The harbour's ships, shot by shot: node tools/shipshots.mjs <prefix> [names] (env URL=, WAIT= ms per shot, TOD=)
// Each shot: a year, a time of day and a camera from the harbour's own plan (the roads, a berth, the container pier),
// so they follow the world. Prints the ships' numbers per shot (__city.ships.stats).
import { chromium } from 'playwright';
const [prefix = 'out/ships', names = ''] = process.argv.slice(2);
const base = process.env.URL ?? 'http://127.0.0.1:5173/';
const SHOTS = {
  // the whole harbour from the town's side, high, at each era
  'harbour-1100': { year: 1100, tod: 10, type: 'lugger', cam: 'moving' },
  'harbour-1450': { year: 1450, tod: 13, cam: `(() => { const H = __city.ships.harbour, b = H.berths.find(x => x.kind === 'wharf'); return [[b.mid[0] + b.n[0] * 520 + 250, 190, b.mid[1] + b.n[1] * 520 + 260], [b.mid[0], 0, b.mid[1]]]; })()` },
  'harbour-1830': { year: 1830, tod: 15, cam: `(() => { const H = __city.ships.harbour, b = H.berths.find(x => x.kind === 'quay' && x.years[1] < 1900); return [[b.mid[0] + b.n[0] * 600 + 200, 220, b.mid[1] + b.n[1] * 600 + 300], [b.mid[0] + b.n[0] * 80, 0, b.mid[1] + b.n[1] * 80]]; })()` },
  'harbour-1895': { year: 1895, tod: 14, cam: `(() => { const H = __city.ships.harbour, r = H.roads, p = H.piers[Math.floor(H.piers.length / 2)]; return [[r[0] - 300, 520, r[1] + 900], [p.to[0], 0, p.to[1]]]; })()` },
  'harbour-2020': { year: 2020, tod: 14, cam: `(() => { const H = __city.ships.harbour, r = H.roads, c = H.container ?? { to: r }; return [[r[0] - 500, 600, r[1] + 700], [(c.to[0] + r[0]) / 2, 0, (c.to[1] + r[1]) / 2]]; })()` },
  'container-2020': { year: 2020, tod: 11, cam: `(() => { const H = __city.ships.harbour, b = H.berths.find(x => x.kind === 'container'); return [[b.mid[0] + b.n[0] * 260 + 120, 90, b.mid[1] + b.n[1] * 260 - 160], [b.mid[0], 10, b.mid[1]]]; })()` },
  'pier-1895': { year: 1895, tod: 10.5, cam: `(() => { const H = __city.ships.harbour, b = H.berths.filter(x => x.kind === 'pier')[4]; return [[b.mid[0] + b.n[0] * 140 + 60, 45, b.mid[1] + b.n[1] * 140 + 40], [b.mid[0], 6, b.mid[1]]]; })()` },
  'night-2020': { year: 2020, tod: 22, cam: `(() => { const H = __city.ships.harbour, r = H.roads, c = H.container ?? { to: r }; return [[r[0] - 500, 600, r[1] + 700], [(c.to[0] + r[0]) / 2, 0, (c.to[1] + r[1]) / 2]]; })()` },
  // a berthed ship close up, from the water: the first of the given type alongside
  'close-1895': { year: 1895, tod: 11, type: 'steamer', cam: 'close' },
  'close-1450': { year: 1450, tod: 11, type: 'cog', cam: 'close' },
  'close-1830': { year: 1830, tod: 11, type: 'brig', cam: 'close' },
  'close-2020': { year: 2020, tod: 11, type: 'container', cam: 'close' },
  // a ship under way, from astern and to one side (its wake, its sails or its smoke)
  'sea-1830': { year: 1830, tod: 16.5, type: 'fullrig', cam: 'moving' },
  'sea-1895': { year: 1895, tod: 15, type: 'steamer', cam: 'moving' },
  'sea-2020': { year: 2020, tod: 15, type: 'container', cam: 'moving' },
  'wake-1895': { year: 1895, tod: 15, type: 'steamer', cam: 'above' },
};
const pick = names ? names.split(',') : Object.keys(SHOTS);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 500)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 800)));
const first = SHOTS[pick[0]];
await p.goto(`${base}?go=explore&shot&scale=1&year=${first.year}&tod=${first.tod}${process.env.Q ?? ''}`);
await p.waitForFunction(() => window.__cityStats && window.__demo?.ready && window.__city?.ships?.fleet, null, { timeout: 240000 });
for (const name of pick) {
  const S = SHOTS[name];
  await p.evaluate(([y, tod]) => { __act({ year: y }); __setTime(tod); }, [S.year, +(process.env.TOD ?? S.tod)]);
  await p.waitForTimeout(800);
  if (S.cam === 'close') await p.evaluate(type => {
    const ps = __city.ships.poses, it = ps.find(x => x.s.type === type && x.p.state === 'berthed') ?? ps.find(x => x.s.type === type); if (!it) return;
    const b = __city.ships.harbour.berths.find(x => x.id === it.p.berth), n = b ? b.n : [Math.cos(it.p.yaw + 1.57), Math.sin(it.p.yaw + 1.57)], L = it.s.L;
    const c = Math.cos(it.p.yaw), sn = Math.sin(it.p.yaw), V = __cam.position.constructor;
    __nav.lookAt(new V(it.p.x + n[0] * L * 0.9 + c * L * 0.5, L * 0.28 + 6, it.p.z + n[1] * L * 0.9 + sn * L * 0.5), new V(it.p.x, L * 0.06 + 2, it.p.z));
  }, S.type);
  else if (S.cam === 'above') await p.evaluate(type => {
    const ps = __city.ships.poses, it = ps.filter(x => x.p.v > 1 && x.p.leg?.kind === 'path').sort((a, b) => (b.s.type === type) - (a.s.type === type) || b.s.L - a.s.L)[0]; if (!it) return;
    const L = it.s.L, c = Math.cos(it.p.yaw), sn = Math.sin(it.p.yaw), V = __cam.position.constructor;
    __nav.lookAt(new V(it.p.x - c * L * 1.2, L * 2.2, it.p.z - sn * L * 1.2 + 1), new V(it.p.x - c * L * 1.2, 0, it.p.z - sn * L * 1.2));
  }, S.type);
  else if (S.cam === 'moving') await p.evaluate(type => {
    const ps = __city.ships.poses, it = ps.filter(x => x.p.v > 0.5 && (x.p.leg?.kind === 'path' || x.p.leg?.kind === 'circle')).sort((a, b) => (b.s.type === type) - (a.s.type === type) || b.s.L - a.s.L)[0]; if (!it) return;
    const L = Math.max(it.s.L, 14), c = Math.cos(it.p.yaw), sn = Math.sin(it.p.yaw), V = __cam.position.constructor;
    window.__follow = it.s.id;
    __nav.lookAt(new V(it.p.x - c * L * 1.6 - sn * L * 0.9, L * 0.35 + 8, it.p.z - sn * L * 1.6 + c * L * 0.9), new V(it.p.x + c * L * 0.2, L * 0.05, it.p.z + sn * L * 0.2));
  }, S.type);
  else await p.evaluate(js => { const [pos, tgt] = eval(js); const V = __cam.position.constructor; __nav.lookAt(new V(...pos), new V(...tgt)); }, S.cam);
  await p.waitForTimeout(+(process.env.WAIT ?? 6000));
  const st = await p.evaluate(() => ({ ...__city.ships.stats, fps: __demo.fps }));
  console.log(name, JSON.stringify(st));
  if (process.env.EVAL) console.log('eval', JSON.stringify(await p.evaluate(process.env.EVAL)));
  await p.screenshot({ path: `${prefix}-${name}.png` });
}
await b.close();
