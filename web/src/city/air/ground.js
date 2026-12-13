// The airfields' ground (in the city's edit layers, edits.js) and land cover (cover.js):
//   - each field's land graded to its main runway's profile (the runway's level carried across the whole field, so the
//     strip, taxiways, apron and buildings share one plane), feathered back to the ground over a batter round its edge,
//     from the year the field opens (the grass field lightly: its turf follows the ground's long swells);
//   - the seaplane slipway: a concrete ramp from the hangar's floor down into the water;
//   - land cover: the field's grass (pasture) inside its fence while it works, runways, taxiways and aprons paved (the
//     grass field's strip stays grass), the slipway paved.
import { pointInPolygon, distToSegment, elevAlong } from 'daedala/city';

export const levelOf = (r, x, z) => { const L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]), u = [(r.b[0] - r.a[0]) / L, (r.b[1] - r.a[1]) / L]; const s = (x - r.a[0]) * u[0] + (z - r.a[1]) * u[1]; return elevAlong(r, Math.max(0, Math.min(L, s))); };
// the runway whose profile a field's ground follows in a year: its longest main runway then
export const mainOf = (air, f, y) => air.runways.filter(r => r.field === f.id && r.main && r.from <= y + 0.5).sort((p, q) => (q.from - p.from) || (Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1])))[0];

// a rectangle round a segment: half-width w, run on past its ends by e
const rect = (a, b, w, e) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-u[1] * w, u[0] * w]; return [[a[0] - u[0] * e + n[0], a[1] - u[1] * e + n[1]], [b[0] + u[0] * e + n[0], b[1] + u[1] * e + n[1]], [b[0] + u[0] * e - n[0], b[1] + u[1] * e - n[1]], [a[0] - u[0] * e - n[0], a[1] - u[1] * e - n[1]]]; };
export function airEditLayers(plan, { n, dx, origin, baseHeight }) {
  const air = plan.air; if (!air) return [];
  const out = [];
  const cellOf = (x, z) => [Math.floor((x - origin[0]) / dx), Math.floor((z - origin[1]) / dx)];
  const centre = (i, k) => [origin[0] + (i + 0.5) * dx, origin[1] + (k + 0.5) * dx];
  const distToPoly = (x, z, poly) => { let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, distToSegment(x, z, poly[i], poly[(i + 1) % poly.length]).d); return d; };
  for (const f of air.fields) {
    if (f.kind !== 'land' || !f.boundary) continue;
    // each year the field's plane changes: its opening, and each new main runway (the aerodrome's, the jet runway's).
    // What is graded: the grass field whole (lightly); later the runways' strips, the taxiways, the aprons and the lots
    // of the field's buildings, each with a batter back to the ground (the rest of the field's land stays as it was)
    // (a layer for each year something new is laid: the opening, a runway, a taxiway, an apron, a building; each grades
    // only what is new that year, to the field's one plane)
    const own = (f.buildings ?? []).map(bi => plan.buildings[bi]).filter(b => b?.lot && (b.died ?? 1e9) > b.born);
    // (buildings are graded with the layer of the works they came with: the latest layer year at or before their birth, so
    // the ground changes only a few times a field's life and the terrain is sent again seldom)
    const items = [...air.runways.filter(q => q.field === f.id), ...air.taxiways.filter(t => t.field === f.id), ...air.aprons.filter(a => a.field === f.id)];
    const years = [...new Set([f.from, ...items.map(q => Math.max(f.from, q.from))])].sort((a, b) => a - b);
    const layerOf = y => years.reduce((p, q) => (q <= y ? q : p), years[0]);
    let prev = -Infinity;
    for (const y of years) {
      const r = mainOf(air, f, y); if (!r) { prev = y; continue; }
      const L = { map: new Map(), year: y }, grass = r.surface === 'grass';
      const shapes = [], isNew = q => Math.max(f.from, q.from) > prev && Math.max(f.from, q.from) <= y;   // [poly, pad]
      if (grass && f.from > prev) shapes.push([f.boundary, 0]);
      if (!grass || y > f.from) {
        const strip = ({ 1: 40, 2: 80, 3: 150, 4: 165 })[r.code] ?? 80;
        // (each runway's strip, and its end safety areas graded level at the end's height: 300 m on for the long runways)
        for (const q of air.runways) if (q.field === f.id && q.surface !== 'grass' && isNew(q)) shapes.push([rect(q.a, q.b, strip, q.code > 2 ? 300 : 150), 0]);
        for (const t of air.taxiways) if (t.field === f.id && isNew(t)) for (let i = 0; i + 1 < t.pts.length; i++) shapes.push([rect(t.pts[i], t.pts[i + 1], t.width / 2 + 12, 12), 0]);
        for (const a of air.aprons) if (a.field === f.id && isNew(a)) shapes.push([a.poly, 12]);
        for (const b of own) if (layerOf(b.born) === y) shapes.push([b.lot, 6]);
      }
      prev = y;
      if (!shapes.length) continue;
      for (const [poly, pad] of shapes) {
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
        const F = 70, [i0, k0] = cellOf(x0 - F - pad, z0 - F - pad), [i1, k1] = cellOf(x1 + F + pad, z1 + F + pad);
        for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
          const p = centre(i, k), inside = pointInPolygon(p[0], p[1], poly), d0 = inside ? 0 : distToPoly(p[0], p[1], poly), d = Math.max(0, d0 - pad); if (d > F) continue;
          const target = levelOf(r, p[0], p[1]), g = baseHeight(p[0], p[1]);
          // (no land made in the sea round the field, only under the runway's strip)
          if (g < 0.3 && !inside) continue;
          const reach = Math.min(F, Math.max(10, Math.abs(target - g) * 4));
          if (d > reach) continue;
          const w = (grass ? 0.85 : 1) * (d <= 0 ? 1 : 1 - d / reach), j = k * n + i, o = L.map.get(j);
          if (w > 0.02 && (!o || o[1] < w)) L.map.set(j, [target, w]);
        }
      }
      out.push(L);
    }
  }
  // the slipway: from the hangar's floor (the ground at its top) down to 2.5 m under the water
  for (const s of air.slipways ?? []) {
    const L = { map: new Map(), year: s.from }, top = baseHeight(s.a[0], s.a[1]), bot = -2.5, len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), r = s.width / 2 + 4;
    const [i0, k0] = cellOf(Math.min(s.a[0], s.b[0]) - r, Math.min(s.a[1], s.b[1]) - r), [i1, k1] = cellOf(Math.max(s.a[0], s.b[0]) + r, Math.max(s.a[1], s.b[1]) + r);
    for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
      const p = centre(i, k), q = distToSegment(p[0], p[1], s.a, s.b); if (q.d > r) continue;
      const y = top + (bot - top) * q.t, w = q.d <= s.width / 2 ? 1 : 1 - (q.d - s.width / 2) / 4;
      L.map.set(k * n + i, [y, w]); void len;
    }
    out.push(L);
  }
  return out;
}

// land cover shapes: [{ poly, code, from, to }] (cover.js codes: 2 pasture, 6 paved)
export function airCover(air) {
  if (!air) return [];
  const out = [];
  const strip = (pts, w) => { const polys = []; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * w / 2, nz = (b[0] - a[0]) / L * w / 2, ex = (b[0] - a[0]) / L * w / 2, ez = (b[1] - a[1]) / L * w / 2; polys.push([[a[0] - ex + nx, a[1] - ez + nz], [b[0] + ex + nx, b[1] + ez + nz], [b[0] + ex - nx, b[1] + ez - nz], [a[0] - ex - nx, a[1] - ez - nz]]); } return polys; };
  for (const f of air.fields) if (f.kind === 'land' && f.boundary) out.push({ poly: f.boundary, code: 2, from: f.from, to: f.to });
  for (const r of air.runways) if (r.surface !== 'grass') for (const p of strip([r.a, r.b], r.width + 6)) out.push({ poly: p, code: 6, from: r.from, to: r.promenade ? 1e9 : Math.max(r.to, air.fields.find(f => f.id === r.field)?.to ?? r.to) });
  for (const t of air.taxiways) for (const p of strip(t.pts, t.width + 4)) out.push({ poly: p, code: 6, from: t.from, to: t.to });
  for (const a of air.aprons) out.push({ poly: a.poly, code: 6, from: a.from, to: a.to });
  for (const s of air.slipways ?? []) for (const p of strip([s.a, s.b], s.width)) out.push({ poly: p, code: 6, from: s.from, to: 1e9 });
  return out;
}
// the graded height of a field's ground at (x, z) in a year (null off the field)
export function fieldLevel(air, f, x, z, y) { const r = mainOf(air, f, y); return r ? levelOf(r, x, z) : null; }
