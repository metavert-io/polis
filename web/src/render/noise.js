// The TSL twin of world/noise.js: the same integer hash and gradient noise on the GPU, so what the shaders draw (the ground's
// fine detail) is what world.heightAt says on the CPU.
import { Fn, float, int, uint, vec2, floor, cos, sin, mix } from 'three/tsl';

const hash2 = (ix, iz, seed) => {
  let h = uint(ix).mul(uint(0x27d4eb2d)).bitXor(uint(iz).mul(uint(0x165667b1))).bitXor(uint(seed).mul(uint(0x9e3779b1)));
  h = h.bitXor(h.shiftRight(uint(15))).mul(uint(0x85ebca6b));
  h = h.bitXor(h.shiftRight(uint(13))).mul(uint(0xc2b2ae35));
  return h.bitXor(h.shiftRight(uint(16)));
};
const grad = (h, x, z) => { const a = float(h.bitAnd(uint(1023))).div(1024).mul(Math.PI * 2); return cos(a).mul(x).add(sin(a).mul(z)); };
const fade = t => t.mul(t).mul(t).mul(t.mul(t.mul(6).sub(15)).add(10));

export const noise2 = Fn(([x, z, seed]) => {
  const fx0 = floor(x), fz0 = floor(z), ix = int(fx0), iz = int(fz0), fx = x.sub(fx0), fz = z.sub(fz0), u = fade(fx), v = fade(fz);
  const s = int(seed);
  const a = grad(hash2(ix, iz, s), fx, fz), b = grad(hash2(ix.add(1), iz, s), fx.sub(1), fz);
  const c = grad(hash2(ix, iz.add(1), s), fx, fz.sub(1)), d = grad(hash2(ix.add(1), iz.add(1), s), fx.sub(1), fz.sub(1));
  return mix(mix(a, b, u), mix(c, d, u), v).mul(1.41);
});

// fbm2 with the same octave offsets, gain and lacunarity as the CPU version (octaves fixed at build time)
export function fbm2(x, z, seed, octaves = 5, gain = 0.5, lac = 2.03) {
  let s = float(0), a = 1, n = 0, f = 1;
  for (let o = 0; o < octaves; o++) { s = s.add(noise2(x.mul(f).add(o * 17.3), z.mul(f).sub(o * 9.1), int(seed).add(o * 101)).mul(a)); n += a; a *= gain; f *= lac; }
  return s.div(n);
}
