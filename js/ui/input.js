// Klawiatura, pad, dotyk i pochylanie telefonu -> jeden obiekt „raw” dla modułu Pilot.
const KEYS = { ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'boost', ShiftLeft: 'boost', ShiftRight: 'boost', KeyB: 'back', KeyE: 'item', Enter: 'item', KeyX: 'item' };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export class Input {
  constructor(root, settings) {
    this.set = settings; this.down = new Set(); this.on = {}; this.active = false; this.touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches; this.lastKind = this.touch ? 'touch' : 'keys'; this.raw = { left: 0, right: 0, gas: 0, brake: 0, boost: 0, back: 0, item: 0, axis: null, gasA: null, brakeA: null }; this.items = false; this.pad = null; this.prevPad = []; this.tilt = null; this.tap = {}; // stuknięcia krótsze niż klatka: poll() i tak je zobaczy
    addEventListener('keydown', e => { if (e.target.matches?.('input,textarea,select')) return; if (KEYS[e.code]) { if (this.active) { e.preventDefault(); this.lastKind = 'keys'; } this.down.add(KEYS[e.code]); if (!e.repeat) this.tap[KEYS[e.code]] = 1; } if (e.repeat) return; const act = { KeyC: 'camera', KeyR: 'reset', Escape: 'pause', KeyP: 'pause', KeyM: 'mute', KeyF: 'full' }[e.code]; if (act) this.emit(act, e); });
    addEventListener('keyup', e => { if (KEYS[e.code]) this.down.delete(KEYS[e.code]); }); addEventListener('blur', () => this.down.clear());
    this.#touch(root);
  }
  emit(n, e) { this.on[n]?.(e); }
  #touch(root) {
    const el = this.el = document.createElement('div'); el.className = 'touch'; el.hidden = true; el.innerHTML = `<div class="t-steer" aria-label="Sterowanie"><div class="t-track"><i></i></div></div><div class="t-lr"><button class="t-btn" data-k="left" aria-label="W lewo"><svg viewBox="0 0 24 24"><path d="M15 4 7 12l8 8"/></svg></button><button class="t-btn" data-k="right" aria-label="W prawo"><svg viewBox="0 0 24 24"><path d="m9 4 8 8-8 8"/></svg></button></div><div class="t-right"><button class="t-btn t-item" data-k="item" aria-label="Użyj power-upa" hidden></button><button class="t-btn t-boost" data-k="boost">Boost</button><button class="t-btn t-brake" data-k="brake">Hamulec</button></div>`; root.append(el);
    this.tk = {}; for (const b of el.querySelectorAll('[data-k]')) { const k = b.dataset.k, on = v => e => { e.preventDefault(); this.lastKind = 'touch'; this.tk[k] = v; if (v) this.tap[k] = 1; b.classList.toggle('on', !!v); if (v) { try { b.setPointerCapture(e.pointerId); } catch {} } }; b.addEventListener('pointerdown', on(1)); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, on(0)); b.addEventListener('contextmenu', e => e.preventDefault()); }
    const z = el.querySelector('.t-steer'), knob = z.querySelector('i'), track = z.querySelector('.t-track'); let id = null, x0 = 0; this.tx = 0;
    z.addEventListener('pointerdown', e => { e.preventDefault(); id = e.pointerId; try { z.setPointerCapture(id); } catch {} x0 = e.clientX; this.lastKind = 'touch'; const r = z.getBoundingClientRect(); track.style.left = clamp(e.clientX - r.left, 90, Math.max(90, r.width - 90)) + 'px'; track.style.top = clamp(e.clientY - r.top, 40, r.height - 40) + 'px'; z.classList.add('on'); this.tx = 0; });
    z.addEventListener('pointermove', e => { if (e.pointerId !== id) return; const w = 74; let d = e.clientX - x0; if (d > w) { x0 = e.clientX - w; d = w; } if (d < -w) { x0 = e.clientX + w; d = -w; } this.tx = d / w; knob.style.transform = `translateX(${d}px)`; });
    const end = e => { if (e.pointerId !== id) return; id = null; this.tx = 0; knob.style.transform = ''; z.classList.remove('on'); }; z.addEventListener('pointerup', end); z.addEventListener('pointercancel', end); z.addEventListener('contextmenu', e => e.preventDefault());
  }
  /** Znak power-upa na przycisku dotykowym. */
  showItem(html, color, ready) { const b = this.el.querySelector('.t-item'); b.innerHTML = html; b.style.setProperty('--ic', color || 'transparent'); b.classList.toggle('ready', !!ready); }
  /** Pokazuje przyciski dotykowe zgodnie z ustawieniem. */
  layout() { const t = this.set.touchMode || 'pad'; this.el.querySelector('.t-item').hidden = !this.items; this.el.hidden = !(this.active && this.lastKind === 'touch'); this.el.dataset.mode = t; }
  async enableTilt() {
    try { const D = window.DeviceOrientationEvent; if (!D) return false; if (D.requestPermission && await D.requestPermission() !== 'granted') return false; if (!this.tiltOn) { this.tiltOn = true; addEventListener('deviceorientation', e => { if (e.gamma == null) return; const o = (screen.orientation?.angle ?? window.orientation ?? 0); this.tilt = o === 90 ? e.beta : o === -90 || o === 270 ? -e.beta : e.gamma; }); } return true; } catch { return false; }
  }
  /** Lista padów; w niektórych osadzeniach przeglądarka zabrania dostępu i rzuca wyjątkiem. */
  #pads() { if (this.noPads) return []; try { return [...(navigator.getGamepads?.() || [])].filter(q => q?.connected && q.buttons.length > 7); } catch { this.noPads = true; return []; } }
  /** Wibracje pada: krawężniki, pobocze, uderzenia. */
  #pad() { return this.#pads().find(q => q.vibrationActuator?.playEffect); }
  kick(f) { this.#pad()?.vibrationActuator.playEffect('dual-rumble', { duration: 160, strongMagnitude: f, weakMagnitude: f * 0.6 }).catch(() => {}); }
  rumble(c, dt) { this.rt = (this.rt || 0) - dt; if (this.lastKind !== 'pad' || this.rt > 0) return; const s = Math.max(c.surfL, c.surfR), f = (s === 1 ? 0.35 : s === 0 ? 0 : 0.55) * Math.min(1, c.v / 35) + (Math.abs(c.slipR) > 1 && c.v > 12 ? 0.25 : 0); if (f > 0.05) { this.rt = 0.09; this.#pad()?.vibrationActuator.playEffect('dual-rumble', { duration: 110, strongMagnitude: f * 0.6, weakMagnitude: Math.min(1, f) }).catch(() => {}); } }
  /** Stan sterowania na tę klatkę. */
  poll(phase) {
    const r = this.raw, d = this.down; r.left = d.has('left') ? 1 : 0; r.right = d.has('right') ? 1 : 0; r.gas = d.has('gas') ? 1 : 0; r.brake = d.has('brake') ? 1 : 0; r.boost = d.has('boost') ? 1 : 0; r.back = d.has('back') ? 1 : 0; r.item = d.has('item') ? 1 : 0; r.axis = r.gasA = r.brakeA = null;
    const g = this.#pads()[0];
    if (g) { const b = i => g.buttons[i]?.value || 0, ax = g.axes[0] || 0, dz = Math.abs(ax) < 0.10 ? 0 : (Math.abs(ax) - 0.10) / 0.90 * Math.sign(ax), dp = (b(15) > 0.5 ? 1 : 0) - (b(14) > 0.5 ? 1 : 0); if (dz || dp || b(7) > 0.1 || b(6) > 0.1 || b(0) || b(2)) this.lastKind = 'pad'; if (this.lastKind === 'pad') { r.axis = -(dz || dp); r.gasA = b(7) > 0.05 ? b(7) : r.gas || b(0) && !b(6) ? 1 : 0; r.brakeA = b(6) > 0.05 ? b(6) : r.brake; r.boost = b(2) > 0.5 || b(5) > 0.5 || (b(1) > 0.5 && !this.items) ? 1 : r.boost; if (this.items && b(1) > 0.5) r.item = 1; r.back = b(4) > 0.5 ? 1 : 0; } const pr = this.prevPad; for (const [i, a] of this.active ? [[9, 'pause'], [3, 'camera'], [8, 'reset']] : [[12, 'up'], [13, 'down'], [14, 'up'], [15, 'down'], [0, 'ok'], [1, 'esc'], [9, 'ok']]) { if (b(i) > 0.5 && !pr[i]) this.emit(a); pr[i] = b(i) > 0.5; } }
    if (this.lastKind === 'touch') { const m = this.set.touchMode || 'pad', k = this.tk; r.brake = k.brake || 0; r.boost = k.boost || 0; r.item = k.item || 0; if (m === 'pad') r.axis = -this.tx; else if (m === 'tilt' && this.tilt != null) r.axis = -clamp(this.tilt / 26, -1, 1); else { r.left = k.left || 0; r.right = k.right || 0; } r.gas = phase === 'grid' ? 0 : !r.brake; if (phase === 'grid' && (k.boost || k.gas)) r.gas = 1; }
    if (this.active) { if (this.tap.item) r.item = 1; if (this.tap.boost && phase !== 'grid') r.boost = 1; } this.tap = {};
    if (!this.active) { r.left = r.right = r.gas = r.brake = r.boost = r.back = r.item = 0; r.axis = r.gasA = r.brakeA = null; } if (this.el.hidden === (this.active && this.lastKind === 'touch')) this.layout(); return r;
  }
}
