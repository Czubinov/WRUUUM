// Kamery: pościgowa bliska i daleka, z pokładu, z nosa, telewizyjna, przelot nad torem i orbita po mecie.
import { Vector3, Quaternion, Matrix4, MathUtils } from '../../vendor/three.js';

export const CAMS = [['chase', 'Za autem'], ['far', 'Daleka'], ['tcam', 'Nad kaskiem'], ['nose', 'Zderzak']];
const F = new Vector3(), U = new Vector3(), R = new Vector3(), M = new Matrix4(), Q = new Quaternion();
const lerp = MathUtils.lerp, damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export class CameraRig {
  constructor(cam) { this.cam = cam; this.mode = 'chase'; this.p = new Vector3(); this.l = new Vector3(); this.yaw = 0; this.fov = 62; this.shake = 0; this.ready = false; this.t = 0; this.tv = -1; this.side = 0; this.lift = 0; this.q = new Quaternion(); }
  cut() { this.ready = false; }
  /**
   * Tor arcade: kamera pracuje w układzie drogi, więc jedzie z autem przez pętlę, beczkę i portal.
   * v: { P, D (kierunek ruchu), U (w górę od drogi), R, fwd, up (układ auta), speed, boost, turbo, air, rough, s, warp, back, intro }
   */
  update3(dt, v, world, mode = this.mode) {
    const c = this.cam, port = c.aspect < 0.8, sp = Math.min(1, v.speed / 92), P = v.P; this.t += dt; let fov = 60, soft = 0;
    if (mode === 'chase' || mode === 'far') {
      const far = mode === 'far', N = v.intro || 0; Q.setFromRotationMatrix(M.makeBasis(v.D, v.U, v.R)); if (!this.ready) { this.q.copy(Q); this.dist = far ? 9.4 : 6.6; } else { if (v.warp) this.q.premultiply(v.warp); this.q.slerp(Q, 1 - Math.exp(-(v.air ? 5.5 : 11) * dt)); }
      const D = (far ? 9.8 : 6.4) + (port ? 0.8 : 0) + sp * 0.5 + (v.boost ? 0.7 : 0) + (v.turbo ? 0.9 : 0) + (v.air ? 0.8 : 0); this.dist = damp(this.dist, D, 4, dt); F.set(1, 0, 0).applyQuaternion(this.q); U.set(0, 1, 0).applyQuaternion(this.q); const an = (v.back ? Math.PI : 0) + N * 2.7; if (an) F.applyAxisAngle(U, an);
      const h = ((far ? 3.6 : 2.15) + (port ? 0.35 : 0)) * (1 - N * 0.55), a = (port ? 9 : 8) * (1 - N); this.p.copy(P).addScaledVector(F, -this.dist).addScaledVector(U, h); this.l.copy(P).addScaledVector(F, a).addScaledVector(U, (far ? 0.9 : 0.95) - N * 0.4); c.up.copy(U); fov = (far ? 58 : 62) + sp * sp * 15 + (v.boost ? 6 : 0) + (v.turbo ? 9 : 0) + (port ? 14 : 0);
    } else if (mode === 'tcam' || mode === 'nose') {
      const t = mode === 'tcam'; this.p.copy(P).addScaledVector(v.fwd, t ? -0.62 : 2.0).addScaledVector(v.up, t ? 1.36 : 0.62); this.l.copy(P).addScaledVector(v.fwd, v.back ? -14 : 14).addScaledVector(v.up, t ? 0.42 : 0.5); c.up.copy(v.up); fov = (t ? 68 : 74) + sp * sp * 12 + (v.boost ? 6 : 0) + (v.turbo ? 8 : 0) + (port ? 12 : 0);
    } else if (mode === 'orbit') {
      fov = port ? 62 : 46; const wide = c.aspect * Math.max(0.12, v.fw ?? 1), narrow = wide < 0.95, a = narrow ? Math.sin(this.t * 0.3) * 0.5 : this.t * 0.34 + 2.4, tn = 2 * Math.tan(fov * 0.00873), r = Math.max(7.4, (narrow ? 4.4 : 6) / (tn * 0.9 * wide), 2.4 / (tn * 0.75 * Math.max(0.2, v.fh ?? 1)));
      this.p.copy(P).addScaledVector(v.D, Math.cos(a) * r).addScaledVector(v.R, Math.sin(a) * r).addScaledVector(v.U, 0.7 + r * 0.14 + Math.sin(this.t * 0.4) * 0.4); this.l.copy(P).addScaledVector(v.U, 0.5); c.up.copy(v.U);
    } else { // telewizyjna: stałe punkty obok toru, pętle z szerokiego planu
      const C = world.cams, L = world.tr.length; let k = 0, b = 1e9; for (let i = 0; i < C.length; i++) { let g = v.s + 26 - C[i].s; if (g < -L / 2) g += L; else if (g > L / 2) g -= L; g = Math.abs(g) / (C[i].wide || 1); if (g < b) { b = g; k = i; } } if (k !== this.tv) { this.tv = k; this.ready = false; } this.p.copy(C[k].p); const d = this.p.distanceTo(P); fov = MathUtils.clamp(2 * Math.atan((C[k].wide > 1 ? 11 : 6.4) / Math.max(6, d)) * 57.3, 9, 62) * (port ? 1.5 : 1); c.up.set(0, 1, 0); soft = 14; R.copy(P); R.y += 0.5; if (!this.ready) { this.l.copy(R); this.fov = fov; } else this.l.lerp(R, 1 - Math.exp(-soft * dt));
    }
    if (!this.ready) { this.fov = fov; this.ready = true; } this.fov = damp(this.fov, fov, 5, dt); this.shake *= Math.exp(-6 * dt); const S = this.shake + (mode === 'tv' || mode === 'orbit' ? 0 : sp * sp * 0.010 * (v.air ? 0 : 1) + (v.rough || 0) * 0.05), q = this.t * 60;
    c.position.set(this.p.x + Math.sin(q * 1.31) * S * 0.6, this.p.y + Math.sin(q * 1.97) * S, this.p.z + Math.cos(q * 1.63) * S * 0.6); c.lookAt(this.l); if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); } c.updateMatrixWorld();
  }
  /** v: { x, y, z, yaw, vyaw, pitch, speed, boost, lat, back }, world: World */
  update(dt, v, world, mode = this.mode) {
    const c = this.cam, port = c.aspect < 0.8, sp = Math.min(1, v.speed / 92); this.t += dt; let fov = 60, px, py, pz, lx, ly, lz;
    if (mode === 'chase' || mode === 'far') {
      const far = mode === 'far', target = v.yaw + MathUtils.clamp(wrap(v.vyaw - v.yaw), -0.35, 0.35) * 0.55; if (!this.ready) { this.yaw = target; this.dist = far ? 9.4 : 6.6; this.py = v.pitch; } this.yaw += wrap(target - this.yaw) * (1 - Math.exp(-7.5 * dt)); this.py = damp(this.py, v.pitch, 5, dt);
      const D = (far ? 9.6 : 6.3) + (port ? 0.8 : 0) + sp * 0.5 + (v.boost ? 0.7 : 0), N = v.intro || 0; this.dist = damp(this.dist, D, 4, dt); const yaw = this.yaw + (v.back ? Math.PI : 0) + N * 2.7, cy = Math.cos(yaw), sy = Math.sin(yaw), h = ((far ? 3.5 : 2.12) + (port ? 0.35 : 0)) * (1 - N * 0.55), up = Math.sin(this.py) * (v.back ? -1 : 1);
      px = v.x - cy * this.dist; pz = v.z + sy * this.dist; py = v.y + h - up * this.dist * 0.92; const a = (port ? 9 : 8) * (1 - N); lx = v.x + cy * a; lz = v.z - sy * a; ly = v.y + (far ? 0.9 : 0.95) - N * 0.4 + up * a * 0.95;
      fov = (far ? 58 : 62) + sp * sp * 15 + (v.boost ? 6 : 0); if (port) fov += 14;
    } else if (mode === 'tcam' || mode === 'nose') {
      const t = mode === 'tcam', cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), f = t ? -0.62 : 2.0, h = t ? 1.36 : 0.62; px = v.x + cy * f; pz = v.z - sy * f; py = v.y + h + Math.sin(v.pitch) * f; const bk = v.back ? -1 : 1; lx = v.x + cy * 14 * bk; lz = v.z - sy * 14 * bk; ly = v.y + (t ? 0.42 : 0.5) + Math.sin(v.pitch) * 14 * bk; fov = (t ? 68 : 74) + sp * sp * 12 + (v.boost ? 6 : 0) + (port ? 12 : 0); this.p.set(px, py, pz); this.ready = true; c.up.set(Math.sin(v.yaw) * v.roll * 0.6, 1, Math.cos(v.yaw) * v.roll * 0.6);
    } else if (mode === 'tv') {
      const tr = world.tr, n = tr.n, gap = 118, k = Math.round((v.i + 34) / gap); if (k !== this.tv) { this.tv = k; const i = ((k * gap) % n + n) % n, side = ((k * 7) % 3) ? (tr.k[i] > 0 ? -1 : 1) : (tr.k[i] > 0 ? 1 : -1), B = (side > 0 ? tr.bl[i] : tr.br[i]) - 1.1, h = 2.2 + ((k * 13) % 5) * 1.3; this.p.set(tr.x[i] - tr.ty[i] * side * B, tr.z[i] + h, -(tr.y[i] + tr.tx[i] * side * B)); this.ready = false; }
      px = this.p.x; py = this.p.y; pz = this.p.z; lx = v.x; ly = v.y + 0.5; lz = v.z; const d = Math.hypot(px - lx, pz - lz); fov = MathUtils.clamp(2 * Math.atan(6.4 / Math.max(6, d)) * 57.3, 9, 62) * (port ? 1.5 : 1); c.up.set(0, 1, 0); if (!this.ready) { this.l.set(lx, ly, lz); this.fov = fov; }
    } else if (mode === 'orbit') { // wokół auta; gdy panel zostawia wąski pasek ekranu, kamera krąży tylko przed nosem, z takiej odległości, żeby auto się zmieściło
      fov = port ? 62 : 46; const wide = c.aspect * Math.max(0.12, v.fw ?? 1), narrow = wide < 0.95, a = narrow ? -v.yaw + Math.sin(this.t * 0.3) * 0.5 : this.t * 0.34 + 2.4, tn = 2 * Math.tan(fov * 0.00873), r = Math.max(7.4, (narrow ? 4.4 : 6) / (tn * 0.9 * wide), 2.4 / (tn * 0.75 * Math.max(0.2, v.fh ?? 1))); px = v.x + Math.cos(a) * r; pz = v.z + Math.sin(a) * r; py = v.y + 0.7 + r * 0.14 + Math.sin(this.t * 0.4) * 0.4; lx = v.x; ly = v.y + 0.5; lz = v.z; c.up.set(0, 1, 0); }
    else if (mode === 'fly') { const tr = world.tr, s = (this.t * 62 + 200) % tr.length, a = tr.point(s), b = tr.point(s + 150); px = a.x; py = a.z + 30; pz = -a.y; lx = b.x; ly = b.z + 2; lz = -b.y; fov = port ? 76 : 60; c.up.set(0, 1, 0); }
    if (mode === 'chase' || mode === 'far') { this.p.set(px, py, pz); c.up.set(0, 1, 0); }
    const soft = mode === 'fly' ? 1.6 : mode === 'tv' ? 14 : 0; if (!this.ready) { this.l.set(lx, ly, lz); this.fov = fov; if (soft) this.p.set(px, py, pz); this.ready = true; }
    if (mode === 'orbit') this.p.set(px, py, pz); else if (mode === 'fly') { const k = 1 - Math.exp(-1.8 * dt); this.p.x += (px - this.p.x) * k; this.p.y += (py - this.p.y) * k; this.p.z += (pz - this.p.z) * k; }
    if (soft) { const k = 1 - Math.exp(-soft * dt); this.l.x += (lx - this.l.x) * k; this.l.y += (ly - this.l.y) * k; this.l.z += (lz - this.l.z) * k; } else this.l.set(lx, ly, lz);
    this.fov = damp(this.fov, fov, 5, dt); this.shake *= Math.exp(-6 * dt); const S = this.shake + (mode === 'tv' || mode === 'fly' || mode === 'orbit' ? 0 : sp * sp * 0.010 + (v.rough || 0) * 0.05); const q = this.t * 60;
    c.position.set(this.p.x + Math.sin(q * 1.31) * S * 0.6, this.p.y + Math.sin(q * 1.97) * S, this.p.z + Math.cos(q * 1.63) * S * 0.6); c.lookAt(this.l); if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
  }
}
const wrap = a => a - 6.283185307 * Math.round(a / 6.283185307);
