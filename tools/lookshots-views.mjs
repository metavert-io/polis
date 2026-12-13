// The views tools/lookshots.mjs shoots (page JS returning [position, target, walk?]), for other tools to reuse.
import { VIEWS as VL } from './viewlib.mjs';
// (each: page JS returning [position, target, walk?]; the river's views from the main river's reach through the town)
const riverAt = `const pk = __pack(), r = pk.rivers.find(v => v.id === pk.flood.river), n = r.points.length / 3, P = k => [r.points[k * 3], r.points[k * 3 + 1], r.points[k * 3 + 2]];
  const near = (x, z) => { let bk = 0, bd = 1e18; for (let k = 0; k < n; k++) { const d = (r.points[k * 3] - x) ** 2 + (r.points[k * 3 + 2] - z) ** 2; if (d < bd) { bd = d; bk = k; } } return bk; };`;
export const LOOK = {
  landing: null,
  'field-mid': `(() => { const c = __city.focus().centre, x = c[0] + 1500, z = c[1] + 2600, g = __world.heightAt(x, z); return [[x, g + 120, z], [x + 420, __world.heightAt(x + 420, z - 160), z - 160]]; })()`,
  'field-close': `(() => { const c = __city.focus().centre, x = c[0] + 1500, z = c[1] + 2600, g = __world.heightAt(x, z); return [[x, g + 1.7, z], [x + 60, __world.heightAt(x + 60, z - 25) + 0.3, z - 25], true]; })()`,
  // (on the bank, a metre and a half up at its edge, looking across and a little downstream: the far bank, its waterline)
  'river-bank': `(() => { ${riverAt} const k = near(-5700, 1000), a = P(k), b = P(Math.min(n - 1, k + 6)), tx = b[0] - a[0], tz = b[2] - a[2], tl = Math.hypot(tx, tz), w = r.width[k] / 2 + 3; const x = a[0] - tz / tl * w, z = a[2] + tx / tl * w; return [[x, __world.heightAt(x, z) + 1.6, z], [a[0] + tz / tl * w * 1.2 + tx / tl * 60, a[1] + 1, a[2] - tx / tl * w * 1.2 + tz / tl * 60], true]; })()`,
  // (on the old bridge, at its parapet, looking downstream)
  'river-bridge': `(() => { ${riverAt} const k = near(-5692, 915), a = P(k), b = P(Math.min(n - 1, k + 8)); return [[a[0], a[1] + 12, a[2]], [b[0], b[1] - 1, b[2]]]; })()`,
  // (the old bridge's arches from the bank downstream: white water round its piers)
  'river-piers': `(() => { const b = __city.plan.bridgeSites.reduce((m, q) => (q.year < m.year ? q : m)), mx = (b.a[0] + b.b[0]) / 2, mz = (b.a[1] + b.b[1]) / 2, dx = b.b[0] - b.a[0], dz = b.b[1] - b.a[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l;
    const cands = [[mx + nx * 70 + dx / l * 30, mz + nz * 70 + dz / l * 30], [mx - nx * 70 + dx / l * 30, mz - nz * 70 + dz / l * 30]], c = cands.sort((p, q) => __world.heightAt(q[0], q[1]) - __world.heightAt(p[0], p[1]))[0];
    return [[c[0], Math.max(__world.heightAt(c[0], c[1]), 0.5) + 6, c[1]], [mx, Math.max(__world.heightAt(mx, mz), 0), mz]]; })()`,
  'river-air': `(() => { ${riverAt} const k = near(-5800, 700), a = P(k), b = P(Math.min(n - 1, k + 10)); return [[a[0] - 260, a[1] + 140, a[2] + 160], [b[0], b[1], b[2]]]; })()`,
  street: VL.street, 'city-air': VL['city-air'], 'city-low': VL['city-low'],
};
