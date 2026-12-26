// Tabela rekordów i zapis postępu poza przeglądarką. Dwa zaplecza: baza strony na claude.ai albo własny serwer.
// Bez zaplecza gra działa normalnie, tylko tabela się nie pokazuje.
import { TRACK_IDS } from '../tracks.js';
import { TEAMS } from '../teams.js';

const okT = t => Number.isFinite(t) && t > 20 && t < 600, name = v => (typeof v === 'string' ? v.trim().slice(0, 14) : '') || 'Gracz', team = v => TEAMS.some(t => t.id === v) ? v : 'kometa';

export class Board {
  constructor(store, onChange) { this.store = store; this.onChange = onChange; this.rows = Object.fromEntries(TRACK_IDS.map(id => [id, []])); this.kind = null; this.busy = Promise.resolve(); }
  async open() { try { if (window.claude?.use) await this.#claude(); else if (/^https?:$/.test(location.protocol)) await this.#server(); } catch (e) { console.info('Tabela rekordów niedostępna:', e?.code || e?.message || e); } return this; }
  top(id, n = 8) { return this.rows[id].slice().sort((a, b) => a.t - b.t).slice(0, n); }

  async #claude() {
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]); if (!db || !user) return; const uid = this.uid = await user.id(); this.db = db; this.kind = 'claude';
    db.collection('laps').limit(300).onSnapshot(s => { for (const id of TRACK_IDS) this.rows[id] = []; for (const d of s.docs) { const v = d.data() || {}; for (const id of TRACK_IDS) if (okT(v[id]?.t)) this.rows[id].push({ n: name(v.nick), t: v[id].t, c: team(v[id].c), me: d.id === uid }); } this.onChange?.(); }, () => { this.kind = null; });
    if (!uid) return; this.mine = db.doc('data/users/' + uid + '/progress'); const snap = await this.mine.get(); if (snap.exists) this.#merge(snap.data()); this.synced = true; this.save();
  }
  /** Rekordy z innego urządzenia: wygrywa lepszy czas. */
  #merge(v) { const S = this.store; for (const id of TRACK_IDS) { const r = v.rec?.[id]; if (r && okT(r.best) && (!S.rec[id]?.best || r.best < S.rec[id].best)) S.rec[id] = { best: r.best, team: team(r.team), ...(typeof r.ghost === 'string' ? { ghost: r.ghost } : {}) }; } for (const [k, n] of Object.entries(v.wins || {})) if (Number.isFinite(n)) S.wins[k] = Math.max(S.wins[k] || 0, n); if (!S.set.nick && typeof v.nick === 'string') S.set.nick = v.nick.slice(0, 14); S.save(); this.onChange?.(); }
  /** Zapis po kolei: jeden na raz, tylko gdy coś się zmieniło. */
  save() { if (!this.synced) return; const S = this.store, body = JSON.stringify({ rec: S.rec, wins: S.wins, nick: S.set.nick }); if (body === this.lastBody) return; this.lastBody = body; this.busy = this.busy.then(() => this.mine.set(JSON.parse(body))).catch(() => { this.lastBody = null; }); }

  async #server() { const r = await fetch('api/board', { cache: 'no-store' }); if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return; this.kind = 'server'; this.#take(await r.json()); }
  #take(d) { for (const id of TRACK_IDS) this.rows[id] = (Array.isArray(d[id]) ? d[id] : []).filter(e => okT(e?.t)).map(e => ({ n: name(e.n), t: e.t, c: team(e.c), me: name(e.n) === name(this.store.set.nick) })); this.onChange?.(); }

  submit(id, t) {
    if (!this.kind || !okT(t)) return; const S = this.store.set, nick = name(S.nick); if (this.kind === 'server') { fetch('api/board', { method: 'POST', body: JSON.stringify({ track: id, n: nick, t, c: S.team }) }).then(r => r.ok && r.json()).then(d => d && this.#take(d)).catch(() => {}); return; }
    this.save(); if (!this.uid) return; const ref = this.db.doc('laps/' + this.uid); this.busy = this.busy.then(async () => { const s = await ref.get(), old = s.exists ? s.data() : {}; if (okT(old[id]?.t) && old[id].t <= t) return; await ref.set({ ...old, nick, [id]: { t: Math.round(t * 1000) / 1000, c: S.team } }); }).catch(() => {});
  }
}
