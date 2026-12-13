// Rivers and lakes as water surfaces. Each river reach is a ribbon along its centreline at its water level, as wide as its
// bankfull width (Leopold, from its flow) plus a little that tucks under the banks; lakes are flat at their level, cut to
// their outline. The ground under both is carved at the metre scale (world/channels.js), so the water sits in its bed.
// How it looks (Daedala's nodes/water and solvers/medium):
// - the surface: ripples carried downstream at the river's own velocity (flow-map advection: two copies of a ripple tile
//   cross-faded so neither restart shows), rougher where it runs fast and steep;
// - what is under it: the bed seen through the water, bent by the ripples (refraction), dimmed and coloured by the depth
//   of water the light crosses (Beer-Lambert per wavelength: a lowland river's olive brown), the water's own colour where it
//   is deep;
// - what it reflects: the banks, trees and buildings (marched through the depth buffer, near the camera) and the sky beyond
//   them, by Fresnel; the sun's glint;
// - white water where it is shallow against a bank, where it runs steep (rapids, weirs), and round bridge piers;
// - its edge: the water fades out over its last few centimetres of depth, so the shore is a line where water meets ground,
//   not the ribbon's edge.
// From the air the same shader skips the marching and the bent bed (cheap); the absorption still makes deep water dark and
// the edges light.
import * as THREE from 'three/webgpu';
import { Fn, attribute, varying, positionWorld, positionView, cameraPosition, normalize, vec2, vec3, vec4, float, mix, smoothstep, max, min, pow, dot, reflect, length, time, abs, clamp, screenUV, viewportSharedTexture, transformNormalToView, select, If, uniform, cameraViewMatrix, uniformArray, Loop, exp, int } from 'three/tsl';
import { skyRadiance } from 'daedala/nodes/sky';
import { rippleTexture, flowNormal, sceneViewZ, screenReflection } from 'daedala/nodes/water';
import { noiseTexture, noise4 } from 'daedala/nodes/ground';
import { createMedium } from 'daedala/solvers/medium';

// (?nossr: the sky only, no reflections of the scene: to compare, and to measure their cost)
const NOSSR = new URLSearchParams(globalThis.location?.search ?? '').has('nossr');
function waterLook({ U, skyU, flowing, tex, NT, medium, piers }) {
  // (it lights itself: the water's body by the sun and sky, the bed through it, what is round it reflected, the sun's glints)
  // (no depth bias: the bed is carved well below the surface, and a bias, live again now that no material writes its own
  // depth, would pull the water over its low banks at grazing angles)
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const flowA = flowing ? varying(attribute('flow', 'vec4'), 'vFlow') : null;   // (direction x, z, speed, steepness)
  const across = flowing ? varying(attribute('across', 'float'), 'vAcross') : null;
  mat.colorNode = Fn(() => {
    const P = positionWorld, p = P.xz, camD = length(P.sub(cameraPosition)), V = normalize(cameraPosition.sub(P));
    const nearK = smoothstep(700, 90, camD);
    const speed = flowing ? flowA.z : float(0.04), drop = flowing ? flowA.w : float(0);
    const flow = flowing ? flowA.xy.mul(speed) : vec2(0.03, 0.02);
    // the surface: ripples carried by the flow, rougher where it is fast or steep (and near the banks, where it eddies)
    const rough = clamp(float(0.12).add(speed.mul(0.07)).add(drop.mul(10)).add(flowing ? smoothstep(0.55, 1, abs(across)).mul(0.1) : float(0)), 0.08, 1.4);
    // (a river: long streaks down the current, slow swirls, fine ripples; a lake: swirls and ripples)
    // (finer layers fade out with distance before they would alias into lines running to the horizon)
    const fineK = smoothstep(70, 15, camD), midK = smoothstep(320, 70, camD);
    // (and flatter at grazing angles and far off, where a little tilt turns into stripes of sky: Fresnel is steep there)
    const calm = smoothstep(0.02, 0.3, V.y).mul(0.65).add(0.35).mul(smoothstep(900, 150, camD).mul(0.6).add(0.4));
    const F = flowNormal({ tex, pos: p, flow, time, strength: rough.mul(calm), layers: flowing ? [[10, 3.2, 0.7, 1.9], [3.4, 1.7, midK.mul(0.6)], [1.2, 0.9, fineK.mul(0.25)]] : [[8, 4, 1], [2.4, 1.8, midK.mul(0.45)]] });
    const n = normalize(mix(vec3(0, 1, 0), F.normal, nearK.mul(0.85).add(0.15)));
    const cosV = max(dot(n, V), 0.0), fres = pow(float(1).sub(cosV), 5).mul(0.98).add(0.02);
    // what is behind the surface (the opaque scene's depth at this pixel): the path through the water and its depth
    const zW = positionView.z, zS = sceneViewZ(screenUV), path = max(length(positionView).mul(zS.div(min(zW, -1e-3)).sub(1)), 0), depth = path.mul(max(V.y, 0.05));
    const irr = U.sunLight.mul(max(U.sunDir.y, 0)).add(U.skyLight);
    // the body: its own colour (light scattered back up out of the water: a few per cent of what falls on it, in the
    // medium's hue), lit by the sun and sky
    const T = medium.beam(path.min(60)), body = medium.body(depth.min(30)).mul(irr).mul(0.09);
    // the bed seen through it (near, bent by the ripples, and never bent onto something in front of the water)
    const off = n.xz.mul(min(depth, 1.5)).mul(0.35).div(max(camD, 4)).mul(8).mul(nearK), uvR = screenUV.add(vec2(off.x, off.y.negate())).toVar();
    If(sceneViewZ(uvR).greaterThan(zW), () => { uvR.assign(screenUV); });
    const under = viewportSharedTexture(uvR).rgb.mul(T).add(body.mul(float(1).sub(T.g)));
    // what it reflects: the sky in the reflected direction (never below the horizon), the night's or the storm's grey over it;
    // near the camera, the banks, trees and buildings themselves (marched through the depth buffer)
    const r = reflect(V.negate(), n), skyC = mix(skyRadiance(vec3(r.x, abs(r.y).max(0.005), r.z), skyU), U.haze, U.hazeMix).toVar();
    If(nearK.greaterThan(NOSSR ? 2 : 0.05), () => {
      // (the ray off a gently rippled plane, kept above the water: the depth buffer holds the bed under it)
      const rs = reflect(V.negate(), normalize(mix(vec3(0, 1, 0), n, 0.08))), rUp = normalize(vec3(rs.x, max(rs.y, 0.015), rs.z));
      const R = screenReflection({ positionView, directionView: cameraViewMatrix.mul(vec4(rUp, 0)).xyz, steps: 20, maxDistance: 140, thickness: 2, level: P.y });
      // (the scene's reflections where the view is low over the water: from higher up Fresnel leaves little of them, and the
      // march finds the far banks only in pieces)
      skyC.assign(mix(skyC, R.color, R.hit.mul(nearK).mul(smoothstep(0.32, 0.1, V.y)).mul(smoothstep(160, 60, camD))));
    });
    const spec = pow(max(dot(r, U.sunDir), 0), mix(float(700), float(140), clamp(rough, 0, 1))).mul(mix(float(14), float(3), clamp(rough, 0, 1))).add(pow(max(dot(r, U.sunDir), 0), 80).mul(0.25)).mul(float(1).sub(U.night)).mul(smoothstep(-0.02, 0.05, U.sunDir.y));
    let c = mix(under, skyC, fres).add(U.sunLight.mul(spec).mul(0.2));
    // white water: in the shallows against the banks, where it runs steep, round the piers of bridges; broken by the ripples
    const nz = noise4(NT, p.sub(flow.mul(time.mul(0.6))), 1.3);
    const shore = smoothstep(0.14, 0.03, depth).mul(smoothstep(0.0, 0.015, depth));
    let white = shore.mul(smoothstep(0.1, 0.6, nz.x.add(F.height.sub(0.5).mul(2)))).mul(0.4);
    if (flowing) {
      white = white.add(smoothstep(0.03, 0.1, drop).mul(smoothstep(-0.2, 0.6, nz.y.add(F.height.sub(0.5).mul(3)))));
      // (piers: each a point the flow parts round; a wake of broken water downstream of it, narrowing and fading)
      if (piers) white = white.add(piers(p, flowA.xy, nz));
    }
    white = clamp(white, 0, 1).mul(smoothstep(1600, 300, camD).mul(0.8).add(0.2));
    c = mix(c, vec3(0.78, 0.8, 0.78).mul(irr), white.mul(0.75));
    // the edge: the water fades out over its last centimetres of depth (the shoreline is where water meets ground); a river
    // also at its ribbon's edges, a lake carried on past the region's edge against its far shore
    const shoreA = smoothstep(0.0, 0.06, depth);
    const edge = flowing ? smoothstep(1.0, 0.8, abs(across)) : smoothstep(10240 + 900, 10240 + 150, max(abs(p.x), abs(p.y)));
    return vec4(c, shoreA.mul(edge));
  })();
  return mat;
}

export function createWater({ U, skyU }) {
  const group = new THREE.Group(); group.name = 'inland-water';
  const tex = rippleTexture({ size: 256, seed: 9 }), NT = noiseTexture({ size: 128, cells: 16, seed: 41 });
  const river = createMedium({ type: 'river' }), lake = createMedium({ type: { chl: 2, cdom: 0.5, particles: 0.4, mineral: 0.6 } });
  // the bridges' piers standing in the rivers (x, z, radius, the year the bridge was built): white water parting round each
  // and trailing downstream of it, narrowing and fading
  const MAXP = 48, pierList = uniformArray(Array.from({ length: MAXP }, () => new THREE.Vector4(1e9, 1e9, 1, 1e9)), 'vec4'), pierN = uniform(0, 'int'), year = uniform(2020);
  const piers = (p, dir, nz) => Fn(() => {
    const acc = float(0).toVar(), dl = max(length(dir), 1e-4), fd = dir.div(dl), perp = vec2(fd.y.negate(), fd.x);
    Loop(pierN, ({ i }) => {
      const q = pierList.element(i), d = p.sub(q.xy), r = q.z;
      If(q.w.lessThanEqual(year).and(length(d).lessThan(r.mul(45))), () => {
        const along = dot(d, fd), across = abs(dot(d, perp));
        const wake = smoothstep(r.mul(1.9).add(along.max(0).mul(0.07)), r.mul(0.5), across).mul(smoothstep(r.negate(), r.mul(0.4), along)).mul(exp(along.max(0).div(r.mul(-18))));
        const bow = smoothstep(r.mul(2.2), r.mul(1.0), length(d));
        acc.assign(max(acc, max(wake, bow)));
      });
    });
    return acc.mul(smoothstep(-0.7, 0.2, nz.z.add(nz.w.mul(0.5)))).clamp(0, 1);
  })();
  const riverMat = waterLook({ U, skyU, flowing: true, tex, NT, medium: river, piers }), lakeMat = waterLook({ U, skyU, flowing: false, tex, NT, medium: lake });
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
    // piers: [{ x, z, r, year }]; and the year the city is showing
    setPiers(list) { const a = pierList.array; list.slice(0, MAXP).forEach((q, i) => a[i].set(q.x, q.z, q.r, q.year)); pierN.value = Math.min(MAXP, list.length); },
    set year(y) { year.value = y; },
  };
}
