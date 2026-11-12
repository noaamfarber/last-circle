// App shell: menus, settings, sessions (solo / multiplayer), lobby, pointer lock, main loop.
import { Renderer } from './render.js';
import { HUD } from './hud.js';
import { Audio } from './audio.js';
import { Game } from './game.js';
import { LocalSession, NetSession } from './net.js';
import { generateWorld, DT } from '/shared/sim.js';

const $ = id => document.getElementById(id);
const KEY = 'lastcircle.settings.v1';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function loadSettings() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } }
const GAME_KEYS = new Set(['Space', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyR', 'KeyQ', 'KeyH', 'KeyM', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'AltLeft']);

class App {
  constructor() {
    this.settings = Object.assign({ name: '', sens: 1, fov: 74, vol: 0.7, quality: 'high', fullscreen: true, showFps: false, bots: 24, diff: 'normal' }, loadSettings());
    this.renderer = new Renderer($('view'));
    this.renderer.setQuality(this.settings.quality);
    this.hud = new HUD();
    this.audio = new Audio(); this.audio.setVolume(this.settings.vol);
    this.game = null; this.net = null; this.lobbyMsg = null; this.locked = false;
    this.acc = 0; this.last = performance.now(); this.flyT = 0;
    this.bindMenu(); this.bindInput();
    this.menuBackdrop();
    requestAnimationFrame(t => this.loop(t));
  }

  /* ---------------- screens ---------------- */
  screen(id) { for (const s of ['menu', 'lobby', 'loading', 'clickPlay', 'pause', 'results']) $(s).classList.toggle('hidden', s !== id); }
  toast(msg, ms = 2600) { const t = $('toast'); t.textContent = msg; t.style.opacity = '1'; clearTimeout(this.toastT); this.toastT = setTimeout(() => { t.style.opacity = '0'; }, ms); }
  menuBackdrop() {
    try {
      const W = generateWorld((Math.random() * 2147483647) | 0, { nav: false });
      this.renderer.buildWorld(W);
      this.renderer.items.set(new Map(W.items.map(i => [i.id, i])));
      this.renderer.chests.set(new Map(W.chests.map(c => [c.id, Object.assign({ open: false }, c)])));
      this.renderer.updateZone({ x: 360, z: 360, r: 520, tx: 360, tz: 360, tr: 520, state: 2, hide: true });
      this.backdrop = W;
    } catch (e) { console.error(e); }
  }

  /* ---------------- menu wiring ---------------- */
  bindMenu() {
    const S = this.settings;
    document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
      document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
      for (const t of ['solo', 'mp', 'set']) $('tab-' + t).classList.toggle('hidden', t !== b.dataset.tab);
    });
    for (const id of ['nameIn', 'nameIn2']) { $(id).value = S.name; $(id).oninput = e => { S.name = e.target.value.slice(0, 16); $('nameIn').value = $('nameIn2').value = S.name; saveSettings(S); }; }
    const slider = (id, valId, key, fmt, after) => {
      const el = $(id); el.value = S[key]; $(valId).textContent = fmt(S[key]);
      el.oninput = () => { S[key] = +el.value; $(valId).textContent = fmt(S[key]); saveSettings(S); if (after) after(); };
    };
    slider('botsIn', 'botsVal', 'bots', v => String(v));
    slider('sensIn', 'sensVal', 'sens', v => (+v).toFixed(2), () => { $('sensIn2').value = S.sens; $('sensVal2').textContent = S.sens.toFixed(2); });
    slider('sensIn2', 'sensVal2', 'sens', v => (+v).toFixed(2), () => { $('sensIn').value = S.sens; $('sensVal').textContent = S.sens.toFixed(2); });
    slider('fovIn', 'fovVal', 'fov', v => String(v));
    slider('volIn', 'volVal', 'vol', v => String(Math.round(v * 100)), () => { this.audio.setVolume(S.vol); $('volIn2').value = S.vol; $('volVal2').textContent = Math.round(S.vol * 100); });
    slider('volIn2', 'volVal2', 'vol', v => String(Math.round(v * 100)), () => { this.audio.setVolume(S.vol); $('volIn').value = S.vol; $('volVal').textContent = Math.round(S.vol * 100); });
    $('diffIn').value = S.diff; $('diffIn').onchange = e => { S.diff = e.target.value; saveSettings(S); };
    $('qualIn').value = S.quality; $('qualIn').onchange = e => { S.quality = e.target.value; saveSettings(S); this.renderer.setQuality(S.quality); };
    $('fsIn').checked = S.fullscreen; $('fsIn').onchange = e => { S.fullscreen = e.target.checked; saveSettings(S); };
    $('fpsIn').checked = S.showFps; $('fpsIn').onchange = e => { S.showFps = e.target.checked; saveSettings(S); };
    $('soloBtn').onclick = () => this.startSolo();
    $('createBtn').onclick = () => this.joinRoom('');
    $('joinBtn').onclick = () => { const c = $('codeIn').value.trim().toUpperCase(); if (!c) { $('mpErr').textContent = 'Enter a room code.'; return; } this.joinRoom(c); };
    $('codeIn').onkeydown = e => { if (e.key === 'Enter') $('joinBtn').click(); };
    $('clickPlay').onclick = () => this.lockPointer();
    $('resumeBtn').onclick = () => this.lockPointer();
    $('leaveBtn').onclick = () => this.leaveMatch();
    $('lobLeave').onclick = () => this.leaveRoom();
    $('lobStart').onclick = () => { if (this.net) this.net.send({ t: 'start' }); };
    const sendSettings = () => { if (this.net && this.lobbyMsg && this.lobbyMsg.host === this.net.you) this.net.send({ t: 'settings', bots: $('lobBots').checked, botCount: +$('lobBotN').value, difficulty: $('lobDiff').value }); };
    $('lobBots').onchange = sendSettings; $('lobDiff').onchange = sendSettings;
    $('lobBotN').oninput = () => { $('lobBotNV').textContent = $('lobBotN').value; };
    $('lobBotN').onchange = sendSettings;
    $('lobCopy').onclick = async () => {
      const link = this.shareLink; if (!link) return;
      let ok = false;
      try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(link); ok = true; } } catch (e) { /* fall through to the legacy path */ }
      if (!ok) { // plain-http LAN pages have no clipboard API
        const ta = document.createElement('textarea'); ta.value = link; ta.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0';
        document.body.appendChild(ta); ta.select();
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        ta.remove();
      }
      const b = $('lobCopy'); clearTimeout(this.copyT);
      b.textContent = ok ? 'COPIED!' : 'COPY FAILED'; this.copyT = setTimeout(() => { b.textContent = 'COPY LINK'; }, 1600);
      this.toast(ok ? 'Invite link copied — send it to your friends.' : 'Could not copy — select the link and copy it by hand.');
    };
    const room = new URLSearchParams(location.search).get('room');
    if (room) { $('codeIn').value = room.toUpperCase().slice(0, 6); document.querySelector('.tabs button[data-tab="mp"]').click(); }
    document.addEventListener('click', e => { this.audio.init(); if (e.target && e.target.closest && e.target.closest('button')) this.audio.uiClick(); }, { capture: true });
  }
  name() { const n = (this.settings.name || '').trim(); return n || 'Player' + Math.floor(100 + Math.random() * 900); }

  /* ---------------- solo ---------------- */
  startSolo() {
    this.audio.init();
    this.screen('loading'); $('loadTxt').textContent = 'BUILDING THE ISLAND…'; $('loadSub').textContent = `${this.settings.bots} bots · ${this.settings.diff}`;
    this.enterFullscreen();
    setTimeout(() => {
      const s = new LocalSession({ name: this.name(), bots: this.settings.bots | 0, difficulty: this.settings.diff });
      s.on('start', info => this.beginGame(s, info));
      try { s.start(); } catch (e) { console.error(e); this.toast('Could not start the match: ' + e.message); this.backToMenu(); }
    }, 40);
  }

  /* ---------------- multiplayer ---------------- */
  async joinRoom(code) {
    this.audio.init();
    $('mpErr').textContent = '';
    if (!this.net) {
      const n = new NetSession();
      try { await n.connect(); } catch (e) { $('mpErr').textContent = e.message + ' Start it with "npm start".'; return; }
      this.net = n;
      n.on('lobby', m => this.onLobby(m));
      n.on('start', info => { this.screen('loading'); $('loadTxt').textContent = 'BUILDING THE ISLAND…'; $('loadSub').textContent = 'Waiting for every player to load'; setTimeout(() => this.beginGame(n, info), 40); });
      n.on('error', m => { $('mpErr').textContent = m.msg; this.toast(m.msg); if (!this.lobbyMsg) this.screen('menu'); });
      n.on('closed', () => { this.net = null; this.lobbyMsg = null; if (this.game && !this.game.local) this.endGame(); this.screen('menu'); this.toast('Disconnected from the server.'); });
    }
    this.net.join(this.name(), code);
  }
  onLobby(m) {
    this.lobbyMsg = m;
    const you = this.net.you, host = m.host === you;
    if (this.game && !this.game.local) {
      if (m.state === 'lobby' && this.game.over) { this.endGame(); }
      else if (m.state === 'lobby' && !this.game.over) { this.endGame(); }
      else return;
    }
    if (this.game) return;
    this.screen('lobby');
    $('lobCode').textContent = m.code;
    $('lobState').textContent = m.state === 'lobby' ? 'LOBBY' : 'MATCH IN PROGRESS';
    $('lobPlayers').innerHTML = m.players.map(p => `<div><span>${esc(p.name)}${p.id === you ? ' <span style="color:var(--muted)">(you)</span>' : ''}</span>${p.id === m.host ? '<span class="tag">HOST</span>' : p.inMatch ? '<span class="tag" style="background:#7fd3ff">IN MATCH</span>' : ''}</div>`).join('');
    $('lobBots').checked = m.settings.bots; $('lobBotN').value = m.settings.botCount; $('lobBotNV').textContent = m.settings.botCount; $('lobDiff').value = m.settings.difficulty;
    for (const id of ['lobBots', 'lobBotN', 'lobDiff']) $(id).disabled = !host;
    $('lobBotOpts').style.opacity = m.settings.bots ? '1' : '0.4';
    $('lobStart').disabled = !host || m.state !== 'lobby';
    $('lobStart').textContent = host ? 'START MATCH' : 'WAITING FOR HOST';
    $('lobNote').textContent = m.state !== 'lobby' ? 'A match is running — you will join the next one.' : host ? `${m.players.length} player${m.players.length > 1 ? 's' : ''} in the room. Start whenever you're ready.` : 'The host starts the match.';
    if (!this.shareFetched) {
      this.shareFetched = true;
      fetch('/api/info').then(r => r.json()).then(info => { this.lan = info; this.updateShare(); }).catch(() => {});
    }
    this.updateShare();
  }
  updateShare() {
    if (!this.lobbyMsg) return;
    const code = this.lobbyMsg.code, here = `${location.origin}/?room=${code}`;
    const lan = this.lan && this.lan.lan.length ? this.lan.lan.map(ip => `http://${ip}:${this.lan.port}/?room=${code}`) : [];
    const isLocal = /^(localhost|127\.)/.test(location.hostname);
    const list = isLocal && lan.length ? lan : [here];
    $('lobShare').innerHTML = list.map(esc).join('<br>');
    this.shareLink = list[0];
  }
  leaveRoom() { if (this.net) { this.net.send({ t: 'leave' }); this.net.close(); this.net = null; } this.lobbyMsg = null; this.shareFetched = false; this.screen('menu'); }

  /* ---------------- match lifecycle ---------------- */
  beginGame(session, info) {
    if (this.game) this.endGame();
    const g = new Game(this, session, info);
    try { g.init(); } catch (e) { console.error(e); this.toast('Failed to load the match: ' + e.message); this.backToMenu(); return; }
    this.game = g; g.running = true; this.acc = 0;
    this.hud.show(true);
    this.screen(this.locked ? null : 'clickPlay');
    if (!this.locked) g.setPaused(true);
  }
  endGame() {
    if (!this.game) return;
    this.game.running = false; this.game.destroy();
    if (this.game.local) this.game.S.close();
    this.game = null;
    this.hud.show(false); this.hud.clearTransient();
    if (this.softLock) { this.softLock = false; this.locked = false; }
    if (document.pointerLockElement) document.exitPointerLock();
  }
  backToMenu() { this.endGame(); this.exitFullscreen(); this.screen('menu'); }
  leaveMatch() {
    const g = this.game;
    if (g && !g.local) { this.endGame(); if (this.net) { this.net.send({ t: 'leave' }); this.net.close(); this.net = null; } this.lobbyMsg = null; this.shareFetched = false; this.exitFullscreen(); this.screen('menu'); return; }
    this.backToMenu();
  }
  onLocalDeath(g) {
    if (g.local) this.showResults(g, true);
  }
  showResults(g, early) {
    if (document.pointerLockElement) document.exitPointerLock();
    const st = g.myStats(), res = g.results;
    const me = res ? res.find(r => r.id === g.you) : null;
    const place = me ? me.place : st.place, won = res && g.results && me && me.place === 1 && (st.alive || g.over);
    $('rankBig').textContent = '#' + place;
    $('resTitle').textContent = won ? 'CHAMPION OF THE CIRCLE' : 'ELIMINATED';
    $('resMsg').textContent = won ? 'Last one standing. Outstanding.' : g.deathInfo ? (g.deathInfo.killer ? `Taken out by ${g.deathInfo.killer}` : g.deathInfo.w === 'zone' ? 'The circle got you.' : '') : 'Match over.';
    $('resStats').innerHTML = `<div class="stat"><b>${me ? me.kills : st.kills}</b><span>Kills</span></div><div class="stat"><b>${me ? me.dmg : st.dmg}</b><span>Damage</span></div><div class="stat"><b>${g.alive}</b><span>Still alive</span></div>`;
    $('resBoard').innerHTML = res ? '<div class="h"><span>#</span><span>Player</span><span>Kills</span><span>Damage</span></div>' + res.slice(0, 50).map(r => `<div class="${r.id === g.you ? 'me' : ''}"><span>${r.place}</span><span>${esc(r.name)}${r.bot ? ' <span style="color:var(--muted)">bot</span>' : ''}</span><span>${r.kills}</span><span>${r.dmg}</span></div>`).join('') : '';
    const btns = [];
    if (g.local) { btns.push('<button class="btn ghost" id="rMenu">MAIN MENU</button>'); if (early && !g.over) btns.push('<button class="btn ghost" id="rSpec">SPECTATE</button>'); btns.push('<button class="btn" id="rAgain">PLAY AGAIN</button>'); }
    else { btns.push('<button class="btn ghost" id="rLeave">LEAVE ROOM</button>'); btns.push(g.over ? '<button class="btn" id="rWait" disabled>BACK TO LOBBY SOON…</button>' : '<button class="btn" id="rSpec">SPECTATE</button>'); }
    $('resBtns').innerHTML = btns.join('');
    this.screen('results');
    const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
    on('rMenu', () => this.backToMenu());
    on('rAgain', () => { this.endGame(); this.startSolo(); });
    on('rSpec', () => { this.screen(null); this.lockPointer(); });
    on('rLeave', () => this.leaveMatch());
  }

  /* ---------------- pointer lock / fullscreen ---------------- */
  lockPointer() {
    this.audio.init();
    const c = $('view');
    this.enterFullscreen();
    try {
      const p = c.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { const q = c.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch { /* ignore */ } });
    } catch { try { c.requestPointerLock(); } catch { /* ignore */ } }
    // Some embedded browsers refuse pointer lock: after two failed attempts, play with the free cursor instead.
    clearTimeout(this.plT);
    this.plT = setTimeout(() => {
      if (this.locked || !this.game) return;
      this.plFails = (this.plFails || 0) + 1;
      if (this.plFails >= 2) {
        this.softLock = true; this.locked = true; this.screen(null); this.game.setPaused(false);
        this.toast('Mouse lock is unavailable here — for full mouse control open the game in Chrome.', 4500);
      }
    }, 800);
  }
  softUnlock() { this.softLock = false; this.locked = false; const g = this.game; if (g && g.running) { g.setPaused(true); this.screen('pause'); } }
  enterFullscreen() {
    if (!this.settings.fullscreen || document.fullscreenElement) { this.lockKeys(); return; }
    const el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(() => this.lockKeys()).catch(() => {});
  }
  lockKeys() { try { if (document.fullscreenElement && navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(() => {}); } catch { /* unsupported */ } }
  exitFullscreen() { try { if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); } catch { /* ignore */ } if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }

  bindInput() {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === $('view');
      const g = this.game;
      if (!g) return;
      if (this.locked) { this.screen(null); g.setPaused(false); }
      else if (g.running && $('results').classList.contains('hidden')) { g.setPaused(true); this.screen('pause'); $('pauseNote').textContent = g.local ? 'The match is paused.' : 'The match keeps running in multiplayer — stay safe!'; }
    });
    window.addEventListener('keydown', e => {
      const g = this.game;
      if (!g || !this.locked) return;
      if (e.code === 'Escape') { e.preventDefault(); if (this.softLock) this.softUnlock(); else document.exitPointerLock(); return; }
      if (e.ctrlKey || e.altKey || GAME_KEYS.has(e.code)) e.preventDefault();
      g.keyDown(e);
    });
    window.addEventListener('keyup', e => { if (this.game) { this.game.keyUp(e); if (this.locked) e.preventDefault(); } });
    window.addEventListener('mousemove', e => { if (this.game && this.locked) this.game.mouseMove(e.movementX || 0, e.movementY || 0); });
    window.addEventListener('mousedown', e => { if (this.game && this.locked) { e.preventDefault(); this.game.mouseDown(e.button); } });
    window.addEventListener('mouseup', e => { if (this.game) this.game.mouseUp(e.button); });
    window.addEventListener('wheel', e => { if (this.game && this.locked) this.game.wheel(e.deltaY); }, { passive: true });
    window.addEventListener('contextmenu', e => { if (this.game) e.preventDefault(); });
    window.addEventListener('blur', () => { if (this.game) this.game.releaseAll(); });
    window.addEventListener('beforeunload', e => { if (this.game && !this.game.over && this.game.running) { e.preventDefault(); e.returnValue = ''; } });
  }

  /* ---------------- main loop ---------------- */
  loop(now) {
    requestAnimationFrame(t => this.loop(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const g = this.game;
    if (g && g.running) {
      try {
        if (!(g.local && g.paused)) {
          this.acc += dt;
          let n = 0;
          while (this.acc >= DT && n < 5) { g.tick(); this.acc -= DT; n++; }
          if (n >= 5) this.acc = 0;
        }
        g.frame(dt, Math.min(1, this.acc / DT));
      } catch (e) { console.error(e); }
      return;
    }
    // menu / lobby flyover
    this.flyT += dt;
    const R = this.renderer, cam = R.camera, W = this.backdrop;
    if (!W) { R.render(); return; }
    const city = W.pois.find(p => p.type === 'city') || { x: 360, z: 360 };
    const a = this.flyT * 0.045, rad = 175;
    cam.position.set(city.x + Math.cos(a) * rad, 78 + Math.sin(this.flyT * 0.2) * 6, city.z + Math.sin(a) * rad);
    cam.lookAt(city.x, 6, city.z);
    if (cam.fov !== 60) { cam.fov = 60; cam.updateProjectionMatrix(); }
    R.frame(dt, cam.position, { x: city.x, z: city.z });
    R.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try { window.app = new App(); }
  catch (e) {
    console.error(e);
    document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:99;background:#0d120f;color:#fff;font:16px Segoe UI;padding:20px;text-align:center">Could not start the game: ${esc(e.message)}<br>Make sure WebGL is enabled and you opened it through the game server (npm start).</div>`);
  }
});
