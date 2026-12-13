// The economy's accessors, the same in the worker (economyAPI(plan.economy)) and on the page
// (city.economy). Plain functions over plan.economy's data.
export function economyAPI(E) {
  const decadeOf = y => { const ds = E?.decades ?? []; let d = ds[0]; for (const v of ds) if (v <= y) d = v; return d; };
  return {
    // every site, or those open in a year (closed sites that were reused are not open; see reuse)
    sites(year) { const all = E?.sites ?? []; return year === undefined ? all : all.filter(s => s.from <= year && (s.to ?? 1e9) > year); },
    site(id) { return (E?.sites ?? []).find(s => s.id === id) ?? null; },
    // the goods' flows in the decade holding the year
    flows(year) { return E?.flows?.[decadeOf(year)] ?? []; },
    // opens, closes and reuses between two years (inclusive)
    events(y0, y1 = y0) { return (E?.events ?? []).filter(e => e.year >= y0 && e.year <= y1); },
    jobs(year) { return E?.jobs?.[decadeOf(year)] ?? { total: 0, bySite: {} }; },
    ledger(year) { return E?.ledger?.[decadeOf(year)] ?? {}; },
    // where a flow's end is: a site's position, or the market's, the port's, the railway's, the countryside's
    place(id) { const s = (E?.sites ?? []).find(q => q.id === id); return s ? s.pos : E?.ends?.[id] ?? null; },
    get commerce() { return E?.commerce ?? null; },
    get stats() { return E?.stats ?? null; },
  };
}
