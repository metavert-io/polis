// Polis: the page. A world from eight sliders and a few strokes, millions of years of it on the GPU (Daedala's streampower),
// the finished land (rivers, lakes, climate, biomes, plants), and the city that grows on it (web/src/city/index.js, or the
// stub that stands in for it). Then the 100-year storm.
import * as THREE from 'three/webgpu';
import { pass, uniform, float, vec3, positionWorld, cameraPosition, length, exp, max, min, fog, select, smoothstep, mix, normalize } from 'three/tsl';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { decode, encode, quantise, DEFAULTS, REGION } from './world/params.js';
import { seedWorld, outerWorld } from './world/seed.js';
import { createDeepTime, STEPS } from './world/deeptime.js';
import { workerWorld } from './world/climatefields.js';
import { buildPack } from './world/build.js';
import { fetchPack } from './world/packio.js';
import { createWorld } from './world/access.js';
import { packSegments, bankOffset } from './world/channels.js';
import { createTerrain } from './render/terrain.js';
import { createSky } from './render/sky.js';
import { createSea } from './render/sea.js';
import { createWater } from './render/water.js';
import { createFlood } from './render/flood.js';
import { createVegetation } from './render/vegetation.js';
import { createGroundGrass } from './render/grass.js';
import { noiseTexture } from 'daedala/nodes/ground';
import { createWeather } from './render/weather.js';
import { loadArrays } from './render/textures.js';
import { createCamera } from './shell/camera.js';
import { createUI } from './shell/ui.js';
import { createDirector } from './shell/director.js';
import { createPerf } from './shell/perf.js';
import { skyUniforms, horizonRadiance, createSkyEnvironment } from 'daedala/nodes/sky';
import { bridgeType } from 'daedala/city';
import { createResolution } from 'daedala/perf';

const q = new URLSearchParams(location.search);
const shot = q.has('shot');
if (shot) document.body.classList.add('shot');
const fail = msg => { const e = document.getElementById('err'); e.style.display = 'flex'; e.textContent = msg; };
window.__demo = { ready: false, fps: 0, frame: 0, phase: 'start' };

// (depth: a reversed float buffer, precise from half a metre to the horizon, as the logarithmic one was; but no material writes
// its own depth any more, so the GPU can skip shading what is hidden (early depth test, and an Apple GPU's hidden-surface
// removal), and decals' depth bias (streets, water over the ground) works again: with a written depth it is ignored.
// ?logdepth for the old way, to compare)
const renderer = new THREE.WebGPURenderer({ antialias: false, ...(q.has('logdepth') ? { logarithmicDepthBuffer: true } : { reversedDepthBuffer: true }), trackTimestamp: q.has('gpu') || q.has('perf') || q.has('perfapi') });
await renderer.init();
if (!renderer.backend.isWebGPUBackend) fail('This page needs WebGPU (Chrome, Edge or Safari 26+).');
renderer.setPixelRatio(q.has('scale') ? +q.get('scale') : Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 600000);

// ---- the world's settings: from the address, else the default
const fromHash = location.hash.length > 1 ? decode(location.hash.slice(1)) : null;
const state = { settings: { ...DEFAULTS, ...(fromHash?.settings ?? {}) }, strokes: fromHash?.strokes ?? [], fast: q.has('fast'), tod: +(q.get('tod') ?? 17.3), todTarget: null, phase: 'start', year: null };
const quality = q.get('q') === 'low' ? 'low' : 'high';

// ---- light, sky, haze
const sky = createSky(scene, { reversedDepth: renderer.reversedDepthBuffer === true });
const sun = new THREE.DirectionalLight(0xffffff, 3); scene.add(sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; sun.shadow.autoUpdate = false;
Object.assign(sun.shadow.camera, { left: -600, right: 600, top: 600, bottom: -600, near: 10, far: 40000 });
const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a4030, 0.6); scene.add(hemi);
const weather = createWeather({ sky }); scene.add(weather.mesh);
let storm = 0, stormWas = false, shadowExt = 600, adapt = 1, shadowAt = null;
const U = { tod: uniform(state.tod), night: uniform(0), sunDir: uniform(new THREE.Vector3()), haze: uniform(new THREE.Color(0.62, 0.72, 0.85)), hazeK: uniform(1 / 140000),
  // the haze's colour: the sky's own along the view (0), or U.haze (1: the night's, the storm's grey)
  hazeMix: uniform(0),
  // the light for shaders that light themselves (the sea, rivers, lakes, the flood): the sun's (colour x intensity) and the
  // sky's ambient (irradiance / pi, as the hemisphere gives it)
  sunLight: uniform(new THREE.Color(1, 1, 1)), skyLight: uniform(new THREE.Color(0.5, 0.6, 0.8)), canopyLight: uniform(new THREE.Color(0, 0, 0)),
  // the city's glow in the night's haze: its middle, its radius, its light (colour times strength, by era)
  glowAt: uniform(new THREE.Vector2(0, 0)), glowR: uniform(1), glowC: uniform(new THREE.Color(0, 0, 0)) };
// the sky's light (Daedala's nodes/sky: SkyMesh's model as a function): the haze along a view is the sky there, so far land
// and sea fade into the dome's own colour at the horizon (no band); the environment (sky above, lit ground below) lights
// every standard material, so shade under trees and in streets is sky-lit, and glass and water reflect the sky
const skyU = skyUniforms(sky.dome);
const groundLight = uniform(new THREE.Color(1, 1, 1));
const env = createSkyEnvironment(renderer, skyU, { size: 128, ground: new THREE.Color(0.16, 0.16, 0.11), groundLight, saturation: 0.45, band: 0.45 });
let envTod = -99;
// (the sky's light by day; less during deep time, where the land is a relief map and the light from the side should model it)
let deepOn = false;
const envDay = () => (deepOn ? 0.3 : 0.5);
{
  // haze in an exponential atmosphere (scale height H): the mean density along the ray from the camera's height to the
  // point's, so looking down from high up through thin air hazes little, and along the ground a lot
  // (symmetric in the two heights: looking up a mountainside is the same air as looking down it)
  const d = length(positionWorld.sub(cameraPosition)), H = 1600, ya = max(min(positionWorld.y, cameraPosition.y), 0), yb = max(max(positionWorld.y, cameraPosition.y), 0);
  const dh = yb.sub(ya), mean = exp(ya.div(-H)).sub(exp(yb.div(-H))).div(max(dh.div(H), 1e-4));
  const thick = select(dh.lessThan(1), exp(ya.div(-H)), mean).clamp(0, 1).mul(0.9).add(0.1);
  // (and toward the horizon the air always closes in: no hard line where the far sea meets the sky)
  const hazeColor = mix(horizonRadiance(normalize(positionWorld.sub(cameraPosition)), skyU), U.haze, U.hazeMix);
  const hazeF = max(float(1).sub(exp(d.mul(U.hazeK).mul(thick).negate())).mul(0.85), smoothstep(50000, 170000, d).mul(0.98));
  // (at night the air over a city is lit from below by its streets: an orange dome over it, gas's or sodium's, white with
  // LEDs. Along each line of sight, as much as it crosses the air over the city, strongest over its middle; added to the
  // haze's colour so it shows as the haze does: on far things and the sky, never on near ones)
  const seg = positionWorld.xz.sub(cameraPosition.xz), L2 = max(seg.dot(seg), 1), tC = U.glowAt.sub(cameraPosition.xz).dot(seg).div(L2).clamp(0, 1);
  const dRay = length(cameraPosition.xz.add(seg.mul(tC)).sub(U.glowAt)), across = smoothstep(U.glowR.mul(1.7), U.glowR.mul(0.2), dRay);
  const through = smoothstep(0, U.glowR.mul(1.2), length(seg));
  const glowA = across.mul(through).mul(U.hazeMix).mul(smoothstep(400, 3000, d)), glowFog = glowA.div(max(hazeF, 0.08)).min(8);
  scene.fogNode = fog(hazeColor.add(vec3(U.glowC).mul(glowFog)), hazeF);
}
let light = null, shadowsDirty = true;
function setTime(t) {
  state.tod = t; U.tod.value = t;
  light = sky.setTime(t, state.settings.latitude);
  sun.color.copy(light.sunColor); sun.intensity = light.sunI;
  hemi.color.copy(light.skyColor); hemi.groundColor.copy(light.groundColor); hemi.intensity = light.hemiI;
  U.haze.value.copy(light.haze); U.night.value = light.night; U.sunDir.value.copy(light.sunDir);
  U.hazeMix.value = light.night;
  U.sunLight.value.copy(light.sunColor).multiplyScalar(light.sunI); U.skyLight.value.copy(light.skyColor).multiplyScalar(light.hemiI);
  U.canopyLight.value.setRGB(0.5, 0.68, 0.3).multiplyScalar(0.11 * light.sunI * Math.max(0, light.sunDir.y) * light.day);
  // the environment again when the sun has moved enough (a few ms): by day it carries the sky's light, so the hemisphere
  // light keeps only the night's
  if (Math.abs(t - envTod) > 0.08) { envTod = t; groundLight.value.setScalar(light.sunI * Math.max(0, light.sunDir.y) * 0.7 + 0.4 * light.day); env.update(); scene.environment = env.texture; }
  scene.environmentIntensity = light.day * envDay();
  hemi.intensity = light.hemiI * (1 - 0.75 * light.day);
  renderer.toneMappingExposure = light.exposure;
  shadowsDirty = true;
  return light;
}
setTime(state.tod);

// ---- the ground, the water, the plants
const ui = createUI({
  settings: state.settings, tod: state.tod,
  onSetting: (k, v) => { state.settings[k] = v; updateCode(); if (k === 'latitude') setTime(state.tod); },
  onRun: () => runDeepTime(), onFast: on => { state.fast = on; },
  onTool: t => { nav.capture = !!t; }, onUndo: () => { state.strokes.pop(); drawStrokes(); updateCode(); }, onClear: () => { state.strokes = []; drawStrokes(); updateCode(); },
  onShare: () => share(), onTime: v => setTime(v), onOverlay: name => setOverlay(name), onFlood: () => toggleFlood(),
  onWalk: () => { nav.setMode(nav.mode === 'walk' ? 'fly' : 'walk'); ui.walkLabel(nav.mode === 'walk'); }, onHome: () => home(), onStart: p => start(p),
});
ui.progress(0.05, 'Photo-scanned ground: rock, scree, grass, forest floor, sand, soil, gravel, snow…');
const names = ['rock', 'scree', 'grass', 'forest', 'sand', 'soil', 'gravel', 'snow'];
const textures = await loadArrays(names);
let world = seedWorld(state.settings, state.strokes, quality);
const terrain = createTerrain(renderer, { grid: world.grid, textures, canopyLight: U.canopyLight });
scene.add(terrain.mesh);
terrain.setOuter(outerWorld(world));
const sea = createSea(renderer, { terrain, U, sky, skyU }); scene.add(sea.mesh);
const water = createWater({ U, skyU }), waterRoot = new THREE.Group(); waterRoot.add(water.group); scene.add(waterRoot); water.show(false);
const worldApi = createWorld();
const inRegion = (x, z) => Math.abs(x) < REGION / 2 && Math.abs(z) < REGION / 2;
const groundAt = (x, z) => (worldApi.pack && inRegion(x, z) ? worldApi.heightAt(x, z) : terrain.heightAtBase(x, z));
const nav = createCamera(camera, renderer.domElement, { groundAt: (x, z) => Math.max(groundAt(x, z), 0) });
nav.lookAt(new THREE.Vector3(-14000, 16000, 22000), new THREE.Vector3(0, 0, 0));
const flood = createFlood(renderer, { world: worldApi, U, skyU }); scene.add(flood.group);
const veg = createVegetation(renderer, { world: worldApi, U, terrain }); scene.add(veg.group);
const grass = createGroundGrass(renderer, { terrain, textures, noise: noiseTexture({ size: 256, cells: 32, seed: 23 }) }); scene.add(grass.group); grass.group.visible = false;

// ---- the city (its module if it is there, else the stub), and what the shell gives it
const worldListeners = new Set();
const host = {
  THREE, renderer, scene, camera, world: worldApi,
  light: { sun, U: { tod: U.tod, night: U.night, sunDir: U.sunDir } },
  ui: { section: title => ui.section(title), status: t => ui.status(t) },
  input: { pickGround: ev => pickGround(ev), capture: on => { nav.capture = on; } },
  // the sea, for what floats on it (the ships): Daedala's ocean, its clock and level, its baked displacement
  sea: { ocean: sea.ocean, get time() { return sea.time; }, get level() { return sea.level; }, baked: sea.baked, camXZ: sea.U.camXZ },
  onWorld: cb => worldListeners.add(cb),
  flood: { depthAt: (x, z) => flood.depthAt(x, z), get active() { return flood.running; } },
  act: a => act(a),   // the city may set the time of day and the year (a fire's story time)
};
const cityMods = import.meta.glob('./city/index.js');
const cityModule = cityMods['./city/index.js'] ? await cityMods['./city/index.js']() : await import('./shell/citystub.js');
const city = await cityModule.createCity(host);
const cityRoot = new THREE.Group(); cityRoot.add(city.group); scene.add(cityRoot);
for (const name of city.overlays ?? []) ui.addCityOverlay(name, { suitability: 'Where to settle', landValue: 'Land value', traffic: 'Traffic', noise: 'Aircraft noise' }[name] ?? name);   // the noise overlay's label
let editsVersion = -1;

// ---- deep time
let dtm = null, pack = null, live = null, busy = false, bakedDefault = null;
const status = t => ui.status(t);
function updateCode() { const c = encode(state.settings, state.strokes); ui.setCode(c); history.replaceState(null, '', '#' + c); return c; }
// deep time's climate updates (the rain from the relief, the rock's erodibility) in a worker: the same numbers as in line,
// none of the page's frames spent on them
let cw = null;
function climateWorker() {
  if (!cw) { cw = { w: new Worker(new URL('./world/climate.worker.js', import.meta.url), { type: 'module' }), n: 0, wait: new Map() }; cw.w.onmessage = ({ data }) => { const f = cw.wait.get(data.id); cw.wait.delete(data.id); f?.(data); }; }
  const ask = (msg, transfer = []) => new Promise(res => { const id = ++cw.n; cw.wait.set(id, res); cw.w.postMessage({ ...msg, id }, transfer); });
  return {
    init: w => ask({ type: 'init', world: workerWorld(w), height: Float32Array.from(w.height) }).then(d => d.er),
    update: (h, sea) => ask({ type: 'update', h, sea }, [h.buffer]).then(d => ({ rel: d.rel, er: d.er })),
  };
}
function runDeepTime() {
  if (flood.running) toggleFlood();
  // (the sliders and strokes as the share code carries them: the world made here is the one its code makes anywhere)
  const qd = quantise(state.settings, state.strokes);
  world = seedWorld(qd.settings, qd.strokes, quality);
  dtm = createDeepTime(renderer, world, { steps: STEPS, climate: climateWorker() }); deepOn = true; scene.environmentIntensity = light.day * envDay();
  terrain.setOuter(outerWorld(world));
  pack = null; worldApi.setPack(null); water.show(false); veg.clear(); city.group.visible = false;
  live = { t0: performance.now(), seconds: +(q.get('seconds') ?? (state.fast ? 20 : 60)) };
  state.phase = window.__demo.phase = 'deeptime'; ui.setRunning(true); updateCode(); shadowsDirty = true;
}
async function finishDeepTime() {
  const end = await dtm.finish();
  status('Rivers, lakes, climate and the plants…');
  await new Promise(r => setTimeout(r, 30));
  // (the default world is baked: the same world, made the same way, and no seconds of work on the page's thread; ?keeplive
  // keeps the page's own, to compare them: tools/livecheck.mjs)
  const code = encode(state.settings, state.strokes);
  const p = !q.has('keeplive') && bakedDefault?.code === code ? bakedDefault : buildPack(world, end, s => status(`Making the world: ${s}…`));
  dtm = null; deepOn = false; scene.environmentIntensity = light.day * envDay(); ui.timeline(null); ui.setRunning(false);
  await applyPack(p);
}
async function applyPack(p) {
  pack = p; worldApi.setPack(p);
  terrain.setPack(p); terrain.setOuter(outerWorld(world, p)); terrain.setChannels(worldApi.channels, packSegments);
  water.setPack(p); water.show(true); shadowsDirty = true;
  veg.setPack(p);
  state.phase = window.__demo.phase = 'world';
  status('Founding the city…');
  try { await city.build(p, { onProgress: f => status(`Growing the city… ${Math.round(f * 100)} %`) }); } catch (e) { console.error('city.build failed', e); }
  city.group.visible = true; editsVersion = -1; coverVersion = -1; syncCity(); syncCover();
  water.setPiers(bridgePiers(city.plan, p));
  { const f = city.focus?.(); if (f) terrain.U.town.value.set(f.centre[0], f.centre[1], f.radius ?? 2500); else terrain.U.town.value.set(0, 0, 0); }
  for (const cb of worldListeners) cb(p);
  if (!q.has('cam') && !director?.active) openingView();
  dynres?.reset();   // (the frames spent making the world and the city said nothing about drawing it)
  status(`${(p.deepTime.years / 1e6).toFixed(1)} million years · ${p.rivers.length} river reaches · ${p.lakes.length} lakes · the main river ${p.flood.qMean.toFixed(0)} m³/s`);
}
// the piers of the city's street bridges that stand in a river (as Daedala's addBridge sets them out by the bridge's type:
// masonry arches every 18 m or so, beams every 45; a steel arch or a suspension bridge has none in the water), for the
// water's white water round them
function bridgePiers(plan, p) {
  const out = []; if (!plan?.bridgeSites) return out;
  for (const b of plan.bridgeSites) {
    const L = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]), type = bridgeType(L, b.year), k = type === 'masonry' ? Math.max(1, Math.round(L / 18)) : type === 'beam' ? Math.max(1, Math.round(L / 45)) : 0;
    for (let j = 1; j < k; j++) { const x = b.a[0] + (b.b[0] - b.a[0]) * j / k, z = b.a[1] + (b.b[1] - b.a[1]) * j / k; if (worldApi.waterAt(x, z).kind || (worldApi.channels && bankOffset(worldApi.channels, p.grid, x, z) < 0)) out.push({ x, z, r: type === 'masonry' ? 1.5 : 1.2, year: b.year }); }
  }
  return out;
}
// the first view of a world: from inland, above the hills behind the city, looking past it to its harbour and the coast,
// low enough that the city fills a good part of the frame
function openingView() {
  const f = city.focus?.(); if (!f) return;
  const [cx, cz] = f.centre, hb = f.harbour ?? f.centre;
  let ax = hb[0] - cx, az = hb[1] - cz, al = Math.hypot(ax, az);
  if (al < 1) { ax = 1; az = 0; al = 1; }
  ax /= al; az /= al;
  // swing the line of sight a little so the coast runs across the frame
  const sw = 0.5, dx = ax * Math.cos(sw) - az * Math.sin(sw), dz = ax * Math.sin(sw) + az * Math.cos(sw);
  const dist = Math.max(3200, (f.radius ?? 2500) * 1.25), px = cx - dx * dist, pz = cz - dz * dist;
  const tx = cx + dx * dist * 0.35, tz = cz + dz * dist * 0.35;
  nav.lookAt(new THREE.Vector3(px, Math.max(groundAt(px, pz), 0) + dist * 0.42, pz), new THREE.Vector3(tx, Math.max(groundAt(tx, tz), 0), tz));
}
// the city's levelled ground and its clearings: into the terrain, heightAt and the plants
function syncCity() {
  if (city.editsVersion === editsVersion) return;
  editsVersion = city.editsVersion;
  const e = city.groundEdits?.() ?? null;
  worldApi.setEdits(e); terrain.setEdits(e);
  veg.setClearings(city.obstacles?.() ?? null, e);
}
// the city's land cover, when it gives one (optional): fields, pasture, gardens, yards, parks drawn on the ground
let coverVersion = -1;
function syncCover() { if (city.coverVersion === coverVersion) return; coverVersion = city.coverVersion; const cv = city.landCover?.() ?? null; terrain.setLandCover(cv); veg.setCover(cv); }

// ---- drawing on the land
const ray = new THREE.Raycaster();
function pickGround(ev, clampToRegion = false) {
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
  const o = ray.ray.origin, d = ray.ray.direction;
  for (let t = 1; t < 120000; t += Math.max(0.5, t * 0.004)) { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; if (y < Math.max(groundAt(x, z), 0)) { const e = REGION / 2 - 1; return inRegion(x, z) ? [x, z] : clampToRegion && Math.max(Math.abs(x), Math.abs(z)) < REGION ? [Math.max(-e, Math.min(e, x)), Math.max(-e, Math.min(e, z))] : null; } }
  return null;
}
const strokeGroup = new THREE.Group(); scene.add(strokeGroup);
const STROKE = { land: 0x9fe07a, sea: 0x5fb6ff, spine: 0xffb070, river: 0x6ad6ff };
function drawStrokes(extra = null) {
  strokeGroup.clear();
  for (const s of [...state.strokes, ...(extra ? [extra] : [])]) {
    const pts = s.points.map(([x, z]) => new THREE.Vector3(x, Math.max(groundAt(x, z), 0) + 25, z));
    if (pts.length < 2) continue;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: STROKE[s.kind], depthTest: false, transparent: true, opacity: 0.9 }));
    line.renderOrder = 10; strokeGroup.add(line);
  }
}
let drawing = null;
// (a stroke may start or run just past the region's edge: its points are held to the edge)
renderer.domElement.addEventListener('pointerdown', ev => { if (!ui.tool || ev.button !== 0) return; const g = pickGround(ev, true); if (!g) return; drawing = { kind: ui.tool, points: [g] }; });
renderer.domElement.addEventListener('pointermove', ev => {
  if (!drawing) return; const g = pickGround(ev, true); if (!g) return;
  const lastP = drawing.points[drawing.points.length - 1], step = Math.max(80, (camera.position.y - groundAt(camera.position.x, camera.position.z)) * 0.02);
  if (Math.hypot(g[0] - lastP[0], g[1] - lastP[1]) > step) { drawing.points.push(g); drawStrokes(drawing); }
});
addEventListener('pointerup', () => {
  if (!drawing) return;
  if (drawing.points.length > 1) { state.strokes.push(drawing); updateCode(); ui.toast('Stroke added: make the world again to see it'); }
  drawing = null; drawStrokes();
});
// a share code pasted into the address of an open page makes that world (as opening the link would)
addEventListener('hashchange', () => {
  const d = decode(location.hash.slice(1)); if (!d || location.hash.slice(1) === encode(state.settings, state.strokes)) return;
  state.settings = { ...DEFAULTS, ...d.settings }; state.strokes = d.strokes; ui.setSettings(state.settings); drawStrokes();
  director.stop(); ui.touring(false); ui.hideStart(); runDeepTime(); ui.toast('A shared world: deep time is making it');
});
function share() {
  const c = updateCode(), url = location.origin + location.pathname + '#' + c;
  navigator.clipboard?.writeText(url).then(() => ui.toast('Link copied: anyone opening it gets this world'), () => ui.toast(`Share code: ${c}`));
}

// ---- overlays
const OVERLAY = { geology: 1, rain: 2, biome: 3, flood: 4, city: 5 };
function setOverlay(name) {
  if (!name) { terrain.U.overlayMix.value = 0; return; }
  if (OVERLAY[name]) terrain.U.overlay.value = OVERLAY[name];
  else { const g = city.overlay?.(name); if (g && pack) terrain.setOverlayField(resample(g, pack.grid)); terrain.U.overlay.value = 5; }
  terrain.U.overlayMix.value = 1;
}
// a city grid onto the world's grid (nearest)
function resample(g, w) {
  const out = new Float32Array(w.nx * w.nz);
  for (let k = 0; k < w.nz; k++) for (let i = 0; i < w.nx; i++) {
    const x = w.origin[0] + (i + 0.5) * w.dx, z = w.origin[1] + (k + 0.5) * w.dx, a = Math.floor((x - g.origin[0]) / g.dx), b = Math.floor((z - g.origin[1]) / g.dx);
    if (a >= 0 && b >= 0 && a < g.nx && b < g.nz) out[k * w.nx + i] = g.data[b * g.nx + a];
  }
  return out;
}

// ---- the flood
function toggleFlood() {
  if (flood.running) { flood.stop(); ui.setFloodRunning(false); ui.setFloodNote(''); return; }
  if (!pack) return;
  // the window: the city and its river crossing (or the main river's lowest reach), with room round both
  const f = city.focus?.() ?? null, rm = riverMouth(pack), a = f?.centre ?? rm, b = mainRiverStart(pack) ?? f?.bridge ?? rm;
  const centre = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], span = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const size = q.has('floodsize') ? +q.get('floodsize') : Math.min(8192, Math.max(5120, span * 1.5 + 2500)), dx = q.has('flooddx') ? +q.get('flooddx') : Math.max(8, Math.round(size / 640));
  flood.start({ centre, size, dx, obstacles: city.obstacles?.() ?? null });
  ui.setFloodRunning(true);
}
// the city's glow in the haze: from its extent and its year (none for a village by candle; gas, electric, sodium, LEDs)
let glowYear = null, glowAt = 0;
function cityGlow() {
  const y = Math.round(state.year ?? city.eras?.[city.eras.length - 1]?.year ?? 2020); if ((y === glowYear && ++glowAt % 120) || !city.focus) return;
  const f = city.focus(); if (!f) return; glowYear = y;
  U.glowAt.value.set(f.centre[0], f.centre[1]); U.glowR.value = f.radius;
  const t = (a, b) => Math.max(0, Math.min(1, (y - a) / (b - a)));
  const k = 0.018 * t(1830, 1880) + 0.035 * t(1900, 1960) + 0.025 * t(1960, 2000);
  const c = y < 1965 ? [1.0, 0.7, 0.42] : y < 2012 ? [1.0, 0.55, 0.22] : [0.95, 0.78, 0.6];
  U.glowC.value.setRGB(c[0] * k, c[1] * k, c[2] * k);
}
function nearestRiverPoint(p, [x, z]) { let best = null, bd = 1e18; for (const r of p.rivers) { if (r.order < 2 && r.id !== p.flood.river) continue; for (let k = 0; k < r.points.length; k += 3) { const d = (r.points[k] - x) ** 2 + (r.points[k + 2] - z) ** 2; if (d < bd) { bd = d; best = [r.points[k], r.points[k + 2]]; } } } return best; }
// where the main river's lowest reach begins (a lake's outlet, or a confluence)
function mainRiverStart(p) { const r = p.rivers.find(v => v.id === p.flood.river); return r ? [r.points[0], r.points[2]] : null; }
function riverMouth(p) { const r = p.rivers.find(v => v.id === p.flood.river) ?? p.rivers[0]; if (!r) return [0, 0]; const n = r.points.length / 3; return [r.points[(n - 1) * 3], r.points[(n - 1) * 3 + 2]]; }

// ---- the picture
const post = new THREE.RenderPipeline(renderer);
const scenePass = pass(scene, camera);
const col = scenePass.getTextureNode('output');
const graded = col.add(bloom(col, 0.12, 0.4, 0.92));
// sun shafts on foot (three's godrays: the sun's shadow map marched along each view ray at half resolution), only when the
// camera is near the ground by day: the picture swaps between two outputs as it crosses (they cost nothing when unused)
const shaftLight = uniform(new THREE.Color(0, 0, 0));
let shafts = null, shaftsOn = false;
try { shafts = godrays(scenePass.getTextureNode('depth'), camera, sun); shafts.raymarchSteps.value = 40; shafts.density.value = 0.45; shafts.maxDensity.value = 0.55; shafts.distanceAttenuation.value = 1.2; }
catch (e) { console.warn('no sun shafts', e); shafts = null; }
const outPlain = q.has('noaa') ? graded : smaa(graded), outShafts = shafts ? (q.has('noaa') ? graded.add(shafts.getTextureNode().r.mul(shaftLight)) : smaa(graded.add(shafts.getTextureNode().r.mul(shaftLight)))) : outPlain;
post.outputNode = outPlain;
// dynamic resolution: the scene drawn at a smaller scale while frames run late, back up when there is room (Daedala's perf:
// steps of a tenth, at most one a second, a scale that failed not retried at once). Off for the tools (?shot, ?perfapi) so
// their pictures and measurements are at full scale; ?dynres=0 turns it off, ?fps= sets the target (60)
const dynres = q.has('shot') || q.has('perfapi') || q.get('dynres') === '0' ? null : createResolution({ target: 1000 / +(q.get('fps') ?? 60), min: 0.6, max: 1, apply: s => { scenePass.setResolutionScale(s); window.__demo.scale = s; } });
function setShafts(on) { if (!shafts || on === shaftsOn || q.has('noshafts')) return; shaftsOn = on; post.outputNode = on ? outShafts : outPlain; post.needsUpdate = true; }
// ?perf: the cost of each part of the picture (shell/perf.js); every part can be switched off to read its cost
let usePost = true, runSims = true, seaOn = true, grassOn = !q.has('nograss');
const vis = (...objs) => on => { for (const o of objs) o.visible = on; };
const perf = q.has('perf') || q.has('perfapi') ? createPerf({ renderer, show: q.has('perf'), frame: () => frame(), parts: {
  terrain: { set: vis(terrain.mesh) }, trees: { set: on => { veg.enabled = on; } }, grass: { set: on => { grassOn = on; if (!on) grass.group.visible = false; else grass.refresh(camera); } }, sea: { set: on => { sea.mesh.visible = seaOn = on; } }, water: { set: vis(waterRoot) },
  sky: { set: vis(sky.dome, sky.stars) }, city: { set: on => { cityRoot.visible = on; } }, flood: { set: vis(flood.group) },
  shadows: { set: on => { sun.castShadow = on; } }, post: { set: on => { usePost = on; } }, sims: { set: on => { runSims = on; } },
} }) : null;
window.__perf = perf;

// ---- phases and the tour
let director = null;
director = createDirector({ camera, nav, ui, groundAt, state, act: a => act(a), city, getPack: () => pack, getDeep: () => dtm, getWorld: () => world, getBaked: () => bakedDefault });
async function act(a) {
  if (a.run) { state.settings = { ...DEFAULTS, ...(a.settings ?? {}) }; state.strokes = a.strokes ?? []; ui.setSettings(state.settings); runDeepTime(); live.seconds = a.seconds ?? 25; }
  if (a.tod != null) { if (a.todRate) { state.todTarget = a.tod; state.todRate = a.todRate; } else setTime(a.tod); }
  if (a.overlay !== undefined) { ui.setOverlayButton(a.overlay); setOverlay(a.overlay); }
  if (a.year != null) { state.yearTarget = a.year; state.yearRate = a.yearRate ?? null; if (!a.yearRate) { state.year = a.year; city.setYear(a.year); } }
  if (a.flood) { if (!flood.running) toggleFlood(); }
  if (a.floodStop) { if (flood.running) toggleFlood(); }
}
function start(p) {
  ui.hideStart(); director.stop(); ui.touring(false);
  if (p === 'tour') { ui.touring(true); director.start(() => { ui.touring(false); state.phase = 'world'; }); return; }
  if (p === 'shape' && !dtm && !pack) runDeepTime();
  ui.hint(p === 'shape' ? 'Move the sliders, draw on the land, then make the world: millions of years in a minute. Drag to look, W A S D Q E to fly.' : 'Drag to look; W A S D to fly, Q and E down and up, the wheel to dive. Walk (top right) to go on foot.');
}
function home() { director.stop(); ui.touring(false); ui.showStart(); }

// ---- first load: the default world is baked; any other code is made live
ui.progress(0.6, 'The default world…');
const code = updateCode();
// (?pack=<name>: another baked pack from web/public/data, for judging candidate worlds)
const baked = q.has('nobake') ? null : await fetchPack('./data/' + (q.get('pack') ?? 'world-default'));
bakedDefault = q.has('pack') ? null : baked;
if (baked && q.has('pack')) { const d = decode(baked.code); if (d) { state.settings = { ...DEFAULTS, ...d.settings }; state.strokes = d.strokes; ui.setSettings(state.settings); world = seedWorld(state.settings, state.strokes, quality); updateCode(); } }
if (baked && (baked.code === code || q.has('pack'))) await applyPack(baked);
else if (!q.has('nodeep')) runDeepTime();
if (q.has('cam')) { const c = q.get('cam').split(',').map(Number); nav.lookAt(new THREE.Vector3(c[0], c[1], c[2]), new THREE.Vector3(c[3], c[4], c[5])); }
if (q.has('year')) { state.year = +q.get('year'); city.setYear(state.year); }
if (q.has('overlay')) setOverlay(q.get('overlay'));
ui.progress(1, 'Ready'); ui.ready();
if (q.has('go')) start(q.get('go'));
if (q.has('flood')) toggleFlood();

let last = performance.now(), frames = 0, acc = 0;
function frame() {
  perf?.begin();
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); dynres?.feed(now - last); last = now;
  director.update(dt);
  nav.update(dt);
  if (dtm && !busy && runSims) {
    // spread the steps over the run's seconds: as many this frame as keep it on time
    const want = Math.min(dtm.steps, Math.round(dtm.steps * Math.min(1, (now - live.t0) / 1000 / live.seconds)));
    const n = Math.min(24, Math.max(0, want - dtm.k));
    if (n) dtm.step(n);
    terrain.syncDeep(dtm.sp);
    if (dtm.climateDue) { busy = true; dtm.tick().finally(() => { busy = false; }); }
    ui.timeline(dtm.progress, `${dtm.label} · ${(dtm.modelYears / 1e6).toFixed(1)} million years`);
    window.__demo.progress = dtm.progress;
    if (dtm.done) { busy = true; finishDeepTime().finally(() => { busy = false; }); }
  }
  if (state.todTarget != null) { const d = state.todTarget - state.tod; if (Math.abs(d) < 0.01) { setTime(state.todTarget); state.todTarget = null; } else setTime(state.tod + Math.sign(d) * Math.min(Math.abs(d), dt * (state.todRate ?? 1))); }
  if (state.yearTarget != null && state.yearRate) { const y = state.year ?? state.yearTarget, d = state.yearTarget - y; state.year = Math.abs(d) < 1 ? state.yearTarget : y + Math.sign(d) * Math.min(Math.abs(d), dt * state.yearRate); city.setYear(state.year); if (state.year === state.yearTarget) state.yearTarget = null; }
  terrain.update(camera); water.year = state.year ?? 2020;
  if (seaOn) sea.update(dt, camera, dtm ? dtm.seaNow : 0);
  // the storm's weather: the sky closes in and rain falls while the flood runs (and a little before it peaks)
  { const want = flood.running ? (flood.time < 4800 ? 1 : 0.4) : 0; storm += (want - storm) * Math.min(1, dt * 0.6);
    weather.set(storm, flood.running ? flood.U.rain.value / 45 : 0, camera);
    if (storm > 0.01) {
      sun.intensity = light.sunI * (1 - 0.8 * storm); hemi.intensity = light.hemiI * (1 - 0.75 * light.day) * (1 - 0.35 * storm); scene.environmentIntensity = light.day * envDay() * (1 - 0.45 * storm);
      U.haze.value.copy(light.haze).lerp(new THREE.Color(0.42, 0.45, 0.48).multiplyScalar(1 - light.night * 0.9), storm * 0.8); U.hazeMix.value = Math.max(light.night, storm * 0.85); U.hazeK.value = (1 + 4 * storm) / 140000;
      U.sunLight.value.copy(light.sunColor).multiplyScalar(sun.intensity);
    } else { U.hazeK.value = 1 / 140000; if (stormWas) setTime(state.tod); }
    stormWas = storm > 0.01; }
  if (flood.running && runSims) { flood.step(Math.min(dt, 0.05) * 120); if (window.__demo.frame % 30 === 0) ui.setFloodNote(`Storm hour ${(flood.time / 3600).toFixed(1)} · the river at ${flood.peakQ().toFixed(0)} m³/s · ${(flood.flooded() / 1e4).toFixed(0)} ha under 30 cm or more`); }
  if (pack) { city.update?.(dt, { camera, tod: state.tod, night: U.night.value, time: now / 1000 }); syncCity(); syncCover(); veg.update(camera); cityGlow();
    if (grassOn) grass.update(camera, camera.position.y - groundAt(camera.position.x, camera.position.z)); }
  // the near shadows follow what the camera looks at; the relief's shadows are redone as the sun moves or the land changes
  // (the map's reach follows the camera's height: about 90 m either side on foot, so sun flecks through a canopy are a
  // tenth of a metre across, out to 600 m from the air)
  { const d = new THREE.Vector3(); camera.getWorldDirection(d); const above = Math.max(1, camera.position.y - groundAt(camera.position.x, camera.position.z));
    const ext = Math.min(600, Math.max(90, above * 2.5 + 70)), ahead = Math.min(ext * 0.7, above * 1.5 + 40);
    if (Math.abs(ext - shadowExt) > shadowExt * 0.08) { shadowExt = ext; Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.normalBias = 0.6 * ext / 600 + 0.05; }
    sun.target.position.copy(camera.position).addScaledVector(d, ahead); sun.target.position.y = groundAt(sun.target.position.x, sun.target.position.z); sun.position.copy(sun.target.position).addScaledVector(light.sunDir, 20000);
    // (the shadow map is drawn again every frame near the ground; higher up every second or fourth frame, or at once when
    // the view has moved a fifth of the map or the sun has moved: between, the last map is read with the matrices it was
    // drawn with, so what stands still keeps its shadow exactly; only moving things' shadows lag a frame or three)
    const every = above < 40 ? 1 : above < 250 ? 2 : 4, moved = shadowAt ? shadowAt.distanceTo(sun.target.position) > ext * 0.2 : true;
    if (window.__demo.frame % every === 0 || moved || shadowsDirty || storm > 0.01) { sun.shadow.needsUpdate = true; (shadowAt ??= new THREE.Vector3()).copy(sun.target.position); }
    // the eye adapts: under a canopy on foot the picture opens up (a heuristic from the tree cover round the camera)
    const canopy = pack && above < 40 ? worldApi.sample('vegetation', camera.position.x, camera.position.z) : 0, want = 1 + 0.7 * canopy * Math.max(0, Math.min(1, (40 - above) / 32)) * light.day;
    adapt += (want - adapt) * Math.min(1, dt * 1.5); renderer.toneMappingExposure = light.exposure * adapt;
    // ...and in the open near the ground by day the sky's fill light is a quarter less (a street of sunlit walls and pavements:
    // shadows read as shadows, not a pale wash), all of it back by 150 m up
    const low = Math.max(0, Math.min(1, (150 - above) / 120)) * (1 - canopy);
    scene.environmentIntensity = light.day * envDay() * (1 - 0.45 * storm) * (1 - 0.25 * low);
    // shafts on foot by day (with hysteresis), their light the sun's, stronger under trees
    if (usePost) setShafts(shaftsOn ? above < 90 && light.day > 0.2 : above < 60 && light.day > 0.25);
    // (the shafts are the forest's, under its canopy: in an open street they were a veil of sunlight over the whole picture)
    shaftLight.value.copy(light.sunColor).multiplyScalar(light.sunI * light.day * (0.01 + 0.16 * canopy) * (1 - storm)); }
  if (window.__demo.frame % (dtm ? 30 : 240) === 0 || shadowsDirty) { terrain.updateShadows(light.sunDir); shadowsDirty = false; }
  if (usePost) post.render(); else renderer.render(scene, camera);
  perf?.end();
  frames++; acc += dt; window.__demo.frame++;
  if (acc > 1) { window.__demo.fps = Math.round(frames / acc); frames = 0; acc = 0; }
  if (window.__demo.frame > 5) window.__demo.ready = true;
  window.__demo.phase = state.phase; window.__demo.tod = +state.tod.toFixed(2);
  if (q.has('gpu') && window.__demo.frame % 10 === 0) renderer.resolveTimestampsAsync('render').then(() => { window.__demo.gpuRender = +(renderer.info.render.timestamp ?? 0).toFixed(2); }).catch(() => {});
}
renderer.setAnimationLoop(frame);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
Object.assign(window, { __start: p => start(p), __water: water, __piers: () => bridgePiers(city.plan, pack), __terrain: terrain, __world: worldApi, __cam: camera, __nav: nav, __pack: () => pack, __dtm: () => dtm, __city: city, __flood: flood, __act: a => act(a), __setTime: setTime, __director: director, __veg: veg });
