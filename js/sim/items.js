// Power-upy: pudełka na torze, losowanie, użycie i skutki. Jedne zasady dla gracza, AI i rywali online.
// Losowanie zależy tylko od pozycji w wyścigu (tył stawki częściej dostaje turbo i rakietę), nigdy od tego, kto prowadzi auto.
// Online każdy rozstrzyga trafienia we WŁASNE auto; cudze użycia przychodzą jako zdarzenia (patrz remote()).

export const KINDS = ['turbo', 'tarcza', 'olej', 'rakieta', 'impuls'];
export const NAMES = { turbo: 'Turbo', tarcza: 'Tarcza', olej: 'Olej', rakieta: 'Rakieta', impuls: 'Impuls' };
export const RULES = Object.freeze({
  back: 1.8, roll: 0.6,                       // pudełko wraca po [s], losowanie trwa [s]
  turboT: 1.7, shieldT: 7,                    // czas turbo i tarczy [s]
  oilT: 22, oilHit: 1.0, oilHits: 3,          // jak długo leży plama, jak długo ślizga, ile aut złapie
  rocketDv: 38, rocketT: 5.5, reach: 160,     // przewaga prędkości rakiety, czas życia, zasięg szukania celu [m]
  hitT: 0.9, hitV: 0.5, safeT: 2.6,           // obrót po trafieniu [s], zostaje część prędkości, potem chwila ochrony
  pulseR: 45, pulseT: 1.2, pulseE: 0.15,      // promień impulsu [m], na ile gasi silnik [s], ile zabiera baterii
});

/** Rzędy pudełek na torze klasycznym: co ok. 700 m, na prostych. */
function autoRows(tr) {
  const out = [], n = tr.n, calm = i => { for (let j = -20; j <= 30; j += 5) if (Math.abs(tr.k[(i + j + n) % n]) > 1 / 260) return false; return true; }; let last = -1e9;
  for (let s = 260; s < tr.length - 240; s += 20) if (s - last > 620 && calm(tr.nodeAt(s))) { out.push(s); last = s; } return out;
}

export class Items {
  constructor(race, rnd = Math.random) {
    this.race = race; this.tr = race.track; this.rnd = rnd; this.boxes = []; this.oils = []; this.rockets = []; this.pulses = []; this.seq = 0; this.out = []; const tr = this.tr;
    for (const s of tr.arc ? tr.arc.rows : autoRows(tr)) { const i = tr.nodeAt(s); for (const [ds, F] of [[0, [-0.69, -0.23, 0.23, 0.69]], [11, [-0.46, 0, 0.46]]]) for (const f of F) this.boxes.push({ s: (s + ds) % tr.length, i: tr.nodeAt(s + ds), d: f * (tr.w[i] - 0.7), off: 0 }); }
    for (const c of race.cars) Object.assign(c, { item: null, itemT: 0, roll: 0, next: null, itemHeld: false, shield: 0, safe: 0 });
  }
  /** Odległość wzdłuż toru od a do b, ze znakiem. */
  gap(a, b) { const L = this.tr.length; let g = b - a; if (g < -L / 2) g += L; else if (g > L / 2) g -= L; return g; }

  step(dt) {
    const R = this.race, t = R.t, cars = R.cars; if (R.phase !== 'run') return;
    for (const c of cars) {
      if (c.shield > 0) c.shield -= dt; if (c.safe > 0) c.safe -= dt; if (c.kind === 'remote') continue;
      if (c.roll > 0) { c.roll -= dt; if (c.roll <= 0) { c.item = c.next; c.itemT = 0; R.emit('item', { car: c, item: c.item }); } } else if (c.item) c.itemT += dt;
      const press = !!c.inp.item && !c.itemHeld; c.itemHeld = !!c.inp.item; if (press && c.item && !c.fall && !c.done) this.use(c);
    }
    for (const b of this.boxes) if (b.off <= t) for (const c of cars) if (!c.gone && !c.fall && c.hz < 1.8 && Math.abs(c.d - b.d) < 1.65 && Math.abs(this.gap(b.s, c.s)) < 2.4) { this.#take(b, c); break; }
    this.#oils(t); this.#rockets(dt, t); if (this.pulses.length && t - this.pulses[0].t > 1) this.pulses.shift();
  }
  #take(b, c) { b.off = this.race.t + RULES.back; this.race.emit('box', { car: c, box: b }); if (c.kind === 'remote' || c.item || c.roll > 0 || c.done) return; c.next = this.draw(c); c.roll = RULES.roll; }
  /** f: 0 = lider, 1 = ostatni. */
  weights(f, first) { return { turbo: 1 + 1.2 * f, tarcza: 1.3 - 0.9 * f, olej: 1.35 - 1.2 * f, rakieta: first ? 0 : 0.45 + 1.0 * f, impuls: 0.35 + 0.8 * f }; }
  draw(c) { const N = this.race.cars.length, W = this.weights(N > 1 ? (c.pos - 1) / (N - 1) : 0, c.pos === 1 || N === 1); let r = this.rnd() * KINDS.reduce((a, k) => a + W[k], 0); for (const k of KINDS) { r -= W[k]; if (r <= 0) return k; } return 'turbo'; }

  use(c) { const k = c.item; c.item = null; this.fire(k, c, { id: ++this.seq, s: c.s, d: c.d, v: c.v }, true); }
  /** Skutek użycia. local = użyło go auto liczone na tym komputerze (trzeba powiadomić innych). */
  fire(k, c, e, local) {
    const R = this.race, tr = this.tr, t = R.t, G = RULES; if (local) this.out.push({ id: e.id, k, c, s: e.s, d: e.d, v: e.v, t }); R.emit('use', { car: c, item: k });
    if (k === 'turbo') { if (local) c.turbo = Math.max(c.turbo, G.turboT); } else if (k === 'tarcza') c.shield = G.shieldT;
    else if (k === 'olej') { let s = e.s - 5; if (s < 0) s += tr.length; const i = tr.nodeAt(s); if (tr.arc && tr.arc.zone[i] === 2) s = tr.arc.jumps.find(J => J.land > s && J.lip < s)?.lip - 4 || s; this.oils.push({ id: e.id, s, i: tr.nodeAt(s), d: Math.max(-tr.w[i] + 1.4, Math.min(tr.w[i] - 1.4, e.d)), t, own: c, hits: 0 }); if (this.oils.length > 24) this.oils.shift(); }
    else if (k === 'rakieta') this.rockets.push({ id: e.id, s: (e.s + 5) % tr.length, d: e.d, h: c.hz || 0, v: Math.min(128, Math.max(88, e.v + G.rocketDv)), t, own: c, tgt: null });
    else if (k === 'impuls') { this.pulses.push({ id: e.id, own: c, s: e.s, d: e.d, t }); for (const o of R.cars) if (o !== c && !o.gone && Math.abs(this.gap(e.s, o.s)) < G.pulseR) this.#zap(o, c); }
  }
  /** Użycie zgłoszone przez innego gracza. */
  remote(k, c, e) { if (KINDS.includes(k)) this.fire(k, c, e, false); }

  #guarded(c) { if (c.shield > 0) { c.shield = 0; c.safe = 0.8; this.race.emit('block', { car: c }); return true; } return c.safe > 0 || c.done || c.fall > 0; }
  #zap(c, by) { if (c.kind === 'remote' || this.#guarded(c)) return; c.emp = RULES.pulseT; c.turbo = 0; c.en = Math.max(0, c.en - RULES.pulseE); c.safe = RULES.pulseT + 0.8; this.race.emit('zap', { car: c, by }); }
  #strike(c, by) { if (c.kind === 'remote' || this.#guarded(c)) return; const f = c.air > 0 ? 0.88 : RULES.hitV; c.vx *= f; c.vy *= f; c.v *= f; c.u *= f; c.spin = RULES.hitT; c.turbo = 0; c.safe = RULES.safeT; this.race.emit('hit', { car: c, by }); }

  #oils(t) {
    for (let k = this.oils.length - 1; k >= 0; k--) { const o = this.oils[k]; if (t - o.t > RULES.oilT || o.hits >= RULES.oilHits) { this.oils.splice(k, 1); continue; }
      for (const c of this.race.cars) { if (c.air > 0 || c.slick > 0 || c === o.own && t - o.t < 1.5 || Math.abs(c.d - o.d) > 2.0 || Math.abs(this.gap(o.s, c.s)) > 2.2) continue; if (c.kind === 'remote') { if (o.last !== c) { o.last = c; o.hits++; } continue; } if (c.shield > 0 || c.safe > 0) continue; c.slick = RULES.oilHit; c.r += c.d > o.d ? 0.45 : -0.45; o.hits++; this.race.emit('slip', { car: c, by: o.own }); } }
  }
  /** Rakieta leci drogą, szuka najbliższego auta z przodu i skręca w jego stronę. */
  #rockets(dt, t) {
    const tr = this.tr, L = tr.length; for (let k = this.rockets.length - 1; k >= 0; k--) {
      const r = this.rockets[k]; let best = RULES.reach, T = null; for (const c of this.race.cars) { if (c === r.own || c.gone || c.done) continue; const g = this.gap(r.s, c.s); if (g > -2 && g < best) { best = g; T = c; } } r.tgt = T; const i = tr.nodeAt(r.s), lim = tr.w[i] - 0.6, want = T && best < 75 ? T.d : Math.max(-lim, Math.min(lim, r.d)) * 0.6, md = 13 * dt; r.d += Math.max(-md, Math.min(md, want - r.d)); const wh = T && best < 45 ? T.hz : 0; r.h += Math.max(-14 * dt, Math.min(14 * dt, wh - r.h)); r.s = (r.s + r.v * dt) % L;
      let gone = t - r.t > RULES.rocketT; for (const c of this.race.cars) { if (c === r.own && t - r.t < 1 || c.gone) continue; if (Math.abs(this.gap(r.s, c.s)) < 2.9 && Math.abs(r.d - c.d) < 1.7 && Math.abs(r.h - c.hz) < 1.7) { gone = true; this.race.emit('boom', { car: c, s: r.s, d: r.d, h: r.h }); this.#strike(c, r.own); break; } } if (gone) this.rockets.splice(k, 1);
    }
  }
  /** Najbliższa rakieta lecąca w to auto: odległość w metrach albo Infinity. */
  threat(c) { let m = Infinity; for (const r of this.rockets) if (r.tgt === c) m = Math.min(m, this.gap(r.s, c.s)); return m; }
}
