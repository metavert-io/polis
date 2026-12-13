// The ground's fine detail, added on top of the pack's 20 m heights near the camera (down to about a metre), and the
// sampling both sides share: Catmull-Rom over the grid, then fBm whose strength follows the ground (rough on steep rock,
// almost none on alluvium and none under water). render/detail.js is the TSL twin: what is drawn is what heightAt returns.
import { fbm2 } from './noise.js';

export const DETAIL_SEED = 4242;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Catmull-Rom over a grid (cell centres), clamped at the edges
export function sampleCR(arr, grid, x, z) {
  const { nx, nz, dx, origin } = grid, fx = (x - origin[0]) / dx - 0.5, fz = (z - origin[1]) / dx - 0.5;
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const w = t => [((-t + 2) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((-3 * t + 4) * t + 1) * t / 2, (t - 1) * t * t / 2];
  const wx = w(tx), wz = w(tz); let s = 0;
  for (let b = 0; b < 4; b++) { const k = Math.min(nz - 1, Math.max(0, iz - 1 + b)); let r = 0; for (let a = 0; a < 4; a++) r += wx[a] * arr[k * nx + Math.min(nx - 1, Math.max(0, ix - 1 + a))]; s += wz[b] * r; }
  return s;
}
export function sampleBL(arr, grid, x, z) {
  const { nx, nz, dx, origin } = grid, fx = Math.min(nx - 1.001, Math.max(0, (x - origin[0]) / dx - 0.5)), fz = Math.min(nz - 1.001, Math.max(0, (z - origin[1]) / dx - 0.5));
  const i = Math.floor(fx), k = Math.floor(fz), u = fx - i, v = fz - k, c = k * nx + i;
  return (arr[c] * (1 - u) + arr[c + 1] * u) * (1 - v) + (arr[c + nx] * (1 - u) + arr[c + nx + 1] * u) * v;
}
// how strong the detail is: rough where steep, smooth on sediment, nothing on water
export const detailAmp = (slope, alluvium, wet) => (0.35 + 5.5 * smooth(0.12, 0.8, slope)) * (1 - 0.85 * smooth(0.3, 2.5, alluvium)) * (1 - wet);
export const detailNoise = (x, z) => fbm2(x / 170, z / 170, DETAIL_SEED, 5) + 0.18 * fbm2(x / 23, z / 23, DETAIL_SEED + 9, 2);
