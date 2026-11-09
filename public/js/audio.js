// Procedural Web Audio sound effects with distance attenuation and stereo panning.
export class Audio {
  constructor() { this.ctx = null; this.vol = 0.7; this.listener = { x: 0, y: 0, z: 0, rx: 1, rz: 0 }; this.budget = 12; this.loops = {}; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      this.ctx = new C();
      this.master = this.ctx.createGain(); this.master.gain.value = this.vol; this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch { this.ctx = null; }
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  setListener(x, y, z, yaw) { this.listener = { x, y, z, rx: Math.cos(yaw), rz: -Math.sin(yaw) }; }
  frame() { this.budget = 12; }
  // returns [gain, pan, lowpass] for a world position (or full volume when pos is null)
  spatial(pos, range = 140) {
    if (!pos) return [1, 0, 20000];
    const L = this.listener, dx = pos[0] - L.x, dy = pos[1] - L.y, dz = pos[2] - L.z, d = Math.hypot(dx, dy, dz);
    if (d > range * 2.2) return null;
    const g = 1 / (1 + d / (range * 0.12));
    const pan = d > 0.5 ? Math.max(-0.85, Math.min(0.85, (dx * L.rx + dz * L.rz) / d)) : 0;
    return [g, pan, Math.max(900, 18000 - d * 60)];
  }
  out(g, pan) {
    const gain = this.ctx.createGain(); gain.gain.value = g;
    if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; gain.connect(p); p.connect(this.master); }
    else gain.connect(this.master);
    return gain;
  }
  noiseHit(pos, { freq = 2000, q = 0.7, dur = 0.12, vol = 0.5, type = 'lowpass', range = 140, attack = 0.002 } = {}) {
    if (!this.ctx || this.budget <= 0) return;
    const s = this.spatial(pos, range); if (!s) return;
    this.budget--;
    const t = this.ctx.currentTime, src = this.ctx.createBufferSource();
    src.buffer = this.noise; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = Math.min(freq, s[2]); f.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(vol * s[0], t + attack); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(env); env.connect(this.out(1, s[1]));
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }
  tone(pos, { f1 = 440, f2 = 440, dur = 0.15, vol = 0.2, type = 'sine', range = 60, delay = 0 } = {}) {
    if (!this.ctx) return;
    const s = this.spatial(pos, range); if (!s) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    const env = this.ctx.createGain(); env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(vol * s[0], t + 0.005); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(env); env.connect(this.out(1, s[1])); o.start(t); o.stop(t + dur + 0.05);
  }
  gun(k, pos, own) {
    const P = {
      smg: [3200, 0.07, 0.45, 160], shotgun: [1100, 0.28, 0.9, 110], rifle: [2200, 0.11, 0.6, 140], sniper: [900, 0.5, 1.0, 120],
    }[k] || [1500, 0.1, 0.5, 120];
    const v = own ? 1 : 0.85;
    this.noiseHit(own ? null : pos, { freq: P[0], dur: P[1], vol: P[2] * v, range: P[3] * 2.2, q: 0.5 });
    this.tone(own ? null : pos, { f1: k === 'sniper' ? 120 : k === 'shotgun' ? 90 : 160, f2: 40, dur: P[1] * 1.3, vol: 0.35 * P[2] * v, range: P[3] * 1.4, type: 'sine' });
    if (k === 'sniper') this.noiseHit(own ? null : pos, { freq: 400, dur: 0.9, vol: 0.25 * v, range: 400, type: 'lowpass' });
  }
  impact(pos, flesh) { this.noiseHit(pos, { freq: flesh ? 900 : 4000, dur: 0.05, vol: 0.18, range: 30, type: flesh ? 'lowpass' : 'highpass' }); }
  hitmark(head, kill) {
    this.tone(null, { f1: head ? 1900 : 1300, f2: head ? 1500 : 1100, dur: 0.06, vol: 0.12, type: 'square' });
    if (head) this.tone(null, { f1: 2600, f2: 2400, dur: 0.08, vol: 0.08, type: 'triangle', delay: 0.05 });
    if (kill) { this.tone(null, { f1: 520, f2: 1040, dur: 0.25, vol: 0.14, type: 'triangle' }); this.tone(null, { f1: 780, f2: 1560, dur: 0.3, vol: 0.1, type: 'triangle', delay: 0.08 }); }
  }
  hurt() { this.noiseHit(null, { freq: 500, dur: 0.18, vol: 0.35 }); this.tone(null, { f1: 160, f2: 70, dur: 0.18, vol: 0.2 }); }
  step(pos, run) { this.noiseHit(pos, { freq: run ? 900 : 650, dur: 0.06, vol: run ? 0.16 : 0.1, range: 25, q: 1.5, type: 'bandpass' }); }
  pickup() { this.tone(null, { f1: 700, f2: 1100, dur: 0.08, vol: 0.08, type: 'triangle' }); }
  chest(pos) { [523, 659, 784, 1047].forEach((f, i) => this.tone(pos, { f1: f, f2: f, dur: 0.22, vol: 0.09, type: 'triangle', range: 40, delay: i * 0.07 })); }
  reload(pos, own) { this.noiseHit(own ? null : pos, { freq: 3000, dur: 0.04, vol: 0.2, range: 20, type: 'highpass' }); setTimeout(() => this.noiseHit(own ? null : pos, { freq: 2500, dur: 0.05, vol: 0.22, range: 20, type: 'highpass' }), 350); }
  heal(own) { this.tone(own ? null : undefined, { f1: 330, f2: 660, dur: 0.4, vol: 0.06 }); }
  healed() { this.tone(null, { f1: 660, f2: 990, dur: 0.25, vol: 0.08, type: 'triangle' }); }
  melee(pos) { this.noiseHit(pos, { freq: 600, dur: 0.08, vol: 0.3, range: 25 }); }
  land(pos) { this.noiseHit(pos, { freq: 300, dur: 0.25, vol: 0.4, range: 40 }); }
  whoosh() { this.noiseHit(null, { freq: 800, dur: 0.6, vol: 0.25, type: 'bandpass', q: 0.6, attack: 0.15 }); }
  alarm() { this.tone(null, { f1: 300, f2: 220, dur: 0.6, vol: 0.1, type: 'sawtooth' }); this.tone(null, { f1: 300, f2: 220, dur: 0.6, vol: 0.1, type: 'sawtooth', delay: 0.7 }); }
  // looping ambience: 'wind' (skydiving), 'engine' (airship), 'zone' (outside the circle)
  loop(name, level) {
    if (!this.ctx) return;
    let L = this.loops[name];
    if (!L && level > 0.001) {
      const src = this.ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = name === 'wind' ? 'bandpass' : 'lowpass';
      f.frequency.value = name === 'wind' ? 700 : name === 'engine' ? 180 : 300; f.Q.value = 0.8;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.master); src.start();
      L = this.loops[name] = { src, g, f };
    }
    if (L) {
      L.g.gain.setTargetAtTime(level * (name === 'zone' ? 0.25 : 0.35), this.ctx.currentTime, 0.15);
      if (name === 'wind') L.f.frequency.setTargetAtTime(500 + level * 900, this.ctx.currentTime, 0.2);
    }
  }
  stopLoops() { for (const k in this.loops) { try { this.loops[k].src.stop(); } catch { /* ignore */ } } this.loops = {}; }
}
