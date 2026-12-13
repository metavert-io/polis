// The sky: three's physical sky (SkyMesh: Rayleigh and Mie scattering, its own cloud layer) with the sun where the time of
// day and the latitude put it (an equinox-like day), stars at night, and the light the rest of the scene takes from it:
// the sun's colour and strength through the air, the sky's and ground's bounce, the haze colour, the exposure.
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { Fn, positionWorld, cameraPosition, normalize, vec3, vec4, float, uniform, smoothstep, pow, max, fract, sin, dot, floor, mix } from 'three/tsl';
import { latitudeOf } from '../world/params.js';

export function createSky(scene, { reversedDepth = false } = {}) {
  const dome = new SkyMesh(); dome.scale.setScalar(450000);
  // (SkyMesh puts its dome on the far plane by setting z = w: depth 1, which in a reversed depth buffer is the near plane;
  // there the far plane is z = 0)
  if (reversedDepth) { const v = dome.material.vertexNode; dome.material.vertexNode = vec4(v.x, v.y, float(0), v.w); }
  dome.turbidity.value = 2.2; dome.rayleigh.value = 1.1; dome.mieCoefficient.value = 0.004; dome.mieDirectionalG.value = 0.82;
  dome.cloudCoverage.value = 0.35; dome.cloudDensity.value = 0.45; dome.cloudScale.value = 0.00025; dome.cloudSpeed.value = 0.00001;
  scene.add(dome);
  // stars: a hashed field of points on the dome, out only at night
  const U = { night: uniform(0) };
  const starsMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false });
  starsMat.colorNode = Fn(() => {
    const d = normalize(positionWorld.sub(cameraPosition)), g = d.mul(420), cell = floor(g), r = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
    const f = fract(g).sub(0.5), star = smoothstep(0.08, 0.0, f.length()).mul(smoothstep(0.985, 1.0, r)).mul(smoothstep(-0.05, 0.2, d.y));
    // the night sky is never black: moonlit blue overhead, a faint glow along the horizon
    const glow = mix(vec3(0.012, 0.018, 0.035), vec3(0.05, 0.06, 0.085), smoothstep(0.5, 0.0, d.y.abs()));
    return vec4(glow.add(vec3(0.85, 0.9, 1).mul(star.mul(3))), U.night);
  })();
  const stars = new THREE.Mesh(new THREE.SphereGeometry(400000, 32, 16), starsMat); stars.renderOrder = -1; scene.add(stars);
  const sunDir = new THREE.Vector3();
  return {
    dome, stars, U,
    // t: hours (0..24); lat: the latitude slider (0..1). The sun's path for an equinox day at that latitude, rising in the east
    // (+x) and setting in the west, culminating to the south (+z) in the northern hemisphere
    setTime(t, latSlider = 0.45) {
      const lat = latitudeOf(latSlider) * Math.PI / 180, H = (t - 12) / 12 * Math.PI;
      // equinox: declination 0. Altitude and azimuth from the hour angle
      const alt = Math.asin(Math.cos(lat) * Math.cos(H)), az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat));
      // azimuth from south, positive toward west; world: south +z, west -x
      sunDir.set(-Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt)).normalize();
      dome.sunPosition.value.copy(sunDir);
      const h = sunDir.y, day = Math.max(0, Math.min(1, (h + 0.06) / 0.2)), night = 1 - Math.max(0, Math.min(1, (h + 0.18) / 0.16));
      U.night.value = night;
      const warm = Math.max(0, Math.min(1, 1 - (h - 0.02) / 0.3));
      const sunColor = new THREE.Color(1, 0.97, 0.92).lerp(new THREE.Color(1, 0.62, 0.32), warm * 0.85);
      const skyColor = new THREE.Color(0.55, 0.68, 0.9).lerp(new THREE.Color(0.9, 0.62, 0.5), warm * 0.4).lerp(new THREE.Color(0.08, 0.1, 0.18), night);
      const haze = new THREE.Color(0.58, 0.7, 0.86).lerp(new THREE.Color(0.86, 0.66, 0.52), warm * 0.55).lerp(new THREE.Color(0.03, 0.04, 0.07), night);
      // by night the key light is the moon (full, high in the south-east): faint and blue, enough to read the land by
      const moonDir = new THREE.Vector3(0.35, 0.8, 0.45).normalize();
      if (night > 0.5) { sunDir.copy(moonDir); sunColor.setRGB(0.55, 0.65, 0.95); }
      return {
        sunDir: sunDir.clone(), sunColor, sunI: 4.3 * day + 0.45 * night, skyColor, groundColor: new THREE.Color(0.3, 0.26, 0.2).multiplyScalar(1 - night * 0.9),
        hemiI: 0.2 + 0.5 * day + 0.05 + 0.12 * night, haze, night, exposure: 0.6 + 0.45 * night, day,
      };
    },
  };
}
