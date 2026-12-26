// Nakładka w czasie jazdy. Zmienia tylko to, co się naprawdę zmieniło.
import { fmt, gap } from '../store.js';
import { ITEM_ICONS, ITEM_COLORS } from './icons.js';
import { KINDS } from '../sim/items.js';

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const set = (el, v) => { if (el._v !== v) { el._v = v; el.textContent = v; } };
const cls = (el, k, on) => { if (el['_' + k] !== on) { el['_' + k] = on; el.classList.toggle(k, !!on); } };

/** Obrys toru jako ścieżka SVG w kwadracie 0..100. */
export function outline(tr, pad = 6) {
  const X = tr.arc ? tr.mx : tr.x, Y = tr.arc ? tr.my : tr.y, cut = tr.arc ? tr.arc.cut : []; let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < tr.n; i++) { a = Math.min(a, X[i]); b = Math.max(b, X[i]); c = Math.min(c, Y[i]); d = Math.max(d, Y[i]); } const rot = (d - c) > (b - a) * 1.12, W = rot ? d - c : b - a, H = rot ? b - a : d - c, k = (100 - 2 * pad) / Math.max(W, H), ox = (100 - W * k) / 2, oy = (100 - H * k) / 2;
  const map = (x, y) => rot ? [ox + (y - c) * k, oy + (x - a) * k] : [ox + (x - a) * k, oy + (d - y) * k]; let p = '', pen = 'M'; const pt = i => { const [x, y] = map(X[i], Y[i]); p += pen + x.toFixed(1) + ' ' + y.toFixed(1); pen = 'L'; }; for (let i = 0; i < tr.n; i += 9) { pt(i); const k = cut.find(q => q >= i && q < i + 9); if (k !== undefined) { pt(k); pen = 'M'; pt(k + 1); } } if (cut.length) pt(0); else p += 'Z'; return { d: p, map };
}

export class Hud {
  constructor(root) {
    const e = this.el = document.createElement('div'); e.className = 'hud'; e.hidden = true;
    e.innerHTML = `<div class="h-tl"><div class="h-pos chip"><b></b><span></span></div><div class="h-lap chip"></div><ol class="h-list"></ol></div>
      <div class="h-tc"><div class="h-time chip"><b></b><i></i></div><div class="h-sec"><i></i><i></i><i></i></div><div class="h-toast" role="status"></div></div>
      <div class="h-tr"><canvas class="h-map" width="260" height="260"></canvas><div class="h-gaps"><p class="g-a chip"></p><p class="g-b chip"></p></div></div>
      <div class="h-lights">${'<i></i>'.repeat(5)}</div><div class="h-big"></div>
      <div class="h-br"><div class="h-rpm">${'<i></i>'.repeat(14)}</div><div class="h-spd"><b></b><span>km/h</span><em></em></div><div class="h-bat"><div><i></i></div><span>Boost</span></div></div><div class="h-tow chip">W tunelu</div><div class="h-threat chip" hidden><b>Rakieta!</b><span></span></div><div class="h-flash"></div>
      <div class="h-inputs" hidden><div class="i-w"><i></i></div><div class="i-p"><i></i><i></i></div></div><div class="h-item" hidden><i></i><kbd>E</kbd></div><div class="h-side l"></div><div class="h-side r"></div>`; root.append(e);
    const q = s => e.querySelector(s); Object.assign(this, { pos: q('.h-pos b'), of: q('.h-pos span'), posBox: q('.h-pos'), lap: q('.h-lap'), list: q('.h-list'), time: q('.h-time b'), delta: q('.h-time i'), sec: [...e.querySelectorAll('.h-sec i')], toast: q('.h-toast'), map: q('.h-map'), ga: q('.g-a'), gb: q('.g-b'), lights: q('.h-lights'), big: q('.h-big'), rpm: [...e.querySelectorAll('.h-rpm i')], spd: q('.h-spd b'), gear: q('.h-spd em'), bat: q('.h-bat'), fill: q('.h-bat i'), inputs: q('.h-inputs'), tow: q('.h-tow'), iw: q('.i-w i'), ip: [...e.querySelectorAll('.i-p i')], sl: q('.h-side.l'), sr: q('.h-side.r'), item: q('.h-item'), itemI: q('.h-item i'), threat: q('.h-threat'), threatD: q('.h-threat span'), flashE: q('.h-flash') }); this.g = this.map.getContext('2d'); this.toasts = 0;
  }
  setup(race, me, track, theme, { tt = false } = {}) {
    this.race = race; this.me = me; this.tr = track; this.tt = tt; this.item.hidden = !race.items; this._it = null; this.threat.hidden = true; this.el.hidden = false; this.el.classList.toggle('tt', tt); this.o = outline(track, 9); const p = this.path = new Path2D(this.o.d); this.col = theme.ui.main; this.sec.forEach(i => { i.className = ''; }); this.toast.textContent = ''; this.big.textContent = ''; this.lights.className = 'h-lights'; this.list.innerHTML = ''; this.rows = new Map(); this.bg = null; this.frame = 0; set(this.delta, ''); this.delta.className = ''; for (const k of ['pos', 'of', 'lap', 'time', 'spd', 'gear', 'ga', 'gb']) this[k]._v = null; void p;
  }
  hide() { this.el.hidden = true; }
  say(text, kind = '', ms = 2300) { const t = this.toast; t.textContent = text; t.className = 'h-toast on ' + kind; clearTimeout(this.tt1); this.tt1 = setTimeout(() => { t.className = 'h-toast ' + kind; }, ms); }
  shout(text, kind = '', ms = 1100) { const b = this.big; b.textContent = text; b.className = 'h-big'; void b.offsetWidth; b.className = 'h-big on ' + kind; clearTimeout(this.tt2); this.tt2 = setTimeout(() => { b.className = 'h-big ' + kind; }, ms); }
  light(n) { this.lights.className = 'h-lights on n' + n; }
  go() { this.lights.className = 'h-lights go'; setTimeout(() => { this.lights.className = 'h-lights'; }, 700); }
  /** Błysk na cały ekran: przejście przez portal. */
  flash() { const e = this.flashE; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
  /** Kieszeń na power-up: pusta, losująca albo gotowa. Zwraca to, co ma pokazać przycisk dotykowy. */
  #slot(c, n) { const roll = c.roll > 0, k = roll ? KINDS[Math.floor(n / 4) % KINDS.length] : c.item || '', key = (roll ? '~' : '') + k; if (key === this._it) return; this._it = key; this.itemI.innerHTML = ITEM_ICONS[k] || ''; this.item.className = 'h-item' + (roll ? ' roll' : k ? ' on' : ''); this.item.style.setProperty('--ic', ITEM_COLORS[k] || 'transparent'); this.onItem?.(k, roll); }
  sector(k, color) { this.sec[k].className = color; if (k === 2) { clearTimeout(this.ts); this.ts = setTimeout(() => this.sec.forEach(i => { i.className = ''; }), 4200); } }
  update(dt, info) {
    const r = this.race, c = this.me, n = this.frame++; if (!r) return; set(this.spd, String(Math.round(c.v * 3.6))); set(this.gear, info.gear ? String(info.gear) : 'N'); const k = Math.round((info.rpm || 0) * 14.4); if (this._k !== k) { this._k = k; this.rpm.forEach((e, i) => { e.className = i < k ? (i < 7 ? 'a' : i < 11 ? 'b' : 'c') : ''; }); }
    const f = Math.round(c.en * 200) / 2; if (this._f !== f) { this._f = f; this.fill.style.width = f + '%'; } cls(this.bat, 'on', c.boosting); cls(this.tow, 'on', c.tow > 0.3); cls(this.bat, 'low', c.en < 0.08);
    if (this.inputs.hidden === !!info.inputs) this.inputs.hidden = !info.inputs; if (info.inputs) { this.iw.style.transform = `rotate(${-c.st * 110}deg)`; this.ip[0].style.height = c.inp.throttle * 100 + '%'; this.ip[1].style.height = c.inp.brake * 100 + '%'; }
    if (r.items) { this.#slot(c, n); const th = c.shield > 0 ? Infinity : r.items.threat(c), hot = th < 110; if (this.threat.hidden === hot) this.threat.hidden = !hot; if (hot) set(this.threatD, `${Math.max(0, Math.round(th / 5) * 5)} m`); }
    const live = r.phase === 'run', cur = c.lap > 0 ? r.t - c.lapT0 : live && !this.tt ? r.t - r.goT : 0; if (n % 3 === 0) set(this.time, fmt(Math.max(0.001, cur), 1)); if (info.delta != null && c.lap > 0) { set(this.delta, gap(info.delta, 2)); this.delta.className = info.delta <= 0 ? 'good' : 'bad'; } else if (this.delta._v) { set(this.delta, ''); this.delta.className = ''; }
    if (n % 6 === 0) {
      if (!this.tt) { set(this.pos, String(c.pos)); set(this.of, '/' + r.cars.length); set(this.lap, `Okrążenie ${Math.min(r.laps, Math.max(1, c.lap))}/${r.laps}`); const o = r.order, i = o.indexOf(c), a = o[i - 1], b = o[i + 1], T = (x, y) => Math.max(0, (x.prog - y.prog) / Math.max(18, y.v)); set(this.ga, a && live ? `${a.entry.tag} ${gap(T(a, c), 1)}` : ''); set(this.gb, b && live ? `${b.entry.tag} ${gap(-T(c, b), 1)}` : ''); cls(this.ga, 'hot', a && T(a, c) < 1); cls(this.gb, 'hot', b && T(c, b) < 0.8); if (n % 18 === 0) this.#board(o, i); }
      else { set(this.pos, c.lap > 0 ? String(c.lap) : '–'); set(this.of, ' okr.'); set(this.lap, info.best ? 'Rekord ' + fmt(info.best) : 'Brak rekordu'); set(this.ga, info.ghost || ''); set(this.gb, ''); }
      this.#near(r, c);
    }
    if (n % 2 === 0) this.#map(r, c, info.ghostCar);
  }
  /** Ostrzeżenie: ktoś jest obok, poza kadrem. */
  #near(r, c) { let l = 0, q = 0; for (const o of r.cars) { if (o === c || o.ghost) continue; const dx = o.x - c.x, dy = o.y - c.y, A = this.tr.arc, L = this.tr.length, g = o.s - c.s, f = A ? (g > L / 2 ? g - L : g < -L / 2 ? g + L : g) : dx * Math.cos(c.h) + dy * Math.sin(c.h), s = A ? o.d - c.d : -dx * Math.sin(c.h) + dy * Math.cos(c.h); if (f < 3.5 && f > -10 && Math.abs(s) < 5.5) { const v = 1 - Math.max(0, -f - 1) / 9; if (s > 0) l = Math.max(l, v); else q = Math.max(q, v); } } this.sl.style.opacity = l.toFixed(2); this.sr.style.opacity = q.toFixed(2); }
  #board(o, i) { const show = o.length <= 7 ? o : o.filter((_, k) => k < 1 || Math.abs(k - i) <= 2 || (i < 3 && k < 6) || (i > o.length - 4 && k > o.length - 6)), key = show.map(c => c.id + ':' + c.pos + (c.done ? 'd' : '')).join(); if (key === this._b) return; this._b = key; this.list.innerHTML = show.map(c => `<li class="${c === this.me ? 'me' : ''}"><b>${c.pos}</b><i style="background:${c.team.a === '#f6f5f1' ? c.team.b : c.team.a}"></i>${esc(c.entry.tag)}${c.done ? '<s></s>' : ''}</li>`).join(''); }
  #map(r, c, ghost) {
    const g = this.g, W = this.map.width, k = W / 100, m = this.o.map; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, W); g.setTransform(k, 0, 0, k, 0, 0); g.lineJoin = 'round'; g.strokeStyle = 'rgba(14,15,19,.55)'; g.lineWidth = 7.4; g.stroke(this.path); g.strokeStyle = '#fff'; g.lineWidth = 3.4; g.stroke(this.path); const A = this.tr.arc, [sx, sy] = A ? m(this.tr.mx[0], this.tr.my[0]) : m(this.tr.x[0], this.tr.y[0]); g.fillStyle = '#e3372c'; g.fillRect(sx - 1.6, sy - 1.6, 3.2, 3.2);
    const dot = (o, R, col, ring) => { const [x, y] = A ? m(...this.tr.mapXY(o)) : m(o.x, o.y); g.beginPath(); g.arc(x, y, R, 0, 7); g.fillStyle = col; g.fill(); if (ring) { g.lineWidth = ring; g.strokeStyle = '#14151a'; g.stroke(); } }; for (const o of r.cars) if (o !== c) dot(o, 2.9, o.team.a === '#f6f5f1' ? o.team.b : o.team.a, 0.9); if (ghost && !ghost.hidden) dot(ghost, 2.9, '#4fb4ff', 0.9); dot(c, 4.4, '#ff4326', 1.5);
  }
}
