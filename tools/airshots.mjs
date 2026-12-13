// The airfields, shot by shot: node tools/airshots.mjs <prefix> [names] (env URL=, WAIT= ms per shot)
// Each shot: a year, a time of day, the airfields' clock (s of the day) and a camera from the page's own airfield plan
// (__city.air.plan: each field's frame, runways, stands) or from an aircraft of the day (__city.air.day), so they follow
// the world. Prints the air layer's numbers per shot (__city.air.stats).
import { chromium } from 'playwright';
const [prefix = 'out/air', names = ''] = process.argv.slice(2);
const base = process.env.URL ?? 'http://127.0.0.1:5173/';

// camera helpers evaluated in the page: F(id) a field's frame; P(F, s, d, h) a point in it (h above the ground)
const H = `const F = id => __city.air.plan.fields.find(f => f.id === id), G = (x, z) => __world.heightAt(x, z), P = (f, s, d, h = 0) => { const q = f.frame ?? { c: f.centre, u: [Math.sin(f.heading), -Math.cos(f.heading)], n: [Math.cos(f.heading), Math.sin(f.heading)] }, x = q.c[0] + q.u[0] * s + q.n[0] * d, z = q.c[1] + q.u[1] * s + q.n[1] * d; return [x, G(x, z) + h, z]; };`;
const SHOTS = {
  // each era's field
  'field-1915': { year: 1915, tod: 8.2, parked: { field: 'field', side: 0.9, up: 0.3, back: 2.2, sp: 22 } },
  'field-wide-1915': { year: 1915, tod: 14.55, t: 14.5 * 3600 + 36, cam: `(() => { ${H} const f = F('field'); return [P(f, -300, 290, 38), P(f, 120, 40, 30)]; })()` },
  'airshow-1915': { year: 1915, tod: 14.55, follow: { field: 'field', kind: 'display', at: 'start', dt: 47, side: 2.5, up: 0.4, back: 1.5 } },
  'seaplanes-1936': { year: 1936, tod: 10.2, follow: { field: 'seaplane', kind: 'dep', at: 'roll', dt: 12, side: 1.6, up: 0.18, back: 0.9 } },
  'seaplane-station-1936': { year: 1936, tod: 9.0, cam: `(() => { ${H} const f = F('seaplane'), c = f.centre, h = f.heading, w = __city.air.plan.wind.toward; return [[c[0] + 260 * Math.cos(h) + 160, 45, c[1] + 260 * Math.sin(h) + 40], [c[0] + 60, 4, c[1] - 40]]; })()` },
  'aerodrome-1936': { year: 1936, tod: 11.2, cam: `(() => { ${H} const f = F('field'); return [P(f, 260, -60, 60), P(f, 30, 175, 8)]; })()` },
  'airport-1962': { year: 1962, tod: 10.5, cam: `(() => { ${H} const f = F('airport'); return [P(f, 420, 160, 70), P(f, -40, 330, 5)]; })()` },
  'jet-1980': { year: 1980, tod: 9.5, cam: `(() => { ${H} const f = F('airport'); return [P(f, 900, -350, 520), P(f, -150, 330, 0)]; })()` },
  'jet-2015': { year: 2015, tod: 9.5, cam: `(() => { ${H} const f = F('airport'); return [P(f, 1000, -420, 620), P(f, -280, 350, 0)]; })()` },
  'piers-2015': { year: 2015, tod: 8.6, parked: { field: 'airport', side: 1.4, up: 0.5, back: -1.8 } },
  // a landing, phase by phase (the same arrival), and a departure
  'landing-1-approach': { year: 2015, tod: 15.5, follow: { field: 'airport', kind: 'arr', type: 'twinjet', at: 'threshold', dt: -22, side: 2.2, up: -0.2, back: -2.2 } },
  'landing-2-flare': { year: 2015, tod: 15.5, follow: { field: 'airport', kind: 'arr', type: 'twinjet', at: 'flare', dt: 2.5, side: 1.6, up: 0.05, back: 0.4 } },
  'landing-3-touchdown': { year: 2015, tod: 15.5, follow: { field: 'airport', kind: 'arr', type: 'twinjet', at: 'touchdown', dt: 0.4, side: 1.5, up: 0.1, back: 0.6 } },
  'landing-4-rollout': { year: 2015, tod: 15.5, follow: { field: 'airport', kind: 'arr', type: 'twinjet', at: 'touchdown', dt: 14, side: 1.7, up: 0.2, back: 1.2 } },
  'landing-5-taxi': { year: 2015, tod: 15.5, follow: { field: 'airport', kind: 'arr', type: 'twinjet', at: 'vacate', dt: 45, side: 1.4, up: 0.45, back: 1.1 } },
  'departure-1-roll': { year: 2015, tod: 16.2, follow: { field: 'airport', kind: 'dep', type: 'widetwin', at: 'roll', dt: 18, side: 1.6, up: 0.1, back: 0.9 } },
  'departure-2-rotate': { year: 2015, tod: 16.2, follow: { field: 'airport', kind: 'dep', type: 'widetwin', at: 'rotate', dt: 2.5, side: 1.5, up: 0.05, back: 0.2 } },
  'departure-3-climb': { year: 2015, tod: 16.2, follow: { field: 'airport', kind: 'dep', type: 'widetwin', at: 'liftoff', dt: 14, side: 2.0, up: -0.3, back: 1.8 } },
  'propliner-1962': { year: 1962, tod: 14.5, follow: { field: 'airport', kind: 'arr', type: 'propliner', at: 'touchdown', dt: 6, side: 1.6, up: 0.15, back: 0.8 } },
  'biplane-1915': { year: 1915, tod: 10.8, follow: { field: 'field', kind: 'dep', type: 'biplane', at: 'liftoff', dt: 3, side: 1.8, up: 0.1, back: 0.5 } },
  'twin-1949': { year: 1949, tod: 15.5, follow: { field: 'field', kind: 'arr', type: 'twin', at: 'touchdown', dt: 3, side: 1.8, up: 0.15, back: 0.6 } },
  // night, the noise and zoning, the reused field, contrails
  'night-2015': { year: 2015, tod: 21.8, follow: { field: 'airport', kind: 'arr', at: 'threshold', dt: -40, side: 0.12, up: 0.08, back: -9, look: 'runway' } },
  'night-runway-2015': { year: 2015, tod: 22.0, cam: `(() => { ${H} const f = F('airport'), r = __city.air.plan.runways.find(q => q.field === 'airport' && q.to > 2015 && q.main), e = r.precision === 'a' ? r.a : r.b, o = r.precision === 'a' ? r.b : r.a, L = Math.hypot(o[0] - e[0], o[1] - e[1]), u = [(o[0] - e[0]) / L, (o[1] - e[1]) / L]; return [[e[0] - u[0] * 1500 - u[1] * 120, G(e[0], e[1]) + 95, e[1] - u[1] * 1500 + u[0] * 120], [e[0] + u[0] * 900, G(e[0], e[1]), e[1] + u[1] * 900]]; })()` },
  'night-landing-2015': { year: 2015, tod: 21.5, follow: { field: 'airport', kind: 'arr', at: 'touchdown', dt: -3, side: 3.2, up: 0.5, back: 3.5 } },
  'night-stands-2015': { year: 2015, tod: 22.6, parked: { field: 'airport', side: 1.3, up: 0.3, back: -1.7 } },
  'night-apron-2015': { year: 2015, tod: 22.3, cam: `(() => { ${H} const f = F('airport'); return [P(f, 700, -200, 160), P(f, -150, 350, 0)]; })()` },
  'noise-1985': { year: 1985, tod: 12, overlay: 'noise', cam: `(() => { ${H} const f = F('airport'); return [P(f, 0, 3800, 5600), P(f, 0, 600, 0)]; })()` },
  'zoning-1990': { year: 1990, tod: 12, overlay: 'noise', cam: `(() => { ${H} const Z = (__city.air.plan.zoning.at ?? []).filter(p => p[3] === 1), c = (Z.map(p => [p, Z.filter(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 350).length]).sort((a, b) => b[1] - a[1])[0] ?? [[0, 0]])[0], f = F('airport'); return [[c[0] + f.frame.n[0] * 900 + f.frame.u[0] * 300, G(c[0], c[1]) + 650, c[1] + f.frame.n[1] * 900 + f.frame.u[1] * 300], [c[0], G(c[0], c[1]), c[1]]]; })()` },
  'zoning-wide-1990': { year: 1990, tod: 12, overlay: 'noise', cam: `(() => { ${H} const Z = (__city.air.plan.zoning.at ?? []).filter(p => p[3] === 1), c = (Z.map(p => [p, Z.filter(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 350).length]).sort((a, b) => b[1] - a[1])[0] ?? [[0, 0]])[0], f = F('airport'); return [[c[0] + f.frame.n[0] * 2600 + f.frame.u[0] * 900, G(c[0], c[1]) + 1500, c[1] + f.frame.n[1] * 2600 + f.frame.u[1] * 900], [c[0] - f.frame.n[0] * 300, G(c[0], c[1]), c[1] - f.frame.n[1] * 300]]; })()` },
  'zoning-plain-1990': { year: 1990, tod: 12, cam: `(() => { ${H} const Z = (__city.air.plan.zoning.at ?? []).filter(p => p[3] === 1), c = (Z.map(p => [p, Z.filter(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 350).length]).sort((a, b) => b[1] - a[1])[0] ?? [[0, 0]])[0], f = F('airport'); return [[c[0] + f.frame.n[0] * 380 + f.frame.u[0] * 120, G(c[0], c[1]) + 210, c[1] + f.frame.n[1] * 380 + f.frame.u[1] * 120], [c[0], G(c[0], c[1]), c[1]]]; })()` },
  'reuse-1950': { year: 1950, tod: 13, cam: `(() => { ${H} const f = F('field'); return [P(f, 900, 650, 380), P(f, 0, 0, 0)]; })()` },
  'reuse-2020': { year: 2020, tod: 13, cam: `(() => { ${H} const f = F('field'); return [P(f, 900, 650, 380), P(f, 0, 0, 0)]; })()` },
  'museum-2020': { year: 2020, tod: 15, cam: `(() => { ${H} const f = F('field'); return [P(f, -60, 120, 30), P(f, -137, 205, 6)]; })()` },
  // (a year whose upper air holds the trails: hashN('humid' + year) < 0.42, as the page decides)
  'contrails-1996': { year: 1996, tod: 14, contrail: true },
  // a click on an aircraft for its card
  'card-2015': { year: 2015, tod: 15.5, card: true, follow: { field: 'airport', kind: 'arr', type: 'twinjet', at: 'vacate', dt: 20, side: 1.6, up: 0.35, back: 0.9 } },
};
const pick = names ? names.split(',') : Object.keys(SHOTS);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 500)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 800)));
const first = SHOTS[pick[0]];
await p.goto(`${base}?go=explore&shot&scale=1&year=${first.year}&tod=${first.tod}&airspeed=${process.env.SPEED ?? 0.01}`);
await p.waitForFunction(() => window.__cityStats && window.__demo?.ready && window.__city?.air?.plan, null, { timeout: 300000 });
for (const name of pick) {
  const S = SHOTS[name];
  await p.evaluate(([y, tod, ov]) => { __act({ year: y, overlay: ov ?? null }); __setTime(tod); }, [S.year, S.tod, S.overlay ?? null]);
  await p.waitForFunction(y => __city.air.day && __city.air.day.year === y, S.year, { timeout: 60000 }).catch(() => console.log(name, 'no day'));
  await p.waitForTimeout(400);   // (a frame or two: the airfields' clock takes up the new time of day before it is set)
  if (S.t !== undefined) await p.evaluate(t => { __city.air.t = t; }, S.t);
  if (S.follow) {
    // the first movement of the kind (and type) on that field; the clock set to its event plus dt; the camera beside it
    const ok = await p.evaluate(f => {
      const d = __city.air.day, ev = m => (f.at === 'start' ? 0 : m.track.events[f.at]), ms = d.movements.filter(m => m.field === f.field && m.kind === f.kind && (!f.type || m.type === f.type) && ev(m) !== undefined);
      // (the one nearest the shot's time of day, so a night shot follows a night flight)
      const at = (f.tod ?? 12) * 3600, off = m => { const q = Math.abs((((m.t0 + ev(m)) % 86400) + 86400) % 86400 - at); return Math.min(q, 86400 - q); };
      const m = ms.sort((a, b) => off(a) - off(b))[0]; if (!m) return false;
      __city.air.t = m.t0 + ev(m) + f.dt; window.__followId = m.id; return true;
    }, { ...S.follow, tod: S.tod });
    if (!ok) { console.log(name, 'no such movement'); continue; }
    await p.waitForTimeout(500);
    await p.evaluate(f => {
      const q = __city.air.poses().find(x => x.m?.id === __followId); if (!q) return;
      const T = q.m.type, sp = { twinjet: 36, widetwin: 61, propliner: 37, biplane: 10, twin: 29, flyingboat: 35, jumbo: 60, regional: 26, turboprop: 27, trijet: 33 }[T] ?? 30;
      const h = q.heading, fw = [Math.sin(h), -Math.cos(h)], rt = [-fw[1], fw[0]], V = __cam.position.constructor, L = sp * 1.0;
      if (f.look === 'runway') { __nav.lookAt(new V(q.x - fw[0] * L * f.back + rt[0] * L * f.side, q.y + L * f.up + 8, q.z - fw[1] * L * f.back + rt[1] * L * f.side), new V(q.x + fw[0] * 2500, q.y - 140, q.z + fw[1] * 2500)); return; }
      const cx = q.x - fw[0] * L * f.back + rt[0] * L * f.side, cz = q.z - fw[1] * L * f.back + rt[1] * L * f.side, cy = Math.max(__world.heightAt(cx, cz) + 3, q.y + L * f.up + 2);
      __nav.lookAt(new V(cx, cy, cz), new V(q.x + fw[0] * L * 0.1, q.y + 3, q.z + fw[1] * L * 0.1));
    }, S.follow);
  } else if (S.parked) {
    await p.waitForTimeout(500);
    await p.evaluate(f => {
      const ps = __city.air.poses().filter(q => q.parked && q.r?.field === f.field).sort((a, b) => b.r.stand - a.r.stand), q = ps[Math.floor(ps.length / 2)]; if (!q) return;
      const sp = f.sp ?? 40, h = q.heading, fw = [Math.sin(h), -Math.cos(h)], rt = [-fw[1], fw[0]], V = __cam.position.constructor;
      const cx = q.x - fw[0] * sp * f.back + rt[0] * sp * f.side, cz = q.z - fw[1] * sp * f.back + rt[1] * sp * f.side;
      __nav.lookAt(new V(cx, q.y + sp * f.up + 4, cz), new V(q.x, q.y + 4, q.z));
    }, S.parked);
  } else if (S.contrail) {
    await p.evaluate(() => {
      // a cruising jet's trail across the sky: from below and to the side of an overflight now in the sky
      const d = __city.air.day, m = d.movements.filter(x => x.kind === 'over').sort((a, b) => a.t0 - b.t0)[3] ?? d.movements.find(x => x.kind === 'over'); if (!m) return;
      __city.air.t = m.t0 + m.track.duration * 0.5;
      const tr = m.track, D = tr.data, i = Math.floor(tr.n * 0.5) * 8, x = D[i], y = D[i + 1], z = D[i + 2], h = D[i + 3], fw = [Math.sin(h), -Math.cos(h)], V = __cam.position.constructor;
      const cx = x - fw[0] * 9000 + fw[1] * 7000, cz = z - fw[1] * 9000 - fw[0] * 7000;
      __nav.lookAt(new V(cx, __world.heightAt(cx, cz) + 300, cz), new V(x - fw[0] * 6000, y * 0.8, z - fw[1] * 6000));
    });
  } else await p.evaluate(js => { const [pos, tgt] = eval(js); const V = __cam.position.constructor; __nav.lookAt(new V(...pos), new V(...tgt)); }, S.cam);
  await p.waitForTimeout(+(process.env.WAIT ?? 5000));
  if (S.card) {
    const xy = await p.evaluate(() => { const q = __city.air.poses().find(x => x.m?.id === __followId) ?? __city.air.poses()[0]; if (!q) return null; const V = __cam.position.constructor, v = new V(q.x, q.y + 4, q.z).project(__cam); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]; });
    if (xy) { await p.mouse.click(xy[0], xy[1]); await p.waitForTimeout(800); }
  }
  const st = await p.evaluate(() => ({ ...__city.air.stats, fps: __demo.fps }));
  console.log(name, JSON.stringify(st));
  if (process.env.EVAL) console.log('eval', JSON.stringify(await p.evaluate(process.env.EVAL)));
  await p.screenshot({ path: `${prefix}-${name}.png` });
}
await b.close();
