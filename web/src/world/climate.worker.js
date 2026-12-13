// Deep time's climate updates off the page's thread (world/climatefields.js): init with the world (its arrays copied) and
// the starting heights -> the first erodibility; then each update (heights, sea level) -> the rain and the erodibility.
import { climateFields } from './climatefields.js';
import { erodibility, rockParts } from './seed.js';
let world = null;
onmessage = ({ data }) => {
  if (data.type === 'init') {
    world = data.world; world.rockParts = rockParts(world);
    const er = erodibility(world, data.height, new Float32Array(data.height.length));
    postMessage({ type: 'init', id: data.id, er }, [er.buffer]);
  } else if (data.type === 'update') {
    const r = climateFields(world, data.h, data.sea);
    postMessage({ type: 'update', id: data.id, rel: r.rel, er: r.er }, [r.rel.buffer, r.er.buffer]);
  }
};
