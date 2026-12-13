// Distance fields for the economy's access scores: the distance from every cell of a square round the town to the nearest
// of a set of lines (roads, railways, highways), by a chamfer transform over a coarse grid (to within a cell). O(1) lookups,
// so thousands of candidates can be scored quickly.
export function distanceGrid(C, R, cell, lines) {
  const n = Math.ceil(2 * R / cell), ox = C[0] - R, oz = C[1] - R, d = new Float32Array(n * n).fill(1e9);
  const put = (x, z) => { const i = Math.floor((x - ox) / cell), k = Math.floor((z - oz) / cell); if (i >= 0 && k >= 0 && i < n && k < n) d[k * n + i] = 0; };
  for (const pts of lines) for (let j = 0; j + 1 < pts.length; j++) {
    const a = pts[j], b = pts[j + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), s = Math.max(1, Math.ceil(L / (cell * 0.5)));
    for (let q = 0; q <= s; q++) put(a[0] + (b[0] - a[0]) * q / s, a[1] + (b[1] - a[1]) * q / s);
  }
  if (lines.length === 1 && lines[0].length === 1) put(lines[0][0][0], lines[0][0][1]);
  const c1 = cell, c2 = cell * Math.SQRT2;
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const j = k * n + i; let v = d[j]; if (i > 0) v = Math.min(v, d[j - 1] + c1); if (k > 0) { v = Math.min(v, d[j - n] + c1); if (i > 0) v = Math.min(v, d[j - n - 1] + c2); if (i + 1 < n) v = Math.min(v, d[j - n + 1] + c2); } d[j] = v; }
  for (let k = n - 1; k >= 0; k--) for (let i = n - 1; i >= 0; i--) { const j = k * n + i; let v = d[j]; if (i + 1 < n) v = Math.min(v, d[j + 1] + c1); if (k + 1 < n) { v = Math.min(v, d[j + n] + c1); if (i + 1 < n) v = Math.min(v, d[j + n + 1] + c2); if (i > 0) v = Math.min(v, d[j + n - 1] + c2); } d[j] = v; }
  return (x, z) => { const i = Math.floor((x - ox) / cell), k = Math.floor((z - oz) / cell); return i >= 0 && k >= 0 && i < n && k < n ? d[k * n + i] + cell * 0.35 : 1e9; };
}
