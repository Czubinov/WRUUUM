// Start gry: wybór jakości, spięcie modułów, pierwszy ekran.
import { Stage } from './gfx/stage.js';
import { Game } from './game.js';
import { Input } from './ui/input.js';
import { Hud } from './ui/hud.js';
import { UI } from './ui/ui.js';
import { Sound } from './audio/sound.js';
import { store } from './store.js';
import { Board } from './net/board.js';

const $ = s => document.querySelector(s), app = $('#app'), boot = $('#boot');
const fail = (t, d) => { boot.innerHTML = `<b class="fat" style="font-size:34px">${t}</b><span style="max-width:34ch">${d}</span>`; boot.classList.remove('off'); if (!boot.isConnected) app.append(boot); };

/** Auto: telefon dostaje średnią, słabszy sprzęt niską, komputer wysoką. */
function quality() { const q = store.set.quality; if (q !== 'auto') return +q; const phone = matchMedia('(pointer: coarse)').matches, cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4; if (phone) return cores <= 4 || mem <= 3 ? 0 : 1; return cores <= 2 ? 0 : cores <= 4 ? 1 : 2; }

async function main() {
  const set = store.set; if (!store.touched) { /* pierwszy start */ } await Promise.race([Promise.all([document.fonts.load('italic 900 50px Archivo'), document.fonts.load('700 16px Archivo')]).catch(() => {}), new Promise(r => setTimeout(r, 1800))]);
  let stage; try { stage = new Stage($('#view'), { quality: quality() }); } catch (e) { fail('Brak WebGL', 'Ta przeglądarka nie potrafi wyświetlić grafiki 3D. Spróbuj w aktualnym Chrome, Safari, Edge lub Firefoksie.'); console.error(e); return; }
  const sound = new Sound(set), input = new Input(app, set), hud = new Hud(app), ui = new UI(app, sound); ui.input = input; const game = new Game({ stage, input, sound, hud, ui }); ui.game = game; window.bolid = { game, stage, store, ui };
  ui.onStart = cfg => game.start(cfg).catch(oops); let deb = 0; ui.onTrack = id => { clearTimeout(deb); if (stage.quality > 0) deb = setTimeout(() => { if (game.state === 'menu') game.attract(id).catch(oops); }, 350); };
  const oops = e => { console.error(e); fail('Coś poszło nie tak', String(e.message || e)); };
  const size = () => { stage.resize(); ui.frame(); document.body.classList.toggle('portrait', innerHeight > innerWidth); }; addEventListener('resize', size); addEventListener('orientationchange', () => setTimeout(size, 200)); size(); const hudTouch = () => hud.el.classList.toggle('touching', !input.el.hidden); new MutationObserver(hudTouch).observe(input.el, { attributes: true, attributeFilter: ['hidden'] });
  ui.onOnline = () => import('./net/lobby.js').then(m => m.openLobby({ ui, game, stage, store, sound })).catch(oops); ui.onLobby = () => import('./net/lobby.js').then(m => m.backToLobby()).catch(oops);
  const board = new Board(store, () => { if (ui.cur === 'tt') ui.tt(true); else if (ui.cur === 'home') ui.home(); }); ui.board = board; ui.onRecord = (id, t) => board.submit(id, t); ui.onWin = () => board.save(); board.open();
  await ui.prepare(stage); await game.attract(set.track); ui.home(); boot.classList.add('off'); setTimeout(() => boot.remove(), 400);
  // Po opublikowaniu nowej wersji strona się przeładowuje: wracamy na ten sam ekran albo do tego samego wyścigu od startu.
  const hot = window.claude?.hot, plain = c => JSON.parse(JSON.stringify({ ...c, net: undefined })); hot?.snapshot?.(() => ({ cfg: game.state !== 'menu' && game.cfg && !game.cfg.net ? plain(game.cfg) : null, screen: ui.cur })); hot?.ready?.(d => { if (d?.cfg?.track) ui.onStart(d.cfg); else if (['race', 'tt', 'champ', 'settings'].includes(d?.screen)) ui[d.screen](); });
  addEventListener('pointerdown', () => { sound.start(); if (ui.cur && ui.cur !== 'pause') sound.tune(true); }, { once: true });
}
main().catch(e => { console.error(e); fail('Coś poszło nie tak', String(e.message || e)); });
