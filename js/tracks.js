// Katalog torów. Nowy tor = geometria w data/tracks, wpis tutaj i `node tools/bake.mjs <id>`.
// Pozycje w metrach od linii mety, zgodnie z kierunkiem jazdy. Strony: L = lewa, R = prawa.
import { GRASS, GRAVEL, TARMAC, SAND } from './sim/track.js';
import { RIBBONS } from './circuits.js';
import { buildRibbon } from './sim/ribbon.js';

export const TRACKS = {
  austria: {
    id: 'austria', name: 'Austria', place: 'Spielberg', country: 'AT', laps: 5, real: { time: 64.314, who: 'pole 2024' },
    blurb: 'Krótkie okrążenie w Alpach: trzy ostre hamowania pod górę, potem szybki zjazd.',
    theme: 'alps', corners: { 1: 'Niki Lauda', 3: 'Remus', 9: 'Jochen Rindt' },
    runoff: { near: GRASS, far: GRASS, nearW: 3 },
    zones: [
      { side: 'L', at: [380, 560], near: TARMAC, far: GRAVEL, nearW: 9 },
      { side: 'L', at: [1310, 1480], near: TARMAC, far: GRAVEL, nearW: 8 },
      { side: 'L', at: [2130, 2300], near: GRAVEL, far: GRAVEL, nearW: 3 },
      { side: 'R', at: [2640, 2820], near: GRASS, far: GRAVEL, nearW: 2 },
      { side: 'R', at: [2960, 3130], near: GRASS, far: GRAVEL, nearW: 2 },
      { side: 'L', at: [3700, 3860], near: GRASS, far: GRAVEL, nearW: 2 },
      { side: 'L', at: [3890, 4060], near: GRASS, far: GRAVEL, nearW: 2 },
      { side: 'R', at: [4060, 4303], near: TARMAC, far: TARMAC, nearW: 4 },
      { side: 'R', at: [0, 330], near: TARMAC, far: TARMAC, nearW: 4 },
    ],
    walls: [{ side: 'R', at: [4130, 4303], gap: 6.4 }, { side: 'R', at: [0, 300], gap: 6.4 }],
  },
  bahrain: {
    id: 'bahrain', name: 'Bahrajn', place: 'Sakhir', country: 'BH', laps: 4, real: { time: 89.179, who: 'pole 2024' },
    blurb: 'Noc na pustyni. Długie proste, mocne hamowania i najwięcej okazji do wyprzedzania.',
    theme: 'desert', corners: { 1: 'Schumacher', 4: 'Czwórka', 8: 'Nawrót', 10: 'Dziesiątka', 11: 'Jedenastka', 14: 'Ostatni' },
    runoff: { near: TARMAC, far: SAND, nearW: 5 },
    zones: [
      { side: 'L', at: [640, 800], near: TARMAC, far: TARMAC, nearW: 14 },
      { side: 'L', at: [1450, 1600], near: TARMAC, far: TARMAC, nearW: 14 },
      { side: 'R', at: [2620, 2760], near: TARMAC, far: GRAVEL, nearW: 9 },
      { side: 'L', at: [2170, 2300], near: TARMAC, far: GRAVEL, nearW: 9 },
      { side: 'L', at: [4830, 4990], near: TARMAC, far: TARMAC, nearW: 12 },
    ],
    walls: [{ side: 'R', at: [5100, 5389], gap: 6.6 }, { side: 'R', at: [0, 430], gap: 6.6 }],
  },
  suzuka: {
    id: 'suzuka', name: 'Japonia', place: 'Suzuka', country: 'JP', laps: 4, real: { time: 88.197, who: 'pole 2024' },
    blurb: 'Jedyna ósemka w kalendarzu. Rytmiczne eski, przejazd pod mostem i 130R bez hamulca.',
    theme: 'sakura', corners: { 1: 'Pierwszy', 3: 'Eski', 7: 'Dunlop', 8: 'Degner', 11: 'Nawrót', 13: 'Łyżka', 15: '130R', 16: 'Szykana' },
    runoff: { near: GRASS, far: GRASS, nearW: 3 },
    zones: [
      { side: 'L', at: [620, 900], near: GRASS, far: GRAVEL, nearW: 3 },
      { side: 'R', at: [1050, 1160], near: GRASS, far: GRAVEL, nearW: 3 }, { side: 'L', at: [1190, 1290], near: GRASS, far: GRAVEL, nearW: 3 },
      { side: 'R', at: [1330, 1450], near: GRASS, far: GRAVEL, nearW: 3 }, { side: 'L', at: [1500, 1640], near: GRASS, far: GRAVEL, nearW: 3 },
      { side: 'L', at: [2210, 2330], near: GRASS, far: GRAVEL, nearW: 2 }, { side: 'L', at: [2420, 2490], near: GRAVEL, far: GRAVEL, nearW: 2 },
      { side: 'R', at: [2860, 2990], near: TARMAC, far: GRAVEL, nearW: 5 },
      { side: 'R', at: [3770, 4010], near: GRASS, far: GRAVEL, nearW: 3 },
      { side: 'R', at: [4960, 5110], near: TARMAC, far: GRAVEL, nearW: 6 },
      { side: 'L', at: [5320, 5440], near: TARMAC, far: GRAVEL, nearW: 7 },
    ],
    walls: [{ side: 'R', at: [5640, 5800], gap: 6.6 }, { side: 'R', at: [0, 430], gap: 6.6 }],
  },
  // --- tory arcade: geometria powstaje z klocków w js/circuits.js ---
  lunapark: { id: 'lunapark', arc: true, name: 'Lunapark', place: 'Dwie pętle i ognisty skok', laps: 4, theme: 'lunapark', blurb: 'Kolejka górska na pełnym gazie: dwie pętle, garby, korkociąg i skok przez płonące obręcze.' },
  wulkan: { id: 'wulkan', arc: true, name: 'Wulkan', place: 'Skok z krateru', laps: 4, theme: 'wulkan', blurb: 'Ślimakiem na szczyt stożka i skok nad prostą startową. Potem ściana lawy i drugi skok.' },
  orbita: { id: 'orbita', arc: true, name: 'Orbita', place: 'Portale na Księżyc', laps: 4, theme: 'orbita', blurb: 'Beczka, podwójna pętla i portal na Księżyc, gdzie mała grawitacja daje najdłuższy lot w grze.' },
};
/** Dwie rodziny torów: prawdziwe i arcade. */
export const GP_IDS = Object.keys(TRACKS).filter(id => !TRACKS[id].arc), ARC_IDS = Object.keys(TRACKS).filter(id => TRACKS[id].arc);
export const TRACK_IDS = Object.keys(TRACKS);

/** Wczytuje geometrię i wypieczone dane toru. */
export async function loadTrackData(id) {
  const [geo, line] = await Promise.all([trackGeo(id), import(`../data/lines/${id}.js`)]);
  return { meta: TRACKS[id], geo, baked: unpack(line.default) };
}
/** Geometria: z pliku (tory prawdziwe) albo z klocków (arcade). */
export async function trackGeo(id) { return TRACKS[id].arc ? buildRibbon(RIBBONS[id]) : (await import(`../data/tracks/${id}.js`)).default; }
export function unpack(b) {
  const F = a => Float64Array.from(a);
  return { ...b, d: F(b.d), a: F(b.a), m: F(b.m), p: F(b.p), bval: expand(b.bval, b.d.length) };
}
function expand(v, n) { const o = new Float64Array(n), w = n / v.length; for (let i = 0; i < n; i++) o[i] = v[Math.min(v.length - 1, Math.floor(i / w))]; return o; }
