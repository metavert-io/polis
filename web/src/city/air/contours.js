// The noise contours drawn on the ground while the noise overlay is shown: Lden 55, 60, 65 (the loud contour: no new
// homes inside it) and 70 dB for the decade, as coloured bands laid on the ground (marching squares on the decade's
// grid), one mesh made again only when the decade changes.
import * as THREE from 'three/webgpu';
import { attribute, vec3, positionLocal, cameraPosition, length, clamp } from 'three/tsl';

export const LEVELS = [[55, [1.0, 0.85, 0.2]], [60, [1.0, 0.55, 0.1]], [65, [0.95, 0.12, 0.08]], [70, [0.55, 0.0, 0.1]]];
// iso-lines of a grid at a level: [[x0, z0, x1, z1]...]
export function isolines(G, level) {
  const out = [], { nx, nz, dx, origin, data } = G, v = (i, k) => { const x = data[k * nx + i]; return Number.isFinite(x) ? x : -999; };
  const P = (i, k) => [origin[0] + (i + 0.5) * dx, origin[1] + (k + 0.5) * dx];
  const lerp = (a, b, va, vb) => { const t = (level - va) / ((vb - va) || 1e-9); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  for (let k = 0; k + 1 < nz; k++) for (let i = 0; i + 1 < nx; i++) {
    const a = v(i, k), b = v(i + 1, k), c = v(i + 1, k + 1), d = v(i, k + 1);
    const idx = (a >= level ? 1 : 0) | (b >= level ? 2 : 0) | (c >= level ? 4 : 0) | (d >= level ? 8 : 0); if (idx === 0 || idx === 15) continue;
    const pa = P(i, k), pb = P(i + 1, k), pc = P(i + 1, k + 1), pd = P(i, k + 1);
    const e = [lerp(pa, pb, a, b), lerp(pb, pc, b, c), lerp(pc, pd, c, d), lerp(pd, pa, d, a)];
    const S = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[0, 2]], 10: [[0, 1], [2, 3]], 11: [[1, 2]], 12: [[1, 3]], 13: [[0, 1]], 14: [[0, 3]] }[idx];
    for (const [p, q] of S) out.push([e[p][0], e[p][1], e[q][0], e[q][1]]);
  }
  return out;
}
export function createContours({ ground }) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  m.colorNode = attribute('col', 'vec4');
  // (lifted more the further off, above the terrain's coarser distant levels)
  m.positionNode = positionLocal.add(vec3(0, clamp(length(cameraPosition.sub(positionLocal)).mul(0.004).sub(0.5), 0, 30), 0));
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m); mesh.name = 'air-noise-contours'; mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.visible = false;
  let key = null;
  return {
    mesh,
    set(G, on) {
      mesh.visible = !!(on && G);
      if (!mesh.visible || key === G.decade) return;
      key = G.decade;
      const P = [], Cc = [], I = [];
      for (const [lv, rgb] of LEVELS) for (const [x0, z0, x1, z1] of isolines(G, lv)) {
        const L = Math.hypot(x1 - x0, z1 - z0) || 1, w = lv >= 65 ? 36 : 24, nx = -(z1 - z0) / L * w / 2, nz = (x1 - x0) / L * w / 2, b = P.length / 3;
        for (const [x, z] of [[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]]) { P.push(x, ground(x, z) + 2.5, z); Cc.push(rgb[0], rgb[1], rgb[2], 0.9); }
        I.push(b, b + 2, b + 1, b, b + 3, b + 2);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('col', new THREE.Float32BufferAttribute(Cc, 4)); g.setIndex(I);
      mesh.geometry.dispose(); mesh.geometry = g;
    },
  };
}
