// Optymalizacja ścieżki przejazdu: odchylenia d(s) minimalizujące czas profilu ustalonego.
// Przeszukiwanie lokalne „garbami” różnej szerokości; po każdej próbie przeliczany jest tylko
// zmieniony fragment okrążenia, więc na sekundę wypada kilkanaście tysięcy prób.
import { vlim, longLimits } from '../../js/sim/line.js';
import { rng } from '../../js/sim/rng.js';

export function lineBounds(tr, margin = 1.0, kerbUse = 1.0) {
  const hi = new Float64Array(tr.n), lo = new Float64Array(tr.n);
  for (let i = 0; i < tr.n; i++) { hi[i] = tr.w[i] - margin + Math.min(tr.kl[i], kerbUse); lo[i] = -(tr.w[i] - margin + Math.min(tr.kr[i], kerbUse)); }
  if (tr.arc) for (let i = 0; i < tr.n; i++) { const p = tr.arc.padAt[i]; if (p) { const q = tr.arc.pads[p - 1]; hi[i] = Math.min(hi[i], q.d + q.w); lo[i] = Math.max(lo[i], q.d - q.w); } } // linia ma trafiać w listwy
  return { hi, lo };
}

export { rng };

export class LineSearch {
  constructor(tr, { margin = 1.0, kerbUse = 1.0, grip = 1, smooth = 0.02, start = null, vmax = 130 } = {}) {
    const n = this.n = tr.n, F = () => new Float64Array(n);
    Object.assign(this, { tr, grip, smooth, vmax, ...lineBounds(tr, margin, kerbUse) });
    this.d = F(); this.px = F(); this.py = F(); this.ds = F(); this.k = F(); this.vc = F(); this.v1 = F(); this.v2 = F(); this.be = F();
    this.o = { be: F(), d: F(), px: F(), py: F(), ds: F(), k: F(), vc: F(), v1: F(), v2: F() };
    if (start) this.d.set(start);
    this.full();
  }
  #pt(i) { const t = this.tr, d = this.d[i]; this.px[i] = t.x[i] - t.ty[i] * d; this.py[i] = t.y[i] + t.tx[i] * d; }
  #len(i) { if (this.tr.arc) { const n = this.n, j = i + 1 === n ? 0 : i + 1, K = this.tr.k, d = this.d, e = this.tr.ds * (1 - (K[i] + K[j]) * (d[i] + d[j]) / 4), f = d[j] - d[i]; this.ds[i] = Math.hypot(e, f); this.be[i] = Math.atan2(f, e); return; } const j = i + 1 === this.n ? 0 : i + 1; this.ds[i] = Math.hypot(this.px[j] - this.px[i], this.py[j] - this.py[i]); }
  #cur(i) {
    if (this.tr.arc) { const a = i === 0 ? this.n - 1 : i - 1; this.k[i] = (this.tr.k[i] * this.tr.ds + this.be[i] - this.be[a]) / ((this.ds[a] + this.ds[i]) / 2); this.vc[i] = Math.min(this.vmax, vlim(this.tr, i, this.k[i], this.grip)); return; }
    const n = this.n, a = i === 0 ? n - 1 : i - 1, b = i + 1 === n ? 0 : i + 1, { px, py, ds } = this;
    const x1 = px[i] - px[a], y1 = py[i] - py[a], x2 = px[b] - px[i], y2 = py[b] - py[i];
    this.k[i] = 2 * (x1 * y2 - y1 * x2) / (ds[a] * ds[i] * Math.hypot(px[b] - px[a], py[b] - py[a]));
    this.vc[i] = Math.min(this.vmax, vlim(this.tr, i, this.k[i], this.grip));
  }
  #fwd(i, j) { const a = LineSearch.t; longLimits(this.v1[i], this.k[i], this.tr.grade[i], 0, 0, this.grip, a); return Math.min(this.vc[j], Math.sqrt(Math.max(1, this.v1[i] ** 2 + 2 * a[0] * this.ds[i]))); }
  #bwd(i, j) { const a = LineSearch.t; longLimits(this.v2[j], this.k[j], this.tr.grade[i], 0, 0, this.grip, a); return Math.min(this.v1[i], Math.sqrt(this.v2[j] ** 2 + 2 * a[1] * this.ds[i])); }
  static t = [0, 0];
  full() {
    const n = this.n; for (let i = 0; i < n; i++) { this.d[i] = Math.min(this.hi[i], Math.max(this.lo[i], this.d[i])); this.#pt(i); }
    for (let i = 0; i < n; i++) this.#len(i); for (let i = 0; i < n; i++) this.#cur(i);
    let lw = 0; for (let i = 0; i < n; i++) if (this.vc[i] < this.vc[lw]) lw = i;
    this.v1[lw] = this.vc[lw]; for (let m = 0; m < n - 1; m++) { const i = (lw + m) % n, j = (i + 1) % n; this.v1[j] = this.#fwd(i, j); }
    this.v2[lw] = this.v1[lw]; for (let m = 0; m < n - 1; m++) { const j = (lw - m + 2 * n) % n, i = (j + n - 1) % n; this.v2[i] = this.#bwd(i, j); }
    let T = 0; for (let i = 0; i < n; i++) T += 2 * this.ds[i] / (this.v2[i] + this.v2[(i + 1) % n]);
    return this.T = T;
  }
  /** Próbuje dodać do d garb o środku cen, półszerokości wd (węzły) i wysokości a. Zwraca true, gdy szybciej. */
  bump(cen, wd, a) {
    const r = this.apply(cen, wd, a);
    if (r.dT + this.smooth * r.sm < -1e-9) { this.T += r.dT; return true; }
    this.revert(r); return false;
  }
  /** Nakłada garb i przelicza lokalnie profil; zwraca opis zmiany potrzebny do cofnięcia. */
  apply(cen, wd, a) {
    const n = this.n, w = q => ((q % n) + n) % n, O = this.o, { d, ds, k, v1, v2 } = this;
    const A = cen - wd, Bn = cen + wd;
    for (let q = A - 2; q <= Bn + 2; q++) { const i = w(q); O.d[i] = d[i]; O.px[i] = this.px[i]; O.py[i] = this.py[i]; O.ds[i] = ds[i]; O.k[i] = k[i]; O.vc[i] = this.vc[i]; O.be[i] = this.be[i]; }
    for (let q = A; q <= Bn; q++) { const i = w(q); d[i] = Math.min(this.hi[i], Math.max(this.lo[i], d[i] + a * (0.5 + 0.5 * Math.cos(Math.PI * (q - cen) / (wd + 1))))); this.#pt(i); }
    for (let q = A - 1; q <= Bn; q++) this.#len(w(q));
    for (let q = A - 1; q <= Bn + 1; q++) this.#cur(w(q));
    // w przód od pierwszego zmienionego węzła, aż profil wróci do starego
    let e = A - 1; const f0 = A - 1; O.v1[w(f0)] = v1[w(f0)];
    { const i = w(f0 - 1), j = w(f0); v1[j] = this.#fwd(i, j); }
    for (let q = f0; q < f0 + n - 2; q++) { const i = w(q), j = w(q + 1), nv = this.#fwd(i, j); O.v1[j] = v1[j]; e = q + 1; const same = Math.abs(nv - v1[j]) < 1e-6; v1[j] = nv; if (q + 1 > Bn + 2 && same) break; }
    // wstecz od końca zmian
    let b = e; O.v2[w(e)] = v2[w(e)]; { const i = w(e), j = w(e + 1); v2[i] = this.#bwd(i, j); }
    for (let q = e; q > e - n + 2; q--) { const j = w(q), i = w(q - 1), nv = this.#bwd(i, j); O.v2[i] = v2[i]; b = q - 1; const same = Math.abs(nv - v2[i]) < 1e-6; v2[i] = nv; if (q - 1 < f0 - 1 && same) break; }
    let dT = 0;
    for (let q = b - 1; q <= e; q++) {
      const i = w(q), j = w(q + 1), oi = q >= b ? O.v2[i] : v2[i], oj = q + 1 <= e ? O.v2[j] : v2[j];
      const ods = q >= A - 1 && q <= Bn ? O.ds[i] : ds[i]; dT += 2 * ds[i] / (v2[i] + v2[j]) - 2 * ods / (oi + oj);
    }
    let sm = 0;
    if (this.smooth) for (let q = A - 2; q <= Bn + 1; q++) { const i = w(q), j = w(q + 1); const ok = z => (O.k[z]); sm += (k[j] - k[i]) ** 2 - (ok(j) - ok(i)) ** 2; }
    return { dT, sm, A, Bn, f0, e, b };
  }
  revert({ A, Bn, f0, e, b }) {
    const n = this.n, w = q => ((q % n) + n) % n, O = this.o;
    for (let q = A - 2; q <= Bn + 2; q++) { const i = w(q); this.d[i] = O.d[i]; this.px[i] = O.px[i]; this.py[i] = O.py[i]; this.ds[i] = O.ds[i]; this.k[i] = O.k[i]; this.vc[i] = O.vc[i]; this.be[i] = O.be[i]; }
    for (let q = f0; q <= e; q++) this.v1[w(q)] = O.v1[w(q)];
    for (let q = b; q <= e; q++) this.v2[w(q)] = O.v2[w(q)];
  }
  /** Przeszukiwanie przez zadany czas [s]. */
  search(seconds, seed = 1, log = null) {
    const R = rng(seed * 7919 + 13), t0 = performance.now(), end = t0 + seconds * 1000; let it = 0, acc = 0, nextLog = t0 + 10000;
    while (true) {
      if ((it & 255) === 0) { const t = performance.now(); if (t > end) break; if (log && t > nextLog) { log(`  ${((t - t0) / 1000).toFixed(0)}s prób ${it} T=${this.T.toFixed(3)}`); nextLog += 10000; } if ((it & 65535) === 0) this.full(); }
      const p = (performance.now() - t0) / (seconds * 1000), wd = Math.round(3 * Math.exp(R() * 3.4)), amp = (2.6 * (1 - p) ** 2 + 0.06) * Math.min(1, wd / 14);
      if (this.bump(Math.floor(R() * this.n), wd, (R() * 2 - 1) * amp)) acc++;
      it++;
    }
    this.full(); return { T: this.T, it, acc };
  }
}
