// The live world the shell hands the city (its accessors): heights as drawn (the pack's, plus the fine detail, plus
// the city's levelled ground), fields sampled, water at a point.
import { sampleCR, sampleBL, detailAmp, detailNoise } from './detail.js';
import { channelIndex, carve } from './channels.js';

export function createWorld() {
  let pack = null, edits = null, wet = null, ch = null;
  const api = {
    get pack() { return pack; },
    setPack(p, channels = null) { pack = p; wet = p ? Float32Array.from(p.fields.water, v => (v ? 1 : 0)) : null; ch = p ? channels ?? channelIndex(p) : null; },
    get channels() { return ch; },
    // the city's levelled ground: { grid: Grid (target height), weight: Grid (0..1) } or null
    setEdits(e) { edits = e; },
    get edits() { return edits; },
    toGrid(x, z) { const g = pack.grid; return [Math.min(g.nx - 1, Math.max(0, Math.floor((x - g.origin[0]) / g.dx))), Math.min(g.nz - 1, Math.max(0, Math.floor((z - g.origin[1]) / g.dx)))]; },
    baseHeightAt(x, z) { return pack ? sampleBL(pack.height, pack.grid, x, z) : 0; },
    naturalHeightAt(x, z) {
      if (!pack) return 0;
      const g = pack.grid, h = sampleCR(pack.height, g, x, z);
      const hn = h + detailAmp(sampleBL(pack.fields.slope, g, x, z), sampleBL(pack.fields.alluvium, g, x, z), sampleBL(wet, g, x, z)) * detailNoise(x, z);
      const [i, k] = api.toGrid(x, z), sid = ch.cellSeg[k * g.nx + i];
      return sid >= 0 ? carve(ch.segs[sid], x, z, hn) : hn;
    },
    // the pack's ground plus the fine detail and the river channels, without the city's levelled ground
    heightNoEditsAt(x, z) { return api.naturalHeightAt(x, z); },
    // as drawn: lerp(heightNoEditsAt, target, w), target and w bilinear on the edit grid (w is 0 outside it)
    heightAt(x, z) {
      const h = api.naturalHeightAt(x, z);
      if (!edits) return h;
      const w = gridSample(edits.weight, x, z); if (w <= 0) return h;
      return h + (gridSample(edits.grid, x, z) - h) * Math.min(1, w);
    },
    sample(name, x, z) {
      const f = pack.fields[name]; if (!f) return 0;
      if (f instanceof Uint8Array) { const [i, k] = api.toGrid(x, z); return f[k * pack.grid.nx + i]; }
      return sampleBL(f, pack.grid, x, z);
    },
    waterAt(x, z) {
      if (!pack) return { kind: null, level: 0, depth: 0 };
      const [i, k] = api.toGrid(x, z), c = k * pack.grid.nx + i, w = pack.fields.water[c], h = api.heightAt(x, z);
      if (w === 1) return { kind: 'sea', level: 0, depth: Math.max(0, -h) };
      if (w === 2) { const lk = pack.lakes.find(l => insideRing(l.ring, x, z)); const lv = lk ? lk.level : h; return { kind: 'lake', level: lv, depth: Math.max(0, lv - h) }; }
      if (w === 3) { const r = nearestRiver(pack.rivers, x, z); if (r && r.dist < r.width / 2) return { kind: 'river', level: r.y, depth: Math.max(0, r.y - h) }; }
      return { kind: null, level: 0, depth: 0 };
    },
    normalAt(x, z) { const e = 1, hx = api.heightAt(x + e, z) - api.heightAt(x - e, z), hz = api.heightAt(x, z + e) - api.heightAt(x, z - e), l = Math.hypot(hx, 2 * e, hz); return [-hx / l, 2 * e / l, -hz / l]; },
  };
  return api;
}
function gridSample(g, x, z) {
  const fx = (x - g.origin[0]) / g.dx - 0.5, fz = (z - g.origin[1]) / g.dx - 0.5;
  if (fx < 0 || fz < 0 || fx > g.nx - 1 || fz > g.nz - 1) return 0;
  return sampleBL(g.data, g, x, z);
}
export function insideRing(r, x, z) {
  let inside = false; const n = r.length / 2;
  for (let a = 0, b = n - 1; a < n; b = a++) { const xa = r[a * 2], za = r[a * 2 + 1], xb = r[b * 2], zb = r[b * 2 + 1]; if ((za > z) !== (zb > z) && x < (xb - xa) * (z - za) / (zb - za) + xa) inside = !inside; }
  return inside;
}
export function nearestRiver(rivers, x, z) {
  let best = null;
  for (const r of rivers) {
    const P = r.points, n = P.length / 3;
    for (let k = 0; k + 1 < n; k++) {
      const ax = P[k * 3], az = P[k * 3 + 2], bx = P[k * 3 + 3], bz = P[k * 3 + 5];
      if (Math.max(ax, bx) < x - 200 || Math.min(ax, bx) > x + 200 || Math.max(az, bz) < z - 200 || Math.min(az, bz) > z + 200) continue;
      const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)), d = Math.hypot(x - ax - ex * t, z - az - ez * t);
      if (!best || d < best.dist) best = { river: r, dist: d, y: P[k * 3 + 1] + (P[k * 3 + 4] - P[k * 3 + 1]) * t, width: r.width[k] + (r.width[k + 1] - r.width[k]) * t, Q: r.Q[k], k, t };
    }
  }
  return best;
}
