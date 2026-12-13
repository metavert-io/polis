// The city's bake: weathering tiles from Daedala's weather op. For each window pattern the city's shader
// draws (cottage, sash, office), a wall of four bays and five storeys is built with facade, its windows exactly where the
// shader puts them, then weathered (years of rain off the sills and the parapet). One bay of one storey from the middle of
// the wall is cut out as a tile: dirt, wet, moss and rust. The page repeats it over every bay of every building of that
// pattern. Writes data/city/weather.bin (RGBA8, tiles side by side) and weather.json.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// bay width (m), storey height (m), pane: x0 (share of the bay each side), y0 and y1 (share of the storey): as look.js
const PATTERNS = [
  { name: 'cottage', bw: 3.2, fh: 2.8, x0: 0.33, y0: 0.36, y1: 0.74 },
  { name: 'sash', bw: 2.7, fh: 3.2, x0: 0.29, y0: 0.3, y1: 0.84 },
  { name: 'office', bw: 3.0, fh: 3.6, x0: 0.03, y0: 0.34, y1: 0.86 },
];
const TILE = 48;

export default async function bake(api) {
  const { graph, cook } = api.daedala;
  const pixels = new Uint8Array(PATTERNS.length * TILE * TILE * 4), info = [], made = [];   // made: each pattern's graph, for output provenance
  for (const [k, p] of PATTERNS.entries()) {
    const L = p.bw * 4, D = 8, H = p.fh * 5;
    const G = graph(`weather_${p.name}`, g => {
      const fp = g.generate('fp', { params: { L, D }, code: ({ params }) => ({ P: [0, 0, 0, params.L, 0, 0, params.L, 0, params.D, 0, 0, params.D], polys: [[0, 3, 2, 1]] }) });
      const b = g.facade('wall', fp, { height: H, floor: p.fh, bay: [p.bw, p.bw], shopfronts: 'none', units: 0, ledge: { every: 0, depth: 0.12, height: 0.16 }, roof: { tanks: 0, plant: 0, hut: 0, mast: 0 }, parapet: [0.7, 0.22],
        window: { width: 1 - 2 * p.x0, height: p.y1 - p.y0, sill: p.y0 * p.fh, recess: 0.14, frame: 0.05 }, sill: [0.08, 0.06], seed: k });
      g.weather('aged', b, { res: 0.05, drops: 60, reach: 2.4, seed: k + 1 });
    });
    made.push(G);
    const { values } = await cook(G, { cacheDir: api.cacheDir });
    const out = values.get('aged'), F = out.fields.get('weather'), [AW, AH] = F.dims;
    const frames = out.detail.facade.frames, front = frames.reduce((b, f, i) => (f.L > frames[b].L ? i : b), 0);
    const wall = out.points.data('wall'), wuv2 = out.points.data('wuv2');
    let ax = Infinity, ay = Infinity;
    for (let i = 0; i < out.pointCount; i++) if (wall[i] === front && wuv2[i * 2] >= 0) { ax = Math.min(ax, wuv2[i * 2]); ay = Math.min(ay, wuv2[i * 2 + 1]); }
    ax = Math.round(ax * AW); ay = Math.round(ay * AH);
    const res = F.dx, layer = n => (F.layers.has(n) ? F.layer(n) : null), dirt = layer('dirt'), wet = layer('wet'), moss = layer('moss'), rust = layer('rust');
    // the second bay, third storey
    const at = (lyr, u, v) => { if (!lyr) return 0; const iu = Math.min(AW - 1, ax + Math.floor(u / res)), iv = Math.min(AH - 1, ay + Math.floor(v / res)); return lyr[iv * AW + iu]; };
    let mD = 1e-6, mW = 1e-6, mR = 1e-6;
    const tile = [];
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
      const u = p.bw * (1 + (i + 0.5) / TILE), v = p.fh * (2 + (j + 0.5) / TILE), d = at(dirt, u, v), w = at(wet, u, v), m = at(moss, u, v), r = at(rust, u, v);
      tile.push([d, w, m, r]); mD = Math.max(mD, d); mW = Math.max(mW, w); mR = Math.max(mR, r);
    }
    tile.forEach(([d, w, m, r], q) => { const o = ((Math.floor(q / TILE)) * TILE * PATTERNS.length + k * TILE + (q % TILE)) * 4; pixels[o] = Math.round(255 * Math.sqrt(d / mD)); pixels[o + 1] = Math.round(255 * Math.min(1, w / mW)); pixels[o + 2] = Math.round(255 * Math.min(1, m)); pixels[o + 3] = Math.round(255 * Math.min(1, r / mR)); });
    info.push({ name: p.name, atlas: [AW, AH], dirtMax: mD, wetMax: mW, particles: out.detail.weather.particles });
  }
  mkdirSync(api.out, { recursive: true });
  writeFileSync(join(api.out, 'weather.bin'), pixels);
  writeFileSync(join(api.out, 'weather.json'), JSON.stringify({ tile: TILE, tiles: PATTERNS.map(p => p.name), width: TILE * PATTERNS.length, height: TILE, info }, null, 1));
  for (const f of ['weather.bin', 'weather.json']) api.daedala.recordOutput?.(join(api.out, f), made.map(graph => ({ graph, node: 'aged' })));
  return info;
}
