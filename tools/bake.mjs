#!/usr/bin/env node
// Etap 2 budowy torów: krawężniki, optymalny tor jazdy AI, mapa opłacalności boostu.
// node tools/bake.mjs [id ...] [--sec 60]    Kontynuuje od poprzedniego wyniku; --fresh zaczyna od zera.
import fs from 'node:fs';
import { Track } from '../js/sim/track.js';
import { TRACKS, unpack, trackGeo } from '../js/tracks.js';
import { LineSearch, lineBounds } from './lib/optline.mjs';
import { Refiner } from './lib/refine.mjs';
import { Race } from '../js/sim/race.js';
import { AI } from '../js/sim/ai.js';
import { rng } from '../js/sim/rng.js';
import { pathGeometry, ribbonPath, vlim } from '../js/sim/line.js';

const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const sec = +(opt('--sec') || 60), fresh = args.includes('--fresh'), seed = +(opt('--seed') || Date.now() % 1e6), ids = args.filter((a, i) => TRACKS[a] && !String(args[i - 1]).startsWith('--'));
const root = new URL('..', import.meta.url).pathname, MARGIN = 1.0, KERB_USE = 1.5;
fs.mkdirSync(root + 'data/lines', { recursive: true });

/** Krawężniki tam, gdzie optymalna linia dotyka krawędzi w zakręcie lub na jego wyjściu. */
function findKerbs(tr, L) {
  const n = tr.n, out = [], w = q => ((q % n) + n) % n;
  const near = new Float64Array(n); for (let i = 0; i < n; i++) { let k = 0; for (let j = -22; j <= 22; j++) k = Math.max(k, Math.abs(tr.k[w(i + j)])); near[i] = k; }
  for (const side of [1, -1]) {
    const on = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const edge = side > 0 ? L.hi[i] - L.d[i] : L.d[i] - L.lo[i]; if (edge < 0.75 && near[i] > 1 / 320) on[i] = 1; }
    const grow = new Uint8Array(n); for (let i = 0; i < n; i++) if (on[i]) for (let j = -5; j <= 6; j++) grow[w(i + j)] = 1;
    let s = 0; while (s < n && grow[s]) s++; if (s === n) continue;
    for (let q = 1; q <= n; q++) { let i = w(s + q); if (!grow[i]) continue; let a = i, c = 0; while (grow[w(a + c + 1)]) c++; q += c; if (c < 9) continue; let b = c; if (c > 62) b = 62; out.push([side, a, w(a + b), 1.6]); }
  }
  return out;
}

async function bake(id) {
  const log = m => console.log(`${id.padEnd(8)} ${m}`), geo = await trackGeo(id), arc = !!geo.arc, file = `${root}data/lines/${id}.js`;
  let prev = null; if (!fresh && fs.existsSync(file)) prev = unpack((await import(file)).default);
  let kerbs, tr, d0, m0;
  if (prev && prev.d.length !== geo.n) { log('inna długość toru: zaczynam od zera'); prev = null; }
  if (prev) { kerbs = prev.kerbs; tr = new Track(geo, TRACKS[id], { kerbs }); d0 = prev.d; m0 = prev.m; }
  else {
    const bare = new Track(geo, TRACKS[id]), A = new LineSearch(bare, { margin: MARGIN, kerbUse: 0 }); A.search(sec * 0.25, seed); log(`profil bez krawężników ${A.T.toFixed(3)}`);
    kerbs = arc ? [] : findKerbs(bare, A); tr = new Track(geo, TRACKS[id], { kerbs });
    const C = new LineSearch(tr, { margin: MARGIN, kerbUse: KERB_USE, start: A.d }); C.search(sec * 0.35, seed + 1); log(`profil z krawężnikami ${C.T.toFixed(3)} (${kerbs.length} krawężników)`); d0 = C.d;
  }
  const qss = new LineSearch(tr, { margin: MARGIN, kerbUse: KERB_USE, start: d0 }); qss.search(prev ? 6 : 1, seed + 5);
  const r = new Refiner(tr, d0, lineBounds(tr, MARGIN, KERB_USE)); if (m0) { r.m.set(m0); r.lim(0, tr.n * 2, true); r.lap(); }
  const before = r.T + r.pen * r.P; log(`trening: start ${r.T.toFixed(3)} kara ${r.P.toFixed(4)}`);
  const o = r.search(prev ? sec : sec * 0.55, seed + 2, m => log(m)); log(`trening: koniec ${r.T.toFixed(3)} kara ${r.P.toFixed(4)} prób ${o.it}`);
  if (prev && r.T + r.pen * r.P > before) { log('bez poprawy'); }

  // Z boostem albo w tunelu auto dojeżdża do łuków szybciej niż w treningu. Limit prędkości nie może więc przekraczać tego,
  // na co pozwala przyczepność na RZECZYWIŚCIE przejechanej ścieżce; prędkości z treningu zostają nietknięte.
  {
    const v = r.actV(), dA = r.actD(), nn = tr.n, X = new Float64Array(nn), Y = new Float64Array(nn), K = new Float64Array(nn), dsA = new Float64Array(nn), m1 = Float64Array.from(r.m), T1 = r.T; for (let i = 0; i < nn; i++) { X[i] = tr.x[i] - tr.ty[i] * dA[i]; Y[i] = tr.y[i] + tr.tx[i] * dA[i]; } if (arc) ribbonPath(tr, dA, K, dsA, X); else pathGeometry(X, Y, nn, K, dsA); const Ks = K.map((_, i) => { let a = 0, w = 0; for (let k = -4; k <= 4; k++) { const q = 1 + Math.cos(Math.PI * k / 5); a += q * K[(i + k + nn) % nn]; w += q; } return a / w; });
    let best = { off: r.boosted(), m: m1, g: 0 }; for (const g of [1.0, 0.985, 0.97, 0.955, 0.94]) { for (let i = 0; i < nn; i++) r.m[i] = Math.min(m1[i], Math.max(v[i] * 1.006, vlim(tr, i, Ks[i], g)) / vlim(tr, i, r.R.k[i], 1)); r.lim(0, nn * 2, true); const off = r.boosted(); r.lap(4); if (r.T < T1 + 0.03 && r.P < 0.03 && off < best.off - 0.005) best = { off, m: r.m.slice(), g }; } r.m.set(best.m); r.lim(0, nn * 2, true); r.lap(4); log(`kontrola z boostem i tunelem: poza limitem ${best.off.toFixed(3)} m*s (przyczepność ${best.g}), okrążenie ${T1.toFixed(3)} -> ${r.T.toFixed(3)}`);
  }
  // stan ustalony, zysk z boostu w oknach po 8 węzłów
  const n = tr.n, act = r.actD(), p = r.actV(), W = 8, K = Math.ceil(n / W), bval = new Array(K).fill(0), use = new Array(K).fill(0), T0 = r.T;
  let harvest = r.harvest();
  for (let k = 0; k < K; k++) { const g = r.boostGain(k * W, W); bval[k] = +(g.gain / Math.max(1e-6, g.used)).toFixed(4); if (g.used < 1e-4 || g.gain <= 0) bval[k] = 0; use[k] = g.used; }
  const ord = [...bval.keys()].filter(k => bval[k] > 0).sort((a, b) => bval[b] - bval[a]), bcum = []; let e = 0; for (const k of ord) { e += use[k]; bcum.push([bval[k], +e.toFixed(4)]); }
  const cum = bcum.reverse().filter((_, i) => i % 3 === 0 || i === bcum.length - 1);
  // czas Maszyny w próbie czasowej (pełna bateria na okrążenie): punkt odniesienia dla medali
  const B = unpack({ d: Array.from(r.R.d), a: Array.from(act), m: Array.from(r.m), p: Array.from(p), bval, bcum: cum, harvest, T: T0 }), tt = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'M', kind: 'ai', driver: new AI(tr, B, 4, { rnd: rng(5) }) }] }), mc = tt.cars[0]; while (mc.lapTimes.length < 3 && tt.t < 500) tt.step(); const TT = Math.min(...mc.lapTimes);
  if (arc) { const a = new Race({ track: tr, mode: 'tt', laps: 9, entries: [{ name: 'M', kind: 'ai', driver: new AI(tr, B, 4, { rnd: rng(6) }) }] }), c = a.cars[0]; let won = 0; while (c.lapTimes.length < 2 && a.t < 300) { a.step(); for (const e of a.drain()) if (e.type === 'land' && c.lap === 2) won += e.tricks; } harvest += won * 0.2; log(`beczki na okrążenie: ${won}`); } // udane beczki też ładują baterię
  const R = (a, q) => '[' + Array.from(a, x => +x.toFixed(q)).join(',') + ']';
  fs.writeFileSync(file, `// Wygenerowane przez tools/bake.mjs: krawężniki i tor jazdy wytrenowany na fizyce z js/sim/car.js.\nexport default {\n  id: '${id}', T: ${T0.toFixed(4)}, tt: ${TT.toFixed(4)}, qss: ${qss.T.toFixed(4)}, harvest: ${harvest.toFixed(4)},\n  kerbs: ${JSON.stringify(kerbs)},\n  d: ${R(r.R.d, 5)},\n  a: ${R(act, 5)},\n  m: ${R(r.m, 5)},\n  p: ${R(p, 3)},\n  bval: ${R(bval, 4)},\n  bcum: ${JSON.stringify(cum)},\n};\n`);
  log(`zapisano: ${T0.toFixed(3)} s, z boostem ${TT.toFixed(3)} s, odzysk baterii na okrążenie ${(harvest * 100).toFixed(0)}%, pełny boost wart ${(bcum.length ? bcum[bcum.length - 1][0] : 0)} s/bateria`);
}
await Promise.all((ids.length ? ids : Object.keys(TRACKS)).map(async id => { try { await bake(id); } catch (e) { console.error(id, e); process.exitCode = 1; } }));
