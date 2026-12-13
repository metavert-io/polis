// The city's moments for the tour (shell/director.js puts each after the era it follows): the timber and stone the early town
// lived on, the great fire by night and its firebreak on the second day, the quarter rebuilt in brick, the canal's locks
// working, the industrial city smoking, trams under their wires, and the container terminal after industry. Each is
// { after (the era's year), year, tod?, dur, cap: [title, text], cam() -> [[x, y, z], [x, y, z]] | null, enter?(), exit?() }.
// Everything is looked up when the moment plays (the tour is planned before deep time ends, and the city is built again
// then): the plan, the fire, the transport of the city as it is at that moment. A moment whose subject the world lacks
// frames nothing and the director falls back to a wide view.
const SPY = 365.25 * 86400;

export function tourMoments(city, { world }) {
  const g = (x, z) => Math.max(world.heightAt(x, z), 0), P = () => city.plan, C = () => P().site.centre;
  const orbit = (at, dist, bearing, elev, lookUp = 0) => { const b = bearing * Math.PI / 180, e = elev * Math.PI / 180, x = at[0] + Math.sin(b) * Math.cos(e) * dist, z = at[1] + Math.cos(b) * Math.cos(e) * dist; return [[x, Math.max(g(at[0], at[1]) + Math.sin(e) * dist, g(x, z) + 12), z], [at[0], g(at[0], at[1]) + lookUp, at[1]]]; };
  const toward = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;   // bearing from a to b
  const byDist = (list, p) => list.slice().sort((a, b) => Math.hypot(a[0] - p[0], a[1] - p[1]) - Math.hypot(b[0] - p[0], b[1] - p[1]));
  const wind = () => P().site.wind ?? [1, 0], wb = () => { const w = wind(); return Math.atan2(w[0], w[1]) * 180 / Math.PI; };
  // the great fire's record and where it burned
  const great = () => city.fire?.record('great') ?? null;
  const fireCentre = rec => { let cx = 0, cz = 0, n = 0; for (let m = 0; m < rec.b.length; m++) { if (rec.T[m * 8] > 1e8) continue; cx += rec.G[m * 4]; cz += rec.G[m * 4 + 1]; n++; } return n ? [cx / n, cz / n] : rec.pos; };
  const out = [];
  const pl = P(); if (!pl) return out;
  const rec0 = great(), t0 = 2.6 * 3600;

  // ---- timber and stone: a log drive coming down the river to the town (else a quarry)
  out.push({
    after: 1450, year: 1500, tod: 15.5, dur: 8, cap: ['Timber and stone', 'Logging camps upriver float their logs down to the town; quarries cut the hills for its walls and church'],
    cam: () => {
      const E = P().economy, raft = (E?.rafts ?? []).find(r => r.from <= 1500 && r.to > 1500), quarry = (E?.sites ?? []).find(s => s.kind === 'quarry' && s.from <= 1500 && (s.to ?? 1e9) > 1500);
      if (raft) { const i = Math.floor(raft.path.length * 0.8), p = raft.path[i], q = raft.path[Math.min(raft.path.length - 1, i + 3)]; return orbit(p, 190, toward(p, q) + 70, 24, 2); }
      return quarry ? orbit(quarry.pos, 320, toward(quarry.pos, C()), 26, 0) : null;
    },
  });

  // ---- the great fire: by night, then its firebreak on the second day, then the quarter rebuilt
  if (rec0) {
    const hourAt = (rec, t) => (((rec.hour ?? 1.2) + t / 3600) % 24 + 24) % 24;
    out.push({
      after: 1450, year: rec0.year + t0 / SPY, tod: hourAt(rec0, t0), dur: 11, cap: ['The great fire, 1690', 'From a bakery in the timber old town, a late-summer gale drives the fire house to house through the night'],
      // (across the wind, so the column leans across the picture; a little downwind of the start, where it runs)
      cam: () => { const rec = great(), c = fireCentre(rec), w = wind(); return orbit([c[0] + w[0] * 40, c[1] + w[1] * 40], 520, wb() + 100, 19, 40); },
      enter: () => city.fire?.play('great', { from: t0, rate: 420 }), exit: () => city.fire?.stop(),
    });
    const brk0 = rec0.breaks?.[0];
    if (brk0?.ids?.length) {
      const t1 = brk0.at + 2.5 * 3600;
      out.push({
        after: 1450, year: rec0.year + t1 / SPY, tod: hourAt(rec0, t1), dur: 9, cap: ['The firebreak', 'On the second day houses are pulled down and blown up across its path; the fire stops at the gap'],
        // (from beyond the band, downwind, looking back at the gap with the town burning behind it)
        cam: () => { const rec = great(), B = P().buildings; let bx = 0, bz = 0, k = 0; for (const id of rec.breaks[0].ids) { const b = B[id]; if (!b?.lot) continue; for (const p of b.lot) { bx += p[0]; bz += p[1]; k++; } } return k ? orbit([bx / k, bz / k], 300, wb(), 22, 10) : null; },
        enter: () => city.fire?.play('great', { from: t1, rate: 700 }), exit: () => city.fire?.stop(),
      });
    }
    out.push({
      after: 1450, year: 1735, tod: 16.5, dur: 8, cap: ['Rebuilt in brick', 'Brick and stone on wider, straight streets: the town’s first planned quarter, and its church rebuilt'],
      cam: () => { const ch = P().buildings.find(b => b.type === 'church' && b.rebuilt && b.lot), p = ch ? ch.lot.reduce((a, q) => [a[0] + q[0] / ch.lot.length, a[1] + q[1] / ch.lot.length], [0, 0]) : fireCentre(great()); return orbit(p, 260, wb() + 200, 24, 12); },
    });
  }

  // ---- the canal's locks working (looked down on, over the trees along it)
  out.push({ after: 1830, year: 1850, tod: 14.5, dur: 8, cap: ['The canal', 'From the river up to the works by a flight of locks: gates shut, paddles drawn, the chamber filling'],
    cam: () => { const c = city.transport?.canals?.(1850)?.[0]; if (!c?.locks?.length) return null; const l = c.locks[Math.floor(c.locks.length / 2)]; return orbit([l.x, l.z], 70, l.yaw * 180 / Math.PI + 60, 52, 1); } });

  // ---- the industrial city
  out.push({ after: 1895, year: 1905, tod: 15, dur: 8, cap: ['The industrial city', 'Mills and works by the river, the railway and the quays, their chimneys smoking; workers’ terraces close by'],
    cam: () => { const w = byDist((P().economy?.sites ?? []).filter(s => ['steammill', 'factory', 'foundry', 'gasworks'].includes(s.kind) && s.from <= 1905 && (s.to ?? 1e9) > 1905).map(s => s.pos), C())[0]; return w ? orbit(w, 420, toward(w, C()) + 180, 18, 18) : null; } });

  // ---- trams under their wires: on the line where it passes nearest the town's middle
  out.push({ after: 1895, year: 1925, tod: 14, dur: 8, cap: ['Trams', 'Electric trams under their wires along the main streets, from the depot to the edge of town'],
    cam: () => {
      const tram = city.transport?.lines?.(1925)?.find(q => q.kind === 'tram'); if (!(tram?.path?.length > 6)) return null;
      const c = C(); let i = 0, bd = Infinity; tram.path.forEach((p, k) => { const d = Math.hypot(p[0] - c[0], p[1] - c[1]); if (d < bd && k > 2 && k < tram.path.length - 3) { bd = d; i = k; } });
      const p = tram.path[i], q = tram.path[i + 3], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
      const x = p[0] - u[0] * 60 - u[1] * 7, z = p[1] - u[1] * 60 + u[0] * 7; return [[x, g(x, z) + 12, z], [p[0] + u[0] * 40, g(p[0], p[1]) + 3, p[1] + u[1] * 40]];
    } });

  // ---- after industry: the container terminal on the harbour's shore
  out.push({ after: 2020, year: 2015, tod: 16, dur: 8, cap: ['After industry', 'Containers at the terminal on the harbour’s shore; the old mills are lofts and a museum, the gasworks a park'],
    cam: () => { const t = (P().economy?.sites ?? []).find(s => s.kind === 'terminal' && s.from <= 2015); return t ? orbit(t.pos, 620, toward(t.pos, C()) + 150, 22, 5) : null; } });

  return out;
}
