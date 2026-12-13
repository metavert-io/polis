// Where people would settle: a suitability field on the world's grid from flat ground, fresh water, a sheltered harbour,
// a river crossing, a defensible hill and good soil; and the site itself (the land's choice, or where the settlers were
// dropped), with the hill for the old town beside it and the harbour water nearest it.

// box mean and box max of a grid (separable, radius in cells)
export function boxMean(src, nx, nz, r) {
  const a = new Float32Array(src.length), b = new Float32Array(src.length);
  for (let k = 0; k < nz; k++) { let s = 0; const row = k * nx; for (let i = -r; i <= r; i++) s += src[row + Math.max(0, Math.min(nx - 1, i))]; for (let i = 0; i < nx; i++) { a[row + i] = s / (2 * r + 1); s += src[row + Math.min(nx - 1, i + r + 1)] - src[row + Math.max(0, i - r)]; } }
  for (let i = 0; i < nx; i++) { let s = 0; for (let k = -r; k <= r; k++) s += a[Math.max(0, Math.min(nz - 1, k)) * nx + i]; for (let k = 0; k < nz; k++) { b[k * nx + i] = s / (2 * r + 1); s += a[Math.min(nz - 1, k + r + 1) * nx + i] - a[Math.max(0, k - r) * nx + i]; } }
  return b;
}
export function boxMax(src, nx, nz, r) {
  const a = new Float32Array(src.length), b = new Float32Array(src.length);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { let m = -Infinity; for (let q = Math.max(0, i - r); q <= Math.min(nx - 1, i + r); q++) m = Math.max(m, src[k * nx + q]); a[k * nx + i] = m; }
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { let m = -Infinity; for (let q = Math.max(0, k - r); q <= Math.min(nz - 1, k + r); q++) m = Math.max(m, a[q * nx + i]); b[k * nx + i] = m; }
  return b;
}

// the factors and their sum, each 0..1 per cell
export function suitability(pack) {
  const { nx, nz, dx, origin } = pack.grid, F = pack.fields, H = pack.height, N = nx * nz;
  const cells = m => Math.max(1, Math.round(m / dx));
  const land = new Float32Array(N); for (let j = 0; j < N; j++) land[j] = F.water[j] ? 0 : 1;
  const shelterSea = Float32Array.from(F.shelter, (s, j) => (F.water[j] === 1 ? s : 0));
  const harbourNear = boxMax(shelterSea, nx, nz, cells(1500));
  const meanH = boxMean(H, nx, nz, cells(900)), soil = boxMean(F.fertility, nx, nz, cells(1500));
  const out = { flat: new Float32Array(N), water: new Float32Array(N), harbour: new Float32Array(N), crossing: new Float32Array(N), hill: new Float32Array(N), soil: new Float32Array(N), total: new Float32Array(N) };
  let best = -1, bi = 0;
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const j = k * nx + i; if (!land[j]) continue;
    const h = H[j], sl = F.slope[j], rd = F.riverDist[j];
    const flat = Math.exp(-sl / 0.05), water = Math.exp(-rd / 700), harbour = harbourNear[j] * Math.exp(-Math.max(0, F.coastDist[j]) / 2500);
    const crossing = rd > 30 ? Math.exp(-rd / 350) : 0.3, hill = Math.max(0, Math.min(1, (h - meanH[j]) / 35)) * Math.exp(-sl / 0.14), s = soil[j];
    const dry = 1 - 0.7 * Math.min(1, F.flood100[j] / 1.5), high = Math.exp(-Math.max(0, h - 120) / 180), lowland = h > 1.5 ? 1 : 0.2;
    const x = origin[0] + (i + 0.5) * dx, z = origin[1] + (k + 0.5) * dx, edge = Math.min(1, Math.min(x - origin[0], origin[0] + nx * dx - x, z - origin[1], origin[1] + nz * dx - z) / 3500);
    const total = dry * high * lowland * edge * (0.2 * flat + 0.2 * water + 0.16 * harbour + 0.14 * crossing + 0.12 * hill + 0.18 * s);
    out.flat[j] = flat; out.water[j] = water; out.harbour[j] = harbour; out.crossing[j] = crossing; out.hill[j] = hill; out.soil[j] = s; out.total[j] = total;
    if (total > best) { best = total; bi = j; }
  }
  const sm = boxMean(out.total, nx, nz, cells(300));
  let mx = 0, bj = bi; for (let j = 0; j < N; j++) if (land[j] && sm[j] > mx) { mx = sm[j]; bj = j; }
  out.total = Float32Array.from(sm, v => v / (mx || 1));
  out.best = [origin[0] + ((bj % nx) + 0.5) * dx, origin[1] + (Math.floor(bj / nx) + 0.5) * dx];
  out.meanH = meanH;
  return out;
}

// the site: the town's centre on the best hill near the settlers (dry, above the flood, near the water); and the
// harbour: the most sheltered sea near it
export function chooseSite(pack, suit, drop = null) {
  const { nx, nz, dx, origin } = pack.grid, F = pack.fields, H = pack.height;
  const P0 = drop ?? suit.best, idx = (x, z) => Math.max(0, Math.min(nz - 1, Math.floor((z - origin[1]) / dx))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((x - origin[0]) / dx)));
  let best = -Infinity, C = P0;
  const R = 1000, step = Math.max(dx, 20);
  for (let z = P0[1] - R; z <= P0[1] + R; z += step) for (let x = P0[0] - R; x <= P0[0] + R; x += step) {
    const d = Math.hypot(x - P0[0], z - P0[1]); if (d > R) continue;
    const j = idx(x, z); if (F.water[j] || F.flood100[j] > 0 || F.slope[j] > 0.12 || H[j] < 2) continue;
    const s = suit.hill[j] * 2 + suit.total[j] + Math.exp(-F.riverDist[j] / 600) * 0.6 - d / R * 0.8 - F.slope[j] * 4;
    if (s > best) { best = s; C = [x, z]; }
  }
  let harbour = null, hb = -Infinity;
  for (let k = 0; k < nz; k += 2) for (let i = 0; i < nx; i += 2) {
    const j = k * nx + i; if (F.water[j] !== 1 || H[j] > -3) continue;
    const x = origin[0] + (i + 0.5) * dx, z = origin[1] + (k + 0.5) * dx, d = Math.hypot(x - C[0], z - C[1]); if (d > 6000) continue;
    const s = F.shelter[j] * 2 - d / 3000 + Math.min(0, F.coastDist[j] + 400) / 400;
    if (s > hb) { hb = s; harbour = [x, z]; }
  }
  return { drop: P0, centre: C, harbour };
}
