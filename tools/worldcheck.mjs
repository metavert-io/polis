// The default world's check (tools/seedsearch.mjs searches with it; scenes/world.ts asserts it on the baked default):
// does the main river run through the town the city founds? The site is found the way the city finds it
// (web/src/city/site.js: suitability, then chooseSite). measure(pack) ->
//   river     - metres from the town's centre to the main river's lowest reach (the one the flood test runs)
//   through   - share of that reach's length (up to 5 km of it) within 2.5 km of the centre
//   floodHa   - hectares of the 100-year flood within 2 km of the centre (what the storm can drown)
//   mouth     - where the main reach ends ('sea' wanted); mouthToHarbour - metres from its mouth to the harbour the city picks
//   lakesOn   - lakes the main river's last 15 km pass through (each one swallows the flood before it reaches town)
//   shelter   - the harbour's shelter (0..1); harbourD - metres to it; relief - metres of hills within 5 km (max - centre)
//   pass      - river < 900 m, through > 0.25, mouth 'sea', floodHa > 40, shelter > 0.3, harbour within 4 km
//   score     - for ranking candidates (higher is better)
import { suitability, chooseSite } from '../web/src/city/site.js';

const dist2seg = (px, pz, ax, az, bx, bz) => { const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / l2)); return Math.hypot(px - ax - ex * t, pz - az - ez * t); };
export function measure(pack, planStats = null) {
  const suit = suitability(pack), site = chooseSite(pack, suit), C = site.centre, F = pack.fields, { nx, nz, dx, origin } = pack.grid;
  const main = pack.rivers.find(r => r.id === pack.flood.river);
  let river = 1e9, inside = 0, len = 0;
  if (main) {
    const P = main.points, n = P.length / 3;
    for (let k = 0; k + 1 < n; k++) {
      const ax = P[k * 3], az = P[k * 3 + 2], bx = P[k * 3 + 3], bz = P[k * 3 + 5], l = Math.hypot(bx - ax, bz - az);
      river = Math.min(river, dist2seg(C[0], C[1], ax, az, bx, bz)); len += l;
      if (Math.hypot((ax + bx) / 2 - C[0], (az + bz) / 2 - C[1]) < 2500) inside += l;
    }
  }
  // the main river upstream: follow, from the main reach's start, the reach that flows into it with the most water
  const into = new Map(); for (const r of pack.rivers) { if (!into.has(r.to)) into.set(r.to, []); into.get(r.to).push(r); }
  // (through a lake: from the reach leaving its outlet to the biggest one ending in it)
  const inRing = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length / 2 - 1; i < ring.length / 2; j = i++) { const xi = ring[i * 2], zi = ring[i * 2 + 1], xj = ring[j * 2], zj = ring[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const trunk = []; let cur = main, run = 0, lakes = 0;
  while (cur && run < 15000) {
    trunk.push(cur); run += cur.length;
    let ups = into.get(cur.id) ?? [];
    if (!ups.length) {
      const sx = cur.points[0], sz = cur.points[2], L = pack.lakes.find(l => l.outlet && Math.hypot(l.outlet[0] - sx, l.outlet[1] - sz) < 4 * dx);
      if (L) { lakes++; ups = pack.rivers.filter(r => r.mouth === 'lake' && inRing(L.ring, r.points[r.points.length - 3], r.points[r.points.length - 1]) || (r.mouth === 'lake' && Math.hypot(r.points[r.points.length - 3] - sx, r.points[r.points.length - 1] - sz) < 3000)); }
    }
    cur = ups.sort((a, b) => b.Q[b.Q.length - 1] - a.Q[a.Q.length - 1])[0];
  }
  let floodHa = 0; const R = 2000, r0 = Math.floor(R / dx);
  const [ci, ck] = [Math.floor((C[0] - origin[0]) / dx), Math.floor((C[1] - origin[1]) / dx)];
  for (let k = ck - r0; k <= ck + r0; k++) for (let i = ci - r0; i <= ci + r0; i++) { if (i < 0 || k < 0 || i >= nx || k >= nz) continue; if ((i - ci) ** 2 + (k - ck) ** 2 > r0 * r0) continue; if (F.flood100[k * nx + i] > 0.3) floodHa += dx * dx / 1e4; }
  const n = main ? main.points.length / 3 : 0, mouthAt = main ? [main.points[(n - 1) * 3], main.points[(n - 1) * 3 + 2]] : null;
  const hb = site.harbour, hbi = hb ? Math.floor((hb[1] - origin[1]) / dx) * nx + Math.floor((hb[0] - origin[0]) / dx) : -1;
  const shelter = hb ? F.shelter[hbi] : 0, harbourD = hb ? Math.hypot(hb[0] - C[0], hb[1] - C[1]) : 1e9;
  const mouthToHarbour = hb && mouthAt ? Math.hypot(hb[0] - mouthAt[0], hb[1] - mouthAt[1]) : 1e9;
  let hmax = -1e9; const h0 = pack.height[ck * nx + ci], r5 = Math.floor(5000 / dx);
  for (let k = ck - r5; k <= ck + r5; k += 2) for (let i = ci - r5; i <= ci + r5; i += 2) if (i >= 0 && k >= 0 && i < nx && k < nz) hmax = Math.max(hmax, pack.height[k * nx + i]);
  const through = len ? inside / Math.min(len, 5000) : 0;
  const m = { centre: C.map(Math.round), river: Math.round(river), through: +through.toFixed(2), floodHa: Math.round(floodHa), mouth: main?.mouth, mouthToHarbour: Math.round(mouthToHarbour), lakesOn: lakes, shelter: +shelter.toFixed(2), harbourD: Math.round(harbourD), relief: Math.round(hmax - h0), qMean: +pack.flood.qMean.toFixed(1), reachKm: +(len / 1000).toFixed(1), land: +(F.water.reduce((s, v) => s + (v ? 0 : 1), 0) / F.water.length).toFixed(2) };
  if (planStats) Object.assign(m, planStats);
  m.pass = m.river < 900 && m.through > 0.25 && m.mouth === 'sea' && m.floodHa > 40 && shelter > 0.3 && harbourD < 4000;
  m.score = +(Math.exp(-m.river / 700) * 2 + Math.min(1, through) + Math.min(1, floodHa / 150) + (m.mouth === 'sea' ? 1 : 0) + shelter + Math.exp(-harbourD / 3000) - 0.5 * lakes + Math.min(1, m.relief / 400) + (m.mouthToHarbour < 3000 ? 0.5 : 0)).toFixed(2);
  return m;
}

