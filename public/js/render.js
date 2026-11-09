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
import { SIZE, MAT, RARITY, AMMO, WKEYS, terrainH, riverX, raycast } from '/shared/sim.js';
import { buildCars, StreetProps, planPaths, buildPaths, buildPebbles, buildWheat } from './decor.js';

// final colour grade + vignette (runs after tone mapping, in display space)
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.34 }, uSat: { value: 1.14 }, uCon: { value: 1.07 }, uTint: { value: new THREE.Vector3(1.025, 1.0, 0.965) }, uTintMix: { value: new THREE.Vector4(0, 0, 0, 0) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig; uniform float uSat; uniform float uCon; uniform vec3 uTint; uniform vec4 uTintMix; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec3 col = c.rgb * uTint;
      float l = dot(col, vec3(0.299, 0.587, 0.114)); col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uCon + 0.5;
      col = mix(col, uTintMix.rgb, uTintMix.a);
      vec2 d = vUv - 0.5; col *= 1.0 - uVig * dot(d, d) * 1.7;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a); }`,
};
const shared = g => { g.userData.shared = true; return g; };

export const SUN_DIR = new THREE.Vector3(0.42, 0.8, 0.43).normalize();
const SKY = { top: new THREE.Color(0x3a78cf), horizon: new THREE.Color(0xc6def0), bottom: new THREE.Color(0x9cbdd2) };
const UVS = { 0: 3, 1: 2.4, 2: 4, 3: 2.2, 4: 2, 5: 2.5, 6: 1, 7: 1, 8: 6, 9: 3, 10: 1.3, 11: 2, 12: 4, 13: 1 };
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
function makeTextures() {
  const T = {};
  T.plaster = canvasTex(256, (g, s) => { g.fillStyle = '#ededed'; g.fillRect(0, 0, s, s); blotches(g, s, 14, 25, 70, 0.05); speckle(g, s, 9000, 0, 255, 0.02, 0.08); });
  T.brick = canvasTex(256, (g, s) => {
    g.fillStyle = '#b4b4b4'; g.fillRect(0, 0, s, s);
    const rows = 8, bh = s / rows, bw = s / 4;
    for (let r = 0; r < rows; r++) for (let c = -1; c < 5; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh, v = Math.floor(rnd(200, 248));
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(x + 2, y + bh - 6, bw - 4, 4);
    }
    speckle(g, s, 5000, 0, 255, 0.03, 0.1);
  });
  T.concrete = canvasTex(256, (g, s) => { g.fillStyle = '#dedede'; g.fillRect(0, 0, s, s); blotches(g, s, 18, 20, 60, 0.06); speckle(g, s, 12000, 0, 255, 0.03, 0.1, 1, 2); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 0, s, 2); g.fillRect(0, 0, 2, s); });
  T.wood = canvasTex(256, (g, s) => {
    const rows = 8, h = s / rows;
    for (let r = 0; r < rows; r++) {
      const v = Math.floor(rnd(190, 236)); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, r * h, s, h);
      g.strokeStyle = 'rgba(0,0,0,0.09)'; g.lineWidth = 1;
      for (let k = 0; k < 6; k++) { const y = r * h + rnd(3, h - 3), ph = rnd(0, 6); g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= s; x += 8) g.lineTo(x, y + Math.sin(x * 0.049 + ph) * 1.4); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,0.32)'; g.fillRect(0, r * h, s, 2); g.fillRect(Math.floor(rnd(10, s - 10)), r * h, 2, h);
    }
  });
  T.roof = canvasTex(256, (g, s) => {
    const rows = 8, h = s / rows, w = s / 8;
    g.fillStyle = '#777'; g.fillRect(0, 0, s, s);
    for (let r = 0; r < rows; r++) for (let c = -1; c < 9; c++) {
      const x = c * w + (r % 2 ? w / 2 : 0), y = r * h, v = rnd(200, 245), gr = g.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, `rgb(${v},${v},${v})`); gr.addColorStop(1, `rgb(${v * 0.68},${v * 0.68},${v * 0.68})`);
      g.fillStyle = gr; g.fillRect(x + 1, y, w - 2, h - 1);
    }
  });
  T.metal = canvasTex(128, (g, s) => { for (let x = 0; x < s; x++) { const v = Math.floor(205 + 38 * Math.sin((x / s) * Math.PI * 2 * 8)); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, s); } speckle(g, s, 1500, 0, 255, 0.03, 0.08); });
  T.asphalt = canvasTex(256, (g, s) => { g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, s, s); blotches(g, s, 10, 30, 80, 0.07); speckle(g, s, 16000, 40, 255, 0.05, 0.22, 1, 2.5); });
  T.grass = canvasTex(256, (g, s) => {
    g.fillStyle = '#d2d2d2'; g.fillRect(0, 0, s, s); blotches(g, s, 20, 15, 50, 0.07);
    for (let i = 0; i < 14000; i++) { const v = Math.floor(rnd(140, 255)), x = Math.random() * s, y = Math.random() * s; g.strokeStyle = `rgba(${v},${v},${v},0.55)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-1.5, 1.5), y - rnd(2, 6)); g.stroke(); }
  });
  T.crop = canvasTex(128, (g, s) => { g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, s, s); for (let i = 0; i < 900; i++) { const v = Math.floor(rnd(150, 255)), x = Math.random() * s; g.fillStyle = `rgba(${v},${v},${v},0.7)`; g.fillRect(x, Math.random() * s, 1.5, rnd(6, 20)); } });
  T.pave = canvasTex(256, (g, s) => { g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, s, s); const n = 4, w = s / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = Math.floor(rnd(215, 245)); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * w + 2, j * w + 2, w - 4, w - 4); } speckle(g, s, 5000, 0, 255, 0.03, 0.09); });
  T.dirt = canvasTex(256, (g, s) => { g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, s, s); blotches(g, s, 26, 12, 40, 0.1); speckle(g, s, 12000, 30, 255, 0.05, 0.2); });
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
  const std = (map, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ map, vertexColors: true, roughness: 0.92, metalness: 0 }, o));
  const M = {};
  M[MAT.PLASTER] = std(T.plaster); M[MAT.BRICK] = std(T.brick); M[MAT.CONCRETE] = std(T.concrete); M[MAT.WOOD] = std(T.wood, { roughness: 0.85 });
  M[MAT.ROOF] = std(T.roof, { roughness: 0.8 }); M[MAT.METAL] = std(T.metal, { roughness: 0.5, metalness: 0.35 }); M[MAT.TRIM] = std(null, { roughness: 0.45 });
  M[MAT.PAINT] = std(null, { roughness: 0.3, metalness: 0.25 }); M[MAT.ASPHALT] = std(T.asphalt, { roughness: 0.95 }); M[MAT.GRASS] = std(T.grass, { roughness: 1 });
  M[MAT.CROP] = std(T.crop, { roughness: 1 }); M[MAT.PAVE] = std(T.pave); M[MAT.DIRT] = std(T.dirt, { roughness: 1 });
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
const GUN_PARTS = {
  smg: [[0.07, 0.11, 0.36, 0, 0.02, -0.12, 'b'], [0.035, 0.035, 0.16, 0, 0.04, -0.38, 'm'], [0.05, 0.17, 0.06, 0, -0.09, -0.16, 'b'], [0.05, 0.12, 0.06, 0, -0.07, 0.02, 'b'], [0.035, 0.05, 0.2, 0, 0.03, 0.15, 'm'], [0.076, 0.022, 0.22, 0, 0.085, -0.12, 'a']],
  shotgun: [[0.07, 0.1, 0.3, 0, 0.02, -0.08, 'b'], [0.05, 0.05, 0.62, 0, 0.05, -0.52, 'm'], [0.045, 0.04, 0.5, 0, -0.01, -0.46, 'm'], [0.08, 0.075, 0.18, 0, -0.01, -0.44, 'w'], [0.06, 0.12, 0.32, 0, -0.03, 0.2, 'w'], [0.076, 0.022, 0.26, 0, 0.08, -0.1, 'a']],
  rifle: [[0.07, 0.12, 0.42, 0, 0.02, -0.14, 'b'], [0.065, 0.085, 0.26, 0, 0.03, -0.47, 'b'], [0.03, 0.03, 0.2, 0, 0.04, -0.69, 'm'], [0.05, 0.2, 0.08, 0, -0.11, -0.2, 'b', -0.25], [0.05, 0.12, 0.06, 0, -0.07, 0.04, 'b'], [0.06, 0.11, 0.26, 0, 0.0, 0.21, 'b'], [0.076, 0.03, 0.34, 0, 0.1, -0.2, 'a']],
  sniper: [[0.07, 0.1, 0.4, 0, 0.02, -0.1, 'b'], [0.035, 0.035, 0.72, 0, 0.04, -0.64, 'm'], [0.055, 0.055, 0.09, 0, 0.04, -1.0, 'm'], [0.065, 0.065, 0.36, 0, 0.15, -0.12, 'a'], [0.085, 0.085, 0.06, 0, 0.15, -0.32, 'm'], [0.085, 0.085, 0.06, 0, 0.15, 0.07, 'm'], [0.05, 0.1, 0.07, 0, -0.06, -0.12, 'b'], [0.05, 0.12, 0.06, 0, -0.07, 0.05, 'b'], [0.07, 0.14, 0.34, 0, -0.01, 0.25, 'o']],
};
const GUN_COL = { b: 0x2c3036, m: 0x5a5f66, w: 0x7a5232, o: 0x4d5a36, a: 0xffffff };
const gunGeoCache = {};
export function gunGeos(k) {
  if (gunGeoCache[k]) return gunGeoCache[k];
  const base = [], acc = [];
  for (const p of GUN_PARTS[k]) (p[6] === 'a' ? acc : base).push(bx(p[0], p[1], p[2], p[3], p[4], p[5], GUN_COL[p[6]], p[7] || 0));
  return (gunGeoCache[k] = { base: mergeGeometries(base), acc: mergeGeometries(acc) });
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
    if (this.grass) this.grass.visible = q !== 'low';
    this.resize();
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); }
  }
  setTint(r, g, b, a) { if (this.gradePass) this.gradePass.uniforms.uTintMix.value.set(r, g, b, a); }
  setupSky() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { top: { value: SKY.top }, horizon: { value: SKY.horizon }, bottom: { value: SKY.bottom }, sunDir: { value: SUN_DIR }, sunCol: { value: new THREE.Color(1.0, 0.86, 0.62) }, haze: { value: 0.35 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunCol; uniform float haze; varying vec3 vDir;
        void main(){ vec3 d = normalize(vDir); float h = d.y;
          vec3 col = h > 0.0 ? mix(horizon, top, pow(min(h * 1.25, 1.0), 0.62)) : mix(horizon, bottom, pow(min(-h * 3.0, 1.0), 0.5));
          float s = max(dot(d, sunDir), 0.0), low = 1.0 - clamp(sunDir.y * 1.6, 0.0, 1.0);
          // warm scattering around the sun, stronger along the horizon and when the sun is low
          vec2 hd = normalize(d.xz + 1e-4), hs = normalize(sunDir.xz + 1e-4);
          float az = max(dot(hd, hs), 0.0), band = exp(-abs(h) * 9.0);
          col = mix(col, sunCol * 1.05, band * pow(az, 3.0) * (0.18 + 0.5 * low));
          col = mix(col, horizon * 1.06, band * haze);
          col += sunCol * (pow(s, 1400.0) * 9.0 + pow(s, 90.0) * 0.5 + pow(s, 9.0) * (0.12 + 0.25 * low));
          col *= 1.0 - 0.12 * clamp(h, 0.0, 1.0);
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
    const G0 = -170, G1 = SIZE + 170, ST = 4, n = Math.round((G1 - G0) / ST) + 1;
    const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [];
    const c = new THREE.Color(), grassA = new THREE.Color(0x4c8833), grassB = new THREE.Color(0x6a9c3f), grassC = new THREE.Color(0x3e6e2f), meadow = new THREE.Color(0x8ea648);
    const sand = new THREE.Color(0xe0cd96), wet = new THREE.Color(0xb39f72), mud = new THREE.Color(0x7d6d4c);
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
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      uv[k * 2] = x / 4; uv[k * 2 + 1] = z / 4;
      if (i < n - 1 && j < n - 1) { const a = k, b = k + 1, d = k + n, e = k + n + 1; idx.push(a, d, b, b, d, e); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: this.T.grass, vertexColors: true, roughness: 1 }));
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
    const TILE = 92, COUNT = 48000, BL = 3, FLW = 5200, NV = COUNT * BL * 3 + FLW * 15;
    const pos = new Float32Array(NV * 3), base = new Float32Array(NV * 2), tip = new Float32Array(NV), colr = new Float32Array(NV * 3);
    const cb = new THREE.Color(), ct = new THREE.Color();
    let v = 0;
    for (let t = 0; t < COUNT; t++) {
      const bx = Math.random() * TILE, bz = Math.random() * TILE, hue = Math.random();
      cb.setHSL(0.27 + hue * 0.05, 0.55, 0.15 + hue * 0.05); ct.setHSL(0.25 + hue * 0.06, 0.5, 0.33 + hue * 0.1);
      for (let b = 0; b < BL; b++) {
        const a = Math.random() * Math.PI * 2, w = 0.035 + Math.random() * 0.03, h = 0.28 + Math.random() * 0.42;
        const ox = (Math.random() - 0.5) * 0.25, oz = (Math.random() - 0.5) * 0.25, lx = Math.cos(a) * w, lz = Math.sin(a) * w;
        const lean = (Math.random() - 0.5) * 0.18, tx = ox + Math.cos(a + 1.57) * lean, tz = oz + Math.sin(a + 1.57) * lean;
        const verts = [[ox - lx, 0, oz - lz, 0], [ox + lx, 0, oz + lz, 0], [tx, h, tz, 1]];
        for (const q of verts) {
          pos[v * 3] = q[0]; pos[v * 3 + 1] = q[1]; pos[v * 3 + 2] = q[2];
          base[v * 2] = bx; base[v * 2 + 1] = bz; tip[v] = q[3];
          const c = q[3] ? ct : cb; colr[v * 3] = c.r; colr[v * 3 + 1] = c.g; colr[v * 3 + 2] = c.b;
          v++;
        }
      }
    }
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
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aBase', new THREE.BufferAttribute(base, 2));
    g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1)); g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.grassU = { uCam: { value: new THREE.Vector2(SIZE / 2, SIZE / 2) }, uMask: { value: tex }, uTile: { value: TILE }, uSize: { value: SIZE } };
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.grassU, { uTime: this.windU });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aBase; attribute float aTip; uniform vec2 uCam; uniform float uTime; uniform sampler2D uMask; uniform float uTile; uniform float uSize;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `vec2 wp = uCam + mod(aBase - uCam + uTile * 0.5, uTile) - uTile * 0.5;
          float m = texture2D(uMask, wp / uSize).r;
          float s = m * (1.0 - smoothstep(uTile * 0.24, uTile * 0.48, length(wp - uCam)));
          s = s < 0.1 ? 0.0 : s;
          float wind = sin(uTime * 1.7 + wp.x * 0.11 + wp.y * 0.07) * 0.6 + sin(uTime * 2.9 + wp.x * 0.37 - wp.y * 0.23) * 0.25;
          vec3 transformed = vec3(wp.x + position.x * s + wind * 0.13 * aTip * s, position.y * s, wp.y + position.z * s + wind * 0.07 * aTip * s);`);
    };
    mat.customProgramCacheKey = () => 'grass-v1';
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
    const trunkGeo = new THREE.CylinderGeometry(0.17, 0.26, 1, 7); trunkGeo.translate(0, 0.5, 0);
    const pineGeo = mergeGeometries([
      (() => { const g = new THREE.ConeGeometry(1, 0.5, 8); g.translate(0, 0.27, 0); return g; })(),
      (() => { const g = new THREE.ConeGeometry(0.78, 0.45, 8); g.translate(0, 0.52, 0); return g; })(),
      (() => { const g = new THREE.ConeGeometry(0.52, 0.42, 8); g.translate(0, 0.77, 0); return g; })(),
    ]);
    const blob = (r, x, y, z) => { const g = new THREE.IcosahedronGeometry(r, 1); g.translate(x, y, z); return g; };
    const oakGeo = mergeGeometries([blob(0.9, 0, 0, 0), blob(0.65, 0.5, 0.2, 0.15), blob(0.6, -0.45, 0.12, -0.3), blob(0.55, 0.1, 0.45, -0.35)]);
    const bushGeo = mergeGeometries([blob(0.75, 0, 0.45, 0), blob(0.55, 0.45, 0.35, 0.1), blob(0.5, -0.4, 0.32, -0.15)]);
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
    leafMat.onBeforeCompile = sh => {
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
    };
    leafMat.customProgramCacheKey = () => 'leaf-sway-v1';
    const trunkMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
    const trees = W.trees;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    const pines = trees.filter(t => t.t === 0), others = trees.filter(t => t.t !== 0);
    const pineM = new THREE.InstancedMesh(pineGeo, leafMat, Math.max(1, pines.length)), oakM = new THREE.InstancedMesh(oakGeo, leafMat, Math.max(1, others.length));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    trees.forEach((t, i) => {
      const h = hash(t.x, t.z), k = t.t === 1 ? 1.5 : 1.0;
      e.set(0, h * 6.28, 0); q.setFromEuler(e);
      m4.compose(p.set(t.x, 0, t.z), q, s.set(k * t.h / 9, t.h * (t.t === 0 ? 0.35 : 0.62), k * t.h / 9)); trunks.setMatrixAt(i, m4);
      trunks.setColorAt(i, c.setHex(t.t === 2 ? 0xe4ded2 : 0x5b3e25));
    });
    pines.forEach((t, i) => {
      const h = hash(t.x, t.z); e.set(0, h * 6.28, 0); q.setFromEuler(e);
      m4.compose(p.set(t.x, t.h * 0.18, t.z), q, s.set(t.r, t.h * 0.85, t.r)); pineM.setMatrixAt(i, m4);
      pineM.setColorAt(i, c.setHSL(0.33 + h * 0.04, 0.42, 0.2 + h * 0.08));
    });
    others.forEach((t, i) => {
      const h = hash(t.x, t.z); e.set(h * 0.3, h * 6.28, 0); q.setFromEuler(e);
      const birch = t.t === 2;
      m4.compose(p.set(t.x, t.h * (birch ? 0.68 : 0.64), t.z), q, birch ? s.set(t.r * 0.9, t.r * 1.5, t.r * 0.9) : s.set(t.r, t.r * 0.85, t.r)); oakM.setMatrixAt(i, m4);
      oakM.setColorAt(i, c.setHSL(birch ? 0.22 + h * 0.05 : 0.27 + h * 0.05, 0.45, birch ? 0.38 + h * 0.08 : 0.27 + h * 0.08));
    });
    if (!pines.length) pineM.count = 0;
    if (!others.length) oakM.count = 0;
    const bushes = new THREE.InstancedMesh(bushGeo, leafMat, Math.max(1, W.bushes.length));
    W.bushes.forEach((b, i) => {
      const h = hash(b.x, b.z); e.set(0, h * 6.28, 0); q.setFromEuler(e);
      m4.compose(p.set(b.x, 0, b.z), q, s.set(b.r, b.r * 0.95, b.r)); bushes.setMatrixAt(i, m4);
      bushes.setColorAt(i, c.setHSL(0.28 + h * 0.05, 0.5, 0.24 + h * 0.07));
    });
    if (!W.bushes.length) bushes.count = 0;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, W.rocks.length));
    W.rocks.forEach((r, i) => {
      const h = hash(r.x, r.z); e.set(h * 0.6, h * 9, h * 0.4); q.setFromEuler(e);
      m4.compose(p.set(r.x, r.h * 0.35, r.z), q, s.set(r.r, r.h * 0.75, r.r * 0.9)); rocks.setMatrixAt(i, m4);
      rocks.setColorAt(i, c.setHSL(0.08, 0.05, 0.42 + h * 0.15));
    });
    if (!W.rocks.length) rocks.count = 0;
    for (const m of [trunks, pineM, oakM, bushes, rocks]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); this.world.add(m); }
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
    ring.position.set(z.tx, 1.2, z.tz); ring.scale.set(Math.max(0.5, z.tr), 2.4, Math.max(0.5, z.tr));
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
    for (const k of WKEYS) { const g = gunGeos(k); this.w[k] = { base: mk(g.base, mat), acc: mk(g.acc, accMat) }; }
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

/* ---------------- characters ---------------- */
const SKINS = ['#f1c9a5', '#d9a77e', '#b07a52', '#7d5136', '#e8b98f'];
const matCache = new Map();
function cmat(color, rough = 0.8, metal = 0, emissive) {
  const k = color + '|' + rough + '|' + metal + '|' + (emissive || '');
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); if (emissive) m.emissive = new THREE.Color(emissive); matCache.set(k, m); }
  return m;
}
const PANTS = ['#3b4048', '#4a4436', '#33402f', '#2f3a4a', '#4d3f36'];
const PACKS = ['#4b4f3a', '#5a4632', '#3d4a52', '#5b5a4a'];
const HAIR = ['#2a1d14', '#4a3020', '#7a5230', '#c9a060', '#1a1a1a', '#8a3a20'];
const rbCache = new Map();
function rbox(w, h, d) {
  const k = w + '|' + h + '|' + d;
  let g = rbCache.get(k);
  if (!g) { g = new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.32); g.userData.shared = true; rbCache.set(k, g); }
  return g;
}
function part(parent, w, h, d, x, y, z, m) { const mesh = new THREE.Mesh(rbox(w, h, d), m); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); return mesh; }
const gunBaseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.45 });
const rarityMats = RARITY.map(r => new THREE.MeshStandardMaterial({ color: r.color, roughness: 0.35, metalness: 0.3, emissive: new THREE.Color(r.color).multiplyScalar(0.25) }));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
function angLerp(a, b, t) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }

export class CharacterView {
  constructor(R, { color, name, tag }) {
    this.R = R;
    const root = this.root = new THREE.Group();
    const seed = [...(name || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0);
    const base = new THREE.Color(color);
    const outfit = cmat(color, 0.78), skin = cmat(SKINS[seed % SKINS.length], 0.62);
    const pants = cmat(PANTS[seed % PANTS.length], 0.9), boots = cmat('#2a211b', 0.8), sole = cmat('#151515', 0.9), glove = cmat('#23262b', 0.7);
    const vest = cmat(base.clone().multiplyScalar(0.5).getStyle(), 0.75), strap = cmat('#3a332a', 0.85), pad = cmat('#30353c', 0.7);
    const pack = cmat(PACKS[seed % PACKS.length], 0.9), roll = cmat('#7d6a4f', 0.95), helm = cmat(base.clone().multiplyScalar(0.72).getStyle(), 0.45, 0.15);
    const goggle = cmat('#1b2b38', 0.12, 0.6), eye = cmat('#1a1410', 0.4), lens = cmat('#5fb8e8', 0.1, 0.4, '#123548');
    this.hips = new THREE.Group(); this.hips.position.y = 0.94; root.add(this.hips);
    part(this.hips, 0.36, 0.2, 0.23, 0, 0.02, 0, pants);
    part(this.hips, 0.39, 0.065, 0.26, 0, 0.1, 0, strap);
    part(this.hips, 0.08, 0.06, 0.03, 0, 0.1, -0.135, cmat('#b89a5a', 0.4, 0.6));
    this.legs = [-1, 1].map(s => {
      const thigh = new THREE.Group(); thigh.position.set(0.1 * s, -0.04, 0); this.hips.add(thigh);
      part(thigh, 0.17, 0.47, 0.19, 0, -0.23, 0, pants);
      part(thigh, 0.07, 0.12, 0.05, 0.09 * s, -0.2, -0.02, strap);
      const knee = new THREE.Group(); knee.position.y = -0.46; thigh.add(knee);
      part(knee, 0.12, 0.1, 0.06, 0, -0.02, -0.095, pad);
      part(knee, 0.15, 0.42, 0.17, 0, -0.21, 0, pants);
      part(knee, 0.17, 0.12, 0.29, 0, -0.41, -0.045, boots);
      part(knee, 0.175, 0.035, 0.3, 0, -0.47, -0.045, sole);
      return { thigh, knee };
    });
    this.spine = new THREE.Group(); this.spine.position.y = 0.08; this.hips.add(this.spine);
    part(this.spine, 0.42, 0.55, 0.24, 0, 0.3, 0, outfit);
    part(this.spine, 0.46, 0.34, 0.29, 0, 0.38, 0, vest);
    for (const px of [-0.12, 0.12]) part(this.spine, 0.11, 0.09, 0.04, px, 0.3, -0.155, vest);
    part(this.spine, 0.06, 0.4, 0.3, 0.1, 0.42, 0, strap);
    for (const s of [-1, 1]) part(this.spine, 0.16, 0.09, 0.22, 0.27 * s, 0.58, 0, vest);
    part(this.spine, 0.34, 0.44, 0.18, 0, 0.33, 0.215, pack);
    part(this.spine, 0.26, 0.16, 0.06, 0, 0.26, 0.32, pack);
    part(this.spine, 0.4, 0.11, 0.12, 0, 0.6, 0.25, roll);
    this.neck = new THREE.Group(); this.neck.position.y = 0.6; this.spine.add(this.neck);
    part(this.neck, 0.11, 0.08, 0.11, 0, 0.02, 0, skin);
    part(this.neck, 0.25, 0.27, 0.25, 0, 0.17, 0, skin);
    for (const ex of [-0.055, 0.055]) part(this.neck, 0.035, 0.035, 0.02, ex, 0.19, -0.126, eye);
    part(this.neck, 0.08, 0.018, 0.02, 0, 0.115, -0.126, cmat('#5a3a32', 0.6));
    const hair = cmat(HAIR[(seed >> 1) % HAIR.length], 0.85), N = this.neck, look = seed % 5;
    if (look === 0) { // helmet + goggles
      part(N, 0.29, 0.15, 0.3, 0, 0.31, 0.01, helm); part(N, 0.31, 0.035, 0.31, 0, 0.245, 0.012, helm);
      part(N, 0.27, 0.06, 0.03, 0, 0.29, -0.158, goggle);
      for (const lx of [-0.06, 0.06]) part(N, 0.075, 0.045, 0.012, lx, 0.29, -0.175, lens);
    } else if (look === 1) { // cap
      part(N, 0.27, 0.11, 0.27, 0, 0.31, 0.005, helm); part(N, 0.23, 0.025, 0.15, 0, 0.265, -0.18, helm);
      part(N, 0.05, 0.03, 0.05, 0, 0.37, 0.005, vest); part(N, 0.26, 0.09, 0.07, 0, 0.21, 0.105, hair);
    } else if (look === 2) { // beanie
      const bm = cmat(['#c0392b', '#2e4a62', '#3f5a3a', '#d8a23a', '#4a4a4a'][seed % 5], 0.95);
      part(N, 0.275, 0.17, 0.28, 0, 0.33, 0.005, bm); part(N, 0.29, 0.06, 0.29, 0, 0.26, 0.005, bm);
      part(N, 0.09, 0.09, 0.09, 0, 0.43, 0.01, cmat('#eeeeee', 0.95));
    } else if (look === 3) { // short hair + headset
      part(N, 0.27, 0.1, 0.27, 0, 0.3, 0.012, hair); part(N, 0.27, 0.13, 0.06, 0, 0.23, 0.11, hair);
      const hs = cmat('#22252a', 0.5, 0.3);
      part(N, 0.3, 0.035, 0.05, 0, 0.345, 0, hs);
      for (const s of [-1, 1]) part(N, 0.045, 0.11, 0.11, 0.145 * s, 0.19, 0, hs);
      part(N, 0.02, 0.02, 0.12, 0.15, 0.13, -0.08, hs);
    } else { // bandana over hair
      const bd = cmat(['#b03a2e', '#2f5f8a', '#3a3a3a', '#6b7a3a'][seed % 4], 0.9);
      part(N, 0.27, 0.1, 0.27, 0, 0.31, 0.012, hair); part(N, 0.28, 0.055, 0.28, 0, 0.275, 0.008, bd);
      part(N, 0.05, 0.13, 0.025, 0.04, 0.22, 0.15, bd); part(N, 0.05, 0.11, 0.025, -0.02, 0.21, 0.152, bd);
    }
    this.arms = [-1, 1].map(s => {
      const sh = new THREE.Group(); sh.position.set(0.29 * s, 0.52, 0); this.spine.add(sh);
      part(sh, 0.14, 0.31, 0.14, 0, -0.15, 0, outfit);
      const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
      part(el, 0.12, 0.28, 0.12, 0, -0.14, 0, outfit);
      part(el, 0.125, 0.06, 0.125, 0, -0.26, 0, glove);
      part(el, 0.11, 0.11, 0.12, 0, -0.33, 0, glove);
      return { sh, el, s };
    });
    this.aim = new THREE.Group(); this.aim.position.set(0.24, 0.48, -0.06); this.spine.add(this.aim);
    this.gun = new THREE.Group(); this.gun.position.set(0.07, -0.02, -0.26); this.gun.scale.setScalar(1.3); this.aim.add(this.gun);
    this.glider = buildGlider(color); this.glider.visible = false; root.add(this.glider);
    if (tag) { this.tag = makeTag(tag); this.tag.position.y = 2.25; root.add(this.tag); }
    this.phase = 0; this.kick = 0; this.swap = 0; this.wcode = -1; this.deadT = -1; this.punch = 0; this.healPh = 0;
    this.crouchS = 0; this.sprintS = 0; this.airS = 0; this.lean = 0; this.yaw = 0; this.hipYaw = 0; this.skyS = 0; this.glideS = 0; this.t = Math.random() * 10;
    R.dyn.add(root);
  }
  setWeapon(code) {
    if (code === this.wcode) return;
    if (this.wcode !== -1) this.swap = 1;
    this.wcode = code;
    this.gun.clear();
    if (!code) return;
    const k = WKEYS[(code >> 3) - 1], r = code & 7;
    if (!k) return;
    const g = gunGeos(k);
    const b = new THREE.Mesh(g.base, gunBaseMat), a = new THREE.Mesh(g.acc, rarityMats[Math.min(4, r)]);
    b.castShadow = a.castShadow = true;
    this.gun.add(b, a);
  }
  fire() { this.kick = 1; }
  doPunch() { this.punch = 1; }
  remove() { this.R.dyn.remove(this.root); }
  // st: x,y,z,yaw,pitch,vx,vz,state,crouch,sprint,ads,onGround,reloading,healing,alive,hidden
  update(dt, st) {
    this.t += dt;
    const r = this.root;
    r.position.set(st.x, st.y, st.z);
    this.yaw = st.snapYaw ? st.yaw : angLerp(this.yaw, st.yaw, 1 - Math.exp(-18 * dt));
    r.rotation.y = this.yaw;
    if (!st.alive) {
      if (this.deadT < 0) this.deadT = 0;
      this.deadT += dt;
      const k = Math.min(1, this.deadT / 0.5), e = 1 - (1 - k) * (1 - k);
      r.rotation.x = e * 1.45; r.position.y = st.y + 0.1 - e * 0.15 - Math.max(0, this.deadT - 5) * 0.4;
      this.legs[0].thigh.rotation.x = lerp(this.legs[0].thigh.rotation.x, -0.3, k); this.legs[1].thigh.rotation.x = lerp(this.legs[1].thigh.rotation.x, 0.2, k);
      this.arms[0].sh.rotation.z = lerp(this.arms[0].sh.rotation.z, 1.2, k); this.arms[1].sh.rotation.z = lerp(this.arms[1].sh.rotation.z, -1.2, k);
      this.glider.visible = false;
      r.visible = this.deadT < 7;
      return;
    }
    this.deadT = -1; r.visible = true;
    const sky = st.state === 'sky', glide = st.state === 'glide';
    this.skyS = damp(this.skyS, sky ? 1 : 0, 8, dt); this.glideS = damp(this.glideS, glide ? 1 : 0, 8, dt);
    this.glider.visible = this.glideS > 0.5;
    if (this.glider.visible) this.glider.scale.setScalar(Math.min(1, this.glideS * 1.2));
    const fwdX = -Math.sin(this.yaw), fwdZ = -Math.cos(this.yaw);
    const vf = st.vx * fwdX + st.vz * fwdZ, vr = st.vx * -fwdZ + st.vz * fwdX, speed = Math.hypot(st.vx, st.vz);
    const ground = !sky && !glide;
    this.crouchS = damp(this.crouchS, ground && st.crouch ? 1 : 0, 14, dt);
    this.sprintS = damp(this.sprintS, ground && st.sprint ? 1 : 0, 10, dt);
    this.airS = damp(this.airS, ground && !st.onGround ? 1 : 0, 12, dt);
    const move = ground ? Math.min(1, speed / 4.5) : 0;
    this.phase += dt * speed * (1.7 + this.sprintS * 0.15 - this.crouchS * 0.2) * (vf < -0.4 ? -1 : 1);
    const sw = Math.sin(this.phase), cw = Math.cos(this.phase);
    const amp = move * (0.55 + this.sprintS * 0.35) * (1 - this.airS * 0.8);
    const targetHipYaw = ground && speed > 0.6 ? Math.max(-0.7, Math.min(0.7, Math.atan2(vr, Math.abs(vf) + 0.01) * 0.7)) * (vf < -0.4 ? -1 : 1) : 0;
    this.hipYaw = damp(this.hipYaw, targetHipYaw, 10, dt);
    this.hips.rotation.y = this.hipYaw; this.spine.rotation.y = -this.hipYaw;
    // legs
    for (let i = 0; i < 2; i++) {
      const L = this.legs[i], s = i === 0 ? 1 : -1;
      let th = s * sw * 0.75 * amp, kn = Math.max(0, -s * cw) * 1.0 * amp + 0.05;
      th = lerp(th, -1.15 + s * sw * 0.25 * move, this.crouchS); kn = lerp(kn, 1.75 - Math.max(0, s * cw) * 0.3 * move, this.crouchS);
      th = lerp(th, -0.55 - s * 0.15, this.airS); kn = lerp(kn, 0.95, this.airS);
      th = lerp(th, 0.25 + s * Math.sin(this.t * 7) * 0.08, this.skyS); kn = lerp(kn, 0.5, this.skyS);
      th = lerp(th, -0.15 + Math.sin(this.t * 2 + i) * 0.12, this.glideS); kn = lerp(kn, 0.35, this.glideS);
      L.thigh.rotation.x = th; L.knee.rotation.x = kn;
      L.thigh.rotation.z = (this.skyS * 0.35 + this.glideS * 0.08) * (i === 0 ? -1 : 1);
    }
    const bob = Math.abs(sw) * 0.05 * amp;
    this.hips.position.y = 0.94 - this.crouchS * 0.36 + bob + Math.sin(this.t * 2.1) * 0.006 * (1 - move);
    // spine lean / aim pitch
    const pitch = st.pitch || 0;
    this.lean = damp(this.lean, ground ? this.sprintS * -0.32 - this.crouchS * 0.22 + (vf > 1 ? -0.06 : 0) : 0, 8, dt);
    this.spine.rotation.x = this.lean + pitch * 0.3 * (1 - this.sprintS);
    this.neck.rotation.x = pitch * 0.35 * (1 - this.sprintS);
    // whole-body poses for skydive / glide
    r.rotation.x = -1.25 * this.skyS - 0.35 * this.glideS;
    // arms + weapon
    const hasGun = this.wcode > 0;
    this.kick = Math.max(0, this.kick - dt * 9); this.swap = Math.max(0, this.swap - dt * 3.5); this.punch = Math.max(0, this.punch - dt * 5);
    const relT = st.reloading ? (this.t * 2.2) % 1 : 0, rel = st.reloading ? Math.sin(relT * Math.PI) : 0;
    this.healPh = st.healing ? this.healPh + dt : 0;
    const heal = st.healing ? 1 : 0;
    const lower = Math.max(this.sprintS, heal, this.swap);
    const aimPitch = pitch * (1 - this.sprintS) - this.sprintS * 0.65 - heal * 0.9 - this.swap * 1.3;
    this.aim.rotation.x = aimPitch + this.kick * 0.12 - rel * 0.35;
    this.aim.rotation.z = rel * 0.5 + this.sprintS * 0.35;
    this.aim.rotation.y = this.sprintS * 0.5;
    this.gun.position.z = -0.32 + this.kick * 0.07;
    this.gun.visible = hasGun;
    const swing = Math.sin(this.phase) * this.sprintS;
    const [AL, AR] = this.arms;
    if (hasGun) {
      AR.sh.rotation.set(Math.PI / 2 + aimPitch * 0.9 - 0.35 + this.kick * 0.1 + swing * 0.3 * lower, 0, 0.12 + this.sprintS * 0.2);
      AR.el.rotation.set(-0.9 + this.sprintS * 0.3, 0, 0);
      AL.sh.rotation.set(Math.PI / 2 + aimPitch * 0.9 - 0.05 - rel * 0.9 - swing * 0.3 * lower, 0, -0.55 + this.sprintS * 0.15 - rel * 0.2);
      AL.el.rotation.set(-0.35 - rel * 0.8 - heal * 0.7, 0, 0);
    } else {
      const guard = 1 - this.sprintS;
      AR.sh.rotation.set(lerp(swing * 0.9, 1.25 + pitch * 0.5, guard) + this.punch * 0.6, 0, 0.15 * guard);
      AR.el.rotation.set(lerp(-0.5, -1.6 + this.punch * 1.5, guard), 0, 0);
      AL.sh.rotation.set(lerp(-swing * 0.9, 1.1 + pitch * 0.5, guard), 0, -0.15 * guard);
      AL.el.rotation.set(lerp(-0.5, -1.7, guard), 0, 0);
    }
    if (this.skyS > 0.01) {
      const k = this.skyS;
      for (const A of this.arms) { A.sh.rotation.x = lerp(A.sh.rotation.x, 0.25 + Math.sin(this.t * 6 + A.s) * 0.06, k); A.sh.rotation.z = lerp(A.sh.rotation.z, A.s * 1.35, k); A.el.rotation.x = lerp(A.el.rotation.x, -0.35, k); }
      this.aim.rotation.x = lerp(this.aim.rotation.x, -1.3, k);
    }
    if (this.glideS > 0.01) {
      const k = this.glideS;
      for (const A of this.arms) { A.sh.rotation.x = lerp(A.sh.rotation.x, Math.PI - 0.15, k); A.sh.rotation.z = lerp(A.sh.rotation.z, A.s * 0.35, k); A.el.rotation.x = lerp(A.el.rotation.x, -0.15, k); }
      this.aim.rotation.x = lerp(this.aim.rotation.x, -1.3, k);
      this.glider.rotation.z = Math.sin(this.t * 1.3) * 0.05 + (vr / 17) * 0.25;
    }
    if (this.tag) this.tag.visible = st.showTag !== false;
  }
}
function buildGlider(color) {
  const g = new THREE.Group();
  const shape = new THREE.Shape(); shape.moveTo(0, -1.6); shape.lineTo(2.6, 0.9); shape.lineTo(0, 0.45); shape.lineTo(-2.6, 0.9); shape.closePath();
  const wing = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide }));
  wing.rotation.x = Math.PI / 2; wing.position.y = 2.75; g.add(wing);
  const stripe = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }));
  stripe.rotation.x = Math.PI / 2; stripe.position.y = 2.74; stripe.scale.set(0.35, 1, 1); g.add(stripe);
  const barMat = cmat('#2b2f36', 0.5, 0.5);
  part(g, 0.04, 0.9, 0.04, 0.35, 2.3, 0.05, barMat); part(g, 0.04, 0.9, 0.04, -0.35, 2.3, 0.05, barMat); part(g, 0.8, 0.04, 0.04, 0, 1.86, 0.05, barMat);
  g.traverse(n => { if (n.isMesh) n.castShadow = true; });
  return g;
}
function makeTag(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 30px Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(250, g.measureText(text).width + 24);
  g.fillStyle = 'rgba(10,14,12,0.6)'; g.beginPath(); g.roundRect(128 - w / 2, 10, w, 44, 12); g.fill();
  g.fillStyle = '#fff'; g.fillText(text, 128, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  return s;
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
