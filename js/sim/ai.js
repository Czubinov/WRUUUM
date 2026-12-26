// Kierowca AI. Widzi to samo co gracz (położenia i prędkości aut), a na wyjściu daje tylko
// steer / throttle / brake / boost / item. Poziomy różnią się wyłącznie tym, JAK jadą: ile przyczepności
// odważą się użyć, jak precyzyjnie trzymają linię, jak szybko reagują i jak gospodarują baterią.
// Nie ma tu ani dopalania, ani zwalniania pod gracza.
import { SPEC } from './car.js';
import { follow, makeRef } from './follow.js';
import { cornerSpeed, longLimits, pathGeometry, ribbonPath, squeeze, vlim } from './line.js';
import { Craft, GROUND } from './craft.js';
import { wrapPi } from './track.js';

export const LEVELS = [
  { id: 'rekrut',     name: 'Rekrut',     grip: 0.50, spread: 0.050, line: 0.72, noise: 0.55, slip: 0.030, react: [0.42, 0.75], boost: 0.35, brave: 0.35, edge: 0.930, plan: 0.20, desc: 'Hamuje wcześnie i zostawia dużo miejsca. Dobry na pierwszy wyścig.' },
  { id: 'amator',     name: 'Amator',     grip: 0.65, spread: 0.040, line: 0.84, noise: 0.38, slip: 0.022, react: [0.32, 0.55], boost: 0.55, brave: 0.55, edge: 0.935, plan: 0.16, desc: 'Zna tor, ale popełnia błędy. Wybacza jeden kiepski zakręt.' },
  { id: 'zawodowiec', name: 'Pro',        grip: 0.79, spread: 0.030, line: 0.93, noise: 0.22, slip: 0.014, react: [0.24, 0.40], boost: 0.80, brave: 0.80, edge: 0.940, plan: 0.13, desc: 'Czyste okrążenia, wyprzedza z tunelu. Trzeba jechać równo.' },
  { id: 'mistrz',     name: 'Mistrz',     grip: 0.91, spread: 0.020, line: 0.99, noise: 0.10, slip: 0.007, react: [0.18, 0.28], boost: 1.00, brave: 1.00, edge: 0.955, plan: 0.10, desc: 'Blisko granicy opon na każdym metrze. Wygrana to powód do dumy.' },
  { id: 'maszyna',    name: 'Maszyna',    grip: 1.00, spread: 0.000, line: 1.00, noise: 0.00, slip: 0.000, react: [0.10, 0.14], boost: 1.00, brave: 1.00, edge: 0.975, plan: 0.07, minLaps: 3, desc: 'Ta sama fizyka, te same przyciski, zero błędów. Nie do pokonania. Co najmniej 3 okrążenia.' },
];

const STRAIGHT = 1 / 420; // poniżej tej krzywizny jedziemy pasami, powyżej linią
const TH = 4.0, TS = 0.1, NT = Math.round(TH / TS) + 1; // horyzont przewidywania
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
/** Miękkie ograniczenie do przedziału: bez załamań ścieżki przy krawędzi toru. */
const soft = (x, lo, hi, b = 0.7) => x > hi - b ? hi - b * Math.exp((hi - b - x) / b) : x < lo + b ? lo + b * Math.exp((x - lo - b) / b) : x;

/** Tor arcade: w locie, na garbach i na listwach auto przyspiesza tak, jak w zmierzonym przejeździe, a nie jak na płaskiej drodze. */
const arcadePull = (tr, baked, i, j, a) => { const m = (baked.p[j] * baked.p[j] - baked.p[i] * baked.p[i]) / (2 * tr.ds), z = tr.arc.zone[i]; return z === 2 || z === 3 || z === 5 ? m : Math.max(a, Math.min(m, 26)); };

/** Tabele wspólne dla kierowców o tej samej przyczepności na danym torze. */
export function baseTables(tr, baked, grip, line) {
  // baked.d to ścieżka zadawana kierownicy, baked.a to ścieżka, którą auto naprawdę wtedy przejeżdża
  const n = tr.n, d = new Float64Array(n), act = new Float64Array(n);
  for (let i = 0; i < n; i++) { d[i] = baked.d[i] * line; act[i] = baked.a[i] * line; }
  const R = makeRef(tr, d, new Float64Array(n)), a = [0, 0], m = baked.m, v = R.v; R.a = act;
  R.c = new Float64Array(n); R.ck = new Float64Array(n);
  for (let i = 0; i < n; i++) { R.ck[i] = vlim(tr, i, R.k[i], grip); v[i] = R.c[i] = Math.min(130, R.ck[i] * m[i]); }
  for (let q = 2 * n; q > 0; q--) {
    const j = q % n, i = j === 0 ? n - 1 : j - 1; longLimits(v[j], R.k[j], tr.grade[i], 0, 0, grip, a);
    v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * a[1] * 0.985 * R.ds[i]));
  }
  // przewidywany realny profil (z przyspieszaniem): do prognozowania ruchu
  const p = Float64Array.from(v); let lo = 0; for (let i = 0; i < n; i++) if (p[i] < p[lo]) lo = i;
  if (tr.arc && grip >= 0.999) p.set(baked.p); else for (let q = 0; q < n; q++) { const i = (lo + q) % n, j = i + 1 === n ? 0 : i + 1; longLimits(p[i], R.k[i], tr.grade[i], 0, 0, 1, a); if (tr.arc) a[0] = arcadePull(tr, baked, i, j, a[0]); p[j] = Math.min(p[j], Math.sqrt(Math.max(9, p[i] * p[i] + 2 * a[0] * R.ds[i]))); }
  R.p = p;
  // Górna granica, gdy auto jedzie szybciej niż w treningu (boost, tunel): tyle, na ile pozwala przyczepność na rzeczywistej ścieżce.
  const X = new Float64Array(n), Y = new Float64Array(n), K = new Float64Array(n), D = new Float64Array(n), s = R.s = new Float64Array(n), q0 = grip >= 0.999 ? baked.p : p; for (let i = 0; i < n; i++) { X[i] = tr.x[i] - tr.ty[i] * act[i]; Y[i] = tr.y[i] + tr.tx[i] * act[i]; } if (tr.arc) ribbonPath(tr, act, K, D, X); else pathGeometry(X, Y, n, K, D);
  for (let i = 0; i < n; i++) { let c = 0, w = 0; for (let k = -4; k <= 4; k++) { const h = 1 + Math.cos(Math.PI * k / 5); c += h * K[(i + k + n) % n]; w += h; } s[i] = Math.min(130, vlim(tr, i, c / w, grip * 0.985)); }
  for (let q = 2 * n; q > 0; q--) { const j = q % n, i = j === 0 ? n - 1 : j - 1; longLimits(s[j], K[j], tr.grade[i], 0, 0, grip, a); s[i] = Math.min(s[i], Math.sqrt(s[j] * s[j] + 2 * a[1] * 0.96 * (tr.arc ? GROUND[tr.arc.zone[i]] : 1) * D[i])); }
  for (let i = 0; i < n; i++) { const brk = q0[(i + 3) % n] <= q0[i] - 0.05; s[i] = Math.max(s[i], q0[i] * 1.01 + (brk ? 0.8 : 0.25)); } R.q = q0; return R;
}

const cache = new WeakMap();
function tables(tr, baked, grip, line) {
  let m = cache.get(baked); if (!m) cache.set(baked, m = new Map());
  const key = grip.toFixed(4) + '/' + line.toFixed(3); let R = m.get(key); if (!R) m.set(key, R = baseTables(tr, baked, grip, line)); return R;
}

export class AI {
  constructor(tr, baked, level, { rnd = Math.random, rank = 0 } = {}) {
    const L = typeof level === 'number' ? LEVELS[level] : level; this.L = L; this.tr = tr; this.baked = baked; this.rnd = rnd;
    // rozrzut umiejętności w stawce: pierwszy jedzie na 100% poziomu, kolejni minimalnie słabiej
    this.grip = L.grip * (1 - L.spread * rank); this.B = tables(tr, baked, this.grip, L.line);
    const B = this.B, n = tr.n; this.R = { n, d: B.d.slice(), v: B.v.slice(), px: B.px.slice(), py: B.py.slice(), k: B.k.slice(), ds: B.ds.slice(), psi: B.psi.slice() };
    this.dirty = false; this.next = 0; this.T = 0; this.lane = 0; this.sh = 0; this.shr = 0; this.react = L.react[0] + rnd() * (L.react[1] - L.react[0]);
    this.ph = [rnd() * 6.28, rnd() * 6.28]; this.cf = 1; this.cz = -1; this.wantBoost = false; this.attack = false; this.lap = -1; this.lambda = 1e9;
    this.hi = new Float64Array(n); this.lo = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.hi[i] = Math.max(tr.w[i] - 1.05 + Math.min(tr.kl[i], 1.5), baked.a[i] + 0.02); this.lo[i] = Math.min(-(tr.w[i] - 1.05 + Math.min(tr.kr[i], 1.5)), baked.a[i] - 0.02); }
    this.buf = { d: new Float64Array(180), dl: new Float64Array(180), k: new Float64Array(180), v: new Float64Array(180), va: new Float64Array(180), t: new Float64Array(180) };
    this.best = { d: new Float64Array(180), v: new Float64Array(180) }; this.ops = []; this.out = [0, 0]; this.reason = ''; this.craft = tr.arc ? new Craft(this) : null;
  }

  drive(race, c, inp, dt) { inp.item = race.items && c.item ? this.#item(race, c) : 0; this.#steer(race, c, inp, dt); }
  #steer(race, c, inp, dt) {
    if (race.phase === 'grid') { inp.throttle = 0; inp.brake = 1; inp.steer = 0; inp.boost = 0; this.craft?.warm(); return; }
    if (race.mode === 'race' && c.launch < 0) { inp.throttle = race.t >= race.goT + this.react ? 1 : 0; inp.brake = 0; inp.steer = 0; inp.boost = 0; return; }
    if (race.t >= this.next) { this.next = race.t + this.L.plan * (0.9 + 0.2 * this.rnd()); if (this.craft) this.craft.plan(race, c); else this.#plan(race, c); }
    const L = this.L; let shift = 0, vs = 1;
    if (L.noise > 0) { // człowiek nie trzyma linii co do centymetra
      const t = race.t; shift = L.noise * (Math.sin(t * 0.9 + this.ph[0]) * 0.6 + Math.sin(t * 2.1 + this.ph[1]) * 0.4) * (this.ops.length ? 0.35 : 1); this.#corner(c); vs = this.cf;
    }
    const B = this.B, i = c.i, over = c.v > B.q[i] * 1.004 + 0.3; follow(c, this.tr, this.R, inp, shift, vs, over ? B.s : null);
    inp.boost = this.wantBoost && inp.throttle > 0.95 && c.en > 0.01 ? 1 : 0;
    if (this.craft && c.v < 9 && race.t - race.goT > 3 && !(c.air > 0)) { // prawie stoi, np. po uderzeniu w bandę: celuje w punkt na linii przed sobą, jak przy parkowaniu
      const al = wrapPi(Math.atan2(clamp(B.a[(i + 8) % this.tr.n], -this.tr.w[i] * 0.5, this.tr.w[i] * 0.5) - c.d, 14) - wrapPi(c.h - c.psi)); inp.steer = clamp(al * 4, -1, 1); inp.brake = 0; inp.boost = 0; inp.throttle = Math.abs(al) > 1.2 ? 0.5 : 1; return;
    }
    if (c.air > 0) { inp.throttle = 1; inp.brake = 0; inp.boost = this.#trick(c) ? 1 : 0; return; }
    // wynosi na zewnątrz łuku względem planu: odpuść gaz, jak każdy kierowca
    const k = this.tr.k[i]; if (over && Math.abs(k) > 1 / 500) { const wide = (c.d - (this.R.d[i] - B.d[i] + B.a[i]) - shift) * (k > 0 ? -1 : 1); if (wide > 0.4) { inp.boost = 0; inp.throttle *= clamp(1 - (wide - 0.4) / 0.6, 0, 1); if (wide > 1.1) inp.brake = Math.max(inp.brake, 0.3); } }
    this.#guard(c, inp);
  }

  /** Kiedy użyć power-upa. Widzi to samo co gracz: auta wokół, plamy, lecące rakiety. Niższe poziomy zwlekają i nie wybierają chwili. */
  #item(race, c) {
    if (c.itemHeld || c.itemT < 0.02) { if (c.itemT < 0.02) this.wait = this.L.react[1] * (1 + this.rnd() * (1 - this.L.brave) * 9); return 0; } if (c.itemT < this.wait) return 0;
    const I = race.items, t = c.itemT, B = this.B, n = this.tr.n, k = c.item; let ahead = 1e9, A = null, behind = 1e9, around = 0; for (const o of race.cars) { if (o === c || o.gone || o.done) continue; const g = I.gap(c.s, o.s); if (g > 0 && g < ahead) { ahead = g; A = o; } if (g < 0 && -g < behind) behind = -g; if (Math.abs(g) < 40 && !(o.shield > 0) && !(o.safe > 0)) around++; }
    if (this.L.brave < 0.5) return t > this.wait + 1 ? 1 : 0; const near = I.boxes.some(b => { const g = I.gap(c.s, b.s); return g > 0 && g < 70; });
    if (k === 'turbo') { if (c.air) return 0; let room = 0; while (room < 110 && (B.p[(c.i + room + 2) % n] >= B.p[(c.i + room) % n] - 0.3 || B.p[(c.i + room) % n] > 78)) room += 2; return room * this.tr.ds > 105 && c.turbo < 0.1 && !(ahead < 9 && Math.abs(A.d - c.d) < 2) || t > 11 ? 1 : 0; }
    if (k === 'tarcza') return I.threat(c) < 60 || (t > 5 && near) || I.oils.some(o => { const g = I.gap(c.s, o.s); return g > 0 && g < 16 && Math.abs(o.d - c.d) < 2; }) ? 1 : 0;
    if (k === 'olej') return behind > 5 && behind < 32 && !c.air || (t > 6 && near) ? 1 : 0;
    if (k === 'rakieta') return A && ahead > 9 && ahead < 125 && !(A.shield > 0) && !(A.safe > 0) ? 1 : 0;
    return around >= (t > 3.5 ? 1 : 2) || t > 14 ? 1 : 0;
  }
  /** Pudełka do zebrania i plamy oleju do ominięcia na najbliższych metrach. */
  _goals(race, c) {
    const G = this.goals ||= []; G.length = 0; const I = race.items; if (!I) return G; const B = this.B, see = 40 + c.v * 1.3; for (const o of I.oils) { const g = I.gap(c.s, o.s); if (g > 4 && g < see && this.L.brave > 0.4) G.push({ g, i: o.i, d: o.d, bad: true, sh: o.d - B.a[o.i] }); }
    if (!c.item && !(c.roll > 0)) for (const b of I.boxes) { const g = I.gap(c.s, b.s); if (g > 8 && g < see && b.off < race.t + g / Math.max(20, c.v)) G.push({ g, i: b.i, d: b.d, bad: false, sh: b.d - B.a[b.i] }); } return G;
  }

  /** Lot: beczka w powietrzu ładuje baterię, ale tylko dokończona przed lądowaniem. Niższe poziomy próbują rzadziej. */
  #trick(c) {
    if (c.trick > 0 || c.held || c.fall || c.hz < 0.3) return false; const tr = this.tr, J = tr.arc.jumps[(tr.arc.fly[c.i] || 1) - 1], need = SPEC.trickT * (1.06 + (1 - this.L.brave) * 0.5); if (this.air !== J || c.air < 0.1) { this.air = J; this.dare = this.rnd() < this.L.brave * 1.05; } if (!this.dare) return false;
    for (let t = 0.1; t < 5; t += 0.1) { const s = c.s + c.v * t, i = tr.nodeAt(s), z = c.z + c.vz * t - J.g * t * t / 2; if (tr.arc.zone[i] !== 2 && z <= tr.z[i]) return t > need; } return false;
  }

  /** Odruch: ktoś tuż przed maską, na kursie kolizyjnym. Działa co krok, a nie co planowanie. */
  #guard(c, inp) {
    const L = this.tr.length; let need = 0;
    for (const p of this.ops) {
      const o = p.o; let g = o.s - c.s; if (g < -L / 2) g += L; else if (g > L / 2) g -= L; g *= clamp(1 - this.tr.k[c.i] * (o.d + c.d) * 0.5, 0.55, 1.5); if (g < 2.5 || g > 45) continue;
      const ps = this.tr.arc ? o.psi : c.psi, vo = Math.max(0, o.vx * Math.cos(ps) + o.vy * Math.sin(ps)), dv = c.v - vo; if (dv < 0.4) continue;
      const tc = Math.max(0, g - 5.2) / dv, lo = -o.vx * Math.sin(o.psi) + o.vy * Math.cos(o.psi), lc = -c.vx * Math.sin(c.psi) + c.vy * Math.cos(c.psi), dd = Math.abs((o.d + lo * Math.min(tc, 0.7)) - (c.d + lc * Math.min(tc, 0.7))); if (dd > 2.12 + 5 * Math.abs(this.tr.k[c.i])) continue;
      need = Math.max(need, dv * dv / (2 * Math.max(0.25, g - 5.5)));
    }
    if (need > 15) { inp.throttle = 0; inp.boost = 0; inp.brake = Math.max(inp.brake, clamp((need - 8) / 26, 0.2, 1)); } else if (need > 7) { inp.throttle = Math.min(inp.throttle, 0.3); inp.boost = 0; }
  }

  /** Niższe poziomy: w każdym zakręcie trochę inna ocena prędkości, czasem wyraźny błąd. */
  #corner(c) {
    const B = this.B, n = this.tr.n, i = c.i, a = B.v[(i + 40) % n], now = B.v[i], braking = a < now - 6 && c.v > a;
    if (braking && this.cz < 0) { this.cz = 1; const r = this.rnd(); this.cf = 1 + (this.rnd() + this.rnd() - 1) * this.L.slip * 2.2 + (r < this.L.slip * 1.6 && !this.ops.length ? 0.05 + this.L.slip * 3 : 0); }
    else if (!braking && this.cz > 0 && B.v[(i + 12) % n] > now + 4) { this.cz = -1; this.cf = 1; }
  }

  /** Tory klasyczne. Wybór toru jazdy w ruchu: sprawdza kilka przesunięć i bierze to, które daje najwięcej drogi bez kolizji. */
  #plan(race, c) {
    const tr = this.tr, B = this.B, n = tr.n, L = tr.length, i0 = c.i, ops = this.ops; ops.length = 0;
    const psi = B.psi[i0], chi = c.v > 4 ? Math.atan2(c.vy, c.vx) : c.h, sig0 = c.d - B.a[i0], rate0 = c.v > 5 ? clamp(c.v * Math.sin(wrapPi(chi - psi)), -9, 9) : 0;
    let near = 1e9, behind = 1e9, ahead = null;
    for (const o of race.cars) {
      if (o === c || o.ghost || o.respawn > 0.6) continue;
      let g = o.s - c.s; if (g < -L / 2) g += L; else if (g > L / 2) g -= L;
      if (g > 100 || g < -34) continue;
      const vo = o.v > 3 ? Math.atan2(o.vy, o.vx) : o.h, ov = Math.max(0, o.v * Math.cos(wrapPi(vo - o.psi)));
      ops.push({ o, g, sh: o.d - B.a[o.i], v: ov, rho: clamp(ov / B.p[o.i], 0, 1.06), S: new Float64Array(NT), D: new Float64Array(NT), lat: o.v > 3 ? clamp(o.v * Math.sin(wrapPi(vo - o.psi)), -5, 5) : 0, off: Math.abs(o.d) > tr.w[o.i] + 2 });
      if (g > 0 && g < near) { near = g; ahead = ops[ops.length - 1]; } if (g < 0 && -g < behind) behind = -g;
    }
    this._energy(race, c, near, behind, ahead); const goals = this._goals(race, c), pull = goals.some(q => q.bad ? Math.abs(q.sh) < 2.4 : Math.abs(q.sh) < 5.2) && !(goals.some(q => !q.bad && Math.abs(q.sh) < 1.15) && !goals.some(q => q.bad && Math.abs(q.sh) < 2.4)); const lost = Math.abs(c.d) > tr.w[i0] + 1.6 || Math.abs(wrapPi(c.h - c.psi)) > 0.7;
    if (!ops.length && !lost && !pull && (!this.dirty || (Math.abs(sig0) < 0.35 && Math.abs(rate0) < 1.2))) { if (this.dirty) this._clean(); this.T = 0; this.lane = 0; this.reason = 'czysto'; return; }
    // z dala od innych, na swojej linii: jedziemy wyuczony przejazd, dopóki ktoś nie jest naprawdę blisko
    if (!this.dirty && !lost && !pull && near > 34 + Math.max(0, c.v - (ahead ? ahead.v : c.v)) * 2.2 && behind > 9) { this.reason = 'czysto'; return; }

    // prognoza rywali: najpierw bieżące przyspieszenie, potem tempo zbliżone do normalnego w tym miejscu
    for (const p of ops) {
      let s = p.g + c.s, v = p.v; const a0 = clamp(p.o.ax || 0, -46, 14), slow = p.v < 0.55 * B.p[p.o.i], pace = clamp(p.rho, 0.86, 0.985);
      let hold = -1, apexV = 0; if (a0 < -11 && p.v > 18) { let m = 1e9, k = 0; for (let q = 0; q < 110; q += 2) { const w = B.p[(p.o.i + q) % n]; if (w < m) { m = w; k = q; } else if (w > m + 5) break; } if (m * pace < p.v) { apexV = m * pace; hold = s + k * tr.ds; } }
      let y = p.o.d, vy = p.lat, sc = null;
      for (let t = 0; t < NT; t++) {
        const nd = tr.nodeAt(s); p.S[t] = s - c.s;
        if (t) { if (Math.abs(B.k[nd]) < STRAIGHT || p.off) { y += vy * TS; vy *= 0.955; sc = null; } else { if (sc === null) sc = y - B.a[nd]; sc *= 0.975; y = B.a[nd] + sc; } if (!p.off) y = clamp(y, this.lo[nd] - 0.3, this.hi[nd] + 0.3); }
        p.D[t] = y;
        if (hold >= 0 && s < hold) { v = Math.max(apexV, v + Math.min(a0, -20) * TS); s += v * TS; continue; } // hamuje: dohamuje do prędkości łuku i utrzyma ją do szczytu
        const f = hold >= 0 ? 0 : Math.exp(-t * TS / 0.5), tgt = Math.min(B.p[nd] * pace, 106), want = tgt > v ? (slow ? Math.max(1, a0) : Math.min(11, 800 / Math.max(20, v) - 0.0012 * v * v + 1)) : -40; let nv = v + (a0 * f + want * (1 - f)) * TS; if (nv > tgt && v <= tgt) nv = tgt; v = Math.max(0, nv); s += v * TS;
      }
    }
    // kandydaci: linia, bieżące przesunięcie, obie strony każdego bliskiego rywala; na prostej także stałe pasy obok niego
    const T = [[0, 0], [this.T, this.lane], [clamp(sig0, -8, 8), 0]], side = 2.45 + (1 - this.L.brave) * 0.7, straight = Math.abs(B.k[i0]) < STRAIGHT && !lost;
    for (const p of ops) if (p.g > -8 && p.g < 62) { T.push([p.sh + side, 0], [p.sh - side, 0]); if (straight) { const y = p.D[Math.min(NT - 1, 12)]; T.push([y + side, 1], [y - side, 1]); } }
    for (const q of goals) { if (q.bad) { if (Math.abs(q.sh) < 5) T.push([q.sh + 2.8, 0], [q.sh - 2.8, 0]); } else if (Math.abs(q.sh) < 5.2) T.push([q.sh, 0]); }
    let bestJ = -1e9, bestT = 0, bestL = 0, H = 0, plain = false; const seen = [], wide = 2 * tr.w[i0];
    for (const [tq, ln] of T) {
      if (ln && (!straight || tq > this.hi[i0] + 0.2 || tq < this.lo[i0] - 0.2)) continue; const x = clamp(tq, -wide, wide); if (seen.some(z => z[1] === ln && Math.abs(z[0] - x) < 0.35)) continue; seen.push([x, ln]);
      let J = this.#score(c, x, ln, sig0, rate0, ops, lost); if (ln === this.lane && Math.abs(x - this.T) < 0.6) J += 1.6; J -= Math.abs(ln ? x - c.d : x) * 0.10;
      if (J > bestJ) { bestJ = J; bestT = x; bestL = ln; H = this.H; plain = !ln && x === 0 && !this.held && this.dev < 0.45; this.best.d.set(this.buf.dl); this.best.v.set(this.buf.va); }
    }
    this.lane = bestL;
    this.T = bestT; this.reason = lost ? 'powrót' : bestL ? 'pas' : bestT === 0 ? 'linia' : bestT > 0 ? 'lewa' : 'prawa';
    if (plain && !lost && Math.abs(rate0) < 1.6) { if (this.dirty) this._clean(); return; } // nikt nie przeszkadza: czysty, wyuczony przejazd
    this._commit(i0, H);
  }

  /** Symuluje jazdę po ścieżce przesuniętej o x; zwraca przewidywaną drogę minus kary za ryzyko. */
  #score(c, x, lane, sig0, rate0, ops, lost) {
    const tr = this.tr, B = this.B, n = tr.n, i0 = c.i, b = this.buf, a = this.out, m = this.baked.m, STEP = 2, h = tr.ds * STEP;
    // manewr to poprawka do wyuczonej linii: im dalej od niej, tym większy margines przyczepności
    const g = this.grip, slack = 1 - this.L.edge, v0 = Math.max(c.v, 6), lat0 = c.v > 5 ? clamp(c.v * Math.sin(wrapPi(Math.atan2(c.vy, c.vx) - c.psi)), -9, 9) : 0;
    let A = lane ? c.d - x : sig0 - x, tgt = lane ? 0 : x, am = Math.max(0.05, Math.abs(A)), om = lost ? clamp(1.0 * v0 / am, 0.8, 2.2) : clamp(Math.min(2.6, Math.sqrt(11 / am), 0.36 * v0 / am), 0.45, 2.6), Bv = (lane ? lat0 : rate0) + om * A, hold = !!lane, tc = 0;
    const H = this.H = Math.min(178, Math.max(24, Math.ceil(c.v * 3.7 / h) + 12)), out = c.d > this.hi[i0] + 0.3 || c.d < this.lo[i0] - 0.3; let t = 0; this.dev = 0;
    for (let j = 0; j < H; j++) {
      const i = (i0 + j * STEP) % n, vj = Math.max(9, Math.min(B.p[i], c.v + 9 * t)); let e;
      if (hold && Math.abs(B.k[i]) >= STRAIGHT && j > 0) { // koniec prostej: z pasa płynnie na linię przez zakręt
        const pv = b.dl[j - 1], pp = j > 1 ? b.dl[j - 2] : pv; hold = false; tc = t; tgt = 0; A = pv + (pv - pp); om = clamp(Math.min(1.5, Math.sqrt(9 / Math.max(0.05, Math.abs(A)))), 0.5, 1.5); Bv = clamp((pv - pp) / h * vj, -6, 6) + om * A;
      }
      if (hold) { const y = x + (A + Bv * t) * Math.exp(-om * t), S = y - B.a[i]; e = S > 0 ? Math.min(S, this.hi[i] - B.a[i]) : Math.max(S, this.lo[i] - B.a[i]); }
      else { const q = t - tc, S = tgt + (A + Bv * q) * Math.exp(-om * q); e = S > 0 ? squeeze(S, this.hi[i] - B.a[i]) : -squeeze(-S, B.a[i] - this.lo[i]); if (out && j < 40) { const f = j / 40; e = S * (1 - f) + e * f; } }
      b.dl[j] = e; b.d[j] = B.a[i] + e; b.t[j] = t; t += h / vj; const ae = Math.abs(e); if (ae > this.dev) this.dev = ae;
    }
    for (let j = 0; j < H; j++) {
      const i = (i0 + j * STEP) % n, e = b.dl[j], p = j ? b.dl[j - 1] : e, q = j < H - 1 ? b.dl[j + 1] : e, dd = j > 1 ? (q - 2 * e + p) / (h * h) : 0, kk = B.k[i], k2 = kk / Math.max(0.35, 1 - kk * e) + dd;
      b.k[j] = k2; b.v[j] = Math.min(130, B.c[i] * (cornerSpeed(k2, g) / B.ck[i]) * (1 - slack * 0.5 * Math.min(1, Math.abs(e) / 1.2))); if (B.ck[i] >= 129.9) b.v[j] = Math.min(130, cornerSpeed(k2, g * 0.98));
      if (lost) b.v[j] = Math.min(b.v[j], 34 + j * 1.2);
    }
    b.v[H - 1] = Math.min(b.v[H - 1], B.v[(i0 + (H - 1) * STEP) % n]);
    for (let j = H - 1; j > 0; j--) { longLimits(b.v[j], b.k[j], tr.grade[(i0 + j * STEP) % n], 0, 0, g, a); const v = Math.sqrt(b.v[j] * b.v[j] + 2 * a[1] * (0.985 - slack * Math.min(1, Math.abs(b.dl[j]) / 1.2)) * h); if (v < b.v[j - 1]) b.v[j - 1] = v; }
    // przejazd w przód z rywalami
    let v = c.v, s = 0, J = 0, held = false; t = 0; const bo = this.wantBoost ? 1 : 0; let k = 0; const care = 1 + (1 - this.L.brave) * 0.6;
    for (; k < H - 1 && t < TH - TS; k++) {
      const i = (i0 + k * STEP) % n; let cap = b.v[k], tw = 0; const ti = t / TS, tn = Math.floor(ti), tf = ti - tn;
      for (const p of ops) {
        const os = p.S[tn] + (p.S[tn + 1] - p.S[tn]) * tf, raw = os - s; if (raw > 45 || raw < -12) continue;
        const od = p.D[tn] + (p.D[tn + 1] - p.D[tn]) * tf, dl = Math.abs(od - b.d[k]), ck = tr.k[i], wid = 2.2 + Math.min(t, 2) * 0.10 + 7.5 * Math.abs(ck) + (1 - this.L.brave) * 0.4; if (raw > 4 && dl < 2.6) tw = Math.max(tw, Math.pow(1 - (raw - 4) / 56, 0.8) * (1 - dl / 2.6 * 0.6)); if (dl > wid) continue;
        const gap = raw * clamp(1 - ck * (od + b.d[k]) * 0.5, 0.55, 1.5); if (gap < -7) continue;
        if (gap > 0) {
          const ov = (p.S[tn + 1] - p.S[tn]) / TS, gm = 5.7 + 0.022 * v * care; const al = ov + (gap - gm) * 1.7; if (al < cap) cap = Math.max(0, al);
          if (gap < 5.35) J -= 30 * Math.exp(-t / 0.9) * (0.35 + 0.65 * (wid - dl) / wid);
        } else if (gap > -5.6) J -= 26 * Math.exp(-t / 0.8) * (0.35 + 0.65 * (wid - dl) / wid);
        else J -= 1.2 * Math.exp(-t / 0.5); // zajechanie drogi tuż przed nosem
      }
      if (cap < b.v[k] - 0.5 && cap < v + 1) held = true; b.va[k] = Math.min(b.v[k], Math.max(cap, 2));
      longLimits(v, b.k[k], tr.grade[i], bo, tw, 1, a);
      const cap2 = Math.max(cap, Math.sqrt(Math.max(0, v * v - 2 * a[1] * h))); let nv = Math.min(cap2, Math.sqrt(Math.max(4, v * v + 2 * a[0] * h)));
      if (v > b.v[k] + 1.0) J -= (v - b.v[k]) * 0.4 * Math.exp(-t * 0.6);
      t += 2 * h / (v + nv); s += h; v = nv;
    }
    for (let j = k; j < H; j++) b.va[j] = b.v[j]; let got = false;
    for (const q of this.goals || []) { const j = Math.round(q.g / h); if (j >= H) continue; const e = Math.abs(b.d[j] - q.d); if (q.bad) { if (e < 2.4) J -= 26 * (1 - e / 4.8) * this.L.brave; } else if (e < 1.35 && !got) { got = true; J += 9 * this.L.brave; } }
    if (t < TH) s += v * (TH - t); this.held = held;
    for (const p of ops) { const e = s - p.S[NT - 1]; if (p.g > 1) J += 11 * this.L.brave * clamp((e + 9) / 13, 0, 1); else if (p.g < -1 && e < 2) J -= 5; }
    return s + J + v * 0.35;
  }

  /** Wpisuje wybraną ścieżkę do tabel, po których jedzie follow(): wyuczona linia + przesunięcie. */
  _commit(i0, H) {
    const R = this.R, B = this.B, n = this.tr.n, D = this.best.d, V = this.best.v, N = H * 2 - 4, w = q => ((q % n) + n) % n; this.dirty = true;
    for (let q = 0; q < N; q++) {
      const i = w(i0 + q), j = q >> 1; let e = D[j], v = V[j];
      if (q & 1) { const a = D[j ? j - 1 : 0], b = D[j], c = D[j + 1], d = D[j + 2 < H ? j + 2 : j + 1]; e = (-a + 9 * b + 9 * c - d) / 16; v = (V[j] + V[j + 1]) / 2; }
      R.d[i] = B.d[i] + e; R.v[i] = Math.min(v, 130);
    }
    const last = R.d[w(i0 + N - 1)] - B.d[w(i0 + N - 1)]; for (let q = N; q < N + 14; q++) { const i = w(i0 + q); R.d[i] = B.d[i] + last * (1 - (q - N + 1) / 15); R.v[i] = B.v[i]; }
    this.#geom(i0 - 1, N + 16);
  }
  _clean() {
    const R = this.R, B = this.B, n = this.tr.n;
    for (const k of ['d', 'v', 'px', 'py', 'k', 'ds', 'psi']) R[k].set(B[k]); this.dirty = false;
  }
  #geom(from, count) {
    const tr = this.tr, R = this.R, n = tr.n, w = q => ((q % n) + n) % n; if (tr.arc) { ribbonPath(tr, R.d, R.k, R.ds, R.psi, from, count); return; }
    for (let q = from; q < from + count; q++) { const i = w(q); R.px[i] = tr.x[i] - tr.ty[i] * R.d[i]; R.py[i] = tr.y[i] + tr.tx[i] * R.d[i]; }
    for (let q = from; q < from + count - 1; q++) { const i = w(q), j = w(q + 1); R.ds[i] = Math.hypot(R.px[j] - R.px[i], R.py[j] - R.py[i]); }
    for (let q = from + 1; q < from + count - 1; q++) {
      const i = w(q), a = w(q - 1), b = w(q + 1), x1 = R.px[i] - R.px[a], y1 = R.py[i] - R.py[a], x2 = R.px[b] - R.px[i], y2 = R.py[b] - R.py[i], cx = R.px[b] - R.px[a], cy = R.py[b] - R.py[a];
      R.k[i] = 2 * (x1 * y2 - y1 * x2) / (R.ds[a] * R.ds[i] * Math.hypot(cx, cy) || 1e-9); R.psi[i] = Math.atan2(cy, cx);
    }
  }

  /** Bateria: wydaje ją tam, gdzie daje najwięcej czasu, i pilnuje, żeby starczyło do mety. */
  _energy(race, c, near, behind, ahead) {
    const bv = this.baked.bval, cum = this.baked.bcum; if (!bv) { this.wantBoost = c.en > 0.5; return; }
    const left = race.mode === 'race' ? Math.max(0.25, race.laps - Math.max(0, c.prog) / this.tr.length) : Math.max(0.05, 1 - c.s / this.tr.length), budget = (c.en - 0.02) / left + this.baked.harvest * (race.mode === 'race' ? Math.min(1, left) : 0.9);
    let lam = cum.length; for (let q = 0; q < cum.length; q++) if (cum[q][1] <= budget) { lam = q; break; }
    const thr = lam >= cum.length ? 1e9 : cum[lam][0], val = bv[c.i] * 1; let want = val >= thr && val > 0;
    if (this.L.boost < 1) want = want && ((Math.sin(c.i * 0.013 + this.ph[0]) * 0.5 + 0.5) < this.L.boost);
    // walka: boost za czyimś ogonem jest zmarnowany, więc bateria czeka na prostą, na której starczy miejsca na cały atak
    const B = this.B, n = this.tr.n, i = c.i, K = this.tr.arc; let room = 0; while (room < 160 && B.p[(i + room + 2) % n] >= B.p[(i + room) % n] - 0.25 && (!K || B.v[(i + room) % n] > B.p[(i + room) % n] + 2.5 || K.fly[(i + room) % n])) room += 2; room *= this.tr.ds;
    const stuck = near < 24 && ahead && ahead.v < c.v + 4, first = race.mode === 'race' && race.t - race.goT < 9;
    if (this.L.brave > 0.5 && c.v > 14) {
      if (this.attack) { if (!stuck && near > 30 || room < 24 || c.en < 0.015) this.attack = false; }
      else if (stuck && c.v > 30 && c.en > 0.2 && room > 130 && near < 20) this.attack = true;
      if (stuck || this.attack) want = this.attack || c.en > 0.96;
      else if (first && c.en > 0.55) want = true;
      else if (behind < 12 && near > 50 && room > 40 && c.en > (left > 0.4 ? 0.12 : 0.01) && c.v > 42) want = true;
    }
    if (left < 0.22 && c.en > 0.02 && room > 30 && !stuck) want = true; // końcówka: nie ma na co oszczędzać
    if (c.en > 0.93 && val > 0) want = true;
    this.wantBoost = want;
  }
}
