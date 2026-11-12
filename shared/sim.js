// =====================================================================
// LAST CIRCLE — shared simulation
// Runs on the Node server (authoritative multiplayer) and in the browser
// (solo matches vs bots + client-side movement prediction).
//
// World generation MUST stay deterministic across JS engines: it only uses
// the integer RNG below plus + - * / and Math.sqrt/floor/ceil/min/max/abs.
// =====================================================================

export const SIZE = 720, TICK = 30, DT = 1 / TICK, CELL = 8, GN = SIZE / CELL;
export const HC = 4, HN = SIZE / HC; // terrain heightfield: 4 m cells
export const NRES = 0.5, NN = SIZE / NRES, HIST = 40;
export const PLAYER_R = 0.4, PLAYER_H = 1.8, CROUCH_H = 1.2, EYE = 1.6, CROUCH_EYE = 1.05, STEP = 0.42;
export const GRAVITY = 22, JUMP_V = 7.4;
export const WALK = 5.0, SPRINT = 7.4, CROUCH_SPD = 2.4, ADS_SPD = 2.9, HEAL_SPD = 2.4, SWIM_MUL = 0.62;
export const PLANE_ALT = 165, PLANE_SPEED = 55;
export const SKY_FALL = 34, SKY_H = 24, GLIDE_FALL = 6.5, GLIDE_H = 17, GLIDE_ALT = 55;
export const FH = 3.2, MAX_HP = 100, MAX_SH = 100;

export const WKEYS = ['smg', 'shotgun', 'rifle', 'sniper'];
export const WEAPONS = {
  smg:     { name: 'SMG',           dmg: 14,  pellets: 1, rate: 11,   spread: 0.05,  ads: 0.032, range: 110, fall: [20, 75, 0.55],  mag: 30, reload: 1.8, ammo: 'light',  hs: 1.5, recoil: 0.010 },
  shotgun: { name: 'Shotgun',       dmg: 12,  pellets: 9, rate: 1.05, spread: 0.10,  ads: 0.08,  range: 55,  fall: [7, 32, 0.3],    mag: 5,  reload: 2.6, ammo: 'shells', hs: 1.6, recoil: 0.06 },
  rifle:   { name: 'Assault Rifle', dmg: 21,  pellets: 1, rate: 6.5,  spread: 0.035, ads: 0.009, range: 260, fall: [70, 210, 0.7],  mag: 30, reload: 2.2, ammo: 'medium', hs: 1.8, recoil: 0.016 },
  sniper:  { name: 'Sniper Rifle',  dmg: 100, pellets: 1, rate: 0.75, spread: 0.08,  ads: 0,     range: 750, fall: null,            mag: 5,  reload: 3.0, ammo: 'heavy',  hs: 2.2, recoil: 0.07 },
};
export const WSCORE = { smg: 2.2, shotgun: 2.3, rifle: 3, sniper: 2.6 };
export const RARITY = [
  { name: 'Common', color: '#c3cad1', mul: 1.0 },
  { name: 'Uncommon', color: '#5fd068', mul: 1.06 },
  { name: 'Rare', color: '#4aa3ff', mul: 1.12 },
  { name: 'Epic', color: '#c07bff', mul: 1.2 },
  { name: 'Legendary', color: '#ffb52e', mul: 1.28 },
];
export const AMMO_KEYS = ['light', 'shells', 'medium', 'heavy'];
export const AMMO = {
  light:  { name: 'Light',  color: '#f2d45c', max: 240, drop: 45 },
  shells: { name: 'Shells', color: '#ff7a5a', max: 40,  drop: 12 },
  medium: { name: 'Medium', color: '#7ee07e', max: 210, drop: 40 },
  heavy:  { name: 'Heavy',  color: '#59b6ff', max: 30,  drop: 8 },
};
export const MED_KEYS = ['bandage', 'medkit', 'shield'];
export const MEDS = {
  bandage: { name: 'Bandage', max: 15, time: 2.0 },
  medkit:  { name: 'Medkit', max: 3, time: 5.0 },
  shield:  { name: 'Shield Potion', max: 3, time: 3.0 },
};
export const ITEM_MED = { b: 'bandage', m: 'medkit', s: 'shield' };
export const MED_ITEM = { bandage: 'b', medkit: 'm', shield: 's' };
export const ZONE_R0 = 520;
export const ZONE = [
  { wait: 70, shrink: 45, r: 260, dps: 1 },
  { wait: 50, shrink: 35, r: 150, dps: 2 },
  { wait: 40, shrink: 30, r: 85,  dps: 4 },
  { wait: 30, shrink: 25, r: 45,  dps: 7 },
  { wait: 25, shrink: 20, r: 20,  dps: 10 },
  { wait: 20, shrink: 20, r: 6,   dps: 15 },
];
export const STATES = ['plane', 'sky', 'glide', 'ground', 'dead'];
export const MAT = { PLASTER: 0, BRICK: 1, CONCRETE: 2, WOOD: 3, ROOF: 4, METAL: 5, TRIM: 6, PAINT: 7, ASPHALT: 8, GRASS: 9, CROP: 10, PAVE: 11, DIRT: 12, LIGHT: 13 };

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export function angDiff(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
// yaw 0 looks toward -z (three.js convention); pitch > 0 looks up
export function dirFromYawPitch(yaw, pitch) { const c = Math.cos(pitch); return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]; }
const r2 = v => Math.round(v * 100) / 100;
const r3 = v => Math.round(v * 1000) / 1000;
const r4 = v => Math.round(v * 10000) / 10000;

export function makeRng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    f,
    range: (lo, hi) => lo + f() * (hi - lo),
    int: (lo, hi) => lo + Math.floor(f() * (hi - lo + 1)),
    pick: arr => arr[Math.floor(f() * arr.length)],
    chance: p => f() < p,
    shuffle(arr) { const b = arr.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); const t = b[i]; b[i] = b[j]; b[j] = t; } return b; },
  };
}

/* =====================================================================
   WORLD QUERIES (shared by physics, bullets, bots, client prediction)
   ===================================================================== */
export function riverX(W, z) {
  const r = W.river;
  let i = Math.floor((z - r.z0) / r.step);
  if (i < 0) i = 0; if (i > r.xs.length - 2) i = r.xs.length - 2;
  let t = (z - r.z0 - i * r.step) / r.step; if (t < 0) t = 0; if (t > 1) t = 1;
  return r.xs[i] + (r.xs[i + 1] - r.xs[i]) * t;
}
export function terrainH(W, x, z) {
  const r = W.river, d = Math.abs(x - riverX(W, z));
  if (d < r.hw) { const q = d / r.hw; return -r.depth * (1 - q * q); }
  const H = W.hgt;
  if (!H) return 0;
  const fx = x / HC, fz = z / HC, i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= HN || j >= HN) return 0;
  const u = fx - i, v = fz - j, k = j * (HN + 1) + i, a = H[k], b = H[k + 1], c = H[k + HN + 1];
  if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
  const e = H[k + HN + 2];
  return e + (c - e) * (1 - u) + (b - e) * (1 - v);
}
export function groundAt(W, x, z, maxY) {
  let g = terrainH(W, x, z);
  const rr = 0.28;
  const i0 = Math.max(0, Math.floor((x - rr) / CELL)), i1 = Math.min(GN - 1, Math.floor((x + rr) / CELL));
  const j0 = Math.max(0, Math.floor((z - rr) / CELL)), j1 = Math.min(GN - 1, Math.floor((z + rr) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const list = W.grid[j * GN + i];
    for (let n = 0; n < list.length; n++) {
      const o = list[n];
      if (o.y1 > maxY || o.y1 <= g) continue;
      if (o.cy) { const dx = x - o.x, dz = z - o.z, rq = o.r + 0.14; if (dx * dx + dz * dz <= rq * rq) g = o.y1; }
      else if (x + rr > o.x0 && x - rr < o.x1 && z + rr > o.z0 && z - rr < o.z1) g = o.y1;
    }
  }
  return g;
}
export function ceilingAt(W, x, z, minY) {
  let c = Infinity;
  const rr = 0.3;
  const i0 = Math.max(0, Math.floor((x - rr) / CELL)), i1 = Math.min(GN - 1, Math.floor((x + rr) / CELL));
  const j0 = Math.max(0, Math.floor((z - rr) / CELL)), j1 = Math.min(GN - 1, Math.floor((z + rr) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const list = W.grid[j * GN + i];
    for (let n = 0; n < list.length; n++) {
      const o = list[n];
      if (o.y0 < minY || o.y0 >= c) continue;
      if (o.cy) { const dx = x - o.x, dz = z - o.z, rq = o.r + rr; if (dx * dx + dz * dz < rq * rq) c = o.y0; }
      else if (x + rr > o.x0 && x - rr < o.x1 && z + rr > o.z0 && z - rr < o.z1) c = o.y0;
    }
  }
  return c;
}
export function collideXZ(W, f, h) {
  const r = PLAYER_R, feet = f.y + STEP, top = f.y + h;
  for (let it = 0; it < 2; it++) {
    const i0 = Math.max(0, Math.floor((f.x - r) / CELL)), i1 = Math.min(GN - 1, Math.floor((f.x + r) / CELL));
    const j0 = Math.max(0, Math.floor((f.z - r) / CELL)), j1 = Math.min(GN - 1, Math.floor((f.z + r) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const list = W.grid[j * GN + i];
      for (let n = 0; n < list.length; n++) {
        const o = list[n];
        if (o.y1 <= feet || o.y0 >= top) continue;
        if (o.cy) {
          const dx = f.x - o.x, dz = f.z - o.z, rr = r + o.r, d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          if (d2 < 1e-10) { f.x = o.x + rr; continue; }
          const d = Math.sqrt(d2); f.x = o.x + dx / d * rr; f.z = o.z + dz / d * rr;
        } else {
          if (f.x + r <= o.x0 || f.x - r >= o.x1 || f.z + r <= o.z0 || f.z - r >= o.z1) continue;
          const cx = f.x < o.x0 ? o.x0 : f.x > o.x1 ? o.x1 : f.x, cz = f.z < o.z0 ? o.z0 : f.z > o.z1 ? o.z1 : f.z;
          const dx = f.x - cx, dz = f.z - cz, d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-10) { const d = Math.sqrt(d2); f.x = cx + dx / d * r; f.z = cz + dz / d * r; }
          else {
            const l = f.x - o.x0, rt = o.x1 - f.x, t = f.z - o.z0, b = o.z1 - f.z, m = Math.min(l, rt, t, b);
            if (m === l) f.x = o.x0 - r; else if (m === rt) f.x = o.x1 + r; else if (m === t) f.z = o.z0 - r; else f.z = o.z1 + r;
          }
        }
      }
    }
  }
  if (f.x < 1) f.x = 1; if (f.x > SIZE - 1) f.x = SIZE - 1;
  if (f.z < 1) f.z = 1; if (f.z > SIZE - 1) f.z = SIZE - 1;
}

function rayBox(ox, oy, oz, dx, dy, dz, b, maxT) {
  let tmin = 0, tmax = maxT, axis = -1, sign = 0;
  if (Math.abs(dx) < 1e-9) { if (ox < b.x0 || ox > b.x1) return null; }
  else { const inv = 1 / dx; let t1 = (b.x0 - ox) * inv, t2 = (b.x1 - ox) * inv, s = -1; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; s = 1; } if (t1 > tmin) { tmin = t1; axis = 0; sign = s; } if (t2 < tmax) tmax = t2; if (tmin > tmax) return null; }
  if (Math.abs(dy) < 1e-9) { if (oy < b.y0 || oy > b.y1) return null; }
  else { const inv = 1 / dy; let t1 = (b.y0 - oy) * inv, t2 = (b.y1 - oy) * inv, s = -1; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; s = 1; } if (t1 > tmin) { tmin = t1; axis = 1; sign = s; } if (t2 < tmax) tmax = t2; if (tmin > tmax) return null; }
  if (Math.abs(dz) < 1e-9) { if (oz < b.z0 || oz > b.z1) return null; }
  else { const inv = 1 / dz; let t1 = (b.z0 - oz) * inv, t2 = (b.z1 - oz) * inv, s = -1; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; s = 1; } if (t1 > tmin) { tmin = t1; axis = 2; sign = s; } if (t2 < tmax) tmax = t2; if (tmin > tmax) return null; }
  if (axis < 0) return null; // ray starts inside the box
  return { t: tmin, nx: axis === 0 ? sign : 0, ny: axis === 1 ? sign : 0, nz: axis === 2 ? sign : 0 };
}
function rayCyl(ox, oy, oz, dx, dy, dz, c, maxT) {
  const qx = ox - c.x, qz = oz - c.z, a = dx * dx + dz * dz;
  let best = maxT, res = null;
  if (a > 1e-9) {
    const b = qx * dx + qz * dz, cc = qx * qx + qz * qz - c.r * c.r, disc = b * b - a * cc;
    if (disc >= 0 && cc > 0) {
      const t = (-b - Math.sqrt(disc)) / a;
      if (t >= 0 && t < best) { const y = oy + dy * t; if (y >= c.y0 && y <= c.y1) { best = t; const hx = qx + dx * t, hz = qz + dz * t; res = { t, nx: hx / c.r, ny: 0, nz: hz / c.r }; } }
    }
  }
  if (dy < -1e-9 && oy > c.y1) {
    const t = (c.y1 - oy) / dy;
    if (t >= 0 && t < best) { const hx = qx + dx * t, hz = qz + dz * t; if (hx * hx + hz * hz <= c.r * c.r) res = { t, nx: 0, ny: 1, nz: 0 }; }
  }
  return res;
}
// Ray vs static world (boxes, cylinders, ground/riverbed). d must be normalized.
export function raycast(W, ox, oy, oz, dx, dy, dz, maxT) {
  let best = maxT, hit = false, nx = 0, ny = 1, nz = 0;
  if (W.hgt && W.hmax > 0.05) {
    // march only the part of the ray that is below the highest hill
    const top = W.hmax + 0.05;
    let t0 = 0, t1 = best;
    if (oy > top) { if (dy < -1e-6) t0 = (oy - top) / -dy; else t1 = -1; }
    else if (dy > 1e-6) t1 = Math.min(t1, (top - oy) / dy);
    if (t1 >= t0) {
      let tp = t0, hp = oy + dy * tp - terrainH(W, ox + dx * tp, oz + dz * tp);
      while (tp < t1) {
        const tt = Math.min(tp + 1, t1), hh = oy + dy * tt - terrainH(W, ox + dx * tt, oz + dz * tt);
        if (hh <= 0 && hp > 0) {
          let a = tp, b = tt;
          for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (oy + dy * m - terrainH(W, ox + dx * m, oz + dz * m) > 0) a = m; else b = m; }
          best = b; hit = true;
          const px = ox + dx * b, pz = oz + dz * b;
          const gx = terrainH(W, px + 0.5, pz) - terrainH(W, px - 0.5, pz), gz = terrainH(W, px, pz + 0.5) - terrainH(W, px, pz - 0.5), l = Math.hypot(gx, 1, gz);
          nx = -gx / l; ny = 1 / l; nz = -gz / l;
          break;
        }
        tp = tt; hp = hh;
      }
    }
  } else if (dy < -1e-6) {
    let t = -oy / dy;
    if (t >= 0 && t < best) {
      const th = terrainH(W, ox + dx * t, oz + dz * t);
      if (th < -0.01) t = (th - oy) / dy;
      if (t >= 0 && t < best) { best = t; hit = true; }
    }
  }
  if (!W.stamp || W.stampId > 4000000000) { W.stamp = new Uint32Array(W.colliders.length + 1); W.stampId = 0; }
  const stamp = ++W.stampId, st = W.stamp;
  let cx = Math.floor(ox / CELL), cz = Math.floor(oz / CELL);
  const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
  const adx = Math.abs(dx), adz = Math.abs(dz);
  const tdx = adx > 1e-9 ? CELL / adx : Infinity, tdz = adz > 1e-9 ? CELL / adz : Infinity;
  let tmx = adx > 1e-9 ? (dx > 0 ? (cx + 1) * CELL - ox : ox - cx * CELL) / adx : Infinity;
  let tmz = adz > 1e-9 ? (dz > 0 ? (cz + 1) * CELL - oz : oz - cz * CELL) / adz : Infinity;
  for (let guard = 0; guard < 600; guard++) {
    if (cx >= 0 && cz >= 0 && cx < GN && cz < GN) {
      const list = W.grid[cz * GN + cx];
      for (let n = 0; n < list.length; n++) {
        const o = list[n];
        if (st[o.i] === stamp) continue;
        st[o.i] = stamp;
        const r = o.cy ? rayCyl(ox, oy, oz, dx, dy, dz, o, best) : rayBox(ox, oy, oz, dx, dy, dz, o, best);
        if (r && r.t < best) { best = r.t; hit = true; nx = r.nx; ny = r.ny; nz = r.nz; }
      }
    }
    if (Math.min(tmx, tmz) > best) break;
    if (tmx < tmz) { cx += sx; tmx += tdx; } else { cz += sz; tmz += tdz; }
    if ((cx < 0 && sx < 0) || (cx >= GN && sx > 0) || (cz < 0 && sz < 0) || (cz >= GN && sz > 0)) break;
  }
  return hit ? { t: best, nx, ny, nz } : null;
}
// Ray vs a fighter's hitboxes (head sphere + body cylinder)
export function rayFighter(ox, oy, oz, dx, dy, dz, px, py, pz, crouch) {
  let best = Infinity, head = false;
  const hy = py + (crouch ? 1.05 : 1.58), hr = 0.24;
  { const qx = ox - px, qy = oy - hy, qz = oz - pz, b = qx * dx + qy * dy + qz * dz, c = qx * qx + qy * qy + qz * qz - hr * hr, disc = b * b - c;
    if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t >= 0) { best = t; head = true; } } }
  const r = 0.38, y0 = py, y1 = py + (crouch ? 0.85 : 1.38), a = dx * dx + dz * dz;
  if (a > 1e-9) {
    const qx = ox - px, qz = oz - pz, b = qx * dx + qz * dz, c = qx * qx + qz * qz - r * r, disc = b * b - a * c;
    if (disc >= 0) { const t = (-b - Math.sqrt(disc)) / a; if (t >= 0 && t < best) { const y = oy + dy * t; if (y >= y0 && y <= y1) { best = t; head = false; } } }
  }
  if (dy < -1e-6 && oy > y1) {
    const t = (y1 - oy) / dy;
    if (t >= 0 && t < best) { const x = ox + dx * t - px, z = oz + dz * t - pz; if (x * x + z * z <= r * r) { best = t; head = false; } }
  }
  return best < Infinity ? { t: best, head } : null;
}
export function pointBlocked(W, x, y, z) {
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
  if (i < 0 || j < 0 || i >= GN || j >= GN) return true;
  for (const o of W.grid[j * GN + i]) {
    if (y < o.y0 || y > o.y1) continue;
    if (o.cy) { const dx = x - o.x, dz = z - o.z; if (dx * dx + dz * dz < o.r * o.r) return true; }
    else if (x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1) return true;
  }
  return false;
}
export function inCover(W, x, z) {
  for (const b of W.bushes) { const dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz < b.r * b.r * 0.75) return true; }
  for (const f of W.fields) if (x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1) return true;
  return false;
}
// open sky above and walkable ground (used for landing spots and supply drops)
export function outdoorFree(W, x, z) {
  if (x < 30 || z < 30 || x > SIZE - 30 || z > SIZE - 30) return false;
  if (Math.abs(x - riverX(W, z)) < W.river.hw + 2) return false;
  for (const b of W.buildings) if (x > b.x0 - 1.5 && x < b.x1 + 1.5 && z > b.z0 - 1.5 && z < b.z1 + 1.5) return false;
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
  for (const o of W.grid[j * GN + i]) {
    if (o.cy) { const dx = x - o.x, dz = z - o.z, rq = o.r + 1; if (dx * dx + dz * dz < rq * rq) return false; }
    else if (x > o.x0 - 1 && x < o.x1 + 1 && z > o.z0 - 1 && z < o.z1 + 1 && o.y1 > 0.5) return false;
  }
  if (W.nav) { const c = navCell(x, z); if (c < 0 || W.nav[c] !== 0) return false; }
  return true;
}

/* =====================================================================
   MOVEMENT (shared: server authority + client prediction)
   inp: { mx, mz (world-space move, |m|<=1), yaw, pitch, b (bits) }
   bits: 1 fire, 2 aim, 4 sprint, 8 crouch, 16 jump
   ===================================================================== */
export function moveFighter(W, f, inp, dt) {
  f.yaw = +inp.yaw || 0;
  f.pitch = clamp(+inp.pitch || 0, -1.45, 1.45);
  if (f.state === 'plane' || f.state === 'dead') return;
  let mx = +inp.mx || 0, mz = +inp.mz || 0;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const b = inp.b | 0;
  if (f.state === 'sky' || f.state === 'glide') {
    f.crouch = false; f.sprint = false; f.ads = false;
    const sky = f.state === 'sky';
    const hs = sky ? SKY_H : GLIDE_H, k = Math.min(1, dt * (sky ? 2.5 : 1.8));
    f.vx += (mx * hs - f.vx) * k; f.vz += (mz * hs - f.vz) * k;
    f.vy = sky ? -SKY_FALL : -GLIDE_FALL;
    const steps = Math.max(1, Math.ceil(Math.hypot(f.vx, f.vz) * dt / 0.3));
    for (let s = 0; s < steps; s++) { f.x += f.vx * dt / steps; f.z += f.vz * dt / steps; collideXZ(W, f, PLAYER_H); }
    const g = groundAt(W, f.x, f.z, f.y + STEP);
    if (sky && (f.y - g < GLIDE_ALT || (b & 16 && f.y - g < 150))) f.state = 'glide';
    f.y += f.vy * dt;
    if (f.y <= g) { f.y = g; f.vy = 0; f.onGround = true; f.state = 'ground'; f.vx *= 0.4; f.vz *= 0.4; }
    else f.onGround = false;
    return;
  }
  const fire = b & 1, wantAds = !!(b & 2), wantSprint = !!(b & 4), wantCrouch = !!(b & 8), jump = !!(b & 16);
  if (wantCrouch) f.crouch = true;
  else if (f.crouch && ceilingAt(W, f.x, f.z, f.y + 0.2) >= f.y + PLAYER_H + 0.02) f.crouch = false;
  const moving = ml > 0.1;
  f.ads = wantAds;
  f.sprint = wantSprint && moving && !fire && !wantAds && !f.healing && !f.crouch;
  let spd = f.crouch ? CROUCH_SPD : f.sprint ? SPRINT : WALK;
  if (f.ads) spd = Math.min(spd, ADS_SPD);
  if (f.healing) spd = Math.min(spd, HEAL_SPD);
  if (f.y < -0.55) spd *= SWIM_MUL;
  const acc = Math.min(1, dt * (f.onGround ? 12 : 2.5));
  f.vx += (mx * spd - f.vx) * acc; f.vz += (mz * spd - f.vz) * acc;
  const h = f.crouch ? CROUCH_H : PLAYER_H;
  const py = f.y, wasGround = f.onGround;
  f.x += f.vx * dt; f.z += f.vz * dt;
  collideXZ(W, f, h);
  let jumped = false;
  if (jump && wasGround && !f.crouch) { f.vy = JUMP_V; jumped = true; }
  f.vy -= GRAVITY * dt; if (f.vy < -45) f.vy = -45;
  f.y += f.vy * dt;
  if (f.vy > 0) { const c = ceilingAt(W, f.x, f.z, py + h - 0.05); if (f.y + h > c) { f.y = c - h; f.vy = 0; } }
  const g = groundAt(W, f.x, f.z, py + STEP);
  if (f.y <= g) { f.y = g; f.vy = 0; f.onGround = true; }
  else if (wasGround && !jumped && py - g <= STEP + 0.05) { f.y = g; f.vy = 0; f.onGround = true; }
  else f.onGround = false;
}

/* =====================================================================
   NAVIGATION GRID + A* (bots, ground level only)
   nav cell: 0 free, 1 blocked, 2 water (slow)
   ===================================================================== */
export function navCell(x, z) {
  const i = Math.floor(x / NRES), j = Math.floor(z / NRES);
  if (i < 0 || j < 0 || i >= NN || j >= NN) return -1;
  return j * NN + i;
}
function buildNav(W) {
  const nav = new Uint8Array(NN * NN);
  const hw = W.river.hw;
  for (let j = 0; j < NN; j++) {
    const z = (j + 0.5) * NRES, rx = riverX(W, z);
    const i0 = Math.max(0, Math.ceil((rx - hw + 1) / NRES - 0.5)), i1 = Math.min(NN - 1, Math.floor((rx + hw - 1) / NRES - 0.5));
    for (let i = i0; i <= i1; i++) nav[j * NN + i] = 2;
  }
  const mark = (x0, z0, x1, z1, v) => {
    const i0 = Math.max(0, Math.ceil(x0 / NRES - 0.5)), i1 = Math.min(NN - 1, Math.floor(x1 / NRES - 0.5));
    const j0 = Math.max(0, Math.ceil(z0 / NRES - 0.5)), j1 = Math.min(NN - 1, Math.floor(z1 / NRES - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) nav[j * NN + i] = v;
  };
  // walkable decks over water (bridges)
  for (const b of W.boxes) if (b.y1 > 0.1 && b.y1 <= STEP + 0.02 && b.y0 < 0) mark(b.x0, b.z0, b.x1, b.z1, 0);
  const m = 4;
  mark(0, 0, SIZE, m, 1); mark(0, SIZE - m, SIZE, SIZE, 1); mark(0, 0, m, SIZE, 1); mark(SIZE - m, 0, SIZE, SIZE, 1);
  const inf = 0.32;
  for (const b of W.boxes) { if (b.y1 <= STEP + 0.02 || b.y0 >= 1.6) continue; mark(b.x0 - inf, b.z0 - inf, b.x1 + inf, b.z1 + inf, 1); }
  for (const c of W.cyls) {
    const gb = Math.max(0, terrainH(W, c.x, c.z));
    if (c.y1 - gb <= STEP + 0.02 || c.y0 - gb >= 1.6) continue;
    const rr = c.r + inf;
    const i0 = Math.max(0, Math.ceil((c.x - rr) / NRES - 0.5)), i1 = Math.min(NN - 1, Math.floor((c.x + rr) / NRES - 0.5));
    const j0 = Math.max(0, Math.ceil((c.z - rr) / NRES - 0.5)), j1 = Math.min(NN - 1, Math.floor((c.z + rr) / NRES - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = (i + 0.5) * NRES - c.x, dz = (j + 0.5) * NRES - c.z;
      if (dx * dx + dz * dz <= rr * rr) nav[j * NN + i] = 1;
    }
  }
  W.nav = nav;
}
export function navLine(W, x0, z0, x1, z1) {
  const nav = W.nav; if (!nav) return true;
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.35);
  for (let i = 0; i <= n; i++) {
    const t = n ? i / n : 0, c = navCell(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
    if (c < 0 || nav[c] === 1) return false;
  }
  return true;
}
function nearestFree(nav, c, rad) {
  if (c < 0) return -1;
  const ci = c % NN, cj = (c / NN) | 0;
  for (let r = 1; r <= rad; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    if (Math.abs(di) !== r && Math.abs(dj) !== r) continue;
    const i = ci + di, j = cj + dj;
    if (i < 0 || j < 0 || i >= NN || j >= NN) continue;
    if (nav[j * NN + i] !== 1) return j * NN + i;
  }
  return -1;
}
const DXS = [1, -1, 0, 0, 1, 1, -1, -1], DZS = [0, 0, 1, -1, 1, -1, 1, -1];
export function findPath(W, sx, sz, gx, gz, maxExp = 14000) {
  const nav = W.nav; if (!nav) return null;
  let s = navCell(sx, sz), g = navCell(gx, gz);
  if (s < 0 || nav[s] === 1) s = nearestFree(nav, s, 6);
  if (g < 0 || nav[g] === 1) g = nearestFree(nav, g, 12);
  if (s < 0 || g < 0) return null;
  if (s === g) return [[gx, gz]];
  const P = W._pf || (W._pf = { gs: new Float32Array(NN * NN), par: new Int32Array(NN * NN), st: new Uint32Array(NN * NN), sid: 0, hn: new Int32Array(1 << 18), hf: new Float32Array(1 << 18) });
  if (P.sid > 2000000000) { P.st.fill(0); P.sid = 0; }
  const sid = ++P.sid, OPEN = sid * 2, CLOSED = sid * 2 + 1;
  const gi = g % NN, gj = (g / NN) | 0, cap = P.hn.length;
  const H = n => { const dx = Math.abs(n % NN - gi), dz = Math.abs(((n / NN) | 0) - gj); return (dx + dz - 0.5858 * Math.min(dx, dz)) * 1.15; };
  let hs = 0;
  const push = (n, f) => {
    if (hs >= cap) return false;
    let i = hs++;
    while (i > 0) { const p = (i - 1) >> 1; if (P.hf[p] <= f) break; P.hn[i] = P.hn[p]; P.hf[i] = P.hf[p]; i = p; }
    P.hn[i] = n; P.hf[i] = f; return true;
  };
  const pop = () => {
    const top = P.hn[0], ln = P.hn[--hs], lf = P.hf[hs];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1; if (c >= hs) break;
      if (c + 1 < hs && P.hf[c + 1] < P.hf[c]) c++;
      if (P.hf[c] >= lf) break;
      P.hn[i] = P.hn[c]; P.hf[i] = P.hf[c]; i = c;
    }
    if (hs > 0) { P.hn[i] = ln; P.hf[i] = lf; }
    return top;
  };
  P.gs[s] = 0; P.par[s] = -1; P.st[s] = OPEN; push(s, H(s));
  let exp = 0, found = false;
  while (hs > 0) {
    const n = pop();
    if (P.st[n] === CLOSED) continue;
    P.st[n] = CLOSED;
    if (n === g) { found = true; break; }
    if (++exp > maxExp) break;
    const ni = n % NN, nj = (n / NN) | 0, gn = P.gs[n];
    for (let k = 0; k < 8; k++) {
      const dx = DXS[k], dz = DZS[k], ii = ni + dx, jj = nj + dz;
      if (ii < 0 || jj < 0 || ii >= NN || jj >= NN) continue;
      const m = jj * NN + ii, v = nav[m];
      if (v === 1) continue;
      if (dx && dz && (nav[nj * NN + ii] === 1 || nav[jj * NN + ni] === 1)) continue;
      const stv = P.st[m];
      if (stv === CLOSED) continue;
      const c = gn + (dx && dz ? 1.4142 : 1) * (v === 2 ? 2.5 : 1);
      if (stv === OPEN && c >= P.gs[m]) continue;
      P.gs[m] = c; P.par[m] = n; P.st[m] = OPEN;
      if (!push(m, c + H(m))) { hs = 0; break; }
    }
  }
  if (!found) return null;
  const cells = [];
  for (let n = g; n !== -1 && cells.length < 100000; n = P.par[n]) cells.push(n);
  cells.reverse();
  const pts = cells.map(n => [((n % NN) + 0.5) * NRES, (((n / NN) | 0) + 0.5) * NRES]);
  const out = [];
  let a = 0;
  while (a < pts.length - 1) {
    let b = Math.min(pts.length - 1, a + 40);
    while (b > a + 1 && !navLine(W, pts[a][0], pts[a][1], pts[b][0], pts[b][1])) b--;
    out.push(pts[b]); a = b;
  }
  if (navCell(gx, gz) === g && out.length) out[out.length - 1] = [gx, gz];
  return out;
}

/* =====================================================================
   WORLD GENERATION
   ===================================================================== */
const PLASTER = [0xe3d7c3, 0xd2c2a5, 0xe8e1d6, 0xc4ced3, 0xdcc0a6, 0xb9c6ad, 0xd6cbe0, 0xe6d3b3, 0xcfd8c4];
const BRICKC = [0xa45c44, 0x8f4c39, 0xb0705a, 0x86705e, 0x9b6a4f, 0x7e5a4c];
const ROOFC = [0x7a3d2f, 0x4d535c, 0x83603d, 0x3f5f4d, 0x6a3c4c, 0x5a4a3a, 0x37475a];
const WOODF = [0xa47e55, 0x8f6b47, 0xb08d63, 0x96785a];
const FURNC = [0x6b4a32, 0x7d5c3e, 0x4f5b66, 0x8a3f3f, 0x3f6b5a, 0x5a4a6b, 0x9a8a70];
const CARC = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0xecf0f1, 0x34495e, 0x8e44ad, 0xd35400, 0x7f8c8d, 0x16a085, 0x1c1c1c];
const CONTC = [0xb03a2e, 0x1f618d, 0xd68910, 0x1e8449, 0x7b7d7d, 0x6c3483, 0x117a65, 0xc0c0c0];
const AWNC = [0xc0392b, 0x2e86c1, 0x27ae60, 0xd68910, 0x8e44ad];
const CITY_NAMES = ['Ashford', 'Port Haven', 'Greywater', 'Northgate', 'Kingsbridge', 'Elmstead'];
const OCC = 2, ON = SIZE / OCC;

function pieces(a, b, y0, y1, ops) {
  const list = ops.filter(o => o.b > a + 0.05 && o.a < b - 0.05).sort((u, v) => u.a - v.a);
  const out = [];
  let cur = a;
  for (const o of list) {
    const oa = Math.max(o.a, a), ob = Math.min(o.b, b);
    if (oa > cur + 0.01) out.push([cur, oa, y0, y1]);
    const sa = Math.max(oa, cur);
    if (ob > sa + 0.01) {
      if (o.y0 > y0 + 0.01) out.push([sa, ob, y0, Math.min(o.y0, y1)]);
      if (o.y1 < y1 - 0.01) out.push([sa, ob, Math.max(o.y1, y0), y1]);
    }
    cur = Math.max(cur, ob);
  }
  if (b > cur + 0.01) out.push([cur, b, y0, y1]);
  return out;
}

export function generateWorld(seed, opts = {}) {
  const R = makeRng(seed);
  const W = {
    seed, size: SIZE, boxes: [], vis: [], glass: [], cyls: [], trees: [], rocks: [], bushes: [], lamps: [], gables: [],
    roads: [], fields: [], silos: [], fountains: [], cranes: [], pois: [], buildings: [], doors: [], cars: [], props: [],
    items: [], chests: [], river: null, grid: null, colliders: null, nav: null, nextItem: 1, nextChest: 1,
  };
  const occ = new Uint8Array(ON * ON);
  const occMark = (x0, z0, x1, z1) => {
    const i0 = Math.max(0, Math.floor(x0 / OCC)), i1 = Math.min(ON - 1, Math.floor(x1 / OCC));
    const j0 = Math.max(0, Math.floor(z0 / OCC)), j1 = Math.min(ON - 1, Math.floor(z1 / OCC));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) occ[j * ON + i] = 1;
  };
  const occFree = (x0, z0, x1, z1) => {
    if (x0 < 22 || z0 < 22 || x1 > SIZE - 22 || z1 > SIZE - 22) return false;
    const i0 = Math.floor(x0 / OCC), i1 = Math.floor(x1 / OCC), j0 = Math.floor(z0 / OCC), j1 = Math.floor(z1 / OCC);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (occ[j * ON + i]) return false;
    return true;
  };
  const box = (x0, y0, z0, x1, y1, z1, m, c, hid) => {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01 || z1 - z0 < 0.01) return null;
    const b = { x0: r3(x0), y0: r3(y0), z0: r3(z0), x1: r3(x1), y1: r3(y1), z1: r3(z1), m, c };
    if (hid) b.hid = 1;
    W.boxes.push(b); return b;
  };
  const vis = (x0, y0, z0, x1, y1, z1, m, c, ns) => { if (x1 - x0 < 0.01 || y1 - y0 < 0.005 || z1 - z0 < 0.01) return; const v = { x0: r3(x0), y0: r3(y0), z0: r3(z0), x1: r3(x1), y1: r3(y1), z1: r3(z1), m, c }; if (ns) v.ns = 1; W.vis.push(v); };
  const cyl = (x, z, r, y0, y1) => { const o = { x: r3(x), z: r3(z), r: r3(r), y0, y1: r3(y1), cy: true }; W.cyls.push(o); return o; };
  const item = (base, x, y, z) => { W.items.push(Object.assign({ id: W.nextItem++ }, base, { x: r3(x), y: r3(y), z: r3(z) })); };
  const chest = (x, y, z, ry) => { W.chests.push({ id: W.nextChest++, x: r3(x), y: r3(y), z: r3(z), ry, isChest: true }); };
  const rollRarity = q => { const w = [40, 28, 18, 10, 4]; for (let i = 0; i < q && i < 4; i++) w[i] = 0; let s = 0; for (const v of w) s += v; let r = R.f() * s; for (let i = 0; i < 5; i++) { r -= w[i]; if (r <= 0) return i; } return 4; };
  const rollWeapon = () => { const r = R.f(); return r < 0.27 ? 'smg' : r < 0.52 ? 'shotgun' : r < 0.82 ? 'rifle' : 'sniper'; };
  const loot = (x, y, z, q, force) => {
    let kind = force;
    if (!kind) { const r = R.f(); kind = r < 0.38 ? 'w' : r < 0.62 ? 'a' : r < 0.77 ? 'b' : r < 0.85 ? 'm' : 's'; }
    if (kind === 'heal') { const r = R.f(); kind = r < 0.45 ? 'b' : r < 0.7 ? 'm' : 's'; }
    if (kind === 'w') {
      const k = rollWeapon(), at = WEAPONS[k].ammo;
      item({ kind: 'w', k, r: rollRarity(q || 0), mag: WEAPONS[k].mag }, x, y, z);
      item({ kind: 'a', at, n: AMMO[at].drop }, x + R.range(-0.4, 0.4), y, z + R.range(0.35, 0.6));
    } else if (kind === 'a') { const at = R.pick(AMMO_KEYS); item({ kind: 'a', at, n: AMMO[at].drop }, x, y, z); }
    else item({ kind, n: kind === 'b' ? R.int(3, 5) : 1 }, x, y, z);
  };
  const sideRot = s => (s === 'n' ? 0 : s === 's' ? 2 : s === 'w' ? 1 : 3);
  // integer-only hash (exact on every JS engine) for visual variety without consuming the seeded RNG
  const ih = (a, b, c = 0) => { let h = (Math.floor(a * 10) * 73856093) ^ (Math.floor(b * 10) * 19349663) ^ (c * 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) % 10007 / 10007; };
  const prop = (k, x, z, r, y) => { const o = { k, x: r3(x), z: r3(z), r: r || 0 }; if (y) o.y = r3(y); W.props.push(o); return o; };

  /* ---------------- river ---------------- */
  {
    const xs = [];
    let rx = R.range(320, 400);
    for (let z = -80; z <= SIZE + 80; z += 40) { xs.push(r3(rx)); rx = clamp(rx + R.range(-26, 26), 295, 425); }
    W.river = { xs, z0: -80, step: 40, hw: 9, depth: 1.5 };
  }
  const nearRiver = (x0, z0, x1, z1, pad) => {
    for (let z = z0 - pad; z <= z1 + pad + 3.99; z += 4) { const rx = riverX(W, Math.min(z, z1 + pad)); if (rx + W.river.hw + pad > x0 && rx - W.river.hw - pad < x1) return true; }
    return false;
  };
  for (let j = 0; j < ON; j++) { const z = (j + 0.5) * OCC, rx = riverX(W, z); occMark(rx - W.river.hw - 3, z - 1, rx + W.river.hw + 3, z + 1); }

  /* ---------------- roads ---------------- */
  const road = (x0, z0, x1, z1, ax) => {
    if (x1 - x0 < 0.5 || z1 - z0 < 0.5) return;
    vis(x0, 0, z0, x1, 0.03, z1, MAT.ASPHALT, 0x56585c, 1);
    W.roads.push({ x0: r3(x0), z0: r3(z0), x1: r3(x1), z1: r3(z1), ax });
    occMark(x0 - 1, z0 - 1, x1 + 1, z1 + 1);
  };
  const bridge = (z, half, wide) => {
    let lo = Infinity, hi = -Infinity;
    for (let zz = z - half; zz <= z + half + 0.01; zz += 1) { const rx = riverX(W, zz); if (rx < lo) lo = rx; if (rx > hi) hi = rx; }
    const x0 = lo - W.river.hw - 4, x1 = hi + W.river.hw + 4;
    const m = wide ? MAT.CONCRETE : MAT.WOOD, c = wide ? 0x9c9a94 : 0x8a6a45;
    box(x0, -0.35, z - half, x1, 0.3, z + half, m, c);
    box(x0, 0.3, z - half, x1, 1.3, z - half + 0.25, m, c);
    box(x0, 0.3, z + half - 0.25, x1, 1.3, z + half, m, c);
    for (let x = x0 + 4; x < x1 - 2; x += 7) vis(x - 0.4, -1.8, z - half + 0.5, x + 0.4, -0.35, z + half - 0.5, m, c);
    occMark(x0 - 2, z - half - 2, x1 + 2, z + half + 2);
    return [x0, x1];
  };
  const HZ = Math.round(R.range(325, 395));
  const B = 34, S = 10, NB = 3, CS = NB * B + (NB + 1) * S;
  const wcx0 = Math.round(R.range(60, 98)), ecx0 = Math.round(R.range(472, 520));
  const kW = R.int(1, 2), kE = R.int(1, 2);
  const wcz0 = HZ - S / 2 - kW * (B + S), ecz0 = HZ - S / 2 - kE * (B + S);
  const [bx0, bx1] = bridge(HZ, 5.5, true);
  road(24, HZ - 5, wcx0, HZ + 5, 'x');
  road(wcx0 + CS, HZ - 5, bx0, HZ + 5, 'x');
  road(bx1, HZ - 5, ecx0, HZ + 5, 'x');
  road(ecx0 + CS, HZ - 5, SIZE - 24, HZ + 5, 'x');
  const WRX = wcx0 + R.int(1, 2) * (B + S) + S / 2, ERX = ecx0 + R.int(1, 2) * (B + S) + S / 2;
  road(WRX - 4, 24, WRX + 4, wcz0, 'z'); road(WRX - 4, wcz0 + CS, WRX + 4, SIZE - 24, 'z');
  const dockZ0 = Math.max(ecz0 + CS + 40, 600);
  road(ERX - 4, 24, ERX + 4, ecz0, 'z'); road(ERX - 4, ecz0 + CS, ERX + 4, dockZ0, 'z');
  const fb1 = Math.round(R.range(120, 200)), fb2 = Math.round(R.range(525, 610));
  bridge(fb1, 2.2, false); bridge(fb2, 2.2, false);

  /* ---------------- building generators ---------------- */
  function frame(x0, z0, x1, z1, side, fc) {
    const alongX = side === 'n' || side === 's';
    const L = alongX ? x1 - x0 : z1 - z0, Sd = alongX ? z1 - z0 : x1 - x0;
    const rect = (l0, l1, s0, s1) => side === 'n' ? [x0 + l0, z0 + s0, x0 + l1, z0 + s1] : side === 's' ? [x0 + l0, z1 - s1, x0 + l1, z1 - s0] : side === 'w' ? [x0 + s0, z0 + l0, x0 + s1, z0 + l1] : [x1 - s1, z0 + l0, x1 - s0, z0 + l1];
    const bx = (l0, l1, s0, s1, y0, y1, m, c, hid) => { const q = rect(l0, l1, s0, s1); return box(q[0], y0, q[1], q[2], y1, q[3], m, c, hid); };
    const vx = (l0, l1, s0, s1, y0, y1, m, c) => { const q = rect(l0, l1, s0, s1); vis(q[0], y0, q[1], q[2], y1, q[3], m, c); };
    const pt = (l, s) => { const q = rect(l, l, s, s); return [q[0], q[1]]; };
    const glass = (l0, l1, s0, s1, y0, y1) => { const q = rect(l0, l1, s0, s1); W.glass.push({ x0: r3(q[0]), y0: r3(y0), z0: r3(q[1]), x1: r3(q[2]), y1: r3(y1), z1: r3(q[3]) }); };
    const fcol = fc || 0xf0ede6, J = 0.07;
    // window / door dressing (visual only): frames, sills, mullions, glass
    const mullions = (a, b, cb) => { const n = b - a < 2.2 ? 2 : Math.floor((b - a) / 1.1); for (let k = 1; k < n; k++) cb(a + (k * (b - a)) / n); };
    const openL = (o, s0, s1, fy) => {
      const win = o.y0 > fy + 0.3, sm = (s0 + s1) / 2;
      vx(o.a, o.a + J, s0 - 0.03, s1 + 0.03, o.y0, o.y1, MAT.TRIM, fcol); vx(o.b - J, o.b, s0 - 0.03, s1 + 0.03, o.y0, o.y1, MAT.TRIM, fcol);
      vx(o.a, o.b, s0 - 0.03, s1 + 0.03, o.y1 - J, o.y1, MAT.TRIM, fcol);
      if (!win) return;
      vx(o.a - 0.08, o.b + 0.08, s0 - 0.1, s1 + 0.1, o.y0 - 0.06, o.y0 + 0.03, MAT.TRIM, fcol);
      mullions(o.a, o.b, c => vx(c - 0.03, c + 0.03, sm - 0.04, sm + 0.04, o.y0, o.y1, MAT.TRIM, fcol));
      if (o.y1 - o.y0 > 1.6) vx(o.a, o.b, sm - 0.04, sm + 0.04, (o.y0 + o.y1) / 2 - 0.03, (o.y0 + o.y1) / 2 + 0.03, MAT.TRIM, fcol);
      glass(o.a, o.b, sm - 0.02, sm + 0.02, o.y0, o.y1);
    };
    const openS = (o, l0, l1, fy) => {
      const win = o.y0 > fy + 0.3, lm = (l0 + l1) / 2;
      vx(l0 - 0.03, l1 + 0.03, o.a, o.a + J, o.y0, o.y1, MAT.TRIM, fcol); vx(l0 - 0.03, l1 + 0.03, o.b - J, o.b, o.y0, o.y1, MAT.TRIM, fcol);
      vx(l0 - 0.03, l1 + 0.03, o.a, o.b, o.y1 - J, o.y1, MAT.TRIM, fcol);
      if (!win) return;
      vx(l0 - 0.1, l1 + 0.1, o.a - 0.08, o.b + 0.08, o.y0 - 0.06, o.y0 + 0.03, MAT.TRIM, fcol);
      mullions(o.a, o.b, c => vx(lm - 0.04, lm + 0.04, c - 0.03, c + 0.03, o.y0, o.y1, MAT.TRIM, fcol));
      if (o.y1 - o.y0 > 1.6) vx(lm - 0.04, lm + 0.04, o.a, o.b, (o.y0 + o.y1) / 2 - 0.03, (o.y0 + o.y1) / 2 + 0.03, MAT.TRIM, fcol);
      glass(lm - 0.02, lm + 0.02, o.a, o.b, o.y0, o.y1);
    };
    const lwall = (la, lb, s0, s1, y0, y1, ops, m, c, ext) => { for (const p of pieces(la, lb, y0, y1, ops)) bx(p[0], p[1], s0, s1, p[2], p[3], m, c); if (ext) for (const o of ops) openL(o, s0, s1, y0); };
    const swall = (sa, sb, l0, l1, y0, y1, ops, m, c, ext) => { for (const p of pieces(sa, sb, y0, y1, ops)) bx(l0, l1, p[0], p[1], p[2], p[3], m, c); if (ext) for (const o of ops) openS(o, l0, l1, y0); };
    return { alongX, L, S: Sd, rect, bx, vx, pt, lwall, swall };
  }
  const shade = (c, k) => (Math.min(255, Math.floor(((c >> 16) & 255) * k)) << 16) | (Math.min(255, Math.floor(((c >> 8) & 255) * k)) << 8) | Math.min(255, Math.floor((c & 255) * k));
  const finishBuilding = (x0, z0, x1, z1, h, type, doorPt) => {
    W.buildings.push({ x0: r3(x0), z0: r3(z0), x1: r3(x1), z1: r3(z1), h: r3(h), type });
    if (doorPt) W.doors.push({ x: r3(doorPt[0]), z: r3(doorPt[1]) });
    occMark(x0 - 2, z0 - 2, x1 + 2, z1 + 2);
  };
  const gable = (F, H, rc, wc, chim) => {
    F.bx(0, F.L, 0, F.S, H, H + 0.2, MAT.ROOF, rc);
    const gh = F.S * 0.36, q = F.rect(-0.35, F.L + 0.35, -0.35, F.S + 0.35);
    W.gables.push({ x0: r3(q[0]), z0: r3(q[1]), x1: r3(q[2]), z1: r3(q[3]), y: r3(H + 0.2), h: r3(gh), ax: F.alongX ? 'x' : 'z', c: rc, wc });
    for (let k = 0; k < 4; k++) { const hw = (F.S / 2) * (1 - (k + 0.5) / 4); F.bx(0, F.L, F.S / 2 - hw, F.S / 2 + hw, H + 0.2 + k * gh / 4, H + 0.2 + (k + 1) * gh / 4, MAT.ROOF, rc, true); }
    if (chim) {
      const q0 = F.rect(0, 0, 0, 0), hv = ih(q0[0], q0[1], 7), cl = F.L * (hv < 0.5 ? 0.22 + hv * 0.2 : 0.62 + (hv - 0.5) * 0.3), cs = F.S * (hv * 7 % 1 < 0.5 ? 0.3 : 0.7);
      const top = H + 0.2 + gh + 0.55, cc = BRICKC[Math.floor(hv * 61) % BRICKC.length];
      F.bx(cl - 0.36, cl + 0.36, cs - 0.36, cs + 0.36, H + 0.2, top, MAT.BRICK, cc);
      F.vx(cl - 0.43, cl + 0.43, cs - 0.43, cs + 0.43, top, top + 0.12, MAT.CONCRETE, 0x8d8a85);
      F.vx(cl - 0.13, cl + 0.13, cs - 0.13, cs + 0.13, top + 0.12, top + 0.42, MAT.METAL, 0x55595e);
      F.vx(cl - 0.2, cl + 0.2, cs - 0.2, cs + 0.2, top + 0.42, top + 0.47, MAT.METAL, 0x55595e);
    }
  };

  // Multi-room building with a hallway, staircases between floors and optional roof access
  function hall(x0, z0, x1, z1, o) {
    const F = frame(x0, z0, x1, z1, o.side, o.wm === MAT.CONCRETE || o.wm === MAT.WOOD ? 0x3b3f45 : 0xf2efe8), { L, bx, vx, pt, lwall, swall } = F, Sd = F.S;
    const T = 0.3, HW = 2.6, FB = 1.3, RUN = 4.2, NS = 12, APP = 1.1, DW = 1.4, DH = 2.35;
    const floors = o.floors, H = floors * FH, wm = o.wm, wc = o.wc, ic = o.ic || 0xe9e4da, fc = o.fc || R.pick(WOODF);
    const rs0 = T + HW + T, rs1 = Sd - T;
    const cuts = [];
    { let l = T; while (L - T - l >= 9) { l += R.range(4.2, 6.2); cuts.push(l); l += T; } }
    const rooms = [];
    { let a = T; for (const c of cuts) { rooms.push([a, c]); a = c + T; } rooms.push([a, L - T]); }
    const flight = f => (f % 2 === 0 ? { a: T + APP, b: T + APP + RUN, dir: 1 } : { a: L - T - APP - RUN, b: L - T - APP, dir: -1 });
    const hasFlight = f => f < floors - 1 || (f === floors - 1 && o.access);
    const door = R.range(T + APP + RUN + 0.7 + DW / 2, L - T - 0.7 - DW / 2);
    const backRoom = R.chance(0.6) ? R.int(0, rooms.length - 1) : -1;
    const back = backRoom >= 0 ? clamp((rooms[backRoom][0] + rooms[backRoom][1]) / 2, rooms[backRoom][0] + 0.9, rooms[backRoom][1] - 0.9) : -99;
    const wins = (a, b, avoid, fy) => {
      const out = [], n = Math.floor((b - a) / 3.4);
      for (let k = 0; k < n; k++) {
        const c = a + (b - a) * (k + 1) / (n + 1), wa = c - 0.6, wb = c + 0.6;
        let bad = false;
        for (const v of avoid) if (wb > v[0] - 0.25 && wa < v[1] + 0.25) { bad = true; break; }
        if (!bad) out.push({ a: wa, b: wb, y0: fy + 1.0, y1: fy + 2.2 });
      }
      return out;
    };
    // ---- interior dressing (shapes come from RNG values already drawn; extra variety from ih) ----
    const fabric = [0x5b6f8a, 0x8a5a4a, 0x6b7a4f, 0x9a8a72, 0x4f5560, 0x7a4f6b], books = [0x9c2f2f, 0x2f5f9c, 0x3f7a3f, 0xc9a23a, 0x5a3f7a, 0xd8d0c0, 0x2a2a2a, 0xb0603a];
    const furniture = (l0, l1, s0, s1, fl, fh, col, f, bk, ra) => {
      const hv = ih(l0 + x0, s0 + z0, f), mid = (l0 + l1) / 2, dark = shade(col, 0.6), winHit = bk.some(w => l1 > w.a - 0.1 && l0 < w.b + 0.1);
      if (fh === 0.5) { // sofa
        const fc = fabric[Math.floor(hv * 97) % fabric.length], fc2 = shade(fc, 1.12);
        bx(l0, l1, s0, s1, fl, fl + 0.42, MAT.PLASTER, fc);
        vx(l0, l1, s1 - 0.24, s1, fl + 0.42, fl + 0.88, MAT.PLASTER, fc);
        vx(l0, l0 + 0.17, s0, s1 - 0.24, fl + 0.42, fl + 0.64, MAT.PLASTER, fc); vx(l1 - 0.17, l1, s0, s1 - 0.24, fl + 0.42, fl + 0.64, MAT.PLASTER, fc);
        vx(l0 + 0.19, mid - 0.02, s0 + 0.03, s1 - 0.25, fl + 0.42, fl + 0.53, MAT.PLASTER, fc2); vx(mid + 0.02, l1 - 0.19, s0 + 0.03, s1 - 0.25, fl + 0.42, fl + 0.53, MAT.PLASTER, fc2);
        vx(l0 + 0.25, l0 + 0.6, s1 - 0.36, s1 - 0.24, fl + 0.53, fl + 0.85, MAT.PLASTER, books[Math.floor(hv * 13) % books.length]);
      } else if (fh === 0.75 && l1 - l0 > 1.65 && (f > 0 || o.type === 'cabin')) { // bed, headboard at l1
        const bc = fabric[Math.floor(hv * 89) % fabric.length];
        bx(l0, l1, s0, s1, fl, fl + 0.48, MAT.WOOD, col);
        vx(l0 + 0.04, l1 - 0.06, s0 + 0.03, s1 - 0.03, fl + 0.3, fl + 0.5, MAT.PLASTER, 0xeeeae2);
        vx(l0 + 0.02, l1 - 0.62, s0 - 0.01, s1 - 0.01, fl + 0.47, fl + 0.54, MAT.PLASTER, bc);
        vx(l0 + 0.02, l1 - 0.62, s0 - 0.03, s0 + 0.01, fl + 0.22, fl + 0.54, MAT.PLASTER, bc);
        vx(l1 - 0.52, l1 - 0.12, s0 + 0.1, s1 - 0.1, fl + 0.5, fl + 0.62, MAT.PLASTER, 0xf6f4ee);
        vx(l1 - 0.06, l1, s0, s1, fl, fl + 1.0, MAT.WOOD, dark);
      } else if (fh === 0.75) { // desk with a lamp and books
        bx(l0, l1, s0, s1, fl + 0.7, fl + 0.76, MAT.WOOD, col);
        for (const lx of [l0 + 0.03, l1 - 0.08]) for (const sx of [s0 + 0.03, s1 - 0.08]) vx(lx, lx + 0.05, sx, sx + 0.05, fl, fl + 0.7, MAT.WOOD, dark);
        vx(l0 + 0.2, l0 + 0.5, s0 + 0.15, s0 + 0.45, fl + 0.76, fl + 0.79, MAT.TRIM, 0x2b2e33);
        vx(l1 - 0.35, l1 - 0.25, s1 - 0.25, s1 - 0.15, fl + 0.76, fl + 1.1, MAT.METAL, 0x55595e);
        vx(l1 - 0.42, l1 - 0.18, s1 - 0.32, s1 - 0.08, fl + 1.1, fl + 1.2, MAT.PAINT, 0xe8d8a8);
        for (let k = 0; k < 3; k++) vx(mid - 0.15, mid + 0.12, s1 - 0.32, s1 - 0.08, fl + 0.76 + k * 0.05, fl + 0.8 + k * 0.05, MAT.PAINT, books[Math.floor(hv * 31 + k) % books.length]);
      } else if (fh === 1.8 && !winHit) { // bookshelf or wardrobe
        bx(l0, l1, s0, s1, fl, fl + 1.8, MAT.WOOD, col);
        if (hv < 0.55) {
          const n = 4, sh = 1.62 / n;
          vx(l0 + 0.05, l1 - 0.05, s0 - 0.005, s0 + 0.01, fl + 0.08, fl + 1.72, MAT.TRIM, 0x1e1a16);
          for (let k = 0; k < n; k++) {
            const y = fl + 0.1 + k * sh;
            vx(l0 + 0.04, l1 - 0.04, s0 - 0.02, s0 + 0.2, y - 0.02, y + 0.01, MAT.WOOD, col);
            let lb = l0 + 0.07, q = 0;
            while (lb < l1 - 0.2) { const w = 0.1 + ih(lb, y, q) * 0.22, hh = sh * (0.62 + ih(y, lb, q) * 0.28); if (ih(lb, q, k) > 0.12) vx(lb, Math.min(l1 - 0.07, lb + w), s0 - 0.015, s0 + 0.18, y + 0.01, y + 0.01 + hh, MAT.PAINT, books[Math.floor(ih(q, y, lb) * 8) % books.length]); lb += w + 0.01; q++; }
          }
        } else {
          vx(mid - 0.008, mid + 0.008, s0 - 0.012, s0, fl + 0.06, fl + 1.76, MAT.TRIM, dark);
          for (const hx of [mid - 0.09, mid + 0.06]) vx(hx, hx + 0.03, s0 - 0.04, s0, fl + 0.95, fl + 1.15, MAT.METAL, 0xc9b27a);
          vx(l0 - 0.02, l1 + 0.02, s0 - 0.02, s1, fl + 1.8, fl + 1.86, MAT.WOOD, dark);
        }
      } else { // kitchen counter / dresser
        const kitchen = fh === 0.9 && f === 0, cab = kitchen ? [0xe8e4dc, 0x5f7a6a, 0x3f4a5a, 0xc9b9a0][Math.floor(hv * 4)] : col;
        bx(l0, l1, s0, s1, fl, fl + 0.86, MAT.WOOD, cab);
        vx(l0 - 0.02, l1 + 0.02, s0 - 0.04, s1, fl + 0.86, fl + 0.91, kitchen ? MAT.CONCRETE : MAT.WOOD, kitchen ? 0x6b6e72 : shade(col, 0.8));
        const n = Math.max(2, Math.round((l1 - l0) / 0.5));
        for (let k = 1; k < n; k++) { const lx = l0 + (k * (l1 - l0)) / n; vx(lx - 0.006, lx + 0.006, s0 - 0.012, s0, fl + 0.08, fl + 0.82, MAT.TRIM, shade(cab, 0.55)); }
        for (let k = 0; k < n; k++) { const lx = l0 + ((k + 0.5) * (l1 - l0)) / n; vx(lx - 0.07, lx + 0.07, s0 - 0.035, s0, fl + 0.7, fl + 0.73, MAT.METAL, 0xb8bcc2); }
        vx(l0 + 0.02, l1 - 0.02, s0 - 0.001, s0 + 0.04, fl, fl + 0.08, MAT.TRIM, 0x222222);
        if (kitchen) {
          vx(mid - 0.3, mid + 0.3, s0 + 0.12, s1 - 0.12, fl + 0.905, fl + 0.915, MAT.METAL, 0x9aa0a6);
          vx(mid - 0.03, mid + 0.03, s1 - 0.1, s1 - 0.04, fl + 0.91, fl + 1.2, MAT.METAL, 0xc0c4c8);
          vx(mid - 0.03, mid + 0.03, s1 - 0.25, s1 - 0.04, fl + 1.16, fl + 1.2, MAT.METAL, 0xc0c4c8);
          if (!winHit) {
            vx(l0, l1, s1 - 0.36, s1, fl + 1.45, fl + 2.15, MAT.WOOD, cab);
            for (let k = 1; k < n; k++) { const lx = l0 + (k * (l1 - l0)) / n; vx(lx - 0.006, lx + 0.006, s1 - 0.372, s1 - 0.36, fl + 1.48, fl + 2.12, MAT.TRIM, shade(cab, 0.55)); }
          }
          if (l0 - 0.72 > ra + 1.6) { bx(l0 - 0.72, l0 - 0.04, s1 - 0.68, s1, fl, fl + 1.85, MAT.PAINT, 0xe9ecef); vx(l0 - 0.68, l0 - 0.08, s1 - 0.69, s1 - 0.68, fl + 1.2, fl + 1.21, MAT.TRIM, 0x8a8f95); vx(l0 - 0.14, l0 - 0.1, s1 - 0.72, s1 - 0.69, fl + 0.8, fl + 1.6, MAT.METAL, 0xb8bcc2); }
        } else if (!winHit) {
          vx(l0 + 0.15, l0 + 0.4, s0 + 0.15, s0 + 0.35, fl + 0.91, fl + 1.12, MAT.PAINT, books[Math.floor(hv * 17) % books.length]);
          vx(l1 - 0.5, l1 - 0.2, s1 - 0.06, s1, fl + 1.3, fl + 1.7, MAT.WOOD, 0x3a2a1c); vx(l1 - 0.47, l1 - 0.23, s1 - 0.07, s1 - 0.06, fl + 1.33, fl + 1.67, MAT.PAINT, 0x9fb8c8);
        }
      }
    };
    const dressRoom = (ra, rb, fl, f, ri, hdoor) => {
      const hv = ih(ra + x0 * 3, fl + z0 * 3, ri), rw = rb - ra;
      if (hv < 0.72 && rw > 2.6) { // rug
        const rc = [0x8a3f3f, 0x3f5a7a, 0x7a6a4a, 0x5a4a6b, 0x4f6b5a, 0xa0703a][Math.floor(hv * 113) % 6], s0 = rs0 + 0.9, s1 = rs1 - 1.35;
        if (s1 - s0 > 1.2) { vx(ra + 0.8, rb - 0.8, s0, s1, fl + 0.004, fl + 0.014, MAT.PLASTER, shade(rc, 0.7)); vx(ra + 0.95, rb - 0.95, s0 + 0.15, s1 - 0.15, fl + 0.006, fl + 0.016, MAT.PLASTER, rc); }
      }
      if (hdoor && hv > 0.2) { // framed picture on the hallway wall, beside the door
        const c = (hdoor.a + hdoor.b) / 2, pl = c + 1.25 < rb - 0.5 ? c + 1.25 : c - 1.25 > ra + 0.5 ? c - 1.25 : -1;
        if (pl > 0) {
          const pw = 0.3 + hv * 0.2, ph = 0.22 + hv * 0.14, y = fl + 1.6;
          vx(pl - pw, pl + pw, rs0, rs0 + 0.03, y - ph, y + ph, MAT.WOOD, 0x3a2a1c);
          vx(pl - pw + 0.05, pl + pw - 0.05, rs0 + 0.03, rs0 + 0.035, y - ph + 0.05, y + ph - 0.05, MAT.PAINT, [0x6a8fb0, 0xc9a86a, 0x7aa07a, 0xb0706a, 0xd8cbb0][Math.floor(hv * 71) % 5]);
        }
      }
    };
    const cutAvoid = cuts.map(c => [c - 0.3, c + T + 0.3]);
    const hallAvoid = [[T + HW - 0.3, T + HW + T + 0.3]];
    for (let f = 0; f < floors; f++) {
      const fy = f * FH, top = fy + FH, fl = f === 0 ? 0.12 : fy;
      const dOp = { a: door - DW / 2, b: door + DW / 2, y0: fy, y1: fl + DH };
      const fr = wins(0.3, L - 0.3, f === 0 ? [[dOp.a, dOp.b]] : [], fy);
      if (f === 0) fr.push(dOp);
      lwall(0, L, 0, T, fy, top, fr, wm, wc, true);
      if (f > 0 && (o.type === 'apartment' || o.type === 'tower')) fr.forEach((w, k) => {
        if ((k + f) % 2) return;
        const a = w.a - 0.4, b = w.b + 0.4, sc = shade(wc, 0.85), rc = 0x2c3036;
        vx(a, b, -1.05, 0, fy - 0.1, fy + 0.07, MAT.CONCRETE, sc);
        vx(a, b, -1.05, -0.98, fy + 0.95, fy + 1.0, MAT.TRIM, rc);
        for (const e of [a, b - 0.05]) vx(e, e + 0.05, -1.05, 0, fy + 0.95, fy + 1.0, MAT.TRIM, rc);
        const n = Math.round((b - a) / 0.13);
        for (let q = 0; q <= n; q++) { const x = a + 0.02 + (q * (b - a - 0.04)) / n; vx(x - 0.012, x + 0.012, -1.03, -1.0, fy + 0.07, fy + 0.95, MAT.TRIM, rc); }
        for (const e of [a + 0.02, b - 0.02]) for (let q = 1; q < 7; q++) { const sv = -1.03 + q * 0.145; vx(e - 0.012, e + 0.012, sv - 0.012, sv + 0.012, fy + 0.07, fy + 0.95, MAT.TRIM, rc); }
        if (ih(a + x0, fy + z0) < 0.45) { vx(a + 0.15, a + 0.5, -0.9, -0.55, fy + 0.07, fy + 0.4, MAT.PAINT, 0xa0522d); vx(a + 0.12, a + 0.53, -0.93, -0.52, fy + 0.4, fy + 0.7, MAT.GRASS, 0x4f8a3a); }
      });
      const bOp = { a: back - 0.7, b: back + 0.7, y0: fy, y1: fl + DH };
      const bk = wins(0.3, L - 0.3, f === 0 && backRoom >= 0 ? cutAvoid.concat([[bOp.a, bOp.b]]) : cutAvoid, fy);
      if (f === 0 && backRoom >= 0) bk.push(bOp);
      lwall(0, L, Sd - T, Sd, fy, top, bk, wm, wc, true);
      swall(T, Sd - T, 0, T, fy, top, wins(T, Sd - T, hallAvoid, fy), wm, wc, true);
      swall(T, Sd - T, L - T, L, fy, top, wins(T, Sd - T, hallAvoid, fy), wm, wc, true);
      const hwOps = rooms.map(([ra, rb]) => { const c = (ra + rb) / 2 + R.range(-1, 1) * Math.max(0, (rb - ra) / 2 - 1.3); return { a: c - 0.65, b: c + 0.65, y0: fy, y1: fl + DH }; });
      lwall(T, L - T, T + HW, T + HW + T, fy, top, hwOps, MAT.PLASTER, ic);
      for (const c of cuts) {
        const ops = R.chance(0.35) ? [{ a: (rs0 + rs1) / 2 - 0.6, b: (rs0 + rs1) / 2 + 0.6, y0: fy, y1: fl + DH }] : [];
        swall(rs0, rs1, c, c + T, fy, top, ops, MAT.PLASTER, ic);
      }
      if (f === 0) bx(T, L - T, T, Sd - T, 0, 0.12, MAT.WOOD, fc);
      else {
        const p = flight(f - 1);
        bx(T, p.a, T, Sd - T, fy - 0.2, fy, MAT.WOOD, fc);
        bx(p.b, L - T, T, Sd - T, fy - 0.2, fy, MAT.WOOD, fc);
        bx(p.a, p.b, T + FB, Sd - T, fy - 0.2, fy, MAT.WOOD, fc);
        bx(p.a, p.b, T + FB, T + FB + 0.08, fy, fy + 1.0, MAT.TRIM, 0x3b3b3b);
      }
      if (hasFlight(f)) {
        const p = flight(f), target = f === floors - 1 ? H + 0.25 : top, rise = (target - fl) / NS, tr = RUN / NS;
        for (let i = 0; i < NS; i++) { const l0 = p.dir > 0 ? p.a + i * tr : p.b - (i + 1) * tr; bx(l0, l0 + tr, T, T + FB, fy, fl + (i + 1) * rise, MAT.CONCRETE, 0xb5b0a8); }
      }
      const ceil = f < floors - 1 ? top - 0.2 : top;
      { const hl = (ha0 => ha0)(L / 2); vx(hl - 0.5, hl + 0.5, T + FB + 0.35, T + FB + 0.95, ceil - 0.05, ceil, MAT.LIGHT, 0xffffff); }
      rooms.forEach(([ra, rb]) => { const lc = (ra + rb) / 2, sc = (rs0 + rs1) / 2; vx(lc - 0.4, lc + 0.4, sc - 0.4, sc + 0.4, ceil - 0.05, ceil, MAT.LIGHT, 0xffffff); });
      rooms.forEach(([ra, rb], ri) => {
        const hasBack = f === 0 && ri === backRoom;
        if (!hasBack && R.chance(0.7)) {
          const fw = R.range(1.2, 2.0), fd = R.range(0.6, 0.9), fh = R.pick([0.75, 0.5, 1.8, 0.9]), l1 = rb - 0.15, l0 = l1 - fw;
          if (l0 > ra + 1.6) furniture(l0, l1, Sd - T - fd, Sd - T, fl, fh, R.pick(FURNC), f, bk, ra);
        }
        dressRoom(ra, rb, fl, f, ri, hwOps[ri]);
        if (R.chance(o.chestP === undefined ? 0.1 : o.chestP)) { const p = pt(ra + 0.85, Sd - T - 0.55); chest(p[0], fl, p[1], sideRot(o.side)); }
        const n = R.chance(o.lootP === undefined ? 0.75 : o.lootP) ? (R.chance(0.3) ? 2 : 1) : 0;
        for (let k = 0; k < n; k++) { const p = pt(R.range(ra + 0.8, rb - 0.8), R.range(rs0 + 0.7, rs1 - 1.2)); loot(p[0], fl, p[1], o.q || 0); }
      });
      const ha = T + APP + RUN + 0.5, hb = L - T - APP - RUN - 0.5;
      if (hb > ha && R.chance(0.2)) { const p = pt(R.range(ha, hb), T + FB + 0.65); loot(p[0], fl, p[1], o.q || 0); }
    }
    const tc = shade(wc, 0.72);
    for (let f = 1; f < floors; f++) {
      const y = f * FH;
      vx(-0.07, L + 0.07, -0.07, 0, y - 0.14, y + 0.06, MAT.CONCRETE, tc); vx(-0.07, L + 0.07, Sd, Sd + 0.07, y - 0.14, y + 0.06, MAT.CONCRETE, tc);
      vx(-0.07, 0, 0, Sd, y - 0.14, y + 0.06, MAT.CONCRETE, tc); vx(L, L + 0.07, 0, Sd, y - 0.14, y + 0.06, MAT.CONCRETE, tc);
    }
    if (o.roof === 'flat') {
      const rt = H + 0.25, rc = o.rc;
      vx(-0.06, L + 0.06, -0.06, 0.31, rt + 1.0, rt + 1.09, MAT.CONCRETE, tc); vx(-0.06, L + 0.06, Sd - 0.31, Sd + 0.06, rt + 1.0, rt + 1.09, MAT.CONCRETE, tc);
      vx(-0.06, 0.31, 0.31, Sd - 0.31, rt + 1.0, rt + 1.09, MAT.CONCRETE, tc); vx(L - 0.31, L + 0.06, 0.31, Sd - 0.31, rt + 1.0, rt + 1.09, MAT.CONCRETE, tc);
      if (o.access) for (let k = 0, n = R.int(1, 2); k < n; k++) {
        const l0 = R.range(L * 0.75, L - 1.7), s0 = R.range(Sd * 0.5, Sd - 1.5);
        bx(l0, l0 + 1.2, s0, s0 + 0.85, rt, rt + 0.9, MAT.METAL, 0xb9bec4);
        vx(l0 + 0.25, l0 + 0.95, s0 + 0.12, s0 + 0.73, rt + 0.9, rt + 0.94, MAT.TRIM, 0x2a2e33);
      }
      if (o.access) {
        const p = flight(floors - 1);
        bx(0, p.a, 0, Sd, H, rt, MAT.CONCRETE, rc); bx(p.b, L, 0, Sd, H, rt, MAT.CONCRETE, rc);
        bx(p.a, p.b, T + FB, Sd, H, rt, MAT.CONCRETE, rc); bx(p.a, p.b, 0, T, H, rt, MAT.CONCRETE, rc);
        bx(p.a, p.b, T + FB, T + FB + 0.08, rt, rt + 1.0, MAT.TRIM, 0x3b3b3b);
        if (R.chance(0.7)) { const q = pt(R.range(L * 0.3, L * 0.7), R.range(Sd * 0.5, Sd - 1.2)); loot(q[0], rt, q[1], 1); }
      } else bx(0, L, 0, Sd, H, rt, MAT.CONCRETE, rc);
      bx(0, L, 0, 0.25, rt, rt + 1.0, wm, wc); bx(0, L, Sd - 0.25, Sd, rt, rt + 1.0, wm, wc);
      bx(0, 0.25, 0.25, Sd - 0.25, rt, rt + 1.0, wm, wc); bx(L - 0.25, L, 0.25, Sd - 0.25, rt, rt + 1.0, wm, wc);
    } else gable(F, H, o.rc, wc, true);
    finishBuilding(x0, z0, x1, z1, H, o.type || 'house', pt(door, -1.6));
  }

  function shop(x0, z0, x1, z1, o) {
    const F = frame(x0, z0, x1, z1, o.side, 0x2f3338), { L, bx, vx, pt, lwall, swall } = F, Sd = F.S;
    const T = 0.3, H = 4.2, wm = o.wm, wc = o.wc, d = L / 2;
    lwall(0, L, 0, T, 0, H, [{ a: d - 0.8, b: d + 0.8, y0: 0, y1: 2.6 }, { a: 0.9, b: d - 1.4, y0: 0.6, y1: 3.0 }, { a: d + 1.4, b: L - 0.9, y0: 0.6, y1: 3.0 }], wm, wc, true);
    const bd = R.range(1.5, L - 1.5);
    lwall(0, L, Sd - T, Sd, 0, H, [{ a: bd - 0.7, b: bd + 0.7, y0: 0, y1: 2.4 }], wm, wc, true);
    const sw = [{ a: Sd / 2 - 0.6, b: Sd / 2 + 0.6, y0: 1.1, y1: 2.3 }];
    swall(T, Sd - T, 0, T, 0, H, sw, wm, wc, true); swall(T, Sd - T, L - T, L, 0, H, sw, wm, wc, true);
    bx(T, L - T, T, Sd - T, 0, 0.12, MAT.CONCRETE, 0xd9d4cc);
    for (const lf of [0.3, 0.7]) vx(L * lf - 0.9, L * lf + 0.9, Sd / 2 - 0.25, Sd / 2 + 0.25, H - 0.06, H, MAT.LIGHT, 0xffffff);
    bx(0, L, 0, Sd, H, H + 0.25, MAT.CONCRETE, 0x8d8a85);
    bx(0, L, 0, 0.2, H + 0.25, H + 0.85, wm, wc); bx(0, L, Sd - 0.2, Sd, H + 0.25, H + 0.85, wm, wc);
    bx(0, 0.2, 0.2, Sd - 0.2, H + 0.25, H + 0.85, wm, wc); bx(L - 0.2, L, 0.2, Sd - 0.2, H + 0.25, H + 0.85, wm, wc);
    const aw = o.aw || R.pick(AWNC);
    vx(0.4, L - 0.4, -1.5, 0, 3.05, 3.2, MAT.PAINT, aw);
    vx(0.8, L - 0.8, -0.14, 0, 3.3, 3.95, MAT.PAINT, shade(aw, 0.8)); vx(1.0, L - 1.0, -0.16, -0.14, 3.42, 3.83, MAT.PAINT, 0xf4efe2);
    bx(0.8, 3.2, 1.5, 2.2, 0.12, 1.1, MAT.WOOD, 0x7a5a3a);
    const rows = [Sd * 0.5, Sd * 0.75];
    for (const s of rows) {
      if (s + 0.25 > Sd - T - 1.2) continue;
      bx(1.2, d - 0.8, s - 0.25, s + 0.25, 0.12, 1.7, MAT.WOOD, 0x8a7a68);
      bx(d + 0.8, L - 1.2, s - 0.25, s + 0.25, 0.12, 1.7, MAT.WOOD, 0x8a7a68);
    }
    const aisles = [(2.3 + rows[0] - 0.25) / 2, (rows[0] + rows[1]) / 2];
    const n = R.int(2, 3);
    for (let k = 0; k < n; k++) { const p = pt(R.range(1.4, L - 1.4), R.pick(aisles)); loot(p[0], 0.12, p[1], o.q || 0); }
    if (R.chance(0.4)) { const p = pt(L - 1.2, Sd - T - 0.6); chest(p[0], 0.12, p[1], sideRot(o.side)); }
    finishBuilding(x0, z0, x1, z1, H, 'shop', pt(d, -1.8));
  }

  // Big open hall with a mezzanine (warehouse / barn)
  function hallBig(x0, z0, x1, z1, o) {
    const F = frame(x0, z0, x1, z1, o.side, o.barn ? 0xe8e0d0 : 0x3b3f45), { L, bx, pt, lwall, swall } = F, Sd = F.S;
    const T = 0.3, H = o.barn ? 6.0 : 7.5, wm = o.wm, wc = o.wc, MZ = 4.0, MY = 3.5, N2 = 13, RUN2 = 4.3;
    const big = [];
    if (!o.barn) { const nd = L > 22 ? 2 : 1; for (let i = 1; i <= nd; i++) { const c = L * i / (nd + 1); big.push({ a: c - 2.25, b: c + 2.25, y0: 0, y1: 4.8 }); } }
    const strip = (a, b, avoid) => { const out = []; for (let c = a + 2.5; c < b - 2; c += 4) { const wa = c - 1, wb = c + 1; if (avoid.some(v => wb > v.a - 0.3 && wa < v.b + 0.3)) continue; out.push({ a: wa, b: wb, y0: H - 2.2, y1: H - 1.2 }); } return out; };
    lwall(0, L, 0, T, 0, H, big.concat(strip(0, L, big)), wm, wc, true);
    lwall(0, L, Sd - T, Sd, 0, H, strip(0, L, []), wm, wc, true);
    const endOps = o.barn ? [{ a: Sd / 2 - 2, b: Sd / 2 + 2, y0: 0, y1: 4.3 }] : [{ a: Sd * 0.3 - 0.7, b: Sd * 0.3 + 0.7, y0: 0, y1: 2.4 }];
    swall(T, Sd - T, 0, T, 0, H, endOps, wm, wc, true);
    swall(T, Sd - T, L - T, L, 0, H, endOps, wm, wc, true);
    for (const v of big) F.vx(v.a + 0.07, v.b - 0.07, 0.05, 0.25, 3.7, 4.73, MAT.METAL, 0x9aa1a8);
    bx(T, L - T, T, Sd - T, 0, 0.12, o.barn ? MAT.WOOD : MAT.CONCRETE, o.barn ? 0x8a6a48 : 0x9a968e);
    const ms = Sd - T - MZ;
    bx(T, L - T, ms, Sd - T, MY - 0.2, MY, MAT.WOOD, 0x8a6a48);
    for (let l = T + 3; l < L - T - 2; l += 6) bx(l - 0.15, l + 0.15, ms, ms + 0.3, 0.12, MY - 0.2, MAT.METAL, 0x5c6066);
    const la = L - T - 1.0 - RUN2, rise = (MY - 0.12) / N2, tr = RUN2 / N2;
    for (let i = 0; i < N2; i++) bx(la + i * tr, la + (i + 1) * tr, ms - 1.3, ms, 0, 0.12 + (i + 1) * rise, MAT.METAL, 0x6b6f75);
    bx(L - T - 1.0, L - T, ms - 1.3, ms, MY - 0.2, MY, MAT.WOOD, 0x8a6a48);
    bx(T, L - T - 1.0, ms, ms + 0.08, MY, MY + 1.0, MAT.TRIM, 0x3b3b3b);
    const doorZones = big.map(v => [v.a - 1.5, v.b + 1.5]);
    for (let l = T + 1.8; l < L - T - 1.8; l += 2.8) for (let s = 2.6; s < ms - 2.2; s += 2.8) {
      if (doorZones.some(z => l > z[0] && l < z[1]) || !R.chance(0.33)) continue;
      const hgt = R.int(1, 2), w = o.barn ? 1.2 : 1.3, col = o.barn ? 0xd9b65a : R.pick([0x9c7a4f, 0x8a6a45, 0xa88b5e]);
      for (let k = 0; k < hgt; k++) bx(l - w / 2, l + w / 2, s - w / 2, s + w / 2, 0.12 + k * w, 0.12 + (k + 1) * w, MAT.WOOD, col);
    }
    const nf = R.int(3, 5);
    for (let k = 0; k < nf; k++) { const p = pt(R.range(1.5, L - 1.5), R.range(1.2, 2.2)); loot(p[0], 0.12, p[1], 1); }
    for (let k = 0; k < 2; k++) { const p = pt(R.range(1.5, L - T - 2), R.range(ms + 1, Sd - T - 1)); loot(p[0], MY, p[1], 1); }
    for (let l = 4; l < L - 3; l += 7) { F.vx(l - 0.6, l + 0.6, ms / 2 - 0.2, ms / 2 + 0.2, H - 1.3, H - 1.22, MAT.LIGHT, 0xffffff); F.vx(l - 0.02, l + 0.02, ms / 2 - 0.02, ms / 2 + 0.02, H - 1.22, H, MAT.TRIM, 0x2a2e33); }
    if (R.chance(0.6)) { const p = pt(R.range(2, L - 4), Sd - T - 0.6); chest(p[0], MY, p[1], sideRot(o.side)); }
    if (o.barn) gable(F, H, o.rc, wc);
    else bx(0, L, 0, Sd, H, H + 0.3, MAT.METAL, o.rc || 0x6f747a);
    finishBuilding(x0, z0, x1, z1, H, o.barn ? 'barn' : 'warehouse', o.barn ? pt(-1.8, Sd / 2) : pt(big.length ? (big[0].a + big[0].b) / 2 : L / 2, -2));
  }

  const car = (x, z, alongX, c) => {
    const b = (l0, l1, w0, w1, y0, y1, m, col) => (alongX ? box(x + l0, y0, z + w0, x + l1, y1, z + w1, m, col) : box(x + w0, y0, z + l0, x + w1, y1, z + l1, m, col));
    const v = (l0, l1, w0, w1, y0, y1, m, col) => (alongX ? vis(x + l0, y0, z + w0, x + l1, y1, z + w1, m, col) : vis(x + w0, y0, z + l0, x + w1, y1, z + l1, m, col));
    b(-2.15, 2.15, -0.9, 0.9, 0.32, 1.12, MAT.PAINT, c);
    b(-1.15, 0.95, -0.78, 0.78, 1.12, 1.6, MAT.TRIM, 0x27323b);
    b(-1.05, 0.85, -0.8, 0.8, 1.6, 1.68, MAT.PAINT, c);
    for (let i = W.boxes.length - 3; i < W.boxes.length; i++) W.boxes[i].hid = 1; // drawn by the client car model
    W.cars.push({ x: r3(x), z: r3(z), a: alongX ? 1 : 0, c, v: Math.floor(ih(x, z) * 3) });
  };
  const container = (x, z, alongX, y, c) => {
    const l = 3.03, w = 1.22;
    if (alongX) box(x - l, y, z - w, x + l, y + 2.59, z + w, MAT.METAL, c); else box(x - w, y, z - l, x + w, y + 2.59, z + l, MAT.METAL, c);
  };
  const treeAt = (x, z, t, hs) => {
    const h = (t === 0 ? R.range(7, 12) : t === 1 ? R.range(6, 10) : R.range(8, 13)) * (hs || 1);
    const r = t === 0 ? h * R.range(0.28, 0.34) : t === 1 ? h * R.range(0.4, 0.5) : h * R.range(0.26, 0.32);
    W.trees.push({ x: r3(x), z: r3(z), h: r3(h), r: r3(r), t });
    cyl(x, z, t === 1 ? 0.42 : 0.32, 0, h * 0.55);
  };
  const scatter = (cx, cz, rad, count, fp, fn, tries) => {
    let made = 0;
    const lim = count * (tries || 14);
    for (let i = 0; i < lim && made < count; i++) {
      const x = cx + R.range(-rad, rad), z = cz + R.range(-rad, rad), dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz > rad * rad) continue;
      if (!occFree(x - fp, z - fp, x + fp, z + fp)) continue;
      fn(x, z);
      occMark(x - fp * 0.6, z - fp * 0.6, x + fp * 0.6, z + fp * 0.6);
      made++;
    }
    return made;
  };
  const lampsAround = (x0, z0, x1, z1) => { W.lamps.push({ x: r3(x0 + 1), z: r3(z0 + 1) }, { x: r3(x1 - 1), z: r3(z0 + 1) }, { x: r3(x0 + 1), z: r3(z1 - 1) }, { x: r3(x1 - 1), z: r3(z1 - 1) }); };
  const houseColors = () => (R.chance(0.35) ? { wm: MAT.BRICK, wc: R.pick(BRICKC) } : { wm: MAT.PLASTER, wc: R.pick(PLASTER) });
  // picket fence around a lot, open on the street side (thin hidden collider + visual pickets)
  const fence = (x0, z0, x1, z1, open) => {
    const white = ih(x0, z0, 3) < 0.55, pc = white ? 0xefebe2 : 0x9a7a55, H = 0.95;
    const run = (ax, a0, a1, c) => {
      const L = a1 - a0, seg = (p0, p1, y0, y1, w, m, col) => (ax === 'x' ? vis(p0, y0, c - w, p1, y1, c + w, m, col) : vis(c - w, y0, p0, c + w, y1, p1, m, col));
      if (ax === 'x') box(a0, 0, c - 0.05, a1, H, c + 0.05, MAT.WOOD, pc, true); else box(c - 0.05, 0, a0, c + 0.05, H, a1, MAT.WOOD, pc, true);
      for (const y of [0.3, 0.72]) seg(a0, a1, y, y + 0.08, 0.025, MAT.WOOD, pc);
      const np = Math.max(1, Math.round(L / 2.2));
      for (let k = 0; k <= np; k++) { const p = a0 + (k * L) / np; seg(Math.max(a0, p - 0.06), Math.min(a1, p + 0.06), 0, H + 0.1, 0.06, MAT.WOOD, pc); }
      const n = Math.round(L / 0.2);
      for (let k = 0; k < n; k++) { const p = a0 + ((k + 0.5) * L) / n; seg(p - 0.04, p + 0.04, 0.05, H - (k % 2) * 0.04, 0.045, MAT.WOOD, pc); }
    };
    if (open !== 'n') run('x', x0, x1, z0); if (open !== 's') run('x', x0, x1, z1);
    if (open !== 'w') run('z', z0 + 0.06, z1 - 0.06, x0); if (open !== 'e') run('z', z0 + 0.06, z1 - 0.06, x1);
  };
  const streetProps = (x0, z0, x1, z1, i, j, type) => {
    const B2 = (x1 - x0) / 2;
    // benches + bins along the north / south sidewalks
    for (const [zz, r] of [[z0 + 1.0, 0], [z1 - 1.0, 2]]) {
      const bxm = x0 + B2 - 4;
      box(bxm - 0.8, 0, zz - 0.28, bxm + 0.8, 0.85, zz + 0.28, MAT.WOOD, 0x7a5a3a, true);
      prop('bench', bxm, zz, r);
      cyl(x0 + B2 + 4, zz, 0.3, 0, 1.0); prop('bin', x0 + B2 + 4, zz, r);
    }
    cyl(x0 + 1.0, z0 + 6.5, 0.17, 0, 0.78); prop('hydrant', x0 + 1.0, z0 + 6.5, 1);
    cyl(x1 - 1.0, z1 - 6.5, 0.17, 0, 0.78); prop('hydrant', x1 - 1.0, z1 - 6.5, 3);
    for (const [px, pz, r] of [[x0 + 0.6, z0 + 3.6, 1], [x1 - 0.6, z1 - 3.6, 3], [x1 - 3.6, z0 + 0.6, 0], [x0 + 3.6, z1 - 0.6, 2]]) { cyl(px, pz, 0.13, 0, 4.7); prop('tlight', px, pz, r); }
    if ((i + j) % 2 === 0 && type !== 'park') {
      const zc = z0 + B2;
      box(x0 + 1.55, 0, zc - 1.6, x0 + 1.65, 2.3, zc + 1.6, MAT.METAL, 0x55595e, true);
      box(x0 + 0.2, 2.35, zc - 1.7, x0 + 1.8, 2.5, zc + 1.7, MAT.METAL, 0x55595e, true);
      prop('bus', x0 + 1.0, zc, 1);
    }
  };

  /* ---------------- cities ---------------- */
  const cityNames = R.shuffle(CITY_NAMES);
  const towerCity = R.int(0, 1);
  function city(cx0, cz0, name, withTower) {
    for (let i = 0; i <= NB; i++) {
      const z = cz0 + i * (B + S);
      road(cx0, z, cx0 + CS, z + S, 'x');
      for (let j = 0; j < NB; j++) { const x = cx0 + i * (B + S); road(x, cz0 + j * (B + S) + S, x + S, cz0 + (j + 1) * (B + S), 'z'); }
    }
    let types = R.shuffle(['apartments', 'apartments', 'houses', 'houses', 'shops', 'shops', 'park', 'warehouse', 'mixed']);
    if (withTower) { const k = types.indexOf('apartments'); types.splice(k, 1); types.splice(4, 0, 'tower'); }
    else if (types[4] === 'park' || types[4] === 'warehouse') { const t = types[4]; types[4] = types[0]; types[0] = t; }
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      const x0 = cx0 + S + i * (B + S), z0 = cz0 + S + j * (B + S), x1 = x0 + B, z1 = z0 + B, type = types[j * NB + i];
      box(x0, 0, z0, x1, 0.06, z1, MAT.PAVE, 0xb3aea5);
      lampsAround(x0, z0, x1, z1);
      streetProps(x0, z0, x1, z1, i, j, type);
      const ix0 = x0 + 2.5, iz0 = z0 + 2.5, ix1 = x1 - 2.5, iz1 = z1 - 2.5, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      if (type === 'apartments' || type === 'mixed') {
        const c = houseColors();
        hall(ix0 + 1, iz0 + 0.5, ix1 - 1, iz0 + 12.5, { side: 'n', floors: type === 'mixed' ? R.int(2, 3) : R.int(3, 4), wm: c.wm, wc: c.wc, roof: 'flat', rc: 0x77736d, access: true, type: 'apartment', q: 1, chestP: 0.08 });
        if (type === 'mixed') {
          for (const lx of [ix0 + 1, ix0 + 15.5]) { const hc = houseColors(); hall(lx, iz1 - 9.5, lx + 12, iz1 - 0.5, { side: 's', floors: R.int(1, 2), wm: hc.wm, wc: hc.wc, roof: 'gable', rc: R.pick(ROOFC), type: 'house', chestP: 0.15 }); }
        } else if (R.chance(0.65)) {
          const c2 = houseColors();
          hall(ix0 + 1, iz1 - 11.5, ix1 - 1, iz1 - 0.5, { side: 's', floors: R.int(2, 3), wm: c2.wm, wc: c2.wc, roof: 'flat', rc: 0x77736d, access: true, type: 'apartment', q: 1, chestP: 0.08 });
        } else { for (let k = 0; k < 3; k++) car(ix0 + 4 + k * 7, iz1 - 4, false, R.pick(CARC)); }
        W.bushes.push({ x: r3(ix0 + 3), z: r3(cz + 1), r: 1.4 }, { x: r3(ix1 - 3), z: r3(cz + 1), r: 1.3 });
      } else if (type === 'houses') {
        for (const [lx, lz, sd] of [[ix0, iz0, 'n'], [ix0 + 14.5, iz0, 'n'], [ix0, iz1 - 14.5, 's'], [ix0 + 14.5, iz1 - 14.5, 's']]) {
          box(lx + 0.3, 0.06, lz + 0.3, lx + 14.2, 0.07, lz + 14.2, MAT.GRASS, 0x6c9a48);
          fence(lx + 0.35, lz + 0.35, lx + 14.15, lz + 14.15, sd);
          const hc = houseColors(), hz0 = sd === 'n' ? lz + 1.5 : lz + 14.5 - 1.5 - 9;
          hall(lx + 1.75, hz0, lx + 12.75, hz0 + 9, { side: sd, floors: R.int(1, 2), wm: hc.wm, wc: hc.wc, roof: 'gable', rc: R.pick(ROOFC), type: 'house', chestP: 0.15 });
          const by = sd === 'n' ? lz + 12.6 : lz + 1.9;
          W.bushes.push({ x: r3(lx + R.range(2, 12)), z: r3(by), r: r3(R.range(1.1, 1.5)) });
        }
      } else if (type === 'shops') {
        shop(ix0 + 0.5, iz0 + 0.5, ix0 + 14, iz0 + 12.5, { side: 'n', ...houseColors() });
        shop(ix0 + 15, iz0 + 0.5, ix1 - 0.5, iz0 + 12.5, { side: 'n', ...houseColors() });
        vis(ix0, 0.06, iz0 + 15, ix1, 0.075, iz1, MAT.ASPHALT, 0x5e6064);
        for (let k = 0; k < 4; k++) if (R.chance(0.7)) car(ix0 + 3.5 + k * 7, iz0 + 21.5, false, R.pick(CARC));
        if (R.chance(0.6)) loot(cx + R.range(-8, 8), 0.075, iz0 + 16.5, 0);
      } else if (type === 'warehouse') {
        hallBig(ix0 + 0.5, iz0 + 1, ix1 - 0.5, iz0 + 17, { side: 'n', wm: MAT.METAL, wc: R.pick([0x7d8790, 0x8c7a66, 0x6a7d72]), rc: 0x60656b });
        for (let k = 0; k < 3; k++) if (R.chance(0.75)) container(ix0 + 4.5 + k * 9.5, iz1 - 4.5, true, 0.06, R.pick(CONTC));
        if (R.chance(0.6)) chest(ix0 + R.range(3, 25), 0.06, iz0 + 19.3, 0);
      } else if (type === 'park') {
        box(ix0, 0.06, iz0, ix1, 0.07, iz1, MAT.GRASS, 0x5f9442);
        vis(cx - 1.25, 0.07, iz0, cx + 1.25, 0.085, iz1, MAT.PAVE, 0xc9c0ad);
        vis(ix0, 0.07, cz - 1.25, ix1, 0.085, cz + 1.25, MAT.PAVE, 0xc9c0ad);
        cyl(cx, cz, 2.6, 0, 0.75); W.fountains.push({ x: r3(cx), z: r3(cz), r: 2.6 });
        for (const [qx, qz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const n = R.int(1, 3);
          for (let k = 0; k < n; k++) treeAt(cx + qx * R.range(5, 12), cz + qz * R.range(5, 12), R.chance(0.6) ? 1 : 2);
          W.bushes.push({ x: r3(cx + qx * R.range(3.5, 12.5)), z: r3(cz + qz * R.range(3.5, 12.5)), r: r3(R.range(1.1, 1.7)) });
          box(cx + qx * 4.2 - 0.9, 0.07, cz + qz * 2.2 - 0.25, cx + qx * 4.2 + 0.9, 0.5, cz + qz * 2.2 + 0.25, MAT.WOOD, 0x7a5a3a);
        }
        loot(cx + 4, 0.085, cz + 0.5, 0); loot(cx - 4, 0.085, cz - 0.5, 0);
        if (R.chance(0.5)) chest(cx + R.range(-1, 1), 0.085, cz + 6, 0);
      } else if (type === 'tower') {
        const sd = R.pick(['n', 's']);
        hall(cx - 9, cz - 7, cx + 9, cz + 7, { side: sd, floors: 6, wm: MAT.CONCRETE, wc: 0xa9b3bb, roof: 'flat', rc: 0x6d6d6d, access: true, type: 'tower', q: 2, chestP: 0.15, lootP: 0.7 });
        for (const [qx, qz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) W.bushes.push({ x: r3(cx + qx * 12), z: r3(cz + qz * 10.5), r: 1.3 });
        car(ix0 + 3, cz, false, R.pick(CARC));
      }
      if (R.chance(0.5)) car(x0 + R.range(6, B - 6), z0 - 2.4, true, R.pick(CARC));
      if (R.chance(0.4)) car(x0 - 2.4, z0 + R.range(6, B - 6), false, R.pick(CARC));
    }
    // zebra crossings at every intersection
    const zebra = (x0, z0, x1, z1, alongX) => {
      if (alongX) for (let z = z0 + 0.8; z < z1 - 0.6; z += 1.1) vis(x0, 0.03, z, x1, 0.038, z + 0.55, MAT.PAINT, 0xeeeae0, 1);
      else for (let x = x0 + 0.8; x < x1 - 0.6; x += 1.1) vis(x, 0.03, z0, x + 0.55, 0.038, z1, MAT.PAINT, 0xeeeae0, 1);
    };
    for (let i = 0; i <= NB; i++) for (let j = 0; j <= NB; j++) {
      const ix = cx0 + i * (B + S), iz = cz0 + j * (B + S);
      if (j < NB) zebra(ix, iz + S + 0.4, ix + S, iz + S + 3.2, false);
      if (j > 0) zebra(ix, iz - 3.2, ix + S, iz - 0.4, false);
      if (i < NB) zebra(ix + S + 0.4, iz, ix + S + 3.2, iz + S, true);
      if (i > 0) zebra(ix - 3.2, iz, ix - 0.4, iz + S, true);
    }
    // street trees along the sidewalks
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      if (types[j * NB + i] === 'park') continue;
      const x0 = cx0 + S + i * (B + S), z0 = cz0 + S + j * (B + S);
      for (const o of [8.5, 25.5]) {
        treeAt(x0 + o, z0 + 1.2, 2, 0.62); treeAt(x0 + o, z0 + B - 1.2, 2, 0.62);
        treeAt(x0 + 1.2, z0 + o, 2, 0.62); treeAt(x0 + B - 1.2, z0 + o, 2, 0.62);
      }
    }
    occMark(cx0 - 2, cz0 - 2, cx0 + CS + 2, cz0 + CS + 2);
    W.pois.push({ name, x: r3(cx0 + CS / 2), z: r3(cz0 + CS / 2), type: 'city' });
  }
  city(wcx0, wcz0, cityNames[0], towerCity === 0);
  city(ecx0, ecz0, cityNames[1], towerCity === 1);

  /* ---------------- village + gas station (north-west) ---------------- */
  {
    const vz = Math.round(R.range(85, Math.max(90, wcz0 - 70)));
    let made = 0;
    [[-1, -42], [1, -28], [-1, -14], [1, 0], [-1, 14], [1, 28], [-1, 42]].forEach(([sd, dz], k) => {
      const zc = vz + dz;
      if (k === 3) {
        const gx0 = WRX + 7, gz0 = zc - 9;
        if (!occFree(gx0, gz0 - 0.5, gx0 + 24.5, gz0 + 18.5) || nearRiver(gx0, gz0, gx0 + 24, gz0 + 19, 8)) return;
        box(gx0, 0, gz0, gx0 + 14, 0.06, gz0 + 18, MAT.PAVE, 0xa9a59d);
        for (const [px, pz] of [[2, 4], [12, 4], [2, 14], [12, 14]]) box(gx0 + px - 0.2, 0.06, gz0 + pz - 0.2, gx0 + px + 0.2, 4.6, gz0 + pz + 0.2, MAT.PAINT, 0xe6e6e6);
        box(gx0 + 0.5, 4.6, gz0 + 2.5, gx0 + 13.5, 5.0, gz0 + 15.5, MAT.PAINT, 0xeeeeee);
        vis(gx0 + 0.45, 4.65, gz0 + 2.45, gx0 + 13.55, 4.95, gz0 + 15.55, MAT.PAINT, 0xc0392b);
        box(gx0 + 6.5, 0.06, gz0 + 6, gx0 + 7.5, 1.6, gz0 + 6.6, MAT.PAINT, 0xc0392b);
        box(gx0 + 6.5, 0.06, gz0 + 11.4, gx0 + 7.5, 1.6, gz0 + 12, MAT.PAINT, 0xc0392b);
        car(gx0 + 4, gz0 + 9, false, R.pick(CARC));
        shop(gx0 + 14.5, gz0 + 2, gx0 + 24, gz0 + 15, { side: 'w', wm: MAT.PLASTER, wc: 0xece6da, aw: 0xc0392b });
        loot(gx0 + 10, 0.06, gz0 + 9, 0);
        made++;
        return;
      }
      const hx0 = sd < 0 ? WRX - 7 - 9 : WRX + 7, hz0 = zc - 5.5;
      if (!occFree(hx0 - 0.5, hz0 - 0.5, hx0 + 9.5, hz0 + 11.5) || nearRiver(hx0, hz0, hx0 + 9, hz0 + 11, 8)) return;
      const hc = houseColors();
      box(hx0 - 1.5, 0, hz0 - 1.5, hx0 + 10.5, 0.05, hz0 + 12.5, MAT.GRASS, 0x6c9a48);
      fence(hx0 - 1.45, hz0 - 1.45, hx0 + 10.45, hz0 + 12.45, sd < 0 ? 'e' : 'w');
      hall(hx0, hz0, hx0 + 9, hz0 + 11, { side: sd < 0 ? 'e' : 'w', floors: R.int(1, 2), wm: hc.wm, wc: hc.wc, roof: 'gable', rc: R.pick(ROOFC), type: 'house', chestP: 0.18 });
      W.bushes.push({ x: r3(sd < 0 ? hx0 - 0.6 : hx0 + 9.6), z: r3(zc + R.range(-4, 4)), r: 1.3 });
      made++;
    });
    if (made) W.pois.push({ name: 'Brookside', x: WRX, z: vz, type: 'village' });
  }

  /* ---------------- farm (north-east) ---------------- */
  {
    const fz = Math.round(R.range(80, Math.max(90, ecz0 - 80)));
    const sd = R.chance(0.5) ? 1 : -1;
    const bxx = sd > 0 ? ERX + 8 : ERX - 8 - 16;
    if (occFree(bxx - 1, fz - 13, bxx + 17, fz + 13) && !nearRiver(bxx, fz - 12, bxx + 16, fz + 12, 8)) {
      hallBig(bxx, fz - 12, bxx + 16, fz + 12, { side: sd > 0 ? 'w' : 'e', barn: true, wm: MAT.WOOD, wc: 0x9e3b2c, rc: 0x5a4a3a });
      const sx = sd > 0 ? bxx + 22 : bxx - 6;
      if (occFree(sx - 4, fz - 4, sx + 4, fz + 4)) { cyl(sx, fz, 3.2, 0, 14); W.silos.push({ x: r3(sx), z: r3(fz), r: 3.2, h: 14 }); occMark(sx - 4, fz - 4, sx + 4, fz + 4); }
    }
    const hx0 = sd > 0 ? ERX - 7 - 9 : ERX + 7, hz0 = fz + 18;
    if (occFree(hx0 - 0.5, hz0 - 0.5, hx0 + 9.5, hz0 + 12.5) && !nearRiver(hx0, hz0, hx0 + 9, hz0 + 12, 8)) hall(hx0, hz0, hx0 + 9, hz0 + 12, { side: sd > 0 ? 'e' : 'w', floors: 2, wm: MAT.PLASTER, wc: 0xece3cf, roof: 'gable', rc: 0x6a3c2c, type: 'house', chestP: 0.25 });
    for (let k = 0; k < 4; k++) {
      const w = R.range(26, 38), d = R.range(18, 26);
      const x0 = sd > 0 ? ERX + 8 + R.range(-6, 30) + (k % 2) * 34 : ERX - 8 - w - R.range(-6, 30) - (k % 2) * 34;
      const z0 = fz - 60 + Math.floor(k / 2) * 30 + (k < 2 ? 0 : 60) + R.range(-4, 4);
      if (!occFree(x0 - 1, z0 - 1, x0 + w + 1, z0 + d + 1) || nearRiver(x0, z0, x0 + w, z0 + d, 4)) continue;
      vis(x0, 0, z0, x0 + w, 0.02, z0 + d, MAT.DIRT, 0x6e5235, 1);
      for (let x = x0 + 0.8; x < x0 + w - 0.4; x += 1.3) vis(x - 0.24, 0.02, z0 + 0.6, x + 0.24, R.range(0.9, 1.05), z0 + d - 0.6, MAT.CROP, 0xd8b24a, 1);
      W.fields.push({ x0: r3(x0), z0: r3(z0), x1: r3(x0 + w), z1: r3(z0 + d) });
      occMark(x0, z0, x0 + w, z0 + d);
      if (R.chance(0.5)) loot(x0 + w / 2, 0.02, z0 + d / 2, 0);
    }
    W.pois.push({ name: 'Foxglove Farm', x: ERX, z: fz, type: 'farm' });
  }

  /* ---------------- dockyard (south-east) ---------------- */
  {
    const dz0 = dockZ0 + 1, dz1 = SIZE - 26;
    const dx0 = clamp(ERX - 60, 455, SIZE - 150), dx1 = Math.min(dx0 + 120, SIZE - 26);
    if (dz1 - dz0 > 50 && occFree(dx0, dz0 + 2, dx1, dz1)) {
      box(dx0, 0, dz0, dx1, 0.06, dz1, MAT.CONCRETE, 0x8f8c86);
      hallBig(dx0 + 6, dz0 + 4, dx0 + 34, dz0 + 20, { side: 'n', wm: MAT.METAL, wc: 0x7d8790, rc: 0x5f646a });
      hallBig(dx0 + 42, dz0 + 4, dx0 + 70, dz0 + 20, { side: 'n', wm: MAT.METAL, wc: 0x8c7a66, rc: 0x5f646a });
      for (let row = 0; row < 3; row++) for (let k = 0; k < 6; k++) {
        if (!R.chance(0.75)) continue;
        const x = dx0 + 10 + k * 8.5, z = dz0 + 30 + row * 7;
        if (x > dx1 - 8 || z > dz1 - 4) continue;
        const c = R.pick(CONTC);
        container(x, z, true, 0.06, c);
        if (R.chance(0.35)) container(x, z, true, 2.65, R.pick(CONTC));
      }
      const crx = Math.min(dx0 + 85, dx1 - 12), crz = dz1 - 10;
      for (const [ox, oz] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) box(crx + ox - 0.45, 0.06, crz + oz - 0.45, crx + ox + 0.45, 20, crz + oz + 0.45, MAT.PAINT, 0xe0a72e);
      box(crx - 5.5, 20, crz - 5, crx + 5.5, 21.2, crz + 5, MAT.PAINT, 0xe0a72e);
      W.cranes.push({ x: r3(crx), z: r3(crz) });
      for (let k = 0; k < 6; k++) loot(dx0 + R.range(8, 70), 0.06, dz0 + R.range(26, 48), 1);
      chest(dx0 + R.range(10, 60), 0.06, dz0 + 26, 0);
      occMark(dx0, dz0, dx1, dz1);
      W.pois.push({ name: 'Saltwater Docks', x: r3((dx0 + dx1) / 2), z: r3((dz0 + dz1) / 2), type: 'docks' });
    }
  }

  /* ---------------- forest cabins (south-west) ---------------- */
  const forestZ = Math.round(R.range(Math.max(wcz0 + CS + 70, 560), 640));
  {
    [-38, 0, 38].forEach((dz, k) => {
      const sd = k % 2 ? 1 : -1, hx0 = sd < 0 ? WRX - 7 - 7 : WRX + 7, hz0 = forestZ + dz - 4.5;
      if (!occFree(hx0 - 0.5, hz0 - 0.5, hx0 + 7.5, hz0 + 9.5) || nearRiver(hx0, hz0, hx0 + 7, hz0 + 9, 8)) return;
      hall(hx0, hz0, hx0 + 7, hz0 + 9, { side: sd < 0 ? 'e' : 'w', floors: 1, wm: MAT.WOOD, wc: R.pick([0x7a5638, 0x6b4a30, 0x8a6440]), roof: 'gable', rc: 0x4a3a2c, type: 'cabin', chestP: 0.3, lootP: 0.8, fc: 0x8a6a48 });
    });
    W.pois.push({ name: 'Pinewood', x: WRX, z: forestZ, type: 'forest' });
  }

  /* ---------------- riverside hamlets at the footbridges ---------------- */
  [[fb1, 'Millbrook'], [fb2, 'Willow Ford']].forEach(([fz, name]) => {
    const rx = riverX(W, fz);
    let made = 0;
    for (const sd of [-1, 1]) for (const dz of [-16, 6]) {
      const hx0 = sd < 0 ? rx - W.river.hw - 14 - 9 : rx + W.river.hw + 14, hz0 = fz + dz;
      if (!occFree(hx0 - 1, hz0 - 1, hx0 + 10, hz0 + 12) || nearRiver(hx0, hz0, hx0 + 9, hz0 + 11, 7)) continue;
      const hc = houseColors();
      hall(hx0, hz0, hx0 + 9, hz0 + 11, { side: sd < 0 ? 'e' : 'w', floors: R.int(1, 2), wm: hc.wm, wc: hc.wc, roof: 'gable', rc: R.pick(ROOFC), type: 'house', chestP: 0.2 });
      made++;
    }
    if (made) W.pois.push({ name, x: r3(rx), z: fz, type: 'hamlet' });
  });

  /* ---------------- lone houses & cabins ---------------- */
  for (let k = 0, made = 0; k < 400 && made < 9; k++) {
    const cabin = R.chance(0.4), w = cabin ? 7 : 9, l = cabin ? 9 : 11, x0 = R.range(30, SIZE - 40), z0 = R.range(30, SIZE - 40), sd = R.pick(['n', 's', 'e', 'w']);
    const fx1 = sd === 'n' || sd === 's' ? x0 + l : x0 + w, fz1 = sd === 'n' || sd === 's' ? z0 + w : z0 + l;
    if (!occFree(x0 - 4, z0 - 4, fx1 + 4, fz1 + 4) || nearRiver(x0, z0, fx1, fz1, 10)) continue;
    const hc = cabin ? { wm: MAT.WOOD, wc: R.pick([0x7a5638, 0x6b4a30]) } : houseColors();
    hall(x0, z0, fx1, fz1, { side: sd, floors: cabin ? 1 : R.int(1, 2), wm: hc.wm, wc: hc.wc, roof: 'gable', rc: R.pick(ROOFC), type: cabin ? 'cabin' : 'house', chestP: 0.3, lootP: 0.8 });
    made++;
  }

  /* ---------------- nature ---------------- */
  scatter(WRX - 60 < 120 ? 130 : WRX - 60, forestZ, 115, 300, 1.6, (x, z) => treeAt(x, z, R.chance(0.7) ? 0 : 1));
  scatter(WRX - 60 < 120 ? 130 : WRX - 60, forestZ, 110, 40, 1.8, (x, z) => W.bushes.push({ x: r3(x), z: r3(z), r: r3(R.range(1.1, 1.8)) }));
  for (let c = 0; c < 70; c++) {
    const cx = R.range(40, SIZE - 40), cz = R.range(40, SIZE - 40);
    if (!occFree(cx - 3, cz - 3, cx + 3, cz + 3)) continue;
    const t = R.chance(0.45) ? 0 : R.chance(0.6) ? 1 : 2;
    scatter(cx, cz, R.range(14, 26), R.int(5, 13), 1.6, (x, z) => treeAt(x, z, R.chance(0.8) ? t : R.int(0, 2)));
  }
  scatter(SIZE / 2, SIZE / 2, SIZE * 0.7, 140, 1.6, (x, z) => treeAt(x, z, R.int(0, 2)));
  scatter(SIZE / 2, SIZE / 2, SIZE * 0.7, 120, 2.6, (x, z) => { const r = R.range(0.7, 2.3); W.rocks.push({ x: r3(x), z: r3(z), r: r3(r), h: r3(r * R.range(0.7, 1.2)) }); cyl(x, z, r * 0.82, 0, r * R.range(0.7, 1.2) * 0.9); });
  scatter(SIZE / 2, SIZE / 2, SIZE * 0.7, 380, 1.6, (x, z) => W.bushes.push({ x: r3(x), z: r3(z), r: r3(R.range(1.0, 1.8)) }));
  scatter(SIZE / 2, SIZE / 2, SIZE * 0.7, 115, 1.0, (x, z) => loot(x, 0, z, 0));
  scatter(SIZE / 2, SIZE / 2, SIZE * 0.7, 14, 1.5, (x, z) => chest(x, 0, z, R.int(0, 3)));

  /* ---------------- terrain: rolling hills in the wild, flat near anything built ---------------- */
  {
    const FN = SIZE / 2, flat = new Uint8Array(FN * FN); // 2 m cells
    const fm = (x0, z0, x1, z1) => {
      const i0 = Math.max(0, Math.floor(x0 / 2)), i1 = Math.min(FN - 1, Math.floor(x1 / 2)), j0 = Math.max(0, Math.floor(z0 / 2)), j1 = Math.min(FN - 1, Math.floor(z1 / 2));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) flat[j * FN + i] = 1;
    };
    for (const b of W.boxes) fm(b.x0 - 1, b.z0 - 1, b.x1 + 1, b.z1 + 1);
    for (const v of W.vis) if (v.y0 < 0.3) fm(v.x0 - 1, v.z0 - 1, v.x1 + 1, v.z1 + 1);
    for (const r of W.roads) fm(r.x0 - 2, r.z0 - 2, r.x1 + 2, r.z1 + 2);
    for (const f of W.fields) fm(f.x0 - 2, f.z0 - 2, f.x1 + 2, f.z1 + 2);
    for (const c of W.cyls) if (c.r > 2) fm(c.x - c.r - 2, c.z - c.r - 2, c.x + c.r + 2, c.z + c.r + 2);
    for (const d of W.doors) fm(d.x - 3, d.z - 3, d.x + 3, d.z + 3);
    for (let j = 0; j < FN; j++) { const z = j * 2 + 1, rx = riverX(W, z); fm(rx - W.river.hw - 6, z - 1, rx + W.river.hw + 6, z + 1); }
    fm(0, 0, SIZE, 36); fm(0, SIZE - 36, SIZE, SIZE); fm(0, 0, 36, SIZE); fm(SIZE - 36, 0, SIZE, SIZE);
    // chamfer distance (3 / 4 weights) to the nearest flat cell
    const D = new Int32Array(FN * FN);
    for (let i = 0; i < D.length; i++) D[i] = flat[i] ? 0 : 1000000;
    for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) {
      const k = j * FN + i; let d = D[k];
      if (i > 0) d = Math.min(d, D[k - 1] + 3);
      if (j > 0) { d = Math.min(d, D[k - FN] + 3); if (i > 0) d = Math.min(d, D[k - FN - 1] + 4); if (i < FN - 1) d = Math.min(d, D[k - FN + 1] + 4); }
      D[k] = d;
    }
    for (let j = FN - 1; j >= 0; j--) for (let i = FN - 1; i >= 0; i--) {
      const k = j * FN + i; let d = D[k];
      if (i < FN - 1) d = Math.min(d, D[k + 1] + 3);
      if (j < FN - 1) { d = Math.min(d, D[k + FN] + 3); if (i < FN - 1) d = Math.min(d, D[k + FN + 1] + 4); if (i > 0) d = Math.min(d, D[k + FN - 1] + 4); }
      D[k] = d;
    }
    // value noise from an integer lattice hash (bit-exact on every engine)
    const hsh = (ix, iz, o) => { let h = Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ Math.imul(o + (seed | 0), 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    const vn = (x, z, cell, o) => {
      const fx = x / cell, fz = z / cell, ix = Math.floor(fx), iz = Math.floor(fz);
      let u = fx - ix, v = fz - iz; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const a = hsh(ix, iz, o), b = hsh(ix + 1, iz, o), c = hsh(ix, iz + 1, o), d = hsh(ix + 1, iz + 1, o);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    const HV = HN + 1, H = new Float32Array(HV * HV);
    let hmax = 0, hsum = 0;
    for (let j = 0; j <= HN; j++) for (let i = 0; i <= HN; i++) {
      const x = i * HC, z = j * HC, fi = Math.min(FN - 1, Math.floor(x / 2)), fj = Math.min(FN - 1, Math.floor(z / 2));
      let m = (D[fj * FN + fi] * 2 / 3 - 6) / 26;
      if (m <= 0) continue;
      if (m > 1) m = 1;
      m = m * m * (3 - 2 * m);
      let n = (vn(x, z, 110, 1) * 0.62 + vn(x, z, 46, 2) * 0.3 + vn(x, z, 19, 3) * 0.08 - 0.36) / 0.64;
      if (n <= 0) continue;
      const v = Math.round(m * n * n * 19 * 100) / 100;
      H[j * HV + i] = v;
      if (v > hmax) hmax = v;
      hsum = (hsum + Math.round(v * 100) * ((i + j * 7) % 13 + 1)) % 1000003;
    }
    W.hgt = H; W.hmax = hmax; W.hsum = hsum;
    for (const c of W.cyls) { const h = terrainH(W, c.x, c.z); if (h > 0.005) { c.y0 = r3(c.y0 + h); c.y1 = r3(c.y1 + h); } }
    for (const it of W.items) if (it.y < 0.01) { const h = terrainH(W, it.x, it.z); if (h > 0.005) it.y = r3(h); }
    for (const c of W.chests) if (c.y < 0.01) { const h = terrainH(W, c.x, c.z); if (h > 0.005) c.y = r3(h); }
  }

  /* ---------------- finalize: collision grid (+ nav) ---------------- */
  W.colliders = [];
  for (const b of W.boxes) { b.i = W.colliders.length; W.colliders.push(b); }
  for (const c of W.cyls) { c.i = W.colliders.length; W.colliders.push(c); }
  W.grid = new Array(GN * GN);
  for (let i = 0; i < W.grid.length; i++) W.grid[i] = [];
  const ins = (o, x0, z0, x1, z1) => {
    const i0 = Math.max(0, Math.floor(x0 / CELL)), i1 = Math.min(GN - 1, Math.floor(x1 / CELL));
    const j0 = Math.max(0, Math.floor(z0 / CELL)), j1 = Math.min(GN - 1, Math.floor(z1 / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) W.grid[j * GN + i].push(o);
  };
  for (const b of W.boxes) ins(b, b.x0, b.z0, b.x1, b.z1);
  for (const c of W.cyls) ins(c, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r);
  let sum = 0;
  for (let i = 0; i < W.boxes.length; i++) { const b = W.boxes[i]; sum = (sum + (b.x0 + b.y0 * 3 + b.z0 * 7 + b.x1 * 11 + b.y1 * 13 + b.z1 * 17) * ((i % 7) + 1)) % 1000003; }
  W.checksum = W.boxes.length + ':' + W.items.length + ':' + sum.toFixed(3) + ':' + W.hsum;
  if (opts.nav) buildNav(W);
  return W;
}

/* =====================================================================
   INTERACTION HELPERS (shared with client for prompts)
   ===================================================================== */
export function findInteract(items, chests, x, y, z) {
  let best = null, bd = 2.6 * 2.6;
  for (const c of chests) {
    if (c.open || Math.abs(c.y - y) > 1.6) continue;
    const dx = c.x - x, dz = c.z - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = c; }
  }
  if (best) return best;
  bd = 2.2 * 2.2;
  for (const it of items) {
    if (it.kind !== 'w' || Math.abs(it.y - y) > 1.6) continue;
    const dx = it.x - x, dz = it.z - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}
const wScore = w => (w ? WSCORE[w.k] + w.r * 0.7 : 0);
export function spreadDir(dx, dy, dz, sp, rnd = Math.random) {
  if (sp <= 0) return [dx, dy, dz];
  let ux, uy, uz;
  if (Math.abs(dy) < 0.95) { ux = -dz; uy = 0; uz = dx; } else { ux = 1; uy = 0; uz = 0; }
  let l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  const rad = Math.tan(sp) * Math.sqrt(rnd()), a = rnd() * Math.PI * 2, ca = Math.cos(a) * rad, sa = Math.sin(a) * rad;
  let x = dx + ux * ca + vx * sa, y = dy + uy * ca + vy * sa, z = dz + uz * ca + vz * sa;
  l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/* =====================================================================
   MATCH (authoritative game state)
   ===================================================================== */
const DIFF = { easy: { skill: [0.15, 0.45], react: 1.5 }, normal: { skill: [0.35, 0.75], react: 1.0 }, hard: { skill: [0.65, 0.95], react: 0.65 } };
const rand = (a, b) => a + Math.random() * (b - a);

export class Match {
  constructor(world, opts) {
    this.W = world;
    this.opts = opts;
    this.tick = 0; this.time = 0;
    this.fighters = []; this.byId = new Map();
    this.items = new Map(); for (const it of world.items) this.items.set(it.id, Object.assign({}, it));
    this.chests = new Map(); for (const c of world.chests) this.chests.set(c.id, Object.assign({ open: false }, c));
    this.nextItem = 1000000; this.nextChest = 500000; this.nextDrop = 1;
    this.events = []; this.drops = [];
    this.over = false; this.winner = 0; this.results = null; this.pathBudget = 3;
    this.zone = { x: SIZE / 2, z: SIZE / 2, r: ZONE_R0, fx: 0, fz: 0, fr: 0, tx: 0, tz: 0, tr: 0, phase: 0, state: 'wait', t: 0, dps: 1 };
    this.newZone();
    this.plane = this.makePlane();
    this.diff = DIFF[opts.difficulty] || DIFF.normal;
    for (const p of opts.roster) this.addFighter(p);
    this.planBots();
    this.buildShared();
  }
  emit(e) { this.events.push(e); }
  addFighter(p) {
    const P = this.plane;
    const f = {
      id: p.id, name: p.name, isBot: !!p.isBot, color: p.color,
      x: P.x0, y: PLANE_ALT, z: P.z0, vx: 0, vy: 0, vz: 0, onGround: false,
      state: 'plane', crouch: false, sprint: false, ads: false, healing: false, yaw: 0, pitch: 0,
      hp: MAX_HP, sh: 0, alive: true, place: 0, inZone: true,
      slots: [null, null, null], cur: 0,
      ammo: { light: 0, shells: 0, medium: 0, heavy: 0 }, meds: { bandage: 0, medkit: 0, shield: 0 },
      cd: 0, reloadT: 0, reloadMax: 0, healT: 0, healMax: 0, healK: null,
      kills: 0, dmg: 0, lastFire: -99, hidden: false, landT: 0, lastHitBy: 0, lastHitT: -99,
      queue: [], ack: 0, left: false, idle: 0,
      hx: new Float32Array(HIST), hy: new Float32Array(HIST), hz: new Float32Array(HIST), hc: new Uint8Array(HIST),
      ai: p.isBot ? this.makeAI() : null,
    };
    this.fighters.push(f); this.byId.set(f.id, f);
    return f;
  }
  makeAI() {
    const d = this.diff, skill = rand(d.skill[0], d.skill[1]);
    return {
      skill, spreadMul: 1.45 - skill * 0.55, aggro: rand(0.5, 1), lootPhase: rand(20, 45),
      think: rand(0, 0.3), target: 0, react: 0, los: false, loot: null,
      strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0, retreatT: 0, burst: 0, pause: 0,
      path: null, pi: 0, pgx: -999, pgz: -999, repathT: 0, wx: 0, wz: 0, wanderT: 0,
      yaw: 0, pitch: 0, seed: rand(0, 100), checkT: 0.6, lastX: 0, lastZ: 0, detourT: 0, detourA: 0, jumpCd: 0,
      landX: SIZE / 2, landZ: SIZE / 2, jumpT: 0.5, crouchy: Math.random() < 0.4, camp: 0,
    };
  }
  makePlane() {
    const a = Math.random() * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a), off = (Math.random() - 0.5) * 300;
    const cx = SIZE / 2 - dz * off, cz = SIZE / 2 + dx * off, half = 780;
    const P = { x0: cx - dx * half, z0: cz - dz * half, x1: cx + dx * half, z1: cz + dz * half, dx, dz, t: 0, dur: (2 * half) / PLANE_SPEED, x: 0, z: 0, tIn: 1, tOut: 0, done: false };
    for (let i = 0; i <= 600; i++) {
      const t = i / 600, x = P.x0 + (P.x1 - P.x0) * t, z = P.z0 + (P.z1 - P.z0) * t;
      if (x > 40 && z > 40 && x < SIZE - 40 && z < SIZE - 40) { if (t < P.tIn) P.tIn = t; if (t > P.tOut) P.tOut = t; }
    }
    P.x = P.x0; P.z = P.z0;
    return P;
  }
  planBots() {
    const P = this.plane, W = this.W, vx = P.x1 - P.x0, vz = P.z1 - P.z0, L2 = vx * vx + vz * vz;
    for (const f of this.fighters) {
      if (!f.isBot) continue;
      let best = null;
      for (let k = 0; k < 40 && !best; k++) {
        let tx, tz;
        if (Math.random() < 0.7 && W.doors.length) { const d = W.doors[Math.floor(Math.random() * W.doors.length)]; tx = d.x + rand(-5, 5); tz = d.z + rand(-5, 5); }
        else { tx = rand(40, SIZE - 40); tz = rand(40, SIZE - 40); }
        if (!outdoorFree(W, tx, tz)) continue;
        const u = clamp(((tx - P.x0) * vx + (tz - P.z0) * vz) / L2, P.tIn, P.tOut);
        if (Math.hypot(tx - (P.x0 + vx * u), tz - (P.z0 + vz * u)) > 165) continue;
        best = { tx, tz, u: clamp(u + rand(-0.015, 0.01), P.tIn, P.tOut) };
      }
      if (!best) { const u = rand(P.tIn, P.tOut); best = { tx: P.x0 + vx * u, tz: P.z0 + vz * u, u }; }
      f.ai.landX = best.tx; f.ai.landZ = best.tz; f.ai.jumpT = best.u;
    }
  }
  aliveCount() { let n = 0; for (const f of this.fighters) if (f.alive) n++; return n; }
  isArmed(f) { for (const w of f.slots) if (w && (w.mag > 0 || f.ammo[WEAPONS[w.k].ammo] > 0)) return true; return false; }
  queueInput(id, inp) { const f = this.byId.get(id); if (!f || f.isBot) return; f.queue.push(inp); if (f.queue.length > 30) f.queue.splice(0, f.queue.length - 30); }

  step() {
    this.events = [];
    this.tick++; this.time += DT; this.pathBudget = 3;
    const P = this.plane;
    if (!P.done) { P.t += DT / P.dur; P.x = P.x0 + (P.x1 - P.x0) * P.t; P.z = P.z0 + (P.z1 - P.z0) * P.t; if (P.t >= 1) P.done = true; }
    for (const f of this.fighters) {
      if (!f.alive) continue;
      if (f.cd > 0) f.cd -= DT;
      if (f.reloadT > 0) { f.reloadT -= DT; if (f.reloadT <= 0) { f.reloadT = 0; this.finishReload(f); } }
      if (f.healT > 0) { f.healT -= DT; if (f.healT <= 0) { f.healT = 0; this.finishHeal(f); } }
      f.healing = f.healT > 0;
      if (f.state === 'plane') { f.x = P.x; f.z = P.z; f.y = PLANE_ALT; if (P.t >= P.tOut) this.jumpOut(f); }
    }
    for (const f of this.fighters) {
      if (!f.alive) { f.queue.length = 0; continue; }
      if (f.isBot) this.applyInput(f, this.botInput(f));
      else {
        let n = 0;
        while (f.queue.length && n < 4 && f.alive) { this.applyInput(f, f.queue.shift()); n++; }
        // a player whose inputs stopped (tabbed out / lag spike) still obeys gravity
        if (n) f.idle = 0;
        else if (++f.idle > 15 && f.alive && f.state !== 'plane') this.applyInput(f, { seq: 0, mx: 0, mz: 0, yaw: f.yaw, pitch: f.pitch, b: 0, act: null });
      }
    }
    const k = this.tick % HIST;
    for (const f of this.fighters) {
      f.hx[k] = f.x; f.hy[k] = f.y; f.hz[k] = f.z; f.hc[k] = f.crouch ? 1 : 0;
      if (!f.alive) continue;
      if (f.state === 'ground') { this.autoPickup(f); f.hidden = f.crouch && this.time - f.lastFire > 1.5 && inCover(this.W, f.x, f.z); }
      else f.hidden = false;
    }
    this.updateZone();
    this.updateDrops();
    this.buildShared();
  }
  applyInput(f, inp) {
    if (inp.seq) f.ack = inp.seq;
    if (inp.act) this.doAction(f, inp.act);
    if (!f.alive) return;
    if (f.state === 'plane') { f.yaw = +inp.yaw || 0; f.pitch = +inp.pitch || 0; return; }
    const prev = f.state;
    moveFighter(this.W, f, inp, DT);
    if (prev !== 'ground' && f.state === 'ground') { f.landT = this.time; this.emit({ e: 'land', s: f.id }); }
    if ((inp.b & 1) && f.state === 'ground') this.tryFire(f, inp);
  }
  doAction(f, act) {
    if (!act || !f.alive) return;
    switch (act.a) {
      case 'j': if (f.state === 'plane' && this.plane.t >= this.plane.tIn) this.jumpOut(f); break;
      case 'g': if (f.state === 'sky') f.state = 'glide'; break;
      case 'r': this.startReload(f); break;
      case 'e': this.interact(f); break;
      case 's': this.switchSlot(f, act.v | 0); break;
      case 'h': this.startHeal(f, String(act.v)); break;
    }
  }
  jumpOut(f) {
    const P = this.plane;
    f.state = 'sky'; f.x = P.x; f.z = P.z; f.y = PLANE_ALT - 3;
    f.vx = P.dx * 8; f.vz = P.dz * 8; f.vy = -SKY_FALL;
    this.emit({ e: 'jump', s: f.id });
  }
  startReload(f) {
    const w = f.slots[f.cur];
    if (!w || f.reloadT > 0 || f.state !== 'ground') return;
    const Wp = WEAPONS[w.k];
    if (w.mag >= Wp.mag || f.ammo[Wp.ammo] <= 0) return;
    f.healT = 0; f.healK = null;
    f.reloadT = f.reloadMax = Wp.reload / (1 + w.r * 0.06);
    this.emit({ e: 'rl', s: f.id, k: w.k });
  }
  finishReload(f) {
    const w = f.slots[f.cur]; if (!w) return;
    const Wp = WEAPONS[w.k], n = Math.min(Wp.mag - w.mag, f.ammo[Wp.ammo]);
    w.mag += n; f.ammo[Wp.ammo] -= n;
  }
  startHeal(f, k) {
    if (f.state !== 'ground' || f.healT > 0) return;
    if (k === 'auto') {
      k = f.hp < 50 && f.meds.medkit ? 'medkit' : f.sh < MAX_SH && f.meds.shield ? 'shield' : f.hp < 75 && f.meds.bandage ? 'bandage' : f.hp < MAX_HP && f.meds.medkit ? 'medkit' : null;
      if (!k) return;
    }
    if (!MEDS[k] || f.meds[k] <= 0) return;
    if (k === 'shield' && f.sh >= MAX_SH) return;
    if (k === 'bandage' && f.hp >= 75) return;
    if (k === 'medkit' && f.hp >= MAX_HP) return;
    f.reloadT = 0; f.healK = k; f.healT = f.healMax = MEDS[k].time; f.healing = true;
    this.emit({ e: 'heal', s: f.id, k });
  }
  finishHeal(f) {
    const k = f.healK; f.healK = null;
    if (!k || f.meds[k] <= 0) return;
    f.meds[k]--;
    if (k === 'bandage') f.hp = Math.min(75, f.hp + 15);
    else if (k === 'medkit') f.hp = MAX_HP;
    else f.sh = Math.min(MAX_SH, f.sh + 50);
    this.emit({ e: 'healed', to: f.id, k });
  }
  switchSlot(f, i) {
    if (i < 0 || i > 2 || i === f.cur) return;
    f.cur = i; f.reloadT = 0; f.healT = 0; f.healK = null; f.cd = Math.max(f.cd, 0.3);
  }
  spawnItem(base, x, y, z) {
    const it = Object.assign({}, base, { id: this.nextItem++, x: r3(x), y: r3(y), z: r3(z) });
    this.items.set(it.id, it);
    this.emit({ e: 'iadd', it });
    return it;
  }
  removeItem(id) { if (this.items.delete(id)) this.emit({ e: 'idel', id }); }
  interact(f) {
    if (f.state !== 'ground') return;
    const t = findInteract(this.items.values(), this.chests.values(), f.x, f.y, f.z);
    if (!t) return;
    if (t.isChest) this.openChest(t, f); else this.takeWeapon(f, t);
  }
  openChest(c, f) {
    if (c.open) return;
    c.open = true;
    this.emit({ e: 'copen', id: c.id, s: f.id });
    const list = c.supply ? ['w', 's', 'm', 'a'] : ['w', 'heal', Math.random() < 0.5 ? 'a' : 'heal'];
    const base = Math.atan2(f.z - c.z, f.x - c.x);
    list.forEach((kind, i) => {
      const a = base + (i - (list.length - 1) / 2) * 0.7;
      let x = c.x + Math.cos(a) * 1.3, z = c.z + Math.sin(a) * 1.3;
      if (pointBlocked(this.W, x, c.y + 0.4, z)) { x = f.x + rand(-0.3, 0.3); z = f.z + rand(-0.3, 0.3); }
      this.spawnLoot(x, c.y, z, c.supply ? 3 : 1, kind);
    });
  }
  spawnLoot(x, y, z, q, kind) {
    if (kind === 'heal') { const r = Math.random(); kind = r < 0.45 ? 'b' : r < 0.7 ? 'm' : 's'; }
    if (kind === 'w') {
      const r = Math.random(), k = r < 0.27 ? 'smg' : r < 0.52 ? 'shotgun' : r < 0.82 ? 'rifle' : 'sniper';
      const w = [40, 28, 18, 10, 4]; for (let i = 0; i < q && i < 4; i++) w[i] = 0;
      let s = w.reduce((a, b) => a + b, 0), rr = Math.random() * s, rar = 4;
      for (let i = 0; i < 5; i++) { rr -= w[i]; if (rr <= 0) { rar = i; break; } }
      this.spawnItem({ kind: 'w', k, r: rar, mag: WEAPONS[k].mag }, x, y, z);
      const at = WEAPONS[k].ammo;
      this.spawnItem({ kind: 'a', at, n: AMMO[at].drop }, x + rand(-0.3, 0.3), y, z + rand(-0.3, 0.3));
    } else if (kind === 'a') { const at = AMMO_KEYS[Math.floor(Math.random() * 4)]; this.spawnItem({ kind: 'a', at, n: AMMO[at].drop }, x, y, z); }
    else this.spawnItem({ kind, n: kind === 'b' ? 4 : 1 }, x, y, z);
  }
  takeWeapon(f, it) {
    let slot = -1;
    if (!f.slots[f.cur]) slot = f.cur;
    else { for (let i = 0; i < 3; i++) if (!f.slots[i]) { slot = i; break; } }
    if (slot < 0) {
      if (!f.isBot) slot = f.cur;
      else {
        let worst = 0; for (let i = 1; i < 3; i++) if (wScore(f.slots[i]) < wScore(f.slots[worst])) worst = i;
        if (wScore(it) <= wScore(f.slots[worst]) + 0.3) return false;
        slot = worst;
      }
    }
    const old = f.slots[slot];
    this.removeItem(it.id);
    f.slots[slot] = { k: it.k, r: it.r, mag: it.mag };
    if (old) this.spawnItem({ kind: 'w', k: old.k, r: old.r, mag: old.mag }, f.x, f.y, f.z);
    if (!f.isBot) f.cur = slot;
    if (slot === f.cur) { f.reloadT = 0; f.cd = Math.max(f.cd, 0.35); }
    this.emit({ e: 'pick', to: f.id, k: it.k, r: it.r });
    return true;
  }
  autoPickup(f) {
    for (const it of this.items.values()) {
      const dx = it.x - f.x, dz = it.z - f.z;
      if (dx * dx + dz * dz > 1.5 * 1.5 || Math.abs(it.y - f.y) > 1.2) continue;
      if (it.kind === 'w') { if (f.isBot && this.botWants(f, it)) this.takeWeapon(f, it); continue; }
      let take = 0;
      if (it.kind === 'a') { take = Math.min(it.n, AMMO[it.at].max - f.ammo[it.at]); if (take > 0) f.ammo[it.at] += take; }
      else { const k = ITEM_MED[it.kind]; if (!k) continue; take = Math.min(it.n, MEDS[k].max - f.meds[k]); if (take > 0) f.meds[k] += take; }
      if (take <= 0) continue;
      it.n -= take;
      if (it.n <= 0) this.removeItem(it.id); else this.emit({ e: 'iupd', id: it.id, n: it.n });
      if (!f.isBot) this.emit({ e: 'got', to: f.id, kind: it.kind, at: it.at, n: take });
    }
  }
  tryFire(f, inp) {
    if (f.cd > 0 || f.sprint) return;
    const w = f.slots[f.cur];
    if (!w) { this.melee(f); return; }
    if (f.reloadT > 0) return;
    if (w.mag <= 0) { this.startReload(f); return; }
    if (f.healT > 0) { f.healT = 0; f.healK = null; f.healing = false; }
    const Wp = WEAPONS[w.k];
    w.mag--; f.cd = 1 / Wp.rate; f.lastFire = this.time;
    const ox = f.x, oy = f.y + (f.crouch ? CROUCH_EYE : EYE), oz = f.z;
    let dx, dy, dz, ok = false;
    if (inp.aim) { dx = inp.ax - ox; dy = inp.ay - oy; dz = inp.az - oz; const l = Math.hypot(dx, dy, dz); if (l > 0.5 && isFinite(l)) { dx /= l; dy /= l; dz /= l; ok = true; } }
    if (!ok) { const d = dirFromYawPitch(f.yaw, f.pitch); dx = d[0]; dy = d[1]; dz = d[2]; }
    const moving = Math.hypot(f.vx, f.vz) > 0.8;
    let sp = f.ads ? Wp.ads : Wp.spread;
    if (moving) sp = sp * 1.6 + (w.k === 'sniper' && f.ads ? 0.012 : 0);
    if (!f.onGround) sp = sp * 2 + 0.02;
    if (f.crouch) sp *= 0.75;
    if (f.isBot) sp *= f.ai.spreadMul;
    const p = [];
    for (let i = 0; i < Wp.pellets; i++) { const d = spreadDir(dx, dy, dz, sp); p.push(this.trace(f, ox, oy, oz, d[0], d[1], d[2], Wp, w, inp.rt)); }
    this.emit({ e: 'shot', s: f.id, k: w.k, o: [r2(ox), r2(oy), r2(oz)], p });
  }
  histAt(o, rt) {
    const t0 = Math.floor(rt), fr = rt - t0, k0 = ((t0 % HIST) + HIST) % HIST, k1 = (((t0 + 1) % HIST) + HIST) % HIST;
    if (t0 + 1 > this.tick) return [o.hx[k0], o.hy[k0], o.hz[k0], o.hc[k0]];
    return [o.hx[k0] + (o.hx[k1] - o.hx[k0]) * fr, o.hy[k0] + (o.hy[k1] - o.hy[k0]) * fr, o.hz[k0] + (o.hz[k1] - o.hz[k0]) * fr, o.hc[k1]];
  }
  trace(f, ox, oy, oz, dx, dy, dz, Wp, w, rt) {
    const hit = raycast(this.W, ox, oy, oz, dx, dy, dz, Wp.range);
    let best = hit ? hit.t : Wp.range, tgt = null, head = false;
    const useHist = typeof rt === 'number' && isFinite(rt) && rt <= this.tick && this.tick - rt < HIST - 3;
    for (const o of this.fighters) {
      if (o === f || !o.alive || (o.state !== 'ground' && o.state !== 'glide')) continue;
      let px = o.x, py = o.y, pz = o.z, cr = o.crouch;
      if (useHist && this.time - o.landT > 0.5) { const h = this.histAt(o, rt); px = h[0]; py = h[1]; pz = h[2]; cr = !!h[3]; }
      const qx = px - ox, qy = py + 1 - oy, qz = pz - oz, tq = qx * dx + qy * dy + qz * dz;
      if (tq < -1 || tq > best + 1) continue;
      const ex = qx - dx * tq, ey = qy - dy * tq, ez = qz - dz * tq;
      if (ex * ex + ey * ey + ez * ez > 4) continue;
      const h = rayFighter(ox, oy, oz, dx, dy, dz, px, py, pz, cr);
      if (h && h.t < best) { best = h.t; tgt = o; head = h.head; }
    }
    let ht = hit && !tgt && hit.t <= best ? 1 : 0;
    if (tgt) {
      let dmg = Wp.dmg * RARITY[w.r].mul;
      if (Wp.fall) { const [a, b, m] = Wp.fall; if (best > a) dmg *= best >= b ? m : 1 - (1 - m) * (best - a) / (b - a); }
      if (head) dmg *= Wp.hs;
      this.damage(tgt, dmg, f, w.k, head);
      ht = head ? 3 : 2;
    }
    return [r2(ox + dx * best), r2(oy + dy * best), r2(oz + dz * best), ht];
  }
  melee(f) {
    f.cd = 0.5; f.lastFire = this.time;
    const d = dirFromYawPitch(f.yaw, 0);
    let best = null, bd = 2.2;
    for (const o of this.fighters) {
      if (o === f || !o.alive || o.state !== 'ground') continue;
      const dx = o.x - f.x, dz = o.z - f.z, dist = Math.hypot(dx, dz);
      if (dist > bd || Math.abs(o.y - f.y) > 1.2) continue;
      if ((dx * d[0] + dz * d[2]) / (dist || 1) < 0.5) continue;
      best = o; bd = dist;
    }
    this.emit({ e: 'melee', s: f.id, h: best ? 1 : 0 });
    if (best) this.damage(best, 15, f, 'fists', false);
  }
  damage(t, amt, src, wk, head) {
    if (!t.alive) return;
    let d = amt, shield = false;
    if (t.sh > 0) { const a = Math.min(t.sh, d); t.sh -= a; d -= a; shield = true; }
    t.hp -= d;
    if (src) {
      src.dmg += amt; t.lastHitBy = src.id; t.lastHitT = this.time;
      this.emit({ e: 'hit', to: src.id, v: t.id, d: Math.round(amt), h: head ? 1 : 0, s: shield ? 1 : 0, x: t.hp <= 0 ? 1 : 0, p: [r2(t.x), r2(t.y + 2.05), r2(t.z)] });
      this.emit({ e: 'hurt', to: t.id, a: r2(src.x), b: r2(src.z), d: Math.round(amt) });
    }
    if (t.hp <= 0) this.kill(t, src, wk, head);
  }
  kill(t, src, wk, head) {
    if (!t.alive) return;
    t.alive = false; t.state = 'dead'; t.hp = 0; t.healT = 0; t.reloadT = 0; t.healing = false;
    t.place = this.aliveCount() + 1;
    if (src && src !== t) src.kills++;
    const drops = [];
    for (const w of t.slots) if (w) drops.push({ kind: 'w', k: w.k, r: w.r, mag: w.mag });
    for (const k of AMMO_KEYS) if (t.ammo[k] > 0) drops.push({ kind: 'a', at: k, n: t.ammo[k] });
    for (const k of MED_KEYS) if (t.meds[k] > 0) drops.push({ kind: MED_ITEM[k], n: t.meds[k] });
    const gy = groundAt(this.W, t.x, t.z, t.y + 0.5);
    drops.forEach((it, i) => {
      const a = (i / Math.max(1, drops.length)) * Math.PI * 2;
      let x = t.x + Math.cos(a) * 1.1, z = t.z + Math.sin(a) * 1.1;
      if (pointBlocked(this.W, x, gy + 0.4, z)) { x = t.x; z = t.z; }
      this.spawnItem(it, x, gy, z);
    });
    t.slots = [null, null, null];
    for (const k of AMMO_KEYS) t.ammo[k] = 0;
    for (const k of MED_KEYS) t.meds[k] = 0;
    this.emit({ e: 'kill', k: src ? src.id : 0, v: t.id, w: wk, h: head ? 1 : 0 });
    this.checkEnd();
  }
  removePlayer(id) {
    const f = this.byId.get(id);
    if (!f || !f.alive) return;
    f.left = true;
    this.kill(f, null, 'left', false);
  }
  checkEnd() {
    if (this.over) return;
    const alive = this.fighters.filter(f => f.alive);
    const humans = this.fighters.filter(f => !f.isBot);
    const humansAlive = alive.filter(f => !f.isBot).length;
    if (alive.length <= 1 || (this.opts.endWhenNoHumans && humans.length && humansAlive === 0)) {
      this.over = true;
      if (alive.length === 1) { this.winner = alive[0].id; alive[0].place = 1; }
      for (const f of alive) f.place = 1;
      this.results = this.fighters.map(f => ({ id: f.id, name: f.name, bot: f.isBot, place: f.place, kills: f.kills, dmg: Math.round(f.dmg) }))
        .sort((a, b) => a.place - b.place || b.kills - a.kills);
      this.emit({ e: 'end', w: this.winner, res: this.results });
    }
  }
  newZone() {
    const Z = this.zone, P = ZONE[Z.phase];
    const bx = Z.phase === 0 ? SIZE / 2 : Z.x, bz = Z.phase === 0 ? SIZE / 2 : Z.z, maxOff = Math.max(0, (Z.phase === 0 ? 230 : Z.r) - P.r);
    let tx = bx, tz = bz;
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, m = Math.sqrt(Math.random()) * maxOff;
      const cx = bx + Math.cos(a) * m, cz = bz + Math.sin(a) * m, lo = Math.min(P.r * 0.6 + 30, SIZE / 2), hi = SIZE - lo;
      if (cx >= lo && cx <= hi && cz >= lo && cz <= hi) { tx = cx; tz = cz; break; }
    }
    Z.fx = Z.x; Z.fz = Z.z; Z.fr = Z.r; Z.tx = tx; Z.tz = tz; Z.tr = P.r; Z.state = 'wait'; Z.t = P.wait;
  }
  updateZone() {
    const Z = this.zone;
    if (Z.state !== 'final') {
      const P = ZONE[Z.phase];
      Z.t -= DT;
      if (Z.state === 'wait' && Z.t <= 0) {
        Z.state = 'shrink'; Z.t = P.shrink; Z.dps = P.dps;
        this.emit({ e: 'zc' });
        if (Z.phase >= 1 && Z.phase <= 4) this.spawnDrop();
      } else if (Z.state === 'shrink') {
        const k = clamp(1 - Z.t / P.shrink, 0, 1);
        Z.x = Z.fx + (Z.tx - Z.fx) * k; Z.z = Z.fz + (Z.tz - Z.fz) * k; Z.r = Z.fr + (Z.tr - Z.fr) * k;
        if (Z.t <= 0) {
          Z.x = Z.tx; Z.z = Z.tz; Z.r = Z.tr; Z.phase++;
          if (Z.phase < ZONE.length) this.newZone(); else { Z.state = 'final'; Z.dps = 20; Z.t = 0; }
        }
      }
    }
    for (const f of this.fighters) {
      if (!f.alive || f.state === 'plane') continue;
      const dx = f.x - Z.x, dz = f.z - Z.z;
      f.inZone = dx * dx + dz * dz <= Z.r * Z.r;
      if (!f.inZone) { f.hp -= Z.dps * DT; if (f.hp <= 0) this.kill(f, null, 'zone', false); }
    }
  }
  spawnDrop() {
    const Z = this.zone;
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2, m = Math.sqrt(Math.random()) * Z.tr * 0.8;
      const x = Z.tx + Math.cos(a) * m, z = Z.tz + Math.sin(a) * m;
      if (!outdoorFree(this.W, x, z)) continue;
      this.drops.push({ id: this.nextDrop++, x: r2(x), z: r2(z), y: 170, gy: groundAt(this.W, x, z, 1000) });
      this.emit({ e: 'drop', x: r2(x), z: r2(z) });
      return;
    }
  }
  updateDrops() {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.y -= 6 * DT;
      if (d.y <= d.gy) {
        this.drops.splice(i, 1);
        const c = { id: this.nextChest++, x: d.x, y: r3(d.gy), z: d.z, ry: 0, supply: true, open: false, isChest: true };
        this.chests.set(c.id, c);
        this.emit({ e: 'cadd', c });
      }
    }
  }

  /* ---------------- snapshots ---------------- */
  buildShared() {
    const sf = [];
    for (const f of this.fighters) {
      const w = f.slots[f.cur];
      const flags = (f.alive ? 1 : 0) | (STATES.indexOf(f.state) << 1) | (f.crouch ? 16 : 0) | (f.sprint ? 32 : 0) | (f.ads ? 64 : 0) | (f.hidden ? 128 : 0)
        | (f.healT > 0 ? 256 : 0) | (f.reloadT > 0 ? 512 : 0) | (f.onGround ? 1024 : 0) | (this.time - f.lastFire < 0.12 ? 2048 : 0);
      sf.push([f.id, r2(f.x), r2(f.y), r2(f.z), r3(f.yaw), r3(f.pitch), flags, w ? (WKEYS.indexOf(w.k) + 1) * 8 + w.r : 0, Math.ceil(Math.max(0, f.hp)), Math.ceil(f.sh)]);
    }
    const Z = this.zone, P = this.plane;
    this.shared = {
      t: 's', k: this.tick, a: this.aliveCount(), f: sf,
      z: [r2(Z.x), r2(Z.z), r2(Z.r), r2(Z.tx), r2(Z.tz), r2(Z.tr), Z.state === 'wait' ? 0 : Z.state === 'shrink' ? 1 : 2, r2(Math.max(0, Z.t)), Z.phase],
      p: P.done ? 0 : [r2(P.x), r2(P.z), r3(P.dx), r3(P.dz), P.t >= P.tIn && P.t <= P.tOut ? 1 : 0, r3(P.t), r3(P.tIn), r3(P.tOut), r2(P.dur)],
      d: this.drops.map(d => [d.id, d.x, r2(d.y), d.z]),
    };
  }
  me(f) {
    return {
      x: r4(f.x), y: r4(f.y), z: r4(f.z), vx: r4(f.vx), vy: r4(f.vy), vz: r4(f.vz), g: f.onGround ? 1 : 0, st: f.state, c: f.crouch ? 1 : 0, hl: f.healing ? 1 : 0,
      ack: f.ack, hp: Math.ceil(Math.max(0, f.hp)), sh: Math.ceil(f.sh), al: f.alive ? 1 : 0,
      sl: f.slots.map(s => (s ? [s.k, s.r, s.mag] : 0)), cu: f.cur,
      am: AMMO_KEYS.map(k => f.ammo[k]), md: MED_KEYS.map(k => f.meds[k]),
      rt: r2(f.reloadT), rm: r2(f.reloadMax), ht: r2(f.healT), hm: r2(f.healMax), hk: f.healK || 0,
      kl: f.kills, dm: Math.round(f.dmg), pl: f.place, hd: f.hidden ? 1 : 0, iz: f.inZone ? 1 : 0,
    };
  }
  snapshot(id) {
    const ev = this.events.filter(e => e.to === undefined || e.to === id);
    const s = Object.assign({}, this.shared, { e: ev });
    const f = this.byId.get(id);
    if (f) s.m = this.me(f);
    return s;
  }
  startInfo(id) {
    return {
      t: 'start', seed: this.W.seed, sum: this.W.checksum, you: id,
      roster: this.fighters.map(f => ({ id: f.id, name: f.name, bot: f.isBot, color: f.color })),
      items: [...this.items.values()], chests: [...this.chests.values()],
    };
  }

  /* =================================================================
     BOT AI
     ================================================================= */
  botWants(f, it) {
    if (it.y - Math.max(0, terrainH(this.W, it.x, it.z)) > 1.0) return false;
    if (it.kind === 'w') {
      for (const s of f.slots) if (!s) return true;
      let worst = Infinity; for (const s of f.slots) worst = Math.min(worst, wScore(s));
      return wScore(it) > worst + 0.3;
    }
    if (it.kind === 'a') return f.slots.some(w => w && WEAPONS[w.k].ammo === it.at) && f.ammo[it.at] < AMMO[it.at].max * 0.6;
    const k = ITEM_MED[it.kind];
    return k ? f.meds[k] < (k === 'bandage' ? 8 : MEDS[k].max) : false;
  }
  botChooseSlot(f, dist) {
    let best = -1, bs = -1e9;
    for (let i = 0; i < 3; i++) {
      const w = f.slots[i]; if (!w) continue;
      if (w.mag <= 0 && f.ammo[WEAPONS[w.k].ammo] <= 0) continue;
      let s = wScore(w);
      if (dist != null) {
        if (w.k === 'shotgun') s += dist < 12 ? 3 : dist > 28 ? -3 : 0;
        if (w.k === 'sniper') s += dist > 60 ? 2.5 : dist < 25 ? -2.5 : 0;
        if (w.k === 'smg') s += dist < 30 ? 1 : 0;
        if (w.k === 'rifle') s += dist > 30 && dist < 150 ? 0.5 : 0;
        if (w.mag === 0) s -= 1.5;
      }
      if (s > bs) { bs = s; best = i; }
    }
    if (best >= 0 && best !== f.cur && f.healT <= 0) this.switchSlot(f, best);
  }
  botThink(f) {
    const ai = f.ai, W = this.W;
    const armed = this.isArmed(f), looting = this.time - f.landT < ai.lootPhase;
    let sight = (f.slots.some(w => w && w.k === 'sniper') ? 170 : 95) * ai.aggro;
    if (!armed) sight = 0; else if (looting) sight = 38;
    let best = null, bs = Infinity;
    const ex = f.x, ey = f.y + EYE, ez = f.z;
    for (const o of this.fighters) {
      if (o === f || !o.alive || (o.state !== 'ground' && o.state !== 'glide')) continue;
      const dx = o.x - ex, dy = o.y + 1.2 - ey, dz = o.z - ez, d2 = dx * dx + dy * dy + dz * dz;
      const provoked = f.lastHitBy === o.id && this.time - f.lastHitT < 3;
      const lim = provoked ? (armed ? Math.max(sight, 160) : 7) : sight;
      if (d2 > lim * lim) continue;
      if (o.hidden && d2 > 16 && !provoked) continue;
      const score = provoked ? d2 * 0.3 : d2;
      if (score >= bs) continue;
      const d = Math.sqrt(d2), h = raycast(W, ex, ey, ez, dx / d, dy / d, dz / d, d);
      if (h && h.t < d - 0.6) continue;
      bs = score; best = o;
    }
    const prevT = ai.target;
    ai.target = best ? best.id : 0;
    if (best && best.id !== prevT) ai.react = rand(0.3, 0.8) * (1.5 - ai.skill) * this.diff.react;
    ai.los = !!best;
    const dist = best ? Math.hypot(best.x - f.x, best.y - f.y, best.z - f.z) : null;
    if (best && ai.retreatT <= 0 && dist > 10 && f.hp + f.sh < 45 && best.hp + best.sh > f.hp + f.sh + 20 && (f.meds.medkit || f.meds.bandage || f.meds.shield) && Math.random() < 0.5) ai.retreatT = rand(2.5, 4.5);
    this.botChooseSlot(f, dist);
    ai.loot = null;
    const lr = armed ? 45 : 85;
    let ld = lr * lr;
    for (const it of this.items.values()) {
      const dx = it.x - f.x, dz = it.z - f.z, d = dx * dx + dz * dz;
      if (d < ld && this.botWants(f, it)) { ld = d; ai.loot = it; }
    }
    for (const c of this.chests.values()) {
      if (c.open || c.y - Math.max(0, terrainH(W, c.x, c.z)) > 1.0) continue;
      const dx = c.x - f.x, dz = c.z - f.z, d = (dx * dx + dz * dz) * 0.6;
      if (d < ld) { ld = d; ai.loot = c; }
    }
    if (f.healT <= 0 && f.reloadT <= 0 && (!best || dist > 40)) {
      if (f.hp < 55 && f.meds.medkit) this.startHeal(f, 'medkit');
      else if (f.hp < 70 && f.meds.bandage) this.startHeal(f, 'bandage');
      else if (f.sh < 60 && f.meds.shield) this.startHeal(f, 'shield');
    }
    const w = f.slots[f.cur];
    if (w && f.reloadT <= 0 && f.healT <= 0 && (w.mag === 0 || (!best && w.mag < WEAPONS[w.k].mag * 0.5))) this.startReload(f);
  }
  navDir(f, gx, gz) {
    const ai = f.ai, W = this.W;
    if (f.y - Math.max(0, terrainH(W, f.x, f.z)) > 1.5 || !W.nav) { const dx = gx - f.x, dz = gz - f.z, d = Math.hypot(dx, dz); return d > 0.3 ? [dx / d, dz / d] : [0, 0]; }
    if (!ai.path || ai.repathT <= 0 || Math.hypot(ai.pgx - gx, ai.pgz - gz) > 4) {
      ai.pgx = gx; ai.pgz = gz; ai.repathT = rand(2.5, 4);
      if (navLine(W, f.x, f.z, gx, gz)) { ai.path = [[gx, gz]]; ai.pi = 0; }
      else if (this.pathBudget > 0) { this.pathBudget--; const p = findPath(W, f.x, f.z, gx, gz); ai.path = p && p.length ? p : [[gx, gz]]; ai.pi = 0; }
      else { ai.repathT = 0; if (!ai.path) { ai.path = [[gx, gz]]; ai.pi = 0; } }
    }
    let wp = ai.path[ai.pi];
    while (wp && ai.pi < ai.path.length - 1 && Math.hypot(wp[0] - f.x, wp[1] - f.z) < 1.0) { ai.pi++; wp = ai.path[ai.pi]; }
    if (!wp) return [0, 0];
    const dx = wp[0] - f.x, dz = wp[1] - f.z, d = Math.hypot(dx, dz);
    return d > 0.3 ? [dx / d, dz / d] : [0, 0];
  }
  botInput(f) {
    const ai = f.ai, inp = { seq: 0, mx: 0, mz: 0, yaw: ai.yaw, pitch: ai.pitch, b: 0, act: null, aim: false };
    if (f.state === 'plane') { if (this.plane.t >= ai.jumpT && this.plane.t >= this.plane.tIn) inp.act = { a: 'j' }; return inp; }
    if (f.state === 'sky' || f.state === 'glide') {
      const dx = ai.landX - f.x, dz = ai.landZ - f.z, d = Math.hypot(dx, dz);
      if (d > 2) { inp.mx = dx / d; inp.mz = dz / d; ai.yaw = Math.atan2(-dx, -dz); inp.yaw = ai.yaw; }
      return inp;
    }
    ai.think -= DT; ai.react -= DT; ai.strafeT -= DT; ai.retreatT -= DT; ai.burst -= DT; ai.repathT -= DT; ai.wanderT -= DT; ai.detourT -= DT; ai.jumpCd -= DT; ai.checkT -= DT;
    if (ai.burst < -ai.pause) { ai.burst = rand(0.4, 1.1); ai.pause = rand(0.3, 0.8) * (1.4 - ai.skill * 0.5); }
    if (ai.think <= 0) { ai.think = rand(0.2, 0.32); this.botThink(f); }
    let t = ai.target ? this.byId.get(ai.target) : null;
    if (t && (!t.alive || (t.state !== 'ground' && t.state !== 'glide'))) { t = null; ai.target = 0; ai.los = false; }
    if (ai.loot && (ai.loot.isChest ? ai.loot.open : !this.items.has(ai.loot.id))) ai.loot = null;
    const Z = this.zone, W = this.W;
    const dNow = Math.hypot(f.x - Z.x, f.z - Z.z), dNext = Math.hypot(f.x - Z.tx, f.z - Z.tz);
    const outsideNow = dNow > Z.r - 6, outsideNext = dNext > Z.tr * 0.85;
    const hurry = outsideNow || (outsideNext && Z.state !== 'final' && (Z.state === 'shrink' || Z.t < 25));
    const w = f.slots[f.cur], armed = this.isArmed(f);
    const dist = t ? Math.hypot(t.x - f.x, t.y - f.y, t.z - f.z) : 0;
    const retreating = t && ai.retreatT > 0;
    let goal = null, mx = 0, mz = 0, sprint = false;
    const lootPos = ai.loot ? [ai.loot.x, ai.loot.z] : null;
    if (hurry) { goal = [Z.tx, Z.tz]; sprint = !t; }
    else if (retreating) {
      const ax = f.x - t.x, az = f.z - t.z, al = Math.hypot(ax, az) || 1, zx = Z.tx - f.x, zz = Z.tz - f.z, zl = Math.hypot(zx, zz) || 1;
      mx = ax / al + zx / zl * 0.5; mz = az / al + zz / zl * 0.5; sprint = true;
    } else if (t && armed && w) {
      const dx = (t.x - f.x) / (dist || 1), dz = (t.z - f.z) / (dist || 1);
      const pref = w.k === 'shotgun' ? 6 : w.k === 'smg' ? 14 : w.k === 'rifle' ? 28 : 60;
      const radial = dist > pref + 6 ? 1 : dist < pref - 6 ? -0.8 : 0;
      if (ai.strafeT <= 0) { ai.strafeT = rand(0.5, 1.4); if (Math.random() < 0.6) ai.strafe = -ai.strafe; }
      mx = dx * radial - dz * ai.strafe * 0.85; mz = dz * radial + dx * ai.strafe * 0.85;
      if (dist > pref * 2.5 && radial > 0) { const nd = this.navDir(f, t.x, t.z); mx = nd[0]; mz = nd[1]; }
    } else if (t && !armed) {
      if (dist < 4) goal = [t.x, t.z];
      else if (lootPos) goal = lootPos;
      else { mx = (f.x - t.x) / (dist || 1); mz = (f.z - t.z) / (dist || 1); sprint = true; }
    } else if (lootPos) goal = lootPos;
    else if (outsideNext && Z.state !== 'final') goal = [Z.tx, Z.tz];
    else {
      if (ai.wanderT <= 0 || Math.hypot(ai.wx - f.x, ai.wz - f.z) < 3) {
        for (let k = 0; k < 8; k++) {
          const a = Math.random() * Math.PI * 2, dd = rand(30, 90);
          let wx = f.x + Math.cos(a) * dd, wz = f.z + Math.sin(a) * dd;
          const lim = Math.max(5, Z.tr * 0.7), ddx = wx - Z.tx, ddz = wz - Z.tz, dl = Math.hypot(ddx, ddz);
          if (dl > lim) { wx = Z.tx + ddx / dl * lim; wz = Z.tz + ddz / dl * lim; }
          wx = clamp(wx, 20, SIZE - 20); wz = clamp(wz, 20, SIZE - 20);
          const c = navCell(wx, wz);
          if (!W.nav || (c >= 0 && W.nav[c] === 0)) { ai.wx = wx; ai.wz = wz; break; }
        }
        ai.wanderT = rand(6, 14);
      }
      goal = [ai.wx, ai.wz];
    }
    if (goal) { const d = this.navDir(f, goal[0], goal[1]); mx = d[0]; mz = d[1]; }
    if (ai.loot && !t) {
      const dx = ai.loot.x - f.x, dz = ai.loot.z - f.z, near = ai.loot.isChest ? 2.0 : 1.6;
      if (dx * dx + dz * dz < near * near && Math.abs(ai.loot.y - f.y) < 1.2) inp.act = { a: 'e' };
    }
    let ml = Math.hypot(mx, mz);
    if (ml > 1e-6) { mx /= ml; mz /= ml; ml = 1; }
    if (ai.detourT > 0 && ml > 0) { const c = Math.cos(ai.detourA), s = Math.sin(ai.detourA), nx = mx * c - mz * s, nz = mx * s + mz * c; mx = nx; mz = nz; }
    if (t) {
      const aimY = t.y + (t.crouch ? 0.8 : 1.15) + (ai.skill > 0.8 && Math.random() < 0.15 ? 0.45 : 0);
      const ex = f.x, ey = f.y + (f.crouch ? CROUCH_EYE : EYE), ez = f.z;
      const dx = t.x - ex, dy = aimY - ey, dz = t.z - ez, hd = Math.hypot(dx, dz);
      let yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, hd);
      const err = (1.15 - ai.skill) * 0.065;
      yaw += Math.sin(this.time * 2.3 + ai.seed) * err + (Math.random() - 0.5) * err * 0.5;
      pitch += Math.sin(this.time * 1.7 + ai.seed * 2) * err * 0.6;
      const turn = (3 + ai.skill * 6) * DT;
      ai.yaw += clamp(angDiff(ai.yaw, yaw), -turn, turn);
      ai.pitch += clamp(pitch - ai.pitch, -turn, turn);
      const onTarget = Math.abs(angDiff(ai.yaw, yaw)) < 0.12 && Math.abs(pitch - ai.pitch) < 0.12;
      if (retreating && ml > 0) ai.yaw = Math.atan2(-mx, -mz);
      else if (ai.react <= 0 && ai.los && f.healT <= 0 && onTarget) {
        if (w && w.mag > 0 && dist < WEAPONS[w.k].range * 0.9) { if (ai.burst > 0 || w.k === 'shotgun' || w.k === 'sniper') inp.b |= 1; }
        else if (!w && dist < 2.0) inp.b |= 1;
      }
      if (w && w.k === 'sniper' && dist > 40) inp.b |= 2;
      if (ai.crouchy && dist > 25 && ai.burst > 0 && !retreating) inp.b |= 8;
      if (ai.jumpCd <= 0 && dist < 30 && Math.random() < 0.012) { inp.b |= 16; ai.jumpCd = 2.5; }
    } else {
      if (ml > 0) ai.yaw += clamp(angDiff(ai.yaw, Math.atan2(-mx, -mz)), -7 * DT, 7 * DT);
      ai.pitch *= 0.9;
    }
    if (sprint && !(inp.b & 1)) inp.b |= 4;
    else if (!t && ml > 0 && !ai.loot && Math.random() < 0.002) inp.b |= 4;
    // stuck detection: jump + detour + replan
    if (ai.checkT <= 0) {
      const moved = Math.hypot(f.x - ai.lastX, f.z - ai.lastZ);
      if (ml > 0 && moved < 0.8 && f.onGround) { ai.detourT = rand(0.5, 1.0); ai.detourA = (Math.random() < 0.5 ? -1 : 1) * rand(1.0, 1.9); ai.repathT = 0; ai.path = null; if (ai.jumpCd <= 0) { inp.b |= 16; ai.jumpCd = 1; } }
      ai.lastX = f.x; ai.lastZ = f.z; ai.checkT = 0.6;
    }
    inp.mx = mx; inp.mz = mz; inp.yaw = ai.yaw; inp.pitch = ai.pitch;
    return inp;
  }
}
