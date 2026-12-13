// Polis's economy as data: the kinds of site through the eras (what each makes from what, how big, how many hands, what
// it needs and where it may stand), the town's demand for each good by year (from its people, its building and its
// trade), and what becomes of a site when it closes. The mechanism is Daedala's (daedala/city runEconomy); this file is
// only the city's own numbers. Tonnes a day throughout.
//
// Candidates carry tags: wild (open country, out of town), river (a bank with fast water), town (the old town's lots),
// works (the grid's industrial lots), quay (works lots on the quays), estate (the modern edge's open blocks), shore (the
// harbour's shore, for a shipyard), riverdown (the river below the town: tanneries, dyeworks).
// Access values (0..1) a candidate may carry: timber, stone, ore, clay (the resources there), power (fast water), water
// (a river or the sea beside it), road (old roads and main streets), rail, port, highway, labour (people within reach),
// downwind (the town's smoke blows away from it), flat, footfall.

export const KINDS = {
  // ---------------------------------------------------------------- extraction, 1100-1650 and on
  logging:    { make: 'logs', cap: 6, from: 1080, to: 1910, jobs: 12, place: 'wild', resource: 'timber', reserve: 260000, minResource: 0.45, weights: { timber: 4, water: 1.5, road: 1, labour: 0.5 }, spacing: 700, power: 'hand', maxSites: 8 },
  charcoal:   { make: 'charcoal', cap: 1.2, use: { logs: 4.5 }, from: 1100, to: 1790, jobs: 5, place: 'wild', resource: 'timber', minResource: 0.4, weights: { timber: 4, road: 0.5 }, spacing: 500, power: 'hand' },
  quarry:     { make: 'stone', cap: 18, from: 1150, to: 1975, jobs: 20, place: 'wild', resource: 'stone', reserve: 1400000, minResource: 0.35, weights: { stone: 4, road: 1.5, labour: 1, rail: 0.5 }, spacing: 900, power: 'hand' },
  mine:       { make: 'ore', cap: 2.5, from: 1240, to: 1870, jobs: 25, place: 'wild', resource: 'ore', reserve: 220000, minResource: 0.18, weights: { ore: 5, road: 1, water: 0.5 }, spacing: 500, power: 'water' },
  deepmine:   { make: 'ore', cap: 30, from: 1860, to: 1975, jobs: 650, place: 'wild', resource: 'ore', reserve: 2600000, minResource: 0.18, weights: { ore: 5, rail: 2, labour: 1 }, spacing: 900, power: 'steam', maxSites: 2 },
  fishery:    { make: 'fish', cap: 20, from: 1100, jobs: 40, place: 'wharf', weights: { port: 4, labour: 1 }, power: 'hand', maxSites: 2 },
  // ---------------------------------------------------------------- processing in the walled town and by the water
  sawpit:     { make: 'timber', cap: 2.2, use: { logs: 1.7 }, from: 1100, to: 1660, jobs: 6, place: 'town', weights: { road: 1, water: 1, labour: 1 }, power: 'hand' },
  watermill:  { make: 'flour', cap: 3, use: { grain: 1.35 }, from: 1080, to: 1890, jobs: 5, place: 'river', weights: { power: 4, labour: 1.5, road: 1 }, spacing: 250, power: 'water', maxSites: 6 },
  weaver:     { make: 'cloth', cap: 0.3, use: { wool: 1.1 }, from: 1300, to: 1800, jobs: 10, place: 'town', weights: { labour: 2, footfall: 0.5 }, power: 'hand' },
  tannery:    { make: 'leather', cap: 0.8, use: { hides: 2.2 }, from: 1200, to: 1905, jobs: 18, place: 'riverdown', weights: { water: 3, downwind: 2, labour: 1 }, spacing: 120, power: 'hand' },
  smithy:     { make: 'iron', cap: 0.35, use: { ore: 2.4, charcoal: 2.2 }, from: 1250, to: 1800, jobs: 8, place: 'river', weights: { power: 3, ore: 1, labour: 1 }, spacing: 300, power: 'water' },
  alehouse:   { make: 'beer', cap: 1.6, use: { grain: 0.3 }, from: 1250, to: 1840, jobs: 6, place: 'town', weights: { footfall: 2, water: 1, labour: 1 }, power: 'hand' },
  // ---------------------------------------------------------------- early industry, 1650-1880
  sawmill:    { make: 'timber', cap: 14, use: { logs: 1.5 }, from: 1650, to: 1930, jobs: 18, place: 'river', weights: { power: 4, timber: 1, road: 1, labour: 1 }, spacing: 300, power: 'water' },
  ringkiln:   { make: 'bricks', cap: 45, use: { coal: 0.1 }, from: 1858, to: 1985, jobs: 120, place: 'wild', resource: 'clay', reserve: 9000000, minResource: 0.1, weights: { clay: 3, rail: 2, labour: 1.5, road: 1 }, spacing: 350, power: 'steam' },   // (Hoffmann ring kilns, their own clay pits)
  brickworks: { make: 'bricks', cap: 14, use: { coal: 0.12 }, from: 1620, to: 1880, jobs: 45, place: 'wild', resource: 'clay', reserve: 5000000, minResource: 0.1, weights: { clay: 4, labour: 1.5, road: 1, rail: 1 }, spacing: 350, power: 'hand' },   // (it digs its own clay)
  ropewalk:   { make: 'rope', cap: 1.2, use: { hemp: 1.1 }, from: 1640, to: 1925, jobs: 30, place: 'wharf', weights: { port: 3, labour: 1 }, power: 'hand', maxSites: 1 },
  shipyard:   { make: 'ships', cap: 4, use: { timber: 1.6, rope: 0.12, iron: 0.4 }, from: 1500, to: 1982, jobs: 350, place: 'shore', weights: { port: 4, labour: 1 }, power: 'hand', maxSites: 1 },
  warehouse:  { make: 'trade', cap: 12, use: { timber: 0.1, leather: 0.02, beer: 0.03, cloth: 0.04 }, from: 1600, to: 1975, jobs: 30, place: 'wharf', weights: { port: 4, road: 1, rail: 1 }, power: 'hand' },
  textile:    { make: 'cloth', cap: 3, use: { wool: 1.15 }, from: 1780, to: 1870, jobs: 280, place: 'river', weights: { power: 4, labour: 2 }, spacing: 400, power: 'water' },
  // ---------------------------------------------------------------- the industrial city, 1840-1975
  brewery:    { make: 'beer', cap: 60, use: { grain: 0.25, coal: 0.05 }, from: 1840, to: 1995, jobs: 160, place: 'works', weights: { rail: 2, labour: 2, water: 1, footfall: 0.5 }, power: 'steam', maxSites: 2 },
  steammill:  { make: 'cloth', cap: 8, use: { wool: 1.15, coal: 0.6 }, from: 1840, to: 1968, jobs: 900, place: 'works', weights: { rail: 2, water: 2, labour: 3 }, power: 'steam' },
  steamsaw:   { make: 'timber', cap: 40, use: { logs: 1.4, coal: 0.1 }, from: 1880, to: 1975, jobs: 60, place: 'works', weights: { port: 2, rail: 2, water: 1 }, power: 'steam', maxSites: 2 },
  gasworks:   { make: 'gas', cap: 60, use: { coal: 1.5 }, from: 1830, to: 1970, jobs: 220, place: 'works', weights: { rail: 2, port: 2, downwind: 2, labour: 1 }, power: 'steam', maxSites: 2 },
  foundry:    { make: 'iron', cap: 25, use: { ore: 2.2, coal: 1.2 }, from: 1810, to: 1982, jobs: 500, place: 'works', weights: { rail: 3, ore: 1, port: 1, downwind: 1 }, power: 'steam' },
  factory:    { make: 'goods', cap: 35, use: { iron: 0.35, timber: 0.15, coal: 0.5 }, from: 1860, to: 1988, jobs: 800, place: 'works', weights: { rail: 3, labour: 3, port: 1 }, power: 'steam' },
  dock:       { make: 'trade', cap: 400, use: { goods: 0.4, iron: 0.06, cloth: 0.08 }, from: 1880, to: 1978, jobs: 600, place: 'quay', weights: { port: 4, rail: 2 }, power: 'steam' },
  // ---------------------------------------------------------------- after industry, 1950-2020
  terminal:   { make: 'trade', cap: 1600, use: { goods: 0.6 }, from: 1970, jobs: 220, place: 'shore', weights: { port: 5, rail: 1, highway: 1 }, power: 'electric', maxSites: 1 },
  logistics:  { make: 'stock', cap: 300, use: { goods: 1 }, from: 1972, jobs: 180, place: 'estate', weights: { highway: 4, rail: 1, port: 1, labour: 1 }, power: 'electric' },
  plant:      { make: 'goods', cap: 70, use: { iron: 0.1 }, from: 1950, jobs: 450, place: 'estate', weights: { highway: 3, rail: 1, labour: 2 }, power: 'electric', maxSites: 2 },
  retail:     { make: 'sales', cap: 120, use: { stock: 1 }, from: 1982, jobs: 260, place: 'estate', weights: { highway: 4, labour: 3 }, power: 'electric' },
  mall:       { make: 'sales', cap: 400, use: { stock: 1 }, from: 1992, jobs: 1400, place: 'estate', weights: { highway: 4, labour: 4 }, power: 'electric', maxSites: 1 },
  business:   { make: 'services', cap: 400, from: 1980, jobs: 1200, place: 'estate', weights: { highway: 4, labour: 2, rail: 1 }, power: 'electric' },
};

// goods that come from outside when no site makes enough: grain and hides from the farms round the town, wool and hemp
// by sea or cart, coal by sea and then by rail, goods by sea once the works close
export const IMPORTS = { grain: 1080, hides: 1080, wool: 1100, hemp: 1500, rope: 1500, coal: 1600, ore: 1820, iron: 1980, goods: 1975, logs: 1750, stock: 1990, flour: 1830, fish: 1900, beer: 1990, cloth: 1970, timber: 1930, stone: 1975, bricks: 1820, leather: 1850, charcoal: 1790 };
export const EXPORTS = { trade: 'export', ships: 'export' };

// The town's demand by year (t/day), from its people (P, as the city's homes house them) and its building (B, new floor
// area a year, m^2): food and drink, fuel and light, building stone, bricks and timber, tools and iron, cloth, and what the
// port sends out. rebuild(y): m^2 of floor rebuilt that year after a great fire (fire.rebuild): bricks and timber
// boom (about 0.9 t of brick and 0.3 t of timber a square metre of floor).
export function demandOf({ P, B, rebuild = () => 0 }) {
  return (g, y) => {
    const p = P(y), b = B(y), k = p / 1000, rb = rebuild(y) / 365;
    switch (g) {
      case 'flour': return y < 1890 ? 0.45 * Math.min(k, 14) : 0;          // milled in town until the roller mills elsewhere
      case 'fish': return 0.12 * k + (y > 1600 ? 3 : 0);
      case 'beer': return 0.6 * k;
      case 'leather': return y < 1905 ? 0.03 * k : 0;
      case 'charcoal': return y < 1790 ? 0.12 * k : 0;                      // household fuel before coal
      case 'stone': return (y < 1650 ? 0.9 : 0.3) * b / 1000 + (y >= 1300 && y < 1340 ? 20 : 0) + (y >= 1200 && y < 1260 ? 6 : 0);   // the wall; the church
      case 'bricks': return y < 1600 ? 0 : (y < 1880 ? 0.8 : 0.55) * b / 1000 + 0.9 * rb;
      case 'timber': return (y < 1700 ? 1.0 : 0.35) * b / 1000 + 0.02 * k + 0.3 * rb;
      case 'iron': return 0.012 * k * (y > 1850 ? 3 : 1);
      case 'cloth': return y >= 1780 ? 0.02 * k : 0;
      case 'gas': return y >= 1830 && y < 1970 ? 0.4 * k * Math.min(1, (y - 1825) / 60) : 0;
      case 'goods': return y >= 1860 ? 0.25 * k : 0;
      case 'trade': return y < 1600 ? 0 : y < 1860 ? 25 + 0.2 * k : y < 1970 ? 120 + 0.9 * k : 400 + 1.8 * k;   // the port's business
      case 'ships': return y >= 1500 && y < 1982 ? (y < 1860 ? 0.9 : 2.2) : 0;
      case 'sales': return y >= 1982 ? 1.6 * k * Math.min(1, (y - 1978) / 25) : 0;   // what the out-of-town shops sell
      case 'services': return y >= 1980 ? 0.004 * p * Math.min(1, (y - 1975) / 30) : 0;
      default: return 0;
    }
  };
}

// What a closed site becomes: mills and warehouses lofts (some a
// museum), the gasworks a park round its holder's frame, a flooded quarry a lake, the docks a waterfront, spoil heaps and
// pits back to nature. h: a stable 0..1 for the site.
export function reuseOf(site, year, h) {
  const k = site.kind, later = Math.max(year + 8, 1975);
  if (year < 1900 && (k === 'watermill' || k === 'sawmill' || k === 'textile') && year >= 1860) return { year: year + 5, as: 'works' };
  if (k === 'textile' || k === 'steammill' || (k === 'sawmill' && year >= 1900)) return year >= 1950 ? { year: later + Math.round(h * 12), as: h < 0.2 ? 'museum' : 'lofts' } : null;
  if (k === 'warehouse' || k === 'dock') return year >= 1950 ? { year: later + Math.round(h * 10), as: 'waterfront' } : null;
  if (k === 'gasworks') return { year: Math.max(year + 15, 1985), as: 'park' };
  if (k === 'quarry') return { year: year + 6, as: 'lake' };
  if (k === 'brickworks' || k === 'ringkiln') return year >= 1950 ? { year: year + 4, as: h < 0.5 ? 'lake' : 'nature' } : { year: year + 4, as: 'nature' };
  if (k === 'mine' || k === 'deepmine' || k === 'logging' || k === 'charcoal') return { year: year + 5, as: 'nature' };
  if (k === 'brewery') return year >= 1950 ? { year: later, as: h < 0.5 ? 'lofts' : 'offices' } : null;
  if (k === 'factory' || k === 'foundry') return year >= 1950 ? { year: later + Math.round(h * 10), as: h < 0.35 ? 'offices' : h < 0.7 ? 'retail' : 'lofts' } : null;
  if (k === 'shipyard') return year >= 1950 ? { year: later, as: 'museum' } : null;
  return null;
}

// how many people a building houses (for the demand), by its type and storeys
export const peopleIn = b => (b.use !== 'home' ? 0 : b.type === 'cottage' ? 5 : b.type === 'house' ? 3.2 : (b.storeys ?? 3) * (b.type === 'block' ? 6 : 2.4));
