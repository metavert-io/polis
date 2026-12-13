// The ships, made with Daedala's hard-surface ops and baked for the page (bakeShips, called by bake.mjs), and checked
// (npm test):
//   - each hull from its lines (kit.hull: the block coefficient solved, the design waterline at y = 0), a sunken deck inside
//     bulwarks cut from it (boolean difference with kit.hullDeck's prism), hawse pipes and portholes drilled (boolean);
//   - forecastles and aftercastles as the deck's own outline raised and cut to length (boolean intersection), rounded (bevel);
//   - deckhouses as bevelled boxes with their windows cut in (boolean difference: the cutters' faces are the glass);
//   - funnels, masts, yards, booms, boats, hatches, containers, paddle boxes from the kit (lathe, tube, rbox, hull);
//   - far levels: the body as one solid (boolean union) remeshed through a volume (remesh voxel) to a few hundred or a
//     thousand triangles, the spars and funnels as low-poly rods; each far triangle takes the part of the nearest near one.
// Each type is written as one binary (web/public/data/ships/<type>.bin: three levels of positions, normals, parts, indices)
// and a manifest. The checks: every hull closed after its cuts, its block coefficient the one asked for, and its volume below
// the waterline (cut out by a boolean intersection) the lines' displacement: each floats at its design waterline.
import { graph } from 'daedala';
import { makeKit } from 'daedala/kit';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TYPES, PART } from '../web/src/city/ships/types.js';

const kit = makeKit(1);
const NAMES = Object.keys(TYPES);
// a plain box (six quads, its points shared), centred on the origin
const plainBox = (sx: number, sy: number, sz: number, mat: string) => { const m = kit.mesh(), v = [-1, 1].flatMap(a => [-1, 1].flatMap(b => [-1, 1].map(c => m.vert([a * sx / 2, b * sy / 2, c * sz / 2])))); for (const f of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) m.face(f.map(i => v[i]), mat); return m.outward(); };
const asGeo = (m: any) => { const b = m.build({ uvs: false, normals: false }); return { P: Array.from(b.P), polys: b.polys, primAttribs: { mat: b.primAttribs.mat } }; };
const gen = (g: any, name: string, m: any, info: any = null) => g.generate(name, { params: { m: asGeo(m), info }, code: ({ params, detail }: any) => { if (params.info) Object.assign(detail, params.info); return params.m; } });

// what stands on each ship: built from the type's parts list. Returns kit meshes (solids, spars) and graph nodes (houses,
// castles) for the near level, and what the far levels need
// the sunken deck's depth below the rail: never below the waterline plus a hand's breadth (an open boat's floor would sit
// in the sea the page draws, and the sea would show inside it)
const wellFrom = (t: any) => t.well ? Math.max(t.well.from, -((t.hull.depth - t.hull.draft) - 0.18)) : 0;
function shipParts(g: any, name: string, t: any) {
  const lines = kit.hullLines(t.hull), L = lines.L, B = lines.B, Dk = lines.D - lines.T;
  const sunk = wellFrom(t), deckY = (x: number) => lines.deckAt(x) + sunk, rail = (x: number) => lines.deckAt(x);
  const solids = kit.mesh(), spars = kit.mesh(), sparsFar: any[] = [], houses: any[] = [], castles: any[] = [], body: any[] = [];
  let top = Dk;
  const parseY = (v: any, x: number) => typeof v === 'number' ? v : v === 'house' ? top : typeof v === 'string' && v.startsWith('deck') ? deckY(x) + (+(v.slice(4) || 0)) : deckY(x);
  const rod = (a: number[], b: number[], r0: number, r1: number, mat: string, sides = 8) => kit.tube([a, b], [r0, r1], { sides, mat, caps: true });
  const addSpar = (a: number[], b: number[], r0: number, r1: number, mat = 'spar') => { spars.add(rod(a, b, r0, r1, mat, 8)); sparsFar.push([a, b, Math.max(r0, r1)]); };
  t.parts.forEach((p: any[], k: number) => {
    const [kind] = p;
    if (kind === 'box') { const [, x, y, z, l, h, w, mat] = p; const yy = parseY(y, x); solids.add(kit.rbox(l, h, w, { r: Math.min(0.02, h / 4), mat }).move(x, yy + h / 2, z)); }
    else if (kind === 'mast') { const [, x, h, r, y0, rake = 0] = p; const yb = y0 === undefined ? deckY(x) - 0.5 : parseY(y0, x); addSpar([x, yb, 0], [x - rake * h, yb + h, 0], r, r * 0.55); }
    else if (kind === 'yard') { const [, x, y, len, r, tilt = 0] = p; spars.add(kit.tube([[x, y - tilt, -len / 2], [x, y, 0], [x, y + tilt, len / 2]], [r * 0.45, r, r * 0.45], { sides: 8, mat: 'spar' })); sparsFar.push([[x, y, -len / 2], [x, y, len / 2], r]); }
    else if (kind === 'lateen') { const [, x, y, len, r] = p; addSpar([x + len * 0.42, y - len * 0.32, 0], [x - len * 0.55, y + len * 0.4, 0], r, r * 0.5); }
    else if (kind === 'boom') { const [, x, y, len, r] = p; addSpar([x, y, 0], [x - len, y + 0.3, 0], r, r * 0.8); }
    else if (kind === 'bowsprit') { const [, len, a, r] = p; const x0 = L / 2 - Math.min(3, len * 0.25), y0 = rail(L / 2) + 0.2; addSpar([x0, y0, 0], [x0 + len * Math.cos(a), y0 + len * Math.sin(a), 0], r, r * 0.5); }
    else if (kind === 'derrick') { const [, x, dx] = p; addSpar([x, deckY(x) + 1.2, 0], [x + dx * 2.2, deckY(x) + 9, 0], 0.16, 0.1); }
    else if (kind === 'gantry') { const [, x, h, w] = p; for (const s of [-1, 1]) addSpar([x, deckY(x), s * w / 2], [x + 1.5, deckY(x) + h, s * w / 2], 0.22, 0.18); addSpar([x + 1.5, deckY(x) + h, -w / 2], [x + 1.5, deckY(x) + h, w / 2], 0.22, 0.22); }
    else if (kind === 'castle') {
      const [, x0, x1, h, inset] = p;
      const prism = kit.hullDeck(lines, { inset, from: sunk - 0.05, to: h, mat: t.wood ? 'wood' : 'hull' });
      const cut = kit.rbox(Math.abs(x1 - x0), 200, 200, { mat: 'wood' }).move((x0 + x1) / 2, 0, 0);
      const a = gen(g, `${name}_c${k}a`, prism), b = gen(g, `${name}_c${k}b`, cut);
      const inter = g.boolean(`${name}_c${k}`, [a, b], { operation: 'intersection' });
      const bev = g.bevel(`${name}_c${k}bev`, inter, { width: 0.08, segments: 1, angle: 40 });
      castles.push(bev); body.push(inter);
    }
    else if (kind === 'house') {
      const [, x, z, l, w, h, mat, o = {}] = p;
      const base = o.y ? parseY(o.y, x) : deckY(x) - 0.05;
      const box = gen(g, `${name}_h${k}box`, kit.rbox(l, h, w, { r: 0.01, mat }).move(x, base + h / 2, z));
      const bev = g.bevel(`${name}_h${k}bev`, box, { width: Math.min(0.22, h * 0.07, w * 0.05), segments: 2, angle: 40 });
      let node = bev;
      if (o.windows) {
        const W = o.windows, cutters = kit.mesh(), depth = o.balconies ? 1.6 : 0.5;
        const rowY = base + h * 0.56;
        for (let xi = x - l / 2 + W.every * 0.8; xi < x + l / 2 - W.every * 0.6; xi += W.every) for (const s of [-1, 1]) cutters.add(kit.rbox(W.w, W.h, depth * 2, { r: 0.005, mat: o.balconies ? 'dark' : 'glass' }).move(xi, rowY, z + s * w / 2));
        if (o.wrap || h > 2.6) for (let zi = z - w / 2 + W.every * 0.8; zi < z + w / 2 - W.every * 0.6; zi += W.every) cutters.add(kit.rbox(0.8, W.h, W.w, { r: 0.005, mat: 'glass' }).move(x + l / 2, rowY, zi));
        if (cutters.F.length) node = g.boolean(`${name}_h${k}`, [bev, gen(g, `${name}_h${k}win`, cutters)], { operation: 'difference', weld: 1e-4 });
      }
      houses.push(node); body.push(box);
      top = base + h;
    }
    else if (kind === 'funnel') {
      const [, x, r, h, rake, o = {}] = p, base = o.y ? parseY(o.y, x) : deckY(x) - 0.1;
      for (const zs of o.pair ? [-o.pair, o.pair] : [0]) {
        const f = o.square ? kit.rbox(o.square[0], h, o.square[1], { r: 0.4, seg: [2, 3, 2], mat: 'funnel' }).move(x, base + h / 2, zs) : kit.lathe([[0, 0], [r, 0], [r, h], [r * 0.96, h], [0, h - 0.1]], 16, { mat: 'funnel' }).move(x, base, zs);
        f.warp((q: number[]) => [q[0] - rake * (q[1] - base), q[1], q[2]]);
        for (const fc of f.F) { const yc = fc.v.reduce((s: number, i: number) => s + f.P[i][1], 0) / fc.v.length; if (yc > base + h - Math.min(1.6, h * 0.2)) fc.mat = 'funnelTop'; }
        spars.add(f); sparsFar.push([[x, base, zs], [x - rake * h, base + h, zs], o.square ? Math.max(...o.square) / 2 : r, 'funnel']);
      }
    }
    else if (kind === 'boat') {
      const [, x, zAbs, colour] = p;
      for (const s of [-1, 1]) {
        const lb = kit.hull({ length: Math.min(8, L * 0.12), beam: Math.min(2.6, B * 0.2), depth: 1.0, draft: 0.4, cb: 0.5, stern: { kind: 'pointed' }, mat: 'boat', deckMat: colour === 'orange' ? 'boat' : 'canvas' });
        const y = deckY(x) + (colour === 'orange' ? 1.5 : 1.6);
        solids.add(lb.move(x, y, s * Math.min(zAbs, B / 2 - 1.3)));
        for (const dx of [-2.2, 2.2]) solids.add(kit.rbox(0.18, 2.2, 0.18, { mat: 'dark' }).move(x + dx, y - 0.4, s * (Math.min(zAbs, B / 2 - 1.3) - 0.9)));
      }
    }
    else if (kind === 'hatch') { const [, x, l, w] = p; solids.add(kit.rbox(l, 0.9, w, { r: 0.08, mat: 'hatch' }).move(x, deckY(x) + 0.45, 0)); }
    else if (kind === 'nets') { for (let j = 0; j < 3; j++) solids.add(kit.rbox(1.2 + j * 0.3, 0.5, 1.1, { r: 0.2, mat: 'dark' }).move(-L * 0.2 + j * 1.4, deckY(-L * 0.2) + 0.25, (j - 1) * 0.6)); }
    else if (kind === 'oars') { for (const s of [-1, 1]) solids.add(kit.rbox(4.2, 0.05, 0.12, { r: 0.01, mat: 'wood' }).move(-0.2, rail(0) + 0.05, s * 0.6)); }
    else if (kind === 'paddles') { const [, x, r, w] = p; for (const s of [-1, 1]) { const pb = kit.lathe([[0, -w / 2], [r, -w / 2], [r, w / 2], [0, w / 2]], 16, { mat: 'house', axis: 'z' }).move(x, deckY(x) - 0.4, s * (B / 2 + w / 2 - 0.1)); pb.P = pb.P.map((q: number[]) => [q[0], Math.max(q[1], deckY(x) - 1.2), q[2]]); solids.add(pb); } }
    else if (kind === 'containers') {
      const [, x0, x1, tiers, rows] = p, bayL = 12.8, rowW = Math.min(2.6, (B - 1.6) / rows);
      for (let xb = x0; xb + bayL <= x1; xb += bayL + 0.6) for (let rw = 0; rw < rows; rw++) {
        const zc = (rw - (rows - 1) / 2) * rowW, nt = Math.max(1, tiers - (Math.abs(rw - (rows - 1) / 2) > rows / 2 - 1 ? 1 : 0) - (((xb * 7 + rw * 3) | 0) % 3 === 0 ? 1 : 0));
        for (let tr = 0; tr < nt; tr++) solids.add(plainBox(bayL - 0.4, 2.55, rowW - 0.12, 'box').move(xb + bayL / 2, deckY(xb) + 1.2 + tr * 2.6, zc));
      }
    }
    else if (kind === 'vents') { const [, x] = p; for (const s of [-1, 1]) { solids.add(kit.lathe([[0, 0], [0.35, 0], [0.35, 2.2], [0.6, 2.6], [0, 2.7]], 10, { mat: 'funnel' }).move(x, deckY(x), s * 2.4)); } }
    else if (kind === 'towhook') { const [, x] = p; solids.add(kit.rbox(0.4, 1.4, 3.2, { r: 0.1, mat: 'dark' }).move(x, deckY(x) + 0.7, 0)); }
    else if (kind === 'awning') { const [, x, l, w] = p; solids.add(kit.rbox(l, 0.12, w, { r: 0.03, mat: 'canvas' }).move(x, top + 2.2, 0)); for (let xi = x - l / 2 + 1; xi < x + l / 2; xi += 4) for (const s of [-1, 1]) solids.add(kit.rbox(0.1, 2.2, 0.1, { mat: 'dark' }).move(xi, top + 1.1, s * (w / 2 - 0.2))); }
    else if (kind === 'keel') { const [, x, dep, len] = p; solids.add(kit.rbox(len, dep, 0.22, { r: 0.05, mat: 'dark' }).move(x, -lines.T - dep / 2 + 0.2, 0)); solids.add(kit.ellipsoid([x - 0.2, -lines.T - dep + 0.25, 0], [len * 0.55, 0.22, 0.25], { mat: 'dark' })); }
    else if (kind === 'cockpit') { const [, x] = p; solids.add(kit.rbox(2.4, 0.45, 2.2, { r: 0.1, mat: 'deck' }).move(x, rail(x) - 0.1, 0)); }
    else if (kind === 'cargo') { const [, x0, x1, w, h] = p; for (let xi = x0; xi < x1; xi += 1.6) for (const zs of [-w / 4, w / 4]) solids.add(kit.rbox(1.3, h, w / 2 - 0.2, { r: 0.1, mat: (xi * 3 | 0) % 2 ? 'wood' : 'canvas' }).move(xi + 0.8, deckY(xi) + h / 2, zs)); }
    else if (kind === 'sternwindows') { const [, x, h] = p; for (let j = -2; j <= 2; j++) solids.add(kit.rbox(0.25, 0.9, 1.0, { r: 0.02, mat: 'glass' }).move(x + 0.12, rail(x) + h - 2.4, j * 1.35)); }
  });
  // the near level's ropes: shrouds from each mast's top to the rails, stays fore and aft (thin, dark)
  const masts = t.parts.filter((p: any[]) => p[0] === 'mast' && p[2] > 8);
  masts.forEach((p: any[], j: number) => {
    const [, x, h] = p, topY = deckY(x) - 0.5 + h * 0.92;
    for (const s of [-1, 1]) for (const dx of [-1.2, 0.2]) solids.add(kit.tube([[x + dx, rail(x) + 0.2, s * (lines.halfBreadth(x, rail(x)) * 0.98)], [x, topY, s * 0.15]], 0.035, { sides: 3, mat: 'dark' }));
    const nx = masts[j + 1], fwd = j === 0 && t.parts.find((q: any[]) => q[0] === 'bowsprit');
    if (nx) solids.add(kit.tube([[x, topY, 0], [nx[1], deckY(nx[1]) + 1, 0]], 0.04, { sides: 3, mat: 'dark' }));
    if (fwd) { const [, len, a] = fwd, x0 = L / 2 - Math.min(3, len * 0.25), y0 = rail(L / 2) + 0.2; solids.add(kit.tube([[x, topY, 0], [x0 + len * Math.cos(a), y0 + len * Math.sin(a), 0]], 0.04, { sides: 3, mat: 'dark' })); }
  });
  return { lines, solids, spars, sparsFar, houses, castles, body };
}

// the hull, its deck sunk inside bulwarks, hawse pipes and portholes drilled; its info for the checks
function hullNodes(g: any, name: string, t: any) {
  const lines = kit.hullLines(t.hull), L = lines.L, D = lines.D - lines.T;
  const info = { cb: lines.cb, cbAsked: t.hull.cb, cbErr: Math.abs(lines.cb - t.hull.cb), displacement: lines.displacement, volume: lines.volume, draft: lines.T };
  const hull = gen(g, `${name}_hull`, kit.hull({ ...t.hull, mat: 'hull', deckMat: 'deck' }), info);
  const cutters: any[] = [];
  if (!t.small && L > 20) {
    const holes = kit.mesh(), xh = L / 2 - Math.max(1.2, L * 0.035), yh = lines.deckAt(xh) - Math.max(0.6, D * 0.18), r = Math.max(0.15, L * 0.0035);
    for (const s of [-1, 1]) holes.add(kit.lathe([[0, -1.5], [r, -1.5], [r, 1.5], [0, 1.5]], 10, { mat: 'dark', axis: 'z' }).move(xh, yh, s * lines.halfBreadth(xh, yh)));
    cutters.push(gen(g, `${name}_hawse`, holes));
  }
  if (t.portholes) {
    const ports = kit.mesh();
    for (let x = -L * 0.38; x < L * 0.38; x += 2.4) for (const s of [-1, 1]) for (const dy of [-2.2, -4.4]) ports.add(kit.lathe([[0, -0.5], [0.28, -0.5], [0.28, 0.5], [0, 0.5]], 8, { mat: 'glass', axis: 'z' }).move(x, D + dy, s * lines.halfBreadth(x, D + dy)));
    cutters.push(gen(g, `${name}_ports`, ports));
  }
  const drilled = cutters.length ? g.boolean(`${name}_drilled`, [hull, ...cutters], { operation: 'difference', weld: 1e-4 }) : hull;
  const cut = t.well ? g.boolean(`${name}_hullcut`, [drilled, gen(g, `${name}_well`, kit.hullDeck(lines, { inset: t.well.inset, from: wellFrom(t), to: 40, mat: 'deck' }))], { operation: 'difference', weld: 1e-4 }) : g.boolean(`${name}_hullcut`, [drilled], { operation: 'union' });
  // what floats: the hull's outer skin below its design waterline (an open boat's or a barge's hold is inside it), cut out
  const sea = gen(g, `${name}_sea`, kit.rbox(L * 3, 100, L * 3, { mat: 'sea' }).move(0, -50, 0));
  const under = g.boolean(`${name}_under`, [drilled, sea], { operation: 'intersection' });
  return { lines, hull, drilled, cut, under, info };
}

export function buildChecks(g: any) {
  return g.once('polis-ship-hulls', () => Object.fromEntries(NAMES.map(n => [n, hullNodes(g, n, TYPES[n])])));
}

export default graph('polis-ships', g => {
  const H = buildChecks(g);
  for (const n of NAMES) {
    const h = H[n];
    g.assert(`${n}_cb`, h.hull, { expect: 'detail.cbErr < 0.012', values: ['detail.cb', 'detail.cbAsked'] });
    g.assert(`${n}_closed`, h.cut, { expect: ['mesh.openEdges == 0', 'detail.boolean.volume > 0'], values: ['detail.boolean.volume'] });
    // floats at its waterline: the volume below y = 0 of the finished hull is the lines' displacement volume (within the
    // faceting), so a ship of that displacement sits with its design waterline on the surface
    g.assert(`${n}_waterline`, h.under, { expect: [`abs(detail.boolean.volume / ${h.info.volume.toFixed(4)} - 1) < 0.04`, `bbox.min.y > ${(-h.info.draft - 0.01).toFixed(3)}`], values: ['detail.boolean.volume', 'bbox.min.y'] });
  }
});

// ---------------------------------------------------------------- the bake
const PARTOF: Record<string, number> = { ...PART, sea: PART.hull, default: PART.house, cut: PART.deck, orange: PART.boat };
function arraysOf(geo: any, { smoothDeg = 38, flatParts = null as any } = {}) {
  const { tri, prim } = (globalThis as any).__triangulate(geo), P = geo.P, vp = geo.vertPoint;
  const mats = geo.prims.has('mat') ? geo.prims.data('mat') : null;
  const partOfPrim = (p: number) => PARTOF[mats?.[p] ?? 'default'] ?? PART.house;
  const nT = tri.length / 3, FN = new Float32Array(nT * 3), parts = new Uint8Array(nT);
  for (let t = 0; t < nT; t++) {
    const a = vp[tri[t * 3]] * 3, b = vp[tri[t * 3 + 1]] * 3, c = vp[tri[t * 3 + 2]] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; FN.set([nx / l, ny / l, nz / l], t * 3);
    let pt = flatParts ? flatParts[t] : partOfPrim(prim[t]);
    // (the cut's own faces: the sunken deck is deck, the bulwarks' insides rail)
    if (pt === PART.deck && Math.abs(ny / l) < 0.5) pt = PART.rail;
    parts[t] = pt;
  }
  // smooth normals across faces of one part that meet at less than smoothDeg
  const key = (i: number) => `${Math.round(P[i * 3] * 1e3)},${Math.round(P[i * 3 + 1] * 1e3)},${Math.round(P[i * 3 + 2] * 1e3)}`;
  const byPos = new Map<string, number[]>();
  for (let t = 0; t < nT; t++) for (let c = 0; c < 3; c++) { const k = key(vp[tri[t * 3 + c]]); (byPos.get(k) ?? byPos.set(k, []).get(k)!).push(t); }
  const cosT = Math.cos(smoothDeg * Math.PI / 180), pos: number[] = [], nor: number[] = [], prt: number[] = [], idx: number[] = [], seen = new Map<string, number>();
  for (let t = 0; t < nT; t++) for (let c = 0; c < 3; c++) {
    const pi = vp[tri[t * 3 + c]], k = key(pi);
    let nx = 0, ny = 0, nz = 0;
    for (const u of byPos.get(k)!) { if (parts[u] !== parts[t]) continue; const d = FN[u * 3] * FN[t * 3] + FN[u * 3 + 1] * FN[t * 3 + 1] + FN[u * 3 + 2] * FN[t * 3 + 2]; if (d >= cosT) { nx += FN[u * 3]; ny += FN[u * 3 + 1]; nz += FN[u * 3 + 2]; } }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const vk = `${k}|${Math.round(nx * 100)},${Math.round(ny * 100)},${Math.round(nz * 100)}|${parts[t]}`;
    let j = seen.get(vk);
    if (j === undefined) { j = pos.length / 3; seen.set(vk, j); pos.push(P[pi * 3], P[pi * 3 + 1], P[pi * 3 + 2]); nor.push(nx, ny, nz); prt.push(parts[t]); }
    idx.push(j);
  }
  return { pos, nor, prt, idx, tris: nT };
}
const concat = (list: any[]) => { const out = { pos: [] as number[], nor: [] as number[], prt: [] as number[], idx: [] as number[], tris: 0 }; for (const a of list) { const b = out.pos.length / 3; out.pos.push(...a.pos); out.nor.push(...a.nor); out.prt.push(...a.prt); for (const i of a.idx) out.idx.push(i + b); out.tris += a.tris; } return out; };
// a kit mesh straight to arrays (no graph): triangles, its parts by material, smoothed normals
function kitArrays(m: any, daedala: any) { if (!m.F.length) return { pos: [], nor: [], prt: [], idx: [], tris: 0 }; const b = m.build({ uvs: false, normals: false }); const G = daedala.Geometry.fromPositions(Float32Array.from(b.P)).setPolys(b.polys); G.prims.set('mat', 'str', 1, b.primAttribs.mat.data); return arraysOf(G); }
// the far levels' parts: each triangle takes the part of the nearest near-level triangle (a grid of their centroids)
function transferParts(far: any, near: any, cell: number) {
  const grid = new Map<string, number[]>(), cen = (A: any, t: number) => { const i = A.idx; let x = 0, y = 0, z = 0; for (let c = 0; c < 3; c++) { x += A.pos[i[t * 3 + c] * 3]; y += A.pos[i[t * 3 + c] * 3 + 1]; z += A.pos[i[t * 3 + c] * 3 + 2]; } return [x / 3, y / 3, z / 3]; };
  const nT = near.idx.length / 3;
  for (let t = 0; t < nT; t++) { const c = cen(near, t), k = c.map(v => Math.floor(v / cell)).join(); (grid.get(k) ?? grid.set(k, []).get(k)!).push(t); }
  const out: number[] = [];
  for (let t = 0; t < far.idx.length / 3; t++) {
    const c = cen(far, t), ci = c.map(v => Math.floor(v / cell)); let best = PART.hull, bd = Infinity;
    for (let r = 0; r <= 2 && bd === Infinity; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let d = -r; d <= r; d++) {
      for (const u of grid.get(`${ci[0] + a},${ci[1] + b},${ci[2] + d}`) ?? []) { const q = cen(near, u), dd = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2; if (dd < bd) { bd = dd; best = near.prt[near.idx[u * 3]]; } }
    }
    out.push(best);
  }
  return out;
}

// ---------------------------------------------------------------- sails: cloth in the wind, baked as vertex animation
// Each shape a sheet in its own frame (web/src/city/ships/sails.js: SHAPES), a unit across and down from its head, pinned
// along its head (or its luff), its clew held by a sheet a little to leeward; Daedala's cloth fills it in a gusting wind
// blowing through it (+z), and the vat op bakes the motion after it has filled (pingpong: the gusts come and go).
const SAIL_SHAPES: Record<string, { quad: number[][], pin: 'head' | 'luff' | 'both' }> = {
  square: { quad: [[-0.5, 0], [0.5, 0], [0.47, -1], [-0.47, -1]], pin: 'head' },
  lug: { quad: [[-0.35, 0.02], [0.65, 0.16], [0.62, -1], [-0.38, -1]], pin: 'head' },
  gaff: { quad: [[0, 0], [1, 0.34], [0.96, -1], [0, -1]], pin: 'both' },
  bermuda: { quad: [[0, 0], [0, 0], [0.98, -1], [0, -1]], pin: 'luff' },
  jib: { quad: [[0.85, 0], [0.85, 0], [0.95, -0.92], [0, -1]], pin: 'luff' },
  lateen: { quad: [[-0.45, -0.55], [0.55, 0.25], [0.55, 0.25], [0.08, -1]], pin: 'head' },
};
export function sailNodes(g: any) {
  const NU = 10, NV = 10, out: Record<string, any> = {};
  for (const [name, sh] of Object.entries(SAIL_SHAPES)) {
    const [a, b, c, d] = sh.quad, P: number[] = [], UV: number[] = [], pin: number[] = [], polys: number[][] = [];
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU, v = j / NV, top = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], bot = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u];
      P.push(top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v, 0); UV.push(u, v);
      // the head pinned to its yard or gaff; a luff pinned along its mast or stay (and the foot's first point, the tack)
      pin.push(sh.pin === 'head' ? (j === 0 ? 1 : 0) : sh.pin === 'both' ? (i === 0 || j === 0 ? 1 : 0) : (i === 0 ? 1 : 0));
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const k = j * (NU + 1) + i; polys.push([k, k + NU + 1, k + NU + 2, k + 1]); }
    const sheet = g.generate(`sail_${name}_sheet`, { params: { P, UV, pin, polys }, code: ({ params }: any) => ({ P: params.P, polys: params.polys, attribs: { uv: { type: 'f32x2', data: params.UV }, pin: { type: 'f32', data: params.pin } } }) });
    // the clew (the free corner farthest from the pinned edge) held by its sheet, a little to leeward
    const clew = sh.pin === 'head' ? [c, d] : [c];
    const ties = clew.map(q => ({ at: [q[0], q[1], 0], anchor: [q[0] * 0.92, q[1] * 0.97, 0.16], length: 0.02, strength: 0 }));
    const cloth = g.cloth(`sail_${name}_cloth`, sheet, { seconds: 7, fps: 60, substeps: 30, density: 0.3, drag: 0.6, wind: [0, 0, 3.2], gust: 0.35, bend: 0.02, damping: 1.2, ties, bakeFps: 15 });
    out[name] = g.vat(`sail_${name}_vat`, cloth, { kind: 'soft', format: 'u16', loop: 'pingpong', range: [30, 104] });
  }
  return out;
}

export async function bakeShips({ out, cacheDir, daedala }: any) {
  // the sails first (cloth, then its animation baked): data/ships/sails/<shape>.json
  {
    const G = graph('polis-sails-bake', g => { const S = sailNodes(g); g.output(...Object.values(S)); });
    const { values } = await daedala.cook(G, { cacheDir });
    for (const name of Object.keys(SAIL_SHAPES)) {
      const r = values.get(`sail_${name}_vat`); daedala.writeVat(r, join(out, 'sails', name));
      console.log(`  sail ${name}: ${r.detail.vat.frames} frames, ${(r.detail.vat.bytes / 1024).toFixed(0)} KB, playback off by at most ${(r.detail.vat.error.max * 1000).toFixed(2)} mm`);
    }
  }
  const { cook, triangulate } = daedala;
  (globalThis as any).__triangulate = triangulate;
  const only = process.env.SHIPS ? process.env.SHIPS.split(',') : NAMES;
  const nodes: Record<string, any> = {};
  const G = graph('polis-ships-bake', g => {
    const outs: any[] = [];
    for (const n of only) {
      const t = TYPES[n], h = hullNodes(g, n, t), s = shipParts(g, n, t);
      // the far levels: the body as one solid through a volume (a size that gives about the triangles wanted)
      const lines = h.lines, area = 2 * (lines.L * (lines.D + 3) + lines.L * lines.B + lines.B * lines.D);
      const union = g.boolean(`${n}_union`, [h.drilled, ...s.body, ...(s.solids.F.length ? [gen(g, `${n}_solids`, s.solids)] : [])], { operation: 'union', weld: 1e-4 });
      const vox = (target: number) => Math.min(lines.B / 5, Math.max(lines.L / 90, Math.sqrt(area / (0.43 * target))));
      const lod1 = g.remesh(`${n}_lod1`, union, { mode: 'voxel', voxel: vox(1400), smooth: 3, iterations: 3, measure: false });
      const lod2 = g.remesh(`${n}_lod2`, union, { mode: 'voxel', voxel: vox(160), smooth: 4, iterations: 2, measure: false });
      nodes[n] = { h, s, lod1, lod2 };
      outs.push(h.cut, h.under, ...s.houses, ...s.castles, lod1, lod2);
    }
    g.output(...outs);
  });
  const { values } = await cook(G, { cacheDir });
  mkdirSync(out, { recursive: true });
  const manifest: any = { parts: PART, types: {} };
  for (const n of only) {
    const t = TYPES[n], { h, s, lod1, lod2 } = nodes[n], lines = h.lines;
    const near = concat([arraysOf(values.get(h.cut.name ?? `${n}_hullcut`)), ...s.houses.map((x: any) => arraysOf(values.get(x.name))), ...s.castles.map((x: any) => arraysOf(values.get(x.name))), kitArrays(s.solids, daedala), kitArrays(s.spars, daedala)]);
    // far spars and funnels: low-poly rods
    const rods = (sides: number, keep: (r: any) => boolean) => { const m = kit.mesh(); for (const r of s.sparsFar) if (keep(r)) m.add(kit.tube([r[0], r[1]], r[3] === 'funnel' ? r[2] : Math.max(r[2], lines.L / 400), { sides, mat: r[3] === 'funnel' ? 'funnel' : 'spar', caps: true })); return m.F.length ? kitArrays(m, daedala) : null; };
    const farOf = (node: any, sides: number, keep: (r: any) => boolean) => {
      const g1 = values.get(node.name), a = arraysOf(g1, { smoothDeg: 50 });
      const cell = Math.max(0.5, lines.L / 30), parts = transferParts(a, near, cell);
      // (one part per triangle: the far body's points split where parts change)
      const flat = arraysOf(g1, { smoothDeg: 50, flatParts: parts });
      const r = rods(sides, keep); return r ? concat([flat, r]) : flat;
    };
    const L1 = farOf(lod1, 6, () => true), L2 = farOf(lod2, 3, (r: any) => r[3] === 'funnel' || r[1][1] - r[0][1] > lines.L * 0.15);
    const arrays: Record<string, any> = {};
    [near, L1, L2].forEach((A, l) => { arrays[`p${l}`] = Float32Array.from(A.pos); arrays[`n${l}`] = Int8Array.from(A.nor.map((v: number) => Math.round(v * 127))); arrays[`c${l}`] = Uint8Array.from(A.prt); arrays[`i${l}`] = (A.pos.length / 3 > 65535 ? Uint32Array : Uint16Array).from(A.idx); });
    let off = 0; const parts: Buffer[] = [], idx: any = {};
    for (const [k, a] of Object.entries(arrays)) { const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; } const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); idx[k] = { offset: off, length: a.length, type: a.constructor.name }; parts.push(b); off += b.byteLength; }
    writeFileSync(join(out, `${n}.bin`), Buffer.concat(parts));
    daedala.recordOutput?.(join(out, `${n}.bin`), { graph: G, nodes: [`${n}_hullcut`, `${n}_lod1`, `${n}_lod2`] });
    const under = values.get(`${n}_under`);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z1 = 0; for (let i = 0; i < near.pos.length; i += 3) { x0 = Math.min(x0, near.pos[i]); x1 = Math.max(x1, near.pos[i]); y0 = Math.min(y0, near.pos[i + 1]); y1 = Math.max(y1, near.pos[i + 1]); z1 = Math.max(z1, Math.abs(near.pos[i + 2])); }
    manifest.types[n] = { file: `${n}.bin`, arrays: idx, tris: [near.tris, L1.tris, L2.tris], box: [x0, y0, -z1, x1, y1, z1], L: lines.L, B: lines.B, T: lines.T, D: lines.D, deck: lines.D - lines.T,
      cb: +lines.cb.toFixed(3), displacement: +lines.displacement.toFixed(1), underVolume: +under.detail.boolean.volume.toFixed(2), sunk: wellFrom(t),
      // funnel tops (x, y, z, radius): where the smoke comes out
      funnels: s.sparsFar.filter((r: any) => r[3] === 'funnel').map((r: any) => [+r[1][0].toFixed(2), +r[1][1].toFixed(2), +r[1][2].toFixed(2), +r[2].toFixed(2)]) };
    console.log(`  ${n}: ${lines.L} m, ${lines.displacement.toFixed(0)} t, triangles ${near.tris} / ${L1.tris} / ${L2.tris}`);
  }
  // keep types baked earlier when only some were asked for
  try { const old = JSON.parse((await import('node:fs')).readFileSync(join(out, 'manifest.json'), 'utf8')); for (const [k, v] of Object.entries(old.types ?? {})) if (!manifest.types[k]) manifest.types[k] = v; } catch {}
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  daedala.recordOutput?.(join(out, 'manifest.json'), G);
}
