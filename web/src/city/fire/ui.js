// The fire's panel section: play the great fire (story time with a scrubber and its speed), the later fires, the
// start-a-fire tool, random fires while you watch, sound. Plain DOM in the page's own style; no browser dialogs.
export function createFireUI(host, o) {
  const root = host.ui.section('Fire');
  const ev = (o.events ?? []).map(e => `<button data-ev="${e.id}" title="${e.cause} fire, ${o.describe(e)}">${Math.round(e.year)} ${e.cause}</button>`).join('');
  root.innerHTML = `
    <div class="c-row"><b>The great fire, ${o.great ? Math.floor(o.great.year) : '—'}</b><br>
      <button data-a="great">Play</button><button data-a="pause">Pause</button>
      <span class="f-rate"><button data-r="300">×300</button><button data-r="900" class="on">×900</button><button data-r="3600">×3600</button></span>
      <br><input type="range" min="0" max="1000" value="0" data-scrub style="width:100%">
      <div class="f-clock" style="font-size:11px;opacity:.85"></div></div>
    <div class="c-row" style="margin-top:6px"><b>Later fires</b><br>${ev || '<span style="opacity:.6">none</span>'}</div>
    <div class="c-row" style="margin-top:6px"><b>Start a fire</b> <span style="opacity:.7;font-size:11px">in any year, with that year's buildings and fire service</span><br>
      <button data-a="tool">Pick a building</button><button data-a="clear">Clear</button>
      <br><label><input type="checkbox" data-random> random fires while I watch</label> <label><input type="checkbox" data-sound> sound</label></div>
    <div class="f-out" style="margin-top:6px;font-size:12px;opacity:.9"></div>`;
  const $ = q => root.querySelector(q), $$ = q => [...root.querySelectorAll(q)];
  const scrub = $('[data-scrub]'), clockEl = $('.f-clock'), out = $('.f-out'), toolBtn = $('[data-a="tool"]'), pause = $('[data-a="pause"]');
  let scrubbing = false;
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.r) { $$('[data-r]').forEach(x => x.classList.toggle('on', x === b)); o.onRate(+b.dataset.r); return; }
    if (b.dataset.ev) { const r = o.events.find(x => x.id === b.dataset.ev); if (r) { out.textContent = o.describe(r); o.onPlayEvent(r); } return; }
    const a = b.dataset.a;
    if (a === 'great') { if (o.great) out.textContent = o.describe(o.great); o.onPlayGreat(); }
    if (a === 'pause') o.onPause();
    if (a === 'tool') { const on = !toolBtn.classList.contains('on'); toolBtn.classList.toggle('on', on); o.onTool(on); }
    if (a === 'clear') { out.textContent = ''; o.onClear(); }
  });
  scrub.addEventListener('input', () => { scrubbing = true; o.onScrub(+scrub.value / 1000); });
  scrub.addEventListener('change', () => { scrubbing = false; });
  root.addEventListener('change', e => { if (e.target.dataset.random !== undefined) o.onRandom(e.target.checked); if (e.target.dataset.sound !== undefined) o.onSound(e.target.checked); });
  return {
    playing(on) { pause.textContent = on ? 'Pause' : 'Resume'; },
    clock(text, f) { clockEl.textContent = text; if (!scrubbing) scrub.value = String(Math.round(Math.max(0, Math.min(1, f)) * 1000)); },
    outcome(rec, text) { out.textContent = text; },
    status(t) { host.ui.status(t); },
    toolOff() { toolBtn.classList.remove('on'); },
    dispose() { root.remove(); },
  };
}
