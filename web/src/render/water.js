// Rivers and lakes as water surfaces. Each river reach is a ribbon along its centreline at its water level, as wide as its
// bankfull width (Leopold, from its flow) plus a little that tucks under the banks; its surface ripples along the flow at the
// river's speed, white where it runs steep. Lakes are flat at their level, cut to their outline. The ground under both is
// carved at the metre scale (world/channels.js), so the water sits in its bed.
import * as THREE from 'three/webgpu';
import { Fn, attribute, varying, positionWorld, cameraPosition, normalize, vec2, vec3, vec4, float, mix, smoothstep, max, pow, dot, reflect, length, time, transformNormalToView, abs, clamp } from 'three/tsl';
import { noise2 } from './noise.js';
import { skyRadiance } from 'daedala/nodes/sky';

function waterLook({ U, skyU, flowing }) {
  // (it lights itself: the water's body by the sun and sky, the sky reflected, the sun's glints)
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const flow = flowing ? varying(attribute('flow', 'vec4'), 'vFlow') : null;   // (direction x, z, speed, steepness)
  const across = flowing ? varying(attribute('across', 'float'), 'vAcross') : null;
  const p = positionWorld.xz;
  const ripples = (s) => {
    // noise advected along the flow: two layers sliding at the water's speed
    const dir = flowing ? flow.xy : vec2(1, 0), sp = flowing ? flow.z : float(0.05);
    const q = p.sub(dir.mul(time.mul(sp)));
    return vec2(noise2(q.x.div(s), q.y.div(s), 3), noise2(q.x.div(s).add(19), q.y.div(s).sub(7), 4));
  };
  const nW = Fn(() => {
    const camD = length(positionWorld.sub(cameraPosition)), k = smoothstep(800, 60, camD);
    const a = ripples(6).mul(0.5).add(ripples(1.8).mul(0.2)).mul(k.mul(flowing ? 0.32 : 0.18).add(0.03));
    return normalize(vec3(a.x, 1, a.y));
  })();
  mat.colorNode = Fn(() => {
    const v = normalize(cameraPosition.sub(positionWorld)), n = nW, fres = pow(float(1).sub(max(dot(n, v), 0)), 5).mul(0.95).add(0.025);
    const body = flowing ? mix(vec3(0.02, 0.045, 0.035), vec3(0.06, 0.07, 0.05), smoothstep(0.6, 1, abs(across))) : vec3(0.012, 0.03, 0.038);
    const irr = U.sunLight.mul(max(U.sunDir.y, 0)).add(U.skyLight);
    const r = reflect(v.negate(), n), skyC = mix(skyRadiance(vec3(r.x, abs(r.y).max(0.005), r.z), skyU), U.haze, U.hazeMix);
    const spec = pow(max(dot(r, U.sunDir), 0), 300).mul(6).mul(float(1).sub(U.night));
    let c = mix(body.mul(irr), skyC, fres).add(U.sunLight.mul(spec).mul(0.25));
    if (flowing) { const white = smoothstep(0.04, 0.12, flow.w).mul(noise2(p.x.div(2).sub(time.mul(flow.z).mul(flow.x)), p.y.div(2).sub(time.mul(flow.z).mul(flow.y)), 9).mul(0.5).add(0.5)); c = mix(c, vec3(0.7, 0.74, 0.74).mul(irr), white.mul(0.7)); }
    // (a lake carried on past the region's edge fades out against its far shore within a kilometre)
    const edge = flowing ? smoothstep(1.0, 0.75, abs(across)) : smoothstep(10240 + 900, 10240 + 150, max(abs(p.x), abs(p.y)));
    return vec4(c, edge.mul(0.9));
  })();
  return mat;
}

export function createWater({ U, skyU }) {
  const group = new THREE.Group(); group.name = 'inland-water';
  const riverMat = waterLook({ U, skyU, flowing: true }), lakeMat = waterLook({ U, skyU, flowing: false });
  let rivers = null, lakes = null;
  return {
    group,
    setPack(pack) {
      if (rivers) { group.remove(rivers); rivers.geometry.dispose(); }
      if (lakes) { group.remove(lakes); lakes.geometry.dispose(); }
      // rivers: one ribbon per reach
      const P = [], F = [], A = [], I = [];
      for (const r of pack.rivers) {
        const pts = r.points, n = pts.length / 3; if (n < 2) continue;
        const base = P.length / 3;
        for (let k = 0; k < n; k++) {
          const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1), tx = pts[b * 3] - pts[a * 3], tz = pts[b * 3 + 2] - pts[a * 3 + 2], tl = Math.hypot(tx, tz) || 1;
          const half = Math.max(1.25, r.width[k] / 2) + 0.5, nxv = -tz / tl, nzv = tx / tl;
          const drop = (pts[a * 3 + 1] - pts[b * 3 + 1]) / tl, speed = Math.min(2.5, 0.35 + 0.5 * Math.pow(r.Q[k], 0.25) + 8 * drop);
          for (const s of [-1, 1]) { P.push(pts[k * 3] + nxv * half * s, pts[k * 3 + 1], pts[k * 3 + 2] + nzv * half * s); F.push(tx / tl, tz / tl, speed, drop); A.push(s); }
          if (k) { const q = base + k * 2; I.push(q - 2, q - 1, q, q - 1, q + 1, q); }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('flow', new THREE.Float32BufferAttribute(F, 4)); g.setAttribute('across', new THREE.Float32BufferAttribute(A, 1)); g.setIndex(I);
      g.computeBoundingSphere();
      rivers = new THREE.Mesh(g, riverMat); rivers.renderOrder = 3; rivers.name = 'rivers'; group.add(rivers);
      // lakes: flat at their level
      const LP = [], LI = [];
      for (const l of pack.lakes) {
        // (a lake that reaches the region's edge goes on past it a kilometre: its outline's points on the edge pushed out)
        const E = pack.grid.nx * pack.grid.dx / 2, edge = E - pack.grid.dx * 1.5, push = v => (Math.abs(v) > edge ? Math.sign(v) * (E + 1000) : v);
        const ring = []; for (let k = 0; k < l.ring.length; k += 2) ring.push(new THREE.Vector2(push(l.ring[k]), push(l.ring[k + 1])));
        if (ring.length < 3) continue;
        const tris = THREE.ShapeUtils.triangulateShape(ring, []), base = LP.length / 3;
        for (const v of ring) LP.push(v.x, l.level - 0.05, v.y);
        for (const t of tris) LI.push(base + t[0], base + t[2], base + t[1]);
      }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(LP, 3)); lg.setIndex(LI); lg.computeVertexNormals(); lg.computeBoundingSphere();
      lakes = new THREE.Mesh(lg, lakeMat); lakes.renderOrder = 3; lakes.name = 'lakes'; group.add(lakes);
    },
    show(on) { group.visible = on; },
  };
}
