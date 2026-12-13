// usage: node tools/lookperf.mjs <out.json> <name=url> [name=url ...]   (SIZE=1600x900 REPS=6 CASES=a,b)
// The page's cost at the close views, for two or more builds on the same machine. Other load on the GPU changes
// from second to second: so every build is open at once, each at the same view, and they are
// measured in turn, a few frames each, A B A B ... (the others' animation loops paused meanwhile); per case, each build's
// median over all its turns, and the median of the per-turn ratios to the first build. The cases:
//   landing (the page's first view), air (the city from 1.6 km), low (160 m over it), street (on foot in the old town),
//   river (on the bank of the main river), harbour (the port from the air), night-air and night-street (2020 at 21:30),
//   fire (the great fire of 1690 by night, as the tour frames it), explore (a fly over the farmland at 170 m).
// Each case: __perf.bench(30) (frames back to back, each waited for until the GPU is done: CPU and GPU in a row), so its
// median and quietest frame (p10) in ms, draws, triangles and the page's CPU per frame.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { VIEWS } from './viewlib.mjs';
import { LOOK } from './lookshots-views.mjs';

const [out, ...specs] = process.argv.slice(2);
if (!out || !specs.length) { console.error('usage: node tools/lookperf.mjs <out.json> <name=url> [name=url ...]'); process.exit(1); }
const builds = specs.map(s => { const i = s.indexOf('='); return { name: s.slice(0, i), url: s.slice(i + 1) }; });
const [W, H] = (process.env.SIZE ?? '1600x900').split('x').map(Number), REPS = +(process.env.REPS ?? 6), FRAMES = +(process.env.FRAMES ?? 8);
const landing = `(() => { const f = __city.focus(), [cx, cz] = f.centre, hb = f.harbour ?? f.centre; let ax = hb[0] - cx, az = hb[1] - cz, al = Math.hypot(ax, az); if (al < 1) { ax = 1; az = 0; al = 1; } ax /= al; az /= al;
  const sw = 0.5, dx = ax * Math.cos(sw) - az * Math.sin(sw), dz = ax * Math.sin(sw) + az * Math.cos(sw), dist = Math.max(3200, (f.radius ?? 2500) * 1.25), px = cx - dx * dist, pz = cz - dz * dist, tx = cx + dx * dist * 0.35, tz = cz + dz * dist * 0.35;
  const g = (x, z) => Math.max(__world.heightAt(x, z), 0); return [[px, g(px, pz) + dist * 0.42, pz], [tx, g(tx, tz), tz]]; })()`;
const port = `(() => { const pl = __city.plan, r = pl.harbour, p = pl.piers[Math.floor(pl.piers.length / 2)]; return [[r[0] - 300, 520, r[1] + 900], [p.to[0], 0, p.to[1]]]; })()`;
const fire = `(() => { const m = __city.tourMoments().find(q => /great fire/i.test(q.cap?.[0] ?? '')); if (!m) return null; __act({ year: m.year, tod: m.tod }); m.enter?.(); return m.cam(); })()`;
// [name, year, hour, view js]
const ALL = [
  ['landing', 2020, 17.3, landing], ['air', 2020, 14, VIEWS['city-air']], ['low', 2020, 14, VIEWS['city-low']], ['street', 2020, 14, VIEWS.street],
  ['river', 2020, 14, LOOK['river-bank']], ['harbour', 2020, 14, port], ['explore', 2020, 14, LOOK['field-mid']],
  ['night-air', 2020, 21.5, VIEWS['city-air']], ['night-street', 2020, 21.5, VIEWS.street], ['fire', null, null, fire],
];
const CASES = process.env.CASES ? ALL.filter(c => process.env.CASES.split(',').includes(c[0])) : ALL;
const res = { when: new Date().toISOString(), size: `${W}x${H}@1`, builds: builds.map(b => b.name), cases: {} };
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const pages = [];
for (const build of builds) {
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on('pageerror', e => console.log('[pageerror]', build.name, String(e).slice(0, 300)));
  await p.goto(`${build.url}${build.url.includes('?') ? '&' : '?'}perfapi&scale=1&shot&go=explore&tod=14&year=2020`);
  pages.push(p);
}
for (const p of pages) await p.waitForFunction(() => window.__demo?.ready && window.__perf && window.__pack?.() && window.__city?.plan, null, { timeout: 900000 });
const pause = p => p.evaluate(() => window.__cityHost.renderer.setAnimationLoop(null));
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
for (const [name, year, tod, js] of CASES) {
  for (const p of pages) {
    if (year != null) await p.evaluate(([y, t]) => __act({ year: y, tod: t }), [year, tod]);
    await p.evaluate(js => { const v = eval(js); if (!v) return; const [pos, tgt, walk] = v; __nav.setMode(walk ? 'walk' : 'fly'); const V = __cam.position.constructor; __nav.lookAt(new V(...pos), new V(...tgt)); }, js);
  }
  await pages[0].waitForTimeout(7000);
  for (const p of pages) await pause(p);
  const runs = builds.map(() => []), ratios = builds.map(() => []);
  for (let r = 0; r < REPS; r++) {
    const t = [];
    for (let i = 0; i < pages.length; i++) { const s = await pages[i].evaluate(n => window.__perf.bench(n), FRAMES); await pause(pages[i]); runs[i].push(s); t.push(s.ms); }
    for (let i = 0; i < pages.length; i++) ratios[i].push(t[i] / t[0]);
  }
  for (const p of pages) { if (name === 'fire') await p.evaluate(() => __city.fire?.stop?.()); await p.evaluate(() => window.__perf.bench(1)); }
  res.cases[name] = Object.fromEntries(builds.map((bd, i) => [bd.name, { ms: +med(runs[i].map(x => x.ms)).toFixed(2), p10: +Math.min(...runs[i].map(x => x.p10)).toFixed(2), ratio: +med(ratios[i]).toFixed(3), cpu: +med(runs[i].map(x => x.cpu)).toFixed(2), calls: runs[i][0].calls, triangles: runs[i][0].triangles, all: runs[i].map(x => x.ms) }]));
  console.log(name.padEnd(13), builds.map(bd => { const c = res.cases[name][bd.name]; return `${bd.name} ${c.ms} ms (x${c.ratio}, quietest ${c.p10}) CPU ${c.cpu} draws ${c.calls} tris ${(c.triangles / 1e6).toFixed(2)} M`; }).join('  |  '));
}
await b.close();
writeFileSync(out, JSON.stringify(res, null, 1));
const lines = [`| case | ${builds.map(x => `${x.name} ms`).join(' | ')} | ${builds.slice(1).map(x => `${x.name} / ${builds[0].name}`).join(' | ')} | ${builds.map(x => `${x.name} draws / tris / CPU ms`).join(' | ')} |`, `|---|${builds.map(() => '---').join('|')}|${builds.slice(1).map(() => '---').join('|')}|${builds.map(() => '---').join('|')}|`];
for (const [name] of CASES) { const c = res.cases[name]; lines.push(`| ${name} | ${builds.map(x => c[x.name].ms).join(' | ')} | ${builds.slice(1).map(x => c[x.name].ratio).join(' | ')} | ${builds.map(x => `${c[x.name].calls} / ${(c[x.name].triangles / 1e6).toFixed(2)} M / ${c[x.name].cpu}`).join(' | ')} |`); }
console.log(lines.join('\n'));
