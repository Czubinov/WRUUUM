// Tekstury rysowane w locie na canvasie: ziarno asfaltu, bandy, tłum, poświaty.
import * as THREE from '../../vendor/three.js';
import { BRANDS } from './themes.js';
import { rng } from './geo.js';

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
function tex(c, { repeat = true, srgb = true, aniso = 4, mips = true } = {}) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso; t.generateMipmaps = mips; if (!mips) t.minFilter = THREE.LinearFilter; return t;
}

/** Ziarno: jasne, bo mnoży się przez kolor wierzchołków. */
export function grain(size, lo, hi, blobs, seed, aniso, soft = 1) {
  const [c, g] = canvas(size, size), R = rng(seed), d = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const v = lo + (hi - lo) * R(); d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255; }
  g.putImageData(d, 0, 0);
  for (let i = 0; i < blobs; i++) { const x = R() * size, y = R() * size, r = 3 + R() * size * 0.09, a = (0.03 + R() * 0.05) * soft; for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { g.fillStyle = R() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`; g.beginPath(); g.ellipse(x + ox, y + oy, r, r * (0.5 + R() * 0.5), R() * 3, 0, 7); g.fill(); } }
  return tex(c, { aniso });
}

/** Atlas band: rząd 0 marki, rząd 1 gładka bariera, rząd 2 opony. */
export function wallAtlas(th, aniso) {
  const W = 2048, [c, g] = canvas(W, 384), n = BRANDS.length, w = W / n;
  BRANDS.forEach(([name, bg, fg], i) => {
    g.fillStyle = bg; g.fillRect(i * w, 0, w, 128); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let s = 92; do { g.font = `italic 900 ${s}px "Archivo", "Arial Black", Arial, sans-serif`; s -= 3; } while (g.measureText(name).width > w * 0.86); g.fillText(name, i * w + w / 2, 70);
    g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(i * w, 118, w, 10); g.fillRect(i * w, 0, 3, 128);
  });
  for (let i = 0; i < 32; i++) { const x = i * 64; g.fillStyle = th.wall; g.fillRect(x, 128, 64, 128); g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(x, 164, 64, 5); g.fillRect(x, 210, 64, 5); g.fillStyle = i % 8 < 4 ? th.kerb[0] : th.tyre[1]; g.fillRect(x, 128, 64, 22); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, 128, 3, 128); }
  for (let i = 0; i < 64; i++) for (let r = 0; r < 4; r++) { const x = i * 32 + 16, y = 256 + r * 32 + 16; g.fillStyle = r === 0 ? (Math.floor(i / 4) % 2 ? th.tyre[1] : th.tyre[2]) : th.tyre[0]; g.fillRect(x - 16, y - 16, 32, 32); g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x - 16, y + 11, 32, 5); g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(x - 13, y - 13, 9, 22); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 13, y - 16, 3, 32); }
  return tex(c, { aniso });
}

/** Tłum na trybunie: rzędy kolorowych kibiców. */
export function crowd(th, seed = 3) {
  const [c, g] = canvas(2048, 128), R = rng(seed); g.scale(2, 2); g.fillStyle = th.seats[0]; g.fillRect(0, 0, 1024, 64); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 0, 1024, 64); const skin = ['#f1c9a5', '#d9a27a', '#8d5a3a', '#f7d9bf', '#b97c52'], cl = ['#ffffff', '#ffd21f', '#e3372c', '#1f6fc4', '#17181d', '#12a36b', '#ff8fb3', '#f2f2ee', '#ff7a1f', '#6ac7ff'];
  for (let i = 0; i < 64; i++) { if (R() < 0.12) { g.fillStyle = th.seats[1 + (i % 2)]; g.fillRect(i * 16 + 2, 30, 12, 34); continue; } const x = i * 16 + 8 + (R() - 0.5) * 4, y = 9 + R() * 7; g.fillStyle = cl[Math.floor(R() * cl.length)]; g.beginPath(); g.roundRect(x - 7, y + 8, 14, 60, 5); g.fill(); if (R() < 0.18) { g.fillRect(x - 9, y - 10, 4, 24); g.fillRect(x + 5, y - 10, 4, 24); } g.fillStyle = skin[Math.floor(R() * skin.length)]; g.beginPath(); g.arc(x, y + 3, 5.4, 0, 7); g.fill(); g.fillStyle = R() < 0.5 ? '#2a1c14' : cl[Math.floor(R() * cl.length)]; g.beginPath(); g.arc(x, y + 1, 5.6, Math.PI, 0); g.fill(); }
  return tex(c, { aniso: 4 });
}

/** Miękki krążek: poświaty, dym, cienie. */
export function glow(size = 128, stops = [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]) {
  const [c, g] = canvas(size, size), q = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2); for (const [o, s] of stops) q.addColorStop(o, s); g.fillStyle = q; g.fillRect(0, 0, size, size); return tex(c, { repeat: false });
}
/** Cień pod autem. */
export function carShadow() { // miękkie krawędzie z nakładanych warstw (Safari nie zna filtra blur na canvasie)
  const [c, g] = canvas(128, 256), N = 14; g.fillStyle = `rgba(0,0,0,${1 / N * 1.25})`; for (let i = 0; i < N; i++) { const q = 13 - i * 1.7; g.beginPath(); g.roundRect(26 - q, 22 - q, 76 + 2 * q, 212 + 2 * q, 18 + q); g.fill(); g.beginPath(); g.roundRect(17 - q * 0.7, 172 - q, 94 + 1.4 * q, 48 + 2 * q, 10 + q); g.fill(); } return tex(c, { repeat: false });
}
/** Tablica z napisem. */
export function label(text, bg, fg, w = 128, h = 128, font = 72) {
  const [c, g] = canvas(w, h); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `900 ${font}px "Archivo", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + font * 0.05); return tex(c, { repeat: false });
}
