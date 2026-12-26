// Tor jako tablice węzłów rozłożonych równo co ~2 m wzdłuż linii środkowej.
// Układ: x na wschód, y na północ, z w górę. Odchylenie d > 0 = w lewo od środka.
// Bez zależności od przeglądarki: z tego modułu korzystają gra, AI i narzędzia w Node.

export const ROAD = 0, KERB = 1, GRASS = 2, GRAVEL = 3, TARMAC = 4, SAND = 5;

// Te same nawierzchnie obowiązują wszystkich, gracza i AI.
export const SURFACES = [
  { name: 'asfalt',    grip: 1.00, drag: 0.0, rough: 0.00 },
  { name: 'krawężnik', grip: 0.97, drag: 0.2, rough: 0.55 },
  { name: 'trawa',     grip: 0.60, drag: 3.6, rough: 0.70 },
  { name: 'żwir',      grip: 0.55, drag: 8.5, rough: 1.00 },
  { name: 'pobocze',   grip: 0.88, drag: 1.8, rough: 0.12 },
  { name: 'piasek',    grip: 0.56, drag: 6.0, rough: 0.80 },
];

const TAU = Math.PI * 2;
export const wrapPi = a => a - TAU * Math.round(a / TAU);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

function hann(src, win) {
  const n = src.length, out = new Float64Array(n), h = win >> 1, w = [];
  let sum = 0;
  for (let j = -h; j <= h; j++) { const q = 0.5 + 0.5 * Math.cos(Math.PI * j / (h + 1)); w.push(q); sum += q; }
  for (let i = 0; i < n; i++) {
    let a = 0;
    for (let j = -h; j <= h; j++) a += w[j + h] * src[(i + j + n) % n];
    out[i] = a / sum;
  }
  return out;
}

export class Track {
  /**
   * @param geo  dane z data/tracks/<id>.js
   * @param meta opis z js/tracks.js (nawierzchnie poboczy, motyw, nazwy)
   * @param baked wynik tools/bake.mjs (krawężniki, optymalny tor); może go nie być podczas wypiekania
   */
  constructor(geo, meta = {}, baked = null) {
    if (geo.arc) { this.#ribbon(geo, meta, baked); return; } this.arc = null;
    const n = geo.n;
    this.id = geo.id; this.meta = meta; this.baked = baked;
    this.n = n; this.length = geo.length; this.ds = geo.length / n;
    this.x = Float64Array.from(geo.x); this.y = Float64Array.from(geo.y);
    this.z = Float64Array.from(geo.z); this.w = Float64Array.from(geo.w);
    this.corners = geo.corners; this.cross = geo.cross || null;
    const tx = this.tx = new Float64Array(n), ty = this.ty = new Float64Array(n);
    this.psi = new Float64Array(n); this.k = new Float64Array(n); this.grade = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      const dx = this.x[b] - this.x[a], dy = this.y[b] - this.y[a], l = Math.hypot(dx, dy);
      tx[i] = dx / l; ty[i] = dy / l;
      this.psi[i] = Math.atan2(dy, dx);
      this.grade[i] = (this.z[b] - this.z[a]) / l;
    }
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      this.k[i] = wrapPi(this.psi[b] - this.psi[a]) / (2 * this.ds);
    }
    this.k = hann(this.k, 5); this.grade = hann(this.grade, 9);

    // krawężniki: [od, do, szerokość] w węzłach, osobno lewa i prawa strona
    this.kl = new Float64Array(n); this.kr = new Float64Array(n);
    if (baked && baked.kerbs) {
      for (const [side, a, b, width] of baked.kerbs) {
        const arr = side > 0 ? this.kl : this.kr;
        for (let i = a; i !== (b + 1) % n; i = (i + 1) % n) arr[i] = width;
      }
    }
    // pobocza: pierwszy pas przy torze (typ + szerokość), dalej drugi pas aż do bariery
    const def = meta.runoff || { near: GRASS, far: GRASS, nearW: 4 };
    this.nl = new Uint8Array(n).fill(def.near); this.nr = new Uint8Array(n).fill(def.near);
    this.fl = new Uint8Array(n).fill(def.far); this.fr = new Uint8Array(n).fill(def.far);
    this.nwl = new Float64Array(n).fill(def.nearW); this.nwr = new Float64Array(n).fill(def.nearW);
    for (const z of meta.zones || []) {
      const [from, to] = z.at, a = this.nodeAt(from), b = this.nodeAt(to);
      const N = z.side === 'L' ? this.nl : this.nr, F = z.side === 'L' ? this.fl : this.fr;
      const W = z.side === 'L' ? this.nwl : this.nwr;
      for (let i = a; i !== b; i = (i + 1) % n) {
        if (z.near !== undefined) N[i] = z.near;
        if (z.far !== undefined) F[i] = z.far;
        if (z.nearW !== undefined) W[i] = z.nearW;
      }
    }
    this.#barriers(meta);
  }

  /** Tor arcade: gotowe tablice z ribbon.js. Fizyka jedzie po rozwinięciu wstęgi na płaszczyznę, obraz po ramkach 3D. */
  #ribbon(g, meta, baked) {
    const n = g.n, F = v => new Float64Array(n).fill(v), col = (A, q) => { const o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = A[3 * i + q]; return o; };
    Object.assign(this, { arc: g, id: g.id, meta, baked, n, length: g.length, ds: g.ds, x: g.x, y: g.y, psi: g.psi, k: g.k, w: g.w, cross: null, tx: g.psi.map(Math.cos), ty: g.psi.map(Math.sin), z: col(g.P, 2), grade: col(g.T, 2) });
    g.bz = col(g.B, 2); g.nz = col(g.N, 2); g.mag = new Uint8Array(n); g.fly = new Uint8Array(n); g.padAt = new Uint8Array(n); g.cutAt = new Uint8Array(n); for (const c of g.cut) g.cutAt[c] = 1;
    this.kl = F(0); this.kr = F(0); this.nl = new Uint8Array(n).fill(TARMAC); this.nr = this.fl = this.fr = this.nl; this.nwl = this.nwr = F(4); this.bl = g.w.map(v => v + 0.9); this.br = Float64Array.from(this.bl);
    g.jumps.forEach((J, q) => { J.zl = J.land >= 0 ? this.surfZ({ i: this.nodeAt(J.land), q: 0, d: 0 }) : 0; }); for (let i = 0; i < n; i++) { if (g.zone[i] === 4) g.mag[i] = 1; if (g.zone[i] && g.zone[i] !== 4) g.fly[i] = 1 + g.jumps.findIndex(J => J.part === g.part[i]); if (g.zone[i] === 2) this.bl[i] = this.br[i] = 60; }
    g.pads.forEach((p, q) => { for (let i = this.nodeAt(p.s); i <= this.nodeAt(p.s + p.len); i++) g.padAt[i % n] = q + 1; }); this.corners = g.feats.map((f, q) => [q + 1, this.nodeAt((f.s0 + f.s1) / 2)]);
    // minimapa: rzut z góry; część za portalem dosuwamy do reszty, żeby tor był czytelny
    const mx = this.mx = col(g.P, 0), my = this.my = col(g.P, 1), S = [0, ...g.cut.map(c => c + 1), n], box = (a, b) => { const o = [1e9, -1e9, 1e9, -1e9]; for (let i = a; i < b; i++) { o[0] = Math.min(o[0], mx[i]); o[1] = Math.max(o[1], mx[i]); o[2] = Math.min(o[2], my[i]); o[3] = Math.max(o[3], my[i]); } return o; };
    if (g.cut.length > 1) { const A = box(0, S[1]), C = box(S[S.length - 2], n), M = [Math.min(A[0], C[0]), Math.max(A[1], C[1]), Math.min(A[2], C[2]), Math.max(A[3], C[3])]; for (let k = 1; k < S.length - 2; k++) { const B = box(S[k], S[k + 1]), dx = (M[0] + M[1]) / 2 - (B[0] + B[1]) / 2, dy = M[3] + 90 - B[2]; for (let i = S[k]; i < S[k + 1]; i++) { mx[i] += dx; my[i] += dy; } M[3] += 90 + B[3] - B[2]; } }
    // miejsce powrotu na tor: z pętli, beczki i luki przenosimy za nie, na równą drogę
    g.spawn = new Int32Array(n); for (let i = 0; i < n; i++) { let j = i, t = 0; while (t++ < n && (g.mag[j] || g.zone[j] === 1 || g.zone[j] === 2 || Math.abs(g.bz[j]) > 0.3 || g.cutAt[j])) j = (j + 1) % n; g.spawn[i] = t > 1 ? (j + 4) % n : i; }
  }
  /** Położenie auta na minimapie. */
  mapXY(c) { const i = c.i, j = this.arc.cutAt[i] ? i : (i + 1) % this.n; return [this.mx[i] + (this.mx[j] - this.mx[i]) * c.q, this.my[i] + (this.my[j] - this.my[i]) * c.q]; }
  /** Wysokość nawierzchni toru arcade, gładka między węzłami. */
  surfZ(c) { const { z, grade, ds, arc } = this, i = c.i, j = i + 1 === this.n ? 0 : i + 1, q = c.q, u = q * q, t = u * q; if (arc.cutAt[i]) return z[i]; return (2 * t - 3 * u + 1) * z[i] + (t - 2 * u + q) * ds * grade[i] + (3 * u - 2 * t) * z[j] + (t - u) * ds * grade[j] + c.d * arc.bz[i]; }
  /** Ramka 3D dla obrazu: droga s, odchylenie d, wysokość h w pionie. Wynik: p, t (jazda), b (w lewo), n (w górę). */
  frame(s, d, h, o) {
    const g = this.arc, n = this.n, f = ((s / this.ds) % n + n) % n, i = Math.floor(f) % n, q = f - Math.floor(f), j = g.cutAt[i] ? i : (i + 1) % n, a = 3 * i, b = 3 * j, r = g.cutAt[i] ? 0 : q, e = g.cutAt[i] ? q * this.ds : 0;
    for (const [A, k] of [[g.T, 't'], [g.N, 'n']]) { const x = A[a] + (A[b] - A[a]) * r, y = A[a + 1] + (A[b + 1] - A[a + 1]) * r, z = A[a + 2] + (A[b + 2] - A[a + 2]) * r, l = 1 / Math.hypot(x, y, z), v = o[k]; v[0] = x * l; v[1] = y * l; v[2] = z * l; }
    const T = o.t, N = o.n, B = o.b; B[0] = N[1] * T[2] - N[2] * T[1]; B[1] = N[2] * T[0] - N[0] * T[2]; B[2] = N[0] * T[1] - N[1] * T[0]; const P = g.P; for (let k = 0; k < 3; k++) o.p[k] = P[a + k] + (P[b + k] - P[a + k]) * r + T[k] * e + B[k] * d; o.p[2] += h; o.i = i; return o;
  }
  /** Przejście przez koniec rozwinięcia (linia mety): te same warunki ruchu, inne współrzędne. */
  hop(c, dir) {
    const n = this.n, a = dir > 0 ? n : 0, b = dir > 0 ? 0 : n, { x, y, tx, ty, psi } = this, dx = c.x - x[a], dy = c.y - y[a], l = dx * tx[a] + dy * ty[a], m = -dx * ty[a] + dy * tx[a], w = psi[b] - psi[a]; c.x = x[b] + l * tx[b] - m * ty[b]; c.y = y[b] + l * ty[b] + m * tx[b];
    if (c.h !== undefined) c.h = wrapPi(c.h + w); if (c.vx !== undefined) { const cs = Math.cos(w), sn = Math.sin(w), v = c.vx; c.vx = v * cs - c.vy * sn; c.vy = v * sn + c.vy * cs; }
  }
  #locate3(c) {
    const n = this.n, { x, y, tx, ty } = this, f = j => (c.x - x[j]) * tx[j] + (c.y - y[j]) * ty[j]; let i = c.i, it = 0, f0 = f(i); while (f0 < 0 && it++ < 60) { if (i === 0) { this.hop(c, -1); i = n; } i--; f0 = f(i); }
    let f1 = f(i + 1); while (f1 >= 0 && it++ < 60) { i++; f0 = f1; if (i === n) { this.hop(c, 1); i = 0; f0 = f(0); } f1 = f(i + 1); }
    const q = f0 / (f0 - f1 || 1e-9), j = i + 1, px = x[i] + (x[j] - x[i]) * q, py = y[i] + (y[j] - y[i]) * q; let hx = tx[i] + (tx[j] - tx[i]) * q, hy = ty[i] + (ty[j] - ty[i]) * q; const l = Math.hypot(hx, hy); hx /= l; hy /= l; c.i = i; c.q = q; c.s = (i + q) * this.ds; c.d = (c.x - px) * -hy + (c.y - py) * hx; c.psi = Math.atan2(hy, hx);
  }

  nodeAt(s) { const n = this.n; return ((Math.round(s / this.ds) % n) + n) % n; }

  /** Odległość barier od środka toru. Szersze pobocza na zewnątrz zakrętów, bez wchodzenia na sąsiednie odcinki. */
  #barriers(meta) {
    const n = this.n, bl = new Float64Array(n), br = new Float64Array(n), ds = this.ds;
    const cfg = Object.assign({ base: 6.5, inner: 6, corner: 15 }, meta.barrier);
    const K = hann(this.k, 15);
    for (let i = 0; i < n; i++) { bl[i] = br[i] = this.w[i] + cfg.base; }
    const extraL = new Float64Array(n), extraR = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const k = K[i], a = clamp((Math.abs(k) - 1 / 420) / (1 / 60 - 1 / 420), 0, 1) * cfg.corner;
      if (a <= 0) continue;
      const E = k > 0 ? extraR : extraL; // na zewnątrz zakrętu
      for (let j = -26; j <= 34; j++) { const q = (i + j + n) % n; if (a > E[q]) E[q] = a; }
    }
    const L = hann(extraL, 41), R = hann(extraR, 41);
    for (let i = 0; i < n; i++) { bl[i] += L[i]; br[i] += R[i]; }
    // po wewnętrznej łuku bariera nie może przekroczyć środka krzywizny
    for (let i = 0; i < n; i++) {
      const k = this.k[i], rad = 1 / Math.max(1e-6, Math.abs(k)) - 3.2;
      if (k > 0) bl[i] = Math.min(bl[i], Math.max(this.w[i] + 2.2, rad)); else br[i] = Math.min(br[i], Math.max(this.w[i] + 2.2, rad));
    }
    // sąsiednie odcinki toru: najwyżej połowa odstępu
    const skip = this.cross ? 34 : 0;
    for (let i = 0; i < n; i++) {
      const nx = -this.ty[i], ny = this.tx[i];
      for (let j = 0; j < n; j += 2) {
        const di = Math.abs(i - j), sep = Math.min(di, n - di);
        if (sep < 45) continue;
        const dx = this.x[j] - this.x[i], dy = this.y[j] - this.y[i];
        if (dx * dx + dy * dy > 6400) continue;
        if (skip) {
          const [lo, hi] = this.cross;
          if ((Math.abs(i - lo) < skip && Math.abs(j - hi) < skip) || (Math.abs(i - hi) < skip && Math.abs(j - lo) < skip)) continue;
        }
        const al = dx * this.tx[i] + dy * this.ty[i];
        if (Math.abs(al) > 14) continue;
        const la = dx * nx + dy * ny, lim = Math.max(this.w[i] + 2.2, Math.abs(la) / 2 - 2);
        if (la > 0) bl[i] = Math.min(bl[i], lim); else br[i] = Math.min(br[i], lim);
      }
    }
    // most i przejazd pod nim: mury blisko toru
    if (this.cross) for (const c of this.cross) for (let j = -22; j <= 22; j++) {
      const i = (c + j + n) % n, t = Math.max(0, (Math.abs(j) - 12) / 10), lim = this.w[i] + 2.4 + 30 * t * t;
      bl[i] = Math.min(bl[i], lim); br[i] = Math.min(br[i], lim);
    }
    // ręczne poprawki z opisu toru
    for (const z of meta.walls || []) {
      const a = this.nodeAt(z.at[0]), b = this.nodeAt(z.at[1]), B = z.side === 'L' ? bl : br;
      for (let i = a; i !== b; i = (i + 1) % n) B[i] = this.w[i] + z.gap;
    }
    // filtr minimum + wygładzenie, żeby ściana nie miała uskoków
    const soft = src => {
      const m = new Float64Array(n);
      for (let i = 0; i < n; i++) { let v = 1e9; for (let j = -5; j <= 5; j++) v = Math.min(v, src[(i + j + n) % n]); m[i] = v; }
      return hann(m, 11);
    };
    this.bl = soft(bl); this.br = soft(br);
  }

  /** Ustawia c.i, c.q (ułamek węzła), c.s, c.d na podstawie położenia; startuje od poprzedniego węzła. */
  locate(c) {
    if (this.arc) return this.#locate3(c);
    const n = this.n, { x, y, tx, ty } = this;
    let i = c.i, it = 0;
    let f0 = (c.x - x[i]) * tx[i] + (c.y - y[i]) * ty[i];
    while (f0 < 0 && it++ < 60) { i = i === 0 ? n - 1 : i - 1; f0 = (c.x - x[i]) * tx[i] + (c.y - y[i]) * ty[i]; }
    let j = i + 1 === n ? 0 : i + 1;
    let f1 = (c.x - x[j]) * tx[j] + (c.y - y[j]) * ty[j];
    while (f1 >= 0 && it++ < 60) { i = j; f0 = f1; j = i + 1 === n ? 0 : i + 1; f1 = (c.x - x[j]) * tx[j] + (c.y - y[j]) * ty[j]; }
    const q = f0 / (f0 - f1 || 1e-9);
    const px = x[i] + (x[j] - x[i]) * q, py = y[i] + (y[j] - y[i]) * q;
    let hx = tx[i] + (tx[j] - tx[i]) * q, hy = ty[i] + (ty[j] - ty[i]) * q;
    const hl = Math.hypot(hx, hy); hx /= hl; hy /= hl;
    c.i = i; c.q = q; c.s = (i + q) * this.ds;
    c.d = (c.x - px) * -hy + (c.y - py) * hx;
    c.psi = Math.atan2(hy, hx);
  }

  /** Pełne przeszukanie, gdy nie znamy węzła startowego. */
  find(px, py) {
    let b = 0, m = 1e18;
    for (let i = 0; i < this.n; i++) { const d = (px - this.x[i]) ** 2 + (py - this.y[i]) ** 2; if (d < m) { m = d; b = i; } }
    return b;
  }

  /** Rodzaj nawierzchni w węźle i przy odchyleniu d. */
  surface(i, d) {
    const w = this.w[i];
    if (d >= 0) {
      const e = d - w; if (e <= 0) return ROAD;
      if (e <= this.kl[i]) return KERB;
      return e <= this.kl[i] + this.nwl[i] ? this.nl[i] : this.fl[i];
    }
    const e = -d - w; if (e <= 0) return ROAD;
    if (e <= this.kr[i]) return KERB;
    return e <= this.kr[i] + this.nwr[i] ? this.nr[i] : this.fr[i];
  }

  at(arr, i, q) { const j = i + 1 === this.n ? 0 : i + 1; return arr[i] + (arr[j] - arr[i]) * q; }

  /** Punkt na torze: droga s, odchylenie d. */
  point(s, d = 0) {
    const f = ((s / this.ds) % this.n + this.n) % this.n, i = Math.floor(f) % this.n, q = f - Math.floor(f);
    const j = i + 1 === this.n && !this.arc ? 0 : i + 1, jz = j === this.n ? 0 : j;
    let hx = this.tx[i] + (this.tx[j] - this.tx[i]) * q, hy = this.ty[i] + (this.ty[j] - this.ty[i]) * q;
    const l = Math.hypot(hx, hy); hx /= l; hy /= l;
    return {
      x: this.x[i] + (this.x[j] - this.x[i]) * q - hy * d, y: this.y[i] + (this.y[j] - this.y[i]) * q + hx * d,
      z: this.z[i] + (this.z[jz] - this.z[i]) * q, psi: Math.atan2(hy, hx), i, q,
    };
  }
}
