// Kierowca niskiego poziomu: prowadzi auto po zadanej ścieżce z zadaną prędkością.
// Na wyjściu są tylko cztery wejścia, które ma też gracz: steer, throttle, brake, boost.
import { SPEC, tyre, tyreInv, loadAt } from './car.js';
import { SURFACES, wrapPi } from './track.js';
import { pathGeometry, longLimits, ribbonPath } from './line.js';

const S = SPEC, L = S.a + S.b, G = 9.81;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/** Tabele ścieżki: położenie, kierunek, krzywizna, prędkość docelowa w każdym węźle toru. */
export function makeRef(tr, d, v) {
  const n = tr.n, R = { n, d: Float64Array.from(d), v: Float64Array.from(v), px: new Float64Array(n), py: new Float64Array(n), k: new Float64Array(n), ds: new Float64Array(n), psi: new Float64Array(n), boost: new Uint8Array(n) };
  updateRef(tr, R); return R;
}
export function updateRef(tr, R) {
  const n = R.n; if (tr.arc) { ribbonPath(tr, R.d, R.k, R.ds, R.psi); return; } // na torach arcade psi to kąt względem drogi
  for (let i = 0; i < n; i++) { R.px[i] = tr.x[i] - tr.ty[i] * R.d[i]; R.py[i] = tr.y[i] + tr.tx[i] * R.d[i]; }
  pathGeometry(R.px, R.py, n, R.k, R.ds);
  for (let i = 0; i < n; i++) { const a = i === 0 ? n - 1 : i - 1, b = i + 1 === n ? 0 : i + 1; R.psi[i] = Math.atan2(R.py[b] - R.py[a], R.px[b] - R.px[a]); }
}

export const GAINS = { kp: 9, kd: 5.5, kb: 9, kr: 22, ff: 0.045, kv: 5, vff: 0.03 };

const lim = [0, 0];
/**
 * Wylicza wejścia. shift: przesunięcie względem ścieżki, vscale: mnożnik prędkości,
 * safe: dodatkowa tabela limitów, używana gdy auto jedzie szybciej, niż przewiduje wyuczony przejazd.
 */
export function follow(c, tr, R, out, shift = 0, vscale = 1, safe = null, g = GAINS) {
  const n = R.n, i = c.i, j = i + 1 === n ? 0 : i + 1, q = c.q, v = Math.max(c.v, 1);
  const lerp = A => A[i] + (A[j] - A[i]) * q;
  // błąd poprzeczny i błąd kierunku ruchu względem ścieżki
  const e = c.d - (lerp(R.d) + shift);
  const K = tr.arc, psi = K ? c.psi + lerp(R.psi) : R.psi[i] + wrapPi(R.psi[j] - R.psi[i]) * q, bank = K ? G * tr.at(K.bz, i, q) : 0;
  const chi = Math.atan2(c.vy, c.vx), dchi = v > 3 ? wrapPi(chi - psi) : wrapPi(c.h - psi);
  const f = i + q + v * g.ff / tr.ds, a = Math.floor(f) % n, b = (a + 1) % n, fq = f - Math.floor(f);
  const kff = R.k[a] + (R.k[b] - R.k[a]) * fq;
  const surf = (SURFACES[c.surfL].grip + SURFACES[c.surfR].grip) * 0.5, A = surf * (S.grip0 * (K ? loadAt(tr, c, v) : 1) + S.grip1 * v * v) * (c.slick > 0 ? S.slick : 1);
  const ades = clamp(kff * v * v - g.kp * e - g.kd * v * Math.sin(dchi) + bank, -A, A);

  // kaskada: potrzebny poślizg tyłu -> prędkość obrotu -> siła na przodzie -> kierownica
  const Df = A * S.b / L, Dr = A * S.a / L * S.rear, uu = Math.max(4, Math.abs(c.u));
  const br = Math.atan2(c.w - S.b * c.r, uu), brd = -S.slipR * tyreInv(ades * S.a / L / Dr);
  const Fr = Dr * tyre(-br / S.slipR);
  const rdes = (c.ay - bank) / v - g.kb * (brd - br);
  const mz = g.kr * (rdes - c.r) - ((c.ay - bank) / uu - c.r) * S.damp;
  const Ff = (S.k2 * mz + S.b * Fr) / S.a;
  out.steer = clamp(tyreInv(Ff / Df), -1, 1);

  // prędkość
  const f2 = i + q + v * g.vff / tr.ds, a2 = Math.floor(f2) % n, b2 = (a2 + 1) % n, q2 = f2 - Math.floor(f2);
  const va = (safe ? Math.min(R.v[a2], safe[a2]) : R.v[a2]) * vscale, vb = (safe ? Math.min(R.v[b2], safe[b2]) : R.v[b2]) * vscale;
  const vr = va + (vb - va) * q2; let aref = (vb * vb - va * va) / (2 * tr.ds); if (K && aref < -60) aref = v > vb ? -60 : 0; // uskok w planie (np. ogon czyjegoś auta), a nie prawdziwe hamowanie: liczy się tylko, czy jedziemy za szybko
  const acmd = aref + g.kv * (vr - v);
  const lat = Math.abs(c.ay) / (v * v);
  longLimits(v, lat, tr.grade[i], 0, 0, surf, lim);
  const res = S.drag * (1 - S.tow * c.tow) * v * v + S.roll + G * tr.grade[i];
  if (acmd > -res * 0.6) { out.throttle = clamp((acmd + res) / (S.power / Math.max(v, 12)), 0, 1); out.brake = 0; if (vr - v > 1.2) out.throttle = 1; }
  else { out.throttle = 0; const cap = Math.max(4, lim[1] - res); out.brake = clamp((-acmd - res) / Math.min(S.brake, cap), 0, 1); }
  out.boost = 0;
  return out;
}
