// The world's trees, grown with Daedala and baked for the page (bakeTrees, called by bake.mjs):
// - conifers from the conifer op's presets (a leader, whorls of limbs, flattened sprays): spruce (subalpine), fir (douglas),
//   pine (ponderosa); sized by the pipe model (treeskeleton), bark swept round the limbs, needles as cards (the needles op);
// - broadleaves by space colonisation (colonize): a short trunk forking into limbs that fill an ellipsoid crown, sized by
//   treeskeleton, bark swept, leaf clusters as cards on the thin twigs, each card's normal bent to the crown's.
// Each variant is written as two packs: wood (a mesh) and cards (points: P, axis, N, size, Nc). The page builds quads.
import { graph } from 'daedala';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CONIFERS = [
  { name: 'spruce_0', species: 'subalpine', height: 21, seed: 3 }, { name: 'spruce_1', species: 'subalpine', height: 17, seed: 9 },
  { name: 'fir_0', species: 'douglas', height: 25, seed: 5 }, { name: 'pine_0', species: 'ponderosa', height: 18, seed: 7 },
];
const BROAD = [
  { name: 'broad_0', height: 16, crown: [6.5, 5.5, 6.5], seed: 11 }, { name: 'broad_1', height: 13, crown: [5, 4.5, 5.5], seed: 23 },
  { name: 'broad_2', height: 18, crown: [4.2, 6.5, 4.2], seed: 31 },
];

function conifer(g: any, v: any) {
  const grown = g.conifer(`${v.name}_grown`, [], { species: v.species, height: v.height, seed: v.seed });
  const shape = { baseRadius: v.height / 85, tipRadius: 0.004, segmentGain: 0.03, rootFlare: 0.3, flareHeight: 0.5, smoothIterations: 2, minBranchRadius: 0.006, segmentPerRadius: 5, minSegment: 0.2, maxSegment: 0.8, collar: 1.25, maxExponent: 2.6 };
  const curves = g.treeskeleton(`${v.name}_curves`, grown, { ...shape, output: 'curves' });
  const nodes = g.treeskeleton(`${v.name}_nodes`, grown, { ...shape, output: 'graph' });
  const big = g.blast(`${v.name}_big`, curves, { select: 'radius < 0.022', class: 'prim' });
  const wood = g.sweep(`${v.name}_wood`, big, { divisions: 3, sides: [0.04, 4, 0.1, 6, 0.3, 9], caps: false, seam: true });
  const style = v.species === 'ponderosa' ? 'tuft' : 'spray';
  const cards = g.needles(`${v.name}_cards`, nodes, { style, size: style === 'spray' ? [0.7, 1.1] : [0.5, 0.8], every: style === 'spray' ? 0.38 : 0.5, shoot: 0.014, layers: 1, tuftCards: 3, seed: v.seed });
  return { wood, cards, nodes };
}

function broadleaf(g: any, v: any) {
  const [rx, ry, rz] = v.crown, cy = v.height - ry;
  // the trunk to where it forks, then the crown's attraction points (an ellipsoid, denser toward its skin)
  const trunk = g.generate(`${v.name}_trunk`, { params: { h: cy - ry * 0.55, n: 8 }, code: ({ params: p }) => { const P = [], parent = []; for (let k = 0; k < p.n; k++) { P.push(0, (k / (p.n - 1)) * p.h, 0); parent.push(k - 1); } return { P, attribs: { parent: { type: 'i32', data: parent } } }; } });
  const cloud = g.generate(`${v.name}_cloud`, { seed: v.seed, params: { rx, ry, rz, cy, n: 1400 }, code: ({ params: p, rand: hashed }) => { let q = 0; const rand = () => hashed(q++); const P = []; let m = 0; while (m < p.n) { const x = rand() * 2 - 1, y = rand() * 2 - 1, z = rand() * 2 - 1, r = x * x + y * y + z * z; if (r > 1 || r < 0.25 * rand()) continue; P.push(x * p.rx, p.cy + y * p.ry, z * p.rz); m++; } return { P }; } });
  const grown = g.colonize(`${v.name}_grown`, [trunk, cloud], { step: 0.42, influence: 3.2, reach: 0.65, iterations: 90, wander: 0.25, inertia: 0.55, tropism: 0.08, maxKids: 2, forkGap: 2, forkAngle: 30, seed: v.seed });
  const shape = { baseRadius: v.height / 60, tipRadius: 0.006, segmentGain: 0.03, rootFlare: 0.35, flareHeight: 0.6, smoothIterations: 2, minBranchRadius: 0.008, segmentPerRadius: 5, minSegment: 0.25, maxSegment: 0.9, collar: 1.2, maxExponent: 2.5 };
  const curves = g.treeskeleton(`${v.name}_curves`, grown, { ...shape, output: 'curves' });
  const nodes = g.treeskeleton(`${v.name}_nodes`, grown, { ...shape, output: 'graph' });
  const big = g.blast(`${v.name}_big`, curves, { select: 'radius < 0.035', class: 'prim' });
  const wood = g.sweep(`${v.name}_wood`, big, { divisions: 3, sides: [0.06, 5, 0.15, 7, 0.4, 10], caps: false, seam: true });
  // leaf clusters on the thin twigs: a card at each node thinner than 4 cm, pointing along its twig, facing out of the crown
  const cards = g.generate(`${v.name}_cards`, [nodes], { seed: v.seed, params: { cy, rx, ry, rz },
    code: ({ input, params: p, rand: hashed }) => {
      let q = 0; const rand = () => hashed(q++);   // (rand(i, k) is per element: a counter makes a stream)
      const src = input(1), Pn = src.P, R = src.attr('pscale'), par = src.attr('parent');
      const P = [], axis = [], N = [], Nc = [], size = [], depth = [];
      for (let i = 0; i < src.n; i++) {
        if (R[i] > 0.04 || par[i] < 0) continue;
        for (let c = 0; c < 2; c++) {
          const j = par[i], x = Pn[i * 3], y = Pn[i * 3 + 1], z = Pn[i * 3 + 2];
          let ax = x - Pn[j * 3] + (rand() - 0.5) * 0.8, ay = y - Pn[j * 3 + 1] + (rand() - 0.2) * 0.8, az = z - Pn[j * 3 + 2] + (rand() - 0.5) * 0.8; const al = Math.hypot(ax, ay, az) || 1;
          let ox = x / p.rx, oy = (y - p.cy) / p.ry, oz = z / p.rz; const ol = Math.hypot(ox, oy, oz) || 1; ox /= ol; oy /= ol; oz /= ol;
          P.push(x, y, z); axis.push(ax / al, ay / al, az / al);
          N.push(ox * 0.6 + (rand() - 0.5) * 0.8, oy * 0.6 + 0.4, oz * 0.6 + (rand() - 0.5) * 0.8); Nc.push(ox, oy * 0.8 + 0.2, oz);
          size.push(0.8 + rand() * 0.6); depth.push(Math.max(0, 1 - Math.hypot(x / p.rx, (y - p.cy) / p.ry, z / p.rz)));
        }
      }
      return { P, attribs: { axis: { type: 'f32x3', data: axis }, N: { type: 'f32x3', data: N }, Nc: { type: 'f32x3', data: Nc }, size: { type: 'f32', data: size }, depth: { type: 'f32', data: depth } } };
    } });
  return { wood, cards, nodes };
}

export function buildTrees(g: any) {
  return g.once('polis-trees', () => {
    const all: Record<string, any> = {};
    for (const v of CONIFERS) all[v.name] = conifer(g, v);
    for (const v of BROAD) all[v.name] = broadleaf(g, v);
    return all;
  });
}

export default graph('polis-trees', g => {
  const t = buildTrees(g);
  for (const v of [...CONIFERS, ...BROAD]) g.assert(`${v.name}_tall`, t[v.name].nodes, { expect: [`bbox.size.y > ${v.height * 0.85}`, `bbox.size.y < ${v.height * 1.15}`], values: ['bbox.size.y'] });
});

// bake: wood meshes and card points into one binary per variant, and a manifest
export async function bakeTrees({ out, cacheDir, daedala }: any) {
  const { cook, triangulate } = daedala;
  const G = graph('polis-trees-bake', g => { const t = buildTrees(g); g.output(...Object.values(t).flatMap((v: any) => [v.wood, v.cards, v.nodes])); });
  const { values } = await cook(G, { cacheDir });
  mkdirSync(out, { recursive: true });
  const manifest: any = { variants: {} };
  for (const v of [...CONIFERS, ...BROAD]) {
    const wood = values.get(`${v.name}_wood`), cards = values.get(`${v.name}_cards`), nodes = values.get(`${v.name}_nodes`);
    const { tri } = triangulate(wood), index = Uint32Array.from(tri, (q: number) => wood.vertPoint[q]);
    const arrays: Record<string, any> = { position: Float32Array.from(wood.P), normal: Float32Array.from(wood.points.data('N')), index,
      cP: Float32Array.from(cards.P), cAxis: Float32Array.from(cards.points.data('axis')), cN: Float32Array.from(cards.points.data('N')), cSize: Float32Array.from(cards.points.data('size')),
      cNc: Float32Array.from(cards.points.has('Nc') ? cards.points.data('Nc') : cards.points.data('N')), cDepth: Float32Array.from(cards.points.has('depth') ? cards.points.data('depth') : new Float32Array(cards.pointCount)) };
    let off = 0; const parts: Buffer[] = [], idx: any = {};
    for (const [k, a] of Object.entries(arrays)) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); idx[k] = { offset: off, length: a.length, type: a.constructor.name }; parts.push(b); off += b.byteLength; }
    writeFileSync(join(out, `${v.name}.bin`), Buffer.concat(parts));
    daedala.recordOutput?.(join(out, `${v.name}.bin`), { graph: G, nodes: [`${v.name}_wood`, `${v.name}_cards`, `${v.name}_nodes`] });   // output provenance (`daedala outputs`)
    let y0 = Infinity, y1 = -Infinity; for (let i = 1; i < nodes.P.length; i += 3) { y0 = Math.min(y0, nodes.P[i]); y1 = Math.max(y1, nodes.P[i]); }
    manifest.variants[v.name] = { file: `${v.name}.bin`, arrays: idx, height: y1 - y0, kind: v.name.startsWith('broad') ? 'broad' : 'conifer', cards: cards.pointCount, woodTris: index.length / 3 };
    console.log(`  ${v.name}: ${(y1 - y0).toFixed(1)} m, ${index.length / 3} wood triangles, ${cards.pointCount} cards`);
  }
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  daedala.recordOutput?.(join(out, 'manifest.json'), G);
}
