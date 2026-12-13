// The fire's sound, from Daedala's sound module (samples made in the page when sound is switched on; Daedala's soundscape
// plays them with distance, side and the air's dulling): the roar of what burns near you (louder and deeper the more of
// it), its crackle, a building falling in where it falls, and the alarm by era: the church bell rung in 1690, a parish
// engine's hand bell, a steam pump's gong and whistle, a motor engine's bell and mechanical siren, a modern engine's
// electronic wail and yelp, each from where its engine is.
import { noise, crackle, collapse, churchBell, handBell, engineGong, steamWhistle, siren, createSoundscape, hear } from 'daedala/sound';

export function createFireSound() {
  let ctx = null, scape = null, S = null, on = false, next = 0;
  function start() {
    if (ctx) { scape.setOn(true); on = true; return; }
    ctx = new AudioContext(); const sr = ctx.sampleRate;
    scape = createSoundscape(ctx);
    S = {
      collapse: [0, 1, 2].map(k => collapse({ sampleRate: sr, size: 0.4 + k * 0.3, material: k === 2 ? 'masonry' : 'timber', seed: 11 + k }).samples),
      church: churchBell({ sampleRate: sr, nominal: 392, strikes: 8, rate: 1.4, decay: 9, seed: 5 }).samples,
      hand: handBell({ sampleRate: sr, pitch: 1500, seconds: 2.5, seed: 6 }).samples,
      gong: engineGong({ sampleRate: sr, pitch: 880, strikes: 4, seed: 7 }).samples,
      whistle: steamWhistle({ sampleRate: sr, pitch: 540, seconds: 1.4, seed: 8 }).samples,
      mech: siren({ sampleRate: sr, kind: 'mechanical', high: 820, rise: 2.5, seconds: 7, seed: 9 }).samples,
      wail: siren({ sampleRate: sr, kind: 'wail', seconds: 9, seed: 10 }).samples,
      yelp: siren({ sampleRate: sr, kind: 'yelp', seconds: 4, seed: 12 }).samples,
    };
    scape.loop('roar', noise(sr, 6, 'brown', 3), { cutoff: 300 });
    scape.loop('crackle', crackle({ sampleRate: sr, seconds: 5, rate: 26, seed: 4 }).samples);
    scape.loop('crackleFar', crackle({ sampleRate: sr, seconds: 5, rate: 60, size: 1.6, seed: 5 }).samples, { cutoff: 1800 });
    scape.setOn(true); on = true;
  }
  const listener = camera => { const r = [1, 0, 0]; camera.updateMatrixWorld(); const e = camera.matrixWorld.elements; r[0] = e[0]; r[1] = e[1]; r[2] = e[2]; return { position: camera.position, right: r }; };
  function at(samples, p, camera, { gain = 1, size = 8, alpha = 0.01 } = {}) {
    if (!on) return;
    const h = hear({ at: p, size, level: gain }, listener(camera), { alpha });
    if (h.gain < 0.004) return;
    scape.play(samples, { gain: h.gain, pan: h.pan, cutoff: h.cutoff });
  }
  return {
    start, stop() { if (scape) scape.setOn(false); on = false; }, get on() { return on; },
    // each frame: what burns ([[x, y, z, MW]]), the camera
    update(dt, burning, camera) {
      if (!on) return;
      const L = listener(camera); let near = 0, all = 0, px = 0;
      for (const b of burning) { const d = Math.hypot(b[0] - L.position.x, b[1] - L.position.y, b[2] - L.position.z); near += b[3] / (1 + (d / 40) ** 2); all += b[3] / (1 + (d / 400) ** 2); px += b[3] * ((b[0] - L.position.x) * L.right[0] + (b[2] - L.position.z) * L.right[2]) / (d + 20); }
      const pan = all > 0 ? Math.max(-1, Math.min(1, px / all)) : 0;
      scape.set('roar', { gain: Math.min(1.1, Math.sqrt(all) * 0.05), cutoff: 180 + 500 * Math.min(1, Math.sqrt(near) * 0.08), pan: pan * 0.6 });
      scape.set('crackle', { gain: Math.min(0.8, near * 0.004), pan });
      scape.set('crackleFar', { gain: Math.min(0.35, Math.sqrt(all) * 0.012), pan: pan * 0.5 });
    },
    collapse(p, camera, { size = 0.6, masonry = false } = {}) { if (S) at(S.collapse[masonry ? 2 : size > 0.6 ? 1 : 0], p, camera, { gain: 1.4, size: 12 }); },
    // the alarm by era, from where it sounds (every few seconds of real time while engines run)
    alarm(kind, p, camera, dt) {
      if (!S) return; next -= dt; if (next > 0) return;
      const s = { buckets: S.church, parish: S.hand, steam: Math.random() < 0.5 ? S.gong : S.whistle, motor: Math.random() < 0.6 ? S.mech : S.gong, modern: Math.random() < 0.6 ? S.wail : S.yelp }[kind];
      if (!s) return;
      next = kind === 'buckets' ? 7 : kind === 'modern' ? 8.5 : 5;
      at(s, p, camera, { gain: kind === 'buckets' ? 3 : 1.6, size: kind === 'buckets' ? 30 : 6, alpha: 0.004 });
    },
  };
}
