// Walka koło w koło na torach arcade.
// Kierowca wyobraża sobie kilkanaście manewrów, sprawdza, gdzie przez najbliższe 4 s będą rywale, i wybiera ten,
// który daje najwięcej drogi. Widzi tylko to, co widać na torze: położenia, prędkości i płomienie boostu.
// Tory klasyczne używają prostszego planu z ai.js.
import { SPEC, tyreInv } from './car.js';
import { squeeze, vlim } from './line.js';
import { wrapPi } from './track.js';

/** Wagi decyzji, dostrojone w setkach wyścigów z symulowanym graczem. Lepszych można szukać przez tools/craft.mjs. */
export const W = {
  keep: 3,                             // premia za trzymanie się rozpoczętego manewru
  wide: 2.12, wideT: 0.06, wideK: 6,   // ile miejsca w bok potrzeba: zawsze, na sekundę prognozy, na krzywiznę
  side: 2.8,                           // przesunięcie przy wyprzedzaniu
  gap: 5.6, gapV: 0.018,               // odstęp za rywalem: stały i zależny od prędkości
  win: 11,                             // premia za wyjście przed rywala
  own: 0.5, touch: 14, right: 2.4,     // kara za kontakt, gdy jesteśmy z przodu / obok, i od ilu metrów ustępujemy
  ease: 0.09, easeMax: 8,              // jak łagodnie zwęża się tor boczny: kroki na m/s i najwięcej kroków
  home: 1.5,                           // koszt metra przesunięcia od linii w zakręcie
  def: 35, defG: 16, defX: 2.6, watch: 16, // obrona wewnętrznej: waga, od jakiego odstępu, o ile metrów
  pace: 0.985,                         // najwyższe zakładane tempo rywala
  dry: 0.25, pull: 5, spare: 0.02,     // atak: jak długo rywal ma nie dopalać [s], zakładana przewaga [m/s²], zapas baterii
  run1: 4, run2: 9,                    // dodatkowy odstęp przed zakrętem, żeby wyjść z niego z rozpędem
};

const TH = 4, TS = 0.1, NT = Math.round(TH / TS) + 1, STEP = 2, MAX = 180, STRAIGHT = 1 / 420, S = SPEC, LW = S.a + S.b, G = 9.81;
const GAP = 2, LAND = 3, BUMP = 5, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const FADE = Float64Array.from({ length: NT }, (_, t) => Math.exp(-t * TS / 0.5));
/** Ile hamulca zostaje: płasko, najazd, luka, lądowisko, magnes, garby. */
export const GROUND = [1, 1, 0.08, 0.75, 1, 0.35];

// Elipsa przyczepności w tablicach: to samo co longLimits(), tylko wiele razy szybciej (błąd poniżej 1%)
const Q = 128, RF = new Float64Array(Q + 2), RR = new Float64Array(Q + 2), SC = new Float64Array(Q + 2);
for (let i = 0; i < Q + 2; i++) { const u = Math.min(1, i / Q); RF[i] = S.b / LW * Math.sqrt(1 - u * u); RR[i] = S.a / LW * Math.sqrt(S.rear * S.rear - u * u); SC[i] = u * (S.b / LW * Math.sin(S.slipF * tyreInv(u)) + S.a / LW * Math.sin(S.slipR * tyreInv(u / S.rear))); }
function limits(v, k, grade, boost, tow, g, out) {
  const A = (S.grip0 + S.grip1 * v * v) * g, u = Math.min(0.995, v * v * Math.abs(k) / A) * Q, i = u | 0, f = u - i, rf = RF[i] + (RF[i + 1] - RF[i]) * f, rr = RR[i] + (RR[i + 1] - RR[i]) * f;
  const res = S.drag * (1 - S.tow * tow) * v * v + S.roll + (SC[i] + (SC[i + 1] - SC[i]) * f) * A + G * grade;
  out[0] = Math.min(S.power * (boost ? 1 + S.boost : 1) / Math.max(v, 12), A * (rr + 0.06 * S.a / LW * S.rear)) - res; out[1] = Math.min(S.brake, A * ((rf + rr) * 0.985 + 0.02)) + res;
}

const sides = new WeakMap(); // tory boczne są wspólne dla wszystkich aut na danym torze

export class Craft {
  constructor(ai) {
    this.ai = ai; this.ops = ai.ops; this.pool = []; this.mem = new Map(); this.T = 0; this.lane = 0; this.late = 0; this.run = 0; this.go = false; this.dry = 0; this.seen = 0; this.lim = [0, 0];
    this.b = { d: new Float64Array(MAX), dl: new Float64Array(MAX), k: new Float64Array(MAX), v: new Float64Array(MAX), va: new Float64Array(MAX) }; let m = sides.get(ai.tr); if (!m) sides.set(ai.tr, m = {}); this.side = m[ai.L.line] ||= new Map(); this.warmed = 0;
  }

  /** Jedna decyzja: tor jazdy na najbliższe sekundy i to, czy dopalać. */
  plan(race, c) {
    const ai = this.ai, { tr, B, L } = ai, n = tr.n, i0 = c.i, ops = this.ops, sharp = L.brave > 0.7;
    const chi = c.v > 4 ? Math.atan2(c.vy, c.vx) : c.h; this.sig = c.d - B.a[i0]; this.rate = c.v > 5 ? clamp(c.v * Math.sin(wrapPi(chi - B.psi[i0] - c.psi)), -9, 9) : 0; this.drift = c.v > 5 ? clamp(c.v * Math.sin(wrapPi(chi - c.psi)), -9, 9) : 0;
    const lost = this.lost = Math.abs(c.d) > tr.w[i0] + 1.6 || Math.abs(wrapPi(c.h - c.psi)) > 0.7, { ahead, near, behind } = this.#look(race, c);
    const goals = ai._goals(race, c), pull = goals.some(q => Math.abs(q.sh) < (q.bad ? 2.4 : 5.2)) && !(goals.some(q => !q.bad && Math.abs(q.sh) < 1.15) && !goals.some(q => q.bad && Math.abs(q.sh) < 2.4));
    this.#boost(race, c, ahead, near, behind, sharp && !lost);
    if (!ops.length && !lost && !pull && (!ai.dirty || (Math.abs(this.sig) < 0.35 && Math.abs(this.rate) < 1.2))) { this.#home(i0); return; }
    // z dala od innych, na swojej linii: jedziemy wyuczony przejazd, dopóki ktoś nie jest naprawdę blisko
    if (!ai.dirty && !lost && !pull && near > 34 + Math.max(0, c.v - (ahead ? ahead.v : c.v)) * 2.2 && behind > W.watch) { ai.reason = 'czysto'; return; }
    for (const p of ops) this.#predict(p, c);

    const straight = Math.abs(B.k[i0]) < STRAIGHT && !lost, moves = this.#moves(c, ahead, goals, straight, sharp), seen = [], wide = 2 * tr.w[i0]; let best = -1e9, B0 = null, plain = false, H = 0;
    for (const m of moves) {
      const [tq, lane, dj, run] = m; if (lane && (!straight || tq > ai.hi[i0] + 0.2 || tq < ai.lo[i0] - 0.2)) continue; const x = clamp(tq, -wide, wide);
      if (seen.some(z => z[1] === lane && Math.abs(z[0] - x) < 0.35 && Math.abs(z[2] - dj) < 3 && z[3] === run)) continue; seen.push([x, lane, dj, run]);
      this.#path(c, x, lane, dj); const fix = (lane === this.lane && Math.abs(x - this.T) < 0.6 ? W.keep : 0) - Math.abs(lane ? x - c.d : x) * (straight ? 0.1 : W.home);
      const J = this.#ride(c, dj, run, ai.wantBoost) + fix; if (J <= best) continue;
      best = J; B0 = [x, lane, dj, run]; H = this.H; plain = !lane && x === 0 && !this.held && this.dev < 0.45; ai.best.d.set(this.b.dl); ai.best.v.set(this.b.va);
    }
    const [x, lane, dj, run] = B0; this.T = ai.T = x; this.lane = ai.lane = lane; this.late = dj ? (i0 + dj * STEP) % n || 1 : 0; this.run = run;
    ai.reason = lost ? 'powrót' : lane ? 'pas' : x === 0 ? 'linia' : x > 0 ? 'lewa' : 'prawa';
    if (plain && !lost && Math.abs(this.rate) < 1.6) { if (ai.dirty) ai._clean(); return; } // nikt nie przeszkadza: czysty, wyuczony przejazd
    ai._commit(i0, H);
  }
  /** Kiedy uderzyć: rywal jest na prostej i nie dopala, a nam starczy drogi i baterii, żeby go minąć. Póki to niemożliwe, za jego plecami oszczędzamy. */
  #boost(race, c, ahead, near, behind, sharp) {
    const ai = this.ai; ai._energy(race, c, 1e9, behind, null); if (!sharp || !ahead || near > 36) { this.go = false; return; }
    const { tr, B } = ai, n = tr.n, K = tr.arc, i = c.i, free = q => B.p[(q + 2) % n] >= B.p[q] - 0.25 && B.v[q] > B.p[q] + 2.5 || K.fly[q]; let zone = 0; for (let q = 0; q < 330; q += 2) { const j = (i + q) % n; if (!free(j)) break; if (!K.fly[j]) zone += 2 * tr.ds / Math.max(20, B.p[j]); }
    const o = ahead.o, dv = c.v - ahead.v, need = (Math.sqrt(Math.max(0, dv * dv + 2 * W.pull * (near + 6))) - dv) / W.pull, stuck = near < 34 && dv > -4;
    this.dry = o.v > 50 && !o.boosting && !(o.air > 0) && B.v[o.i] > B.p[o.i] + 2.5 ? this.dry + Math.min(0.3, race.t - this.seen) : 0; this.seen = race.t;
    if (this.go) { if (!stuck && near > 30 || zone < 0.25 || c.en < 0.015) this.go = false; } else if (stuck && this.dry > W.dry && zone * 0.95 > need && c.en > need / 9 + W.spare) this.go = true;
    if (stuck || this.go) ai.wantBoost = this.go || (c.en > 0.93 && zone > 0.6);
  }
  #home() { const ai = this.ai; if (ai.dirty) ai._clean(); this.T = ai.T = 0; this.lane = ai.lane = 0; this.late = 0; ai.reason = 'czysto'; }

  /** Kto jest wokół. Przy okazji zapamiętuje, gdzie na torze dany rywal bywa wolny: człowiek też to zauważa. */
  #look(race, c) {
    const { tr, B } = this.ai, L = tr.length, ops = this.ops; ops.length = 0; let ahead = null, near = 1e9, behind = 1e9, k = 0;
    for (const o of race.cars) {
      if (o === c || o.ghost || o.respawn > 0.6) continue; let g = o.s - c.s; if (g < -L / 2) g += L; else if (g > L / 2) g -= L; if (g > 100 || g < -34) continue;
      const chi = o.v > 3 ? Math.atan2(o.vy, o.vx) : o.h, rel = wrapPi(chi - o.psi), v = Math.max(0, o.v * Math.cos(rel)), p = this.pool[k] ||= { S: new Float64Array(NT), D: new Float64Array(NT) }; k++;
      p.o = o; p.g = g; p.v = v; p.sh = o.d - B.a[o.i]; p.lat = o.v > 3 ? clamp(o.v * Math.sin(rel), -5, 5) : 0; p.off = Math.abs(o.d) > tr.w[o.i] + 2; ops.push(p);
      if (g > 0) { if (g < near) { near = g; ahead = p; } const M = this.#memo(o), z = o.i >> 2, q = clamp(v / B.p[o.i], 0.3, 1.08); M[z] = M[z] ? M[z] + (q - M[z]) * 0.35 : q; } else if (-g < behind) behind = -g;
    }
    if (ops.length > 6) { ops.sort((p, q) => Math.abs(p.g) - Math.abs(q.g)); ops.length = 6; } return { ahead, near, behind };
  }
  #memo(o) { let m = this.mem.get(o); if (!m) this.mem.set(o, m = new Float32Array((this.ai.tr.n >> 2) + 2)); return m; }

  /** Prognoza ruchu rywala: w zakrętach swoim tempem, na prostej ogranicza go tylko moc, w locie niesie go rozpęd. */
  #predict(p, c) {
    const { tr, B, lo, hi } = this.ai, n = tr.n, K = tr.arc, o = p.o, M = this.#memo(o), a0 = clamp(o.ax || 0, -46, 14), slow = p.v < 0.55 * B.p[o.i], pace = clamp(p.v / B.p[o.i], 0.86, W.pace);
    let s = p.g + c.s, v = p.v, y = o.d, vy = p.lat, sh = null, turbo = o.turbo || 0, stop = -1, apex = 0;
    // hamuje: zwolni aż do szczytu łuku tylko wtedy, gdy pasuje do tego droga hamowania, a nie po każdym muśnięciu pedału
    if (a0 < -11 && v > 18) { let m = 1e9, k = 0; for (let q = 0; q < 110; q += 2) { const w = B.p[(o.i + q) % n]; if (w < m) { m = w; k = q; } else if (w > m + 5) break; } m *= pace; if (m < v && (v * v - m * m) / (-2 * a0) > k * tr.ds * 0.55 - 12) { apex = m; stop = s + k * tr.ds; } }
    for (let t = 0; t < NT; t++) {
      const i = tr.nodeAt(s), z = K.zone[i]; p.S[t] = s - c.s;
      if (t) { if (Math.abs(B.k[i]) < STRAIGHT || p.off) { y += vy * TS; if (z !== GAP) vy *= 0.955; sh = null; } else { if (sh === null) sh = y - B.a[i]; sh *= 0.975; y = B.a[i] + sh; } if (!p.off) y = clamp(y, lo[i] - 0.3, hi[i] + 0.3); }
      p.D[t] = y; if (stop >= 0 && s < stop) { v = Math.max(apex, v + Math.min(a0, -20) * TS); s += v * TS; continue; }
      const pad = K.padAt[i]; if (pad && Math.abs(y - K.pads[pad - 1].d) < K.pads[pad - 1].w + 0.6) turbo = S.padT; const kick = turbo > 0 ? S.turbo * clamp((106 - v) / 24, 0, 1) : 0; turbo -= TS;
      if (z === GAP || z === LAND || z === BUMP) v += this.#slope(i) * TS;
      else if (B.v[i] > B.p[i] + 2.5 && !(a0 < -8 && t < 4)) { const a = Math.min(15.5, S.power * (o.boosting ? 1.2 : 1.08) / Math.max(20, v)) - S.drag * v * v - G * tr.grade[i]; v += (slow && t < 6 ? Math.min(a0, a) : a + kick) * TS; }
      else if (kick) v = Math.min(v + (kick + 6) * TS, B.p[i] * 1.04);
      else { const m = M[i >> 2], f = stop >= 0 ? 0 : FADE[t], top = Math.min(106, B.p[i] * (m ? clamp(m * 0.75 + pace * 0.25, 0.7, 1) : pace)), want = top > v ? (slow ? Math.max(1, a0) : Math.min(11, 800 / Math.max(20, v) - 0.0012 * v * v + 1)) : -40, nv = v + (a0 * f + want * (1 - f)) * TS; v = nv > top && v <= top ? top : nv; }
      v = Math.max(0, v); s += v * TS;
    }
  }
  /** Przyspieszenie z wzorcowego przejazdu: na garbach i lądowiskach zależy głównie od kształtu drogi. */
  #slope(i) { const { tr, B } = this.ai, j = (i + 3) % tr.n; return clamp((B.p[j] * B.p[j] - B.p[i] * B.p[i]) / (6 * tr.ds), -30, 16); }

  /** Najbliższe hamowanie: za ile węzłów szczyt łuku i w którą stronę skręca. */
  #corner(c, reach, drop) {
    const { tr, B } = this.ai, n = tr.n, i0 = c.i, N = Math.min(160, Math.round(c.v * reach / tr.ds)); let top = 0, m = 1e9, z = -1; for (let q = 0; q <= N; q++) { const w = B.p[(i0 + q) % n]; if (w > top) top = w; if (w < m && w < top - drop) { m = w; z = q; } else if (z >= 0 && w > m + 4) break; }
    if (z < 4 || m > c.v - 4) return null; let k = 0; for (let q = -4; q <= 4; q++) k += B.k[(i0 + z + q + n) % n]; return { z, v: m, k: k / 9 };
  }

  /** Lista manewrów: [przesunięcie od linii albo pas, czy pas, za ile kroków zacząć, dodatkowy odstęp do tego czasu]. */
  #moves(c, ahead, goals, straight, sharp) {
    const { tr, L } = this.ai, n = tr.n, i0 = c.i, side = W.side + (1 - L.brave) * 0.7, M = [[0, 0, 0, 0]]; let dl = this.late ? ((this.late - i0) % n + n) % n : 0; if (dl > n / 2) dl = 0;
    M.push([this.T, this.lane, dl >> 1, this.run], [clamp(this.sig, -8, 8), 0, 0, 0]); let front = 0, back = 0;
    for (const p of this.ops.slice().sort((a, b) => Math.abs(a.g) - Math.abs(b.g))) {
      if (p.g <= -8 || p.g >= 62 || (p.g > 0 ? front++ > 1 : back++ > 0)) continue; M.push([p.sh + side, 0, 0, 0], [p.sh - side, 0, 0, 0]);
      if (straight) { const y = p.D[12]; M.push([y + side, 1, 0, 0], [y - side, 1, 0, 0]); }
    }
    this.guard = null; if (sharp && !this.lost) {
      const near = this.ops.some(p => p.g < -1.5 && p.g > -W.defG && p.v > c.v - 5), q = near && this.#corner(c, 2.8, 9); // ktoś za plecami przed hamowaniem: zamykamy wewnętrzną
      if (q && Math.abs(q.k) > 0.0055) { const sg = Math.sign(q.k); this.guard = { sg, j: Math.round(Math.max(8, q.z * tr.ds - 24) / (STEP * tr.ds)) }; M.push([sg * W.defX, 0, 0, 0], [sg * (W.defX + 1.8), 0, 0, 0], [sg * 1.6, 0, 0, 0]); }
      if (ahead && ahead.g < 50) { // manewr odłożony: najpierw pełnym tempem po linii, na bok dopiero za chwilę albo na wyjściu z zakrętu
        for (const t of [0.5, 1, 1.6, 2.3, 3]) { const dj = Math.max(1, Math.round(c.v * t / (STEP * tr.ds))); M.push([ahead.sh + side, 0, dj, 0], [ahead.sh - side, 0, dj, 0]); }
        const e = ahead.g < 45 && this.#corner(c, 3.2, 3); if (e) for (const run of [0, W.run1, W.run2]) { const dj = (e.z >> 1) + 3; M.push([ahead.sh + side, 0, dj, run], [ahead.sh - side, 0, dj, run]); }
      }
    }
    for (const q of goals) { if (q.bad) { if (Math.abs(q.sh) < 5) M.push([q.sh + 2.8, 0, 0, 0], [q.sh - 2.8, 0, 0, 0]); } else if (Math.abs(q.sh) < 5.2) M.push([q.sh, 0, 0, 0]); } return M;
  }

  /** Na polach startowych jest czas, żeby policzyć tory boczne z góry, po jednym na krok. */
  warm() { if (this.warmed > 26) return; const q = this.warmed >> 1; if (this.warmed++ & 1) this.#sideline(-q); else this.#sideline(q); }

  /** Tor boczny: przesunięcie q·0,5 m od linii w każdym węźle. Mieści się między bandami i zwęża z wyprzedzeniem, więc nigdzie się nie łamie. */
  #sideline(q) {
    let G = this.side.get(q); if (G) return G; const { tr, B, hi, lo, baked } = this.ai, n = tr.n, sg = Math.sign(q), ax = Math.abs(q) * 0.5, E = new Float64Array(n), F = new Float64Array(n), win = i => STEP * clamp(Math.round(baked.p[i] * W.ease), 2, W.easeMax); this.side.set(q, G = new Float32Array(n)); if (!q) return G;
    for (let i = 0; i < n; i++) E[i] = Math.min(ax, Math.max(0, (sg > 0 ? hi[i] - B.a[i] : B.a[i] - lo[i]) - 0.05));
    for (let i = 0; i < n; i++) { let m = 99; for (let z = -win(i), e = -z; z <= e; z++) m = Math.min(m, E[(i + z + n) % n]); F[i] = m; }
    for (let i = 0; i < n; i++) { const e = win(i); let a = 0, w = 0; for (let z = -e; z <= e; z++) { const g = 1 + Math.cos(Math.PI * z / (e + STEP)); a += F[(i + z + n) % n] * g; w += g; } G[i] = sg * a / w; } return G;
  }

  /** Buduje ścieżkę manewru i prędkości, na jakie pozwala na niej przyczepność. */
  #path(c, x, lane, dj) {
    const ai = this.ai, { tr, B, hi, lo, L } = ai, n = tr.n, i0 = c.i, b = this.b, a = this.lim, h = tr.ds * STEP, g = ai.grip, slack = 1 - L.edge, v0 = Math.max(c.v, 6), K = tr.arc, lost = this.lost;
    const H = this.H = Math.min(MAX - 2, Math.max(24, Math.ceil(c.v * 3.7 / h) + 12)), out = c.d > hi[i0] + 0.3 || c.d < lo[i0] - 0.3, xq = x * 2, q0 = Math.floor(xq), G0 = lane ? null : this.#sideline(q0), G1 = lane ? null : this.#sideline(q0 + 1), fq = xq - q0;
    const at = (i, f) => (G0[i] + (G1[i] - G0[i]) * fq) * f, g0 = lane ? 0 : at(i0, dj ? 0 : 1), g1 = lane ? 0 : at((i0 + STEP) % n, dj ? 0 : 1); let A = lane ? c.d - x : this.sig - g0, am = Math.max(0.05, Math.abs(A)), om = lost ? clamp(v0 / am, 0.8, 2.2) : clamp(Math.min(2.6, Math.sqrt(11 / am), 0.36 * v0 / am), 0.45, 2.6), R = (lane ? this.drift : this.rate - (g1 - g0) / h * v0) + om * A, hold = !!lane, tc = 0, t = 0, t1 = dj ? -1 : -9; this.dev = 0;
    for (let j = 0; j < H; j++) {
      const i = (i0 + j * STEP) % n, vj = Math.max(9, Math.min(B.p[i], c.v + 9 * t)); let e;
      if (hold && Math.abs(B.k[i]) >= STRAIGHT && j > 0) { const pv = b.dl[j - 1], pp = j > 1 ? b.dl[j - 2] : pv; hold = false; tc = t; A = pv + (pv - pp); om = clamp(Math.min(1.5, Math.sqrt(9 / Math.max(0.05, Math.abs(A)))), 0.5, 1.5); R = clamp((pv - pp) / h * vj, -6, 6) + om * A; } // koniec prostej: z pasa płynnie na linię
      if (hold) { const y = x + (A + R * t) * Math.exp(-om * t) - B.a[i]; e = y > 0 ? Math.min(y, hi[i] - B.a[i]) : Math.max(y, lo[i] - B.a[i]); }
      else { if (j === dj && dj) t1 = t; const q = t - tc, u = t1 === -9 ? 1 : t1 < 0 ? 0 : clamp((t - t1) / 1.1, 0, 1), y = (lane ? 0 : at(i, u * u * (3 - 2 * u))) + (A + R * q) * Math.exp(-om * q); e = y > 0 ? squeeze(y, hi[i] - B.a[i]) : -squeeze(-y, B.a[i] - lo[i]); if (out && j < 40) { const f = j / 40; e = y * (1 - f) + e * f; } }
      b.dl[j] = e; b.d[j] = B.a[i] + e; t += h / vj; const ae = Math.abs(e); if (ae > this.dev) this.dev = ae;
    }
    for (let j = 0; j < H; j++) {
      const i = (i0 + j * STEP) % n, e = b.dl[j], p = j ? b.dl[j - 1] : e, q = j < H - 1 ? b.dl[j + 1] : e, dd = j > 1 ? (q - 2 * e + p) / (h * h) : 0, kk = B.k[i], k2 = b.k[j] = kk / Math.max(0.35, 1 - kk * e) + dd;
      b.v[j] = B.ck[i] >= 129.9 ? vlim(tr, i, k2, g * 0.98) : Math.min(130, B.c[i] * (vlim(tr, i, k2, g) / B.ck[i]) * (1 - slack * 0.5 * Math.min(1, Math.abs(e) / 1.2))); if (lost) b.v[j] = Math.min(b.v[j], 34 + j * 1.2);
    }
    b.v[H - 1] = Math.min(b.v[H - 1], B.v[(i0 + (H - 1) * STEP) % n]);
    for (let j = H - 1; j > 0; j--) { // hamowanie od końca; w powietrzu i na garbach hamulec prawie nie działa
      const i = (i0 + (j - 1) * STEP) % n, f = GROUND[K.zone[i]], e = Math.abs(b.dl[j]); limits(b.v[j], b.k[j], tr.grade[(i0 + j * STEP) % n], 0, 0, g, a);
      let v = Math.sqrt(b.v[j] * b.v[j] + 2 * a[1] * f * (0.985 - slack * Math.min(1, e / 1.2)) * h); if (f < 1) v = Math.max(v, Math.min(b.v[j - 1], B.q[i] * (1 - 0.012 * Math.min(2, e)))); if (v < b.v[j - 1]) b.v[j - 1] = v;
    }
  }

  /** Przejazd po tej ścieżce wśród rywali. Zwraca przewidywaną drogę minus kary za ryzyko. */
  #ride(c, dj, run, boost) {
    const ai = this.ai, { tr, B, L } = ai, n = tr.n, i0 = c.i, b = this.b, a = this.lim, h = tr.ds * STEP, K = tr.arc, H = this.H, ops = this.ops, N = ops.length;
    let v = c.v, s = 0, t = 0, J = 0, k = 0, en = c.en, turbo = c.turbo, held = false;
    for (; k < H - 1 && t < TH - TS; k++) {
      const i = (i0 + k * STEP) % n, y = b.d[k], z = K.zone[i], ck = tr.k[i], tn = t / TS | 0, tf = t / TS - tn; let cap = b.v[k], tow = 0;
      for (let r = 0; r < N; r++) {
        const p = ops[r], S0 = p.S[tn], os = S0 + (p.S[tn + 1] - S0) * tf, raw = os - s; if (raw > 45 || raw < -12) continue; const od = p.D[tn] + (p.D[tn + 1] - p.D[tn]) * tf, dl = Math.abs(od - y), wide = W.wide + Math.min(t, 2) * W.wideT + W.wideK * Math.abs(ck) + (1 - L.brave) * 0.4;
        if (raw > 4 && dl < 2.6) tow = Math.max(tow, Math.pow(1 - (raw - 4) / 56, 0.8) * (1 - dl / 2.6 * 0.6)); if (dl > wide) continue; const gap = raw * clamp(1 - ck * (od + y) * 0.5, 0.55, 1.5); if (gap < -7) continue; const hard = 0.35 + 0.65 * (wide - dl) / wide;
        if (gap > W.right) { const al = (p.S[tn + 1] - S0) / TS + (gap - W.gap - W.gapV * v - (k < dj ? run : 0)) * 1.7; if (al < cap) cap = Math.max(0, al); if (gap < 5.35) J -= 30 * Math.exp(-t / 0.9) * hard; } // jesteśmy z tyłu: to my uważamy
        else if (gap > -5.6) J -= (p.g < -2 ? W.own : W.touch) * Math.exp(-t / 0.8) * hard; else J -= 1.2 * Math.exp(-t / 0.5);
      }
      if (cap < b.v[k] - 0.5 && cap < v + 1) held = true; b.va[k] = Math.min(b.v[k], Math.max(cap, 2));
      const on = boost && v > 47 && en > 0.01 && z !== GAP && cap > v + 0.5; if (on) en -= h / v / 9; limits(v, b.k[k], tr.grade[i], on, tow, 1, a);
      const pad = K.padAt[i]; if (pad && Math.abs(y - K.pads[pad - 1].d) < K.pads[pad - 1].w + 0.4) turbo = S.padT;
      if (z === LAND || z === BUMP) a[0] = Math.min(a[0], Math.max(this.#slope(i), -8)); else if (z === GAP) { a[0] = a[1] = -S.drag * v * v; const lat = Math.abs(b.k[k]) * v * v; if (lat > 5) J -= Math.min(4, (lat - 5) * 0.3); } // w locie nie ma gazu ani hamulca, a skręca się ledwo
      if (turbo > 0) { a[0] += S.turbo * clamp((106 - v) / 24, 0, 1) * (z === GAP ? 0.5 : 1); turbo -= h / v; }
      const hl = h * Math.max(0.6, 1 - ck * y), v2 = v * v, nv = Math.min(Math.max(cap, Math.sqrt(Math.max(0, v2 - 2 * a[1] * hl))), Math.sqrt(Math.max(4, v2 + 2 * a[0] * hl))); if (v > b.v[k] + 1) J -= (v - b.v[k]) * 0.4 * Math.exp(-t * 0.6); // wewnętrzna łuku jest krótsza
      t += 2 * hl / (v + nv); s += h; v = nv;
    }
    for (let j = k; j < H; j++) b.va[j] = b.v[j]; if (t < TH) s += v * (TH - t); this.held = held; let got = false;
    for (const q of ai.goals || []) { const j = Math.round(q.g / h); if (j >= H) continue; const e = Math.abs(b.d[j] - q.d); if (q.bad) { if (e < 2.4) J -= 26 * (1 - e / 4.8) * L.brave; } else if (e < 1.35 && !got) { got = true; J += 9 * L.brave; } }
    if (this.guard) J += W.def * clamp(b.dl[Math.min(H - 1, this.guard.j)] * this.guard.sg / W.defX, -0.3, 1);
    for (let r = 0; r < N; r++) { const p = ops[r], e = s - p.S[NT - 1]; if (p.g > 1) J += W.win * L.brave * clamp((e + 9) / 13, 0, 1); else if (p.g < -1 && e < 2) J -= 5; }
    return s + J + v * 0.35;
  }
}
