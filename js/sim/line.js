// Profil prędkości dla zadanej ścieżki, liczony z tych samych stałych co fizyka auta.
// Używają go: optymalizator (tools/bake.mjs), planowanie AI oraz podpowiedź hamowania dla gracza.
import { SPEC, tyreInv } from './car.js';

const S = SPEC, L = S.a + S.b, G = 9.81;

/** Maks. przyspieszenie boczne przy prędkości v. */
export const latMax = v => (S.grip0 + S.grip1 * v * v) * 0.992;

/** Prędkość graniczna dla krzywizny k przy wykorzystaniu przyczepności g (0..1). */
export function cornerSpeed(k, g = 1) {
  k = Math.abs(k); const q = 0.992 * g, den = k - S.grip1 * q;
  return den <= 1e-6 ? 130 : Math.min(130, Math.sqrt(S.grip0 * q / den));
}

/** Przesunięcie s ograniczone miejscem do krawędzi; małe przesunięcia przechodzą bez zmian. */
export const squeeze = (s, room) => { room = Math.max(0.02, room); const b = Math.min(0.7, room); return s <= room - b ? s : room - b * Math.exp(-(s - room + b) / b); };

/** Prędkość graniczna w węźle toru: na torach arcade pomagają przechył i wygięcie drogi. */
export function vlim(tr, i, k, g = 1) {
  const K = tr.arc; if (!K) return cornerSpeed(k, g); const a = Math.abs(k), help = -G * K.bz[i] * Math.sign(k), q = 0.992 * g, lo = K.mag[i] ? 1 : 0.3, nz = K.nz[i], kn = K.kn[i], at = L => { const den = a - S.grip1 * q; return den <= 1e-6 ? 130 : Math.min(130, Math.sqrt(Math.max(9, S.grip0 * L * q + help) / den)); };
  const den = a - S.grip1 * q - S.grip0 * q * kn / G, v = den <= 1e-6 ? 130 : Math.min(130, Math.sqrt(Math.max(9, S.grip0 * nz * q + help) / den)), L = nz + v * v * kn / G; return L > 1.7 ? at(1.7) : L < lo ? at(lo) : v;
}

/** Rezerwy wzdłużne przy danym obciążeniu bocznym. out: [przyspieszenie, hamowanie] netto (z oporami). */
export function longLimits(v, k, grade, boost, tow, g, out) {
  const A = (S.grip0 + S.grip1 * v * v) * g, al = Math.min(v * v * Math.abs(k), A * 0.995), use = al / A;
  const Df = A * S.b / L, Dr = A * S.a / L * S.rear, Ff = al * S.b / L, Fr = al * S.a / L;
  const roomF = Math.sqrt(Math.max(0, Df * Df - Ff * Ff)), roomR = Math.sqrt(Math.max(0, Dr * Dr - Fr * Fr));
  const scrub = Ff * Math.sin(S.slipF * tyreInv(use)) + Fr * Math.sin(S.slipR * tyreInv(use / S.rear));
  const res = S.drag * (1 - S.tow * tow) * v * v + S.roll + scrub + G * grade;
  out[0] = Math.min(S.power * (1 + S.boost * boost) / Math.max(v, 12), roomR + 0.06 * Dr) - res;
  out[1] = Math.min(S.brake, (roomF + roomR) * 0.985 + 0.02 * A) + res;
  return out;
}

/** To samo dla toru arcade, liczone z odchyleń d: długości odcinków, krzywizna i kąt ścieżki względem drogi. */
export function ribbonPath(tr, d, k, ds, al, from = 0, count = tr.n) {
  const n = tr.n, K = tr.k, h = tr.ds, w = q => ((q % n) + n) % n, seg = i => { const j = i + 1 === n ? 0 : i + 1, e = h * (1 - (K[i] + K[j]) * (d[i] + d[j]) / 4), f = d[j] - d[i]; return [Math.atan2(f, e), Math.hypot(f, e)]; };
  let [b0, l0] = seg(w(from - 1)); ds[w(from - 1)] = l0; for (let q = from; q < from + count; q++) { const i = w(q), [b1, l1] = seg(i); ds[i] = l1; k[i] = (K[i] * h + b1 - b0) / ((l0 + l1) / 2); al[i] = (b0 + b1) / 2; b0 = b1; l0 = l1; }
}

/** Krzywizna i długości odcinków zamkniętej ścieżki (x, y). */
export function pathGeometry(px, py, n, k, ds) {
  for (let i = 0; i < n; i++) { const j = i + 1 === n ? 0 : i + 1; ds[i] = Math.hypot(px[j] - px[i], py[j] - py[i]); }
  for (let i = 0; i < n; i++) {
    const a = i === 0 ? n - 1 : i - 1, b = i + 1 === n ? 0 : i + 1;
    const x1 = px[i] - px[a], y1 = py[i] - py[a], x2 = px[b] - px[i], y2 = py[b] - py[i];
    k[i] = 2 * (x1 * y2 - y1 * x2) / (ds[a] * ds[i] * Math.hypot(px[b] - px[a], py[b] - py[a]) || 1e-9);
  }
}

const tmp = [0, 0];
/** Profil ustalony (zamknięte okrążenie). Zwraca czas; v i t (czas narastająco) zapisuje do tablic. */
export function lapProfile(n, k, ds, grade, v, opt = {}) {
  const g = opt.grip || 1, boost = opt.boost || null, vmax = opt.vmax || 130;
  let lo = 0;
  for (let i = 0; i < n; i++) { v[i] = Math.min(vmax, cornerSpeed(k[i], g)); if (v[i] < v[lo]) lo = i; }
  // w przód: przyspieszanie
  for (let m = 0; m < n; m++) {
    const i = (lo + m) % n, j = i + 1 === n ? 0 : i + 1;
    longLimits(v[i], k[i], grade[i], boost ? boost[i] : 0, 0, g, tmp);
    const q = v[i] * v[i] + 2 * tmp[0] * ds[i], nv = q > 1 ? Math.sqrt(q) : 1;
    if (nv < v[j]) v[j] = nv;
  }
  // wstecz: hamowanie
  for (let m = 0; m < n; m++) {
    const j = (lo - m + 2 * n) % n, i = j === 0 ? n - 1 : j - 1;
    longLimits(v[j], k[j], grade[i], 0, 0, g, tmp);
    const nv = Math.sqrt(v[j] * v[j] + 2 * tmp[1] * ds[i]);
    if (nv < v[i]) v[i] = nv;
  }
  let T = 0;
  const t = opt.t;
  for (let i = 0; i < n; i++) { const j = i + 1 === n ? 0 : i + 1; if (t) t[i] = T; T += 2 * ds[i] / (v[i] + v[j]); }
  return T;
}
