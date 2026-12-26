// Dym, kurz, iskry, płomień boostu, płatki, konfetti, smugi pędu i ślady opon.
import * as THREE from '../../vendor/three.js';
import { rgb } from './geo.js';

function atlas() { // lewa połowa: miękki krążek, prawa: pełny kwadrat
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'), q = g.createRadialGradient(32, 32, 0, 32, 32, 31); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.45, 'rgba(255,255,255,.55)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.fillRect(66, 2, 60, 60); const t = new THREE.CanvasTexture(c); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t;
}
let TEX = null;

class Quads {
  constructor(max, blending, fog) {
    this.max = max; this.P = new Float32Array(max * 12); this.C = new Float32Array(max * 16); const uv = new Float32Array(max * 8), idx = new Uint16Array(max * 6); for (let i = 0; i < max; i++) { const v = i * 4; idx.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6); }
    const g = this.g = new THREE.BufferGeometry(); this.uv = uv; g.setAttribute('position', new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.C, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: TEX ||= atlas(), vertexColors: true, transparent: true, depthWrite: false, blending, fog, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.mesh.renderOrder = blending === THREE.AdditiveBlending ? 12 : 11; this.n = 0;
  }
  begin() { this.n = 0; }
  quad(x, y, z, ax, ay, az, bx, by, bz, r, g, b, a, solid) {
    const i = this.n; if (i >= this.max) return; this.n++; const P = this.P, C = this.C, o = i * 12, k = i * 16, u = solid ? 0.55 : 0, w = solid ? 0.4 : 0.5, U = this.uv, m = i * 8;
    P[o] = x - ax - bx; P[o + 1] = y - ay - by; P[o + 2] = z - az - bz; P[o + 3] = x + ax - bx; P[o + 4] = y + ay - by; P[o + 5] = z + az - bz; P[o + 6] = x + ax + bx; P[o + 7] = y + ay + by; P[o + 8] = z + az + bz; P[o + 9] = x - ax + bx; P[o + 10] = y - ay + by; P[o + 11] = z - az + bz;
    for (let q = 0; q < 4; q++) { C[k + q * 4] = r; C[k + q * 4 + 1] = g; C[k + q * 4 + 2] = b; C[k + q * 4 + 3] = a; } U[m] = u; U[m + 1] = 0.05; U[m + 2] = u + w; U[m + 3] = 0.05; U[m + 4] = u + w; U[m + 5] = 0.95; U[m + 6] = u; U[m + 7] = 0.95;
  }
  end() { const g = this.g; g.setDrawRange(0, this.n * 6); g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = g.attributes.uv.needsUpdate = true; }
}

const V = () => new THREE.Vector3();
export class Effects {
  constructor(scene, quality) {
    this.q = quality; this.soft = new Quads([140, 260, 420][quality], THREE.NormalBlending, true); this.add = new Quads([90, 170, 300][quality], THREE.AdditiveBlending, false); scene.add(this.soft.mesh, this.add.mesh); this.list = []; this.cap = [160, 320, 560][quality]; this.r = V(); this.u = V(); this.f = V(); this.streaks = [];
    this.skidN = [300, 700, 1300][quality]; const g = this.sg = new THREE.BufferGeometry(); this.sp = new Float32Array(this.skidN * 12); this.sc = new Float32Array(this.skidN * 16); const idx = new Uint16Array(this.skidN * 6); for (let i = 0; i < this.skidN; i++) { const v = i * 4; idx.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6); }
    g.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.sc, 4).setUsage(THREE.DynamicDrawUsage)); g.setIndex(new THREE.BufferAttribute(idx, 1)); this.skid = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide })); this.skid.frustumCulled = false; this.skid.renderOrder = 3; scene.add(this.skid); this.si = 0; this.last = new Map();
  }
  spawn(o) { if (this.list.length >= this.cap) this.list.shift(); o.t = 0; this.list.push(o); }
  smoke(x, y, z, vx, vz, col = '#e9ecef', a = 0.34, size = 0.5, life = 0.9) { this.spawn({ k: 0, x, y, z, vx: vx + (Math.random() - 0.5) * 2, vy: 0.7 + Math.random() * 0.8, vz: vz + (Math.random() - 0.5) * 2, s: size, g: 2.6, life: life * (0.7 + Math.random() * 0.6), c: rgb(col), a }); }
  dust(x, y, z, vx, vz, col) { this.spawn({ k: 0, x, y, z, vx: vx * 0.4 + (Math.random() - 0.5) * 4, vy: 1.2 + Math.random() * 2, vz: vz * 0.4 + (Math.random() - 0.5) * 4, s: 0.6, g: 3.4, life: 0.8 + Math.random() * 0.7, c: rgb(col), a: 0.5 }); }
  chip(x, y, z, vx, vz, col) { this.spawn({ k: 3, x, y, z, vx: vx * 0.6 + (Math.random() - 0.5) * 6, vy: 2 + Math.random() * 4, vz: vz * 0.6 + (Math.random() - 0.5) * 6, s: 0.05 + Math.random() * 0.06, life: 0.7, c: rgb(col), a: 1, grav: 11 }); }
  spark(x, y, z, vx, vy, vz) { this.spawn({ k: 1, x, y, z, vx, vy, vz, s: 0.022, life: 0.25 + Math.random() * 0.4, c: [2.6, 1.5 + Math.random() * 0.6, 0.45], a: 1, grav: 9 }); }
  petal(x, y, z, col) { this.spawn({ k: 2, x, y, z, vx: (Math.random() - 0.5) * 1.5, vy: -0.7 - Math.random() * 0.5, vz: (Math.random() - 0.5) * 1.5, s: 0.06 + Math.random() * 0.05, life: 5, c: rgb(col), a: 1, ph: Math.random() * 6 }); }
  confetti(x, y, z) { const C = ['#ff4326', '#ffd21f', '#1b6fd6', '#12a36b', '#ffffff', '#ff7fb0']; this.spawn({ k: 2, x, y, z, vx: (Math.random() - 0.5) * 9, vy: 2 + Math.random() * 6, vz: (Math.random() - 0.5) * 9, s: 0.10, life: 4.5, c: rgb(C[Math.floor(Math.random() * C.length)]), a: 1, grav: 3.2, ph: Math.random() * 6, drag: 1.1 }); }
  firework(x, y, z) { const c = [[2.4, 1.2, .5], [.6, 1.6, 2.6], [2.4, .5, 1.2], [1, 2.4, .8], [2.4, 2.2, 1.2]][Math.floor(Math.random() * 5)]; for (let i = 0; i < 38; i++) { const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), v = 26 + Math.random() * 8; this.spawn({ k: 1, x, y, z, vx: Math.cos(a) * Math.sin(b) * v, vy: Math.cos(b) * v, vz: Math.sin(a) * Math.sin(b) * v, s: 0.32, life: 1.3 + Math.random() * 0.7, c, a: 1, grav: 8, drag: 0.9, len: 0.10 }); } }
  /** Ślad opony: kolejny odcinek od poprzedniego położenia koła. */
  mark(key, x, y, z, nx, nz, w, a, ny = 0, up = 0.018) {
    const L = this.last, p = L.get(key), now = { x, y, z, nx, ny, nz, w, a, t: this.time }; L.set(key, now); if (!p || this.time - p.t > 0.12) return; const d = Math.hypot(x - p.x, y - p.y, z - p.z); if (d < 0.35) { L.set(key, p); p.t = this.time; return; } if (d > 6) return;
    const i = this.si; this.si = (i + 1) % this.skidN; const P = this.sp, C = this.sc, o = i * 12, k = i * 16, pts = [[p.x - p.nx * w, p.y - p.ny * w, p.z - p.nz * w], [p.x + p.nx * w, p.y + p.ny * w, p.z + p.nz * w], [x + nx * w, y + ny * w, z + nz * w], [x - nx * w, y - ny * w, z - nz * w]]; pts.forEach((q, j) => { P[o + j * 3] = q[0]; P[o + j * 3 + 1] = q[1] + up; P[o + j * 3 + 2] = q[2]; C[k + j * 4] = C[k + j * 4 + 1] = C[k + j * 4 + 2] = 0.012; C[k + j * 4 + 3] = j < 2 ? p.a : a; }); this.sDirty = true;
  }
  update(dt, cam, speed = 0, dir = null, wind = 0, right = null, over = null) {
    this.time = (this.time || 0) + dt; cam.matrixWorld.extractBasis(this.r, this.u, this.f); const R = this.r, U = this.u, F = this.f, S = this.soft, A = this.add; S.begin(); A.begin(); let j = 0;
    for (const p of this.list) {
      p.t += dt; if (p.t >= p.life) continue; this.list[j++] = p; const f = p.t / p.life; if (p.grav) p.vy -= p.grav * dt; if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d; } p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const c = p.c;
      if (p.k === 0) { const s = p.s + p.g * p.t, a = p.a * (1 - f) * Math.min(1, p.t * 14); p.vx *= 1 - 1.6 * dt; p.vz *= 1 - 1.6 * dt; S.quad(p.x, p.y, p.z, R.x * s, R.y * s, R.z * s, U.x * s, U.y * s, U.z * s, c[0], c[1], c[2], a, false); }
      else if (p.k === 1) { const l = p.len || 0.03, ax = p.vx * l, ay = p.vy * l, az = p.vz * l; let bx = ay * F.z - az * F.y, by = az * F.x - ax * F.z, bz = ax * F.y - ay * F.x; const m = Math.hypot(bx, by, bz) || 1, w = p.s / m; A.quad(p.x, p.y, p.z, ax, ay, az, bx * w, by * w, bz * w, c[0], c[1], c[2], 1 - f * f, false); }
      else if (p.k === 2) { const a = p.ph + p.t * 5, s = p.s, cs = Math.cos(a), sn = Math.sin(a), q = Math.cos(a * 0.7); p.x += Math.sin(p.t * 2 + p.ph) * dt * 0.6; S.quad(p.x, p.y, p.z, cs * s, sn * s * 0.6, sn * s, -sn * s * q * 0.7, s * 0.5, cs * s * 0.7, c[0], c[1], c[2], Math.min(1, (1 - f) * 4), true); }
      else { const s = p.s; S.quad(p.x, p.y, p.z, R.x * s, R.y * s, R.z * s, U.x * s, U.y * s, U.z * s, c[0], c[1], c[2], 1 - f, true); }
    }
    this.list.length = j;
    // smugi powietrza: przy dużej prędkości i w tunelu
    const want = dir ? Math.round(Math.max(0, (speed - 62) / 30) * [6, 12, 20][this.q] + wind * [8, 14, 22][this.q]) : 0, C = cam.position;
    while (this.streaks.length < want) this.streaks.push({ t: 9 }); if (this.streaks.length > want) this.streaks.length = want;
    for (const s of this.streaks) { if (s.t > 0.55 || s.t === 9) { const a = Math.random() * 6.283, r = 3.0 + Math.random() * 5.5, x = Math.cos(a) * r, y = Math.max(-1.4, Math.sin(a) * r * 0.75), ah = 12 + Math.random() * 34; if (right) { s.x = C.x + dir.x * ah + right.x * x + over.x * y; s.y = C.y + dir.y * ah + right.y * x + over.y * y; s.z = C.z + dir.z * ah + right.z * x + over.z * y; } else { s.x = C.x + dir.x * ah - dir.z * x; s.y = C.y + y + dir.y * ah; s.z = C.z + dir.z * ah + dir.x * x; } s.t = Math.random() * 0.1; s.l = 1.2 + Math.random() * 2.2; } s.t += dt; const l = s.l * (0.6 + speed / 90), a = 0.10 + wind * 0.13; let bx = dir.y * F.z - dir.z * F.y, by = dir.z * F.x - dir.x * F.z, bz = dir.x * F.y - dir.y * F.x; const m = 0.012 / (Math.hypot(bx, by, bz) || 1); A.quad(s.x, s.y, s.z, dir.x * l, dir.y * l, dir.z * l, bx * m, by * m, bz * m, 1, 1, 1, a, false); }
    for (const [x, y, z, s, c, a] of this.extra || []) A.quad(x, y, z, R.x * s, R.y * s, R.z * s, U.x * s, U.y * s, U.z * s, c[0], c[1], c[2], a, false); this.extra = [];
    S.end(); A.end(); if (this.sDirty) { this.sg.attributes.position.needsUpdate = this.sg.attributes.color.needsUpdate = true; this.sDirty = false; }
  }
  flare(x, y, z, s, c, a) { (this.extra ||= []).push([x, y, z, s, c, a]); }
  clear() { this.list.length = 0; this.streaks.length = 0; this.sc.fill(0); this.sDirty = true; this.last.clear(); }
}
