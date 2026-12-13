// Deep time's climate update, as a plain function (the page runs it in a worker, world/climate.worker.js; a bake in
// line): from the heights read back and the sea level, the rain relative to the background at full resolution (the
// climate model on a coarse grid: rain on the windward side, a dry lee) with the river from beyond added at its entry,
// and the erodibility of the rock exposed at each cell's height. The same numbers wherever it runs.
import { climate as runClimate } from 'daedala/solvers/climate';
import { erodibility } from './seed.js';

export const CLIMATE_RES = 256;
export function climateFields(world, h, sea) {
  const { grid: { nx, nz, dx }, settings: s } = world, N = nx * nz, C = CLIMATE_RES, r = nx / C, hc = new Float32Array(C * C), wind = s.wind * Math.PI / 180;
  for (let b = 0; b < C; b++) for (let a = 0; a < C; a++) { let m = 0; for (let q = 0; q < r; q++) for (let p = 0; p < r; p++) m += h[(b * r + q) * nx + a * r + p]; hc[b * C + a] = m / (r * r) - sea; }
  const c = runClimate({ nx: C, nz: C, dx: dx * r, height: hc, wind: [Math.cos(wind) * 10, Math.sin(wind) * 10], latitude: world.latitude, annual: world.rainMm, tauC: 500, tauF: 500, Cw: 0.0028, wetFraction: 0.3 });
  const rel = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const fi = ((i % nx) + 0.5) / r - 0.5, fk = (Math.floor(i / nx) + 0.5) / r - 0.5, a = Math.max(0, Math.min(C - 2, Math.floor(fi))), b = Math.max(0, Math.min(C - 2, Math.floor(fk))), u = Math.max(0, Math.min(1, fi - a)), v = Math.max(0, Math.min(1, fk - b));
    const mm = (c.rain[b * C + a] * (1 - u) + c.rain[b * C + a + 1] * u) * (1 - v) + (c.rain[(b + 1) * C + a] * (1 - u) + c.rain[(b + 1) * C + a + 1] * u) * v;
    // (never below a third of the background: even the driest lee gets showers from other winds)
    rel[i] = Math.max(0.33, Math.min(4, mm / world.rainMm));
  }
  if (world.entry) rel[world.entry.cell] += world.catchment / (dx * dx);
  return { rel, er: erodibility(world, h, new Float32Array(N)) };
}
// what a worker needs of the world (seed.js's): no functions, the arrays copied
export const workerWorld = w => ({ grid: w.grid, settings: { ...w.settings }, belt: w.belt, soft: w.soft, entry: w.entry, catchment: w.catchment, rainMm: w.rainMm, latitude: w.latitude });
