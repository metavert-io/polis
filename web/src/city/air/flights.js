// The flights of a representative day in a year, the same on the page and in Node (deterministic from the plan, the year and
// a seed): what flies from where (airYear), the day's rotations by era and the city's size (types, invented airlines and
// flight numbers, times by the day's profile), each movement's track (Daedala's approachTrack / departureTrack /
// pathTrack: circuits for light aircraft, a long final for airliners, flying boats on their water lane), the runway in
// use into the wind, runway sequencing (one aircraft on the runway at a time, wake spacing behind the heavies), stands
// (sized for the type, held from on-block to off-block, round the clock), taxi routes over the year's taxiways with
// one-way flows, and a last pass that holds a departure at its stand while anything would come too close. Overflights
// at cruising height (contrails) and the air shows of the flying field's day. Noise by decade (noiseGrids) from the same
// flights.
import { approachTrack, departureTrack, pathTrack, sampleTrack, noiseGrid, headingOf, dirOf, runwayLength, fillet, elevAlong, TRACK_STRIDE } from 'daedala/city';
import { TYPES, AIRLINES, PLACES, hashN } from './types.js';

export const NOISE_DECADES = [1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
export const DAY = 86400;
const DEG = Math.PI / 180;
const mulberry = s => { let a = s >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
export const HEAVY = new Set(['jumbo', 'widetwin', 'jet1']);
// each place's bearing from the city (where its flights come from and go to)
export const placeBearing = p => (hashN(p, 3) * 360) * DEG;

// ---------------------------------------------------------------- what flies from where in a year
export function airYear(air, y) {
  const out = [];
  for (const f of air.fields) {
    if (f.from > y || f.to <= y) continue;
    if (f.kind === 'water') { const lane = air.lanes.find(l => l.field === f.id && l.from <= y && l.to > y); if (lane) out.push({ field: f, kind: 'water', lane, moorings: air.moorings.filter(m => m.field === f.id && m.from <= y && m.to > y), runways: [], stands: [] }); continue; }
    const runways = air.runways.filter(r => r.field === f.id && r.from <= y && r.to > y);
    const main = runways.filter(r => r.main).sort((p, q) => runwayLength(q) - runwayLength(p))[0] ?? runways[0];
    if (!main) continue;
    out.push({ field: f, kind: 'land', phase: f.phases.find(p => p.from <= y && p.to > y)?.id, runways, main, stands: air.stands.filter(s => s.field === f.id && s.from <= y && s.to > y), taxiways: air.taxiways.filter(t => t.field === f.id && t.from <= y && t.to > y) });
  }
  return out;
}
// the city's people in a year (planAir records them by five years)
// the city's size for its flights: its people and one and a half times the economy's jobs (business travel and air cargo),
// rounded to 20,000 (the page's plan and Node's may differ by a few houses, and the day's flights should not)
const peopleAt = (air, y) => { const P = air.people ?? [[1900, 50000]], J = air.jobs ?? []; let v = P[0][1], w = 0; for (const [yy, p] of P) if (yy <= y) v = p; for (const [yy, j] of J) if (yy <= y) w = j; return Math.round((v + w * 1.5) / 20000) * 20000; };

// ---------------------------------------------------------------- the day's mix
function mixAt(y, phase) {
  const m = {};
  const put = (t, w) => { const T = TYPES[t]; if (T && y >= T.years[0] && y < T.years[1]) m[t] = (m[t] ?? 0) + w; };
  if (phase === 'grass') put('biplane', 1);
  else if (phase === 'aerodrome') { put('trimotor', 0.55); put('twin', y < 1940 ? 0.4 : 0.8); put('biplane', 0.25); put('lightplane', 0.2); }
  else if (phase === 'airport') { put('propliner', y < 1965 ? 0.45 : 0.3); put('twin', 0.3); put('turboprop', 0.25); put('jet1', 0.3); put('lightplane', 0.12); }
  else { put('jet1', 0.2); put('trijet', 0.35); put('jumbo', y < 2000 ? 0.12 : 0.05); put('turboprop', 0.2); put('twinjet', 0.45); put('widetwin', 0.14); put('regional', 0.16); put('lightplane', 0.04); }
  return m;
}
const pickW = (m, r) => { const ks = Object.keys(m); let t = 0; for (const k of ks) t += m[k]; let x = r * t; for (const k of ks) { x -= m[k]; if (x <= 0) return k; } return ks[ks.length - 1]; };
// the day's profile of arrivals (relative weight by hour, 0-23): a morning and an evening peak, quiet at night
const PROFILE = [0.1, 0.05, 0.05, 0.05, 0.1, 0.4, 1.2, 1.6, 1.5, 1.2, 1.0, 1.0, 1.1, 1.0, 1.0, 1.1, 1.3, 1.5, 1.6, 1.4, 1.1, 0.8, 0.5, 0.25];
const hourPick = (r, from = 0, to = 24) => { let t = 0; for (let h = from; h < to; h++) t += PROFILE[h]; let x = r * t; for (let h = from; h < to; h++) { x -= PROFILE[h]; if (x <= 0) return h + (x + PROFILE[h]) / PROFILE[h]; } return to - 0.01; };
const airlineFor = (type, y, r, cargo = false) => {
  const T = TYPES[type]; if (T.role === 'club') return AIRLINES[0];
  const ok = AIRLINES.filter(a => !a.club && a.years[0] <= y && a.years[1] > y && (cargo ? a.cargo : !a.cargo && !a.mail));
  return ok.length ? ok[Math.floor(r * ok.length) % ok.length] : AIRLINES[1];
};

// ---------------------------------------------------------------- geometry helpers
const P2 = (rw, end) => { const L = runwayLength(rw), u = [(rw.b[0] - rw.a[0]) / L, (rw.b[1] - rw.a[1]) / L]; return end === 'a' ? { E: rw.a, u, L } : { E: rw.b, u: [-u[0], -u[1]], L }; };
// the landing end with this wind: landing from end 'a' runs a -> b, into the wind
export const landingEnd = (rw, wind) => ((rw.b[0] - rw.a[0]) * wind[0] + (rw.b[1] - rw.a[1]) * wind[1] < 0 ? 'a' : 'b');
// a taxi network over the year's taxiways: vertices snapped (3 m), segments split where another's vertex lies on them;
// routes by Dijkstra, going against the flow (toward the landing end's opposite... i.e. against `flow`) costing five times
function taxiGraph(taxiways, extra = []) {
  const V = [], E = [];
  const vid = p => { for (let i = 0; i < V.length; i++) if (Math.hypot(V[i][0] - p[0], V[i][1] - p[1]) < 3) return i; V.push([p[0], p[1]]); return V.length - 1; };
  // (the stands' entries on the taxilanes as vertices of their own)
  for (const p of extra) vid(p);
  const segs = [];
  for (const t of taxiways) for (let i = 0; i + 1 < t.pts.length; i++) segs.push([vid(t.pts[i]), vid(t.pts[i + 1]), !!t.exit]);
  for (const [a, b, ex] of segs) {
    const A = V[a], B = V[b], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, on = [];
    V.forEach((p, i) => { if (i === a || i === b) return; const t = ((p[0] - A[0]) * (B[0] - A[0]) + (p[1] - A[1]) * (B[1] - A[1])) / (L * L); if (t <= 0.001 || t >= 0.999) return; const d = Math.hypot(A[0] + (B[0] - A[0]) * t - p[0], A[1] + (B[1] - A[1]) * t - p[1]); if (d < 3) on.push([t, i]); });
    on.sort((p, q) => p[0] - q[0]); let prev = a; for (const [, i] of on) { E.push([prev, i, ex]); prev = i; } E.push([prev, b, ex]);
  }
  const adj = V.map(() => []); E.forEach(([a, b, ex], k) => { adj[a].push([b, k]); adj[b].push([a, k]); });
  const nearestV = p => { let best = -1, bd = Infinity; V.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = i; } }); return best; };
  function route(from, to, flow = null) {
    const s = typeof from === 'number' ? from : nearestV(from), g = typeof to === 'number' ? to : nearestV(to);
    if (s < 0 || g < 0) return null;
    const dist = new Float64Array(V.length).fill(Infinity), prev = new Int32Array(V.length).fill(-1), done = new Uint8Array(V.length); dist[s] = 0;
    for (;;) {
      let u = -1, bd = Infinity; for (let i = 0; i < V.length; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
      if (u < 0 || u === g) break; done[u] = 1;
      for (const [w, k] of adj[u]) {
        const A = V[u], B = V[w], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
        let c = L; if (E[k][2]) c *= 3; if (flow) { const d = ((B[0] - A[0]) * flow[0] + (B[1] - A[1]) * flow[1]) / (L || 1); if (d < -0.5) c *= 5; }
        if (dist[u] + c < dist[w]) { dist[w] = dist[u] + c; prev[w] = u; }
      }
    }
    if (dist[g] === Infinity) return null;
    const out = []; for (let v = g; v >= 0; v = prev[v]) { out.push(V[v]); if (v === s) break; } return out.reverse();
  }
  return { V, E, route, nearestV };
}
// when a track is on a runway: from the first sample inside its edges (3 m beyond) and below 60 m over it, to the last,
// two seconds either side ([t0, t1] from the track's start; null if it never is)
export function occOf(T, rw) {
  const L = runwayLength(rw), u = [(rw.b[0] - rw.a[0]) / L, (rw.b[1] - rw.a[1]) / L], D = T.data, S = TRACK_STRIDE; let i0 = -1, i1 = -1;
  for (let i = 0; i < T.n; i++) { const x = D[i * S] - rw.a[0], z = D[i * S + 2] - rw.a[1], s = x * u[0] + z * u[1], d = Math.abs(-x * u[1] + z * u[0]); if (s >= -1 && s <= L + 1 && d <= rw.width / 2 + 4 && D[i * S + 1] - elevAlong(rw, Math.max(0, Math.min(L, s))) < 62) { if (i0 < 0) i0 = i; i1 = i; } }
  return i0 < 0 ? null : [i0 * T.dt - 2, i1 * T.dt + 2];
}
// a stand's parked pose for a type: the nose at the stand's stop, the reference (main wheels) behind it
export function parkedAt(stand, type) { const T = TYPES[type], d = dirOf(stand.heading), x0 = T.frame.fuselage.x0; return [stand.x - d[0] * x0, stand.z - d[1] * x0]; }
const dedupe = pts => { const out = []; for (const p of pts) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 0.5) out.push(p); return out; };

// ---------------------------------------------------------------- the day
// Returns { year, rotations: [{ id, field, type, airline, legs: [movement, movement], stand, based }], movements (all
// legs, overflights and displays), wind, inUse: { field: { runway, land } }, stats }. A movement: { id, kind: 'arr' |
// 'dep' | 'display' | 'over', field, type, airline, flight, place, t0 (s of the day its track starts), track, stand,
// runway, end, occ: [t, t] (on the runway) }.
export function daySchedule(air, year, { ground = null, seed = 7, conflicts = true, tracks = true, only = null } = {}) {
  const y = Math.floor(year), R = mulberry(seed * 7919 + y * 104729), wind = air.wind.toward;
  const Y = airYear(air, y), out = { year: y, rotations: [], movements: [], inUse: {}, stats: { held: 0, dropped: 0, iterations: 0 } };
  const pop = peopleAt(air, y);
  let mid = 0;
  for (const A of Y) {
    if (A.kind === 'water') { waterDay(A); continue; }
    const rw = A.main, land = landingEnd(rw, wind), dep = land, phase = A.phase;
    out.inUse[A.field.id] = { runway: rw.id, land, name: rw.ends[land === 'a' ? 1 : 0] };
    const { E: thrE, u: landU, L } = P2(rw, land);
    const G = A.taxiways.length ? taxiGraph(A.taxiways, A.stands.filter(q => q.entry).map(q => q.entry)) : null;
    const gr = ground ?? ((x, z) => (rw.ya + rw.yb) / 2);
    // how many rotations: the flying field's club flights; the aerodrome's and airport's by the city's size and the era
    const k = phase === 'grass' ? 6 + Math.round((y - 1912) * 0.25) : phase === 'aerodrome' ? 5 + Math.round(pop / 30000) : Math.round(pop / 4200 * (y < 1960 ? 0.55 : y < 1972 ? 0.85 : y < 1990 ? 1.1 : 1.45));
    const mix = mixAt(y, phase);
    const rots = [];
    for (let i = 0; i < k; i++) {
      const type = pickW(mix, R()), T = TYPES[type], club = T.role === 'club';
      const cargo = !club && phase === 'jet' || phase === 'modern' ? (type === 'jumbo' || type === 'widetwin') && R() < 0.35 && y >= 1976 : false;
      const al = airlineFor(type, y, R(), cargo), place = PLACES[Math.floor(R() * PLACES.length) % PLACES.length];
      let ta, td, based = false;
      if (club) { based = true; const h = hourPick(R(), 9, 18); td = h * 3600; ta = td + (20 + R() * 30) * 60; }   // (a local flight: out, round and back)
      else if (cargo) { const h = 22 + R() * 6; ta = (h % 24) * 3600; td = ta + (2.5 + R() * 1.5) * 3600; }
      else { const h = hourPick(R(), 5, 23); ta = h * 3600; const over = h > 20.5 && R() < 0.75; td = over ? (30.5 + R() * 2.5) * 3600 : ta + (T.seats > 300 ? 150 + R() * 60 : T.seats > 150 ? 70 + R() * 30 : T.seats > 60 ? 45 + R() * 25 : 35 + R() * 20) * 60; }
      const num = 100 + Math.floor(R() * 800);
      rots.push({ id: `${A.field.id}:${i}`, field: A.field.id, type, airline: al.name, code: al.code, flight: club ? `${al.code} club flight` : `${al.code} ${num}`, place, cargo, based, ta, td });
    }
    // the air show (the flying field's in years when the club holds one): three biplanes' passes in the afternoon
    const show = phase === 'grass' && (y % 3 === 1);
    // stands: assigned by arrival, sized for the type, held round the clock
    const standBusy = A.stands.map(() => []);
    const holdsAt = (si, t0, t1) => standBusy[si].some(([a, b]) => { for (const o of [-DAY, 0, DAY]) if (a + o < t1 && b + o > t0) return true; return false; });
    // build each rotation's legs (tracks), at the requested times
    const ringFrom = (b, s, d) => { const p = P2(rw, land); return [p.E[0] + p.u[0] * s - p.u[1] * d, p.E[1] + p.u[1] * s + p.u[0] * d]; };
    void ringFrom;
    const fRef = A.field.frame ?? { n: [-(rw.b[1] - rw.a[1]) / runwayLength(rw), (rw.b[0] - rw.a[0]) / runwayLength(rw)] };
    const flowDep = landU.map(v => -v);   // (departures head back toward the landing end)
    for (const r of rots) {
      const T = TYPES[r.type], size = T.span;
      // a stand that fits and is free (on-block a few minutes after the arrival's threshold time, off-block at td)
      const on = r.based ? r.ta + 300 : r.ta + 420, off = r.based ? r.td + DAY : r.td;
      let si = -1;
      const order = A.stands.map((s, i) => i).sort((p, q) => (A.stands[p].size - A.stands[q].size) || (hashN(r.id, p) - hashN(r.id, q)));
      for (const i of order) { const S = A.stands[i]; if (S.size < size || (r.cargo ? S.kind !== 'cargo' : S.kind === 'cargo' && A.stands.some(q => q.kind !== 'cargo' && q.size >= size)) || (S.kind === 'bridge' && T.role === 'club')) continue; if (!holdsAt(i, on - 600, off + 1800)) { si = i; break; } }
      if (si < 0) { out.stats.dropped++; continue; }
      standBusy[si].push([on - 600, off + 1800]);
      r.stand = si; const S = A.stands[si], park = parkedAt(S, r.type), lead = S.lead ?? S.entry ?? park;
      if (!tracks) { out.rotations.push(r); continue; }
      if (only && !only.has(r.id)) continue;
      const perf = T.perf, rTurn = clamp((T.span ?? 20) * 0.6, 12, 36);
      // the taxi in: the exit's path, the network to the stand's entry, the lead-in line, the stop
      const toStand = exitS => {
        const ex = G ? A.taxiways.find(t => t.exit && t.exit.runway === rw.id && t.exit.from === land && Math.abs(t.exit.s - exitS) < 1) : null;
        let pts;
        if (ex) { const rt = G.route(ex.pts[ex.pts.length - 1], S.entry ?? lead, flowDep) ?? []; pts = [...ex.pts.slice(1), ...rt, ...(S.entry ? [S.entry] : []), lead, park]; }
        else if (G) { const P = [thrE[0] + landU[0] * exitS, thrE[1] + landU[1] * exitS], rt = G.route(P, S.entry ?? lead, flowDep) ?? []; pts = [P, ...rt, ...(S.entry ? [S.entry] : []), lead, park]; }
        else { const P = [thrE[0] + landU[0] * exitS, thrE[1] + landU[1] * exitS]; pts = [P, [P[0] + fRef.n[0] * 60, P[1] + fRef.n[1] * 60], lead, park]; }
        return fillet(dedupe(pts), rTurn, 3);
      };
      const exitsAll = rw.exits?.[land] ?? [];
      const exits = exitsAll.length ? exitsAll : [L - 120];
      // arrival: a circuit for light aircraft, a long final with an intercept from the place's side for airliners
      const ph = headingOf(landU[0], landU[1]), side = (fRef.n[0] * -landU[1] + fRef.n[1] * landU[0]) > 0 ? -1 : 1;
      const Pt = (s, d, h) => [thrE[0] + landU[0] * s - landU[1] * d * side, thrE[1] + landU[1] * s + landU[0] * d * side, h];
      const yT = (rw.ya + rw.yb) / 2;
      let lead0, fin;
      if (T.role === 'club' || r.type === 'trimotor' || r.type === 'twin') {
        const hc = yT + (T.role === 'club' ? 220 : 300), off = T.role === 'club' ? 650 : 1100; fin = T.role === 'club' ? 1100 : 2600;
        lead0 = [Pt(L + 400, off, hc), Pt(-fin * 0.6, off, hc), Pt(-fin - 300, off * 0.5, hc - 40)];
      } else {
        fin = 9000; const b = placeBearing(r.place), d = dirOf(b), st = [thrE[0] + d[0] * 18000, thrE[1] + d[1] * 18000];
        const icpt = Pt(-14000, 0, yT + 900);
        lead0 = [[st[0], st[1], yT + 1500], [icpt[0] + (st[0] - icpt[0]) * 0.3, icpt[1] + (st[1] - icpt[1]) * 0.3, yT + 1100], icpt];
      }
      const arr = approachTrack(rw, perf, { land, final: fin, lead: lead0, exits, taxi: toStand, standHeading: S.heading, ground: gr, dt: 0.5 });
      // departure: pushed back (or a turn out) to the taxilane, taxi to the holding point at the landing end, roll, climb,
      // turn toward the place
      // the way out: pushed back (down the alley beside a pier, or back off an open stand and round to face the way out),
      // then the taxiways to the holding point at the runway's end, lined up where the end's taxiway meets the centreline
      const holdPt = P2(rw, dep).E;
      let pb = null;
      if (Array.isArray(S.push)) pb = [park, ...S.push];
      else if (S.push === 'open') { const en = S.entry ?? lead; pb = [park, en, [en[0] - flowDep[0] * 30, en[1] - flowDep[1] * 30]]; }
      if (pb) pb = fillet(dedupe(pb), Math.max(12, T.length * 0.5), 2);
      const from = pb ? pb[pb.length - 1] : park, ent = G && S.entry ? S.entry : null;
      const rt = G ? G.route(ent ?? from, holdPt, flowDep) ?? [] : [];
      if (ent && rt.length && Math.hypot(rt[0][0] - ent[0], rt[0][1] - ent[1]) > 1) rt.unshift(ent);
      const endV = rt.length ? rt[rt.length - 1] : null, lineup = endV ? clamp((endV[0] - holdPt[0]) * -flowDep[0] + (endV[1] - holdPt[1]) * -flowDep[1], 0, 200) : 0;
      const taxiOut = fillet(dedupe([from, ...(rt.length ? rt.slice(0, -1) : G ? [] : [[from[0] + fRef.n[0] * -40, from[1] + fRef.n[1] * -40]])]), rTurn, 3);
      const b = placeBearing(r.place), dh = ((b - ph + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, course = (ph + clamp(dh, -75 * DEG, 75 * DEG) + 2 * Math.PI) % (2 * Math.PI);
      const depT = departureTrack(rw, perf, { from: dep, taxi: taxiOut, lineup, pushback: pb, course: r.based ? null : course, until: r.based ? 4000 : 14000, duration: r.based ? 240 : 900, ground: gr, dt: 0.5, hold: 6 });
      // club flights: out, round the circuit and back (the arrival is the same aircraft's return)
      const mA = { id: `${r.id}a`, rot: r.id, kind: 'arr', field: r.field, type: r.type, airline: r.airline, flight: r.flight, place: r.place, track: arr, stand: si, runway: rw.id, end: land };
      const mD = { id: `${r.id}d`, rot: r.id, kind: 'dep', field: r.field, type: r.type, airline: r.airline, flight: r.flight, place: r.place, track: depT, stand: si, runway: rw.id, end: dep };
      // times: the arrival's threshold at ta; the departure's off-block at td
      mA.t0 = r.ta - arr.events.threshold; mD.t0 = r.td;
      mA.occ = occOf(arr, rw) ?? [arr.events.threshold, arr.events.vacate + 4]; mD.occ = occOf(depT, rw) ?? [depT.events.lineup, (depT.events.liftoff ?? depT.events.rotate) + 25];
      r.legs = r.based ? [mD, mA] : [mA, mD]; r.parked = park; r.standHeading = S.heading;
      out.rotations.push(r); out.movements.push(mA, mD);
    }
    if (show && tracks && !only) airShow(A, rw, land, thrE, landU, L, gr);
    // runway sequencing: one at a time, wake spacing behind the heavies, arrivals first come first served, departures held
    if (tracks) sequence(out.movements.filter(m => m.field === A.field.id && (m.kind === 'arr' || m.kind === 'dep')), out.rotations.filter(r => r.field === A.field.id));
  }
  // overflights at cruising height (jets from 1958): straight tracks across the region
  if (tracks && !only && y >= 1958) overflights();
  if (tracks && conflicts) deconflict();
  return out;

  // ---- the water: flying boats alight on the lane into the wind, taxi to a mooring, and later take off
  function waterDay(A) {
    const ln = A.lane, rw = { id: ln.id, a: ln.a, b: ln.b, ya: 0, yb: 0, code: 3 }, land = landingEnd(rw, wind), { E, u, L } = P2(rw, land);
    out.inUse[A.field.id] = { runway: ln.id, land, name: ln.name };
    const n = (2 + (y > 1932 ? 1 : 0) + (y > 1938 ? 1 : 0)) * (tracks ? 1 : 1);
    for (let i = 0; i < n && i < A.moorings.length + 1; i++) {
      const m = A.moorings[i % A.moorings.length]; if (!m) break;
      const type = 'flyingboat', T = TYPES[type], al = airlineFor(type, y, R()), place = PLACES[Math.floor(R() * PLACES.length) % PLACES.length];
      const ta = (8 + i * 3.2 + R()) * 3600, td = ta + (2 + R()) * 3600;
      const perf = { ...T.perf };
      const arr = approachTrack(rw, perf, { land, final: 6000, exits: [L * 0.62], taxi: s => fillet([[E[0] + u[0] * s, E[1] + u[1] * s], [m.x, m.z]], 60, 4), ground: () => 0, dt: 0.5, lead: [[E[0] - u[0] * 15000 + u[1] * 6000, E[1] - u[1] * 15000 - u[0] * 6000, 700], [E[0] - u[0] * 9000, E[1] - u[1] * 9000, 480]] });
      const dep = departureTrack(rw, perf, { from: land, taxi: [[m.x, m.z], [E[0] + u[0] * 40, E[1] + u[1] * 40]], course: placeBearing(place), until: 12000, duration: 900, ground: () => 0, dt: 0.5, hold: 10 });
      const r = { id: `${A.field.id}:${i}`, field: A.field.id, type, airline: al.name, code: al.code, flight: `${al.code} ${300 + i * 2}`, place, ta, td, mooring: i, water: true, parked: [m.x, m.z], standHeading: headingOf(-wind[0], -wind[1]) };
      const mA = { id: `${r.id}a`, rot: r.id, kind: 'arr', field: r.field, type, airline: al.name, flight: r.flight, place, track: arr, t0: ta - arr.events.threshold, runway: ln.id, end: land, water: true, occ: occOf(arr, { ...rw, width: ln.width }) ?? [arr.events.threshold, arr.events.vacate + 4] };
      const mD = { id: `${r.id}d`, rot: r.id, kind: 'dep', field: r.field, type, airline: al.name, flight: r.flight, place, track: dep, t0: td, runway: ln.id, end: land, water: true, occ: occOf(dep, { ...rw, width: ln.width }) ?? [dep.events.lineup, dep.events.liftoff + 25] };
      r.legs = [mA, mD]; out.rotations.push(r); out.movements.push(mA, mD);
    }
    sequence(out.movements.filter(m => m.field === A.field.id), out.rotations.filter(r => r.field === A.field.id));
  }
  // ---- the air show: three biplanes in line astern, low passes along the strip with wingovers at each end
  function airShow(A, rw, land, E, u, L, gr) {
    const yT = (rw.ya + rw.yb) / 2, nrm = [-u[1], u[0]], Pp = (s, d, h) => [E[0] + u[0] * s + nrm[0] * d, E[1] + u[1] * s + nrm[1] * d, yT + h];
    const wps = [Pp(-1500, -500, 260), Pp(-400, 0, 60)];
    for (let k = 0; k < 4; k++) { const sg = k % 2 ? -1 : 1; wps.push(Pp(sg > 0 ? L + 200 : -200, 0, 40), Pp(sg > 0 ? L + 650 : -650, 300 * sg, 180), Pp(sg > 0 ? L + 300 : -300, 600 * sg, 120)); }
    wps.push(Pp(-1200, -400, 260));
    // (in line astern: the same path, each 2.5 s behind the one ahead)
    const tr = pathTrack(wps, TYPES.biplane.perf, { v: 34, bank: 55, phase: 'cruise', alpha: 3 });
    for (let j = 0; j < 3; j++) out.movements.push({ id: `${A.field.id}:show${j}`, kind: 'display', field: A.field.id, type: 'biplane', airline: AIRLINES[0].name, flight: 'the air show', place: null, track: tr, t0: 14.5 * 3600 + j * 2.5, show: true });
    void gr;
  }
  // ---- cruise: jets crossing the sky at 9-11.5 km
  function overflights() {
    const n = Math.round(clamp((y - 1958) / 6, 1, 10)) * 3;
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, off = (R() - 0.5) * 16000, d = [Math.cos(a), Math.sin(a)], nn = [-d[1], d[0]], c = air.fields.length ? (air.fields.find(f => f.to >= 1e9) ?? air.fields[0]).centre : [0, 0];
      const h = 9000 + R() * 2500, type = y < 1985 ? (R() < 0.5 ? 'jet1' : 'trijet') : R() < 0.4 ? 'widetwin' : R() < 0.6 ? 'jumbo' : 'twinjet';
      if (!TYPES[type] || y < TYPES[type].years[0] || y >= TYPES[type].years[1]) continue;
      const p0 = [c[0] + nn[0] * off - d[0] * 60000, c[1] + nn[1] * off - d[1] * 60000, h], p1 = [c[0] + nn[0] * off + d[0] * 60000, c[1] + nn[1] * off + d[1] * 60000, h];
      const tr = pathTrack([p0, p1], TYPES[type].perf, { v: 235, bank: 20, phase: 'cruise', alpha: 2, dt: 4 });
      const al = airlineFor(type, y, R());
      out.movements.push({ id: `over:${i}`, kind: 'over', type, airline: al.name, flight: `${al.code} ${1000 + Math.floor(R() * 8000)}`, place: PLACES[Math.floor(R() * PLACES.length) % PLACES.length], track: tr, t0: hourPick(R(), 5, 24) * 3600 - tr.duration / 2, cruise: true });
    }
  }
  // ---- runway sequencing: windows on the runway never overlap; a heavy ahead adds 60 s (wake). From each movement's
  // requested start (req: what the schedule asked plus any holds from the separation pass): arrivals first, in order;
  // then each departure no sooner than ten minutes after its own aircraft is on its stand, waiting at the stand for a gap
  function sequence(ms, rots) {
    // (a movement never goes earlier than it was: holds only ever push things later, so the separation pass can go on
    // from where things changed)
    for (const m of ms) { if (m.req === undefined) { m.req = m.t0; m.prev = -Infinity; } else m.prev = m.t0; m.t0 = Math.max(m.req, m.prev); }
    const win = m => [m.t0 + m.occ[0], m.t0 + m.occ[1]], placed = [];
    const clash = (a, b, heavy) => { const gap = heavy ? 60 : 20; for (const o of [-DAY, 0, DAY]) if (a[0] < b[1] + o + gap && b[0] + o < a[1] + gap) return true; return false; };
    // (arrivals also take turns on the final: from 75 s before the final approach fix to the threshold, one at a time, so
    // a faster one never closes on a slower one ahead and lead-ins from all sides never meet there)
    const fin = m => (m.kind === 'arr' && m.track.events.faf !== undefined ? [m.t0 + m.track.events.faf - 75, m.t0 + m.track.events.threshold] : null);
    const place = m => { let guard = 0; for (;;) {
      const w = win(m), f = fin(m), hit = placed.find(p => clash(w, win(p), HEAVY.has(p.type) || HEAVY.has(m.type)));
      const hitF = !hit && f ? placed.find(p => { const g = fin(p); return g && clash(f, g, false); }) : null;
      if ((!hit && !hitF) || guard++ > 300) break;
      m.t0 += hit ? Math.min(600, Math.max(5, win(hit)[1] + (HEAVY.has(hit.type) ? 60 : 20) - w[0])) : Math.min(600, Math.max(5, fin(hitF)[1] + 20 - f[0]));
    } if (m.t0 > m.req) out.stats.held++; placed.push(m); };
    for (const m of ms.filter(q => q.kind === 'arr').sort((p, q) => win(p)[0] - win(q)[0])) place(m);
    const legOf = new Map(); for (const r of rots) if (r.legs) legOf.set(r.legs.find(l => l.kind === 'dep'), r);
    for (const m of ms.filter(q => q.kind === 'dep').map(q => { const r = legOf.get(q), a = r?.legs.find(l => l.kind === 'arr'); if (r && a && !r.based) q.t0 = Math.max(q.t0, a.t0 + a.track.duration + 600); return q; }).sort((p, q) => win(p)[0] - win(q)[0])) place(m);
  }
  // ---- separation: every two seconds, nothing within (span_a + span_b) / 2 + 6 m on the ground, 300 m and 100 m up in
  // the air; where two come close, the departure among them (else the later) waits 30 s more, the runway is sequenced
  // again, and the search goes on from just before that moment (delays only move things later)
  function deconflict() {
    let from = 0;
    for (let it = 0; it < 400; it++) {
      out.stats.iterations = it;
      const c = firstConflictOf(out, from);
      // (none from here on: one more look from midnight before calling the day clear)
      if (!c) { if (from === 0) return; from = 0; continue; }
      // (an aircraft that comes too close to one parked, at its own stand still taken because that one's departure was
      // held, or a neighbour's whose wing it would clip, waits for that one's pushback in one step, not forty seconds at a
      // time)
      let hold = 40;
      const other = c.a.m === c.m ? c.b : c.a, mine = out.rotations.find(r => r.legs?.includes(c.m));
      if (mine && other.r && other.r !== mine && other.r.field === mine.field && (other.parked || (c.m.kind === 'arr' && other.r.stand === mine.stand))) {
        const od = other.r.legs?.find(l => l.kind === 'dep');
        if (od) { const dt = ((od.t0 + (od.track.events.taxi ?? 120) + 60 - c.t) % DAY + DAY) % DAY; if (dt < DAY / 2) hold = Math.max(40, Math.ceil(dt)); }
      }
      c.m.req = (c.m.req ?? c.m.t0) + hold; out.stats.holds = (out.stats.holds ?? 0) + 1;
      const fm = out.movements.filter(q => q.field === c.m.field && (q.kind === 'arr' || q.kind === 'dep')), before = new Map(fm.map(q => [q, q.t0]));
      sequence(fm, out.rotations.filter(r => r.field === c.m.field));
      // go on from the earliest moment anything that moved was about
      let at = c.t - 120; for (const q of fm) if (q.t0 !== before.get(q)) { const t0 = ((before.get(q) % DAY) + DAY) % DAY; at = Math.min(at, t0 - 5); if (t0 + q.track.duration > DAY) at = 0; }
      from = Math.max(0, at);
    }
    out.stats.unresolved = 1;
  }
}

// every aircraft's state at time t (s of the day): on a track, parked at its stand, or nowhere. Returns [{ m (the
// movement or null), r (the rotation or null), type, x, y, z, heading, pitch, roll, v, phase, parked }]
export function posesAt(day, t, out = []) {
  out.length = 0;
  const q = {};
  for (const r of day.rotations) {
    const [a, b] = r.legs ?? []; if (!a || !b) continue;
    let on = false;
    for (const leg of r.legs) { const tt = wrapIn(t, leg.t0, leg.track.duration); if (tt !== null) { sampleTrack(leg.track, tt, q); out.push({ m: leg, r, type: r.type, x: q.x, y: q.y, z: q.z, heading: q.heading, pitch: q.pitch, roll: q.roll, v: q.v, phase: q.phase, parked: false }); on = true; break; } }
    if (on) continue;
    // parked between its legs (an airliner between arrival and departure; a based aircraft outside its flight)
    // (a based aircraft's legs are its departure and its return: it stands from the return's end to the next departure)
    const [p0, p1] = r.based ? [b, a] : [a, b];
    const aEnd = p0.t0 + p0.track.duration, bStart = p1.t0 + (r.based && p1.t0 < aEnd - DAY / 2 ? DAY : 0);
    const between = wrapIn(t, aEnd, ((bStart - aEnd) % DAY + DAY) % DAY) !== null;
    if (between) { const last = lastPose(p0.track); out.push({ m: null, r, type: r.type, x: last.x, y: last.y, z: last.z, heading: r.standHeading ?? last.heading, pitch: last.pitch, roll: 0, v: 0, phase: r.water ? 'moored' : 'stand', parked: true }); }
  }
  for (const m of day.movements) { if (m.kind !== 'display' && m.kind !== 'over') continue; const tt = wrapIn(t, m.t0, m.track.duration); if (tt === null) continue; sampleTrack(m.track, tt, q); out.push({ m, r: null, type: m.type, x: q.x, y: q.y, z: q.z, heading: q.heading, pitch: q.pitch, roll: q.roll, v: q.v, phase: q.phase, parked: false }); }
  return out;
}
const lastPose = T => sampleTrack(T, T.duration, {});
// t (in [0, DAY)) inside [t0, t0 + d) counting the day round: the time into it, or null
export function wrapIn(t, t0, d) { if (d <= 0) return null; for (const o of [-DAY, 0, DAY]) { const tt = t + o - t0; if (tt >= 0 && tt < d) return tt; } return null; }

// an aircraft's footprint on the ground: a rectangle along its heading from the tail to the nose, its wings' width; the
// corners [[x, z] x 4] at a pose, grown by `margin`
export function footprint(type, x, z, heading, margin = 0) {
  const F = TYPES[type].frame.fuselage, nose = F.x0 + margin, tail = F.x0 - F.length - 0.8 - margin, hw = TYPES[type].span / 2 + margin;
  const f = dirOf(heading), r = [-f[1], f[0]];
  return [[nose, hw], [nose, -hw], [tail, -hw], [tail, hw]].map(([a, b]) => [x + f[0] * a + r[0] * b, z + f[1] * a + r[1] * b]);
}
// do two convex quads overlap (separating axes)
export function quadsOverlap(A, B) {
  for (const Q of [A, B]) for (let i = 0; i < 4; i++) {
    const p = Q[i], q = Q[(i + 1) % 4], nx = q[1] - p[1], nz = p[0] - q[0];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of A) { const d = v[0] * nx + v[1] * nz; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const v of B) { const d = v[0] * nx + v[1] * nz; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}
const GROUND = new Set(['taxi', 'stand', 'moored', 'pushback', 'lineup', 'rollout', 'roll', 'rotate']);
export const onGround = p => p.parked || GROUND.has(p.phase);
// the first close approach between two aircraft in the day (sampled every 2 s from `from`): on the ground their
// footprints grown by 3 m overlap (within 20 m in height); in the air within 300 m horizontally and 100 m in height.
// Returns { m (the movement to hold: a departure if one is involved, else the later), t } or null
export function firstConflictOf(day, from = 0, { margin = 3, step = 1 } = {}) {
  const P = [];
  for (let t = from; t < DAY; t += step) {
    posesAt(day, t, P);
    const moving = P.filter(p => !p.parked && p.m?.kind !== 'over');
    if (!moving.length) continue;
    for (const a of moving) for (const b of P) {
      if (a === b || b.m?.kind === 'over' || (!b.parked && b.m && a.m && b.m.id < a.m.id && moving.includes(b))) continue;
      if (a.m?.kind === 'display' && b.m?.kind === 'display') continue;
      const hz = Math.hypot(a.x - b.x, a.z - b.z); if (hz > 600) continue;
      let close;
      if (onGround(a) && onGround(b)) close = Math.abs(a.y - b.y) < 20 && hz < (TYPES[a.type].length + TYPES[b.type].length) / 2 + TYPES[a.type].span + 10 && quadsOverlap(footprint(a.type, a.x, a.z, a.heading, margin), footprint(b.type, b.x, b.z, b.heading, margin));
      else close = hz < 300 && Math.abs(a.y - b.y) < 100 && !(onGround(a) || onGround(b)) || (hz < 80 && Math.abs(a.y - b.y) < 30);
      if (!close) continue;
      const ms = [a.m, b.m].filter(m => m && m.kind !== 'display');
      // (the departure waits, and of two departures the one that set off later: the one pushing back waits for the one
      // taxiing past)
      // (but an arrival coming to the stand another is leaving waits for it to go)
      const same = a.r && b.r && a.r !== b.r && a.r.field === b.r.field && a.r.stand === b.r.stand;
      const deps = ms.filter(m => m.kind === 'dep').sort((p, q) => q.t0 - p.t0), hold = (same && ms.find(m => m.kind === 'arr')) || deps[0] || ms.sort((p, q) => q.t0 - p.t0)[0];
      if (hold) return { m: hold, t, a, b };
    }
  }
  return null;
}

// ---------------------------------------------------------------- noise by decade
// Lden on a 150 m grid round each airfield, from the decade's day of flights (the year itself for the first decade),
// each type's sound power at take-off (departures) and approach (arrivals) power, quieter on the ground.
export function noiseGrids(plan, air, { ground = null } = {}) {
  const out = [];
  const bucket = t => { const hr = Math.floor((((t % DAY) + DAY) % DAY) / 3600); return hr >= 7 && hr < 19 ? 'day' : hr >= 19 && hr < 23 ? 'evening' : 'night'; };
  for (const dec of NOISE_DECADES) {
    const y = Math.min(2020, dec + 5);
    // the day's rotations (no tracks), grouped: the same field, type and quarter of the compass fly the same way, so one
    // representative's tracks stand for the group, its counts by day, evening and night summed
    const plain = daySchedule(air, y, { ground, conflicts: false, tracks: false }), groups = new Map();
    for (const r of plain.rotations) {
      const q = r.place ? Math.floor(((placeBearing(r.place) / DEG) % 360) / 90) : 0, key = `${r.field}|${r.type}|${q}`;
      let g = groups.get(key); if (!g) { g = { rep: r.id, arr: { day: 0, evening: 0, night: 0 }, dep: { day: 0, evening: 0, night: 0 } }; groups.set(key, g); }
      g.arr[bucket(r.ta)]++; g.dep[bucket(r.td)]++;
    }
    const day = daySchedule(air, y, { ground, conflicts: false, only: new Set([...groups.values()].map(g => g.rep)) });
    const byRep = new Map([...groups.values()].map(g => [g.rep, g]));
    const movements = [];
    for (const m of day.movements) {
      const g = byRep.get(m.rot); if (!g) continue;
      const T = TYPES[m.type], lw = m.kind === 'dep' ? T.lw[0] : T.lw[1], c = m.kind === 'dep' ? g.dep : g.arr;
      movements.push({ track: m.track, lw: (i, ph) => (ph === 'taxi' || ph === 'stand' || ph === 'pushback' ? lw - 22 : ph === 'rollout' ? lw - 4 : lw), ...c });
    }
    const c = (air.fields.find(f => f.kind === 'land' && f.from <= y && f.to > y) ?? air.fields[0])?.centre ?? plan.site.centre;
    const R = 7000, dx = 250, n = Math.ceil(2 * R / dx);
    const G = movements.length ? noiseGrid({ grid: { nx: n, nz: n, dx, origin: [c[0] - R, c[1] - R] }, movements, ground, every: 10, cutoff: 9000 }) : { nx: n, nz: n, dx, origin: [c[0] - R, c[1] - R], data: new Float32Array(n * n).fill(-Infinity) };
    out.push({ decade: dec, year: y, ...G, groups: movements.length, movements: plain.rotations.length * 2 });
  }
  return out;
}
