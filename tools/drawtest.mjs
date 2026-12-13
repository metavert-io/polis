// usage: node tools/drawtest.mjs <outDir> [seconds]
// The drawing tools and the share code, exercised in the page as a person would use them (the dev server, npm run dev):
//   1. from above the region, each tool in turn (Coast: land, Coast: sea, Mountains, River) dragged across the ground:
//      the stroke is drawn, the code in the address grows; Undo takes the last one off, the strokes go back on;
//   2. Make this world (deep time, `seconds` long): the strokes are in the land (land raised, sea cut, a ridge, a river);
//   3. the share link: the address's code opened in a fresh page makes the same world (the same heights, to rounding).
// Screenshots of each step into outDir; a line of JSON per check.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? 'out/draw', secs = +(process.argv[3] ?? 20);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 900 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', e => { errors.push(String(e)); console.log('[pageerror]', String(e).slice(0, 300)); });
p.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.log('[error]', m.text().slice(0, 300)); } });
const log = (name, o) => console.log(JSON.stringify({ check: name, ...o }));
await p.goto(`${process.env.URL ?? 'http://127.0.0.1:5173/'}?go=shape&seconds=${secs}`);
await p.waitForFunction(() => window.__demo?.ready && window.__pack?.(), null, { timeout: 300000 });
// a view from high over the region, looking down, so the whole land is under the pointer
await p.evaluate(() => { const V = __cam.position.constructor; __nav.lookAt(new V(0, 26000, 9000), new V(0, 0, 0)); });
await p.waitForTimeout(1500);
const code0 = await p.evaluate(() => location.hash.slice(1));
// world (x, z) -> the screen, for dragging there
const toScreen = (x, z) => p.evaluate(([x, z]) => { const v = new __cam.position.constructor(x, Math.max(0, __world.heightAt(x, z)), z).project(__cam); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [x, z]);
async function drag(tool, pts) {
  await p.getByRole('button', { name: tool, exact: true }).click();
  const s0 = await toScreen(...pts[0]); await p.mouse.move(...s0); await p.mouse.down();
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], c = pts[i]; for (let t = 1; t <= 8; t++) { const s = await toScreen(a[0] + (c[0] - a[0]) * t / 8, a[1] + (c[1] - a[1]) * t / 8); await p.mouse.move(...s, { steps: 2 }); } }
  await p.mouse.up();
  await p.getByRole('button', { name: tool, exact: true }).click();   // (the tool off again)
  return p.evaluate(() => ({ code: location.hash.slice(1), strokes: document.querySelector('#panel .code')?.textContent?.length, lines: (() => { let n = 0; __cam.parent?.traverse?.(() => {}); return n; })() }));
}
const f = await p.evaluate(() => __city.focus()), C = f.centre;
const tools = [
  ['Coast: land', [[C[0] - 6000, C[1] - 7000], [C[0] - 3000, C[1] - 8000], [C[0] + 500, C[1] - 7500]]],
  ['Coast: sea', [[C[0] + 4000, C[1] + 5500], [C[0] + 6500, C[1] + 4000]]],
  ['Mountains', [[C[0] + 3000, C[1] - 4000], [C[0] + 6000, C[1] - 1000], [C[0] + 8000, C[1] + 1500]]],
  ['River', [[C[0] + 5000, C[1] - 2500], [C[0] + 2500, C[1] - 1200], [C[0] + 600, C[1] - 300]]],
];
let code = code0;
for (const [tool, pts] of tools) {
  const r = await drag(tool, pts);
  log('stroke', { tool, codeGrew: r.code.length > code.length, code: r.code });
  code = r.code;
  await p.screenshot({ path: `${out}/draw-${tool.toLowerCase().replace(/[^a-z]+/g, '-')}.png` });
}
// undo: the last stroke off; then put it back by drawing again
await p.getByRole('button', { name: 'Undo stroke' }).click();
const afterUndo = await p.evaluate(() => location.hash.slice(1));
log('undo', { shorter: afterUndo.length < code.length });
const r = await drag('River', tools[3][1]);
log('redrawn', { same: r.code.length === code.length }); code = r.code;
// deep time with the strokes
await p.getByRole('button', { name: 'Make this world' }).click();
await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}/draw-deeptime.png` });
await p.waitForFunction(() => window.__demo.phase === 'world' && window.__pack?.() && !window.__dtm?.(), null, { timeout: 600000, polling: 500 });
await p.waitForTimeout(3000);
const made = await p.evaluate(() => { const pk = __pack(); let s = 0; for (let i = 0; i < pk.height.length; i += 97) s += pk.height[i]; return { code: pk.code, hash: location.hash.slice(1), sum: s, rivers: pk.rivers.length }; });
log('made', { codeMatches: made.code === made.hash && made.code === code, rivers: made.rivers });
await p.evaluate(() => { const V = __cam.position.constructor; __nav.lookAt(new V(0, 26000, 9000), new V(0, 0, 0)); });
await p.waitForTimeout(2500);
await p.screenshot({ path: `${out}/draw-made.png` });
// the share link in a fresh page (the first one closed: a page in the background gets no frames)
await p.close();
const p2 = await ctx.newPage();
p2.on('pageerror', e => console.log('[pageerror 2]', String(e).slice(0, 300)));
await p2.goto(`${process.env.URL ?? 'http://127.0.0.1:5173/'}?go=explore&seconds=${secs}#${made.hash}`);
await p2.waitForFunction(() => window.__demo?.phase === 'world' && window.__pack?.(), null, { timeout: 600000, polling: 500 });
const shared = await p2.evaluate(() => { const pk = __pack(); let s = 0; for (let i = 0; i < pk.height.length; i += 97) s += pk.height[i]; return { code: pk.code, sum: s, rivers: pk.rivers.length }; });
log('share', { sameCode: shared.code === made.code, sumDiff: Math.abs(shared.sum - made.sum) / Math.max(1, Math.abs(made.sum)), rivers: [made.rivers, shared.rivers] });
await p2.evaluate(() => { const V = __cam.position.constructor; __nav.lookAt(new V(0, 26000, 9000), new V(0, 0, 0)); });
await p2.waitForTimeout(2500);
await p2.screenshot({ path: `${out}/draw-shared.png` });
log('errors', { count: errors.length, first: errors[0]?.slice(0, 200) });
await b.close();
