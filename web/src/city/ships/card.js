// A ship's name card: click a ship for its name, type, owner, home port, size and what it is doing; the card follows
// the ship on the screen. Styled as the page's panel cards (dark glass, a thin border, rounded).
import * as THREE from 'three/webgpu';
import { TYPES } from './types.js';

const STATE = { inbound: 'Inbound from the sea', 'to its berth': 'Coming in to its berth', 'at anchor': 'At anchor in the roads, waiting for a berth', 'waiting off the berth': 'Waiting off its berth', turning: 'Turning', berthing: 'Coming alongside', berthed: 'Alongside', 'leaving its berth': 'Leaving its berth', outbound: 'Outbound for the sea',
  fishing: 'Fishing on the grounds', 'going out to the grounds': 'Going out to the fishing grounds', 'coming home': 'Coming home with the catch', moored: 'Moored', 'drawn up on the beach': 'Drawn up on the beach', 'putting out': 'Putting out',
  'crossing the bay': 'Crossing the bay', 'at the ferry pier': 'At the ferry pier, loading', 'at the far pier': 'At the far pier, loading', 'leaving the pier': 'Leaving the pier', 'coming alongside': 'Coming alongside', 'laid up for the night': 'Laid up for the night',
  'at home': 'At its berth, waiting for a ship', 'going to meet a ship': 'Going out to meet a ship', 'leading a ship in': 'Leading a ship in', 'taking station': 'Taking station alongside a ship', 'pushing a ship alongside': 'Pushing a ship alongside', 'standing by': 'Standing by', 'going home': 'Going back to its berth',
  'in the marina': 'In the marina', 'going out sailing': 'Going out for a sail', 'sailing in the bay': 'Sailing in the bay', 'at the quay': 'At the quay', 'out to a ship at anchor': 'Out to a ship at anchor', 'alongside a ship': 'Alongside a ship at anchor, working cargo', 'bringing cargo ashore': 'Bringing cargo ashore' };
const WORK = { container: 'working containers', cruise: 'passengers ashore', pier: 'working cargo', quay: 'working cargo', wharf: 'unloading', fishing: 'landing the catch' };

export function createCard(host) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;z-index:6;display:none;min-width:230px;max-width:300px;background:#0b1016e6;border:1px solid #ffffff22;border-radius:12px;padding:10px 12px;font-size:12px;line-height:1.45;color:#eef2f5;pointer-events:auto;box-shadow:0 6px 24px #0008;font-family:inherit';
  document.body.appendChild(el);
  let cur = null;
  const V = new THREE.Vector3();
  const berthName = (H, id) => {
    const b = H?.berths.find(x => x.id === id); if (!b) return '';
    if (b.kind === 'pier') { const piers = H.piers, k = piers.findIndex(p => b.pier && Math.hypot(p.from[0] - b.pier.from[0], p.from[1] - b.pier.from[1]) < 1); const side = Math.abs(b.n[0]) > Math.abs(b.n[1]) ? (b.n[0] > 0 ? 'east' : 'west') : (b.n[1] > 0 ? 'south' : 'north'); return `Pier ${k + 1}, ${side} side`; }
    return { container: 'the container pier', cruise: 'the cruise berth', quay: 'the quay', wharf: 'the town wharf', fishing: 'the fishing harbour', ferry: 'the ferry pier', marina: 'the marina', tug: 'the tug berth', beach: 'the beach', mooring: 'the river mouth' }[b.kind] ?? '';
  };
  return {
    show(it, { H, models, year }) {
      const s = it.s, T = TYPES[s.type], M = models[s.type], p = it.p;
      cur = s.id;
      const where = p.berth !== null && p.berth !== undefined ? ` at ${berthName(H, p.berth)}` : s.home && (p.state === 'moored' || p.state === 'at home' || p.state === 'in the marina') ? ` at ${berthName(H, s.home.id)}` : '';
      const doing = (STATE[p.state] ?? p.state) + where + (p.working ? `, ${WORK[H?.berths.find(x => x.id === p.berth)?.kind] ?? 'working cargo'}` : '');
      const tons = M?.displacement ? `${Math.round(M.displacement).toLocaleString()} tonnes` : '';
      el.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:14px">${s.name}</b><span data-x style="cursor:pointer;opacity:.6">✕</span></div>
        <div style="opacity:.75">${T.label}${s.built ? `, built ${s.built}` : ''}</div>
        ${s.owner ? `<div style="opacity:.75">${s.owner}</div>` : ''}<div style="opacity:.75">Home port: ${s.port}</div>
        <div style="opacity:.75">${T.hull.length} m by ${T.hull.beam} m${tons ? `, ${tons}` : ''}</div>
        <div style="margin-top:5px">${doing}</div>${p.v > 0.3 ? `<div style="opacity:.6">${(p.v * 1.94384).toFixed(1)} knots</div>` : ''}`;
      el.querySelector('[data-x]').onclick = () => this.hide();
      el.style.display = 'block';
    },
    hide() { cur = null; el.style.display = 'none'; },
    update(camera, poses) {
      if (cur === null) return;
      const it = poses.find(x => x.s.id === cur); if (!it) { this.hide(); return; }
      V.set(it.p.x, it.fp.y + 12, it.p.z).project(camera);
      if (V.z > 1) { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.style.left = `${Math.min(innerWidth - 320, Math.max(10, (V.x * 0.5 + 0.5) * innerWidth + 18))}px`; el.style.top = `${Math.min(innerHeight - 160, Math.max(10, (-V.y * 0.5 + 0.5) * innerHeight - 40))}px`;
    },
    get open() { return cur !== null; },
    dispose() { el.remove(); },
  };
}
