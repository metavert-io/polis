// The page's controls: the start screen, the side panel (the world's sliders, the drawing tools, deep time, the share code,
// overlays, the time of day, the flood), sections the city fills, the timeline under deep time, captions, a toast. Plain DOM
// (style.css); no browser dialogs.
import { SLIDERS } from '../world/params.js';

export function createUI(o) {
  const $ = id => document.getElementById(id);
  const panel = $('panel');
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const section = (title, parent = panel) => { const s = el('div', 'sec'); if (title) s.appendChild(el('h3', '', title)); parent.appendChild(s); return s; };
  function slider(parent, label, min, max, value, step, fmt, on, onEnd) {
    const l = el('label', 'ctl'); l.innerHTML = `<div class="row"><span>${label}</span><span class="v"></span></div><input type="range" min="${min}" max="${max}" step="${step}" value="${value}">`;
    const input = l.querySelector('input'), v = l.querySelector('.v'), show = () => (v.textContent = fmt(+input.value));
    input.addEventListener('input', () => { show(); on(+input.value); }); if (onEnd) input.addEventListener('change', () => onEnd(+input.value)); show();
    parent.appendChild(l); return { set: x => { input.value = x; show(); }, el: l, input };
  }
  const button = (parent, text, on, cls = '') => { const b = el('button', cls, text); b.onclick = () => on(b); parent.appendChild(b); return b; };
  const row = parent => { const r = el('div', 'btnrow'); parent.appendChild(r); return r; };

  // ---- the world
  const worldSec = section('The world');
  const sliders = {};
  for (const sd of SLIDERS) {
    const isInt = sd.step === 1 || sd.step === 5, min = sd.min ?? 0, max = sd.max ?? 1, step = sd.step ?? 0.01;
    sliders[sd.key] = slider(worldSec, sd.label, min, max, o.settings[sd.key], step, v => sd.fmt(isInt ? Math.round(v) : v), v => o.onSetting(sd.key, isInt ? Math.round(v) : v));
  }
  const runRow = row(worldSec);
  const runBtn = button(runRow, 'Make this world', () => o.onRun(), 'on');
  const fastBtn = button(runRow, 'Quick (20 s)', b => { b.classList.toggle('on'); o.onFast(b.classList.contains('on')); });
  // ---- drawing
  const drawSec = section('Draw on the land');
  drawSec.appendChild(el('div', 'v', 'Drag on the ground. The world is remade with your strokes.'));
  const drawRow = row(drawSec), drawRow2 = row(drawSec);
  let tool = null, toolBtn = null;
  const setTool = (t, b) => { if (toolBtn) toolBtn.classList.remove('on'); if (tool === t) { tool = null; toolBtn = null; } else { tool = t; toolBtn = b; b.classList.add('on'); } document.body.classList.toggle('drawing', !!tool); o.onTool(tool); };
  for (const [t, label] of [['land', 'Coast: land'], ['sea', 'Coast: sea'], ['spine', 'Mountains'], ['river', 'River']]) button(t === 'land' || t === 'sea' ? drawRow : drawRow2, label, b => setTool(t, b));
  const editRow = row(drawSec);
  button(editRow, 'Undo stroke', () => o.onUndo()); button(editRow, 'Clear', () => o.onClear());
  // ---- the share code
  const shareSec = section('Share this world');
  const codeEl = el('div', 'code', ''); shareSec.appendChild(codeEl);
  button(row(shareSec), 'Copy link', () => o.onShare());
  // ---- looking at it
  const viewSec = section('Look');
  const todS = slider(viewSec, 'Time of day', 0, 24, o.tod, 0.05, v => `${String(Math.floor(v)).padStart(2, '0')}:${String(Math.floor((v % 1) * 60)).padStart(2, '0')}`, v => o.onTime(v));
  const ovRow = row(viewSec), ovRow2 = row(viewSec);
  let ovBtn = null; const overlayBtns = {};
  const setOverlay = (name, b) => { if (ovBtn) ovBtn.classList.remove('on'); if (ovBtn === b) { ovBtn = null; o.onOverlay(null); return; } ovBtn = b; b.classList.add('on'); o.onOverlay(name); };
  for (const [name, label] of [['geology', 'Geology'], ['rain', 'Rain'], ['biome', 'Biome'], ['flood', 'Flood zone']]) overlayBtns[name] = button(ovRow, label, b => setOverlay(name, b));
  const cityOverlayRow = ovRow2;
  // ---- the flood
  const floodSec = section('Test it');
  const floodBtn = button(row(floodSec), 'A 100-year storm', () => o.onFlood(), '');
  const floodNote = el('div', 'v', ''); floodSec.appendChild(floodNote);

  // ---- the top bar and the start screen
  const top = $('top');
  const walk = el('button', '', 'Walk'); walk.onclick = () => o.onWalk(); top.appendChild(walk);
  const home = el('button', '', 'Start'); home.onclick = () => o.onHome(); top.appendChild(home);
  for (const [id, fn] of [['go-tour', () => o.onStart('tour')], ['go-shape', () => o.onStart('shape')], ['go-explore', () => o.onStart('explore')]]) $(id).onclick = fn;
  let toastT = 0;
  return {
    section: title => section(title),
    addCityOverlay(name, label) { overlayBtns[name] = button(cityOverlayRow, label, b => setOverlay(name, b)); },
    setOverlayButton(name) { const b = overlayBtns[name]; if (ovBtn) ovBtn.classList.remove('on'); ovBtn = b ?? null; if (b) b.classList.add('on'); },
    setSettings(s) { for (const [k, c] of Object.entries(sliders)) c.set(s[k]); },
    setCode(c) { codeEl.textContent = c; },
    setTime(t) { todS.set(t); },
    setRunning(on) { runBtn.disabled = on; runBtn.textContent = on ? 'Deep time running…' : 'Make this world'; },
    setFloodNote(t) { floodNote.textContent = t; },
    setFloodRunning(on) { floodBtn.textContent = on ? 'Stop the storm' : 'A 100-year storm'; floodBtn.classList.toggle('on', on); },
    clearTool() { if (toolBtn) toolBtn.classList.remove('on'); tool = null; toolBtn = null; document.body.classList.remove('drawing'); },
    get tool() { return tool; },
    hint(t) { $('hint').textContent = t; },
    status(t) { $('status').textContent = t; },
    timeline(f, label) { const tl = $('timeline'); if (f == null) { tl.classList.remove('on'); return; } tl.classList.add('on'); $('tl-fill').style.width = `${(f * 100).toFixed(1)}%`; $('tl-label').textContent = label ?? ''; },
    caption(k, t) { const c = $('caption'); if (!k) { c.classList.remove('on'); return; } $('cap-k').textContent = k; $('cap-t').textContent = t ?? ''; c.classList.add('on'); },
    toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2200); },
    progress(f, label) { $('fill').style.width = `${(f * 100).toFixed(1)}%`; if (label) $('load').textContent = label; },
    ready() { for (const id of ['go-tour', 'go-shape', 'go-explore']) $(id).disabled = false; $('load').textContent = 'Ready.'; },
    hideStart() { $('start').classList.add('gone'); },
    showStart() { $('start').classList.remove('gone'); },
    walkLabel(walking) { walk.textContent = walking ? 'Fly' : 'Walk'; },
    touring(on) { document.body.classList.toggle('touring', on); },
  };
}
