// usage: PORT=5173 node tools/perf.mjs [views|tour|fly] [out.json] [query]
// The page's cost in headless Chromium on this machine's GPU (WebGPU through Dawn) at 1600 x 900, device pixel ratio
// 1 (?scale=1). Needs the dev server (npm run dev) on 127.0.0.1:PORT.
//   views - fixed views of the fly-through (tools/viewlib.mjs: the region from high up, the city from the air, low over it,
//           the street, a forest from above and on foot, the coast, the horizon): at each, __perf.bench: frames rendered
//           back to back, each waited for until the GPU is done (no vsync), the median frame time with everything on, then
//           with each part off in turn (terrain, trees, sea, water, sky, city, flood, shadows, post, sims): a part's cost is
//           the difference. (Pass timestamps are not used: on Apple GPUs under Dawn they are not usable.)
//   tour  - the tour from the start in real time: per shot, the frame rate (vsync-capped at 60), CPU time and counts.
//   fly   - a scripted fly-through (high over the region, down over the city to the street, out over the forest, down
//           into it, the coast): per leg, the same.
// The GPU may be shared with other pages: read the medians and the quietest frames (p10), and the differences.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { VIEWS, goTo as goToView } from './viewlib.mjs';
const goTo = js => goToView(p, js);

const mode = process.argv[2] ?? 'views', out = process.argv[3] ?? null, extra = process.argv[4] ?? '';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
const base = `http://127.0.0.1:${process.env.PORT ?? 5173}/?perfapi&scale=1`;
const result = { mode, when: new Date().toISOString(), size: '1600x900@1', rows: [] };
const sample = (n = 90) => p.evaluate(n => window.__perf.sample(n), n);
const bench = (n = 40) => p.evaluate(n => window.__perf.bench(n), n);
const settle = ms => p.waitForTimeout(ms);
await p.goto(base + '&shot&go=explore' + extra);
await p.waitForFunction(() => window.__demo?.ready && window.__perf && window.__pack?.(), null, { timeout: 300000 });
await settle(3000);
if (mode === 'views') {
  for (const [name, js] of Object.entries(VIEWS)) {
    await goTo(js); await settle(6000);    // (trees stream in round the camera)
    const all = await bench(40), row = { view: name, all, off: {} };
    // each part off and on three times over (the GPU is shared: the quietest frames of each, p10, are compared)
    for (const part of await p.evaluate(() => window.__perf.parts)) {
      let on = Infinity, off = Infinity, offRow = null;
      for (let r = 0; r < 3; r++) {
        await p.evaluate(n => window.__perf.set(n, false), part); await settle(150);
        const b = await bench(12); if (b.p10 < off) { off = b.p10; offRow = b; }
        await p.evaluate(n => window.__perf.set(n, true), part); await settle(150);
        on = Math.min(on, (await bench(12)).p10);
      }
      row.off[part] = { ...offRow, onP10: on, cost: +(on - off).toFixed(2) };
    }
    await p.screenshot({ path: (out ? out.replace(/\.json$/, '') : 'out/perf') + `-${name}.png` });
    result.rows.push(row);
    const cost = Object.fromEntries(Object.entries(row.off).map(([k, v]) => [k, v.cost]));
    console.log(name.padEnd(12), `frame ${all.ms} ms (quietest ${all.p10}, p90 ${all.p90}) = ${Math.min(60, 1000 / all.ms).toFixed(0)} fps; draws ${all.calls}, tris ${(all.triangles / 1e6).toFixed(2)} M`, '\n   cost of each part (ms: quietest frame with it on minus off, three rounds each):', JSON.stringify(cost));
  }
} else if (mode === 'counts') {
  // what each part asks of the GPU, which does not depend on who else is using it: triangles (instances counted at their
  // drawn count) and draw calls per frame (shadow and post passes included), and the page's CPU time per frame
  for (const [name, js] of Object.entries(VIEWS)) {
    await goTo(js); await settle(6000);
    const all = await bench(10), row = { view: name, all, parts: {} };
    for (const part of await p.evaluate(() => window.__perf.parts)) {
      await p.evaluate(n => window.__perf.set(n, false), part); await settle(200);
      const b = await bench(6), back = (await p.evaluate(n => { window.__perf.set(n, true); return true; }, part), await settle(part === 'trees' ? 2500 : 200), await bench(6));
      // (each part against the frames just after it is back on: the trees take a moment to be rebuilt)
      row.parts[part] = { triangles: back.triangles - b.triangles, calls: back.calls - b.calls, cpu: +(back.cpu - b.cpu).toFixed(2) };
    }
    result.rows.push(row);
    const fmt = Object.entries(row.parts).filter(([, v]) => v.triangles > 1000 || v.calls > 0).map(([k, v]) => `${k} ${(v.triangles / 1e6).toFixed(2)}M/${v.calls}`).join(', ');
    console.log(name.padEnd(12), `${(all.triangles / 1e6).toFixed(2)} M triangles, ${all.calls} draws, CPU ${all.cpu} ms (frame ${all.ms} ms)`, '\n   by part (triangles/draws):', fmt);
  }
} else if (mode === 'fly') {
  const legs = ['region', 'city-air', 'city-low', 'street', 'forest-air', 'forest-walk', 'coast'];
  for (const name of legs) {
    const target = await p.evaluate(js => eval(js), VIEWS[name]);
    await p.evaluate(([pos, tgt, walk]) => { __nav.setMode(walk ? 'walk' : 'fly'); const V = __cam.position.constructor; __nav.glideTo(new V(...pos), new V(...tgt), 6); }, target);
    const s = await sample(360); result.rows.push({ leg: name, ...s });
    console.log(name.padEnd(12), JSON.stringify(s));
  }
} else if (mode === 'tour') {
  await p.evaluate(() => window.__start('tour'));
  let last = -1;
  for (;;) {
    const st = await p.evaluate(() => ({ shot: window.__director.shot, active: window.__director.active, cap: document.querySelector('#caption .k')?.textContent }));
    if (!st.active) break;
    if (st.shot !== last) { last = st.shot; const s = await sample(120); result.rows.push({ shot: st.shot, cap: st.cap, ...s }); console.log(String(st.shot).padStart(2), (st.cap ?? '').padEnd(22), JSON.stringify(s)); }
    await settle(200);
  }
}
if (out) writeFileSync(out, JSON.stringify(result, null, 1));
await b.close();
