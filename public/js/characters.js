// Characters and weapons: smooth procedural humanoid (merged per bone), two-bone arm IK so both hands
// hold the gun, corrected leg kinematics, and gun models built from extruded side profiles.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RARITY, WKEYS, WEAPONS } from '/shared/sim.js';

/* =====================================================================
   WEAPON MODELS — profile space: u = forward (muzzle), v = up, metres; origin = top of the pistol grip.
   Model space: forward = -Z, up = +Y.
   ===================================================================== */
const GC_ = { metal: 0x1d2024, steel: 0x3c4046, poly: 0x2a2d31, wood: 0x6b4526, olive: 0x4b5338, rubber: 0x131313, glass: 0x10202c, white: 0xffffff };
function paint(g, col, metal) {
  if (g.index) g = g.toNonIndexed();
  const c = new THREE.Color(col), n = g.attributes.position.count, ca = new Float32Array(n * 3), ma = new Float32Array(n);
  for (let i = 0; i < n; i++) { ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b; ma[i] = metal; }
  g.setAttribute('color', new THREE.BufferAttribute(ca, 3)); g.setAttribute('aMetal', new THREE.BufferAttribute(ma, 1));
  return g;
}
function gShape(pts, t, col, metal, bevel = 0.004, x = 0) {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])));
  s.closePath();
  const depth = Math.max(0.001, t - bevel * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -depth / 2); g.rotateY(Math.PI / 2); g.translate(x, 0, 0);
  return paint(g, col, metal);
}
const gBox = (u0, u1, v0, v1, t, col, metal, x = 0) => paint(new THREE.BoxGeometry(t, v1 - v0, u1 - u0).translate(x, (v0 + v1) / 2, -(u0 + u1) / 2), col, metal);
const gCyl = (u0, u1, v, r, col, metal, x = 0, seg = 10) => paint(new THREE.CylinderGeometry(r, r, u1 - u0, seg).rotateX(Math.PI / 2).translate(x, v, -(u0 + u1) / 2), col, metal);
const GUN_DEF = {
  rifle: C => ({
    base: [
      gShape([[-0.13, 0], [0.19, 0], [0.19, 0.07], [0.02, 0.078], [-0.13, 0.078]], 0.046, C.metal, 1),
      gShape([[0.19, 0.008], [0.47, 0.014], [0.47, 0.066], [0.19, 0.07]], 0.05, C.poly, 0),
      gCyl(0.47, 0.64, 0.04, 0.0095, C.steel, 1), gCyl(0.62, 0.69, 0.04, 0.014, C.metal, 1, 0, 8),
      gShape([[0.43, 0.066], [0.455, 0.066], [0.45, 0.118], [0.438, 0.118]], 0.012, C.metal, 1, 0.002),
      gShape([[-0.1, 0.078], [-0.04, 0.078], [-0.05, 0.112], [-0.09, 0.112]], 0.022, C.metal, 1, 0.003),
      gBox(-0.03, 0.19, 0.074, 0.086, 0.024, C.metal, 1), gBox(0.02, 0.1, 0.03, 0.052, 0.048, C.steel, 1),
      gShape([[0.045, 0.004], [0.11, 0.004], [0.148, -0.175], [0.085, -0.19]], 0.028, C.steel, 1),
      gShape([[-0.085, 0.004], [-0.035, 0.004], [-0.07, -0.115], [-0.125, -0.105]], 0.032, C.poly, 0, 0.006),
      gBox(-0.035, 0.045, -0.036, -0.029, 0.014, C.metal, 1), gBox(-0.005, 0.003, -0.026, 0, 0.008, C.metal, 1),
      gShape([[-0.13, 0.066], [-0.34, 0.06], [-0.36, 0.05], [-0.36, -0.07], [-0.33, -0.075], [-0.29, -0.01], [-0.13, 0.012]], 0.04, C.poly, 0, 0.006),
      gBox(-0.372, -0.36, -0.07, 0.052, 0.042, C.rubber, 0),
    ],
    acc: [gBox(0.215, 0.445, 0.03, 0.044, 0.054, C.white, 0.4), gBox(-0.3, -0.2, 0.02, 0.032, 0.043, C.white, 0.4)],
  }),
  smg: C => ({
    base: [
      gShape([[-0.1, 0], [0.2, 0], [0.2, 0.066], [-0.1, 0.07]], 0.044, C.metal, 1),
      gShape([[0.2, 0.012], [0.32, 0.016], [0.32, 0.058], [0.2, 0.062]], 0.04, C.poly, 0),
      gCyl(0.32, 0.385, 0.037, 0.009, C.steel, 1), gCyl(0.37, 0.4, 0.037, 0.013, C.metal, 1, 0, 8),
      gShape([[0.055, 0.004], [0.098, 0.004], [0.106, -0.2], [0.064, -0.2]], 0.024, C.steel, 1),
      gShape([[-0.072, 0.004], [-0.028, 0.004], [-0.06, -0.108], [-0.108, -0.098]], 0.03, C.poly, 0, 0.006),
      gShape([[0.215, 0.014], [0.255, 0.014], [0.245, -0.07], [0.21, -0.07]], 0.028, C.poly, 0, 0.006),
      gBox(-0.03, 0.05, -0.034, -0.028, 0.012, C.metal, 1), gBox(-0.07, 0.18, 0.066, 0.077, 0.02, C.metal, 1),
      gBox(-0.07, -0.05, 0.077, 0.098, 0.016, C.metal, 1), gBox(0.165, 0.18, 0.077, 0.1, 0.01, C.metal, 1),
      gBox(-0.31, -0.1, 0.04, 0.052, 0.008, C.steel, 1, 0.019), gBox(-0.31, -0.1, 0.04, 0.052, 0.008, C.steel, 1, -0.019),
      gShape([[-0.31, 0.07], [-0.33, 0.07], [-0.335, -0.045], [-0.31, -0.045]], 0.04, C.poly, 0),
    ],
    acc: [gBox(0, 0.19, 0.03, 0.042, 0.048, C.white, 0.4)],
  }),
  shotgun: C => ({
    base: [
      gShape([[-0.09, 0], [0.2, 0], [0.2, 0.068], [-0.09, 0.07]], 0.044, C.metal, 1),
      gCyl(0.2, 0.8, 0.052, 0.0125, C.steel, 1), gCyl(0.2, 0.7, 0.02, 0.0115, C.steel, 1), gCyl(0.69, 0.715, 0.02, 0.014, C.metal, 1),
      gBox(0.66, 0.68, 0.006, 0.066, 0.03, C.metal, 1),
      gShape([[0.33, -0.012], [0.53, -0.012], [0.53, 0.042], [0.33, 0.042]], 0.05, C.wood, 0, 0.008),
      gShape([[-0.09, 0.062], [-0.2, 0.052], [-0.43, 0.02], [-0.44, -0.1], [-0.4, -0.105], [-0.21, -0.025], [-0.13, -0.03], [-0.11, -0.085], [-0.07, -0.08], [-0.055, 0], [-0.09, 0]], 0.04, C.wood, 0, 0.006),
      gBox(-0.452, -0.44, -0.105, 0.022, 0.042, C.rubber, 0), gBox(-0.03, 0.05, -0.034, -0.028, 0.012, C.metal, 1),
      gBox(0.785, 0.795, 0.064, 0.074, 0.006, C.metal, 1),
    ],
    acc: [gBox(0, 0.19, 0.028, 0.04, 0.048, C.white, 0.4)],
  }),
  sniper: C => ({
    base: [
      gShape([[0.3, -0.012], [0.3, 0.03], [-0.1, 0.034], [-0.16, 0.05], [-0.42, 0.046], [-0.44, 0.03], [-0.44, -0.09], [-0.4, -0.1], [-0.22, -0.035], [-0.14, -0.035], [-0.115, -0.105], [-0.065, -0.1], [-0.045, -0.022], [0.12, -0.028]], 0.046, C.olive, 0, 0.006),
      gShape([[-0.2, 0.05], [-0.36, 0.048], [-0.36, 0.07], [-0.21, 0.072]], 0.04, C.poly, 0),
      gCyl(-0.09, 0.24, 0.05, 0.02, C.metal, 1, 0, 12), gCyl(0.24, 0.86, 0.05, 0.0105, C.steel, 1), gCyl(0.84, 0.92, 0.05, 0.017, C.metal, 1, 0, 8),
      gCyl(-0.07, 0.2, 0.118, 0.016, C.metal, 1, 0, 12), gCyl(0.17, 0.25, 0.118, 0.027, C.metal, 1, 0, 14), gCyl(-0.12, -0.065, 0.118, 0.022, C.metal, 1, 0, 14),
      gCyl(0.246, 0.25, 0.118, 0.023, C.glass, 1, 0, 14), gCyl(-0.121, -0.118, 0.118, 0.018, C.glass, 1, 0, 14),
      paint(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 10).translate(0, 0.146, -0.06), C.metal, 1),
      paint(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 10).rotateZ(Math.PI / 2).translate(0.026, 0.118, -0.06), C.metal, 1),
      gBox(-0.03, -0.01, 0.07, 0.105, 0.024, C.metal, 1), gBox(0.11, 0.13, 0.07, 0.105, 0.024, C.metal, 1),
      gShape([[0.03, -0.02], [0.1, -0.02], [0.1, -0.075], [0.035, -0.075]], 0.03, C.metal, 1),
      paint(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 8).rotateZ(Math.PI / 2).translate(0.04, 0.05, 0.03), C.steel, 1),
      paint(new THREE.SphereGeometry(0.012, 10, 8).translate(0.068, 0.05, 0.03), C.metal, 1),
      gBox(-0.04, 0.03, -0.05, -0.044, 0.012, C.metal, 1),
      gBox(0.3, 0.52, -0.022, -0.01, 0.008, C.metal, 1, 0.018), gBox(0.3, 0.52, -0.022, -0.01, 0.008, C.metal, 1, -0.018),
      gBox(-0.452, -0.44, -0.09, 0.046, 0.046, C.rubber, 0),
    ],
    acc: [gCyl(0.02, 0.07, 0.118, 0.0175, C.white, 0.4, 0, 12), gBox(-0.36, -0.22, 0, 0.012, 0.05, C.white, 0.4)],
  }),
};
// per weapon: gun origin relative to the shoulder pivot, muzzle, support-hand and magazine points (model space)
export const GUN_INFO = {
  smg:     { pos: [0, -0.065, -0.28], muzzle: [0, 0.037, -0.4], fore: [0, -0.035, -0.23], mag: [0, -0.12, -0.085] },
  shotgun: { pos: [0, -0.065, -0.36], muzzle: [0, 0.052, -0.8], fore: [0, 0.0, -0.27], mag: [0, -0.02, -0.1] },
  rifle:   { pos: [0, -0.065, -0.31], muzzle: [0, 0.04, -0.69], fore: [0, 0.0, -0.26], mag: [0, -0.12, -0.1] },
  sniper:  { pos: [0, -0.065, -0.36], muzzle: [0, 0.05, -0.92], fore: [0, -0.03, -0.22], mag: [0, -0.08, -0.065] },
};
const gunCache = {};
export function gunGeos(k) {
  if (gunCache[k]) return gunCache[k];
  const d = (GUN_DEF[k] || GUN_DEF.rifle)(GC_);
  const base = mergeGeometries(d.base), acc = mergeGeometries(d.acc);
  base.userData.shared = acc.userData.shared = true;
  return (gunCache[k] = { base, acc });
}
// one material for every gun: per-vertex metal flag separates steel from polymer / wood
export const gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.85 });
gunMat.onBeforeCompile = sh => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMetal; varying float vMetal;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMetal = aMetal;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vMetal;')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.8, roughnessFactor, vMetal);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vMetal;');
};
gunMat.customProgramCacheKey = () => 'gun-metal-v1';
export const rarityMats = RARITY.map(r => new THREE.MeshStandardMaterial({ color: r.color, roughness: 0.35, metalness: 0.3, emissive: new THREE.Color(r.color).multiplyScalar(0.22) }));

/* =====================================================================
   BODY GEOMETRY HELPERS
   ===================================================================== */
const GC = new Map();
function cached(key, make) { let g = GC.get(key); if (!g) { g = make(); if (g.index) g = g.toNonIndexed(); g.userData.shared = true; GC.set(key, g); } return g; }
const limbG = (rt, rb, len, seg = 12) => cached(`l${rt},${rb},${len},${seg}`, () => mergeGeometries([
  new THREE.CylinderGeometry(rt, rb, len, seg, 1, true).toNonIndexed(),
  new THREE.SphereGeometry(rt, seg, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, len / 2, 0).toNonIndexed(),
  new THREE.SphereGeometry(rb, seg, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, -len / 2, 0).toNonIndexed(),
]));
const ballG = (r, ws = 14, hs = 10) => cached(`b${r},${ws},${hs}`, () => new THREE.SphereGeometry(r, ws, hs));
const domeG = (r, ext = 0) => cached(`d${r},${ext}`, () => new THREE.SphereGeometry(r, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2 + ext));
const boxG = (w, h, d, rad) => cached(`x${w},${h},${d},${rad}`, () => new RoundedBoxGeometry(w, h, d, 2, rad === undefined ? Math.min(w, h, d) * 0.3 : rad));
const cylG = (rt, rb, h, seg = 14) => cached(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
const latheG = (key, pts, seg = 20) => cached('lathe' + key, () => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg));
const torusG = (r, t, arc) => cached(`t${r},${t},${arc}`, () => new THREE.TorusGeometry(r, t, 6, 14, arc));
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
class Bone {
  constructor() { this.geos = []; }
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = geo.clone();
    g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)));
    _c.set(color);
    const n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = _c.r; arr[i * 3 + 1] = _c.g; arr[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.geos.push(g);
    return this;
  }
  mesh(parent, mat) {
    const g = mergeGeometries(this.geos);
    for (const x of this.geos) x.dispose();
    const m = new THREE.Mesh(g, mat); m.castShadow = true; parent.add(m);
    return m;
  }
}
const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.02 });
const SKINS = ['#f0c8a4', '#dba981', '#b47d55', '#7f5338', '#e7b78d', '#c98f66'];
const PANTS = ['#3a3f47', '#4a4538', '#34402f', '#2f3948', '#4c4037', '#52504a'];
const PACKS = ['#4a4e39', '#59452f', '#3c4850', '#5a5948'];
const HAIR = ['#2a1d14', '#4a3020', '#7a5230', '#c9a060', '#1a1a1a', '#8a3a20'];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const smooth = x => x * x * (3 - 2 * x);
function angLerp(a, b, t) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
const shade = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
const SCALE = 0.92, THIGH = 0.44, SHIN = 0.48, UPPER = 0.3, FORE = 0.33;

/* ---------- two-bone IK (spine space): shoulder → elbow → palm reaches T ---------- */
const _d = new THREE.Vector3(), _pole = new THREE.Vector3(), _up = new THREE.Vector3(), _fore = new THREE.Vector3(), _w = new THREE.Vector3(), _E = new THREE.Vector3();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _bm = new THREE.Matrix4();
function solveArm(A, T) {
  _d.subVectors(T, A.S);
  let d = _d.length();
  if (d < 1e-4) return;
  _d.multiplyScalar(1 / d);
  d = Math.min(UPPER + FORE - 0.004, Math.max(Math.abs(UPPER - FORE) + 0.02, d));
  const angA = Math.acos(clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1));
  _pole.set(A.s * 0.75, -1, 0.35);                       // elbows point down, outward and slightly back
  _pole.addScaledVector(_d, -_pole.dot(_d));
  if (_pole.lengthSq() < 1e-6) _pole.set(A.s, 0, 0);
  _pole.normalize();
  _up.copy(_d).multiplyScalar(Math.cos(angA)).addScaledVector(_pole, Math.sin(angA));
  _E.copy(A.S).addScaledVector(_up, UPPER);
  _fore.copy(A.S).addScaledVector(_d, d).sub(_E).normalize();
  const c = clamp(_fore.dot(_up), -1, 1);
  _w.copy(_fore).addScaledVector(_up, -c);
  if (_w.lengthSq() < 1e-8) _w.copy(_pole).multiplyScalar(-1);
  _w.normalize();
  _Y.copy(_up).multiplyScalar(-1); _Z.copy(_w).multiplyScalar(-1); _X.crossVectors(_Y, _Z);
  A.sh.quaternion.setFromRotationMatrix(_bm.makeBasis(_X, _Y, _Z));
  A.el.rotation.set(Math.acos(c), 0, 0);
}
const _gm = new THREE.Matrix4(), _tR = new THREE.Vector3(), _tL = new THREE.Vector3(), _k1 = new THREE.Vector3(), _k2 = new THREE.Vector3(), _k3 = new THREE.Vector3(), _k4 = new THREE.Vector3(), _k5 = new THREE.Vector3();

export class CharacterView {
  constructor(R, { color, name, tag }) {
    this.R = R;
    const root = this.root = new THREE.Group();
    const body = this.body = new THREE.Group(); body.scale.setScalar(SCALE); root.add(body);
    const seed = [...(name || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0);
    const base = new THREE.Color(color).offsetHSL(0, -0.1, -0.05), jacket = '#' + base.getHexString();
    const jacketD = shade(jacket, 0.72), vest = shade(jacket, 0.42), vestD = shade(jacket, 0.3);
    const skin = SKINS[seed % SKINS.length], skinD = shade(skin, 0.86), hair = HAIR[(seed >> 1) % HAIR.length];
    const pants = PANTS[seed % PANTS.length], pantsD = shade(pants, 0.75), boots = '#2b221b', sole = '#121212', glove = '#1f2226', strap = '#39332a', pad = '#2a2e34';
    const pack = PACKS[seed % PACKS.length], packD = shade(pack, 0.75), helm = '#' + new THREE.Color(color).offsetHSL(0, -0.25, -0.18).getHexString(), dark = '#1c1f23';

    this.hips = new THREE.Group(); this.hips.position.y = 0.94; body.add(this.hips);
    new Bone().add(boxG(0.33, 0.2, 0.21, 0.07), pants, 0, 0.02, 0)
      .add(boxG(0.075, 0.14, 0.1, 0.02), strap, 0.172, 0, 0.005).add(boxG(0.06, 0.11, 0.09, 0.02), strap, -0.168, 0.02, -0.03)
      .mesh(this.hips, bodyMat);
    this.legs = [-1, 1].map(s => {
      const thigh = new THREE.Group(); thigh.position.set(0.095 * s, -0.02, 0); this.hips.add(thigh);
      new Bone().add(limbG(0.088, 0.066, THIGH), pants, 0, -THIGH / 2, 0).add(boxG(0.035, 0.13, 0.11, 0.012), pantsD, 0.074 * s, -0.2, 0).mesh(thigh, bodyMat);
      const knee = new THREE.Group(); knee.position.y = -THIGH; thigh.add(knee);
      new Bone().add(ballG(0.068), pants).add(boxG(0.1, 0.11, 0.05, 0.02), pad, 0, -0.01, -0.062).add(limbG(0.064, 0.05, 0.3), pants, 0, -0.17, 0)
        .add(limbG(0.06, 0.058, 0.12), boots, 0, -0.34, 0).add(boxG(0.105, 0.085, 0.26, 0.035), boots, 0, -0.425, -0.055).add(boxG(0.11, 0.03, 0.27, 0.012), sole, 0, -0.465, -0.055)
        .mesh(knee, bodyMat);
      return { thigh, knee, len: 0.94 };
    });

    this.spine = new THREE.Group(); this.spine.position.y = 0.08; this.hips.add(this.spine);
    const torso = latheG('torso', [[0.148, -0.03], [0.156, 0.06], [0.17, 0.2], [0.19, 0.34], [0.2, 0.44], [0.19, 0.52], [0.14, 0.575], [0.08, 0.61], [0.06, 0.64]]);
    const plate = latheG('vest', [[0.165, 0.08], [0.182, 0.18], [0.204, 0.34], [0.213, 0.45], [0.2, 0.5], [0.165, 0.525]]);
    const pouch = boxG(0.065, 0.12, 0.045, 0.012);
    new Bone().add(torso, jacket, 0, 0, 0, 0, 0, 0, 1, 1, 0.64).add(plate, vest, 0, 0, 0, 0, 0, 0, 1, 1, 0.68)
      .add(boxG(0.25, 0.25, 0.04, 0.015), vest, 0, 0.33, -0.132)
      .add(pouch, vestD, -0.085, 0.2, -0.145).add(pouch, vestD, 0, 0.2, -0.15).add(pouch, vestD, 0.085, 0.2, -0.145)
      .add(boxG(0.045, 0.09, 0.035, 0.01), dark, -0.115, 0.45, -0.135).add(cylG(0.004, 0.004, 0.14, 5), dark, -0.115, 0.56, -0.135)
      .add(boxG(0.06, 0.03, 0.27, 0.012), vest, -0.11, 0.565, 0).add(boxG(0.06, 0.03, 0.27, 0.012), vest, 0.11, 0.565, 0)
      .add(ballG(0.083), jacket, -0.215, 0.52, 0).add(ballG(0.083), jacket, 0.215, 0.52, 0)
      .add(cylG(0.078, 0.086, 0.05, 14), jacketD, 0, 0.615, 0)
      .add(cylG(0.166, 0.166, 0.05, 18), strap, 0, 0, 0, 0, 0, 0, 1, 1, 0.66).add(boxG(0.06, 0.045, 0.02, 0.006), '#b89a5a', 0, 0, -0.112)
      .add(boxG(0.3, 0.4, 0.17, 0.05), pack, 0, 0.33, 0.215).add(boxG(0.3, 0.1, 0.19, 0.04), packD, 0, 0.52, 0.21).add(boxG(0.22, 0.2, 0.06, 0.025), packD, 0, 0.27, 0.32)
      .add(boxG(0.05, 0.18, 0.1, 0.02), packD, -0.17, 0.25, 0.21).add(boxG(0.05, 0.18, 0.1, 0.02), packD, 0.17, 0.25, 0.21)
      .add(limbG(0.06, 0.06, 0.3), '#7d6a4f', 0, 0.61, 0.235, 0, 0, Math.PI / 2)
      .mesh(this.spine, bodyMat);

    this.neck = new THREE.Group(); this.neck.position.y = 0.62; this.neck.rotation.order = 'YXZ'; this.spine.add(this.neck);
    const H = new Bone(), eye = ballG(0.02, 8, 6), pupil = ballG(0.011, 8, 6), brow = boxG(0.045, 0.012, 0.015, 0.004), ear = ballG(0.022, 8, 6);
    H.add(cylG(0.05, 0.056, 0.1, 12), skin, 0, 0.03, 0)
      .add(ballG(0.118, 18, 14), skin, 0, 0.175, 0, 0, 0, 0, 0.94, 1.12, 1).add(ballG(0.085, 14, 10), skin, 0, 0.105, -0.022, 0, 0, 0, 0.95, 0.8, 1)
      .add(eye, '#f1ede4', -0.043, 0.185, -0.096).add(eye, '#f1ede4', 0.043, 0.185, -0.096).add(pupil, '#20160f', -0.043, 0.185, -0.112).add(pupil, '#20160f', 0.043, 0.185, -0.112)
      .add(brow, hair, -0.043, 0.216, -0.104).add(brow, hair, 0.043, 0.216, -0.104)
      .add(boxG(0.028, 0.045, 0.03, 0.01), skinD, 0, 0.155, -0.113).add(boxG(0.05, 0.01, 0.01, 0.003), '#7a4038', 0, 0.105, -0.102)
      .add(ear, skinD, -0.112, 0.17, 0.005, 0, 0, 0, 0.5, 1, 0.8).add(ear, skinD, 0.112, 0.17, 0.005, 0, 0, 0, 0.5, 1, 0.8);
    const look = seed % 5, hairBack = () => H.add(ballG(0.121, 14, 10), hair, 0, 0.165, 0.022, 0, 0, 0, 1, 0.9, 1);
    if (look === 0) { // helmet + goggles
      H.add(domeG(0.136), helm, 0, 0.2, 0.004, 0, 0, 0, 1, 0.98, 1.08).add(cylG(0.139, 0.139, 0.022, 18), helm, 0, 0.203, 0.004, 0, 0, 0, 1, 1, 1.08)
        .add(boxG(0.24, 0.05, 0.02, 0.008), dark, 0, 0.272, -0.141, -0.25).add(boxG(0.085, 0.04, 0.012, 0.005), '#4fa8d8', -0.05, 0.272, -0.153, -0.25).add(boxG(0.085, 0.04, 0.012, 0.005), '#4fa8d8', 0.05, 0.272, -0.153, -0.25)
        .add(boxG(0.012, 0.13, 0.012, 0.004), dark, -0.116, 0.13, -0.01).add(boxG(0.012, 0.13, 0.012, 0.004), dark, 0.116, 0.13, -0.01);
    } else if (look === 1) { // cap
      hairBack();
      H.add(domeG(0.126), helm, 0, 0.21, 0, 0, 0, 0, 1, 0.9, 1.05).add(boxG(0.19, 0.014, 0.13, 0.006), helm, 0, 0.222, -0.165, 0.08).add(ballG(0.012, 8, 6), vest, 0, 0.325, 0);
    } else if (look === 2) { // beanie
      const bc = ['#b8392c', '#2e4a62', '#3f5a3a', '#d09a36', '#4a4a4a'][seed % 5];
      H.add(domeG(0.13, 0.25), bc, 0, 0.2, 0.004, 0, 0, 0, 1, 1.12, 1.04).add(cylG(0.134, 0.134, 0.05, 18), shade(bc, 0.8), 0, 0.215, 0.004, 0, 0, 0, 1, 1, 1.04).add(ballG(0.035, 10, 8), '#e9e6df', 0, 0.36, 0.004);
    } else if (look === 3) { // hair + headset
      hairBack();
      H.add(domeG(0.125, 0.3), hair, 0, 0.195, 0.012, 0, 0, 0, 1, 1.02, 1.06).add(torusG(0.128, 0.011, Math.PI), dark, 0, 0.19, 0)
        .add(cylG(0.042, 0.042, 0.035, 12), dark, -0.126, 0.17, 0, 0, 0, Math.PI / 2).add(cylG(0.042, 0.042, 0.035, 12), dark, 0.126, 0.17, 0, 0, 0, Math.PI / 2)
        .add(cylG(0.005, 0.005, 0.11, 5), dark, 0.115, 0.125, -0.055, Math.PI / 2 - 0.4).add(ballG(0.012, 8, 6), dark, 0.115, 0.105, -0.108);
    } else { // bandana
      const bd = ['#a8382c', '#2f5f8a', '#3a3a3a', '#6b7a3a'][seed % 4];
      hairBack();
      H.add(domeG(0.125, 0.3), hair, 0, 0.195, 0.012, 0, 0, 0, 1, 1.02, 1.06).add(cylG(0.127, 0.127, 0.05, 18), bd, 0, 0.245, 0.006, 0, 0, 0, 1, 1, 1.05)
        .add(boxG(0.05, 0.12, 0.02, 0.006), bd, 0.03, 0.19, 0.137, 0.15).add(boxG(0.05, 0.1, 0.02, 0.006), bd, -0.02, 0.2, 0.139, 0.1);
    }
    H.mesh(this.neck, bodyMat);

    this.arms = [-1, 1].map(s => {
      const sh = new THREE.Group(); sh.position.set(0.215 * s, 0.52, 0); this.spine.add(sh);
      new Bone().add(limbG(0.058, 0.048, 0.26), jacket, 0, -0.15, 0).add(boxG(0.012, 0.07, 0.07, 0.004), jacketD, 0.056 * s, -0.11, 0).mesh(sh, bodyMat);
      const el = new THREE.Group(); el.position.y = -UPPER; sh.add(el);
      new Bone().add(ballG(0.05), jacket).add(limbG(0.048, 0.04, 0.24), jacket, 0, -0.14, 0).add(cylG(0.046, 0.043, 0.045, 12), glove, 0, -0.275, 0)
        .add(boxG(0.078, 0.1, 0.042, 0.016), glove, 0, -0.335, 0).add(boxG(0.024, 0.05, 0.03, 0.008), glove, -0.036 * s, -0.315, -0.022)
        .mesh(el, bodyMat);
      return { sh, el, s, S: new THREE.Vector3(0.215 * s, 0.52, 0) };
    });
    this.aim = new THREE.Group(); this.aim.position.set(0.15, 0.49, -0.06); this.aim.rotation.order = 'YXZ'; this.spine.add(this.aim);
    this.gun = new THREE.Group(); this.aim.add(this.gun);
    this.ginfo = GUN_INFO.rifle; this.relDur = 2;
    this.glider = buildGlider(color); this.glider.visible = false; root.add(this.glider);
    if (tag) { this.tag = makeTag(tag); this.tag.position.y = 2.15; root.add(this.tag); }
    this.phase = Math.random() * 6; this.kick = 0; this.swap = 0; this.wcode = -1; this.deadT = -1; this.punch = 0; this.guard = 0; this.relP = -1; this.fall = 1;
    this.crouchS = 0; this.sprintS = 0; this.airS = 0; this.lean = 0; this.yaw = 0; this.hipYaw = 0; this.skyS = 0; this.glideS = 0; this.healS = 0; this.stanceS = 0; this.t = Math.random() * 10;
    R.dyn.add(root);
  }
  setWeapon(code) {
    if (code === this.wcode) return;
    if (this.wcode !== -1) this.swap = 1;
    this.wcode = code;
    this.gun.clear();
    if (!code) return;
    const k = WKEYS[(code >> 3) - 1];
    if (!k) return;
    const g = gunGeos(k), b = new THREE.Mesh(g.base, gunMat), a = new THREE.Mesh(g.acc, rarityMats[Math.min(4, code & 7)]);
    b.castShadow = a.castShadow = true;
    this.gun.add(b, a);
    this.ginfo = GUN_INFO[k]; this.relDur = WEAPONS[k].reload;
  }
  fire() { this.kick = 1; }
  doPunch() { this.punch = 1; this.guard = 1.8; }
  remove() {
    this.R.dyn.remove(this.root);
    this.root.traverse(n => { if (n.geometry && !n.geometry.userData.shared) n.geometry.dispose(); });
  }
  die(dt) {
    if (this.deadT < 0) { this.deadT = 0; this.fall = Math.random() < 0.5 ? 1 : -1; }
    this.deadT += dt;
    const k = Math.min(1, this.deadT / 0.55), e = 1 - (1 - k) * (1 - k), B = this.body, f = 1 - Math.exp(-10 * dt);
    B.rotation.set(e * 1.5, 0, e * 0.14 * this.fall);
    B.position.set(0, 0.13 * e - Math.max(0, this.deadT - 5) * 0.35, 0);
    this.hips.position.y = lerp(this.hips.position.y, 0.92, f);
    this.legs.forEach((L, i) => { L.thigh.rotation.x = lerp(L.thigh.rotation.x, i ? 0.4 : -0.12, f); L.knee.rotation.x = lerp(L.knee.rotation.x, i ? -0.8 : -0.15, f); L.thigh.rotation.z = lerp(L.thigh.rotation.z, (i ? 1 : -1) * 0.12, f); });
    for (const A of this.arms) { A.sh.quaternion.slerp(_q.setFromEuler(_e.set(0.25, 0, A.s * 1.15)), f); A.el.rotation.x = lerp(A.el.rotation.x, 0.5, f); }
    this.spine.rotation.x = lerp(this.spine.rotation.x, 0, f); this.neck.rotation.x = lerp(this.neck.rotation.x, 0.25, f);
    this.gun.visible = false; this.glider.visible = false;
    this.root.visible = this.deadT < 7;
  }
  // st: x,y,z,yaw,pitch,vx,vz,state,crouch,sprint,ads,onGround,reloading,healing,alive
  update(dt, st) {
    this.t += dt;
    const r = this.root, B = this.body;
    r.position.set(st.x, st.y, st.z);
    this.yaw = st.snapYaw ? st.yaw : angLerp(this.yaw, st.yaw, 1 - Math.exp(-18 * dt));
    r.rotation.y = this.yaw;
    if (!st.alive) { this.die(dt); return; }
    if (this.deadT >= 0) { this.deadT = -1; B.rotation.set(0, 0, 0); B.position.set(0, 0, 0); }
    r.visible = true;
    const sky = st.state === 'sky', glide = st.state === 'glide', ground = !sky && !glide;
    this.skyS = damp(this.skyS, sky ? 1 : 0, 8, dt); this.glideS = damp(this.glideS, glide ? 1 : 0, 8, dt);
    this.glider.visible = this.glideS > 0.5;
    if (this.glider.visible) this.glider.scale.setScalar(Math.min(1, this.glideS * 1.2));
    const fwdX = -Math.sin(this.yaw), fwdZ = -Math.cos(this.yaw);
    const vf = st.vx * fwdX + st.vz * fwdZ, vr = st.vx * -fwdZ + st.vz * fwdX, speed = Math.hypot(st.vx, st.vz);
    this.crouchS = damp(this.crouchS, ground && st.crouch ? 1 : 0, 12, dt);
    this.sprintS = damp(this.sprintS, ground && st.sprint ? 1 : 0, 9, dt);
    this.airS = damp(this.airS, ground && !st.onGround ? 1 : 0, 12, dt);
    const move = ground ? Math.min(1, speed / 4.2) : 0, back = vf < -0.4 ? -1 : 1;
    this.phase += dt * (speed > 0.15 ? 3.2 + speed * 1.05 : 0) * back * (1 - this.crouchS * 0.25);
    const sw = Math.sin(this.phase), cw = Math.cos(this.phase), amp = move * (1 - this.airS * 0.85);
    const SA = (0.42 + this.sprintS * 0.42) * amp, SK = (0.75 + this.sprintS * 0.55) * amp;
    const hipYawT = ground && speed > 0.6 ? clamp(Math.atan2(vr, Math.abs(vf) + 0.01) * 0.7, -0.7, 0.7) * back : 0;
    this.hipYaw = damp(this.hipYaw, hipYawT, 10, dt);
    // legs: thigh +x = forward swing, knee bends backwards (negative)
    for (let i = 0; i < 2; i++) {
      const L = this.legs[i], p = this.phase + (i ? Math.PI : 0), sp = Math.sin(p), flex = Math.max(0, Math.cos(p - 0.35));
      let th = sp * SA + 0.04 * amp, kn = -(0.06 + SK * flex);
      th = lerp(th, 0.95 + sp * 0.3 * move, this.crouchS); kn = lerp(kn, -(1.75 + flex * 0.25 * move), this.crouchS);
      th = lerp(th, i ? 0.55 : -0.1, this.airS); kn = lerp(kn, i ? -1.0 : -0.5, this.airS);
      th = lerp(th, -0.35 + Math.sin(this.t * 7 + i) * 0.06, this.skyS); kn = lerp(kn, -0.75, this.skyS);
      th = lerp(th, 0.18 + Math.sin(this.t * 2 + i * 2) * 0.1, this.glideS); kn = lerp(kn, -0.4, this.glideS);
      L.thigh.rotation.x = th; L.knee.rotation.x = kn;
      L.thigh.rotation.z = (this.skyS * 0.32 + this.glideS * 0.07) * (i === 0 ? -1 : 1);
      L.len = 0.02 + THIGH * Math.cos(th) + SHIN * Math.cos(th + kn);
    }
    // pelvis height follows the supporting leg so feet stay planted
    const stand = Math.max(this.legs[0].len, this.legs[1].len), fly = Math.max(this.skyS, this.glideS);
    const hipY = lerp(lerp(0.94 - (0.94 - stand) * (0.5 + 0.5 * this.crouchS), 0.9, this.airS), 0.94, fly);
    this.hips.position.y = hipY + Math.sin(this.t * 2.1) * 0.004 * (1 - move);
    this.hips.rotation.set(0, this.hipYaw + sw * 0.07 * amp, cw * 0.03 * amp);
    const pitch = st.pitch || 0, hasGun = this.wcode > 0;
    this.stanceS = damp(this.stanceS, hasGun && ground ? 1 : 0, 10, dt);
    const stance = 0.52 * this.stanceS * (1 - this.sprintS * 0.55);
    this.lean = damp(this.lean, ground ? this.sprintS * -0.3 - this.crouchS * 0.3 + (vf > 1 ? -0.05 : 0) : 0, 8, dt);
    const spineX = this.lean + pitch * 0.3 * (1 - this.sprintS);
    this.spine.rotation.set(spineX, -this.hipYaw - stance - sw * 0.1 * amp, -cw * 0.02 * amp);
    this.neck.rotation.set(pitch * 0.4 * (1 - this.sprintS) - this.lean * 0.6, stance * 0.9 + sw * 0.05 * amp, 0);
    B.rotation.set(-1.25 * this.skyS - 0.3 * this.glideS, 0, 0);
    B.position.set(0, 0.6 * this.skyS, 0.9 * this.skyS);
    // arms + weapon
    this.kick = Math.max(0, this.kick - dt * 9); this.swap = Math.max(0, this.swap - dt * 3.2); this.punch = Math.max(0, this.punch - dt * 4.5); this.guard = Math.max(0, this.guard - dt);
    if (st.reloading) this.relP = Math.min(1, Math.max(0, this.relP) + dt / this.relDur); else this.relP = -1;
    const rp = Math.max(0, this.relP), rel = st.reloading ? Math.sin(Math.PI * rp) : 0;
    this.healS = damp(this.healS, st.healing ? 1 : 0, 9, dt);
    const [AL, AR] = this.arms;
    if (hasGun) {
      const low = Math.max(this.sprintS, this.healS, this.swap), G = this.ginfo;
      const aimX = pitch * (1 - low) - spineX - this.sprintS * 0.7 - this.healS * 0.8 - this.swap * 1.1 + this.kick * 0.05 - rel * 0.28;
      this.aim.rotation.set(aimX, stance + this.sprintS * 0.75 + this.healS * 0.3, rel * 0.4 + this.sprintS * 0.25);
      this.gun.position.set(G.pos[0], G.pos[1], G.pos[2] + this.kick * 0.045);
      this.gun.visible = true;
      this.aim.updateMatrix(); this.gun.updateMatrix(); _gm.multiplyMatrices(this.aim.matrix, this.gun.matrix);
      _tR.set(0, -0.06, 0.02).applyMatrix4(_gm);
      _tL.fromArray(G.fore).applyMatrix4(_gm);
      if (st.reloading) {
        // support hand: foregrip → magazine → pouch → magazine → charging handle → foregrip
        const kf = (a, b) => smooth(clamp((rp - a) / (b - a), 0, 1));
        _k1.fromArray(G.mag).applyMatrix4(_gm); _k2.set(-0.17, 0.02, -0.12); _k3.set(0.035, 0.065, -0.02).applyMatrix4(_gm); _k4.set(0.035, 0.065, 0.06).applyMatrix4(_gm); _k5.copy(_tL);
        if (rp < 0.14) _tL.lerp(_k1, kf(0, 0.14));
        else if (rp < 0.32) _tL.copy(_k1).lerp(_k2, kf(0.14, 0.32));
        else if (rp < 0.54) _tL.copy(_k2).lerp(_k1, kf(0.32, 0.54));
        else if (rp < 0.66) _tL.copy(_k1);
        else if (rp < 0.78) _tL.copy(_k1).lerp(_k3, kf(0.66, 0.78));
        else if (rp < 0.88) _tL.copy(_k3).lerp(_k4, kf(0.78, 0.88));
        else _tL.copy(_k4).lerp(_k5, kf(0.88, 1));
      }
      if (this.healS > 0.01) { _k1.set(-0.03 + Math.sin(this.t * 5) * 0.02, 0.5 + Math.sin(this.t * 7) * 0.03, -0.25); _tL.lerp(_k1, this.healS); }
      solveArm(AR, _tR); solveArm(AL, _tL);
    } else {
      this.gun.visible = false;
      const g = Math.min(1, this.guard * 2), s2 = sw * amp, e = Math.sin(Math.PI * this.punch), bend = 0.2 + amp * 0.35 + this.sprintS * 0.9;
      AR.sh.rotation.set(lerp(s2 * 0.7, 0.95 + pitch * 0.4, g) + e * 0.55, 0, 0.05 + 0.12 * (1 - g));
      AR.el.rotation.set(lerp(bend, 1.75, g) * (1 - e * 0.85), 0, 0);
      AL.sh.rotation.set(lerp(-s2 * 0.7, 0.85 + pitch * 0.4, g), 0, -0.05 - 0.12 * (1 - g));
      AL.el.rotation.set(lerp(bend, 1.85, g), 0, 0);
    }
    if (fly > 0.01) {
      for (const A of this.arms) {
        if (this.skyS > 0.01) { A.sh.quaternion.slerp(_q.setFromEuler(_e.set(0.35 + Math.sin(this.t * 6 + A.s) * 0.06, 0, A.s * 1.3)), this.skyS); A.el.rotation.x = lerp(A.el.rotation.x, 0.5, this.skyS); }
        if (this.glideS > 0.01) { A.sh.quaternion.slerp(_q.setFromEuler(_e.set(Math.PI - 0.2, 0, A.s * 0.3)), this.glideS); A.el.rotation.x = lerp(A.el.rotation.x, 0.25, this.glideS); }
      }
      if (fly > 0.5) this.gun.visible = false;
      this.glider.rotation.z = Math.sin(this.t * 1.3) * 0.05 + (vr / 17) * 0.25;
    }
    if (this.tag) this.tag.visible = st.showTag !== false;
  }
}
function buildGlider(color) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.7); shape.quadraticCurveTo(1.6, -0.6, 2.9, 0.95); shape.lineTo(1.5, 0.6); shape.lineTo(0, 0.5); shape.lineTo(-1.5, 0.6); shape.lineTo(-2.9, 0.95); shape.quadraticCurveTo(-1.6, -0.6, 0, -1.7);
  const geo = new THREE.ShapeGeometry(shape, 8);
  const wing = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.65, side: THREE.DoubleSide }));
  wing.rotation.x = Math.PI / 2; wing.position.y = 2.72; g.add(wing);
  const stripe = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.65, side: THREE.DoubleSide }));
  stripe.rotation.x = Math.PI / 2; stripe.position.y = 2.725; stripe.scale.set(0.34, 1, 1); g.add(stripe);
  const bar = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.45, metalness: 0.6 });
  const rod = (len, x, y, z, rx, rz) => { const m = new THREE.Mesh(cylG(0.018, 0.018, 1, 8), bar); m.scale.y = len; m.position.set(x, y, z); m.rotation.set(rx, 0, rz); g.add(m); };
  rod(2.3, 0, 2.7, -0.55, Math.PI / 2, 0); rod(3.2, 0, 2.7, 0.55, 0, Math.PI / 2);
  rod(0.86, 0.3, 2.3, 0.05, 0, 0.36); rod(0.86, -0.3, 2.3, 0.05, 0, -0.36); rod(0.95, 0, 1.9, 0.05, 0, Math.PI / 2);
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
