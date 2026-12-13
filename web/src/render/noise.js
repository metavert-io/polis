// The TSL twin of world/noise.js: the same integer hash and gradient noise on the GPU, so what the shaders draw (the ground's
// fine detail) is what world.heightAt says on the CPU.
import { Fn, float, int, uint, vec2, vec3, floor, cos, sin, mix } from 'three/tsl';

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

// noise2 and its gradient in one evaluation: vec3(value, d/dx, d/dz) (the same value as noise2; the gradient analytic, so a
// normal costs one evaluation instead of four)
export const noise2d = Fn(([x, z, seed]) => {
  const fx0 = floor(x), fz0 = floor(z), ix = int(fx0), iz = int(fz0), fx = x.sub(fx0), fz = z.sub(fz0), u = fade(fx), v = fade(fz);
  const du = fx.mul(fx).mul(fx.sub(1)).mul(fx.sub(1)).mul(30), dv = fz.mul(fz).mul(fz.sub(1)).mul(fz.sub(1)).mul(30);
  const s = int(seed);
  const g = h => { const a = float(h.bitAnd(uint(1023))).div(1024).mul(Math.PI * 2); return vec2(cos(a), sin(a)); };
  const ga = g(hash2(ix, iz, s)), gb = g(hash2(ix.add(1), iz, s)), gc = g(hash2(ix, iz.add(1), s)), gd = g(hash2(ix.add(1), iz.add(1), s));
  const a = ga.x.mul(fx).add(ga.y.mul(fz)), b = gb.x.mul(fx.sub(1)).add(gb.y.mul(fz)), c = gc.x.mul(fx).add(gc.y.mul(fz.sub(1))), d = gd.x.mul(fx.sub(1)).add(gd.y.mul(fz.sub(1)));
  const k = a.sub(b).sub(c).add(d);
  const value = mix(mix(a, b, u), mix(c, d, u), v);
  const gk = ga.sub(gb).sub(gc).add(gd);
  const grad = ga.add(gb.sub(ga).mul(u)).add(gc.sub(ga).mul(v)).add(gk.mul(u.mul(v))).add(vec2(du.mul(b.sub(a).add(k.mul(v))), dv.mul(c.sub(a).add(k.mul(u)))));
  return vec3(value, grad.x, grad.y).mul(1.41);
});
// fbm2 with its gradient (vec3(value, d/dx, d/dz) in the units of x and z)
export function fbm2d(x, z, seed, octaves = 5, gain = 0.5, lac = 2.03) {
  let s = vec3(0), a = 1, n = 0, f = 1;
  for (let o = 0; o < octaves; o++) { const q = noise2d(x.mul(f).add(o * 17.3), z.mul(f).sub(o * 9.1), int(seed).add(o * 101)); s = s.add(q.mul(vec3(a, a * f, a * f))); n += a; a *= gain; f *= lac; }
  return s.div(n);
}
// the octaves o0..o1-1 of fbm2d, as their share of the whole (octaves `of` in all): fine octaves can be left out far off
export function fbm2dPart(x, z, seed, o0, o1, of, gain = 0.5, lac = 2.03) {
  let s = vec3(0), n = 0; const amp = o => gain ** o, fr = o => lac ** o;
  for (let o = 0; o < of; o++) n += amp(o);
  for (let o = o0; o < o1; o++) { const a = amp(o), f = fr(o), q = noise2d(x.mul(f).add(o * 17.3), z.mul(f).sub(o * 9.1), int(seed).add(o * 101)); s = s.add(q.mul(vec3(a, a * f, a * f))); }
  return s.div(n);
}
