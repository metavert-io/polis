// From the end of deep time to the world pack: climate at full resolution, the
// rivers and lakes (Daedala's hydrology), the river channels carved into the ground, biomes, vegetation, soil, rock, the
// distance fields, the 100-year flood's reach, and harbour shelter. Plain JS (page worker and Node).
import { climate as runClimate, biomes as classify, BIOMES, seaTempAt } from 'daedala/solvers/climate';
import { hydrology, contours, distance } from 'daedala/solvers/hydrology';
import { ROCKS, HARDNESS } from './seed.js';
import { fbm2, noise2 } from './noise.js';
import { encode } from './params.js';

const YEAR = 3.15576e7;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function buildPack(world, end, onStep = () => {}) {
  const { grid, settings: s } = world, { nx, nz, dx } = grid, [x0, z0] = grid.origin, N = nx * nz, seed = s.seed | 0;
  const X = i => x0 + ((i % nx) + 0.5) * dx, Z = i => z0 + (Math.floor(i / nx) + 0.5) * dx;
  const height = Float32Array.from(end.height);
  onStep('climate');
  // climate on a quarter grid (the model is smooth), interpolated; temperature per cell from its height
  const C = nx / 4, hc = new Float32Array(C * C);
  for (let b = 0; b < C; b++) for (let a = 0; a < C; a++) { let m = 0; for (let q = 0; q < 4; q++) for (let p = 0; p < 4; p++) m += Math.max(0, height[(b * 4 + q) * nx + a * 4 + p]); hc[b * C + a] = m / 16; }
  const wind = s.wind * Math.PI / 180;
  const cl = runClimate({ nx: C, nz: C, dx: dx * 4, height: hc, wind: [Math.cos(wind) * 10, Math.sin(wind) * 10], latitude: world.latitude, annual: world.rainMm, tauC: 500, tauF: 500, Cw: 0.0028, wetFraction: 0.3 });
  const up = (src, i) => { const fi = ((i % nx) + 0.5) / 4 - 0.5, fk = (Math.floor(i / nx) + 0.5) / 4 - 0.5, a = Math.max(0, Math.min(C - 2, Math.floor(fi))), b = Math.max(0, Math.min(C - 2, Math.floor(fk))), u = Math.max(0, Math.min(1, fi - a)), v = Math.max(0, Math.min(1, fk - b)); return (src[b * C + a] * (1 - u) + src[b * C + a + 1] * u) * (1 - v) + (src[(b + 1) * C + a] * (1 - u) + src[(b + 1) * C + a + 1] * u) * v; };
  const rain = new Float32Array(N), temperature = new Float32Array(N), T0 = seaTempAt(world.latitude);
  for (let i = 0; i < N; i++) { rain[i] = Math.max(world.rainMm * 0.33, up(cl.rain, i)); temperature[i] = T0 - 6.5 * Math.max(0, height[i]) / 1000; }

  onStep('rivers and lakes');
  const runoff = 0.5, inflowQ = world.entry ? world.catchment * (world.rainMm / 1000) * 0.55 / YEAR : 0;
  const hy = hydrology({ nx, nz, dx, origin: grid.origin, height, seaLevel: 0, rain, runoff, edges: false, minQ: 0.5, minLakeDepth: 0.5, smooth: 2, inflows: world.entry ? [{ cell: world.entry.cell, Q: inflowQ }] : [] });
  // the sea: below 0 and joined to the region's open water (an inland hollow below sea level is a lake, not sea)
  const sea = new Uint8Array(N); {
    const stack = []; for (let i = 0; i < N; i++) { const x = i % nx, z = (i - x) / nx; if ((x === 0 || z === 0 || x === nx - 1 || z === nz - 1) && height[i] < 0) { sea[i] = 1; stack.push(i); } }
    // (no sea at the edge: the deepest cell below 0)
    if (!stack.length) { let lo = 0; for (let i = 0; i < N; i++) if (height[i] < height[lo]) lo = i; if (height[lo] < 0) { sea[lo] = 1; stack.push(lo); } }
    while (stack.length) { const c = stack.pop(), x = c % nx, z = (c - x) / nx; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + a, zz = z + b; if (xx < 0 || zz < 0 || xx >= nx || zz >= nz) continue; const j = zz * nx + xx; if (!sea[j] && height[j] < 0) { sea[j] = 1; stack.push(j); } } }
  }
  // hollows below the sea that it does not reach (behind a bar or a levee): filled to just above it, as a marsh would be
  for (let i = 0; i < N; i++) if (!sea[i] && height[i] < 0.2 && hy.lakeLabel[i] < 0) height[i] = 0.2 + 0.3 * Math.max(0, noise2(X(i) / 80, Z(i) / 80, seed + 63));
  // rivers: water surface a quarter of the depth below the banks; the channel carved into the ground across its width
  const water = new Uint8Array(N), riverMask = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (sea[i]) water[i] = 1; else if (hy.lakeLabel[i] >= 0) water[i] = 2;
  const rivers = [];
  for (const r of hy.rivers) {
    const n = r.P.length, P = new Float32Array(n * 3), Q = new Float32Array(n), W = new Float32Array(n), D = new Float32Array(n);
    for (let k = 0; k < n; k++) { P[k * 3] = r.P[k][0]; P[k * 3 + 1] = r.P[k][1] - 0.25 * r.depth[k]; P[k * 3 + 2] = r.P[k][2]; Q[k] = r.Q[k]; W[k] = r.width[k]; D[k] = r.depth[k]; }
    // never above the sea at its mouth, never rising downstream
    for (let k = 1; k < n; k++) P[k * 3 + 1] = Math.min(P[k * 3 + 1], P[(k - 1) * 3 + 1]);
    if (r.mouth === 'sea') for (let k = 0; k < n; k++) P[k * 3 + 1] = Math.max(P[k * 3 + 1], 0.05);
    rivers.push({ id: r.id, order: r.order, to: r.to, mouth: r.mouth, points: P, Q, width: W, depth: D, length: r.length });
  }
  carveChannels(rivers, { nx, nz, dx, x0, z0, height, water, riverMask });
  onStep('soil, rock and plants');
  // slope
  const slope = new Float32Array(N);
  for (let i = 0; i < N; i++) { const x = i % nx, z = (i - x) / nx, h = (a, b) => height[Math.min(nz - 1, Math.max(0, b)) * nx + Math.min(nx - 1, Math.max(0, a))]; slope[i] = Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / (2 * dx); }
  // distances
  const land = Uint8Array.from(sea, v => (v ? 0 : 1)), seaMask = sea;
  const toSea = distance({ nx, nz, dx, mask: seaMask }), toLand = distance({ nx, nz, dx, mask: land });
  const coastDist = new Float32Array(N); for (let i = 0; i < N; i++) coastDist[i] = sea[i] ? -toLand[i] + dx / 2 : toSea[i] - dx / 2;
  const riverDist = distance({ nx, nz, dx, mask: riverMask });
  // rock at the surface, and alluvium
  const alluvium = Float32Array.from(end.alluvium), geology = new Uint8Array(N), hardness = new Float32Array(N);
  for (let i = 0; i < N; i++) { const g = alluvium[i] > 1.5 || water[i] === 3 ? 0 : world.rockAt(X(i), Z(i), height[i], world.belt[i]); geology[i] = g; hardness[i] = HARDNESS[g]; }
  // shore: beaches where soft ground or sediment meets gentle water; cliffs keep their rock
  const beach = new Float32Array(N), marsh = new Float32Array(N), discharge = hy.discharge;
  for (let i = 0; i < N; i++) {
    if (water[i]) continue;
    const c = coastDist[i], h = height[i], soft = hardness[i] < 0.6 || alluvium[i] > 0.5;
    beach[i] = c < 45 + 25 * noise2(X(i) / 300, Z(i) / 300, seed + 61) && h < 6 && slope[i] < 0.12 && soft ? 1 : 0;
    // marsh: flat, low and wet ground: river mouths, lake shores, the back of beaches on the floodplain
    const wetness = smooth(2.5, 0.3, h) * smooth(0.02, 0.004, slope[i]) * (riverDist[i] < 400 || alluvium[i] > 2 ? 1 : 0.3);
    marsh[i] = wetness > 0.55 && !beach[i] && noise2(X(i) / 600, Z(i) / 600, seed + 62) > -0.2 ? 1 : 0;
  }
  const biome = classify({ temperature, rain, slope, height, water, beach, wet: marsh, seaLevel: 0 });
  // vegetation: tree cover by biome, thinned on steep or thin soil and in patches (clearings, meadows)
  const CANOPY = [0, 0, 0.05, 0.06, 0.8, 0.82, 0.78, 0.95, 0.18, 0.04, 0.03, 0, 0];
  const vegetation = new Float32Array(N), fertility = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const b = biome[i], x = X(i), z = Z(i), patch = smooth(-0.35, 0.25, fbm2(x / 900, z / 900, seed + 71, 4));
    vegetation[i] = CANOPY[b] * patch * smooth(1.3, 0.7, slope[i]) * (b === 3 || b === 8 ? 0.6 + 0.8 * Math.max(0, fbm2(x / 400, z / 400, seed + 72, 3)) : 1);
    // farmland: deep soil or alluvium, flat, enough rain, warm enough
    fertility[i] = water[i] || b === 1 ? 0 : Math.min(1, (0.35 + 0.45 * smooth(0, 3, alluvium[i]) + 0.2 * (1 - hardness[i])) * smooth(0.2, 0.03, slope[i]) * smooth(350, 700, rain[i]) * smooth(0, 6, temperature[i]) * (marsh[i] ? 0.4 : 1));
  }
  onStep('flood reach');
  // the 100-year flood: the river's stage rises above its banks by about 1.6 bankfull depths x ((Q100 / Qbf)^0.4 - 1) and spreads
  // over the ground that drains to it and stands less than that above it (height above the nearest drainage); a storm surge
  // of 1.5 m on the low coast
  const flood100 = new Float32Array(N), Q100of = q => 12 * Math.pow(Math.max(q, 0.01), 0.92);
  const isRiver = i => riverMask[i] && discharge[i] >= 0.5;
  for (let i = 0; i < N; i++) {
    if (water[i]) continue;
    let c = i, steps = 0; while (c >= 0 && !isRiver(c) && !sea[c] && steps++ < 120) c = hy.receiver[c];
    if (c >= 0 && isRiver(c)) {
      const q = discharge[c], qbf = 4 * q, dbf = 0.35 * Math.pow(qbf, 0.4), over = 1.6 * dbf * (Math.pow(Q100of(q) / qbf, 0.4) - 1), bank = hy.route[c];
      const hand = height[i] - bank, depth = over - hand;
      if (depth > 0 && Math.hypot(X(i) - X(c), Z(i) - Z(c)) < 40 * Math.sqrt(q) + 200) flood100[i] = depth;
    }
    if (coastDist[i] < 1500 && height[i] < 1.5) flood100[i] = Math.max(flood100[i], 1.5 - height[i]);
  }
  // shelter: on sea cells, the share of 24 directions in which land lies within 6 km (harbour water is ringed by land)
  const shelter = new Float32Array(N), S = 4, cs = dx * S, CN = nx / S;
  for (let b = 0; b < CN; b++) for (let a = 0; a < CN; a++) {
    const i0 = (b * S + S / 2) * nx + a * S + S / 2; if (!sea[i0]) continue;
    let blocked = 0;
    for (let d = 0; d < 24; d++) { const ang = d / 24 * Math.PI * 2, cx = Math.cos(ang), cz = Math.sin(ang); for (let t = cs; t < 6000; t += cs) { const x = X(i0) + cx * t, z = Z(i0) + cz * t, ii = Math.floor((x - x0) / dx), kk = Math.floor((z - z0) / dx); if (ii < 0 || kk < 0 || ii >= nx || kk >= nz) break; if (!sea[kk * nx + ii]) { blocked++; break; } } }
    const v = smooth(0.35, 0.85, blocked / 24);
    for (let q = 0; q < S; q++) for (let p = 0; p < S; p++) { const c = (b * S + q) * nx + a * S + p; if (sea[c]) shelter[c] = v; }
  }
  onStep('outlines');
  const coast = contours({ nx, nz, dx, origin: grid.origin, values: Float32Array.from(height, (h, i) => (sea[i] ? Math.min(h, -0.01) : Math.max(h, 0.01))), level: 0 }).filter(l => l.points.length > 6).map(l => ({ closed: l.closed, points: Float32Array.from(l.points.flat()) }));
  const lakes = hy.lakes.map(l => ({ id: l.id, level: l.level, area: l.area, maxDepth: l.maxDepth, ring: Float32Array.from(l.ring.flat()), outlet: l.outlet }));
  // the main river: the reach carrying the most water at its lowest point (the one from beyond the region, if any)
  let main = -1, qm = 0; for (const r of rivers) { const q = r.Q[r.Q.length - 1]; if (q > qm) { qm = q; main = r.id; } }
  const pack = {
    version: 1, code: encode(s, world.strokes), settings: s, grid: { nx, nz, dx, origin: grid.origin.slice() }, seaLevel: 0, height,
    fields: { water, slope, rain, temperature, biome, vegetation, fertility, hardness, geology, alluvium, coastDist, riverDist, discharge, flood100, shelter },
    rivers, lakes, coast,
    climate: { latitude: world.latitude, wind: [Math.cos(wind), Math.sin(wind)], windSpeed: 8, seaTemp: T0, lapse: 6.5, snowline: cl.snowline },
    flood: { q100: Q100of(qm), qMean: qm, river: main },
    biomes: BIOMES, rocks: ROCKS,
    deepTime: { years: end.years, seaShift: end.seaShift },
  };
  return pack;
}

// carve each river's channel into the ground: a parabolic bed `depth` below the water across the width; marks river cells
function carveChannels(rivers, { nx, nz, dx, x0, z0, height, water, riverMask }) {
  for (const r of rivers) {
    const P = r.points, n = P.length / 3;
    for (let k = 0; k + 1 < n; k++) {
      const ax = P[k * 3], az = P[k * 3 + 2], bx = P[k * 3 + 3], bz = P[k * 3 + 5], half = Math.max(r.width[k], r.width[k + 1]) / 2;
      const reach = Math.max(half, dx * 0.75);
      const i0 = Math.floor((Math.min(ax, bx) - reach - x0) / dx), i1 = Math.ceil((Math.max(ax, bx) + reach - x0) / dx), k0 = Math.floor((Math.min(az, bz) - reach - z0) / dx), k1 = Math.ceil((Math.max(az, bz) + reach - z0) / dx);
      const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
      for (let kk = Math.max(0, k0); kk <= Math.min(nz - 1, k1); kk++) for (let ii = Math.max(0, i0); ii <= Math.min(nx - 1, i1); ii++) {
        const x = x0 + (ii + 0.5) * dx, z = z0 + (kk + 0.5) * dx, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
        const d = Math.hypot(x - ax - ex * t, z - az - ez * t); if (d > reach) continue;
        const c = kk * nx + ii, y = P[k * 3 + 1] + (P[k * 3 + 4] - P[k * 3 + 1]) * t, dep = r.depth[k] + (r.depth[k + 1] - r.depth[k]) * t;
        const u = Math.min(1, d / Math.max(half, 1)), bed = y - dep * (1 - u * u);
        if (d <= Math.max(half, dx * 0.5)) { riverMask[c] = 1; if (!water[c]) water[c] = 3; }
        height[c] = Math.min(height[c], d <= half ? bed : y + (d - half) * 0.3);
      }
    }
  }
}
