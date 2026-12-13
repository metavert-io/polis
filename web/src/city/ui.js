// The city's panel section: settle (let the land choose, or drop the settlers), paint zones, draw a highway, and what
// to show. Painting and drawing take the mouse from the camera while they run (host.input.capture).
import * as THREE from 'three/webgpu';
import { ZONES } from './plan.js';

const ZONE_COLOURS = [0xe0b25a, 0x4aa3df, 0x9a6a3a, 0x58b048, 0xc070d0];
const ZONE_LABELS = ['Homes', 'Shops and offices', 'Industry', 'Parks', 'Civic'];

export function createUI(host, city, { onRebuild }) {
  const root = host.ui.section('City');
  root.innerHTML = `
    <div class="c-row"><b>Settle</b><br>
      <button data-a="auto">Let the land choose</button><button data-a="drop">Drop the settlers</button></div>
    <div class="c-row" style="margin-top:6px"><b>Zones</b> <span class="c-note"></span><br>
      ${ZONE_LABELS.map((n, i) => `<button data-z="${i + 1}" title="Paint ${n.toLowerCase()}">${n}</button>`).join('')}<button data-z="0">Erase</button>
      <br><label>Brush <input type="range" min="40" max="400" step="20" value="160" data-brush></label>
      <br><button data-a="apply">Rebuild with these zones</button><button data-a="clearz">Clear zones</button></div>
    <div class="c-row" style="margin-top:6px"><b>Highway</b><br>
      <button data-a="hwy">Draw a highway</button><button data-a="clearh">Remove drawn highways</button></div>
    <div class="c-row" style="margin-top:6px"><b>Show</b><br>
      <label><input type="checkbox" data-show="cars" checked> traffic</label> <label><input type="checkbox" data-show="people" checked> people</label> <label><input type="checkbox" data-show="birds" checked> birds</label></div>
    <div class="c-info" style="margin-top:6px;opacity:.75"></div>`;
  const $ = q => root.querySelector(q), $$ = q => [...root.querySelectorAll(q)];
  const info = $('.c-info'), note = $('.c-note');
  let mode = null, brush = 160, paintZone = 0, drawing = null, line = null;
  const setMode = (m, z) => {
    mode = m; paintZone = z ?? paintZone;
    $$('button').forEach(b => b.classList.toggle('on', (m === 'paint' && b.dataset.z === String(paintZone)) || (m === 'drop' && b.dataset.a === 'drop') || (m === 'hwy' && b.dataset.a === 'hwy')));
    host.input.capture(!!m);
    host.ui.status(m === 'paint' ? `Painting ${paintZone ? ZONE_LABELS[paintZone - 1].toLowerCase() : 'away zones'}: drag on the ground; pick the zone again to stop` : m === 'drop' ? 'Click where the first settlers should stop' : m === 'hwy' ? 'Drag a highway across the land; let go to build it' : '');
  };
  // painted zones: a grid of 40 m cells, shown as tinted squares over the ground
  const zgrid = { nx: 0, nz: 0, dx: 40, origin: [0, 0], data: null };
  const zoneMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(38, 38).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial({ transparent: true, opacity: 0.38, depthWrite: false }), 20000);
  zoneMesh.count = 0; zoneMesh.renderOrder = 5; zoneMesh.frustumCulled = false; zoneMesh.name = 'city-zones';
  const drawZones = () => {
    if (!zgrid.data) { zoneMesh.count = 0; return; }
    let k = 0; const M = new THREE.Matrix4(), col = new THREE.Color();
    for (let j = 0; j < zgrid.data.length && k < 20000; j++) {
      const z = zgrid.data[j]; if (!z) continue;
      const x = zgrid.origin[0] + ((j % zgrid.nx) + 0.5) * zgrid.dx, zz = zgrid.origin[1] + (Math.floor(j / zgrid.nx) + 0.5) * zgrid.dx;
      M.makeTranslation(x, host.world.heightAt(x, zz) + 3, zz); zoneMesh.setMatrixAt(k, M); zoneMesh.setColorAt(k, col.setHex(ZONE_COLOURS[z - 1])); k++;
    }
    zoneMesh.count = k; zoneMesh.instanceMatrix.needsUpdate = true; if (zoneMesh.instanceColor) zoneMesh.instanceColor.needsUpdate = true;
  };
  const paintAt = (x, z) => {
    if (!zgrid.data) { const f = city.focus(); const R = 6000; Object.assign(zgrid, { nx: Math.ceil(2 * R / 40), nz: Math.ceil(2 * R / 40), origin: [f.centre[0] - R, f.centre[1] - R], data: new Uint8Array(Math.ceil(2 * R / 40) ** 2) }); }
    const r = brush / zgrid.dx;
    const ci = (x - zgrid.origin[0]) / zgrid.dx, ck = (z - zgrid.origin[1]) / zgrid.dx;
    for (let k = Math.floor(ck - r); k <= Math.ceil(ck + r); k++) for (let i = Math.floor(ci - r); i <= Math.ceil(ci + r); i++) {
      if (i < 0 || k < 0 || i >= zgrid.nx || k >= zgrid.nz || Math.hypot(i + 0.5 - ci, k + 0.5 - ck) > r) continue;
      zgrid.data[k * zgrid.nx + i] = paintZone;
    }
    drawZones();
    note.textContent = `${zgrid.data.reduce((a, v) => a + (v ? 1 : 0), 0)} cells painted`;
  };
  const canvas = host.renderer.domElement;
  const lineMat = new THREE.LineBasicNodeMaterial({ color: 0xffd060 });
  const onDown = ev => {
    if (!mode || ev.button !== 0) return;
    const p = host.input.pickGround(ev); if (!p) return;
    if (mode === 'drop') { setMode(null); onRebuild({ drop: p }); return; }
    if (mode === 'paint') { drawing = true; paintAt(p[0], p[1]); }
    if (mode === 'hwy') { drawing = [p]; }
  };
  const onMove = ev => {
    if (!drawing) return;
    const p = host.input.pickGround(ev); if (!p) return;
    if (mode === 'paint') paintAt(p[0], p[1]);
    if (mode === 'hwy') {
      const l = drawing[drawing.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 60) return;
      drawing.push(p);
      if (line) { city.group.remove(line); line.geometry.dispose(); }
      line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(drawing.map(q => new THREE.Vector3(q[0], host.world.heightAt(q[0], q[1]) + 15, q[1]))), lineMat); city.group.add(line);
    }
  };
  const onUp = () => {
    if (mode === 'hwy' && Array.isArray(drawing) && drawing.length > 2) { const stroke = drawing; setMode(null); onRebuild({ highway: stroke }); }
    if (line) { city.group.remove(line); line.geometry.dispose(); line = null; }
    drawing = null;
  };
  canvas.addEventListener('pointerdown', onDown); addEventListener('pointermove', onMove); addEventListener('pointerup', onUp);
  root.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.z !== undefined) { const z = +b.dataset.z; setMode(mode === 'paint' && paintZone === z ? null : 'paint', z); return; }
    const a = b.dataset.a;
    if (a === 'auto') onRebuild({ drop: null });
    if (a === 'drop') setMode(mode === 'drop' ? null : 'drop');
    if (a === 'hwy') setMode(mode === 'hwy' ? null : 'hwy');
    if (a === 'apply') { setMode(null); onRebuild({ zones: zgrid.data ? { ...zgrid, data: zgrid.data.slice() } : null }); }
    if (a === 'clearz') { zgrid.data = null; drawZones(); note.textContent = ''; onRebuild({ zones: null }); }
    if (a === 'clearh') onRebuild({ highways: [] });
  });
  root.addEventListener('input', ev => { if (ev.target.dataset.brush !== undefined) brush = +ev.target.value; });
  root.addEventListener('change', ev => { const k = ev.target.dataset.show; if (k) city.show(k, ev.target.checked); });
  return {
    zoneMesh,
    info(text) { info.innerHTML = text; },
    dispose() { canvas.removeEventListener('pointerdown', onDown); removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); root.parentElement?.remove?.(); },
  };
}

export { ZONES };
