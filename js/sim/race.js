// Silnik wyścigu: start, okrążenia, pozycje, tunel aerodynamiczny, zderzenia, limity toru, wyniki.
// Nie wie nic o obrazie ani o sieci. Zdarzenia dla dźwięku i interfejsu zbiera w this.events.
import { SPEC, makeCar, placeCar, stepCar, hitWall, hitCars } from './car.js';
import { ROAD, KERB } from './track.js';
import { Items } from './items.js';

export const DT = 1 / 120;
export const GRID_GAP = 8;

const newInput = () => ({ steer: 0, throttle: 0, brake: 0, boost: 0, item: 0 });

export class Race {
  /**
   * entries: [{ name, team, kind: 'player' | 'ai' | 'remote', driver?: AI }], w kolejności startowej
   * mode: 'race' (światła, okrążenia) albo 'tt' (próba czasowa, start lotny)
   */
  constructor({ track, entries, laps = 3, mode = 'race', lightsHold = 1.4, ref = null, items = false, rnd = Math.random }) {
    this.track = track; this.mode = mode; this.laps = laps; this.ref = ref; // ref: czas optymalny narastająco, do oceny ścinania
    this.t = 0; this.phase = mode === 'race' ? 'grid' : 'run'; this.goT = mode === 'race' ? 1.2 + 5 * 0.9 + lightsHold : 0;
    this.lights = 0; this.events = []; this.finishOrder = []; this.leaderDone = false; this.endT = 0; this.over = false;
    const L = track.length;
    this.cars = entries.map((e, p) => {
      const c = makeCar(p); const s = mode === 'race' ? L - 9 - p * GRID_GAP : L - (track.arc ? 190 : 260);
      placeCar(c, track, s, mode === 'race' ? (p % 2 ? -1 : 1) * this.gridSide() * 3.1 : 0, mode === 'race' ? 0 : track.arc ? 55 : 62);
      return Object.assign(c, {
        name: e.name, team: e.team, kind: e.kind, driver: e.driver || null, inp: newInput(), entry: e,
        prog: s - L, lastS: s, lap: 0, lapT0: 0, lapTimes: [], best: 0, sector: 0, secT0: 0, secs: [], lastSecs: null,
        pos: p + 1, done: false, total: 0, pen: 0, launch: mode === 'race' ? -1 : 0, pressT: -1, offT: 0, off: false, offS: 0, offAt: 0, lapValid: true, warn: 0,
        nt: new Float64Array(track.n), cut: null,
        stuck: 0, wrong: 0, topV: 0, respawn: 0, ghost: mode !== 'race', gap: 0, clean: 0,
      });
    });
    this.order = this.cars.slice(); this.items = items ? new Items(this, rnd) : null;
    this.sectorAt = [0, Math.round(track.n / 3), Math.round(track.n * 2 / 3)];
  }
  gridSide() { return 1; }
  emit(type, data) { this.events.push(Object.assign({ type, t: this.t }, data)); }
  drain() { const e = this.events; this.events = []; return e; }

  step() {
    const dt = DT, tr = this.track, cars = this.cars; this.t += dt;
    if (this.phase === 'grid') {
      const n = Math.max(0, Math.min(5, Math.floor((this.t - 1.2) / 0.9) + 1));
      if (n !== this.lights && this.t < this.goT) { this.lights = n; this.emit('light', { n }); }
      if (this.t >= this.goT) { this.phase = 'run'; this.lights = 0; this.t0 = this.goT; this.emit('go', {}); for (const c of cars) { c.lapT0 = this.goT; c.secT0 = this.goT; } }
    }
    // decyzje kierowców: każdy wypełnia tylko c.inp
    for (const c of cars) if (c.driver && c.kind !== 'remote') c.driver.drive(this, c, c.inp, dt);
    this.#tow();
    for (const c of cars) {
      if (c.kind === 'remote') continue;
      const inp = c.inp, up = c.air;
      if (this.mode === 'race' && c.launch < 0) { if (!this.#start(c, inp)) continue; }
      if (c.respawn > 0) { c.respawn -= dt; }
      if (c.hold > 0) { c.hold -= dt; if (c.hold > 0) { c.respawn = 1.2; continue; } placeCar(c, tr, c.s, c.d, 24); }
      stepCar(c, inp, tr, dt);
      if (tr.arc) this.#stunts(c, up);
      const f = c.air > 0 ? 0 : hitWall(c, tr); if (f > 1.5) { c.hit = f; this.emit('wall', { car: c, f }); }
    }
    // zderzenia
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const p = cars[i], q = cars[j]; if (p.ghost || q.ghost || p.respawn > 0 || q.respawn > 0) continue;
      if (tr.arc) { this.#contact3(p, q); continue; }
      if (Math.abs(p.x - q.x) > 6 || Math.abs(p.y - q.y) > 6) continue;
      const keepP = p.kind === 'remote' ? [p.x, p.y, p.vx, p.vy, p.r] : null, keepQ = q.kind === 'remote' ? [q.x, q.y, q.vx, q.vy, q.r] : null;
      const f = hitCars(p, q);
      if (keepP) [p.x, p.y, p.vx, p.vy, p.r] = keepP; if (keepQ) [q.x, q.y, q.vx, q.vy, q.r] = keepQ;
      if (f > 0) { tr.locate(p); tr.locate(q); if (f > 0.8) { p.hit = q.hit = f; this.emit('crash', { a: p, b: q, f }); } }
    }
    for (const c of cars) this.#progress(c, dt);
    if (this.items) this.items.step(dt);
    this.#rank();
    if (this.mode === 'race' && this.leaderDone && !this.over) {
      if (cars.every(c => c.done || c.gone) || this.t > this.endT) this.#close();
    }
  }

  /** Tor arcade: zdarzenia z lotu dla obrazu i dźwięku oraz powrót na tor po upadku. */
  #stunts(c, up) {
    if (c.pad) { this.emit('pad', { car: c }); c.pad = 0; } if (up < 0.22 && c.air >= 0.22) this.emit('air', { car: c });
    if (up > 0 && c.air === 0) { if (up > 0.22) this.emit('land', { car: c, f: c.land, air: up, tricks: c.won, flop: c.flop }); c.won = c.flop = 0; }
    if (c.fall > 0 && up > 0 && c.fall < DT * 1.5) this.emit('fall', { car: c }); if (c.fall > 0.95) this.reset(c);
  }
  /** Zderzenie na wstędze: liczy się droga i wysokość, a nie samo położenie na rozwinięciu. */
  #contact3(p, q) {
    const tr = this.track, L = tr.length, g = q.s - p.s, far = Math.abs(g) > L / 2; if (Math.abs(far ? L - Math.abs(g) : g) > 7 || Math.abs(p.d - q.d) > 6 || Math.abs(p.hz - q.hz) > 1.3 || p.fall || q.fall) return;
    const kp = p.kind === 'remote' ? [p.x, p.y, p.vx, p.vy, p.r] : null, hop = far ? (g > 0 ? -1 : 1) : 0; if (hop) tr.hop(p, -hop); // oba auta po dwóch stronach mety: liczymy w jednym układzie
    const kq = q.kind === 'remote' ? [q.x, q.y, q.vx, q.vy, q.r] : null, f = hitCars(p, q); if (hop) tr.hop(p, hop); if (kp) [p.x, p.y, p.vx, p.vy, p.r] = kp; if (kq) [q.x, q.y, q.vx, q.vy, q.r] = kq;
    if (f > 0) { tr.locate(p); tr.locate(q); if (f > 0.8) { p.hit = q.hit = f; this.emit('crash', { a: p, b: q, f }); } }
  }

  /** Start z pól: gaz trzymany od dawna = bezpieczny, spóźniony start; wciśnięty w punkt = natychmiastowy. */
  #start(c, inp) {
    if (inp.throttle > 0.5) { if (c.pressT < 0) c.pressT = this.t; } else c.pressT = -1;
    c.v = c.u = c.vx = c.vy = 0;
    if (this.phase !== 'run' || c.pressT < 0) return false;
    const early = this.goT - c.pressT, wait = early > 0.15 ? 0.24 : 0;
    if (this.t < this.goT + wait) return false;
    c.launch = this.t - this.goT; if (c.kind === 'player') this.emit('launch', { car: c, dt: c.launch, held: early > 0.15 });
    return true;
  }

  #tow() {
    const cars = this.cars, L = this.track.length;
    for (const c of cars) {
      let best = 0;
      if (!c.ghost && c.v > 25) for (const o of cars) {
        if (o === c || o.ghost || o.v < 20) continue;
        let g = o.s - c.s; if (g < -L / 2) g += L; else if (g > L / 2) g -= L;
        if (g < 4 || g > 60) continue;
        const l = Math.abs(o.d - c.d); if (l > 2.6) continue;
        const f = Math.pow(1 - (g - 4) / 56, 0.8) * (1 - l / 2.6 * 0.6); if (f > best) best = f;
      }
      c.tow += (best - c.tow) * 0.06;
      if (c.tow < 0.002) c.tow = 0;
    }
  }

  #progress(c, dt) {
    const tr = this.track, L = tr.length; let ds = c.s - c.lastS; if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
    const before = c.prog; c.prog += ds; c.lastS = c.s; c.nt[c.i] = this.t;
    if (c.v > c.topV) c.topV = c.v;
    if (c.kind === 'remote') return;
    // ułamek kroku, w którym padła linia: czasy z dokładnością do tysięcznych
    const lapB = Math.floor(before / L), lapA = Math.floor(c.prog / L);
    if (lapA > lapB && lapA > c.lap - 1 && lapA >= 0) {
      const back = (c.prog - lapA * L) / Math.max(1, ds / dt), at = this.t - back;
      if (lapA === 0) { if (this.mode === 'tt') { c.lapT0 = c.secT0 = at; c.en = 1; } c.lap = 1; c.sector = 0; c.secs = []; this.emit('line', { car: c }); }
      else if (lapA === c.lap) this.#lapDone(c, at);
    }
    // sektory
    if (c.lap > 0 && !c.done && c.sector < 2) {
      const next = this.sectorAt[c.sector + 1] * tr.ds, inLap = c.prog - (c.lap - 1) * L;
      if (inLap >= next && inLap < next + (tr.arc ? 320 : 60)) {
        const at = this.t - (inLap - next) / Math.max(1, ds / dt); c.secs.push(at - c.secT0); c.secT0 = at; c.sector++;
        this.emit('sector', { car: c, n: c.sector, time: c.secs[c.sector - 1], valid: c.lapValid });
      }
    }
    // limity toru: wszystkie koła za linią
    const out = !tr.arc && Math.abs(c.d) - 1.0 > tr.w[c.i];
    if (out && !c.off) { c.off = true; c.offS = c.prog; c.offAt = this.t; if (this.mode === 'tt' && c.lapValid && c.lap > 0) { c.lapValid = false; this.emit('invalid', { car: c }); } }
    else if (!out && c.off) { c.off = false; if (this.ref && this.mode === 'race' && !c.done && c.prog - c.offS > 12) { const a = c.cut ? c.cut.a : c.offS - 70; c.cut = { a, b: c.prog + 70, t0: c.cut ? c.cut.t0 : c.nt[tr.nodeAt(a)] }; } }
    if (c.cut && !c.off && c.prog > c.cut.b) this.#cut(c);
    // zła strona / utknięcie
    const along = c.vx * Math.cos(c.psi) + c.vy * Math.sin(c.psi);
    c.wrong = along < -3 ? c.wrong + dt : 0;
    if (this.phase === 'run' && c.launch >= 0 && !c.done) { c.stuck = c.v < 2.5 && !c.air && !(c.hold > 0) ? c.stuck + dt : 0; if (c.stuck > (c.kind === 'ai' ? 2.2 : 6)) this.reset(c); }
    if (c.wrong > 4 && c.kind === 'ai') this.reset(c);
  }

  /** Ścięcie zakrętu: jeżeli odcinek z wyjazdem (z zapasem 70 m po obu stronach) był szybszy niż optymalny przejazd po torze, jest kara. */
  #cut(c) {
    const { a, b, t0 } = c.cut; c.cut = null; if (!t0) return; const legal = this.#refT(c.prog) - this.#refT(a), took = this.t - t0;
    if (took < legal * 0.985 - 0.05) { const p = Math.min(5, Math.max(1, Math.ceil((legal - took) * 2))); c.pen += p; this.emit('penalty', { car: c, sec: p }); }
  }
  #refT(prog) { const L = this.track.length, k = Math.floor(prog / L), f = (prog - k * L) / this.track.ds, i = Math.floor(f) % this.track.n, T = this.ref; return k * T[this.track.n] + T[i] + (T[i + 1] - T[i]) * (f - Math.floor(f)); }

  #lapDone(c, at) {
    const time = at - c.lapT0; c.secs.push(at - c.secT0); c.lastSecs = c.secs; c.secs = []; c.sector = 0;
    const valid = c.lapValid; c.lapTimes.push(time); const pb = valid && (!c.best || time < c.best); if (pb) c.best = time;
    c.lapT0 = c.secT0 = at; c.lapValid = true; c.lap++; if (this.mode === 'tt') c.en = 1; // próba czasowa: każde okrążenie z pełną baterią
    this.emit('lap', { car: c, time, n: c.lap - 1, pb, valid, secs: c.lastSecs });
    if (this.mode === 'race' && !c.done && c.lap > this.laps) {
      c.done = true; c.total = at - this.goT; this.finishOrder.push(c);
      if (!this.leaderDone) { this.leaderDone = true; this.endT = this.t + 45; }
      this.emit('finish', { car: c, place: this.finishOrder.length });
    }
  }

  #rank() {
    const o = this.order;
    for (const c of o) c.rank = c.done ? 1e9 - c.total - c.pen * 0 : c.prog;
    // sortowanie przez wstawianie: kolejność zmienia się rzadko
    for (let i = 1; i < o.length; i++) { const c = o[i]; let j = i - 1; while (j >= 0 && o[j].rank < c.rank) { o[j + 1] = o[j]; j--; } o[j + 1] = c; }
    for (let i = 0; i < o.length; i++) { const c = o[i]; if (c.pos !== i + 1) { if (this.phase === 'run' && this.t > this.goT + 2 && !c.done) this.emit('pos', { car: c, from: c.pos, to: i + 1 }); c.pos = i + 1; } }
  }

  /** Powrót na tor: ta sama zasada dla każdego. Kosztuje czas: auto rusza powoli ze środka toru. */
  reset(c) {
    const K = this.track.arc, L = this.track.length, from = c.s; let s = from, skip = 0; if (K) { s = K.spawn[c.i] * this.track.ds; skip = s - from; if (skip < -L / 2) skip += L; if (skip < 8) { skip = 0; s = from; } } placeCar(c, this.track, s, 0, skip ? 0 : 9);
    if (K) { c.prog += skip; c.turbo = c.slick = c.emp = c.spin = 0; c.hold = skip ? 0.6 + skip / 70 : 0; } // przeniesienie za pętlę albo lukę nie może się opłacać: czekamy tyle, ile zajęłaby droga, i jeszcze trochę
    c.stuck = 0; c.wrong = 0; c.respawn = 1.2; c.lastS = c.s; c.cut = null; c.off = false; this.emit('reset', { car: c });
  }

  #close() {
    this.over = true; const L = this.track.length;
    for (const c of this.cars) if (!c.done) { // niedokończone: szacunek z postępu i średniej prędkości; kto wyszedł z gry, ten jest za resztą
      if (c.gone) { c.total = 1e6 - c.prog; continue; }
      const left = this.laps * L - c.prog, avg = Math.max(30, (c.prog + 9) / Math.max(1, this.t - this.goT)); c.total = this.t - this.goT + left / avg; c.est = true;
    }
    this.emit('over', {});
  }
  /** Klasyfikacja z doliczonymi karami. */
  results() {
    return this.cars.slice().sort((a, b) => (a.total + a.pen) - (b.total + b.pen)).map((c, i) => ({ car: c, place: i + 1, time: c.total + c.pen, pen: c.pen, best: c.best, laps: c.lap - 1, est: !!c.est }));
  }
}
export { SPEC, ROAD, KERB };
