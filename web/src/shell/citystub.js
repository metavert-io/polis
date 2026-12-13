// The stub city: the city's interface with the least that lets the shell run
// without the city module (web/src/city/index.js). It picks a site (flat dry land near the main river's mouth),
// puts grey blocks round it that appear era by era, and hands the flood its blocks as obstacles.
export async function createCity(host) {
  const { THREE, world } = host;
  const group = new THREE.Group(); group.name = 'city-stub';
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0xb9b2a6, roughness: 0.85 });
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
  let mesh = null, blocks = [], site = null, obst = null, year = 0, suit = null;
  const eras = [
    { year: 900, name: 'Village', caption: 'A village by the river crossing' },
    { year: 1250, name: 'Walled town', caption: 'A walled town on the hill' },
    { year: 1780, name: 'Planned grid', caption: 'A planned grid beyond the walls' },
    { year: 1880, name: 'Rail and port', caption: 'The railway and the port' },
    { year: 2020, name: 'Modern city', caption: 'The modern city' },
  ];
  const section = host.ui.section('City (stub)');
  section.innerHTML = '<div style="opacity:.7">The city module has not arrived yet: this is a stand-in.</div>';
  return {
    group, eras, overlays: ['suitability'], editsVersion: 0,
    async build(pack, { onProgress } = {}) {
      const { nx, nz, dx, origin } = pack.grid, F = pack.fields;
      // suitability: flat, dry, low, near fresh water and the sea
      suit = new Float32Array(nx * nz); let best = -1, bi = 0;
      for (let i = 0; i < nx * nz; i++) {
        if (F.water[i]) continue;
        const s = Math.exp(-F.slope[i] / 0.05) * Math.exp(-Math.max(0, pack.height[i]) / 120) * Math.exp(-F.riverDist[i] / 800) * Math.exp(-Math.abs(F.coastDist[i]) / 2500) * (F.flood100[i] > 0 ? 0.3 : 1);
        suit[i] = s; if (s > best) { best = s; bi = i; }
      }
      site = [origin[0] + ((bi % nx) + 0.5) * dx, origin[1] + (Math.floor(bi / nx) + 0.5) * dx];
      // blocks in rings round the site, each with the year it is built
      blocks = []; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let k = 0; k < 2200; k++) {
        const r = 40 + Math.sqrt(k) * 38, a = rnd() * Math.PI * 2, x = site[0] + Math.cos(a) * r, z = site[1] + Math.sin(a) * r;
        const w = world.waterAt(x, z); if (w.kind) continue;
        const [i, kk] = world.toGrid(x, z); if (F.slope[kk * nx + i] > 0.25) continue;
        const t = Math.min(1, r / 2200), yr = 900 + t * 1120, h = 6 + (1 - t) * (yr > 1950 ? 60 : 14) * rnd();
        blocks.push({ x, z, y: world.heightAt(x, z), w: 8 + rnd() * 14, d: 8 + rnd() * 14, h, rot: rnd() * Math.PI, year: yr });
      }
      if (mesh) { group.remove(mesh); mesh.dispose?.(); }
      mesh = new THREE.InstancedMesh(box, mat, blocks.length); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
      // obstacles on a 6 m grid round the site
      const S = 6, N = 1024; obst = { nx: N, nz: N, dx: S, origin: [site[0] - N * S / 2, site[1] - N * S / 2], data: new Float32Array(N * N) };
      for (const b of blocks) { const i = Math.floor((b.x - obst.origin[0]) / S), k = Math.floor((b.z - obst.origin[1]) / S), r = Math.ceil(Math.max(b.w, b.d) / 2 / S); for (let q = -r; q <= r; q++) for (let p = -r; p <= r; p++) { const c = (k + q) * N + i + p; if (c >= 0 && c < N * N) obst.data[c] = Math.max(obst.data[c], b.h); } }
      onProgress?.(1);
      this.setYear(year || eras[eras.length - 1].year);
    },
    setYear(y) {
      year = y; if (!mesh) return;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0); let n = 0;
      for (const b of blocks) { if (b.year > y) continue; q.setFromAxisAngle(up, b.rot); m.compose(new THREE.Vector3(b.x, b.y - 1, b.z), q, new THREE.Vector3(b.w, b.h + 1, b.d)); mesh.setMatrixAt(n++, m); }
      mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
    },
    update() {},
    obstacles() { if (!obst) return null; const o = { ...obst, data: new Float32Array(obst.data.length) }; for (const b of blocks) { if (b.year > year) continue; const i = Math.floor((b.x - o.origin[0]) / o.dx), k = Math.floor((b.z - o.origin[1]) / o.dx), r = Math.ceil(Math.max(b.w, b.d) / 2 / o.dx); for (let q = -r; q <= r; q++) for (let p = -r; p <= r; p++) { const c = (k + q) * o.nx + i + p; if (c >= 0 && c < o.data.length) o.data[c] = Math.max(o.data[c], b.h); } } return o; },
    groundEdits() { return null; },
    overlay(name) { if (name !== 'suitability' || !suit) return null; const g = world.pack.grid; let mx = 0; for (const v of suit) mx = Math.max(mx, v); return { ...g, data: suit.map(v => v / (mx || 1)) }; },
    focus() { return site ? { centre: site, radius: 2500, oldTown: site } : null; },
    dispose() { group.clear(); },
  };
}
