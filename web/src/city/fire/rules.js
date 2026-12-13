// The fire's rules and services by era (no imports: the worker, the page, the tests and the other modules read it).
//   - the great fire: when it starts (story time), its weather by the hour;
//   - fireRules(year): the building rules that follow it (no timber walls, no thatch, wider streets, a building line;
//     later hydrants and sprinklers), which growth obeys from then on;
//   - serviceAt(year): who answers a fire: bucket chains, parish engines, horse-drawn steam pumps, motor engines, a modern
//     brigade; how much water each brings, how fast they come and how long a fire burns before anyone knows;
//   - the materials a Polis building is made of, as Daedala's urbanfire knows them.

// Polis styles (Daedala's WALL and ROOFS indices) -> urbanfire's walls and roofs
export const WALL_NAMES = ['stone', 'timber', 'brick', 'stucco', 'concrete', 'glass', 'render', 'metal', 'sandstone', 'darkbrick'];
export const ROOF_NAMES = ['thatch', 'tile', 'slate', 'metal', 'flat', 'green', 'copper', 'glass'];
const WALL_FIRE = { stone: 'stone', timber: 'halftimber', brick: 'brick', stucco: 'brick', concrete: 'concrete', glass: 'glass', render: 'brick', metal: 'metal', sandstone: 'stone', darkbrick: 'brick' };
const ROOF_FIRE = { thatch: 'thatch', tile: 'tile', slate: 'slate', metal: 'metal', flat: 'flat', green: 'flat', copper: 'metal', glass: 'flat' };
export const wallOf = style => WALL_NAMES[(style ?? 0) & 15] ?? 'stone';
export const roofOf = style => ROOF_NAMES[((style ?? 0) >> 4) & 15] ?? 'tile';
export const fireWall = style => WALL_FIRE[wallOf(style)] ?? 'brick';
export const fireRoof = style => ROOF_FIRE[roofOf(style)] ?? 'tile';
// a style with its wall or roof changed (styles are wall + 16 roof + 256 windows)
export const withWall = (style, w) => (style & ~15) | WALL_NAMES.indexOf(w);
export const withRoof = (style, r) => (style & ~(15 << 4)) | (ROOF_NAMES.indexOf(r) << 4);

// The great fire: a dry late summer, a gale off the land; it starts in a bakery a little after one in the morning
export const GREAT_FIRE = {
  year: 1690, day: 248, hour: 1.2,   // day of the year (early September), local hour
  // the weather by hours since it started: [hour, wind speed m/s, turn of the wind from the region's prevailing (degrees)]
  weather: [[0, 5.5, 0], [5, 6, -4], [9, 8.5, -8], [18, 8, 4], [28, 6, 18], [40, 4, 35], [52, 2.5, 50], [70, 1.5, 60]],
  // bucket chains form this long after it starts; the firebreak is ordered this long after (hours), pulled down over `pulling`
  chainsAfter: 0.35, firebreakAt: 2.8, pulling: 1.6, breakAhead: [80, 150],
  cleared: [1690.85, 1691.55],   // ruins cleared (years)
  rebuild: [1691.6, 1712],       // new houses go up
};
export const SECONDS_PER_YEAR = 365.25 * 86400;
export const greatStartYear = () => GREAT_FIRE.year + (GREAT_FIRE.day + GREAT_FIRE.hour / 24) / 365.25;

// The rules after the great fire (and their later additions). null before it.
export function fireRules(year) {
  if (year < GREAT_FIRE.year + 1.5) return null;
  return {
    from: GREAT_FIRE.year + 1.5,
    walls: ['stone', 'brick', 'stucco', 'concrete', 'glass', 'render', 'metal', 'sandstone', 'darkbrick'],
    roofs: ['tile', 'slate', 'metal', 'flat', 'green', 'copper', 'glass'],
    minStreetWidth: 9, buildingLine: 1.6, partyWalls: 'masonry',
    hydrants: year >= 1870, sprinklers: year >= 1975,
  };
}
// a style made to obey the rules of its year (timber walls become brick, thatch becomes tile)
export function obey(style, year) {
  const r = fireRules(year); if (!r) return style;
  let s = style;
  if (!r.walls.includes(wallOf(s))) s = withWall(s, 'brick');
  if (!r.roofs.includes(roofOf(s))) s = withRoof(s, 'tile');
  return s;
}

// Who answers a fire, by year. flow: L/s each unit puts on the fire; units: how many come from each station (bucket
// chains: how many form); speed: m/s through the streets; turnout: s from the alarm to leaving; detect: s from the start
// until someone raises the alarm; target: the response time (s); travel: the share of it for the drive, which stations
// are sited by (NFPA 1710 asks four minutes of the first engine today); bell: what they sound like.
export const SERVICES = [
  { kind: 'buckets', from: -Infinity, label: 'Bucket chains', flow: 0.6, units: 5, speed: 1.4, turnout: 600, detect: 1200, target: 900, bell: 'church' },
  { kind: 'parish', from: 1700, label: 'Parish and insurance engines', flow: 5, units: 1, speed: 2.4, turnout: 420, detect: 900, target: 900, bell: 'hand' },
  { kind: 'steam', from: 1845, label: 'Steam fire engines', flow: 35, units: 1, speed: 4.5, turnout: 120, detect: 480, target: 480, travel: 360, bell: 'gong' },
  { kind: 'motor', from: 1908, label: 'Motor fire engines', flow: 45, units: 2, speed: 9, turnout: 60, detect: 300, target: 360, travel: 300, bell: 'mechanical' },
  { kind: 'modern', from: 1966, label: 'Fire and rescue', flow: 60, units: 2, speed: 11, turnout: 60, detect: 120, target: 420, travel: 240, bell: 'electronic' },
];
export function serviceAt(year) { let s = SERVICES[0]; for (const v of SERVICES) if (year >= v.from) s = v; return s; }
// how many stations each era's city keeps (beyond the parish engines at the churches)
export const STATIONS_PER_ERA = { steam: [1, 3], motor: [2, 5], modern: [3, 7] };

// Contents by use for urbanfire (its FUEL keys)
export const useOf = b => (b.type === 'shed' ? (b.factory ? 'industry' : 'warehouse') : b.use === 'industry' ? 'industry' : b.use === 'office' ? 'office' : b.use === 'shop' ? 'shop' : b.use === 'civic' ? 'civic' : 'home');
// sprinklers: big buildings put up after the rules ask for them
export const sprinkled = b => b.born >= 1975 && (b.type === 'tower' || b.use === 'office' || b.use === 'shop' || (b.storeys ?? 0) >= 6 || b.type === 'shed');
