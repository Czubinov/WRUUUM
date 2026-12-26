// Podpowiedź na asfalcie: strzałki wzdłuż dobrej linii. Zielone = gaz, żółte = na granicy, czerwone = hamuj.
import * as THREE from '../../vendor/three.js';
import { Geo } from './geo.js';
const N = 40, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), O = { p: [0, 0, 0], t: [0, 0, 0], b: [0, 0, 0], n: [0, 0, 0] };
export class Guide {
  constructor(scene) {
    const g = new Geo(), w = 1.05, t = 0.85, l = 1.35; for (const s of [1, -1]) { const a = [l, 0, 0], b = [l - t * 1.5, 0, 0], c = [-l * 0.2, 0, s * w], d = [-l * 0.2 - t * 1.5, 0, s * w]; s > 0 ? g.quad(b, d, c, a, '#ffffff') : g.quad(a, c, d, b, '#ffffff'); }
    this.m = new THREE.InstancedMesh(g.build(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, side: THREE.DoubleSide }), N); this.m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.m.frustumCulled = false; this.m.renderOrder = 5; for (let i = 0; i < N; i++) this.m.setColorAt(i, C.set(0xffffff)); this.m.visible = false; scene.add(this.m);
  }
  /** mode: 'off' | 'brake' | 'full'; ref: { a: odchylenie, v: bezpieczna prędkość } */
  update(tr, ref, c, mode) {
    this.m.visible = mode !== 'off' && !!ref; if (!this.m.visible) return; const n = tr.n, GAP = 4, i0 = Math.ceil((c.i + 5) / GAP) * GAP; let k = 0;
    for (let q = 0; q < N; q++) {
      const i = (i0 + q * GAP) % n, over = c.v / Math.max(8, ref.v[i]), hot = over > 1.015 ? 2 : over > 0.94 ? 1 : 0; if (mode === 'brake' && !hot) continue; if (tr.arc) { if (tr.arc.zone[i] === 2) continue; const f = Math.min(1, q / 3) * Math.min(1, (N - q) / 8), a = Math.atan2(ref.a[(i + 1) % n] - ref.a[i], tr.ds); tr.frame(i * tr.ds, ref.a[i], 0, O); X.set(O.t[0], O.t[2], -O.t[1]).multiplyScalar(Math.cos(a)).addScaledVector(Z.set(O.b[0], O.b[2], -O.b[1]), Math.sin(a)); Y.set(O.n[0], O.n[2], -O.n[1]); Z.crossVectors(X, Y); M.makeBasis(X, Y, Z).setPosition(O.p[0] + Y.x * 0.04, O.p[2] + Y.y * 0.04, -O.p[1] + Y.z * 0.04).scale(S.set(1, 1, 0.55 + 0.45 * f)); this.m.setMatrixAt(k, M); if (hot === 2) C.setRGB(0.95, 0.05, 0.03); else if (hot === 1) C.setRGB(1, 0.62, 0.02); else C.setRGB(0.25, 0.85, 0.35); this.m.setColorAt(k++, C); continue; } const d = ref.a[i], x = tr.x[i] - tr.ty[i] * d, y = tr.y[i] + tr.tx[i] * d, j = (i + 1) % n, d2 = ref.a[j], yaw = Math.atan2(tr.y[j] + tr.tx[j] * d2 - y, tr.x[j] - tr.ty[j] * d2 - x), f = Math.min(1, q / 3) * Math.min(1, (N - q) / 8), s = 0.55 + 0.45 * f;
      M.compose(P.set(x, tr.z[i] + 0.03, -y), Q.setFromAxisAngle(UP, yaw), S.set(1, 1, s)); this.m.setMatrixAt(k, M); if (hot === 2) C.setRGB(0.95, 0.05, 0.03); else if (hot === 1) C.setRGB(1, 0.62, 0.02); else C.setRGB(0.25, 0.85, 0.35); this.m.setColorAt(k++, C);
    }
    this.m.count = k; this.m.instanceMatrix.needsUpdate = true; this.m.instanceColor.needsUpdate = true;
  }
}
