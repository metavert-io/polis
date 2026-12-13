// Getting about, from high over the region down to street level. Fly: drag to look, W/S along the view, A/D sideways, Q/E
// down and up, the wheel to move fast along the view; speed grows with height above the ground (a few m/s at street level,
// hundreds high up), Shift for more. Walk: the same keys at eye height on the ground (Q/E raise and lower the eye). The tour
// moves the camera itself (glide). Never below the ground.
import * as THREE from 'three/webgpu';

export function createCamera(camera, dom, { groundAt }) {
  const keys = new Set(), vel = new THREE.Vector3();
  let yaw = 0, pitch = -0.3, dragging = false, lx = 0, ly = 0, enabled = true, mode = 'fly', eye = 1.7, wheel = 0, capture = false;
  const sync = () => { const d = new THREE.Vector3(); camera.getWorldDirection(d); yaw = Math.atan2(d.x, d.z); pitch = Math.asin(Math.max(-1, Math.min(1, d.y))); };
  const typing = e => e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  addEventListener('keydown', e => { if (typing(e)) return; if (KEYS.includes(e.code)) { keys.add(e.code); e.preventDefault(); glide = null; } });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  dom.addEventListener('pointerdown', e => { if (!enabled || capture || e.button !== 0) return; dragging = true; lx = e.clientX; ly = e.clientY; dom.setPointerCapture(e.pointerId); glide = null; });
  dom.addEventListener('pointerup', e => { dragging = false; dom.releasePointerCapture?.(e.pointerId); });
  dom.addEventListener('pointermove', e => {
    if (!dragging || !enabled || capture) return;
    yaw -= (e.clientX - lx) * 0.0032; pitch = Math.max(-1.55, Math.min(1.4, pitch - (e.clientY - ly) * 0.0032)); lx = e.clientX; ly = e.clientY;
  });
  dom.addEventListener('wheel', e => { if (!enabled) return; wheel += -Math.sign(e.deltaY) * Math.min(4, Math.abs(e.deltaY) / 60); glide = null; e.preventDefault(); }, { passive: false });
  let glide = null;   // { from, to, fromLook, toLook, t, dur }
  const tmp = new THREE.Vector3(), look = new THREE.Vector3();
  const ctl = {
    get mode() { return mode; }, get enabled() { return enabled; }, set enabled(v) { enabled = v; if (v) sync(); },
    set capture(v) { capture = v; if (v) dragging = false; }, get gliding() { return !!glide; },
    setMode(m) { mode = m; if (m === 'walk') { pitch = Math.max(-0.4, Math.min(0.3, pitch)); eye = 1.7; } vel.set(0, 0, 0); },
    lookAt(pos, target) { camera.position.copy(pos); camera.lookAt(target); sync(); glide = null; },
    // fly there over `dur` seconds, easing, along a gentle arc that rises with the distance
    glideTo(pos, target, dur = 3) {
      const d = new THREE.Vector3(); camera.getWorldDirection(d);
      glide = { from: camera.position.clone(), to: pos.clone(), fromLook: camera.position.clone().addScaledVector(d, pos.distanceTo(target)), toLook: target.clone(), t: 0, dur };
    },
    update(dt) {
      if (glide) {
        glide.t += dt; const u = Math.min(1, glide.t / glide.dur), s = u * u * (3 - 2 * u);
        tmp.lerpVectors(glide.from, glide.to, s); tmp.y += Math.sin(Math.PI * s) * glide.from.distanceTo(glide.to) * 0.12;
        look.lerpVectors(glide.fromLook, glide.toLook, s);
        tmp.y = Math.max(tmp.y, groundAt(tmp.x, tmp.z) + 2);
        camera.position.copy(tmp); camera.lookAt(look); sync();
        if (u >= 1) glide = null;
        return;
      }
      if (!enabled) return;
      const f = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)), r = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
      const g = groundAt(camera.position.x, camera.position.z), above = Math.max(1, camera.position.y - g);
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const want = new THREE.Vector3();
      if (mode === 'walk') {
        const fl = new THREE.Vector3(f.x, 0, f.z).normalize();
        if (keys.has('KeyW') || keys.has('ArrowUp')) want.add(fl); if (keys.has('KeyS') || keys.has('ArrowDown')) want.sub(fl);
        if (keys.has('KeyD') || keys.has('ArrowRight')) want.sub(r); if (keys.has('KeyA') || keys.has('ArrowLeft')) want.add(r);
        if (want.lengthSq()) want.normalize().multiplyScalar(fast ? 6 : 1.8);
        if (keys.has('KeyE')) eye = Math.min(60, eye + dt * (2 + eye)); if (keys.has('KeyQ')) eye = Math.max(1.7, eye - dt * (2 + eye));
        vel.lerp(want, 1 - Math.exp(-dt * 6));
        camera.position.addScaledVector(vel, dt);
        const gg = groundAt(camera.position.x, camera.position.z), bob = vel.lengthSq() > 0.2 && eye < 2 ? Math.sin(performance.now() / 1000 * (fast ? 9 : 6)) * 0.025 : 0;
        camera.position.y += (gg + eye + bob - camera.position.y) * Math.min(1, dt * 10);
      } else {
        if (keys.has('KeyW') || keys.has('ArrowUp')) want.add(f); if (keys.has('KeyS') || keys.has('ArrowDown')) want.sub(f);
        if (keys.has('KeyD') || keys.has('ArrowRight')) want.sub(r); if (keys.has('KeyA') || keys.has('ArrowLeft')) want.add(r);
        if (keys.has('KeyE')) want.y += 1; if (keys.has('KeyQ')) want.y -= 1;
        const speed = Math.min(2500, 4 + above * 0.9) * (fast ? 3 : 1);
        if (want.lengthSq()) want.normalize().multiplyScalar(speed);
        vel.lerp(want, 1 - Math.exp(-dt * (want.lengthSq() ? 3.5 : 2.5)));
        if (wheel) { camera.position.addScaledVector(f, wheel * Math.min(3000, 2 + above * 0.18)); wheel = 0; }
        camera.position.addScaledVector(vel, dt);
        camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 1.2);
        camera.position.y = Math.min(camera.position.y, 60000);
      }
      camera.lookAt(look.copy(camera.position).add(f));
    },
  };
  sync();
  return ctl;
}
