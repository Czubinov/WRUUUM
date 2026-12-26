// Sesja online: kto jest w pokoju, kto jest gospodarzem, wspólny zegar, start i stany aut.
// Każdy liczy fizykę własnego auta; cudze auta są przewidywane z ostatniego stanu.
// Boty liczy jedna osoba (this.owner): na starcie gospodarz, a gdy zejdzie z toru, następna osoba, która wciąż jedzie.
import { FIELD, teamById, TEAMS } from '../teams.js';
import { TRACKS } from '../tracks.js';
import { AI, LEVELS } from '../sim/ai.js';
import { wrapPi } from '../sim/track.js';
import { KINDS } from '../sim/items.js';
import { connect } from './transport.js';

const VER = 2, now = () => performance.timeOrigin + performance.now(), num = (v, d = 0) => Number.isFinite(v) ? v : d, str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const pack = c => [Math.round(c.x * 100), Math.round(c.y * 100), Math.round(wrapPi(c.h) * 1e4), Math.round(c.vx * 100), Math.round(c.vy * 100), Math.round(c.r * 1000), Math.round(c.st * 100), Math.round(c.prog * 10), (c.boosting ? 1 : 0) | (c.inp.throttle > 0.5 ? 2 : 0) | (c.braking > 5 ? 4 : 0) | (c.done ? 8 : 0), c.done ? Math.round((c.total + c.pen) * 1000) : 0, Math.round((c.best || 0) * 1000), c.lap,
  Math.round((c.hz || 0) * 100), (c.turbo > 0 ? 1 : 0) | (c.shield > 0 ? 2 : 0) | (c.emp > 0 ? 4 : 0) | (c.slick > 0 ? 8 : 0) | (c.fall > 0 ? 16 : 0), Math.round(Math.max(0, c.spin) * 100), Math.round((c.trick || 0) * 100)];

export class Session {
  static async open(code, profile) { const t = await connect(code); return t ? new Session(t, code, profile) : null; }
  constructor(transport, code, profile) {
    this.t = transport; this.code = code; this.me = { v: VER, n: str(profile.nick, 14) || 'Gracz', c: profile.team, j: 0, r: 0 }; this.peers = []; this.hostId = null; this.off = 0; this.rtt = 1e9; this.cfg = { track: profile.track, laps: 3, level: profile.level, bots: 5, items: !!TRACKS[profile.track]?.arc }; this.raceNo = 0; this.race = null; this.fn = {}; this.seen = new Map(); this.last = 0; this.pingT = 0; this.joined = false; this.net = new Map(); this.sent = new Map();
    transport.onChange(list => this.#peers(list), c => { this.down = c; this.fn.down?.(c); }); this.#publish(true); this.timer = setInterval(() => this.#tick(), 250); setTimeout(() => this.#order(), 900);
  }
  get id() { return this.peers.find(p => p.me)?.id; }
  get isHost() { return this.hostId !== null && this.hostId === this.id; }
  get hostState() { return this.peers.find(p => p.id === this.hostId)?.state; }
  hostNow() { return now() + (this.isHost ? 0 : this.off); }
  /** Zegar trwającego wyścigu. Gdy gospodarz wyjdzie, zostaje ostatnia znana poprawka, żeby czas nie skoczył. */
  #raceNow() { if (this.raceHost === this.hostId) this.raceOff = this.isHost ? 0 : this.off; return now() + this.raceOff; }
  /** Kolejność dołączenia: kto był wcześniej, ten jest gospodarzem; gdy wyjdzie, przejmuje następny. */
  #order() { if (this.joined) return; this.joined = true; this.me.j = 1 + Math.max(0, ...this.peers.filter(p => !p.me).map(p => num(p.state?.j))); this.#publish(true); this.#elect(); }
  #elect() { const L = this.peers.filter(p => (p.me ? this.me.j : num(p.state?.j)) > 0).sort((a, b) => ((a.me ? this.me.j : a.state.j) - (b.me ? this.me.j : b.state.j)) || (a.id < b.id ? -1 : 1)), h = L[0]?.id ?? null; if (h !== this.hostId) { const prev = this.hostId; this.hostId = h; if (this.isHost) { const s = this.lastHost; if (s?.cfg) this.cfg = { ...s.cfg }; if (s?.no) this.raceNo = Math.max(this.raceNo, s.no); this.me.h = { cfg: this.cfg, no: this.raceNo }; this.#publish(true); } else { delete this.me.h; this.rtt = 1e9; } this.fn.host?.(prev); } }
  #peers(list) {
    const t = now(); for (const p of list) if (!p.me && p.state && p.state.v !== VER) p.old = true; this.peers = list.filter(p => !p.old); if (this.joined) this.#elect(); const H = this.isHost ? null : this.hostState?.h;
    if (H) { this.lastHost = H; const e = H.po?.[this.id]; const sent = Array.isArray(e) && this.sent.get(e[0]); if (sent) { this.sent.delete(e[0]); const rtt = t - sent; if (rtt < this.rtt * 1.15 + 4) { const o = num(e[1]) - (sent + t) / 2; this.off = this.rtt > 1e8 ? o : this.off + (o - this.off) * 0.35; this.rtt = Math.min(this.rtt * 1.05 + 1, rtt); } } if (H.cfg) this.cfg = this.#safeCfg(H.cfg); if (H.go && num(H.go.no) > this.raceNo && this.joined) this.#go(H.go); }
    if (this.isHost) { const po = {}; for (const p of this.peers) if (!p.me && Array.isArray(p.state?.p)) { const [i] = p.state.p, k = this.seen.get(p.id); if (k !== i) { this.seen.set(p.id, i); this.echo = true; } po[p.id] = [i, t]; } if (this.echo) { this.po = { ...this.po, ...po }; for (const k of Object.keys(this.po)) if (!this.peers.some(p => p.id === k)) delete this.po[k]; this.echo = false; this.me.h = { ...this.me.h, po: this.po }; this.#publish(true); } }
    if (this.race) this.#absorb(t); this.fn.change?.();
  }
  #safeCfg(c) { const level = clamp(num(c.level, 1) | 0, 0, LEVELS.length - 1); return { track: TRACKS[c.track] ? c.track : 'austria', laps: clamp(num(c.laps, 3) | 0, LEVELS[level].minLaps || 1, 20), level, bots: clamp(num(c.bots, 5) | 0, 0, 10), items: !!c.items }; }
  #tick() { const t = now(); if (!this.isHost && this.hostId && t - this.pingT > (this.rtt > 1e8 ? 400 : 2500)) { this.pingT = t; this.pi = (this.pi || 0) + 1; this.sent.set(this.pi, t); if (this.sent.size > 12) this.sent.delete(this.sent.keys().next().value); this.me.p = [this.pi]; this.#publish(true); } else if (t - this.last > 4000) this.#publish(true); }
  #publish(force) { const t = now(); if (!force && t - this.last < 1000 / this.t.hz) return; this.last = t; this.t.set(this.me); }

  // --- poczekalnia ---
  setProfile(p) { this.me.n = str(p.nick, 14) || 'Gracz'; this.me.c = p.team; this.#publish(true); }
  setReady(v) { this.me.r = v ? 1 : 0; this.#publish(true); this.fn.change?.(); }
  setCfg(c) { if (!this.isHost) return; this.cfg = this.#safeCfg({ ...this.cfg, ...c }); this.me.h = { ...this.me.h, cfg: this.cfg }; this.#publish(true); this.fn.change?.(); }
  players() { return this.peers.map(p => { const s = p.me ? this.me : p.state || {}; return { id: p.id, me: p.me, host: p.id === this.hostId, name: str(s.n, 14) || 'Gracz', team: TEAMS.some(t => t.id === s.c) ? s.c : 'kometa', ready: !!s.r, run: Array.isArray(s.k), j: num(s.j) }; }).sort((a, b) => b.host - a.host || a.j - b.j || (a.id < b.id ? -1 : 1)); }
  start() { if (!this.isHost) return; const ids = this.players().map(p => p.id).slice(0, 12), shuffled = ids.map(i => [Math.random(), i]).sort((a, b) => a[0] - b[0]).map(q => q[1]); const go = { no: this.raceNo + 1, clk: Math.round(now()), t0: Math.round(now() + 4200), hold: +(0.6 + Math.random() * 1.8).toFixed(3), ids: shuffled, bots: Math.min(this.cfg.bots, 20 - ids.length), ...this.cfg }; go.bots = Math.min(go.bots, this.cfg.bots); this.me.h = { ...this.me.h, cfg: this.cfg, no: go.no, go }; this.#publish(true); this.#go(go); }
  #go(g) { if (!this.isHost && this.rtt > 1e8 && num(g.clk)) this.off = g.clk - now(); this.raceNo = num(g.no); if (this.me.h) this.me.h.no = this.raceNo; const ids = Array.isArray(g.ids) ? g.ids.filter(i => typeof i === 'string') : []; if (!ids.includes(this.id)) { this.fn.late?.(); return; } if (this.hostNow() > num(g.t0) + 25000) return; this.go = { ...this.#safeCfg(g), ids, t0: num(g.t0), hold: clamp(num(g.hold, 1), 0.3, 4), bots: clamp(num(g.bots) | 0, 0, 10), no: this.raceNo }; this.owner = this.hostId; this.me.r = 0; delete this.me.k; delete this.me.b; this.net.clear(); this.fn.go?.(this.go); }

  // --- wyścig (interfejs dla Game) ---
  entries(D, rnd, mk) {
    const g = this.go, P = new Map(this.players().map(p => [p.id, p])), used = new Set(), list = []; g.ids.forEach(id => { const p = P.get(id) || { name: 'Gracz', team: 'kometa' }, t = teamById(p.team), me = id === this.id, n = 10 + ((id.charCodeAt(0) * 7 + id.charCodeAt(1 % id.length) * 3 + list.length) % 85); used.add(t.id); list.push(mk({ name: p.name, tag: p.name.slice(0, 3).toUpperCase(), no: n, team: t, second: false }, { kind: me ? 'player' : 'remote', netId: id })); });
    const F = FIELD.filter(f => !used.has(f.team.id)).concat(FIELD.filter(f => used.has(f.team.id) && f.second)); for (let i = 0; i < g.bots; i++) { const f = F[i % F.length]; list.push(mk(f, { kind: this.owner === this.id ? 'ai' : 'remote', bot: true, netId: '#' + i, driver: this.owner === this.id ? new AI(D.track, D.baked, LEVELS[g.level], { rnd, rank: g.bots > 1 ? i / (g.bots - 1) : 0 }) : null })); } return list;
  }
  begin(race, me, game) { this.race = race; this.mine = me; this.game = game; const g = this.go; this.raceHost = this.hostId; this.raceOff = this.isHost ? 0 : this.off; race.goT = 1.2 + 5 * 0.9 + g.hold; race.t = (this.#raceNow() - g.t0) / 1000; this.byId = new Map(race.cars.map(c => [c.entry.netId, c])); for (const c of race.cars) if (c.kind === 'remote') { c.launch = 0; c.inp.throttle = 0; } this.bots = race.cars.filter(c => c.entry.bot && c.kind === 'ai'); this.D = game.D; this.ev = []; this.evSeen = new Map(); delete this.me.e; }
  /** Raz na klatkę: czas wyścigu dogania zegar gospodarza. pending = czas czekający jeszcze na policzenie. */
  sync(race, pending) { const d = (this.#raceNow() - this.go.t0) / 1000 - (race.t + pending); if (Math.abs(d) > 0.3) race.t += d; else race.t += clamp(d * 0.06, -0.004, 0.004); }
  /** Co krok symulacji: przewidywanie cudzych aut i wysyłka własnego stanu. */
  step(race, me, quiet) {
    for (const [id, s] of this.net) { const c = this.byId.get(id); if (!c || c.kind !== 'remote' || c.gone) continue; this.#predict(race, c, s); }
    if (!quiet && now() - this.last >= 1000 / this.t.hz) this.pulse(race, me);
  }
  /** Wysyła stan mojego auta, a właściciel botów także ich stany. */
  pulse(race, me) { const t = Math.round(race.t * 1000); this.me.w = this.go.no; this.me.k = [t, ...pack(me)]; if (this.owner === this.id && this.bots.length) this.me.b = [t, ...this.bots.map(pack)]; else delete this.me.b; this.#events(race); this.#publish(true); }
  /** Użyte power-upy: ostatnie kilka z trzech sekund, każdy z numerem, żeby zgubiona paczka niczego nie skasowała. */
  #events(race) { const I = race.items; if (!I) return; for (const o of I.out) this.ev.push([this.evNo = (this.evNo || 0) + 1, o.c.entry.netId, KINDS.indexOf(o.k), Math.round(o.s * 10), Math.round(o.d * 100), Math.round(o.v * 10), Math.round(o.t * 1000)]); I.out.length = 0; this.ev = this.ev.filter(e => race.t * 1000 - e[6] < 3000).slice(-8); if (this.ev.length) this.me.e = this.ev; else delete this.me.e; }
  #heard(from, list) { const I = this.race.items; if (!I || !Array.isArray(list)) return; let last = this.evSeen.get(from) || 0; for (const e of list) { if (!Array.isArray(e) || !(e[0] > last)) continue; last = e[0]; const c = this.byId.get(e[1]); if (!c || c.kind !== 'remote' || !KINDS[e[2]] || !e.slice(3).every(Number.isFinite)) continue; if (this.race.t * 1000 - e[6] < 4000) I.remote(KINDS[e[2]], c, { id: e[0] * 100 + (c.id || 0), s: clamp(e[3] / 10, 0, this.race.track.length - 0.01), d: clamp(e[4] / 100, -20, 20), v: clamp(e[5] / 10, 0, 130) }); } this.evSeen.set(from, last); }
  #absorb(t) {
    const on = new Map(); // kto jest w pokoju i czy wciąż jedzie w tym wyścigu
    for (const p of this.peers) { const s = p.state; if (p.me || !s) continue; const run = Array.isArray(s.k) && s.w === this.go.no; on.set(p.id, run); if (!run) continue; this.#take(p.id, s.k[0], s.k.slice(1), t); this.#heard(p.id, s.e); if (p.id === this.owner && Array.isArray(s.b)) for (let i = 1; i < s.b.length; i++) if (Array.isArray(s.b[i])) this.#take('#' + (i - 1), s.b[0], s.b[i], t); }
    const left = id => !on.has(id) || (this.net.has(id) && !on.get(id));
    for (const c of this.race.cars) if (c.kind === 'remote' && !c.entry.bot && !c.gone && left(c.entry.netId)) { c.gone = c.hidden = c.ghost = true; if (!c.done) this.fn.left?.(c.name); }
    if (this.owner !== this.id && left(this.owner)) { const J = id => id === this.id ? this.me.j : num(this.peers.find(p => p.id === id)?.state?.j, 1e9); this.owner = this.go.ids.filter(id => id === this.id || on.get(id)).sort((p, q) => J(p) - J(q) || (p < q ? -1 : 1))[0]; if (this.owner === this.id) this.#adopt(); }
  }
  /** Przejmuje boty: od tej chwili liczy je ta przeglądarka, od miejsca, w którym były. */
  #adopt() { for (const c of this.race.cars) if (c.entry.bot && c.kind === 'remote') { c.kind = 'ai'; c.driver = new AI(this.D.track, this.D.baked, LEVELS[this.go.level], { rank: 0.3 }); c.launch = 0; c.hidden = c.ghost = false; c.lapValid = false; c.sector = 2; this.bots.push(c); } }
  #take(id, rt, a, t) { if (a.length < 12 || !a.every(Number.isFinite)) return; const o = this.net.get(id); if (o && rt <= o.rt) return; this.net.set(id, { rt, a, t }); }
  #predict(race, c, s) {
    const raw = race.t - s.rt / 1000, lost = raw > 2.5; if (lost !== !!c.lost) { c.lost = lost; c.hidden = c.ghost = lost; } // brak wieści: auto znika, zamiast stać innym na drodze
    const a = s.a, age = clamp(raw, 0, 1), h0 = a[2] / 1e4, r = a[5] / 1000; let vx = a[3] / 100, vy = a[4] / 100, x = a[0] / 100, y = a[1] / 100; const w = Math.abs(r) < 3 ? r : 0, th = w * age; if (Math.abs(w) > 0.02) { const sn = Math.sin(th), cs = Math.cos(th); x += (vx * sn - vy * (1 - cs)) / w; y += (vx * (1 - cs) + vy * sn) / w; const nx = vx * cs - vy * sn; vy = vx * sn + vy * cs; vx = nx; } else { x += vx * age; y += vy * age; }
    const h = h0 + th, far = Math.hypot(x - c.x, y - c.y), k = far > 12 || !c.netOn ? 1 : 0.10; c.netOn = true; c.x += c.vx / 120 * (k < 1 ? 1 : 0); c.y += c.vy / 120 * (k < 1 ? 1 : 0); c.x += (x - c.x) * k; c.y += (y - c.y) * k; c.h = wrapPi(c.h + wrapPi(h - c.h) * Math.min(1, k * 1.6)); c.vx = vx; c.vy = vy; c.r = r; c.st = a[6] / 100; c.v = Math.hypot(vx, vy); const ch = Math.cos(c.h), sh = Math.sin(c.h); c.u = vx * ch + vy * sh; c.w = -vx * sh + vy * ch; c.wheel = c.st * 0.12 + Math.atan2(c.w + 1.75 * r, Math.max(4, c.u)); c.ay = clamp(c.v * r, -60, 60); const f = a[8]; c.boosting = !!(f & 1); c.inp.throttle = f & 2 ? 1 : 0; c.drive = f & 2 ? 5 : 0; c.braking = f & 4 ? 30 : 0; c.ax = f & 4 ? -35 : f & 2 ? 6 : 0; const tr = race.track, A = tr.arc; if (A) { if (far > 12 || k === 1) c.i = tr.nodeAt(a[7] / 10); } else if (far > 40) c.i = tr.find(c.x, c.y); tr.locate(c); c.surfL = tr.surface(c.i, c.d + 0.85); c.surfR = tr.surface(c.i, c.d - 0.85); c.prog = a[7] / 10 + c.v * age; c.lastS = c.s; c.lap = a[11]; if (a[10] > 0) c.best = a[10] / 1000;
    if (a.length > 15) { const g = a[13], z = a[12] / 100; if (A) { c.vz = c.v * tr.at(tr.grade, c.i, c.q) + (z > 0.05 ? (z - (c.hz || 0)) * 6 : 0); c.hz += (z - c.hz) * (k < 1 ? 0.12 : 1); c.air = z > 0.05 ? 1 : 0; c.fall = g & 16 ? 1 : 0; } c.turbo = g & 1 ? 0.2 : 0; c.emp = g & 4 ? 0.2 : 0; c.slick = g & 8 ? 0.2 : 0; if (g & 2) c.shield = Math.max(c.shield || 0, 0.4); else if (race.items) c.shield = 0; c.spin = a[14] / 100; c.trick = a[15] / 100; }
    if (f & 8 && !c.done) { c.done = true; c.total = a[9] / 1000; c.pen = 0; race.finishOrder.push(c); if (!race.leaderDone) { race.leaderDone = true; race.endT = race.t + 45; } race.emit('finish', { car: c, place: race.finishOrder.length }); }
  }
  finished() { this.pulse(this.race, this.mine); }
  /** Koniec jazdy, zostajemy w pokoju. */
  leave() { this.race = null; delete this.me.k; delete this.me.b; this.#publish(true); }
  async close() { clearInterval(this.timer); this.race = null; await this.t.leave(); }
}
