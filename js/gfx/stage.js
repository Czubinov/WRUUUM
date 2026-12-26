// Scena: renderer, świat toru, bolidy, efekty i dopasowanie jakości do urządzenia.
import * as THREE from '../../vendor/three.js';
import { World } from './world.js';
import { ArcadeWorld } from './arcade.js';
import { ItemsView } from './items.js';
import { Effects } from './effects.js';
import { CameraRig } from './camera.js';
import { carGeometry, wheelGeometry, carMaterials, envMap, WHEELS } from './carmodel.js';
import { carShadow } from './textures.js';
import { rgb } from './geo.js';
import { Track, GRASS, GRAVEL, SAND, KERB, TARMAC, wrapPi } from '../sim/track.js';
import { loadTrackData } from '../tracks.js';

const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), DIR = new THREE.Vector3();
const MAXCARS = 24, FR = { p: [0, 0, 0], t: [0, 0, 0], b: [0, 0, 0], n: [0, 0, 0], i: 0 }, V3 = () => new THREE.Vector3(), T3 = V3(), B3 = V3(), N3 = V3(), P3 = V3(), F3 = V3(), R3 = V3(), H3 = V3(), QA = new THREE.Quaternion(), QB = new THREE.Quaternion(), set3 = (v, a) => v.set(a[0], a[2], -a[1]);

export class Stage {
  constructor(canvas, { quality = 2 } = {}) {
    this.canvas = canvas; this.quality = quality; const R = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality > 0, powerPreference: 'high-performance', stencil: false }); R.outputColorSpace = THREE.SRGBColorSpace; R.shadowMap.enabled = quality > 0; R.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(62, 1, 0.25, 9500); this.rig = new CameraRig(this.cam); this.views = []; this.geos = new Map(); this.worlds = new Map(); this.data = new Map(); this.fx = null; this.scale = 1; this.ft = 16; this.acc = 0; this.slow = 0; this.fast = 0; this.time = 0;
    this.wheels = null; this.resize(); this.ctxLost = false; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.ctxLost = true; }); canvas.addEventListener('webglcontextrestored', () => { this.ctxLost = false; });
  }
  resize() { const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight, cap = [1, 1.5, 2][this.quality]; this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cap) * this.scale); this.renderer.setSize(w, h, false); this.cam.aspect = w / Math.max(1, h); this.cam.updateProjectionMatrix(); }
  /** Przesuwa środek kadru, gdy część ekranu zasłania panel menu. */
  shift(x, y) { this.sx = x; this.sy = y; }
  #offset(dt) { const k = 1 - Math.exp(-7 * dt); this.ox = (this.ox || 0) + ((this.sx || 0) - (this.ox || 0)) * k; this.oy = (this.oy || 0) + ((this.sy || 0) - (this.oy || 0)) * k; const c = this.cam; if (Math.abs(this.ox) + Math.abs(this.oy) < 1) { if (c.view?.enabled) c.clearViewOffset(); return; } const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight; c.setViewOffset(w, h, -this.ox, -this.oy, w, h); }
  async trackData(id) { if (!this.data.has(id)) { const { meta, geo, baked } = await loadTrackData(id); this.data.set(id, { meta, baked, track: new Track(geo, meta, baked) }); } return this.data.get(id); }

  async setTrack(id, progress = () => {}) {
    const D = await this.trackData(id); if (this.current === id) return D; const tick = async f => { progress(f); await new Promise(r => setTimeout(r)); };
    let W = this.worlds.get(id); if (!W) { W = await (D.track.arc ? ArcadeWorld : World).create(D.track, D.baked, this.quality, tick); this.worlds.set(id, W); }
    if (this.world) { this.scene.remove(this.world.group); if (this.worlds.size > (this.quality > 1 ? 3 : 1)) for (const [k, w] of this.worlds) if (k !== id) { w.dispose(); this.worlds.delete(k); } }
    this.world = W; this.current = id; this.scene.add(W.group); this.scene.fog = W.fog; if (this.env) this.env.dispose(); this.env = envMap(this.renderer, W.th);
    if (!this.mats) { this.mats = carMaterials(this.env); this.fx = new Effects(this.scene, this.quality); this.#instanced(); } this.mats.body.envMap = this.env; this.mats.body.envMapIntensity = W.th.night ? 1.25 : 0.85; this.mats.body.needsUpdate = true; this.fx.clear(); this.rig.cut(); this.rig.tv = -1; this.lastS = null; return D;
  }
  #instanced() {
    const im = (g, m, n) => { const q = new THREE.InstancedMesh(g, m, n); q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); q.frustumCulled = false; q.count = 0; this.scene.add(q); return q; };
    this.wheels = im(wheelGeometry(), this.mats.wheel, MAXCARS * 4); this.wheels.castShadow = this.quality > 0; const pg = new THREE.PlaneGeometry(6.1, 2.75); pg.rotateX(-Math.PI / 2);
    this.blobs = im(pg, new THREE.MeshBasicMaterial({ map: (() => { const t = carShadow(); t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; return t; })(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, opacity: this.quality > 0 ? 0.5 : 0.85 }), MAXCARS); this.blobs.renderOrder = 4;
    const lg = new THREE.PlaneGeometry(0.26, 0.12); lg.rotateY(-Math.PI / 2); this.tails = im(lg, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), MAXCARS); for (let i = 0; i < MAXCARS; i++) this.tails.setColorAt(i, new THREE.Color(0.2, 0, 0));
  }

  /** Pudełka, plamy, rakiety i tarcze dla wyścigu z power-upami. */
  setItems(items) { this.items?.dispose(); this.items = items ? new ItemsView(this.scene, this.fx, this.world.tr, items) : null; }
  /** Tworzy modele dla aut z wyścigu. */
  setCars(cars, { tags = true, self = null } = {}) {
    for (const v of this.views) { this.scene.remove(v.root); v.tag?.material.map?.dispose(); v.tag?.material.dispose(); } this.views = cars.map(c => this.#view(c, tags && c !== self)); this.fx?.clear(); this.renderer.compile(this.scene, this.cam);
  }
  #view(c, tag) {
    const t = c.team, no = c.entry?.no || 1, key = `${t.id}/${no}/${c.entry?.second ? 1 : 0}`; let g = this.geos.get(key); if (!g) this.geos.set(key, g = carGeometry(t, no, c.entry?.second)); const root = new THREE.Group(); root.rotation.order = 'YZX'; const body = new THREE.Mesh(g, c.ghostLook ? this.mats.ghost : this.mats.body); body.castShadow = this.quality > 0 && !c.ghostLook; body.rotation.order = 'YZX'; root.add(body); this.scene.add(root); let sp = null; if (c.ghostLook) for (const [x, y, z, w] of WHEELS) { const m = new THREE.Mesh(this.wheels.geometry, this.mats.ghost); m.position.set(x, y, z); m.scale.set(1, 1, z < 0 ? -w : w); root.add(m); }
    if (tag) { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 72; const q = cv.getContext('2d'), name = c.entry?.tag || c.name.slice(0, 3).toUpperCase(); q.font = 'italic 900 50px "Archivo", "Arial Black", Arial, sans-serif'; const w = Math.min(250, q.measureText(name).width + 44); q.fillStyle = 'rgba(14,15,19,.82)'; q.beginPath(); q.roundRect(128 - w / 2, 4, w, 62, 12); q.fill(); q.fillStyle = t.a === '#f6f5f1' ? t.b : t.a; q.fillRect(128 - w / 2 + 9, 16, 9, 38); q.fillStyle = '#fff'; q.textAlign = 'left'; q.textBaseline = 'middle'; q.fillText(name, 128 - w / 2 + 27, 38); const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false, fog: false })); sp.renderOrder = 20; sp.scale.set(2.5, 0.7, 1); sp.position.y = 2.05; root.add(sp); }
    return { c, root, body, tag: sp, spin: 0, roll: 0, pit: 0, bob: 0, em: 0, sk: 0, gear: 0 };
  }

  /** Tor arcade: położenie i obrót auta z ramki drogi, do tego pochylenie w locie, beczka i obrót po trafieniu. Zwraca dane dla kamery. */
  #pose3(v, c, alpha, dt, paused) {
    const tr = this.world.tr, L = tr.length, ds = c.s - (c.os ?? c.s), s = c.s - (ds > L / 2 ? ds - L : ds < -L / 2 ? ds + L : ds) * (1 - alpha), d = lerp(c.od ?? c.d, c.d, alpha), hz = lerp(c.ohz ?? c.hz, c.hz, alpha), a1 = wrapPi(c.h - c.psi), a = (c.oa ?? a1) + wrapPi(a1 - (c.oa ?? a1)) * alpha, o = tr.frame(s, d, 0, FR);
    set3(P3, o.p); set3(T3, o.t); set3(B3, o.b); set3(N3, o.n); F3.copy(T3).multiplyScalar(Math.cos(a)).addScaledVector(B3, Math.sin(a)); R3.crossVectors(F3, N3); (v.M0 ||= new THREE.Matrix4()).makeBasis(F3, N3, R3).setPosition(P3); P3.y += hz;
    const air = c.air > 0, gr = tr.at(tr.grade, c.i, c.q); if (!paused) { v.pa = (v.pa || 0) + ((air ? clamp((c.vz - c.v * gr) / Math.max(c.v, 12) * 0.75, -0.42, 0.3) : 0) - (v.pa || 0)) * (1 - Math.exp(-(air ? 5 : 14) * dt)); if (v.sq || v.sqv) { v.sqv = (v.sqv || 0) + (-(v.sq || 0) * 420 - (v.sqv || 0) * 24) * dt; v.sq = clamp((v.sq || 0) + v.sqv * dt, -0.09, 0.05); } }
    if (c.trick > 0) { if (!v.td) v.td = c.st > 0.02 ? -1 : c.st < -0.02 ? 1 : c.id & 1 ? 1 : -1; } else if (!air) v.td = 0; const tq = c.trick > 0 ? c.trick * c.trick * (3 - 2 * c.trick) : 0, sp = c.spin > 0 ? 1 - Math.min(1, c.spin / 0.9) : 0;
    QA.setFromRotationMatrix(v.M0); H3.set(0, 0.42, 0).applyQuaternion(QA); v.root.position.copy(P3).add(H3); if (sp) QA.multiply(QB.setFromAxisAngle(H3.set(0, 1, 0), 6.28318 * (1 - (1 - sp) ** 2))); if (v.pa) QA.multiply(QB.setFromAxisAngle(H3.set(0, 0, 1), v.pa)); if (tq) QA.multiply(QB.setFromAxisAngle(H3.set(1, 0, 0), 6.28318 * tq * v.td)); v.root.quaternion.copy(QA); v.root.position.sub(H3.set(0, 0.42, 0).applyQuaternion(QA)); v.root.updateMatrixWorld(true);
    v.hz = hz; return { s, chi: c.v > 4 ? wrapPi(Math.atan2(c.vy, c.vx) - c.psi) : a, air, i: o.i };
  }
  /** Co kamera musi wiedzieć o aucie na wstędze: kierunek ruchu, pion drogi i ewentualny przeskok przez portal. */
  #view3(v, c, q, back, intro, rough) {
    const tr = this.world.tr, W = this.view3 ||= { P: V3(), D: V3(), U: V3(), R: V3(), fwd: V3(), up: V3(), warp: null, wq: new THREE.Quaternion() }; W.P.copy(P3); W.U.copy(N3); W.D.copy(T3).multiplyScalar(Math.cos(q.chi)).addScaledVector(B3, Math.sin(q.chi));
    if (q.air) { W.D.y = 0; W.D.normalize(); W.D.y = clamp(c.vz / Math.max(10, c.v) * 0.55, -0.5, 0.4); W.D.normalize(); W.U.set(0, 1, 0).addScaledVector(W.D, -W.D.y).normalize(); } W.R.crossVectors(W.D, W.U); v.root.matrixWorld.extractBasis(W.fwd, W.up, H3);
    W.warp = null; const g = tr.arc; if (this.lastS !== null && this.lastC === c) for (const k of g.cut) { const b = (k + 1) * tr.ds - 1e-6; if (this.lastS < b && q.s >= b && q.s - this.lastS < 30) { const e = 3 * k, m = 3 * (k + 1), B = (A, j) => new THREE.Vector3(A[j], A[j + 2], -A[j + 1]), Qb = j => { const t = B(g.T, j), n = B(g.N, j); return new THREE.Quaternion().setFromRotationMatrix(M2.makeBasis(t, n, new THREE.Vector3().crossVectors(t, n))); }; W.warp = W.wq.copy(Qb(m)).multiply(Qb(e).invert()); this.onPortal?.(c); } } this.lastS = q.s; this.lastC = c;
    Object.assign(W, { x: P3.x, y: P3.y, z: P3.z, speed: c.v, boost: c.boosting, turbo: c.turbo > 0, air: q.air, rough, i: q.i, s: q.s, back, intro, pitch: 0, roll: 0, yaw: 0 }); return W;
  }
  /** Lądowanie: zawieszenie siada, spod auta lecą iskry. */
  land(c, f) { const v = this.views.find(q => q.c === c); if (!v) return; v.sqv = -Math.min(2.4, f * 0.13); if (!this.fx) return; const m = v.root.matrixWorld, n = Math.min(16, 3 + f); for (let i = 0; i < n; i++) { H3.set((Math.random() - 0.5) * 3.6, 0.06, (Math.random() - 0.5) * 1.6).applyMatrix4(m); this.fx.spark(H3.x, H3.y, H3.z, (Math.random() - 0.5) * 16, 2 + Math.random() * 5, (Math.random() - 0.5) * 16); } }

  /** Rysuje klatkę. focus: auto śledzone przez kamerę; alpha: ułamek kroku symulacji. */
  frame(dt, alpha, focus, { mode = null, back = false, showTags = true, paused = false, intro = 0 } = {}) {
    if (!this.world || this.ctxLost) return; this.time += dt; const W = this.world, tr = W.tr, A = tr.arc, fx = this.fx, views = this.views; let wi = 0, view = null; const camP = this.cam.position, tcam = (mode || this.rig.mode);
    for (let k = 0; k < views.length; k++) {
      const v = views[k], c = v.c, x = lerp(c.ox ?? c.x, c.x, alpha), y = lerp(c.oy ?? c.y, c.y, alpha), h = (c.oh ?? c.h) + wrapPi(c.h - (c.oh ?? c.h)) * alpha, zc = tr.at(tr.z, c.i, c.q), z = lerp(c.oz ?? zc, zc, alpha); const vis = c.hidden !== true; v.root.visible = vis;
      const al = Math.cos(h - c.psi), gr = tr.at(tr.grade, c.i, c.q), slope = Math.atan(gr) * al, side = Math.atan(gr) * Math.sin(h - c.psi), rough = (surfRough(c.surfL) + surfRough(c.surfR)) * 0.5 * Math.min(1, c.v / 30);
      if (!paused) { v.roll += (clamp(c.ay * 0.0010, -0.055, 0.055) - v.roll) * (1 - Math.exp(-9 * dt)); v.pit += (clamp(c.ax * 0.00055, -0.03, 0.016) - v.pit) * (1 - Math.exp(-10 * dt)); v.spin += c.u / 0.36 * dt; v.bob = rough * (Math.sin(this.time * 71 + k) * 0.026 + Math.sin(this.time * 43 + k * 2) * 0.02) + Math.sin(this.time * 58 + k) * 0.0035 * Math.min(1, c.v / 80); }
      let q3 = null; if (A) q3 = this.#pose3(v, c, alpha, dt, paused); else { v.root.position.set(x, z, -y); v.root.rotation.set(-side, h + (c.spin > 0 ? 6.28318 * (1 - Math.min(1, c.spin / 0.9) ** 2) : 0), slope); v.root.updateMatrixWorld(true); } v.body.rotation.set(v.roll, 0, v.pit); v.body.position.y = v.bob + (v.sq || 0); const X = A ? P3.x : x, Y = A ? P3.y : z, Z = A ? P3.z : -y;
      if (c === focus) view = A ? this.#view3(v, c, q3, back, intro, rough) : { x, y: z, z: -y, yaw: h, vyaw: c.v > 4 ? Math.atan2(c.vy, c.vx) : h, pitch: slope, roll: v.roll, speed: c.v, boost: c.boosting, rough, i: c.i, back, intro };
      const d2 = (X - camP.x) ** 2 + (Y - camP.y) ** 2 + (Z - camP.z) ** 2;
      if (v.tag) { const d = Math.sqrt(d2), o = showTags && c !== focus && vis ? clamp((d - 7) / 5, 0, 1) * clamp((95 - d) / 30, 0, 1) : 0; v.tag.visible = o > 0.02; v.tag.material.opacity = o; const s = clamp(d / 26, 0.8, 2.1); v.tag.scale.set(2.5 * s, 0.7 * s, 1); v.tag.position.y = 1.75 + 0.35 * s; }
      if (c.ghostLook) this.mats.ghost.opacity = 0.42 * clamp((Math.sqrt(d2) - 7) / 8, 0, 1); else if (vis) for (const [wx, wy, wz, ww, front] of WHEELS) { const L = wz < 0; E.set(0, (front ? clamp(c.wheel * 1.5, -0.5, 0.5) : 0) + (L ? Math.PI : 0), 0); Q.setFromEuler(E); M.compose(P.set(wx, wy + v.bob * 0.4, wz), Q, S1); E.set(0, 0, L ? v.spin : -v.spin); Q.setFromEuler(E); M2.compose(P.set(0, 0, 0), Q, DIR.set(1, 1, ww)); M.multiply(M2).premultiply(v.root.matrixWorld); this.wheels.setMatrixAt(wi++, M); }
      if (A) M.copy(v.M0); else M.copy(v.root.matrixWorld); M2.makeTranslation(0.1, 0.025, 0); M.multiply(M2); if (A && v.hz > 0.05) { const sh = A.zone[q3.i] === 2 ? 0 : Math.max(0, 1 - v.hz / 9); M.scale(S1.set(sh, 1, sh)); S1.set(1, 1, 1); } if (!vis || c.ghostLook) M.makeScale(0, 0, 0); this.blobs.setMatrixAt(k, M); M2.makeTranslation(-2.33, 0.36 + v.bob, 0); M.copy(v.root.matrixWorld).multiply(M2); if (!vis) M.makeScale(0, 0, 0); this.tails.setMatrixAt(k, M); const on = c.braking > 6 || (c.drive < 0.5 && c.v > 8); COL.setRGB(on ? (Math.sin(this.time * 30) > -0.2 ? 3.2 : 0.7) : 0.28, on ? 0.10 : 0, 0); this.tails.setColorAt(k, COL);
      if (!paused && vis && !c.ghostLook && d2 < 150 * 150) this.#emit(v, c, dt, X, Y, Z, h, d2, A);
    }
    this.wheels.count = wi; this.blobs.count = this.tails.count = views.length; this.wheels.instanceMatrix.needsUpdate = this.blobs.instanceMatrix.needsUpdate = this.tails.instanceMatrix.needsUpdate = true; if (this.tails.instanceColor) this.tails.instanceColor.needsUpdate = true;
    const V = view || { x: camP.x, y: camP.y, z: camP.z, yaw: 0, vyaw: 0, pitch: 0, roll: 0, speed: 0, i: 0 }; V.fw = 1 - 2 * Math.abs(this.sx || 0) / (this.canvas.clientWidth || innerWidth); V.fh = 1 - 2 * Math.abs(this.sy || 0) / (this.canvas.clientHeight || innerHeight); if (A && view) this.rig.update3(dt, V, W, mode || this.rig.mode); else this.rig.update(dt, V, W, mode || this.rig.mode); const f = view || { x: this.rig.l.x, y: this.rig.l.y, z: this.rig.l.z }; if (this.quality > 0) { if (A && view) W.shadowAt(f.x + V.D.x * 16, f.y + V.D.y * 16, f.z + V.D.z * 16); else W.shadowAt(f.x + Math.cos(V.yaw) * 22, f.y, f.z - Math.sin(V.yaw) * 22); }
    W.update(paused ? 0 : dt, this.cam.position); this.#ambient(dt, paused); const onb = mode === 'tv' || mode === 'fly' || mode === 'orbit'; if (!onb && view && !A) { const p = Math.cos(V.pitch); DIR.set(Math.cos(V.vyaw) * p, Math.sin(V.pitch), -Math.sin(V.vyaw) * p); } if (A && view && !onb) fx.update(paused ? 0 : dt, this.cam, V.speed + (V.turbo ? 22 : 0), V.D, focus?.tow || 0, V.R, V.U); else fx.update(paused ? 0 : dt, this.cam, onb ? 0 : V.speed, onb || !view ? null : DIR, focus?.tow || 0); this.items?.update(paused ? 0 : dt, this.cam, views);
    this.#offset(dt); this.renderer.render(this.scene, this.cam);
  }
  #emit(v, c, dt, X, Y, Z, h, d2, A) {
    if (A) return this.#emit3(v, c, dt, d2); const fx = this.fx, ch = Math.cos(h), sh = Math.sin(h), at = (f, r) => [X + ch * f + sh * r, Z - sh * f + ch * r], vx = c.vx, vz = -c.vy, near = d2 < 70 * 70; v.em += dt;
    const slide = (Math.abs(c.slipR) > 1.02 || c.slick > 0) && c.v > 9, lock = c.braking > 34 && c.v > 14, off = l => { const s = l ? c.surfL : c.surfR; return s === GRASS || s === GRAVEL || s === SAND; };
    if (v.em > 0.028) { v.em = 0; const th = this.world.th;
      if (slide && !off(true)) for (const r of [-0.78, 0.78]) { const [a, b] = at(-1.66, r); fx.smoke(a, Y + 0.12, b, vx * 0.25, vz * 0.25, '#eef0f2', 0.26, 0.4); }
      if (lock && Math.random() < 0.35) for (const r of [-0.8, 0.8]) { const [a, b] = at(1.7, r); fx.smoke(a, Y + 0.1, b, vx * 0.3, vz * 0.3, '#e9ecef', 0.15, 0.3, 0.6); }
      if (c.v > 7) for (const l of [true, false]) if (off(l)) { const s = l ? c.surfL : c.surfR, col = s === GRASS ? (th.night ? '#7a6a4a' : '#9aa06a') : s === GRAVEL ? th.gravel : th.sand; for (const f of [1.7, -1.7]) { const [a, b] = at(f, l ? -0.8 : 0.8); fx.dust(a, Y + 0.15, b, vx, vz, col); if (near && Math.random() < 0.5) fx.chip(a, Y + 0.15, b, vx, vz, s === GRASS ? '#4d7a34' : col); } }
      const bottom = c.v > 80 && Math.random() < 0.05 + (c.v - 80) * 0.006, kerb = (c.surfL === KERB || c.surfR === KERB) && c.v > 52 && Math.random() < 0.35; if (bottom || kerb) for (let i = 0; i < 5; i++) { const [a, b] = at(-1.9, (Math.random() - 0.5) * 0.7); fx.spark(a, Y + 0.05, b, vx * 0.55 + (Math.random() - 0.5) * 5, 0.8 + Math.random() * 3.4, vz * 0.55 + (Math.random() - 0.5) * 5); }
    }
    const ms = Math.abs(c.slipR) > 0.94 && c.v > 9 ? Math.min(0.5, (Math.abs(c.slipR) - 0.86) * 0.9) : 0, mb = c.braking > 32 && c.v > 10 ? 0.3 : 0; if (near && !off(true) && !off(false)) { const nx = sh, nz = ch; if (ms) for (const r of [-0.78, 0.78]) { const [a, b] = at(-1.66, r); fx.mark(c.id * 4 + (r > 0 ? 1 : 0), a, Y, b, nx, nz, 0.19, ms); } if (mb) for (const r of [-0.8, 0.8]) { const [a, b] = at(1.76, r); fx.mark(c.id * 4 + (r > 0 ? 3 : 2), a, Y, b, nx, nz, 0.15, mb); } }
    if (c.emp > 0 && Math.random() < 0.6) { const [a, b] = at((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 1.6); fx.spark(a, Y + 0.4 + Math.random() * 0.6, b, vx + (Math.random() - 0.5) * 9, Math.random() * 6, vz + (Math.random() - 0.5) * 9); }
    if (c.boosting || c.turbo > 0) { const [a, b] = at(-2.5, 0), f = 0.8 + Math.random() * 0.5; fx.flare(a, Y + 0.38, b, 0.55 * f, [0.5, 0.75, 2.2], 0.9); fx.flare(a - ch * 0.35, Y + 0.38, b + sh * 0.35, 0.34 * f, [2.2, 1.6, 2.4], 0.9); } else if (v.pop > 0) { v.pop -= dt; const [a, b] = at(-2.5, 0); fx.flare(a, Y + 0.38, b, 0.34 + Math.random() * 0.2, [2.6, 1.1, 0.3], 0.8); }
  }
  /** Efekty na wstędze: położenia liczone z macierzy auta, więc działają też do góry nogami. */
  #emit3(v, c, dt, d2) {
    const fx = this.fx, m = v.root.matrixWorld, at = (f, r, u) => H3.set(f, u, r).applyMatrix4(m), vx = T3.x * c.v, vz = T3.z * c.v, near = d2 < 70 * 70, th = this.world.th; v.em += dt; const slide = !c.air && (Math.abs(c.slipR) > 1.02 && c.v > 9 || c.slick > 0), lock = c.braking > 34 && c.v > 14;
    if (v.em > 0.028) { v.em = 0; if (slide) for (const r of [-0.78, 0.78]) { const p = at(-1.66, r, 0.12); fx.smoke(p.x, p.y, p.z, vx * 0.25, vz * 0.25, c.slick > 0 ? '#6a5a8a' : '#eef0f2', 0.26, 0.4); } if (lock && Math.random() < 0.35) for (const r of [-0.8, 0.8]) { const p = at(1.7, r, 0.1); fx.smoke(p.x, p.y, p.z, vx * 0.3, vz * 0.3, '#e9ecef', 0.15, 0.3, 0.6); } if (c.emp > 0) for (let i = 0; i < 2; i++) { const p = at((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 1.6, 0.3 + Math.random() * 0.7); fx.spark(p.x, p.y, p.z, vx + (Math.random() - 0.5) * 9, Math.random() * 6, vz + (Math.random() - 0.5) * 9); }
      const comp = !c.air && this.world.tr.arc.kn[c.i] * c.v * c.v > 34; if (!c.air && c.v > 50 && (comp ? Math.random() < 0.5 : Math.random() < 0.05)) for (let i = 0; i < 4; i++) { const p = at(-1.9, (Math.random() - 0.5) * 0.7, 0.05); fx.spark(p.x, p.y, p.z, vx * 0.6 + N3.x * 3 + (Math.random() - 0.5) * 5, T3.y * c.v * 0.6 + N3.y * 3 + (Math.random() - 0.5) * 3, vz * 0.6 + N3.z * 3 + (Math.random() - 0.5) * 5); } if (th.trail && c.v > 45 && near) { const p = at(-2.2, (Math.random() - 0.5) * 1.2, 0.2); fx.spawn({ k: 1, x: p.x, y: p.y, z: p.z, vx: vx * 0.1, vy: 0, vz: vz * 0.1, s: 0.05, life: 0.35, c: rgb(th.trail), a: 1, len: 0.02 }); } }
    const ms = c.air ? 0 : Math.abs(c.slipR) > 0.94 && c.v > 9 ? Math.min(0.5, (Math.abs(c.slipR) - 0.86) * 0.9) : 0, mb = !c.air && c.braking > 32 && c.v > 10 ? 0.3 : 0; if (near && (ms || mb)) { const e = m.elements, rx = e[8], ry = e[9], rz = e[10]; if (ms) for (const r of [-0.78, 0.78]) { const p = at(-1.66, r, 0.02); fx.mark(c.id * 4 + (r > 0 ? 1 : 0), p.x, p.y, p.z, rx, rz, 0.19, ms, ry, 0); } if (mb) for (const r of [-0.8, 0.8]) { const p = at(1.76, r, 0.02); fx.mark(c.id * 4 + (r > 0 ? 3 : 2), p.x, p.y, p.z, rx, rz, 0.15, mb, ry, 0); } }
    if (c.boosting || c.turbo > 0) { const t = c.turbo > 0, f = (t ? 1.15 : 0.8) + Math.random() * 0.5; for (const [x, s, col] of [[-2.5, 0.55, t ? [2.6, 1.2, 0.3] : [0.5, 0.75, 2.2]], [-2.85, 0.36, t ? [2.8, 2.2, 0.8] : [2.2, 1.6, 2.4]], ...(t ? [[-3.3, 0.24, [2.6, 0.7, 0.2]]] : [])]) { const p = at(x, 0, 0.38); fx.flare(p.x, p.y, p.z, s * f, col, 0.9); } } else if (v.pop > 0) { v.pop -= dt; const p = at(-2.5, 0, 0.38); fx.flare(p.x, p.y, p.z, 0.34 + Math.random() * 0.2, [2.6, 1.1, 0.3], 0.8); }
  }
  pop(c) { const v = this.views.find(q => q.c === c); if (v) v.pop = 0.07; }
  crash3(c, f) { const v = this.views.find(q => q.c === c); if (!v || !this.fx) return; const n = Math.min(26, 6 + f * 2); for (let i = 0; i < n; i++) { H3.set((Math.random() - 0.5) * 4, 0.3, (Math.random() - 0.5) * 2).applyMatrix4(v.root.matrixWorld); this.fx.spark(H3.x, H3.y, H3.z, (Math.random() - 0.5) * 18, (Math.random() - 0.2) * 9, (Math.random() - 0.5) * 18); } }
  crash(x, y, z, vx, vy, f) { if (!this.fx) return; const n = Math.min(26, 6 + f * 2); for (let i = 0; i < n; i++) this.fx.spark(x, z + 0.4, -y, vx * 0.4 + (Math.random() - 0.5) * 14, 1 + Math.random() * 6, -vy * 0.4 + (Math.random() - 0.5) * 14); for (let i = 0; i < 4; i++) this.fx.smoke(x, z + 0.3, -y, vx * 0.2, -vy * 0.2, '#dfe2e6', 0.3, 0.5); }
  #ambient(dt, paused) {
    if (paused) return; const C = this.cam.position, t = this.world.tr.meta.theme; this.pet = (this.pet || 0) + dt; if (t === 'sakura' && this.pet > (this.quality > 1 ? 0.07 : 0.16)) { this.pet = 0; const d = this.cam.getWorldDirection(DIR), a = 8 + Math.random() * 38, s = (Math.random() - 0.5) * 40; this.fx.petal(C.x + d.x * a - d.z * s, C.y + 2 + Math.random() * 7, C.z + d.z * a + d.x * s, Math.random() < 0.5 ? '#ffc4d6' : '#ff9fbd'); }
    if (this.party > 0) { this.party -= dt; if (Math.random() < 0.7) { const d = this.cam.getWorldDirection(DIR), a = 5 + Math.random() * 10, s = (Math.random() - 0.5) * 14; this.fx.confetti(C.x + d.x * a - d.z * s, C.y + 2.5 + Math.random() * 2.5, C.z + d.z * a + d.x * s); } if (this.world.th.night && Math.random() < dt * 2.6) { const d = this.cam.getWorldDirection(DIR), a = 130 + Math.random() * 120, s = (Math.random() - 0.5) * 220; this.fx.firework(C.x + d.x * a - d.z * s, C.y + 60 + Math.random() * 45, C.z + d.z * a + d.x * s); } }
  }
  /** Rozdzielczość rośnie i maleje razem z możliwościami urządzenia. Gdy zmniejszanie nic nie daje (np. tryb 30 kl./s), wraca pełna. */
  adapt(ms) {
    this.ft += (ms - this.ft) * 0.05; if (this.locked) return; if (this.ft > 21) { this.slow += ms; this.fast = 0; } else if (this.ft < 13.5) { this.fast += ms; this.slow = 0; } else this.slow = this.fast = 0;
    if (this.slow > 1600 && this.scale > 0.55) { if (this.was && this.ft > this.was * 0.93) this.useless = (this.useless || 0) + 1; else this.useless = 0; this.slow = 0; if (this.useless >= 2 && this.ft < 40) { this.scale = 1; this.locked = true; } else { this.was = this.ft; this.scale = Math.max(0.55, this.scale * 0.85); } this.resize(); }
    else if (this.fast > 6000 && this.scale < 1) { this.scale = Math.min(1, this.scale * 1.08); this.fast = 0; this.was = 0; this.resize(); }
  }
}
const COL = new THREE.Color();
const surfRough = s => s === GRASS ? 0.75 : s === GRAVEL ? 1 : s === SAND ? 0.85 : s === KERB ? 0.6 : 0;
