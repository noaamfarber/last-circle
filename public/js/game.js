// Game: input → prediction → network/local session, snapshot interpolation, camera, events, HUD.
import * as THREE from 'three';
import { SIZE, TICK, DT, CELL, GN, MAT, WEAPONS, RARITY, AMMO, AMMO_KEYS, MEDS, MED_KEYS, ITEM_MED, STATES, ZONE, EYE, CROUCH_EYE,
  generateWorld, moveFighter, raycast, rayFighter, findInteract, dirFromYawPitch, angDiff, terrainH, riverX } from '/shared/sim.js';
import { CharacterView } from './render.js';
import { gunIcon } from './hud.js';

const stateOf = flags => STATES[(flags >> 1) & 7];
const SURF = { [MAT.WOOD]: 'wood', [MAT.METAL]: 'metal', [MAT.PAINT]: 'metal', [MAT.TRIM]: 'metal', [MAT.GRASS]: 'grass', [MAT.CROP]: 'grass', [MAT.DIRT]: 'dirt' };
const MUZZLE = { smg: -0.48, shotgun: -0.84, rifle: -0.8, sniper: -1.06 };
const v3 = new THREE.Vector3();

export class Game {
  constructor(app, session, info) {
    this.app = app; this.R = app.renderer; this.hud = app.hud; this.audio = app.audio;
    this.S = session; this.info = info; this.you = info.you; this.local = !!session.local;
    this.keys = new Set(); this.acts = []; this.fireHeld = false; this.adsHeld = false; this.jumpQueued = false;
    this.yaw = 0; this.pitch = -0.12; this.seq = 0; this.pending = [];
    this.snaps = []; this.mi = null; this.zone = null; this.plane = null; this.drops = []; this.alive = 0;
    this.smooth = new THREE.Vector3(); this.prevPos = new THREE.Vector3(); this.curPos = new THREE.Vector3();
    this.fcd = 0; this.localMag = 0; this.magKey = ''; this.lastSlot = 0;
    this.dead = false; this.over = false; this.spec = 0; this.paused = false; this.bigmap = false;
    this.shake = 0; this.fov = 74; this.eyeS = EYE; this.scoped = false; this.dmgShown = new Map();
    this.stepT = 0; this.zoneWarnT = 0; this.fpsT = 0; this.frames = 0; this.fpsTxt = '';
    this.camPos = new THREE.Vector3(); this.aim = null; this.rtLast = 0;
  }
  init() {
    const info = this.info;
    this.W = info.world || generateWorld(info.seed, { nav: false });
    if (!info.world && this.W.checksum !== info.sum) console.warn('World checksum mismatch', this.W.checksum, info.sum);
    this.R.buildWorld(this.W);
    this.hud.buildMap(this.W);
    this.hud.clearTransient();
    this.items = new Map(info.items.map(i => [i.id, Object.assign({}, i)]));
    this.chests = new Map(info.chests.map(c => [c.id, Object.assign({}, c)]));
    this.R.items.set(this.items); this.R.chests.set(this.chests);
    this.roster = new Map(info.roster.map(r => [r.id, r]));
    this.views = new Map();
    for (const r of info.roster) this.views.set(r.id, new CharacterView(this.R, { color: r.color, name: r.name, tag: !this.local && !r.bot && r.id !== this.you ? r.name : null }));
    const me = this.roster.get(this.you);
    this.me = { x: SIZE / 2, y: 165, z: SIZE / 2, vx: 0, vy: 0, vz: 0, onGround: false, state: 'plane', crouch: false, sprint: false, ads: false, healing: false, yaw: 0, pitch: 0 };
    this.myName = me ? me.name : 'You';
    this.S.on('snap', s => this.onSnap(s));
    this.S.sendReady();
  }
  name(id) { if (id === this.you) return this.myName; const r = this.roster.get(id); return r ? r.name : '???'; }

  /* ---------------- input ---------------- */
  keyDown(e) {
    const c = e.code;
    this.keys.add(c);
    if (e.repeat) return;
    const st = this.me.state;
    switch (c) {
      case 'Space':
        if (this.dead) this.nextSpec();
        else if (st === 'plane') this.acts.push({ a: 'j' });
        else if (st === 'sky') this.acts.push({ a: 'g' });
        else this.jumpQueued = true;
        break;
      case 'KeyE': this.acts.push({ a: 'e' }); break;
      case 'KeyR': this.acts.push({ a: 'r' }); break;
      case 'Digit1': case 'Digit2': case 'Digit3': this.slot(+c.slice(5) - 1); break;
      case 'KeyQ': this.slot(this.lastSlot); break;
      case 'Digit4': this.acts.push({ a: 'h', v: 'bandage' }); break;
      case 'Digit5': this.acts.push({ a: 'h', v: 'medkit' }); break;
      case 'Digit6': this.acts.push({ a: 'h', v: 'shield' }); break;
      case 'KeyH': this.acts.push({ a: 'h', v: 'auto' }); break;
      case 'KeyM': this.bigmap = !this.bigmap; break;
    }
  }
  keyUp(e) { this.keys.delete(e.code); }
  slot(i) { const cur = this.mi ? this.mi.cu : 0; if (i === cur || i < 0 || i > 2) return; this.lastSlot = cur; this.acts.push({ a: 's', v: i }); }
  mouseMove(dx, dy) {
    if (this.paused) return;
    const base = 0.0022 * this.app.settings.sens * (this.scoped ? this.fov / 74 : this.adsHeld ? 0.7 : 1);
    this.yaw -= dx * base;
    this.pitch = Math.max(-1.35, Math.min(1.25, this.pitch - dy * base));
  }
  mouseDown(b) { if (b === 0) { this.fireHeld = true; if (this.dead) this.nextSpec(); } if (b === 2) this.adsHeld = true; }
  mouseUp(b) { if (b === 0) this.fireHeld = false; if (b === 2) this.adsHeld = false; }
  wheel(d) { if (!this.mi || this.dead) return; let i = this.mi.cu; for (let k = 0; k < 3; k++) { i = (i + (d > 0 ? 1 : 2)) % 3; if (this.mi.sl[i] || k === 2) break; } this.slot(i); }
  releaseAll() { this.keys.clear(); this.fireHeld = false; this.adsHeld = false; }
  setPaused(p) { this.paused = p; if (p) this.releaseAll(); }

  /* ---------------- fixed-rate tick ---------------- */
  tick() {
    const me = this.me;
    this.prevPos.copy(this.curPos);
    if (this.fcd > 0) this.fcd -= DT;
    const alive = this.mi ? !!this.mi.al : true;
    if (!this.dead && alive) {
      const K = this.keys, active = !this.paused;
      const f = active ? (K.has('KeyW') ? 1 : 0) - (K.has('KeyS') ? 1 : 0) : 0, s = active ? (K.has('KeyD') ? 1 : 0) - (K.has('KeyA') ? 1 : 0) : 0;
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      let mx = -sy * f + cy * s, mz = -cy * f - sy * s;
      const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
      let b = 0;
      if (active) {
        if (this.fireHeld && !this.bigmap) b |= 1;
        if (this.adsHeld) b |= 2;
        if (K.has('ControlLeft') || K.has('ControlRight')) b |= 4;
        if (K.has('ShiftLeft') || K.has('ShiftRight')) b |= 8;
        if (this.jumpQueued) b |= 16;
      }
      this.jumpQueued = false;
      const a = this.aim;
      const inp = { seq: ++this.seq, mx, mz, yaw: this.yaw, pitch: this.pitch, b, aim: !!a, ax: a ? a.x : 0, ay: a ? a.y : 0, az: a ? a.z : 0, rt: this.rtLast, act: this.acts.shift() || null };
      if (me.state === 'ground' || me.state === 'sky' || me.state === 'glide') moveFighter(this.W, me, inp, DT);
      else { me.yaw = inp.yaw; me.pitch = inp.pitch; }
      inp.pf = this.predictFire(inp) ? 1 : 0;
      this.pending.push(inp);
      if (this.pending.length > 150) this.pending.shift();
      this.S.sendInput(inp);
    }
    this.S.update();
    this.curPos.set(me.x, me.y, me.z);
  }
  predictFire(inp) {
    const me = this.me, mi = this.mi;
    if (!(inp.b & 1) || me.state !== 'ground' || !mi || !mi.al || me.sprint || this.fcd > 0) return false;
    const w = mi.sl[mi.cu], view = this.views.get(this.you);
    if (!w) { this.fcd = 0.5; if (view) view.doPunch(); this.audio.melee(null, false); return false; }
    if (mi.rt > 0) return false;
    if (this.localMag <= 0) { if (!this.dryT || performance.now() - this.dryT > 400) { this.dryT = performance.now(); this.audio.dry(); } return false; }
    const W = WEAPONS[w[0]];
    this.localMag--; this.fcd = 1 / W.rate;
    const muzzle = this.muzzleOf(this.you, w[0]);
    const target = this.aim ? [this.aim.x, this.aim.y, this.aim.z] : null;
    if (target) {
      const n = W.pellets > 1 ? 5 : 1, d = Math.hypot(target[0] - muzzle[0], target[1] - muzzle[1], target[2] - muzzle[2]);
      for (let i = 0; i < n; i++) {
        const sp = n > 1 ? d * 0.09 : 0;
        this.R.fx.tracer(muzzle, [target[0] + (Math.random() - 0.5) * sp, target[1] + (Math.random() - 0.5) * sp, target[2] + (Math.random() - 0.5) * sp], w[0]);
      }
      if (w[0] === 'sniper') this.R.fx.trail(muzzle, target);
    }
    if (!this.scoped) this.R.fx.flash(muzzle, W.pellets > 1 ? 0.9 : 0.6, target, false);
    this.R.muzzleLight.position.set(muzzle[0], muzzle[1], muzzle[2]); this.R.muzzleLight.intensity = 14;
    const rec = W.recoil * (me.ads ? 0.6 : 1) * (me.crouch ? 0.8 : 1);
    this.pitch = Math.min(1.25, this.pitch + rec * (0.75 + Math.random() * 0.5));
    this.yaw += (Math.random() - 0.5) * rec * 0.6;
    this.shake = Math.max(this.shake, w[0] === 'sniper' ? 0.35 : w[0] === 'shotgun' ? 0.3 : 0.08);
    if (view) view.fire();
    this.audio.gun(w[0], null, true);
    return true;
  }
  muzzleOf(id, k) {
    const v = this.views.get(id);
    if (!v || !v.root.visible || (id === this.you && this.scoped)) {
      const p = id === this.you ? this.renderPos || this.curPos : v ? v.root.position : this.curPos;
      return [p.x, p.y + 1.45, p.z];
    }
    v.root.updateMatrixWorld(true);
    v3.set(0, 0.04, MUZZLE[k] || -0.6);
    v.gun.localToWorld(v3);
    return [v3.x, v3.y, v3.z];
  }

  /* ---------------- snapshots ---------------- */
  onSnap(s) {
    const nowT = (performance.now() / 1000) * TICK, meas = s.k - nowT;
    if (this.tOff === undefined || meas > this.tOff || Math.abs(meas - this.tOff) > 8) this.tOff = meas; else this.tOff += (meas - this.tOff) * 0.01;
    const fm = new Map();
    for (const e of s.f) fm.set(e[0], e);
    this.snaps.push({ k: s.k, f: fm });
    if (this.snaps.length > 45) this.snaps.shift();
    this.latestK = s.k; this.alive = s.a; this.zone = s.z; this.plane = s.p || null; this.drops = s.d || [];
    if (s.m) this.reconcile(s.m);
    for (const e of s.e) this.onEvent(e);
  }
  reconcile(m) {
    const me = this.me, bx = me.x, by = me.y, bz = me.z;
    const prevSlot = this.mi ? this.mi.cu : -1;
    if (prevSlot >= 0 && prevSlot !== m.cu && m.al) this.audio.swap();
    if (this.mi && this.mi.st === 'sky' && m.st === 'glide') this.audio.glider();
    this.mi = m;
    me.x = m.x; me.y = m.y; me.z = m.z; me.vx = m.vx; me.vy = m.vy; me.vz = m.vz;
    me.onGround = !!m.g; me.state = m.st; me.crouch = !!m.c; me.healing = !!m.hl;
    let k = 0;
    while (k < this.pending.length && this.pending[k].seq <= m.ack) k++;
    if (k) this.pending.splice(0, k);
    let shots = 0;
    for (const inp of this.pending) {
      if (inp.pf) shots++;
      if (me.state === 'ground' || me.state === 'sky' || me.state === 'glide') moveFighter(this.W, me, inp, DT);
    }
    const w = m.sl[m.cu];
    this.localMag = w ? Math.max(0, w[2] - shots) : 0;
    if (prevSlot !== m.cu && prevSlot >= 0 && m.cu !== this.lastSlot) this.lastSlot = prevSlot;
    const dx = bx - me.x, dy = by - me.y, dz = bz - me.z, d = Math.hypot(dx, dy, dz);
    if (d > 6 || this.local) { if (d > 6) { this.smooth.set(0, 0, 0); this.prevPos.set(me.x, me.y, me.z); } this.curPos.set(me.x, me.y, me.z); }
    else if (d > 1e-4) { this.smooth.x += dx; this.smooth.y += dy; this.smooth.z += dz; this.prevPos.x -= dx; this.prevPos.y -= dy; this.prevPos.z -= dz; this.curPos.set(me.x, me.y, me.z); }
    if (!m.al && !this.dead) this.dead = true;
  }
  renderTick(alpha) {
    if (this.local) return (this.latestK || 0) - 1 + alpha;
    const t = (performance.now() / 1000) * TICK + (this.tOff || 0) - 3;
    return Math.min(t, this.latestK || 0);
  }
  interp(id, rt) {
    const S = this.snaps;
    if (!S.length) return null;
    let a = null, b = null;
    for (let i = S.length - 1; i >= 0; i--) { if (S[i].k <= rt) { a = S[i]; b = S[i + 1] || null; break; } }
    if (!a) { const e = S[0].f.get(id); return e ? { e, vx: 0, vz: 0 } : null; }
    const ea = a.f.get(id);
    if (!ea) return null;
    if (!b) return { e: ea, vx: 0, vz: 0 };
    const eb = b.f.get(id);
    if (!eb) return { e: ea, vx: 0, vz: 0 };
    const t = Math.max(0, Math.min(1, (rt - a.k) / (b.k - a.k))), span = (b.k - a.k) * DT;
    const jump = Math.abs(eb[1] - ea[1]) + Math.abs(eb[3] - ea[3]) > 25;
    const L = (i) => jump ? eb[i] : ea[i] + (eb[i] - ea[i]) * t;
    return {
      e: [ea[0], L(1), L(2), L(3), ea[4] + angDiff(ea[4], eb[4]) * t, ea[5] + (eb[5] - ea[5]) * t, t < 0.5 ? ea[6] : eb[6], eb[7], eb[8], eb[9]],
      vx: jump ? 0 : (eb[1] - ea[1]) / span, vz: jump ? 0 : (eb[3] - ea[3]) / span,
    };
  }

  // what a point is standing on / touching: 'stone' | 'wood' | 'metal' | 'grass' | 'dirt' | 'water'
  groundSurface(x, y, z) {
    const W = this.W, i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    let top = -Infinity, m = -1;
    if (i >= 0 && j >= 0 && i < GN && j < GN) for (const o of W.grid[j * GN + i]) {
      if (o.y1 > y + 0.3 || o.y1 <= top) continue;
      if (o.cy) { const dx = x - o.x, dz = z - o.z, rq = o.r + 0.15; if (dx * dx + dz * dz <= rq * rq) { top = o.y1; m = o.r < 0.5 ? MAT.WOOD : MAT.CONCRETE; } }
      else if (x >= o.x0 - 0.1 && x <= o.x1 + 0.1 && z >= o.z0 - 0.1 && z <= o.z1 + 0.1) { top = o.y1; m = o.m; }
    }
    if (m >= 0 && top > y - 0.5) return SURF[m] || 'stone';
    const th = terrainH(W, x, z);
    if (th < -0.3 && y < th + 0.6) return 'water';
    for (const r of W.roads) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return 'stone';
    return Math.min(x, z, SIZE - x, SIZE - z) < 14 ? 'dirt' : 'grass';
  }
  hitSurface(p) {
    const W = this.W, x = p[0], y = p[1], z = p[2], i = Math.floor(x / CELL), j = Math.floor(z / CELL), e = 0.09;
    if (i >= 0 && j >= 0 && i < GN && j < GN) for (const o of W.grid[j * GN + i]) {
      if (y < o.y0 - e || y > o.y1 + e) continue;
      if (o.cy) { const dx = x - o.x, dz = z - o.z, rq = o.r + e; if (dx * dx + dz * dz <= rq * rq) return o.r < 0.5 ? 'wood' : 'stone'; }
      else if (x >= o.x0 - e && x <= o.x1 + e && z >= o.z0 - e && z <= o.z1 + e) return SURF[o.m] || 'stone';
    }
    return this.groundSurface(x, y + 0.2, z);
  }
  // normal of the world surface a bullet hit (for sparks / decals)
  surfaceNormal(o, p) {
    if (o) {
      let dx = p[0] - o[0], dy = p[1] - o[1], dz = p[2] - o[2]; const d = Math.hypot(dx, dy, dz);
      if (d > 0.05) {
        dx /= d; dy /= d; dz /= d;
        const st = Math.max(0, d - 1.0), h = raycast(this.W, o[0] + dx * st, o[1] + dy * st, o[2] + dz * st, dx, dy, dz, 2.0);
        if (h) return [h.nx, h.ny, h.nz];
        return [-dx, -dy, -dz];
      }
    }
    return [0, 1, 0];
  }
  /* ---------------- events ---------------- */
  posOf(id) { if (id === this.you) return [this.curPos.x, this.curPos.y, this.curPos.z]; const v = this.views.get(id); return v ? [v.root.position.x, v.root.position.y, v.root.position.z] : null; }
  onEvent(e) {
    const A = this.audio, H = this.hud, fx = this.R.fx;
    switch (e.e) {
      case 'shot': {
        let nSnd = 0;
        const impact = (p, own) => {
          if (p[3] === 1) { fx.impact(p, this.surfaceNormal(e.o, p), own); if (nSnd++ < 2) A.impact(p, this.hitSurface(p)); }
          else if (p[3] >= 2) { fx.burst([p[0], p[1], p[2]], 0xc8302a, 7, 2.6, 0.07, 0.45, 7); fx.burst([p[0], p[1], p[2]], 0x8a1c18, 4, 1.2, 0.16, 0.6, 3, 0.6); if (nSnd++ < 2) A.impact(p, 'flesh'); }
        };
        if (e.s === this.you) { for (const p of e.p) impact(p, true); break; }
        const v = this.views.get(e.s), muzzle = v && v.root.visible ? this.muzzleOf(e.s, e.k) : e.o;
        for (let i = 0; i < e.p.length; i += e.p.length > 1 ? 2 : 1) fx.tracer(muzzle, e.p[i], e.k);
        if (e.k === 'sniper') fx.trail(muzzle, e.p[0]);
        if (v && v.root.visible) { fx.flash(muzzle, e.k === 'shotgun' ? 0.9 : 0.6, e.p[0]); v.fire(); }
        for (const p of e.p) impact(p, false);
        {
          const c = this.R.camera.position, ox = e.o[0] - c.x, oy = e.o[1] - c.y, oz = e.o[2] - c.z, dist = Math.hypot(ox, oy, oz);
          let occluded = false;
          if (dist > 3 && dist < 260) { const h = raycast(this.W, c.x, c.y, c.z, ox / dist, oy / dist, oz / dist, dist); occluded = !!h && h.t < dist - 1.2; }
          A.gun(e.k, e.o, false, { occluded });
          // bullet passing close to the camera → supersonic crack
          if (dist > 10 && !this.dead) {
            const p = e.p[0], sx = p[0] - e.o[0], sy = p[1] - e.o[1], sz = p[2] - e.o[2], l2 = sx * sx + sy * sy + sz * sz;
            if (l2 > 1) {
              const t = Math.max(0, Math.min(1, -(ox * sx + oy * sy + oz * sz) / l2)), qx = e.o[0] + sx * t, qy = e.o[1] + sy * t, qz = e.o[2] + sz * t;
              if (t > 0.02 && Math.hypot(qx - c.x, qy - c.y, qz - c.z) < 3.5) A.whiz([qx, qy, qz]);
            }
          }
        }
        break;
      }
      case 'hit':
        H.number(e.p, e.d, e.h ? 'hs' : e.s ? 'sh' : '');
        H.hitmarker(!!e.h, !!e.x); A.hitmark(!!e.h, !!e.x);
        this.dmgShown.set(e.v, performance.now());
        break;
      case 'hurt': {
        const dx = e.a - this.me.x, dz = e.b - this.me.z, fx2 = -Math.sin(this.yaw), fz2 = -Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
        H.damageDir(Math.atan2(dx * rx + dz * rz, dx * fx2 + dz * fz2));
        H.hurtFlash(); A.hurt(); this.shake = Math.max(this.shake, 0.25);
        break;
      }
      case 'kill': {
        const kn = e.k ? this.name(e.k) : null, vn = this.name(e.v);
        H.feed(kn, vn, e.w, !!e.h, e.k === this.you || e.v === this.you);
        if (e.k === this.you && e.v !== this.you) { H.banner(`ELIMINATED ${vn.toUpperCase()}`, '#ffc94a', 2.5); }
        if (e.v === this.you) this.onDeath(e);
        if (this.spec === e.v && this.dead) setTimeout(() => this.nextSpec(), 1500);
        const p = this.posOf(e.v); if (p) fx.burst([p[0], p[1] + 1, p[2]], 0xbfc6d0, 16, 3, 0.12, 0.8, 5);
        break;
      }
      case 'iadd': this.items.set(e.it.id, Object.assign({}, e.it)); this.R.items.dirty = true; break;
      case 'idel': this.items.delete(e.id); this.R.items.dirty = true; break;
      case 'iupd': { const it = this.items.get(e.id); if (it) it.n = e.n; break; }
      case 'copen': {
        const c = this.chests.get(e.id);
        if (c) { c.open = true; this.R.chests.dirty = true; fx.burst([c.x, c.y + 0.7, c.z], c.supply ? 0x7fd3ff : 0xffd25a, 18, 3.5, 0.1, 0.9, 3); fx.sparkle([c.x, c.y + 0.6, c.z], c.supply ? 0x7fd3ff : 0xffc94a); A.chest([c.x, c.y, c.z], !!c.supply); }
        break;
      }
      case 'cadd': this.chests.set(e.c.id, Object.assign({}, e.c)); this.R.chests.dirty = true; fx.burst([e.c.x, e.c.y + 0.5, e.c.z], 0xd8dde3, 30, 5, 0.25, 1.2, 2); A.land([e.c.x, e.c.y, e.c.z], 'dirt', 2); break;
      case 'rl': if (e.s === this.you) A.reload(e.k, null, true, this.mi && this.mi.rm ? this.mi.rm : WEAPONS[e.k].reload); else { const p = this.posOf(e.s); if (p) A.reload(e.k, p, false, WEAPONS[e.k] ? WEAPONS[e.k].reload : 2); } break;
      case 'heal': if (e.s === this.you) A.heal(e.k); break;
      case 'healed': A.healed(e.k); H.pickup(`${MEDS[e.k].name} used`); break;
      case 'land': { const p = this.posOf(e.s); if (p) { fx.burst([p[0], p[1] + 0.1, p[2]], 0xc9b994, 10, 2.5, 0.22, 0.8, 2); fx.dust(p, 18, 1.8); } if (e.s === this.you) A.land(null, this.groundSurface(this.me.x, this.me.y, this.me.z), 2); else if (p) A.land(p, this.groundSurface(p[0], p[1], p[2]), 2); break; }
      case 'jump': if (e.s === this.you) { A.whoosh(); H.bigBanner('', 0); } break;
      case 'melee': if (e.s !== this.you) { const v = this.views.get(e.s); if (v) v.doPunch(); const p = this.posOf(e.s); if (p) A.melee([p[0], p[1] + 1.2, p[2]], !!e.h); } else if (e.h) A.impact(null, 'flesh'); break;
      case 'zc': H.banner('THE CIRCLE IS CLOSING', '#d9a6ff', 3.5); A.alarm(); break;
      case 'drop': H.banner('SUPPLY DROP INCOMING', '#7fd3ff', 3.5); A.drop(); break;
      case 'pick': A.pickup('w'); H.pickup(`${RARITY[e.r].name} ${WEAPONS[e.k].name}`); break;
      case 'got': {
        A.pickup(e.kind);
        const what = e.kind === 'a' ? `${AMMO[e.at].name} ammo` : MEDS[ITEM_MED[e.kind]].name + (e.n > 1 ? 's' : '');
        H.pickup(`+${e.n} ${what}`);
        break;
      }
      case 'end': this.onEnd(e); break;
    }
  }
  onDeath(e) {
    this.dead = true;
    this.audio.death();
    this.deathInfo = { killer: e.k ? this.name(e.k) : null, w: e.w };
    this.spec = e.k && e.k !== this.you ? e.k : 0;
    if (!this.spec) this.nextSpec();
    this.hud.bigBanner(e.k ? `ELIMINATED BY ${this.name(e.k).toUpperCase()}` : e.w === 'zone' ? 'LOST TO THE CIRCLE' : 'ELIMINATED', 3);
    this.adsHeld = false; this.fireHeld = false;
    setTimeout(() => { if (!this.over && this.app.game === this) this.app.onLocalDeath(this); }, 2600);
  }
  onEnd(e) {
    if (this.over) return;
    this.over = true;
    this.results = e.res;
    const won = e.w === this.you;
    if (won) { this.hud.bigBanner('CHAMPION OF THE CIRCLE', 6); this.audio.victory(); }
    setTimeout(() => { if (this.app.game === this) this.app.showResults(this); }, won ? 3500 : 1800);
  }
  nextSpec() {
    const S = this.snaps[this.snaps.length - 1]; if (!S) return;
    const alive = [...S.f.values()].filter(e => (e[6] & 1) && e[0] !== this.you && stateOf(e[6]) !== 'plane').map(e => e[0]);
    if (!alive.length) return;
    const i = alive.indexOf(this.spec);
    this.spec = alive[(i + 1) % alive.length];
  }
  myStats() { const m = this.mi || {}; return { place: m.pl || 1, kills: m.kl || 0, dmg: m.dm || 0, alive: !!m.al }; }

  /* ---------------- per-frame ---------------- */
  frame(dt, alpha) {
    const R = this.R, H = this.hud, me = this.me, mi = this.mi;
    const rt = this.renderTick(alpha);
    this.rtLast = Math.round(rt * 100) / 100;
    // local player render position
    const k = 1 - Math.exp(-12 * dt);
    this.smooth.multiplyScalar(1 - k);
    const rp = this.renderPos || (this.renderPos = new THREE.Vector3());
    rp.lerpVectors(this.prevPos, this.curPos, alpha).add(this.smooth);
    const myW = mi ? mi.sl[mi.cu] : null, myK = myW ? myW[0] : null;
    this.scoped = !this.dead && me.state === 'ground' && this.adsHeld && myK === 'sniper';
    // others
    const camTarget = this.updateOthers(dt, rt);
    // local character view
    const mv = this.views.get(this.you);
    if (mv) {
      const show = !this.dead && me.state !== 'plane' && !this.scoped;
      mv.root.visible = show;
      if (show || this.dead) {
        mv.setWeapon(myW ? (['smg', 'shotgun', 'rifle', 'sniper'].indexOf(myW[0]) + 1) * 8 + myW[1] : 0);
        mv.update(dt, { x: rp.x, y: rp.y, z: rp.z, yaw: this.yaw, pitch: this.pitch, vx: me.vx, vz: me.vz, state: me.state, crouch: me.crouch, sprint: me.sprint, ads: me.ads, onGround: me.onGround, reloading: mi && mi.rt > 0, healing: mi && mi.ht > 0, alive: !this.dead, snapYaw: true });
        if (this.dead) mv.root.visible = mv.deadT < 7;
      }
    }
    this.updateCamera(dt, rp, camTarget);
    if (mv && this.camClose && !this.dead) mv.root.visible = false;
    this.computeAim(rp);
    // world dynamics
    if (this.zone) { const z = this.zone; R.updateZone({ x: z[0], z: z[1], r: z[2], tx: z[3], tz: z[4], tr: z[5], state: z[6] }); }
    R.updateAirship(this.plane, dt);
    R.updateDrops(this.drops);
    // fog tint when outside the circle
    const outside = mi && mi.al && !mi.iz && me.state !== 'plane';
    R.scene.fog.color.lerp(outside ? new THREE.Color(0x8a5ab8) : R.fogBase, 1 - Math.exp(-3 * dt));
    R.scene.fog.near = outside ? 30 : 170;
    this.tintA = (this.tintA || 0) + ((outside ? 1 : 0) - (this.tintA || 0)) * (1 - Math.exp(-3 * dt));
    R.setTint(0.5, 0.26, 0.78, this.tintA * 0.2);
    this.updateAudio(dt, rp, outside);
    this.updateHud(dt, rp, outside);
    R.frame(dt, R.camera.position, this.dead && camTarget ? camTarget : rp);
    R.render();
  }
  updateOthers(dt, rt) {
    let target = null;
    const now = performance.now(), mx = this.curPos.x, mz = this.curPos.z;
    for (const [id, v] of this.views) {
      if (id === this.you) continue;
      const r = this.interp(id, rt);
      if (!r) { v.root.visible = false; continue; }
      const e = r.e, flags = e[6], st = stateOf(flags), alive = !!(flags & 1);
      if (st === 'plane') { v.root.visible = false; continue; }
      const dist = Math.hypot(e[1] - mx, e[3] - mz);
      if (alive && (flags & 128) && dist > 4 && !(this.dead && this.spec === id)) { v.root.visible = false; continue; }
      v.setWeapon(e[7]);
      v.update(dt, { x: e[1], y: e[2], z: e[3], yaw: e[4], pitch: e[5], vx: r.vx, vz: r.vz, state: st, crouch: !!(flags & 16), sprint: !!(flags & 32), ads: !!(flags & 64), onGround: !!(flags & 1024), reloading: !!(flags & 512), healing: !!(flags & 256), alive, showTag: dist < 70 });
      if (this.dead && id === this.spec) target = { x: e[1], y: e[2], z: e[3], yaw: e[4], pitch: e[5], st, crouch: !!(flags & 16), alive, id };
      v._hp = e[8]; v._sh = e[9]; v._alive = alive;
      if (alive && st === 'ground' && dist < 26 && Math.hypot(r.vx, r.vz) > 3 && !(flags & 16)) {
        v._step = (v._step || 0) - dt * Math.hypot(r.vx, r.vz) / 2.2;
        if (v._step <= 0) { v._step = 1; this.audio.step([e[1], e[2] + 0.1, e[3]], !!(flags & 32), this.groundSurface(e[1], e[2], e[3])); if (flags & 32) this.R.fx.dust([e[1], e[2], e[3]], 3, 0.7); }
      }
      const air = alive && st === 'ground' && !(flags & 1024);
      if (v._air && !air && alive && st === 'ground' && dist < 60) this.R.fx.dust([e[1], e[2], e[3]], 8, 1);
      v._air = air;
    }
    for (const [id, t] of this.dmgShown) if (now - t > 3000) this.dmgShown.delete(id);
    return target;
  }
  updateCamera(dt, rp, specT) {
    const cam = this.R.camera, me = this.me, W = this.W;
    this.camClose = false;
    let x = rp.x, y = rp.y, z = rp.z, state = me.state, yaw = this.yaw, pitch = this.pitch, crouch = me.crouch;
    if (this.dead && specT) { x = specT.x; y = specT.y; z = specT.z; state = specT.st; crouch = specT.crouch; yaw = this.yaw; pitch = this.pitch; }
    const fwd = dirFromYawPitch(yaw, pitch), right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const ads = !this.dead && this.adsHeld && state === 'ground';
    let fovT = this.app.settings.fov;
    if (state === 'plane' && !this.dead) {
      const p = this.plane;
      const px = p ? p[0] : x, pz = p ? p[1] : z, py = 172;
      cam.position.set(px - fwd[0] * 48, py - fwd[1] * 48 + 6, pz - fwd[2] * 48);
      cam.lookAt(px, py, pz);
    } else if (this.scoped) {
      const eye = y + (crouch ? CROUCH_EYE : EYE);
      cam.position.set(x, eye, z);
      cam.lookAt(x + fwd[0], eye + fwd[1], z + fwd[2]);
      fovT = 15;
    } else {
      const air = state === 'sky' || state === 'glide';
      this.eyeS += ((crouch ? 1.12 : 1.58) - this.eyeS) * (1 - Math.exp(-12 * dt));
      const px = x, py = y + this.eyeS + 0.12, pz = z;
      const back = air ? 7.5 : ads ? 1.7 : 2.9, side = air ? 0 : ads ? 0.7 : 0.74, up = air ? 1.8 : 0.26;
      // 1) slide over the shoulder (collision-checked), 2) pull back from there (collision-checked)
      let sx = px, sy = py + up, sz = pz;
      if (side > 0) {
        const hs = raycast(W, px, py, pz, right[0], 0, right[2], side + 0.3);
        const s = hs ? Math.max(0, hs.t - 0.3) : side;
        sx += right[0] * s; sz += right[2] * s;
      }
      const hb = raycast(W, sx, sy, sz, -fwd[0], -fwd[1], -fwd[2], back + 0.3);
      const t = hb ? Math.max(0.12, hb.t - 0.3) : back;
      cam.position.set(sx - fwd[0] * t, sy - fwd[1] * t, sz - fwd[2] * t);
      this.camClose = Math.hypot(cam.position.x - px, cam.position.y - py, cam.position.z - pz) < 0.85;
      if (cam.position.y < -0.2 && Math.abs(x - 360) < 999) cam.position.y = Math.max(cam.position.y, py - 0.2);
      cam.lookAt(cam.position.x + fwd[0], cam.position.y + fwd[1], cam.position.z + fwd[2]);
      if (ads) fovT *= 0.72;
      else if (me.sprint && !this.dead) fovT += 6;
      if (air) fovT += 4;
    }
    if (this.shake > 0.001) { cam.position.x += (Math.random() - 0.5) * this.shake * 0.12; cam.position.y += (Math.random() - 0.5) * this.shake * 0.12; this.shake *= Math.exp(-10 * dt); }
    this.fov += (fovT - this.fov) * (1 - Math.exp(-(this.scoped ? 30 : 12) * dt));
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    this.camPos.copy(cam.position);
  }
  computeAim(rp) {
    const me = this.me;
    if (this.dead || me.state !== 'ground') { this.aim = null; return; }
    const cam = this.R.camera, fwd = dirFromYawPitch(this.yaw, this.pitch);
    const pvx = rp.x - cam.position.x, pvy = rp.y + 1.5 - cam.position.y, pvz = rp.z - cam.position.z;
    const t0 = Math.max(0, pvx * fwd[0] + pvy * fwd[1] + pvz * fwd[2]);
    const ox = cam.position.x + fwd[0] * t0, oy = cam.position.y + fwd[1] * t0, oz = cam.position.z + fwd[2] * t0;
    const hit = raycast(this.W, ox, oy, oz, fwd[0], fwd[1], fwd[2], 900);
    let best = hit ? hit.t : 900, tgt = null;
    for (const [id, v] of this.views) {
      if (id === this.you || !v.root.visible || !v._alive) continue;
      const p = v.root.position;
      const h = rayFighter(ox, oy, oz, fwd[0], fwd[1], fwd[2], p.x, p.y, p.z, v.crouchS > 0.5);
      if (h && h.t < best) { best = h.t; tgt = id; }
    }
    this.aim = { x: ox + fwd[0] * best, y: oy + fwd[1] * best, z: oz + fwd[2] * best };
    this.aimTarget = tgt;
  }
  updateAudio(dt, rp, outside) {
    const A = this.audio, cam = this.R.camera, me = this.me, mi = this.mi, W = this.W;
    A.setListener(cam.position.x, cam.position.y, cam.position.z, this.yaw, this.pitch);
    const st = this.dead ? 'ground' : me.state;
    // environment probe (a few times a second): roof overhead, water nearby
    this.envT = (this.envT || 0) - dt;
    if (this.envT <= 0) {
      this.envT = 0.2;
      const c = cam.position, up = raycast(W, c.x, c.y, c.z, 0, 1, 0, 14);
      this.envIndoor = up ? 1 : 0;
      const dr = Math.abs(c.x - riverX(W, c.z)) - W.river.hw, dc = Math.min(c.x, c.z, SIZE - c.x, SIZE - c.z);
      this.envWater = Math.max(0, Math.min(1, Math.max(1 - dr / 22, 1 - dc / 34)));
    }
    A.setEnv({ state: st, indoor: this.envIndoor || 0, water: this.envWater || 0, storm: !!outside, lowHp: !this.dead && mi && mi.al && mi.hp < 35 ? (35 - mi.hp) / 35 : 0 });
    A.frame(dt);
    if (!this.dead && st === 'ground' && me.onGround) {
      const sp = Math.hypot(me.vx, me.vz);
      if (this.wasAir) A.land(null, this.groundSurface(me.x, me.y, me.z), Math.min(2, (this.airT || 0) * 2));
      if (sp > 1.5) { this.stepT -= dt * sp / (me.crouch ? 1.5 : 2.3); if (this.stepT <= 0) { this.stepT = 1; if (!me.crouch) A.step(null, me.sprint, this.groundSurface(me.x, me.y, me.z)); if (me.sprint) this.R.fx.dust([this.curPos.x, this.curPos.y, this.curPos.z], 3, 0.7); } }
      if (this.wasAir) this.R.fx.dust([this.curPos.x, this.curPos.y, this.curPos.z], 8, 1);
    }
    const air = !this.dead && st === 'ground' && !me.onGround;
    if (air && !this.wasAir && me.vy > 3) A.jump();
    this.airT = air ? (this.airT || 0) + dt : 0;
    this.wasAir = air;
  }
  spreadPx(w) {
    const me = this.me, W = WEAPONS[w[0]];
    let sp = me.ads ? W.ads : W.spread;
    if (Math.hypot(me.vx, me.vz) > 0.8) sp = sp * 1.6 + (w[0] === 'sniper' && me.ads ? 0.012 : 0);
    if (!me.onGround) sp = sp * 2 + 0.02;
    if (me.crouch) sp *= 0.75;
    return (Math.tan(sp) * window.innerHeight / 2) / Math.tan((this.R.camera.fov * Math.PI) / 360);
  }
  updateHud(dt, rp, outside) {
    const H = this.hud, mi = this.mi, me = this.me, cam = this.R.camera;
    const live = mi && mi.al && !this.dead;
    if (mi) {
      H.vitals(mi.hp, mi.sh);
      const sl = mi.sl.map((w, i) => (w && i === mi.cu ? [w[0], w[1], this.localMag] : w));
      H.slots(sl, mi.cu, mi.am);
      H.meds(mi.md, mi.am);
      H.counters(this.alive, mi.kl);
    }
    if (this.zone) H.zone(this.zone, ZONE.length);
    H.playing(!this.dead);
    // prompts & hints
    let prompt = null, hint = '';
    if (live && me.state === 'ground') {
      const t = findInteract(this.items.values(), this.chests.values(), me.x, me.y, me.z);
      if (t && t.isChest) prompt = `<kbd>E</kbd><span style="color:${t.supply ? '#7fd3ff' : '#ffcf4a'}">${t.supply ? 'Open supply drop' : 'Open chest'}</span>`;
      else if (t) {
        const full = mi.sl[mi.cu] && mi.sl.every(Boolean), col = RARITY[t.r].color;
        prompt = `<kbd>E</kbd>${gunIcon(t.k, col)}<span>${full ? 'Swap for ' : 'Pick up '}<b style="color:${col}">${RARITY[t.r].name} ${WEAPONS[t.k].name}</b></span>`;
      }
      const w = mi.sl[mi.cu];
      if (w && this.localMag === 0 && !(mi.rt > 0)) hint = mi.am[AMMO_KEYS.indexOf(WEAPONS[w[0]].ammo)] > 0 ? 'Press R to reload' : `No ${AMMO[WEAPONS[w[0]].ammo].name.toLowerCase()} ammo`;
      if (outside) hint = 'You are outside the circle — move!';
    }
    H.prompt(prompt); H.hint(hint);
    // progress ring
    if (live && mi.rt > 0) H.progress(1 - mi.rt / (mi.rm || 1), 'Reloading');
    else if (live && mi.ht > 0) H.progress(1 - mi.ht / (mi.hm || 1), MEDS[mi.hk] ? MEDS[mi.hk].name : 'Healing');
    else H.progress(null);
    // crosshair
    const w = mi ? mi.sl[mi.cu] : null;
    H.crosshair(w ? this.spreadPx(w) + 4 : 6, live && me.state === 'ground' && !this.scoped && !this.bigmap);
    H.scope(this.scoped);
    H.hidden(!!(live && mi.hd));
    if (outside) H.vignette('zone', 0.85);
    else if (live && mi.hp < 35) H.vignette('hp', 0.4 + (35 - mi.hp) / 50);
    else H.vignette('hp', 0);
    // airship / sky hints
    if (live && me.state === 'plane') {
      const p = this.plane;
      if (p && p[4]) H.planeHint('Press SPACE to jump', `Auto-jump in ${Math.max(0, Math.ceil((p[7] - p[5]) * p[8]))}s`);
      else H.planeHint('Approaching the island…', 'Look around with the mouse');
    } else if (live && me.state === 'sky') H.planeHint('Skydiving', 'Steer with WASD · SPACE opens the glider');
    else H.planeHint(null);
    // location
    let loc = '', bd = 140 * 140;
    for (const p of this.W.pois) { const d = (p.x - rp.x) ** 2 + (p.z - rp.z) ** 2; if (d < bd) { bd = d; loc = p.name; } }
    H.location(loc);
    // spectate bar
    if (this.dead && !this.over) {
      const n = this.spec ? this.name(this.spec) : null;
      H.spec(n ? `<b>Spectating ${n}</b><div>Click / Space to switch player</div>` : '<b>Spectating</b>');
    } else H.spec(null);
    // maps
    const mapInfo = { zone: this.zone, plane: me.state === 'plane' && this.plane ? this.plane : null, drops: this.drops.map(d => [d[1], d[3]]), me: { x: rp.x, z: rp.z, yaw: this.yaw, dead: this.dead } };
    H.minimap(mapInfo);
    H.bigmap(this.bigmap, mapInfo);
    // floating numbers & enemy health bars
    const proj = p => { v3.set(p[0], p[1], p[2]).project(cam); return [(v3.x * 0.5 + 0.5) * window.innerWidth, (-v3.y * 0.5 + 0.5) * window.innerHeight, v3.z < 1]; };
    const bars = [];
    for (const [id] of this.dmgShown) {
      const v = this.views.get(id);
      if (!v || !v.root.visible || !v._alive) continue;
      const p = v.root.position;
      bars.push({ id, pos: [p.x, p.y + 2.15, p.z], hp: v._hp, sh: v._sh, name: this.name(id) });
    }
    H.tick(dt, proj, bars);
    // fps / ping
    this.frames++; this.fpsT += dt;
    if (this.fpsT > 0.5) { this.fpsTxt = `${Math.round(this.frames / this.fpsT)} fps${this.local ? '' : ` · ${Math.round(this.S.ping)} ms`}`; this.frames = 0; this.fpsT = 0; }
    H.fps(this.app.settings.showFps ? this.fpsTxt : '');
  }
  destroy() {
    this.audio.stopLoops();
    for (const v of this.views.values()) v.remove();
    this.views.clear();
    this.S.on('snap', null);
  }
}
