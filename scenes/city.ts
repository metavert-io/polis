// The city's checks on the default world (npm test): the plan's invariants and that nothing built passes through anything
// else. Plans the whole history once (a few seconds), builds every building's footprint with Daedala's typologies, then
// asserts:
//   - the streets are a planar graph (no two cross) whose faces close: V - E + F = 2C;
//   - the railways keep to their gradients (2.2% main line, 2% port branch) and highways to 5%;
//   - the city grows: more standing in each era than in the one before, from the village to the modern city;
//   - no building stands on a street standing in the same year (its footprint keeps the street's half width from its
//     centreline), nor across a railway or highway in the open (tunnels and bridges aside).
// Needs web/public/data/world-default.{json,bin} (node --import ./tools/register.mjs tools/worldpack.mjs); without it the
// checks are reported as known (not built).
import { graph } from 'daedala';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildBuildings, distToSegment, distToPolyline, Network } from 'daedala/city';
import { readPack } from '../web/src/world/packio.js';
import { planCity } from '../web/src/city/plan.js';

const base = fileURLToPath(new URL('../web/public/data/world-default', import.meta.url));
let stats: Record<string, number> | null = null;
if (existsSync(base + '.json') && existsSync(base + '.bin')) {
  const j = JSON.parse(readFileSync(base + '.json', 'utf8')), b = readFileSync(base + '.bin');
  const pack = readPack(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const plan = await ((globalThis as any).__polisPlan ??= planCity(pack, { seed: 11 }));   // (planned once for the city's and the economy's checks)
  const net = plan.net;
  // planar, Euler
  const faces = net.faces(), comps = net.components().count;
  const euler = net.nodes().length - net.edgeCount + faces.length - 2 * comps;
  // grades
  const railMain = Math.max(0, ...plan.rails.filter((r: any) => r.name === 'main line').map((r: any) => r.maxGrade));
  const railPort = Math.max(0, ...plan.rails.filter((r: any) => r.name !== 'main line').map((r: any) => r.maxGrade));
  const grade = (h: any) => { let m = 0; for (let i = 1; i < h.pts.length; i++) m = Math.max(m, Math.abs(h.road[i] - h.road[i - 1]) / Math.max(1e-9, Math.hypot(h.pts[i][0] - h.pts[i - 1][0], h.pts[i][1] - h.pts[i - 1][1]))); return m; };
  const hwGrade = Math.max(0, ...plan.highways.map(grade));
  // growth by era
  const standing = plan.eras.map((e: any) => plan.buildings.filter((x: any) => x.born <= e.year && (x.died ?? 1e9) > e.year).length);
  let grows = 1; for (let i = 1; i < standing.length; i++) if (standing[i] < standing[i - 1]) grows = 0;
  // footprints against streets, railways and highways standing at the same time
  const ground = (x: number, z: number) => 0;
  const { footprints } = buildBuildings(plan.buildings.map((x: any, id: number) => ({ ...x, id })), { ground });
  const streets = new Network({ snap: 1, cell: 60 }), meta: any[] = [];
  for (const e of net.edges()) { const a = net.attr[e]; if (a.kind < 1 || a.bridge) continue; const ids = streets.addSegment(net.x[net.a[e]], net.z[net.a[e]], net.x[net.b[e]], net.z[net.b[e]], { w: a.width, y0: a.year ?? 0, y1: a.until ?? 1e9 }); }
  let onStreet = 0, onLine = 0, checked = 0;
  const lines = [...plan.rails.map((r: any) => ({ pts: r.pts, kind: r.kind, year: r.year, half: r.name === 'main line' ? 5 : 3 })), ...plan.highways.map((h: any) => ({ pts: h.pts, kind: h.kind, year: h.year, half: 12.5 }))];
  for (const f of footprints) {
    const b = plan.buildings[f.id]; if (!b) continue;
    checked++;
    let hit = false;
    for (const p of f.poly) {
      for (const e of streets.edgesNear(p[0] - 14, p[1] - 14, p[0] + 14, p[1] + 14)) {
        const a = streets.attr[e]; if (a.y1 <= b.born || a.y0 >= (b.died ?? 1e9)) continue;   // never stood together
        const q = distToSegment(p[0], p[1], [streets.x[streets.a[e]], streets.z[streets.a[e]]], [streets.x[streets.b[e]], streets.z[streets.b[e]]]);
        if (q.d < a.w / 2 - 0.5) { hit = true; break; }
      }
      if (hit) break;
    }
    if (hit) onStreet++;
    for (const L of lines) {
      if (L.year >= (b.died ?? 1e9)) continue;
      const c = f.poly.reduce((s: number[], p: number[]) => [s[0] + p[0] / f.poly.length, s[1] + p[1] / f.poly.length], [0, 0]);
      const q = distToPolyline(c[0], c[1], L.pts); if (q.d > 120) continue;
      if ((L.kind[q.i] ?? 0) !== 0) continue;
      if (f.poly.some((p: number[]) => distToPolyline(p[0], p[1], L.pts).d < L.half)) { onLine++; break; }
    }
  }
  stats = { crossings: net.crossings().length, euler, railMain, railPort, hwGrade, grows, village: standing[0], modern: standing[standing.length - 1], buildings: checked, onStreet, onLine, onStreetShare: onStreet / Math.max(1, checked) };
}

export default graph('city', g => {
  const s = g.generate('plan', { params: { stats: stats ?? { missing: 1 } }, code: ({ params, detail }: any) => { Object.assign(detail, params.stats); return { P: [0, 0, 0] }; } });
  const known = stats ? '' : '2026-12-12: no default world baked (run tools/worldpack.mjs)';
  g.assert('streets_planar', s, { expect: ['detail.crossings == 0', 'detail.euler == 0'], known });
  g.assert('railway_grades', s, { expect: ['detail.railMain <= 0.022 + 1e-9', 'detail.railPort <= 0.02 + 1e-9'], known });
  g.assert('highway_grades', s, { expect: 'detail.hwGrade <= 0.05 + 1e-9', known });
  g.assert('the_city_grows', s, { expect: ['detail.grows == 1', 'detail.village >= 30', 'detail.modern > 5000'], values: ['detail.village', 'detail.modern'], known });
  g.assert('nothing_on_the_streets', s, { expect: 'detail.onStreetShare < 0.005', values: ['detail.onStreet', 'detail.buildings'], known });
  g.assert('nothing_across_the_lines', s, { expect: 'detail.onLine == 0', values: ['detail.onLine'], known });
});
