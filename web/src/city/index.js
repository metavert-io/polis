// Polis: the city. createCity(host) -> the city the shell drives. build(pack) hands the pack to the city's
// worker (worker.js), which plans the whole history on the land (plan.js, with Daedala's networks, streets, parcels, land
// value, buildings, bridges, rail and traffic) and makes its geometry off the page's thread; the page draws what comes back
// with each thing's years in its vertices, so setYear only moves a uniform. Near the camera the buildings are swapped for
// their close-up detail (near.js, made in the worker tile by tile). update(dt) runs traffic, people, birds and the night.
// groundEdits, obstacles and overlays for the world.
import * as THREE from 'three/webgpu';
import { storage } from 'three/tsl';
import { Network } from 'daedala/city';
import { ERAS } from './plan.js';
import { createLook } from './look.js';
import { makeGround } from './edits.js';
import { createLife } from './life.js';
import { createNear } from './near.js';
import { createDress } from './dress.js';
import { createPeople } from './people.js';
import { createCars } from './cars.js';
import { pointInPolygon } from 'daedala/city';
import { signAtlas } from './signs.js';
import { createUI } from './ui.js';
import { createTransport } from './transport/index.js';
import { createEconomyLayer } from './economy/layer.js';
import { economyAPI } from './economy/api.js';
import { createFire } from './fire/index.js';
import { createShips } from './ships/index.js';
import { createLampGlows, createLampPools } from './nightlights.js';
import { createAir } from './air/index.js';
import { tourMoments } from './tour.js';

export async function createCity(host) {
  const { world, renderer, scene } = host;
  window.__cityHost = host;   // (for the profiling and shot tools)
  // the weathering tiles baked from Daedala's weather op (npm run bake); neutral until they load (or if not baked)
  const weatherTex = new THREE.DataTexture(new Uint8Array(144 * 48 * 4), 144, 48, THREE.RGBAFormat);
  weatherTex.magFilter = THREE.LinearFilter; weatherTex.minFilter = THREE.LinearMipmapLinearFilter; weatherTex.generateMipmaps = true; weatherTex.needsUpdate = true;
  Promise.all([fetch('./data/city/weather.json').then(r => (r.ok ? r.json() : null)), fetch('./data/city/weather.bin').then(r => (r.ok ? r.arrayBuffer() : null))]).then(([meta, bin]) => {
    if (!meta || !bin || meta.width * meta.height * 4 !== bin.byteLength) return;
    weatherTex.image = { data: new Uint8Array(bin), width: meta.width, height: meta.height }; weatherTex.needsUpdate = true;
  }).catch(() => {});
  const look = createLook({ weather: weatherTex, signs: signAtlas() }), group = new THREE.Group(); group.name = 'city';
  const settings = { seed: 11, drop: null, zones: null, highways: [] };
  let cover = null, coverVersion = 0, coverYear = null;
  let fire = null;
  let transport = null;
  let econ = null, econApi = economyAPI(null);
  let lampGlows = null, lampPools = null, plan = null, life = null, near = null, dress = null, people = null, cars = null, year = ERAS[ERAS.length - 1].year, editsVersion = 0, editsKey = -1, editYears = null, edits = null, obst = null, obstKey = null, building = false, pack = null;
  const show = { cars: true, people: true, birds: true, detail: true, ships: true };
  // the harbour's ships (ships/): made once, given each build's harbour plan
  const ships = createShips(host, { look, getCity: () => city });
  // a click (not a drag) on a ship opens its card
  { const el = renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let down = null;
    el.addEventListener('pointerdown', ev => { if (ev.button === 0) down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; });
    el.addEventListener('pointerup', ev => {
      if (!down || ev.button !== 0) return; const d = Math.hypot(ev.clientX - down.x, ev.clientY - down.y), dt = performance.now() - down.t; down = null;
      if (d > 5 || dt > 600 || !show.ships) return;
      const r = el.getBoundingClientRect(); ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, host.camera); if (!air.pick(ray.ray)) ships.pick(ray.ray);   // aircraft first
    }); }

  // the worker, and replies by type (one waiting promise for a build; tiles to the near layer)
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const air = createAir(host, { look, request: (y, key) => worker.postMessage({ type: 'air-day', year: y, key }), getCity: () => city });
  let waitBuild = null, onProgress = null;
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'progress') onProgress?.(m.v, m.what);
    else if (m.type === 'built') { waitBuild?.resolve(m); waitBuild = null; }
    else if (m.type === 'edits') { if (m.editsKey !== editsKey) return; edits = m.edits; obst = { key: Math.round(m.year), grid: m.obstacles }; obstKey = obst.key; editsVersion++; }
    else if (m.type === 'obstacles') { obst = { key: m.key, grid: m.grid }; }
    else if (m.type === 'cover') { cover = m.cover; coverVersion++; }
    else if (m.type === 'tile') near?.onTile(m);
    else if (m.type === 'crowd') people?.onCrowd(m);
    else if (m.type === 'fire') fire?.onRecord(m);
    else if (m.type === 'air-day') air.onDay(m);
    else if (m.type === 'error') { console.error('city worker:', m.what, m.message); if (m.what === 'build') { waitBuild?.reject(new Error(m.message)); waitBuild = null; } }
  };

  // the ground as it will be drawn: the world's ground with this city's edits blended in (edits.js: makeGround)
  const ground = makeGround(world, () => edits);
  const versionAt = y => (editYears ? editYears.lines.filter(v => v <= y).length * 100 + editYears.eras.filter(v => v <= y).length : 0);

  async function build(p, { onProgress: op } = {}) {
    if (building) return; building = true; pack = p;
    const t0 = performance.now(), progress = (v, what) => { op?.(v); host.ui.status(`City: ${what ?? ''} ${Math.round(v * 100)}%`); };
    try {
      near?.dispose(); near = null;
      for (const c of [...group.children]) { if (c === ui.zoneMesh || c === ships.group || c === air.group) continue; group.remove(c); c.traverse?.(o => { o.geometry?.dispose?.(); }); }
      onProgress = progress;
      const m = await new Promise((resolve, reject) => { waitBuild = { resolve, reject }; worker.postMessage({ type: 'build', pack, settings: { ...settings }, year }); });
      onProgress = null;
      progress(0.95, 'drawing');
      // the plan the page keeps: the network rebuilt, the rest as sent
      plan = { ...m.lite, net: Network.fromJSON(m.lite.net) };
      births = deaths = null; infoYear = null; extentCache.clear();
      cover = m.cover; coverYear = m.cover.year; coverVersion++;
      editYears = m.editYears; editsKey = m.editsKey; edits = m.edits; obst = { key: Math.round(year), grid: m.obstacles }; obstKey = obst.key; editsVersion++;
      // the buildings and structures, by chunk
      const lifeAttr = new THREE.StorageBufferAttribute(m.built.life, 4), lifeBuf = storage(lifeAttr, 'vec4', m.built.life.length / 4).toReadOnly();
      const flagArr = new Float32Array(m.built.life.length / 4), flagAttr = new THREE.StorageBufferAttribute(flagArr, 1), flagBuf = storage(flagAttr, 'float', flagArr.length).toReadOnly();
      fire?.dispose(); fire = createFire({ host, city, lite: m.lite, worker, ground, ids: m.built.life.length / 4 }); group.add(fire.group);
      const mat = look.buildingMaterial({ lifeBuf, flagBuf, fire: fire.look });
      const built = new THREE.Group(); built.name = 'city-built';
      for (const c of m.built.chunks) {
        if (!c) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(c.position, 3)); g.setAttribute('uv', new THREE.BufferAttribute(c.uv, 2));
        g.setAttribute('mb', new THREE.BufferAttribute(c.mbid, 1)); g.setAttribute('face', new THREE.BufferAttribute(c.face, 1));
        g.setIndex(new THREE.BufferAttribute(c.index, 1)); g.computeBoundingSphere(); g.computeBoundingBox();
        const mesh = new THREE.Mesh(g, mat); mesh.name = 'city-chunk'; mesh.receiveShadow = true; mesh.castShadow = true; built.add(mesh);
      }
      group.add(built);
      // the streets, by chunk
      const streets = new THREE.Group(); streets.name = 'city-streets'; const rmat = look.roadMaterial();
      for (const c of m.roads.chunks) {
        if (!c) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(c.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(c.normal, 3)); g.setAttribute('uv', new THREE.BufferAttribute(c.uv, 2));
        g.setAttribute('road', new THREE.BufferAttribute(c.road, 4)); g.setAttribute('roadOld', new THREE.BufferAttribute(c.roadOld, 1)); g.setAttribute('roadW', new THREE.BufferAttribute(c.roadW, 1));
        g.setIndex(new THREE.BufferAttribute(c.index, 1)); g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, rmat); mesh.name = 'city-street-chunk'; mesh.receiveShadow = true; streets.add(mesh);
      }
      group.add(streets);
      near = createNear({ worker, look, lifeBuf, flagArr, flagAttr, ground, keys: m.tiles, fire: fire.look });
      group.add(near.group);
      life = createLife(plan, { look, ground, renderer, scene });
      group.add(life.group);
      const ring = plan.walls?.ring;
      dress = createDress(plan, { look, ground, world, inOld: (x, z) => !!ring && pointInPolygon(x, z, ring), lite: m.lite });
      group.add(dress.group);
      // the street lamps as lights seen from afar (nightlights.js)
      lampGlows = createLampGlows(plan, { look, ground, world }); group.add(lampGlows.mesh);
      lampPools = createLampPools(plan, { look, ground }); group.add(lampPools.mesh);
      people = createPeople(plan, { look, ground, worker, stalls: () => dress?.items });
      group.add(people.group);
      try { transport?.dispose?.(); transport = createTransport(plan, { look, ground, world, host, lite: m.lite, getCity: () => city }); group.add(transport.group); } catch (e) { console.warn('transport', e); transport = null; }
      cars = createCars(plan, { look, ground, transport });
      group.add(cars.group);
      econApi = economyAPI(m.lite.economy);   // the economy's works, smoke, wheels, yards and rafts
      econ = createEconomyLayer(plan, { look, ground, world }); group.add(econ.group);
      if (!ships.group.parent) group.add(ships.group);
      air.setPlan(m.lite.air ?? null); if (!air.group.parent) group.add(air.group);
      ships.setPlan(m.harbour ?? null, plan); ships.setYear(year);
      applyShow();
      const ms = Math.round(performance.now() - t0);
      plan.stats = { ms, workerMs: m.ms, planMs: m.planMs, buildings: m.built.stats.buildings, skipped: m.built.stats.skipped, tris: m.built.stats.tris + m.roads.tris, verts: m.built.stats.verts + m.roads.verts };
      setYear(year);
      host.ui.status(`City built in ${(ms / 1000).toFixed(1)} s (planned off the page's thread)`);
      window.__cityStats = { ...plan.stats, times: plan.times };
    } finally { building = false; }
  }
  // the flood's obstacles for the year (asked again when the year has moved five years or more since the last)
  function requestObstacles() { const key = Math.round(year); if (obstKey !== null && Math.abs(key - obstKey) < 5) return; obstKey = key; worker.postMessage({ type: 'obstacles', year: key, key }); }

  // buildings standing in a year: births so far less deaths so far (two sorted lists, binary search)
  let births = null, deaths = null, infoAt = 0, infoYear = null;
  const countLE = (arr, y) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= y) lo = m + 1; else hi = m; } return lo; };
  let editsAsked = 0;
  function setYear(y) {
    year = Math.max(ERAS[0].year, Math.min(ERAS[ERAS.length - 1].year, y));
    look.U.year.value = year;
    life?.setYear(year);
    fire?.setYear(year);
    ships.setYear(year);
    air.setYear(year);
    if (editYears) {
      const k = versionAt(year), now = performance.now();
      if (k !== editsKey && now - editsAsked > 150) { editsKey = k; editsAsked = now; worker.postMessage({ type: 'edits', year }); }
    }
    // the land cover again after ten years of scrubbing (or a new era)
    if (plan && coverYear !== null && Math.abs(Math.round(year) - coverYear) >= 10) { coverYear = Math.round(year); worker.postMessage({ type: 'cover', year: coverYear }); }
    const now = performance.now();
    if (plan && (Math.round(year) !== infoYear) && now - infoAt > 200) {
      infoAt = now; infoYear = Math.round(year);
      if (!births) { births = Float64Array.from(plan.buildings.map(b => b.born)).sort(); deaths = Float64Array.from(plan.buildings.map(b => b.died ?? 1e9)).sort(); }
      const era = ERAS.reduce((a, e) => (e.year <= year + 0.5 ? e : a), ERAS[0]);
      const standing = countLE(births, year) - countLE(deaths, year);
      ui.info(`<b>${Math.round(year)}</b> · ${era.name}<br>${standing.toLocaleString()} buildings · ${cars?.count ?? 0} vehicles near<br><span style="font-size:11px">${era.caption}</span>`);
    }
  }
  function applyShow() { if (!life) return; for (const o of life.group.children) if (o.name === 'city-birds') o.visible = show.birds; }

  const city = {
    group, eras: ERAS, overlays: ['suitability', 'landValue', 'traffic', 'noise'],   // noise
    get editsVersion() { return editsVersion; },
    build, setYear,
    update(dt, { camera, tod, night, time } = {}) {
      if (tod !== undefined) look.U.tod.value = tod;
      if (night !== undefined) { look.U.night.value = night; lampGlows?.update(night); }
      if (host.light?.U?.sunDir) look.U.sunDir.value.copy(host.light.U.sunDir.value);
      if (camera) { near?.update(camera, { enabled: show.detail }); dress?.update(camera); lampPools?.update(camera, look.U.night.value); }
      if (life && camera) life.update(dt, { camera, night });
      if (people && camera) people.update(Math.min(dt, 0.1), camera, show.people);
      if (transport && camera) transport.update(Math.min(dt, 0.1), camera);
      if (cars && camera) cars.update(Math.min(dt, 0.1), camera, show.cars);
      if (econ && camera) econ.update(Math.min(dt, 0.1), camera, { time });
      if (fire && camera) fire.update(dt, { camera, night: night ?? look.U.night.value });
      if (camera) { ships.group.visible = show.ships; if (show.ships) ships.update(Math.min(dt, 0.1), { camera, tod: tod ?? look.U.tod.value, night: night ?? look.U.night.value }); }
      if (camera) { air.group.visible = show.air !== false; if (show.air !== false) air.update(Math.min(dt, 0.1), { camera, tod: tod ?? look.U.tod.value, night: night ?? look.U.night.value }); }
      if (window.__cityStats && near) window.__cityStats.near = near.stats;
    },
    obstacles() { if (!plan) return null; requestObstacles(); return obst?.grid ?? null; },
    groundEdits() { return edits; },
    // the city's land cover for the terrain (cover.js): { grid: Uint8 Grid, codes, year }; coverVersion changes with it
    landCover() { return cover; },
    get coverVersion() { return coverVersion; },
    overlay(name) {
      if (!plan) return null;
      { const g = air.overlay(name); if (name === 'noise') return g; }   // Lden by decade (its contours drawn while it shows)
      if (name === 'suitability') return { ...pack.grid, data: plan.suit.total };
      if (name === 'landValue') { const ys = Object.keys(plan.value).map(Number).sort((a, b) => a - b); const yy = ys.reduce((b, v) => (v <= year + 0.5 ? v : b), ys[0]); return plan.value[yy]; }
      if (name === 'traffic') return trafficGrid();
      return null;
    },
    focus() {
      if (!plan) return null;
      const b = plan.bridgeSites[0], ext = extentAt(year);
      return { centre: ext.centre, radius: ext.radius, oldTown: plan.site.centre, harbour: plan.harbour ?? undefined, bridge: b ? [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2] : undefined };
    },
    // the tour's era shots: each era's town as it stands, from the low, seaward side, its hills behind it; a little closer
    // and lower for the small early towns, wider for the modern city; the rail-and-port shot framed on the station and quays
    tourShots() {
      if (!plan) return [];
      const shots = ERAS.map((e, k) => {
        const ext = extentAt(e.year), C0 = ext.centre, g = world.heightAt(C0[0], C0[1]);
        let dir = viewDir(C0); const r = ext.radius;
        let to = [C0[0], g + Math.min(30, r * 0.05), C0[1]];
        let dist = k === 0 ? r * 1.1 + 110 : k < 2 ? r * 1.7 + 180 : k === 2 ? r * 1.5 + 180 : r * 1.2 + 250, up = k === 0 ? r * 0.45 + 50 : k < 2 ? r * 0.7 + 90 : k === 2 ? r * 0.62 + 90 : r * 0.48 + 120;
        // the rail-and-port shot: the station, the line down to the quays and the port, framed close
        if (k === 3 && plan.station && plan.harbour) { const m = [(plan.station[0] + plan.harbour[0]) / 2, (plan.station[1] + plan.harbour[1]) / 2], span = Math.hypot(plan.station[0] - plan.harbour[0], plan.station[1] - plan.harbour[1]); to = [m[0], world.heightAt(m[0], m[1]), m[1]]; dir = viewDir(m); dist = Math.max(700, span * 0.75 + 350); up = dist * 0.4; }
        const side = [-dir[1], dir[0]];
        const from = [to[0] + dir[0] * dist + side[0] * dist * 0.35, to[1] + up, to[2] + dir[1] * dist + side[1] * dist * 0.35];
        from[1] = Math.max(from[1], world.heightAt(from[0], from[2]) + 60);
        return { year: e.year, from, to, caption: e.caption };
      });
      return shots;
    },
    // the city's moments for the tour (tour.js): the great fire, the economy, the canal, trams, after industry
    tourMoments() { return plan ? tourMoments(city, { world }) : []; },
    show(k, on) { show[k] = on; applyShow(); },
    dispose() { ui.dispose(); fire?.dispose(); near?.dispose(); worker.terminate(); group.clear(); },
    get plan() { return plan; },
    get transport() { return transport; },
    get economy() { return econApi; },   // (sites, flows, events, jobs)
    econStats: () => econ?.stats(),   // (the tools)
    get econLayer() { return econ; },
    get near() { return near; },
    get dress() { return dress; },
    get fire() { return fire?.api ?? null; },   // city.fire
    get ships() { return ships; },
    get air() { return air.api; },   // city.air
  };
  // where the town stands in a year: the centroid of its buildings then and the radius holding 85% of them
  const extentCache = new Map();
  function extentAt(y) {
    const key = Math.round(y / 5); if (extentCache.has(key)) return extentCache.get(key);
    const pts = []; for (const b of plan.buildings) if (b.lot && b.born <= y && (b.died ?? 1e9) > y) pts.push(b.lot[0]);
    if (!pts.length) pts.push(plan.site.centre);
    let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= pts.length; cz /= pts.length;
    const d = pts.map(p => Math.hypot(p[0] - cx, p[1] - cz)).sort((a, b) => a - b);
    const out = { centre: [cx, cz], radius: Math.max(150, d[Math.floor(d.length * 0.85)] ?? 150) };
    extentCache.set(key, out); return out;
  }
  // the side to look from: toward the lowest ground round the town (the sea or the valley floor), so the hills stand behind
  function viewDir(c) {
    let best = [0, 1], bh = Infinity;
    for (let a = 0; a < 16; a++) { const d = [Math.cos(a / 8 * Math.PI), Math.sin(a / 8 * Math.PI)]; let h = 0; for (const r of [800, 1600, 2400]) h += world.baseHeightAt(c[0] + d[0] * r, c[1] + d[1] * r); if (h < bh) { bh = h; best = d; } }
    return best;
  }
  // the traffic overlay: cars that used each street lately, on a 40 m grid
  function trafficGrid() {
    const C = plan.site.centre, R = 5200, dx = 40, n = Math.ceil(2 * R / dx), G = { nx: n, nz: n, dx, origin: [C[0] - R, C[1] - R], data: new Float32Array(n * n) };
    const net = plan.net;
    for (const e of net.edges()) {
      const a = net.attr[e]; if (a.kind < 1 || a.year > year || (a.until ?? 1e9) <= year) continue;
      const w = [0, 0.15, 0.55, 1][a.kind] ?? 0.2, L = net.length(e);
      for (let s = 0; s <= L; s += 20) { const x = net.x[net.a[e]] + (net.x[net.b[e]] - net.x[net.a[e]]) * s / (L || 1), z = net.z[net.a[e]] + (net.z[net.b[e]] - net.z[net.a[e]]) * s / (L || 1), i = Math.floor((x - G.origin[0]) / dx), k = Math.floor((z - G.origin[1]) / dx); if (i >= 0 && k >= 0 && i < n && k < n) G.data[k * n + i] = Math.max(G.data[k * n + i], w * (year >= 1905 ? 1 : 0.2)); }
    }
    for (const h of plan.highways) if (h.year <= year) for (const p of h.pts) { const i = Math.floor((p[0] - G.origin[0]) / dx), k = Math.floor((p[1] - G.origin[1]) / dx); if (i >= 0 && k >= 0 && i < n && k < n) G.data[k * n + i] = 1; }
    return G;
  }
  // what the panel does (settle, zones, a highway), also for the tour and for tests: apply({ drop | zones | highway | highways })
  async function apply(change) {
    if ('drop' in change) settings.drop = change.drop;
    if ('zones' in change) settings.zones = change.zones;
    if (change.highway) settings.highways = [...settings.highways, change.highway];
    if ('highways' in change) settings.highways = change.highways;
    await build(pack ?? world.pack);
  }
  city.apply = apply;
  const ui = createUI(host, city, { onRebuild: apply });
  group.add(ui.zoneMesh);
  return city;
}
