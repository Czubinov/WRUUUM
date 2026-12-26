// Pamięć gracza w przeglądarce. Gdy jest niedostępna, gra działa dalej, tylko nic nie pamięta.
const KEY = 'bolid.v1';
export const DEFAULTS = { quality: 'auto', cam: 'chase', steerHelp: null, brakeHelp: null, guide: 'brake', tags: true, touchMode: 'pad', volEngine: 0.7, volFx: 0.8, volMusic: 0.4, mute: false, team: 'husaria', track: 'austria', level: 0, laps: 3, rivals: 11, grid: 'last', ghost: 'best', nick: '', tips: 0, tipsA: 0, tipE: 0, lastGp: 'austria', lastArc: 'lunapark', itemsGp: false, itemsArc: true };
let data = null;
function load() { if (data) return data; try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { data = {}; } data.set = { ...DEFAULTS, ...(data.set || {}) }; data.rec ||= {}; data.wins ||= {}; data.champ ||= null; return data; }
let timer = 0;
export function save() { clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { try { for (const r of Object.values(data.rec)) delete r.ghost; localStorage.setItem(KEY, JSON.stringify(data)); } catch {} } }, 150); }
export const store = { get set() { return load().set; }, get rec() { return load().rec; }, get wins() { return load().wins; }, get champ() { return load().champ; }, set champ(v) { load().champ = v; save(); }, save };

const p2 = n => String(n).padStart(2, '0');
/** 62.3456 -> 1:02,346 */
export function fmt(t, d = 3) { if (!isFinite(t) || t <= 0) return '–:––'; const k = 10 ** d, q = Math.round(t * k), s = Math.floor(q / k), m = Math.floor(s / 60); return `${m}:${p2(s % 60)}${d ? ',' + String(q % k).padStart(d, '0') : ''}`; }
export const gap = (t, d = 3) => (t >= 0 ? '+' : '−') + Math.abs(t).toFixed(d).replace('.', ',');
export const num = (v, d = 1) => v.toFixed(d).replace('.', ',');

/** Duch: próbki [x, y, kąt] co 1/20 s, zapisane jako liczby całkowite w base64. */
export function packGhost(s) { const a = new Int16Array(s.length); for (let i = 0; i < s.length; i += 3) { a[i] = Math.round(s[i] * 16); a[i + 1] = Math.round(s[i + 1] * 16); a[i + 2] = Math.round(s[i + 2] * 5000); } const b = new Uint8Array(a.buffer); let o = ''; for (let i = 0; i < b.length; i += 8192) o += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(o); }
export function unpackGhost(t) { const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); const a = new Int16Array(b.buffer), o = new Float32Array(a.length); for (let i = 0; i < a.length; i += 3) { o[i] = a[i] / 16; o[i + 1] = a[i + 1] / 16; o[i + 2] = a[i + 2] / 5000; } return o; }
export const GHOST_DT = 1 / 20;
