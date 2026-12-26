// Model bolidu low-poly. Układ lokalny: przód +X, góra +Y, prawa strona +Z.
import * as THREE from '../../vendor/three.js';
import { Geo, rgb } from './geo.js';

export const WHEELS = [[1.76, 0.355, -0.80, 0.34, true], [1.76, 0.355, 0.80, 0.34, true], [-1.66, 0.365, -0.775, 0.43, false], [-1.66, 0.365, 0.775, 0.43, false]];
const CARBON = '#1b1c21', DARK = '#0e0f13';

/** Tekstura numerów: 10x10 pól, pole 0 jest czyste (reszta auta). */
let numberTex = null;
function numbers() {
  if (numberTex) return numberTex; const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d'), s = 102.4; g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 1024); g.fillStyle = '#121317'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic 900 78px "Archivo", "Arial Black", Arial, sans-serif';
  for (let i = 1; i < 100; i++) g.fillText(String(i), (i % 10 + 0.5) * s, (Math.floor(i / 10) + 0.54) * s); numberTex = new THREE.CanvasTexture(c); numberTex.colorSpace = THREE.SRGBColorSpace; numberTex.anisotropy = 4; return numberTex;
}
const cell = n => { const x = (n % 10) / 10, y = 1 - Math.floor(n / 10) / 10, e = 0.008; return [[x + e, y - 0.1 + e], [x + 0.1 - e, y - 0.1 + e], [x + 0.1 - e, y - e], [x + e, y - e]]; };

/** Przekrój: prostokąt ze ściętymi rogami, od góry po prawej, zgodnie z ruchem na dół. */
const sec = (x, yb, yt, wb, wt, zc = 0, c = 0.28) => { const h = yt - yb; return [[x, yt, zc + wt * 0.62], [x, yt - h * c, zc + wt], [x, yb + h * c * 0.7, zc + wb], [x, yb, zc + wb * 0.78], [x, yb, zc - wb * 0.78], [x, yb + h * c * 0.7, zc - wb], [x, yt - h * c, zc - wt], [x, yt, zc - wt * 0.62]]; };
const mirror = S => S.map(p => [p[0], p[1], -p[2]]).reverse();

function bar(g, p, q, t, col, t2 = t) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(...d); const f = d.map(v => v / l); let u = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let r = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]]; const rl = Math.hypot(...r); r = r.map(v => v / rl); u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const P = (o, a, b) => [o[0] + r[0] * a * t + u[0] * b * t2, o[1] + r[1] * a * t + u[1] * b * t2, o[2] + r[2] * a * t + u[2] * b * t2], C = [[1, 1], [1, -1], [-1, -1], [-1, 1]]; g.loft([C.map(([a, b]) => P(q, a, b)), C.map(([a, b]) => P(p, a, b))], col, true, col, col);
}

export function carGeometry(team, no, second = false) {
  const g = new Geo(true), { a, b, c } = team, quadN = (p, n) => { const u = cell(n); g.quad(p[0], p[1], p[2], p[3], '#ffffff', u[0], u[1], u[2], u[3]); };
  const U = [0.05, 0.95]; g.tri = ((orig) => function (A, B, C, col, ua, ub, uc) { return orig.call(this, A, B, C, col, ua || U, ub || U, uc || U); })(Geo.prototype.tri);
  // nos i kokpit
  const body = [sec(2.66, 0.20, 0.29, 0.09, 0.08), sec(2.2, 0.20, 0.37, 0.15, 0.13), sec(1.5, 0.17, 0.50, 0.23, 0.20), sec(0.92, 0.13, 0.62, 0.31, 0.28), sec(0.42, 0.11, 0.67, 0.37, 0.35), sec(-0.36, 0.11, 0.66, 0.39, 0.36), sec(-0.9, 0.11, 0.52, 0.34, 0.22)];
  g.loft(body, (i, j) => j === 7 ? (i < 2 ? b : a) : j === 3 ? CARBON : i === 0 ? b : j === 2 || j === 4 ? c : a, true, b, null);
  // otwór kokpitu i kierowca
  g.box(0.02, 0.655, 0, 0.74, 0.03, 0.44, DARK, DARK); g.box(-0.14, 0.60, 0, 0.32, 0.16, 0.52, c); g.ball(-0.06, 0.845, 0, 0.158, second ? b : c, 1.0, 1); g.box(0.045, 0.80, 0, 0.13, 0.085, 0.25, DARK);
  // halo
  const H = '#26272d'; bar(g, [0.66, 0.64, 0], [0.43, 0.945, 0], 0.024, H, 0.05); const ring = [[0.44, 0.955, 0], [0.34, 0.975, 0.17], [0.08, 0.975, 0.285], [-0.24, 0.94, 0.315], [-0.42, 0.80, 0.325]]; for (let i = 0; i < 4; i++) for (const s of [1, -1]) bar(g, [ring[i][0], ring[i][1], ring[i][2] * s], [ring[i + 1][0], ring[i + 1][1], ring[i + 1][2] * s], 0.032, H, 0.03);
  // pokrywa silnika z wlotem i płetwą
  g.loft([sec(-0.36, 0.60, 1.035, 0.19, 0.135), sec(-0.62, 0.52, 1.07, 0.22, 0.13), sec(-1.2, 0.42, 0.90, 0.25, 0.09), sec(-1.85, 0.32, 0.63, 0.17, 0.05), sec(-2.28, 0.28, 0.44, 0.09, 0.04)], (i, j) => j === 7 ? b : j < 2 || j > 5 ? a : c, true, DARK, CARBON);
  g.box(-0.55, 1.07, 0, 0.17, 0.075, 0.10, second ? '#ffd21f' : DARK);
  const fin = [[-0.85, 0.99], [-1.95, 0.60], [-2.12, 0.60], [-2.02, 0.93], [-1.5, 1.0]]; for (const s of [1, -1]) for (let i = 1; i < fin.length - 1; i++) { const P = q => [q[0], q[1], 0.013 * s]; s > 0 ? g.tri(P(fin[0]), P(fin[i]), P(fin[i + 1]), b) : g.tri(P(fin[0]), P(fin[i + 1]), P(fin[i]), b); }
  // sekcje boczne
  const pod = [[0.46, 0.22, 0.60, 0.40, 0.74], [0.18, 0.15, 0.635, 0.36, 0.82], [-0.7, 0.12, 0.585, 0.32, 0.83], [-1.35, 0.12, 0.43, 0.24, 0.66], [-1.98, 0.12, 0.29, 0.14, 0.38]].map(([x, yb, yt, z0, z1]) => { const zc = (z0 + z1) / 2, w = (z1 - z0) / 2; return [[x, yt, zc + w * 0.72], [x, yt - 0.10, zc + w], [x, yb + (yt - yb) * 0.42, zc + w * 0.96], [x, yb, zc + w * 0.62], [x, yb, zc - w], [x, yt, zc - w]]; });
  const podCol = (i, j) => j === 0 ? b : j === 1 ? c : j === 5 ? a : j === 2 ? a : CARBON; g.loft(pod, podCol, true, DARK, null); g.loft(pod.map(mirror), (i, j) => podCol(i, j < 5 ? 4 - j : 5), true, DARK, null);
  // podłoga
  const F = [[1.02, 0.30], [0.62, 0.70], [-1.35, 0.80], [-1.98, 0.52], [-2.0, 0.0]]; for (const s of [1, -1]) for (let i = 0; i < F.length - 1; i++) { const A = [F[i][0], 0.095, F[i][1] * s], B = [F[i + 1][0], 0.095, F[i + 1][1] * s], A0 = [F[i][0], 0.095, 0], B0 = [F[i + 1][0], 0.095, 0], Al = [A[0], 0.045, A[2]], Bl = [B[0], 0.045, B[2]]; if (s > 0) { g.quad(A0, B0, B, A, CARBON); g.quad(A, B, Bl, Al, i === 1 ? b : CARBON); } else { g.quad(A0, A, B, B0, CARBON); g.quad(B, A, Al, Bl, i === 1 ? b : CARBON); } }
  // przednie skrzydło
  const wing = (x0, x1, y0, y1, chord, th, col, z0, z1) => { for (const s of [1, -1]) { const S = (x, y, z) => [[x + chord / 2, y, z], [x - chord / 2, y + th * 1.6, z], [x - chord / 2, y + th * 0.6, z], [x + chord / 2, y - th * 0.4, z]]; const A = S(x0, y0, z0 * s), B = S(x1, y1, z1 * s); s > 0 ? g.loft([A, B], col, true) : g.loft([B, A], col, true); } };
  wing(2.60, 2.36, 0.085, 0.11, 0.30, 0.03, CARBON, 0, 0.98); wing(2.40, 2.18, 0.13, 0.17, 0.20, 0.05, b, 0.12, 0.97); wing(2.26, 2.06, 0.19, 0.24, 0.15, 0.05, a, 0.16, 0.97);
  for (const s of [1, -1]) { g.box(2.24, 0.06, s * 0.985, 0.56, 0.27, 0.022, c); bar(g, [2.42, 0.22, s * 0.11], [2.48, 0.10, s * 0.12], 0.016, CARBON, 0.05); }
  // tylne skrzydło
  wing(-2.30, -2.30, 0.835, 0.865, 0.30, 0.03, CARBON, 0, 0.50); wing(-2.47, -2.47, 0.93, 0.95, 0.17, 0.075, b, 0, 0.50); wing(-2.30, -2.30, 0.42, 0.42, 0.18, 0.04, CARBON, 0, 0.42);
  for (const s of [1, -1]) { g.box(-2.34, 0.36, s * 0.515, 0.50, 0.70, 0.022, a); g.box(-2.34, 0.93, s * 0.529, 0.50, 0.13, 0.006, c); bar(g, [-2.05, 0.36, s * 0.05], [-2.25, 0.84, s * 0.05], 0.014, CARBON, 0.06); }
  g.cyl(-2.33, 0.30, 0, 0.075, 0.075, 0.13, 8, '#4a4c55', DARK);
  // lusterka i zawieszenie
  for (const s of [1, -1]) { g.box(0.52, 0.66, s * 0.56, 0.10, 0.09, 0.19, c); bar(g, [0.52, 0.66, s * 0.50], [0.46, 0.60, s * 0.36], 0.012, CARBON); for (const [x0, y0, x1, y1] of [[2.0, 0.40, 1.80, 0.44], [1.42, 0.42, 1.72, 0.44], [2.0, 0.22, 1.80, 0.26], [1.42, 0.20, 1.72, 0.26]]) bar(g, [x0, y0, s * 0.16], [x1, y1, s * 0.66], 0.016, CARBON, 0.03); for (const [x0, y0, x1, y1] of [[-1.35, 0.40, -1.62, 0.44], [-1.95, 0.36, -1.70, 0.44], [-1.35, 0.20, -1.62, 0.26], [-1.98, 0.20, -1.70, 0.26]]) bar(g, [x0, y0, s * 0.18], [x1, y1, s * 0.60], 0.018, CARBON, 0.032); }
  // numery na nosie i płetwie
  quadN([[1.58, 0.497, 0.13], [1.58, 0.497, -0.13], [1.20, 0.575, -0.15], [1.20, 0.575, 0.15]], no);
  quadN([[-1.92, 0.68, 0.016], [-1.56, 0.68, 0.016], [-1.56, 0.93, 0.016], [-1.92, 0.93, 0.016]], no); quadN([[-1.56, 0.68, -0.016], [-1.92, 0.68, -0.016], [-1.92, 0.93, -0.016], [-1.56, 0.93, -0.016]], no);
  return g.build();
}

/** Koło: oś Z, promień 0.36, szerokość 1 (skalowana). Zewnętrzna strona to +Z. */
export function wheelGeometry(band = '#ffd21f') {
  const g = new Geo(), N = 18, R = 0.36, t = '#23242a'; const P = (i, r, z) => { const a = i / N * 6.28318; return [Math.cos(a) * r, Math.sin(a) * r, z]; };
  for (let i = 0; i < N; i++) {
    const j = i + 1; g.quad(P(j, R, -0.42), P(i, R, -0.42), P(i, R, 0.42), P(j, R, 0.42), rgb(t, i & 1 ? 1 : 0.86)); g.quad(P(j, R, 0.42), P(i, R, 0.42), P(i, R - 0.03, 0.5), P(j, R - 0.03, 0.5), t); g.quad(P(i, R, -0.42), P(j, R, -0.42), P(j, R - 0.03, -0.5), P(i, R - 0.03, -0.5), t);
    for (const s of [1, -1]) { const Z = 0.5 * s, q = (r0, r1, c, z0 = Z, z1 = Z) => s > 0 ? g.quad(P(i, r0, z0), P(j, r0, z0), P(j, r1, z1), P(i, r1, z1), c) : g.quad(P(j, r0, z0), P(i, r0, z0), P(i, r1, z1), P(j, r1, z1), c); q(R - 0.03, 0.305, t); q(0.305, 0.272, i % 9 < 7 ? band : t); q(0.272, 0.235, t); q(0.235, 0.05, Math.floor(i / 2) % 3 === 0 ? '#c9ccd3' : '#3a3c45', Z, Z * 0.8); if (s > 0) g.tri(P(i, 0.05, Z * 0.8), P(j, 0.05, Z * 0.8), [0, 0, Z * 0.95], '#e3372c'); }
  }
  return g.build();
}

export function carMaterials(env) {
  return {
    body: new THREE.MeshStandardMaterial({ vertexColors: true, map: numbers(), roughness: 0.34, metalness: 0.12, envMap: env, envMapIntensity: 0.9, side: THREE.DoubleSide }),
    wheel: new THREE.MeshLambertMaterial({ vertexColors: true }), light: new THREE.MeshBasicMaterial({ color: 0xffffff }), ghost: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false, emissive: 0x4fb4ff, emissiveIntensity: 0.35 }),
  };
}
/** Prosta mapa otoczenia z kolorów nieba danego motywu: odbicia na lakierze. */
export function envMap(renderer, th) {
  const s = new THREE.Scene(), g = new Geo(), T = rgb(th.sky.top), M = rgb(th.sky.mid), L = rgb(th.sky.low), D = rgb(th.night ? '#30303c' : '#565a50'); const N = 20, ring = (y0, y1, c) => { for (let i = 0; i < N; i++) { const a = i / N * 6.283, b = (i + 1) / N * 6.283, r0 = Math.sqrt(1 - y0 * y0), r1 = Math.sqrt(Math.max(0, 1 - y1 * y1)); g.quad([Math.cos(b) * r0 * 10, y0 * 10, Math.sin(b) * r0 * 10], [Math.cos(a) * r0 * 10, y0 * 10, Math.sin(a) * r0 * 10], [Math.cos(a) * r1 * 10, y1 * 10, Math.sin(a) * r1 * 10], [Math.cos(b) * r1 * 10, y1 * 10, Math.sin(b) * r1 * 10], c); } };
  ring(-0.999, -0.05, D); ring(-0.05, 0.12, L); ring(0.12, 0.45, M); ring(0.45, 0.85, T); ring(0.85, 0.999, th.night ? [3, 3, 3.2] : rgb(T, 1.3)); const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), geo = g.build(); s.add(new THREE.Mesh(geo, m));
  const d = new THREE.Vector3(...th.sky.dir).normalize().multiplyScalar(8), sun = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.6, 7.6) })); sun.position.copy(d); s.add(sun);
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, 0.02); p.dispose(); geo.dispose(); m.dispose(); return t.texture;
}
