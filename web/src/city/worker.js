// The city's worker: the whole history planned off the page's thread (plan.js), then everything heavy made here and sent
// back as transferable arrays: the buildings and structures by chunk (meshes.js), the streets by chunk (roads.js), the
// ground's edit layers (edits.js), the flood's obstacles, the overlays' grids, and on request the close-up detail of the
// buildings in a tile round the camera (Daedala's detail). The world's own accessors (world/access.js) give the same ground
// here as on the page.
import { Network, MeshBuilder, buildBuildings, detailBuildings, pointInPolygon, centroid } from 'daedala/city';
import { installDeterministicMath } from 'daedala/math/dmath';
// The worker plans the city with deterministic sin, cos, exp, log, pow, atan2 (Daedala's dmath, on this worker's Math only):
// engines' own differ in the last bits (Chromium's V8 and Node's do), and a street traced through the tensor field then
// ends elsewhere; so the page's city is the one the checks and the tools plan in Node (tools/register.mjs does the same).
installDeterministicMath();
import { createWorld } from '../world/access.js';
import { planCity, ERAS, valueGrid } from './plan.js';
import { buildMeshArrays } from './meshes.js';
import { buildRoadArrays } from './roads.js';
import { createEdits, obstaclesAt, makeGround } from './edits.js';
import { landCoverAt } from './cover.js';
import { humanFigure, bakeWalk } from 'daedala/solvers/crowd';
import { planTransport } from './transport/plan.js';
import { economyAPI } from './economy/api.js';   // (the economy's jobs and works for transport)
import { liteFire, fireRequest } from './fire/worker.js';
import { planHarbour } from './ships/harbour.js';
import { airLink } from './air/link.js';
import { daySchedule } from './air/flights.js';
let world = null, plan = null, edits = null, footprints = null, year = 2020, tileIndex = null;
const TILE = 128;
const post = (msg, transfer = []) => self.postMessage(msg, transfer);
const buffersOf = o => { const out = []; const walk = v => { if (!v) return; if (ArrayBuffer.isView(v)) out.push(v.buffer); else if (Array.isArray(v)) v.forEach(walk); else if (typeof v === 'object') Object.values(v).forEach(walk); }; walk(o); return [...new Set(out)]; };

// normals for indexed triangles (area weighted), so the page does not have to
function normalsOf(P, I) {
  const N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += nx; N[i + 1] += ny; N[i + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

async function build({ pack, settings, year: y }) {
  const t0 = performance.now();
  year = y;
  world = createWorld(); world.setPack(pack);
  plan = await planCity(pack, settings, (v, what) => post({ type: 'progress', v: v * 0.8, what }));
  try { plan.transport = await planTransport(plan, { world, econ: plan.economy ? economyAPI(plan.economy) : null, onProgress: (v, what) => post({ type: 'progress', v: 0.8 + v * 0.04, what }) }); } catch (e) { console.warn('transport', e); plan.transport = null; }
  try { airLink(plan); } catch (e) { console.warn('air link', e); }   // the airport's light-rail line among the transport lines
  const tPlan = performance.now() - t0;
  // the farmland each era (its woodlots stay wooded: the edits clear only what the land cover farms)
  const farmCovers = ERAS.map(e => landCoverAt(plan, [], e.year, { world }).grid);
  const farmed = (ei, x, z) => { const g = farmCovers[ei], i = Math.floor((x - g.origin[0]) / g.dx), k = Math.floor((z - g.origin[1]) / g.dx); if (i < 0 || k < 0 || i >= g.nx || k >= g.nz) return true; const v = g.data[k * g.nx + i]; return v !== 0; };
  // the harbour as ships use it (ships/harbour.js): routes, berths, what it dredges (the edits lower the bed there)
  post({ type: 'progress', v: 0.82, what: 'the harbour' });
  let harbour = null; try { harbour = planHarbour(pack, world, plan); } catch (e) { post({ type: 'error', what: 'harbour', message: String(e?.stack ?? e) }); }
  edits = createEdits(plan, { baseHeight: world.baseHeightAt, farmed, dredge: harbour?.dredge });
  const ground = makeGround(world, () => edits.at(year));
  const waterLevel = (x, z) => { const w = world.waterAt(x, z); return w.kind ? w.level : null; };
  post({ type: 'progress', v: 0.85, what: 'buildings' });
  const built = buildMeshArrays(plan, { ground, groundBase: world.baseHeightAt, waterLevel, riverDist: (x, z) => world.sample('riverDist', x, z) });
  footprints = built.stats.footprints; delete built.stats.footprints;
  post({ type: 'progress', v: 0.93, what: 'streets' });
  const wall = plan.walls?.ring;
  const roads = buildRoadArrays(plan, { ground, inOld: (x, z) => !!wall && pointInPolygon(x, z, wall) });
  for (const c of roads.chunks) if (c) c.normal = normalsOf(c.position, c.index);
  // the tiles the close-up detail is made in: buildings by their lot's centre
  tileIndex = new Map();
  plan.buildings.forEach((b, k) => { if (!b.lot) return; const c = centroid(b.lot), key = `${Math.floor(c[0] / TILE)},${Math.floor(c[1] / TILE)}`; if (!tileIndex.has(key)) tileIndex.set(key, []); tileIndex.get(key).push(k); });
  // what the page keeps of the plan (no closures, the network as JSON)
  const lite = {
    site: plan.site,
    eras: ERAS, harbour: plan.harbour, station: plan.station, walls: plan.walls, squares: plan.squares, parks: plan.parks, bridgeSites: plan.bridgeSites,
    rails: plan.rails, highways: plan.highways, quays: plan.quays, piers: plan.piers, trees: plan.trees, lamps: plan.lamps, oldRoads: plan.oldRoads,
    village: plan.village && { houses: plan.village.houses, well: plan.village.well, market: plan.village.market, fields: plan.village.fields },
    net: plan.net.toJSON(), times: plan.times, droppedOnStreets: plan.droppedOnStreets, transport: plan.transport,
    buildings: plan.buildings.map(b => ({ type: b.type, lot: b.lot, front: b.front, born: b.born, died: b.died ?? 1e9, storeys: b.storeys, id: b.id, towerId: b.towerId, use: b.use, style: b.style, village: b.village, site: b.site, converted: b.converted, commerce: b.commerce, rebuilt: b.rebuilt, station: b.station, bakery: b.bakery })),
    economy: plan.economy,   // (sites, flows, events, jobs, marks for the page's layer)
    fire: liteFire(plan),
    air: plan.air,   // (fields, runways, taxiways, aprons, stands, lanes, noise by decade, zoning, reuse)
    suit: { total: plan.suit.total },
    marketFootprint: (() => { const mk = plan.buildings.find(b => b.type === 'market'); return mk ? footprints.find(f => f.id === mk.id)?.poly ?? null : null; })(),
    value: Object.fromEntries([...ERAS.map(e => e.year), 2020].map(yy => [yy, valueGrid(plan, null, plan.site.centre, yy)])),
  };
  const e = copyEdits(edits.at(year)), obstacles = obstaclesAt(plan, footprints, Math.round(year), ground);
  const cover = landCoverAt(plan, footprints, Math.round(year), { world });
  if (harbour) delete harbour.grid;
  const msg = { type: 'built', lite, built, roads, edits: e, obstacles, cover, harbour, editsKey: edits.versionAt(year), editYears: edits.years, ms: Math.round(performance.now() - t0), planMs: Math.round(tPlan), tiles: [...tileIndex.keys()] };
  post(msg, buffersOf({ built: msg.built, roads: msg.roads, edits: msg.edits, value: lite.value, suit: lite.suit, obstacles, cover }));
}
const copyEdits = e => ({ grid: { ...e.grid, data: e.grid.data.slice() }, weight: { ...e.weight, data: e.weight.data.slice() } });

// the close-up detail of a tile's buildings: every wall with its openings, roofs with their ridges, gutters and dormers
function tile({ key, year: y }) {
  const list = tileIndex?.get(key) ?? [];
  if (!list.length) { post({ type: 'tile', key, empty: true }); return; }
  const ground = makeGround(world, () => edits.at(y ?? year));
  const mb = new MeshBuilder({ normals: true, extra: true, centredU: true, face: true, record: true });
  const ids = [];
  for (const k of list) {
    const b = plan.buildings[k];
    buildBuildings([{ ...b, id: b.id, towerId: b.towerId, floor: b.floor ?? undefined }], { ground, mb });
    ids.push(b.id); if (b.towerId !== undefined) ids.push(b.towerId);
  }
  detailBuildings(mb, { signs: 24 });
  const a = mb.arrays(), mbid = new Float32Array(a.mat.length); for (let i = 0; i < mbid.length; i++) mbid[i] = a.id[i] * 32 + a.mat[i];
  const g = { position: a.position, normal: a.normal, uv: a.uv, mbid, win: a.extra, face: a.face, index: a.index };
  post({ type: 'tile', key, geo: g, ids: Int32Array.from(ids), tris: a.index.length / 3 }, buffersOf(g));
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'build') await build(m);
    else if (m.type === 'edits') { year = m.year; const e = copyEdits(edits.at(m.year)), g = obstaclesAt(plan, footprints, Math.round(m.year), makeGround(world, () => edits.at(m.year))); post({ type: 'edits', edits: e, obstacles: g, editsKey: edits.versionAt(m.year), year: m.year }, buffersOf({ e, g })); }
    else if (m.type === 'obstacles') { const ground = makeGround(world, () => edits.at(m.year)); const g = obstaclesAt(plan, footprints, m.year, ground); post({ type: 'obstacles', grid: g, key: m.key }, [g.data.buffer]); }
    else if (m.type === 'tile') tile(m);
    else if (m.type === 'crowd') {
      // the people's bodies and their walk, each kind of clothing at two resolutions (near and middle distance)
      const walks = {}, bufs = [];
      for (const clothing of ['trousers', 'coat', 'longdress', 'skirt']) {
        const fig = humanFigure({ clothing, hat: clothing === 'coat' || clothing === 'longdress' });
        walks[clothing] = [0.022, 0.055].map(cell => { const w = bakeWalk(fig, { cell, frames: 24, speed: 1.3 }); bufs.push(w.positions.buffer, w.normals.buffer, w.indices.buffer); return { count: w.count, frames: w.frames, positions: w.positions, normals: w.normals, indices: w.indices, tag: Float32Array.from(w.tag), cycle: w.cycle }; });
      }
      post({ type: 'crowd', walks }, bufs);
    }
    else if (m.type === 'fire') fireRequest(m, { plan, footprints, post });   // the start-a-fire tool, random fires
    else if (m.type === 'air-day') { const d = daySchedule(plan.air, m.year, { ground: makeGround(world, () => edits.at(m.year)) }); post({ type: 'air-day', key: m.key, year: m.year, day: d }, [...new Set(d.movements.map(q => q.track.data.buffer))]); }   // a day's flights
    else if (m.type === 'cover') { const c = landCoverAt(plan, footprints, Math.round(m.year), { world }); post({ type: 'cover', cover: c }, [c.grid.data.buffer]); }
  } catch (e) { post({ type: 'error', what: m.type, message: String(e?.stack ?? e) }); }
};
