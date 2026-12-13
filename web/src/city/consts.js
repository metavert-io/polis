// Numbers the city's worker and its renderer share (no three.js here: the worker imports it).
export const MATID = { wall: 0, frame: 1, glass: 2, trim: 3, shopGlass: 4, shutter: 5, fascia: 6, roof: 7, parapet: 8, roofStuff: 9, door: 10, ridge: 11, gutter: 12, pot: 13, ground: 14, paving: 15, plinth: 16, steel: 17, rail: 18, water: 19, timber: 20, lawn: 21, gravel: 22, road: 23, kerb: 24, party: 25, awning: 26, reveal: 27, sign: 28, stack: 29 };
export const USE = { home: 0, shop: 1, office: 2, industry: 3, civic: 4, works: 5, night: 6 };   // (works run a night shift; night: pubs, theatres, restaurants)
// the city's square of chunks (buildings and streets), so the camera culls them: CH x CH over 2 BOX metres round the centre
export const CH = 8, BOX = 5600;
