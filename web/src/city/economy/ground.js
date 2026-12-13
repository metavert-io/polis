// The economy's ground (in the city's edit layers, edits.js): quarries and clay pits cut in benches, each growing in steps as the works goes on (one layer per half century, so the ground's edits change
// seldom: every version is a fresh upload for the terrain). Shapes come from plan.economy.edits: { kind: 'pit' | 'heap',
// at, t (the long way), r, depth | height, benches, from, until }.
export const EPOCHS = [1150, 1200, 1250, 1300, 1350, 1400, 1450, 1500, 1550, 1600, 1650, 1700, 1750, 1800, 1850, 1880, 1910, 1940, 1970, 2000];
export function econEditLayers(plan, { n, dx, origin, baseHeight }) {
  const shapes = plan.economy?.edits ?? [], out = new Map();
  const layerAt = y => { if (!out.has(y)) out.set(y, { map: new Map(), year: y }); return out.get(y); };
  for (const s of shapes) {
    if (s.kind !== 'pit') continue;   // (heaps are drawn as meshes of their own: layer.js)
    const end = Math.max(s.from + 20, s.until ?? 2020), span = end - s.from;
    // the epochs it grows through: its first just after it opens, then each epoch while it works
    const steps = EPOCHS.filter(e => e > s.from && e <= end + 49);
    if (!steps.length) steps.push(EPOCHS.find(e => e > s.from) ?? 2000);
    const t = s.t, nrm = [-t[1], t[0]], R = s.r, ry = s.kind === 'pit' ? 0.75 : 0.55;
    // the rim's lowest ground: the pit's floor is cut below it
    let rim = Infinity; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; rim = Math.min(rim, baseHeight(s.at[0] + (t[0] * Math.cos(a) + nrm[0] * Math.sin(a) * ry) * R, s.at[1] + (t[1] * Math.cos(a) + nrm[1] * Math.sin(a) * ry) * R)); }
    for (const e of steps) {
      const f = Math.min(1, Math.max(0.12, (Math.min(e, end) - s.from) / span)), r = R * (0.45 + 0.55 * Math.sqrt(f)), L = layerAt(e);
      const i0 = Math.max(0, Math.floor((s.at[0] - r - 12 - origin[0]) / dx)), i1 = Math.min(n - 1, Math.floor((s.at[0] + r + 12 - origin[0]) / dx));
      const k0 = Math.max(0, Math.floor((s.at[1] - r - 12 - origin[1]) / dx)), k1 = Math.min(n - 1, Math.floor((s.at[1] + r + 12 - origin[1]) / dx));
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
        const x = origin[0] + (i + 0.5) * dx, z = origin[1] + (k + 0.5) * dx, px = x - s.at[0], pz = z - s.at[1];
        const u = (px * t[0] + pz * t[1]) / r, v = (px * nrm[0] + pz * nrm[1]) / (r * ry), q = Math.hypot(u, v);   // 1 at the edge
        if (q > 1 + 10 / r) continue;
        const g = baseHeight(x, z), j = k * n + i;
        let h, w = q <= 1 ? 1 : Math.max(0, 1 - (q - 1) * r / 10);
        if (s.kind === 'pit') {
          // benches: from the rim down in steps to the floor, steep faces between (rock shows on them)
          const depth = s.depth * (0.4 + 0.6 * f), B = Math.max(1, s.benches), din = (1 - Math.min(1, q)) * r, bw = r * 0.5 / B;
          const step = Math.min(B, Math.floor(din / bw)), y = rim - depth * step / B;
          // the face: where the ground stands above the rim (a hillside), cut back over the outer sixth as a steep slope,
          // not a sheer wall a cell wide
          const face = q > 1 ? 0 : Math.min(1, (1 - q) / 0.16);
          h = q > 1 ? g : Math.min(g, g + (y - g) * face);
        } else {
          const H = s.height * (0.35 + 0.65 * f);
          h = g + (q < 1 ? H * Math.pow(1 - q * q, 0.75) : 0);
        }
        const o = L.map.get(j);
        if (!o || (s.kind === 'pit' ? h < o[0] : h > o[0])) L.map.set(j, [h, Math.max(w, o?.[1] ?? 0)]);
      }
    }
  }
  return [...out.values()];
}
// the water level in a flooded pit: two thirds of the way up from its floor
export function pitWater(s, baseHeight) {
  const t = s.t, nrm = [-t[1], t[0]]; let rim = Infinity;
  for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; rim = Math.min(rim, baseHeight(s.at[0] + (t[0] * Math.cos(a) + nrm[0] * Math.sin(a) * 0.75) * s.r, s.at[1] + (t[1] * Math.cos(a) + nrm[1] * Math.sin(a) * 0.75) * s.r)); }
  return rim - s.depth * 0.4;
}
