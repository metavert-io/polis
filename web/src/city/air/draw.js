// Drawing the aircraft: each type made by Daedala's kit.airframe at three levels, instanced (a pool of instances a frame,
// only the ones in use sent), one material for all: the type's parts and the airline's livery from a small texture (body,
// cheatline along the windows, tail, belly), cabin windows along the fuselage (lit at night), doped linen on the
// biplanes, natural metal on the 1930s-50s liners; propellers spun about their hubs in the vertex shader, gear folded
// away in flight. Instanced by hand (three applies a material's positionNode after its own instance matrix, so the props
// and gear are moved in the model's frame first and the pose applied after): each instance's iP (x, y, z, heading),
// iQ (pitch, roll, type, livery), iR (gear down 0..1, engines turning 0..1, window lights); six vertex buffers in all.
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, normalGeometry, normalLocal, vec3, vec4, float, int, ivec2, mix, step, smoothstep, select, floor, fract, abs, textureLoad, time, cos, sin, max, Fn } from 'three/tsl';
import { airframe, AIR_PART } from 'daedala/kit';
import { TYPES, NAMES, AIRLINES, CLUB_COLOURS } from './types.js';

const C = (r, g, b) => [r, g, b];
// per type: [wing, tail default, nacelle, gear, strut] colours; club types take the livery's body on everything doped
const TYPE_COL = { biplane: { wing: C(0.7, 0.62, 0.45), strut: C(0.28, 0.2, 0.12) }, trimotor: { wing: C(0.58, 0.6, 0.61), skin: C(0.58, 0.6, 0.61) }, flyingboat: { wing: C(0.6, 0.62, 0.63), float: C(0.6, 0.62, 0.63) } };
export const TYPE_INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const W = 24;   // texels per row: 0-10 the parts, 12 window band (yLow, yHigh, xFront, xBack), 13 flags (windows?, pax, metal, fuselage y), 16-19 hubs

export function createAircraft({ U, group }) {
  // ---------------------------------------------------------------- the type table and the liveries
  const rows = NAMES.length + AIRLINES.length + CLUB_COLOURS.length, data = new Float32Array(W * rows * 4);
  const put = (x, y, v) => data.set([v[0], v[1], v[2], v[3] ?? 1], (y * W + x) * 4);
  const models = {};
  NAMES.forEach((n, t) => {
    const T = TYPES[n], F = T.frame.fuselage, tc = TYPE_COL[n] ?? {};
    put(AIR_PART.skin, t, tc.skin ?? C(0.75, 0.75, 0.74)); put(AIR_PART.wing, t, tc.wing ?? C(0.62, 0.63, 0.64)); put(AIR_PART.tail, t, C(0.7, 0.7, 0.7));
    put(AIR_PART.nacelle, t, T.years[0] > 1955 ? C(0.68, 0.69, 0.7) : C(0.5, 0.5, 0.48)); put(AIR_PART.dark, t, C(0.04, 0.04, 0.045)); put(AIR_PART.glass, t, C(0.03, 0.05, 0.07));
    put(AIR_PART.gear, t, C(0.55, 0.56, 0.57)); put(AIR_PART.strut, t, tc.strut ?? C(0.3, 0.3, 0.32)); put(AIR_PART.float, t, tc.float ?? C(0.75, 0.75, 0.74)); put(AIR_PART.gearFixed, t, C(0.2, 0.2, 0.21)); put(AIR_PART.intake, t, C(0.02, 0.02, 0.025));
    // the cabin windows: a band at about a third of the way up the fuselage, from behind the cockpit to the tail cone
    const pax = T.seats > 6 && !T.water, yc = F.y + F.height * 0.08;
    put(12, t, [yc - F.height * 0.06, yc + F.height * 0.06, F.x0 - F.length * 0.16, F.x0 - F.length * 0.72]);
    put(13, t, [pax ? 1 : 0, T.seats, T.years[0] < 1950 && T.role !== 'club' ? 1 : 0, F.y]);
    const fr = airframe(T.frame, { lod: 0 });
    fr.marks.hubs.slice(0, 4).forEach((h, k) => put(16 + k, t, [h[0], h[1], h[2], 1]));
    models[n] = [fr, airframe(T.frame, { lod: 1 }), airframe(T.frame, { lod: 2 })];
  });
  const L0 = NAMES.length;
  AIRLINES.forEach((a, k) => { const y = L0 + k; put(0, y, a.body); put(1, y, a.line); put(2, y, a.tail); put(3, y, a.belly); put(4, y, [a.cargo ? 1 : 0, a.gold ? 1 : 0, a.club ? 1 : 0, 0]); });
  const K0 = L0 + AIRLINES.length;
  CLUB_COLOURS.forEach((c, k) => put(0, K0 + k, c));
  const tex = new THREE.DataTexture(data, W, rows, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
  const at = (x, y) => textureLoad(tex, ivec2(x, y));

  // ---------------------------------------------------------------- the material
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0.15 });
  const iP = attribute('iP', 'vec4'), iQ = attribute('iQ', 'vec4'), iR = attribute('iR', 'vec4'), part = floor(attribute('part', 'float').add(0.5)), P = positionGeometry;
  const ia = vec4(iQ.z, iQ.w, iR.x, iR.y), ib = vec4(iR.z, 0, 0, 0);
  const ti = int(ia.x), liv = int(ia.y), flags = at(13, ti), club = at(4, int(L0).add(liv)).z;
  // props: about their hub's axis (along x), turning while the engines run; gear folded flat into the body in flight
  const isProp = part.greaterThanEqual(16), hub = at(int(part).min(19), ti).xyz, ang = time.mul(23).mul(ia.w);
  const ca = cos(ang), sa = sin(ang), spin = v => vec3(v.x, v.y.mul(ca).sub(v.z.mul(sa)), v.y.mul(sa).add(v.z.mul(ca)));
  let pos = select(isProp, spin(P.sub(vec3(0, hub.y, hub.z))).add(vec3(0, hub.y, hub.z)), P);
  const isGear = part.equal(AIR_PART.gear);
  pos = select(isGear, mix(vec3(P.x, flags.w, P.z.mul(0.2)), pos, ia.z), pos);
  let nrm = select(isProp, spin(normalGeometry), normalGeometry);
  // the pose: roll about x, pitch about z, the heading about y, then the place
  const cr = cos(iQ.y), sr = sin(iQ.y), cp = cos(iQ.x), sp = sin(iQ.x), yaw = float(Math.PI / 2).sub(iP.w), cy = cos(yaw), sy = sin(yaw);
  const pose = v => { const a = vec3(v.x, v.y.mul(cr).sub(v.z.mul(sr)), v.y.mul(sr).add(v.z.mul(cr))), b = vec3(a.x.mul(cp).sub(a.y.mul(sp)), a.x.mul(sp).add(a.y.mul(cp)), a.z); return vec3(b.x.mul(cy).add(b.z.mul(sy)), b.y, b.x.mul(sy).negate().add(b.z.mul(cy))); };
  m.positionNode = Fn(() => { normalLocal.assign(pose(nrm)); return pose(pos).add(iP.xyz); })();
  // colours: the part's own; the skin in the livery (club aircraft in their doped linen, cargo lines without windows)
  const partCol = at(int(part).min(15), ti).rgb, LV = int(L0).add(liv);
  const body = select(club.greaterThan(0.5), at(0, int(K0).add(int(ia.y.mul(97).mod(CLUB_COLOURS.length)))).rgb, at(0, LV).rgb);
  const lineC = at(1, LV).rgb, tailC = at(2, LV).rgb, belly = at(3, LV).rgb, band = at(12, ti), cargo = at(4, LV).x;
  const yN = P.y, inBand = smoothstep(band.x.sub(0.25), band.x.sub(0.15), yN).mul(smoothstep(band.y.add(0.25), band.y.add(0.15), yN));
  const along = P.x.lessThan(band.z).and(P.x.greaterThan(band.w));
  // the cheatline: a band of the line's colour through the windows; the belly below the body's middle
  let skin = mix(body, belly, smoothstep(flags.w.sub(0.1), flags.w.sub(0.45), yN));
  skin = mix(skin, lineC, inBand.mul(select(club.greaterThan(0.5), float(0), float(1))));
  // windows: dark panes every 0.51 m along the band (none on freighters)
  const pane = step(0.5, fract(P.x.div(0.51))).mul(smoothstep(band.x, band.x.add(0.06), yN)).mul(smoothstep(band.y, band.y.sub(0.06), yN)).mul(select(along, float(1), float(0))).mul(flags.x).mul(float(1).sub(cargo));
  skin = mix(skin, vec3(0.03, 0.035, 0.045), pane);
  const isSkin = part.equal(AIR_PART.skin).or(part.equal(AIR_PART.float).and(club.lessThan(0.5)));
  let c = select(isSkin, skin, partCol);
  // the tail in the line's colour (a gold band on the city's own airline), the wings of doped types in their linen
  c = select(part.equal(AIR_PART.tail), select(club.greaterThan(0.5), body, tailC), c);
  c = select(part.equal(AIR_PART.wing).and(club.greaterThan(0.5)), body.mul(0.95), c);
  c = select(part.equal(AIR_PART.nacelle).and(flags.z.greaterThan(0.5)), vec3(0.62, 0.63, 0.64), c);
  m.colorNode = c;
  const metal = flags.z.mul(select(club.greaterThan(0.5), float(0), float(1)));
  m.metalnessNode = select(part.equal(AIR_PART.glass), float(0.5), select(isSkin.or(part.equal(AIR_PART.wing)), metal.mul(0.75).add(0.08), float(0.1)));
  m.roughnessNode = select(part.equal(AIR_PART.glass), float(0.08), select(club.greaterThan(0.5), float(0.75), mix(float(0.42), float(0.28), metal)));
  // lit cabin windows at night (and the cockpit's glow)
  // (and a faint fill of its own colour at night: the floodlights of the apron, the tail's logo lights, the lit town
  // below, so a dark airliner still reads against the dark ground)
  m.emissiveNode = vec3(1.0, 0.82, 0.55).mul(pane.mul(select(isSkin, float(1), float(0))).mul(ib.x).mul(1.8)).add(vec3(0.25, 0.35, 0.45).mul(select(part.equal(AIR_PART.glass), ib.x.mul(0.6), float(0)))).add(c.mul(ib.x.mul(0.1)));

  // ---------------------------------------------------------------- the meshes: a pool per type and level
  const meshes = {};
  for (const n of NAMES) {
    const T = TYPES[n], cap = T.role === 'club' ? 16 : T.role === 'flyingboat' ? 6 : n === 'jumbo' || n === 'widetwin' ? 24 : 40;
    meshes[n] = models[n].map((fr, l) => {
      const A = fr.arrays, g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(A.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(A.normal, 3)); g.setAttribute('part', new THREE.BufferAttribute(A.part, 1)); g.setIndex(new THREE.BufferAttribute(A.index, 1));
      const iP = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), iQ = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), iR = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      g.setAttribute('iP', iP); g.setAttribute('iQ', iQ); g.setAttribute('iR', iR); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.castShadow = l === 0; mesh.receiveShadow = l === 0; mesh.name = `air-${n}-${l}`; mesh.visible = false;
      group.add(mesh);
      return { mesh, g, iP, iQ, iR, cap, n: 0, tris: A.index.length / 3, last: -1 };
    });
  }
  const stats = { drawn: [0, 0, 0], tris: 0, uploads: 0 };
  let dirty = true;
  return {
    models, meshes, stats, texture: tex,
    begin() { for (const L of Object.values(meshes)) for (const q of L) q.n = 0; stats.drawn = [0, 0, 0]; stats.tris = 0; },
    // one aircraft: its type, level, place (the main wheels' contact), heading (compass), pitch (nose up), roll (right
    // wing down), livery, gear down, engines turning, window lights
    add(type, l, x, y, z, heading, pitch, roll, livery, gear, spin, lights) {
      const q = meshes[type]?.[l]; if (!q || q.n >= q.cap) return false;
      const o = q.n * 4; q.iP.array[o] = x; q.iP.array[o + 1] = y; q.iP.array[o + 2] = z; q.iP.array[o + 3] = heading;
      q.iQ.array[o] = pitch; q.iQ.array[o + 1] = roll; q.iQ.array[o + 2] = TYPE_INDEX[type]; q.iQ.array[o + 3] = livery;
      q.iR.array[o] = gear; q.iR.array[o + 1] = spin; q.iR.array[o + 2] = lights;
      q.n++; stats.drawn[l]++; stats.tris += q.tris; return true;
    },
    // send what changed: only the instances in use, and nothing at all when `still` (nothing moved since last time)
    end(still = false) {
      for (const L of Object.values(meshes)) for (const q of L) {
        q.g.instanceCount = q.n; q.mesh.visible = q.n > 0;
        if (!q.n || (still && q.last === q.n && !dirty)) { q.last = q.n; continue; }
        q.last = q.n;
        for (const a of [q.iP, q.iQ, q.iR]) { a.clearUpdateRanges(); a.addUpdateRange(0, q.n * 4); a.needsUpdate = true; }
        stats.uploads += q.n * 48;
      }
      dirty = false;
    },
    markDirty() { dirty = true; },
    dispose() { for (const L of Object.values(meshes)) for (const q of L) { q.g.dispose(); group.remove(q.mesh); } m.dispose(); tex.dispose(); },
  };
}
