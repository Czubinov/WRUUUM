// Mały zestaw do budowania brył low-poly: płaskie ścianki, kolor w wierzchołkach, wszystko w jednej siatce.
import { BufferGeometry, BufferAttribute, Color } from '../../vendor/three.js';

const cc = new Map();
/** Kolor #hex -> liniowe [r,g,b]; opcjonalne przyciemnienie/rozjaśnienie. */
export function rgb(hex, k = 1) {
  if (Array.isArray(hex)) return k === 1 ? hex : [hex[0] * k, hex[1] * k, hex[2] * k];
  let c = cc.get(hex); if (!c) { const q = new Color(hex); cc.set(hex, c = [q.r, q.g, q.b]); }
  return k === 1 ? c : [c[0] * k, c[1] * k, c[2] * k];
}
export const mix = (a, b, t) => { a = rgb(a); b = rgb(b); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
export { rng } from '../sim/rng.js';
export const hash = (x, y = 0) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
/** Gładki szum 2D. */
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const fbm = (x, y, o = 4) => { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * noise(x, y); n += a; x *= 2.03; y *= 2.03; a *= 0.5; } return s / n; };

export class Geo {
  constructor(uv = false) { this.p = []; this.c = []; this.n = []; this.uv = uv ? [] : null; this.set(); }
  /** Bieżące przekształcenie: przesunięcie, obrót wokół osi Y, skala. */
  set(x = 0, y = 0, z = 0, yaw = 0, sx = 1, sy = sx, sz = sx) { this.m = null; this.t = [x, y, z, Math.cos(yaw), Math.sin(yaw), sx, sy, sz]; return this; }
  /** Dowolna orientacja: początek p i osie X, Y, Z jako trójki liczb. */
  basis(p, X, Y, Z) { this.m = [p, X, Y, Z]; return this; }
  v(a) { if (this.m) { const [p, X, Y, Z] = this.m; return [0, 1, 2].map(k => p[k] + X[k] * a[0] + Y[k] * a[1] + Z[k] * a[2]); } const t = this.t, x = a[0] * t[5], y = a[1] * t[6], z = a[2] * t[7]; return [t[0] + x * t[3] + z * t[4], t[1] + y, t[2] - x * t[4] + z * t[3]]; }
  tri(a, b, c, col, ua, ub, uc) {
    a = this.v(a); b = this.v(b); c = this.v(c); col = rgb(col);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.p.push(...a, ...b, ...c); this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz); this.c.push(...col, ...col, ...col);
    if (this.uv) this.uv.push(...(ua || [0, 0]), ...(ub || [0, 0]), ...(uc || [0, 0]));
    return this;
  }
  quad(a, b, c, d, col, ua, ub, uc, ud) { this.tri(a, b, c, col, ua, ub, uc); return this.tri(a, c, d, col, ua, uc, ud); }
  /** Pudełko o środku (x,z), podstawie y i wymiarach. top/side: osobne kolory. */
  box(x, y, z, w, h, d, col, top = col, under = false) {
    const a = x - w / 2, b = x + w / 2, e = z - d / 2, f = z + d / 2, g = y + h, S = rgb(col), S2 = rgb(col, 0.9);
    this.quad([a, y, f], [b, y, f], [b, g, f], [a, g, f], S); this.quad([b, y, e], [a, y, e], [a, g, e], [b, g, e], S);
    this.quad([b, y, f], [b, y, e], [b, g, e], [b, g, f], S2); this.quad([a, y, e], [a, y, f], [a, g, f], [a, g, e], S2);
    this.quad([a, g, f], [b, g, f], [b, g, e], [a, g, e], top); if (under) this.quad([a, y, e], [b, y, e], [b, y, f], [a, y, f], rgb(col, 0.6)); return this;
  }
  /** Walec lub stożek o osi pionowej. */
  cyl(x, y, z, r0, r1, h, seg, col, cap = col, phase = 0) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * 6.28318 + phase, b = ((i + 1) / seg) * 6.28318 + phase, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      const p = [x + ca * r0, y, z - sa * r0], q = [x + cb * r0, y, z - sb * r0], u = [x + cb * r1, y + h, z - sb * r1], w = [x + ca * r1, y + h, z - sa * r1];
      if (r1 > 0.001) { this.quad(p, q, u, w, col); if (cap) this.tri(w, u, [x, y + h, z], cap); } else this.tri(p, q, [x, y + h, z], col);
    }
    return this;
  }
  /** Bryła kulista (dwudziestościan lub gęstszy) ze ściśnięciem. */
  ball(x, y, z, r, col, sy = 1, detail = 0, jitter = 0) {
    const t = 1.618034, V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v => { const l = Math.hypot(...v); return v.map(q => q / l); });
    let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(f => f.map(i => V[i]));
    for (let k = 0; k < detail; k++) { const G = []; const m = (a, b) => { const q = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], l = Math.hypot(...q); return q.map(e => e / l); }; for (const [a, b, c] of F) { const d = m(a, b), e = m(b, c), f = m(c, a); G.push([a, d, f], [d, b, e], [f, e, c], [d, e, f]); } F = G; }
    const j = v => { const q = 1 + jitter * (hash(v[0] * 9 + x, v[1] * 7 + v[2] * 5 + z) - 0.5); return [x + v[0] * r * q, y + v[1] * r * sy * q, z + v[2] * r * q]; };
    for (const [a, b, c] of F) this.tri(j(a), j(b), j(c), rgb(col, 0.92 + 0.16 * hash(a[0] + x, b[1] + z)));
    return this;
  }
  /** Skorupa rozpięta na przekrojach: sections = [[[x,y,z],...], ...], kolory per odcinek lub funkcja(i,j). */
  loft(sections, col, close = true, capA = null, capB = null) {
    const m = sections[0].length;
    for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < (close ? m : m - 1); j++) { const A = sections[i], B = sections[i + 1], k = (j + 1) % m; this.quad(A[j], B[j], B[k], A[k], typeof col === 'function' ? col(i, j) : col); }
    const fan = (S, c, flip) => { for (let j = 1; j < m - 1; j++) flip ? this.tri(S[0], S[j + 1], S[j], c) : this.tri(S[0], S[j], S[j + 1], c); };
    if (capA) fan(sections[0], capA, false); if (capB) fan(sections[sections.length - 1], capB, true); return this;
  }
  get count() { return this.p.length / 3; }
  build() {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 3));
    if (this.uv) g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2)); g.computeBoundingSphere(); return g;
  }
}
