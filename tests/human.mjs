// „Sztuczny człowiek”: widzi świat z opóźnieniem, ma tylko klawisze wciśnij/puść, celuje wzrokiem przed auto.
// Służy do sprawdzania, czy autem da się jechać, i czy AI rzeczywiście wygrywa z dobrym graczem.
import { Pilot } from '../js/sim/pilot.js';
import { wrapPi } from '../js/sim/track.js';
import { tyreInv, SPEC, loadAt } from '../js/sim/car.js';
export class HumanBot {
  /** tab: tabele z baseTables (d, v); delay: czas reakcji [s]; pulse: co ile sekund zmienia decyzję o klawiszach */
  constructor(tr, tab, { delay = 0.2, pulse = 0.06, steerHelp = 1, brakeHelp = false, look = 0.62, rnd = Math.random, sloppy = 0.02, boost = true, analog = false, dirty = '' } = {}) {
    Object.assign(this, { tr, tab, delay, pulse, look, rnd, sloppy, useBoost: boost, analog, dirty }); this.p = new Pilot({ steerHelp, brakeHelp }); this.hist = []; this.raw = { left: 0, right: 0, gas: 1, brake: 0, boost: 0, axis: null }; this.next = 0; this.f = 1; this.react = 0.25;
  }
  drive(race, c, inp, dt) {
    if (race.phase === 'grid') { inp.throttle = 0; return; }
    if (race.mode === 'race' && c.launch < 0) { inp.throttle = race.t >= race.goT + this.react ? 1 : 0; return; }
    const tr = this.tr, n = tr.n, K = tr.arc; this.hist.push([race.t, c.x, c.y, c.h, c.v, c.i, Math.atan2(c.vy, c.vx), c.d, c.psi]);
    while (this.hist.length > 2 && this.hist[1][0] <= race.t - this.delay) this.hist.shift();
    if (race.t >= this.next) {
      this.next = race.t + this.pulse; const [, x, y, h, v, i, chi, d0, psi0] = this.hist[0], T = this.tab;
      if (this.rnd() < 0.02) this.f = 1 + (this.rnd() + this.rnd() - 1) * this.sloppy * 2;
      // człowiek ekstrapoluje: wie, że auto przejechało już kawałek dalej
      const ex = x + Math.cos(chi) * v * this.delay, ey = y + Math.sin(chi) * v * this.delay, ei = (i + Math.round(v * this.delay / tr.ds)) % n;
      // unika aut z przodu: wybiera wolniejszą stronę albo odpuszcza
      let side = 0, block = 1e9, vb = 0; const L = tr.length; for (const o of race.cars) { if (o === c || o.ghost) continue; let g = o.s - c.s; if (g < -L / 2) g += L; else if (g > L / 2) g -= L; if (g > 0 && g < 8 + Math.max(0, v - o.v) * 1.1 && Math.abs(o.d - c.d) < 2.4 && g < block) { block = g; vb = o.v; side = o.d > 0 ? -1 : 1; } }
      this.sh = (this.sh || 0) + ((side ? side * 2.8 : 0) - (this.sh || 0)) * 0.25; const slow = block < 1e9 && v > vb && (v - vb) ** 2 / (2 * Math.max(0.4, block - 5.4)) > 9;
      // brudna jazda: 'block' zajeżdża drogę najbliższemu z tyłu, 'ram' spycha każdego, kto jedzie obok
      if (this.dirty && !side) { let q = null, b = 1e9; for (const o of race.cars) { if (o === c || o.ghost) continue; let g = c.s - o.s; if (g < -L / 2) g += L; else if (g > L / 2) g -= L; if (this.dirty === 'block' ? g > 2 && g < 32 : Math.abs(g) < 6) { if (Math.abs(g) < b) { b = Math.abs(g); q = o; } } } if (q) { const base = T.d[ei]; this.sh += (Math.max(-6, Math.min(6, q.d - base)) - this.sh) * 0.5; } }
      // power-upy: skręca po pudełko, omija plamy, używa w sensownej chwili
      let box = 0; if (race.items) { const I = race.items; if (!c.item && !(c.roll > 0)) { let m = 90, B = null; for (const b of I.boxes) { const g = I.gap(c.s, b.s), e = Math.abs(b.d - c.d); if (g > 14 && g < 80 && b.off < race.t + 0.5 && e < 4.5 && g + e * 6 < m) { m = g + e * 6; B = b; } } if (B) this.sh += (B.d - T.d[B.i] - this.sh) * 0.4; } for (const o of I.oils) { const g = I.gap(c.s, o.s); if (g > 0 && g < 45 && Math.abs(o.d - c.d) < 2.4) this.sh += (c.d > o.d ? 1 : -1) * 0.9; } this.raw.item = this.#use(race, c, I); } void box;
      const D = Math.max(12, v * this.look), j = (ei + Math.round(D / tr.ds)) % n, sj = Math.max(-tr.w[j] + 1 - T.d[j], Math.min(tr.w[j] - 1 - T.d[j], this.sh)), tx = T.px[j] - tr.ty[j] * sj, ty = T.py[j] + tr.tx[j] * sj;
      let al = wrapPi(Math.atan2(ty - ey, tx - ex) - chi), kap = 2 * Math.sin(al) / Math.hypot(tx - ex, ty - ey), A = SPEC.grip0 + SPEC.grip1 * v * v, bank = 0;
      if (K) { const rel = wrapPi(chi - psi0), de = d0 + Math.sin(rel) * v * this.delay, st = Math.max(1, Math.round(D / tr.ds)); let q = 0; for (let z = 0; z < st; z++) q += tr.k[(ei + z) % n] * (1 - z / st) * 2; kap = q / st + 2 * (T.d[j] + sj - de - D * Math.sin(rel)) / (D * D); A = SPEC.grip0 * loadAt(tr, c, v) + SPEC.grip1 * v * v; bank = 9.81 * K.bz[ei]; }
      const want = tyreInv(Math.max(-1, Math.min(1, (kap * v * v + bank) / A)));
      const err = want - this.p.s; if (this.analog) this.raw.axis = Math.sign(want) * Math.pow(Math.abs(want), 1 / 1.35); else { this.raw.left = err > 0.13 ? 1 : 0; this.raw.right = err < -0.13 ? 1 : 0; }
      const lim = T.v[(ei + Math.round(v * 0.04 / tr.ds)) % n] * this.f, over = v - lim;
      this.raw.brake = slow || over > (this.raw.brake ? -1 : 1.2) ? 1 : 0; this.raw.gas = !this.raw.brake && over < 0.5 ? 1 : 0;
      this.raw.boost = this.useBoost && this.raw.gas && Math.abs(want) < 0.25 && v > 40 && c.en > 0.15 ? 1 : 0; if (K && c.air > 0) this.raw.boost = !c.held && !c.trick && this.#airLeft(c) > SPEC.trickT * 1.25 ? 1 : 0;
    }
    this.p.step(this.raw, c, tr, null, dt, inp);
  }
  #airLeft(c) { const tr = this.tr, J = tr.arc.jumps[(tr.arc.fly[c.i] || 1) - 1]; for (let t = 0.1; t < 5; t += 0.1) { const i = tr.nodeAt(c.s + c.v * t); if (tr.arc.zone[i] !== 2 && c.z + c.vz * t - J.g * t * t / 2 <= tr.z[i]) return t; } return 0; }
  #use(race, c, I) {
    if (!c.item || c.itemT < 0.35) return 0; let ahead = 1e9, behind = 1e9, near = 0; for (const o of race.cars) { if (o === c || o.done) continue; const g = I.gap(c.s, o.s); if (g > 0) ahead = Math.min(ahead, g); else behind = Math.min(behind, -g); if (Math.abs(g) < 40) near++; } const T = this.tab, n = this.tr.n; let room = 0; while (room < 60 && T.v[(c.i + room) % n] > c.v - 2) room += 2;
    return ({ turbo: room > 40 && !c.air, tarcza: I.threat(c) < 70 || c.itemT > 6, olej: behind < 30 || c.itemT > 8, rakieta: ahead > 9 && ahead < 120, impuls: near > 1 || near && c.itemT > 3 })[c.item] ? 1 : 0;
  }
}
