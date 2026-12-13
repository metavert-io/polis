// The world's settings: eight sliders and the strokes drawn on the land, and the short share code that holds them all.
//   settings = { seed (0..65535), land, mountains, age, sea, latitude, wind (degrees it blows toward), rain, ice } (0..1 else)
//   strokes  = [{ kind: 'land' | 'sea' | 'spine' | 'river', points: [[x, z], ...] }]
// The code is base64url of bytes: version, seed (2), the seven 0..1 sliders and the wind (1 each), then the strokes: a count,
// and per stroke its kind (2 bits) and point count (6 bits), then each point's x and z in 1/255 of the region (80 m).
export const REGION = 20480;
export const DEFAULTS = { seed: 67, land: 0.55, mountains: 0.62, age: 0.42, sea: 0.6, latitude: 0.45, wind: 15, rain: 0.55, ice: 0.32 };
export const SLIDERS = [
  { key: 'land', label: 'Land', fmt: v => `${Math.round(v * 100)} % land` },
  { key: 'seed', label: 'Continent', min: 0, max: 999, step: 1, fmt: v => `shape ${v}` },
  { key: 'mountains', label: 'Mountain building', fmt: v => (v < 0.2 ? 'quiet' : v < 0.45 ? 'hills' : v < 0.75 ? 'a range' : 'a great range') },
  { key: 'age', label: 'Age', fmt: v => (v < 0.25 ? 'young, jagged' : v < 0.6 ? 'mature' : 'old, worn down') },
  { key: 'sea', label: 'Sea level', fmt: v => `${v >= 0.5 ? '+' : '−'}${Math.abs(Math.round((v - 0.5) * 120))} m` },
  { key: 'latitude', label: 'Latitude', fmt: v => `${Math.round(latitudeOf(v))}°` },
  { key: 'wind', label: 'Prevailing wind', min: 0, max: 359, step: 5, fmt: v => `from the ${compass((v + 180) % 360)}` },
  { key: 'rain', label: 'Rainfall', fmt: v => `${Math.round(annualRain(v))} mm a year` },
  { key: 'ice', label: 'Glaciation', fmt: v => (v < 0.05 ? 'none' : v < 0.35 ? 'light' : v < 0.7 ? 'an ice age' : 'heavy') },
];
export const latitudeOf = v => 25 + 45 * v;
export const annualRain = v => 350 + 1700 * v;
export function compass(deg) {
  // x east, z south: 0 east, 90 south, 180 west, 270 north
  return ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'][Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

const KINDS = ['land', 'sea', 'spine', 'river'];
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const q8 = v => Math.max(0, Math.min(255, Math.round(v * 255)));

export function encode(settings, strokes = []) {
  const s = { ...DEFAULTS, ...settings }, B = [1, s.seed & 255, (s.seed >> 8) & 255, q8(s.land), q8(s.mountains), q8(s.age), q8(s.sea), q8(s.latitude), Math.round(((s.wind % 360) + 360) % 360 / 360 * 255) & 255, q8(s.rain), q8(s.ice)];
  const keep = strokes.filter(k => k.points.length).slice(0, 255);
  B.push(keep.length);
  for (const k of keep) {
    // at most 63 points a stroke: thinned evenly
    const pts = k.points.length > 63 ? Array.from({ length: 63 }, (_, j) => k.points[Math.round(j * (k.points.length - 1) / 62)]) : k.points;
    B.push((KINDS.indexOf(k.kind) << 6) | pts.length);
    for (const [x, z] of pts) B.push(q8(x / REGION + 0.5), q8(z / REGION + 0.5));
  }
  return b64(B);
}

export function decode(code) {
  try {
    const B = unb64(code); if (B[0] !== 1 || B.length < 12) return null;
    const u = v => v / 255;
    const settings = { seed: B[1] | (B[2] << 8), land: u(B[3]), mountains: u(B[4]), age: u(B[5]), sea: u(B[6]), latitude: u(B[7]), wind: Math.round(B[8] / 255 * 360) % 360, rain: u(B[9]), ice: u(B[10]) };
    const strokes = []; let p = 12;
    for (let k = 0; k < B[11] && p < B.length; k++) {
      const kind = KINDS[B[p] >> 6], n = B[p] & 63; p++;
      const points = []; for (let j = 0; j < n; j++, p += 2) points.push([(B[p] / 255 - 0.5) * REGION, (B[p + 1] / 255 - 0.5) * REGION]);
      strokes.push({ kind, points });
    }
    return { settings, strokes };
  } catch { return null; }
}
// settings as they travel through the code (quantised), so a world made from the sliders and one made from its code match
export function quantise(settings, strokes) { return decode(encode(settings, strokes)); }
