// The fleet: who is in the harbour when, and where. Pure (no three), so the page and the tests run the same thing.
// Time is the harbour's clock tau (seconds; the page runs it a few times faster than real time) and the time of day
// (hours) from the page. Every ship's day is a list of legs worked out when it is made: paths along routes with a speed
// profile (full speed at sea, harbour speed inside, slowing to a stop), turns on the spot, slides sideways onto and off
// a berth (tugs pushing), holds at a berth or at anchor; so its pose at any tau is a lookup, and scrubbing is free.
//   - trade (and container, cruise): comes in from an offing over the horizon, books the earliest free berth that fits
//     (Daedala's createBerths: never two ships on one berth), waits at anchor if it must, berths, works its cargo, leaves
//     the way it came; big ships are met by a tug (booked like a berth) that leads them in and pushes them alongside.
//   - fishing: out from its home berth at dawn (each boat at its own time), fishing on its grounds all day, back at dusk.
//     The day's times are the page's time of day: the boats' progress follows it when it moves, and runs on with tau
//     when it does not.
//   - ferry: across the bay and back on a timetable while the day's service runs (a transport line's path and
//     headway when the city has one, else the harbour's own route).
//   - tug: at home, or on a job. lighter: between the quay and the anchorage. yacht: moored, some out sailing by day.
import { createBerths } from 'daedala/city';
import { TYPES, PERIODS, periodOf, typeFits, shipName } from './types.js';

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const rngOf = seed => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const pickW = (weights, r) => { const e = Object.entries(weights); if (!e.length) return null; const s = e.reduce((a, [, w]) => a + w, 0); let x = r * s; for (const [k, w] of e) { x -= w; if (x <= 0) return k; } return e[e.length - 1][0]; };
const rev = pts => pts.slice().reverse();
const join = (...parts) => { const out = []; for (const p of parts) for (const q of p) { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 0.5) out.push(q); } return out; };

// a path with a speed profile: full speed vSea, vHarb within `inside` m of `roads`, accelerating and braking at accel;
// a table of (s, t) every few metres
export function pathLeg(pts, t0, { vSea, vHarb, roads, inside = 1300, accel = 0.025, v0 = 0.4, v1 = 0.4 }) {
  const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = S[S.length - 1], n = Math.max(2, Math.ceil(L / 8)), ts = new Float64Array(n + 1), ss = new Float64Array(n + 1);
  const vmax = s => { if (!roads) return vSea; const p = at(s); const d = Math.hypot(p[0] - roads[0], p[1] - roads[1]); return lerp(vHarb, vSea, smooth((d - inside) / 900)); };
  function at(s) { let lo = 0, hi = S.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; } const k = S[hi] - S[lo] || 1, t = Math.max(0, Math.min(1, (s - S[lo]) / k)); return [lerp(pts[lo][0], pts[hi][0], t), lerp(pts[lo][1], pts[hi][1], t)]; }
  let t = t0;
  for (let k = 0; k <= n; k++) {
    const s = L * k / n; ss[k] = s; ts[k] = t;
    if (k < n) { const sm = L * (k + 0.5) / n, v = Math.max(0.25, Math.min(vmax(sm), Math.sqrt(v0 * v0 + 2 * accel * sm), Math.sqrt(v1 * v1 + 2 * accel * (L - sm)))); t += (L / n) / v; }
  }
  return { kind: 'path', pts, S, L, ss, ts, t0, t1: t, at };
}
function poseOnPath(leg, tau) {
  const { ss, ts } = leg; let lo = 0, hi = ts.length - 1;
  if (tau <= ts[0]) lo = hi = 0; else if (tau >= ts[hi]) lo = hi; else { while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ts[m] <= tau) lo = m; else hi = m; } }
  const f = hi > lo ? (tau - ts[lo]) / (ts[hi] - ts[lo]) : 0, s = lerp(ss[lo], ss[hi], f), v = hi > lo ? (ss[hi] - ss[lo]) / (ts[hi] - ts[lo]) : 0;
  const p = leg.at(s), a = leg.at(Math.max(0, s - 6)), b = leg.at(Math.min(leg.L, s + 6));
  return { x: p[0], z: p[1], yaw: Math.atan2(b[1] - a[1], b[0] - a[0]), v, s };
}
// a leg's pose at tau
export function legPose(leg, tau, fleet) {
  const f = leg.t1 > leg.t0 ? Math.max(0, Math.min(1, (tau - leg.t0) / (leg.t1 - leg.t0))) : 1;
  if (leg.kind === 'path') return poseOnPath(leg, tau);
  if (leg.kind === 'hold') return { x: leg.at[0], z: leg.at[1], yaw: leg.yaw, v: 0 };
  if (leg.kind === 'turn') return { x: leg.at[0], z: leg.at[1], yaw: leg.yaw0 + angDiff(leg.yaw0, leg.yaw1) * smooth(f), v: 0.2 };
  if (leg.kind === 'slide') { const k = smooth(f); return { x: lerp(leg.from[0], leg.to[0], k), z: lerp(leg.from[1], leg.to[1], k), yaw: leg.yaw, v: 0.4 }; }
  if (leg.kind === 'circle') { const a = leg.a0 + (tau - leg.t0) * leg.w; return { x: leg.c[0] + Math.cos(a) * leg.r, z: leg.c[1] + Math.sin(a) * leg.r, yaw: a + Math.sign(leg.w) * Math.PI / 2, v: Math.abs(leg.w) * leg.r }; }
  if (leg.kind === 'follow') { const s = fleet.byId.get(leg.ship); const p = s ? fleet.poseAt(s, tau) : null; if (!p) return { x: leg.at[0], z: leg.at[1], yaw: 0, v: 0 }; const c = Math.cos(p.yaw), sn = Math.sin(p.yaw); return { x: p.x + c * leg.off[0] - sn * leg.off[1], z: p.z + sn * leg.off[0] + c * leg.off[1], yaw: p.yaw + (leg.turn ?? 0), v: p.v }; }
  return null;
}

export function createFleet(H, { year, tau = 0, tod = 12, seed = 7, lines = null, timeScale = 1 } = {}) {
  const pi = periodOf(year), P = PERIODS[pi];
  const R = rngOf(seed * 7919 + pi * 131);
  const ships = [], byId = new Map(), api = {};
  let nextId = 1;
  const berthsAll = H.berths.filter(b => b.route && b.years[0] <= year && year < b.years[1]);
  const tradeBerths = berthsAll.filter(b => ['wharf', 'quay', 'pier', 'container', 'cruise'].includes(b.kind));
  const cal = createBerths(berthsAll, { gap: 90 });
  const fits = (t, kind) => b => {
    const T = TYPES[t];
    if (kind === 'container') return b.kind === 'container';
    if (kind === 'cruise') return b.kind === 'cruise';
    if (T.role === 'trade' || T.role === 'lighter') return ['wharf', 'quay', 'pier'].includes(b.kind) && b.len >= T.hull.length + 6 && !(T.hull.length > 50 && b.kind === 'wharf');
    return b.len >= T.hull.length * 0.8;
  };
  const offRoutes = H.offRoutes.length ? H.offRoutes : [[H.roads]];
  const make = (type, role, extra = {}) => {
    const T = TYPES[type], id = nextId++, nm = shipName(type, year, id + seed * 1000 + pi * 100000);
    const s = { id, type, role, legs: [], ...nm, B: T.hull.beam, L: T.hull.length, vSea: T.speed[0], vHarb: T.speed[1], livery: R(), ...extra };
    ships.push(s); byId.set(id, s); return s;
  };
  const speeds = s => ({ vSea: s.vSea, vHarb: s.vHarb, roads: H.roads });
  // where a ship lies at a berth: alongside the quay face (or on the beach, or at a river mooring), its bow either way
  const berthPos = (b, s) => b.kind === 'beach' || b.kind === 'mooring' ? b.mid : [b.mid[0] + b.n[0] * (s.B / 2 + 1.2 + (b.off ?? 0)), b.mid[1] + b.n[1] * (s.B / 2 + 1.2 + (b.off ?? 0))];
  const berthYaw = (b, prefer) => { const a = Math.atan2(b.b[1] - b.a[1], b.b[0] - b.a[0]); if (b.kind === 'beach') return Math.atan2(-b.n[1], -b.n[0]); return Math.abs(angDiff(prefer, a)) < Math.PI / 2 ? a : a + Math.PI; };
  // ---------------------------------------------------------------- a trade visit, from its spawn time
  const tugs = [];
  const anchorCal = createBerths(H.anchorage.map((a, id) => ({ id, ...a })), { gap: 120 });
  function visit(type, role, t0) {
    const s = make(type, role), off = Math.floor(R() * offRoutes.length), inR = offRoutes[off];
    const dwell = role === 'cruise' ? 6000 + R() * 3000 : role === 'container' ? 3600 + R() * 1800 : (1500 + R() * 2200) * (TYPES[type].small ? 0.6 : 1) * (P.dwell ?? 1);
    const pre = s.L > 45 ? 150 : 80, post = s.L > 45 ? 130 : 70, turnT = s.L > 45 ? 140 : 60;
    // the way in, to the berth's approach point, and when it would get there
    const tryDirect = b => pathLeg(join(inR, rev(b.route), [b.approach]), t0, { ...speeds(s), v1: 0.3 });
    // first a berth from the earliest time any route would bring it in (the routes in differ little in length)
    const sample = tryDirect(tradeBerths.find(fits(type, role)) ?? tradeBerths[0] ?? H.berths[0]);
    let book = cal.book({ fits: fits(type, role), from: sample.t1, duration: pre + turnT + dwell + post + turnT, latest: sample.t1 + 9000, prefer: b => -b.len * 0.001 + R() * 0.5 });
    if (!book) { api.refused = (api.refused ?? 0) + 1; return null; }
    const b = book.berth, legs = s.legs, dur = pre + turnT + dwell + post + turnT;
    let inLeg = tryDirect(b);
    // (the route to this berth may be longer than the sample's: then the earliest window on it from when it gets there)
    if (inLeg.t1 > book.t0) { cal.cancel(book); book = cal.book({ fits: bb => bb === b, from: inLeg.t1, duration: dur }); }
    if (book.t0 > inLeg.t1 + 60) {
      // wait at anchor: in to a free anchorage spot, hold, then to the berth in time
      const toAll = H.anchorage.map(A => pathLeg(join(inR, rev(A.route)), t0, { ...speeds(s), v1: 0.2 }));
      const outAll = H.anchorage.map(A => pathLeg(join(A.route, rev(b.route), [b.approach]), 0, { ...speeds(s), v0: 0.2, v1: 0.3 }));
      let ab = null;
      for (let tries = 0; tries < 2 && !ab; tries++) ab = anchorCal.book({ fits: a => { const k = a.id, leave = book.t0 - (outAll[k].t1 - outAll[k].t0); return leave > toAll[k].t1 + 30; }, from: Math.min(...toAll.map(l => l.t1)), duration: Math.max(60, book.t0 - Math.min(...toAll.map(l => l.t1)) - 300), latest: book.t0 });
      if (ab) {
        const k = ab.berth.id, A = H.anchorage[k], toA = toAll[k], leave = book.t0 - (outAll[k].t1 - outAll[k].t0);
        toA.state = 'inbound'; legs.push(toA, { kind: 'hold', at: A.at, yaw: poseOnPath(toA, toA.t1).yaw, t0: toA.t1, t1: leave, state: 'at anchor' });
        inLeg = pathLeg(outAll[k].pts, leave, { ...speeds(s), v0: 0.2, v1: 0.3 });
      }
    }
    if (!legs.length) inLeg.state = 'inbound';
    else inLeg.state = 'to its berth';
    legs.push(inLeg);
    const arr = poseOnPath(inLeg, inLeg.t1), yawB = berthYaw(b, arr.yaw), at = berthPos(b, s);
    let t = Math.max(inLeg.t1, book.t0);
    if (t > inLeg.t1 + 1) legs.push({ kind: 'hold', at: b.approach, yaw: arr.yaw, t0: inLeg.t1, t1: t, state: 'waiting off the berth' });
    legs.push({ kind: 'turn', at: b.approach, yaw0: arr.yaw, yaw1: yawB, t0: t, t1: t + turnT, state: 'turning' }); t += turnT;
    legs.push({ kind: 'slide', from: b.approach, to: at, yaw: yawB, t0: t, t1: t + pre, state: 'berthing' }); t += pre;
    const berthed = { kind: 'hold', at, yaw: yawB, t0: t, t1: t + dwell, state: 'berthed', berth: b.id, work: true }; legs.push(berthed); t += dwell;
    legs.push({ kind: 'slide', from: at, to: b.approach, yaw: yawB, t0: t, t1: t + post, state: 'leaving its berth' }); t += post;
    const outR = offRoutes[(off + 1 + Math.floor(R() * 2)) % offRoutes.length], outLeg0 = pathLeg(join([b.approach], b.route, rev(outR)), 0, { ...speeds(s), v0: 0.3, v1: s.vSea });
    const y0 = poseOnPath(outLeg0, outLeg0.t0 + 1).yaw;
    legs.push({ kind: 'turn', at: b.approach, yaw0: yawB, yaw1: y0, t0: t, t1: t + turnT, state: 'turning' }); t += turnT;
    const outLeg = pathLeg(outLeg0.pts, t, { ...speeds(s), v0: 0.3, v1: s.vSea }); outLeg.state = 'outbound'; legs.push(outLeg);
    s.t0 = legs[0].t0; s.t1 = outLeg.t1; s.berth = b.id; s.book = book; s.fadeIn = s.t0; s.fadeOut = s.t1;
    // a tug for the big ones (from the age of steam): leads it in from the roads and pushes it alongside, then out again
    if (tugs.length && s.L > 45 && role !== 'lighter') { tugJob(s, inLeg, legs.indexOf(berthed)); }
    return s;
  }
  // ---------------------------------------------------------------- tugs
  function tugJob(s, inLeg, iBerthed) {
    // when the ship passes within 900 m of the roads, inbound: find that tau
    let tMeet = null; for (let k = 0; k < inLeg.ts.length; k++) { const p = inLeg.at(inLeg.ss[k]); if (Math.hypot(p[0] - H.roads[0], p[1] - H.roads[1]) < 700 && inLeg.ss[k] > inLeg.L * 0.3) { tMeet = inLeg.ts[k]; break; } }
    if (tMeet === null) tMeet = Math.max(inLeg.t0, inLeg.t1 - 400);
    const held = s.legs[iBerthed], tEnd = held.t0;
    for (const tug of tugs) {
      const goT = pathLeg(join([tug.home.approach], tug.home.route), 0, speeds(tug)).t1;
      const start = tMeet - goT - 60, end = tEnd + 600;
      if (!tug.jobs.every(j => j.end + 60 < start || j.start > end + 60)) continue;
      tug.jobs = tug.jobs.filter(j => j.end > start - 20000);
      tug.jobs.push({ start, end, ship: s.id, tMeet, tEnd });
      tug.jobs.sort((a, b) => a.start - b.start);
      return true;
    }
    return false;
  }
  function tugLegs(tug) {
    const legs = [], home = tug.home, at = berthPos(home, tug), yawH = berthYaw(home, 0);
    let t = -1e12;
    for (const j of tug.jobs) {
      const s = byId.get(j.ship); if (!s) continue;
      legs.push({ kind: 'hold', at, yaw: yawH, t0: t, t1: j.start, state: 'at home' });
      const pMeet = poseAt(s, j.tMeet), lead = [pMeet.x + Math.cos(pMeet.yaw) * (s.L / 2 + 25), pMeet.z + Math.sin(pMeet.yaw) * (s.L / 2 + 25)];
      const go = pathLeg(join([at, home.approach], home.route, [lead]), j.start, { ...speeds(tug), v1: pMeet.v }); go.state = 'going to meet a ship';
      legs.push(go);
      const tWait = Math.max(go.t1, j.tMeet);
      if (go.t1 < j.tMeet) legs.push({ kind: 'follow', ship: s.id, off: [s.L / 2 + 25, 0], at: lead, t0: go.t1, t1: j.tMeet, state: 'leading a ship in' });
      // lead it in, then push it alongside from the water side (its own offset: a quarter of the ship from the middle)
      const slide = s.legs.find(l => l.kind === 'slide' && l.t0 >= j.tMeet - 1), inL = s.legs.find(l => l.kind === 'path' && l.t1 >= j.tMeet);
      let tStation = slide ? slide.t0 - 90 : j.tEnd;
      if (inL) { for (let k = inL.ss.length - 1; k >= 0; k--) if (inL.ss[k] < inL.L - 300) { tStation = Math.max(tWait + 1, Math.min(tStation, inL.ts[k])); break; } }
      legs.push({ kind: 'follow', ship: s.id, off: [s.L / 2 + 25, 0], at: lead, t0: tWait, t1: tStation, state: 'leading a ship in' });
      if (slide) {
        const b = H.berths.find(x => x.id === s.berth), yaw = slide.yaw, c = Math.cos(yaw), sn = Math.sin(yaw), side = (b.n[0] * -sn + b.n[1] * c) >= 0 ? 1 : -1;
        const push = [s.L * 0.2, side * (s.B / 2 + tug.B / 2 + 1)];
        legs.push({ kind: 'follow', ship: s.id, off: [s.L / 2 + 25, 0], to: [push[0], push[1] * 2.2], at: lead, t0: tStation, t1: tStation + 120, blend: true, state: 'taking station' });
        legs.push({ kind: 'follow', ship: s.id, off: [push[0], push[1] * 2.2], to: push, at: lead, t0: tStation + 120, t1: slide.t0, blend: true, state: 'taking station' });
        legs.push({ kind: 'follow', ship: s.id, off: push, turn: side > 0 ? -Math.PI / 2 : Math.PI / 2, at: lead, t0: slide.t0, t1: slide.t1, state: 'pushing a ship alongside' });
        const pEnd = poseAt(s, slide.t1), stand = [pEnd.x + c * push[0] - sn * push[1], pEnd.z + sn * push[0] + c * push[1]];
        const back = pathLeg(join([stand, b.approach], b.route, rev(home.route), [home.approach, at]), slide.t1 + 30, { ...speeds(tug), v1: 0.2 }); back.state = 'going home';
        legs.push({ kind: 'hold', at: stand, yaw: yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2), t0: slide.t1, t1: slide.t1 + 30, state: 'standing by' }, back);
        t = back.t1;
      } else t = j.tEnd;
    }
    legs.push({ kind: 'hold', at, yaw: yawH, t0: t, t1: 1e12, state: 'at home' });
    // (a blend leg: from the lead offset to the push offset over its time)
    for (const l of legs) if (l.blend) { const a = l.off, b2 = l.to; l.offAt = f => [lerp(a[0], b2[0], smooth(f)), lerp(a[1], b2[1], smooth(f))]; }
    tug.legs = legs; tug.t0 = -1e12; tug.t1 = 1e12;
  }
  // ---------------------------------------------------------------- the pose at tau
  function poseAt(s, tau) {
    const legs = s.legs; if (!legs.length || tau < legs[0].t0 || tau > legs[legs.length - 1].t1) return null;
    let k = s._k ?? 0; if (k >= legs.length || legs[k].t0 > tau) k = 0;
    while (k < legs.length - 1 && legs[k].t1 < tau) k++;
    s._k = k; const leg = legs[k];
    if (leg.blend) { const f = Math.max(0, Math.min(1, (tau - leg.t0) / (leg.t1 - leg.t0))); const p = legPose({ ...leg, off: leg.offAt(f) }, tau, api); return p && { ...p, leg }; }
    const p = legPose(leg, tau, api); return p && { ...p, leg };
  }
  // ---------------------------------------------------------------- fishing boats: by the time of day
  const fishing = [];
  const homes = berthsAll.filter(b => ['beach', 'mooring', 'fishing'].includes(b.kind) || (b.kind === 'wharf' && year < 1500));
  {
    const n = Math.min(homes.length, pi === 0 ? 14 : pi === 1 ? 12 : pi === 2 ? 10 : pi === 3 ? 9 : 7);
    const order = homes.slice().sort(() => R() - 0.5).slice(0, n);
    for (const home of order) {
      const smallHome = home.kind === 'beach' || home.kind === 'mooring' || home.len < 26;
      let type = pickW(P.fishing, R()); if (!type || !typeFits(type, year)) type = Object.keys(P.fishing).find(t => typeFits(t, year)) ?? 'rowboat';
      if (smallHome && TYPES[type].hull.length > home.len + 2) type = typeFits('rowboat', year) ? 'rowboat' : type;
      if (home.kind === 'beach') type = 'rowboat';
      const s = make(type, 'fishing', { home, ground: H.grounds[Math.floor(R() * Math.max(1, H.grounds.length))], out: 4.6 + R() * 2.2, back: 16.2 + R() * 3.2, t0: -1e12, t1: 1e12 });
      fishing.push(s);
    }
  }
  // its legs for a day: at home until `out` o'clock, to the grounds, fishing round them, back at `back`
  let todAnchor = { tau, tod };
  function fishingLegs(s, tauNow, todNow) {
    const toTau = h => tauNow + (h - todNow) * 3600 / timeScale;   // (the day's hours at the clock's own pace when the day moves)
    const home = s.home, at = berthPos(home, s), yawH = berthYaw(home, 0), g = s.ground;
    if (!g) { s.legs = [{ kind: 'hold', at, yaw: yawH, t0: -1e12, t1: 1e12, state: home.kind === 'beach' ? 'drawn up on the beach' : 'moored' }]; return; }
    const tOut = toTau(s.out), outLeg = pathLeg(join([home.approach], home.route, rev(g.route)), tOut + 60, { ...speeds(s), v1: 0.6 }); outLeg.state = 'going out to the grounds';
    const tBack = Math.max(outLeg.t1 + 200, toTau(s.back));
    const circ = { kind: 'circle', c: g.at, r: 140 + (s.id % 5) * 35, a0: (s.id * 1.3) % 6.28, w: (s.id % 2 ? 1 : -1) * 0.9 / (140 + (s.id % 5) * 35), t0: outLeg.t1, t1: tBack, state: 'fishing' };
    const pEnd = legPose(circ, tBack, api), backLeg = pathLeg(join([[pEnd.x, pEnd.z]], g.route, rev(home.route), [home.approach]), tBack, { ...speeds(s), v1: 0.3 }); backLeg.state = 'coming home';
    const tIn = backLeg.t1, yIn = poseOnPath(backLeg, tIn).yaw;
    const legs = [{ kind: 'hold', at, yaw: yawH, t0: -1e12, t1: tOut, state: home.kind === 'beach' ? 'drawn up on the beach' : 'moored' },
      { kind: 'slide', from: at, to: home.approach, yaw: yawH, t0: tOut, t1: tOut + 60, state: 'putting out' }, outLeg, circ, backLeg,
      { kind: 'turn', at: home.approach, yaw0: yIn, yaw1: yawH, t0: tIn, t1: tIn + 40, state: 'coming home' },
      { kind: 'slide', from: home.approach, to: at, yaw: yawH, t0: tIn + 40, t1: tIn + 100, state: 'coming home' },
      { kind: 'hold', at, yaw: yawH, t0: tIn + 100, t1: 1e12, state: home.kind === 'beach' ? 'drawn up on the beach' : 'moored' }];
    // before dawn: last night's return happened long ago; after `back` the trip is the day's
    s.legs = legs;
  }
  function planFishing(tauNow, todNow) { todAnchor = { tau: tauNow, tod: todNow }; for (const s of fishing) { fishingLegs(s, tauNow, todNow); s._k = 0; } }
  // ---------------------------------------------------------------- the ferry: a line (the city's transport, or ours)
  const ferries = [];
  function planFerry() {
    const fType = Object.keys(P.ferry ?? {}).find(t => typeFits(t, year)); if (!fType) return;
    const line = lines?.find?.(l => l.kind === 'ferry' && l.from <= year && year < (l.to ?? 1e9));
    let path, home, far, headway;
    if (line && line.path?.length > 1) {
      path = line.path; headway = line.headway ?? 1800;
      const mk = (p, q) => ({ approach: p, mid: p, a: p, b: [p[0] + (q[0] - p[0]) * 0.01, p[1] + (q[1] - p[1]) * 0.01], n: [0, 0], kind: 'ferry' });
      home = mk(path[0], path[1]); far = mk(path[path.length - 1], path[path.length - 2]);
    } else if (H.ferry) {
      home = H.berths.find(b => b.id === H.ferry.home); far = H.berths.find(b => b.id === H.ferry.far); path = H.ferry.path; headway = year < 1960 ? 2400 : 1500;
      if (!home || !far || !home.route) return;
    } else return;
    const s = make(fType, 'ferry', { line: line?.id ?? null, home, far, path, headway, t0: -1e12, t1: 1e12 });
    ferries.push(s);
  }
  function ferryLegs(s, tauNow, todNow) {
    const service = todNow >= 6 && todNow < 23.5, at0 = berthPos(s.home, s), at1 = s.far.kind === 'ferry' && s.far.n[0] ? berthPos(s.far, s) : s.far.mid;
    const y0 = berthYaw(s.home, 0);
    if (!service) { s.legs = [{ kind: 'hold', at: at0, yaw: y0, t0: -1e12, t1: 1e12, state: 'laid up for the night' }]; return; }
    // a cycle: dwell, off the berth, across, onto the far berth, dwell, back
    const across = pathLeg(join([s.home.approach], s.path, [s.far.approach]), 0, { vSea: s.vSea, vHarb: s.vSea * 0.8, roads: null }), T = across.t1 - across.t0;
    const dwell = Math.max(240, s.headway / 2 - T - 120), cycle = 2 * (dwell + 60 + T + 60);
    const c0 = Math.floor((tauNow - 2 * cycle) / cycle) * cycle, legs = [];
    for (let c = c0; c < tauNow + 6 * cycle; c += cycle) {
      let t = c;
      const yA = poseOnPath(across, across.t0 + 1).yaw, yB = poseOnPath(across, across.t1 - 1).yaw;
      legs.push({ kind: 'hold', at: at0, yaw: y0, t0: t, t1: t + dwell, state: 'at the ferry pier' }); t += dwell;
      legs.push({ kind: 'slide', from: at0, to: s.home.approach, yaw: y0, t0: t, t1: t + 60, state: 'leaving the pier' }); t += 60;
      const a = pathLeg(across.pts, t, { vSea: s.vSea, vHarb: s.vSea * 0.8, roads: null }); a.state = 'crossing the bay'; legs.push(a); t = a.t1;
      legs.push({ kind: 'slide', from: s.far.approach, to: at1, yaw: yB, t0: t, t1: t + 60, state: 'coming alongside' }); t += 60;
      legs.push({ kind: 'hold', at: at1, yaw: yB, t0: t, t1: t + dwell, state: 'at the far pier' }); t += dwell;
      legs.push({ kind: 'slide', from: at1, to: s.far.approach, yaw: yB, t0: t, t1: t + 60, state: 'leaving the pier' }); t += 60;
      const b = pathLeg(rev(across.pts), t, { vSea: s.vSea, vHarb: s.vSea * 0.8, roads: null }); b.state = 'crossing the bay'; legs.push(b); t = b.t1;
      legs.push({ kind: 'slide', from: s.home.approach, to: at0, yaw: y0 + Math.PI * 0, t0: t, t1: t + 60, state: 'coming alongside' });
    }
    // the turn between the crossing and the berth happens in the slide (a ferry is double-ended)
    s.legs = legs; s.cycleEnd = legs[legs.length - 1].t1;
  }
  // ---------------------------------------------------------------- yachts and lighters
  const yachts = [], lighters = [];
  {
    const slots = berthsAll.filter(b => b.kind === 'marina');
    const ytypes = Object.keys(P.yacht ?? {}).filter(t => typeFits(t, year));
    for (const b of slots) { if (!ytypes.length || R() < 0.25) continue; const type = pickW(Object.fromEntries(ytypes.map(t => [t, P.yacht[t]])), R()); const s = make(type, 'yacht', { home: b, t0: -1e12, t1: 1e12, sails: R() < 0.3 }); yachts.push(s); }
    const lt = Object.keys(P.lighter ?? {}).find(t => typeFits(t, year));
    const lHomes = berthsAll.filter(b => ['fishing', 'wharf', 'quay'].includes(b.kind) && b.len >= 18).slice(0, 3);
    if (lt && H.anchorage.length) for (const home of lHomes) lighters.push(make(lt, 'lighter', { home, t0: -1e12, t1: 1e12 }));
  }
  function yachtLegs(s, tauNow, todNow) {
    const at = berthPos(s.home, s), y = berthYaw(s.home, 0);
    const out = s.sails && todNow > 9.5 && todNow < 18.5 && H.anchorage.length;
    if (!out) { s.legs = [{ kind: 'hold', at, yaw: y, t0: -1e12, t1: 1e12, state: 'in the marina' }]; return; }
    const A = H.anchorage[s.id % H.anchorage.length], r = 90 + (s.id % 4) * 25;
    const go = pathLeg(join([s.home.approach], s.home.route, rev(A.route)), tauNow - 600 - (s.id % 7) * 200, { vSea: s.vSea, vHarb: s.vHarb, roads: H.roads, v1: 1.5 }); go.state = 'going out sailing';
    s.legs = [{ kind: 'hold', at, yaw: y, t0: -1e12, t1: go.t0, state: 'in the marina' }, go, { kind: 'circle', c: [A.at[0] + r, A.at[1]], r, a0: Math.PI, w: (s.id % 2 ? 1 : -1) * s.vSea / r, t0: go.t1, t1: 1e12, state: 'sailing in the bay' }];
  }
  function lighterLegs(s, tauNow) {
    const at = berthPos(s.home, s), y = berthYaw(s.home, 0), legs = [];
    const A = H.anchorage[s.id % H.anchorage.length], cyc = 3600;
    const c0 = Math.floor(tauNow / cyc) * cyc - cyc;
    for (let c = c0; c < tauNow + 4 * cyc; c += cyc) {
      const go = pathLeg(join([s.home.approach], s.home.route, rev(A.route)), c + 900 + (s.id % 3) * 300, { vSea: s.vSea, vHarb: s.vHarb, roads: H.roads }); go.state = 'out to a ship at anchor';
      const back = pathLeg(join(A.route, rev(s.home.route), [s.home.approach]), go.t1 + 500, { vSea: s.vSea, vHarb: s.vHarb, roads: H.roads }); back.state = 'bringing cargo ashore';
      legs.push({ kind: 'hold', at, yaw: y, t0: c, t1: go.t0, state: 'at the quay' }, go, { kind: 'hold', at: A.at, yaw: poseOnPath(go, go.t1).yaw, t0: go.t1, t1: back.t0, state: 'alongside a ship' }, back, { kind: 'slide', from: s.home.approach, to: at, yaw: y, t0: back.t1, t1: back.t1 + 60, state: 'at the quay' });
    }
    legs.push({ kind: 'hold', at, yaw: y, t0: legs[legs.length - 1].t1, t1: 1e12, state: 'at the quay' });
    s.legs = legs;
  }
  // ---------------------------------------------------------------- trade: a stream of visits, warmed up
  const tradeTypes = Object.fromEntries(Object.entries(P.trade ?? {}).filter(([t]) => typeFits(t, year)));
  const roleOf = t => (t === 'container' ? 'container' : 'trade');
  // how often: the period's rate, scaled by the berths the port has this year
  const nTrade = tradeBerths.filter(b => b.kind !== 'container' && b.kind !== 'cruise').length;
  const every = P.tradeEvery ? P.tradeEvery * Math.sqrt(12 / Math.max(6, nTrade)) : 0;
  {
    const tugType = Object.keys(P.tug ?? {}).find(t => typeFits(t, year)), tugHomes = berthsAll.filter(b => b.kind === 'tug' || (b.kind === 'fishing' && b.len >= 30));
    if (tugType) for (let k = 0; k < Math.min(3, Math.max(1, tugHomes.length)); k++) { const home = tugHomes[k] ?? tradeBerths[0]; if (!home) break; const s = make(tugType, 'tug', { home, jobs: [], t0: -1e12, t1: 1e12 }); tugs.push(s); }
  }
  const WARM = 14000;
  let tNext = tau - WARM;
  function spawnUntil(tEnd) {
    while (every && tNext <= tEnd) {
      const t = tNext; tNext += every * (0.55 + R() * 0.9);
      const type = pickW(tradeTypes, R()); if (!type) continue;
      visit(type, roleOf(type), t);
    }
  }
  // container ships and cruise ships keep their own, slower streams
  const special = [];
  if (typeFits('container', year) && tradeBerths.some(b => b.kind === 'container')) special.push({ type: 'container', role: 'container', every: 5200, next: tau - WARM });
  if (P.cruise && typeFits('cruise', year) && tradeBerths.some(b => b.kind === 'cruise')) special.push({ type: 'cruise', role: 'cruise', every: 11000, next: tau - WARM + 2000 });
  function spawnSpecial(tEnd) { for (const sp of special) while (sp.next <= tEnd) { const t = sp.next; sp.next += sp.every * (0.7 + R() * 0.6); visit(sp.type, sp.role, t); } }
  planFerry();
  spawnUntil(tau + 1200); spawnSpecial(tau + 1200);
  for (const tug of tugs) tugLegs(tug);
  planFishing(tau, tod);
  for (const s of ferries) ferryLegs(s, tau, tod);
  for (const s of yachts) yachtLegs(s, tau, tod);
  for (const s of lighters) lighterLegs(s, tau);
  let lastTod = tod;
  Object.assign(api, {
    year, period: pi, ships, byId, poseAt, berths: berthsAll, calendar: cal,
    // advance: new arrivals ahead of tau, the day's plans again when the time of day moves; old visits forgotten
    update(tauNow, todNow) {
      const before = ships.length;
      spawnUntil(tauNow + 1200); spawnSpecial(tauNow + 1200);
      if (ships.length !== before && tugs.length) for (const tug of tugs) tugLegs(tug);
      if (Math.abs(todNow - lastTod) > 0.02) {
        // the day moved (the slider or the tour): the boats' trips follow the new hour
        planFishing(tauNow, todNow); for (const s of ferries) ferryLegs(s, tauNow, todNow); for (const s of yachts) yachtLegs(s, tauNow, todNow); lastTod = todNow;
      } else {
        // the day stands still: their trips run on in tau from where they were
        for (const s of ferries) if (tauNow > s.cycleEnd - 7200) ferryLegs(s, tauNow, todNow);
        for (const s of lighters) if (tauNow > s.legs[s.legs.length - 2].t1 - 3600) lighterLegs(s, tauNow);
      }
      // forget visits long gone
      for (let i = ships.length - 1; i >= 0; i--) { const s = ships[i]; if (s.t1 < tauNow - 60) { ships.splice(i, 1); byId.delete(s.id); } }
      if ((api._f = (api._f ?? 0) + 1) % 600 === 0) cal.forget(tauNow - 600);
    },
    // every ship afloat at tau with its pose (x, z, yaw, v), its leg's state and berth
    posesAt(tauNow) {
      const out = [];
      for (const s of ships) { if (s.t0 > tauNow || s.t1 < tauNow) continue; const p = poseAt(s, tauNow); if (!p) continue; out.push({ ship: s, ...p, state: p.leg.state, working: !!p.leg.work, berth: p.leg.berth ?? null, fade: Math.min(1, (tauNow - s.t0) / 60, (s.t1 - tauNow) / 60) }); }
      return out;
    },
    tugs, fishing, ferries, yachts, lighters,
  });
  return api;
}
