// Sesja jazdy: łączy symulację, obraz, dźwięk i interfejs. Symulacja chodzi stałym krokiem 120 Hz.
import { Race, DT } from './sim/race.js';
import { AI, LEVELS, baseTables } from './sim/ai.js';
import { Pilot } from './sim/pilot.js';
import { makeCar, placeCar } from './sim/car.js';
import { rng } from './sim/rng.js';
import { FIELD, teamById } from './teams.js';
import { TRACKS } from './tracks.js';
import { Guide } from './gfx/guide.js';
import { CAMS } from './gfx/camera.js';
import { gearOf } from './audio/sound.js';
import { ITEM_ICONS, ITEM_COLORS } from './ui/icons.js';
import { store, fmt, gap, num, packGhost, unpackGhost, GHOST_DT } from './store.js';

const ease = t => t * t * (3 - 2 * t);
const wrap = a => a - 6.283185307 * Math.round(a / 6.283185307);
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

/** Czas optymalny narastająco: podstawa oceny ścięć, wskazówek i duchów. */
export function refTimes(tr, b) { const n = tr.n, T = new Float64Array(n + 1); for (let i = 0; i < n; i++) T[i + 1] = T[i] + tr.ds * 2 / (b.p[i] + b.p[(i + 1) % n]); const k = b.T / T[n]; for (let i = 0; i <= n; i++) T[i] *= k; return T; }

export class Game {
  constructor({ stage, input, sound, hud, ui }) {
    Object.assign(this, { stage, input, sound, hud, ui }); this.state = 'menu'; this.acc = 0; this.last = 0; this.speed = 1; this.race = null; this.me = null; this.raw = input.raw; this.net = null; this.frames = 0;
    input.on = { up: () => ui.cur && ui.nav(-1), down: () => ui.cur && ui.nav(1), ok: () => { if (ui.cur) { const b = document.activeElement; b && b !== document.body ? b.click() : ui.nav(1); } }, esc: () => ui.escape(), camera: () => this.nextCamera(), reset: () => { if (this.state === 'run' && this.me && !this.me.done && this.me.launch >= 0) this.race.reset(this.me); }, pause: () => { if (this.state === 'run') this.pause(); else if (this.state === 'pause') this.ui.resume(); }, full: () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen?.())?.catch?.(() => {}); }, mute: () => { store.set.mute = !store.set.mute; store.save(); sound.volumes(); } };
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (this.state === 'run' && !this.net) this.pause(); this.sound.silence(); if (!this.net) this.sound.ctx?.suspend?.().catch(() => {}); } else this.sound.ctx?.resume?.().catch(() => {}); this.last = 0; }); requestAnimationFrame(t => this.#loop(t)); setInterval(() => this.#behind(), 200);
  }

  /** Jak daleko od kamery wzdłuż drogi (tor arcade) albo w linii prostej. */
  #far(c) { const f = this.focus, tr = this.D.track; if (!f || !c) return 1e9; if (tr.arc) { const g = Math.abs(c.s - f.s); return Math.min(g, tr.length - g); } return Math.hypot(c.x - f.x, c.y - f.y); }
  #entry(f, over = {}) { return { name: f.name, tag: f.tag, no: f.no, second: f.second, team: f.team, kind: 'ai', ...over }; }
  /** Stawka: gracz w wybranych barwach, reszta to AI ustawiona od najmocniejszego. */
  #field(D, cfg, rnd) {
    const t = teamById(cfg.team), all = FIELD.filter(f => f.team !== t || f.second), n = cfg.rivals, L = LEVELS[cfg.level], ai = all.slice(0, n).map((f, i) => this.#entry(f, { driver: new AI(D.track, D.baked, L, { rnd, rank: n > 1 ? i / (n - 1) : 0 }) })); if (cfg.order) { const pos = cfg.order; ai.sort((a, b) => (pos[a.tag] ?? 99) - (pos[b.tag] ?? 99)); }
    const mine = t.drivers[0], me = { name: cfg.nick || 'Ty', tag: (cfg.nick || 'TY').slice(0, 3).toUpperCase(), no: mine[2], team: t, kind: 'player' }; const at = cfg.gridPos ?? (cfg.grid === 'pole' ? 0 : cfg.grid === 'mid' ? Math.floor(n / 2) : n); ai.splice(at, 0, me); return ai;
  }

  /** Tło menu: wyścig AI pokazywany kamerami telewizyjnymi. */
  async attract(id) {
    const tok = this.tok = Symbol(); const D = await this.stage.setTrack(id, f => { if (this.tok === tok) this.ui.progress(f); }); if (this.tok !== tok) return; const rnd = rng(Date.now() >>> 0), list = FIELD.slice().sort(() => rnd() - 0.5).slice(0, 8);
    this.race = new Race({ track: D.track, laps: 999, entries: list.map((f, i) => this.#entry(f, { driver: new AI(D.track, D.baked, LEVELS[3], { rnd, rank: i / 8 }) })), ref: null }); this.D = D; this.me = null; this.net = null; const r = this.race; r.goT = 0.5; for (let i = 0; i < 120 * 14; i++) r.step(); r.drain(); this.focus = r.order[2]; this.stage.setItems(null); this.input.items = false; this.stage.setCars(r.cars, { tags: false }); this.state = 'menu'; this.hud.hide(); this.input.active = false; this.input.layout(); this.stage.rig.cut(); this.swap = 0; this.ui.progress(null); if (this.guide) this.guide.m.visible = false;
  }

  async start(cfg) {
    this.cfg = cfg; this.tok = null; this.state = 'load'; this.sound.start(); this.sound.tune(false); this.ui.loading(TRACKS[cfg.track], 0); const D = this.D = await this.stage.setTrack(cfg.track, f => this.ui.loading(TRACKS[cfg.track], f)); this.ref = refTimes(D.track, D.baked);
    this.human = { ...D.baked, d: D.baked.a }; this.safe = baseTables(D.track, this.human, 0.86, 0.94); this.guide ||= new Guide(this.stage.scene); this.#begin(); this.ui.loading(null);
  }
  #begin() {
    const { cfg, D } = this, S = store.set, rnd = rng((Date.now() ^ (Math.random() * 1e9)) >>> 0), tt = cfg.mode === 'tt'; let entries = tt ? this.#field(D, { ...cfg, rivals: 0, grid: 'pole' }, rnd) : cfg.net ? cfg.net.entries(D, rnd, (f, o) => this.#entry(f, o)) : this.#field(D, cfg, rnd);
    const race = this.race = new Race({ track: D.track, entries, laps: cfg.laps, mode: tt ? 'tt' : 'race', ref: this.ref, lightsHold: 0.5 + rnd() * 1.9, items: !!cfg.items && !tt, rnd }); this.me = race.cars.find(c => c.kind === 'player'); this.net = cfg.net || null; this.net?.begin(race, this.me, this);
    this.pilot = new Pilot({ steerHelp: S.steerHelp ?? (this.input.touch ? 2 : 1), brakeHelp: S.brakeHelp ?? this.input.touch }); const safe = this.safe; this.brakeV = baseTables(D.track, this.human, 0.78, 0.9).v;
    const human = { drive: (r, c, inp, dt) => { const w = this.raw; if (r.phase === 'grid' || c.launch < 0) { inp.throttle = w.gasA ?? w.gas; inp.brake = 0; inp.steer = 0; inp.boost = 0; inp.item = 0; if (r.phase === 'run' && this.input.lastKind === 'touch' && r.t > r.goT + 0.3) inp.throttle = 1; return; } this.pilot.step(w, c, D.track, this.brakeV, dt, inp); } };
    if (this.me) { this.me.driver = cfg.watch ? new AI(D.track, D.baked, LEVELS[cfg.level], { rnd }) : human; if (cfg.watch) this.me.kind = 'ai'; } this.focus = this.me || race.cars[0]; this.bestSec = [1e9, 1e9, 1e9]; this.mySec = [1e9, 1e9, 1e9]; this.bestNodes = null; this.top = 1e9; this.shown = 0; this.over = false; this.rec = []; this.recT = 0; this.ghost = null; this.speed = 1; this.finishT = 0; this.tipT = 0; this.tipI = 0;
    const extra = []; if (tt) { this.#loadGhost(); if (this.ghostCar) extra.push(this.ghostCar); } this.stage.setCars([...race.cars, ...extra], { tags: S.tags, self: this.me }); this.stage.setItems(race.items); this.input.items = !!race.items; this.input.showItem('', '', false); this.hud.onItem = (k, roll) => this.input.showItem(ITEM_ICONS[k] || '', ITEM_COLORS[k], k && !roll); this.stage.onPortal = c => { if (c === this.focus && this.state !== 'menu') { this.hud.flash(); this.sound.play('portal'); } }; this.stage.world.lights(0); this.stage.party = 0; this.stage.rig.mode = S.cam; this.stage.rig.cut(); this.hud.setup(race, this.me || race.cars[0], D.track, this.stage.world.th, { tt }); this.input.active = !cfg.watch; this.input.layout(); this.state = 'run'; this.acc = 0; this.last = 0; void safe;
    if (tt) this.hud.say('Rozpędzasz się do linii startu. Pomiar zacznie się sam.', '', 3600); else if (cfg.watch) this.hud.say('Oglądasz Maszynę. Na dole widać jej kierownicę i pedały.', '', 5200);
  }
  restart() { if (this.net) return; this.ui.hideAll(); this.#begin(); }
  pause() { if (this.state !== 'run' || this.me?.done && !this.cfg.watch) return; if (!this.net) this.state = 'pause'; this.input.active = false; this.input.layout(); this.sound.silence(); this.ui.pause(!!this.net); }
  resume() { if (this.state === 'pause' || this.net) { if (this.state === 'pause') this.state = 'run'; this.last = 0; this.input.active = !this.cfg.watch; this.input.layout(); this.pilot.steerHelp = store.set.steerHelp ?? (this.input.touch ? 2 : 1); this.pilot.brakeHelp = store.set.brakeHelp ?? this.input.touch; } }
  quit() { this.net?.leave(); this.net = null; this.state = 'menu'; this.sound.silence(); this.hud.hide(); this.stage.party = 0; this.input.active = false; this.input.layout(); return this.attract(this.stage.current); }
  nextCamera() { if (this.state !== 'run') return; const i = CAMS.findIndex(c => c[0] === this.stage.rig.mode), n = CAMS[(i + 1) % CAMS.length]; this.stage.rig.mode = n[0]; this.stage.rig.cut(); store.set.cam = n[0]; store.save(); this.hud.say('Kamera: ' + n[1], '', 1200); }

  // --- duchy w próbie czasowej ---
  #loadGhost() {
    const { cfg, D } = this, kind = cfg.ghost || 'best', R = store.rec[cfg.track]; this.ghostCar = null; let data = null, time = 0, label = ''; if (kind === 'best' && R?.ghost) { try { data = unpackGhost(R.ghost); time = R.best; label = 'Twój rekord'; } catch {} } else if (kind !== 'none' && kind !== 'best') { const lv = LEVELS.findIndex(l => l.id === kind); if (lv >= 0) { [data, time] = this.#simGhost(lv); label = LEVELS[lv].name; } }
    if (!data && kind !== 'none') { const lv = Math.min(3, store.set.level); [data, time] = this.#simGhost(lv); label = LEVELS[lv].name; } if (!data) return; const t = teamById(kind === 'best' && R ? cfg.team : 'obsydian'); this.ghostCar = Object.assign(makeCar(90), { team: t, name: label, entry: { no: 1, tag: label === 'Twój rekord' ? 'REK' : label.slice(0, 3).toUpperCase() }, inp: {}, ghostLook: true, ghost: true, hidden: true, launch: 0 }); placeCar(this.ghostCar, D.track, 0); this.ghost = { data, time, label, n: data.length / 3 };
  }
  /** Przejazd AI policzony od ręki: te same przepisy i fizyka co u gracza. */
  #simGhost(lv) { const { D } = this, r = new Race({ track: D.track, mode: 'tt', laps: 9, entries: [this.#entry(FIELD[0], { driver: new AI(D.track, D.baked, LEVELS[lv], { rnd: rng(5) }) })] }), c = r.cars[0], out = []; let next = 0, rec = false; for (let i = 0; i < 120 * 420 && c.lapTimes.length < 2; i++) { r.step(); if (c.lap === 2 && !rec) { rec = true; next = 0; } if (rec && c.lap === 2 && r.t - c.lapT0 >= next) { out.push(c.x, c.y, c.h); next += GHOST_DT; } } return [Float32Array.from(out), c.lapTimes[1]]; }
  #ghostStep(t) { const g = this.ghost, c = this.ghostCar, tr = this.D.track; if (!g || !c) return; const f = t / GHOST_DT, i = Math.floor(f); c.hidden = this.me.lap < 1 || i >= g.n - 1 || t < 0; if (c.hidden) return; const d = g.data, q = f - i, a = i * 3, b = a + 3, ox = c.x, oy = c.y; c.x = d[a] + (d[b] - d[a]) * q; c.y = d[a + 1] + (d[b + 1] - d[a + 1]) * q; c.h = d[a + 2] + wrap(d[b + 2] - d[a + 2]) * q; const v = Math.hypot(d[b] - d[a], d[b + 1] - d[a + 1]) / GHOST_DT; c.vx = (c.x - ox) / DT; c.vy = (c.y - oy) / DT; c.v = c.u = v; if (tr.arc) { if (i < 3) c.i = 0; } else if (Math.abs(c.x - ox) + Math.abs(c.y - oy) > 20) c.i = tr.find(c.x, c.y); tr.locate(c); }

  // --- pętla ---
  /** Karta w tle podczas wyścigu online: przeglądarka nie rysuje klatek, więc symulację (i boty) popycha rzadki zegar. */
  #behind() {
    const t = performance.now(), el = Math.min(2.4, (t - (this.bgT ?? t)) / 1000), r = this.race; this.bgT = t; if (!document.hidden || !this.net || !r || (this.state !== 'run' && this.state !== 'done')) return;
    this.acc += el; this.net.sync(r, this.acc); while (this.acc >= DT) { this.net.step(r, this.me, true); r.step(); this.acc -= DT; } this.net.pulse(r, this.me); this.#events(r.drain());
  }
  #loop(now) {
    requestAnimationFrame(t => this.#loop(t)); const ms = this.last ? now - this.last : 16; this.last = now; const dt = Math.min(0.1, ms / 1000); if (!this.race || this.state === 'load') return; const run = this.state === 'run' || this.state === 'menu' || this.state === 'done', r = this.race;
    this.input.poll(r.phase === 'grid' || (this.me && this.me.launch < 0) ? 'grid' : 'run'); let steps = 0;
    if (run) { this.acc += dt * this.speed; this.net?.sync(r, this.acc); const max = this.speed > 2 ? 90 : 16; while (this.acc >= DT) { if (steps++ >= max) { this.acc = 0; break; } for (const c of r.cars) { c.ox = c.x; c.oy = c.y; c.oh = c.h; if (r.track.arc) { c.os = c.s; c.od = c.d; c.oa = wrap(c.h - c.psi); c.ohz = c.hz; } else c.oz = r.track.at(r.track.z, c.i, c.q); } this.net?.step(r, this.me); r.step(); if (this.ghostCar) { const g = this.ghostCar; g.ox = g.x; g.oy = g.y; g.oh = g.h; if (r.track.arc) { g.os = g.s; g.od = g.d; g.oa = wrap(g.h - g.psi); g.ohz = 0; } else g.oz = r.track.at(r.track.z, g.i, g.q); this.#ghostStep(r.t - this.me.lapT0); } if (this.me && this.state === 'run' && !this.cfg.watch) this.#record(r); this.acc -= DT; this.#events(r.drain()); if (this.race !== r) return; } }
    const alpha = this.acc / DT, menu = this.state === 'menu'; if (menu) { this.swap += dt; if (this.swap > 11) { this.swap = 0; this.focus = r.order[Math.floor(Math.random() * Math.min(6, r.order.length))]; this.stage.rig.tv = -1; } }
    const done = this.me && this.me.done || this.state === 'done', mode = menu ? 'tv' : done ? (this.finishT > 1.1 ? 'orbit' : 'tv') : null; if (done) this.finishT += dt; if (this.speed > 2) { this.stage.rig.cut(); this.last = now; return; } // reszta stawki dojeżdża w przyspieszeniu, obraz czeka
    this.stage.frame(dt * (this.speed < 1 ? this.speed : 1), Math.min(1, alpha), this.focus, { mode, back: this.raw.back, showTags: !menu && store.set.tags, paused: this.state === 'pause', intro: r.mode === 'race' && !menu && r.t < 2.3 ? ease((2.3 - Math.max(0, r.t)) / 2.3) : 0 });
    if (this.guide && this.me && !this.cfg.watch) { const S = store.set.guide; this.guide.update(this.D.track, this.safe, this.me, this.state === 'run' && !this.me.done && this.me.launch >= 0 ? S : 'off'); } else if (this.guide) this.guide.m.visible = false;
    if (this.state === 'run' || this.state === 'done') { const c = this.me || this.focus, ev = this.sound.update(dt, c, r.cars, { yaw: c.h }, true); if (ev === 'up') { this.sound.play('up'); this.stage.pop(c); } else if (ev === 'down') { this.sound.play('down'); this.stage.pop(c); } if (c.boosting && !this.wasBoost) this.sound.play('boost'); this.wasBoost = c.boosting; if (this.state === 'run') { const th = this.race.items && !(c.shield > 0) ? this.race.items.threat(c) : 1e9; if (th < 110 && performance.now() - (this.thT || 0) > 90 + th * 4) { this.thT = performance.now(); this.sound.play('threat'); } this.#coach(dt); if (c.wrong > 1.2 && !(this.wrongT > performance.now())) { this.wrongT = performance.now() + 2500; this.hud.say('Zły kierunek!', 'bad', 2000); } this.input.rumble?.(c, dt); } if (this.state === 'run' && !c.done) { const [gear, rpm] = this.sound.ctx ? [this.sound.gear || 1, this.sound.rpm || 0.3] : gearOf(c.v, this.gear || 1); this.gear = gear; this.hud.update(dt, { gear, rpm, inputs: this.cfg.watch, delta: this.#delta(c), best: store.rec[this.cfg.track]?.best, ghost: this.ghost ? `${this.ghost.label} ${fmt(this.ghost.time)}` : '', ghostCar: this.ghostCar }); } }
    if (this.state !== 'pause' && ++this.frames > 30) this.stage.adapt(ms);
  }
  /** Różnica do najlepszego okrążenia (albo ducha) w tym samym miejscu toru. */
  #delta(c) { if (this.cfg.mode !== 'tt' || c.lap < 1) return null; const N = this.bestNodes || this.ghostNodes(); if (!N) return null; const v = N[c.i]; return v > 0 ? c.nt[c.i] - c.lapT0 - v : null; }
  ghostNodes() { if (!this.ghost) return null; if (this.ghost.nodes) return this.ghost.nodes; const tr = this.D.track, N = new Float64Array(tr.n), d = this.ghost.data, q = { x: d[0], y: d[1], i: 0 }; q.i = tr.arc ? 0 : tr.find(q.x, q.y); let last = -1; for (let k = 0; k < this.ghost.n; k++) { q.x = d[k * 3]; q.y = d[k * 3 + 1]; tr.locate(q); if (last >= 0) { const st = (q.i - last + tr.n) % tr.n; if (st < 60) for (let z = 1; z <= st; z++) N[(last + z) % tr.n] = (k - 1 + z / st) * GHOST_DT; } last = q.i; } return this.ghost.nodes = N; }
  #record(r) { const c = this.me; if (c.lap < 1) { this.rec.length = 0; this.recT = 0; return; } const t = r.t - c.lapT0; if (t >= this.recT) { this.rec.push(c.x, c.y, c.h); this.recT += GHOST_DT; } }

  #events(list) {
    const me = this.me, H = this.hud, S = this.sound, live = this.state === 'run';
    for (const e of list) {
      const mine = e.car === me && !!me; if (e.type === 'crash' || e.type === 'wall') { const c = e.a || e.car, d = this.#far(c); if (d < 130 && this.state !== 'menu') { if (e.f > 2 && this.D.track.arc) this.stage.crash3(c, e.f); else if (e.f > 2) this.stage.crash((c.x + (e.b?.x ?? c.x)) / 2, (c.y + (e.b?.y ?? c.y)) / 2, this.D.track.z[c.i], c.vx, c.vy, e.f); const own = e.a === me || e.b === me || mine; if (own && (!this.hitT || performance.now() - this.hitT > 160)) { this.hitT = performance.now(); S.play('crash', e.f); this.stage.rig.shake = Math.min(0.32, this.stage.rig.shake + 0.03 + e.f * 0.014); try { if (e.f > 3) navigator.vibrate?.(30); } catch {} this.input.kick?.(Math.min(1, e.f / 9)); } } continue; }
      if (this.state !== 'menu') this.#show(e, mine, live);
      if (!live) { if (e.type === 'over') this.#final(); if (e.type === 'finish' && this.state === 'done') this.ui.refresh?.(); continue; }
      if (e.type === 'light') { H.light(e.n); S.play('light'); this.stage.world.lights(e.n); } else if (e.type === 'go') { H.go(); S.play('go'); this.stage.world.lights(0); }
      else if (e.type === 'launch' && mine) { if (e.held) H.say('Start bezpieczny. Wciśnij gaz dokładnie, gdy zgasną światła.', '', 3000); else if (e.dt < 0.12) H.shout('Idealny start!', 'good', 1300); else if (e.dt < 0.3) H.say('Dobry start', 'good'); }
      else if (e.type === 'pos' && mine) { if (e.to < e.from) { H.say(`P${e.to}`, 'good', 1500); S.play('pass'); } else { H.say(`P${e.to}`, 'bad', 1500); S.play('lost'); } }
      else if (e.type === 'sector') { const k = e.n - 1; this.#sector(k, e.time, mine, e.valid); }
      else if (e.type === 'lap') { this.#sector(2, e.secs[2], mine, e.valid); if (e.time < this.top) this.top = e.time; if (mine) this.#lap(e); }
      else if (e.type === 'penalty' && mine) { H.say(`Kara +${e.sec} s: ścięcie zakrętu`, 'bad', 3200); S.play('bad'); } else if (e.type === 'invalid' && mine) { H.say('Poza torem: to okrążenie się nie liczy', 'bad', 2600); S.play('bad'); } else if (e.type === 'reset' && mine) H.say('Powrót na tor', '', 1400);
      else if (e.type === 'finish' && mine) this.#finish(e); else if (e.type === 'over' && !me?.done) this.#final();
    }
  }
  /** Skoki i power-upy: obraz, dźwięk i krótkie komunikaty. */
  #show(e, mine, live) {
    const H = this.hud, S = this.sound, st = this.stage, me = this.me, c = e.car, k = c ? Math.max(0, 1 - this.#far(c) / 170) : 0, tag = q => q?.entry?.tag || ''; if (k <= 0 && !mine && e.by !== me) return; const shake = v => { st.rig.shake = Math.min(0.34, st.rig.shake + v); };
    switch (e.type) {
      case 'pad': if (mine && live) S.play('pad'); break;
      case 'air': if (mine && live) S.play('air'); break;
      case 'land': st.land(c, e.f); if (!mine || !live) break; S.play('land', e.f); shake(Math.min(0.16, e.f * 0.006)); this.input.kick?.(Math.min(1, e.f / 22)); if (e.flop) { S.play('flop'); H.say('Beczka niedokończona', 'bad', 1500); } else if (e.tricks) { S.play('trick'); H.say(`${['', 'Beczka!', 'Podwójna beczka!', 'Potrójna beczka!'][Math.min(3, e.tricks)]} Bateria +${e.tricks * 20}%`, 'good', 1700); } break;
      case 'fall': if (mine && live) { S.play('fall'); H.say(this.race.cars.length && c.s < c.lastS + 1 ? 'Za wolno! Wracasz na tor za luką' : 'Wracasz na tor', 'bad', 2200); } break;
      case 'box': st.items?.burst('box', e.box.s, e.box.d, 1.2); if (mine && live) S.play('box'); break;
      case 'item': if (mine && live) { S.play('item'); if ((store.set.tipE || 0) < 3) { store.set.tipE = (store.set.tipE || 0) + 1; store.save(); H.say(this.input.lastKind === 'touch' ? 'Dotknij znaku, żeby użyć' : this.input.lastKind === 'pad' ? 'B: użyj power-upa' : 'E: użyj power-upa', '', 1800); } } break;
      case 'use': S.play(e.item, mine ? 1 : k * 0.7); break;
      case 'boom': st.items?.burst('boom', e.s, e.d, 0.8 + Math.max(0, e.h)); S.play('boom', mine ? 1 : k); if (k > 0.7) shake(0.12 * k); break;
      case 'hit': if (mine && live) { S.play('hit'); shake(0.26); this.input.kick?.(1); H.say(`Trafia Cię ${tag(e.by)}`, 'bad', 1800); } else if (e.by === me && live) H.say(`Trafiasz: ${tag(c)}`, 'good', 1600); break;
      case 'block': if (mine && live) { S.play('block'); H.say('Tarcza zatrzymała atak', 'good', 1600); } break;
      case 'zap': if (mine && live) { S.play('zap'); shake(0.1); H.say('Impuls! Silnik gaśnie na chwilę', 'bad', 1600); } else if (e.by === me && live) H.say(`Impuls trafia: ${tag(c)}`, 'good', 1400); break;
      case 'slip': if (mine && live) { S.play('slip'); H.say('Olej!', 'bad', 1100); } else if (e.by === me && live) H.say(`${tag(c)} na Twoim oleju`, 'good', 1500); break;
    }
  }
  /** Krótka szkoła jazdy w dwóch pierwszych wyścigach. */
  #coach(dt) {
    const S = store.set, c = this.me, arc = !!this.D.track.arc, seen = arc ? 'tipsA' : 'tips'; if ((S[seen] || 0) >= 2 || this.cfg.mode !== 'race' || this.cfg.watch || !c || c.launch < 0) return; this.tipT = (this.tipT || 0) + dt; const t = this.input.lastKind === 'touch', T = arc ? [[1.6, t ? 'Gaz działa sam. Najeżdżaj na świecące listwy.' : 'Strzałki: jazda. Świecące listwy dają kopa.'], [7.5, this.race.items ? 'Rozbijaj pudełka, w środku są power-upy.' : 'Pętle i ściany przejedziesz na pełnym gazie.'], [15, 'Boost w locie to beczka. Skończ ją przed lądowaniem, a doładuje baterię.'], [25, t ? 'Aparat zmienia kamerę, strzałka w kółku wraca na tor.' : 'C: kamera, R: powrót na tor, Esc: pauza.']] : [[1.6, t ? 'Gaz działa sam. Przesuwaj kciuk, żeby skręcać.' : 'Strzałki: jazda. Czerwone znaki na torze: hamuj.'], [9, t ? 'Boost: przytrzymaj na prostej, gdy droga jest pusta.' : 'Spacja: boost. Najlepszy na wyjściu z zakrętu.'], [18, 'Hamowanie ładuje baterię, a jazda tuż za rywalem daje prędkość.'], [27, t ? 'Aparat zmienia kamerę, strzałka w kółku wraca na tor.' : 'C: kamera, R: powrót na tor, Esc: pauza.']]; const k = this.tipI || 0; if (k < T.length && this.tipT > T[k][0]) { this.tipI = k + 1; this.hud.say(T[k][1], '', 4600); if (k === T.length - 1) { S[seen] = (S[seen] || 0) + 1; store.save(); } }
  }
  #sector(k, t, mine, valid) { const purple = valid && t < this.bestSec[k]; if (purple) this.bestSec[k] = t; if (!mine) return; const green = valid && t < this.mySec[k]; if (green) this.mySec[k] = t; this.hud.sector(k, purple ? 'p' : green ? 'g' : 'y'); }
  #lap(e) {
    const c = this.me, H = this.hud, S = this.sound, tt = this.cfg.mode === 'tt', id = this.cfg.track, R = store.rec[id] ||= {}; if (e.pb) { const N = new Float64Array(this.D.track.n); for (let i = 0; i < N.length; i++) N[i] = c.nt[i] - (c.lapT0 - e.time); this.bestNodes = N; }
    const rec = e.valid && !this.cfg.watch && (!R.best || e.time < R.best); if (rec) { const old = R.best; R.best = e.time; R.team = this.cfg.team; if (tt || e.n > 1) R.ghost = packGhost(this.rec); else delete R.ghost; store.save(); H.shout(fmt(e.time), 'purple', 2000); H.say(old ? `Nowy rekord toru: ${gap(e.time - old)} s` : 'Pierwszy rekord toru zapisany', 'purple', 3200); S.play('purple'); this.ui.onRecord?.(id, e.time); if (tt && (this.cfg.ghost || 'best') === 'best') { const old = this.ghostCar, was = this.ghost?.label; this.#loadGhost(); if (old && was === this.ghost?.label) this.ghostCar = old; else this.stage.setCars([...this.race.cars, ...(this.ghostCar ? [this.ghostCar] : [])], { tags: store.set.tags, self: c }); } }
    else { H.say(`${fmt(e.time)}${e.valid ? '' : ' (nieważne)'}`, e.pb ? 'good' : '', 2600); if (e.pb) S.play('green'); } this.rec = []; this.recT = 0; if (!tt && c.lap === this.race.laps && this.race.laps > 1) setTimeout(() => H.shout('Ostatnie okrążenie', '', 1500), 900);
  }
  #finish(e) {
    this.finishT = 0; const c = this.me; this.sound.play('finish'); this.speed = 0.35; setTimeout(() => { if (this.speed < 1) this.speed = 1; }, 1500); this.hud.shout(e.place === 1 ? 'Wygrana!' : `Meta: P${e.place}`, e.place <= 3 ? 'good' : '', 2300); if (e.place <= 3) this.stage.party = 14; c.driver = new AI(this.D.track, this.D.baked, { ...LEVELS[0], grip: 0.42 }, {}); this.input.active = false; this.input.layout(); this.net?.finished?.(c);
    const r = this.race; setTimeout(() => { if (this.race !== r || this.state !== 'run') return; this.state = 'done'; this.hud.hide(); this.speed = this.net || r.over ? 1 : 45; this.over = r.over; this.ui.results(this); this.sound.eng && this.sound.silence(); }, 3400);
  }
  #final() { if (this.over) return; this.over = true; this.speed = 1; const c = this.me; if (c && !c.done && !this.cfg.watch) { c.driver = new AI(this.D.track, this.D.baked, { ...LEVELS[0], grip: 0.42 }, {}); this.input.active = false; this.input.layout(); } if (this.state === 'run') { this.state = 'done'; this.hud.hide(); this.sound.silence(); this.ui.results(this); } this.ui.refresh?.(true); }
  /** Miejsca, w których gracz traci najwięcej do Maszyny na swoim najlepszym okrążeniu. */
  insight() {
    const N = this.bestNodes, tr = this.D.track, T = this.ref; if (!N) return []; const cs = tr.corners.map(q => q[1]), names = tr.arc ? Object.fromEntries(tr.arc.feats.map((f, i) => [i + 1, f.name])) : TRACKS[tr.id].corners, out = []; for (let k = 0; k < cs.length; k++) { const a = Math.max(0, k ? Math.round((cs[k - 1] + cs[k]) / 2) : 1), b = k < cs.length - 1 ? Math.round((cs[k] + cs[k + 1]) / 2) : tr.n - 2, loss = (N[b] - N[a]) - (T[b] - T[a]); out.push({ n: tr.corners[k][0], name: names[tr.corners[k][0]] || '', loss, place: !!tr.arc }); } return out.sort((p, q) => q.loss - p.loss).slice(0, 3).filter(q => q.loss > 0.03);
  }
}
void num;
