// Ekran pokoju online: lista graczy, ustawienia gospodarza, start.
import { Session } from './session.js';
import { TRACKS } from '../tracks.js';
import { TEAMS, teamById } from '../teams.js';
import { LEVELS } from '../sim/ai.js';
import { esc } from '../ui/ui.js';

let X = null, S = null, busy = false;
const HELP = { 'Pokój na tej stronie': 'Udostępnij tę stronę znajomym. Każdy, kto ją otworzy na swoim koncie Claude i wybierze Online, trafi do tego samego pokoju.', 'Serwer gry': 'Podaj znajomym adres tej strony. Kto wpisze ten sam kod pokoju, ten jedzie z Wami.', 'Karty tej przeglądarki': 'Nie ma połączenia z serwerem, więc pokój działa tylko między kartami tej przeglądarki. Prawdziwy online: strona na claude.ai albo własny serwer (npm start).' };

export async function openLobby(ctx) { X = ctx; if (S) return draw(); await join(X.store.set.room || 'wspolny'); }
export function backToLobby() { X.game.quit(); draw(); }

async function join(code) {
  if (busy) return; busy = true; const set = X.store.set; if (S) { await S.close(); S = null; } X.ui.show('lobby', '', `${X.ui.head('Online')}<p class="about">Łączę z pokojem…</p>`).querySelector('[data-back]').onclick = home; X.ui.back = home;
  S = await Session.open(code, { nick: set.nick, team: set.team, track: set.track, level: set.level }); busy = false; if (!S) { if (X.ui.cur === 'lobby') { const s = X.ui.show('lobby', '', `${X.ui.head('Online')}<p class="about">Nie udało się połączyć. Na claude.ai trzeba być zalogowanym. Poza nią potrzebny jest serwer gry: npm start.</p><div class="foot"><button class="btn pri" data-r>Spróbuj jeszcze raz</button></div>`); X.ui.bindBack(s, home); s.querySelector('[data-r]').onclick = () => join(code); } return; }
  set.room = code; X.store.save(); let q = 0; sig = ''; S.fn = { change: () => { if (X.ui.cur === 'lobby' && !q) q = setTimeout(() => { q = 0; if (S && X.ui.cur === 'lobby' && look() !== sig) draw(true); }, 120); }, go: g => { X.ui.saved = false; X.game.net = null; X.sound.play('green'); X.ui.onStart({ mode: 'race', net: S, track: g.track, laps: g.laps, level: g.level, items: g.items, rivals: g.bots, team: X.store.set.team, nick: X.store.set.nick }); }, late: () => { note = 'Wyścig już trwa. Dołączysz do następnego.'; draw(true); }, left: n => X.game.state === 'run' && X.game.hud.say(`${n} opuszcza wyścig`), down: () => { note = 'Połączenie przerwane.'; if (X.ui.cur === 'lobby') draw(true); }, host: () => X.ui.cur === 'lobby' && draw(true) }; draw();
}
let note = '', sig = '';
/** Skrót tego, co widać na ekranie: przerysowujemy tylko, gdy naprawdę coś się zmieniło, żeby nie gubić kliknięć. */
const look = () => JSON.stringify([S.players(), S.isHost, S.cfg, note]);
async function home() { const s = S; S = null; X.ui.home(); await s?.close(); }

function draw(keep) {
  if (!S) return; sig = look(); const ui = X.ui, set = X.store.set, P = S.players(), host = S.isHost, c = S.cfg, foc = document.activeElement?.id, pos = foc === 'code' || foc === 'nick2' ? document.activeElement.selectionStart : 0, val = foc === 'code' || foc === 'nick2' ? document.activeElement.value : null; if (P.length > 1 && note.startsWith('Wyścig')) note = note && S.hostState?.h?.go ? note : '';
  const list = P.map(p => { const t = teamById(p.team); return `<tr class="${p.me ? 'me' : ''}"><td><i style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${t.a === '#f6f5f1' ? t.b : t.a}"></i></td><td class="n">${esc(p.name)}</td><td class="num dim">${p.run ? 'na torze' : p.host ? 'gospodarz' : p.ready ? 'gotowe' : 'czeka'}</td></tr>`; }).join('');
  const s = ui.show('lobby', 'wide', `${ui.head('Online')}<div class="row3"><div><div class="lab">Kod pokoju</div><input class="pick" id="code" maxlength="20" autocomplete="off" autocapitalize="off" value="${esc(S.code)}"></div><div><div class="lab">Twój pseudonim</div><input class="pick" id="nick2" maxlength="14" autocomplete="off" value="${esc(set.nick)}" placeholder="Gracz"></div><div><div class="lab">Połączenie</div><div class="pick" style="display:flex;align-items:center;font-size:15px">${esc(S.t.label)}</div></div></div>
    <div class="lab">W pokoju <span>${P.length} ${P.length === 1 ? 'osoba' : P.length < 5 ? 'osoby' : 'osób'}</span></div><table class="tab"><tbody>${list}</tbody></table><p class="about">${note ? `<b>${esc(note)}</b> ` : ''}${HELP[S.t.label] || ''}</p>${S.t.label === 'Pokój na tej stronie' ? '<claude-share class="share"></claude-share>' : ''}
    ${host ? `<div class="lab">Tor</div>${ui.cats(TRACKS[c.track].arc)}${ui.tracks(c.track)}<div class="lab">Poziom botów</div>${ui.levels(c.level)}<div class="row3"><div><div class="lab">Power-upy</div>${ui.items(c.items)}</div><div><div class="lab">Okrążenia</div>${ui.stepper('laps', c.laps)}</div><div><div class="lab">Boty</div>${ui.stepper('bots', c.bots)}</div></div>` : `<div class="lab">Następny wyścig</div><p class="about">${TRACKS[c.track].name}, okrążenia: ${c.laps}, boty: ${c.bots} (${LEVELS[c.level].name}), power-upy: ${c.items ? 'tak' : 'nie'}. Ustawia gospodarz.</p>`}
    <div class="lab">Barwy</div>${ui.teams(set.team)}<div class="foot">${host ? `<button class="btn pri" data-go>Start wyścigu</button>` : `<button class="btn ${P.find(p => p.me)?.ready ? 'ink' : 'pri'}" style="flex:1" data-rd>${P.find(p => p.me)?.ready ? 'Gotowe, czekam na start' : 'Można startować'}</button>`}</div>`, keep);
  ui.bindBack(s, home); if (foc) { const e = s.querySelector('#' + foc); if (e) { e.focus({ preventScroll: true }); if (val !== null) { e.value = val; try { e.setSelectionRange(pos, pos); } catch {} } } }
  s.onclick = e => { const b = e.target.closest('button'); if (!b || !S) return; const { t, l, c: col, cat } = b.dataset; if (cat) S.setCfg({ track: cat === 'arc' ? set.lastArc : set.lastGp, items: cat === 'arc' }); else if (b.dataset.items !== undefined) S.setCfg({ items: !S.cfg.items }); else if (t) { set[TRACKS[t].arc ? 'lastArc' : 'lastGp'] = t; X.store.save(); S.setCfg({ track: t }); } else if (l !== undefined) S.setCfg({ level: +l }); else if (col) { set.team = col; X.store.save(); S.setProfile({ nick: set.nick, team: col }); draw(true); } else if (b.dataset.go !== undefined) { note = ''; b.disabled = true; S.start(); } else if (b.dataset.rd !== undefined) S.setReady(!S.me.r); const st = b.closest('[data-step]'); if (st) { const k = st.dataset.step, d = b === st.firstElementChild ? -1 : 1; S.setCfg({ [k]: S.cfg[k] + d }); } };
  s.onchange = e => { if (e.target.id === 'code') { const v = e.target.value.trim(); if (v && v !== S.code) join(v); } if (e.target.id === 'nick2') { set.nick = e.target.value.replace(/[<>]/g, '').trim(); X.store.save(); S.setProfile({ nick: set.nick, team: set.team }); draw(true); } };
}
void TEAMS;
