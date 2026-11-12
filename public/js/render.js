// Three.js rendering: world meshes, sky, water, loot, characters, effects.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { SIZE, HN, MAT, RARITY, AMMO, WKEYS, terrainH, riverX, raycast } from '/shared/sim.js';
import { buildCars, StreetProps, planPaths, buildPaths, buildPebbles, buildWheat } from './decor.js';
import { gunGeos, gunMat } from './characters.js';

// final colour grade + vignette (runs after tone mapping, in display space)
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.3 }, uSat: { value: 1.1 }, uCon: { value: 1.06 }, uTint: { value: new THREE.Vector3(1.025, 1.0, 0.965) }, uTintMix: { value: new THREE.Vector4(0, 0, 0, 0) }, uPx: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, uSharp: { value: 0.3 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig; uniform float uSat; uniform float uCon; uniform vec3 uTint; uniform vec4 uTintMix; uniform vec2 uPx; uniform float uSharp; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      vec3 nb = texture2D(tDiffuse, vUv + vec2(uPx.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(uPx.x, 0.0)).rgb + texture2D(tDiffuse, vUv + vec2(0.0, uPx.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, uPx.y)).rgb;
      vec3 col = clamp(c.rgb + (c.rgb - nb * 0.25) * uSharp, 0.0, 1.0) * uTint;
      float l = dot(col, vec3(0.299, 0.587, 0.114)); col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uCon + 0.5;
      col = mix(col, uTintMix.rgb, uTintMix.a);
      vec2 d = vUv - 0.5; col *= 1.0 - uVig * dot(d, d) * 1.7;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a); }`,
};
const shared = g => { g.userData.shared = true; return g; };

export const SUN_DIR = new THREE.Vector3(0.42, 0.8, 0.43).normalize();
const SKY = { top: new THREE.Color(0x3a78cf), horizon: new THREE.Color(0xc6def0), bottom: new THREE.Color(0x9cbdd2) };
const UVS = { 0: 3, 1: 1.4, 2: 4, 3: 2.2, 4: 2, 5: 2.5, 6: 1, 7: 1, 8: 5, 9: 3, 10: 1.3, 11: 2, 12: 4, 13: 1 };
const rnd = (a, b) => a + Math.random() * (b - a);
const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };

/* ---------------- procedural textures ---------------- */
function canvasTex(size, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function speckle(g, s, n, lo, hi, a0, a1, w0 = 1, w1 = 3) {
  for (let i = 0; i < n; i++) { const v = Math.floor(rnd(lo, hi)); g.fillStyle = `rgba(${v},${v},${v},${rnd(a0, a1)})`; g.fillRect(Math.random() * s, Math.random() * s, rnd(w0, w1), rnd(w0, w1)); }
}
function blotches(g, s, n, rmin, rmax, alpha) {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * s, y = Math.random() * s, r = rnd(rmin, rmax), dark = Math.random() < 0.5;
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, dark ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
}
function normalFrom(tex, strength) {
  const src = tex.image, s = src.width, d = src.getContext('2d').getImageData(0, 0, s, s).data;
  const h0 = new Float32Array(s * s), h = new Float32Array(s * s);
  for (let i = 0; i < s * s; i++) h0[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 765;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { // small wrap-around blur tames pixel noise
    const xl = (x + s - 1) % s, xr = (x + 1) % s, yu = ((y + s - 1) % s) * s, yc = y * s, yd = ((y + 1) % s) * s;
    h[yc + x] = (h0[yu + xl] + h0[yu + x] * 2 + h0[yu + xr] + h0[yc + xl] * 2 + h0[yc + x] * 4 + h0[yc + xr] * 2 + h0[yd + xl] + h0[yd + x] * 2 + h0[yd + xr]) / 16;
  }
  const c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d'), img = g.createImageData(s, s), k = strength * s / 256;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const xl = (x + s - 1) % s, xr = (x + 1) % s, yu = ((y + s - 1) % s) * s, yd = ((y + 1) % s) * s;
    const dx = (h[y * s + xr] - h[y * s + xl]) * k, dy = (h[yd + x] - h[yu + x]) * k, l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function makeTextures() {
  const T = {};
  const S = 512;
  const bumps = (g, s, n, r0, r1, a) => { for (let i = 0; i < n; i++) { const x = Math.random() * s, y = Math.random() * s, r = rnd(r0, r1), dk = Math.random() < 0.5, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, dk ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 1.3})`); gr.addColorStop(1, 'rgba(128,128,128,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); } };
  const cracks = (g, s, n, a) => { g.strokeStyle = `rgba(0,0,0,${a})`; g.lineWidth = 1.1; for (let i = 0; i < n; i++) { let x = Math.random() * s, y = Math.random() * s; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 16; k++) { x += rnd(-15, 15); y += rnd(-5, 17); g.lineTo(x, y); } g.stroke(); } };
  T.plaster = canvasTex(S, (g, s) => { g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, s, s); blotches(g, s, 30, 30, 120, 0.045); bumps(g, s, 2600, 1.5, 5, 0.1); speckle(g, s, 22000, 0, 255, 0.02, 0.07); });
  T.brick = canvasTex(S, (g, s) => {
    g.fillStyle = '#9c9c9c'; g.fillRect(0, 0, s, s); speckle(g, s, 9000, 60, 220, 0.05, 0.16, 1, 2.5);
    const rows = 8, bh = s / rows, bw = s / 4, m = 5;
    for (let r = 0; r < rows; r++) for (let c = -1; c < 5; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0) + m / 2, y = r * bh + m / 2, w = bw - m, h = bh - m, v = Math.floor(rnd(196, 246));
      g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.roundRect(x, y, w, h, 3); g.fill();
      const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.14)');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      for (let k = 0; k < 5; k++) { g.fillStyle = `rgba(0,0,0,${rnd(0.04, 0.12)})`; g.fillRect(x + rnd(2, w - 10), y + rnd(2, h - 6), rnd(2, 9), rnd(1.5, 4)); }
    }
    speckle(g, s, 16000, 0, 255, 0.02, 0.08);
  });
  T.concrete = canvasTex(S, (g, s) => {
    g.fillStyle = '#dcdcdc'; g.fillRect(0, 0, s, s); blotches(g, s, 34, 30, 130, 0.055); speckle(g, s, 40000, 0, 255, 0.02, 0.09, 1, 2);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(0,0,0,${rnd(0.1, 0.3)})`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, rnd(0.6, 2), 0, 6.3); g.fill(); }
    cracks(g, s, 5, 0.16);
    g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(0, 0, s, 3); g.fillRect(0, 0, 3, s);
  });
  T.wood = canvasTex(S, (g, s) => {
    const rows = 8, h = s / rows;
    for (let r = 0; r < rows; r++) {
      const v = Math.floor(rnd(186, 236)); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, r * h, s, h);
      g.lineWidth = 1;
      for (let k = 0; k < 16; k++) { const y = r * h + rnd(4, h - 4), ph = rnd(0, 6), am = rnd(0.8, 2.6); g.strokeStyle = `rgba(0,0,0,${rnd(0.04, 0.12)})`; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= s; x += 8) g.lineTo(x, y + Math.sin(x * (Math.PI * 4 / s) + ph) * am); g.stroke(); }
      if (Math.random() < 0.5) { const kx = rnd(30, s - 30), ky = r * h + h / 2; for (let q = 4; q > 0; q--) { g.strokeStyle = `rgba(0,0,0,${0.05 + q * 0.03})`; g.beginPath(); g.ellipse(kx, ky, q * 4, q * 2, 0, 0, 6.3); g.stroke(); } }
      const gr = g.createLinearGradient(0, r * h, 0, r * h + 6); gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, r * h, s, 6);
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(Math.floor(rnd(20, s - 20)), r * h, 3, h);
    }
  });
  T.roof = canvasTex(S, (g, s) => {
    const rows = 8, h = s / rows, w = s / 8;
    g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, s, s);
    for (let r = 0; r < rows; r++) for (let c = -1; c < 9; c++) {
      const x = c * w + (r % 2 ? w / 2 : 0), y = r * h, v = rnd(196, 246), gr = g.createLinearGradient(0, y, 0, y + h), q = k => `rgb(${v * k},${v * k},${v * k})`;
      gr.addColorStop(0, q(0.8)); gr.addColorStop(0.15, q(1)); gr.addColorStop(0.85, q(0.82)); gr.addColorStop(1, q(0.5));
      g.fillStyle = gr; g.fillRect(x + 1.5, y, w - 3, h - 1);
    }
    speckle(g, s, 14000, 0, 255, 0.02, 0.08);
  });
  T.metal = canvasTex(256, (g, s) => { for (let x = 0; x < s; x++) { const v = Math.floor(200 + 46 * Math.sin((x / s) * Math.PI * 2 * 8)); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, s); } blotches(g, s, 10, 20, 60, 0.05); speckle(g, s, 5000, 0, 255, 0.02, 0.07); });
  T.asphalt = canvasTex(S, (g, s) => { g.fillStyle = '#bcbcbc'; g.fillRect(0, 0, s, s); blotches(g, s, 22, 40, 150, 0.07); speckle(g, s, 60000, 30, 255, 0.05, 0.22, 1, 2.6); cracks(g, s, 4, 0.22); });
  T.grass = canvasTex(S, (g, s) => {
    g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, s, s); blotches(g, s, 44, 20, 90, 0.07);
    for (let i = 0; i < 52000; i++) { const v = Math.floor(rnd(130, 255)), x = Math.random() * s, y = Math.random() * s; g.strokeStyle = `rgba(${v},${v},${v},0.5)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-2, 2), y - rnd(2, 7)); g.stroke(); }
  });
  T.crop = canvasTex(128, (g, s) => { g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, s, s); for (let i = 0; i < 900; i++) { const v = Math.floor(rnd(150, 255)), x = Math.random() * s; g.fillStyle = `rgba(${v},${v},${v},0.7)`; g.fillRect(x, Math.random() * s, 1.5, rnd(6, 20)); } });
  T.pave = canvasTex(S, (g, s) => {
    g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, s, s);
    const n = 4, w = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = Math.floor(rnd(208, 244)); g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.roundRect(i * w + 3, j * w + 3, w - 6, w - 6, 4); g.fill(); }
    blotches(g, s, 18, 20, 80, 0.05); speckle(g, s, 26000, 0, 255, 0.02, 0.09);
  });
  T.dirt = canvasTex(S, (g, s) => {
    g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, s, s); blotches(g, s, 60, 14, 70, 0.1); speckle(g, s, 48000, 30, 255, 0.05, 0.2);
    for (let i = 0; i < 220; i++) { const v = Math.floor(rnd(170, 250)); g.fillStyle = `rgba(${v},${v},${v},0.8)`; g.beginPath(); g.ellipse(Math.random() * s, Math.random() * s, rnd(1.5, 4.5), rnd(1, 3), rnd(0, 3), 0, 6.3); g.fill(); }
  });
  // matching normal maps: brightness is treated as height
  for (const [k, st] of [['plaster', 2.5], ['brick', 5], ['concrete', 2.5], ['wood', 4], ['roof', 5], ['metal', 6], ['asphalt', 3], ['grass', 2.5], ['pave', 5], ['dirt', 4]]) T[k + 'N'] = normalFrom(T[k], st);
  T.waterN = canvasTex(256, (g, s) => {
    const waves = [];
    for (let i = 0; i < 18; i++) {
      let kx = Math.round(rnd(-10, 10)), ky = Math.round(rnd(-10, 10));
      if (!kx && !ky) kx = 2;
      waves.push([kx, ky, rnd(0, 6.283), 0.6 / Math.pow(Math.hypot(kx, ky), 0.9)]);
    }
    const k = (Math.PI * 2) / s;
    const img = g.createImageData(s, s), H = (x, y) => { let h = 0; for (const w of waves) h += Math.sin(k * (w[0] * x + w[1] * y) + w[2]) * w[3]; return h; };
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * 6, dy = (H(x, y + 1) - H(x, y - 1)) * 6, l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
  T.cloud = canvasTex(1024, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 44; i++) {
      const cx = Math.random() * s, cy = Math.random() * s, n = Math.floor(rnd(10, 20)), sc = rnd(0.7, 1.6);
      for (let k = 0; k < n; k++) {
        const x = cx + rnd(-75, 75) * sc, y = cy + rnd(-24, 24) * sc, r = rnd(22, 52) * sc;
        for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
          if (x + ox + r < 0 || x + ox - r > s || y + oy + r < 0 || y + oy - r > s) continue;
          const gr = g.createRadialGradient(x + ox - r * 0.22, y + oy - r * 0.28, r * 0.05, x + ox, y + oy, r);
          gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.55, 'rgba(240,244,250,0.42)'); gr.addColorStop(1, 'rgba(214,222,236,0)');
          g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        }
      }
    }
  });
  T.flash = canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,200,90,0.9)'); gr.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,230,170,0.9)'; g.lineWidth = 3;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.beginPath(); g.moveTo(s / 2, s / 2); g.lineTo(s / 2 + Math.cos(a) * s / 2, s / 2 + Math.sin(a) * s / 2); g.stroke(); }
  });
  T.flame = canvasTex(64, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 3; i++) {
      const gr = g.createRadialGradient(s / 2, s * 0.95, 1, s / 2, s * 0.62, s * (0.8 - i * 0.18));
      gr.addColorStop(0, 'rgba(255,250,225,0.9)'); gr.addColorStop(0.35, 'rgba(255,196,90,0.6)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
      g.save(); g.translate(s / 2, s); g.scale(0.42 - i * 0.1, 1); g.translate(-s / 2, -s); g.fillStyle = gr; g.fillRect(0, 0, s, s); g.restore();
    }
  });
  T.flame.wrapS = T.flame.wrapT = THREE.ClampToEdgeWrapping;
  T.hole = canvasTex(64, (g, s) => {
    g.clearRect(0, 0, s, s);
    const c = s / 2;
    for (let i = 0; i < 40; i++) { const a = Math.random() * 6.28, r = rnd(9, 21); g.fillStyle = `rgba(70,64,58,${rnd(0.15, 0.4)})`; g.beginPath(); g.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, rnd(1, 3.5), 0, 6.28); g.fill(); }
    g.strokeStyle = 'rgba(40,36,32,0.55)'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28; g.beginPath(); g.moveTo(c, c); let x = c, y = c; for (let k = 0; k < 4; k++) { x += Math.cos(a + rnd(-0.5, 0.5)) * rnd(3, 7); y += Math.sin(a + rnd(-0.5, 0.5)) * rnd(3, 7); g.lineTo(x, y); } g.stroke(); }
    const gr = g.createRadialGradient(c, c, 0, c, c, 11);
    gr.addColorStop(0, 'rgba(8,7,6,1)'); gr.addColorStop(0.55, 'rgba(25,22,20,0.95)'); gr.addColorStop(1, 'rgba(60,55,50,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, 11, 0, 6.28); g.fill();
  });
  T.hole.wrapS = T.hole.wrapT = THREE.ClampToEdgeWrapping;
  { const c = document.createElement('canvas'); c.width = 4; c.height = 128; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#000'); gr.addColorStop(0.55, '#555'); gr.addColorStop(1, '#fff'); g.fillStyle = gr; g.fillRect(0, 0, 4, 128); T.beamA = new THREE.CanvasTexture(c); }
  return T;
}
function makeMaterials(T) {
  const std = (map, o = {}, nm, ns = 1) => new THREE.MeshStandardMaterial(Object.assign({ map, vertexColors: true, roughness: 0.92, metalness: 0 }, nm ? { normalMap: nm, normalScale: new THREE.Vector2(ns, ns) } : {}, o));
  const M = {};
  M[MAT.PLASTER] = std(T.plaster, {}, T.plasterN, 0.5); M[MAT.BRICK] = std(T.brick, { roughness: 0.9 }, T.brickN, 1.1); M[MAT.CONCRETE] = std(T.concrete, {}, T.concreteN, 0.6);
  M[MAT.WOOD] = std(T.wood, { roughness: 0.82 }, T.woodN, 0.8); M[MAT.ROOF] = std(T.roof, { roughness: 0.8 }, T.roofN, 1.2);
  M[MAT.METAL] = std(T.metal, { roughness: 0.48, metalness: 0.4 }, T.metalN, 1.0); M[MAT.TRIM] = std(null, { roughness: 0.45 });
  M[MAT.PAINT] = std(null, { roughness: 0.3, metalness: 0.25 }); M[MAT.ASPHALT] = std(T.asphalt, { roughness: 0.93 }, T.asphaltN, 0.55); M[MAT.GRASS] = std(T.grass, { roughness: 1 }, T.grassN, 0.4);
  M[MAT.CROP] = std(T.crop, { roughness: 1 }); M[MAT.PAVE] = std(T.pave, {}, T.paveN, 0.9); M[MAT.DIRT] = std(T.dirt, { roughness: 1 }, T.dirtN, 0.7);
  M[MAT.LIGHT] = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d2, emissiveIntensity: 2.4, roughness: 0.4 });
  return M;
}

/* ---------------- small geometry helpers ---------------- */
function colored(geo, hex) {
  const g = geo.index ? geo : geo;
  const c = new THREE.Color(hex), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
function bx(w, h, d, x, y, z, hex, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return colored(g, hex);
}
/* ---------------- renderer ---------------- */
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(SKY.horizon.clone(), 170, 720);
    this.fogBase = SKY.horizon.clone();
    this.camera = new THREE.PerspectiveCamera(74, 1, 0.08, 2600);
    this.T = makeTextures(); this.M = makeMaterials(this.T);
    this.time = 0; this.quality = 'high';
    this.windU = { value: 0 };
    this.setupSky(); this.setupLights();
    this.world = new THREE.Group(); this.scene.add(this.world);
    this.dyn = new THREE.Group(); this.scene.add(this.dyn);
    this.fx = new Effects(this);
    this.setupPost();
    this.setupPollen();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }
  setupPost() {
    const r = this.renderer, w = window.innerWidth, h = window.innerHeight;
    const C = this.composer = new EffectComposer(r);
    C.addPass(new RenderPass(this.scene, this.camera));
    const ao = this.aoPass = new GTAOPass(this.scene, this.camera, w, h);
    ao.output = GTAOPass.OUTPUT.Default;
    ao.blendIntensity = 0.9;
    ao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.6, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0, screenSpaceRadius: false });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    // keep decorative / shader-animated objects out of the AO normal pass
    const ov = ao._overrideVisibility.bind(ao);
    ao._overrideVisibility = function () { ov(); this.scene.traverse(o => { if (o.visible && (o.userData.noAO || o.isSprite)) { o.visible = false; this._visibilityCache.push(o); } }); };
    C.addPass(ao);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.32, 0.45, 1.15);
    C.addPass(this.bloomPass);
    C.addPass(new OutputPass());
    this.gradePass = new ShaderPass(GradeShader);
    C.addPass(this.gradePass);
    this.smaaPass = new SMAAPass();
    C.addPass(this.smaaPass);
  }
  setupPollen() {
    const N = 260, pos = new Float32Array(N * 3);
    this.pollen = { N, seed: Array.from({ length: N }, () => [Math.random() * 36 - 18, Math.random() * 14 - 7, Math.random() * 36 - 18, Math.random() * 6.28]) };
    this.pollen.N = N;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0xe8e2c8, size: 0.045, transparent: true, opacity: 0.35, depthWrite: false, sizeAttenuation: true });
    this.pollen.pts = new THREE.Points(g, m); this.pollen.pts.frustumCulled = false;
    this.scene.add(this.pollen.pts);
  }
  setQuality(q) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'low' ? Math.min(dpr, 1) * 0.8 : q === 'medium' ? Math.min(dpr, 1.25) : Math.min(dpr, 1.75));
    this.sun.castShadow = q !== 'low';
    const ms = q === 'high' ? 4096 : 2048, ext = q === 'high' ? 95 : 70;
    if (this.sun.shadow.mapSize.x !== ms) { this.sun.shadow.mapSize.set(ms, ms); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    const c = this.sun.shadow.camera; c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.updateProjectionMatrix();
    this.scene.fog.far = q === 'low' ? 520 : 760;
    if (this.aoPass) this.aoPass.enabled = q === 'high';
    if (this.bloomPass) this.bloomPass.enabled = q !== 'low';
    if (this.grass) { this.grass.visible = q !== 'low'; this.grass.geometry.setDrawRange(0, q === 'high' ? this.grassFull : this.grassMed); }
    this.resize();
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); }
    if (this.gradePass) { const pr = this.renderer.getPixelRatio(); this.gradePass.uniforms.uPx.value.set(1 / (w * pr), 1 / (h * pr)); }
  }
  setTint(r, g, b, a) { if (this.gradePass) this.gradePass.uniforms.uTintMix.value.set(r, g, b, a); }
  setupSky() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { top: { value: SKY.top }, horizon: { value: SKY.horizon }, bottom: { value: SKY.bottom }, sunDir: { value: SUN_DIR }, sunCol: { value: new THREE.Color(1.0, 0.86, 0.62) }, haze: { value: 0.35 },
        uTime: { value: 0 }, cover: { value: 0.46 }, cloudLit: { value: new THREE.Color(1, 1, 1) }, cloudShade: { value: new THREE.Color(0.62, 0.68, 0.78) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunCol; uniform float haze;
        uniform float uTime; uniform float cover; uniform vec3 cloudLit; uniform vec3 cloudShade; varying vec3 vDir;
        float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
        float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(11.3, 7.7); a *= 0.5; } return s; }
        void main(){ vec3 d = normalize(vDir); float h = d.y;
          vec3 col = h > 0.0 ? mix(horizon, top, pow(min(h * 1.25, 1.0), 0.62)) : mix(horizon, bottom, pow(min(-h * 3.0, 1.0), 0.5));
          float s = max(dot(d, sunDir), 0.0), low = 1.0 - clamp(sunDir.y * 1.6, 0.0, 1.0);
          // warm scattering around the sun, stronger along the horizon and when the sun is low
          vec2 hd = normalize(d.xz + 1e-4), hs = normalize(sunDir.xz + 1e-4);
          float az = max(dot(hd, hs), 0.0), band = exp(-abs(h) * 9.0);
          col = mix(col, sunCol * 1.05, band * pow(az, 3.0) * (0.18 + 0.5 * low));
          col = mix(col, horizon * 1.06, band * haze);
          col *= 1.0 - 0.12 * clamp(h, 0.0, 1.0);
          // cloud deck: two FBM layers projected on a dome, lit from the sun side
          if (h > 0.0) {
            vec2 uv = d.xz / (h + 0.13) * 0.9 + vec2(uTime * 0.0045, uTime * 0.0016);
            float n = fbm(uv), n2 = fbm(uv * 3.1 + 4.0);
            float dens = smoothstep(cover, cover + 0.26, n + n2 * 0.16);
            float nl = fbm(uv + hs * 0.16);
            float lit = clamp((n - nl) * 3.2 + 0.55, 0.0, 1.0);
            vec3 cc = mix(cloudShade, cloudLit, lit) + sunCol * pow(s, 5.0) * 0.3 * (1.0 - dens * 0.6);
            col = mix(col, cc, dens * smoothstep(0.0, 0.2, h) * 0.93);
            float wisp = smoothstep(0.52, 0.8, fbm(uv * 0.45 + vec2(7.0, uTime * 0.002))) * 0.25;
            col = mix(col, cloudLit, wisp * smoothstep(0.05, 0.4, h) * (1.0 - dens));
          }
          col += sunCol * (pow(s, 1400.0) * 9.0 + pow(s, 90.0) * 0.5 + pow(s, 9.0) * (0.12 + 0.25 * low));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    });
    this.skyMat = mat;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), mat);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false; this.sky.userData.noAO = true;
    this.scene.add(this.sky);
    // reflections for water / metal / cars
    this.updateEnv();
    this.scene.environmentIntensity = 0.45;
    const cloudMat = this.cloudMat = new THREE.MeshBasicMaterial({ map: this.T.cloud, transparent: true, depthWrite: false, fog: false, opacity: 0.95 });
    this.T.cloud.repeat.set(2.2, 2.2);
    this.T.cloud2 = this.T.cloud.clone(); this.T.cloud2.repeat.set(1.3, 1.3); this.T.cloud2.needsUpdate = true;
    this.clouds2 = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshBasicMaterial({ map: this.T.cloud2, transparent: true, depthWrite: false, fog: false, opacity: 0.55 }));
    this.clouds2.rotation.x = Math.PI / 2; this.clouds2.position.set(SIZE / 2, 470, SIZE / 2); this.clouds2.userData.noAO = true;
    this.scene.add(this.clouds2);
    this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(4200, 4200), cloudMat);
    this.clouds.rotation.x = Math.PI / 2; this.clouds.position.set(SIZE / 2, 300, SIZE / 2); this.clouds.userData.noAO = true;
    this.scene.add(this.clouds);
    this.clouds.visible = false; this.clouds2.visible = false;
  }
  updateEnv() {
    const pm = new THREE.PMREMGenerator(this.renderer), envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.skyMat));
    if (this.envRT) this.envRT.dispose();
    this.envRT = pm.fromScene(envScene, 0.04);
    this.scene.environment = this.envRT.texture;
    pm.dispose();
  }
  // per-match light: the sun's direction varies with the seed, and some matches play at golden hour
  applyAtmosphere(seed) {
    const h = (Math.abs(Math.sin((seed || 1) * 12.9898)) * 43758.5453) % 1, h2 = (h * 7.31) % 1;
    const golden = h < 0.3, az = h2 * Math.PI * 2, el = golden ? 0.36 + h2 * 0.08 : 0.88 + h2 * 0.25;
    SUN_DIR.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    const P = golden
      ? { top: 0x3f6db8, hor: 0xf0d4ac, bot: 0xb39a8a, sun: 0xffb36b, si: 2.6, hs: 0xc9c9e6, hg: 0x7d634c, hi: 1.05, tint: [1.05, 0.99, 0.92], sc: [1.0, 0.7, 0.42], cloud: 0xffd9bc, haze: 0.45, exp: 1.08 }
      : { top: 0x3a78cf, hor: 0xc6def0, bot: 0x9cbdd2, sun: 0xfff0d6, si: 2.7, hs: 0xd6e8ff, hg: 0x8a7a62, hi: 1.3, tint: [1.025, 1.0, 0.965], sc: [1.0, 0.86, 0.62], cloud: 0xffffff, haze: 0.35, exp: 1.05 };
    SKY.top.setHex(P.top); SKY.horizon.setHex(P.hor); SKY.bottom.setHex(P.bot);
    this.skyMat.uniforms.sunCol.value.setRGB(...P.sc); this.skyMat.uniforms.haze.value = P.haze;
    this.sun.color.setHex(P.sun); this.sun.intensity = P.si;
    this.hemi.color.setHex(P.hs); this.hemi.groundColor.setHex(P.hg); this.hemi.intensity = P.hi;
    this.fogBase.setHex(P.hor).lerp(new THREE.Color(P.top), 0.08); this.scene.fog.color.copy(this.fogBase);
    if (this.gradePass) this.gradePass.uniforms.uTint.value.set(...P.tint);
    this.cloudMat.color.setHex(P.cloud); this.clouds2.material.color.setHex(P.cloud);
    { const U = this.skyMat.uniforms; U.cloudLit.value.setHex(P.cloud); U.cloudShade.value.setHex(golden ? 0x9a7f8c : 0x9eadc4); U.cover.value = 0.42 + h2 * 0.12; }
    this.renderer.toneMappingExposure = P.exp;
    this.golden = golden;
    this.updateEnv();
  }
  setupLights() {
    this.hemi = new THREE.HemisphereLight(0xd6e8ff, 0x8a7a62, 1.3);
    this.scene.add(this.hemi);
    const s = this.sun = new THREE.DirectionalLight(0xfff0d6, 2.7);
    s.castShadow = true; s.shadow.mapSize.set(2048, 2048);
    const c = s.shadow.camera; c.left = -70; c.right = 70; c.top = 70; c.bottom = -70; c.near = 1; c.far = 420; c.updateProjectionMatrix();
    s.shadow.bias = -0.0004; s.shadow.normalBias = 0.045;
    this.scene.add(s); this.scene.add(s.target);
    this.muzzleLight = new THREE.PointLight(0xffc070, 0, 9, 1.6);
    this.scene.add(this.muzzleLight);
  }
  clearWorld() {
    const disposeTree = o => o.traverse(n => { if (n.geometry && !n.geometry.userData.shared) n.geometry.dispose(); });
    disposeTree(this.world); this.world.clear();
    for (const c of [...this.dyn.children]) this.dyn.remove(c);
    this.items = null; this.chests = null; this.zone = null; this.airship = null;
  }
  /* ---------- static world ---------- */
  buildWorld(W) {
    this.clearWorld();
    this.W = W;
    this.buildGround(W);
    const list = [];
    for (const b of W.boxes) if (!b.hid) list.push(b);
    for (const v of W.vis) list.push(v.m === MAT.CROP ? Object.assign({}, v, { y1: Math.min(v.y1, 0.5), c: 0x9c8a3c }) : v);
    for (const rd of W.roads) {
      if (rd.ax === 'x') { const zc = (rd.z0 + rd.z1) / 2; for (let x = rd.x0 + 2; x < rd.x1 - 3; x += 6) list.push({ x0: x, y0: 0.03, z0: zc - 0.08, x1: x + 3, y1: 0.036, z1: zc + 0.08, m: MAT.PAINT, c: 0xe8e2c8, ns: 1 }); }
      else { const xc = (rd.x0 + rd.x1) / 2; for (let z = rd.z0 + 2; z < rd.z1 - 3; z += 6) list.push({ x0: xc - 0.08, y0: 0.03, z0: z, x1: xc + 0.08, y1: 0.036, z1: z + 3, m: MAT.PAINT, c: 0xe8e2c8, ns: 1 }); }
    }
    this.buildBoxes(list);
    this.buildGlass(W.glass);
    this.buildGables(W.gables);
    this.buildNature(W);
    this.paths = planPaths(W);
    this.buildGrass(W);
    this.buildProps(W);
    buildCars(this, W);
    this.street = new StreetProps(this, W);
    buildPaths(this, W, this.paths, this.T.dirt);
    buildPebbles(this, W, this.paths);
    buildWheat(this, W);
    this.applyAtmosphere(W.seed);
    this.items = new ItemsView(this);
    this.chests = new ChestsView(this);
    this.buildZone();
    this.airship = buildAirship(); this.dyn.add(this.airship); this.airship.visible = false;
    this.drops = new Map();
  }
  // visual ground height: flat playable square (+ river channel), natural irregular coast outside it
  groundY(W, x, z) {
    const de = Math.min(x, z, SIZE - x, SIZE - z);
    if (de >= 0) return terrainH(W, x, z);
    const n = 0.5 + 0.25 * Math.sin(x * 0.013 + Math.sin(z * 0.011) * 2.3) + 0.25 * Math.sin(z * 0.017 + Math.cos(x * 0.009) * 1.7);
    const coast = 8 + 30 * n;
    if (de > -coast) return 0.12 * Math.max(0, Math.sin(x * 0.05) * Math.cos(z * 0.06)) * Math.min(1, -de / 4);
    return Math.max(-6, (de + coast) * 0.11);
  }
  buildGround(W) {
    const G0 = -172, G1 = SIZE + 172, ST = 4, n = Math.round((G1 - G0) / ST) + 1;
    const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [];
    const c = new THREE.Color(), grassA = new THREE.Color(0x4c8833), grassB = new THREE.Color(0x6a9c3f), grassC = new THREE.Color(0x3e6e2f), meadow = new THREE.Color(0x8ea648);
    const sand = new THREE.Color(0xe0cd96), wet = new THREE.Color(0xb39f72), mud = new THREE.Color(0x7d6d4c), dry = new THREE.Color(0x8f9a4e), earth = new THREE.Color(0x7c6a4c);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = G0 + i * ST, z = G0 + j * ST, k = j * n + i;
      const de = Math.min(x, z, SIZE - x, SIZE - z), y = this.groundY(W, x, z);
      const nz = 0.5 + 0.5 * Math.sin(x * 0.021 + Math.sin(z * 0.017) * 2) * Math.cos(z * 0.019 + Math.sin(x * 0.013));
      const big = 0.5 + 0.5 * Math.sin(x * 0.006 + 1.3) * Math.cos(z * 0.005 + 0.4), n2 = hash(Math.floor(x / 8), Math.floor(z / 8));
      c.copy(grassA).lerp(grassB, nz).lerp(grassC, n2 * 0.35).lerp(meadow, Math.max(0, big - 0.62) * 1.4);
      const rd = Math.abs(x - riverX(W, z)) - W.river.hw;
      if (rd < 3.5) c.lerp(mud, clamp01(1 - rd / 3.5));
      if (de < 16) c.lerp(sand, clamp01(1 - de / 16));
      if (y < -0.1) c.lerp(wet, clamp01(-y * 2));
      if (y > 0.05 && de > 0) { // hills: dry grass higher up, bare earth on steep faces
        const gx = this.groundY(W, x + 2, z) - this.groundY(W, x - 2, z), gz = this.groundY(W, x, z + 2) - this.groundY(W, x, z - 2), slope = Math.sqrt(gx * gx + gz * gz) / 4;
        c.lerp(dry, clamp01(y / 11) * 0.45);
        c.lerp(earth, clamp01((slope - 0.42) / 0.3) * 0.8);
      }
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      uv[k * 2] = x / 4; uv[k * 2 + 1] = z / 4;
      if (i < n - 1 && j < n - 1) { const a = k, b = k + 1, d = k + n, e = k + n + 1; idx.push(a, d, b, b, d, e); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: this.T.grass, normalMap: this.T.grassN, normalScale: new THREE.Vector2(0.45, 0.45), vertexColors: true, roughness: 1 }));
    ground.receiveShadow = true;
    this.world.add(ground);
    // ground heightmap for water depth colour + shoreline foam
    const HM = 256, data = new Uint8Array(HM * HM);
    for (let j = 0; j < HM; j++) for (let i = 0; i < HM; i++) {
      const x = G0 + ((i + 0.5) / HM) * (G1 - G0), z = G0 + ((j + 0.5) / HM) * (G1 - G0);
      data[j * HM + i] = Math.round(clamp01((this.groundY(W, x, z) + 6) / 7) * 255);
    }
    const hm = new THREE.DataTexture(data, HM, HM, THREE.RedFormat, THREE.UnsignedByteType);
    hm.magFilter = hm.minFilter = THREE.LinearFilter; hm.needsUpdate = true;
    this.T.waterN.repeat.set(420, 420);
    const wm = this.waterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0.05, normalMap: this.T.waterN, normalScale: new THREE.Vector2(0.3, 0.3), transparent: true, opacity: 0.9, envMapIntensity: 1.3 });
    const wu = { uH: { value: hm }, uG: { value: new THREE.Vector2(G0, G1 - G0) } };
    wm.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, wu, { uTime: this.windU });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uH; uniform vec2 uG; uniform float uTime;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float gh = texture2D(uH, (vW.xz - uG.x) / uG.y).r * 7.0 - 6.0;
          float depth = -0.45 - gh;
          diffuseColor.rgb = mix(vec3(0.18, 0.66, 0.64), vec3(0.03, 0.2, 0.34), smoothstep(0.1, 4.5, depth));
          float wave = 0.07 * sin(uTime * 1.5 + vW.x * 0.33 + vW.z * 0.21) + 0.05 * sin(uTime * 2.3 - vW.x * 0.17 + vW.z * 0.41);
          float foam = smoothstep(0.5, 0.0, depth + wave) * (0.75 + 0.25 * sin(vW.x * 2.1 + vW.z * 1.7 + uTime * 3.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.97, 0.99), clamp(foam, 0.0, 1.0) * 0.9);
          diffuseColor.a = mix(0.62, 0.94, smoothstep(0.0, 1.6, depth)) + foam * 0.3;`);
    };
    wm.customProgramCacheKey = () => 'water-depth-v1';
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), wm);
    sea.rotation.x = -Math.PI / 2; sea.position.set(SIZE / 2, -0.45, SIZE / 2); sea.receiveShadow = true;
    this.world.add(sea);
    this.fountainWater = new THREE.MeshStandardMaterial({ color: 0x3f8fb0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85, normalMap: this.T.waterN, normalScale: new THREE.Vector2(0.2, 0.2) });
  }
  buildGlass(list) {
    if (!list || !list.length) return;
    const B = { pos: [], nrm: [], uv: [], col: [], idx: [] }, col = new THREE.Color(0xffffff);
    for (const b of list) addBox(B, b, col, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nrm, 3));
    g.setIndex(new THREE.Uint32BufferAttribute(B.idx, 1));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8fb4c8, roughness: 0.04, metalness: 0.35, transparent: true, opacity: 0.38, envMapIntensity: 1.8, depthWrite: false }));
    m.renderOrder = 2; m.userData.noAO = true;
    this.world.add(m);
  }
  // wind-animated grass: one draw call, tufts wrap around the player on the GPU, masked by a ground-cover texture
  buildGrass(W) {
    const N = SIZE, mask = new Uint8Array(N * N).fill(255);
    const set = (x0, z0, x1, z1, v) => {
      const i0 = Math.max(0, Math.floor(x0)), i1 = Math.min(N, Math.ceil(x1)), j0 = Math.max(0, Math.floor(z0)), j1 = Math.min(N, Math.ceil(z1));
      for (let j = j0; j < j1; j++) mask.fill(v, j * N + i0, j * N + Math.max(i0, i1));
    };
    for (const b of W.boxes) if (b.y1 < 0.12 && (b.m === MAT.PAVE || b.m === MAT.CONCRETE) && b.x1 - b.x0 > 3) set(b.x0, b.z0, b.x1, b.z1, 0);
    for (const b of W.boxes) if (b.m === MAT.GRASS) set(b.x0 + 0.3, b.z0 + 0.3, b.x1 - 0.3, b.z1 - 0.3, 255);
    for (const v of W.vis) if (v.m === MAT.ASPHALT || v.m === MAT.DIRT || (v.m === MAT.PAVE && v.y1 < 0.2)) set(v.x0 - 0.3, v.z0 - 0.3, v.x1 + 0.3, v.z1 + 0.3, 0);
    for (const r of W.roads) set(r.x0 - 0.6, r.z0 - 0.6, r.x1 + 0.6, r.z1 + 0.6, 0);
    for (const b of W.buildings) set(b.x0 - 0.5, b.z0 - 0.5, b.x1 + 0.5, b.z1 + 0.5, 0);
    for (const f of W.fields) set(f.x0, f.z0, f.x1, f.z1, 0);
    for (const P of this.paths || []) for (const [px, pz] of P.pts) { const h = P.w / 2 + 0.25; set(px - h, pz - h, px + h, pz + h, 0); }
    for (const pr of W.props || []) set(pr.x - 0.5, pr.z - 0.5, pr.x + 0.5, pr.z + 0.5, 0);
    for (let z = 0; z < N; z++) { const rx = riverX(W, z + 0.5); set(rx - W.river.hw - 1.8, z, rx + W.river.hw + 1.8, z + 1, 0); }
    set(0, 0, N, 15, 0); set(0, N - 15, N, N, 0); set(0, 0, 15, N, 0); set(N - 15, 0, N, N, 0);
    const tex = new THREE.DataTexture(mask, N, N, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    // fine curved blades in tufts (indexed, 5 verts / 3 tris each); flowers come first so a draw-range prefix keeps them
    const TILE = 92, COUNT = 92000, BL = 3, FLW = 5200, NVF = FLW * 15, NV = NVF + COUNT * BL * 5;
    const pos = new Float32Array(NV * 3), base = new Float32Array(NV * 2), tip = new Float32Array(NV), colr = new Float32Array(NV * 3);
    const idx = new Uint32Array(NVF + COUNT * BL * 9);
    const cb = new THREE.Color(), ct = new THREE.Color(), cm = new THREE.Color();
    let v = 0, ii = 0;
    // wildflowers: a stem plus two crossed petal diamonds, clustered in patches
    const FLC = [0xf4f1e6, 0xf2cf3a, 0x9b6fd0, 0xe0607a, 0x6f8fe0, 0xe8a04a].map(h => new THREE.Color(h)), stemC = new THREE.Color(0x3f6a2a);
    const put = (x, y, z, bx0, bz0, t, c) => { pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; base[v * 2] = bx0; base[v * 2 + 1] = bz0; tip[v] = t; colr[v * 3] = c.r; colr[v * 3 + 1] = c.g; colr[v * 3 + 2] = c.b; v++; };
    for (let f = 0; f < FLW; f++) {
      let fx = 0, fz = 0;
      for (let tries = 0; tries < 30; tries++) {
        fx = Math.random() * TILE; fz = Math.random() * TILE;
        const pn = Math.sin(fx * 0.21 + Math.sin(fz * 0.13) * 2.0) * Math.cos(fz * 0.17 + Math.sin(fx * 0.11) * 1.5);
        if (pn > 0.35 || Math.random() < 0.04) break;
      }
      const ci = Math.floor((Math.sin(Math.floor(fx / 9) * 12.9 + Math.floor(fz / 9) * 78.2) * 0.5 + 0.5) * FLC.length * 0.999 + (Math.random() < 0.25 ? 1 : 0)) % FLC.length;
      const pc = FLC[ci].clone().multiplyScalar(0.85 + Math.random() * 0.25), cc = pc.clone().lerp(new THREE.Color(0xffe680), 0.35);
      const h = 0.3 + Math.random() * 0.32, r = 0.032 + Math.random() * 0.026, a = Math.random() * 3.14;
      put(-0.012, 0, 0, fx, fz, 0, stemC); put(0.012, 0, 0, fx, fz, 0, stemC); put(0, h, 0, fx, fz, 1, stemC);
      for (const rot of [a, a + 1.57]) {
        const cx = Math.cos(rot) * r, cz = Math.sin(rot) * r;
        put(-cx, h, -cz, fx, fz, 1, pc); put(0, h + r * 0.8, 0, fx, fz, 1, cc); put(cx, h, cz, fx, fz, 1, pc);
        put(-cx, h, -cz, fx, fz, 1, pc); put(cx, h, cz, fx, fz, 1, pc); put(0, h - r * 0.7, 0, fx, fz, 1, pc);
      }
    }
    for (let k = 0; k < NVF; k++) idx[ii++] = k;
    for (let t = 0; t < COUNT; t++) {
      const bx = Math.random() * TILE, bz = Math.random() * TILE, hue = Math.random(), tall = 0.7 + Math.random() * 0.7, dryB = Math.random() < 0.1;
      cb.setHSL(0.27 + hue * 0.05, 0.55, 0.13 + hue * 0.05);
      if (dryB) ct.setHSL(0.15 + hue * 0.03, 0.45, 0.42); else ct.setHSL(0.24 + hue * 0.07, 0.52, 0.34 + hue * 0.12);
      cm.copy(cb).lerp(ct, 0.55);
      for (let b = 0; b < BL; b++) {
        const a = Math.random() * Math.PI * 2, w = 0.013 + Math.random() * 0.015, h = (0.15 + Math.random() * 0.27) * tall;
        const ox = (Math.random() - 0.5) * 0.3, oz = (Math.random() - 0.5) * 0.3, lx = Math.cos(a) * w, lz = Math.sin(a) * w;
        const lean = (Math.random() - 0.5) * h * 1.1, nx = Math.cos(a + 1.57) * lean, nz = Math.sin(a + 1.57) * lean, v0 = v;
        const verts = [[ox - lx, 0, oz - lz, 0, cb], [ox + lx, 0, oz + lz, 0, cb], [ox + nx * 0.28 - lx * 0.62, h * 0.55, oz + nz * 0.28 - lz * 0.62, 0.3, cm], [ox + nx * 0.28 + lx * 0.62, h * 0.55, oz + nz * 0.28 + lz * 0.62, 0.3, cm], [ox + nx, h, oz + nz, 1, ct]];
        for (const q of verts) {
          pos[v * 3] = q[0]; pos[v * 3 + 1] = q[1]; pos[v * 3 + 2] = q[2];
          base[v * 2] = bx; base[v * 2 + 1] = bz; tip[v] = q[3];
          colr[v * 3] = q[4].r; colr[v * 3 + 1] = q[4].g; colr[v * 3 + 2] = q[4].b;
          v++;
        }
        idx[ii++] = v0; idx[ii++] = v0 + 1; idx[ii++] = v0 + 3; idx[ii++] = v0; idx[ii++] = v0 + 3; idx[ii++] = v0 + 2; idx[ii++] = v0 + 2; idx[ii++] = v0 + 3; idx[ii++] = v0 + 4;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aBase', new THREE.BufferAttribute(base, 2));
    g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1)); g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.grassFull = idx.length; this.grassMed = NVF + Math.floor(COUNT * 0.45) * BL * 9;
    g.setDrawRange(0, this.quality === 'high' ? this.grassFull : this.grassMed);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const hv = HN + 1, hd = new Uint16Array(hv * hv);
    for (let i = 0; i < hd.length; i++) hd[i] = THREE.DataUtils.toHalfFloat(W.hgt ? W.hgt[i] : 0);
    const htex = new THREE.DataTexture(hd, hv, hv, THREE.RedFormat, THREE.HalfFloatType);
    htex.magFilter = htex.minFilter = THREE.LinearFilter; htex.needsUpdate = true;
    this.grassU = { uCam: { value: new THREE.Vector2(SIZE / 2, SIZE / 2) }, uMask: { value: tex }, uTile: { value: TILE }, uSize: { value: SIZE }, uHgt: { value: htex }, uHv: { value: hv } };
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.grassU, { uTime: this.windU });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aBase; attribute float aTip; uniform vec2 uCam; uniform float uTime; uniform sampler2D uMask; uniform float uTile; uniform float uSize; uniform sampler2D uHgt; uniform float uHv;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `vec2 wp = uCam + mod(aBase - uCam + uTile * 0.5, uTile) - uTile * 0.5;
          float m = texture2D(uMask, wp / uSize).r;
          float gd = length(wp - uCam);
          float s = m * (1.0 - smoothstep(uTile * 0.24, uTile * 0.48, gd));
          s = s < 0.1 ? 0.0 : s;
          // meadow patches: taller, greener grass in some places, shorter and drier in others
          float pv = sin(wp.x * 0.045 + sin(wp.y * 0.031) * 2.0) * cos(wp.y * 0.052 + sin(wp.x * 0.027) * 1.7);
          s *= 0.7 + 0.45 * smoothstep(-0.6, 0.7, pv);
          vColor.rgb = mix(vColor.rgb, vColor.rgb * vec3(1.3, 1.1, 0.55), smoothstep(0.15, 0.85, -pv) * 0.55);
          float gw = 1.0 + gd * 0.06; // widen far blades so the field keeps its body
          float wind = sin(uTime * 1.7 + wp.x * 0.11 + wp.y * 0.07) * 0.6 + sin(uTime * 2.9 + wp.x * 0.37 - wp.y * 0.23) * 0.25;
          float gh = texture2D(uHgt, (wp / 4.0 + 0.5) / uHv).r;
          vec3 transformed = vec3(wp.x + position.x * s * gw + wind * 0.1 * aTip * s, position.y * s + gh, wp.y + position.z * s * gw + wind * 0.055 * aTip * s);`);
    };
    mat.customProgramCacheKey = () => 'grass-v2';
    const mesh = this.grass = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.userData.noAO = true;
    mesh.visible = this.quality !== 'low';
    this.world.add(mesh);
  }
  buildBoxes(list) {
    const CH = 90, NC = Math.ceil((SIZE + 220) / CH), buckets = new Map(), col = new THREE.Color();
    for (const b of list) {
      const cx = Math.max(0, Math.min(NC - 1, Math.floor(((b.x0 + b.x1) / 2 + 110) / CH))), cz = Math.max(0, Math.min(NC - 1, Math.floor(((b.z0 + b.z1) / 2 + 110) / CH)));
      const key = b.m * 1000 + cz * NC + cx;
      let B = buckets.get(key);
      if (!B) { B = { m: b.m, pos: [], nrm: [], uv: [], col: [], idx: [], shadow: false }; buckets.set(key, B); }
      if (!b.ns) B.shadow = true;
      col.setHex(b.c);
      addBox(B, b, col, UVS[b.m] || 2);
    }
    for (const B of buckets.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
      g.setIndex(new THREE.Uint32BufferAttribute(B.idx, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.M[B.m]);
      mesh.castShadow = B.shadow && B.m !== MAT.ASPHALT && B.m !== MAT.PAVE; mesh.receiveShadow = true;
      this.world.add(mesh);
    }
  }
  buildGables(gables) {
    const roof = { pos: [], uv: [], col: [] }, ends = { pos: [], uv: [], col: [] }, c = new THREE.Color(), w = new THREE.Color();
    const tri = (A, p, q, r, cc, uvs) => { for (const v of [p, q, r]) A.pos.push(v[0], v[1], v[2]); A.uv.push(...uvs); for (let i = 0; i < 3; i++) A.col.push(cc.r, cc.g, cc.b); };
    const quad = (A, p, q, r, s, cc, L, H) => { tri(A, p, q, r, cc, [0, 0, L, 0, L, H]); tri(A, p, r, s, cc, [0, 0, L, H, 0, H]); };
    for (const g of gables) {
      c.setHex(g.c); w.setHex(g.wc);
      const ya = g.y, yb = g.y + g.h;
      if (g.ax === 'x') {
        const zm = (g.z0 + g.z1) / 2, L = (g.x1 - g.x0) / 2, H = Math.hypot(zm - g.z0, g.h) / 2;
        quad(roof, [g.x1, ya, g.z0], [g.x0, ya, g.z0], [g.x0, yb, zm], [g.x1, yb, zm], c, L, H);
        quad(roof, [g.x0, ya, g.z1], [g.x1, ya, g.z1], [g.x1, yb, zm], [g.x0, yb, zm], c, L, H);
        const xa = g.x0 + 0.35, xb = g.x1 - 0.35, za = g.z0 + 0.35, zb = g.z1 - 0.35;
        tri(ends, [xa, ya, za], [xa, ya, zb], [xa, yb - 0.05, zm], w, [0, 0, 1, 0, 0.5, 0.5]);
        tri(ends, [xb, ya, zb], [xb, ya, za], [xb, yb - 0.05, zm], w, [0, 0, 1, 0, 0.5, 0.5]);
      } else {
        const xm = (g.x0 + g.x1) / 2, L = (g.z1 - g.z0) / 2, H = Math.hypot(xm - g.x0, g.h) / 2;
        quad(roof, [g.x0, ya, g.z0], [g.x0, ya, g.z1], [xm, yb, g.z1], [xm, yb, g.z0], c, L, H);
        quad(roof, [g.x1, ya, g.z1], [g.x1, ya, g.z0], [xm, yb, g.z0], [xm, yb, g.z1], c, L, H);
        const xa = g.x0 + 0.35, xb = g.x1 - 0.35, za = g.z0 + 0.35, zb = g.z1 - 0.35;
        tri(ends, [xb, ya, za], [xa, ya, za], [xm, yb - 0.05, za], w, [0, 0, 1, 0, 0.5, 0.5]);
        tri(ends, [xa, ya, zb], [xb, ya, zb], [xm, yb - 0.05, zb], w, [0, 0, 1, 0, 0.5, 0.5]);
      }
    }
    const mk = (A, mat) => {
      if (!A.pos.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(A.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(A.col, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; this.world.add(m);
    };
    if (!this.roofMat) { this.roofMat = this.M[MAT.ROOF].clone(); this.roofMat.side = THREE.DoubleSide; this.endMat = this.M[MAT.PLASTER].clone(); this.endMat.side = THREE.DoubleSide; }
    mk(roof, this.roofMat); mk(ends, this.endMat);
  }
  buildNature(W) {
    const T = this.T, gy = o => Math.max(0, terrainH(W, o.x, o.z));
    const n3 = (x, y, z) => Math.sin(x * 3.1 + y * 1.7) * Math.cos(z * 2.9 - y * 2.3) * 0.5 + Math.sin(x * 7.3 - z * 5.1 + y * 4.7) * 0.25;
    if (!T.leafN) {
      const leaf = canvasTex(256, (g, s) => { g.fillStyle = '#808080'; g.fillRect(0, 0, s, s); for (let i = 0; i < 1500; i++) { const v = Math.floor(rnd(70, 235)); g.fillStyle = `rgba(${v},${v},${v},0.85)`; g.beginPath(); g.ellipse(Math.random() * s, Math.random() * s, rnd(3, 8), rnd(1.5, 4), rnd(0, 3.1), 0, 6.3); g.fill(); } });
      T.leafN = normalFrom(leaf, 5); T.leafN.repeat.set(5, 4); leaf.dispose();
      T.leafA = canvasTex(512, (g, s) => { // a spray of leaves on a transparent card
        for (let i = 0; i < 170; i++) {
          const k = i / 170, a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * s * 0.39, len = s * rnd(0.1, 0.15), wid = s * rnd(0.034, 0.054), v = 105 + k * 150;
          g.save(); g.translate(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d); g.rotate(a + rnd(-0.9, 0.9));
          g.fillStyle = `rgb(${Math.floor(v * 0.9)},${Math.floor(v)},${Math.floor(v * 0.76)})`;
          g.beginPath(); g.moveTo(-len / 2, 0); g.quadraticCurveTo(0, -wid, len / 2, 0); g.quadraticCurveTo(0, wid, -len / 2, 0); g.fill();
          g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(-len / 2, 0); g.lineTo(len / 2, 0); g.stroke();
          g.restore();
        }
      });
      T.leafA.wrapS = T.leafA.wrapT = THREE.ClampToEdgeWrapping;
      T.bark = canvasTex(256, (g, s) => { g.fillStyle = '#cdcdcd'; g.fillRect(0, 0, s, s); for (let i = 0; i < 150; i++) { const x = Math.random() * s, w = rnd(1, 5); g.fillStyle = `rgba(0,0,0,${rnd(0.12, 0.45)})`; let y = 0; while (y < s) { const l = rnd(18, 80); g.fillRect(x + Math.sin(y * 0.05) * 3, y, w, l); y += l + rnd(4, 26); } } speckle(g, s, 5000, 0, 255, 0.03, 0.1); });
      T.bark.repeat.set(2, 3); T.barkN = normalFrom(T.bark, 6); T.barkN.repeat.set(2, 3);
      T.rock = T.concrete.clone(); T.rock.repeat.set(3, 2); T.rock.needsUpdate = true;
      T.rockN = T.concreteN.clone(); T.rockN.repeat.set(3, 2); T.rockN.needsUpdate = true;
    }
    // real smooth normals for a displaced, non-indexed mesh (shading must match the shape or the AO pass draws facets)
    const weld = g => {
      g.computeVertexNormals();
      const P = g.attributes.position, N = g.attributes.normal, acc = new Map(), key = i => Math.round(P.getX(i) * 500) + ',' + Math.round(P.getY(i) * 500) + ',' + Math.round(P.getZ(i) * 500);
      for (let i = 0; i < P.count; i++) { const k = key(i), a = acc.get(k) || [0, 0, 0]; a[0] += N.getX(i); a[1] += N.getY(i); a[2] += N.getZ(i); acc.set(k, a); }
      for (let i = 0; i < P.count; i++) { const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1; N.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
      return g;
    };
    // leafy blob: displaced icosphere, brighter toward the top
    const blob = (r, x, y, z, detail = 1, sy = 1) => {
      const g = new THREE.IcosahedronGeometry(1, detail), P = g.attributes.position, col = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) {
        const px = P.getX(i), py = P.getY(i), pz = P.getZ(i), d = 1 + n3(px * 1.3 + x, py * 1.3 + y, pz * 1.3 + z) * 0.22 + n3(px * 3.4 + z * 3, py * 3.4 + x * 5, pz * 3.4 + y * 4) * 0.13;
        P.setXYZ(i, px * d * r + x, py * d * r * sy + y, pz * d * r + z);
        const v = 0.55 + 0.25 * (py + 1) + n3(px * 4, py * 4, pz * 4) * 0.08;
        col[i * 3] = v * 0.94; col[i * 3 + 1] = v; col[i * 3 + 2] = v * 0.86;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return weld(g);
    };
    // broadleaf canopy = dark inner core (keeps it solid) + a shell of alpha-tested leaf cards lit as one soft volume
    const OAK = [[0.74, 0, 0.02, 0], [0.58, 0.56, 0.12, 0.22], [0.55, -0.52, 0.06, -0.3], [0.5, 0.1, 0.48, -0.42], [0.47, -0.22, 0.44, 0.44], [0.43, 0.36, -0.22, -0.52], [0.4, -0.38, -0.2, 0.5], [0.36, 0.05, 0.78, 0.05]];
    const BUSH = [[0.7, 0, 0.42, 0], [0.52, 0.48, 0.32, 0.1], [0.48, -0.42, 0.3, -0.18], [0.42, 0.05, 0.36, 0.5]];
    const darken = (g, k) => { const C = g.attributes.color; for (let i = 0; i < C.count; i++) C.setXYZ(i, C.getX(i) * k, C.getY(i) * k, C.getZ(i) * k); return g; };
    const coreGeo = (specs, sy) => darken(mergeGeometries(specs.map(b => blob(b[0] * 0.46, b[1], b[2], b[3], 1, sy))), 0.34);
    const cardGeo = (specs, sy, dens, lo, vs = 1, cap = 9, inner = true) => {
      let sd = 4711; const rr = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      let y0 = 1e9, y1 = -1e9; for (const b of specs) { const q = b[4] || sy; y0 = Math.min(y0, b[2] - b[0] * q); y1 = Math.max(y1, b[2] + b[0] * q); }
      const ym = (y0 + y1) / 2, pos = [], nor = [], uv = [], col = [], Q = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, -1, 0, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
      for (const [r, bx, by, bz, bs] of specs) {
        const hb = Math.min(r, cap), n = Math.max(6, Math.round(dens * r * r * (r / hb) * (r / hb))), bsy = bs || sy;
        const nIn = inner ? Math.round(n * 0.5) : 0;
        for (let i0 = 0; i0 < n + nIn; i0++) {
          const deep = i0 >= n, i = deep ? i0 - n : i0, nn = deep ? nIn : n;
          const cy = 1 - (i + 0.5) / nn * 1.96, sr = Math.sqrt(Math.max(0, 1 - cy * cy)), a = i * 2.39996 + rr() * 0.6 + (deep ? 1.3 : 0);
          const dx = Math.cos(a) * sr, dz = Math.sin(a) * sr, rad = r * (deep ? 0.58 + rr() * 0.14 : 0.84 + rr() * 0.24);
          const cx = bx + dx * rad, cyy = by + cy * rad * bsy, cz = bz + dz * rad;
          let nx = dx + (rr() - 0.5) * 0.8, ny = cy + (rr() - 0.5) * 0.8, nz = dz + (rr() - 0.5) * 0.8, l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
          let ux = -nz, uz = nx; l = Math.hypot(ux, uz); if (l < 0.01) { ux = 1; uz = 0; l = 1; } ux /= l; uz /= l;
          const vx = ny * uz, vy = nz * ux - nx * uz, vz = -ny * ux, ang = rr() * 6.283, ca = Math.cos(ang), sa = Math.sin(ang);
          const ax = ux * ca + vx * sa, ay = vy * sa, az = uz * ca + vz * sa, ex = vx * ca - ux * sa, ey = vy * ca, ez = vz * ca - uz * sa;
          const hs = hb * (0.4 + rr() * 0.22), shade = (deep ? 0.6 : 1) * (0.82 + rr() * 0.3) * (lo + (1 - lo) * clamp01((cyy - y0) / (y1 - y0)));
          for (const [su, sv, tu, tv] of Q) {
            const px = cx + (ax * su + ex * sv) * hs, py = cyy + (ay * su + ey * sv) * hs * vs, pz = cz + (az * su + ez * sv) * hs;
            pos.push(px, py, pz); uv.push(tu, tv); col.push(shade * 0.95, shade, shade * 0.86);
            let qx = px * 0.6 + dx * 0.4, qy = ((py - ym) / bsy * (bs ? 0.35 : 1) + 0.3) * 0.6 + cy * 0.4, qz = pz * 0.6 + dz * 0.4; l = Math.hypot(qx, qy, qz) || 1;
            nor.push(qx / l, qy / l, qz / l);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      return g;
    };
    const oakGeo = coreGeo(OAK, 1), oakCards = cardGeo(OAK, 1, 82, 0.55), bushGeo = coreGeo(BUSH, 0.8), bushCards = cardGeo(BUSH, 0.8, 84, 0.5);
    // pine: stacked skirts with a jagged, drooping hem
    const skirt = (r, h, y, seg = 9) => {
      const g = new THREE.ConeGeometry(r, h, seg, 2, true), P = g.attributes.position, col = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) {
        const px = P.getX(i), py = P.getY(i), pz = P.getZ(i), rad = Math.hypot(px, pz), a = Math.atan2(pz, px), t = (py + h / 2) / h;
        const k = t < 0.05 ? 1 + 0.17 * Math.sin(a * 4 + y * 9) : t < 0.6 ? 1.07 : 1;
        P.setXYZ(i, px * k, py + y - (t < 0.05 ? 0.06 * r : 0), pz * k);
        const v = 0.6 + 0.48 * (rad / r);
        col[i * 3] = v * 0.9; col[i * 3 + 1] = v; col[i * 3 + 2] = v * 0.9;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
      return g.toNonIndexed();
    };
    const pineGeo = darken(mergeGeometries([skirt(0.5, 0.34, 0.27), skirt(0.44, 0.34, 0.4), skirt(0.36, 0.34, 0.53), skirt(0.27, 0.32, 0.66), skirt(0.15, 0.28, 0.8)]), 0.4);
    const PINE = [[0.86, 0, 0.2, 0, 0.17], [0.72, 0, 0.34, 0, 0.2], [0.58, 0, 0.48, 0, 0.23], [0.45, 0, 0.61, 0, 0.26], [0.32, 0, 0.74, 0, 0.3], [0.2, 0, 0.87, 0, 0.36], [0.1, 0, 0.98, 0, 0.5]];
    const pineCards = cardGeo(PINE, 0.25, 40, 0.6, 0.6, 0.42, false);
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.24, 1, 9, 5);
    { const P = trunkGeo.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i) + 0.5, a = Math.atan2(P.getZ(i), P.getX(i)), f = 1 + Math.pow(Math.max(0, 1 - y * 4), 2) * 0.9 + Math.sin(y * 9 + a * 3) * 0.04; P.setXYZ(i, P.getX(i) * f + Math.sin(y * 3) * 0.03, y, P.getZ(i) * f); } trunkGeo.computeVertexNormals(); }
    const rockGeo = new THREE.IcosahedronGeometry(1, 2);
    { const P = rockGeo.attributes.position, col = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i), d = 1 + n3(x * 1.1, y * 1.1, z * 1.1) * 0.32 + n3(x * 3.3 + 5, y * 3.3, z * 3.3) * 0.1;
        P.setXYZ(i, x * d, Math.max(-0.35, y * d), z * d);
        const moss = Math.max(0, y - 0.35) * 1.2, v = 0.8 + n3(x * 6, y * 6, z * 6) * 0.14;
        col[i * 3] = v * (1 - moss * 0.35); col[i * 3 + 1] = v * (1 - moss * 0.08); col[i * 3 + 2] = v * (1 - moss * 0.45);
      }
      rockGeo.setAttribute('color', new THREE.BufferAttribute(col, 3)); weld(rockGeo); }
    const sway = (mat, key, cards) => {
      mat.onBeforeCompile = sh => {
        sh.uniforms.uTime = this.windU;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float ph = instanceMatrix[3][0] * 0.07 + instanceMatrix[3][2] * 0.05;
          #else
            float ph = 0.0;
          #endif
          float sk = max(position.y + 0.3, 0.0);
          transformed.x += sin(uTime * 1.35 + ph) * 0.055 * sk + sin(uTime * 3.1 + ph * 2.0 + position.z * 3.0) * 0.012;
          transformed.z += sin(uTime * 1.05 + ph * 1.3) * 0.04 * sk;`);
        // cards are lit as one soft volume: do not flip the normal on back faces
        if (cards) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n  normal *= faceDirection;\n#endif');
      };
      mat.customProgramCacheKey = () => key;
      return mat;
    };
    const leafMat = sway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, normalMap: T.leafN, normalScale: new THREE.Vector2(0.9, 0.9), emissive: 0x0b1606 }), 'leaf-sway-v2');
    const cardMat = sway(new THREE.MeshStandardMaterial({ vertexColors: true, map: T.leafA, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8, emissive: 0x0b1606 }), 'leaf-cards-v1', true);
    const trunkMat = new THREE.MeshStandardMaterial({ map: T.bark, normalMap: T.barkN, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.95 });
    const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: T.rock, normalMap: T.rockN, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.94 });
    const trees = W.trees, pines = trees.filter(t => t.t === 0), others = trees.filter(t => t.t !== 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(1, trees.length));
    const pineM = new THREE.InstancedMesh(pineGeo, leafMat, Math.max(1, pines.length)), pineC = new THREE.InstancedMesh(pineCards, cardMat, Math.max(1, pines.length)), oakM = new THREE.InstancedMesh(oakGeo, leafMat, Math.max(1, others.length)), oakC = new THREE.InstancedMesh(oakCards, cardMat, Math.max(1, others.length));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color(), c2 = new THREE.Color(), LEAF = 1.3;
    trees.forEach((t, i) => {
      const h = hash(t.x, t.z), k = t.t === 1 ? 1.5 : 1.0;
      e.set(0, h * 6.28, 0); q.setFromEuler(e);
      m4.compose(p.set(t.x, gy(t) - 0.15, t.z), q, s.set(k * t.h / 9, t.h * (t.t === 0 ? 0.35 : 0.62) + 0.15, k * t.h / 9)); trunks.setMatrixAt(i, m4);
      trunks.setColorAt(i, c.setHex(t.t === 2 ? 0xe9e4d8 : t.t === 0 ? 0x6a4a30 : 0x5e4229));
    });
    pines.forEach((t, i) => {
      const h = hash(t.x, t.z); e.set(0, h * 6.28, 0); q.setFromEuler(e);
      m4.compose(p.set(t.x, gy(t) + t.h * 0.18, t.z), q, s.set(t.r, t.h * 0.85, t.r)); pineM.setMatrixAt(i, m4); pineC.setMatrixAt(i, m4);
      pineM.setColorAt(i, c.setHSL(0.36 + h * 0.05, 0.42, 0.19 + h * 0.07)); pineC.setColorAt(i, c2.copy(c).multiplyScalar(1.1));
    });
    others.forEach((t, i) => {
      const h = hash(t.x, t.z), h2 = hash(t.z, t.x); e.set(h * 0.3, h * 6.28, 0); q.setFromEuler(e);
      const birch = t.t === 2;
      m4.compose(p.set(t.x, gy(t) + t.h * (birch ? 0.68 : 0.64), t.z), q, birch ? s.set(t.r * 0.9, t.r * 1.5, t.r * 0.9) : s.set(t.r, t.r * 0.85, t.r)); oakM.setMatrixAt(i, m4); oakC.setMatrixAt(i, m4);
      if (h2 > 0.94) c.setHSL(0.08 + h * 0.04, 0.6, 0.4);            // the odd autumn tree
      else c.setHSL(birch ? 0.21 + h * 0.05 : 0.26 + h * 0.06, 0.5, birch ? 0.42 + h * 0.08 : 0.3 + h * 0.08);
      oakM.setColorAt(i, c); oakC.setColorAt(i, c2.copy(c).multiplyScalar(LEAF));
    });
    if (!trees.length) trunks.count = 0;
    if (!pines.length) pineM.count = pineC.count = 0;
    if (!others.length) oakM.count = oakC.count = 0;
    const bushes = new THREE.InstancedMesh(bushGeo, leafMat, Math.max(1, W.bushes.length)), bushC = new THREE.InstancedMesh(bushCards, cardMat, Math.max(1, W.bushes.length));
    W.bushes.forEach((b, i) => {
      const h = hash(b.x, b.z); e.set(0, h * 6.28, 0); q.setFromEuler(e);
      m4.compose(p.set(b.x, gy(b) - 0.05, b.z), q, s.set(b.r, b.r * 0.95, b.r)); bushes.setMatrixAt(i, m4); bushC.setMatrixAt(i, m4);
      bushes.setColorAt(i, c.setHSL(0.27 + h * 0.06, 0.52, 0.27 + h * 0.08)); bushC.setColorAt(i, c2.copy(c).multiplyScalar(LEAF));
    });
    if (!W.bushes.length) bushes.count = bushC.count = 0;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, W.rocks.length));
    W.rocks.forEach((r, i) => {
      const h = hash(r.x, r.z); e.set(h * 0.4, h * 9, h * 0.3); q.setFromEuler(e);
      m4.compose(p.set(r.x, gy(r) + r.h * 0.3, r.z), q, s.set(r.r, r.h * 0.85, r.r * 0.9)); rocks.setMatrixAt(i, m4);
      rocks.setColorAt(i, c.setHSL(0.13, 0.05, 0.46 + h * 0.16));
    });
    if (!W.rocks.length) rocks.count = 0;
        for (const m of [trunks, pineM, oakM, bushes, rocks]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); this.world.add(m); }
    for (const m of [oakC, bushC, pineC]) { m.castShadow = true; m.userData.noAO = true; m.computeBoundingSphere(); this.world.add(m); }
  }
  buildProps(W) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    if (W.lamps.length) {
      const pole = new THREE.CylinderGeometry(0.06, 0.09, 5.4, 6); pole.translate(0, 2.7, 0);
      const head = new THREE.BoxGeometry(0.5, 0.14, 0.5); head.translate(0, 5.45, 0);
      const pm = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.5, metalness: 0.5 }), W.lamps.length);
      const hm = new THREE.InstancedMesh(head, new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0x6b5a2a, roughness: 0.4 }), W.lamps.length);
      W.lamps.forEach((l, i) => { m4.compose(p.set(l.x, 0, l.z), q, s); pm.setMatrixAt(i, m4); hm.setMatrixAt(i, m4); });
      for (const m of [pm, hm]) { m.castShadow = true; m.computeBoundingSphere(); this.world.add(m); }
    }
    const metal = new THREE.MeshStandardMaterial({ color: 0xb7bcc2, roughness: 0.45, metalness: 0.6 });
    for (const si of W.silos) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(si.r, si.r, si.h, 24), metal); body.position.set(si.x, si.h / 2, si.z);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(si.r, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), metal); dome.position.set(si.x, si.h, si.z);
      for (const m of [body, dome]) { m.castShadow = true; m.receiveShadow = true; this.world.add(m); }
    }
    const stone = new THREE.MeshStandardMaterial({ color: 0xb9b3a6, roughness: 0.9 });
    for (const f of W.fountains) {
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(f.r, f.r + 0.1, 0.75, 28), stone); basin.position.set(f.x, 0.375, f.z);
      const water = new THREE.Mesh(new THREE.CylinderGeometry(f.r - 0.25, f.r - 0.25, 0.05, 28), this.fountainWater); water.position.set(f.x, 0.7, f.z);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 1.8, 12), stone); col.position.set(f.x, 1.2, f.z);
      for (const m of [basin, water, col]) { m.castShadow = true; m.receiveShadow = true; this.world.add(m); }
    }
    const yellow = new THREE.MeshStandardMaterial({ color: 0xe0a72e, roughness: 0.5, metalness: 0.3 });
    for (const c of W.cranes) {
      const jib = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 34), yellow); jib.position.set(c.x, 21.7, c.z + 10);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 2.6), yellow); cab.position.set(c.x, 23.2, c.z - 2);
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 14, 4), metal); line.position.set(c.x, 14.5, c.z + 22);
      for (const m of [jib, cab, line]) { m.castShadow = true; this.world.add(m); }
    }
  }
  buildZone() {
    const U = { time: { value: 0 }, uC: { value: new THREE.Vector2() }, uR: { value: 100 } };
    const wallMat = new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: `varying vec3 vW; varying float vDist; varying vec3 vN;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDist = length(mv.xyz);
          vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float time; uniform vec2 uC; uniform float uR; varying vec3 vW; varying float vDist; varying vec3 vN;
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
        void main(){
          vec2 d = vW.xz - uC; float arc = atan(d.y, d.x) * uR, y = vW.y;
          float n = fbm(vec2(arc * 0.045, y * 0.03 - time * 0.12));
          float n2 = fbm(vec2(arc * 0.11 + n * 2.0, y * 0.012 - time * 0.35));
          float streak = pow(n2, 3.0) * 2.4;
          vec2 gq = vec2(arc * 0.32, y * 0.32 - time * 0.25);
          vec2 gf = abs(fract(gq) - 0.5);
          float grid = smoothstep(0.44, 0.5, max(gf.x, gf.y)) * smoothstep(0.35, 0.75, n);
          float base = exp(-max(y, 0.0) * 0.55);
          float band = smoothstep(0.0, 1.0, sin(y * 0.18 - time * 2.2) * 0.5 + 0.5) * 0.25;
          float fade = 1.0 - smoothstep(70.0, 300.0, y);
          float near = 1.0 - smoothstep(30.0, 420.0, vDist);
          vec3 cA = vec3(0.32, 0.1, 0.72), cB = vec3(0.78, 0.55, 1.0);
          float close0 = 1.0 - smoothstep(15.0, 80.0, vDist);
          vec3 col = mix(cA, cB, n) + vec3(0.85, 0.65, 1.0) * ((grid * 0.9 + streak * 0.45) * close0) + vec3(0.7, 0.45, 1.0) * base * 0.9;
          float close = 1.0 - smoothstep(15.0, 80.0, vDist);
          float a = (0.06 + 0.16 * n + 0.3 * grid * close + 0.35 * base + 0.1 * streak * close + band * n * 0.6) * fade;
          a *= mix(0.1, 1.0, near * near);
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.7));
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 220, 1, true), wallMat);
    wall.frustumCulled = false; wall.renderOrder = 5; wall.userData.noAO = true;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 180, 1, true), new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true, opacity: 0.38, alphaMap: this.T.beamA, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    ring.frustumCulled = false; ring.userData.noAO = true;
    this.dyn.add(wall); this.dyn.add(ring);
    this.zone = { wall, ring, mat: wallMat, U };
  }
  updateZone(z) {
    if (!this.zone) return;
    const { wall, ring, U } = this.zone;
    wall.visible = !z.hide;
    if (z.hide) { ring.visible = false; return; }
    wall.position.set(z.x, 140, z.z); wall.scale.set(Math.max(0.5, z.r), 340, Math.max(0.5, z.r));
    U.uC.value.set(z.x, z.z); U.uR.value = Math.max(0.5, z.r);
    ring.visible = z.state !== 2;
    ring.position.set(z.tx, 6.5, z.tz); ring.scale.set(Math.max(0.5, z.tr), 13, Math.max(0.5, z.tr));
  }
  updateAirship(p, dt) {
    const A = this.airship; if (!A) return;
    A.visible = !!p;
    if (!p) return;
    A.position.set(p[0], 172, p[1]);
    A.rotation.y = Math.atan2(-p[2], -p[3]);
    for (const pr of A.userData.props) pr.rotation.z += dt * 18;
  }
  updateDrops(list) {
    const seen = new Set();
    for (const d of list) {
      seen.add(d[0]);
      let g = this.drops.get(d[0]);
      if (!g) { g = buildDrop(); this.drops.set(d[0], g); this.dyn.add(g); }
      g.position.set(d[1], d[2], d[3]);
      g.rotation.y += 0.01;
    }
    for (const [id, g] of this.drops) if (!seen.has(id)) { this.dyn.remove(g); this.drops.delete(id); }
  }
  frame(dt, camPos, focus) {
    this.time += dt;
    this.windU.value = this.time;
    if (this.grassU) this.grassU.uCam.value.set(focus.x, focus.z);
    this.updatePollen(camPos);
    this.sky.position.copy(camPos);
    this.skyMat.uniforms.uTime.value = this.time;
    this.clouds.position.x = camPos.x; this.clouds.position.z = camPos.z;
    this.T.cloud.offset.set(this.time * 0.0016 + camPos.x / 1900, this.time * 0.0004 + camPos.z / 1900);
    this.clouds2.position.x = camPos.x; this.clouds2.position.z = camPos.z;
    this.T.cloud2.offset.set(this.time * 0.0009 + camPos.x / 4600 + 0.37, camPos.z / 4600 + 0.21);
    if (this.T.waterN) this.T.waterN.offset.set(this.time * 0.015, this.time * 0.01);
    if (this.zone) this.zone.mat.uniforms.time.value = this.time;
    const fx = Math.round(focus.x * 2) / 2, fz = Math.round(focus.z * 2) / 2;
    this.sun.position.set(fx + SUN_DIR.x * 180, SUN_DIR.y * 180, fz + SUN_DIR.z * 180);
    this.sun.target.position.set(fx, 0, fz);
    if (this.items) this.items.update(this.time);
    if (this.street) this.street.update(this.time);
    if (this.chests) this.chests.update(this.time);
    this.fx.update(dt);
    if (this.muzzleLight.intensity > 0) this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 160);
  }
  updatePollen(c) {
    const P = this.pollen; if (!P) return;
    P.pts.visible = c.y < 30 && this.quality !== 'low';
    if (!P.pts.visible) return;
    const a = P.pts.geometry.attributes.position, t = this.time, wrap = (v, ctr, h) => ctr + ((((v - ctr + h) % (h * 2)) + h * 2) % (h * 2)) - h;
    for (let i = 0; i < P.N; i++) {
      const s = P.seed[i];
      a.array[i * 3] = wrap(s[0] + t * 0.35 + Math.sin(t * 0.6 + s[3]) * 0.8, c.x, 18);
      a.array[i * 3 + 1] = wrap(s[1] + Math.sin(t * 0.8 + s[3] * 2) * 0.5, c.y, 7);
      a.array[i * 3 + 2] = wrap(s[2] + t * 0.2 + Math.cos(t * 0.5 + s[3]) * 0.8, c.z, 18);
    }
    a.needsUpdate = true;
  }
  render() {
    if (this.quality === 'low' || !this.composer) this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }
}
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function addBox(B, b, col, sc) {
  const { x0, y0, z0, x1, y1, z1 } = b;
  const F = [
    [x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, 0],
    [x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, 0],
    [x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, 1],
    [x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, 1],
    [x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, 2],
    [x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, 2],
  ];
  for (let f = 0; f < 6; f++) {
    if (f === 3 && y0 <= 0.02) continue;
    const a = F[f], base = B.pos.length / 3;
    for (let k = 0; k < 4; k++) {
      const x = a[k * 3], y = a[k * 3 + 1], z = a[k * 3 + 2];
      B.pos.push(x, y, z); B.nrm.push(a[12], a[13], a[14]);
      const ax = a[15];
      B.uv.push((ax === 0 ? z : x) / sc, (ax === 1 ? z : y) / sc);
      B.col.push(col.r, col.g, col.b);
    }
    B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/* ---------------- loot views ---------------- */
class ItemsView {
  constructor(R) {
    this.R = R; this.dirty = true; this.list = [];
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 });
    const accMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3, emissive: 0x222222 });
    const CAP = 1500;
    const mk = (geo, m) => { const im = new THREE.InstancedMesh(geo, m, CAP); im.count = 0; im.frustumCulled = false; im.castShadow = true; R.dyn.add(im); return im; };
    this.w = {};
    for (const k of WKEYS) { const g = gunGeos(k); this.w[k] = { base: mk(g.base, gunMat), acc: mk(g.acc, accMat) }; }
    this.ammo = mk(colored(new THREE.BoxGeometry(0.34, 0.2, 0.24), 0xffffff), mat);
    this.bandage = mk(mergeGeometries([colored(new THREE.CylinderGeometry(0.11, 0.11, 0.26, 12).rotateZ(Math.PI / 2), 0xf1ebe0), colored(new THREE.CylinderGeometry(0.112, 0.112, 0.06, 12).rotateZ(Math.PI / 2), 0xe58f8f)]), mat);
    this.medkit = mk(mergeGeometries([bx(0.42, 0.26, 0.3, 0, 0, 0, 0xd8d8d8), bx(0.06, 0.18, 0.31, 0, 0, 0, 0xe53935), bx(0.18, 0.06, 0.31, 0, 0, 0, 0xe53935), bx(0.12, 0.04, 0.05, 0, 0.15, 0, 0x555555)]), mat);
    const flask = mergeGeometries([colored(new THREE.SphereGeometry(0.13, 14, 10), 0x49b4ff), colored(new THREE.CylinderGeometry(0.045, 0.06, 0.12, 10).translate(0, 0.15, 0), 0xbfe6ff), colored(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10).translate(0, 0.23, 0), 0x8a5a33)]);
    this.shield = mk(flask, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.1, emissive: 0x0a3050 }));
    const glowMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.RingGeometry(0.3, 0.55, 28); ring.rotateX(-Math.PI / 2);
    this.glow = new THREE.InstancedMesh(ring, glowMat, CAP); this.glow.count = 0; this.glow.frustumCulled = false; this.glow.userData.noAO = true; R.dyn.add(this.glow);
    const beam = mergeGeometries([new THREE.CylinderGeometry(0.035, 0.05, 8, 8, 1, true), new THREE.CylinderGeometry(0.11, 0.16, 8, 10, 1, true)]); beam.translate(0, 4, 0);
    this.beam = new THREE.InstancedMesh(beam, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.42, alphaMap: R.T.beamA, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), CAP);
    this.beam.count = 0; this.beam.frustumCulled = false; this.beam.userData.noAO = true; R.dyn.add(this.beam);
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.p = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1); this.c = new THREE.Color();
  }
  set(items) { this.items = items; this.dirty = true; }
  update(t) {
    if (!this.items) return;
    if (this.dirty) {
      this.dirty = false;
      this.groups = { ammo: [], b: [], m: [], s: [] };
      for (const k of WKEYS) this.groups[k] = [];
      for (const it of this.items.values()) {
        if (it.kind === 'w') this.groups[it.k].push(it);
        else if (it.kind === 'a') this.groups.ammo.push(it);
        else if (this.groups[it.kind]) this.groups[it.kind].push(it);
      }
      const c = this.c;
      for (const k of WKEYS) { const L = this.groups[k], W = this.w[k]; W.base.count = W.acc.count = L.length; L.forEach((it, i) => W.acc.setColorAt(i, c.set(RARITY[it.r].color))); if (W.acc.instanceColor) W.acc.instanceColor.needsUpdate = true; }
      this.groups.ammo.forEach((it, i) => this.ammo.setColorAt(i, c.set(AMMO[it.at].color)));
      this.ammo.count = this.groups.ammo.length; if (this.ammo.instanceColor) this.ammo.instanceColor.needsUpdate = true;
      this.bandage.count = this.groups.b.length; this.medkit.count = this.groups.m.length; this.shield.count = this.groups.s.length;
      let gi = 0, bi = 0;
      for (const k of WKEYS) for (const it of this.groups[k]) {
        this.glow.setColorAt(gi++, c.set(RARITY[it.r].color));
        if (it.r >= 2) this.beam.setColorAt(bi++, c.set(RARITY[it.r].color));
      }
      this.glow.count = gi; this.beam.count = bi;
      if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
      if (this.beam.instanceColor) this.beam.instanceColor.needsUpdate = true;
    }
    const { m4, q, e, p, s } = this;
    const place = (im, L, lift, rx) => {
      for (let i = 0; i < L.length; i++) {
        const it = L[i], ph = it.id * 1.7;
        e.set(rx, t * 1.3 + ph, 0); q.setFromEuler(e);
        m4.compose(p.set(it.x, it.y + lift + Math.sin(t * 2.4 + ph) * 0.05, it.z), q, s);
        im.setMatrixAt(i, m4);
      }
      im.instanceMatrix.needsUpdate = true;
    };
    let gi = 0, bi = 0;
    for (const k of WKEYS) {
      const L = this.groups[k], W = this.w[k];
      place(W.base, L, 0.42, 0); place(W.acc, L, 0.42, 0);
      for (const it of L) {
        m4.compose(p.set(it.x, it.y + 0.04, it.z), q.identity(), s); this.glow.setMatrixAt(gi++, m4);
        if (it.r >= 2) this.beam.setMatrixAt(bi++, m4);
      }
    }
    this.glow.instanceMatrix.needsUpdate = true; this.beam.instanceMatrix.needsUpdate = true;
    place(this.ammo, this.groups.ammo, 0.2, 0); place(this.bandage, this.groups.b, 0.22, 0); place(this.medkit, this.groups.m, 0.25, 0); place(this.shield, this.groups.s, 0.25, 0);
  }
}
class ChestsView {
  constructor(R) {
    this.R = R; this.dirty = true;
    const wood = 0x7b4a25, lid = 0x8e5a30, gold = 0xe8b23a;
    const body = [bx(1.0, 0.5, 0.62, 0, 0.25, 0, wood), bx(0.08, 0.52, 0.64, -0.32, 0.26, 0, gold), bx(0.08, 0.52, 0.64, 0.32, 0.26, 0, gold), bx(1.02, 0.05, 0.64, 0, 0.03, 0, 0x5a3418)];
    const lidParts = [bx(1.02, 0.2, 0.64, 0, 0.1, 0, lid), bx(0.09, 0.21, 0.65, -0.32, 0.1, 0, gold), bx(0.09, 0.21, 0.65, 0.32, 0.1, 0, gold), bx(0.16, 0.16, 0.05, 0, 0.02, -0.33, gold)];
    const closedLid = mergeGeometries(lidParts.map(g => g.clone().translate(0, 0.5, 0)));
    const openLid = mergeGeometries(lidParts.map(g => { const c = g.clone(); c.translate(0, 0, -0.32); c.rotateX(1.95); c.translate(0, 0.5, 0.32); return c; }));
    const closed = mergeGeometries([...body, closedLid]), open = mergeGeometries([...body, openLid]);
    const blue = 0x2f6f9e, white = 0xe8eef2;
    const sup = mergeGeometries([bx(1.2, 1.0, 1.2, 0, 0.5, 0, blue), bx(1.24, 0.1, 1.24, 0, 0.05, 0, white), bx(1.24, 0.1, 1.24, 0, 0.95, 0, white), bx(0.1, 1.0, 1.24, -0.57, 0.5, 0, white), bx(0.1, 1.0, 1.24, 0.57, 0.5, 0, white), bx(0.5, 0.12, 0.05, 0, 0.75, -0.62, 0x7fd3ff)]);
    const supOpen = mergeGeometries([bx(1.2, 0.8, 1.2, 0, 0.4, 0, blue), bx(1.24, 0.1, 1.24, 0, 0.05, 0, white), bx(0.1, 0.8, 1.24, -0.57, 0.4, 0, white), bx(0.1, 0.8, 1.24, 0.57, 0.4, 0, white)]);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 });
    const CAP = 400;
    const mk = g => { const im = new THREE.InstancedMesh(g, mat, CAP); im.count = 0; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; R.dyn.add(im); return im; };
    this.closed = mk(closed); this.open = mk(open); this.sup = mk(sup); this.supOpen = mk(supOpen);
    const ring = new THREE.RingGeometry(0.5, 1.05, 32); ring.rotateX(-Math.PI / 2);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffc94a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.glow = new THREE.InstancedMesh(ring, this.glowMat, CAP); this.glow.count = 0; this.glow.frustumCulled = false; this.glow.userData.noAO = true; R.dyn.add(this.glow);
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.p = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1);
  }
  set(chests) { this.chests = chests; this.dirty = true; }
  update(t) {
    if (!this.chests) return;
    this.glowMat.opacity = 0.35 + Math.sin(t * 3) * 0.15;
    if (!this.dirty) return;
    this.dirty = false;
    const { m4, q, e, p, s } = this;
    const n = { closed: 0, open: 0, sup: 0, supOpen: 0 };
    let g = 0;
    for (const c of this.chests.values()) {
      const key = c.supply ? (c.open ? 'supOpen' : 'sup') : (c.open ? 'open' : 'closed');
      e.set(0, (c.ry || 0) * Math.PI / 2, 0); q.setFromEuler(e);
      m4.compose(p.set(c.x, c.y, c.z), q, s);
      this[key].setMatrixAt(n[key]++, m4);
      if (!c.open) { m4.compose(p.set(c.x, c.y + 0.03, c.z), q, s); this.glow.setMatrixAt(g++, m4); }
    }
    for (const k in n) { this[k].count = n[k]; this[k].instanceMatrix.needsUpdate = true; }
    this.glow.count = g; this.glow.instanceMatrix.needsUpdate = true;
  }
}

/* ---------------- airship & supply drop ---------------- */
function buildAirship() {
  const g = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.6 });
  const band = new THREE.MeshStandardMaterial({ color: 0xd4502f, roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.5, metalness: 0.4 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), hull); body.scale.set(9, 9, 32); g.add(body);
  const b1 = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), band); b1.scale.set(9.08, 9.08, 6); b1.position.z = -6; g.add(b1);
  const gon = new THREE.Mesh(new THREE.BoxGeometry(4, 2.6, 11), dark); gon.position.y = -10; g.add(gon);
  const win = new THREE.Mesh(new THREE.BoxGeometry(4.05, 0.7, 9), new THREE.MeshStandardMaterial({ color: 0xffe8a0, emissive: 0x6a5420 })); win.position.y = -9.7; g.add(win);
  for (const [x, y, rz] of [[0, 8, 0], [0, -8, 0], [8, 0, Math.PI / 2], [-8, 0, Math.PI / 2]]) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6, 7), band); fin.position.set(x, y, 27); fin.rotation.z = rz; g.add(fin); }
  g.userData.props = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(5, 0.3, 0.3), dark); arm.position.set(s * 4, -9, 3); g.add(arm);
    const pr = new THREE.Group(); pr.position.set(s * 6.5, -9, 3.4);
    for (let i = 0; i < 3; i++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.2, 0.1), dark); bl.rotation.z = (i / 3) * Math.PI * 2; pr.add(bl); }
    g.add(pr); g.userData.props.push(pr);
  }
  g.traverse(n => { if (n.isMesh) n.castShadow = true; });
  return g;
}
function buildDrop() {
  const g = new THREE.Group();
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.0, 1.2), new THREE.MeshStandardMaterial({ color: 0x2f6f9e, roughness: 0.5, emissive: 0x0a2236 }));
  crate.position.y = 0.5; g.add(crate);
  const chute = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe94f4f, roughness: 0.7, side: THREE.DoubleSide }));
  chute.scale.y = 0.55; chute.position.y = 5.2; g.add(chute);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff });
  const pts = []; for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) pts.push(new THREE.Vector3(x, 1, z), new THREE.Vector3(x * 4.4, 5.2, z * 4.4));
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 60, 6, 1, true), new THREE.MeshBasicMaterial({ color: 0x7fd3ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  beacon.position.y = -30; beacon.userData.noAO = true; g.add(beacon);
  g.traverse(n => { if (n.isMesh) n.castShadow = true; });
  return g;
}

/* ---------------- effects ---------------- */
class Effects {
  constructor(R) {
    this.R = R;
    const tg = new THREE.BoxGeometry(1, 1, 1); tg.translate(0, 0, 0.5);
    this.tracers = [];
    for (let i = 0; i < 96; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      m.visible = false; m.frustumCulled = false; m.userData.noAO = true; R.scene.add(m); this.tracers.push({ m, t: 0, life: 0 });
    }
    this.ti = 0;
    this.flashes = [];
    for (let i = 0; i < 24; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: R.T.flash, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.visible = false; R.scene.add(s); this.flashes.push({ s, t: 0 });
    }
    this.fi = 0;
    // 3D muzzle flames (three crossed planes along the barrel)
    const fp = new THREE.PlaneGeometry(0.2, 0.62); fp.rotateX(Math.PI / 2); fp.translate(0, 0, 0.27);
    const flameGeo = mergeGeometries([fp, fp.clone().rotateZ(Math.PI / 3), fp.clone().rotateZ((Math.PI * 2) / 3)]);
    this.flames = [];
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({ map: R.T.flame, color: new THREE.Color(2.4, 1.8, 1.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide, fog: false }));
      m.visible = false; m.frustumCulled = false; m.userData.noAO = true; R.scene.add(m); this.flames.push({ m, t: 0 });
    }
    this.fli = 0;
    this.lights = [];
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffb560, 0, 11, 1.6); R.scene.add(l); this.lights.push(l); }
    this.li = 0;
    // bullet-hole decals
    const DC = this.DC = 320;
    const dg = new THREE.PlaneGeometry(1, 1);
    this.decals = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({ map: R.T.hole, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), DC);
    this.decals.count = 0; this.decals.frustumCulled = false; this.decals.userData.noAO = true; this.decals.receiveShadow = true;
    R.scene.add(this.decals);
    this.di = 0; this.dq = new THREE.Quaternion(); this.dq2 = new THREE.Quaternion(); this.dm = new THREE.Matrix4(); this.dv = new THREE.Vector3(); this.dn = new THREE.Vector3(); this.ds = new THREE.Vector3(); this.zAxis = new THREE.Vector3(0, 0, 1);
    const N = this.N = 2200;
    this.pp = new Float32Array(N * 3); this.pv = new Float32Array(N * 3); this.pc = new Float32Array(N * 3); this.ps = new Float32Array(N); this.pa = new Float32Array(N); this.pl = new Float32Array(N); this.pm = new Float32Array(N); this.pg = new Float32Array(N);
    for (let i = 0; i < N; i++) this.pp[i * 3 + 1] = -9999;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pp, 3)); g.setAttribute('pcolor', new THREE.BufferAttribute(this.pc, 3));
    g.setAttribute('psize', new THREE.BufferAttribute(this.ps, 1)); g.setAttribute('palpha', new THREE.BufferAttribute(this.pa, 1));
    this.pmat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 500 } },
      vertexShader: 'attribute vec3 pcolor; attribute float psize; attribute float palpha; uniform float scale; varying vec3 vC; varying float vA; void main(){ vC = pcolor; vA = palpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = psize * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vC; varying float vA;\nvoid main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard; gl_FragColor = vec4(vC, vA * (1.0 - d * 1.6));\n#include <colorspace_fragment>\n}',
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.pmat); this.points.frustumCulled = false;
    R.scene.add(this.points);
    this.pi = 0;
    this.col = new THREE.Color();
  }
  tracer(a, b, k) {
    const T = this.tracers[this.ti = (this.ti + 1) % this.tracers.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (len < 0.3) return;
    T.m.position.set(a[0], a[1], a[2]); T.m.lookAt(b[0], b[1], b[2]);
    const w = k === 'sniper' ? 0.05 : 0.025;
    T.m.scale.set(w, w, len);
    T.m.material.color.setHex(k === 'sniper' ? 0xdff6ff : 0xffe2a0);
    T.life = T.t = k === 'sniper' ? 0.35 : 0.07;
    T.m.visible = true;
  }
  flash(p, size = 0.5, target = null, light = true) {
    const F = this.flashes[this.fi = (this.fi + 1) % this.flashes.length];
    F.s.position.set(p[0], p[1], p[2]); F.s.scale.setScalar(size * (0.8 + Math.random() * 0.5)); F.s.material.rotation = Math.random() * 6.28;
    F.t = 0.05; F.s.visible = true;
    if (target) {
      const M = this.flames[this.fli = (this.fli + 1) % this.flames.length];
      M.m.position.set(p[0], p[1], p[2]); M.m.lookAt(target[0], target[1], target[2]); M.m.rotateZ(Math.random() * 6.28);
      const k = size * 1.6 * (0.8 + Math.random() * 0.45); M.m.scale.set(k, k, k * (0.8 + Math.random() * 0.6));
      M.t = 0.045; M.m.visible = true;
    }
    if (light && this.R.quality !== 'low') { const L = this.lights[this.li = (this.li + 1) % this.lights.length]; L.position.set(p[0], p[1], p[2]); L.intensity = 10 * size; }
  }
  spawn(x, y, z, vx, vy, vz, r, g, b, size, life, grav, alpha) {
    const i = this.pi = (this.pi + 1) % this.N;
    this.pp[i * 3] = x; this.pp[i * 3 + 1] = y; this.pp[i * 3 + 2] = z;
    this.pv[i * 3] = vx; this.pv[i * 3 + 1] = vy; this.pv[i * 3 + 2] = vz;
    this.pc[i * 3] = r; this.pc[i * 3 + 1] = g; this.pc[i * 3 + 2] = b;
    this.ps[i] = size; this.pl[i] = this.pm[i] = life; this.pa[i] = alpha; this.pg[i] = grav;
  }
  // bullet impact on the world: sparks along the surface normal, dust puff, bullet-hole decal
  impact(p, n, own) {
    const [x, y, z] = p, nx = n[0], ny = n[1], nz = n[2], q = this.R.quality === 'low' ? 0.5 : 1;
    if (y < -0.05 && ny > 0.9) { this.splash(p); return; }
    const ns = Math.round((own ? 9 : 6) * q);
    for (let k = 0; k < ns; k++) {
      const sp = 3 + Math.random() * 6;
      this.spawn(x, y, z, (nx + (Math.random() - 0.5) * 1.4) * sp, (ny + Math.random() * 0.8) * sp, (nz + (Math.random() - 0.5) * 1.4) * sp, 3.2, 2.0, 0.8, 0.03 + Math.random() * 0.02, 0.12 + Math.random() * 0.18, 14, 1);
    }
    const nd = Math.round((own ? 6 : 4) * q);
    for (let k = 0; k < nd; k++) {
      const sp = 0.5 + Math.random() * 1.2, v = 0.72 + Math.random() * 0.12;
      this.spawn(x + nx * 0.05, y + ny * 0.05, z + nz * 0.05, (nx + (Math.random() - 0.5)) * sp, (ny + Math.random() * 0.6) * sp, (nz + (Math.random() - 0.5)) * sp, v, v * 0.95, v * 0.86, 0.14 + Math.random() * 0.14, 0.5 + Math.random() * 0.4, -0.4, 0.42);
    }
    const i = this.di = (this.di + 1) % this.DC, s = 0.11 + Math.random() * 0.06;
    this.dn.set(nx, ny, nz);
    this.dq.setFromUnitVectors(this.zAxis, this.dn); this.dq2.setFromAxisAngle(this.dn, Math.random() * 6.28); this.dq.premultiply(this.dq2);
    this.dm.compose(this.dv.set(x + nx * 0.008, y + ny * 0.008, z + nz * 0.008), this.dq, this.ds.set(s, s, s));
    this.decals.setMatrixAt(i, this.dm); this.decals.count = Math.max(this.decals.count, i + 1); this.decals.instanceMatrix.needsUpdate = true;
  }
  splash(p) {
    for (let k = 0; k < 14; k++) { const a = Math.random() * 6.28, sp = 0.6 + Math.random() * 1.6; this.spawn(p[0], 0.0, p[2], Math.cos(a) * sp, 2.5 + Math.random() * 3, Math.sin(a) * sp, 0.85, 0.93, 1.0, 0.06 + Math.random() * 0.06, 0.5 + Math.random() * 0.3, 11, 0.85); }
  }
  // soft dust kicked up at the feet (landing, sprinting)
  dust(p, n = 8, power = 1) {
    if (this.R.quality === 'low') n = Math.ceil(n / 2);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.28, sp = (0.6 + Math.random() * 1.4) * power, v = 0.66 + Math.random() * 0.1;
      this.spawn(p[0] + Math.cos(a) * 0.2, p[1] + 0.08, p[2] + Math.sin(a) * 0.2, Math.cos(a) * sp, 0.25 + Math.random() * 0.5 * power, Math.sin(a) * sp, v, v * 0.92, v * 0.78, 0.25 + Math.random() * 0.3 * power, 0.7 + Math.random() * 0.5, -0.3, 0.32);
    }
  }
  sparkle(p, hex) {
    this.col.setHex(hex);
    for (let k = 0; k < 34; k++) {
      const a = Math.random() * 6.28, sp = 0.4 + Math.random() * 1.6;
      this.spawn(p[0] + Math.cos(a) * 0.3, p[1], p[2] + Math.sin(a) * 0.3, Math.cos(a) * sp, 1.5 + Math.random() * 2.5, Math.sin(a) * sp, this.col.r * 2.6, this.col.g * 2.6, this.col.b * 2.6, 0.04 + Math.random() * 0.04, 0.8 + Math.random() * 0.7, -0.6, 1);
    }
    if (this.R.quality !== 'low') { const L = this.lights[this.li = (this.li + 1) % this.lights.length]; L.position.set(p[0], p[1] + 0.4, p[2]); L.color.setHex(hex); L.intensity = 9; L.userData.slow = true; }
  }
  burst(p, hex, n, speed, size, life, grav = 9, alpha = 0.9) {
    this.col.setHex(hex);
    for (let k = 0; k < n; k++) {
      const i = this.pi = (this.pi + 1) % this.N;
      this.pp[i * 3] = p[0]; this.pp[i * 3 + 1] = p[1]; this.pp[i * 3 + 2] = p[2];
      this.pv[i * 3] = (Math.random() - 0.5) * speed * 2; this.pv[i * 3 + 1] = Math.random() * speed; this.pv[i * 3 + 2] = (Math.random() - 0.5) * speed * 2;
      const v = 0.8 + Math.random() * 0.4;
      this.pc[i * 3] = this.col.r * v; this.pc[i * 3 + 1] = this.col.g * v; this.pc[i * 3 + 2] = this.col.b * v;
      this.ps[i] = size * (0.6 + Math.random() * 0.8); this.pl[i] = this.pm[i] = life * (0.6 + Math.random() * 0.6); this.pa[i] = alpha; this.pg[i] = grav;
    }
  }
  trail(a, b) {
    const n = Math.min(60, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 3));
    for (let k = 0; k < n; k++) { const t = k / n; this.burst([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], 0xe8eef2, 1, 0.3, 0.35, 1.1, -0.3, 0.35); }
  }
  update(dt) {
    for (const T of this.tracers) { if (!T.m.visible) continue; T.t -= dt; if (T.t <= 0) { T.m.visible = false; continue; } T.m.material.opacity = Math.min(1, (T.t / T.life) * 1.4); }
    for (const F of this.flashes) { if (!F.s.visible) continue; F.t -= dt; if (F.t <= 0) F.s.visible = false; }
    for (const F of this.flames) { if (!F.m.visible) continue; F.t -= dt; if (F.t <= 0) F.m.visible = false; }
    for (const L of this.lights) if (L.intensity > 0) { L.intensity = Math.max(0, L.intensity - dt * (L.userData.slow ? 14 : 160)); if (!L.intensity) { L.userData.slow = false; L.color.setHex(0xffb560); } }
    const N = this.N;
    for (let i = 0; i < N; i++) {
      if (this.pl[i] <= 0) continue;
      this.pl[i] -= dt;
      if (this.pl[i] <= 0) { this.pa[i] = 0; this.pp[i * 3 + 1] = -9999; continue; }
      this.pv[i * 3 + 1] -= this.pg[i] * dt;
      const drag = Math.exp(-2.5 * dt);
      this.pv[i * 3] *= drag; this.pv[i * 3 + 2] *= drag;
      this.pp[i * 3] += this.pv[i * 3] * dt; this.pp[i * 3 + 1] += this.pv[i * 3 + 1] * dt; this.pp[i * 3 + 2] += this.pv[i * 3 + 2] * dt;
      this.pa[i] = Math.min(this.pa[i], (this.pl[i] / this.pm[i]) * 1.2);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.palpha.needsUpdate = true; g.attributes.pcolor.needsUpdate = true; g.attributes.psize.needsUpdate = true;
    const R = this.R, h = R.renderer.domElement.height;
    this.pmat.uniforms.scale.value = h / (2 * Math.tan((R.camera.fov * Math.PI) / 360));
  }
}
