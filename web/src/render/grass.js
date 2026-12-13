// Grass near the camera: Daedala's nodes/grass (clumps of blades on lattices fixed in the world, placed on the GPU, bending
// in the wind), rooted on the terrain as drawn, where the land is grass: meadows, grassland, pasture, lawns, the sparse grass
// of heath and open woods; none on water, streets, yards, squares, under buildings, on rock, sand or snow, nor on ploughed
// fields. Their colour follows the ground's own rules (the grass's colour, drier or greener by region, a meadow's or a
// lawn's), so they melt into the ground's texture where they end. Drawn only within a few dozen metres of the ground.
import { float, vec2, vec3, vec4, mix, smoothstep, select, max, clamp, texture, Fn } from 'three/tsl';
import { createGrass } from 'daedala/nodes/grass';

export function createGroundGrass(renderer, { terrain, textures, noise }) {
  const T = terrain.grassFields;   // compute-safe samplers of the terrain's own buffers, each reading only its own
  const n4 = (p, size) => texture(noise, p.div(size * noise.userData.cells)).level(0).mul(2).sub(1);
  const a = textures.avg.grass, grassC = vec3(a.r * 0.78, a.g, a.b * 0.6).mul(0.8);
  // where it grows: the grassy biomes (marsh's sedges, meadows, grassland, alpine turf, heath's sparse grass, open woods),
  // the city's pasture, gardens and parks; thinner under trees and on slopes; none where streets, yards, squares, buildings
  // or ploughed fields are, on water or in a river's bed, nor on the town's levelled ground outside its gardens
  const dens = Fn(([p]) => {
    const b = T.biome(p), veg = T.veg(p), cover = T.cover(p), is = c => select(b.equal(c), float(1), float(0)), cv = c => select(cover.equal(c), float(1), float(0));
    const wild = is(3).add(is(9)).add(is(2).mul(0.7)).add(is(10).mul(0.6)).add(is(8).mul(0.35)).add(is(4).add(is(5)).add(is(6)).add(is(7)).mul(float(1).sub(veg).mul(0.9).add(0.1)));
    const town = cv(3).add(cv(5)), built = cv(4).add(cv(6)).add(cv(7)).add(cv(8)).add(cv(1));
    const d = max(wild, max(town, cv(2))).mul(float(1).sub(built)).mul(float(1).sub(veg.mul(0.6))).mul(smoothstep(0.9, 0.45, T.slope(p))).mul(float(1).sub(T.wet(p)))
      .mul(smoothstep(0.5, 2.5, T.bank(p))).mul(float(1).sub(smoothstep(0.5, 0.8, T.edit(p)).mul(float(1).sub(town)))).mul(smoothstep(-0.4, 0.2, n4(p.add(vec2(517, 211)), 11).z).mul(0.35).add(0.65));
    return clamp(d, 0, 1).mul(T.inside(p));
  });
  // the colour: the grass's own, drier or greener by region, mottled; a meadow's hay-green; a pasture's or a lawn's green
  const colour = Fn(([p]) => {
    const b = T.biome(p), cover = T.cover(p), veg = T.veg(p), nE = n4(p.add(vec2(-7700, 3300)), 800), nB = n4(p.add(vec2(517, 211)), 11), nA = n4(p, 3.5);
    const town = select(cover.equal(3).or(cover.equal(5)), float(1), float(0)), pasture = select(cover.equal(2), float(1), float(0));
    const dry = smoothstep(-0.2, 0.5, nE.x).mul(smoothstep(1800, 700, T.rain(p).mul(3000)));
    let c = grassC.mul(mix(vec3(1), vec3(1.18, 1.08, 0.78), dry.mul(0.55))).mul(nB.x.mul(0.1).add(1)).mul(nA.y.mul(0.08).add(1));
    c = mix(c, mix(vec3(0.27, 0.4, 0.14), vec3(0.55, 0.5, 0.27), smoothstep(-0.1, 0.5, nE.y)), select(b.equal(3), float(0.35), float(0)).mul(smoothstep(0.35, 0.05, veg)));
    c = mix(c, vec3(0.2, 0.36, 0.11), pasture.mul(0.92));
    return mix(c, vec3(0.2, 0.34, 0.11).mul(nB.w.mul(0.1).add(1)), town.mul(0.75));
  });
  const heightAt = p => { const cover = T.cover(p), town = select(cover.equal(3).or(cover.equal(5)), float(1), float(0)), meadow = select(T.biome(p).equal(3), float(1), float(0)), pasture = select(cover.equal(2), float(1), float(0));
    return mix(mix(mix(float(0.32), float(0.55), meadow), float(0.22), pasture), float(0.09), town).mul(n4(p.add(vec2(91, 37)), 6).x.mul(0.25).add(1)); };
  const g = createGrass(renderer, {
    ground: p => terrain.heightNode(p), density: p => dens(p), color: p => colour(p), height: heightAt,
    rings: [{ to: 13, spacing: 0.24, blades: 7 }, { to: 32, spacing: 0.6, blades: 4 }], blades: 7, seed: 11, width: 0.011, spread: 0.24, root: 0.3,
  });
  let on = false;
  return {
    group: g.group, U: g.U,
    // (only near the ground: above 60 m the blades are below a pixel and the ground's texture is the grass)
    update(camera, above) {
      const want = above < 60; if (want !== on) { on = want; g.group.visible = on; }
      if (on) g.update(camera);
    },
    refresh(camera) { if (on) g.update(camera, true); },
  };
}
