#!/usr/bin/env node
// Strojenie wag walki na torach arcade (js/sim/craft.js).
// Losuje zestawy wag, rozgrywa nimi wyścigi z niemal bezbłędnym symulowanym graczem, który startuje przed Maszyną,
// i zostawia zestawy, które wygrywają częściej i wyżej. Wszystkie zestawy w jednej serii dostają te same wyścigi.
//   node tools/craft.mjs [minuty = 10] [wątki]     szuka lepszych wag i wypisuje najlepsze
//   node tools/craft.mjs --check [ile = 24]        tylko sprawdza obecne wagi
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { W } from '../js/sim/craft.js';
import { makeRace } from '../tests/lib.mjs';

// robot szybszy od każdego człowieka: reakcja 60 ms, idealna precyzja, na każdym torze najszybsze ustawienia [przyczepność, linia, wzrok]
const TOP = { lunapark: [1, 1, 0.42], wulkan: [1, 1, 0.42], orbita: [0.94, 0.85, 0.42] }, RACES = { lunapark: 4, wulkan: 12, orbita: 12 };
const RANGE = { keep: [1, 6], wide: [2.04, 2.25], wideT: [0, 0.1], wideK: [2, 8], side: [2.5, 3.3], gap: [5.35, 6.1], gapV: [0, 0.03], win: [6, 26], own: [0, 3], touch: [4, 25], right: [1, 4], ease: [0.06, 0.15], easeMax: [6, 13], home: [0.4, 3], def: [15, 60], defG: [9, 22], defX: [1.8, 4], pace: [0.95, 1], dry: [0, 0.6], pull: [3.5, 7], spare: [0, 0.12], run1: [1, 8], run2: [5, 16] };

/** Jeden wyścig: o ile sekund Maszyna wygrywa z graczem (ujemne = przegrywa). */
async function duel(id, seed) {
  const [grip, line, look] = TOP[id], ai = seed % 3 === 2 ? 3 : 1, human = { look, delay: 0.06, pulse: 0.016, sloppy: 0, steerHelp: 0, analog: true };
  const r = await makeRace(id, [{ human, grip, line, name: 'Robot' }, ...Array.from({ length: ai }, () => ({ ai: 4 }))], { laps: 3, seed }); while (!r.over && r.t < 260) { r.step(); r.drain(); }
  const R = r.results(), me = R.find(q => q.car === r.cars[0]); return me.place === 1 ? me.time - R[1].time : me.time - R[0].time;
}
async function rate(w, seed, races) {
  Object.assign(W, w); let score = 0; const out = {};
  for (const id in races) { const d = []; for (let k = 0; k < races[id]; k++) d.push(await duel(id, seed + k)); const m = d.reduce((a, x) => a + Math.max(-2, Math.min(3, x)) + (x > 0 ? 2 : 0), 0) / d.length; score += m; out[id] = { lost: d.filter(x => x <= 0).length, races: d.length, mean: d.reduce((a, x) => a + x, 0) / d.length }; }
  return { score, out };
}

if (!isMainThread) parentPort.on('message', async ({ id, w, seed, races }) => parentPort.postMessage({ id, ...await rate(w, seed, races) }));
else {
  const check = process.argv[2] === '--check', threads = Math.max(1, +(process.argv[3] || 0) && !check ? +process.argv[3] : availableParallelism() - 1), pool = Array.from({ length: threads }, () => new Worker(fileURLToPath(import.meta.url))), jobs = new Map(), idle = [...pool], queue = []; let next = 0;
  const pump = () => { while (idle.length && queue.length) { const w = idle.pop(), j = queue.shift(); w.job = j; w.postMessage(j); } }, run = (w, seed, races = RACES) => new Promise(done => { const id = next++; jobs.set(id, done); queue.push({ id, w, seed, races }); pump(); });
  for (const w of pool) w.on('message', m => { jobs.get(m.id)(m); jobs.delete(m.id); idle.push(w); pump(); });
  const show = o => Object.entries(o).map(([id, q]) => `${id} ${q.races - q.lost}/${q.races} wygranych, średnio ${q.mean >= 0 ? '+' : ''}${q.mean.toFixed(1)} s`).join(' | ');
  if (check) { const n = +(process.argv[3] || 24), R = await Promise.all(Object.keys(TOP).map(id => run({ ...W }, 5000, { [id]: n }))); for (const r of R) console.log(show(r.out)); }
  else {
    const until = Date.now() + (+(process.argv[2] || 10)) * 60000, gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.283 * Math.random()), names = Object.keys(RANGE), book = new Map(); let elite = [{ ...W }], gen = 0;
    const mutate = w => { const q = { ...w }, k = [2, 4, 7][Math.random() * 3 | 0]; for (let i = 0; i < k; i++) { const n = names[Math.random() * names.length | 0], [a, b] = RANGE[n]; q[n] = +Math.min(b, Math.max(a, q[n] + gauss() * 0.22 * (b - a))).toFixed(4); } return q; };
    while (Date.now() < until) {
      const seed = 20000 + 1000 * gen++, set = elite.slice(0, 3); while (set.length < threads * 3) set.push(mutate(elite[Math.random() * elite.length | 0]));
      const R = await Promise.all(set.map(w => run(w, seed))), mean = R.reduce((a, r) => a + r.score, 0) / R.length;
      set.forEach((w, i) => { const k = JSON.stringify(w), b = book.get(k) || { w, rel: [] }; b.rel.push(R[i].score - mean); b.last = R[i].out; book.set(k, b); }); // mało prób = mało zaufania: średnia ściągnięta do zera
      const top = [...book.values()].map(b => ({ ...b, v: b.rel.reduce((a, x) => a + x, 0) / (b.rel.length + 1) })).sort((a, b) => b.v - a.v).slice(0, 4); elite = top.map(b => b.w);
      console.log(`seria ${gen}: najlepszy zestaw ${top[0].v >= 0 ? '+' : ''}${top[0].v.toFixed(2)} po ${top[0].rel.length} próbach | ${show(top[0].last)}`);
    }
    console.log('\nNajlepsze wagi:\n' + JSON.stringify(elite[0], null, 1));
  }
  for (const w of pool) w.terminate();
}
