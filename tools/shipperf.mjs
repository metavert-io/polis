// The harbour's cost at the port's views: node tools/shipperf.mjs [out.json]   (env URL=, OFF=1 to measure with the
// ships switched off in the same build). At each view and year: __perf.bench (frames back to back, each waited for), the
// draws and triangles the renderer reports, the page's CPU per frame, the ships' own CPU (their update), and the bytes
// sent to the GPU per frame (device.queue.writeBuffer, counted over the bench).
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const out = process.argv[2] ?? null, base = process.env.URL ?? 'http://127.0.0.1:5173/';
const VIEWS = {
  // from the plan's own harbour and piers (the same in a build without ships)
  'port-air': `(() => { const pl = __city.plan, r = pl.harbour, p = pl.piers[Math.floor(pl.piers.length / 2)]; return [[r[0] - 300, 520, r[1] + 900], [p.to[0], 0, p.to[1]]]; })()`,
  'port-low': `(() => { const p = __city.plan.piers[4], d = [p.to[0] - p.from[0], p.to[1] - p.from[1]], l = Math.hypot(...d), n = [-d[1] / l, d[0] / l], m = [(p.from[0] + p.to[0]) / 2, (p.from[1] + p.to[1]) / 2]; return [[m[0] + n[0] * 150 + d[0] / l * 60, 45, m[1] + n[1] * 150 + d[1] / l * 60], [m[0], 6, m[1]]]; })()`,
  'port-north': `(() => { const q = __city.plan.quays[0].line, a = q[q.length - 1], b = q[Math.floor(q.length * 0.8)]; return [[a[0] - 380, 110, a[1] + 120], [(a[0] + b[0]) / 2, 5, (a[1] + b[1]) / 2]]; })()`,
  'city-air': `(() => { const f = __city.focus(), c = f.centre, g = __world.heightAt(c[0], c[1]); return [[c[0] - 2200, g + 1600, c[1] + 2200], [c[0], g, c[1]]]; })()`,
};
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto(`${base}?perfapi&scale=1&shot&go=explore&tod=14&year=1895`);
await p.waitForFunction(() => window.__demo?.ready && window.__perf && window.__cityStats, null, { timeout: 300000 });
await p.waitForTimeout(3000);
// count the bytes written to GPU buffers
await p.evaluate(() => { const q = __city.group && window.__cityHost.renderer.backend.device.queue, w = q.writeBuffer.bind(q); window.__up = 0; q.writeBuffer = (buf, off, data, dOff, size) => { window.__up += size ?? (data.byteLength - (dOff ?? 0) * (data.BYTES_PER_ELEMENT ?? 1)); return w(buf, off, data, dOff, size); }; });
if (process.env.OFF) await p.evaluate(() => __city.show?.('ships', false));
const result = { when: new Date().toISOString(), off: !!process.env.OFF, rows: [] };
for (const year of [1895, 2020]) {
  await p.evaluate(y => __act({ year: y }), year); await p.waitForTimeout(1500);
  for (const [name, js] of Object.entries(VIEWS)) {
    await p.evaluate(js => { const [pos, tgt] = eval(js); const V = __cam.position.constructor; __nav.setMode('fly'); __nav.lookAt(new V(...pos), new V(...tgt)); }, js);
    await p.waitForTimeout(5000);
    const r = await p.evaluate(async () => { const u0 = window.__up; const s = await window.__perf.bench(30); const up = (window.__up - u0) / 30; return { ...s, uploadsKB: +(up / 1024).toFixed(1), ships: window.__city.ships?.stats ? { ...window.__city.ships.stats } : null }; });
    result.rows.push({ year, view: name, ...r });
    console.log(String(year), name.padEnd(11), `${(r.triangles / 1e6).toFixed(2)} M tris, ${r.calls} draws, frame ${r.ms} ms (p10 ${r.p10}), CPU ${r.cpu} ms, uploads ${r.uploadsKB} KB/frame`, r.ships ? `ships ${r.ships.ships} drawn ${r.ships.drawn} cpu ${r.ships.cpu} ms` : '');
  }
}
if (out) writeFileSync(out, JSON.stringify(result, null, 1));
await b.close();
