// Transporty modułu online. Każdy robi to samo: rozsyła MÓJ bieżący stan i podaje stany pozostałych.
// Wygrywa zawsze najnowsza wartość, nic nie trzeba potwierdzać ani powtarzać.
//   set(state)          publikuje mój stan (zwykły JSON, do ok. 3,5 KB)
//   onChange(fn)        fn([{ id, me, state }]) po każdej zmianie w pokoju
//   leave()

const clean = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '').slice(0, 20) || 'wspolny';

/**
 * Pokój wbudowany w stronę na claude.ai: działa bez serwera, dla zaproszonych i zalogowanych osób.
 * Korzysta z osobnego pokoju na każdy kod; gdy strona go nie daje, ze wspólnego, a kod rozdziela graczy.
 */
export class ClaudeRoom {
  static label = 'Pokój na tej stronie'; hz = 18;
  static async open(code) {
    const c = window.claude; if (!c?.use) return null; const lobby = await Promise.race([c.use('room'), new Promise(r => setTimeout(() => r(null), 9000))]).catch(() => null); if (!lobby) { console.info('Pokój strony: niedostępny w tym widoku'); return null; }
    const own = await Promise.race([lobby.join('bolid-' + clean(code)), new Promise(r => setTimeout(() => r(null), 5000))]).catch(e => { console.info('Pokój strony: bez osobnych pokoi', e?.code || ''); return null; }); return new ClaudeRoom(own || lobby, clean(code), !own);
  }
  constructor(room, code, shared) { this.room = room; this.code = code; this.shared = shared; this.un = []; }
  get connected() { return this.room.connected(); }
  set(s) { this.room.presence({ s: { ...s, q: this.code } }).catch(() => {}); }
  onChange(fn, onDown) {
    const push = () => fn(this.room.peers().filter(p => p.kind !== 'agent' && (p.sameTab || p.presence?.s?.q === this.code)).map(p => ({ id: p.peer, me: p.sameTab, state: p.presence?.s || null })));
    this.un.push(this.room.onPeers(push, e => onDown?.(e.code)), this.room.onConnection(ok => { if (ok) push(); }));
  }
  async leave() { for (const u of this.un) u(); this.un = []; await (this.shared ? this.room.presence({ s: null }) : this.room.leave()).catch(() => {}); }
}

/** Własny serwer: `npm start` (server/server.mjs). */
export class Socket {
  static label = 'Serwer gry'; hz = 20;
  static async open(code) { if (window.claude?.use || !/^https?:$/.test(location.protocol)) return null; const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${clean(code)}`; return new Promise(res => { let ws; try { ws = new WebSocket(url); } catch { return res(null); } const t = setTimeout(() => { ws.close(); res(null); }, 3500); ws.onopen = () => {}; ws.onerror = () => { clearTimeout(t); res(null); }; ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hi') { clearTimeout(t); res(new Socket(ws, m)); } }; }); }
  constructor(ws, hi) { this.ws = ws; this.id = hi.id; this.peers = new Map(hi.peers.map(p => [p.id, p.s])); this.mine = null; this.fn = null; ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t === 's') this.peers.set(m.id, m.s); else if (m.t === 'x') this.peers.delete(m.id); this.#push(); }; ws.onclose = () => { this.down?.('closed'); }; }
  get connected() { return this.ws.readyState === 1; }
  #push() { this.fn?.([{ id: this.id, me: true, state: this.mine }, ...[...this.peers].filter(p => p[1]).map(([id, state]) => ({ id, me: false, state }))]); }
  set(s) { this.mine = s; if (this.connected && this.ws.bufferedAmount < 60000) this.ws.send(JSON.stringify({ t: 's', s })); }
  onChange(fn, onDown) { this.fn = fn; this.down = onDown; this.#push(); }
  async leave() { this.fn = this.down = null; this.ws.close(); }
}

/** Dwie karty tej samej przeglądarki. Do testów i zabawy na jednym komputerze. */
export class Tabs {
  static label = 'Karty tej przeglądarki'; hz = 20;
  static async open(code) { if (!window.BroadcastChannel) return null; return new Tabs(new BroadcastChannel('bolid-' + clean(code))); }
  constructor(ch) { this.ch = ch; this.id = Math.random().toString(36).slice(2, 10); this.peers = new Map(); this.mine = null; ch.onmessage = e => { const m = e.data; if (m.t === 's') this.peers.set(m.id, [m.s, Date.now()]); else if (m.t === 'x') this.peers.delete(m.id); else if (m.t === '?' && this.mine) this.#send(); this.#push(); }; ch.postMessage({ t: '?' }); this.beat = setInterval(() => { const n = Date.now(); for (const [k, v] of this.peers) if (n - v[1] > 6000) { this.peers.delete(k); this.#push(); } if (this.mine) this.#send(); }, 1500); this.bye = () => ch.postMessage({ t: 'x', id: this.id }); addEventListener('pagehide', this.bye); }
  get connected() { return true; }
  #send() { this.ch.postMessage({ t: 's', id: this.id, s: this.mine }); }
  #push() { this.fn?.([{ id: this.id, me: true, state: this.mine }, ...[...this.peers].map(([id, v]) => ({ id, me: false, state: v[0] }))]); }
  set(s) { this.mine = s; this.#send(); }
  onChange(fn) { this.fn = fn; this.#push(); }
  async leave() { this.fn = null; clearInterval(this.beat); this.bye(); removeEventListener('pagehide', this.bye); this.ch.close(); }
}

/** Pierwszy transport, który się połączy. Nowy sposób łączenia = nowa klasa na tej liście. */
export const TRANSPORTS = [ClaudeRoom, Socket, Tabs];
export async function connect(code) { for (const T of TRANSPORTS) { const t = await T.open(code).catch(() => null); if (t) { t.label = T.label; return t; } } return null; }
