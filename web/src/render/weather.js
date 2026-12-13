// Weather: how overcast it is (the sky's clouds thicken, the sun dims, the haze greys) and rain, drawn as streaks falling
// through a box round the camera, slanting with the wind. The storm brings both.
import * as THREE from 'three/webgpu';
import { Fn, attribute, positionLocal, uniform, vec3, vec4, float, fract, time, mix, cameraPosition, instanceIndex, hash, smoothstep } from 'three/tsl';

export function createWeather({ sky }) {
  const U = { rain: uniform(0), centre: uniform(new THREE.Vector3()), wind: uniform(new THREE.Vector2(3, 1)) };
  const COUNT = 14000, BOX = 70;
  const geo = new THREE.PlaneGeometry(0.012, 0.9); geo.translate(0, 0.45, 0);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const i = float(instanceIndex), r1 = hash(i), r2 = hash(i.add(17.3)), r3 = hash(i.add(41.7));
  const speed = r3.mul(2).add(8), fall = fract(r3.add(time.mul(speed).div(BOX)));
  const p = vec3(r1.sub(0.5).mul(BOX), float(1).sub(fall).mul(BOX).sub(BOX * 0.35), r2.sub(0.5).mul(BOX));
  const slant = vec3(U.wind.x, 0, U.wind.y).mul(positionLocal.y.div(speed));
  mat.positionNode = positionLocal.add(slant).add(p).add(U.centre);
  mat.colorNode = vec4(0.75, 0.8, 0.85, U.rain.mul(0.35).mul(smoothstep(0, 0.2, r1.mul(r2))));
  const streaks = new THREE.InstancedMesh(geo, mat, COUNT); streaks.frustumCulled = false; streaks.renderOrder = 12; streaks.visible = false;
  let overcast = 0;
  return {
    mesh: streaks, U,
    get overcast() { return overcast; },
    // overcast 0..1, rain 0..1; called each frame with the camera
    set(oc, rain, camera) {
      overcast = oc; U.rain.value = rain; streaks.visible = rain > 0.01;
      sky.dome.cloudCoverage.value = 0.35 + 0.6 * oc; sky.dome.cloudDensity.value = 0.45 + 0.5 * oc;
      if (camera) U.centre.value.set(camera.position.x, camera.position.y, camera.position.z);
    },
  };
}
