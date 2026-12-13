// The harbour as ships use it, drawn as a map (a PNG): water by its cost, land, the routes in, the berths by kind, the
// structures, offings, grounds and anchorage. node --import ./tools/register.mjs tools/harbourmap.mjs <out.png> [scale m/px]
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { readPack } from '../web/src/world/packio.js';
import { createWorld } from '../web/src/world/access.js';
import { planCity } from '../web/src/city/plan.js';
import { planHarbour } from '../web/src/city/ships/harbour.js';

const [out = 'harbour.png', scale = '6'] = process.argv.slice(2);
const j = JSON.parse(readFileSync('web/public/data/world-default.json', 'utf8')), b = readFileSync('web/public/data/world-default.bin');
const pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const world = createWorld(); world.setPack(pack);
let t0 = performance.now();
const plan = await planCity(pack, { seed: 11 });
console.log('plan', ((performance.now() - t0) / 1000).toFixed(1), 's'); t0 = performance.now();
const H = planHarbour(pack, world, plan);
console.log('harbour', ((performance.now() - t0) / 1000).toFixed(2), 's');
const kinds = {}; for (const x of H.berths) kinds[x.kind] = (kinds[x.kind] ?? 0) + 1;
console.log(JSON.stringify({ roads: H.roads.map(Math.round), offings: H.offings.map(p => p.map(Math.round)), grounds: H.grounds.length, anchorage: H.anchorage.length, berths: kinds, structures: H.structures.map(s => s.kind), ferry: !!H.ferry, container: !!H.container }));
// the map
const m = +scale, G = H.grid, W = Math.round(G.nx * G.dx / m), Hh = Math.round(G.nz * G.dx / m), img = new Uint8Array(W * Hh * 3);
const px = (x, z) => [Math.round((x - G.origin[0]) / m), Math.round((z - G.origin[1]) / m)];
for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
  const wx = G.origin[0] + (x + 0.5) * m, wz = G.origin[1] + (y + 0.5) * m, i = Math.floor((wx - G.origin[0]) / G.dx), k = Math.floor((wz - G.origin[1]) / G.dx), c = G.cost[k * G.nx + i];
  const o = (y * W + x) * 3;
  if (c < Infinity) { const s = Math.min(1, (c - 1) / 6); img.set([30 + 120 * s, 70 + 40 * s, 140 - 60 * s], o); } else { const w = world.waterAt(wx, wz); img.set(w.kind ? [90, 90, 130] : [70 + Math.min(120, world.heightAt(wx, wz)), 110, 60], o); }
}
const dot = (x, z, c, r = 1) => { const [u, v] = px(x, z); for (let a = -r; a <= r; a++) for (let b2 = -r; b2 <= r; b2++) { const X = u + a, Y = v + b2; if (X >= 0 && Y >= 0 && X < W && Y < Hh) img.set(c, (Y * W + X) * 3); } };
const line = (pts, c, r = 0) => { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], bb = pts[i], L = Math.hypot(bb[0] - a[0], bb[1] - a[1]); for (let t = 0; t <= L; t += m * 0.5) dot(a[0] + (bb[0] - a[0]) * t / L, a[1] + (bb[1] - a[1]) * t / L, c, r); } };
for (const r of H.offRoutes) line(r, [255, 255, 255]);
for (const g of H.grounds) { line(g.route, [120, 200, 255]); dot(...g.at, [120, 200, 255], 3); }
for (const a of H.anchorage) dot(...a.at, [255, 255, 0], 3);
const COL = { beach: [255, 220, 120], mooring: [255, 160, 60], wharf: [200, 120, 40], quay: [255, 80, 80], pier: [255, 0, 200], container: [0, 255, 0], cruise: [255, 255, 255], ferry: [0, 255, 255], marina: [200, 200, 255], fishing: [255, 140, 0], tug: [255, 0, 0] };
for (const x of H.berths) { if (x.route && x.kind !== 'marina') line([x.approach, x.route[0]], [160, 160, 160]); line([x.a, x.b], COL[x.kind] ?? [255, 255, 255], 1); }
if (H.ferry) line(H.ferry.path, [0, 255, 255]);
for (const s of H.structures) { if (s.from) line([s.from, s.to], [255, 255, 255], 2); if (s.at) dot(...s.at, [255, 255, 255], 5); if (s.fingers) for (const f of s.fingers) line(f, [255, 255, 255]); }
for (const o of H.obstacles) line([...o.poly, o.poly[0]], [255, 120, 120]);
dot(...H.roads, [255, 0, 0], 5); for (const o of H.offings) dot(...o, [255, 255, 255], 6);
// PNG
const raw = Buffer.alloc((W * 3 + 1) * Hh); for (let y = 0; y < Hh; y++) { raw[y * (W * 3 + 1)] = 0; Buffer.from(img.buffer, y * W * 3, W * 3).copy(raw, y * (W * 3 + 1) + 1); }
const crc = buf => { let c = ~0; for (const v of buf) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(Hh, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote', out, W, 'x', Hh);
if (H.ferry) { const hb = H.berths.find(x => x.id === H.ferry.home), fb = H.berths.find(x => x.id === H.ferry.far); console.log('ferry home', hb.kind, hb.mid.map(Math.round), 'far', fb.mid.map(Math.round), 'path', H.ferry.path.length); }
console.log('jetty', JSON.stringify(H.structures.find(s => s.kind === 'jetty')?.from?.map(Math.round)), 'marina', JSON.stringify(H.structures.find(s => s.kind === 'marina')?.base?.map(p => p.map(Math.round))), 'lighthouse', JSON.stringify(H.structures.find(s => s.kind === 'lighthouse')?.at?.map(Math.round)));
