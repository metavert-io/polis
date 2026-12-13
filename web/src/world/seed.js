// The world before deep time: the continent's first shape (from the land share, the seed and the land and sea strokes),
// the uplift (plates and drawn spines, from Daedala's tectonics), the rocks (hard crystalline cores in the mountain belts,
// layered sandstone, shale and limestone elsewhere, a few basalt flows), and the river that comes in from beyond the
// region. Plain JS: the page and Node (tools/worldpack.mjs) run the same code.
import { tectonics, polylineDistance } from 'daedala/solvers/tectonics';
import { fbm2, noise2, hash2 } from './noise.js';
import { REGION, latitudeOf, annualRain } from './params.js';

export const ROCKS = ['alluvium', 'sandstone', 'shale', 'limestone', 'granite', 'basalt', 'schist', 'glacial till'];
export const HARDNESS = [0.05, 0.5, 0.22, 0.62, 0.95, 0.85, 0.8, 0.15];
// stream-power erodibility multiplier from hardness: shale erodes about seven times faster than granite
export const erodibilityOf = hard => 0.22 + 1.9 * Math.pow(1 - hard, 1.4);

// separable box blur in place, radius r cells
function blur(a, nx, nz, r) {
  if (r < 1) return a;
  const tmp = new Float32Array(Math.max(nx, nz));
  for (let k = 0; k < nz; k++) { let acc = 0; const row = k * nx; for (let i = -r; i <= r; i++) acc += a[row + Math.min(nx - 1, Math.max(0, i))]; for (let i = 0; i < nx; i++) { tmp[i] = acc / (2 * r + 1); acc += a[row + Math.min(nx - 1, i + r + 1)] - a[row + Math.max(0, i - r)]; } a.set(tmp.subarray(0, nx), row); }
  for (let i = 0; i < nx; i++) { let acc = 0; for (let k = -r; k <= r; k++) acc += a[Math.min(nz - 1, Math.max(0, k)) * nx + i]; for (let k = 0; k < nz; k++) { tmp[k] = acc / (2 * r + 1); acc += a[Math.min(nz - 1, k + r + 1) * nx + i] - a[Math.max(0, k - r) * nx + i]; } for (let k = 0; k < nz; k++) a[k * nx + i] = tmp[k]; }
  return a;
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function gridFor(quality = 'high') {
  const nx = quality === 'low' ? 512 : 1024, dx = REGION / nx;
  return { nx, nz: nx, dx, origin: [-REGION / 2, -REGION / 2] };
}

// the rock at a point and depth: crystalline where the belt's core has been raised (belt 0..1), else the strata
export function makeRocks(seed) {
  const dip = hash2(seed, 3, 77) / 4294967296 * Math.PI * 2, dipK = 0.012 + 0.02 * (hash2(seed, 5, 91) / 4294967296);
  return function rockAt(x, z, h, belt) {
    if (belt > 0.78) return 4;
    if (belt > 0.55) return 6;
    if (fbm2(x / 3500, z / 3500, seed + 900, 3) > 0.42) return 5;
    const datum = 80 * fbm2(x / 6000, z / 6000, seed + 901, 3) + dipK * (x * Math.cos(dip) + z * Math.sin(dip));
    const t = (h - datum) / 70, layer = Math.floor(t + 0.35 * noise2(x / 2500, z / 2500, seed + 902));
    const r = hash2(layer, 11, seed) % 10;
    return r < 4 ? 1 : r < 7 ? 2 : 3;
  };
}

export function seedWorld(settings, strokes = [], quality = 'high') {
  const s = settings, g = gridFor(quality), { nx, nz, dx } = g, [x0, z0] = g.origin, N = nx * nz;
  const seed = s.seed | 0;
  const at = i => [x0 + ((i % nx) + 0.5) * dx, z0 + (Math.floor(i / nx) + 0.5) * dx];
  // the coast's general direction: land toward theta, sea away from it
  const theta = (hash2(seed, 1, 13) / 4294967296) * Math.PI * 2, cx = Math.cos(theta), cz = Math.sin(theta);
  // the continent field on a coarse lattice (its features are hundreds of metres and up), bilinear to the grid
  const C = 129, cs = REGION / (C - 1), coarse = new Float32Array(C * C);
  for (let k = 0; k < C; k++) for (let i = 0; i < C; i++) {
    const x = -REGION / 2 + i * cs, z = -REGION / 2 + k * cs;
    const wx = 2600 * fbm2(x / 9000, z / 9000, seed + 11, 4), wz = 2600 * fbm2(x / 9000 + 31, z / 9000 - 17, seed + 12, 4);
    const px = x + wx, pz = z + wz;
    coarse[k * C + i] = 1.25 * (px * cx + pz * cz) / REGION + 0.6 * fbm2(px / 8500, pz / 8500, seed + 13, 6, 0.55);
  }
  const continentAt = (x, z) => {
    const wx = 2600 * fbm2(x / 9000, z / 9000, seed + 11, 4), wz = 2600 * fbm2(x / 9000 + 31, z / 9000 - 17, seed + 12, 4), px = x + wx, pz = z + wz;
    return 1.25 * (px * cx + pz * cz) / REGION + 0.6 * fbm2(px / 8500, pz / 8500, seed + 13, 6, 0.55);
  };
  const cont = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const [x, z] = at(i), fi = (x + REGION / 2) / cs, fk = (z + REGION / 2) / cs, a = Math.min(C - 2, Math.floor(fi)), b = Math.min(C - 2, Math.floor(fk)), u = fi - a, v = fk - b;
    cont[i] = (coarse[b * C + a] * (1 - u) + coarse[b * C + a + 1] * u) * (1 - v) + (coarse[(b + 1) * C + a] * (1 - u) + coarse[(b + 1) * C + a + 1] * u) * v;
    // headlands and coves: finer, warped noise that only matters near the shore (where the field is close to the threshold)
    const wx = 500 * noise2(x / 1400, z / 1400, seed + 14), wz = 500 * noise2(x / 1400 + 7, z / 1400 - 3, seed + 15);
    cont[i] += 0.16 * fbm2((x + wx) / 2600, (z + wz) / 2600, seed + 16, 4, 0.6);
  }
  // strokes: land and sea paint the continent field; rivers cut a guide trench
  const paint = strokes.filter(k => k.kind === 'land' || k.kind === 'sea'), rivers = strokes.filter(k => k.kind === 'river');
  if (paint.length) for (let i = 0; i < N; i++) {
    const [x, z] = at(i);
    for (const k of paint) { const d = polylineDistance(k.points, x, z); if (d < 4000) cont[i] += (k.kind === 'land' ? 0.55 : -0.55) * Math.exp(-((d / 1300) ** 2)); }
  }
  // the land share: the threshold at that quantile of the field
  const sorted = Float32Array.from(cont).sort(), thr = sorted[Math.min(N - 1, Math.floor((1 - s.land) * N))];
  const height = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const [x, z] = at(i), e = cont[i] - thr;
    // land rises gently from the shore; the shelf falls to about 120 m, then the slope
    let h = e > 0 ? 4 + 260 * e : Math.max(-320, -6 + 380 * e - 600 * Math.max(0, -e - 0.25));
    h += 2.5 * noise2(x / 160, z / 160, seed + 21) + 1.2 * noise2(x / 55, z / 55, seed + 22);
    height[i] = h;
  }
  // uplift: plates, kept to the land and the near shore, scaled so the belt reaches the chosen rate somewhere on land
  const rate = 0.8e-3 * Math.max(0.05, s.mountains);
  const spines = strokes.filter(k => k.kind === 'spine').map(k => ({ points: k.points, height: 1.1, width: 2200 }));
  const t = tectonics({ nx, nz, dx, origin: [x0, z0], seed: seed * 13 + 5, plates: 7, rate: 1, width: 2300, warp: 3000, rift: 0.25, background: 0.03, edge: 0 });
  // (smoothed over about a kilometre: where the plate nearest a cell switches at a triple junction the field jumps)
  blur(t.uplift, nx, nz, Math.round(500 / dx)); blur(t.uplift, nx, nz, Math.round(500 / dx));
  const landish = i => smooth(-0.3, 0.12, cont[i] - thr);
  const ridged = (x, z) => { let r = 1 - Math.abs(noise2(x / 3800, z / 3800, seed + 34)); r *= r; return r * 0.7 + 0.3 * (1 - Math.abs(noise2(x / 1700, z / 1700, seed + 35))); };
  let peak = 0; for (let i = 0; i < N; i++) if (cont[i] - thr > 0.05) peak = Math.max(peak, t.uplift[i]);
  const uplift = new Float32Array(N), belt = new Float32Array(N);
  // no belt crosses the land: a range parallel to the coast, a third of the way inland
  const auto = peak < 0.35;
  for (let i = 0; i < N; i++) {
    const [x, z] = at(i);
    // the belt, ridged along its length (peaks and saddles), and a broad swell of hills under the rest of the land
    let u = t.uplift[i] / Math.max(peak, 0.35) * (0.75 + 0.45 * ridged(x, z)) + (0.16 + 0.1 * fbm2(x / 4000, z / 4000, seed + 33, 3)) * smooth(0, 0.12, cont[i] - thr);
    if (auto) { const along = x * cx + z * cz, inland = REGION * 0.18, w = 3000 * (1 + 0.4 * fbm2(x / 6000, z / 6000, seed + 31, 3)); u = Math.max(u, Math.exp(-(((along - inland) / w) ** 2)) * (0.7 + 0.5 * fbm2(x / 5000, z / 5000, seed + 32, 3))); }
    for (const sp of spines) { const d = polylineDistance(sp.points, x, z); if (d < 9000) u += sp.height * Math.exp(-((d / sp.width) ** 2)); }
    // (no taper at the edges: they are not outlets, and a lower strip along them would draw the rivers along the edge)
    const taper = 1;
    belt[i] = Math.max(0, Math.min(1, u));
    // (rifts sink only the sea floor: on land a subsiding rift drowns the big river's valley into a gulf)
    uplift[i] = rate * (cont[i] - thr > -0.05 ? Math.max(0, u) : Math.max(-0.2, u)) * landish(i) * taper;
  }
  // the river from beyond: enters on the landward edge where the land is lowest along it, carrying a catchment's flow
  const inland = []; for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { if (i !== 0 && k !== 0 && i !== nx - 1 && k !== nz - 1) continue; const c = k * nx + i, [x, z] = at(c); if (x * cx + z * cz > REGION * 0.25 && height[c] > 5) inland.push(c); }
  let entry = null;
  if (inland.length) {
    // the edge cell nearest a point picked by the seed along the landward side, moved 75 cells (1.5 km) inside
    const pick = inland[Math.floor((hash2(seed, 41, 5) / 4294967296) * inland.length)];
    const [ex, ez] = at(pick), inx = -Math.sign(Math.abs(ex) > Math.abs(ez) ? ex : 0), inz = -Math.sign(Math.abs(ez) >= Math.abs(ex) ? ez : 0);
    const ix = Math.round((ex + inx * 2500 - x0) / dx - 0.5), iz = Math.round((ez + inz * 2500 - z0) / dx - 0.5);
    entry = { cell: Math.max(0, Math.min(nz - 1, iz)) * nx + Math.max(0, Math.min(nx - 1, ix)), at: [ex + inx * 2500, ez + inz * 2500] };
  }
  // its catchment beyond the region: 1,500 to 5,000 km^2 with the rain
  const rainMm = annualRain(s.rain), catchment = (1500 + 3500 * s.rain) * 1e6;
  // drawn rivers: a trench the water will find, in softer ground
  const soft = new Float32Array(N);
  if (rivers.length) for (let i = 0; i < N; i++) { const [x, z] = at(i); for (const k of rivers) { const d = polylineDistance(k.points, x, z); if (d < 600) { height[i] -= 25 * Math.exp(-((d / 220) ** 2)); soft[i] = Math.max(soft[i], Math.exp(-((d / 300) ** 2))); } } }
  const rockAt = makeRocks(seed);
  return { grid: g, settings: s, strokes, height, uplift, belt, soft, entry, catchment, rainMm, rockAt, theta, latitude: latitudeOf(s.latitude), continentAt, threshold: thr };
}

// erodibility per cell from the rock exposed at each cell's current height (and drawn river trenches softer). The rock
// at a cell depends on its height only through the strata's layer number, so everything else is worked out once
// (rockParts) and each call is a floor and a hash a cell: the same numbers as rockAt, fifty times faster.
export function rockParts(world) {
  const { grid: { nx, nz, dx, origin: [x0, z0] }, belt, settings } = world, seed = settings.seed | 0, N = nx * nz;
  const fixed = new Int8Array(N).fill(-1), datum = new Float64Array(N), jit = new Float64Array(N);
  const dip = hash2(seed, 3, 77) / 4294967296 * Math.PI * 2, dipK = 0.012 + 0.02 * (hash2(seed, 5, 91) / 4294967296);
  for (let i = 0; i < N; i++) {
    const x = x0 + ((i % nx) + 0.5) * dx, z = z0 + (Math.floor(i / nx) + 0.5) * dx;
    if (belt[i] > 0.78) { fixed[i] = 4; continue; }
    if (belt[i] > 0.55) { fixed[i] = 6; continue; }
    if (fbm2(x / 3500, z / 3500, seed + 900, 3) > 0.42) { fixed[i] = 5; continue; }
    datum[i] = 80 * fbm2(x / 6000, z / 6000, seed + 901, 3) + dipK * (x * Math.cos(dip) + z * Math.sin(dip));
    jit[i] = 0.35 * noise2(x / 2500, z / 2500, seed + 902);
  }
  return { fixed, datum, jit, seed };
}
const KS = HARDNESS.map(h => erodibilityOf(h));
export function erodibility(world, height, out, parts = null) {
  const R = parts ?? (world.rockParts ??= rockParts(world)), { soft } = world;
  for (let i = 0; i < height.length; i++) {
    let r = R.fixed[i];
    if (r < 0) { const layer = Math.floor((height[i] - R.datum[i]) / 70 + R.jit[i]), q = hash2(layer, 11, R.seed) % 10; r = q < 4 ? 1 : q < 7 ? 2 : 3; }
    out[i] = KS[r] * (1 + 1.5 * soft[i]);
  }
  return out;
}

// Beyond the region: the land and sea run on to the horizon. A coarse grid twelve times the region's size (480 m cells):
// inside the region, the region's own heights averaged (the pack's once there is one); outside, the same continent carried
// on (its coast continues past the edges) with rolling hills on land and a sloping sea floor, blended out from the region's
// edge over a few kilometres so the two meet without a seam.
export function outerWorld(world, pack = null, n = 512) {
  const size = REGION * 12, dx = size / n, out = new Float32Array(n * n), seed = world.settings.seed | 0, half = REGION / 2;
  const g = world.grid, src = pack ? pack.height : world.height;
  const regionAt = (x, z) => {
    // the mean of the region's cells under a 480 m outer cell
    const r = Math.max(1, Math.round(dx / g.dx / 2)), ci = Math.floor((x - g.origin[0]) / g.dx), ck = Math.floor((z - g.origin[1]) / g.dx); let s = 0, c = 0;
    for (let b = -r; b < r; b += 2) for (let a = -r; a < r; a += 2) { const i = Math.min(g.nx - 1, Math.max(0, ci + a)), k = Math.min(g.nz - 1, Math.max(0, ck + b)); s += src[k * g.nx + i]; c++; }
    return s / c;
  };
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    const x = -size / 2 + (i + 0.5) * dx, z = -size / 2 + (k + 0.5) * dx, e = world.continentAt(x, z) - world.threshold;
    const hills = 90 + 260 * Math.max(0, fbm2(x / 9000, z / 9000, seed + 81, 5)) + 140 * fbm2(x / 3000, z / 3000, seed + 82, 4);
    const far = e > 0 ? 3 + hills * smooth(0, 0.08, e) : Math.max(-900, -40 + 900 * e - 400 * Math.max(0, -e - 0.4));
    const d = Math.max(Math.abs(x), Math.abs(z)) - half;
    out[k * n + i] = d < 0 ? regionAt(x, z) : far;
  }
  // the seam: blurred over a band either side of the region's edge (a clamped edge stretched outward would streak), the
  // inside of the region kept as it is
  const band = new Float32Array(n * n);
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const x = -size / 2 + (i + 0.5) * dx, z = -size / 2 + (k + 0.5) * dx, d = Math.max(Math.abs(x), Math.abs(z)) - half; band[k * n + i] = d < -2 * dx ? 0 : smooth(6000, 0, Math.abs(d)); }
  const tmp = new Float32Array(n * n);
  for (let it = 0; it < 6; it++) {
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let a = -2; a <= 2; a++) { const ii = Math.min(n - 1, Math.max(0, i + a)); s += out[k * n + ii]; c++; } tmp[k * n + i] = s / c; }
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let b = -2; b <= 2; b++) { const kk = Math.min(n - 1, Math.max(0, k + b)); s += tmp[kk * n + i]; c++; } const c0 = k * n + i; out[c0] += (s / c - out[c0]) * band[c0]; }
  }
  // lakes that reach the region's edge go on past it (render/water.js carries their surface out too): beyond the edge,
  // next to an edge cell of lake, the far land is held just under the lake's level for 600 m, then rises as its far shore
  if (pack) {
    const gl = pack.grid, W = pack.fields.water, levelOf = new Map();
    for (const l of pack.lakes) levelOf.set(l.id, l.level);
    const lakeAtEdge = (x, z) => {
      const i = Math.min(gl.nx - 1, Math.max(0, Math.floor((x - gl.origin[0]) / gl.dx))), k = Math.min(gl.nz - 1, Math.max(0, Math.floor((z - gl.origin[1]) / gl.dx)));
      if (W[k * gl.nx + i] !== 2) return null;
      // its level: the nearest lake ring's
      let best = null, bd = 1e18; for (const l of pack.lakes) for (let q = 0; q < l.ring.length; q += 8) { const d = (l.ring[q] - x) ** 2 + (l.ring[q + 1] - z) ** 2; if (d < bd) { bd = d; best = l.level; } }
      return best;
    };
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      const x = -size / 2 + (i + 0.5) * dx, z = -size / 2 + (k + 0.5) * dx, d = Math.max(Math.abs(x), Math.abs(z)) - half;
      if (d <= 0 || d > 3500) continue;
      const lv = lakeAtEdge(Math.max(-half, Math.min(half, x)), Math.max(-half, Math.min(half, z)));
      if (lv == null) continue;
      out[k * n + i] = Math.min(out[k * n + i], lv - 1.5 + Math.max(0, d - 600) * 0.06);
    }
  }
  return { nx: n, nz: n, dx, origin: [-size / 2, -size / 2], height: out };
}
