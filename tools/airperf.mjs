// The airfields' cost: node tools/airperf.mjs [out.json] (env URL=, OFF=1 to measure with the air layer hidden in the same
// build). Views at the airport and over the city by year, at fixed places (the default world's airport: from the plan,
// or AIRPORT=x,z,heading), so a build without the airfields can be measured at the same views. At each: __perf.bench
// (frames back to back, each waited for), draws and triangles, the page's CPU per frame, the air layer's own CPU, and
// the bytes sent to the GPU per frame (device.queue.writeBuffer, counted over the bench).
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const out = process.argv[2] ?? null, base = process.env.URL ?? 'http://127.0.0.1:5173/';
const [ax, az, ah] = (process.env.AIRPORT ?? '-3420,-2990,90').split(',').map(Number);
const u = [Math.sin(ah * Math.PI / 180), -Math.cos(ah * Math.PI / 180)], n = [-u[1], u[0]];
const P = (s, d) => [ax + u[0] * s + n[0] * d, az + u[1] * s + n[1] * d];
const at = (s, d, h) => { const p = P(s, d); return `[${p[0]}, __world.heightAt(${p[0]}, ${p[1]}) + ${h}, ${p[1]}]`; };
const VIEWS = {
  'apron': `[${at(60, 200, 40)}, ${at(-230, 380, 6)}]`,
  'airport-air': `[${at(1000, -420, 620)}, ${at(-280, 350, 0)}]`,
  'runway-low': `[${at(-1700, -90, 25)}, ${at(0, 0, 5)}]`,
  'city-air': `(() => { const f = __city.focus(), c = f.centre, g = __world.heightAt(c[0], c[1]); return [[c[0] - 2200, g + 1600, c[1] + 2200], [c[0], g, c[1]]]; })()`,
};
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto(`${base}?perfapi&scale=1&shot&go=explore&tod=11&year=2015`);
await p.waitForFunction(() => window.__demo?.ready && window.__perf && window.__cityStats, null, { timeout: 300000 });
await p.waitForTimeout(3000);
await p.evaluate(() => { const q = window.__cityHost.renderer.backend.device.queue, w = q.writeBuffer.bind(q); window.__up = 0; q.writeBuffer = (buf, off, data, dOff, size) => { window.__up += size ?? (data.byteLength - (dOff ?? 0) * (data.BYTES_PER_ELEMENT ?? 1)); return w(buf, off, data, dOff, size); }; });
if (process.env.OFF) await p.evaluate(() => __city.show?.('air', false));
const result = { when: new Date().toISOString(), off: !!process.env.OFF, airport: [ax, az, ah], rows: [] };
for (const [year, tod] of [[1962, 11], [2015, 11], [2015, 22]]) {
  await p.evaluate(([y, t]) => { __act({ year: y }); __setTime(t); }, [year, tod]); await p.waitForTimeout(2500);
  for (const [name, js] of Object.entries(VIEWS)) {
    await p.evaluate(js => { const [pos, tgt] = eval(js); const V = __cam.position.constructor; __nav.setMode?.('fly'); __nav.lookAt(new V(...pos), new V(...tgt)); }, js);
    await p.waitForTimeout(4000);
    const r = await p.evaluate(async () => { const u0 = window.__up; const s = await window.__perf.bench(30); const up = (window.__up - u0) / 30; return { ...s, uploadsKB: +(up / 1024).toFixed(1), air: window.__city.air?.stats ? { aircraft: window.__city.air.stats.aircraft, moving: window.__city.air.stats.moving, drawn: window.__city.air.stats.drawn, tris: window.__city.air.stats.tris, cpu: window.__city.air.stats.cpu, lights: window.__city.air.stats.lights, still: window.__city.air.stats.still } : null }; });
    result.rows.push({ year, tod, view: name, ...r });
    console.log(String(year), String(tod).padStart(2), name.padEnd(12), `${(r.triangles / 1e6).toFixed(2)} M tris, ${r.calls} draws, frame ${r.ms} ms (p10 ${r.p10}), CPU ${r.cpu} ms, uploads ${r.uploadsKB} KB/frame`, r.air ? `air ${r.air.aircraft} (${r.air.moving} moving) drawn ${r.air.drawn} ${r.air.tris} tris cpu ${r.air.cpu} ms lights ${r.air.lights}` : '');
  }
}
if (out) writeFileSync(out, JSON.stringify(result, null, 1));
await b.close();
