// Multiplayer smoke test: two WebSocket clients join one room, host starts, both load, play a few seconds.
// Usage: node tools/mptest.mjs  (server must be running on localhost:3000)
import WebSocket from 'ws';
import { generateWorld } from '../shared/sim.js';

const URL = process.env.URL || 'ws://localhost:3000/ws';
const wait = ms => new Promise(r => setTimeout(r, ms));
function client(name) {
  const ws = new WebSocket(URL), c = { name, ws, id: 0, lobby: null, start: null, snaps: 0, last: null, events: {} };
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.t === 'welcome') c.id = m.id;
    else if (m.t === 'lobby') c.lobby = m;
    else if (m.t === 'start') c.start = m;
    else if (m.t === 's') { c.snaps++; c.last = m; for (const e of m.e) c.events[e.e] = (c.events[e.e] || 0) + 1; }
  });
  c.send = o => ws.send(JSON.stringify(o));
  c.open = new Promise(r => ws.on('open', r));
  return c;
}
const A = client('Alice'), B = client('Bob');
await Promise.all([A.open, B.open]);
await wait(200);
A.send({ t: 'join', name: 'Alice', room: '' });
await wait(300);
const code = A.lobby.code;
B.send({ t: 'join', name: 'Bob', room: code });
await wait(300);
console.log('room', code, 'players', A.lobby.players.map(p => p.name).join(','), 'host is Alice:', A.lobby.host === A.id);
B.send({ t: 'start' }); await wait(200);
console.log('non-host start ignored:', !A.start && !B.start);
A.send({ t: 'settings', bots: true, botCount: 6, difficulty: 'normal' }); await wait(200);
console.log('settings broadcast to Bob:', JSON.stringify(B.lobby.settings));
A.send({ t: 'start' }); await wait(1500);
console.log('both got start:', !!A.start && !!B.start, 'roster', A.start.roster.length, 'items', A.start.items.length);
const W = generateWorld(A.start.seed, { nav: false });
console.log('client world checksum matches server:', W.checksum === A.start.sum);
A.send({ t: 'ready' }); B.send({ t: 'ready' });
let seq = 0;
const t0 = Date.now();
while (Date.now() - t0 < 9000) {
  for (const c of [A, B]) {
    const me = c.last && c.last.m, act = me && me.st === 'plane' && c.last.p && c.last.p[4] ? { a: 'j' } : 0;
    c.send({ t: 'in', q: ++seq, x: 0, z: -1, y: 0, p: 0, b: 0, a: 0, r: c.last ? c.last.k - 3 : 0, c: act });
  }
  await wait(33);
}
for (const c of [A, B]) {
  const m = c.last.m;
  console.log(`${c.name}: snaps ${c.snaps}, state ${m.st}, ack ${m.ack}, y ${m.y.toFixed(1)}, alive ${c.last.a}, events ${JSON.stringify(c.events)}`);
}
B.ws.close(); await wait(400);
console.log('after Bob left, Alice lobby players:', A.lobby.players.map(p => p.name).join(','));
A.ws.close();
await wait(200);
process.exit(0);
