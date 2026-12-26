// Buduje świat jednego toru: droga, pobocza, bariery, teren, niebo, światło i dekoracje.
// Przeliczenie układów: x -> X, y -> -Z, wysokość -> Y. Kąt psi -> rotation.y.
import * as THREE from '../../vendor/three.js';
import { Geo, rgb, mix, rng, hash, noise, fbm } from './geo.js';
import { THEMES, BRANDS } from './themes.js';
import { DECOR } from './decor.js';
import * as TX from './textures.js';
import { GRASS, GRAVEL, TARMAC, SAND } from '../sim/track.js';
import { GRID_GAP } from '../sim/race.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const CELL = 20, MARGIN = 760, CHUNK = 60;

export class World {
  constructor(track, baked, quality = 2) {
    this.tr = track; this.b = baked; this.q = quality; this.th = THEMES[track.meta.theme]; this.dec = DECOR[track.id] || {}; this.group = new THREE.Group(); this.anim = []; this.disposables = []; this.lamps = [];
    this.aniso = quality > 1 ? 8 : quality ? 4 : 2; this.lit = new Geo(); this.crowdG = new Geo(true); this.boardG = new Geo(true); this.glass = new Geo(); this.glows = [];
  }
  /** Budowa w krokach, z oddechem dla przeglądarki między nimi. */
  static async create(track, baked, quality, tick = async () => {}) {
    const w = new World(track, baked, quality), steps = [() => w.#field(), () => w.#ground(), () => w.#walls(), () => w.#terrain(), () => { w.#marks(); w.#sky(); }, () => w.#decor(), () => w.#plants(), () => w.#flush()];
    for (let i = 0; i < steps.length; i++) { steps[i](); await tick((i + 1) / steps.length); } return w;
  }
  #own(o) { this.disposables.push(o); return o; }
  #add(geo, mat, opt = {}) { const m = new THREE.Mesh(this.#own(geo), mat); m.matrixAutoUpdate = false; m.receiveShadow = !!opt.receive; m.castShadow = !!opt.cast; if (opt.order) m.renderOrder = opt.order; this.group.add(m); return m; }

  // --- siatka pomocnicza: odległość od toru i wysokość terenu ---
  #field() {
    const tr = this.tr, n = tr.n; let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < n; i++) { a = Math.min(a, tr.x[i]); b = Math.max(b, tr.x[i]); c = Math.min(c, tr.y[i]); d = Math.max(d, tr.y[i]); }
    const x0 = a - MARGIN, y0 = c - MARGIN, nx = Math.ceil((b - a + 2 * MARGIN) / CELL) + 1, ny = Math.ceil((d - c + 2 * MARGIN) / CELL) + 1, D = new Float32Array(nx * ny), H = new Float32Array(nx * ny), pts = [];
    const up = tr.cross ? tr.cross[1] : -1e9; for (let i = 0; i < n; i += 5) { const near = tr.cross && Math.abs(i - up) < 26; pts.push(tr.x[i], tr.y[i], tr.z[i], near ? 0 : 1); }
    const type = tr.meta.theme;
    for (let q = 0; q < ny; q++) for (let p = 0; p < nx; p++) {
      const x = x0 + p * CELL, y = y0 + q * CELL; let m = 1e18, sw = 0, sz = 0; for (let k = 0; k < pts.length; k += 4) { const dx = pts[k] - x, dy = pts[k + 1] - y, e = dx * dx + dy * dy; if (e < m) m = e; if (pts[k + 3]) { const w = 1 / ((e + 260) * (e + 260)); sw += w; sz += w * pts[k + 2]; } }
      const dist = Math.sqrt(m); let h = sz / sw; const far = sstep(70, 620, dist), mid = sstep(26, 95, dist);
      if (type === 'alps') h += far * (fbm(x / 430 + 3, y / 430 + 7) * 210 - 52 + (y - (c + d) / 2) * 0.05) + mid * (noise(x / 85, y / 85) - 0.42) * 9;
      else if (type === 'desert') h += far * (Math.pow(fbm(x / 330 + 1, y / 260 + 4, 3), 1.6) * 62 - 13) + mid * (Math.abs(noise(x / 120 + 9, y / 60) - 0.5) * 11 - 2.5);
      else { h += far * (fbm(x / 380 + 5, y / 380 + 2) * 86 - 26) + mid * (noise(x / 90, y / 90) - 0.45) * 6; const sea = sstep(b + 160, b + 420, x + (c - y) * 0.25); h = h * (1 - sea) - 9 * sea; }
      D[q * nx + p] = dist; H[q * nx + p] = h - 0.9;
    }
    this.f = { x0, y0, nx, ny, D, H, box: [a, b, c, d] };
  }
  #bi(A, x, y) { const f = this.f, u = clamp((x - f.x0) / CELL, 0, f.nx - 1.001), v = clamp((y - f.y0) / CELL, 0, f.ny - 1.001), i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, o = j * f.nx + i; return (A[o] * (1 - p) + A[o + 1] * p) * (1 - q) + (A[o + f.nx] * (1 - p) + A[o + f.nx + 1] * p) * q; }
  heightAt(x, y) { return this.#bi(this.f.H, x, y); }
  distAt(x, y) { return this.#bi(this.f.D, x, y); }
  /** Dokładna odległość do najbliższego punktu toru. */
  clear(x, y) { const tr = this.tr; let m = 1e18, k = 0; for (let i = 0; i < tr.n; i += 3) { const e = (tr.x[i] - x) ** 2 + (tr.y[i] - y) ** 2; if (e < m) { m = e; k = i; } } return Math.sqrt(m) - Math.max(tr.bl[k], tr.br[k]); }
  dim(s) { return this.th.night ? 0.9 + 0.13 * Math.cos(s / 96 * 6.28318) : 1; }

  // --- droga i pobocza ---
  #ground() {
    const tr = this.tr, th = this.th, b = this.b, n = tr.n, S = tr.ds, line = rgb(th.line), P = baked => baked;
    const road = new THREE.MeshLambertMaterial({ vertexColors: true, map: this.#own(TX.grain(256, 204, 255, 26, 11, this.aniso, 0.35)) }), verge = new THREE.MeshLambertMaterial({ vertexColors: true, map: this.#own(TX.grain(256, 206, 255, 220, 5, this.aniso)) }); this.#own(road); this.#own(verge);
    const surf = (t, i, side) => { const v = noise(i * 0.31, side * 9.7) * 0.10 + 0.95; if (t === GRASS) return rgb(th.grass[Math.floor(i / 7) & 1], v); if (t === GRAVEL) return rgb(th.gravel, v + (hash(i, side) - 0.5) * 0.1); if (t === TARMAC) return rgb(th.tarmac, v); return rgb(th.sand, v + (hash(i, side) - 0.5) * 0.07); };
    const brake = new Float32Array(n); for (let i = 0; i < n; i++) brake[i] = clamp((b.p[(i + n - 6) % n] - b.p[(i + 6) % n]) / 7, 0, 1); const upper = tr.cross ? tr.cross[1] : -1e9;
    for (let c0 = 0; c0 < n; c0 += CHUNK) {
      const cnt = Math.min(CHUNK, n - c0), rp = [], rc = [], ru = [], ri = [], vp = [], vc = [], vu = [], vi = [];
      const put = (A, C, U, i, d, h, col, u, v) => { const nx = -tr.ty[i], ny = tr.tx[i]; A.push(tr.x[i] + nx * d, tr.z[i] + h, -(tr.y[i] + ny * d)); C.push(col[0], col[1], col[2]); U.push(u, v); };
      for (let q = 0; q <= cnt; q++) {
        const i = (c0 + q) % n, s = (c0 + q) * S, w = tr.w[i], dm = this.dim(s), dl = clamp(b.a[i], -w + 3, w - 3), age = 0.94 + noise(s / 130, 2) * 0.13, base = mix(th.asphalt, th.patch, noise(s / 60, 9)), g = 0.5 + brake[i] * 0.5;
        const A = k => { const o = mix(base, th.groove, g * k); return rgb(o, age * dm); }, L = rgb(line, dm), W = w - 0.24, vS = s / 7;
        const o = [[w, L], [W, L], [W, A(0.08)], [Math.min(W - 0.1, dl + 2.7), A(0.12)], [Math.min(W - 0.2, dl + 1.0), A(1)], [Math.max(-W + 0.2, dl - 1.0), A(1)], [Math.max(-W + 0.1, dl - 2.7), A(0.12)], [-W, A(0.08)], [-W, L], [-w, L]];
        for (const [d, col] of o) put(rp, rc, ru, i, d, 0, col, d / 7, vS);
        for (const side of [1, -1]) {
          const k = side > 0 ? tr.kl[i] : tr.kr[i], nw = side > 0 ? tr.nwl[i] : tr.nwr[i], B = side > 0 ? tr.bl[i] : tr.br[i], nt = side > 0 ? tr.nl[i] : tr.nr[i], ft = side > 0 ? tr.fl[i] : tr.fr[i];
          const e0 = w, e1 = Math.min(B, w + (k || 0)), e2 = e1, e3 = Math.min(B, e1 + nw), dk = dm * (th.night ? 0.96 : 1), pc = rgb(surf(nt, i, side), dk), nc = rgb(surf(nt, i, side), dk), fc = rgb(surf(ft, i, side + 3), dk * 0.98);
          const ox = tr.x[i] - tr.ty[i] * side * (B + 13), oy = tr.y[i] + tr.tx[i] * side * (B + 13), low = Math.min(tr.z[i] - 0.8, this.heightAt(ox, oy) - 0.7) - tr.z[i], br = Math.abs((c0 + q) % n - upper) <= 11, sk = rgb(th.terrain[0], th.night ? 0.62 : 0.97);
          const V = [[e0, nc, 0], [e1, nc, 0], [e1, pc, 0], [e2, pc, 0], [e2, nc, 0], [e3, nc, 0], [e3, fc, 0], [B + (br ? 0.5 : 0.6), fc, 0], [B + (br ? 0.5 : 0.6), br ? fc : sk, 0], [br ? B + 0.51 : B + 13, br ? fc : sk, br ? -0.01 : low]];
          for (const [d, col, h] of V) put(vp, vc, vu, i, d * side, h, col, (tr.x[i] - tr.ty[i] * d * side) / 13, (tr.y[i] + tr.tx[i] * d * side) / 13);
        }
        if (q < cnt) {
          const r = q * 10; for (const a of [0, 2, 3, 4, 5, 6, 8]) ri.push(r + a + 1, r + a + 11, r + a + 10, r + a + 1, r + a + 10, r + a);
          const v = q * 20; for (let a = 0; a < 10; a += 2) { vi.push(v + a + 1 - 0, v + a, v + a + 20, v + a + 1, v + a + 20, v + a + 21); vi.push(v + a + 10, v + a + 11, v + a + 31, v + a + 10, v + a + 31, v + a + 30); }
        }
      }
      // krawężniki: osobne czworokąty, żeby paski były ostre
      for (let q = 0; q < cnt; q++) for (const side of [1, -1]) {
        const i = (c0 + q) % n, j = (i + 1) % n, K = side > 0 ? tr.kl : tr.kr; if (!K[i] && !K[j]) continue; const ka = K[i], kb = K[j], col = rgb(th.kerb[(c0 + q) & 1], this.dim((c0 + q) * S)), prof = [[0, 0.012], [0.5, 0.07], [1, 0.05]];
        for (let a = 0; a < 2; a++) { const o = vp.length / 3; for (const [nd, f] of [[i, ka], [j, kb]]) for (const [t, h] of [prof[a], prof[a + 1]]) put(vp, vc, vu, nd, side * (tr.w[nd] + f * t), h * Math.min(1, f), rgb(col, a ? 0.92 : 1), 0.1, 0.1); if (side > 0) vi.push(o + 1, o, o + 2, o + 1, o + 2, o + 3); else vi.push(o, o + 1, o + 3, o, o + 3, o + 2); }
      }
      for (let q = 0; q < cnt; q++) for (const side of [1, -1]) { // malowane pasy na asfaltowych poboczach w zakrętach
        const i = (c0 + q) % n, j = (i + 1) % n, L_ = side > 0, T = L_ ? tr.nl : tr.nr, NW = L_ ? tr.nwl : tr.nwr, K = L_ ? tr.kl : tr.kr, B = L_ ? tr.bl : tr.br; if (T[i] !== TARMAC || T[j] !== TARMAC || NW[i] < 7 || NW[j] < 7) continue;
        const ph = Math.floor((c0 + q) / 3); for (let r = 0; r < 3; r++) { const a0 = 0.5 + r * 2.7, a1 = a0 + 1.5, col = rgb(th.paint[(ph + r) & 1], this.dim((c0 + q) * S) * 0.96), o = vp.length / 3; if (tr.w[i] + a1 + 1 > B[i]) continue; for (const nd of [i, j]) for (const a of [a0, a1]) put(vp, vc, vu, nd, side * (tr.w[nd] + K[nd] + a), 0.012, col, 0.1, 0.1); if (side > 0) vi.push(o + 1, o, o + 2, o + 1, o + 2, o + 3); else vi.push(o, o + 1, o + 3, o, o + 3, o + 2); }
      }
      const mk = (p, c, u, idx, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(idx); g.computeVertexNormals(); return this.#add(g, mat, { receive: true }); };
      mk(rp, rc, ru, ri, road); mk(vp, vc, vu, vi, verge);
    }
  }

  // --- bariery z reklamami ---
  #walls() {
    const tr = this.tr, th = this.th, n = tr.n, b = this.b, S = tr.ds, mat = this.#own(new THREE.MeshLambertMaterial({ map: this.atlas = this.#own(TX.wallAtlas(th, this.aniso)), side: THREE.DoubleSide, vertexColors: true })), H = 1.05;
    const drop = new Float32Array(n); for (let i = 0; i < n; i++) { let m = 0; for (let j = -10; j <= 45; j++) { const a = (i - j + n) % n; m = Math.max(m, b.p[(a + n - 12) % n] - b.p[(a + 12) % n]); } drop[i] = m; }
    for (let c0 = 0; c0 < n; c0 += CHUNK) {
      const cnt = Math.min(CHUNK, n - c0), P = [], C = [], U = [], I = [];
      for (const side of [1, -1]) {
        const o = P.length / 3; const seg = Math.floor(c0 / CHUNK);
        for (let q = 0; q <= cnt; q++) {
          const i = (c0 + q) % n, s = (c0 + q) * S, B = side > 0 ? tr.bl[i] : tr.br[i], bw = side > 0 ? tr.k[i] < -0.004 : tr.k[i] > 0.004, wide = B - tr.w[i] > 14, row = drop[i] > 16 && wide ? 2 : hash(Math.floor((c0 + q) / 30), side) < 0.5 ? 0 : 1, dm = this.dim(s) * (th.night ? 1.02 : 1), nx = -tr.ty[i] * side, ny = tr.tx[i] * side;
          const u = (side > 0 ? 1 : -1) * s / 64, vt = 1 - row / 3 - 0.004, vb = 1 - (row + 1) / 3 + 0.004, w = [dm, dm, dm], tw = rgb(th.wallTop, dm);
          const add = (d, h, col, uu, vv) => { P.push(tr.x[i] + nx * d, tr.z[i] + h, -(tr.y[i] + ny * d)); C.push(...col); U.push(uu, vv); };
          add(B, -0.3, w, u, vb); add(B, H, w, u, vt); add(B, H, tw, 0.001, 0.62); add(B + 0.45, H, tw, 0.001, 0.62); add(B + 0.45, H, rgb(tw, 0.7), 0.001, 0.62); add(B + 0.45, -1.4, rgb(tw, 0.7), 0.001, 0.62);
          if (q < cnt) { const a = o + q * 6; for (const k of [0, 2, 4]) I.push(a + k, a + k + 1, a + k + 7, a + k, a + k + 7, a + k + 6); }
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); this.#add(g, mat, { cast: this.q > 1, receive: true });
    }
    this.wallMat = mat;
  }

  // --- teren i dalekie góry ---
  #terrain() {
    const f = this.f, th = this.th, type = this.tr.meta.theme, P = new Float32Array(f.nx * f.ny * 3), C = new Float32Array(f.nx * f.ny * 3), I = [];
    for (let q = 0; q < f.ny; q++) for (let p = 0; p < f.nx; p++) {
      const o = q * f.nx + p, x = f.x0 + p * CELL, y = f.y0 + q * CELL, h = f.H[o], d = f.D[o]; P[o * 3] = x; P[o * 3 + 1] = h; P[o * 3 + 2] = -y;
      let c = mix(th.terrain[0], th.terrain[1], sstep(0.35, 0.7, fbm(x / 160, y / 160, 3))); c = mix(c, th.terrain[2], sstep(0.55, 0.8, noise(x / 60 + 5, y / 60)) * 0.7);
      if (type === 'alps') c = mix(c, th.high, sstep(95, 170, h)); if (type === 'sakura' && h < -5.5) c = rgb('#e8d6a8'); let k = 0.94 + hash(p, q) * 0.1; if (th.night) k *= 0.2 + 0.66 * Math.exp(-Math.max(0, d - 25) / 120); c = rgb(c, k); C[o * 3] = c[0]; C[o * 3 + 1] = c[1]; C[o * 3 + 2] = c[2];
      if (p < f.nx - 1 && q < f.ny - 1) { (p + q) & 1 ? I.push(o, o + 1, o + f.nx + 1, o, o + f.nx + 1, o + f.nx) : I.push(o, o + 1, o + f.nx, o + 1, o + f.nx + 1, o + f.nx); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(I); const flat = g.toNonIndexed(); g.dispose(); flat.computeVertexNormals();
    this.#add(flat, this.#own(new THREE.MeshLambertMaterial({ vertexColors: true })), { receive: false });
    // wielka płyta aż po horyzont
    const cx = (f.box[0] + f.box[1]) / 2, cy = (f.box[2] + f.box[3]) / 2; this.center = [cx, cy]; let lowest = 1e9; for (const h of f.H) lowest = Math.min(lowest, h); const base = type === 'sakura' ? -8.2 : lowest - 1.5, G = new Geo(), col = type === 'sakura' ? '#4f93b8' : type === 'alps' ? '#6aa851' : rgb(th.terrain[1], 0.2);
    G.set(cx, base, -cy); for (let i = 0; i < 24; i++) { const a = i / 24 * 6.28318, b = (i + 1) / 24 * 6.28318; G.tri([0, 0, 0], [Math.cos(a) * 9000, 0, -Math.sin(a) * 9000], [Math.cos(b) * 9000, 0, -Math.sin(b) * 9000], col); } this.#add(G.build(), this.#own(new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.#ridges(cx, cy, type);
  }
  #ridges(cx, cy, type) {
    const th = this.th, G = new Geo(), low = rgb(th.sky.low), sky = rgb(th.sky.mid);
    const ring = (r, h, seg, seed, colA, colB, snow, haze, cut = () => 1) => {
      const pk = []; for (let i = 0; i < seg; i++) { const a = i / seg * 6.28318; pk.push([a, h * cut(a) * (0.35 + 0.65 * Math.pow(fbm(Math.cos(a) * 3.1 + seed, Math.sin(a) * 3.1 + seed, 4), 0.8) + 0.42 * (hash(i, seed) - 0.35))]); }
      for (let i = 0; i < seg; i++) {
        const [a, ha] = pk[i], [b, hb] = pk[(i + 1) % seg], m = (a + (b < a ? b + 6.28318 : b)) / 2, P = (an, rr, y) => [Math.cos(an) * rr, y, -Math.sin(an) * rr], lit = 0.80 + 0.36 * Math.max(0, Math.cos(m - 0.7)), A = mix(rgb(colA, lit), low, haze), B = mix(rgb(colB, lit * 0.94), low, haze), S = mix(rgb(snow || colB, 0.9 + 0.15 * lit), low, haze * 0.7);
        const f0 = P(a, r * 0.86, -40), f1 = P(b, r * 0.86, -40), ma = P(a, r * 0.93, ha * 0.55), mb = P(b, r * 0.93, hb * 0.55), pa = P(a, r, ha), pb = P(b, r, hb); G.tri(f0, f1, mb, A); G.tri(f0, mb, ma, B); const sn = snow && (ha + hb) / 2 > h * 0.52; G.tri(ma, mb, pb, sn ? S : B); G.tri(ma, pb, pa, sn ? rgb(S, 0.93) : A);
      }
    };
    G.set(cx, 0, -cy);
    if (type === 'alps') { ring(5200, 1150, 110, 4, '#6f8fae', '#8aa6c0', '#f6fafc', 0.42); ring(4000, 640, 90, 9, '#4d7d62', '#5f8d6d', null, 0.34); ring(2900, 330, 80, 2, '#3f7a4a', '#4f8b52', null, 0.16); }
    else if (type === 'desert') { ring(5200, 300, 70, 3, '#4a2f55', '#5a3a60', null, 0.35); ring(3300, 120, 90, 8, '#3a2540', '#46304a', null, 0.1); }
    else { const land = a => sstep(-0.35, 0.35, Math.cos(a - 2.6)); ring(5200, 700, 100, 6, '#8a7fae', '#a08fb6', null, 0.45, land); ring(3700, 380, 90, 3, '#6d7f86', '#7f8d8a', null, 0.3, land); ring(2600, 190, 80, 7, '#5d8a4e', '#6f9a58', null, 0.12, land); }
    const m = this.#add(G.build(), this.#own(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })), { order: -5 }); m.frustumCulled = false;
  }

  // --- oznaczenia na asfalcie i tablice ---
  #marks() {
    const tr = this.tr, g = new Geo(), P = (s, d, h = 0.02) => { const p = tr.point(s, d); return [p.x, p.z + h, -p.y]; }, Q = (s0, s1, d0, d1, c, h) => g.quad(P(s0, d1, h), P(s0, d0, h), P(s1, d0, h), P(s1, d1, h), c), w = tr.w[0] - 0.24, k = 14;
    for (let i = 0; i < k; i++) for (let j = 0; j < 3; j++) { const a = -w + i * 2 * w / k, b = a + 2 * w / k; Q(j * 0.62, (j + 1) * 0.62, a, b, (i + j) & 1 ? '#17181d' : '#ffffff', 0.022); }
    for (let p = 0; p < 20; p++) { const s = tr.length - 9 - p * GRID_GAP + 3.1, d = (p % 2 ? -1 : 1) * 3.1; Q(s, s + 0.2, d - 1.35, d + 1.35, '#ffffff'); Q(s - 0.9, s, d - 1.35, d - 1.17, '#ffffff'); Q(s - 0.9, s, d + 1.17, d + 1.35, '#ffffff'); }
    this.#add(g.build(), this.#own(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), { receive: true });
  }
  /** Punkt początku hamowania przed zakrętem o danym numerze. */
  cornerInfo(num) {
    const tr = this.tr, p = this.b.p, n = tr.n, c = tr.corners.find(q => q[0] === num); if (!c) return null; let a = c[1]; for (let j = -30; j <= 24; j++) { const i = (c[1] + j + n) % n; if (p[i] < p[a]) a = i; } let e = a; while (p[(e + n - 1) % n] > p[e] - 0.02 && (a - e + n) % n < 160) e = (e + n - 1) % n; return { apex: a, brake: e, side: tr.k[c[1]] > 0 ? 'R' : 'L' };
  }

  // --- niebo i światło ---
  #sky() {
    const s = this.th.sky, L = this.th.light, dir = new THREE.Vector3(...s.dir).normalize(); this.sunDir = dir;
    const mat = this.#own(new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color(s.top) }, mid: { value: new THREE.Color(s.mid) }, low: { value: new THREE.Color(s.low) }, sun: { value: new THREE.Color(s.sun) }, dir: { value: dir }, glow: { value: s.glow }, stars: { value: s.stars } },
      vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec3 v; uniform vec3 top,mid,low,sun,dir; uniform float glow,stars;
        float h(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453); }
        void main(){ vec3 d = normalize(v); float y = max(d.y, 0.); vec3 c = mix(low, mid, smoothstep(0.0, 0.22, y)); c = mix(c, top, smoothstep(0.14, 0.72, y));
          float a = max(dot(d, dir), 0.); c += sun * (pow(a, 7.) * 0.32 * glow + pow(a, 60.) * 0.35 * glow); c = mix(c, sun * 1.25, smoothstep(0.99935, 0.9996, a) * (stars > .5 ? .95 : 1.));
          if (stars > .5 && y > .03) { vec3 q = floor(d * 300.); float r = h(q); vec3 f = fract(d * 300.) - .5; c += vec3(.95,.95,1.) * step(.9962, r) * smoothstep(.5, .05, length(f)) * smoothstep(.03, .3, y) * (.5 + .5 * h(q + 3.)); }
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }` }));
    const dome = this.dome = new THREE.Mesh(this.#own(new THREE.SphereGeometry(7600, 32, 20)), mat); dome.renderOrder = -10; dome.frustumCulled = false; this.group.add(dome);
    this.fog = new THREE.Fog(new THREE.Color(this.th.fog[0]), this.th.fog[1], this.th.fog[2]);
    this.hemi = new THREE.HemisphereLight(new THREE.Color(L.sky), new THREE.Color(L.ground), L.hemi); this.group.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(new THREE.Color(L.sun), L.sunI); sun.position.copy(dir).multiplyScalar(220); this.group.add(sun, sun.target);
    if (this.q > 0) { const S = this.q > 1 ? 62 : 46; sun.castShadow = true; sun.shadow.mapSize.set(this.q > 1 ? 2048 : 1024, this.q > 1 ? 2048 : 1024); Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 20, far: 460 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05; }
    // chmury
    if (!this.th.night) { const g = new Geo(), R = rng(77), c0 = this.tr.meta.theme === 'sakura' ? '#ffd9cf' : '#ffffff'; for (let i = 0; i < 26; i++) { const a = R() * 6.28, r = 1500 + R() * 3200, y = 520 + R() * 620, x = Math.cos(a) * r, z = Math.sin(a) * r, s = 60 + R() * 110; for (let k = 0; k < 4; k++) g.ball(x + (R() - 0.5) * s * 2.6, y + (R() - 0.5) * s * 0.3, z + (R() - 0.5) * s, s * (0.5 + R() * 0.5), rgb(c0, 0.95 + R() * 0.1), 0.42, 0, 0.3); }
      const m = this.#add(g.build(), this.#own(new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, emissive: new THREE.Color(this.th.sky.low), emissiveIntensity: 0.35 })), { order: -4 }); m.matrixAutoUpdate = true; m.position.set(this.center[0], 0, -this.center[1]); this.anim.push(dt => { m.rotation.y += dt * 0.002; }); }
  }

  // --- dekoracje ---
  /** Układ lokalny przy torze: X wzdłuż jazdy, Z od toru na zewnątrz. off = odległość od środka toru. */
  #frame(s, side, len, gap) {
    const tr = this.tr, p = tr.point(s), sg = side === 'L' ? 1 : -1, nx = -Math.sin(p.psi) * sg, ny = Math.cos(p.psi) * sg; let far = 0; const a = tr.nodeAt(s - len / 2), c = Math.round(len / tr.ds);
    for (let q = 0; q <= c; q += 2) { const i = (a + q) % tr.n, B = (side === 'L' ? tr.bl[i] : tr.br[i]) + 0.6, x = tr.x[i] - tr.ty[i] * sg * B, y = tr.y[i] + tr.tx[i] * sg * B; far = Math.max(far, (x - p.x) * nx + (y - p.y) * ny); }
    const off = far + gap; return { x: p.x + nx * off, y: p.y + ny * off, z: p.z, yaw: side === 'L' ? p.psi : p.psi + Math.PI, nx, ny, psi: p.psi };
  }
  #free(F, len, depth) { for (const a of [-0.5, 0, 0.5]) for (const b of [0.1, 1]) { const x = F.x + Math.cos(F.psi) * a * len + F.nx * b * depth, y = F.y + Math.sin(F.psi) * a * len + F.ny * b * depth; if (this.clear(x, y) < 1.5) return false; } return true; }
  #decor() {
    const tr = this.tr, th = this.th, D = this.dec, L = tr.length;
    for (const s of D.stands || []) this.#stand(s); if (D.pits) this.#pits(D.pits); this.#gantry(3, true); for (const s of D.gantries || []) this.#gantry(s, false);
    for (const c of D.brake || []) { const q = this.cornerInfo(c); if (!q) continue; for (const m of [150, 100, 50]) this.#board(q.apex * tr.ds - m - 26, q.side, String(m)); }
    // posterunki wirażowych i słupki: dają poczucie prędkości
    for (let s = 90; s < L; s += 210) { const i = tr.nodeAt(s), side = tr.k[i] > 0 ? 'R' : 'L'; const F = this.#frame(s, side, 6, 2.4), g = this.lit.set(F.x, F.z - 0.5, -F.y, F.yaw); g.box(0, 0, -1.2, 2.6, 3.0, 2.2, '#ff7a1f', '#fff'); g.box(0, 1.6, -0.06, 1.9, 0.9, 0.12, '#22242b'); }
    if (th.night) this.#floodlights(); if (tr.cross) this.#bridge(); this.#landmark(D.landmark); this.#theme();
  }
  #stand({ s, side, len, rows, roof }) {
    const F = this.#frame(s, side, len, 5), d = 0.86, r = 0.6, depth = rows * d + 2; if (!this.#free(F, len, depth + 4)) { len *= 0.6; if (!this.#free(F, len, depth)) return; } const th = this.th, g = this.lit, c = this.crowdG, y0 = 1.7, night = th.night ? 1.05 : 1;
    // lokalnie: +Z w stronę toru, -Z w głąb trybuny
    for (const G of [g, c]) G.set(F.x, F.z, -F.y, F.yaw);
    g.box(0, -7, -0.3, len, 7 + y0, 0.6, th.building, th.building); g.box(0, y0, 0, len, 0.22, 0.3, th.seats[2]);
    for (let q = 0; q < rows; q++) { const y = y0 + q * r, z = -0.4 - q * d; g.quad([-len / 2, y, z], [len / 2, y, z], [len / 2, y, z - d], [-len / 2, y, z - d], th.seats[0]); const u = hash(q, s) * 1, U = len / 28; c.quad([-len / 2, y + 0.02, z - d * 0.62], [len / 2, y + 0.02, z - d * 0.62], [len / 2, y + 1.05, z - d * 0.72], [-len / 2, y + 1.05, z - d * 0.72], [night, night, night], [u, 0], [u + U, 0], [u + U, 1], [u, 1]); }
    const yb = y0 + rows * r, zb = -0.4 - rows * d; g.box(0, -7, zb - 0.3, len, 7 + yb + 1.3, 0.6, th.building); for (const e of [-1, 1]) for (let q = 0; q < rows; q += 2) g.box(e * (len / 2 + 0.15), -7, -0.4 - (q + 1) * d, 0.3, 7 + y0 + (q + 2) * r + 0.5, d * 2.05, th.building);
    if (roof) { const yr = yb + 5.2; g.quad([-len / 2 - 1, yr + 0.7, 1.5], [len / 2 + 1, yr + 0.7, 1.5], [len / 2 + 1, yr, zb - 1], [-len / 2 - 1, yr, zb - 1], th.seats[0]); g.quad([-len / 2 - 1, yr + 0.55, 1.5], [-len / 2 - 1, yr - 0.15, zb - 1], [len / 2 + 1, yr - 0.15, zb - 1], [len / 2 + 1, yr + 0.55, 1.5], rgb(th.building, 1.35)); g.box(0, yr - 0.05, 1.55, len + 2, 0.95, 0.2, th.building); for (let x = -len / 2 + 3; x <= len / 2 - 2; x += 18) g.box(x, y0, zb + 0.2, 0.5, yr - y0, 0.5, th.wallTop); }
    const fl = th.seats; for (let x = -len / 2; x <= len / 2; x += 16) { const y = roof ? yb + 6 : yb + 1.3; g.box(x, y, zb, 0.12, 4.2, 0.12, '#d9dde2'); g.tri([x, y + 4.2, zb], [x, y + 2.8, zb], [x + 2.4, y + 3.5, zb + 0.3], fl[Math.abs(Math.round(x / 16)) % 3]); g.tri([x, y + 2.8, zb], [x, y + 4.2, zb], [x + 2.4, y + 3.5, zb + 0.3], fl[Math.abs(Math.round(x / 16)) % 3]); }
  }
  #pits({ from, to, side, gap }) {
    const L = this.tr.length, len = (to - from + L) % L, N = Math.floor(len / 15), th = this.th, cols = ['#e3372c', '#1b3fd6', '#ffd21f', '#12a36b', '#ff7a1f', '#7a1f5c', '#17181d', '#6ac7ff', '#f2f2ee', '#c2355e'], g = this.lit;
    for (let i = 0; i < N; i++) {
      const F = this.#frame((from + (i + 0.5) * 15) % L, side, 16, gap); g.set(F.x, F.z, -F.y, F.yaw); this.glass.set(F.x, F.z, -F.y, F.yaw); const c = cols[Math.floor(i / 2) % cols.length];
      g.box(0, -6, -6, 15.2, 10.4, 12, th.building, th.roof); g.box(0, 4.4, -5.2, 15.2, 0.5, 13.6, th.wallTop); g.box(0, 4.9, -6.6, 15.2, 3.2, 10.8, th.building, th.roof); g.box(0, 8.1, -5.4, 15.4, 0.35, 14, th.roof);
      for (const x of [-3.8, 3.8]) { g.box(x, 0.02, 0.02, 6.2, 3.3, 0.12, '#22242b'); this.glass.quad([x - 2.9, 0.15, 0.1], [x + 2.9, 0.15, 0.1], [x + 2.9, 3.0, 0.1], [x - 2.9, 3.0, 0.1], rgb('#ffffff', th.night ? 0.85 : 0.5)); g.box(x, 0.1, 0.5, 2.0, 0.55, 0.5, c); g.box(x - 2.2, 0.1, 0.4, 0.8, 1.5, 0.5, '#30323a'); } g.box(0, 3.45, 0.12, 15.2, 0.85, 0.16, c);
      this.glass.quad([-7.4, 5.4, -1.15], [7.4, 5.4, -1.15], [7.4, 7.7, -1.15], [-7.4, 7.7, -1.15], rgb(th.glass, th.night ? 1.1 : 1)); if (i % 3 === 1) { g.box(0, 8.4, -7, 0.14, 5, 0.14, '#d9dde2'); g.tri([0, 13.4, -7], [0, 11.8, -7], [2.8, 12.6, -6.7], c); g.tri([0, 11.8, -7], [0, 13.4, -7], [2.8, 12.6, -6.7], c); }
    }
  }
  #gantry(s, start) {
    const tr = this.tr, p = tr.point(s), i = p.i, bl = tr.bl[i] + 1, br = tr.br[i] + 1, th = this.th, g = this.lit, c = start ? '#17181d' : th.seats[0], H = start ? 6.6 : 7.4, w = bl + br, mid = (bl - br) / 2, x = p.x - Math.sin(p.psi) * mid, y = p.y + Math.cos(p.psi) * mid;
    g.set(x, p.z, -y, p.psi); for (const e of [-1, 1]) { g.box(0, -4, e * w / 2, 0.9, 4 + H + 1.9, 0.9, c); g.box(0.9, -4, e * w / 2, 0.5, 4 + H, 0.5, c); } g.box(0, H, 0, 1.1, 1.9, w, c, c, true);
    const B = this.boardG; B.set(x, p.z, -y, p.psi); const n = Math.max(2, Math.floor(w / 7)), bw = w / n; for (let k = 0; k < n; k++) for (const f of [1, -1]) { const z = -w / 2 + k * bw, id = start ? 3 : (k * 3 + Math.round(s)) % BRANDS.length, u0 = id / BRANDS.length, u1 = u0 + 1 / BRANDS.length, X = f * 0.57; if (start && f < 0) continue; const a = f > 0 ? [X, H + 0.15, z + bw] : [X, H + 0.15, z], b = f > 0 ? [X, H + 0.15, z] : [X, H + 0.15, z + bw], up = q => [q[0], H + 1.75, q[2]]; B.quad(a, b, up(b), up(a), [1, 1, 1], [u0, 0.67], [u1, 0.67], [u1, 1], [u0, 1]); }
    if (start) for (let k = 0; k < 5; k++) { // światła startowe zwrócone do pól startowych
      const z = (k - 2) * 1.7; g.set(x, p.z, -y, p.psi); g.box(-0.7, H - 1.1, z, 0.35, 2.6, 1.3, '#0d0e12', '#0d0e12', true); const m = new THREE.Mesh(this.#own(new THREE.CircleGeometry(0.46, 14)), this.#own(new THREE.MeshBasicMaterial({ color: 0x2a0b0b }))), v = new THREE.Vector3(-0.9, H + 0.55, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.psi); m.position.set(x + v.x, p.z + v.y, -y + v.z); m.rotation.y = p.psi - Math.PI / 2; this.group.add(m); const m2 = m.clone(); m2.material = m.material; m2.position.y -= 1.05; this.group.add(m2); this.lamps.push(m.material); }
  }
  lights(n) { this.lamps.forEach((m, i) => m.color.set(i < n ? 0xff1f12 : 0x2a0b0b)); }
  #board(s, side, text) {
    const tr = this.tr, i = tr.nodeAt(s), sg = side === 'L' ? 1 : -1, d = sg * (tr.w[i] + 3.4), p = tr.point(s, d); this.sign ||= {}; const t = this.sign[text] ||= this.#own(new THREE.MeshLambertMaterial({ map: this.#own(TX.label(text, text === '50' ? '#e3372c' : '#ffffff', text === '50' ? '#ffffff' : '#17181d', 128, 128, 62)) }));
    const m = new THREE.Mesh(this.boardGeo ||= this.#own(new THREE.PlaneGeometry(1.7, 1.7)), t); m.position.set(p.x, p.z + 1.5, -p.y); m.rotation.y = p.psi - Math.PI / 2; m.updateMatrix(); m.matrixAutoUpdate = false; this.group.add(m); this.lit.set(p.x, p.z, -p.y, p.psi).box(0.08, 0, 0, 0.1, 0.8, 0.1, '#30323a').box(0.06, 0.65, 0, 0.06, 1.7, 1.7, '#3a3d46', '#3a3d46', true);
  }
  #floodlights() {
    const tr = this.tr, g = this.lit; for (let k = 0, s = 24; s < tr.length - 40; s += 96, k++) { const side = k & 1 ? 'L' : 'R', F = this.#frame(s, side, 8, 3.5); if (this.clear(F.x, F.y) < 1) continue; g.set(F.x, F.z, -F.y, F.yaw); g.cyl(0, -4, 0, 0.34, 0.2, 21, 5, '#8d8fa3', null); g.box(0, 16.4, 0.5, 5.2, 1.7, 0.4, '#30323a', '#30323a', true); for (let q = -2; q <= 2; q++) this.glass.set(F.x, F.z, -F.y, F.yaw).quad([q - 0.42, 16.6, 0.74], [q + 0.42, 16.6, 0.74], [q + 0.42, 17.9, 0.74], [q - 0.42, 17.9, 0.74], [3.2, 3.1, 2.8]); this.glows.push([F.x - F.nx * 0.9, F.z + 17.2, -(F.y - F.ny * 0.9), 11]); }
  }
  #bridge() {
    const tr = this.tr, [lo, hi] = tr.cross, th = this.th, g = this.lit, z0 = tr.z[lo], n = tr.n;
    for (let j = -11; j < 11; j++) { const a = (hi + j + n) % n, b = (a + 1) % n; for (const sg of [1, -1]) { const A = sg > 0 ? tr.bl : tr.br, P = (i, h, e = 0.5) => [tr.x[i] - tr.ty[i] * sg * (A[i] + e), h, -(tr.y[i] + tr.tx[i] * sg * (A[i] + e))]; g.set(); const q = [P(a, tr.z[a] - 1.5), P(b, tr.z[b] - 1.5), P(b, tr.z[b] + 1.06), P(a, tr.z[a] + 1.06)]; sg < 0 ? g.quad(q[0], q[1], q[2], q[3], th.seats[0]) : g.quad(q[1], q[0], q[3], q[2], th.seats[0]); }
      const E = (i, sg, h) => { const A = sg > 0 ? tr.bl : tr.br; return [tr.x[i] - tr.ty[i] * sg * (A[i] + 0.5), h, -(tr.y[i] + tr.tx[i] * sg * (A[i] + 0.5))]; }; g.quad(E(a, 1, tr.z[a] - 1.5), E(b, 1, tr.z[b] - 1.5), E(b, -1, tr.z[b] - 1.5), E(a, -1, tr.z[a] - 1.5), rgb(th.building, 0.55)); }
    for (const j of [-11, 11]) { const i = (hi + j + n) % n, P = (d, h) => [tr.x[i] - tr.ty[i] * d, h, -(tr.y[i] + tr.tx[i] * d)], l = tr.bl[i] + 6, r = tr.br[i] + 6; const q = [P(l, z0 - 4), P(-r, z0 - 4), P(-r, tr.z[i] - 0.3), P(l, tr.z[i] - 0.3)]; g.set(); j < 0 ? g.quad(q[1], q[0], q[3], q[2], rgb(th.building, 0.8)) : g.quad(q[0], q[1], q[2], q[3], rgb(th.building, 0.8)); }
  }
  #landmark(m) {
    if (!m) return; const g = this.lit, th = this.th; let x = m.x, y = m.y, z; if (m.s !== undefined) { const F = this.#frame(m.s, m.side, 20, m.gap); x = F.x; y = F.y; this.lmYaw = F.psi; } z = this.heightAt(x, y);
    if (m.type === 'arch') { for (const [off, sc, c] of [[0, 1, '#b5482f'], [5, 0.82, '#d9a13a']]) { let p = null; for (let k = 0; k <= 22; k++) { const a = k / 22 * Math.PI, X = Math.cos(a) * 34 * sc, Y = Math.sin(a) * 40 * sc, w = 2.4 - 1.2 * Math.sin(a), q = [[X * 1.0 + Math.cos(a) * w, Y + Math.sin(a) * w, off - w], [X + Math.cos(a) * w, Y + Math.sin(a) * w, off + w], [X - Math.cos(a) * w, Y - Math.sin(a) * w, off + w], [X - Math.cos(a) * w, Y - Math.sin(a) * w, off - w]]; if (p) { g.set(x, z - 2, -y, 0.6); g.loft([q, p], c); } p = q; } } }
    if (m.type === 'tower') { g.set(x, z - 3, -y); g.cyl(0, 0, 0, 7, 6.4, 30, 16, th.building); for (let k = 0; k < 7; k++) { this.glass.set(x, z - 3, -y).cyl(0, 5 + k * 3.6, 0, 8.6, 8.6, 1.9, 16, [1.25, 0.92, 0.5], null); g.cyl(0, 4.3 + k * 3.6, 0, 9.2, 9.2, 0.7, 16, th.building); } g.cyl(0, 30, 0, 11, 11, 1.2, 16, th.seats[0]); g.cyl(0, 31.2, 0, 4, 0.3, 11, 8, th.building); this.glows.push([x, z + 41, -y, 8]); }
    if (m.type === 'wheel') {
      const w = new Geo(), R = 27; for (let k = 0; k < 24; k++) { const a = k / 24 * 6.28318, b = (k + 1) / 24 * 6.28318; for (const e of [-1.2, 1.2]) { const P = (t, r) => [Math.cos(t) * r, Math.sin(t) * r, e]; w.quad(P(a, R), P(b, R), P(b, R - 1.1), P(a, R - 1.1), '#fbf7ef'); w.quad(P(b, R), P(a, R), P(a, R - 1.1), P(b, R - 1.1), '#fbf7ef'); if (k % 2 === 0) { const nx = -Math.sin(a) * 0.22, ny = Math.cos(a) * 0.22; w.quad([nx, ny, e], [-nx, -ny, e], [Math.cos(a) * R - nx, Math.sin(a) * R - ny, e], [Math.cos(a) * R + nx, Math.sin(a) * R + ny, e], '#ffd9e4'); w.quad([-nx, -ny, e], [nx, ny, e], [Math.cos(a) * R + nx, Math.sin(a) * R + ny, e], [Math.cos(a) * R - nx, Math.sin(a) * R - ny, e], '#ffd9e4'); } } if (k % 2 === 0) w.ball(Math.cos(a) * (R + 1.6), Math.sin(a) * (R + 1.6), 0, 1.9, ['#df3a3a', '#ffd21f', '#3f6fc0', '#2f9e6b'][k / 2 % 4], 1, 1); }
      const mesh = new THREE.Mesh(this.#own(w.build()), this.#own(new THREE.MeshLambertMaterial({ vertexColors: true }))); const h = z + R + 6; mesh.position.set(x, h, -y); const yaw = (this.lmYaw || 0) + 0.5; const G = new THREE.Group(); G.position.copy(mesh.position); G.rotation.y = yaw; mesh.position.set(0, 0, 0); G.add(mesh); this.group.add(G); this.anim.push(dt => { mesh.rotation.z += dt * 0.09; });
      for (const e of [-3, 3]) for (const q of [-1, 1]) { g.set(x, z, -y, yaw); g.loft([[[q * 13 - 0.7, 0, e * 1.6 - 0.7], [q * 13 + 0.7, 0, e * 1.6 - 0.7], [q * 13 + 0.7, 0, e * 1.6 + 0.7], [q * 13 - 0.7, 0, e * 1.6 + 0.7]], [[-0.7, R + 6, e - 0.7], [0.7, R + 6, e - 0.7], [0.7, R + 6, e + 0.7], [-0.7, R + 6, e + 0.7]]], '#df3a3a'); }
    }
  }
  /** Drobiazgi charakterystyczne dla miejsca. */
  #theme() {
    const g = this.lit, R = rng(501), f = this.f, [a, b, c, d] = f.box, type = this.tr.meta.theme, spot = (min, max) => { for (let t = 0; t < 60; t++) { const x = a - 260 + R() * (b - a + 520), y = c - 260 + R() * (d - c + 520), e = this.distAt(x, y); if (e > min && e < max && this.clear(x, y) > min * 0.4) return [x, y, this.heightAt(x, y)]; } return null; };
    if (type === 'alps') {
      for (let i = 0; i < 16; i++) { const p = spot(80, 330); if (!p) continue; const w = 9 + R() * 5, l = 11 + R() * 6; g.set(p[0], p[2] - 1.5, -p[1], R() * 6.28); g.box(0, 0, 0, l, 4.6, w, '#f6f1e6'); g.box(0, 4.6, 0, l + 0.6, 2.7, w + 0.6, '#8a5a35'); for (const e of [1, -1]) { g.quad([-l / 2 - 1.4, 6.6, e * (w / 2 + 1.8)], [l / 2 + 1.4, 6.6, e * (w / 2 + 1.8)], [l / 2 + 1.4, 11, 0], [-l / 2 - 1.4, 11, 0], '#6b3f28'); g.quad([l / 2 + 1.4, 6.6, e * (w / 2 + 1.8)], [-l / 2 - 1.4, 6.6, e * (w / 2 + 1.8)], [-l / 2 - 1.4, 11, 0], [l / 2 + 1.4, 11, 0], '#7a4a2f'); g.tri([e * l / 2, 7.2, w / 2], [e * l / 2, 7.2, -w / 2], [e * l / 2, 10.8, 0], '#9a6a42'); g.tri([e * l / 2, 7.2, -w / 2], [e * l / 2, 7.2, w / 2], [e * l / 2, 10.8, 0], '#9a6a42'); } for (let x = -l / 2 + 2; x < l / 2 - 1; x += 3) for (const e of [1, -1]) g.box(x, 5.2, e * (w / 2 + 0.35), 1.1, 1.2, 0.12, '#3c5f7a'); }
      for (let i = 0; i < 34; i++) { const p = spot(38, 120); if (!p) continue; const h = R() < 0.5 ? '#f7f5ee' : '#8a5a35'; g.set(p[0], p[2], -p[1], R() * 6.28, 1.25); g.box(0, 0.75, 0, 2.1, 1.0, 0.85, h); g.box(1.3, 1.25, 0, 0.75, 0.6, 0.5, h); g.box(-0.2, 0.95, 0, 0.9, 0.83, 0.9, '#22242b'); for (const x of [-0.8, 0.8]) for (const z of [-0.28, 0.28]) g.box(x, 0, z, 0.2, 0.8, 0.2, h); }
      for (const [x, y, h, c1, c2] of [[-380, 40, 150, '#e3372c', '#ffd21f'], [330, 260, 190, '#1b6fd6', '#ffffff'], [90, -640, 170, '#ff7a1f', '#ffffff']]) { const B = new Geo(); for (let k = 0; k < 12; k++) { const t = k / 12 * 6.283, u = (k + 1) / 12 * 6.283, pr = [[0.12, -15], [0.55, -9], [0.94, -1], [1, 4], [0.8, 10], [0.4, 13.4], [0.001, 14.4]]; for (let q = 0; q < pr.length - 1; q++) { const P = (an, [r, yy]) => [Math.cos(an) * r * 12, yy, -Math.sin(an) * r * 12]; B.quad(P(t, pr[q]), P(u, pr[q]), P(u, pr[q + 1]), P(t, pr[q + 1]), k & 1 ? c1 : c2); } } B.box(0, -21, 0, 2.4, 2, 2.4, '#7a4a2f'); for (const e of [-1, 1]) for (const o of [-1, 1]) B.box(e * 1.05, -19, o * 1.05, 0.12, 4.4, 0.12, '#30323a'); const m = new THREE.Mesh(this.#own(B.build()), this.#own(new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }))); this.group.add(m); let t = h; this.anim.push(dt => { t += dt; m.position.set(x + Math.sin(t * 0.05) * 40, this.tr.z[0] + h + Math.sin(t * 0.3) * 4, -(y + Math.cos(t * 0.04) * 40)); m.rotation.y = t * 0.03; }); }
    }
    if (type === 'desert') {
      for (let i = 0; i < 18; i++) { const p = spot(34, 90); if (!p) continue; g.set(p[0], p[2], -p[1], R() * 1.5); const w = 5; g.box(0, 0, 0, w * 2, 2.6, w * 2, '#f3eee2'); for (const [A, B] of [[[-w, w], [w, w]], [[w, w], [w, -w]], [[w, -w], [-w, -w]], [[-w, -w], [-w, w]]]) g.tri([A[0] * 1.08, 2.6, A[1] * 1.08], [B[0] * 1.08, 2.6, B[1] * 1.08], [0, 8.4, 0], '#f7f3ea'); }
      const C = new Geo(); for (let i = 0; i < 240; i++) { const t = R() * 6.283, r = 2350 + R() * 420, h = 8 + R() * R() * 95, x = Math.cos(t) * r, z = Math.sin(t) * r, w = 14 + R() * 26; C.box(x, -10, z, w, h + 10, w, rgb('#241a3a', 0.8)); for (let k = 0; k < 7; k++) { const yy = R() * h, l = Math.hypot(x, z), ix = -x / l, iz = -z / l; C.box(x + ix * w * 0.72 + (R() - 0.5) * w * 0.8, yy, z + iz * w * 0.72 + (R() - 0.5) * w * 0.8, 3, 3.2, 3, [1.5, 1.05 + R() * 0.4, 0.5 + R() * 0.5]); } } C.set(); const m = this.#add(C.build(), this.#own(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })), { order: -3 }); m.matrixAutoUpdate = true; m.position.set(this.center[0], 0, -this.center[1]);
    }
    if (type === 'sakura') {
      for (const s of [40, 200, 700, 1300, 2950, 5480, 5720]) { const F = this.#frame(s % this.tr.length, 'L', 12, 3.2); if (this.clear(F.x, F.y) < 1) continue; g.set(F.x, F.z, -F.y, F.yaw); g.cyl(0, -3, 0, 0.16, 0.1, 15, 5, '#d9dde2', null); [['#22242b', 11.4], ['#df3a3a', 9.7], ['#3f6fc0', 8.1], ['#2f9e6b', 6.6]].forEach(([cl, y], k) => { const l = 4.6 - k * 0.6; g.loft([[[0.2, y + 0.55, 0], [0.2, y, 0.5], [0.2, y - 0.55, 0], [0.2, y, -0.5]], [[l * 0.7, y + 0.35, 0.5], [l * 0.7, y - 0.1, 0.85], [l * 0.7, y - 0.5, 0.5], [l * 0.7, y - 0.1, 0.1]], [[l, y + 0.6, 0.1], [l, y - 0.1, 0.2], [l, y - 0.8, 0.1], [l, y - 0.1, 0]]], cl); }); }
      for (const [s, side] of [[1080, 'L'], [3560, 'L'], [4700, 'R']]) { const F = this.#frame(s, side, 14, 9); if (this.clear(F.x, F.y) < 5) continue; g.set(F.x, this.heightAt(F.x, F.y), -F.y, F.yaw, 1.5); for (const e of [-1, 1]) g.cyl(e * 3, -2, 0, 0.42, 0.36, 9, 8, '#df3a3a', null); g.box(0, 5.2, 0, 8.2, 0.55, 0.5, '#df3a3a'); g.box(0, 6.9, 0, 9.6, 0.6, 0.7, '#df3a3a'); g.box(0, 7.5, 0, 10.4, 0.45, 1.0, '#22242b'); g.box(0, 5.7, 0, 0.7, 1.3, 0.3, '#ffd21f'); }
    }
  }

  // --- rośliny ---
  #plants() {
    const type = this.tr.meta.theme, f = this.f, [a, b, c, d] = f.box, R = rng(9001), kinds = [], Q = [0.35, 0.65, 1][this.q];
    const K = (build, tint, scale) => { const g = new Geo(); build(g); kinds.push({ geo: this.#own(g.build()), tint, scale, list: [] }); return kinds.length - 1; };
    const conifer = (c1, c2) => g => { g.cyl(0, 0, 0, 0.32, 0.24, 1.6, 5, '#6b4a34', null); g.cyl(0, 1.2, 0, 2.3, 0, 4.2, 6, c1, null); g.cyl(0, 3.4, 0, 1.75, 0, 3.6, 6, c2, null, 0.5); g.cyl(0, 5.4, 0, 1.15, 0, 3.1, 6, c1, null, 0.2); };
    const round = (c1, c2, sy = 0.85) => g => { g.cyl(0, 0, 0, 0.34, 0.24, 2.4, 5, '#6b4a34', null); g.ball(0, 4.0, 0, 2.5, c1, sy, 0, 0.35); g.ball(1.2, 3.3, 0.8, 1.6, c2, sy, 0, 0.35); g.ball(-1.1, 3.5, -0.7, 1.7, c2, sy, 0, 0.35); };
    const palm = g => { for (let k = 0; k < 5; k++) g.cyl(0.16 * k * k * 0.16, k * 1.5, 0, 0.3 - k * 0.03, 0.27 - k * 0.03, 1.55, 5, k & 1 ? '#8a6a48' : '#9a7a55', null); const x = 0.42, y = 7.5; for (let k = 0; k < 8; k++) { const t = k / 8 * 6.283, cx = Math.cos(t), sx = Math.sin(t), P = (r, h, w) => [[x + cx * r - sx * w, y + h, sx * r + cx * w], [x + cx * r + sx * w, y + h, sx * r - cx * w]]; const s0 = P(0.1, 0, 0.12), s1 = P(1.5, 0.75, 0.5), s2 = P(2.9, 0.05, 0.38), s3 = P(3.7, -1.1, 0.04); for (const [A, B, cl] of [[s0, s1, '#4f8a43'], [s1, s2, '#5d9a4a'], [s2, s3, '#4f8a43']]) { g.quad(A[0], A[1], B[1], B[0], cl); g.quad(A[1], A[0], B[0], B[1], cl); } } g.ball(x, y - 0.3, 0, 0.45, '#b5762f'); };
    const bush = (c1, c2) => g => { g.ball(0, 0.6, 0, 1.1, c1, 0.75, 0, 0.4); g.ball(0.9, 0.4, 0.4, 0.75, c2, 0.75, 0, 0.4); };
    let plan;
    if (type === 'alps') { const A = K(conifer('#2f7a4a', '#3a8a55'), 0.22, [0.85, 1.75]), B = K(conifer('#27694a', '#2f7a55'), 0.2, [1.1, 2.1]), C = K(round('#5fae45', '#74bf52'), 0.2, [0.8, 1.35]), E = K(bush('#5a9f45', '#6db052'), 0.2, [0.7, 1.5]); plan = { n: 3000, near: 0.35, pick: (n, e) => n > 0.52 ? (R() < 0.55 ? A : B) : e < 60 && R() < 0.35 ? (R() < 0.5 ? C : E) : -1 }; }
    else if (type === 'desert') { const A = K(palm, 0.14, [0.8, 1.35]), E = K(bush('#6f7a45', '#87904f'), 0.2, [0.5, 1.1]); plan = { n: 900, near: 0.75, pick: (n, e) => e < 75 ? (n > 0.42 && R() < 0.62 ? A : R() < 0.3 ? E : -1) : R() < 0.12 ? E : -1 }; }
    else { const A = K(round('#ffb7cc', '#ffd0dd', 0.8), 0.12, [0.95, 1.7]), B = K(round('#f79ab8', '#ffb7cc', 0.8), 0.12, [0.85, 1.5]), C = K(round('#5f9a45', '#78ae50'), 0.2, [0.9, 1.6]), D = K(conifer('#3d7a4d', '#4a8a58'), 0.2, [0.8, 1.5]), E = K(bush('#6aa24a', '#ff9fbd'), 0.15, [0.6, 1.2]); plan = { n: 2600, near: 0.6, pick: (n, e) => e < 70 ? (n > 0.40 ? (R() < 0.62 ? A : B) : R() < 0.25 ? E : -1) : n > 0.5 ? (R() < 0.45 ? C : R() < 0.6 ? D : A) : -1 }; }
    const N = Math.round(plan.n * Q * 3), max = plan.n * Q; let cnt = 0;
    for (let t = 0; t < N * 3 && cnt < max; t++) {
      let x, y; if (R() < plan.near) { const i = Math.floor(R() * this.tr.n), sg = R() < 0.5 ? 1 : -1, B = (sg > 0 ? this.tr.bl[i] : this.tr.br[i]) + 5 + R() * R() * 70; x = this.tr.x[i] - this.tr.ty[i] * sg * B; y = this.tr.y[i] + this.tr.tx[i] * sg * B; } else { x = a - 480 + R() * (b - a + 960); y = c - 480 + R() * (d - c + 960); }
      const e = this.distAt(x, y), k = plan.pick(fbm(x / 95 + 11, y / 95 + 3, 3), e); if (k < 0) continue; const h = this.heightAt(x, y); if (type === 'sakura' && h < -4) continue; if (e < 75 && (this.clear(x, y) < 4.5 || this.#busy(x, y))) continue; kinds[k].list.push(x, y, h); cnt++;
    }
    const mat = this.#own(new THREE.MeshLambertMaterial({ vertexColors: true })), M = new THREE.Matrix4(), qn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    for (const k of kinds) { const n = k.list.length / 3; if (!n) continue; // dzielimy na kafle, żeby kamera odrzucała niewidoczne
      const tiles = new Map(); for (let i = 0; i < n; i++) { const x = k.list[i * 3], y = k.list[i * 3 + 1], key = Math.floor(x / 420) + ',' + Math.floor(y / 420); if (!tiles.has(key)) tiles.set(key, []); tiles.get(key).push(i); }
      for (const ids of tiles.values()) { const m = new THREE.InstancedMesh(k.geo, mat, ids.length); ids.forEach((i, j) => { const s = k.scale[0] + R() * (k.scale[1] - k.scale[0]), x = k.list[i * 3], y = k.list[i * 3 + 1]; qn.setFromAxisAngle(up, R() * 6.28); M.compose(new THREE.Vector3(x, k.list[i * 3 + 2] - 0.25, -y), qn, new THREE.Vector3(s, s * (0.9 + R() * 0.25), s)); m.setMatrixAt(j, M); let q = 1 - k.tint + R() * 2 * k.tint; if (this.th.night) q *= 0.3 + 0.75 * Math.exp(-Math.max(0, this.distAt(x, y) - 25) / 70); m.setColorAt(j, col.setRGB(q, q, q * (0.94 + R() * 0.1))); }); m.computeBoundingSphere(); m.castShadow = this.q > 1; this.group.add(m); } }
  }
  #busy(x, y) { for (const s of this.dec.stands || []) { const p = this.tr.point(s.s), dx = x - p.x, dy = y - p.y, al = dx * Math.cos(p.psi) + dy * Math.sin(p.psi), la = (-dx * Math.sin(p.psi) + dy * Math.cos(p.psi)) * (s.side === 'L' ? 1 : -1); if (Math.abs(al) < s.len / 2 + 8 && la > 0 && la < 62) return true; } const P = this.dec.pits; if (P) { const L = this.tr.length; for (let s = P.from; ; s += 40) { const p = this.tr.point(s % L); if ((x - p.x) ** 2 + (y - p.y) ** 2 < 46 * 46) return true; if (((s - P.from) >= ((P.to - P.from + L) % L))) break; } } return false; }

  #flush() {
    const lam = this.#own(new THREE.MeshLambertMaterial({ vertexColors: true })), cast = this.q > 1; this.#add(this.lit.build(), lam, { cast, receive: false });
    if (this.crowdG.count) { const t = this.#own(TX.crowd(this.th)); this.#add(this.crowdG.build(), this.#own(new THREE.MeshLambertMaterial({ vertexColors: true, map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: this.th.night ? 0.25 : 0.08 }))); let q = 0; this.anim.push(dt => { q += dt; if (q > 0.16) { q = 0; t.offset.y = (Math.random() - 0.5) * 0.09; } }); }
    this.#add(this.boardG.build(), this.#own(new THREE.MeshLambertMaterial({ vertexColors: true, map: this.atlas, side: THREE.DoubleSide }))); if (this.glass.count) this.#add(this.glass.build(), this.#own(new THREE.MeshBasicMaterial({ vertexColors: true })));
    if (this.glows.length) { const n = this.glows.length, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.glows.flatMap(q => q.slice(0, 3)), 3)); const m = this.#own(new THREE.PointsMaterial({ size: 26, map: this.#own(TX.glow()), color: 0xfff0d0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, sizeAttenuation: true })); const p = new THREE.Points(this.#own(g), m); p.frustumCulled = false; this.group.add(p); }
    this.lit = this.crowdG = this.boardG = this.glass = null;
  }
  update(dt, cam) { for (const f of this.anim) f(dt); this.dome.position.set(cam.x, 0, cam.z); }
  /** Cień podąża za kamerą, zaokrąglony do siatki, żeby nie migotał. */
  shadowAt(x, y, z) { const s = this.sun, k = 2; x = Math.round(x / k) * k; z = Math.round(z / k) * k; s.target.position.set(x, y, z); s.position.set(x + this.sunDir.x * 220, y + this.sunDir.y * 220, z + this.sunDir.z * 220); }
  dispose() { for (const d of this.disposables) d.dispose?.(); if (this.sun.shadow?.map) this.sun.shadow.map.dispose(); this.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
}
