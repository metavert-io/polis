// River channels at the metre scale: the pack carves them into its 20 m grid, which is too coarse for a 6 m stream; so each
// grid cell near a river keeps the river segment nearest it, and the ground (CPU heightAt and the terrain's vertices alike)
// is cut to that segment's exact cross-section: a parabolic bed under the water, banks rising gently from the water's edge.
export const BANK = 0.35, LIP = 0.15;

export function channelIndex(pack) {
  const { nx, nz, dx, origin: [x0, z0] } = pack.grid, N = nx * nz;
  const segs = [], cellSeg = new Float32Array(N).fill(-1), best = new Float32Array(N).fill(1e9);
  for (const r of pack.rivers) {
    const P = r.points, n = P.length / 3;
    for (let k = 0; k + 1 < n; k++) {
      const s = segs.length;
      const ax = P[k * 3], ay = P[k * 3 + 1], az = P[k * 3 + 2], bx = P[k * 3 + 3], by = P[k * 3 + 4], bz = P[k * 3 + 5];
      // (at least 2.5 m wide as drawn, so the smallest streams still read)
      const ha = Math.max(1.25, r.width[k] / 2), hb = Math.max(1.25, r.width[k + 1] / 2);
      segs.push({ ax, az, bx, bz, ay, by, ha, hb, da: Math.max(0.3, r.depth[k]), db: Math.max(0.3, r.depth[k + 1]), q: r.Q[k] });
      const reach = Math.max(ha, hb) + 40;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / dx)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + reach - x0) / dx));
      const k0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - z0) / dx)), k1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + reach - z0) / dx));
      const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
      for (let kk = k0; kk <= k1; kk++) for (let ii = i0; ii <= i1; ii++) {
        const x = x0 + (ii + 0.5) * dx, z = z0 + (kk + 0.5) * dx, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
        const d = Math.hypot(x - ax - ex * t, z - az - ez * t), c = kk * nx + ii;
        if (d < reach && d < best[c]) { best[c] = d; cellSeg[c] = s; }
      }
    }
  }
  return { segs, cellSeg };
}

// the ground cut to a segment's cross-section at (x, z), or h unchanged
export function carve(seg, x, z, h) {
  const ex = seg.bx - seg.ax, ez = seg.bz - seg.az, l2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - seg.ax) * ex + (z - seg.az) * ez) / l2));
  const d = Math.hypot(x - seg.ax - ex * t, z - seg.az - ez * t), y = seg.ay + (seg.by - seg.ay) * t, half = seg.ha + (seg.hb - seg.ha) * t, dep = seg.da + (seg.db - seg.da) * t;
  const u = Math.min(1, d / half), cut = d < half ? y - dep * (1 - u * u) : y + LIP + (d - half) * BANK;
  return Math.min(h, cut);
}
// as above, but the vertex shader's form needs the segment as flat numbers: [ax, az, bx, bz], [ay, by, ha, hb], [da, db, q, 0]
export function packSegments(segs) {
  const a = new Float32Array(Math.max(1, segs.length) * 12);
  segs.forEach((s, i) => a.set([s.ax, s.az, s.bx, s.bz, s.ay, s.by, s.ha, s.hb, s.da, s.db, s.q, 0], i * 12));
  return a;
}
// how far (m) a point is outside the bank of the river nearest it (negative in the water; Infinity with no river near):
// the grid's water cells mark only a river's middle, its bed reaches the bankfull half-width either side
export function bankOffset(ch, grid, x, z) {
  const { nx, nz, dx, origin: [x0, z0] } = grid, i = Math.floor((x - x0) / dx), k = Math.floor((z - z0) / dx);
  if (i < 0 || k < 0 || i >= nx || k >= nz) return Infinity;
  const s = ch.cellSeg[k * nx + i]; if (s < 0) return Infinity;
  const seg = ch.segs[s], ex = seg.bx - seg.ax, ez = seg.bz - seg.az, l2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - seg.ax) * ex + (z - seg.az) * ez) / l2));
  return Math.hypot(x - seg.ax - ex * t, z - seg.az - ez * t) - (seg.ha + (seg.hb - seg.ha) * t);
}
