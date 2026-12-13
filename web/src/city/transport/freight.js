// Freight: the economy's flows (economy.flows(year): from site to site or market or port, tonnes a day, a mode)
// carried by the vehicles of the era: carts and wagons, then lorries on the streets; goods trains on the railway (the
// goods lines run more often for the tonnes they carry); barges on the canal when both ends are near it. Until the
// economy is in, the city's own ends stand in: the quays to the works and the market, the station to the market and the
// works. Vehicles go between the right places by the quickest way over the year's streets (transport.spawn).
const CAP = { cart: 1, wagon: 2.5, lorry: 8, van: 1.5 };

export function createFreight(plan, { lite, api, getCity, net }) {
  let lastYear = -1, flows = [], carried = [], nextAt = [], fromEcon = false;
  const canal = lite.transport?.canals?.[0];
  const nearCanal = p => !!canal && canal.path.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 300);
  // (the canal leaves the river: goods between a place by the canal and the port, or the river at its foot, go by water)
  const byWater = (p, id) => /port/.test(id ?? '') || (!!canal && Math.hypot(canal.ends[0][0] - p[0], canal.ends[0][1] - p[1]) < 600);
  const vehicleFor = (y, t) => (y < 1912 ? (t > 1.5 ? 'wagon' : 'cart') : y < 1935 ? (t > 3 ? 'lorry' : 'cart') : y < 1960 ? 'lorry' : t > 3 ? 'lorry' : 'van');
  // the city's own freight ends while there is no economy
  function ownFlows(y) {
    const out = [], ind = plan.buildings.filter(b => b.use === 'industry' && b.born <= y && (b.died ?? 1e9) > y && b.lot), quay = plan.quays.find(q => q.year <= y), C = plan.site.centre;
    const mid = b => { let x = 0, z = 0; for (const p of b.lot) { x += p[0]; z += p[1]; } return [x / b.lot.length, z / b.lot.length]; };
    const market = [C[0] + 30, C[1] + 30];
    if (quay) { const q = quay.line[Math.floor(quay.line.length / 2)]; out.push({ from: 'port', to: 'market', good: 'goods', tonnesPerDay: 40, mode: 'cart', a: q, b: market }); ind.slice(0, 4).forEach((b, k) => out.push({ from: 'port', to: `works ${k}`, good: 'coal', tonnesPerDay: 30, mode: 'cart', a: q, b: mid(b) })); }
    if (plan.station && y >= 1870) { out.push({ from: 'station', to: 'market', good: 'goods', tonnesPerDay: 30, mode: 'cart', a: plan.station, b: market }); ind.slice(4, 8).forEach((b, k) => out.push({ from: 'station', to: `works ${k + 4}`, good: 'materials', tonnesPerDay: 25, mode: 'cart', a: plan.station, b: mid(b) })); }
    if (y < 1830) out.push({ from: 'country', to: 'market', good: 'produce', tonnesPerDay: 10, mode: 'cart', a: plan.oldRoads?.[0]?.[Math.min(40, (plan.oldRoads?.[0]?.length ?? 1) - 1)] ?? [C[0] + 600, C[1]], b: market });
    return out;
  }
  function econFlows(y) {
    const E = getCity?.()?.economy; if (!E?.flows) return null;
    const where = id => E.place?.(id) ?? null;
    // (log drives float down the river: the economy draws the rafts; transport carries none)
    return E.flows(y).filter(f => f.mode !== 'float').map(f => ({ ...f, a: where(f.from), b: where(f.to) })).filter(f => f.a && f.b);
  }
  function plan_(y) {
    const e = econFlows(y); fromEcon = !!e;
    flows = (e ?? ownFlows(y)).map((f, i) => ({ ...f, i }));
    carried = flows.map(f => {
      let mode = f.mode;
      if (canal && y >= canal.from && y < canal.decline + 20 && f.mode !== 'rail' && ((nearCanal(f.a) && (nearCanal(f.b) || byWater(f.b, f.to))) || (nearCanal(f.b) && byWater(f.a, f.from)))) mode = 'canal';
      if (mode === 'truck') mode = 'lorry';
      if (mode === 'cart' && y >= 1935) mode = 'lorry';
      return { flow: f.i, from: f.from, to: f.to, good: f.good, tonnesPerDay: f.tonnesPerDay, mode, econ: fromEcon };
    });
    // vehicles an hour for each road flow (shown three times as busy, so a street shows its trade)
    nextAt = flows.map(() => api.now() + Math.random() * 60);
  }
  const live = new Set();
  return {
    update(dt) {
      const y = Math.round(api.year);
      if (y !== lastYear) { lastYear = y; for (const id of live) api.cancel(id); live.clear(); plan_(y); }
      for (const id of [...live]) { const v = api.vehicle(id); if (!v || v.state === 'arrived' || v.state === 'cancelled') live.delete(id); }
      const now = api.now();
      for (const c of carried) {
        if (!['cart', 'wagon', 'lorry', 'van', 'pack'].includes(c.mode)) continue;
        const f = flows[c.flow], kind = vehicleFor(y, f.tonnesPerDay / 10), perHour = f.tonnesPerDay / (CAP[kind] ?? 2) / 12 * 3;
        if (now < nextAt[c.flow]) continue;
        nextAt[c.flow] = now + 3600 / Math.max(0.2, perHour) * (0.6 + Math.random() * 0.8);
        if (live.size > 36) continue;
        const out = Math.random() < 0.5, id = api.spawn({ kind, from: out ? f.a : f.b, to: out ? f.b : f.a, cargo: { good: f.good, tonnes: out ? CAP[kind] : 0 }, tag: 'freight', paint: kind === 'lorry' ? [0.22, 0.3, 0.2] : [0.3, 0.25, 0.2] });
        if (id > 0) live.add(id);
      }
    },
    carried: y => (Math.round(y) === lastYear ? carried : []),
    get fromEcon() { return fromEcon; },
    get live() { return live.size; },
  };
}
