// Procedural game audio — everything is synthesised with Web Audio, no sample files.
// 3D positioning (HRTF), distance model with speed-of-sound delay and air absorption,
// convolution reverb (outdoor echo / indoor room), layered gunshots, surface-aware foley, ambience.

const GUNS = {
  //          crack [hp Hz, decay, gain]   body [bp Hz, decay, gain, q]   thump [f0, f1, decay, gain]   tail [lp0, lp1, decay, gain]
  smg:     { crack: [2400, 0.03, 0.85], body: [950, 0.08, 0.7, 0.7], thump: [175, 62, 0.07, 0.55], tail: [1900, 520, 0.3, 0.14], send: 0.22 },
  rifle:   { crack: [1900, 0.045, 1.0], body: [680, 0.13, 0.9, 0.6], thump: [142, 48, 0.12, 0.8], tail: [1500, 380, 0.65, 0.2], send: 0.3 },
  shotgun: { crack: [1300, 0.06, 1.0], body: [430, 0.21, 1.1, 0.5], thump: [108, 36, 0.25, 1.0], tail: [1150, 300, 0.95, 0.26], send: 0.38 },
  sniper:  { crack: [1600, 0.07, 1.2], body: [540, 0.28, 1.2, 0.5], thump: [92, 30, 0.38, 1.2], tail: [1300, 250, 1.7, 0.32], send: 0.5 },
};
const R = (a, b) => a + Math.random() * (b - a);

export class Audio {
  constructor() {
    this.ctx = null; this.vol = 0.7;
    this.L = { x: 0, y: 0, z: 0 };
    this.env = { state: 'menu', indoor: 0, water: 0, storm: false, lowHp: 0 };
    this.budget = 10; this.gunBudget = 6; this.voices = []; this.loops = {};
    this.birdT = 2; this.beatT = 0; this.crackT = 1; this.duckUntil = 0;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      const ctx = this.ctx = new C({ latencyHint: 'interactive' });
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -15; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.22;
      this.master = ctx.createGain(); this.master.gain.value = this.vol;
      this.master.connect(comp); comp.connect(ctx.destination);
      this.duck = ctx.createBiquadFilter(); this.duck.type = 'lowpass'; this.duck.frequency.value = 20000; this.duck.Q.value = 0.3;
      this.sfx = ctx.createGain(); this.sfx.connect(this.duck); this.duck.connect(this.master);
      this.ui = ctx.createGain(); this.ui.connect(this.master);
      this.white = this.makeNoise(2, 0); this.pink = this.makeNoise(4, 1); this.brown = this.makeNoise(4, 2);
      this.revSend = ctx.createGain();
      this.revOut = ctx.createConvolver(); this.revOut.buffer = this.makeIR(2.8, 3.0, [[0.11, 0.5], [0.27, 0.34], [0.52, 0.2], [0.9, 0.1]], 0.25);
      this.revIn = ctx.createConvolver(); this.revIn.buffer = this.makeIR(0.75, 2.2, [[0.012, 0.6], [0.027, 0.5], [0.041, 0.4]], 0.7);
      this.revOutG = ctx.createGain(); this.revOutG.gain.value = 0.55;
      this.revInG = ctx.createGain(); this.revInG.gain.value = 0;
      this.revSend.connect(this.revOut); this.revOut.connect(this.revOutG); this.revOutG.connect(this.duck);
      this.revSend.connect(this.revIn); this.revIn.connect(this.revInG); this.revInG.connect(this.duck);
      this.amb = ctx.createGain(); this.ambLP = ctx.createBiquadFilter(); this.ambLP.type = 'lowpass'; this.ambLP.frequency.value = 18000;
      this.amb.connect(this.ambLP); this.ambLP.connect(this.master);
    } catch { this.ctx = null; }
  }
  makeNoise(sec, kind) {
    const sr = this.ctx.sampleRate, len = Math.floor(sr * sec), buf = this.ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 0) d[i] = w;
      else if (kind === 1) { // pink (Paul Kellet)
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    }
    return buf;
  }
  makeIR(dur, decay, echoes, bright) {
    const sr = this.ctx.sampleRate, len = Math.floor(sr * dur), buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) { const t = i / len; lp += (bright * (1 - t) + 0.04) * ((Math.random() * 2 - 1) - lp); d[i] = lp * Math.pow(1 - t, decay) * 0.9; }
      for (const [time, g] of echoes) {
        const i0 = Math.floor((time + ch * 0.004) * sr), n = Math.floor(sr * 0.004);
        for (let i = 0; i < n && i0 + i < len; i++) d[i0 + i] += (Math.random() * 2 - 1) * g * (1 - i / n);
      }
    }
    return buf;
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  setListener(x, y, z, yaw, pitch = 0) {
    this.L.x = x; this.L.y = y; this.L.z = z;
    if (!this.ctx) return;
    const l = this.ctx.listener, c = Math.cos(pitch), fx = -Math.sin(yaw) * c, fy = Math.sin(pitch), fz = -Math.cos(yaw) * c;
    if (l.positionX) {
      l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z;
      l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else { l.setPosition(x, y, z); l.setOrientation(fx, fy, fz, 0, 1, 0); }
  }
  setEnv(e) { Object.assign(this.env, e); }

  /* ---------------- voices ---------------- */
  // pos = null → non-positional ("own") sound. Returns a voice to schedule layers on, or null when culled.
  voice(pos, o = {}) {
    const ctx = this.ctx; if (!ctx) return null;
    const own = !pos, nodes = [];
    let d = 0, att = 1, cutoff = 20000, g = o.gain === undefined ? 1 : o.gain;
    if (!own) {
      d = Math.hypot(pos[0] - this.L.x, pos[1] - this.L.y, pos[2] - this.L.z);
      const ref = o.ref || 4, roll = o.roll || 1;
      if (d > (o.max || 300)) return null;
      att = ref / (ref + roll * Math.max(0, d - ref));
      if (att * g < 0.003) return null;
      if (o.gun) { if (this.gunBudget <= 0) return null; this.gunBudget--; }
      else if (!o.force) { if (this.budget <= 0) return null; this.budget--; }
      cutoff = Math.max(600, 20000 * Math.exp(-d / (o.air || 170)));
      if (o.occluded) { cutoff = Math.min(cutoff, 1100); g *= 0.55; }
    }
    const inp = ctx.createGain(); inp.gain.value = g; nodes.push(inp);
    let tail = inp;
    if (cutoff < 19000) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff; lp.Q.value = 0.4; tail.connect(lp); tail = lp; nodes.push(lp); }
    const send = ctx.createGain(); nodes.push(send);
    send.gain.value = (o.send === undefined ? 0.2 : o.send) * (own ? 1 : att * Math.min(3.5, 0.7 + d / 55));
    tail.connect(send); send.connect(this.revSend);
    if (!own) {
      const p = ctx.createPanner(); nodes.push(p);
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = o.ref || 4; p.rolloffFactor = o.roll || 1; p.maxDistance = 10000;
      if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; } else p.setPosition(pos[0], pos[1], pos[2]);
      tail.connect(p); tail = p;
    }
    tail.connect(o.ui ? this.ui : this.sfx);
    const v = { in: inp, t: ctx.currentTime + (own ? 0 : Math.min(1.6, d / 343)), d, own, end: 0, nodes };
    this.voices.push(v);
    return v;
  }
  // noise layer
  n(v, at, o) {
    const ctx = this.ctx, t = v.t + at, a = o.a || 0.002, d = o.d || 0.1, buf = o.buf || this.white;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.playbackRate.value = o.rate || 1;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass'; f.Q.value = o.q || 0.7;
    f.frequency.setValueAtTime(o.f || 1000, t); if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + a + d);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(o.g || 0.5, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    src.connect(f); f.connect(e); e.connect(v.in);
    src.start(t, Math.random() * (buf.duration - 0.2)); src.stop(t + a + d + 0.03);
    v.end = Math.max(v.end, t + a + d + 0.05);
  }
  // oscillator layer
  o(v, at, o) {
    const ctx = this.ctx, t = v.t + at, a = o.a || 0.002, d = o.d || 0.1;
    const osc = ctx.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t); if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2), t + a + d);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(o.g || 0.3, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    let out = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = o.bp ? 'bandpass' : 'lowpass'; f.frequency.value = o.lp; f.Q.value = o.q || 0.7; osc.connect(f); out = f; }
    out.connect(e); e.connect(v.in);
    osc.start(t); osc.stop(t + a + d + 0.03);
    v.end = Math.max(v.end, t + a + d + 0.05);
  }
  click(v, at, f = 3200, g = 0.2, d = 0.014) { this.n(v, at, { type: 'bandpass', f: f * R(0.9, 1.1), q: 2.5, d, g }); }

  /* ---------------- weapons ---------------- */
  gun(k, pos, own, opt = {}) {
    if (!this.ctx) return;
    const P = GUNS[k] || GUNS.rifle;
    const v = this.voice(own ? null : pos, { ref: 16, roll: 0.9, max: 900, air: 260, send: P.send, gain: own ? 0.55 : 1, occluded: opt.occluded, gun: true });
    if (!v) return;
    const r = R(0.95, 1.05), d = v.d, far = own ? 0 : Math.min(1, d / 220), crackG = Math.exp(-Math.max(0, d - 70) / 130);
    this.n(v, 0, { type: 'highpass', f: P.crack[0] * r, d: P.crack[1], g: P.crack[2] * crackG, q: 0.5 });
    this.n(v, 0, { type: 'bandpass', f: P.body[0] * r, d: P.body[1] * (1 + far * 0.6), g: P.body[2], q: P.body[3] });
    this.o(v, 0, { f: P.thump[0] * r, f2: P.thump[1], d: P.thump[2] * (1 + far * 0.5), g: P.thump[3] });
    this.n(v, 0.01, { type: 'lowpass', f: P.tail[0], f2: P.tail[1], a: 0.012, d: P.tail[2] * (1 + far), g: P.tail[3] * (1 + far * 1.5), buf: this.pink, q: 0.3 });
    if (!own && d > 25) return;
    // mechanical action + brass
    if (k === 'shotgun') { this.click(v, 0.34, 2200, 0.22, 0.03); this.o(v, 0.34, { f: 320, f2: 190, d: 0.03, g: 0.16 }); this.click(v, 0.5, 2500, 0.24, 0.03); this.o(v, 0.5, { f: 280, f2: 170, d: 0.035, g: 0.16 }); }
    else if (k === 'sniper') { this.click(v, 0.5, 3000, 0.2, 0.025); this.o(v, 0.5, { f: 1800, d: 0.05, g: 0.05 }); this.click(v, 0.82, 2700, 0.24, 0.03); this.o(v, 0.82, { f: 240, f2: 150, d: 0.04, g: 0.14 }); if (own) this.casing(v, 0.7); }
    else { this.click(v, 0.035, 4200, 0.16, 0.012); if (own) this.casing(v, R(0.22, 0.36)); }
  }
  casing(v, at) { const f = R(3800, 5200); this.o(v, at, { f, d: 0.035, g: 0.022 }); this.o(v, at + R(0.05, 0.09), { f: f * 1.31, d: 0.03, g: 0.016 }); }
  dry() { const v = this.voice(null, { send: 0.05 }); if (v) this.click(v, 0, 3800, 0.3, 0.012); }
  whiz(pos) {
    const v = this.voice(pos, { ref: 2, max: 30, send: 0.05, force: true }); if (!v) return;
    const r = R(0.8, 1.3);
    this.n(v, 0, { type: 'bandpass', f: 4200 * r, f2: 900 * r, q: 5, d: 0.11, g: 0.75 });
    this.n(v, 0, { type: 'highpass', f: 5000, d: 0.012, g: 0.5 });
  }
  reload(k, pos, own, dur = 2) {
    const v = this.voice(own ? null : pos, { ref: 2.5, max: 28, send: 0.1, gain: own ? 1 : 0.9 }); if (!v) return;
    const T = dur, magOut = at => { this.click(v, at, 3200, 0.2); this.n(v, at + 0.05, { f: 1500, f2: 600, q: 1.2, d: 0.12, g: 0.14 }); };
    const magIn = at => { this.o(v, at, { f: 240, f2: 150, d: 0.05, g: 0.25 }); this.click(v, at, 2400, 0.24, 0.02); };
    const rack = at => { this.click(v, at, 2600, 0.24, 0.02); this.click(v, at + 0.07, 3100, 0.26, 0.02); this.o(v, at + 0.07, { f: 1500, d: 0.05, g: 0.04 }); };
    if (k === 'shotgun') { for (let i = 0; i < 4; i++) { const at = T * (0.14 + i * 0.18); this.click(v, at, 2000, 0.2, 0.02); this.o(v, at + 0.02, { f: 330, f2: 200, d: 0.04, g: 0.2 }); } rack(T * 0.88); }
    else if (k === 'sniper') { this.click(v, T * 0.08, 2900, 0.22, 0.025); magOut(T * 0.24); magIn(T * 0.6); rack(T * 0.86); }
    else { magOut(T * 0.09); magIn(T * 0.55); rack(T * 0.84); }
  }
  swap() { const v = this.voice(null, { send: 0.06 }); if (!v) return; this.n(v, 0, { f: 700, f2: 1300, q: 0.8, d: 0.12, g: 0.1 }); this.click(v, 0.13, 2800, 0.16); }

  /* ---------------- impacts & foley ---------------- */
  impact(pos, surf) {
    const v = this.voice(pos, { ref: 3, max: 70, send: 0.15 }); if (!v) return;
    const r = R(0.85, 1.2);
    switch (surf) {
      case 'metal': this.o(v, 0, { f: 2100 * r, d: 0.28, g: 0.14 }); this.o(v, 0, { f: 3350 * r, d: 0.2, g: 0.1 }); this.click(v, 0, 4000, 0.4); break;
      case 'wood': this.o(v, 0, { f: 400 * r, f2: 180, d: 0.06, g: 0.4 }); this.n(v, 0, { f: 1200 * r, q: 1, d: 0.05, g: 0.3 }); break;
      case 'dirt': case 'grass': this.n(v, 0, { type: 'lowpass', f: 700 * r, d: 0.1, g: 0.5 }); break;
      case 'water': this.n(v, 0, { f: 1400 * r, q: 0.8, d: 0.16, g: 0.4 }); this.o(v, 0, { f: 700, f2: 300, d: 0.1, g: 0.14 }); break;
      case 'flesh': this.n(v, 0, { type: 'lowpass', f: 520, d: 0.08, g: 0.55 }); this.o(v, 0, { f: 160, f2: 80, d: 0.07, g: 0.3 }); break;
      case 'shield': this.o(v, 0, { type: 'sawtooth', f: 900 * r, f2: 300, d: 0.12, g: 0.1, lp: 2400 }); this.n(v, 0, { type: 'highpass', f: 5000, d: 0.05, g: 0.14 }); break;
      default: this.n(v, 0, { type: 'highpass', f: 2500 * r, d: 0.04, g: 0.5 }); this.n(v, 0.01, { f: 800 * r, q: 0.8, d: 0.13, g: 0.22 });
    }
  }
  step(pos, run, surf = 'grass') {
    const own = !pos, v = this.voice(pos, { ref: 2.5, max: 42, send: 0.08, gain: (run ? 1.25 : 0.8) * (own ? 0.5 : 1) }); if (!v) return;
    const r = R(0.88, 1.14);
    switch (surf) {
      case 'stone': this.n(v, 0, { f: 1600 * r, q: 1.2, d: 0.045, g: 0.3 }); this.o(v, 0, { f: 120 * r, f2: 70, d: 0.05, g: 0.26 }); break;
      case 'wood': this.o(v, 0, { f: 190 * r, f2: 110, d: 0.07, g: 0.4 }); this.n(v, 0, { f: 900 * r, q: 1, d: 0.05, g: 0.2 }); break;
      case 'metal': this.o(v, 0, { f: 520 * r, d: 0.12, g: 0.1 }); this.o(v, 0, { f: 1270 * r, d: 0.1, g: 0.07 }); this.n(v, 0, { f: 2800, q: 5, d: 0.05, g: 0.24 }); break;
      case 'water': this.n(v, 0, { f: 1100 * r, q: 0.8, d: 0.2, g: 0.36 }); this.n(v, 0.02, { type: 'highpass', f: 3500, d: 0.12, g: 0.1 }); break;
      case 'dirt': this.n(v, 0, { type: 'lowpass', f: 600 * r, d: 0.1, g: 0.3 }); break;
      default: this.n(v, 0, { type: 'lowpass', f: 900 * r, d: 0.11, g: 0.24 }); this.n(v, 0.01, { type: 'highpass', f: 3000, d: 0.07, g: 0.045 });
    }
  }
  jump() { const v = this.voice(null, { send: 0.04 }); if (v) this.n(v, 0, { f: 500, f2: 1500, q: 0.7, d: 0.12, g: 0.1 }); }
  land(pos, surf = 'grass', hard = 1) {
    const v = this.voice(pos, { ref: 3, max: 50, send: 0.12, gain: Math.min(1.4, 0.5 + hard * 0.5) }); if (!v) return;
    this.o(v, 0, { f: 95, f2: 42, d: 0.18, g: 0.6 });
    this.n(v, 0, surf === 'water' ? { f: 1000, q: 0.6, d: 0.35, g: 0.5 } : surf === 'stone' || surf === 'metal' ? { f: 1300, q: 0.9, d: 0.07, g: 0.35 } : { type: 'lowpass', f: 700, d: 0.16, g: 0.4 });
  }
  melee(pos, hit) {
    const v = this.voice(pos, { ref: 2.5, max: 30, send: 0.06 }); if (!v) return;
    this.n(v, 0, { f: 400, f2: 1300, q: 1, d: 0.1, g: 0.3 });
    if (hit) { this.n(v, 0.07, { type: 'lowpass', f: 500, d: 0.08, g: 0.5 }); this.o(v, 0.07, { f: 150, f2: 70, d: 0.08, g: 0.35 }); }
  }
  whoosh() { const v = this.voice(null, { send: 0.1 }); if (v) this.n(v, 0, { f: 300, f2: 1400, q: 0.5, a: 0.15, d: 0.7, g: 0.4 }); }
  glider() { const v = this.voice(null, { send: 0.12 }); if (!v) return; this.n(v, 0, { type: 'lowpass', f: 900, a: 0.005, d: 0.3, g: 0.55 }); for (let i = 1; i < 4; i++) this.n(v, i * 0.09, { type: 'lowpass', f: 600, d: 0.08, g: 0.2 / i }); }

  /* ---------------- items ---------------- */
  pickup(kind) {
    const v = this.voice(null, { send: 0.05, ui: true }); if (!v) return;
    if (kind === 'a') { this.o(v, 0, { f: 1800, d: 0.06, g: 0.06 }); this.o(v, 0.03, { f: 2700, d: 0.06, g: 0.05 }); this.click(v, 0, 2200, 0.12); }
    else if (kind === 'w') { this.n(v, 0, { f: 700, f2: 1200, q: 0.8, d: 0.1, g: 0.12 }); this.click(v, 0.1, 2600, 0.2, 0.02); this.o(v, 0.1, { f: 220, f2: 150, d: 0.04, g: 0.16 }); }
    else { this.n(v, 0, { type: 'lowpass', f: 1200, d: 0.07, g: 0.16 }); this.o(v, 0.02, { f: 520, f2: 700, d: 0.07, g: 0.06 }); }
  }
  chest(pos, supply) {
    const v = this.voice(pos, { ref: 4, max: 60, send: 0.3, force: true }); if (!v) return;
    this.click(v, 0, 2400, 0.3, 0.02);
    this.o(v, 0.04, { type: 'sawtooth', f: 130, f2: 250, d: 0.38, g: 0.16, lp: 760, bp: true, q: 6 });
    if (supply) { this.o(v, 0, { f: 110, f2: 60, d: 0.25, g: 0.5 }); this.n(v, 0.05, { type: 'highpass', f: 4000, d: 0.45, g: 0.1 }); }
    [784, 988, 1175, 1568].forEach((f, i) => { this.o(v, 0.22 + i * 0.07, { type: 'triangle', f, d: 0.3, g: 0.06 }); this.o(v, 0.22 + i * 0.07, { f: f * 2, d: 0.22, g: 0.025 }); });
  }
  heal(kind) {
    const v = this.voice(null, { send: 0.06 }); if (!v) return;
    if (kind === 'bandage') for (let i = 0; i < 3; i++) this.n(v, 0.1 + i * 0.55, { f: 1800, f2: 2700, q: 1.5, d: 0.2, g: 0.16 });
    else if (kind === 'medkit') { this.n(v, 0.05, { f: 1200, f2: 4200, q: 2, d: 0.36, g: 0.12 }); for (let i = 0; i < 4; i++) this.n(v, 0.9 + i * 0.95, { f: R(900, 1600), q: 0.8, d: 0.16, g: 0.12 }); this.click(v, 4.6, 2400, 0.2, 0.02); }
    else { this.o(v, 0.05, { f: 500, f2: 1300, d: 0.04, g: 0.2 }); for (let i = 0; i < 4; i++) this.o(v, 0.5 + i * 0.5, { f: 300 * R(0.9, 1.1), f2: 170, d: 0.1, g: 0.26, lp: 900 }); }
  }
  healed(kind) {
    const v = this.voice(null, { send: 0.25, ui: true }); if (!v) return;
    const base = kind === 'shield' ? 660 : 523;
    [1, 1.5, 2].forEach((m, i) => this.o(v, i * 0.06, { f: base * m, d: 0.4, a: 0.02, g: 0.05 }));
  }

  /* ---------------- feedback ---------------- */
  hitmark(head, kill) {
    const v = this.voice(null, { send: 0.04, ui: true }); if (!v) return;
    this.o(v, 0, { type: 'triangle', f: head ? 2000 : 1500, f2: head ? 1700 : 1250, d: 0.045, g: 0.11 });
    if (head) { this.o(v, 0.02, { f: 2450, d: 0.2, g: 0.07 }); this.o(v, 0.02, { f: 3680, d: 0.16, g: 0.04 }); }
    if (kill) { this.o(v, 0.05, { type: 'triangle', f: 660, f2: 880, d: 0.16, g: 0.11 }); this.o(v, 0.17, { type: 'triangle', f: 880, f2: 1320, d: 0.24, g: 0.11 }); }
  }
  hurt() {
    const v = this.voice(null, { send: 0.1, ui: true }); if (!v) return;
    this.o(v, 0, { f: 130, f2: 55, d: 0.16, g: 0.5 }); this.n(v, 0, { type: 'lowpass', f: 420, d: 0.12, g: 0.4 });
    const now = this.ctx.currentTime, f = this.duck.frequency;
    f.cancelScheduledValues(now); f.setValueAtTime(900, now); f.exponentialRampToValueAtTime(Math.max(1500, 20000 - this.env.lowHp * 16500), now + 0.5);
    this.duckUntil = now + 0.55;
  }
  death() { const v = this.voice(null, { send: 0.4, ui: true }); if (!v) return; this.o(v, 0, { f: 220, f2: 60, d: 1.1, g: 0.3 }); this.o(v, 0, { f: 330, f2: 82, d: 1.1, g: 0.16 }); this.n(v, 0, { type: 'lowpass', f: 600, f2: 120, d: 0.9, g: 0.3, buf: this.pink }); }
  victory() {
    const v = this.voice(null, { send: 0.5, ui: true }); if (!v) return;
    [523, 659, 784, 1047, 1319].forEach((f, i) => { this.o(v, i * 0.13, { type: 'triangle', f, d: 0.7, a: 0.01, g: 0.12 }); this.o(v, i * 0.13, { f: f * 2, d: 0.4, g: 0.04 }); });
    [262, 330, 392].forEach(f => this.o(v, 0.65, { f, d: 1.8, a: 0.2, g: 0.07 }));
  }
  alarm() {
    const v = this.voice(null, { send: 0.35, ui: true }); if (!v) return;
    for (let i = 0; i < 3; i++) this.o(v, i * 0.62, { type: 'sawtooth', f: 520, f2: 370, d: 0.5, a: 0.03, g: 0.07, lp: 1500 });
    this.n(v, 0, { type: 'lowpass', f: 160, a: 0.4, d: 2.2, g: 0.3, buf: this.brown });
  }
  drop() { const v = this.voice(null, { send: 0.2, ui: true }); if (!v) return; this.o(v, 0, { f: 1000, d: 0.09, g: 0.08 }); this.o(v, 0.16, { f: 1000, d: 0.09, g: 0.08 }); this.o(v, 0.32, { f: 1320, d: 0.18, g: 0.08 }); }
  uiClick() { const v = this.voice(null, { send: 0, ui: true }); if (v) { this.o(v, 0, { type: 'triangle', f: 760, f2: 1040, d: 0.05, g: 0.06 }); } }

  /* ---------------- ambience ---------------- */
  _loop(name) {
    if (this.loops[name]) return this.loops[name];
    const ctx = this.ctx, g = ctx.createGain(); g.gain.value = 0; g.connect(this.amb);
    const srcs = [];
    const noise = (buf, type, f, q) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl); s.start(); srcs.push(s); return fl; };
    const lfo = (rate, depth, param) => { const o = ctx.createOscillator(); o.frequency.value = rate; const d = ctx.createGain(); d.gain.value = depth; o.connect(d); d.connect(param); o.start(); srcs.push(o); };
    let base = 0.3;
    if (name === 'wind') { const f = noise(this.pink, 'bandpass', 420, 0.6); lfo(0.13, 170, f.frequency); lfo(0.31, 60, f.frequency); const a = ctx.createGain(); a.gain.value = 0.8; lfo(0.09, 0.25, a.gain); f.connect(a); a.connect(g); base = 0.4; }
    else if (name === 'gust') { const f = noise(this.white, 'bandpass', 1100, 0.4); lfo(0.7, 260, f.frequency); f.connect(g); base = 0.42; }
    else if (name === 'engine') {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 240;
      for (const [type, fr] of [['sawtooth', 55], ['sawtooth', 55.7], ['square', 27.5]]) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = fr; o.connect(lp); o.start(); srcs.push(o); }
      const am = ctx.createGain(); am.gain.value = 0.7; lfo(16, 0.3, am.gain); lp.connect(am); am.connect(g);
      const air = noise(this.pink, 'lowpass', 500, 0.3); const ag = ctx.createGain(); ag.gain.value = 0.5; air.connect(ag); ag.connect(g); base = 0.34;
    } else if (name === 'zone') { const f = noise(this.brown, 'lowpass', 220, 0.4); f.connect(g); const o = ctx.createOscillator(); o.frequency.value = 50; const og = ctx.createGain(); og.gain.value = 0.1; o.connect(og); og.connect(g); o.start(); srcs.push(o); base = 0.6; }
    else if (name === 'water') { const f = noise(this.pink, 'bandpass', 650, 0.35); const a = ctx.createGain(); a.gain.value = 0.7; lfo(0.11, 0.3, a.gain); f.connect(a); a.connect(g); const h = noise(this.white, 'highpass', 4500, 0.3); const hg = ctx.createGain(); hg.gain.value = 0.06; lfo(0.17, 0.04, hg.gain); h.connect(hg); hg.connect(g); base = 0.4; }
    return (this.loops[name] = { g, srcs, base });
  }
  _lvl(name, level) {
    if (!this.ctx) return;
    if (level <= 0.001 && !this.loops[name]) return;
    const L = this._loop(name);
    L.g.gain.setTargetAtTime(level * L.base, this.ctx.currentTime, 0.3);
  }
  loop(name, level) { this._lvl(name, level); }
  stopLoops() {
    for (const k in this.loops) { const L = this.loops[k]; for (const s of L.srcs) { try { s.stop(); } catch { /* already stopped */ } } try { L.g.disconnect(); } catch { /* ignore */ } }
    this.loops = {};
    this.env = { state: 'menu', indoor: 0, water: 0, storm: false, lowHp: 0 };
    if (this.ctx) this.duck.frequency.setTargetAtTime(20000, this.ctx.currentTime, 0.1);
  }
  bird() {
    const a = R(0, 6.283), d = R(12, 42);
    const v = this.voice([this.L.x + Math.cos(a) * d, this.L.y + R(3, 11), this.L.z + Math.sin(a) * d], { ref: 6, max: 90, send: 0.3, gain: 0.55, force: true });
    if (!v) return;
    const kind = Math.floor(R(0, 4)), base = R(2600, 4800);
    if (kind === 0) { const n = 2 + Math.floor(R(0, 4)); for (let i = 0; i < n; i++) this.o(v, i * 0.14, { f: base, f2: base * 1.35, d: 0.07, a: 0.01, g: 0.12 }); }
    else if (kind === 1) { for (let i = 0; i < 9; i++) this.o(v, i * 0.045, { f: base * (i % 2 ? 1.18 : 1), d: 0.035, a: 0.004, g: 0.1 }); }
    else if (kind === 2) { this.o(v, 0, { f: base * 1.3, f2: base * 1.25, d: 0.16, a: 0.01, g: 0.12 }); this.o(v, 0.22, { f: base, f2: base * 0.92, d: 0.24, a: 0.01, g: 0.12 }); }
    else { for (let i = 0; i < 3; i++) this.o(v, i * 0.2, { f: base * 0.8, f2: base * 1.5, d: 0.1, a: 0.02, g: 0.1 }); }
  }
  // call once per rendered frame
  frame(dt = 0.016) {
    this.budget = 10; this.gunBudget = 6;
    if (!this.ctx) return;
    const now = this.ctx.currentTime, E = this.env;
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const v = this.voices[i];
      if (now > v.end + 0.4) { for (const n of v.nodes) { try { n.disconnect(); } catch { /* ignore */ } } this.voices.splice(i, 1); }
    }
    const st = E.state, ground = st === 'ground', inside = E.indoor > 0.5;
    this._lvl('wind', st === 'sky' ? 0.3 : st === 'glide' ? 0.55 : st === 'plane' ? 0.6 : ground ? 0.5 * (inside ? 0.3 : 1) : 0);
    this._lvl('gust', st === 'sky' ? 1 : st === 'glide' ? 0.4 : 0);
    this._lvl('engine', st === 'plane' ? 1 : 0);
    this._lvl('zone', E.storm ? 1 : 0);
    this._lvl('water', ground ? E.water * (inside ? 0.4 : 1) : 0);
    this.ambLP.frequency.setTargetAtTime(inside ? 1400 : 18000, now, 0.3);
    this.revInG.gain.setTargetAtTime(inside ? 0.5 : 0, now, 0.2);
    this.revOutG.gain.setTargetAtTime(inside ? 0.18 : 0.55, now, 0.2);
    if (now > this.duckUntil) this.duck.frequency.setTargetAtTime(20000 - E.lowHp * 16500, now, 0.25);
    if (E.lowHp > 0.05) {
      this.beatT -= dt;
      if (this.beatT <= 0) {
        this.beatT = 1.0 - E.lowHp * 0.35;
        const v = this.voice(null, { send: 0, ui: true });
        if (v) { this.o(v, 0, { f: 62, f2: 40, d: 0.13, g: 0.55 * E.lowHp + 0.15 }); this.o(v, 0.17, { f: 56, f2: 38, d: 0.12, g: 0.4 * E.lowHp + 0.1 }); }
      }
    }
    if (ground && !E.storm && !inside) { this.birdT -= dt; if (this.birdT <= 0) { this.birdT = R(1.5, 6.5); this.bird(); } }
    if (E.storm) {
      this.crackT -= dt;
      if (this.crackT <= 0) { this.crackT = R(0.15, 1.1); const v = this.voice(null, { send: 0.3 }); if (v) { this.n(v, 0, { type: 'highpass', f: R(3000, 6000), d: R(0.02, 0.07), g: R(0.04, 0.12) }); if (Math.random() < 0.25) this.o(v, 0, { type: 'sawtooth', f: R(80, 140), f2: 50, d: 0.3, g: 0.06, lp: 400 }); } }
    }
  }
}
