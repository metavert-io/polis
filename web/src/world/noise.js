// Gradient noise on the CPU, from an integer hash (no tables), so the page's shaders can compute the very same values
// (render/noise.js is its TSL twin). noise2 is in about [-1, 1]; fbm2 sums octaves.
export function hash2(ix, iz, seed) {
  let h = (Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0; h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0; h = (h ^ (h >>> 16)) >>> 0;
  return h;
}
const grad = (h, x, z) => { const a = (h & 1023) / 1024 * Math.PI * 2; return Math.cos(a) * x + Math.sin(a) * z; };
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
export function noise2(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fade(fx), v = fade(fz);
  const a = grad(hash2(ix, iz, seed), fx, fz), b = grad(hash2(ix + 1, iz, seed), fx - 1, fz), c = grad(hash2(ix, iz + 1, seed), fx, fz - 1), d = grad(hash2(ix + 1, iz + 1, seed), fx - 1, fz - 1);
  return 1.41 * ((a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v);
}
export function fbm2(x, z, seed = 0, octaves = 5, gain = 0.5, lac = 2.03) {
  let s = 0, a = 1, n = 0, f = 1;
  for (let o = 0; o < octaves; o++) { s += a * noise2(x * f + o * 17.3, z * f - o * 9.1, seed + o * 101); n += a; a *= gain; f *= lac; }
  return s / n;
}
// ridged: sharp crests where the noise crosses zero
export function ridged2(x, z, seed = 0, octaves = 5) {
  let s = 0, a = 1, n = 0, f = 1, w = 1;
  for (let o = 0; o < octaves; o++) { let r = 1 - Math.abs(noise2(x * f, z * f, seed + o * 131)); r *= r * w; w = Math.min(1, r * 2); s += a * r; n += a; a *= 0.5; f *= 2.07; }
  return s / n;
}
