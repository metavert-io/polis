// Buildings falling in, near the camera: the baked collapses (scenes/fire.bake.ts: Daedala's fracture and rigid, baked
// into rigid VATs) placed where a building comes down, scaled to it and turned to its own angle, in one draw each kind:
// a timber house folding in (as its frame burns through), a roof caving into a masonry shell. One that falls while a fire
// plays starts from its first frame then; one already down shows its last frame (the heap). Charred timber, its broken
// faces glowing at first and cooling over a minute. Only the nearest few dozen, within a few hundred metres.
import * as THREE from 'three/webgpu';
import { attribute, uniform, float, vec3, mix, smoothstep, exp, hash, mx_noise_float, positionWorld, clamp, max } from 'three/tsl';
import { loadVat, createVatInstances } from 'daedala/nodes/vat';

export function createDebris({ capacity = 32, reach = 300 } = {}) {
  const group = new THREE.Group(); group.name = 'fire-debris';
  const now = uniform(0), kinds = {};
  let ready = false;
  const make = vat => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
    const B = attribute('iVatB', 'vec4'), age = now.add(B.y), piece = attribute('vatPiece', 'float');
    const n = mx_noise_float(positionWorld.mul(1.3)).mul(0.5).add(0.5), tint = hash(piece.mul(7.3)).mul(0.5).add(0.75);
    m.colorNode = mix(vec3(0.03, 0.025, 0.022), vec3(0.09, 0.07, 0.05), n).mul(tint);
    // embers in the charred wood, cooling over a minute after it falls
    m.emissiveNode = vec3(1.0, 0.32, 0.06).mul(smoothstep(0.55, 0.9, n)).mul(exp(clamp(age, 0, 1e4).div(-60))).mul(2.5);
    const inst = createVatInstances(vat, m, { capacity, time: now, loop: 'clamp', name: 'fire-debris-vat' });
    inst.mesh.castShadow = true; group.add(inst.mesh);
    return inst;
  };
  Promise.all([loadVat('./data/fire/collapse_timber.json'), loadVat('./data/fire/collapse_roof.json')]).then(([t, r]) => { kinds.timber = make(t); kinds.roof = make(r); ready = true; }).catch(() => { /* not baked (npm run bake): no debris */ });
  const fell = new Map();   // building -> the real time it started falling (during a fire played)
  let lastPick = 0, key = '';
  return {
    group,
    // list: the record's buildings (index.js prepare); t: story time; prevT: story time last frame (playing)
    update(list, t, prevT, camera, playing) {
      const real = performance.now() / 1000; now.value = real;
      if (!ready || !list) { if (ready) for (const k of Object.values(kinds)) k.count = 0; return; }
      // a building coming down this frame: it starts falling now
      if (playing) for (const e of list) { const at = e.kind === 0 ? e.collapse : e.roof; if (at > prevT && at <= t) fell.set(e.k, real); }
      if (real - lastPick < 0.25) return; lastPick = real;
      const C = camera.position, near = [];
      for (const e of list) {
        const at = e.kind === 0 ? e.collapse : e.roof;
        if (!(at < 1e8) || t < at || t > e.rebuilt || e.demolished <= at) continue;
        const d = Math.hypot(e.x - C.x, e.z - C.z); if (d < reach) near.push([d, e]);
      }
      near.sort((a, b) => a[0] - b[0]);
      const pick = near.slice(0, capacity), counts = { timber: 0, roof: 0 };
      const k2 = pick.map(([, e]) => e.k + ':' + (fell.get(e.k) ?? 0).toFixed(1)).join(',');
      if (k2 === key) return; key = k2;
      for (const [, e] of pick) {
        const kind = e.kind === 0 ? 'timber' : 'roof', inst = kinds[kind], k = counts[kind]++;
        const started = fell.get(e.k), offset = started !== undefined ? -started : 1e4;
        // (the baked house is 10 x 7 m and 9 m to the eaves: scaled to the building's footprint)
        inst.set(k, e.x, e.base + 0.2, e.z, Math.max(0.5, Math.min(1.8, e.D / 9.4)), e.seed * Math.PI * 2, offset, 1);
      }
      for (const [kind, inst] of Object.entries(kinds)) { inst.count = counts[kind]; inst.commit(); }
    },
    clear() { fell.clear(); key = ''; for (const k of Object.values(kinds)) { k.count = 0; } },
  };
}
