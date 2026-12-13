// An aircraft's card: click one for its flight, airline, type, where it comes from or goes to, what it is doing and how
// fast and high; the card follows it on the screen. Styled as the ships' cards (dark glass, a thin border, rounded).
import * as THREE from 'three/webgpu';
import { TYPES } from './types.js';

const DOING = {
  approach: 'On the approach', final: 'On final', flare: 'Flaring', rollout: 'Landing roll', taxi: 'Taxiing', stand: 'At the stand', pushback: 'Pushing back',
  lineup: 'Lined up', roll: 'Take-off roll', rotate: 'Rotating', climb: 'Climbing out', turn: 'Turning on course', cruise: 'Cruising', moored: 'At its mooring',
};
export function createCard() {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;z-index:6;display:none;min-width:230px;max-width:310px;background:#0b1016e6;border:1px solid #ffffff22;border-radius:12px;padding:10px 12px;font-size:12px;line-height:1.45;color:#eef2f5;pointer-events:auto;box-shadow:0 6px 24px #0008;font-family:inherit';
  document.body.appendChild(el);
  let cur = null; const V = new THREE.Vector3();
  const describe = (p, ctx) => {
    const m = p.m, r = p.r, T = TYPES[p.type], kind = m?.kind ?? (r?.legs?.[0]?.kind === 'arr' ? 'arr' : 'dep');
    const field = ctx.fieldName(m?.field ?? r?.field), rwy = ctx.runwayName(m?.field ?? r?.field);
    let doing = DOING[p.phase] ?? p.phase;
    if (m?.kind === 'display') doing = 'Flying in the air show';
    else if (m?.kind === 'over') doing = `Cruising at ${Math.round(p.y * 3.28084 / 100) * 100} ft`;
    else if (p.phase === 'final' || p.phase === 'approach') doing += rwy ? `, runway ${rwy}` : '';
    else if (p.phase === 'roll' || p.phase === 'lineup') doing += rwy ? ` on runway ${rwy}` : '';
    else if (p.parked) doing = r?.water ? 'Moored, loading' : r?.based ? 'In front of the hangar' : `At the stand${ctx.standName(r) ? ` ${ctx.standName(r)}` : ''}, ${r?.legs?.[1]?.kind === 'dep' ? 'boarding' : 'turning round'}`;
    const route = m?.kind === 'over' ? `${m.place ? `To ${m.place}` : ''}` : r?.based || m?.kind === 'display' ? (field ?? '') : kind === 'arr' && !p.parked ? `From ${r?.place ?? m?.place}` : `To ${r?.place ?? m?.place}`;
    return `<div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:14px">${m?.flight ?? r?.flight ?? ''}</b><span data-x style="cursor:pointer;opacity:.6">✕</span></div>
      <div style="opacity:.75">${m?.airline ?? r?.airline ?? ''}</div><div style="opacity:.75">${T.label}, ${T.seats} seats</div>
      <div style="opacity:.75">${route}${field && route !== field ? ` · ${field}` : ''}</div>
      <div style="margin-top:5px">${doing}</div>${p.v > 0.5 ? `<div style="opacity:.6">${Math.round(p.v * 1.94384)} knots${p.agl > 20 ? `, ${Math.round(p.agl * 3.28084 / 10) * 10} ft` : ''}</div>` : ''}`;
  };
  return {
    show(p, ctx) { cur = { id: p.m?.id ?? p.r?.id, rot: p.r?.id }; el.innerHTML = describe(p, ctx); el.querySelector('[data-x]').onclick = () => this.hide(); el.style.display = 'block'; this.ctx = ctx; },
    hide() { cur = null; el.style.display = 'none'; },
    update(camera, poses) {
      if (!cur) return;
      const p = poses.find(q => (cur.rot && q.r?.id === cur.rot) || (q.m && q.m.id === cur.id)); if (!p) { this.hide(); return; }
      if ((performance.now() | 0) % 4 === 0) { el.innerHTML = describe(p, this.ctx); el.querySelector('[data-x]').onclick = () => this.hide(); }
      V.set(p.x, p.y + 15, p.z).project(camera);
      if (V.z > 1) { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.style.left = `${Math.min(innerWidth - 330, Math.max(10, (V.x * 0.5 + 0.5) * innerWidth + 18))}px`; el.style.top = `${Math.min(innerHeight - 170, Math.max(10, (-V.y * 0.5 + 0.5) * innerHeight - 40))}px`;
    },
    get open() { return cur !== null; },
    dispose() { el.remove(); },
  };
}
