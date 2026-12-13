// On-screen controls for phones and tablets, plus gamepad polling.
// Both feed the same Input object as the keyboard: analog axes and "virtual" keys.

export const isTouch = () => document.body.classList.contains('touch');

/** Detect a touch-first device and tag <body> so CSS and text can adapt. */
export function detectTouch() {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches || ('ontouchstart' in window && navigator.maxTouchPoints > 0);
  document.body.classList.toggle('touch', !!coarse);
  return !!coarse;
}

// Buttons: key they press, label on foot, label in the skimmer (null hides it there).
const BUTTONS = [
  { key: 'KeyE', label: 'Use', ride: null, cls: 'big use' },
  { key: 'Space', label: 'Jump', ride: 'Drift' },
  { key: 'ShiftLeft', label: 'Run', ride: 'Boost', toggle: true },
  { key: 'KeyC', label: 'Sneak', ride: null, toggle: true },
  { key: 'KeyQ', label: 'Stake', ride: 'Stake' },
  { key: 'KeyF', label: 'Board', ride: 'Leave', cls: 'board' },
  { key: 'KeyR', label: 'Call', ride: null },
];

let ui = null;

export function setupTouch(input, root) {
  if (!detectTouch()) return null;
  const el = document.createElement('div');
  el.id = 'touchUI';
  el.innerHTML = `
    <div id="lookZone"></div>
    <div id="stickZone"><div id="stickBase"><div id="stickKnob"></div></div></div>
    <div id="touchTop">
      <button data-key="KeyM" class="tb pill">Map</button>
      <button data-key="Escape" class="tb pill" aria-label="Pause">❚❚</button>
    </div>
    <div id="touchBtns">${BUTTONS.map((b) => `<button data-key="${b.key}" class="tb ${b.cls || ''}"${b.toggle ? ' data-toggle="1"' : ''}>${b.label}</button>`).join('')}</div>`;
  root.appendChild(el);

  // iOS Safari: stop pinch and double-tap zoom while playing
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

  // movement stick: appears under the thumb wherever it lands in the left zone
  const zone = el.querySelector('#stickZone');
  const base = el.querySelector('#stickBase');
  const knob = el.querySelector('#stickKnob');
  let stickId = null, cx = 0, cy = 0;
  const radius = () => base.offsetWidth * 0.4;
  zone.addEventListener('touchstart', (e) => {
    if (stickId !== null) return;
    const t = e.changedTouches[0];
    stickId = t.identifier; cx = t.clientX; cy = t.clientY;
    const h = base.offsetWidth / 2;
    base.style.left = `${cx - h}px`; base.style.top = `${cy - h}px`; base.classList.add('on');
    e.preventDefault();
  }, { passive: false });
  zone.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== stickId) continue;
      const R = radius();
      let dx = t.clientX - cx, dy = t.clientY - cy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      // small dead zone so a resting thumb does not drift
      const m = Math.hypot(dx, dy) / R;
      const k = m < 0.12 ? 0 : (m - 0.12) / 0.88 / (m || 1);
      input.analog.x = (dx / R) * k; input.analog.y = (-dy / R) * k;
    }
    e.preventDefault();
  }, { passive: false });
  const endStick = (e) => {
    for (const t of e.changedTouches) if (t.identifier === stickId) {
      stickId = null; input.analog.x = input.analog.y = 0;
      knob.style.transform = ''; base.classList.remove('on');
      base.style.left = base.style.top = '';
    }
  };
  zone.addEventListener('touchend', endStick);
  zone.addEventListener('touchcancel', endStick);

  // look: drag anywhere that is not the stick or a button
  const look = el.querySelector('#lookZone');
  let lookId = null, lx = 0, ly = 0;
  look.addEventListener('touchstart', (e) => {
    if (lookId !== null) return;
    const t = e.changedTouches[0]; lookId = t.identifier; lx = t.clientX; ly = t.clientY; e.preventDefault();
  }, { passive: false });
  look.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== lookId) continue;
      input.mouseDX += (t.clientX - lx) * 1.6; input.mouseDY += (t.clientY - ly) * 1.6;
      lx = t.clientX; ly = t.clientY;
    }
    e.preventDefault();
  }, { passive: false });
  const endLook = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
  look.addEventListener('touchend', endLook);
  look.addEventListener('touchcancel', endLook);

  // buttons: hold-style by default, toggles for run/sneak
  el.querySelectorAll('button.tb').forEach((b) => {
    const key = b.dataset.key;
    const toggle = !!b.dataset.toggle;
    b.addEventListener('touchstart', (e) => {
      e.preventDefault();
      navigator.vibrate?.(8);
      if (key === 'Escape') { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); return; }
      if (toggle) {
        const on = !input.virtual.has(key);
        on ? input.virtual.add(key) : input.virtual.delete(key);
        b.classList.toggle('on', on);
        return;
      }
      input.virtual.add(key); input.press(key); b.classList.add('on');
    }, { passive: false });
    const up = (e) => { e.preventDefault(); if (!toggle) { input.virtual.delete(key); b.classList.remove('on'); } };
    b.addEventListener('touchend', up, { passive: false });
    b.addEventListener('touchcancel', up, { passive: false });
  });

  ui = { el, input, btns: Object.fromEntries([...el.querySelectorAll('#touchBtns .tb')].map((b) => [b.dataset.key, b])), riding: null };
  return el;
}

/**
 * Per-frame context for the on-screen buttons: relabel them in the skimmer,
 * hide the ones that do nothing there, and make Use / Board glow when they apply.
 */
export function updateTouch({ riding, canUse, canBoard }) {
  if (!ui) return;
  if (ui.riding !== riding) {
    ui.riding = riding;
    ui.el.classList.toggle('riding', riding);
    for (const b of BUTTONS) {
      const btn = ui.btns[b.key];
      const label = riding ? b.ride : b.label;
      btn.classList.toggle('hidden', !label);
      if (label) btn.textContent = label;
      // drop sneak when boarding so the player is not stuck quiet-walking later
      if (!label && b.toggle) { ui.input.virtual.delete(b.key); btn.classList.remove('on'); }
    }
  }
  ui.btns.KeyE.classList.toggle('ready', !!canUse);
  ui.btns.KeyF.classList.toggle('ready', !!canBoard);
}

/** Release every held touch input, e.g. when the game pauses. */
export function releaseTouch() {
  if (!ui) return;
  ui.input.analog.x = ui.input.analog.y = 0;
  for (const b of Object.values(ui.btns)) { ui.input.virtual.delete(b.dataset.key); b.classList.remove('on'); }
}

/** Swap keyboard wording for the on-screen button names on touch devices. */
const TOUCH_WORDS = [
  [/\bHold E\b/g, 'Hold USE'], [/\bPress F\b/g, 'Tap BOARD'], [/\bPress R\b/g, 'Tap CALL'], [/\bPress M\b/g, 'Tap MAP'],
  [/\(C\)/g, '(SNEAK)'], [/\(Q\)/g, '(STAKE)'], [/\(E\)/g, '(USE)'], [/Shift boosts, Space drifts/g, 'BOOST speeds up, DRIFT slides'],
];
export const touchWords = (s) => (typeof s === 'string' && isTouch() ? TOUCH_WORDS.reduce((a, [r, t]) => a.replace(r, t), s) : s);


// Standard-mapping gamepad: left stick move, right stick look, A jump/drift, X use,
// Y board, B sneak, RT sprint/boost, LB stake, RB call skimmer, Back map, Start pause.
const MAP = { 0: 'Space', 2: 'KeyE', 3: 'KeyF', 1: 'KeyC', 7: 'ShiftLeft', 4: 'KeyQ', 5: 'KeyR', 8: 'KeyM' };
const prev = {};
export function pollGamepad(input, onPause) {
  const pads = navigator.getGamepads?.() || [];
  const gp = [...pads].find((p) => p && p.connected);
  if (!gp) { if (input.padActive) { input.analog.x = input.analog.y = 0; input.lookX = input.lookY = 0; input.padActive = false; } return; }
  const dz = (v) => (Math.abs(v) < 0.15 ? 0 : v);
  input.padActive = true;
  input.analog.x = dz(gp.axes[0] || 0);
  input.analog.y = -dz(gp.axes[1] || 0);
  input.lookX = dz(gp.axes[2] || 0);
  input.lookY = dz(gp.axes[3] || 0) * (input.invertY ? -1 : 1);
  for (const [i, key] of Object.entries(MAP)) {
    const b = gp.buttons[i];
    const down = !!b && (b.pressed || b.value > 0.5);
    if (down) { input.virtual.add(key); if (!prev[i]) input.press(key); } else if (prev[i]) input.virtual.delete(key);
    prev[i] = down;
  }
  const st = gp.buttons[9]?.pressed;
  if (st && !prev.start) onPause();
  prev.start = st;
}
