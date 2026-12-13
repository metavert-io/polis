// The sea: Daedala's ocean (wind waves from a JONSWAP spectrum and a long swell, baked into textures over a repeating tile
// every frame) drawn on rings round the camera out to the horizon. Its colour follows the depth under it (read from the
// terrain's height buffer): sand and turquoise in the shallows, blue-green over the shelf, deep blue beyond; surf where
// it meets the shore; the sky reflected (Fresnel). The level follows deep time's sea (lower in an ice age).
import * as THREE from 'three/webgpu';
import { createOcean } from 'daedala/solvers/ocean';
import { Fn, uniform, texture, positionLocal, positionWorld, cameraPosition, normalize, vec2, vec3, vec4, float, mix, smoothstep, clamp, max, pow, dot, reflect, length, exp, transformNormalToView, attribute, varying, time, abs } from 'three/tsl';
import { skyRadiance } from 'daedala/nodes/sky';

export function createSea(renderer, { terrain, U, sky, skyU }) {
  const ocean = createOcean({ wind: 7, heading: 0.6, fetch: 40000, swell: { height: 0.8, period: 10, heading: 0.9 }, choppiness: 0.6, components: 40, swellComponents: 6, tile: 512, seed: 5 });
  const baked = ocean.bake(renderer, 512);
  const S = { level: uniform(0), camXZ: uniform(new THREE.Vector2()), sunDir: U.sunDir, night: U.night };
  // rings round the camera: fine near it, coarse far off
  const rings = 150, seg = 192, P = [], I = [];
  for (let r = 0; r <= rings; r++) { const rad = r === 0 ? 0 : 2 * (Math.pow(1.085, r) - 1); for (let s = 0; s < seg; s++) { const a = s / seg * Math.PI * 2; P.push(Math.cos(a) * rad, 0, Math.sin(a) * rad); } }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) { const a = r * seg + s, b = r * seg + (s + 1) % seg; I.push(a, b, a + seg, b, b + seg, a + seg); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(I);
  // (it lights itself: the water's body by the sun and sky, the sky itself reflected, the sun's glitter)
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true });
  const wxz = positionLocal.xz.add(S.camXZ), disp = texture(baked.displacement, wxz.div(512), 0);
  // the waves fade where the water is shallow (they would stand up out of a beach) and far away (sub-pixel)
  // (the ground as drawn: the city's edits, its quays and its dredged harbour, are in it)
  const groundAt = terrain.sampleHeightEdited ?? terrain.sampleHeight;
  const vtxDepth = S.level.sub(groundAt(wxz));
  const waveK = smoothstep(0.2, 4, vtxDepth).mul(smoothstep(30000, 4000, length(positionLocal.xz)));
  mat.positionNode = vec3(wxz.x.add(disp.x.mul(waveK)), S.level.add(disp.y.mul(waveK)), wxz.y.add(disp.z.mul(waveK)));
  const vW = varying(wxz, 'vSeaXZ');
  const shade = Fn(() => {
    // (the depth per pixel: the rings' triangles are hundreds of metres across far out, the shoreline is not)
    const depth = S.level.sub(groundAt(vW)), camD = length(positionWorld.sub(cameraPosition));
    const n1 = texture(baked.normal, vW.div(512)).xyz, n2 = texture(baked.normal, vW.div(97).add(vec2(time.mul(0.01), 0))).xyz;
    const n = normalize(mix(n1, n1.add(n2).normalize(), smoothstep(3000, 300, camD)).mul(vec3(1, 1, 1)));
    const v = normalize(cameraPosition.sub(positionWorld)), fres = pow(float(1).sub(max(dot(n, v), 0)), 5).mul(0.98).add(0.02);
    // the body: light scattered back up out of the water, turquoise over sand, blue-green over the shelf, dark blue beyond
    const deep = vec3(0.004, 0.017, 0.034), shelf = vec3(0.008, 0.042, 0.055), shallow = vec3(0.05, 0.15, 0.135);
    let col = mix(shallow, shelf, smoothstep(0.5, 8, depth)); col = mix(col, deep, smoothstep(12, 80, depth));
    const irr = U.sunLight.mul(max(U.sunDir.y, 0)).add(U.skyLight);
    // the sky in the reflected direction (never below the horizon), the night's or the storm's grey over it
    const r = reflect(v.negate(), n), rUp = vec3(r.x, abs(r.y).max(0.005), r.z);
    const skyC = mix(skyRadiance(rUp, skyU), U.haze, U.hazeMix);
    const sunSpec = pow(max(dot(r, S.sunDir), 0), 700).mul(40).add(pow(max(dot(r, S.sunDir), 0), 60).mul(0.6)).mul(float(1).sub(S.night)).mul(smoothstep(-0.02, 0.05, S.sunDir.y));
    let c = mix(col.mul(irr), skyC, fres).add(U.sunLight.mul(sunSpec).mul(0.25));
    // surf: a band of white water where it shallows onto the shore, broken by the waves' crests
    const crest = smoothstep(0.2, 0.9, disp.y.mul(0.5).add(0.5)), surf = smoothstep(0.7, 0.12, depth).mul(crest.mul(0.7).add(0.3)).mul(smoothstep(0.0, 0.08, depth)).mul(smoothstep(2500, 300, camD));
    c = mix(c, vec3(0.75, 0.78, 0.8).mul(irr), surf.mul(0.8));
    // only the sea: an inland hollow below sea level is not (the pack's water codes say which is which)
    const notSea = terrain.notSeaAt(vW);
    return vec4(c, smoothstep(0.0, 1.5, depth).mul(0.75).add(0.25).mul(smoothstep(-0.02, 0.04, depth)).mul(float(1).sub(notSea)));
  });
  mat.colorNode = shade();
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.name = 'sea';
  let t = 0;
  return {
    mesh, ocean, U: S, baked,
    // the sea's own clock (s) and level: what floats on it reads them (the ships)
    get time() { return t; }, get level() { return S.level.value; },
    update(dt, camera, level = 0) { t += dt; baked.step(t); S.level.value = level; S.camXZ.value.set(Math.round(camera.position.x / 8) * 8, Math.round(camera.position.z / 8) * 8); },
  };
}
