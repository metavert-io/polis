// The transport tools in the side panel (styled controls, no browser dialogs):
//   - draw a tram or a bus line: click stops along the streets (each snapped to the nearest street corner of the year),
//     the line follows the quickest way between them; Finish builds it (rails and overhead wire for a tram, stops and
//     shelters) and its vehicles run from the year it was drawn; Undo the last stop; Remove drawn lines;
//   - change a junction: click one; a small card by it offers none, give way, stop, all-way stop, signals, roundabout or
//     back to the plan; the traffic near the camera is remade with it and vehicles on the move re-route (the quickest
//     way counts each junction's delay);
//   - show routes: the remaining routes of the vehicles on the move near the camera, redrawn every second, so a change
//     shows where the traffic goes instead.
import * as THREE from 'three/webgpu';
import { signalPlan, arms as armsOf, placeStops } from 'daedala/city';

const LABEL = { none: 'No control', giveway: 'Give way', stop: 'Stop signs', allstop: 'All-way stop', signal: 'Signals', roundabout: 'Roundabout' };

export function createTools(host, { api, net, transit, group }) {
  const root = host.ui.section('Transport');
  root.innerHTML = `
    <div class="c-row"><b>Lines</b> <span class="t-note" style="opacity:.75"></span><br>
      <button data-a="tram">Draw a tram line</button><button data-a="bus">Draw a bus line</button>
      <div class="t-draw" style="display:none;margin-top:4px"><button data-a="finish">Finish the line</button><button data-a="undo">Undo the last stop</button><button data-a="cancel">Cancel</button></div>
      <button data-a="clear" style="margin-top:4px">Remove drawn lines</button></div>
    <div class="c-row" style="margin-top:6px"><b>Junctions</b><br>
      <button data-a="junction">Change a junction</button> <label><input type="checkbox" data-a="routes"> show routes</label></div>
    <div class="t-card" style="display:none;margin-top:6px;padding:8px;border:1px solid #7cc4ff77;border-radius:10px;background:#0b1a2a"></div>`;
  const $ = q => root.querySelector(q), note = $('.t-note'), card = $('.t-card'), drawRow = $('.t-draw');
  let mode = null, kind = null, stops = [], preview = null, pickedNode = -1, drawnCount = 0, routesOn = false, routeLines = null, routeAt = 0;
  const canvas = host.renderer.domElement, year = () => Math.round(api.year);
  const lineMat = new THREE.LineBasicNodeMaterial({ color: 0xffd060, depthTest: false, transparent: true });
  const routeMat = new THREE.LineBasicNodeMaterial({ color: 0x66ccff, depthTest: false, transparent: true, opacity: 0.8 });
  const setMode = m => {
    mode = m; host.input.capture(!!m);
    root.querySelectorAll('button').forEach(b => b.classList.toggle('on', (m === 'line' && b.dataset.a === kind) || (m === 'junction' && b.dataset.a === 'junction')));
    drawRow.style.display = m === 'line' ? 'block' : 'none';
    if (m !== 'junction') { card.style.display = 'none'; }
    host.ui.status(m === 'line' ? `Click stops along the streets for the ${kind} line, then Finish` : m === 'junction' ? 'Click a junction to change how it is controlled' : '');
  };
  // the route through the stops so far, on the year's streets
  function routeOf(nodes) {
    const edges = [], seq = [nodes[0]];
    for (let i = 0; i + 1 < nodes.length; i++) { const r = api.quickest(nodes[i], nodes[i + 1], year(), kind === 'tram' ? 'tram' : 'bus'); if (!r) return null; let n = nodes[i]; for (const e of r) { edges.push(e); n = net.other(e, n); seq.push(n); } }
    return { edges, nodes: seq };
  }
  function drawPreview() {
    if (preview) { group.remove(preview); preview.geometry.dispose(); preview = null; }
    if (!stops.length) return;
    const r = stops.length > 1 ? routeOf(stops) : { nodes: stops };
    if (!r) return;
    const pts = r.nodes.map(n => new THREE.Vector3(net.x[n], api.groundAt(net.x[n], net.z[n]) + 3, net.z[n]));
    preview = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat); preview.renderOrder = 10; preview.frustumCulled = false; group.add(preview);
    let L = 0; for (const e of r.edges ?? []) L += net.length(e);
    note.textContent = `${stops.length} stops, ${(L / 1000).toFixed(2)} km`;
  }
  function finish() {
    if (stops.length < 2) { host.ui.status('A line needs at least two stops'); return; }
    const r = routeOf(stops); if (!r) { host.ui.status('No way along the streets between those stops'); return; }
    const y = year(), k = kind === 'tram' ? (y < 1900 ? 'horsetram' : y < 1990 ? 'tram' : 'lightrail') : (y < 1925 ? 'omnibus' : 'bus');
    let L = 0; for (const e of r.edges) L += net.length(e);
    const line = { edges: r.edges, nodes: r.nodes };
    const st = placeStops(net, line, { spacing: 380, snap: 70 }).map((s, i) => ({ x: net.x[r.nodes[s.k]], z: net.z[r.nodes[s.k]], s: s.s, k: s.k, name: `Stop ${i + 1}` }));
    const id = `D${++drawnCount}`;
    transit.addLine({ id, kind: k, name: `Drawn ${k} line ${drawnCount}`, from: y, to: 1e9, edges: r.edges, nodes: r.nodes, path: r.nodes.map(n => [net.x[n], net.z[n]]), length: Math.round(L), stops: st, headway: k === 'lightrail' ? 360 : 420, colour: kind === 'tram' ? [0.55, 0.12, 0.45] : [0.1, 0.4, 0.2], demand: 400, drawn: true });
    host.ui.status(`${k === 'bus' || k === 'omnibus' ? 'Bus' : 'Tram'} line drawn: ${(L / 1000).toFixed(1)} km, ${st.length} stops; vehicles run from ${y}`);
    stops = []; drawPreview(); setMode(null); note.textContent = '';
  }
  // the junction card: the choices for the picked junction
  function showCard(node, ev) {
    pickedNode = node;
    const p = api.periodAt(node, year()), cur = p?.control ?? 'none';
    card.innerHTML = `<div style="margin-bottom:4px">Junction ${node}: <b>${LABEL[cur] ?? cur}</b>${p?.changed ? ' (changed)' : ''}</div>` + Object.keys(LABEL).map(k => `<button data-c="${k}" class="${k === cur ? 'on' : ''}">${LABEL[k]}</button>`).join('') + '<button data-c="reset">As planned</button>';
    card.style.display = 'block';
    void ev;
  }
  function apply(control) {
    const n = pickedNode; if (n < 0) return;
    if (control === 'reset') { api.setJunction(n, null); host.ui.status('Junction back to its plan; traffic re-routes'); showCard(n); return; }
    const y = year(), use = e => { const a = net.attr[e]; return a.kind >= 1 && (a.year ?? 0) <= y && (a.until ?? 1e9) > y && !a.bridge; };
    const A = armsOf(net, n, use); if (A.length < 3) { host.ui.status('That is not a junction'); return; }
    const major = A.slice().sort((p, q) => (net.attr[q.e].kind - net.attr[p.e].kind) || (net.length(q.e) - net.length(p.e))).slice(0, 2).map(a => a.e);
    const spec = { control, major };
    if (control === 'signal') { const sp = signalPlan(net, n, { use, first: major[0], maxCycle: 80 }); Object.assign(spec, { phases: sp.phases, cycle: sp.cycle, offset: 0 }); spec.crossings = A.map(a => ({ edge: a.e, s: (api.periodAt(n, y)?.radius ?? 6) + 2.6, kind: 'signal' })); }
    if (control === 'roundabout') spec.radius = Math.max(11, (api.periodAt(n, y)?.radius ?? 6) + 5);
    api.setJunction(n, spec);
    host.ui.status(`${LABEL[control]} at junction ${n}; the traffic near it is remade and vehicles re-route`);
    showCard(n);
  }
  const onDown = ev => {
    if (!mode || ev.button !== 0) return;
    const p = host.input.pickGround(ev); if (!p) return;
    const n = api.nearestNode(p, year()); if (n < 0) return;
    if (mode === 'line') { if (stops[stops.length - 1] !== n) stops.push(n); drawPreview(); }
    if (mode === 'junction') {
      // the nearest junction (three streets or more) to the click
      let best = -1, bd = 60; for (const j of api.junctions(year())) { const d = Math.hypot(j.x - p[0], j.z - p[1]); if (d < bd) { bd = d; best = j.node; } }
      if (best < 0) { const y = year(); for (const m of net.nodesNear(p[0], p[1], 40)) { if (net.adj[m].filter(e => { const a = net.attr[e]; return a.kind >= 1 && (a.year ?? 0) <= y && (a.until ?? 1e9) > y; }).length >= 3) { const d = Math.hypot(net.x[m] - p[0], net.z[m] - p[1]); if (d < bd) { bd = d; best = m; } } } }
      if (best < 0) { host.ui.status('No junction there'); return; }
      showCard(best, ev);
    }
  };
  canvas.addEventListener('pointerdown', onDown);
  root.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.c) { apply(b.dataset.c); return; }
    const a = b.dataset.a;
    if (a === 'tram' || a === 'bus') { if (mode === 'line' && kind === a) { setMode(null); stops = []; drawPreview(); } else { kind = a; stops = []; setMode('line'); } }
    if (a === 'finish') finish();
    if (a === 'undo') { stops.pop(); drawPreview(); }
    if (a === 'cancel') { stops = []; drawPreview(); setMode(null); note.textContent = ''; }
    if (a === 'clear') { transit.removeDrawn(); host.ui.status('Drawn lines removed'); }
    if (a === 'junction') setMode(mode === 'junction' ? null : 'junction');
  });
  root.addEventListener('change', ev => { if (ev.target.dataset.a === 'routes') { routesOn = ev.target.checked; if (!routesOn && routeLines) { group.remove(routeLines); routeLines.geometry.dispose(); routeLines = null; } } });
  return {
    // (also for the tests and the shot tools)
    drawLine(k, nodes) { kind = k; stops = nodes.slice(); finish(); },
    changeJunction(node, control) { pickedNode = node; apply(control); },
    showRoutes(on) { routesOn = on; const cb = root.querySelector('input[data-a=routes]'); if (cb) cb.checked = on; if (!on && routeLines) { group.remove(routeLines); routeLines.geometry.dispose(); routeLines = null; } },
    update(camera) {
      if (!routesOn) return;
      const now = performance.now(); if (now - routeAt < 1000) return; routeAt = now;
      const P = [], cx = camera.position.x, cz = camera.position.z;
      for (const v of api.vehicles.values()) {
        if (v.state !== 'moving' || Math.hypot(v.x - cx, v.z - cz) > 1500) continue;
        for (let k = v.i; k < v.route.length && k < v.i + 120; k++) { const a = v.nodes[k], b = v.nodes[k + 1]; P.push(net.x[a], api.groundAt(net.x[a], net.z[a]) + 2.5, net.z[a], net.x[b], api.groundAt(net.x[b], net.z[b]) + 2.5, net.z[b]); }
      }
      if (routeLines) { group.remove(routeLines); routeLines.geometry.dispose(); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      routeLines = new THREE.LineSegments(g, routeMat); routeLines.renderOrder = 9; routeLines.frustumCulled = false; group.add(routeLines);
    },
    dispose() { canvas.removeEventListener('pointerdown', onDown); root.remove(); },
  };
}
