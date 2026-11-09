// =====================================================================
// LAST CIRCLE — game server
// Serves the web client and runs authoritative multiplayer matches.
//   npm start   → http://localhost:3000  (friends on your network: http://<your-LAN-IP>:3000)
// =====================================================================
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { generateWorld, Match, TICK } from './shared/sim.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS = 24;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const MOUNTS = [
  ['/vendor/three/', path.join(ROOT, 'node_modules', 'three') + path.sep],
  ['/shared/', path.join(ROOT, 'shared') + path.sep],
  ['/', path.join(ROOT, 'public') + path.sep],
];
const PLAYER_COLORS = ['#ffd34d', '#4fc3f7', '#ff7a7a', '#7ee07e', '#c792ea', '#ffab40', '#80cbc4', '#f48fb1', '#b0bec5', '#aed581', '#ffcc80', '#90caf9'];
const BOT_NAMES = ['Raptor', 'Moxie', 'Bandit', 'Pixel', 'Nova', 'Grizzly', 'Echo', 'Viper', 'Juniper', 'Tank', 'Ziggy', 'Blaze', 'Mango', 'Orbit', 'Kestrel', 'Duke', 'Sable', 'Rook', 'Ember', 'Quill', 'Bishop', 'Taco', 'Comet', 'Rusty', 'Waffles', 'Jinx', 'Pepper', 'Atlas', 'Noodle', 'Gizmo', 'Hex', 'Pickle', 'Falcon', 'Biscuit', 'Storm', 'Clover', 'Diesel', 'Mochi', 'Ranger', 'Sprocket'];

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

/* ---------------- static files ---------------- */
const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); res.end(); return; }
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
  if (p === '/api/info') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ lan: lanAddresses(), port: PORT }));
    return;
  }
  if (p === '/') p = '/index.html';
  for (const [prefix, dir] of MOUNTS) {
    if (!p.startsWith(prefix)) continue;
    const file = path.normalize(path.join(dir, p.slice(prefix.length)));
    if (!file.startsWith(dir)) { res.writeHead(403); res.end(); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    });
    return;
  }
  res.writeHead(404); res.end();
});

/* ---------------- rooms ---------------- */
const rooms = new Map();
let nextId = 1;
const send = (c, msg) => { if (c.ws.readyState === 1) c.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); };
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Player';
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)]; if (!rooms.has(c)) return c; }
}

class Room {
  constructor(code) {
    this.code = code;
    this.clients = new Map();
    this.hostId = 0;
    this.settings = { bots: false, botCount: 12, difficulty: 'normal' };
    this.state = 'lobby';
    this.match = null; this.timer = null; this.ready = new Set();
  }
  lobbyMsg() {
    return { t: 'lobby', code: this.code, host: this.hostId, state: this.state, settings: this.settings,
      players: [...this.clients.values()].map(c => ({ id: c.id, name: c.name, inMatch: c.inMatch })) };
  }
  broadcastLobby() { const m = JSON.stringify(this.lobbyMsg()); for (const c of this.clients.values()) send(c, m); }
  add(c) {
    this.clients.set(c.id, c); c.room = this; c.inMatch = false;
    if (!this.hostId || !this.clients.has(this.hostId)) this.hostId = c.id;
    this.broadcastLobby();
  }
  remove(c) {
    this.clients.delete(c.id); c.room = null;
    if (this.match && c.inMatch) this.match.removePlayer(c.id);
    if (this.hostId === c.id) this.hostId = this.clients.size ? this.clients.keys().next().value : 0;
    if (!this.clients.size) { this.stop(); rooms.delete(this.code); return; }
    this.broadcastLobby();
  }
  start() {
    if (this.state !== 'lobby') return;
    const humans = [...this.clients.values()];
    if (!humans.length) return;
    const seed = (Math.random() * 2147483647) | 0;
    const s = this.settings;
    const world = generateWorld(seed, { nav: s.bots });
    const roster = humans.map((c, i) => ({ id: c.id, name: c.name, isBot: false, color: PLAYER_COLORS[i % PLAYER_COLORS.length] }));
    if (s.bots) {
      const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
      const n = Math.max(1, Math.min(40, s.botCount | 0));
      for (let i = 0; i < n; i++) roster.push({ id: 100000 + i, name: names[i % names.length], isBot: true, color: `hsl(${Math.floor(Math.random() * 360)},55%,55%)` });
    }
    this.match = new Match(world, { roster, difficulty: s.difficulty, endWhenNoHumans: true });
    this.state = 'loading'; this.ready = new Set(); this.loadDeadline = Date.now() + 25000;
    for (const c of humans) { c.inMatch = true; send(c, this.match.startInfo(c.id)); }
    this.broadcastLobby();
    this.t0 = 0; this.steps = 0;
    this.timer = setInterval(() => this.loop(), 1000 / TICK / 2);
  }
  loop() {
    if (this.state === 'loading') {
      const need = [...this.clients.values()].filter(c => c.inMatch);
      if (!need.length) { this.toLobby(); return; }
      if (!(need.every(c => this.ready.has(c.id)) || Date.now() > this.loadDeadline)) return;
      this.state = 'playing'; this.t0 = Date.now(); this.steps = 0;
      this.broadcastLobby();
    }
    if (this.state !== 'playing' && this.state !== 'ending') return;
    const due = Math.floor((Date.now() - this.t0) / (1000 / TICK)) - this.steps;
    for (let i = 0; i < Math.min(due, 4); i++) {
      const M = this.match;
      M.step(); this.steps++;
      for (const c of this.clients.values()) if (c.inMatch) send(c, JSON.stringify(M.snapshot(c.id)));
      if (M.over && this.state === 'playing') { this.state = 'ending'; this.endAt = Date.now() + 9000; }
    }
    if (due > 4) this.steps += due - 4; // drop backlog instead of spiralling
    if (this.state === 'ending' && Date.now() > this.endAt) this.toLobby();
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  toLobby() {
    this.stop(); this.match = null; this.state = 'lobby';
    for (const c of this.clients.values()) c.inMatch = false;
    this.broadcastLobby();
  }
}

/* ---------------- websocket protocol ---------------- */
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024 });
const num = (v, lo, hi, d = 0) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const ACTS = new Set(['j', 'g', 'r', 'e', 's', 'h']);
const HEALS = new Set(['bandage', 'medkit', 'shield', 'auto']);

wss.on('connection', ws => {
  const c = { id: nextId++, ws, name: 'Player', room: null, inMatch: false, alive: true };
  ws.client = c;
  send(c, { t: 'welcome', id: c.id });
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const R = c.room;
    switch (m.t) {
      case 'join': {
        if (R) R.remove(c);
        c.name = cleanName(m.name);
        let code = cleanCode(m.room);
        if (!code) code = newCode();
        let room = rooms.get(code);
        if (!room) { room = new Room(code); rooms.set(code, room); }
        if (room.clients.size >= MAX_PLAYERS) { send(c, { t: 'error', msg: 'That room is full.' }); return; }
        room.add(c);
        break;
      }
      case 'leave': if (R) R.remove(c); break;
      case 'settings':
        if (R && R.hostId === c.id && R.state === 'lobby') {
          R.settings = { bots: !!m.bots, botCount: num(m.botCount, 1, 40, 12) | 0, difficulty: ['easy', 'normal', 'hard'].includes(m.difficulty) ? m.difficulty : 'normal' };
          R.broadcastLobby();
        }
        break;
      case 'start': if (R && R.hostId === c.id) R.start(); break;
      case 'ready': if (R && R.state === 'loading') R.ready.add(c.id); break;
      case 'ping': send(c, { t: 'pong', c: m.c }); break;
      case 'in': {
        if (!R || !R.match || !c.inMatch) return;
        let act = null;
        if (m.c && typeof m.c === 'object' && ACTS.has(m.c.a)) {
          act = { a: m.c.a };
          if (m.c.a === 's') act.v = num(m.c.v, 0, 2) | 0;
          if (m.c.a === 'h') act.v = HEALS.has(m.c.v) ? m.c.v : 'auto';
        }
        const a = Array.isArray(m.a) && m.a.length === 3 ? m.a : null;
        R.match.queueInput(c.id, {
          seq: num(m.q, 0, 1e12) | 0, mx: num(m.x, -1, 1), mz: num(m.z, -1, 1), yaw: num(m.y, -1e6, 1e6), pitch: num(m.p, -1.5, 1.5),
          b: num(m.b, 0, 31) | 0, aim: !!a, ax: a ? num(a[0], -1e4, 1e4) : 0, ay: a ? num(a[1], -1e4, 1e4) : 0, az: a ? num(a[2], -1e4, 1e4) : 0,
          rt: m.r === undefined ? undefined : num(m.r, 0, 1e9), act,
        });
        break;
      }
    }
  });
  ws.on('close', () => { if (c.room) c.room.remove(c); });
  ws.on('error', () => {});
});
setInterval(() => {
  for (const ws of wss.clients) {
    const c = ws.client;
    if (c && !c.alive) { ws.terminate(); continue; }
    if (c) c.alive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
}, 15000);

server.listen(PORT, () => {
  console.log('\n  LAST CIRCLE server running');
  console.log(`  Play here:            http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  Friends on your Wi-Fi: http://${ip}:${PORT}`);
  console.log('');
});
