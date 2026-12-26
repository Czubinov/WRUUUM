// Trening na pełnej fizyce: poprawia ścieżkę i mnożnik prędkości tak, żeby auto prowadzone przez follow()
// przejechało okrążenie jak najszybciej, nie wyjeżdżając poza legalny obszar.
// Każda próba to symulacja fragmentu toru od zapisanego stanu do momentu, w którym różnice znikają.
import { makeCar, placeCar, stepCar } from '../../js/sim/car.js';
import { follow, makeRef } from '../../js/sim/follow.js';
import { vlim, longLimits, ribbonPath } from '../../js/sim/line.js';
import { rng } from './optline.mjs';

const DT = 1 / 120, KEYS = ['x', 'y', 'h', 'vx', 'vy', 'r', 'st', 'en', 'i', 'q', 's', 'd', 'psi', 'u', 'w', 'v', 'ay', 'surfL', 'surfR', 'z', 'vz', 'air', 'turbo', 'jz'], NK = KEYS.length;
const [IX_R, IX_S, IX_D, IX_V, IX_Z, IX_T] = ['r', 's', 'd', 'v', 'z', 'turbo'].map(k => KEYS.indexOf(k));

export class Refiner {
  constructor(tr, d, { hi, lo, tol = 0.05, pen = 2.5 }) {
    const n = this.n = tr.n; Object.assign(this, { tr, hi, lo, tol, pen });
    this.R = makeRef(tr, d, new Float64Array(n)); this.m = new Float64Array(n).fill(0.985);
    this.vl = new Float64Array(n); this.lim(0, n * 2, true);
    this.car = makeCar(0); this.inp = { steer: 0, throttle: 0, brake: 0, boost: 0 };
    this.S = new Float64Array(n * NK); this.back = new Float64Array(n); // stan w pierwszym kroku za węzłem i czas od przecięcia węzła
    this.dT = new Float64Array(n); this.dP = new Float64Array(n);       // czas i kara na odcinku węzeł -> następny
    this.lap();
  }
  #save(c, i) { const S = this.S, o = i * NK; S[o] = c.x; S[o + 1] = c.y; S[o + 2] = c.h; S[o + 3] = c.vx; S[o + 4] = c.vy; S[o + 5] = c.r; S[o + 6] = c.st; S[o + 7] = c.en; S[o + 8] = c.i; S[o + 9] = c.q; S[o + 10] = c.s; S[o + 11] = c.d; S[o + 12] = c.psi; S[o + 13] = c.u; S[o + 14] = c.w; S[o + 15] = c.v; S[o + 16] = c.ay; S[o + 17] = c.surfL; S[o + 18] = c.surfR; S[o + 19] = c.z; S[o + 20] = c.vz; S[o + 21] = c.air; S[o + 22] = c.turbo; S[o + 23] = c.jz || 0; }
  #load(c, i) { const S = this.S, o = i * NK; c.x = S[o]; c.y = S[o + 1]; c.h = S[o + 2]; c.vx = S[o + 3]; c.vy = S[o + 4]; c.r = S[o + 5]; c.st = S[o + 6]; c.en = S[o + 7]; c.i = S[o + 8]; c.q = S[o + 9]; c.s = S[o + 10]; c.d = S[o + 11]; c.psi = S[o + 12]; c.u = S[o + 13]; c.w = S[o + 14]; c.v = S[o + 15]; c.ay = S[o + 16]; c.surfL = S[o + 17]; c.surfR = S[o + 18]; c.z = S[o + 19]; c.vz = S[o + 20]; c.air = S[o + 21]; c.turbo = S[o + 22]; c.jz = S[o + 23]; c.fall = c.trick = c.tricks = 0; }
  /** Rzeczywisty przejazd dokładnie w węzłach (stany są zapisywane w pierwszym kroku ZA węzłem) i lekko wygładzony. */
  #atNodes(ix, win) {
    const { n, S, back, tr } = this, raw = new Float64Array(n), out = new Float64Array(n), off = i => back[i] * S[i * NK + IX_V] / tr.ds;
    for (let i = 0; i < n; i++) { const p = i === 0 ? n - 1 : i - 1, a = -1 + off(p), b = off(i), f = b - a > 1e-6 ? -a / (b - a) : 1; raw[i] = S[p * NK + ix] + (S[i * NK + ix] - S[p * NK + ix]) * f; }
    let W = 0; for (let k = -win; k <= win; k++) W += 0.5 + 0.5 * Math.cos(Math.PI * k / (win + 1)); for (let i = 0; i < n; i++) { let v = 0; for (let k = -win; k <= win; k++) v += raw[(i + k + n) % n] * (0.5 + 0.5 * Math.cos(Math.PI * k / (win + 1))); out[i] = v / W; } return out;
  }
  actD() { return this.#atNodes(IX_D, 4); }
  actV() { return this.#atNodes(IX_V, 1); }
  /** Krzywa graniczna: prędkość w łuku * mnożnik, cofnięta przez zdolność hamowania. */
  lim(from, count, all = false) {
    const { tr, R, m, vl, n } = this, a = [0, 0];
    const vc = i => Math.min(130, vlim(tr, i, R.k[i], 1) * m[i]);
    if (all) for (let i = 0; i < n; i++) vl[i] = vc(i);
    for (let q = from + count; q > from; q--) {
      const j = ((q % n) + n) % n, i = j === 0 ? n - 1 : j - 1; longLimits(vl[j], R.k[j], tr.grade[i], 0, 0, 1, a);
      vl[i] = Math.min(vc(i), Math.sqrt(vl[j] * vl[j] + 2 * a[1] * 0.985 * R.ds[i]));
    }
    R.v = vl;
  }
  viol(c) { const i = c.i, o = c.d > 0 ? c.d - this.hi[i] : this.lo[i] - c.d; return o > this.tol ? o - this.tol : 0; }
  /** Okrążenia lotne do stanu ustalonego; zapisuje stany, czasy i kary dla każdego węzła. */
  lap(laps = 3) {
    const { tr, R, car: c, inp, n } = this; placeCar(c, tr, 0, R.d[0], this.vl[0] * 0.97); c.ay = 0; c.surfL = c.surfR = 0;
    let t = 0, p = 0, lastT = -1, lastP = 0, lastN = -1;
    for (let L = 0; L < laps; L++) {
      let moved = 0, guard = 0;
      while (moved < n && guard++ < 60000) {
        follow(c, tr, R, inp); inp.boost = 0; const pi = c.i; stepCar(c, inp, tr, DT); t += DT; p += this.viol(c) * DT;
        if (c.i !== pi) {
          const steps = (c.i - pi + n) % n; if (steps > 12 || c.fall) { this.T = 1e9; this.P = 1e9; return; }
          for (let z = 1; z <= steps; z++) {
            const nd = (pi + z) % n, bk = ((c.s - nd * tr.ds + tr.length) % tr.length) / Math.max(5, c.v), tc = t - bk;
            if (lastN >= 0) { this.dT[lastN] = tc - lastT; this.dP[lastN] = p - lastP; } lastN = nd; lastT = tc; lastP = p; this.back[nd] = bk; this.#save(c, nd); moved++;
          }
        }
      }
      if (guard >= 60000) { this.T = 1e9; this.P = 1e9; return; }
    }
    let T = 0, P = 0; for (let i = 0; i < n; i++) { T += this.dT[i]; P += this.dP[i]; } this.T = T; this.P = P; this.#grounded();
  }
  /** Symuluje od węzła a; zwraca zmianę kosztu względem odniesienia po zbiegnięciu stanów. rec = zapisz nowy przebieg jako odniesienie. */
  local(a, minEnd, rec = false, cap = 1000) {
    const { tr, R, car: c, inp, n, S, dT, dP } = this; this.#load(c, a); let t = 0, p = 0, trav = 0, guard = 0, ref = 0, rp = 0, lastN = a, lastT = -this.back[a], lastP = 0; const t0 = -this.back[a];
    while (guard++ < 14000) {
      follow(c, tr, R, inp); inp.boost = 0; const pi = c.i; stepCar(c, inp, tr, DT); t += DT; p += this.viol(c) * DT;
      if (c.i !== pi) {
        const steps = (c.i - pi + n) % n; if (steps > 12 || c.v < 6 || c.fall) return 1e9;
        for (let z = 1; z <= steps; z++) {
          const nd = (pi + z) % n; trav++; ref += dT[lastN]; rp += dP[lastN]; const bk = ((c.s - nd * tr.ds + tr.length) % tr.length) / c.v, tc = t - bk, o = nd * NK;
          const conv = trav >= minEnd && z === steps && Math.abs(c.v - S[o + IX_V]) < 0.012 && Math.abs(c.d - S[o + IX_D]) < 0.015 && Math.abs(c.r - S[o + IX_R]) < 0.015 && (!tr.arc || Math.abs(c.z - S[o + IX_Z]) < 0.02 && Math.abs(c.turbo - S[o + IX_T]) < 0.02);
          if (rec) { dT[lastN] = tc - lastT; dP[lastN] = p - lastP; if (!conv) { this.back[nd] = bk; this.#save(c, nd); } }
          lastN = nd; lastT = tc; lastP = p;
          if (conv) return (tc - t0 - ref) + this.pen * (p - rp);
        }
        if (trav > cap) return 1e9;
        if (!rec && trav > minEnd && (t - ref) + this.pen * (p - rp) > 0.12) return 1e9; // wyraźnie gorzej: nie ma sensu liczyć dalej
      }
    }
    return 1e9;
  }
  search(seconds, seed = 1, log = null) {
    const { n, R, m, hi, lo } = this, rnd = rng(seed * 104729 + 7), t0 = performance.now(), end = t0 + seconds * 1000; let it = 0, acc = 0, since = 0, nextLog = t0 + 20000;
    const w = q => ((q % n) + n) % n; let best = { J: this.T + this.pen * this.P, d: R.d.slice(), m: m.slice() };
    while (performance.now() < end) {
      const p = (performance.now() - t0) / (seconds * 1000), cen = Math.floor(rnd() * n), kind = rnd(), onPath = kind < 0.62, onV = kind > 0.45;
      const wd = Math.round(4 * Math.exp(rnd() * 2.6)), od = [], om = [], sh = 0.5 + 0.5 * (1 - p);
      for (let q = -wd; q <= wd; q++) { od.push(R.d[w(cen + q)]); om.push(m[w(cen + q)]); }
      const s1 = rnd() * 2 - 1, s2 = rnd() * 2 - 1, A1 = onPath ? s1 * Math.abs(s1) * (0.8 * sh * (1 - p) + 0.03) * Math.min(1, wd / 14) : 0, A2 = onV ? s2 * Math.abs(s2) * (0.035 * (1 - p) + 0.002) : 0;
      for (let q = -wd; q <= wd; q++) { const i = w(cen + q), f = (0.5 + 0.5 * Math.cos(Math.PI * q / (wd + 1))) * this.free[i]; if (A1) R.d[i] = Math.min(hi[i] + 0.4, Math.max(lo[i] - 0.4, R.d[i] + A1 * f)); if (A2) m[i] = Math.min(this.tr.arc ? 1.3 : 1.08, Math.max(this.tr.arc ? 0.6 : 0.75, m[i] + A2 * f)); }
      this.#geo(cen, wd); this.lim(cen - 130, 130 + wd + 3);
      const a = w(cen - wd - 135), len = wd * 2 + 135 + 25, dC = this.local(a, len); it++;
      if (dC < -1e-5) { acc++; since++; this.local(a, len, true); if (since > 120) { since = 0; this.#check(best); } }
      else this.#undo(cen, wd, od, om);
      if (log && performance.now() > nextLog) { let T = 0, P = 0; for (let i = 0; i < n; i++) { T += this.dT[i]; P += this.dP[i]; } log(`  ${((performance.now() - t0) / 1000).toFixed(0)}s prób ${it} przyjętych ${acc} T=${T.toFixed(3)} kara=${P.toFixed(4)}`); nextLog += 20000; }
    }
    this.#check(best); R.d.set(best.d); m.set(best.m); this.#all(); this.lap(4);
    return { T: this.T, P: this.P, it, acc };
  }
  #check(best) { this.lap(); const J = this.T + this.pen * this.P; if (J < best.J) { best.J = J; best.d.set(this.R.d); best.m.set(this.m); } else if (J > best.J + 0.05) { this.R.d.set(best.d); this.m.set(best.m); this.#all(); this.lap(); } }
  #all() { this.#geo(0, this.n >> 1); this.lim(0, this.n * 2, true); }
  /** Tor arcade: nad niektórymi węzłami auto przelatuje i trening ich nie widzi. Zostają tam gładkie wartości początkowe, bo wolniejsze auto wyląduje wcześniej. */
  #grounded() { const { n, S } = this; this.free ||= new Float64Array(n); if (!this.tr.arc) { this.free.fill(1); return; } this.free.fill(9); for (const dir of [1, -1]) { let k = 9; for (let q = 0; q < 2 * n; q++) { const i = (((dir > 0 ? q : -q) % n) + n) % n; k = S[i * NK + 21] > 0 ? 0 : Math.min(9, k + 1); this.free[i] = Math.min(this.free[i], k); } } for (let i = 0; i < n; i++) this.free[i] = 0.5 - 0.5 * Math.cos(Math.PI * this.free[i] / 9); }
  /** Energia odzyskana z hamowania na jednym okrążeniu. */
  harvest() {
    const { tr, R, car: c, inp, n } = this; this.#load(c, 0); c.en = 0; let sum = 0, t = 0, half = false;
    while (t < 300) { follow(c, tr, R, inp); inp.boost = 0; const e = c.en; stepCar(c, inp, tr, DT); t += DT; sum += c.en - e; if (c.en > 0.5) c.en = 0; if (c.i > n * 0.5) half = true; if (half && c.i < 20) break; }
    return sum;
  }
  /** Okrążenie z ciągłym boostem i tunelem: suma wyjazdów poza legalny pas [m*s]. */
  boosted() { const { tr, R, car: c, inp, n } = this; placeCar(c, tr, 0, R.d[0], this.vl[0] * 0.97); c.ay = 0; let p = 0, t = 0, half = 0; while (t < 260) { c.en = 1; c.tow = 0.5; follow(c, tr, R, inp); inp.boost = inp.throttle > 0.95 && !c.air ? 1 : 0; stepCar(c, inp, tr, DT); t += DT; const v = this.viol(c); if (half > 1) p += Math.max(0, v - 0.2) * DT; if (half === 0 && c.i > n / 2) half = 1; else if (half === 1 && c.i < 30) half = 2; else if (half === 2 && c.i > n / 2) half = 3; else if (half === 3 && c.i < 30) break; } c.tow = 0; return p; }
  /** Zysk czasu i zużycie baterii przy włączonym booście w oknie [a, a+w). */
  boostGain(a, w) {
    const { tr, R, car: c, inp, n, S, dT } = this, st = (a - 3 + n) % n; this.#load(c, st); c.en = 1; let t = 0, trav = 0, used = 0, ref = 0; const t0 = -this.back[st];
    while (trav < 1200) {
      follow(c, tr, R, inp); const pi = c.i, off = (c.i - a + n) % n; inp.boost = off < w && inp.throttle > 0.95 && !c.air ? 1 : 0; const e = c.en; stepCar(c, inp, tr, DT); if (inp.boost) used += e - c.en; else c.en = 1; t += DT;
      if (c.i !== pi) { const steps = (c.i - pi + n) % n; for (let z = 0; z < steps; z++) { ref += dT[(pi + z) % n]; trav++; } if (trav < w + 12) continue; const o = c.i * NK; if (Math.abs(c.v - S[o + IX_V]) < 0.01 && Math.abs(c.d - S[o + IX_D]) < 0.015) { const bk = (c.s - c.i * tr.ds) / c.v; return { gain: ref - (t - bk - t0), used }; } }
    }
    return { gain: 0, used };
  }
  #undo(cen, wd, od, om) { const n = this.n; let z = 0; for (let q = -wd; q <= wd; q++, z++) { const i = ((cen + q) % n + n) % n; this.R.d[i] = od[z]; this.m[i] = om[z]; } this.#geo(cen, wd); this.lim(cen - 130, 130 + wd + 3); }
  #geo(cen, wd) {
    const { tr, R, n } = this, w = q => ((q % n) + n) % n; if (tr.arc) { ribbonPath(tr, R.d, R.k, R.ds, R.psi, cen - wd - 2, Math.min(n, 2 * wd + 5)); return; }
    for (let q = cen - wd - 1; q <= cen + wd + 1; q++) { const i = w(q); R.px[i] = tr.x[i] - tr.ty[i] * R.d[i]; R.py[i] = tr.y[i] + tr.tx[i] * R.d[i]; }
    for (let q = cen - wd - 2; q <= cen + wd + 1; q++) { const i = w(q), j = w(q + 1); R.ds[i] = Math.hypot(R.px[j] - R.px[i], R.py[j] - R.py[i]); }
    for (let q = cen - wd - 2; q <= cen + wd + 2; q++) {
      const i = w(q), a = w(q - 1), b = w(q + 1), x1 = R.px[i] - R.px[a], y1 = R.py[i] - R.py[a], x2 = R.px[b] - R.px[i], y2 = R.py[b] - R.py[i], cx = R.px[b] - R.px[a], cy = R.py[b] - R.py[a];
      R.k[i] = 2 * (x1 * y2 - y1 * x2) / (R.ds[a] * R.ds[i] * Math.hypot(cx, cy)); R.psi[i] = Math.atan2(cy, cx);
    }
  }
}
