// What fire does to a building, in its own materials (the far chunks and the close-up detail both call this): a storage
// buffer of three vec4 per building id, written when a fire's record becomes the one shown:
//   [ignite, roof open, collapse, out]  [pulled down, ground y, rebuilt, kind (0 timber, 1 masonry, 2 modern)]
//   [fully involved, fading, Q_max MW, seed]
// in seconds of the record's story time; U.t is the story time now (-1e9: no fire shown). So nothing is sent per frame:
//   - burning: its windows glow with the fire inside (Planck's colours, flickering), brighter as it grows, the panes
//     breaking dark; the walls take soot from the windows up, a timber house's face charring black and glowing in cracks;
//   - its roof opens (burned through: the roof's parts drop out);
//   - it falls in: a timber house's walls come down to a ragged stump in half a minute, a masonry one keeps a gutted
//     shell with broken tops; a house pulled down is rubble at once;
//   - the ruins smoulder (embers glowing in the rubble for hours, cooling) until it is cleared and rebuilt.
import * as THREE from 'three/webgpu';
import { storage, uniform, float, int, vec3, vec4, step, smoothstep, clamp, mix, max, min, select, mx_noise_float, positionWorld, time, sin, exp, abs, fract, floor } from 'three/tsl';
import { blackbodyChroma } from 'daedala/nodes/fire';

export const ROOF_MATS = [7, 9, 11, 12, 13];   // roof, roof stuff, ridge, gutter, pots (consts.js MATID)

export function createFireLook(count) {
  const n = Math.max(1, count), data = new Float32Array(n * 12);
  for (let i = 0; i < n; i++) { data.set([1e9, 1e9, 1e9, 1e9], i * 12); data.set([1e9, 0, 1e9, 0], i * 12 + 4); data.set([1e9, 1e9, 0, 0], i * 12 + 8); }
  const attr = new THREE.StorageBufferAttribute(data, 4), buf = storage(attr, 'vec4', n * 3).toReadOnly();
  const U = { t: uniform(-1e9), wind: uniform(new THREE.Vector2(1, 0)), on: uniform(0) };
  let dirty = [Infinity, -Infinity];
  const rec = id => [buf.element(int(id).mul(3)), buf.element(int(id).mul(3).add(1)), buf.element(int(id).mul(3).add(2))];
  const isRoofMat = mat => ROOF_MATS.reduce((a, m) => a.or(mat.equal(m)), mat.equal(-1));

  // the position of a building's vertex as fire leaves it (p: positionLocal, world coordinates in the city's chunks)
  function position(id, mat, p) {
    const [A, B] = rec(id), t = U.t;
    const shown = step(A.x, t).mul(step(t, B.z)).max(step(B.x, t).mul(step(t, B.z)));
    const roofGone = step(A.y, t).max(step(A.z, t)).max(step(B.x, t)).mul(shown).mul(select(isRoofMat(mat), float(1), float(0)));
    // falling in: timber to a ragged stump within half a minute, masonry to a gutted shell, pulled down to rubble
    // (a timber house to a ragged stump; a masonry shell keeps its walls, their tops broken gently: walls have few
    // vertices, so the noise is broad, or neighbouring corners would make teeth)
    const rag = mx_noise_float(vec3(p.x.mul(0.45), 0.3, p.z.mul(0.45))).mul(0.5).add(0.5), broad = mx_noise_float(vec3(p.x.mul(0.07), 1.7, p.z.mul(0.07))).mul(0.5).add(0.5);
    const col = clamp(t.sub(A.z).div(25), 0, 1), dem = clamp(t.sub(B.x).div(40), 0, 1);
    const keepT = mix(float(1), select(B.w.lessThan(0.5), rag.mul(0.22).add(0.1), broad.mul(0.16).add(0.8)), col);
    const keep = min(keepT, mix(float(1), rag.mul(0.12).add(0.06), dem));
    const f = mix(float(1), keep, shown);
    const y = B.y.add(p.y.sub(B.y).mul(f));
    return vec3(p.x, y, p.z).mul(float(1).sub(roofGone));
  }
  // colour and glow: c, em (the material's own), glass: 1 on panes; v: height up the wall (m)
  function surface({ id, c, em, glass, wall }) {
    const [A, B, C] = rec(id), t = U.t, P = positionWorld;
    const since = t.sub(A.x), shown = step(0, since).mul(step(t, B.z)).max(step(B.x, t).mul(step(t, B.z)));
    // how hard it burns now (0..1): growth to full involvement, then fading to out
    const grow = clamp(since.div(max(C.x.sub(A.x), 60)), 0, 1), fade = float(1).sub(clamp(t.sub(C.y).div(max(A.w.sub(C.y), 60)), 0, 1));
    const burning = step(0, since).mul(step(t, A.w)).mul(grow.mul(grow)).mul(fade);
    // soot and char: from the windows up, over a quarter of an hour; timber faces char black all over
    const n = mx_noise_float(P.mul(0.9)).mul(0.5).add(0.5), n2 = mx_noise_float(P.mul(vec3(0.35, 0.08, 0.35))).mul(0.5).add(0.5);
    const char = clamp(since.div(900), 0, 1).mul(shown).max(step(B.x, t).mul(shown));
    const timber = B.w.lessThan(0.5);
    // (masonry: soot heavy from the windows up and along the broken tops, streaked; timber black all over)
    const soot = select(timber, n.mul(0.25).add(0.75), smoothstep(0.2, 0.8, n2).mul(0.35).add(0.55).add(smoothstep(2, 12, P.y.sub(B.y)).mul(0.15)).min(0.97));
    const charC = vec3(0.03, 0.027, 0.025).mul(n.mul(0.5).add(0.75));
    let cc = mix(c, charC, char.mul(soot).mul(wall));
    cc = mix(cc, vec3(0.02, 0.018, 0.017), glass.mul(char));   // the panes gone: dark holes
    // the fire inside, through the windows; flickering per building and per pane
    const flick = sin(time.mul(9.0).add(C.w.mul(40.0)).add(P.x.mul(0.7))).mul(0.18).add(sin(time.mul(23.0).add(P.z.mul(1.3))).mul(0.1)).add(0.8);
    const T = float(1050).add(burning.mul(250)).add(n.mul(120));
    const fireC = blackbodyChroma(T);
    const glowAt = glass.mul(9.0).add(wall.mul(select(timber, smoothstep(0.62, 0.9, n).mul(2.2), float(0))));
    let e = em.add(fireC.mul(burning).mul(flick).mul(glowAt));
    // the ruins smoulder: embers glowing in the rubble's cracks for hours after, cooling
    const after = t.sub(max(A.w, min(A.z, float(1e8)))), cool = exp(after.max(0).div(-7200)).mul(step(0, after)).mul(shown).mul(step(A.x, t));
    const cracks = smoothstep(0.72, 0.92, mx_noise_float(P.mul(1.7).add(vec3(0, time.mul(0.05), 0))).mul(0.5).add(0.5));
    e = e.add(blackbodyChroma(float(950)).mul(cracks).mul(cool).mul(1.6).mul(smoothstep(6, 0, P.y.sub(B.y))));
    return { c: cc, em: e };
  }
  return {
    U, position, surface, count: n,
    // write one building's record (seconds of the record's own time); ids: the building's mesh ids
    set(ids, a, b, cc) { for (const id of ids) { if (id == null || id < 0 || id >= n) continue; data.set(a, id * 12); data.set(b, id * 12 + 4); data.set(cc, id * 12 + 8); dirty = [Math.min(dirty[0], id), Math.max(dirty[1], id)]; } },
    clear(ids) { for (const id of ids) { if (id == null || id < 0 || id >= n) continue; data.set([1e9, 1e9, 1e9, 1e9, 1e9, 0, 1e9, 0, 1e9, 1e9, 0, 0], id * 12); dirty = [Math.min(dirty[0], id), Math.max(dirty[1], id)]; } },
    // send what changed (one range: the buffer is sent once when a record changes, never per frame)
    commit() { if (dirty[0] > dirty[1]) return; attr.clearUpdateRanges(); attr.addUpdateRange(dirty[0] * 12, (dirty[1] - dirty[0] + 1) * 12); attr.needsUpdate = true; dirty = [Infinity, -Infinity]; },
  };
}
