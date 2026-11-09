// Sessions: a LocalSession runs the authoritative Match in the browser (solo vs bots);
// a NetSession talks to the Node server over WebSocket. Both expose the same interface.
import { generateWorld, Match } from '/shared/sim.js';

const BOT_NAMES = ['Raptor', 'Moxie', 'Bandit', 'Pixel', 'Nova', 'Grizzly', 'Echo', 'Viper', 'Juniper', 'Tank', 'Ziggy', 'Blaze', 'Mango', 'Orbit', 'Kestrel', 'Duke', 'Sable', 'Rook', 'Ember', 'Quill', 'Bishop', 'Taco', 'Comet', 'Rusty', 'Waffles', 'Jinx', 'Pepper', 'Atlas', 'Noodle', 'Gizmo', 'Hex', 'Pickle', 'Falcon', 'Biscuit', 'Storm', 'Clover', 'Diesel', 'Mochi', 'Ranger', 'Sprocket'];

class Emitter {
  constructor() { this.h = {}; }
  on(t, fn) { this.h[t] = fn; return this; }
  emit(t, m) { const f = this.h[t]; if (f) f(m); }
}

export class LocalSession extends Emitter {
  constructor(opts) { super(); this.local = true; this.opts = opts; this.you = 1; }
  start() {
    const seed = (Math.random() * 2147483647) | 0;
    const world = generateWorld(seed, { nav: true });
    const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
    const roster = [{ id: 1, name: this.opts.name, isBot: false, color: '#ffd34d' }];
    for (let i = 0; i < this.opts.bots; i++) roster.push({ id: 100 + i, name: names[i % names.length], isBot: true, color: `hsl(${Math.floor(Math.random() * 360)},55%,55%)` });
    this.match = new Match(world, { roster, difficulty: this.opts.difficulty, endWhenNoHumans: false });
    const info = this.match.startInfo(1);
    info.world = world;
    info.items = info.items.map(i => Object.assign({}, i));
    info.chests = info.chests.map(c => Object.assign({}, c));
    this.emit('start', info);
  }
  sendInput(inp) { if (this.match) this.match.queueInput(1, inp); }
  sendReady() {}
  // one authoritative step per client tick keeps prediction perfectly in sync
  update() { if (!this.match) return; this.match.step(); this.emit('snap', this.match.snapshot(1)); }
  close() { this.match = null; }
}

export class NetSession extends Emitter {
  constructor() { super(); this.local = false; this.you = 0; this.ws = null; this.ping = 0; }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
      this.ws = ws;
      let opened = false;
      ws.onopen = () => { opened = true; };
      ws.onerror = () => { if (!opened) reject(new Error('Could not reach the game server.')); };
      ws.onclose = () => { this.emit('closed'); if (!opened) reject(new Error('Could not reach the game server.')); };
      ws.onmessage = ev => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'welcome') { this.you = m.id; resolve(this); return; }
        if (m.t === 's') { this.emit('snap', m); return; }
        if (m.t === 'pong') { this.ping = performance.now() - m.c; return; }
        this.emit(m.t, m);
      };
      this.pingTimer = setInterval(() => this.send({ t: 'ping', c: performance.now() }), 2000);
    });
  }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  join(name, room) { this.send({ t: 'join', name, room }); }
  sendInput(i) {
    const r = v => Math.round(v * 1000) / 1000;
    this.send({ t: 'in', q: i.seq, x: r(i.mx), z: r(i.mz), y: r(i.yaw), p: r(i.pitch), b: i.b, a: i.aim ? [r(i.ax), r(i.ay), r(i.az)] : 0, r: i.rt === undefined ? undefined : r(i.rt), c: i.act || 0 });
  }
  sendReady() { this.send({ t: 'ready' }); }
  update() {}
  close() { clearInterval(this.pingTimer); if (this.ws) { this.ws.onclose = null; this.ws.close(); } this.ws = null; }
}
