// Zamienia surowe sterowanie gracza (klawisze, pad, dotyk) na te same cztery wejścia, które ma AI.
// Asysty tylko podpowiadają kierownicę i hamulec; nie zmieniają fizyki auta.
import { SPEC, tyreInv, loadAt } from './car.js';
import { wrapPi } from './track.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const LW = SPEC.a + SPEC.b;

export const STEER_HELP = [0, 0.28, 0.66];   // wyłączona, lekka, mocna

export class Pilot {
  constructor({ steerHelp = 1, brakeHelp = false } = {}) { this.steerHelp = steerHelp; this.brakeHelp = brakeHelp; this.s = 0; this.auto = 0; }
  /**
   * raw: { left, right, gas, brake, boost, axis, gasA, brakeA }; axis != null oznacza sterowanie analogowe (+ w lewo)
   * safe: tablica bezpiecznych prędkości w węzłach (dla asysty hamowania)
   */
  step(raw, c, tr, safe, dt, out) {
    const v = c.v;
    if (raw.axis != null) {
      const x = clamp(raw.axis, -1, 1), t = Math.sign(x) * Math.pow(Math.abs(x), 1.35); this.s += clamp(t - this.s, -9 * dt, 9 * dt);
    } else {
      const t = (raw.left ? 1 : 0) - (raw.right ? 1 : 0), f = clamp(v / 85, 0, 1);
      // muśnięcie klawisza daje drobną korektę, przytrzymanie szybko dochodzi do pełnego skrętu
      let rate = 7.5; if (t !== 0) rate = (5.2 - 2.7 * f) * (this.s * t < 0 ? 2.2 : 0.7 + 0.5 * Math.abs(this.s));
      this.s += clamp(t - this.s, -rate * dt, rate * dt);
    }
    let steer = this.s;
    const w = STEER_HELP[this.steerHelp];
    if (w > 0 && v > 6) { // utrzymanie kierunku drogi, tym słabsze, im mocniej skręca gracz
      const dchi = wrapPi(Math.atan2(c.vy, c.vx) - c.psi);
      if (Math.abs(dchi) < 0.9) {
        const j = (c.i + Math.round(v * 0.08 / tr.ds)) % tr.n, K = tr.arc, A = SPEC.grip0 * (K ? loadAt(tr, c, v) : 1) + SPEC.grip1 * v * v, a = clamp((tr.k[j] * v * v - 4.2 * v * Math.sin(dchi) + (K ? 9.81 * K.bz[c.i] : 0)) / A, -1, 1);
        const sa = tyreInv(a) - clamp((c.r - c.ay / Math.max(4, v)) * 0.12, -0.3, 0.3); steer = clamp(steer + w * sa * (1 - 0.75 * Math.abs(this.s)), -1, 1);
      }
    }
    out.steer = steer;
    out.throttle = clamp(raw.gasA != null ? raw.gasA : raw.gas ? 1 : 0, 0, 1);
    out.brake = clamp(raw.brakeA != null ? raw.brakeA : raw.brake ? 1 : 0, 0, 1);
    out.boost = raw.boost ? 1 : 0; out.item = raw.item ? 1 : 0;
    this.auto = 0;
    if (this.brakeHelp && safe) {
      const j = (c.i + Math.round(v * 0.12 / tr.ds)) % tr.n, over = v - safe[j];
      if (over > 0) { this.auto = clamp(over / 5, 0.12, 1); out.brake = Math.max(out.brake, this.auto); out.throttle = 0; out.boost = 0; }
      else if (over > -1.5) out.throttle = Math.min(out.throttle, 0.5);
    }
    if (out.brake > 0.05) out.throttle = Math.min(out.throttle, v < 3 ? out.throttle : 0);
    return out;
  }
}
