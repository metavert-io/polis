// Meshes from the plan: buildings (Daedala's typologies) and structures (walls and towers, bridges, railways and their
// tunnels, the ring road's bridges and portals, quays and piers, cranes) into a few merged geometries, chunked by area so
// the camera culls them. Each vertex keeps only position, uv and one number (id * 32 + material); every building and
// structure's [born, died, style, storey height] sits in a table the shader reads by id.
// (Runs in the city's worker: plain arrays out, no three.js.)
import { MeshBuilder, buildBuildings, addBridge, addTrack, addQuay, bridgeType, MAT, styleOf, WALL, ROOFS, WINDOWS, polylineLength, resample, inset, distToPolyline } from 'daedala/city';
import { USE, CH, BOX } from './consts.js';

// what bridge a highway's or a railway's elevated run is: by what it crosses. Over wide water a suspension bridge (highways)
// or girders (railways); over a river an arch; over a dry valley a viaduct: beams on piers, or (railways before 1920) a
// masonry arcade.
function runBridge(deck, year, rail, waterLevel) {
  let water = 0, best = 0;
  for (let i = 0; i < deck.length; i++) { if (waterLevel(deck[i][0], deck[i][2]) !== null) { water += i ? Math.hypot(deck[i][0] - deck[i - 1][0], deck[i][2] - deck[i - 1][2]) : 0; best = Math.max(best, water); } else water = 0; }
  if (rail) return best > 200 ? 'beam' : best > 30 ? 'arch' : year < 1920 ? 'masonry' : 'beam';
  return best > 350 ? 'suspension' : best > 60 && best < 160 && year < 1950 ? 'arch' : 'beam';
}

// Build everything into chunked arrays. ground(x, z) is the drawn ground. Returns { chunks: [{ position, uv, mbid, face,
// index } | null], life (Float32Array, vec4 per id), stats }. Walls carry u centred on each face and the face's length, so the
// renderer lays windows out per face (Daedala's detail.windowColumns).
export function buildMeshArrays(plan, { ground, groundBase, waterLevel, riverDist, onProgress = () => {} }) {
  const C = plan.site.centre, box = BOX, cs = (2 * box) / CH;
  const life = [], addLife = (born, died, style, fl) => { life.push(born, died, style, fl); return life.length / 4 - 1; };
  const chunks = Array.from({ length: CH * CH }, () => new MeshBuilder({ normals: false, extra: false, centredU: true, face: true }));
  const chunkOf = (x, z) => { const i = Math.max(0, Math.min(CH - 1, Math.floor((x - C[0] + box) / cs))), k = Math.max(0, Math.min(CH - 1, Math.floor((z - C[1] + box) / cs))); return chunks[k * CH + i]; };
  const useCode = u => USE[u] ?? 0;
  const t0 = performance.now(), stats = { buildings: 0, skipped: 0, footprints: [] };

  // ---------------------------------------------------------------- buildings
  plan.buildings.forEach((b, k) => {
    const id = addLife(b.born, b.died ?? 1e9, (b.style ?? 0) + 4096 * useCode(b.use), b.floor ?? 3);
    // a tower's shaft has its own look (glass or concrete) above its podium
    const towerId = b.type === 'tower' ? addLife(b.born, b.died ?? 1e9, (b.towerStyle ?? b.style ?? 0) + 4096 * useCode(b.use), b.floor ?? 3.7) : undefined;
    b.id = id; b.towerId = towerId;
    if ((b.died ?? 1e9) <= b.born) return;   // never stood (its land was an airfield's first, or kept out of the noise)
    const c = b.lot[0], mb = chunkOf(c[0], c[1]);
    const res = buildBuildings([{ ...b, id, towerId, floor: b.floor ?? undefined }], { ground, mb });
    if (!res.footprints.length) stats.skipped++; else stats.buildings++;
    for (const f of res.footprints) stats.footprints.push({ ...f, born: b.born, died: b.died ?? 1e9 });
    // the tower's own style (glass or concrete) differs from its podium's: it took the life of the building; give the tower
    // part its own entry when asked
    if (k % 2000 === 0) onProgress(k / plan.buildings.length);
  });
  // towers: their shafts use towerStyle (the typology switches style through mb.set with x[2]; with no extra we re-tag by id)
  stats.buildMs = Math.round(performance.now() - t0);

  // ---------------------------------------------------------------- the walls: curtain wall, towers, gatehouses
  const W = plan.walls;
  if (W) {
    const stone = styleOf(WALL.stone, ROOFS.slate, WINDOWS.none) + 4096 * USE.civic;
    // a stretch is kept where the wall runs nearest the river (the city remembers its wall)
    let keepFrom = 0, best = Infinity;
    for (let k = 0; k < W.ring.length; k++) { const p = W.ring[k], d = riverDist(p[0], p[1]); if (d < best) { best = d; keepFrom = k; } }
    const n = W.ring.length;
    for (let k = 0; k < n; k++) {
      const a = W.ring[k], b2 = W.ring[(k + 1) % n], kept = ((k - keepFrom + n) % n) < 3;
      const id = addLife(W.built + (k % 5), kept ? 1e9 : W.demolished + (k % 7), stone, 4);
      const mb = chunkOf(a[0], a[1]); mb.set(MAT.plinth, id);
      const L = Math.hypot(b2[0] - a[0], b2[1] - a[1]), steps = Math.max(1, Math.ceil(L / 8));
      for (let q = 0; q < steps; q++) {
        const p0 = [a[0] + (b2[0] - a[0]) * q / steps, a[1] + (b2[1] - a[1]) * q / steps], p1 = [a[0] + (b2[0] - a[0]) * (q + 1) / steps, a[1] + (b2[1] - a[1]) * (q + 1) / steps];
        const g = Math.min(ground(...p0), ground(...p1)), top = Math.max(ground(...p0), ground(...p1)) + 8.5;
        mb.boxAlong(p0, p1, 2.6, g - 1.5, top, 'tlre');
        // merlons
        const ml = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), tx = (p1[0] - p0[0]) / ml, tz = (p1[1] - p0[1]) / ml, nx = -tz * 1.1, nz = tx * 1.1;
        for (let s = 0.6; s < ml - 0.6; s += 2.2) mb.box(p0[0] + tx * s + nx, p0[1] + tz * s + nz, 1.1, 0.5, top, top + 1.1, Math.atan2(tz, tx));
      }
      // a tower at every corner of the trace
      const tg = ground(a[0], a[1]);
      mb.cylinder(a[0], a[1], 4.6, 4.3, tg - 1.5, tg + 13, 12, true);
      mb.set(MAT.roof, id); for (let q = 0; q < 12; q++) { const a0 = q / 12 * Math.PI * 2, a1 = (q + 1) / 12 * Math.PI * 2; mb.tri([a[0] + Math.cos(a0) * 5, tg + 13, a[1] + Math.sin(a0) * 5], [a[0] + Math.cos(a1) * 5, tg + 13, a[1] + Math.sin(a1) * 5], [a[0], tg + 19, a[1]], [[0, 0], [1, 0], [0.5, 6]], [Math.cos((a0 + a1) / 2), 0.6, Math.sin((a0 + a1) / 2)]); }
    }
    for (const gpt of W.gates) {
      const id = addLife(W.built + 10, 1e9, stone, 4), mb = chunkOf(gpt[0], gpt[1]), g = ground(gpt[0], gpt[1]);
      mb.set(MAT.plinth, id);
      // the gatehouse: two towers either side of the road, a room over the arch
      const d = [gpt[0] - C[0], gpt[1] - C[1]], dl = Math.hypot(...d) || 1, t = [-d[1] / dl, d[0] / dl];
      for (const s of [1, -1]) mb.box(gpt[0] + t[0] * 7 * s, gpt[1] + t[1] * 7 * s, 6, 6, g - 1.5, g + 15, Math.atan2(t[1], t[0]));
      mb.box(gpt[0], gpt[1], 8, 6, g + 6.5, g + 13, Math.atan2(t[1], t[0]));
    }
  }

  // ---------------------------------------------------------------- bridges on the streets
  for (const bs of plan.bridgeSites) {
    const pts = resample([bs.a, bs.b], 6), wl = Math.max(0, ...pts.map(p => waterLevel(p[0], p[1])).filter(v => v !== null));
    const ga = ground(...bs.a), gb = ground(...bs.b), deckTop = Math.max(ga, gb, wl + (bs.year < 1800 ? 5 : 8));
    // the deck climbs from each bank to its height over the water within 30 m
    const L = polylineLength(pts), deck = pts.map((p, i) => { const s = i / (pts.length - 1) * L; return [p[0], deckTop - Math.max(0, (30 - s) / 30) * (deckTop - ga) - Math.max(0, (30 - (L - s)) / 30) * (deckTop - gb), p[1]]; });
    const type = bridgeType(L, bs.year), id = addLife(bs.year, 1e9, styleOf(type === 'masonry' ? WALL.stone : WALL.metal, 0, WINDOWS.none) + 4096 * USE.civic, 4);
    const mb = chunkOf(bs.a[0], bs.a[1]); mb.set(MAT.paving, id);
    addBridge(mb, deck, bs.width, { type, ground: (x, z) => groundBase(x, z), year: bs.year });
  }

  // ---------------------------------------------------------------- railways: beds, tunnels' portals, their bridges
  for (const r of plan.rails) {
    const pts3 = r.pts.map((p, i) => [p[0], r.road[i] + 0.9, p[1]]), id = addLife(r.year, 1e9, styleOf(WALL.stone, 0, WINDOWS.none) + 4096 * USE.industry, 4);
    const mb = chunkOf(r.pts[0][0], r.pts[0][1]); mb.set(MAT.gravel, id);
    addTrack(mb, pts3, r.kind.map(k => (k === 2 ? 2 : 0)), { tracks: r.name === 'main line' ? 2 : 1, ground: groundBase });
    // bridge runs: a deck and piers under the track
    runs(r.kind, 1).forEach(([i0, i1]) => { const deck = pts3.slice(Math.max(0, i0 - 1), i1 + 2).map(p => [p[0], p[1] - 0.9, p[2]]); if (deck.length > 2) addBridge(mb, deck, r.name === 'main line' ? 10 : 6, { type: runBridge(deck, r.year, true, waterLevel), ground: groundBase, year: r.year }); });
  }
  // ---------------------------------------------------------------- highways: bridges and tunnel portals (the road itself is drawn with the streets)
  for (const h of plan.highways) {
    const id = addLife(h.year, 1e9, styleOf(WALL.concrete, 0, WINDOWS.none) + 4096 * USE.civic, 4);
    const pts3 = h.pts.map((p, i) => [p[0], h.road[i], p[1]]), mb = chunkOf(h.pts[0][0], h.pts[0][1]); mb.set(MAT.paving, id);
    runs(h.kind, 1).forEach(([i0, i1]) => { const deck = pts3.slice(Math.max(0, i0 - 1), i1 + 2); if (deck.length > 2) addBridge(mb, deck, 25, { type: runBridge(deck, h.year, false, waterLevel), ground: groundBase, year: h.year }); });
    // portals where it goes underground
    addTrack(new MeshBuilder(), pts3, h.kind);   // (rails not wanted; portals drawn below)
    for (let i = 1; i < h.kind.length; i++) if ((h.kind[i] === 2) !== (h.kind[i - 1] === 2)) {
      const p = h.kind[i] === 2 ? pts3[i - 1] : pts3[i], q = h.kind[i] === 2 ? pts3[i] : pts3[i - 1], t = [q[0] - p[0], q[2] - p[2]], tl = Math.hypot(...t) || 1;
      mb.set(MAT.plinth, id); mb.box(p[0] + t[0] / tl * 2, p[2] + t[1] / tl * 2, 3, 30, p[1] - 2, p[1] + 9, Math.atan2(t[1], t[0]));
    }
  }
  // ---------------------------------------------------------------- the port: quays, piers, cranes
  for (const q of plan.quays) {
    const id = addLife(q.year, 1e9, styleOf(WALL.stone, 0, WINDOWS.none) + 4096 * USE.industry, 4), mb = chunkOf(q.line[0][0], q.line[0][1]);
    // the quay faces the water: which side is wet
    const mid = q.line[Math.floor(q.line.length / 2)], nxt = q.line[Math.floor(q.line.length / 2) + 1] ?? q.line[0], t = [nxt[0] - mid[0], nxt[1] - mid[1]], tl = Math.hypot(...t) || 1;
    // (addQuay lays its deck toward (t.z, -t.x) * side: the land's side, so ships lie at the wall's face, not on the deck;
    // and it draws with the builder's current id: the quay's own, so it stands from its year)
    const right = [mid[0] + t[1] / tl * 15, mid[1] - t[0] / tl * 15], side = waterLevel(right[0], right[1]) === null ? 1 : -1;
    mb.set(MAT.paving, id);
    addQuay(mb, q.line, q.top, { width: 14, side, ground: groundBase });
  }
  for (const p of plan.piers) {
    const id = addLife(p.year, 1e9, styleOf(WALL.stone, 0, WINDOWS.none) + 4096 * USE.industry, 4), mb = chunkOf(p.from[0], p.from[1]);
    mb.set(MAT.paving, id); mb.boxAlong(p.from, p.to, p.width, -8, 2.6, 't');
    // (the cranes along the pier are the ships' (ships/cranes): they slew and lift when a ship lies there)
  }

  // ---------------------------------------------------------------- into arrays
  const out = chunks.map(mb => {
    if (!mb.triangleCount) return null;
    const a = mb.arrays(), mbid = new Float32Array(a.mat.length); for (let i = 0; i < mbid.length; i++) mbid[i] = a.id[i] * 32 + a.mat[i];
    return { position: a.position, uv: a.uv, mbid, face: a.face, index: a.index };
  });
  let verts = 0, tris = 0; for (const c of out) if (c) { verts += c.position.length / 3; tris += c.index.length / 3; }
  stats.verts = verts; stats.tris = tris; stats.ms = Math.round(performance.now() - t0);
  return { chunks: out, life: new Float32Array(life), stats };
}

// [start, end] index runs of a value in a list
function runs(kinds, v) { const out = []; let s = -1; for (let i = 0; i <= kinds.length; i++) { const on = i < kinds.length && kinds[i] === v; if (on && s < 0) s = i; if (!on && s >= 0) { out.push([s, i - 1]); s = -1; } } return out; }
