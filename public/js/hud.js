// DOM HUD: vitals, weapon slots with per-gun SVG icons, heals, ammo, kill feed, minimap, big map, prompts.
import { SIZE, WEAPONS, RARITY, AMMO, AMMO_KEYS, MEDS, MED_KEYS, ZONE, riverX, terrainH, MAT } from '/shared/sim.js';

/* ---------- icons (side silhouettes, viewBox 0 0 120 40) ---------- */
const GUN_SVG = {
  smg: '<rect x="30" y="11" width="52" height="11" rx="2"/><rect x="82" y="13.5" width="18" height="4.5" rx="1"/><rect x="98" y="12.5" width="4.5" height="6.5" rx="1"/><polygon points="52,22 60,22 58,38 50,38"/><polygon points="35,22 43,22 40,33 32,33"/><rect x="12" y="13" width="18" height="3.2"/><rect x="10" y="13" width="3.5" height="12" rx="1"/><polygon points="12,22 30,19 30,22.5 12,25.5"/><rect x="60" y="8" width="10" height="3" rx="1"/>',
  shotgun: '<polygon points="3,19 30,14.5 36,14.5 36,24 30,24 7,31 3,29"/><rect x="36" y="13" width="22" height="10" rx="1.5"/><rect x="58" y="13.5" width="58" height="4.2" rx="1"/><rect x="58" y="18.6" width="44" height="3.2" rx="1"/><rect x="66" y="16.6" width="20" height="7.5" rx="2.5"/><polygon points="40,23 47,23 45,30 38,30"/><rect x="112" y="12.5" width="3" height="2"/>',
  rifle: '<polygon points="4,14 24,14 27,16 27,25 24,27 8,28 4,26"/><rect x="27" y="12" width="44" height="10" rx="1.5"/><rect x="71" y="13" width="26" height="8" rx="1.5"/><rect x="97" y="15.2" width="15" height="3.4" rx="1"/><rect x="110" y="14" width="5" height="5.8" rx="1"/><polygon points="51,22 59,22 63,36 55,38"/><polygon points="34,22 41,22 38,33 31,33"/><rect x="34" y="8.5" width="30" height="3.2" rx="1"/><rect x="92" y="8" width="3" height="5"/>',
  sniper: '<polygon points="2,17 22,17 30,21 30,27 24,28 8,30 2,28"/><rect x="30" y="15" width="34" height="7.5" rx="1.5"/><rect x="64" y="16.2" width="48" height="3.2" rx="1"/><rect x="110" y="14.6" width="8" height="6.4" rx="1"/><rect x="38" y="5.5" width="26" height="5.5" rx="2.5"/><rect x="35" y="4.5" width="5" height="7.5" rx="1.5"/><rect x="62" y="4" width="6" height="8.5" rx="1.5"/><rect x="45" y="11" width="2.5" height="4"/><rect x="55" y="11" width="2.5" height="4"/><rect x="46" y="22.5" width="7" height="7" rx="1"/><polygon points="32,22 38,22 36,31 30,31"/><polygon points="80,19 82.5,19 76.5,35 74,35"/><polygon points="80,19 82.5,19 88.5,35 86,35"/>',
  fists: '<rect x="46" y="9" width="30" height="21" rx="7"/><rect x="40" y="16" width="12" height="11" rx="4"/><rect x="52" y="9" width="2" height="12" fill-opacity=".35" fill="#000"/><rect x="60" y="9" width="2" height="12" fill-opacity=".35" fill="#000"/><rect x="68" y="9" width="2" height="12" fill-opacity=".35" fill="#000"/>',
  zone: '<circle cx="60" cy="20" r="12" fill="none" stroke="currentColor" stroke-width="4"/><circle cx="60" cy="20" r="4"/>',
  left: '<rect x="44" y="14" width="32" height="12" rx="6"/>',
};
export function gunIcon(k, color = '#fff') { return `<svg viewBox="0 0 120 40" style="color:${color}"><g fill="currentColor">${GUN_SVG[k] || GUN_SVG.fists}</g></svg>`; }
const MED_SVG = {
  bandage: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="10" rx="3" fill="#f1ebe0"/><rect x="10" y="7" width="4" height="10" fill="#e58f8f"/></svg>',
  medkit: '<svg viewBox="0 0 24 24"><rect x="9" y="3.5" width="6" height="3" rx="1" fill="#9a9a9a"/><rect x="3" y="6" width="18" height="14" rx="3" fill="#ececec"/><rect x="10.5" y="8.5" width="3" height="9" fill="#e53935"/><rect x="7.5" y="11.5" width="9" height="3" fill="#e53935"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><rect x="9.5" y="3" width="5" height="6" rx="1" fill="#bfe6ff"/><rect x="9" y="2" width="6" height="2.2" fill="#8a5a33"/><circle cx="12" cy="14.5" r="7" fill="#49b4ff"/><circle cx="9.5" cy="12.5" r="2" fill="#bfe6ff" opacity=".7"/></svg>',
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const fmt = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

export class HUD {
  constructor() {
    this.root = $('hud');
    this.el = {};
    for (const id of ['zonePhase', 'zoneTime', 'zoneBar', 'aliveN', 'killN', 'feed', 'banner', 'bigBanner', 'numbers', 'dmgDirs', 'crosshair', 'hitmarker', 'progress', 'progLabel', 'hiddenTag', 'hint', 'prompt', 'pickups', 'planeHint', 'planeMain', 'planeSub', 'slots', 'shBar', 'shTxt', 'hpWrap', 'hpBar', 'hpTxt', 'meds', 'locName', 'minimap', 'specBar', 'bigmap', 'bigmapC', 'scope', 'vignette', 'flash', 'fps', 'mapWrap', 'vitals', 'counters', 'zoneBox']) this.el[id] = $(id);
    this.el.zoneBarI = this.el.zoneBar.querySelector('i');
    this.el.progC = this.el.progress.querySelector('circle');
    this.ch = { t: this.el.crosshair.querySelector('.t'), b: this.el.crosshair.querySelector('.b'), l: this.el.crosshair.querySelector('.l'), r: this.el.crosshair.querySelector('.r') };
    this.mm = this.el.minimap.getContext('2d');
    this.bm = this.el.bigmapC.getContext('2d');
    this.nums = []; this.bars = new Map(); this.dirs = [];
    this.cache = {};
    this.bannerT = 0; this.bigT = 0; this.hitT = 0; this.flashT = 0;
    // weapon slots
    this.el.slots.innerHTML = [0, 1, 2].map(i => `<div class="slot" id="slot${i}"><span class="k">${i + 1}</span><span class="ic"></span><span class="nm"></span><span class="am"></span><i class="rb"></i></div>`).join('');
    this.slotEls = [0, 1, 2].map(i => { const s = $('slot' + i); return { s, ic: s.querySelector('.ic'), nm: s.querySelector('.nm'), am: s.querySelector('.am'), rb: s.querySelector('.rb') }; });
    const keys = { bandage: '4', medkit: '5', shield: '6' };
    this.el.meds.innerHTML = MED_KEYS.map(k => `<div class="med" id="med-${k}"><kbd>${keys[k]}</kbd>${MED_SVG[k]}<span>${MEDS[k].name}</span><span class="c" id="medc-${k}">0</span></div>`).join('')
      + `<div class="ammoRow">${AMMO_KEYS.map(k => `<div><i style="background:${AMMO[k].color}"></i><span id="am-${k}">0</span></div>`).join('')}</div>`;
  }
  show(on) { this.root.classList.toggle('hidden', !on); }
  set(id, key, fn) { if (this.cache[id] === key) return; this.cache[id] = key; fn(); }
  vitals(hp, sh) {
    this.set('vit', hp + '|' + sh, () => {
      this.el.hpBar.style.width = Math.max(0, Math.min(100, hp)) + '%'; this.el.hpTxt.textContent = Math.ceil(hp);
      this.el.shBar.style.width = Math.max(0, Math.min(100, sh)) + '%'; this.el.shTxt.textContent = sh > 0 ? Math.ceil(sh) : '';
      this.el.hpWrap.classList.toggle('low', hp <= 30);
    });
  }
  slots(sl, cur, am) {
    const key = JSON.stringify(sl) + cur + am.join(',');
    this.set('slots', key, () => {
      sl.forEach((w, i) => {
        const E = this.slotEls[i];
        E.s.classList.toggle('on', i === cur);
        if (!w) { E.ic.innerHTML = i === cur ? gunIcon('fists', '#8b968e') : ''; E.nm.textContent = i === cur ? 'Fists' : ''; E.nm.style.color = '#9fb0a2'; E.am.innerHTML = ''; E.rb.style.background = 'transparent'; return; }
        const [k, r, mag] = w, W = WEAPONS[k], col = RARITY[r].color, res = am[AMMO_KEYS.indexOf(W.ammo)];
        E.ic.innerHTML = gunIcon(k, col);
        E.nm.textContent = W.name; E.nm.style.color = col;
        E.am.className = 'am' + (mag === 0 ? ' empty' : '');
        E.am.innerHTML = `${mag}<small> / ${res}</small>`;
        E.rb.style.background = col;
      });
    });
  }
  meds(md, am) {
    this.set('meds', md.join(',') + '|' + am.join(','), () => {
      MED_KEYS.forEach((k, i) => { $('medc-' + k).textContent = md[i]; $('med-' + k).classList.toggle('none', !md[i]); });
      AMMO_KEYS.forEach((k, i) => { $('am-' + k).textContent = am[i]; });
    });
  }
  zone(z, phaseMax) {
    const [, , , , , , st, tl, ph] = z;
    const txt = st === 2 ? 'Final circle' : st === 0 ? `Circle closes in ${fmt(tl)}` : `Circle closing · ${fmt(tl)}`;
    const P = ZONE[Math.min(ph, ZONE.length - 1)], tot = st === 0 ? P.wait : P.shrink;
    this.set('zone', txt + st, () => {
      this.el.zoneTime.textContent = txt;
      this.el.zoneTime.classList.toggle('closing', st === 1);
      this.el.zonePhase.textContent = st === 2 ? `Phase ${phaseMax} / ${phaseMax}` : `Phase ${ph + 1} / ${phaseMax}`;
    });
    this.el.zoneBarI.style.width = (st === 2 ? 100 : Math.max(0, Math.min(100, (1 - tl / tot) * 100))) + '%';
  }
  counters(alive, kills) { this.set('cnt', alive + '|' + kills, () => { this.el.aliveN.textContent = alive; this.el.killN.textContent = kills; }); }
  feed(killer, victim, w, head, me) {
    const d = document.createElement('div');
    d.className = 'fe' + (me ? ' me' : '');
    if (w === 'zone') d.innerHTML = `<span>${esc(victim)}</span>${gunIcon('zone', '#c792ea')}<span style="color:#c792ea">lost to the circle</span>`;
    else if (w === 'left') d.innerHTML = `<span>${esc(victim)}</span><span style="color:#9fb0a2">left the match</span>`;
    else d.innerHTML = `<span>${esc(killer || '?')}</span>${gunIcon(w === 'fists' ? 'fists' : w, head ? '#ffd34d' : '#e8ece6')}${head ? '<span class="hs">◎</span>' : ''}<span>${esc(victim)}</span>`;
    this.el.feed.appendChild(d);
    while (this.el.feed.children.length > 6) this.el.feed.firstChild.remove();
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 450); }, 6500);
  }
  banner(text, color = '#fff', dur = 2.5) { this.el.banner.textContent = text; this.el.banner.style.color = color; this.el.banner.style.opacity = '1'; this.bannerT = dur; }
  bigBanner(text, dur = 2.5) { this.el.bigBanner.textContent = text; this.el.bigBanner.style.opacity = '1'; this.bigT = dur; }
  hitmarker(head, kill) { const h = this.el.hitmarker; h.className = kill ? 'kill' : head ? 'head' : ''; h.style.opacity = '1'; this.hitT = 0.14 + (kill ? 0.15 : 0); }
  hurtFlash() { this.el.flash.style.opacity = '1'; this.flashT = 0.12; }
  damageDir(angle) {
    const d = document.createElement('div'); d.className = 'dd'; d.style.transform = `rotate(${angle}rad)`;
    this.el.dmgDirs.appendChild(d); this.dirs.push({ d, t: 1.0 });
  }
  number(pos, text, cls) { this.nums.push({ pos: [pos[0] + (Math.random() - 0.5) * 0.4, pos[1], pos[2] + (Math.random() - 0.5) * 0.4], text, cls, t: 0.9, el: null }); }
  pickup(text) {
    const d = document.createElement('div'); d.className = 'pk'; d.textContent = text;
    this.el.pickups.appendChild(d);
    while (this.el.pickups.children.length > 4) this.el.pickups.firstChild.remove();
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 500); }, 2200);
  }
  prompt(html) { this.set('prompt', html || '', () => { this.el.prompt.classList.toggle('hidden', !html); if (html) this.el.prompt.innerHTML = html; }); }
  hint(text) { this.set('hint', text || '', () => { this.el.hint.textContent = text || ''; }); }
  progress(frac, label) {
    const on = frac !== null && frac !== undefined;
    this.el.progress.classList.toggle('hidden', !on);
    this.set('progL', on ? label : '', () => { this.el.progLabel.textContent = on ? label : ''; });
    if (on) this.el.progC.style.strokeDashoffset = String(163.4 * (1 - Math.max(0, Math.min(1, frac))));
  }
  crosshair(gap, visible) {
    this.el.crosshair.style.display = visible ? '' : 'none';
    if (!visible) return;
    const g = Math.round(Math.max(3, Math.min(70, gap)));
    if (this.cache.gap === g) return;
    this.cache.gap = g;
    this.ch.t.style.top = (-g - 9) + 'px'; this.ch.b.style.top = g + 'px'; this.ch.l.style.left = (-g - 9) + 'px'; this.ch.r.style.left = g + 'px';
  }
  scope(on) { this.set('scope', on, () => this.el.scope.classList.toggle('hidden', !on)); }
  hidden(on) { this.set('hid', on, () => this.el.hiddenTag.classList.toggle('hidden', !on)); }
  vignette(kind, a) {
    const bg = kind === 'zone' ? 'radial-gradient(ellipse at center, rgba(120,40,200,0) 35%, rgba(120,40,200,.55))' : 'radial-gradient(ellipse at center, rgba(200,0,0,0) 45%, rgba(200,0,0,.45))';
    this.set('vig', kind, () => { this.el.vignette.style.background = bg; });
    this.el.vignette.style.opacity = String(a);
  }
  planeHint(main, sub) {
    this.el.planeHint.classList.toggle('hidden', !main);
    if (main) { this.set('pm', main, () => { this.el.planeMain.textContent = main; }); this.set('ps', sub, () => { this.el.planeSub.textContent = sub || ''; }); }
  }
  spec(html) { this.el.specBar.classList.toggle('hidden', !html); if (html) this.set('spec', html, () => { this.el.specBar.innerHTML = html; }); }
  location(name) { this.set('loc', name || '', () => { this.el.locName.textContent = name || ''; }); }
  playing(on) { for (const id of ['vitals', 'slots', 'meds']) this.el[id].style.visibility = on ? '' : 'hidden'; }
  fps(text) { this.set('fps', text, () => { this.el.fps.textContent = text; }); }
  // per-frame: animate transient elements; project(pos) → [sx, sy, visible]
  tick(dt, project, bars) {
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.el.banner.style.opacity = '0'; }
    if (this.bigT > 0) { this.bigT -= dt; if (this.bigT <= 0) this.el.bigBanner.style.opacity = '0'; }
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.el.hitmarker.style.opacity = '0'; }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.el.flash.style.opacity = '0'; }
    for (let i = this.dirs.length - 1; i >= 0; i--) { const D = this.dirs[i]; D.t -= dt; D.d.style.opacity = String(Math.max(0, D.t)); if (D.t <= 0) { D.d.remove(); this.dirs.splice(i, 1); } }
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const N = this.nums[i];
      N.t -= dt; N.pos[1] += dt * 0.9;
      if (!N.el) { N.el = document.createElement('div'); N.el.className = 'dn ' + (N.cls || ''); N.el.textContent = N.text; this.el.numbers.appendChild(N.el); }
      const p = project(N.pos);
      if (N.t <= 0) { N.el.remove(); this.nums.splice(i, 1); continue; }
      N.el.style.display = p[2] ? '' : 'none';
      N.el.style.left = p[0] + 'px'; N.el.style.top = p[1] + 'px'; N.el.style.opacity = String(Math.min(1, N.t * 2.5));
    }
    // enemy health bars
    const seen = new Set();
    for (const b of bars) {
      seen.add(b.id);
      let E = this.bars.get(b.id);
      if (!E) { E = document.createElement('div'); E.className = 'hb'; E.innerHTML = '<div class="n"></div><i><b style="background:#4fb7ff"></b></i><i><b style="background:#7ee07e"></b></i>'; this.el.numbers.appendChild(E); this.bars.set(b.id, E); E._n = E.querySelector('.n'); const bb = E.querySelectorAll('b'); E._s = bb[0]; E._h = bb[1]; }
      const p = project(b.pos);
      E.style.display = p[2] ? '' : 'none';
      E.style.left = p[0] + 'px'; E.style.top = p[1] + 'px';
      E._n.textContent = b.name; E._s.style.width = b.sh + '%'; E._h.style.width = b.hp + '%';
      E._s.parentNode.style.display = b.sh > 0 ? '' : 'none';
    }
    for (const [id, E] of this.bars) if (!seen.has(id)) { E.remove(); this.bars.delete(id); }
  }
  clearTransient() {
    for (const N of this.nums) if (N.el) N.el.remove();
    this.nums = [];
    for (const E of this.bars.values()) E.remove();
    this.bars.clear();
    for (const D of this.dirs) D.d.remove();
    this.dirs = [];
    this.el.feed.innerHTML = ''; this.el.pickups.innerHTML = '';
    this.el.banner.style.opacity = '0'; this.el.bigBanner.style.opacity = '0';
    this.cache = {};
  }

  /* ---------- maps ---------- */
  buildMap(W) {
    const c = document.createElement('canvas'); c.width = c.height = SIZE;
    const g = c.getContext('2d');
    g.fillStyle = '#1d5f80'; g.fillRect(0, 0, SIZE, SIZE);
    g.fillStyle = '#d8c690'; g.fillRect(0, 0, SIZE, SIZE);
    g.fillStyle = '#5b9140'; g.fillRect(12, 12, SIZE - 24, SIZE - 24);
    g.fillStyle = 'rgba(0,0,0,0.05)';
    for (let i = 0; i < 400; i++) { g.beginPath(); g.arc(Math.random() * SIZE, Math.random() * SIZE, 4 + Math.random() * 14, 0, 7); g.fill(); }
    if (W.hgt) { // hillshade (light from the north-west) so high ground reads on the map
      const HS = SIZE / 2, hc = document.createElement('canvas'); hc.width = hc.height = HS;
      const hg = hc.getContext('2d'), im = hg.createImageData(HS, HS), d = im.data;
      for (let j = 0; j < HS; j++) for (let i = 0; i < HS; i++) {
        const x = i * 2 + 1, z = j * 2 + 1, h = terrainH(W, x, z);
        if (h < 0.05) continue;
        const lit = terrainH(W, x + 2, z + 2) - terrainH(W, x - 2, z - 2), k = (j * HS + i) * 4, a = Math.min(0.6, Math.abs(lit) * 0.16) + Math.min(0.12, h * 0.012);
        if (lit >= 0) { d[k] = 250; d[k + 1] = 246; d[k + 2] = 190; } else { d[k] = 12; d[k + 1] = 34; d[k + 2] = 14; }
        d[k + 3] = Math.round(a * 255);
      }
      hg.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(hc, 0, 0, SIZE, SIZE);
    }
    g.fillStyle = '#2f80a8';
    for (let z = 0; z < SIZE; z += 1) { const x = riverX(W, z); g.fillRect(x - W.river.hw, z, W.river.hw * 2, 1.2); }
    g.fillStyle = '#c7a548'; for (const f of W.fields) g.fillRect(f.x0, f.z0, f.x1 - f.x0, f.z1 - f.z0);
    for (const b of W.boxes) if (b.m === MAT.PAVE && b.y1 < 0.1) { g.fillStyle = '#aaa59c'; g.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); }
    for (const b of W.boxes) if (b.m === MAT.CONCRETE && b.y1 < 0.1 && b.x1 - b.x0 > 40) { g.fillStyle = '#9b978f'; g.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); }
    for (const b of W.boxes) if (b.m === MAT.GRASS && b.y1 < 0.1) { g.fillStyle = '#6aa04a'; g.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); }
    g.fillStyle = '#4c4f53'; for (const r of W.roads) g.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0);
    for (const b of W.boxes) if (b.y0 < 0 && b.y1 > 0.2 && b.y1 < 0.4) { g.fillStyle = '#8a6a45'; g.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); }
    g.fillStyle = 'rgba(30,60,26,0.85)'; for (const t of W.trees) { g.beginPath(); g.arc(t.x, t.z, Math.max(1.2, t.r * 0.8), 0, 7); g.fill(); }
    g.fillStyle = '#8d8c88'; for (const r of W.rocks) { g.beginPath(); g.arc(r.x, r.z, r.r, 0, 7); g.fill(); }
    for (const b of W.buildings) {
      g.fillStyle = b.type === 'barn' ? '#8c3b2e' : b.type === 'warehouse' ? '#6f747a' : b.type === 'tower' ? '#5d6670' : '#7a6a5e';
      g.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1; g.strokeRect(b.x0 + 0.5, b.z0 + 0.5, b.x1 - b.x0 - 1, b.z1 - b.z0 - 1);
    }
    for (const b of W.boxes) if (b.m === MAT.METAL && b.y0 < 0.1 && b.y1 > 2 && b.y1 < 2.7) { g.fillStyle = '#b55c3a'; g.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); }
    this.mapImg = c; this.W = W;
  }
  drawMap(g, size, view, info) {
    // view: {cx, cz, half} in world meters
    const { cx, cz, half } = view, k = size / (half * 2);
    const X = x => (x - (cx - half)) * k, Z = z => (z - (cz - half)) * k;
    g.save();
    g.fillStyle = '#1d5f80'; g.fillRect(0, 0, size, size);
    if (this.mapImg) g.drawImage(this.mapImg, X(0), Z(0), SIZE * k, SIZE * k);
    const z = info.zone;
    if (z) {
      g.beginPath(); g.rect(0, 0, size, size); g.arc(X(z[0]), Z(z[1]), Math.max(0.5, z[2] * k), 0, Math.PI * 2, true);
      g.fillStyle = 'rgba(120,40,200,0.38)'; g.fill('evenodd');
      g.strokeStyle = '#d6a6ff'; g.lineWidth = 2; g.beginPath(); g.arc(X(z[0]), Z(z[1]), Math.max(0.5, z[2] * k), 0, Math.PI * 2); g.stroke();
      if (z[6] !== 2) { g.strokeStyle = '#ffffff'; g.setLineDash([6, 5]); g.lineWidth = 1.5; g.beginPath(); g.arc(X(z[3]), Z(z[4]), z[5] * k, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
    }
    if (info.plane) {
      const p = info.plane, L = 2000;
      g.strokeStyle = 'rgba(255,255,255,0.65)'; g.setLineDash([8, 6]); g.lineWidth = 2;
      g.beginPath(); g.moveTo(X(p[0] - p[2] * L), Z(p[1] - p[3] * L)); g.lineTo(X(p[0] + p[2] * L), Z(p[1] + p[3] * L)); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#ffc94a'; g.beginPath(); g.arc(X(p[0]), Z(p[1]), 5, 0, 7); g.fill();
    }
    for (const d of info.drops || []) { g.fillStyle = '#7fd3ff'; g.strokeStyle = '#06324a'; g.lineWidth = 2; g.beginPath(); g.arc(X(d[0]), Z(d[1]), 5, 0, 7); g.fill(); g.stroke(); }
    if (info.big && this.W) {
      g.font = '800 15px Segoe UI, sans-serif'; g.textAlign = 'center';
      for (const p of this.W.pois) { g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.65)'; g.strokeText(p.name.toUpperCase(), X(p.x), Z(p.z)); g.fillStyle = '#fff'; g.fillText(p.name.toUpperCase(), X(p.x), Z(p.z)); }
    }
    if (info.me) {
      const m = info.me;
      g.translate(X(m.x), Z(m.z)); g.rotate(Math.atan2(-Math.cos(m.yaw), -Math.sin(m.yaw)));
      g.fillStyle = m.dead ? '#ffffff' : '#ffd34d'; g.strokeStyle = '#000'; g.lineWidth = 2;
      const s = info.big ? 1.6 : 1.3;
      g.beginPath(); g.moveTo(9 * s, 0); g.lineTo(-6 * s, -6 * s); g.lineTo(-3 * s, 0); g.lineTo(-6 * s, 6 * s); g.closePath(); g.fill(); g.stroke();
    }
    g.restore();
  }
  minimap(info) { this.drawMap(this.mm, 380, { cx: info.me ? info.me.x : SIZE / 2, cz: info.me ? info.me.z : SIZE / 2, half: 115 }, info); }
  bigmap(on, info) {
    this.el.bigmap.classList.toggle('hidden', !on);
    if (on) this.drawMap(this.bm, 1000, { cx: SIZE / 2, cz: SIZE / 2, half: SIZE / 2 + 20 }, Object.assign({ big: true }, info));
  }
}
