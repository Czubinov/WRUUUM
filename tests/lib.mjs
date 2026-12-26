// Pomocnicze: składanie wyścigów w Node z tych samych modułów co gra.
import { Track } from '../js/sim/track.js';
import { Race } from '../js/sim/race.js';
import { AI, baseTables } from '../js/sim/ai.js';
import { TRACKS, unpack, trackGeo } from '../js/tracks.js';
import { FIELD } from '../js/teams.js';
import { rng } from '../js/sim/rng.js';
import { HumanBot } from './human.mjs';

const cache = new Map();
export async function load(id) {
  if (!cache.has(id)) { const geo = await trackGeo(id), baked = unpack((await import(`../data/lines/${id}.js`)).default); cache.set(id, { tr: new Track(geo, TRACKS[id], baked), baked }); }
  return cache.get(id);
}
/** Czas optymalny narastająco w węzłach (n+1 wartości), jak w grze. */
export function refTimes(tr, baked) { const n = tr.n, T = new Float64Array(n + 1); for (let i = 0; i < n; i++) T[i + 1] = T[i] + tr.ds * 2 / (baked.p[i] + baked.p[(i + 1) % n]); const k = baked.T / T[n]; for (let i = 0; i <= n; i++) T[i] *= k; return T; }

/** grid: tablica opisów od pole position: { ai: poziom, rank } albo { human: opcje, grip, line } */
export async function makeRace(id, grid, { laps = 3, seed = 1, hold = 1.2, items = false } = {}) {
  const { tr, baked } = await load(id), rnd = rng(seed * 7919 + 17);
  const entries = grid.map((g, i) => ({ name: g.name || FIELD[i].name, team: FIELD[i].team, kind: g.human ? 'player' : 'ai', driver: g.human ? new HumanBot(tr, baseTables(tr, { ...baked, d: baked.a }, g.grip ?? 0.9, g.line ?? 0.9), { rnd, ...g.human }) : new AI(tr, baked, g.ai, { rnd, rank: g.rank || 0 }) }));
  return new Race({ track: tr, entries, laps, ref: refTimes(tr, baked), lightsHold: hold, items, rnd });
}
export function runRace(race, maxT = 600) {
  const st = { crash: 0, hard: 0, wall: 0, reset: 0, pen: 0, pass: 0 }; while (!race.over && race.t < maxT) { race.step(); for (const e of race.drain()) { if (e.type === 'crash') { st.crash++; if (e.f > 5) st.hard++; } else if (e.type === 'wall') st.wall++; else if (e.type === 'reset') st.reset++; else if (e.type === 'penalty') st.pen++; else if (e.type === 'pos' && e.to < e.from) st.pass++; } }
  return st;
}
