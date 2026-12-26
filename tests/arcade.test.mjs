// Tory arcade i power-upy:  npm test
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { load, makeRace, runRace } from './lib.mjs';
import { Race } from '../js/sim/race.js';
import { AI, LEVELS, baseTables } from '../js/sim/ai.js';
import { makeCar, placeCar, stepCar, SPEC } from '../js/sim/car.js';
import { RULES, KINDS } from '../js/sim/items.js';
import { ARC_IDS } from '../js/tracks.js';
import { HumanBot } from './human.mjs';
import { rng } from '../js/sim/rng.js';

const V = (A, i) => [A[3 * i], A[3 * i + 1], A[3 * i + 2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const solo = async (id, driver, { laps = 2, kind = 'ai' } = {}) => { const { tr } = await load(id), r = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'a', kind, driver }] }), c = r.cars[0], n = { wall: 0, fall: 0, tricks: 0, flop: 0 }; while (c.lapTimes.length < laps && r.t < 300) { r.step(); for (const e of r.drain()) { if (e.type === 'wall') n.wall++; if (e.type === 'fall') n.fall++; if (e.type === 'land') { n.tricks += e.tricks; n.flop += e.flop; } } } return { ...n, best: Math.min(...c.lapTimes), laps: c.lapTimes }; };

test('wstęga się domyka, nie wchodzi sama w siebie, a pola startowe są równe', async () => {
  for (const id of ARC_IDS) {
    const { tr } = await load(id), g = tr.arc, n = tr.n; if (!g.cut.length) for (const q of g.close.slice(0, 3)) assert.ok(Math.abs(q) < 1e-6, `${id}: tor się nie domyka (${q})`);
    for (let i = 0; i < n; i++) { assert.ok(Math.abs(tr.k[i]) < 1 / 24, `${id}: za ciasny łuk ${i}`); const T = V(g.T, i), B = V(g.B, i), N = V(g.N, i); assert.ok(Math.abs(dot(T, B)) + Math.abs(dot(T, N)) + Math.abs(dot(B, N)) < 1e-6, 'ramka nie jest prostokątna'); }
    for (let i = n - 90; i < n; i++) { assert.ok(Math.abs(tr.k[i]) < 1e-3 && Math.abs(tr.grade[i]) < 0.02 && g.nz[i] > 0.99, `${id}: krzywe pola startowe`); }
    for (let i = 0; i < n; i += 2) for (let j = i + 20; j < n; j += 2) { if (Math.min(j - i, n - (j - i)) < 20) continue; const a = V(g.P, i), b = V(g.P, j), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; if (dot(d, d) > 400) continue; const t = dot(d, V(g.T, i)), l = dot(d, V(g.B, i)), h = dot(d, V(g.N, i)); assert.ok(!(Math.abs(t) < 3 && Math.abs(l) < 15 && Math.abs(h) < 4.5), `${id}: droga przecina samą siebie przy ${i}/${j}`); }
  }
});

test('meta: przejście na drugi koniec rozwinięcia nie zmienia ruchu auta', async () => {
  for (const id of ARC_IDS) { const { tr } = await load(id), c = makeCar(0), inp = { steer: 0, throttle: 0.6, brake: 0, boost: 0 }; placeCar(c, tr, tr.length - 12, 1.5, 60); let prev = { ...c }; for (let k = 0; k < 60; k++) { stepCar(c, inp, tr, 1 / 120); assert.ok(Math.abs(c.v - prev.v) < 0.3 && Math.abs(c.d - prev.d) < 0.05, `${id}: skok na mecie`); let ds = c.s - prev.s; if (ds < -100) ds += tr.length; assert.ok(ds > 0.3 && ds < 0.8, `${id}: droga skoczyła o ${ds}`); prev = { ...c }; } assert.ok(c.s < 40, 'auto nie przejechało mety'); }
});

test('Maszyna nie oszukuje na torze arcade: jej wejścia na aucie gracza dają ten sam przejazd, z lotami i beczkami', async () => {
  for (const id of ARC_IDS) { const { tr, baked } = await load(id), run = (kind, driver) => { const r = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'a', kind, driver }] }), c = r.cars[0], tape = []; for (let i = 0; i < 120 * 45; i++) { r.step(); tape.push({ ...c.inp }); } return { c, tape }; }, A = run('ai', new AI(tr, baked, 4, { rnd: rng(2) })); for (const q of A.tape) { assert.ok(Math.abs(q.steer) <= 1 && q.throttle >= 0 && q.throttle <= 1 && q.brake >= 0 && q.brake <= 1); assert.deepEqual(Object.keys(q).sort(), ['boost', 'brake', 'item', 'steer', 'throttle']); } let k = 0; const B = run('player', { drive: (r, c, inp) => Object.assign(inp, A.tape[k++]) }); for (const f of ['x', 'y', 'z', 'v', 'en']) assert.equal(B.c[f], A.c[f], `${id}: ${f}`); }
});

test('poziomy na torach arcade: każdy kolejny szybszy, Maszyna bez upadków', async () => {
  for (const id of ARC_IDS) { const { tr, baked } = await load(id); let prev = 1e9; for (let lv = 0; lv < LEVELS.length; lv++) { const s = await solo(id, new AI(tr, baked, lv, { rnd: rng(4) })); assert.ok(s.best < prev * 0.99, `${id}: ${LEVELS[lv].name} ${s.best} po ${prev}`); prev = s.best; if (lv > 2) assert.equal(s.fall, 0, `${id}: ${LEVELS[lv].name} spada`); if (lv === 4) assert.ok(s.tricks > 0, `${id}: Maszyna nie robi beczek`); } }
});

test('klawiatura wystarcza: sztuczny nowicjusz przejeżdża każdy tor', async () => {
  for (const id of ARC_IDS) { const { tr, baked } = await load(id), s = await solo(id, new HumanBot(tr, baseTables(tr, { ...baked, d: baked.a }, 0.55, 0.6), { rnd: rng(3), delay: 0.28, sloppy: 0.05 }), { kind: 'player' }); assert.equal(s.laps.length, 2, `${id}: nie dojechał`); assert.ok(s.fall <= 1 && s.wall <= 12, `${id}: upadki ${s.fall}, ściany ${s.wall}`); assert.ok(s.best < baked.tt * 1.6, `${id}: za wolno ${s.best}`); }
});

test('skok: z rozpędu się udaje, za wolny kończy się powrotem na tor za luką', async () => {
  for (const id of ARC_IDS) { const { tr } = await load(id); for (const J of tr.arc.jumps) { if (J.land < 0) continue; const go = v => { const r = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'x', kind: 'ai', driver: { drive: (q, c, inp) => { inp.steer = 0; inp.throttle = 0; inp.brake = 0; inp.boost = 0; } } }] }), c = r.cars[0]; placeCar(c, tr, J.lip - 6, 0, v); c.lastS = c.s; c.prog = c.s; c.lap = 1; let fall = 0; for (let k = 0; k < 120 * 5; k++) { r.step(); for (const e of r.drain()) if (e.type === 'fall') fall++; } return { fall, s: c.s, c }; }; const fast = go(62), slow = go(24); assert.equal(fast.fall, 0, `${id}: 62 m/s nie doleciało`); assert.ok(fast.s > J.land, `${id}: auto przed lądowiskiem`); assert.equal(slow.fall, 1, `${id}: 24 m/s powinno spaść`); assert.ok(slow.s > J.land && !slow.c.air, `${id}: brak powrotu za luką`); } }
});

test('beczka: dokończona ładuje baterię, niedokończona kosztuje prędkość', async () => {
  const { tr } = await load('wulkan'), J = tr.arc.jumps[0], fly = press => { const c = makeCar(0), inp = { steer: 0, throttle: 1, brake: 0, boost: 0 }; placeCar(c, tr, J.lip - 4, 0, 80); c.en = 0.2; let t = 0, won = 0, flop = 0; for (let k = 0; k < 600; k++) { if (c.air > 0) t += 1 / 120; inp.boost = press(t, c) ? 1 : 0; stepCar(c, inp, tr, 1 / 120); won += c.won; flop += c.flop; c.won = c.flop = 0; if (t > 0 && !c.air) break; } return { c, won, flop, t }; };
  const none = fly(() => false), good = fly(t => t > 0.1 && t < 0.2), late = fly(t => t > none.t - 0.3); assert.equal(good.won, 1); assert.ok(good.c.en > none.c.en + SPEC.trickE - 0.01, 'brak energii za beczkę'); assert.equal(late.flop, 1); assert.ok(late.c.v < none.c.v - 3, 'niedokończona beczka nic nie kosztuje');
});

test('power-upy: te same zasady dla gracza i AI', async () => {
  const src = fs.readFileSync(new URL('../js/sim/items.js', import.meta.url), 'utf8'); assert.ok(!/'player'|'ai'/.test(src), 'zasady rozróżniają gracza i AI'); assert.ok(Object.isFrozen(RULES));
  const r = await makeRace('lunapark', [{ ai: 2 }, { ai: 2 }, { ai: 2 }], { items: true, seed: 2 }); while (r.phase === 'grid' || r.t < r.goT + 3) r.step(); r.drain(); const I = r.items, [a, b] = r.cars; const near = g => { placeCar(b, r.track, a.s + g, a.d, a.v); b.lastS = b.s; b.shield = b.safe = b.spin = 0; };
  near(30); I.fire('rakieta', a, { id: 1, s: a.s, d: a.d, v: a.v }, true); let hit = 0; for (let k = 0; k < 240 && !hit; k++) { r.step(); for (const e of r.drain()) if (e.type === 'hit' && e.car === b) hit = 1; } assert.ok(hit, 'rakieta nie trafia auta 30 m z przodu'); assert.ok(b.spin > 0);
  near(30); b.shield = 5; I.rockets.length = 0; I.fire('rakieta', a, { id: 2, s: a.s, d: a.d, v: a.v }, true); let block = 0; hit = 0; for (let k = 0; k < 240 && !block; k++) { r.step(); for (const e of r.drain()) { if (e.type === 'block' && e.car === b) block = 1; if (e.type === 'hit' && e.car === b) hit = 1; } } assert.ok(block && !hit, 'tarcza nie zatrzymuje rakiety');
  near(25); b.safe = 0; I.fire('impuls', a, { id: 3, s: a.s, d: a.d, v: a.v }, true); assert.ok(b.emp > 0, 'impuls nie działa'); assert.equal(a.emp > 0, false, 'impuls gasi własny silnik');
  const W0 = I.weights(0, true), W1 = I.weights(1, false); assert.equal(W0.rakieta, 0, 'lider nie ma w kogo strzelać'); for (const k of KINDS) assert.ok(W1[k] > 0); assert.ok(W1.turbo > W0.turbo && W1.olej < W0.olej);
});

test('wyścig AI z power-upami: każdy dojeżdża', async () => {
  for (const id of ARC_IDS) for (const lv of [0, 4]) { const r = await makeRace(id, Array.from({ length: 12 }, (_, i) => ({ ai: lv, rank: i / 11 })), { laps: 2, seed: lv + 5, items: true }), st = runRace(r); assert.ok(r.cars.every(c => c.done), `${id}/${lv}: ktoś nie dojechał`); assert.ok(st.reset <= 8, `${id}/${lv}: ${st.reset} powrotów na tor`); }
});

test('Maszyna wygrywa z niemal bezbłędnym graczem, który startuje przed nią, blokuje i spycha', async () => {
  const human = { steerHelp: 0, delay: 0.1, analog: true, pulse: 0.016, sloppy: 0.006, look: 0.45 }; // refleks lepszy niż u najlepszych ludzi
  for (const id of ARC_IDS) for (const [items, dirty] of [[false, ''], [true, ''], [false, 'block'], [true, 'ram']]) {
    const r = await makeRace(id, [{ human: { ...human, dirty }, grip: 1, line: 1, name: 'CZŁOWIEK' }, { ai: 4 }, { ai: 4 }], { laps: 3, seed: 4, items }); runRace(r); const me = r.results().find(q => q.car.name === 'CZŁOWIEK'); assert.ok(me.place > 1, `${id}, power-upy: ${items}, ${dirty || 'czysta jazda'}: człowiek wygrał`);
  }
});
test('AI samo odjeżdża od bandy, nawet na przechylonym torze', async () => {
  for (const id of ARC_IDS) { const { tr } = await load(id); for (const side of [1, -1]) for (const s of [0.15, 0.4, 0.63, 0.8].map(f => f * tr.length)) {
    const r = await makeRace(id, [{ ai: 4 }], { laps: 9, seed: 2 }), c = r.cars[0]; while (r.t < r.goT + 4) r.step(); if (tr.arc.fly[tr.nodeAt(s)]) continue; placeCar(c, tr, s, side * (tr.w[tr.nodeAt(s)] - 0.6), 1); c.h += side * 0.18; let v = 0; for (let k = 0; k < 120 * 4; k++) { r.step(); v = Math.max(v, c.v); } assert.ok(v > 14, `${id} s=${s | 0} strona ${side}: utknął, ${v.toFixed(1)} m/s`);
  } }
});
