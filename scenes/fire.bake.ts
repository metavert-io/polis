// The fire's bake: buildings falling in, made with Daedala's fracture and rigid and baked into rigid vertex animation
// textures (each piece's pivot and rotation per frame) that the page plays where a building comes down near the camera,
// many at once in one draw, at no cost per frame:
//   - collapse_timber: a timber house (walls 0.25 m thick, 9 m to the eaves, a gable roof) cut into Voronoi pieces, its
//     burned-through frame letting go: the walls lean in and fall, the roof comes down on them;
//   - collapse_roof: a roof burned through caving into a masonry shell that stands (the page's own walls), its pieces
//     falling to the floor inside.
// The house is 10 m long and 7 m deep at scale 1 (the page scales it to the building). Writes web/public/data/fire/.
// npm run bake runs it (bake.mjs); `daedala test scenes/fire.bake.ts` checks the bakes alone.
import { graph } from 'daedala';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const L = 10, D = 7, H = 9, T = 0.25, RISE = 3.2;
function house(g: any, prefix: string, { walls = true, roof = true } = {}) {
  const parts: any[] = [];
  if (walls) {
    parts.push(g.box(`${prefix}_wn`, { size: [L, H, T], center: [0, H / 2, -D / 2 + T / 2], divisions: 1 }));
    parts.push(g.box(`${prefix}_ws`, { size: [L, H, T], center: [0, H / 2, D / 2 - T / 2], divisions: 1 }));
    parts.push(g.box(`${prefix}_we`, { size: [T, H, D - 2 * T], center: [L / 2 - T / 2, H / 2, 0], divisions: 1 }));
    parts.push(g.box(`${prefix}_ww`, { size: [T, H, D - 2 * T], center: [-L / 2 + T / 2, H / 2, 0], divisions: 1 }));
  }
  if (roof) {
    // two slabs from the eaves to the ridge
    const slope = Math.hypot(D / 2, RISE), ang = Math.atan2(RISE, D / 2) * 180 / Math.PI;
    // (over a shell that stands, the roof is cut inside its walls: burned through, it falls straight in)
    const inner = walls ? 0 : 1;
    for (const s of [1, -1]) {
      const slab = g.box(`${prefix}_r${s}`, { size: [L + 0.6 - inner * 1.4, 0.22, slope + 0.3 - inner * 0.9], center: [0, 0, 0], divisions: 1 });
      parts.push(g.transform(`${prefix}_rt${s}`, slab, { rotate: [ang * s, 0, 0], translate: [0, H + RISE / 2 + 0.12, (D / 4) * s] }));
    }
  }
  return g.merge(`${prefix}_house`, parts);
}

const build = (name: string, variant: 'timber' | 'roof') => graph(name, g => {
  const shape = house(g, variant, { walls: variant === 'timber', roof: true });
  const pieces = g.fracture('pieces', shape, { count: variant === 'timber' ? 9 : 14, seed: variant === 'timber' ? 3 : 5 });
  // a nudge: the frame lets go inward (timber), the roof sags in the middle (roof)
  // (the frame has burned through: everything sags in and down, the higher the faster, so the walls fold in under the roof)
  const pushed = g.wrangle('pushed', pieces, { reads: ['P', 'centre'], writes: { v: 'f32x3' }, params: { inward: variant === 'timber' ? 3.2 : 0.6, down: variant === 'timber' ? 2.5 : 2.2 }, code: ({ n, centre, v, params }: any) => {
    for (let i = 0; i < n; i++) { const x = centre[i * 3], y = centre[i * 3 + 1], z = centre[i * 3 + 2], r = Math.hypot(x, z) || 1, k = Math.min(1, y / 9); v[i * 3] = -x / r * params.inward * k; v[i * 3 + 1] = -params.down * (0.3 + k); v[i * 3 + 2] = -z / r * params.inward * k; }
  } });
  const ground = g.box('ground', { size: [60, 0.5, 60], center: [0, -0.25, 0] });
  // (the page's own building stands round the roof's pieces: here only the floor they land on)
  const statics = ground;
  const fall = g.rigid('fall', [pushed, statics], { seconds: 7, fps: 60, substeps: 4, bakeFps: 20, gap: 0.003, size: 1.2, friction: variant === 'timber' ? 0.45 : 0.6, restitution: 0.04, density: variant === 'timber' ? 650 : 1800, angularDamping: 0.6 });
  const vat = g.vat('vat', fall, { kind: 'rigid', loop: 'clamp' });
  g.assert('fell_down', fall, { expect: [variant === 'timber' ? 'bbox.size.y < 5' : 'bbox.max.y < 8.6'], values: ['bbox.size.y', 'bbox.max.y', 'detail.rigid'] });
  g.assert('played_back', vat, { expect: ["detail.vat.kind == 'rigid'", 'detail.vat.error.max < 0.01'], values: ['detail.vat.pieces', 'detail.vat.error', 'detail.vat.bytes', 'detail.vat.frames'] });
  g.output(vat);
});

export const timber = build('collapse_timber', 'timber');
export const roof = build('collapse_roof', 'roof');
// (npm test checks both: the default export is the timber house; scenes/fire.ts cooks the roof's and checks it too)
export default timber;

// called by bake.mjs: cook both, write their VATs
export async function bakeFire(api: any) {
  const { cook, writeVat, recordOutput } = api.daedala;
  mkdirSync(api.out, { recursive: true });
  const info: any[] = [];
  for (const [G, file] of [[timber, 'collapse_timber'], [roof, 'collapse_roof']] as const) {
    const { values } = await cook(G, { cacheDir: api.cacheDir });
    const r = values.get('vat');
    writeVat(r, join(api.out, file));
    for (const ext of ['.json', '.bin']) recordOutput?.(join(api.out, file + ext), { graph: G, nodes: ['vat'] });
    info.push({ file, pieces: r.detail.vat.pieces, frames: r.detail.vat.frames, bytes: r.detail.vat.bytes, error: r.detail.vat.error });
  }
  return info;
}
