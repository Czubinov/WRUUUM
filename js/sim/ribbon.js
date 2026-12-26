// Tory arcade jako wstęga 3D złożona z klocków: prosta, łuk, pętla, beczka, skok, garby, portal.
// Każdy klocek zaczyna się i kończy poziomo, więc można je łączyć w dowolnej kolejności.
// Fizyka dostaje „rozwinięcie” wstęgi na płaszczyznę (ta sama długość i ten sam skręt drogi),
// a obraz pełne ramki 3D: punkt P, kierunek jazdy T, w lewo B, prostopadle do drogi N.
// Układ jak w całej symulacji: x na wschód, y na północ, z w górę, metry.

const H = 0.25; // krok próbkowania klocków [m]
const D2R = Math.PI / 180, TAU = Math.PI * 2;
const c01 = t => t < 0 ? 0 : t > 1 ? 1 : t;
const sm = t => { t = c01(t); return t * t * (3 - 2 * t); };
const q5 = t => { t = c01(t); return t * t * t * (t * (t * 6 - 15) + 10); };

export const FLAT = 0, RAMP = 1, GAP = 2, LAND = 3, MAGNET = 4, BUMP = 5;

// Próbka klocka: [x, y, z, ux, uy, uz, strefa]; u to przybliżony kierunek „w górę”.
const PARTS = {
  /** Prosta z różnicą wysokości dz. */
  S({ len, dz = 0 }) { const N = Math.max(4, Math.ceil(len / H)), o = []; for (let i = 0; i <= N; i++) { const t = i / N; o.push([t * len, 0, dz * q5(t), 0, 0, 1, FLAT]); } return { o, end: [len, 0, dz, 0] }; },
  /** Łuk o kąt a [stopnie, + w lewo] z łagodnym wejściem. bank: przechył, lift: ile środek drogi unosi się przy przechyle. */
  T({ a, R, bank = 0, dz = 0, ease, lift = 0 }) {
    const sg = Math.sign(a), A = Math.abs(a) * D2R, b0 = bank * D2R; ease = Math.min(ease ?? 28, A * R * 0.96); const L = A * R + ease, N = Math.ceil(L / H), h = L / N, r = s => sm(s / ease) * sm((L - s) / ease), o = []; let I = 0; for (let i = 0; i < N; i++) I += r((i + 0.5) * h) * h; const k0 = sg * A / I; let x = 0, y = 0, th = 0;
    for (let i = 0; i <= N; i++) { const s = i * h, b = b0 * r(s); o.push([x, y, dz * q5(s / L) + lift * Math.sin(b), -Math.sin(th) * sg * Math.sin(b), Math.cos(th) * sg * Math.sin(b), Math.cos(b), FLAT]); if (i < N) { const k = k0 * r(s + h / 2), m = th + k * h / 2; x += Math.cos(m) * h; y += Math.sin(m) * h; th += k * h; } }
    return { o, end: [x, y, dz, sg * A] };
  },
  /** Pętla w kształcie łzy: Rb przy ziemi, Rt na szczycie; shift: o ile wyjazd jest przesunięty w lewo. */
  LOOP({ Rb = 38, Rt = 16, shift = 17.5, ease = 20 }) {
    const h = H, P = [[0, 0, 0]]; let x = 0, z = 0, f = 0, s = 0; while (f < Math.PI) { const kap = q => (1 / Rb + (1 / Rt - 1 / Rb) * (1 - Math.cos(q)) / 2), k = kap(f) * sm((s + h / 2) / ease), m = f + k * h / 2; x += Math.cos(m) * h; z += Math.sin(m) * h; f += k * h; s += h; P.push([x, z, Math.min(f, Math.PI)]); }
    const M = P.length - 1, X = P[M][0], N = 2 * M, o = []; for (let i = 0; i <= N; i++) { const a = i <= M ? P[i] : P[N - i], px = i <= M ? a[0] : 2 * X - a[0], phi = i <= M ? a[2] : TAU - a[2]; o.push([px, shift * q5(i / N), a[1], -Math.sin(phi), 0, Math.cos(phi), MAGNET]); } return { o, end: [2 * X, shift, 0, 0] };
  },
  /** Beczka: droga owija się wokół osi leżącej r metrów nad nią. side = 1: przez lewą ścianę. */
  ROLL({ len = 230, r = 6, turns = 1, side = 1 }) {
    const N = Math.ceil(len / H), e = 0.36, rate = t => sm(t / e) * sm((1 - t) / e), o = []; let I = 0; for (let i = 0; i < N; i++) I += rate((i + 0.5) / N); let q = 0;
    for (let i = 0; i <= N; i++) { const b = side * TAU * turns * q / I; o.push([i / N * len, r * Math.sin(b), r - r * Math.cos(b), 0, -Math.sin(b), Math.cos(b), MAGNET]); if (i < N) q += rate((i + 0.5) / N); } return { o, end: [len, 0, 0, 0] };
  },
  /** Skok: rozbieg z progiem o kącie lip, luka gap metrów, opadające lądowisko. v0 i g wyznaczają tor lotu, pod którym leży lądowisko. */
  JUMP({ up = 50, lip = 7, gap = 60, v0 = 66, g = 24, under = 3, slope = 9, land = 100, out = 70 }) {
    const o = [], a = lip * D2R, sl = Math.tan(slope * D2R), flat = 12; let x = 0, z = 0; const N = Math.ceil(up / H), h = up / N;
    for (let i = 0; i <= N; i++) { o.push([x, 0, z, 0, 0, 1, RAMP]); if (i < N) { const f = a * q5((i + 0.5) * h / (up - flat)); x += Math.cos(f) * h; z += Math.sin(f) * h; } }
    const x0 = x, z0 = z, vx = v0 * Math.cos(a), t1 = gap / vx, z1 = z0 + v0 * Math.sin(a) * t1 - g * t1 * t1 / 2 - under, m0 = Math.tan(a) * gap, m1 = -sl * gap, G = Math.ceil(gap / H);
    for (let i = 1; i < G; i++) { const t = i / G, t2 = t * t, t3 = t2 * t; o.push([x0 + t * gap, 0, (2 * t3 - 3 * t2 + 1) * z0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * z1 + (t3 - t2) * m1, 0, 0, 1, GAP]); }
    const LN = Math.ceil((land + out) / H), lh = (land + out) / LN; x = x0 + gap; z = z1; for (let i = 0; i <= LN; i++) { o.push([x, 0, z, 0, 0, 1, LAND]); if (i < LN) { const u = (i + 0.5) * lh, k = u < land ? 1 : 1 - q5((u - land) / out); x += lh; z -= sl * k * lh; } }
    return { o, end: [x, 0, z, 0] };
  },
  /** Garby: przy dużej prędkości auto odrywa się na każdym szczycie. */
  HOPS({ len = 180, amp = 2.4, count = 2 }) { const N = Math.ceil(len / H), o = []; for (let i = 0; i <= N; i++) { const t = i / N; o.push([t * len, 0, amp * Math.sin(Math.PI * count * t) ** 2 * sm(t / 0.12) * sm((1 - t) / 0.12), 0, 0, 1, BUMP]); } return { o, end: [len, 0, 0, 0] }; },
};

const pose = (p, e) => { const c = Math.cos(p[3]), s = Math.sin(p[3]); return [p[0] + c * e[0] - s * e[1], p[1] + s * e[0] + c * e[1], p[2] + e[2], p[3] + e[3]]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Składa opis toru (lista klocków) w tablice węzłów co ~2 m. */
export function buildRibbon(def) {
  // 1. klocki lokalnie, potem długości swobodnych prostych (fit) i wysokość (fitz) tak, żeby tor się zamknął
  const parts = def.parts.map(p => ({ ...p })), W0 = def.w || 7, start = [0, 0, def.z0 || 0, 0], run = from => { let q = start; const at = []; for (const p of parts) { if (p.t === 'PORTAL') { at.push(q); q = p.pose || q; continue; } const b = p.b = PARTS[p.t](p); at.push(q); q = pose(q, b.end); } return [at, q]; };
  const cuts = parts.filter(p => p.t === 'PORTAL'); let [at, end] = run();
  if (cuts.length) { // za ostatnim portalem jest odcinek, który ma się skończyć na starcie: portal ustawiamy tam, gdzie trzeba
    for (const c of cuts) if (c.to) c.pose = [c.to[0], c.to[1], c.to[2], c.to[3] * D2R]; const last = cuts[cuts.length - 1]; last.pose = [0, 0, 0, 0]; [at, end] = run(); const h = start[3] - end[3], c = Math.cos(h), s = Math.sin(h); last.pose = [start[0] - (c * end[0] - s * end[1]), start[1] - (s * end[0] + c * end[1]), start[2] - end[2], h]; [at, end] = run();
  } else {
    const F = parts.map((p, i) => [p, i]).filter(q => q[0].fit); if (F.length === 2) { const [h1, h2] = F.map(q => at[q[1]][3]), dt = Math.cos(h1) * Math.sin(h2) - Math.sin(h1) * Math.cos(h2), ex = start[0] - end[0], ey = start[1] - end[1]; F[0][0].len += (ex * Math.sin(h2) - ey * Math.cos(h2)) / dt; F[1][0].len += (Math.cos(h1) * ey - Math.sin(h1) * ex) / dt; }
    const z = parts.find(p => p.fitz); if (z) z.dz = (z.dz || 0) + start[2] - end[2]; [at, end] = run();
  }
  const close = [end[0] - start[0], end[1] - start[1], end[2] - start[2], (end[3] - start[3]) / TAU];
  // 2. sklejenie próbek w jedną łamaną
  const X = [], U = [], Z = [], PI = [], brk = []; let s = 0; const S = [], span = []; let fresh = true;
  parts.forEach((p, k) => {
    if (p.t === 'PORTAL') { fresh = true; span.push([s, s]); return; } const q = at[k], c = Math.cos(q[3]), n = Math.sin(q[3]), a0 = s;
    p.b.o.forEach((e, i) => { if (i === 0 && !fresh) return; const P = [q[0] + c * e[0] - n * e[1], q[1] + n * e[0] + c * e[1], q[2] + e[2]]; if (X.length && !fresh) { const l = X[X.length - 1]; s += Math.hypot(P[0] - l[0], P[1] - l[1], P[2] - l[2]); } if (fresh && X.length) brk.push(X.length); fresh = false; X.push(P); U.push([c * e[3] - n * e[4], n * e[3] + c * e[4], e[5]]); Z.push(e[6]); PI.push(k); S.push(s); }); span.push([a0, s]);
  });
  const m = X.length, L = s, n = Math.round(L / 2), ds = L / n, isBrk = new Set(brk);
  const Tf = X.map((_, i) => { const a = i === 0 || isBrk.has(i) ? i : i - 1, b = i === m - 1 || isBrk.has(i + 1) ? i : i + 1; return unit([X[b][0] - X[a][0], X[b][1] - X[a][1], X[b][2] - X[a][2]]); }); Tf[0] = Tf[m - 1] = unit([Tf[0][0] + Tf[m - 1][0], Tf[0][1] + Tf[m - 1][1], Tf[0][2] + Tf[m - 1][2]]);
  // 3. węzły i ramki
  const P = new Float64Array(3 * n), T = new Float64Array(3 * n), B = new Float64Array(3 * n), N = new Float64Array(3 * n), zone = new Uint8Array(n), part = new Uint16Array(n), w = new Float64Array(n), cut = []; let j = 0;
  for (let i = 0; i < n; i++) {
    const si = i * ds; while (j < m - 2 && (S[j + 1] < si || isBrk.has(j + 1) && S[j + 1] <= si)) j++; if (isBrk.has(j + 1) && j + 1 < m) { /* ostatnia próbka przed portalem */ } const jj = isBrk.has(j + 1) ? j : j + 1, f = jj === j ? 0 : c01((si - S[j]) / (S[jj] - S[j] || 1)), mixv = A => [0, 1, 2].map(q => A[j][q] + (A[jj][q] - A[j][q]) * f);
    const p = mixv(X), t = unit(mixv(Tf)), u = mixv(U), d = dot(u, t), nn = unit([u[0] - t[0] * d, u[1] - t[1] * d, u[2] - t[2] * d]), b = cross(nn, t); for (let q = 0; q < 3; q++) { P[3 * i + q] = p[q]; T[3 * i + q] = t[q]; N[3 * i + q] = nn[q]; B[3 * i + q] = b[q]; } zone[i] = Z[f > 0.5 ? jj : j]; part[i] = PI[j]; w[i] = parts[PI[j]].w || W0;
  }
  for (const b of brk) cut.push(Math.min(n - 1, Math.ceil(S[b] / ds - 1e-9) - 1)); // ostatni węzeł przed portalem
  // 4. krzywizny: skręt w płaszczyźnie drogi (kg) i wygięcie w górę (kn)
  const kg = new Float64Array(n), kn = new Float64Array(n), at3 = (A, i) => [A[3 * i], A[3 * i + 1], A[3 * i + 2]];
  for (let i = 0; i < n; i++) { const a = cut.includes((i + n - 1) % n) ? i : (i + n - 1) % n, b = cut.includes(i) ? i : (i + 1) % n, cnt = (a === i ? 0 : 1) + (b === i ? 0 : 1); if (!cnt) continue; const ta = at3(T, a), tb = at3(T, b), dT = [0, 1, 2].map(q => (tb[q] - ta[q]) / (cnt * ds)); kg[i] = dot(dT, at3(B, i)); kn[i] = dot(dT, at3(N, i)); }
  const hann = (src, h) => { const o = new Float64Array(n); for (let i = 0; i < n; i++) { let a = 0, q = 0; for (let e = -h; e <= h; e++) { const g = 0.5 + 0.5 * Math.cos(Math.PI * e / (h + 1)); a += g * src[(i + e + n) % n]; q += g; } o[i] = a / q; } return o; }, k = hann(kg, 3), kv = hann(kn, 3), wS = hann(w, 7);
  // 5. rozwinięcie na płaszczyznę: x, y, psi mają n+1 wpisów, ostatni to koniec okrążenia (ten sam punkt co start, inne współrzędne)
  const x = new Float64Array(n + 1), y = new Float64Array(n + 1), psi = new Float64Array(n + 1); for (let i = 0; i < n; i++) { const a = (k[i] + k[(i + 1) % n]) / 2 * ds, mid = psi[i] + a / 2; psi[i + 1] = psi[i] + a; x[i + 1] = x[i] + Math.cos(mid) * ds; y[i + 1] = y[i] + Math.sin(mid) * ds; }
  // 6. to, co jedzie razem z torem: skoki, pady, rzędy pudełek, nazwane miejsca
  const jumps = [], pads = [], rows = [], feats = [], list = v => v === undefined ? [] : Array.isArray(v) ? v : [v], where = (k0, v) => { const [a, b] = span[k0]; return a + (Math.abs(v) <= 1 ? v * (b - a) : v); };
  parts.forEach((p, q) => {
    if (p.t === 'JUMP') { const o = p.b.o, base = PI.indexOf(q), g0 = o.findIndex(e => e[6] === GAP), g1 = o.findIndex(e => e[6] === LAND), off = PI[base - 1] === undefined || isBrk.has(base) ? 0 : 1; jumps.push({ lip: S[base + g0 - 1 - off], land: S[base + g1 - off], end: span[q][1], g: p.g || 24, part: q }); }
    if (p.t === 'HOPS') jumps.push({ lip: -1, land: -1, from: span[q][0], end: span[q][1], g: p.g || 24, part: q });
    for (const v of list(p.pad)) { const e = typeof v === 'object' ? v : { at: v }; pads.push({ s: where(q, e.at), d: e.d || 0, w: e.w || 2.6, len: e.len || 9 }); } for (const v of list(p.box)) rows.push(where(q, v)); if (p.name) feats.push({ name: p.name, s0: span[q][0], s1: span[q][1], t: p.t, part: q });
  });
  return { arc: true, id: def.id, n, length: L, ds, x, y, psi, k, w: wS, P, T, B, N, kn: kv, zone, part, cut, jumps, pads, rows, feats, g: def.g || 24, close, parts: parts.map((p, i) => ({ t: p.t, s0: span[i][0], s1: span[i][1], len: p.len, dz: p.dz, a: p.a, R: p.R })) };
}
