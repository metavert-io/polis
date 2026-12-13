// How the city looks. Three materials for what is built, one for streets:
//   - far buildings (buildingMaterial): merged chunks whose walls are plain boxes; windows drawn by storey and bay, laid out
//     per wall face exactly as Daedala's close-up detail lays them (PATTERNS, windowColumns), lit at night by use and hour;
//     party walls blank; walls weathered with age. A building shown close up (flag set) drops out of the colour pass but
//     keeps casting its shadow.
//   - near buildings (detailMaterial): the tiles of close-up detail round the camera: real reveals, glass that reflects the
//     sky and shows a room behind it (interior mapping: the room's walls, floor and ceiling found along the view ray), lit
//     rooms at night, frames, doors with panels, fascias with their signs, shutters, awnings, ridge tiles, gutters, pots.
//   - both: roofs with tile, slate, thatch or seam relief close up (the shading normal tilted course by course).
// style = wall + 16 roof + 256 windows + 4096 use. A building exists only between born and died: outside them its vertices
// collapse.
import * as THREE from 'three/webgpu';
import { attribute, uniform, uniformArray, vec2, vec3, vec4, float, int, floor, fract, step, smoothstep, mix, clamp, max, min, abs, hash, fwidth, positionLocal, positionWorld, normalWorld, cameraPosition, length, mx_noise_float, select, sin, cos, pow, dot, normalize, exp, vertexStage, texture, sign, transformNormalToView, reflect, time, uv as uvNode } from 'three/tsl';
import { PATTERNS, WINDOW_MARGIN } from 'daedala/city';
import { MATID, USE } from './consts.js';
export { MATID, USE };

const v3 = (r, g, b) => new THREE.Vector3(r, g, b);
// A chimney stack's colour (TSL): a works' tall stack in sooty brick whatever its walls (mills' and works' stacks were brick);
// a house's in its own brick, in stone on a stone or sandstone house, brick on any other; soot in streaks down it (a works'
// heavily)
function stackColour(use, wIdx, wallC, n) {
  const P = positionWorld, works = use.equal(3).or(use.equal(5));
  const brick = vec3(0.36, 0.16, 0.1).mul(n.mul(0.1).add(0.95)), ownBrick = wIdx.equal(2).or(wIdx.equal(9)), stone = wIdx.equal(0).or(wIdx.equal(8));
  const c = select(works, brick, select(ownBrick, wallC.mul(0.88), select(stone, wallC.mul(0.8), brick)));
  const soot = smoothstep(0.3, 0.75, mx_noise_float(P.mul(vec3(0.7, 0.12, 0.7))).mul(0.5).add(0.5));
  return mix(c, vec3(0.06, 0.055, 0.05), soot.mul(select(works, float(0.6), float(0.35))));
}
// A street lamp's light by year (TSL), at a place (xz, for the change-over to LEDs district by district): oil lanterns, gas
// (from 1840), electric (1915), sodium's orange (1965), then warm-white LEDs (about 3,500 K), a district at a time from 2008
// (in 2020 most, not all, of the town has them: a patchwork from the air, as towns have)
export function lampColour(yr, xz) {
  const sodium = mix(mix(mix(vec3(1.0, 0.55, 0.2), vec3(1.0, 0.78, 0.48), smoothstep(1835, 1850, yr)), vec3(1.0, 0.72, 0.42), smoothstep(1910, 1925, yr)), vec3(1.0, 0.52, 0.12), smoothstep(1960, 1975, yr));
  const when = hash(floor(xz.x.div(420)).add(floor(xz.y.div(420)).mul(57.13))).mul(16).add(2008);
  return mix(sodium, vec3(1.0, 0.86, 0.68), smoothstep(when, when.add(2), yr));
}
// wall colours by wall index: stone, timber (its plaster), brick, stucco (base), concrete, glass (spandrels), render, metal, sandstone, dark brick
// (painted render and plaster no whiter than weathered paint is: under full sun they otherwise go to white)
const WALLS = [v3(0.52, 0.49, 0.44), v3(0.78, 0.74, 0.65), v3(0.46, 0.2, 0.13), v3(0.8, 0.73, 0.58), v3(0.56, 0.55, 0.52), v3(0.13, 0.16, 0.2), v3(0.74, 0.72, 0.67), v3(0.45, 0.48, 0.47), v3(0.7, 0.6, 0.44), v3(0.3, 0.15, 0.1)];
// stucco and render tints by building
const PASTELS = [v3(0.82, 0.74, 0.57), v3(0.8, 0.62, 0.43), v3(0.69, 0.75, 0.79), v3(0.81, 0.66, 0.62), v3(0.7, 0.75, 0.62), v3(0.84, 0.82, 0.76), v3(0.78, 0.7, 0.49), v3(0.83, 0.77, 0.68)];
// roofs: thatch, tile, slate, metal, flat, green, copper, glass
const ROOFS = [v3(0.42, 0.33, 0.19), v3(0.52, 0.24, 0.15), v3(0.22, 0.24, 0.27), v3(0.42, 0.44, 0.45), v3(0.36, 0.36, 0.34), v3(0.24, 0.32, 0.15), v3(0.3, 0.52, 0.45), v3(0.32, 0.42, 0.46)];
// paint for doors, shutters, shopfronts: dark green, oxblood, navy, black, cream, ochre, slate blue, natural oak
const PAINT = [v3(0.08, 0.2, 0.12), v3(0.32, 0.06, 0.05), v3(0.06, 0.09, 0.2), v3(0.03, 0.03, 0.03), v3(0.82, 0.78, 0.66), v3(0.6, 0.42, 0.12), v3(0.28, 0.36, 0.42), v3(0.34, 0.22, 0.12)];
// window patterns: [bay width, pane wall share each side, sill, head] (Daedala's PATTERNS), and the shop's ground floor
const PAT = PATTERNS.map(p => new THREE.Vector4(p.bw ?? 0, p.x0 ?? 0.3, p.y0 ?? 0.3, p.y1 ?? 0.84));
const SHOP = PATTERNS[2].ground;

export function createLook({ weather = null, signs = null } = {}) {
  const U = { year: uniform(2020), night: uniform(0), tod: uniform(14), flash: uniform(0), sunDir: uniform(new THREE.Vector3(0.3, 0.8, 0.2)) };
  const WALLC = uniformArray(WALLS, 'vec3'), PAST = uniformArray(PASTELS, 'vec3'), ROOFC = uniformArray(ROOFS, 'vec3'), PAINTC = uniformArray(PAINT, 'vec3'), PATS = uniformArray(PAT, 'vec4');

  // the sky a pane of glass reflects, by the reflected ray's height: the street and the houses opposite below the horizon,
  // the sky above it, warmer at dusk, dark at night
  const skyRefl = (R) => {
    const day = float(1).sub(U.night), dusk = smoothstep(16.5, 18.8, U.tod).mul(float(1).sub(smoothstep(19.5, 21, U.tod))).add(smoothstep(5, 6.5, U.tod).mul(float(1).sub(smoothstep(7, 8.5, U.tod))));
    const zen = mix(vec3(0.22, 0.4, 0.72), vec3(0.5, 0.42, 0.55), dusk), hor = mix(vec3(0.7, 0.78, 0.86), vec3(0.95, 0.62, 0.38), dusk);
    const up = clamp(R.y, -1, 1), sky = mix(hor, zen, smoothstep(0.0, 0.6, up));
    const below = mix(vec3(0.16, 0.15, 0.14), vec3(0.32, 0.3, 0.28), smoothstep(-0.5, 0.0, up));
    return mix(below, sky, smoothstep(-0.04, 0.04, up)).mul(day.mul(0.95).add(0.04));
  };
  // the share of a building's windows lit at this hour by its use (real cities at night are mostly dark: a third of a
  // home's windows in the evening, a few after midnight; offices dark but for the cleaners and a stairwell; shops dark
  // after closing but for their window displays and signs), and whether this one is
  const shareAt = (use, lvl) => {
    const t = U.tod;
    const evening = smoothstep(16.8, 18.6, t).mul(float(1).sub(smoothstep(21.8, 23.8, t))), late = smoothstep(21.8, 23.8, t).add(float(1).sub(smoothstep(0.5, 2.0, t)));
    const dawn = smoothstep(5.6, 6.6, t).mul(float(1).sub(smoothstep(7.6, 8.6, t)));
    const deep = float(1).sub(evening).sub(late).sub(dawn).clamp(0, 1);
    const home = evening.mul(0.3).add(late.mul(0.1)).add(dawn.mul(0.16)).add(deep.mul(0.035));
    const office = smoothstep(7, 8, t).mul(float(1).sub(smoothstep(17.5, 19.5, t))).mul(0.7).add(0.05);
    const shop = float(1).sub(smoothstep(19, 21, t)).mul(smoothstep(7, 8.5, t)).mul(0.8).add(0.07);
    // (works with a night shift lit round the clock; the night economy, pubs, theatres and restaurants, lit from
    // the evening until late)
    const works = float(0.62).sub(smoothstep(7, 8, t).mul(float(1).sub(smoothstep(17, 18, t))).mul(0.3));
    const night = smoothstep(16, 18, t).mul(0.9).add(float(1).sub(smoothstep(1, 2.5, t)).mul(0.75)).min(0.92).max(0.08);
    return select(use.equal(2), office, select(use.equal(3), float(0.08), select(use.equal(4), float(0.06), select(use.equal(5), works, select(use.equal(6), night, select(use.equal(1).and(lvl.equal(0)), shop, home))))));
  };
  // floodlit fronts at night (both materials): civic buildings from 1900, theatres (the night's use with a hall's tall
  // windows) from the gaslight of the 1860s, from the evening to near midnight and warmer; brightest low down, where the
  // lamps and the canopy are. Returns the light on a wall of colour c, v metres above the street.
  const floodlit = (use, winK, v, c) => {
    const theatre = use.equal(6).and(winK.equal(8)), hours = smoothstep(17, 18.5, U.tod).add(float(1).sub(smoothstep(0, 0.6, U.tod))).min(1).mul(float(1).sub(smoothstep(23.2, 23.9, U.tod)));
    const k = select(use.equal(4), smoothstep(1900, 1960, U.year), select(theatre, smoothstep(1860, 1900, U.year).mul(hours).mul(1.15), float(0)));
    return c.mul(select(theatre, vec3(1.3, 1.0, 0.7), vec3(1))).mul(smoothstep(30, 0, v).mul(0.5).add(0.15)).mul(k).mul(U.night);
  };
  const litAt = (id, use, lvl, col) => {
    const hr = floor(U.tod), share = shareAt(use, lvl);
    // (a stairwell: one column of a block lit dimly floor by floor, in the modern city)
    const stair = select(use.equal(0).or(use.equal(2)), step(0.5, hash(id.mul(3.3))).mul(step(abs(col.sub(floor(hash(id.mul(5.1)).mul(3)))), 0.5)).mul(step(1, lvl)).mul(smoothstep(1925, 1960, U.year)).mul(0.35), float(0));
    return max(step(hash(id.mul(13.7).add(lvl.mul(7.13)).add(col.mul(3.31)).add(hr.mul(0.37))), share), stair);
  };
  // the light's colour: warm lamps and cooler ones, a television's blue now and then, curtains drawn (dimmer, warmer)
  const lightOf = (id, use, lvl, col) => {
    const h = hash(col.mul(1.7).add(lvl.mul(9.1)).add(id.mul(0.31))), h2 = hash(col.mul(5.3).add(lvl.mul(2.7)).add(id.mul(0.77)));
    const lamp = mix(mix(vec3(1.0, 0.58, 0.26), vec3(1.0, 0.74, 0.46), h), vec3(0.86, 0.9, 1.0), step(0.82, h).mul(smoothstep(1950, 1990, U.year)));
    const tv = vec3(0.45, 0.6, 1.0).mul(sin(time.mul(7.1).add(h2.mul(40))).mul(0.25).add(sin(time.mul(2.3).add(h.mul(17))).mul(0.15)).add(0.75));
    const home = select(h2.lessThan(0.12).and(U.year.greaterThan(1955)), tv.mul(0.55), select(h2.greaterThan(0.6), lamp.mul(vec3(1.0, 0.8, 0.6)).mul(0.55), lamp));
    return select(use.equal(2), vec3(0.78, 0.86, 1.0), select(use.equal(5), vec3(0.95, 0.9, 0.72), select(use.equal(6), vec3(1.0, 0.7, 0.38), select(use.equal(1).and(lvl.equal(0)), vec3(1.0, 0.86, 0.65), home)))).mul(h.mul(0.5).add(0.75));
  };
  // what a window adds to a pixel that holds many: its share lit, its mean light (far off, no single window shows)
  const lightMean = (use, lvl) => select(use.equal(2), vec3(0.78, 0.86, 1.0), select(use.equal(5), vec3(0.95, 0.9, 0.72), select(use.equal(6), vec3(1.0, 0.7, 0.38), select(use.equal(1).and(lvl.equal(0)), vec3(1.0, 0.86, 0.65), vec3(1.0, 0.64, 0.33))))).mul(0.85);
  // before electric light, fewer and dimmer (candles and gas)
  const eraLight = () => smoothstep(1880, 1930, U.year).mul(0.75).add(0.25);

  // a wall's colour and pattern: masonry courses, plaster under timber, ribbed metal, concrete panels, a plinth below the
  // street; u along the face, v above the street (m)
  function wallColour({ id, wIdx, u, v, fh, near, n1 }) {
    const h1 = hash(id.mul(0.137).add(0.5)), h2 = hash(id.mul(0.711).add(3.1));
    const base = WALLC.element(int(wIdx)), pastel = PAST.element(int(floor(h1.mul(8))));
    let c = select(wIdx.equal(3).or(wIdx.equal(6)), pastel.mul(select(wIdx.equal(6), float(1), float(0.95))), base);
    c = c.mul(h2.mul(0.18).add(0.91));
    const course = select(wIdx.equal(0).or(wIdx.equal(8)), float(0.42), float(0.075));
    const cv = v.div(course), cu = u.div(course.mul(2.4)).add(floor(cv).mul(0.5));
    const joint = max(smoothstep(0.08, 0.0, fract(cv)), smoothstep(0.05, 0.0, fract(cu))).mul(near);
    const masonry = wIdx.equal(0).or(wIdx.equal(2)).or(wIdx.equal(8)).or(wIdx.equal(9));
    c = select(masonry, mix(c.mul(hash(floor(cu).add(floor(cv).mul(31.7)).add(id)).mul(0.2).add(0.9)), vec3(0.62, 0.6, 0.56).mul(0.8), joint.mul(0.6)), c);
    const rib = smoothstep(0.3, 0.5, abs(fract(u.div(0.25)).sub(0.5)).mul(2)).mul(near);
    c = select(wIdx.equal(7), c.mul(rib.mul(0.18).add(0.86)), c);
    const panel = max(smoothstep(0.04, 0.0, fract(v.div(fh))), smoothstep(0.015, 0.0, fract(u.div(3.0)))).mul(near);
    c = select(wIdx.equal(4), c.mul(float(1).sub(panel.mul(0.25))), c);
    // render and plaster: a little unevenness close up
    c = select(wIdx.equal(1).or(wIdx.equal(3)).or(wIdx.equal(6)), c.mul(n1.mul(0.05).add(0.98)), c);
    return mix(c, vec3(0.42, 0.4, 0.37).mul(n1.mul(0.1).add(0.95)), step(v, 0.05).mul(select(wIdx.equal(5), float(0.6), float(1))));
  }
  // roofs: their colour, with tile courses, slates, thatch or seams close up; returns [colour, normal tilt (world)]
  function roofLook({ rIdx, id, age, near, n1, n2, N }) {
    const P = positionWorld, h3 = hash(id.mul(1.37).add(7.7));
    let c = ROOFC.element(int(rIdx)).mul(h3.mul(0.2).add(0.9));
    // the slope's frame: downhill across the ground, and along the eaves
    const dh = normalize(vec2(N.x, N.z).add(vec2(1e-5, 0))), along = dot(P.xz, vec2(dh.y.negate(), dh.x));
    const isTile = rIdx.equal(1), isSlate = rIdx.equal(2), isThatch = rIdx.equal(0), isSeam = rIdx.equal(3).or(rIdx.equal(6));
    const ch = select(isTile, float(0.3), float(0.22)), cy = P.y.div(ch), course = floor(cy), ty = fract(cy);
    const tw = select(isTile, float(0.26), float(0.32)), ca = along.div(tw).add(select(isSlate, course.mul(0.5), float(0))), cell = floor(ca), ta = fract(ca);
    const tileTint = hash(cell.add(course.mul(57.3)).add(id)).mul(0.22).add(0.89);
    // each course's lower edge stands proud (dark line under it, the face tilting downhill); pantiles roll across
    const lip = smoothstep(0.16, 0.0, ty).mul(near), roll = sin(ta.mul(Math.PI * 2)).mul(near);
    c = select(isTile.or(isSlate), c.mul(mix(float(1), tileTint, near)).mul(float(1).sub(lip.mul(0.35))).mul(select(isSlate, float(1).sub(smoothstep(0.05, 0.0, abs(ta.sub(0.5)).sub(0.47)).mul(0.25).mul(near)), float(1))), c);
    const tiltOut = select(isTile, vec3(dh.y.negate().mul(roll).mul(0.28), 0, dh.x.mul(roll).mul(0.28)), vec3(0)).add(select(isTile.or(isSlate), vec3(dh.x, 0, dh.y).mul(ty.mul(0.25).sub(0.12)).mul(near), vec3(0)));
    // thatch: streaks of straw down the slope
    const straw = mx_noise_float(vec3(along.mul(9), P.y.mul(1.2), 0.5)).mul(0.5).add(0.5);
    c = select(isThatch, c.mul(straw.mul(0.35).mul(near).add(0.85)), c);
    // standing seams on metal and copper
    const seam = smoothstep(0.03, 0.0, abs(fract(along.div(0.55)).sub(0.5)).sub(0.47)).mul(near);
    c = select(isSeam, c.mul(float(1).sub(seam.mul(0.3))), c);
    c = c.mul(n2.mul(0.12).add(0.94));
    // moss and lichen with age on old roofs
    c = mix(c, vec3(0.22, 0.26, 0.14), smoothstep(0.55, 0.85, n1.mul(0.5).add(0.5)).mul(age).mul(select(rIdx.lessThan(3), float(0.45), float(0.1))));
    return [c, tiltOut];
  }

  // ---------------------------------------------------------------- far buildings and structures
  // lifeBuf: a read-only storage buffer of vec4 per id; flagBuf: 1 per id while its close-up detail stands in for it; the
  // geometry's 'mb' attribute is id * 32 + material, 'face' the wall face's length
  function buildingMaterial({ lifeBuf, flagBuf, fire = null }) {   // fire (fire/look.js) burns, chars and brings down what it reaches
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, flatShading: true });
    const mbA = attribute('mb', 'float'), id = floor(mbA.div(32).add(0.001)), mat = floor(mbA.sub(id.mul(32)).add(0.5));
    const life = vertexStage(lifeBuf.element(int(id)));
    const born = life.x, died = life.y, style = life.z, fh = max(life.w, 2.4);
    const alive = step(born, U.year).mul(step(U.year, died.sub(0.001)));
    const shown = float(1).sub(flagBuf.element(int(id)));
    const pL = fire ? fire.position(id, mat, positionLocal) : positionLocal;
    m.positionNode = pL.mul(alive).mul(shown);
    m.castShadowPositionNode = pL.mul(alive);
    const wIdx = floor(style.mod(16)), rIdx = floor(style.div(16)).mod(16), winK = floor(style.div(256)).mod(16), use = floor(style.div(4096));
    const uvv = attribute('uv', 'vec2'), u = uvv.x, v = uvv.y, L = attribute('face', 'float');
    const N = normalWorld, up = smoothstep(0.55, 0.75, N.y), wallFace = float(1).sub(up);
    const dist = length(cameraPosition.sub(positionWorld)), near = smoothstep(500, 90, dist);
    const age = clamp(U.year.sub(born).div(160), 0, 1);
    const n1 = mx_noise_float(positionWorld.mul(0.35)), n2 = mx_noise_float(positionWorld.mul(vec3(1.6, 0.18, 1.6)));
    const wallC = wallColour({ id, wIdx, u, v, fh, near, n1 });

    // windows: per face, n bays centred (as Daedala's windowColumns), storey by storey from the street
    const P4 = PATS.element(int(winK)), bw = P4.x.max(0.5);
    const lvl = floor(v.div(fh)), fy = fract(v.div(fh));
    const nb = floor(L.sub(2 * WINDOW_MARGIN).div(bw).add(0.3)).max(0);
    const q = u.div(bw).add(nb.sub(1).mul(0.5)), col = floor(q.add(0.5)), fx = q.sub(col).add(0.5);
    const inBay = step(0, col).mul(step(col, nb.sub(1))).mul(step(0.5, nb));
    const shopFloor = winK.equal(2).and(lvl.equal(0));
    const x0 = select(shopFloor, float(SHOP.x0), P4.y), y0 = select(shopFloor, float(SHOP.y0), P4.z), y1 = select(shopFloor, float(SHOP.y1), P4.w);
    const fw = max(fwidth(vec2(q, v.div(fh))), vec2(0.001, 0.001));
    const edge = (a, b, x, w) => smoothstep(a.sub(w), a.add(w), x).mul(float(1).sub(smoothstep(b.sub(w), b.add(w), x)));
    const paneNear = edge(x0, float(1).sub(x0), fx, fw.x).mul(edge(y0, y1, fy, fw.y));
    const paneArea = float(1).sub(x0.mul(2)).mul(y1.sub(y0));
    const farW = smoothstep(0.18, 0.5, max(fw.x, fw.y));
    const hasWin = wallFace.mul(step(0.3, v)).mul(select(winK.equal(6), float(0), float(1))).mul(select(mat.equal(0), float(1), float(0))).mul(inBay);
    const pane = mix(paneNear, paneArea.mul(step(0.5, nb)), farW).mul(hasWin);
    const frame = paneNear.mul(float(1).sub(edge(x0.add(0.04), float(1).sub(x0).sub(0.04), fx, fw.x).mul(edge(y0.add(0.04), y1.sub(0.04), fy, fw.y)))).mul(hasWin).mul(float(1).sub(farW));
    const bars = select(winK.equal(1).or(winK.equal(0)), smoothstep(0.02, 0.0, abs(fx.sub(0.5))).add(smoothstep(0.015, 0.0, abs(fy.sub(y0.add(y1).mul(0.5))))), float(0)).mul(paneNear).mul(near);
    // glass: the sky's reflection (as the close-up glass, without the room)
    const Vd = normalize(positionWorld.sub(cameraPosition)), fres = pow(float(1).sub(abs(dot(Vd, N))), 3).mul(0.85).add(0.15);
    const curtain = select(winK.equal(4), float(1), float(0));
    const refl = skyRefl(reflect(Vd, N));
    // glass: plain panes dark (the environment's reflection, F0 0.04 with Fresnel, carries them); curtain walls coated,
    // grey-blue with a stronger, bluish reflection (a little metal), the spandrel at each floor darker
    const coatC = vec3(0.17, 0.21, 0.26).mul(hash(id.add(lvl.mul(0.37))).mul(0.18).add(0.91));
    const glassC = select(curtain.greaterThan(0.5), coatC, mix(vec3(0.03, 0.034, 0.04), refl.mul(0.25), fres.mul(0.3))).mul(float(1).sub(curtain.mul(smoothstep(0.08, 0.0, fy).add(smoothstep(0.04, 0.0, fx)).min(1)).mul(0.55)));
    const frameC = select(winK.greaterThanEqual(3).and(winK.lessThan(6)), vec3(0.1, 0.1, 0.11), vec3(0.85, 0.84, 0.8));

    const [roofC] = roofLook({ rIdx, id, age, near, n1, n2, N });
    const stone = vec3(0.47, 0.45, 0.41).mul(n1.mul(0.12).add(0.94));
    const h2 = hash(id.mul(0.711).add(3.1));
    let c = select(mat.equal(7), roofC, wallC);
    c = select(mat.equal(3), vec3(0.72, 0.7, 0.65), c);
    c = select(mat.equal(8), wallC.mul(0.92), c);
    c = select(mat.equal(9), vec3(0.4, 0.41, 0.42), c);
    c = select(mat.equal(2), glassC, c);
    c = select(mat.equal(15), vec3(0.5, 0.49, 0.46).mul(n1.mul(0.1).add(0.95)), c);
    c = select(mat.equal(16), stone, c);
    // chimney stacks (the economy's works and every house's): see stackColour
    c = select(mat.equal(29), stackColour(use, wIdx, wallC, n1), c);
    c = select(mat.equal(17), mix(vec3(0.16, 0.22, 0.2), vec3(0.42, 0.16, 0.1), step(0.6, h2)), c);
    c = select(mat.equal(18), vec3(0.32, 0.3, 0.28), c);
    c = select(mat.equal(22), vec3(0.36, 0.34, 0.31).mul(n1.mul(0.15).add(0.92)), c);
    c = select(mat.equal(21), vec3(0.2, 0.3, 0.12), c);
    c = select(mat.equal(10), vec3(0.015, 0.014, 0.013), c);   // a tunnel's mouth, a doorway's dark
    const isWall = mat.equal(0).or(mat.equal(8)).or(mat.equal(25));
    c = select(isWall, mix(mix(c, glassC, pane), frameC, max(frame, bars).mul(0.85)), c);
    // weathering: grime near the ground, streaks under sills, both growing with age
    const grime = smoothstep(2.5, 0.0, v).mul(0.22).add(smoothstep(0.55, 0.95, n2.mul(0.5).add(0.5)).mul(0.08)).mul(age.mul(0.8).add(0.2)).mul(wallFace);
    c = c.mul(float(1).sub(grime.mul(select(isWall, float(1), float(0.4)))));
    if (weather) {
      const tileIx = select(winK.equal(0), float(0), select(winK.equal(3).or(winK.equal(5)), float(2), float(1)));
      const wt = texture(weather, vec2(tileIx.add(fx.clamp(0.002, 0.998)).div(3), fy.clamp(0.002, 0.998)));
      const onWall = wallFace.mul(step(0.3, v)).mul(select(winK.equal(4).or(winK.equal(6)), float(0), float(1))).mul(select(isWall, float(1), float(0))).mul(float(1).sub(pane)).mul(inBay);
      const k = age.mul(0.75).add(0.25).mul(onWall);
      c = c.mul(float(1).sub(wt.r.mul(0.42).mul(k))).mul(float(1).sub(wt.g.mul(0.08).mul(k)));
      c = mix(c, vec3(0.2, 0.24, 0.12), wt.b.mul(age).mul(0.35).mul(onWall).mul(select(wIdx.equal(0).or(wIdx.equal(1)).or(wIdx.equal(8)), float(1), float(0))));
      c = mix(c, vec3(0.42, 0.2, 0.08), wt.a.mul(0.25).mul(k));
    }
    m.colorNode = c;
    m.roughnessNode = select(mat.equal(2), float(0.12), select(isWall, mix(float(0.88), float(0.05), pane), select(mat.equal(17).or(mat.equal(18)), float(0.45), float(0.88))));
    m.metalnessNode = select(mat.equal(17).or(mat.equal(18)), float(0.5), select(isWall, pane.mul(curtain).mul(0.25), float(0)));
    // night: windows lit by use and hour, light inside the glass of sheds and stations, floodlit landmarks
    // (far off, where a window is a pixel or less, its share and mean light in place of whether it is lit: thousands of
    // sub-pixel squares would sparkle; and a storey's worth of rows under a pixel, the whole facade's mean)
    const era = eraLight(), farLit = smoothstep(0.35, 0.9, max(fw.x, fw.y));
    // (each building its own: some busier, some asleep; far off, a little dimmer than the sum of its windows, which a
    // pixel's footprint would blur with the dark wall between them)
    const lit = mix(litAt(id, use, lvl, col), shareAt(use, lvl).mul(hash(id.mul(2.3)).mul(1.2).add(0.4)).mul(0.6), farLit);
    const inner = mix(fy.sub(y0).div(y1.sub(y0).max(0.01)).mul(0.5).add(0.6), float(0.85), farW);
    let em = mix(lightOf(id, use, lvl, col), lightMean(use, lvl), farLit).mul(lit).mul(pane).mul(inner).mul(U.night).mul(era).mul(2.6).mul(select(isWall, float(1), float(0)));
    em = em.add(vec3(0.9, 0.85, 0.7).mul(U.night).mul(select(mat.equal(2), float(0.35), float(0))).mul(era));
    em = em.add(floodlit(use, winK, v, c).mul(select(isWall.or(mat.equal(7)), float(1), float(0))));
    if (fire) { const f = fire.surface({ id, c: m.colorNode, em, glass: pane.mul(select(isWall, float(1), float(0))).add(select(mat.equal(2), float(1), float(0))).min(1), wall: select(isWall, float(1), float(0)).mul(float(1).sub(pane)) }); m.colorNode = f.c; em = f.em; }
    m.emissiveNode = em;
    return m;
  }

  // ---------------------------------------------------------------- near buildings: the close-up detail
  // attributes: mb (id * 32 + material), normal, uv (walls: metres on the face; glass: metres in its room; doors, fascias,
  // awnings: 0..1), win (glass: [storey, bay, room width, kind]; fascia: [sign, width, height, year built]; door: [kind,
  // year built, width, height]; shutter and awning: [paint, ...])
  function detailMaterial({ lifeBuf, fire = null }) {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    const mbA = attribute('mb', 'float'), id = floor(mbA.div(32).add(0.001)), mat = floor(mbA.sub(id.mul(32)).add(0.5));
    const life = vertexStage(lifeBuf.element(int(id)));
    const born = life.x, died = life.y, style = life.z, fh = max(life.w, 2.4);
    const alive = step(born, U.year).mul(step(U.year, died.sub(0.001)));
    m.positionNode = (fire ? fire.position(id, mat, positionLocal) : positionLocal).mul(alive);
    const wIdx = floor(style.mod(16)), rIdx = floor(style.div(16)).mod(16), winK = floor(style.div(256)).mod(16), use = floor(style.div(4096));
    const uvv = attribute('uv', 'vec2'), u = uvv.x, v = uvv.y, W = attribute('win', 'vec4');
    const N = normalWorld, P = positionWorld;
    const dist = length(cameraPosition.sub(P)), near = smoothstep(260, 40, dist);
    const age = clamp(U.year.sub(born).div(160), 0, 1);
    const n1 = mx_noise_float(P.mul(0.35)), n2 = mx_noise_float(P.mul(vec3(1.6, 0.18, 1.6))), n3 = mx_noise_float(P.mul(3.1));
    const h1 = hash(id.mul(0.37).add(1.3)), h2 = hash(id.mul(0.711).add(3.1)), h4 = hash(id.mul(2.91).add(0.7));
    const wallC = wallColour({ id, wIdx, u, v, fh, near, n1 });
    const Vd = normalize(P.sub(cameraPosition)), R = reflect(Vd, N), fres = pow(float(1).sub(abs(dot(Vd, N))), 4).mul(0.8).add(0.12);
    const refl = skyRefl(R);

    // ---- glass: the room behind (interior mapping) and the sky in front
    const isGlass = mat.equal(2).or(mat.equal(4));
    const kind = floor(W.w.add(0.5)), lvl = W.x, col = W.y, roomW = max(W.z, 0.6), roomH = select(mat.equal(4), fh.mul(0.8), fh), depth = select(use.equal(2), float(7), select(mat.equal(4), float(5), float(4.2)));
    // the room's frame: x along the wall (T), y up, z into the room (-N)
    const T = vec3(N.z.negate(), 0, N.x), rd = vec3(dot(Vd, T), Vd.y, dot(Vd, N).negate()), ro = vec3(u.clamp(0.01, roomW.sub(0.01)), v.clamp(0.01, roomH.sub(0.01)), 0);
    const tx = select(rd.x.greaterThan(0), roomW.sub(ro.x), ro.x.negate()).div(rd.x.add(sign(rd.x).mul(1e-4)).add(1e-5));
    const ty = select(rd.y.greaterThan(0), roomH.sub(ro.y), ro.y.negate()).div(rd.y.add(sign(rd.y).mul(1e-4)).add(1e-5));
    const tz = depth.div(rd.z.max(1e-3));
    const tHit = min(min(tx, ty), tz), hit = ro.add(rd.mul(tHit));
    const onBack = step(tz, min(tx, ty)), onFloor = step(ty, min(tx, tz)).mul(step(rd.y, 0)), onCeil = step(ty, min(tx, tz)).mul(step(0, rd.y));
    const rh = hash(id.mul(3.7).add(lvl.mul(11.3)).add(col.mul(5.9)));
    const wallpaper = mix(mix(vec3(0.72, 0.66, 0.55), vec3(0.55, 0.6, 0.58), step(0.5, rh)), vec3(0.78, 0.74, 0.7), step(0.8, rh));
    let room = wallpaper.mul(select(onBack.greaterThan(0.5), float(0.85), float(1)));
    room = select(onFloor.greaterThan(0.5), mix(vec3(0.36, 0.24, 0.14), vec3(0.3, 0.28, 0.26), step(0.6, rh)).mul(hash(floor(hit.x.mul(4)).add(id)).mul(0.15).add(0.85)), room);
    room = select(onCeil.greaterThan(0.5), vec3(0.88, 0.86, 0.82), room);
    // a piece of furniture against the back wall, and the shop's shelves
    const furn = onBack.mul(step(abs(hit.x.sub(roomW.mul(rh.mul(0.4).add(0.3)))), roomW.mul(0.18))).mul(step(hit.y, roomH.mul(select(mat.equal(4), float(0.75), float(0.42)))));
    room = mix(room, select(mat.equal(4), vec3(0.5, 0.35, 0.2).mul(step(0.5, fract(hit.y.mul(2.2))).mul(0.5).add(0.5)), vec3(0.28, 0.18, 0.1)), furn);
    // the light in the room: a lamp near the ceiling's middle (at night when lit), the day's light from the window
    const lampP = vec3(roomW.mul(0.5), roomH.mul(0.92), depth.mul(0.45)), ld = length(hit.sub(lampP)), lamp = float(1).div(ld.mul(ld).mul(0.12).add(1));
    const litRoom = select(mat.equal(4), float(1).sub(smoothstep(21, 22.5, U.tod)).mul(0.9).add(0.1), litAt(id, use, lvl, col)).mul(U.night).mul(eraLight());
    const dayLight = float(1).sub(U.night).mul(select(mat.equal(4), float(0.16), float(0.07))).mul(exp(hit.z.mul(-0.22)).mul(0.6).add(0.4));
    const roomLight = room.mul(dayLight.add(lightOf(id, use, lvl, col).mul(litRoom).mul(lamp).mul(select(mat.equal(4), float(0.9), float(1.3)))));
    // curtains at the sides of house windows; net curtains on some
    const curt = select(use.equal(0).and(mat.equal(2)), smoothstep(0.22, 0.12, abs(u.div(roomW).sub(0.5)).sub(0.28)).mul(step(0.4, rh)), float(0));
    const curtC = mix(vec3(0.5, 0.12, 0.1), vec3(0.75, 0.7, 0.55), step(0.7, rh)).mul(dayLight.add(lightOf(id, use, lvl, col).mul(litRoom).mul(0.8)));
    const inside = mix(roomLight, curtC, curt);
    // leaded lights on medieval glass: a lattice of diamonds
    const lead = select(born.lessThan(1680).and(winK.equal(0)), smoothstep(0.06, 0.0, abs(fract(u.add(v).mul(5)).sub(0.5)).min(abs(fract(u.sub(v).mul(5)).sub(0.5)))), float(0)).mul(near);
    // (no room behind: a fanlight or a dormer, lit from inside at night; a balcony's glass front, never lit)
    const noRoom = kind.greaterThanEqual(3);
    // (the page's environment, sky and lit ground, gives the glass its reflection: the room is what shows through it)
    const glassEm = select(noRoom, vec3(0.006, 0.007, 0.008).add(vec3(1.0, 0.8, 0.5).mul(U.night).mul(0.4).mul(eraLight()).mul(select(kind.equal(3), float(1), float(0)))), inside).mul(float(1).sub(fres)).mul(float(1).sub(lead.mul(0.8)));

    // ---- doors: panels by kind, glazed shop doors, plank loading doors
    const dk = floor(W.x.add(0.5)), dpaint = PAINTC.element(int(floor(h4.mul(8))));
    const pu = u, pv = v, panelX = abs(fract(pu.mul(2)).sub(0.5)), panelY = abs(fract(pv.mul(3)).sub(0.5));
    const panel = smoothstep(0.38, 0.42, panelX).max(smoothstep(0.4, 0.44, panelY)).mul(near);
    let doorC = dpaint.mul(float(1).sub(panel.mul(0.35)));
    doorC = select(dk.equal(4), vec3(0.32, 0.22, 0.13).mul(step(0.5, fract(pu.mul(10))).mul(0.15).add(0.85)), doorC);
    doorC = select(dk.equal(3), vec3(0.28, 0.17, 0.09).mul(n3.mul(0.1).add(0.9)), doorC);
    doorC = select(dk.equal(5), vec3(0.03), doorC);
    const knob = smoothstep(0.05, 0.03, length(vec2(pu.sub(0.82).mul(1), pv.sub(0.47).mul(2.2)))).mul(select(dk.lessThan(3), float(1), float(0)));
    doorC = mix(doorC, vec3(0.75, 0.62, 0.3), knob);

    // ---- fascias: the sign (atlas cell by sign index; the era's style chosen by the year built in the page's atlas)
    let fasC = PAINTC.element(int(floor(h1.mul(4)))).mul(0.9);
    let fasE = vec3(0);
    if (signs) {
      const si = W.x.mod(24), era = select(W.w.lessThan(1900), float(0), select(W.w.lessThan(1950), float(1), float(2)));
      const cellU = si.mod(4), cellV = floor(si.div(4)).add(era.mul(6));
      // the lettering keeps its shape: the cell (8:1) spans the board's height, centred; the board's colour either side
      const su = u.sub(0.5).mul(W.y).div(W.z.max(0.1).mul(8)).add(0.5);
      const st = texture(signs, vec2(su.clamp(0.01, 0.99).add(cellU).div(4), float(1).sub(float(1).sub(v.clamp(0.02, 0.98)).add(cellV).div(18))));
      fasC = st.rgb;
      fasE = st.rgb.mul(select(W.w.greaterThanEqual(1950), float(1.4), float(0.15))).mul(U.night).mul(float(1).sub(smoothstep(22, 23.5, U.tod)).mul(0.8).add(0.2));
    }

    // ---- everything else by its material
    const paintC = PAINTC.element(int(floor(h1.mul(8))));
    const frameC = select(born.lessThan(1680), vec3(0.18, 0.12, 0.08), select(born.greaterThanEqual(1945), select(winK.greaterThanEqual(3), vec3(0.16, 0.17, 0.18), vec3(0.9, 0.9, 0.88)), select(use.equal(1).or(use.equal(6)).and(v.lessThan(fh.mul(0.99))), paintC, vec3(0.88, 0.87, 0.83))));
    const trimC = select(wIdx.equal(2).or(wIdx.equal(9)), vec3(0.76, 0.72, 0.64), select(wIdx.equal(3).or(wIdx.equal(6)), wallC.mul(1.06).min(vec3(0.95)), vec3(0.7, 0.66, 0.58))).mul(n1.mul(0.06).add(0.97));
    const [roofC, tilt] = roofLook({ rIdx, id, age, near, n1, n2, N });
    const stone = vec3(0.5, 0.48, 0.44).mul(n3.mul(0.08).add(0.95));
    const awnC = mix(PAINTC.element(int(floor(W.x))), vec3(0.9, 0.88, 0.8), step(0.5, fract(u.mul(1.6))));
    let c = wallC;
    c = select(mat.equal(27), wallC.mul(0.82), c);                                   // reveals: the wall turning in, a little shaded
    c = select(mat.equal(25), wallC, c);
    c = select(mat.equal(8), wallC.mul(0.92), c);
    c = select(mat.equal(1), frameC, c);
    c = select(mat.equal(3), trimC, c);
    c = select(mat.equal(5), PAINTC.element(int(floor(W.x))).mul(smoothstep(0.0, 0.04, abs(fract(v.mul(4)).sub(0.5))).mul(0.25).add(0.75)), c);
    c = select(mat.equal(6), fasC, c);
    c = select(mat.equal(7), roofC, c);
    c = select(mat.equal(11), roofC.mul(0.8), c);
    c = select(mat.equal(9), vec3(0.4, 0.41, 0.42), c);
    c = select(mat.equal(10), doorC, c);
    c = select(mat.equal(12), select(born.lessThan(1950), vec3(0.08, 0.08, 0.085), vec3(0.42, 0.43, 0.44)), c);
    c = select(mat.equal(13), vec3(0.55, 0.27, 0.15).mul(n3.mul(0.1).add(0.95)), c);
    c = select(mat.equal(15), vec3(0.5, 0.49, 0.46).mul(n1.mul(0.1).add(0.95)), c);
    c = select(mat.equal(16), stone, c);
    c = select(mat.equal(29), stackColour(use, wIdx, wallC, n3), c);   // (stacks: the economy's works and every house's)
    c = select(mat.equal(17), vec3(0.6, 0.62, 0.64), c);
    c = select(mat.equal(18), vec3(0.06, 0.06, 0.065), c);
    c = select(mat.equal(20), vec3(0.17, 0.11, 0.07).mul(n3.mul(0.12).add(0.94)), c);
    c = select(mat.equal(26), awnC, c);
    // glass: dark clear panes (factory lights a little grimy) under the environment's Fresnel reflection; curtain walls
    // coated, grey-blue, their rooms seen less by day
    const coated = winK.equal(4).and(mat.equal(2));
    c = select(isGlass, select(coated, vec3(0.17, 0.21, 0.26).mul(hash(id.add(lvl.mul(0.37))).mul(0.18).add(0.91)), select(winK.equal(5), vec3(0.06, 0.065, 0.06), vec3(0.025, 0.028, 0.032))), c);
    // weathering: grime at the foot of walls and under sills, with age
    const isWall = mat.equal(0).or(mat.equal(25)).or(mat.equal(27)).or(mat.equal(8));
    const grime = smoothstep(2.5, 0.0, v).mul(0.2).add(smoothstep(0.55, 0.95, n2.mul(0.5).add(0.5)).mul(0.08)).mul(age.mul(0.8).add(0.2));
    c = c.mul(float(1).sub(grime.mul(select(isWall, float(1), float(0.3)))));
    m.colorNode = c;
    m.normalNode = transformNormalToView(normalize(N.add(select(mat.equal(7), tilt, vec3(0)))));
    m.roughnessNode = select(isGlass, float(0.03).add(lead.mul(0.3)), select(mat.equal(12).or(mat.equal(17)).or(mat.equal(18)), float(0.4), select(mat.equal(10).or(mat.equal(1)), float(0.55), float(0.88))));
    m.metalnessNode = select(mat.equal(12).or(mat.equal(17)).or(mat.equal(18)), float(0.6), select(isGlass.and(winK.equal(4)).and(mat.equal(2)), float(0.25), float(0)));
    m.emissiveNode = select(isGlass, glassEm.mul(select(winK.equal(4).and(mat.equal(2)), mix(float(0.35), float(1), U.night), float(1))), vec3(0)).add(select(mat.equal(6), fasE, vec3(0))).add(select(isWall.or(mat.equal(3)), floodlit(use, winK, v, c), vec3(0)));
    if (fire) { const f = fire.surface({ id, c, em: m.emissiveNode, glass: select(isGlass, float(1), float(0)), wall: select(isWall, float(1), float(0)) }); m.colorNode = f.c; m.emissiveNode = f.em; }
    return m;
  }

  // ---------------------------------------------------------------- streets
  // per vertex: road (kind, built, until, paved), uv (u along in m, v across 0..1); kerbs and pavements are separate
  // ribbons with kind 9 (pavement) and 10 (kerb face)
  function roadMaterial() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const Rd = attribute('road', 'vec4'), kind = floor(Rd.x.add(0.5)), built = Rd.y, until = Rd.z, paved = Rd.w;
    const alive = step(built, U.year).mul(step(U.year, until.sub(0.001)));
    // lifted a little more the further away, so the terrain's coarser distant levels of detail never hide a street
    const camD = length(cameraPosition.sub(positionLocal));
    m.positionNode = positionLocal.add(vec3(0, clamp(camD.mul(0.0025).sub(0.5), 0, 9), 0)).mul(alive);
    const uvv = attribute('uv', 'vec2'), u = uvv.x, v = uvv.y, P = positionWorld;
    const dist = length(cameraPosition.sub(P)), near = smoothstep(400, 60, dist);
    const n1 = mx_noise_float(P.mul(0.3)), n2 = mx_noise_float(P.mul(2.2));
    const isPave = kind.equal(9), isKerb = kind.equal(10);
    const asphaltYear = select(kind.greaterThanEqual(3), float(1950), float(1925));
    const old = attribute('roadOld', 'float');   // old-town streets keep their setts
    const surface = select(U.year.lessThan(paved), int(0), select(U.year.greaterThanEqual(asphaltYear).and(old.lessThan(0.5)), int(2), int(1)));
    const dirt = mix(vec3(0.3, 0.26, 0.19), vec3(0.24, 0.21, 0.16), smoothstep(0.3, 0.7, n1.mul(0.5).add(0.5))).mul(smoothstep(0.0, 0.25, abs(v.sub(0.5))).mul(0.15).add(0.88));
    const setts = vec3(0.3, 0.29, 0.27).mul(hash(floor(u.div(0.6)).add(floor(v.mul(10)).mul(17.3))).mul(0.25).add(0.82)).mul(float(1).sub(smoothstep(0.1, 0.0, fract(u.div(0.6))).mul(near).mul(0.35)));
    let asphalt = vec3(0.13, 0.13, 0.135).add(n2.mul(0.02)).add(n1.mul(0.03));
    const RWm = attribute('roadW', 'float'), acr = v.sub(0.5).mul(RWm), aw = fwidth(acr).max(0.02);
    const line = (at, w) => smoothstep(w.add(aw), w.sub(aw).max(0), abs(acr.sub(at)));
    const dashOn = step(fract(u.div(12)), 0.42);
    const dash = line(float(0), float(0.08)).mul(dashOn).mul(select(kind.equal(2), float(1), float(0)));
    const hw2 = RWm.mul(0.5);
    const edges = max(line(hw2.sub(0.6), float(0.1)), line(hw2.negate().add(0.6), float(0.1))).add(max(max(line(float(3.7), float(0.07)), line(float(-3.7), float(0.07))), line(float(0), float(0.1))).mul(dashOn)).mul(select(kind.equal(3), float(1), float(0)));
    asphalt = mix(asphalt, vec3(0.75, 0.74, 0.7), max(dash, edges).mul(0.9).mul(smoothstep(700, 160, dist)).mul(step(1, RWm)));
    let c = select(surface.equal(0), dirt, select(surface.equal(1), setts, asphalt));
    c = select(isPave, select(U.year.lessThan(1900), vec3(0.32, 0.31, 0.28), vec3(0.36, 0.355, 0.34)).mul(hash(floor(u.div(0.9)).add(floor(v.mul(4)).mul(9.7))).mul(0.12).add(0.92)), c);
    c = select(isKerb, vec3(0.44, 0.43, 0.41), c);
    c = select(kind.equal(11), mix(vec3(0.16, 0.26, 0.08), vec3(0.22, 0.32, 0.1), n1.mul(0.5).add(0.5)), c);
    // the old town's ground: cobbles laid between the houses (uv = world x, z), worn smoother where the streets run
    const cob = P.xz.div(0.32), cc = floor(cob.add(vec2(floor(cob.y).mul(0.5), 0))), cf = fract(cob.add(vec2(floor(cob.y).mul(0.5), 0)));
    const cobble = vec3(0.33, 0.31, 0.28).mul(hash(cc.x.add(cc.y.mul(71.3))).mul(0.3).add(0.78)).mul(float(1).sub(smoothstep(0.34, 0.5, max(abs(cf.x.sub(0.5)), abs(cf.y.sub(0.5)))).mul(near).mul(0.45))).mul(n1.mul(0.08).add(0.96));
    c = select(kind.equal(12), select(U.year.lessThan(paved), dirt.mul(0.95), cobble), c);
    m.colorNode = c;
    m.roughnessNode = select(surface.equal(2), float(0.75), float(0.92));
    // ---- the streets at night: what draws a city from the air. Lamps by era: oil lanterns, gas (from 1840), electric
    // (1915), sodium's orange (1965), white LEDs (2012); pools under them every 32 m, brighter and closer on main roads and
    // highways; far off each street's mean light, so a street reads as a line of light, not a row of dots
    const yr = U.year, lampOn = step(1700, yr).mul(smoothstep(1700, 1840, yr).mul(0.35).add(smoothstep(1840, 1920, yr).mul(0.65)));
    const lampC = lampColour(yr, P.xz);
    const isStreet = kind.greaterThanEqual(1).and(kind.lessThan(9));
    const spacing = select(kind.greaterThanEqual(2), float(28), float(36));
    const s = fract(u.div(spacing)).sub(0.5).mul(spacing), side = step(0.5, fract(floor(u.div(spacing)).mul(0.5))), across = abs(v.sub(select(kind.greaterThanEqual(2), float(0.5), side))).mul(RWm);
    const poolNear = exp(s.mul(s).add(across.mul(across)).mul(select(kind.greaterThanEqual(2), float(-0.012), float(-0.022))));
    // (within 250 m the pools are nightlights.js's, soft and under the plan's own lamps: here only a little general light;
    // further out this term's pools, then each street's mean light so a street reads as a line of light)
    const pool = mix(mix(float(0.05), poolNear, smoothstep(220, 320, dist)), float(0.38), smoothstep(320, 800, dist));
    const strength = select(isStreet, select(old.greaterThan(0.5), float(0.2), select(kind.equal(3), float(0.55), select(kind.equal(2), float(0.45), float(0.24)))), select(kind.equal(12), float(0.16), float(0)));
    let night = lampC.mul(pool).mul(U.night).mul(lampOn).mul(strength);
    // ---- traffic's lights on the main roads and highways from the 1920s: headlights one way, tail lights the other,
    // moving with the traffic, more at the evening's rush and few late at night
    const rush = smoothstep(16, 18, U.tod).mul(float(1).sub(smoothstep(19.5, 22, U.tod))).mul(0.7).add(0.3).mul(float(1).sub(smoothstep(23, 24, U.tod).mul(0.7))).mul(select(U.tod.lessThan(5), float(0.25), float(1)));
    const carsOn = select(kind.greaterThanEqual(2).and(isStreet), smoothstep(1920, 1960, yr), float(0)).mul(U.night);
    const lane = step(0.5, v), dir = lane.mul(2).sub(1), speed = select(kind.equal(3), float(24), float(11));
    const along = u.sub(time.mul(speed).mul(dir)), cell = floor(along.div(9)), inCell = fract(along.div(9));
    const car = step(hash(cell.add(lane.mul(31.7)).add(floor(u.div(400)).mul(3.1))), rush.mul(select(kind.equal(3), float(0.55), float(0.35)))).mul(smoothstep(0.0, 0.08, inCell)).mul(smoothstep(0.5, 0.36, inCell));
    const laneMid = abs(v.sub(select(lane.greaterThan(0.5), float(0.72), float(0.28)))).mul(RWm);
    const streak = car.mul(smoothstep(1.6, 0.4, laneMid));
    const carFar = rush.mul(select(kind.equal(3), float(0.55), float(0.35))).mul(0.4).mul(smoothstep(1.6, 0.4, laneMid));
    const traffic = mix(streak, carFar, smoothstep(300, 900, dist)).mul(carsOn);
    night = night.add(mix(vec3(1.0, 0.92, 0.75).mul(0.9), vec3(1.0, 0.08, 0.04).mul(0.7), lane).mul(traffic));
    m.emissiveNode = night;
    return m;
  }
  return { U, buildingMaterial, detailMaterial, roadMaterial };
}
