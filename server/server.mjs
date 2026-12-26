#!/usr/bin/env node
// Serwer gry bez zależności: pliki statyczne, pokoje WebSocket i tabela rekordów.
//   node server/server.mjs [port]      potem http://localhost:8080
// Serwer tylko przekazuje stany między graczami w pokoju; całą fizykę liczą przeglądarki.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname), PORT = +(process.argv[2] || process.env.PORT || 8080), DB = process.env.BOLID_DB || path.join(ROOT, 'server', 'records.json');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const OPEN = ['index.html', 'css', 'js', 'data', 'vendor']; // nic poza grą nie jest serwowane
let records = {}; try { records = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch {}

const server = http.createServer((q, r) => {
  let u; try { u = new URL(q.url, 'http://x'); } catch { r.writeHead(400).end(); return; } if (u.pathname === '/api/board') return board(q, r);
  let p; try { p = path.normalize(decodeURIComponent(u.pathname)).replace(/^[/\\]+/, '') || 'index.html'; } catch { r.writeHead(400).end(); return; } const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT + path.sep) || !OPEN.includes(p.split(/[/\\]/)[0])) { r.writeHead(404).end('Nie ma takiego pliku'); return; }
  fs.stat(f, (e, s) => { if (e || !s.isFile()) { r.writeHead(404).end('Nie ma takiego pliku'); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'content-length': s.size, 'cache-control': 'no-cache' }); if (q.method === 'HEAD') r.end(); else fs.createReadStream(f).pipe(r); });
});

/** Rekordy: { tor: [{ n: nick, t: czas, c: zespół }] }, najlepszych 20 na tor, jeden wpis na nick. */
function board(q, r) {
  const send = (c, o) => r.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(o)); if (q.method === 'GET') return send(200, records); if (q.method !== 'POST') return send(405, {});
  let b = ''; q.on('data', d => { b += d; if (b.length > 2000) q.destroy(); }); q.on('end', () => { try { const { track, n, t, c } = JSON.parse(b), id = String(track), nick = String(n).slice(0, 14) || 'Gracz', time = +t; if (!/^[a-z]{3,20}$/.test(id) || !(time > 20 && time < 600)) return send(400, {}); const L = (records[id] ||= []), i = L.findIndex(e => e.n === nick); if (i < 0) L.push({ n: nick, t: time, c: String(c).slice(0, 12) }); else if (time < L[i].t) L[i] = { n: nick, t: time, c: String(c).slice(0, 12) }; L.sort((a, z) => a.t - z.t); L.length = Math.min(L.length, 20); fs.writeFile(DB, JSON.stringify(records), () => {}); send(200, records); } catch { send(400, {}); } });
}

// --- WebSocket (RFC 6455), tyle ile potrzeba: ramki tekstowe, ping, zamknięcie ---
const rooms = new Map(), MAX = 16, LIMIT = 8192;
const frame = (s, op = 1) => { const b = Buffer.from(s), n = b.length, h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : null; return h ? Buffer.concat([h, b]) : null; };
server.on('upgrade', (q, sock) => {
  const u = new URL(q.url, 'http://x'), key = q.headers['sec-websocket-key'], code = (u.searchParams.get('room') || 'wspolny').replace(/[^a-z0-9]/g, '').slice(0, 20); if (u.pathname !== '/ws' || !key) return sock.destroy(); const room = rooms.get(code) || new Map(); if (room.size >= MAX) return sock.end('HTTP/1.1 503 Pelny pokoj\r\n\r\n');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n'); sock.setNoDelay(true); rooms.set(code, room);
  const id = crypto.randomBytes(5).toString('hex'), me = { sock, s: null, alive: true, budget: 60 }, tell = (m, all) => { const f = frame(JSON.stringify(m)); if (f) for (const [k, p] of room) if ((all || k !== id) && p.sock.writableLength < 200000) p.sock.write(f); }; sock.write(frame(JSON.stringify({ t: 'hi', id, peers: [...room].map(([k, p]) => ({ id: k, s: p.s })) }))); room.set(id, me);
  const timer = setInterval(() => { me.budget = Math.min(60, me.budget + 40); if (!me.alive) return end(); me.quiet = (me.quiet || 0) + 1; if (me.quiet % 15 === 0) { me.alive = false; sock.write(frame('', 9)); } }, 1000); let done = false; const end = () => { if (done) return; done = true; clearInterval(timer); room.delete(id); if (!room.size) rooms.delete(code); tell({ t: 'x', id }); sock.destroy(); };
  let buf = Buffer.alloc(0); sock.on('data', d => { buf = Buffer.concat([buf, d]); if (buf.length > 65536) return end(); while (buf.length >= 2) { const op = buf[0] & 15, masked = buf[1] & 128; let n = buf[1] & 127, o = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) return end(); if (!masked || n > LIMIT) return end(); if (buf.length < o + 4 + n) return; const mask = buf.subarray(o, o + 4), p = Buffer.from(buf.subarray(o + 4, o + 4 + n)); for (let i = 0; i < n; i++) p[i] ^= mask[i & 3]; buf = buf.subarray(o + 4 + n); me.alive = true; if (op === 8) return end(); if (op === 9) { sock.write(frame(p, 10)); continue; } if (op !== 1 || me.budget-- <= 0) continue; try { const m = JSON.parse(p.toString()); if (m.t === 's' && m.s && typeof m.s === 'object') { me.s = m.s; tell({ t: 's', id, s: m.s }); } } catch {} } }); sock.on('close', end); sock.on('error', end);
});
server.listen(PORT, () => console.log(`Bolid: http://localhost:${PORT}`));
