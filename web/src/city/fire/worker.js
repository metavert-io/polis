// The fire's side of the city's worker: what of plan.fire goes to the page (lite), and the page's requests for a fire in
// any year (the start-a-fire tool, random fires while you watch), run here over the plan with the buildings' real
// footprints (the ones the meshes were built from).
import { simulateFire } from './history.js';

export function liteFire(plan) {
  const f = plan.fire; if (!f) return null;
  return { great: f.great, events: f.events, stations: f.stations, rebuildByYear: f.rebuildByYear, ruleFixes: f.ruleFixes, ms: f.ms };
}
let fpCache = null, fpOf = null;
// m: { key, year, building (plan index), seed, wind? }
export function fireRequest(m, { plan, footprints, post }) {
  if (fpOf !== footprints) {
    // footprints carry the mesh id; the plan's buildings know theirs
    const byMesh = new Map(); plan.buildings.forEach((b, k) => { if (b.id !== undefined) byMesh.set(b.id, k); });
    fpCache = new Map();
    for (const f of footprints ?? []) {
      const k = byMesh.get(f.id); if (k === undefined) continue;
      let A = 0; for (let i = 0; i < f.poly.length; i++) { const p = f.poly[i], q = f.poly[(i + 1) % f.poly.length]; A += p[0] * q[1] - q[0] * p[1]; } A = Math.abs(A) / 2;
      const o = fpCache.get(k); if (!o) fpCache.set(k, { poly: f.poly, height: f.height, area: A }); else { o.height = Math.max(o.height, f.height); if (A > o.area) { o.poly = f.poly; o.area = A; } }
    }
    fpOf = footprints;
  }
  const t0 = performance.now();
  const rec = simulateFire(plan, plan.net, { year: m.year, start: m.building, wind: m.wind, seed: m.seed ?? 1, fp: fpCache });
  if (rec) rec.ms = Math.round(performance.now() - t0);
  post({ type: 'fire', key: m.key, rec });
}
