// Testy rdzenia gry w Node:  npm test
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { load, makeRace, runRace, refTimes } from './lib.mjs';
import { Race } from '../js/sim/race.js';
import { AI, LEVELS, baseTables } from '../js/sim/ai.js';
import { makeCar, placeCar, stepCar, hitCars, SPEC } from '../js/sim/car.js';
import { GP_IDS as TRACK_IDS } from '../js/tracks.js'; // tory arcade mają własny plik testów
import { HumanBot } from './human.mjs';
import { rng } from '../js/sim/rng.js';

const solo = async (id, lv, laps = 3, seed = 4) => { const { tr, baked } = await load(id), r = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'a', kind: 'ai', driver: new AI(tr, baked, lv, { rnd: rng(seed) }) }] }), c = r.cars[0]; let off = 0; while (c.lapTimes.length < laps && r.t < 700) { r.step(); if (Math.abs(c.d) - 1 > tr.w[c.i]) off++; } return { best: Math.min(...c.lapTimes), laps: c.lapTimes, off }; };

test('tory: pętla się domyka, bariery są poza jezdnią, start leży na prostej', async () => {
  for (const id of TRACK_IDS) { const { tr } = await load(id); for (let i = 0; i < tr.n; i++) { const j = (i + 1) % tr.n, d = Math.hypot(tr.x[j] - tr.x[i], tr.y[j] - tr.y[i]); assert.ok(d > 1.5 && d < 2.5, `${id} odstęp węzłów ${i}: ${d}`); assert.ok(tr.bl[i] > tr.w[i] + 1.5 && tr.br[i] > tr.w[i] + 1.5, `${id} bariera ${i}`); assert.ok(Math.abs(tr.k[i]) < 1 / 15, `${id} za ciasny łuk ${i}`); } for (let i = -80; i < 40; i++) assert.ok(Math.abs(tr.k[(i + tr.n) % tr.n]) < 1 / 180, `${id} zakręt na polach startowych`); }
});

test('Maszyna nie oszukuje: jej zapisane wejścia, odtworzone na aucie gracza, dają ten sam przejazd', async () => {
  const { tr, baked } = await load('austria'), run = (kind, driver) => { const r = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'a', kind, driver }] }), c = r.cars[0], tape = []; for (let i = 0; i < 120 * 62; i++) { r.step(); tape.push({ ...c.inp }); } return { c, tape }; };
  const A = run('ai', new AI(tr, baked, 4, { rnd: rng(2) })); for (const inp of A.tape) { assert.ok(Math.abs(inp.steer) <= 1 && inp.throttle >= 0 && inp.throttle <= 1 && inp.brake >= 0 && inp.brake <= 1 && (inp.boost === 0 || inp.boost === 1)); assert.deepEqual(Object.keys(inp).sort(), ['boost', 'brake', 'item', 'steer', 'throttle']); }
  let k = 0; const B = run('player', { drive: (r, c, inp) => Object.assign(inp, A.tape[k++]) }); assert.equal(B.c.x, A.c.x); assert.equal(B.c.v, A.c.v); assert.equal(B.c.lapTimes[0], A.c.lapTimes[0]);
});

test('jedna fizyka: moduł AI nie zmienia stanu auta ani parametrów', () => {
  const src = fs.readFileSync(new URL('../js/sim/ai.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../js/sim/follow.js', import.meta.url), 'utf8'); assert.ok(Object.isFrozen(SPEC)); for (const f of ['x', 'y', 'vx', 'vy', 'v', 'h', 'r', 'en', 'st', 'tow', 'prog', 'pen']) assert.ok(!new RegExp(`\\bc\\.${f}\\s*(=|\\+=|-=|\\*=)[^=]`).test(src), `AI pisze do c.${f}`); assert.ok(!/kind\s*===?\s*'player'/.test(src), 'AI traktuje gracza inaczej');
});

test('poziomy: każdy kolejny jest szybszy, Maszyna trzyma się toru', async () => {
  for (const id of TRACK_IDS) { const { baked } = await load(id); let prev = 1e9; for (let lv = 0; lv < LEVELS.length; lv++) { const s = await solo(id, lv, 2); assert.ok(s.best < prev * 0.985, `${id}: ${LEVELS[lv].name} ${s.best} nie jest szybszy od poprzedniego ${prev}`); prev = s.best; if (lv === 4) { assert.ok(s.best < baked.T * 1.004, `${id}: Maszyna ${s.best}, wytrenowany czas ${baked.T}`); assert.equal(s.off, 0, `${id}: Maszyna wyjechała poza tor`); } } }
});

test('autem da się jechać z klawiatury: sztuczny człowiek z samymi klawiszami nie wypada z toru', async () => {
  for (const id of TRACK_IDS) { const { tr, baked } = await load(id), h = new HumanBot(tr, baseTables(tr, { ...baked, d: baked.a }, 0.62, 0.72), { rnd: rng(7), delay: 0.22 }), r = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'h', kind: 'player', driver: h }] }), c = r.cars[0]; let off = 0, n = 0; while (c.lapTimes.length < 2 && r.t < 400) { r.step(); n++; if (Math.abs(c.d) - 1 > tr.w[c.i]) off++; } assert.equal(c.lapTimes.length, 2); assert.ok(off / n < 0.02, `${id}: ${(off / n * 100).toFixed(1)}% poza torem`); }
});

test('Maszyna wygrywa ze świetnym graczem nawet wtedy, gdy on startuje z pole position', async () => {
  const pro = { human: { steerHelp: 0, delay: 0.14, analog: true, pulse: 0.03, sloppy: 0.008 }, grip: 0.95, line: 0.95, name: 'CZŁOWIEK' };
  for (const id of TRACK_IDS) for (const seed of [3, 8]) { const grid = [pro, ...Array.from({ length: 9 }, (_, i) => ({ ai: 4, rank: i / 8 }))], r = await makeRace(id, grid, { laps: 3, seed }); runRace(r); const R = r.results(), me = R.find(q => q.car.name === 'CZŁOWIEK'); assert.ok(me.place > 1, `${id}/${seed}: człowiek wygrał`); assert.ok(me.time - R[0].time > 3, `${id}/${seed}: za mała przewaga ${me.time - R[0].time}`); }
});

test('wyścig AI: czysto, bez utknięć, każdy dojeżdża', async () => {
  for (const id of TRACK_IDS) for (const lv of [0, 2, 4]) { const r = await makeRace(id, Array.from({ length: 12 }, (_, i) => ({ ai: lv, rank: i / 11 })), { laps: 2, seed: lv + 5 }), st = runRace(r); assert.ok(r.cars.every(c => c.done), `${id}/${lv}: ktoś nie dojechał`); assert.ok(st.reset <= 1, `${id}/${lv}: ${st.reset} resetów`); assert.ok(st.hard < 30, `${id}/${lv}: ${st.hard} mocnych zderzeń`); }
});

test('tory klasyczne liczą się co do bitu tak samo jak przed dodaniem torów arcade', async () => {
  const gold = { austria: 56.580384154786586, bahrain: 78.24519707132238, suzuka: 76.11178117832185 }; // drugie okrążenie Maszyny w wersji 1
  for (const id of TRACK_IDS) { const { tr, baked } = await load(id), r = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'M', kind: 'ai', driver: new AI(tr, baked, 4, { rnd: rng(5) }) }] }), c = r.cars[0]; while (c.lapTimes.length < 2 && r.t < 500) r.step(); assert.ok(Math.abs(c.lapTimes[1] - gold[id]) < 1e-9, `${id}: ${c.lapTimes[1]} zamiast ${gold[id]}`); }
});

test('zderzenie jest symetryczne i nie dodaje energii', async () => {
  const { tr } = await load('bahrain'), a = makeCar(0), b = makeCar(1); placeCar(a, tr, 200, 0, 80); placeCar(b, tr, 204.8, 0.4, 60); const E = c => c.vx ** 2 + c.vy ** 2, P0 = [a.vx + b.vx, a.vy + b.vy], e0 = E(a) + E(b); const f = hitCars(a, b); assert.ok(f > 0); assert.ok(Math.abs(a.vx + b.vx - P0[0]) < 1e-9 && Math.abs(a.vy + b.vy - P0[1]) < 1e-9, 'pęd'); assert.ok(E(a) + E(b) <= e0 + 1e-6, 'energia');
});

test('ścięcie szykany daje karę, zwykły wyjazd szeroko nie', async () => {
  const { tr, baked } = await load('suzuka'), ref = refTimes(tr, baked), go = cut => { const drv = { drive: (r, c, inp) => { inp.throttle = 1; inp.brake = 0; inp.steer = 0; } }, r = new Race({ track: tr, laps: 3, ref, entries: [{ name: 'x', kind: 'ai', driver: drv }] }), c = r.cars[0]; r.t = r.goT + 1; r.phase = 'run'; c.launch = 0; const a = tr.corners.find(q => q[0] === 16)[1] - 45; let pen = 0; c.prog = a * tr.ds; for (let k = 0; k < 150; k++) { const i = (a + k) % tr.n, s = i * tr.ds, d = cut && k > 40 && k < 95 ? tr.w[i] + 2 : !cut && k > 40 && k < 60 ? -(tr.w[i] + 1.6) : 0; placeCar(c, tr, s, d, 60); c.lastS = (c.s - tr.ds + tr.length) % tr.length; r.t += tr.ds / (cut ? 75 : 30); const keep = [c.x, c.y]; r.step(); [c.x, c.y] = keep; for (const e of r.drain()) if (e.type === 'penalty') pen += e.sec; } return pen; };
  assert.ok(go(true) > 0, 'ścięcie bez kary'); assert.equal(go(false), 0, 'kara za wyjazd szeroko');
});

test('start: przytrzymany gaz jest bezpieczny, trafiony w punkt szybszy', async () => {
  const { tr } = await load('austria'), run = press => { const drv = { drive: (r, c, inp) => { inp.throttle = r.t >= r.goT + press ? 1 : 0; inp.brake = inp.steer = inp.boost = 0; } }, r = new Race({ track: tr, laps: 1, entries: [{ name: 'x', kind: 'ai', driver: drv }] }); while (r.t < r.goT + 2) r.step(); return r.cars[0]; }; const held = run(-3), exact = run(0.01), late = run(0.5); assert.ok(exact.prog > held.prog + 0.5); assert.ok(held.prog > late.prog); assert.ok(exact.launch < 0.03);
});
