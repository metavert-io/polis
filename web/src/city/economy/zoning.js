// Industrial zoning: which of the grid's blocks are works. A block goes to industry
// when its access to the railway, the quays and the river's water (for mills, dyeworks, breweries) outweighs its value as
// the town's centre; the downwind side and the floodplain (cheap, wet land) lean it further. Painted zones decide first.
// info: { layer, zone, rail, quay, river, down (-1..1, along the wind from the centre), flood (m), dC (m from the centre),
// Rw (the old wall's radius), h (0..1, the block's own hash) }
export function industrialBlock({ layer, zone, rail, quay, river, down, flood, dC, Rw, h }) {
  if (layer !== 'grid' || zone === 1 || zone === 2 || zone === 4 || zone === 5) return false;
  if (zone === 3) return true;
  if (dC < Rw + 120) return false;
  const s = 0.62 * Math.exp(-rail / 420) + 0.62 * Math.exp(-quay / 450) + 0.45 * Math.exp(-river / 170) + 0.25 * Math.max(0, down) + 0.12 * Math.min(1, flood) - 0.5 * Math.exp(-(dC - Rw) / 450);
  return s > 0.27 + 0.2 * h;
}
