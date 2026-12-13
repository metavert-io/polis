// The close-up detail round the camera: tiles of 128 m made in the city's worker when the camera comes near (within about
// 200 m and low enough to see a street), drawn with the detail material, dropped again when it leaves (with some slack, so
// walking along a street does not make and drop the same tile over and over). While a tile is shown its buildings' flags
// are set, and the far chunks leave those buildings out of the colour pass (they still cast the shadows).
import * as THREE from 'three/webgpu';

const TILE = 128, SHOW = 150, DROP = 300, KEEP = 40, IN_FLIGHT = 2, HIGH = 120;

export function createNear({ worker, look, lifeBuf, flagArr, flagAttr, ground, keys, fire = null }) {   // fire
  const group = new THREE.Group(); group.name = 'city-detail';
  const material = look.detailMaterial({ lifeBuf, fire });
  const tiles = new Map(), have = new Set(keys);   // key -> { state: 'wait' | 'ready' | 'empty', mesh, ids, used }
  let inFlight = 0, frame = 0, stats = { tiles: 0, shown: 0, tris: 0, ms: 0 };
  const dist = (key, x, z) => { const [i, k] = key.split(',').map(Number), x0 = i * TILE, z0 = k * TILE, dx = Math.max(x0 - x, 0, x - x0 - TILE), dz = Math.max(z0 - z, 0, z - z0 - TILE); return Math.hypot(dx, dz); };
  function onTile(m) {
    const t = tiles.get(m.key); if (!t) return;
    inFlight = Math.max(0, inFlight - 1);
    if (m.empty) { t.state = 'empty'; return; }
    const g = new THREE.BufferGeometry(), a = m.geo;
    g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2));
    g.setAttribute('mb', new THREE.BufferAttribute(a.mbid, 1));
    g.setAttribute('win', new THREE.BufferAttribute(a.win, 4));
    g.setIndex(new THREE.BufferAttribute(a.index, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    const mesh = new THREE.Mesh(g, material); mesh.name = 'city-detail-tile'; mesh.receiveShadow = true; mesh.castShadow = false; mesh.visible = false;
    group.add(mesh);
    Object.assign(t, { state: 'ready', mesh, ids: m.ids, tris: m.tris, ms: m.ms });
  }
  function setFlags(t, on) { for (const id of t.ids) flagArr[id] = on ? 1 : 0; flagAttr.needsUpdate = true; }
  function drop(key) { const t = tiles.get(key); if (!t) return; if (t.mesh) { if (t.mesh.visible) setFlags(t, false); group.remove(t.mesh); t.mesh.geometry.dispose(); } tiles.delete(key); }
  return {
    group, onTile,
    get stats() { return stats; },
    update(camera, { enabled = true } = {}) {
      frame++;
      const x = camera.position.x, z = camera.position.z, above = camera.position.y - ground(x, z), on = enabled && above < HIGH;
      // what should be shown, and what made
      const i0 = Math.floor((x - SHOW) / TILE), i1 = Math.floor((x + SHOW) / TILE), k0 = Math.floor((z - SHOW) / TILE), k1 = Math.floor((z + SHOW) / TILE);
      const want = [];
      if (on) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const key = `${i},${k}`; if (!have.has(key)) continue; const d = dist(key, x, z); if (d < SHOW) want.push([d, key]); }
      want.sort((a, b) => a[0] - b[0]);
      for (const [, key] of want) {
        let t = tiles.get(key);
        if (!t) { if (inFlight >= IN_FLIGHT) continue; t = { state: 'wait', used: frame }; tiles.set(key, t); inFlight++; worker.postMessage({ type: 'tile', key }); }
        t.used = frame;
      }
      let shown = 0, tris = 0;
      for (const [key, t] of tiles) {
        if (t.state !== 'ready') continue;
        const d = dist(key, x, z), vis = on && (t.mesh.visible ? d < SHOW + 30 : d < SHOW);
        if (vis !== t.mesh.visible) { t.mesh.visible = vis; setFlags(t, vis); }
        if (vis) { shown++; tris += t.tris; }
        if (d > DROP || !on) t.used = Math.min(t.used, frame - 600);
      }
      // keep at most KEEP tiles: the least lately wanted go
      if (tiles.size > KEEP) { const old = [...tiles].filter(([, t]) => t.state !== 'wait').sort((a, b) => a[1].used - b[1].used); for (let j = 0; j < tiles.size - KEEP && j < old.length; j++) drop(old[j][0]); }
      stats = { tiles: tiles.size, shown, tris, inFlight };
    },
    clear() { for (const key of [...tiles.keys()]) drop(key); inFlight = 0; },
    dispose() { this.clear(); material.dispose(); },
  };
}
