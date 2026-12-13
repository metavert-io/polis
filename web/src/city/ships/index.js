// The ships (ships/): the harbour's traffic by era, on the city's harbour plan (harbour.js, made in the city's worker),
// moved by the fleet (fleet.js) on the harbour's own clock, drawn with the baked models (draw.js) floating on the world's
// sea, with wakes, funnel smoke and lights (fx.js), the harbour's own structures and its working cranes (works.js), and a
// name card for the ship under a click (card.js).
//   createShips(host, { look, group }) -> { group, setPlan(harbour, plan), setYear(year), update(dt, { camera, tod, night }),
//     pick(event), stats, fleet }
// The clock: tau runs `speed` times real time (?shipspeed=, default 3): ships move a little faster than life, and a berth
// holds a ship for minutes, not days. The fleet is made again when the year settles in another period or ten years on.
import * as THREE from 'three/webgpu';
import { TYPES, periodOf } from './types.js';
import { createFleet } from './fleet.js';
import { shipMaterial, loadShipModels, createShipMeshes, floatOn } from './draw.js';
import { createWakes, createSmoke, createGlows } from './fx.js';
import { createWorks } from './works.js';
import { createCard } from './card.js';
import { createSails } from './sails.js';

export function createShips(host, { look, getCity = () => null }) {
  const q = new URLSearchParams(location.search);
  const speed = +(q.get('shipspeed') ?? 3), U = { ...look.U, ...(host.light?.U ?? {}) };
  const group = new THREE.Group(); group.name = 'city-ships';
  const sea = host.sea, world = host.world, renderer = host.renderer;
  const { material, DECK } = shipMaterial({ U: look.U, sea });
  let models = null, meshes = null, H = null, fleet = null, plan = null, year = 2020, built = null, tau = 1e5, todNow = 13, lastYearChange = 0, wantYear = null;
  const ready = loadShipModels().then(r => {
    if (!r) { console.warn('ships: not baked (npm run bake)'); return; }
    models = r.models;
    for (const [name, M] of Object.entries(models)) { const k = Object.keys(TYPES).indexOf(name); DECK.set(k, M.deck); }
    meshes = createShipMeshes(models, material, group);
  });
  const wakes = createWakes({ sea, U: look.U });
  group.add(wakes.mesh);
  const glows = createGlows({ U }); group.add(glows.mesh);
  let smoke = null; try { smoke = createSmoke(renderer, { U: look.U }); group.add(smoke.mesh); } catch (e) { console.warn('ships: no smoke', e); }
  const works = createWorks({ look, world, group });
  const sails = createSails({ U: look.U, group });
  const card = createCard(host);
  const M = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'YZX'), Qn = new THREE.Quaternion(), Vv = new THREE.Vector3(), frustum = new THREE.Frustum(), PM = new THREE.Matrix4(), sph = new THREE.Sphere();
  const stats = { ships: 0, drawn: [0, 0, 0], culled: 0, period: -1, cpu: 0, lights: 0, wakes: 0 };
  let posesNow = [];

  function rebuild(y) {
    if (!H) return;
    wakes.clear();
    // (the ferry: a transport line's path and headway when the city has them; else the harbour's own)
    const city = getCity(), lines = city?.transport?.lines ? (() => { try { return city.transport.lines(y); } catch { return null; } })() : null;
    fleet = createFleet(H, { year: y, tau, tod: todNow, seed: 7, lines });
    built = { year: y, period: periodOf(y) };
    wakes.clear(); works.setYear(y, H, fleet);
    stats.period = built.period;
  }
  function setYear(y) {
    year = y;
    if (!H) return;
    if (!built) { rebuild(y); return; }
    // (scrubbing: the fleet again when the year has moved into another period or by ten years, at most every 0.7 s:
    // a fleet takes 10 to 60 ms to make, warmed up so its ships already lie at their berths)
    if (periodOf(y) !== built.period || Math.abs(y - built.year) >= 10) wantYear = y;
    works.setYear(y, H, fleet);
  }
  function update(dt, { camera, tod, night }) {
    const t0 = performance.now();
    tau += dt * speed;
    // (a jump in the day: the boats' trips are planned again, so their old tracks would hang in the water)
    if (tod !== undefined && Math.abs(tod - todNow) > 0.25) wakes.clear();
    todNow = tod ?? todNow;
    if (wantYear !== null && t0 - lastYearChange > 700) { rebuild(wantYear); wantYear = null; lastYearChange = t0; }
    if (!fleet || !meshes) { meshes?.begin(); meshes?.end(); return; }
    fleet.update(tau, todNow);
    const cam = camera.position, cx = cam.x, cz = cam.z, above = cam.y;
    PM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(PM);
    const poses = fleet.posesAt(tau), lights = night > 0.25 ? Math.min(1, (night - 0.25) / 0.35) : 0;
    meshes.begin(); glows.begin(); sails.begin();
    const moving = [], funnels = [];
    stats.ships = poses.length; stats.drawn = [0, 0, 0]; stats.culled = 0;
    posesNow = [];
    for (const p of poses) {
      const s = p.ship, T = TYPES[s.type], Mm = models[s.type]; if (!Mm) continue;
      // types the year has outlived (while the year is still moving): not drawn
      if (year < T.years[0] - 5 || year > T.years[1] + 5) continue;
      const dCam = Math.hypot(p.x - cx, p.z - cz, above);
      const lod = dCam < Math.max(420, s.L * 5) ? 0 : dCam < 3200 + s.L * 10 ? 1 : dCam < 16000 ? 2 : 3;
      if (lod > 2) { stats.culled++; continue; }
      const r = Math.max(s.L * 0.6, (Mm.box[4] ?? 20));
      sph.center.set(p.x, r * 0.3, p.z); sph.radius = r + 10;
      const visible = frustum.intersectsSphere(sph);
      // floating (on the beach: resting on its keel on the sand)
      let fp;
      if (p.state === 'drawn up on the beach') { const b = H.berths.find(x => x.id === s.home?.id); fp = { y: (b?.ground ?? 0.5) + T.hull.draft * 0.85, pitch: 0.05, roll: 0.12, waveK: 0 }; }
      else fp = floatOn(sea, world, s, p.x, p.z, p.yaw, cx, cz, dCam);
      posesNow.push({ p, s, fp, T, Mm });
      if (p.v > 0.5 && p.state !== 'drawn up on the beach') moving.push({ id: s.id, x: p.x, z: p.z, yaw: p.yaw, v: p.v, B: s.B, L: s.L });
      if (!visible) { stats.culled++; continue; }
      const k = meshes.typeIndex[s.type], wear = T.wood ? 0.2 : T.years[0] > 1950 ? 0.25 : 0.8, look4 = [k, s.livery, fp.waveK, wear];
      const lit = lights * (p.state === 'laid up for the night' ? 0.3 : 1);
      if (meshes.add(s.type, lod, p.x, fp.y, p.z, p.yaw, fp.pitch, fp.roll, look4, [lit, 0, 0, 0])) stats.drawn[lod]++;
      // sails: set at sea, taken in inside the harbour and at a berth
      if (T.sails && lod < 2) {
        const dr = Math.hypot(p.x - H.roads[0], p.z - H.roads[1]), set = p.leg?.kind === 'path' || p.leg?.kind === 'circle' ? Math.min(1, Math.max(0, (dr - 220) / 400)) * Math.min(1, p.v / 1.2) : 0;
        const fill = p.state === 'sailing in the bay' || p.state === 'fishing' ? 1 : set;
        sails.add(s, T, p.x, fp.y, p.z, p.yaw, fp.pitch, fp.roll, fill, lod);
      }
      // smoke: steamers under way burn harder; berthed ones bank their fires
      if (T.smoke && Mm.funnels?.length && lod < 2 && dCam < 2800) {
        const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
        for (const [fx, fy, fz, fr] of Mm.funnels) funnels.push({ at: [p.x + c * fx - sn * fz, fp.y + fy + fx * Math.sin(fp.pitch), p.z + sn * fx + c * fz], r: fr, heat: p.v > 0.5 ? 2.2 : 0.9, rate: p.v > 0.5 ? 3.5 : 0.9 });
      }
      // lights
      if (lights > 0 && dCam < 9000) addLights(s, T, p, fp, lit);
    }
    meshes.end(); sails.end();
    // the harbour's own lights and its works (cranes and their loads), the wakes, the smoke
    works.update(dt, { tau, camera, lights, glows, fleet, poses: posesNow });
    glows.end(); stats.lights = glows.count;
    wakes.update(dt * speed, moving, cx, cz, above); stats.wakes = moving.length;
    if (smoke) { const wd = host.world?.pack?.climate?.wind ?? [1, 0]; smoke.update(dt, funnels, [wd[0] * 3, wd[1] * 3]); }
    card.update(camera, posesNow);
    stats.cpu = +(performance.now() - t0).toFixed(2);
  }
  // navigation lights: masthead (white, forward, high), sidelights (red to port, green to starboard), stern (white), deck
  function addLights(s, T, p, fp, lit) {
    const L = T.lights; if (!L) return;
    const c = Math.cos(p.yaw), sn = Math.sin(p.yaw), cr = Math.cos(fp.roll), place = (x, y, z) => [p.x + c * x - sn * z, fp.y + y + x * Math.sin(fp.pitch), p.z + sn * x + c * z];
    const under = p.leg?.kind !== 'hold' && p.state !== 'drawn up on the beach';
    if (L.lantern) { const q = place(L.lantern[0], L.lantern[1], 0); glows.add(...q, 0.35, 1.0, 0.72, 0.35, 3 * lit, fp.y); }
    if (under) {
      if (L.mast) { const q = place(L.mast[0], L.mast[1], 0); glows.add(...q, 0.45, 1, 0.97, 0.9, 6 * lit, fp.y); }
      if (L.mast2) { const q = place(L.mast2[0], L.mast2[1], 0); glows.add(...q, 0.45, 1, 0.97, 0.9, 5 * lit); }
      if (L.side) { const hb = s.B / 2 * 0.95; const qa = place(L.side[0], L.side[1], -hb), qb = place(L.side[0], L.side[1], hb); glows.add(...qa, 0.4, 1, 0.06, 0.04, 6 * lit, fp.y); glows.add(...qb, 0.4, 0.05, 1, 0.25, 6 * lit, fp.y); }
      if (L.stern) { const q = place(L.stern[0], L.stern[1], 0); glows.add(...q, 0.35, 1, 0.95, 0.85, 4 * lit); }
    } else if (L.mast || L.lantern) {
      // at anchor or alongside: an all-round white light (and deck lights below)
      const q = place(L.mast ? L.mast[0] : L.lantern[0], (L.mast ? L.mast[1] : L.lantern[1]), 0); glows.add(...q, 0.4, 1, 0.92, 0.8, 4 * lit, fp.y);
    }
    void cr;
    if (L.deck) for (let i = 0; i < Math.min(L.deck, 24); i++) {
      const x = (i / Math.max(1, L.deck - 1) - 0.5) * s.L * 0.8, side = i % 2 ? 1 : -1, q = place(x, (models[s.type].deck ?? 2) + 2.5 + (i % 3) * 2.6, side * s.B * 0.42);
      glows.add(...q, 0.3, 1, 0.8, 0.5, 1.6 * lit, fp.y);
    }
  }
  // the ship under a click (the city's own picking first: this only for clicks the city does not use)
  function pick(ray) {
    let best = null, bt = Infinity; const o = ray.origin, d = ray.direction;
    for (const it of posesNow) {
      const { p, s, fp, Mm } = it, b = Mm.box; if (Math.hypot(p.x - o.x, p.z - o.z) > 9000) continue;
      // into the ship's frame (its heading only), against its box
      const c = Math.cos(-p.yaw), sn = Math.sin(-p.yaw), ox = o.x - p.x, oz = o.z - p.z, oy = o.y - fp.y;
      const lo = [ox * c - oz * sn, oy, ox * sn + oz * c], ld = [d.x * c - d.z * sn, d.y, d.x * sn + d.z * c];
      let t0 = 0, t1 = 1e9; const mn = [b[0], b[1], b[2]], mx = [b[3], b[4], b[5]];
      for (let a = 0; a < 3; a++) { if (Math.abs(ld[a]) < 1e-9) { if (lo[a] < mn[a] || lo[a] > mx[a]) { t0 = 1e9; break; } continue; } let ta = (mn[a] - lo[a]) / ld[a], tb = (mx[a] - lo[a]) / ld[a]; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); }
      if (t0 <= t1 && t0 < bt) { bt = t0; best = it; }
    }
    if (best) card.show(best, { H, models, year, fleet }); else card.hide();
    return !!best;
  }
  return {
    group, ready, stats, pick,
    setPlan(harbour, p) { H = harbour; plan = p; built = null; works.setPlan(harbour, p); if (H) rebuild(year); },
    setYear, update,
    get fleet() { return fleet; }, get harbour() { return H; }, get tau() { return tau; }, set tau(v) { tau = v; },
    get poses() { return posesNow; },
    dispose() { card.dispose(); group.clear(); },
  };
}
