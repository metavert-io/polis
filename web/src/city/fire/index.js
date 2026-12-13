// The city's fires on the page. The records come from the worker (the great fire and
// later fires planned with the history; the start-a-fire tool's and random fires on request); one record is shown at a
// time, chosen by the year or by what was asked for. Its story clock (seconds since it started) drives everything:
// the buildings' own materials (fire/look.js: windows glowing, soot and char, roofs opening, walls falling in, ruins
// smouldering until they are cleared or rebuilt), the flames (flames.js), the smoke column and the fire's light
// (plume.js), the engines and the water (engines.js) and the sound (sound.js). Playing a fire runs its story time at
// minutes to hours a second and turns the time of day with it (host.act), so the great fire burns through the night and
// the next day. Far off it costs a few hundred cards and a few hundred puffs; nothing is sent per frame but the puffs and
// the moving engines.
import * as THREE from 'three/webgpu';
import { uniform, uv, vec3, vec4, smoothstep, mx_noise_float, time } from 'three/tsl';
import { pointInPolygon, centroid } from 'daedala/city';
import { createFireLook } from './look.js';
import { createFlames } from './flames.js';
import { createPlume } from './plume.js';
import { createEngines } from './engines.js';
import { createFireSound } from './sound.js';
import { createSparks } from './sparks.js';
import { createDebris } from './debris.js';
import { createPlaques } from './plaques.js';
import { createFireUI } from './ui.js';
import { GREAT_FIRE, SECONDS_PER_YEAR as SPY, fireRules, serviceAt, wallOf, SERVICES } from './rules.js';

const INF = 1e9;
const windAt = (rec, h, base) => {
  if (rec.kind !== 'great') return { speed: rec.wind.speed, toward: rec.wind.toward };
  const W = GREAT_FIRE.weather; let a = W[0], b = W[W.length - 1];
  for (let i = 0; i + 1 < W.length; i++) if (h >= W[i][0] && h <= W[i + 1][0]) { a = W[i]; b = W[i + 1]; break; }
  const f = b[0] > a[0] ? Math.max(0, Math.min(1, (h - a[0]) / (b[0] - a[0]))) : 0, deg = (a[2] + (b[2] - a[2]) * f) * Math.PI / 180;
  const v = base ?? rec.wind.toward, c = Math.cos(deg), s = Math.sin(deg);
  return { speed: a[1] + (b[1] - a[1]) * f, toward: [v[0] * c - v[1] * s, v[0] * s + v[1] * c] };
};

export function createFire({ host, city, lite, worker, ground, ids }) {
  const group = new THREE.Group(); group.name = 'city-fire';
  const look = createFireLook(ids), flames = createFlames(), plume = createPlume(), engines = createEngines({ ground }), sound = createFireSound();
  const sparks = createSparks(host.renderer), debris = createDebris(), plaques = createPlaques({ lite, ground });
  group.add(flames.mesh, plume.group, engines.group, sparks.mesh, debris.group, plaques.mesh);
  const F = lite.fire ?? { great: null, events: [], stations: [], rebuildByYear: {} };
  const B = lite.buildings;
  const state = { rec: null, t: -INF, playing: false, rate: 900, year: 2020, tool: null, random: false, nextRandom: 30, prevT: -INF, waiting: null, keepTod: null };
  // a record ready to show: its buildings with their mesh ids, places and times
  function prepare(rec) {
    if (!rec || rec.prep) return rec;
    const n = rec.b.length, list = [];
    for (let m = 0; m < n; m++) {
      const k = rec.b[m]; if (k < 0) continue;
      const b = B[k], T = rec.T, x = rec.G[m * 4], z = rec.G[m * 4 + 1], A = rec.G[m * 4 + 2], H = rec.G[m * 4 + 3], base = ground(x, z) - 0.3;
      const wall = wallOf(b?.style ?? 0), kind = wall === 'timber' ? 0 : wall === 'concrete' || wall === 'glass' ? 2 : 1;
      // (the ruins stand until the building is cleared (it died) or, for a later fire, rebuilt a year and a half on)
      const rebuilt = rec.kind === 'great' ? Math.min(INF, ((b?.died ?? INF) - rec.year) * SPY) : 1.5 * SPY;
      // (where the flames stand: the eaves, not a chimney or a spire the footprint's height counts)
      const eaves = b?.type === 'shed' ? Math.min(H, 13) : b?.type === 'church' ? Math.min(H, 16) : b?.type === 'tower' ? H : Math.min(H, (b?.storeys ?? 3) * 3.3 + 4);
      list.push({ k, m, ids: [b?.id, b?.towerId].filter(v => v !== undefined), x, z, D: Math.sqrt(4 * Math.max(A, 20) / Math.PI), base, height: eaves, yTop: base + eaves,
        ignite: T[m * 8], full: T[m * 8 + 1], roof: T[m * 8 + 2], collapse: T[m * 8 + 3], out: T[m * 8 + 4], demolished: T[m * 8 + 5], Qmw: T[m * 8 + 6] / 1000, fade: T[m * 8 + 7] < INF ? T[m * 8 + 7] : T[m * 8 + 4],
        rebuilt, kind, seed: ((k * 0.61803) % 1) });
    }
    rec.prep = { list, end: Math.max(0, ...list.map(e => Math.min(e.out, INF / 2))) };
    return rec;
  }
  let shown = null;
  function show(rec) {
    if (rec === shown) return;
    if (shown) { for (const e of shown.prep.list) look.clear(e.ids); }
    shown = rec; debris.clear();
    if (rec) {
      prepare(rec);
      for (const e of rec.prep.list) look.set(e.ids, [e.ignite, e.roof, e.collapse, e.out], [e.demolished, e.base, e.rebuilt, e.kind], [e.full, e.fade, e.Qmw, e.seed]);
      flames.set(rec.prep.list.filter(e => e.ignite < INF));
      engines.set(rec);
      plume.reset();
    } else { flames.set([]); engines.set(null); plume.reset(); }
    look.commit();
  }
  // which record a year shows: the tool's (or a random fire's) if it is the one asked for, else the history's
  const windowOf = rec => (rec.kind === 'great' ? Math.max(1, ...prepare(rec).prep.list.map(e => e.rebuilt / SPY)) : 1.6);
  function recordAt(y) {
    if (state.tool && y >= state.tool.year - 1e-6 && y <= state.tool.year + windowOf(state.tool)) return state.tool;
    let best = null; for (const r of [F.great, ...F.events]) if (r && y >= r.year - 1e-6 && y <= r.year + windowOf(r) && (!best || r.year > best.year)) best = r;
    return best;
  }
  function setYear(y) {
    state.year = y;
    if (state.playing) return;
    const rec = recordAt(y);
    show(rec);
    state.t = rec ? (y - rec.year) * SPY : -INF;
  }
  // ---- playing a fire: story time at `rate` seconds a second (faster once it has burned out), the time of day with it
  function play(rec, { from = -90, rate = null, to = null } = {}) {
    prepare(rec); show(rec);
    state.rec = rec; state.playing = true; state.t = from; state.prevT = from;
    state.rate = rate ?? (rec.kind === 'great' ? 900 : 240);
    state.until = to ?? (rec.kind === 'great' ? 60 * 3600 : rec.prep.end + 4 * 3600);
    state.keepTod = state.keepTod ?? null;
    ui.playing(true);
  }
  function stop() { state.playing = false; ui.playing(false); }
  const act = a => (host.act ? host.act(a) : (a.year != null && city.setYear(a.year)));
  // ---- the start-a-fire tool and random fires: the worker runs them; the page plays them
  let reqKey = 0;
  function request(building, year, { random = false } = {}) {
    const key = ++reqKey; state.waiting = { key, random, building };
    worker.postMessage({ type: 'fire', key, year, building, seed: 1000 + key + Math.floor(year), wind: null });
    ui.status(random ? 'A fire has broken out…' : 'Working out how it burns…');
  }
  function onRecord(m) {
    if (!state.waiting || m.key !== state.waiting.key) return;
    const { random } = state.waiting; state.waiting = null;
    const rec = m.rec; if (!rec) { ui.status('That building cannot burn (it has no walls to burn here).'); return; }
    rec.kind = 'tool'; rec.random = random; rec.hour = (host.light?.U?.tod?.value ?? 14);
    state.tool = rec; prepare(rec);
    ui.outcome(rec, describe(rec)); host.ui.status(describe(rec));
    play(rec, { from: -20, rate: 180 });
  }
  function buildingAt(x, z, year) {
    for (let k = 0; k < B.length; k++) { const b = B[k]; if (!b.lot || b.born > year || b.died <= year) continue; const c = b.lot[0]; if (Math.abs(c[0] - x) > 90 || Math.abs(c[1] - z) > 90) continue; if (pointInPolygon(x, z, b.lot)) return k; }
    return -1;
  }
  // ---- words for a record
  const svcName = k => SERVICES.find(s => s.kind === k)?.label ?? k;
  const clock = (rec, t) => { const h = (rec.hour ?? 0) + t / 3600, d = Math.floor(h / 24) + 1, hh = ((h % 24) + 24) % 24; return `Day ${d}, ${String(Math.floor(hh)).padStart(2, '0')}:${String(Math.floor((hh % 1) * 60)).padStart(2, '0')}`; };
  function describe(rec) {
    const lost = rec.burned.length, saved = rec.saved?.length ?? 0, pulled = rec.demolished.length, r = rec.response;
    const st = r?.station ? F.stations.find(s => s.id === r.station) : null;
    const who = rec.service === 'buckets' ? 'Bucket chains formed after ' + Math.round((rec.detect + 600) / 60) + ' min' : r ? `${svcName(rec.service)}${st ? ` from ${st.label}` : ''} arrived after ${r.minutes.toFixed(0)} min (${r.engines} engine${r.engines === 1 ? '' : 's'})` : 'No one came';
    return `${Math.round(rec.year)}: ${lost} building${lost === 1 ? '' : 's'} lost${pulled ? `, ${pulled} pulled down` : ''}${saved ? `, ${saved} saved` : ''}, burning ${rec.hours.toFixed(1)} h. ${who}.`;
  }
  // ---- the fire's glow on the water at night: where the eye sees the fire's mirror image in the river or the sea, a
  // streak of light on the water stretched toward the eye (the ripples spread a reflection along the line of sight)
  const rm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const RU = { k: uniform(0) };
  // (broken into bands across it by the ripples, flickering)
  { const q = uv().mul(2).sub(1), r = q.x.mul(q.x).add(q.y.mul(q.y).mul(0.05)), bands = smoothstep(0.1, 0.6, mx_noise_float(vec3(q.x.mul(2.5), q.y.mul(55).add(time.mul(1.3)), time.mul(0.4)))); rm.colorNode = vec4(vec3(1.0, 0.42, 0.1).mul(smoothstep(1.0, 0.0, r).pow(2.2)).mul(RU.k).mul(bands).mul(0.45), 1); }
  const streak = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), rm); streak.frustumCulled = false; streak.visible = false; streak.renderOrder = 6; streak.name = 'fire-water-glow'; group.add(streak);
  const tv = new THREE.Vector3();
  function reflect(camera, night) {
    const g = glowNow; streak.visible = false;
    if (!g || night < 0.25 || g.power < 5) return;
    const C = camera.position, w = host.world.waterAt?.(g.pos[0], g.pos[2]);
    // the water level near the fire (the river's or the sea's), tried along the way to the eye
    // (the water's level: the first water on the way from the eye to the fire; then the mirror point of the flames, or of
    // the lit smoke higher up, whose reflections fall nearer the eye)
    let lvl = null;
    for (let s = 0.99; s >= 0.05 && lvl === null; s -= 0.02) { const wa = host.world.waterAt?.(g.pos[0] + (C.x - g.pos[0]) * s, g.pos[2] + (C.z - g.pos[2]) * s); if (wa?.kind) lvl = wa.level; }
    if (lvl === null || C.y <= lvl) return;
    let hit = null;
    for (const up of [15, 60, 160, 320]) {
      const Sy = 2 * lvl - (g.pos[1] + up), f = (C.y - lvl) / Math.max(1e-3, C.y - Sy), px = C.x + (g.pos[0] - C.x) * f, pz = C.z + (g.pos[2] - C.z) * f;
      if (f > 0 && f < 1 && host.world.waterAt(px, pz)?.kind) { hit = [px, lvl + 0.15, pz]; break; }
    }
    void w;
    if (!hit) return;
    const d = Math.hypot(hit[0] - C.x, hit[2] - C.z), L = Math.min(320, 25 + d * 0.9), W = Math.min(16, 4 + Math.sqrt(g.power) * 0.15);
    streak.position.set(hit[0], hit[1], hit[2]);
    streak.rotation.set(-Math.PI / 2, 0, Math.atan2(hit[0] - C.x, hit[2] - C.z));
    streak.scale.set(W, L, 1); RU.k.value = Math.min(1.4, Math.sqrt(g.power) / 18) * night; streak.visible = true;
  }
  // ---- the engines in the city's traffic (transport's caller clock): while a record plays, each wheeled
  // responder also runs in transport's traffic as a priority-2 vehicle that transport does not draw (the fire draws it from the record),
  // along the record's own streets, on the story clock scaled so it arrives when the record says (transport's speeds are not
  // the fire's): the signals ahead of it pre-empt and the cars on its street pull over near the camera, where the fire draws it.
  const rolling = { rec: null, T: null, list: [], t: -INF };
  function routeOf(T, pts, year) {
    const net = city?.plan?.net; if (!net) return null;
    const nodes = [];
    for (let i = 1; i < pts.length - 1; i++) { const n = net.nearestNode(pts[i][0], pts[i][1], 0.75); if (n < 0) return null; if (nodes[nodes.length - 1] !== n) nodes.push(n); }
    if (nodes.length < 2) return null;
    const route = [];
    for (let i = 1; i < nodes.length; i++) { const e = net.edgeBetween(nodes[i - 1], nodes[i]); if (e >= 0) route.push(e); else { const q = T.quickest(nodes[i - 1], nodes[i], year, 'engine'); if (!q) return null; route.push(...q); } }
    return { route, fromNode: nodes[0] };
  }
  function cancelTraffic() { for (const u of rolling.list) rolling.T?.cancel(u.id); rolling.list = []; rolling.rec = null; rolling.T = null; }
  function engineTraffic(rec) {
    cancelTraffic();
    const T = city?.transport; if (!rec || !T?.spawn) return;
    rolling.rec = rec; rolling.T = T; rolling.t = state.t;
    (rec.responders ?? []).forEach((r, k) => {
      if (r.kind === 'buckets' || !r.route || r.route.length < 3 || state.t > r.arrive) return;
      const R = routeOf(T, r.route, rec.year), u = { id: -1, k: 1 };
      const spec = { kind: 'engine', priority: 2, depart: r.depart, draw: false, tag: `fire:${rec.id}:${k}`, clock: () => r.depart + (state.t - r.depart) * u.k };
      u.id = T.spawn(R ? { ...spec, route: R.route, fromNode: R.fromNode } : { ...spec, from: r.route[0], to: r.route[r.route.length - 1] });
      if (u.id < 0) return;
      const eta = T.vehicle(u.id)?.eta; if (eta > 0) u.k = eta / Math.max(1, r.arrive - r.depart);
      rolling.list.push(u);
    });
  }
  // ---- per frame
  const tmp = new THREE.Vector3();
  let glowNow = null, burningNow = [];
  const perf = { ms: 0, uploads: 0, flames: 0, puffs: 0 };
  function update(dt, { camera, night = 0 }) {
    const t0p = performance.now();
    plaques.update(camera, state.year);
    if (state.playing && state.rec) {
      const rec = state.rec, busy = burningNow.length > 0;
      const rate = state.rate * (busy || state.t < 0 ? 1 : 8);
      state.prevT = state.t; state.t = Math.min(state.until, state.t + dt * rate);
      act({ year: rec.year + Math.max(0, state.t) / SPY, tod: (((rec.hour ?? 12) + state.t / 3600) % 24 + 24) % 24 });
      if (state.t >= state.until) stop();
    }
    // (spawned when a record starts playing, again when the transport is rebuilt or the story goes back; gone when it stops)
    if (state.playing && state.rec) { if (rolling.rec !== state.rec || rolling.T !== city?.transport || state.t < rolling.t - 1) engineTraffic(state.rec); rolling.t = state.t; }
    else if (rolling.rec) cancelTraffic();
    const rec = shown, t = state.t;
    look.U.t.value = rec ? t : -INF; flames.U.t.value = rec ? t : -INF; flames.U.night.value = night;
    burningNow = []; const smoulder = [], targets = [];
    if (rec && t > -600) {
      const w = windAt(rec, t / 3600, F.great?.wind?.toward);
      flames.U.wind.value.set(w.toward[0], w.toward[1]); flames.U.speed.value = w.speed;
      for (const e of rec.prep.list) {
        if (t < e.ignite || t > e.out) { if (t > e.out && t < e.out + 36 * 3600 && smoulder.length < 50 && e.ignite < INF) smoulder.push([e.x, e.base + 1, e.z]); continue; }
        const g = Math.min(1, (t - e.ignite) / Math.max(60, e.full - e.ignite)), f = 1 - Math.min(1, Math.max(0, (t - e.fade) / Math.max(60, e.out - e.fade))), mw = e.Qmw * g * g * f;
        if (mw > 0.3) { burningNow.push([e.x, e.yTop, e.z, mw]); targets.push({ x: e.x, z: e.z, r: e.D / 2, top: e.yTop, base: e.base }); }
        // a building falling in near the camera, as the story passes it
        if (state.playing && e.collapse > state.prevT && e.collapse <= t) { tmp.set(e.x, e.base + 4, e.z); if (camera.position.distanceTo(tmp) < 700) sound.collapse([e.x, e.base + 4, e.z], camera, { size: Math.min(1, e.D / 20), masonry: e.kind > 0 }); }
      }
      glowNow = plume.step(Math.min(dt, 0.1), burningNow, [w.toward[0] * w.speed, w.toward[1] * w.speed], camera, { night, smoulder });
      sparks.step(dt, burningNow, [w.toward[0] * w.speed, w.toward[1] * w.speed], glowNow?.pos ?? null, camera);
      debris.update(rec.prep.list, t, state.prevT, camera, state.playing);
      const eng = engines.update(t, targets, { night });
      sound.update(dt, burningNow, camera);
      // the alarm: the church bell for the great fire's first hours, the engines' bells and sirens while they come
      if (state.playing) {
        if (rec.kind === 'great' && t > (rec.detect ?? 900) && t < 4 * 3600) { const ch = F.stations.find(s => s.label === 'church'); if (ch) sound.alarm('buckets', [ch.pos[0], ground(ch.pos[0], ch.pos[1]) + 30, ch.pos[1]], camera, dt); }
        for (const mv of eng.moving.slice(0, 1)) sound.alarm(mv.kind, [mv.x, ground(mv.x, mv.z) + 2, mv.z], camera, dt);
      }
    } else { glowNow = plume.step(Math.min(dt, 0.1), [], [0, 0], camera, { night }); engines.update(-INF, []); sound.update(dt, [], camera); debris.update(null); sparks.mesh.visible = false; }
    // random fires while you watch (not while one plays)
    if (state.random && !state.playing && !state.waiting) {
      state.nextRandom -= dt;
      if (state.nextRandom <= 0) {
        state.nextRandom = 50 + Math.random() * 60;
        const y = state.year, c = camera.position, pts = [];
        for (let k = 0; k < B.length; k += 3) { const b = B[k]; if (!b.lot || b.born > y || b.died <= y) continue; const p = b.lot[0], d = Math.hypot(p[0] - c.x, p[1] - c.z); if (d < 900 && d > 60) pts.push(k); }
        if (pts.length) request(pts[Math.floor(Math.random() * pts.length)], y, { random: true });
      }
    }
    // what this frame cost the page's thread, and what it sent the GPU (the puffs; the engines' matrices while they move)
    perf.ms = perf.ms * 0.9 + (performance.now() - t0p) * 0.1; perf.puffs = plume.count; perf.flames = flames.count; perf.uploads = plume.count * 32 + (engines.moving ?? 0) * 64;
    if (state.playing && state.rec) { const r = state.rec, label = r.kind === 'great' ? 'The great fire' : r.kind === 'tool' ? `${r.random ? 'A fire' : 'Your fire'}, ${Math.floor(r.year)}` : `${Math.floor(r.year)}, ${r.cause}`; ui.clock(`${label} · ${clock(r, Math.max(0, t))} · ${burningNow.length} burning`, Math.max(0, t) / state.until); }
    reflect(camera, night);
  }
  // ---- the panel
  const ui = createFireUI(host, {
    great: F.great, events: F.events,
    onPlayGreat: () => F.great && play(F.great),
    onPlayEvent: e => play(e, { from: -60 }),
    onPause: () => (state.playing ? stop() : state.rec && (state.playing = true, ui.playing(true))),
    onScrub: f => { if (!state.rec) return; state.t = f * state.until; state.playing = false; ui.playing(false); act({ year: state.rec.year + Math.max(0, state.t) / SPY, tod: (((state.rec.hour ?? 12) + state.t / 3600) % 24 + 24) % 24 }); look.U.t.value = state.t; },
    onRate: r => { state.rate = r; },
    onTool: on => { state.toolOn = on; host.input.capture(on); host.ui.status(on ? 'Click a building to start a fire in it' : ''); },
    onRandom: on => { state.random = on; state.nextRandom = 8; },
    onSound: on => (on ? sound.start() : sound.stop()),
    onClear: () => { state.tool = null; stop(); setYear(state.year); },
    describe,
  });
  const canvas = host.renderer.domElement;
  // the building under the pointer: along the ray from the eye, the first point inside a standing building's lot below
  // its eaves (else the lot the ground under the pointer is in)
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pickBuilding(ev, year) {
    const r = canvas.getBoundingClientRect(); ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, host.camera);
    const o = ray.ray.origin, d = ray.ray.direction, g = host.input.pickGround(ev), far = g ? Math.hypot(g[0] - o.x, g[1] - o.z) / Math.max(1e-3, Math.hypot(d.x, d.z)) : 3000;
    for (let s = 2; s < Math.min(far + 2, 4000); s += 1.5) {
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s, k = buildingAt(x, z, year);
      if (k >= 0) { const b = B[k], top = ground(x, z) + (b.type === 'tower' ? 3.6 * (b.storeys ?? 20) + 10 : (b.storeys ?? 3) * 3.4 + 6); if (y < top) return k; }
    }
    return g ? buildingAt(g[0], g[1], year) : -1;
  }
  const onDown = ev => {
    if (!state.toolOn || ev.button !== 0) return;
    const y = state.year, k = pickBuilding(ev, y);
    if (k < 0) { host.ui.status('No building there: click on a roof'); return; }
    state.toolOn = false; host.input.capture(false); ui.toolOff();
    request(k, y);
  };
  canvas.addEventListener('pointerdown', onDown);

  const api = {
    fires: (y0, y1 = y0) => [F.great, ...F.events, state.tool].filter(r => r && r.year >= y0 && r.year <= y1 + 1e-9),
    rules: fireRules,
    stations: y => F.stations.filter(s => s.from <= y && s.to > y),
    service: serviceAt,
    rebuild: y => F.rebuildByYear?.[Math.round(y)] ?? 0,
    burningAt: (x, z, r) => burningNow.filter(b => Math.hypot(b[0] - x, b[2] - z) < r),
    get active() { return burningNow.length > 0; },
    get glow() { return glowNow; },
    play: (which = 'great', opts) => { const r = which === 'great' ? F.great : F.events.find(e => e.id === which || e.cause === which); if (r) play(r, opts); },
    startAt: (k, y = state.year) => request(k, y),
    get state() { return { t: state.t, playing: state.playing, rec: state.rec?.id ?? null, shown: shown?.id ?? null, burning: burningNow.length, cpuMs: +perf.ms.toFixed(3), uploadBytes: perf.uploads, flameCards: perf.flames, puffs: perf.puffs }; },
    record: id => [F.great, ...F.events, state.tool].find(r => r && r.id === id) ?? null,
    stop, seek: t => { state.t = t; },
  };
  return {
    group, look, api, setYear, update, onRecord,
    dispose() { cancelTraffic(); canvas.removeEventListener('pointerdown', onDown); ui.dispose(); engines.dispose(); group.clear(); },
  };
}
