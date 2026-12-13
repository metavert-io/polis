// The tour, about three and a half minutes: the seed; deep time, live (the land rises, rivers cut, the ice comes and goes,
// the sea floods the valleys), watched from high up as it happens; where people would settle; the city's eras, from a
// village to the modern city, with the city's own moments between them (timber and stone, the great fire by night and its
// firebreak, the rebuilt quarter, the canal's locks, the industrial city, trams, after industry); night; the 100-year
// storm. Brisk: each shot moves, and moves on.
import * as THREE from 'three/webgpu';

export function createDirector({ camera, nav, ui, groundAt, state, act, city, getPack, getDeep, getWorld = () => null, getBaked = () => null }) {
  let shots = null, k = -1, t = 0, T = 0, onDone = null, active = false, orbit = 0;
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const focus = () => { const f = city.focus?.(); if (f) return f; const p = getPack(); const r = p?.rivers.find(q => q.id === p.flood.river); if (r) { const n = r.points.length / 3; return { centre: [r.points[(n - 1) * 3], r.points[(n - 1) * 3 + 2]], radius: 2500 }; } return { centre: [0, 0], radius: 3000 }; };
  // a camera at distance d from the focus, at a bearing (radians) and an elevation angle, looking at it
  const frame = (f, d, bearing, elev, lookUp = 0) => {
    const [cx, cz] = f.centre, gy = Math.max(groundAt(cx, cz), 0);
    const pos = v(cx + Math.sin(bearing) * Math.cos(elev) * d, gy + Math.sin(elev) * d, cz + Math.cos(bearing) * Math.cos(elev) * d);
    pos.y = Math.max(pos.y, Math.max(groundAt(pos.x, pos.z), 0) + 30);
    return [pos, v(cx, gy + lookUp, cz)];
  };
  // the storm seen over the flood's window, from its landward side, looking down the river toward the sea
  const floodView = () => { const p = getPack(), r = p?.rivers.find(q => q.id === p.flood.river), f = focus(); if (!r) return frame(f, 1700, 4.7, 0.36); const n = r.points.length / 3, a = [r.points[0], r.points[2]], m = [(a[0] + f.centre[0]) / 2, (a[1] + f.centre[1]) / 2]; return frame({ centre: m }, 2600, Math.atan2(a[0] - f.centre[0], a[1] - f.centre[1]) + 0.6, 0.42); };
  // ---- deep time's camera: keyframes over the run's own progress (0..1), so the moves follow what happens: high over the
  // land as it rises; a low pass along the rising range while the rivers cut back into it; round the highest peaks while
  // the glaciers come down and go back; along the coast as the sea comes up the valleys; down to the river's mouth where
  // the delta builds (the future town). From the seed's own plan of the land (the mountain belt, the river from beyond,
  // the coast's direction) and, for the default world, the baked world's main river and its mouth.
  let deepPlan = null;
  function planDeep() {
    const w = getWorld(); if (!w) return null;
    const { nx, nz, dx, origin: [x0, z0] } = w.grid, at = i => [x0 + ((i % nx) + 0.5) * dx, z0 + (Math.floor(i / nx) + 0.5) * dx];
    // the range: where the belt is strongest over the land (64-cell blocks), and its direction (the belt's long axis there)
    let best = -1, bi = 0; const B = 32;
    for (let k = 1; k < nz / B - 1; k++) for (let i = 1; i < nx / B - 1; i++) { let s = 0; for (let q = 0; q < B; q += 4) for (let p = 0; p < B; p += 4) { const c = (k * B + q) * nx + i * B + p; s += w.belt[c] * (w.height[c] > 0 ? 1 : 0.3); } if (s > best) { best = s; bi = (k * B + B / 2) * nx + i * B + B / 2; } }
    const peak = at(bi), lx = Math.cos(w.theta), lz = Math.sin(w.theta);   // land toward theta: the range runs across it
    const along = [-lz, lx];
    // (the default world is baked: its main river and the highest ground are known before deep time makes them)
    const baked = getBaked(), same = baked && baked.settings.seed === w.settings.seed && !w.strokes?.length && ['land', 'mountains', 'age', 'sea', 'ice'].every(k => Math.abs(baked.settings[k] - w.settings[k]) < 0.01);
    let mouth = null, trunk = null, hMax = 600 + 2200 * w.settings.mountains;
    if (same) {
      const r = baked.rivers.find(v => v.id === baked.flood.river); if (r) { const n = r.points.length / 3; mouth = [r.points[(n - 1) * 3], r.points[(n - 1) * 3 + 2]]; trunk = [r.points[0], r.points[2]]; }
      hMax = 0; for (const h of baked.height) hMax = Math.max(hMax, h);
    }
    if (!mouth) { const e = w.entry?.at ?? [lx * 6000, lz * 6000]; mouth = [e[0] - lx * 9000, e[1] - lz * 9000]; trunk = [e[0] - lx * 4000, e[1] - lz * 4000]; }
    const P = (x, y, z) => v(x, y, z);
    // each key: [f, camera, target]
    // (from the land side looking out over the range to the coast and the sea, so the background is the land and the
    // sea, not the land beyond the region)
    const keys = [
      [0.0, P(-14000, 21000, 24000), P(0, 0, 0)],
      [0.1, P(peak[0] + lx * 16000 - along[0] * 8000, hMax + 8000, peak[1] + lz * 16000 - along[1] * 8000), P(peak[0] - lx * 4000, 0, peak[1] - lz * 4000)],
      [0.3, P(peak[0] + lx * 9000 - along[0] * 6000, hMax + 3800, peak[1] + lz * 9000 - along[1] * 6000), P(peak[0] - lx * 2000 + along[0] * 1500, 300, peak[1] - lz * 2000 + along[1] * 1500)],
      [0.52, P(peak[0] + lx * 9000 + along[0] * 7000, hMax + 3600, peak[1] + lz * 9000 + along[1] * 7000), P(peak[0] - lx * 2000 - along[0] * 1000, 300, peak[1] - lz * 2000 - along[1] * 1000)],
      [0.64, P(peak[0] + lx * 6000 + along[0] * 5000, hMax + 2800, peak[1] + lz * 6000 + along[1] * 5000), P(peak[0], hMax * 0.4, peak[1])],
      [0.78, P(peak[0] + lx * 6500 - along[0] * 4500, hMax + 2600, peak[1] + lz * 6500 - along[1] * 4500), P(peak[0], hMax * 0.4, peak[1])],
      [0.87, P(trunk[0] + lx * 6500 + along[0] * 3000, 5200, trunk[1] + lz * 6500 + along[1] * 3000), P((trunk[0] + mouth[0]) / 2, 0, (trunk[1] + mouth[1]) / 2)],
      [0.94, P(mouth[0] + lx * 5000 - along[0] * 3500, 2800, mouth[1] + lz * 5000 - along[1] * 3500), P(mouth[0] - lx * 800, 0, mouth[1] - lz * 800)],
      [1.0, P(mouth[0] + lx * 3800 - along[0] * 3000, 2000, mouth[1] + lz * 3800 - along[1] * 3000), P(mouth[0] - lx * 600, 0, mouth[1] - lz * 600)],
    ];


    return { keys, pos: null, look: null };
  }
  // Catmull-Rom through the keys at progress f
  function deepAt(f) {
    const K = deepPlan.keys; let j = 0; while (j < K.length - 2 && f > K[j + 1][0]) j++;
    const u = Math.max(0, Math.min(1, (f - K[j][0]) / (K[j + 1][0] - K[j][0]))), s = u * u * (3 - 2 * u);
    const g = (i, c) => K[Math.max(0, Math.min(K.length - 1, i))][c];
    const cr = (c) => { const p0 = g(j - 1, c), p1 = g(j, c), p2 = g(j + 1, c), p3 = g(j + 2, c), t = s, t2 = t * t, t3 = t2 * t; return new THREE.Vector3().addScaledVector(p0, -0.5 * t3 + t2 - 0.5 * t).addScaledVector(p1, 1.5 * t3 - 2.5 * t2 + 1).addScaledVector(p2, -1.5 * t3 + 2 * t2 + 0.5 * t).addScaledVector(p3, 0.5 * t3 - 0.5 * t2); };
    return [cr(1), cr(2)];
  }
  function build() {
    const eras = city.eras ?? [];
    const S = [
      { dur: 6, enter: () => { act({ run: true, seconds: 30, tod: 14.2, overlay: null }); }, cap: ['Seed', 'Eight settings and a few strokes: the land share, a continent, the push of the plates, the climate, the ice'],
        cam: () => { orbit = -0.6; return [v(-15000, 24000, 30000), v(0, 0, 0)]; } },
      { until: () => !getDeep() && getPack(), max: 70, cap: ['Deep time', ''], live: true },
      { dur: 9, enter: () => act({ overlay: (city.overlays ?? []).includes('suitability') ? 'suitability' : null }), cap: ['Settling', 'Where people would choose to live: flat ground, fresh water, a sheltered harbour, a river crossing, a defensible hill, good soil'],
        cam: () => { const f = focus(), h = f.harbour ?? [f.centre[0] + 1, f.centre[1]], b = Math.atan2(f.centre[0] - h[0], f.centre[1] - h[1]); return frame(f, 6500, b + 0.35, 0.62); } },
    ];
    // the eras: each a closer or wider look as the city grows; after each, the city's own moments of that time (the great
    // fire, the economy, the canal, trams: city.tourMoments), each framed when it starts
    const dists = [700, 1100, 1900, 3000, 4600], elevs = [0.32, 0.38, 0.42, 0.45, 0.5];
    const moments = city.tourMoments?.() ?? [];
    eras.forEach((e, i) => {
      S.push({ dur: i === eras.length - 1 ? 10 : 9, enter: () => act({ overlay: null, year: e.year, yearRate: i ? (e.year - eras[i - 1].year) / 4 : null }), cap: [e.name, e.caption ?? ''],
        cam: () => { const ts = city.tourShots?.()?.find(s => s.year === e.year); if (ts) return [v(...ts.from), v(...ts.to)]; return frame(focus(), dists[Math.min(i, 4)], 2.6 + i * 0.55, elevs[Math.min(i, 4)], 10); } });
      for (const m of moments.filter(q => q.after === e.year)) S.push({ dur: m.dur ?? 8, cap: m.cap, exit: m.exit,
        enter: () => { act({ overlay: null, year: m.year, ...(m.tod != null ? { tod: m.tod } : {}) }); m.enter?.(); },
        cam: () => { const c = m.cam(); return c ? [v(...c[0]), v(...c[1])] : frame(focus(), 2000, 1, 0.4); } });
    });
    S.push({ dur: 13, enter: () => act({ year: 2020, tod: 21.3, todRate: 0.75, overlay: null }), cap: ['Night', 'Windows lit by each district\'s hours, pools of light under the lamps, sodium and LED; the traffic on the streets'], cam: () => frame(focus(), 1500, 0.9, 0.25, 20) });
    S.push({ dur: 6, enter: () => act({ tod: 12.5 }), cap: ['The 100-year storm', 'A day of heavy rain on the hills; the river rises'], cam: () => frame(focus(), 3600, 4.2, 0.42) });
    S.push({ dur: 22, enter: () => act({ flood: true }), cap: ['The 100-year storm', 'The river over its floodplain, as live shallow water: the buildings and walls are in its way'], cam: () => floodView() });
    S.push({ dur: 6, enter: () => act({ floodStop: true }), cap: ['Polis', 'A seed, a few strokes, a few lines of graph: the same world every time. Daedala, simulated in your browser.'], cam: () => frame(focus(), 9000, 5.4, 0.6) });
    return S;
  }
  function enter(i) {
    shots?.[k]?.exit?.();
    k = i; t = 0; const s = shots[i]; if (!s) { stop(); onDone?.(); return; }
    s.enter?.();
    if (s.cap) ui.caption(s.cap[0], s.cap[1]);
    if (s.cam) { const [pos, look] = s.cam(); if (i === 0) nav.lookAt(pos, look); else nav.glideTo(pos, look, Math.min(4.5, (s.dur ?? 6) * 0.6)); }
  }
  function stop() { shots?.[k]?.exit?.(); active = false; shots = null; k = -1; ui.caption(null); nav.enabled = true; }
  return {
    get active() { return active; }, get time() { return T; }, get shot() { return k; },
    start(done) { onDone = done; shots = build(); active = true; T = 0; deepPlan = null; enter(0); },
    stop,
    update(dt) {
      if (!active || !shots) return;
      t += dt; T += dt; const s = shots[k];
      // deep time: a slow orbit high over the region, the caption following the story
      if (s.live) {
        const d = getDeep();
        if (d && !deepPlan) deepPlan = planDeep();
        if (d && deepPlan && !nav.gliding) {
          // (the progress moves in steps: the camera follows it, damped, so the moves stay smooth)
          const [p, l] = deepAt(d.progress), k = 1 - Math.exp(-dt * 1.2);
          if (!deepPlan.pos) { deepPlan.pos = camera.position.clone(); deepPlan.look = camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(20000)); }
          deepPlan.pos.lerp(p, k); deepPlan.look.lerp(l, k); nav.lookAt(deepPlan.pos, deepPlan.look);
        }
        if (d) ui.caption('Deep time', `${d.label} · ${(d.modelYears / 1e6).toFixed(1)} million years`);
        else ui.caption('Deep time', 'Rivers, lakes, the climate and the plants settle');
      }
      // the city's shots drift slowly round their subject
      const done = s.until ? (s.until() || t > s.max) : t >= s.dur;
      if (done) {
        // a new world may have been made by the tour: the eras are the city's for that world
        if (s.live) { const eras = shots.slice(k + 1); if (!eras.length) { stop(); onDone?.(); return; } }
        enter(k + 1);
      }
    },
  };
}
