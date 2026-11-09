// Client-side world dressing: detailed cars, street furniture, wheat, dirt paths, pebbles.
// Everything here is visual only — colliders live in shared/sim.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SIZE, riverX, terrainH } from '/shared/sim.js';

const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function paint(g, hex, k = 1) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
// normalise attributes so geometries from different generators can be merged
function clean(g) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
const B = (w, h, d, x, y, z, hex, k) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, k);
const RB = (w, h, d, r, x, y, z, hex) => paint(new RoundedBoxGeometry(w, h, d, 3, r).translate(x, y, z), hex);
const CY = (rt, rb, h, seg, x, y, z, hex, axis, k) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return paint(g.translate(x, y, z), hex, k); };
const merge = list => mergeGeometries(list.map(clean));
// tapered box: bottom rectangle [bx0,bx1]x[-bw,bw] at y0, top [tx0,tx1]x[-tw,tw] at y1
function taper(bx0, bx1, bw, tx0, tx1, tw, y0, y1, hex) {
  const g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, top = p.getY(i) > 0, z = p.getZ(i) * 2;
    p.setXYZ(i, top ? tx0 + (tx1 - tx0) * u : bx0 + (bx1 - bx0) * u, top ? y1 : y0, z * (top ? tw : bw));
  }
  g.computeVertexNormals();
  return paint(g, hex);
}

/* ---------------- cars ---------------- */
function carParts(v) {
  const van = v === 2, hatch = v === 1, yb = van ? 1.08 : 0.98;
  const paintP = [], glass = [], trim = [], head = [], tail = [];
  paintP.push(RB(4.3, yb - 0.28, 1.8, 0.2, 0, (yb + 0.28) / 2, 0, 0xffffff));
  if (!van) paintP.push(taper(0.95, 2.12, 0.86, 0.95, 2.05, 0.8, yb - 0.04, yb + 0.03, 0xffffff)); // hood crown
  const g0 = van ? [-2.0, 1.15, 0.84, -1.95, 0.55, 0.74, yb, 1.74] : hatch ? [-1.95, 1.0, 0.84, -1.8, 0.4, 0.71, yb, 1.56] : [-1.3, 1.0, 0.84, -0.95, 0.42, 0.71, yb, 1.56];
  glass.push(taper(...g0, 0xffffff));
  paintP.push(taper(g0[3] - 0.02, g0[4] + 0.02, g0[5] + 0.01, g0[3] + 0.06, g0[4] - 0.06, g0[5] - 0.03, g0[7] - 0.02, g0[7] + 0.06, 0xffffff));
  const bp = (g0[0] + g0[1]) / 2 - 0.1;
  paintP.push(taper(bp - 0.05, bp + 0.05, g0[2] + 0.012, bp - 0.05, bp + 0.05, g0[5] + 0.012, g0[6], g0[7], 0xffffff));
  for (const s of [-1, 1]) paintP.push(B(0.16, 0.1, 0.12, g0[1] - 0.1, yb + 0.08, s * 0.95, 0xffffff));
  if (!van && !hatch) paintP.push(taper(-2.15, -1.25, 0.86, -2.1, -1.3, 0.82, yb - 0.03, yb + 0.02, 0xffffff)); // trunk lid
  for (const sx of [-1.35, 1.35]) for (const sz of [-0.79, 0.79]) {
    trim.push(CY(0.36, 0.36, 0.24, 18, sx, 0.36, sz, 0x161616, 'z'));
    trim.push(CY(0.22, 0.22, 0.25, 10, sx, 0.36, sz, 0xb9bec4, 'z'));
    trim.push(CY(0.07, 0.07, 0.26, 8, sx, 0.36, sz, 0x50555c, 'z'));
    trim.push(B(0.86, 0.12, 0.04, sx, 0.79, Math.sign(sz) * 0.9, 0x18191b));
  }
  for (const s of [-1, 1]) {
    trim.push(RB(0.2, 0.22, 1.84, 0.08, s * 2.13, 0.44, 0, 0x2a2c30));
    trim.push(B(0.02, 0.11, 0.38, s * 2.24, 0.46, 0, 0xe9e6dc));
    for (const dx of [-0.3, 0.75]) trim.push(B(0.02, 0.58, 0.012, dx, (yb + 0.38) / 2 + 0.05, s * 0.902, 0x1c1d20));
    for (const dx of [-0.05, 0.98]) trim.push(B(0.14, 0.035, 0.02, dx, yb - 0.12, s * 0.906, 0x9ea3a8));
    trim.push(B(4.0, 0.06, 0.02, 0, 0.36, s * 0.9, 0x24262a));
    head.push(B(0.06, 0.12, 0.34, 2.14, yb - 0.17, s * 0.6, 0xffffff));
    tail.push(B(0.06, 0.13, 0.3, -2.14, yb - 0.14, s * 0.62, 0xffffff));
  }
  trim.push(B(0.04, 0.2, 0.84, 2.16, yb - 0.25, 0, 0x16181b));
  return { paint: merge(paintP), glass: merge(glass), trim: merge(trim), head: merge(head), tail: merge(tail) };
}
function shadowTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 32, 4, 64, 32, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.setTransform(1, 0, 0, 0.5, 0, 16); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); return t;
}
export function buildCars(R, W) {
  if (!W.cars || !W.cars.length) return;
  const paintM = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.55, envMapIntensity: 1.4 });
  const glassM = new THREE.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.05, metalness: 0.7, envMapIntensity: 1.8 });
  const trimM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
  const headM = new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff1c8, emissiveIntensity: 0.9, roughness: 0.2 });
  const tailM = new THREE.MeshStandardMaterial({ color: 0xb01818, emissive: 0xc01010, emissiveIntensity: 0.6, roughness: 0.3 });
  const shadowM = new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const sh = new THREE.PlaneGeometry(5.0, 2.5).rotateX(-Math.PI / 2).translate(0, 0.075, 0);
  const shadows = new THREE.InstancedMesh(sh, shadowM, W.cars.length); shadows.userData.noAO = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  for (let v = 0; v < 3; v++) {
    const list = W.cars.filter(k => k.v === v);
    if (!list.length) continue;
    const P = carParts(v), mk = (g, m) => { const im = new THREE.InstancedMesh(g, m, list.length); im.castShadow = true; im.receiveShadow = true; R.world.add(im); return im; };
    const body = mk(P.paint, paintM), glass = mk(P.glass, glassM), trim = mk(P.trim, trimM), head = mk(P.head, headM), tail = mk(P.tail, tailM);
    head.castShadow = tail.castShadow = false;
    list.forEach((k, i) => {
      const flip = hash(k.x, k.z) < 0.5 ? Math.PI : 0;
      q.setFromAxisAngle(up, (k.a ? 0 : Math.PI / 2) + flip);
      m4.compose(p.set(k.x, 0.02, k.z), q, s);
      for (const im of [body, glass, trim, head, tail]) im.setMatrixAt(i, m4);
      body.setColorAt(i, c.setHex(k.c));
    });
    for (const im of [body, glass, trim, head, tail]) im.computeBoundingSphere();
  }
  W.cars.forEach((k, i) => { q.setFromAxisAngle(up, k.a ? 0 : Math.PI / 2); m4.compose(p.set(k.x, 0, k.z), q, s); shadows.setMatrixAt(i, m4); });
  shadows.computeBoundingSphere();
  R.world.add(shadows);
}

/* ---------------- street furniture ---------------- */
const LENS_Y = [4.27, 4.0, 3.73];
function propGeos() {
  const G = {};
  const wood = 0x8a6440, iron = 0x2c3036;
  G.bench = {
    main: merge([
      ...[-0.13, 0, 0.13].map(z => B(1.6, 0.045, 0.11, 0, 0.45, z, wood)),
      ...[0.6, 0.76].map(y => B(1.6, 0.1, 0.035, 0, y, 0.22, wood)),
      ...[-0.7, 0.7].flatMap(x => [B(0.06, 0.43, 0.06, x, 0.215, -0.15, iron), B(0.06, 0.85, 0.06, x, 0.425, 0.2, iron), B(0.06, 0.05, 0.42, x, 0.42, 0.02, iron)]),
    ]),
  };
  G.bin = { main: merge([CY(0.27, 0.24, 0.9, 16, 0, 0.45, 0, 0x3b5a40), CY(0.3, 0.3, 0.07, 16, 0, 0.92, 0, 0x2a3b2d), CY(0.22, 0.22, 0.02, 12, 0, 0.955, 0, 0x111111), B(0.12, 0.16, 0.02, 0, 0.6, -0.27, 0xd8d0b0)]) };
  G.hydrant = { main: merge([CY(0.17, 0.19, 0.07, 14, 0, 0.035, 0, 0xa5281d), CY(0.12, 0.13, 0.52, 14, 0, 0.32, 0, 0xc8352a), new THREE.SphereGeometry(0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.58, 0), CY(0.04, 0.05, 0.08, 8, 0, 0.71, 0, 0xd8d0b0), CY(0.05, 0.05, 0.34, 10, 0, 0.42, 0, 0xc8352a, 'x'), CY(0.065, 0.065, 0.12, 10, 0, 0.42, -0.12, 0xb02b20, 'z')].map((g, i) => (i === 2 ? paint(g, 0xc8352a) : g))) };
  G.tlight = {
    main: merge([
      CY(0.07, 0.09, 4.7, 10, 0, 2.35, 0, iron), CY(0.13, 0.15, 0.25, 10, 0, 0.12, 0, iron),
      B(0.09, 0.09, 3.5, 0, 4.58, -1.75, iron), B(0.04, 0.6, 0.04, 0, 4.3, -0.4, iron),
      B(0.3, 0.88, 0.28, 0.02, 4.0, -3.3, 0x1d2024), B(0.02, 1.0, 0.4, -0.13, 4.0, -3.3, 0x111214),
      ...LENS_Y.map(y => CY(0.1, 0.1, 0.04, 12, 0.18, y, -3.3, 0x2a2d31, 'x')),
      ...LENS_Y.map(y => B(0.12, 0.03, 0.24, 0.24, y + 0.12, -3.3, 0x1d2024)),
      B(0.2, 0.42, 0.18, 0.12, 2.5, 0, 0x1d2024), B(0.6, 0.38, 0.03, 0, 3.0, 0.1, 0xe8e8e8), B(0.56, 0.3, 0.035, 0, 3.0, 0.1, 0x2a5fb0),
    ]),
  };
  G.bus = {
    main: merge([
      ...[-1.55, 1.55].flatMap(x => [B(0.06, 2.4, 0.06, x, 1.2, 0.62, 0x55595e), B(0.06, 2.4, 0.06, x, 1.2, -0.62, 0x55595e)]),
      RB(3.4, 0.14, 1.55, 0.05, 0, 2.43, 0.02, 0x3d4248), B(3.1, 0.06, 0.06, 0, 0.12, 0.62, 0x55595e), B(3.1, 0.06, 0.06, 0, 2.3, 0.62, 0x55595e),
      B(2.0, 0.05, 0.36, -0.3, 0.46, 0.38, 0x8a8f95), ...[-1.1, 0.5].map(x => B(0.05, 0.44, 0.3, x, 0.23, 0.4, 0x55595e)),
      B(0.95, 1.7, 0.1, 1.05, 1.25, 0.62, 0x2c3036), B(0.05, 2.6, 0.05, -2.0, 1.3, -0.5, 0x55595e), B(0.04, 0.5, 0.5, -2.0, 2.45, -0.5, 0x1f5fa8),
    ]),
    glass: merge([B(2.05, 2.0, 0.03, -0.45, 1.25, 0.62, 0xffffff), B(0.03, 2.0, 1.15, -1.55, 1.25, 0, 0xffffff), B(0.03, 2.0, 1.15, 1.55, 1.25, 0, 0xffffff)]),
    lit: merge([B(0.8, 1.55, 0.02, 1.05, 1.25, 0.56, 0xf0e6c8, 1.25), B(0.8, 1.55, 0.02, 1.05, 1.25, 0.68, 0xf0e6c8, 1.25), B(0.6, 0.5, 0.025, 1.05, 1.45, 0.553, 0xd05a3a, 1.3), B(0.6, 0.25, 0.025, 1.05, 0.9, 0.553, 0x2f6fb0, 1.3)]),
  };
  return G;
}
export class StreetProps {
  constructor(R, W) {
    this.R = R; this.lights = [];
    const props = W.props || [];
    if (!props.length) return;
    const G = propGeos();
    const mainM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x9fc4d6, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.3, depthWrite: false });
    const litM = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    for (const k of Object.keys(G)) {
      const list = props.filter(o => o.k === k);
      if (!list.length) continue;
      for (const part of Object.keys(G[k])) {
        const im = new THREE.InstancedMesh(G[k][part], part === 'glass' ? glassM : part === 'lit' ? litM : mainM, list.length);
        list.forEach((o, i) => { q.setFromAxisAngle(up, (o.r * Math.PI) / 2); m4.compose(p.set(o.x, o.y || 0, o.z), q, s); im.setMatrixAt(i, m4); });
        im.castShadow = part === 'main'; im.receiveShadow = part === 'main';
        if (part !== 'main') im.userData.noAO = true;
        im.computeBoundingSphere();
        R.world.add(im);
      }
    }
    // traffic signals: one lit lens per light, cycling green -> amber -> red
    const tl = props.filter(o => o.k === 'tlight');
    if (tl.length) {
      const lens = new THREE.CylinderGeometry(0.085, 0.085, 0.02, 14).rotateZ(Math.PI / 2);
      this.lens = new THREE.InstancedMesh(lens, new THREE.MeshBasicMaterial({ toneMapped: false }), tl.length);
      this.lens.userData.noAO = true; this.lens.frustumCulled = false;
      this.tl = tl; this.phase = -1;
      R.world.add(this.lens);
      // pedestrians' glow on the cross-walk signal is static
    }
    this.m4 = m4; this.q = q; this.p = p; this.s = s; this.up = up; this.c = new THREE.Color(); this.v = new THREE.Vector3();
  }
  update(t) {
    if (!this.lens) return;
    const cyc = 14, ph = Math.floor(t / 0.5);
    if (ph === this.phase) return;
    this.phase = ph;
    const { m4, q, p, s, up, c, v } = this;
    this.tl.forEach((o, i) => {
      const local = ((t + (o.r % 2) * cyc / 2) % cyc) / cyc, state = local < 0.42 ? 2 : local < 0.5 ? 1 : 0; // 0 red, 1 amber, 2 green
      q.setFromAxisAngle(up, (o.r * Math.PI) / 2);
      v.set(0.205, LENS_Y[state === 0 ? 0 : state === 1 ? 1 : 2], -3.3).applyQuaternion(q);
      m4.compose(p.set(o.x + v.x, v.y, o.z + v.z), q, s);
      this.lens.setMatrixAt(i, m4);
      this.lens.setColorAt(i, c.setRGB(...(state === 0 ? [4, 0.25, 0.15] : state === 1 ? [4, 2.2, 0.2] : [0.3, 3.5, 1.2])));
    });
    this.lens.instanceMatrix.needsUpdate = true;
    if (this.lens.instanceColor) this.lens.instanceColor.needsUpdate = true;
  }
}

/* ---------------- dirt paths from lone doors to the nearest road ---------------- */
export function planPaths(W) {
  const paths = [];
  const inBuilding = (x, z, pad) => W.buildings.some(b => x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad);
  const paved = (x, z) => W.boxes.some(b => b.y1 < 0.12 && b.x1 - b.x0 > 3 && x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5);
  for (const d of W.doors) {
    if (paved(d.x, d.z)) continue;
    let best = null, bd = Infinity;
    for (const r of W.roads) {
      const px = Math.max(r.x0 + 0.5, Math.min(r.x1 - 0.5, d.x)), pz = Math.max(r.z0 + 0.5, Math.min(r.z1 - 0.5, d.z)), dd = Math.hypot(px - d.x, pz - d.z);
      if (dd < bd) { bd = dd; best = [px, pz]; }
    }
    if (!best || bd < 2 || bd > 85) continue;
    const L = bd, nx = -(best[1] - d.z) / L, nz = (best[0] - d.x) / L, bend = (hash(d.x, d.z) - 0.5) * Math.min(14, L * 0.3);
    const pts = [];
    let ok = true;
    const n = Math.max(3, Math.ceil(L / 1.2));
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = Math.sin(t * Math.PI) * bend + Math.sin(t * 9 + d.x) * 0.35 * Math.sin(t * Math.PI);
      const x = d.x + (best[0] - d.x) * t + nx * w, z = d.z + (best[1] - d.z) * t + nz * w;
      if (Math.abs(x - riverX(W, z)) < W.river.hw + 2.5 || (i > 1 && inBuilding(x, z, 0.4))) { ok = false; break; }
      pts.push([x, z]);
    }
    if (ok) paths.push({ pts, w: 1.25 + hash(d.z, d.x) * 0.5 });
  }
  return paths;
}
export function buildPaths(R, W, paths, dirtTex) {
  if (!paths.length) return;
  const pos = [], col = [], uv = [], idx = [];
  const base = new THREE.Color(0x8b7452), edge = new THREE.Color(0x7a6a48);
  for (const P of paths) {
    const pts = P.pts, start = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const [x, z] = pts[i], wv = P.w * (0.85 + 0.3 * hash(x * 3.1, z * 2.7)) * (i === 0 ? 0.6 : 1);
      for (const [o, al] of [[-(wv / 2 + 0.7), 0], [-wv / 2, 1], [wv / 2, 1], [wv / 2 + 0.7, 0]]) {
        const px = x - tz * o, pz = z + tx * o;
        pos.push(px, terrainH(W, px, pz) + 0.075, pz);
        const c = al ? base : edge, k = 0.9 + hash(px, pz) * 0.2;
        col.push(c.r * k, c.g * k, c.b * k, al * (i === 0 || i === pts.length - 1 ? 0.35 : 0.92));
        uv.push(px / 3, pz / 3);
      }
      if (i > 0) { const r0 = start + (i - 1) * 4, r1 = start + i * 4; for (let k = 0; k < 3; k++) idx.push(r0 + k, r0 + k + 1, r1 + k, r0 + k + 1, r1 + k + 1, r1 + k); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: dirtTex, vertexColors: true, transparent: true, depthWrite: false, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  m.receiveShadow = true; m.renderOrder = 1; m.userData.noAO = true;
  R.world.add(m);
}

/* ---------------- pebbles on paths, beaches and river banks ---------------- */
export function buildPebbles(R, W, paths) {
  const spots = [];
  for (const P of paths) for (let i = 0; i < P.pts.length; i += 1) for (let k = 0; k < 3; k++) { const [x, z] = P.pts[i]; spots.push([x + (Math.random() - 0.5) * (P.w + 1.6), z + (Math.random() - 0.5) * 1.6]); }
  for (let i = 0; i < 2600; i++) {
    const z = Math.random() * SIZE, side = Math.random() < 0.5 ? -1 : 1, rx = riverX(W, z);
    spots.push([rx + side * (W.river.hw + Math.random() * 3.2), z]);
  }
  for (let i = 0; i < 2200; i++) {
    const t = Math.random() * SIZE, d = 2 + Math.random() * 13, e = Math.floor(Math.random() * 4);
    spots.push(e === 0 ? [t, d] : e === 1 ? [t, SIZE - d] : e === 2 ? [d, t] : [SIZE - d, t]);
  }
  const g = new THREE.DodecahedronGeometry(1, 0);
  const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const r = 0.03 + Math.pow(Math.random(), 2.5) * 0.16;
    e.set(Math.random() * 3, Math.random() * 6, Math.random() * 3); q.setFromEuler(e);
    m4.compose(p.set(x, terrainH(W, x, z) + r * 0.25, z), q, s.set(r * 1.2, r * 0.6, r));
    im.setMatrixAt(i, m4); im.setColorAt(i, c.setHSL(0.08 + Math.random() * 0.04, 0.08 + Math.random() * 0.1, 0.38 + Math.random() * 0.25));
  });
  im.receiveShadow = true; im.userData.noAO = true; im.computeBoundingSphere();
  R.world.add(im);
}

/* ---------------- wheat on farm fields ---------------- */
export function buildWheat(R, W) {
  if (!W.fields.length) return null;
  const parts = [];
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + 0.3, r = 0.07, lean = 0.08 + (b % 2) * 0.05, h = 0.95 + (b % 3) * 0.1;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r, tx = Math.cos(a) * (r + lean), tz = Math.sin(a) * (r + lean), px = -Math.sin(a) * 0.02, pz = Math.cos(a) * 0.02;
    const stem = new THREE.BufferGeometry();
    stem.setAttribute('position', new THREE.Float32BufferAttribute([bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, h, tz], 3));
    stem.setAttribute('color', new THREE.Float32BufferAttribute([0.42, 0.42, 0.16, 0.42, 0.42, 0.16, 0.78, 0.66, 0.3], 3));
    stem.computeVertexNormals(); parts.push(stem);
    // ear: two crossed diamonds at the top of the stem
    for (const rot of [0, Math.PI / 2]) {
      const ex = Math.cos(a + rot) * 0.035, ez = Math.sin(a + rot) * 0.035, y0 = h - 0.04, y1 = h + 0.2, dx = (tx - bx) * 0.12, dz = (tz - bz) * 0.12;
      const ear = new THREE.BufferGeometry();
      ear.setAttribute('position', new THREE.Float32BufferAttribute([tx, y0, tz, tx + ex, (y0 + y1) / 2, tz + ez, tx + dx, y1, tz + dz, tx, y0, tz, tx + dx, y1, tz + dz, tx - ex, (y0 + y1) / 2, tz - ez], 3));
      const cA = [0.86, 0.68, 0.3], cB = [0.98, 0.84, 0.46];
      ear.setAttribute('color', new THREE.Float32BufferAttribute([...cA, ...cB, ...cB, ...cA, ...cB, ...cB], 3));
      ear.computeVertexNormals(); parts.push(ear);
    }
  }
  const geo = mergeGeometries(parts);
  const spots = [];
  for (const f of W.fields) for (let x = f.x0 + 0.8; x < f.x1 - 0.4; x += 1.3) for (let z = f.z0 + 0.7; z < f.z1 - 0.7; z += 0.34) spots.push([x + (Math.random() - 0.5) * 0.3, z + (Math.random() - 0.5) * 0.12]);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = R.windU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3][0] * 0.21 + instanceMatrix[3][2] * 0.13;
      #else
        float ph = 0.0;
      #endif
      float k = position.y * position.y;
      transformed.x += (sin(uTime * 1.6 + ph) * 0.09 + sin(uTime * 3.7 + ph * 1.7) * 0.025) * k;
      transformed.z += sin(uTime * 1.2 + ph * 0.8) * 0.06 * k;`);
  };
  mat.customProgramCacheKey = () => 'wheat-v1';
  const im = new THREE.InstancedMesh(geo, mat, spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const k = 0.85 + Math.random() * 0.3; e.set(0, Math.random() * 6.28, 0); q.setFromEuler(e);
    m4.compose(p.set(x, 0, z), q, s.set(k, k * (0.92 + Math.random() * 0.16), k)); im.setMatrixAt(i, m4);
    im.setColorAt(i, c.setRGB(0.9 + Math.random() * 0.15, 0.88 + Math.random() * 0.12, 0.8 + Math.random() * 0.15));
  });
  im.receiveShadow = true; im.castShadow = false; im.userData.noAO = true; im.computeBoundingSphere();
  R.world.add(im);
  return im;
}
