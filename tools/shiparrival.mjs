// A ship arriving and berthing, as a short sequence of frames: node tools/shiparrival.mjs <prefix> [year] [type]
// Picks a ship of that type still at sea whose berth is a pier or quay, holds the camera over its berth, and steps the
// harbour's clock through its approach, the tug meeting it, its turn, its slide alongside and its first minutes there.
import { chromium } from 'playwright';
const [prefix = 'arrival', year = '1905', type = 'steamer'] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto(`${process.env.URL ?? 'http://127.0.0.1:5173/'}?go=explore&shot&scale=1&year=${year}&tod=${process.env.TOD ?? 15.5}`);
await p.waitForFunction(() => window.__cityStats && window.__demo?.ready && window.__city?.ships?.fleet, null, { timeout: 240000 });
await p.waitForTimeout(1500);
const plan = await p.evaluate(type => {
  const S = __city.ships, F = S.fleet, tau = S.tau;
  // a visit of that type whose turn at its berth comes in 3 to 20 minutes of harbour time
  const arrival = s => { const i = s.legs.findIndex(l => l.kind === 'hold' && l.berth !== undefined); return i >= 2 && s.legs[i - 2].kind === 'turn' ? { turn: s.legs[i - 2], slide: s.legs[i - 1], hold: s.legs[i] } : null; };
  const cand = F.ships.filter(s => s.type === type && s.role !== 'fishing').map(s => ({ s, ...arrival(s) })).filter(x => x.turn && x.turn.t0 > tau + 120 && x.turn.t0 < tau + 6000);
  const it = cand.sort((a, b) => a.turn.t0 - b.turn.t0)[0]; if (!it) return null;
  const s = it.s, slide = it.slide, hold = it.hold;
  const b = S.harbour.berths.find(x => x.id === hold.berth);
  window.__arr = { id: s.id, berth: b.id };
  return { id: s.id, name: s.name, berth: b.kind, mid: b.mid, n: b.n, a: b.a, bb: b.b, times: [it.turn.t0 - 600, it.turn.t0 - 300, it.turn.t0, it.turn.t0 + (it.turn.t1 - it.turn.t0) / 2, slide.t0, (slide.t0 + slide.t1) / 2, slide.t1, slide.t1 + 120] };
}, type);
if (!plan) { console.log('no ship of that type coming in'); await b.close(); process.exit(1); }
console.log(JSON.stringify({ ship: plan.name, berth: plan.berth }));
// the camera: off the berth on the water's side, a little along it, high enough to see the approach
await p.evaluate(pl => { const d = [pl.bb[0] - pl.a[0], pl.bb[1] - pl.a[1]], l = Math.hypot(...d), u = [d[0] / l, d[1] / l], V = __cam.position.constructor;
  __nav.lookAt(new V(pl.mid[0] + pl.n[0] * 330 - u[0] * 260, 150, pl.mid[1] + pl.n[1] * 330 - u[1] * 260), new V(pl.mid[0] + pl.n[0] * 120, 0, pl.mid[1] + pl.n[1] * 120)); }, plan);
let k = 0;
for (const t of plan.times) {
  // (the clock stepped there over a few frames, so wakes and smoke trail behind)
  await p.evaluate(t => { const S = __city.ships; S.tau = t - 40; }, t);
  await p.waitForTimeout(2500);
  const st = await p.evaluate(() => { const it = __city.ships.poses.find(x => x.s.id === window.__arr.id); const tug = __city.ships.poses.filter(x => x.s.role === 'tug' && x.p.state !== 'at home').map(x => x.p.state); return it ? { state: it.p.state, v: +it.p.v.toFixed(2), tugs: tug } : null; });
  console.log(`${prefix}-${++k}`, JSON.stringify(st));
  await p.screenshot({ path: `${prefix}-${k}.png` });
}
await b.close();
