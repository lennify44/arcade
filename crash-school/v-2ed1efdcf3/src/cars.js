// Six race prototypes, one per world. Bodies are lofted from cross-sections, everything is instanced (a class of 32 = 9 draw calls).
import * as T from '../lib/three.module.js';
import { sign } from './textures.js';
export const MAXC = 48;
function loft(st, seg = 20, pow = 4) { // st: [z, halfWidth, yLow, yHigh, tumble] -> rounded box skin
  const P = [], I = [], n = st.length; const pt = (s, a) => { const c = Math.cos(a), q = Math.sin(a), x = Math.sign(c) * Math.pow(Math.abs(c), 2 / pow), y = Math.sign(q) * Math.pow(Math.abs(q), 2 / pow), v = (y + 1) / 2; return [x * s[1] * (1 - (s[4] || 0) * v), s[2] + (s[3] - s[2]) * v, s[0]]; };
  for (const s of st) for (let k = 0; k < seg; k++) P.push(...pt(s, (k + 0.5) / seg * Math.PI * 2));
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) { const a = i * seg + k, b = i * seg + (k + 1) % seg, c = a + seg, d = b + seg; I.push(a, b, c, b, d, c); }
  for (const e of [0, n - 1]) { const s = st[e], o = P.length / 3; P.push(0, (s[2] + s[3]) / 2, s[0]); for (let k = 0; k < seg; k++) { const a = e * seg + k, b = e * seg + (k + 1) % seg; if (e) I.push(a, b, o); else I.push(b, a, o); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => { const g = new T.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g; };
const cyl = (r, l, x, y, z, axis = 'x', n = 14, r2 = r) => { const g = new T.CylinderGeometry(r2, r, l, n); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; };
export function merge(list) { // position + normal (+ uv) merge, no addon needed
  let nv = 0, ni = 0; const L = list.map((g) => { if (!g.attributes.normal) g.computeVertexNormals(); const c = g.attributes.position.count, i = g.index ? g.index.count : c; nv += c; ni += i; return g; }), P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = new Uint32Array(ni); let v = 0, k = 0;
  for (const g of L) { const c = g.attributes.position.count; P.set(g.attributes.position.array, v * 3); N.set(g.attributes.normal.array, v * 3); if (g.attributes.uv) U.set(g.attributes.uv.array, v * 2); if (g.index) for (let i = 0; i < g.index.count; i++) I[k++] = g.index.array[i] + v; else for (let i = 0; i < c; i++) I[k++] = i + v; v += c; g.dispose(); }
  const o = new T.BufferGeometry(); o.setAttribute('position', new T.BufferAttribute(P, 3)); o.setAttribute('normal', new T.BufferAttribute(N, 3)); o.setAttribute('uv', new T.BufferAttribute(U, 2)); o.setIndex(new T.BufferAttribute(I, 1)); return o;
}
const mirror = (f) => [f(-1), f(1)].flat();
const quad = (o, du, dv) => { const g = new T.BufferGeometry(), P = []; for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) P.push(o[0] + du[0] * a + dv[0] * b, o[1] + du[1] * a + dv[1] * b, o[2] + du[2] * a + dv[2] * b); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); return g; };
const arch = (z, r, x, w, top, len = 1) => mirror((s) => { const st = [], R = 0.6 * len, k = r * 1.12; for (let i = 0; i <= 14; i++) { const u = i / 7 - 1, q = u * R, hi = 0.34 + (top - 0.34) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.6)), 0.62), lo = Math.abs(q) < k ? Math.max(0.2, r + Math.sqrt(k * k - q * q) - 0.02) : 0.19; st.push([z + q, w * (0.82 + 0.18 * (1 - u * u)), Math.min(lo, hi - 0.03), hi]); } return loft(st, 14, 4.5).translate(s * x, 0, 0); });
/* A closed race prototype, drawn from numbers: every world gets its own silhouette from the same workshop.
   n nose tip, t tail, c canopy [back, front, height, half width], f/r front and rear arch height, wing [height, width, depth, sweep], look: fin | twin | none, bar: tail light shape */
function racer({ n = 2.05, t = -1.95, c = [-0.75, 0.95, 1.06, 0.36], f = 0.76, r = 0.86, wr = 0.34, ww = 0.3, wx = 0.8, wing = [1.16, 1.76, 0.42, 0], fin = 'fin', nose = 0.3, pods = 0.27, bar = 'line', eyes = 'slit', splitter = 1, ride = 0 }) {
  const y = ride, [cb, cf, ch, cw] = c, [wh, wwd, wd, sw] = wing, wz = t + 0.2;
  const paint = [
    loft([[t + 0.1, 0.52, 0.34 + y, 0.62 + y], [t + 0.5, 0.62, 0.24 + y, 0.74 + y], [-0.7, 0.6, 0.18 + y, 0.76 + y], [0.2, 0.5, 0.16 + y, 0.7 + y], [1.0, nose + 0.12, 0.16 + y, 0.58 + y], [n - 0.35, nose, 0.17 + y, 0.42 + y], [n, nose * 0.62, 0.2 + y, 0.3 + y]], 20, 3.4),
    ...arch(1.24, wr, wx, 0.18, f + y), ...arch(-1.22, wr, wx, 0.19, r + y, 1.08),
    ...mirror((s) => loft([[-0.78, pods * 0.9, 0.16 + y, 0.62 + y], [-0.2, pods, 0.14 + y, 0.56 + y], [0.42, pods * 0.92, 0.15 + y, 0.48 + y], [0.6, pods * 0.8, 0.17 + y, 0.42 + y]], 14, 4).translate(s * 0.66, 0, 0)),
    loft([[wz - wd / 2, wwd / 2, wh + 0.05, wh + 0.085], [wz, wwd / 2, wh + 0.012, wh + 0.06], [wz + wd / 2, wwd / 2, wh - 0.012, wh + 0.014]], 14, 6)];
  if (fin === 'fin') paint.push(loft([[t + 0.35, 0.018, 0.6 + y, wh - 0.06], [-0.95, 0.026, 0.6 + y, ch - 0.02], [cb + 0.25, 0.04, 0.6 + y, ch + 0.02]], 10, 4)); if (fin === 'twin') paint.push(...mirror((s) => loft([[t + 0.18, 0.02, 0.6 + y, r + 0.3 + y], [-1.1, 0.026, 0.6 + y, r + 0.12 + y], [-0.7, 0.02, 0.6 + y, r - 0.08 + y]], 10, 4).translate(s * 0.58, 0, 0)));
  const plate = mirror((s) => box(0.035, 0.36, wd + 0.16, s * wwd / 2, wh - 0.05, wz - sw));
  const acc = [...plate, ...mirror((s) => box(0.03, 0.05, 1.3, s * (0.66 + pods * 0.98), 0.34 + y, -0.1)), loft([[0.98, 0.07, 0.56 + y, 0.6 + y], [n - 0.4, 0.06, 0.36 + y, 0.435 + y], [n - 0.05, 0.04, 0.24 + y, 0.32 + y]], 10, 5), ...mirror((s) => box(0.02, 0.15, 0.4, s * (wwd / 2 - 0.02), 0.2 + y, n - 0.14))];
  const trim = [box(1.62, 0.05, 2.6, 0, 0.13 + y, -0.05), box(1.5, 0.16, 0.36, 0, 0.26 + y, t + 0.16), ...[-0.5, -0.25, 0, 0.25, 0.5].map((x) => box(0.025, 0.2, 0.42, x, 0.2 + y, t + 0.1)), ...mirror((s) => box(pods * 1.3, 0.2, 0.05, s * 0.66, 0.31 + y, 0.61)), ...mirror((s) => box(0.05, wh - 0.62 - y, 0.16, s * 0.34, (wh + 0.6 + y) / 2, wz + 0.02, 0.12)), loft([[cb - 0.1, 0.05, ch - 0.12, ch - 0.02], [cb + 0.3, 0.12, ch - 0.1, ch + 0.09], [cb + 0.5, 0.13, ch - 0.06, ch + 0.1]], 12, 4), ...mirror((s) => box(0.42, 0.025, 0.04, s * (cw + 0.05), 0.84 + y, 0.42)), ...mirror((s) => box(0.1, 0.09, 0.07, s * (cw + 0.27), 0.86 + y, 0.42))];
  if (splitter) trim.push(box(wwd * 0.98, 0.035, 0.42, 0, 0.13 + y, n - 0.16), box(wwd * 0.8, 0.03, 0.2, 0, 0.23 + y, n - 0.2, 0.2));
  const lampF = eyes === 'slit' ? mirror((s) => box(0.2, 0.045, 0.1, s * wx, f - 0.2 + y, 1.75, 0.5)) : eyes === 'pair' ? mirror((s) => [box(0.09, 0.08, 0.08, s * (wx - 0.07), f - 0.21 + y, 1.75, 0.5), box(0.09, 0.08, 0.08, s * (wx + 0.07), f - 0.21 + y, 1.75, 0.5)]) : [...mirror((s) => box(0.05, 0.05, 0.42, s * wx, f - 0.07 + y, 1.6, 0.42)), box(nose * 1.1, 0.03, 0.05, 0, 0.3 + y, n + 0.0)];
  const lampR = bar === 'line' ? [box(1.18, 0.05, 0.05, 0, 0.52 + y, t + 0.09), ...mirror((s) => box(0.05, 0.22, 0.05, s * 0.8, 0.58 + y, -1.86))] : bar === 'rings' ? mirror((s) => new T.TorusGeometry(0.12, 0.03, 8, 20).translate(s * 0.38, 0.5 + y, t + 0.08)) : [...mirror((s) => box(0.34, 0.05, 0.05, s * 0.4, 0.55 + y, t + 0.09, 0, 0, s * 0.35)), box(0.09, 0.09, 0.05, 0, 0.36 + y, t - 0.02)];
  return { r: wr, wx, wz: [1.24, -1.22], ww, paint, acc, trim, lampF, lampR,
    glass: [loft([[cb, cw * 0.7, 0.6 + y, 0.74 + y, 0.1], [cb + 0.35, cw * 0.96, 0.58 + y, ch - 0.03, 0.3], [cb + 0.75, cw, 0.56 + y, ch, 0.3], [cb + 1.15, cw * 0.96, 0.54 + y, ch - 0.11, 0.26], [cf, cw * 0.6, 0.5 + y, 0.62 + y, 0.1]], 20, 2.8)],
    num: [quad([0, wh + 0.098, wz - 0.02], [-0.44, 0, 0], [0, -0.055, 0.4]), quad([wwd / 2 + 0.02, wh - 0.05, wz - sw], [0, 0, -0.34], [0, 0.34, 0]), quad([-wwd / 2 - 0.02, wh - 0.05, wz - sw], [0, 0, 0.34], [0, 0.34, 0]), quad([0.66 + pods + 0.004, 0.36 + y, -0.3], [0, 0, -0.36], [0, 0.36, 0]), quad([-0.66 - pods - 0.004, 0.36 + y, -0.3], [0, 0, 0.36], [0, 0.36, 0])] };
}
const MODELS = [
  () => racer({}), // stadium: the classic, one tall fin
  () => racer({ n: 2.12, fin: 'twin', wing: [1.02, 1.8, 0.36, 0], c: [-0.6, 1.0, 1.0, 0.36], f: 0.74, r: 0.84, bar: 'rings', eyes: 'pair' }), // bay: low, twin tails
  () => racer({ n: 1.98, wr: 0.37, ww: 0.32, ride: 0.05, f: 0.84, r: 0.94, wing: [1.28, 1.7, 0.4, 0], c: [-0.85, 0.85, 1.14, 0.4], nose: 0.36, eyes: 'pair', bar: 'arrow' }), // ice: higher, wider wheels
  () => racer({ n: 2.16, t: -2.05, fin: 'twin', wing: [0.98, 1.72, 0.3, 0], c: [-0.95, 1.05, 1.0, 0.4], f: 0.73, r: 0.82, eyes: 'blade', nose: 0.34 }), // night: long and flat
  () => racer({ n: 2.2, wing: [1.24, 1.84, 0.5, 0], c: [-0.45, 0.9, 1.02, 0.33], f: 0.75, r: 0.88, nose: 0.24, pods: 0.24, bar: 'rings', eyes: 'slit' }), // clouds: needle nose, big wing
  () => racer({ n: 2.18, t: -2.0, wr: 0.36, wing: [1.18, 1.8, 0.46, 0], fin: 'twin', c: [-0.7, 1.05, 1.04, 0.35], f: 0.78, r: 0.9, nose: 0.27, eyes: 'blade', bar: 'arrow' }), // orbit
];
function wheel(r, w) { // slick with a coloured ring, five thin spokes
  return { tyre: merge([cyl(r, w * 0.9, 0, 0, 0, 'x', 26), cyl(r * 0.96, w, 0, 0, 0, 'x', 26)]), ring: merge([cyl(r * 0.76, w * 1.012, 0, 0, 0, 'x', 26)]), rim: merge([cyl(r * 0.7, w * 1.02, 0, 0, 0, 'x', 22)]), spoke: merge([cyl(r * 0.16, w * 1.08, 0, 0, 0, 'x', 12), ...[0, 1, 2, 3, 4].map((i) => box(w * 1.06, r * 0.62, r * 0.11, 0, r * 0.35, 0).rotateX(i * 1.2566))]) };
}
let numT = null; const numbers = () => { // 00..99 on white discs, one picture
  if (numT) return numT; numT = sign((x, w) => { const q = w / 10; x.textAlign = 'center'; x.textBaseline = 'middle'; for (let i = 0; i < 100; i++) { const a = (i % 10 + 0.5) * q, b = (Math.floor(i / 10) + 0.5) * q; x.fillStyle = '#f6f7f8'; x.beginPath(); x.arc(a, b, q * 0.45, 0, 7); x.fill(); x.fillStyle = '#111318'; x.font = `700 ${q * (i > 9 ? 0.6 : 0.7)}px "Saira Semi Condensed", Arial, sans-serif`; x.fillText(i, a, b + q * 0.04); } }, 1024, 1024); return numT;
};
export const COLOURS = ['#aeb8c2', '#e3131f', '#0b5be0', '#0f9d45', '#dedcd5', '#2b3038', '#ff5a08', '#6a2bdc', '#08b3d6', '#ea2a86'];
export class Fleet {
  constructor(scene, model, max = MAXC) {
    const m = MODELS[model](), g = this.g = new T.Group(), M = (o) => new T.MeshStandardMaterial(o); this.m = m; this.max = max; this.parts = [];
    const add = (geo, mat, colour, shadow = 1) => { const q = new T.InstancedMesh(geo, mat, max); q.frustumCulled = false; q.castShadow = !!shadow; q.receiveShadow = false; q.count = 0; if (colour) q.setColorAt(0, new T.Color('#fff')); g.add(q); this.parts.push(q); return q; };
    this.paint = add(merge(m.paint), new T.MeshPhysicalMaterial({ color: new T.Color(0.85, 0.85, 0.85), metalness: 0.12, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.6 }), 1); this.acc = add(merge(m.acc), new T.MeshPhysicalMaterial({ color: '#fff', roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 }), 1);
    add(merge(m.glass), M({ color: '#07090d', metalness: 0.35, roughness: 0.05, envMapIntensity: 1.7 })); add(merge(m.trim), M({ color: '#131417', metalness: 0.35, roughness: 0.48 }));
    this.lampF = add(merge(m.lampF), M({ color: '#f4faff', emissive: '#e6f3ff', emissiveIntensity: 1.6, roughness: 0.2 }), 0, 0); this.lampR = add(merge(m.lampR), M({ color: '#5a0f0c', emissive: '#ff1c10', emissiveIntensity: 1.2, roughness: 0.3 }), 0, 0);
    const ng = merge(m.num), nm = M({ map: numbers(), roughness: 0.4, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); this.no = new T.InstancedBufferAttribute(new Float32Array(max), 1); ng.setAttribute('num', this.no); nm.onBeforeCompile = (q) => { q.vertexShader = 'attribute float num;\n' + q.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv=(uv+vec2(mod(num+.5,10.)-.5,9.-floor((num+.5)/10.)))/10.;'); }; add(ng, nm, 0, 0);
    const W = wheel(m.r, m.ww); this.wheels = [[W.tyre, M({ color: '#101113', roughness: 0.82 })], [W.ring, M({ color: '#fff', roughness: 0.5 })], [W.rim, M({ color: '#0c0d0f', metalness: 0.6, roughness: 0.4 })], [W.spoke, M({ color: '#d5dade', metalness: 0.35, roughness: 0.3 })]].map(([geo, mat], k) => { const q = new T.InstancedMesh(geo, mat, max * 4); q.frustumCulled = false; q.count = 0; if (k === 1) q.setColorAt(0, new T.Color('#fff')); g.add(q); return q; }); this.ring = this.wheels[1]; this.wheels[0].castShadow = true;
    // headlight fans for dark worlds
    this.beam = new T.InstancedMesh(new T.PlaneGeometry(5.2, 15).rotateX(-Math.PI / 2).translate(0, 0.07, 9.2), new T.MeshBasicMaterial({ map: beamTex(), transparent: true, opacity: 0.5, blending: T.AdditiveBlending, depthWrite: false, toneMapped: true }), max); this.beam.frustumCulled = false; this.beam.count = 0; this.beam.visible = false; g.add(this.beam);
    scene.add(g); this.n = 0;
  }
  light(q) { this.parts.forEach((p, i) => { if (p.castShadow || p.wasS) { p.wasS = 1; p.castShadow = q > 0 || i === 0; } }); }
  begin() { this.n = 0; }
  put(mat, col, spin, steer, squash = 0, beam = 1, no = 0, trim = null) {
    const i = this.n; if (i >= this.max) return; this.n++; if (squash) { _s.makeScale(1, 1 - squash, 1); _b.multiplyMatrices(mat, _s); } else _b.copy(mat); for (const p of this.parts) p.setMatrixAt(i, _b); this.paint.setColorAt(i, col); const li = col.r * 0.3 + col.g * 0.55 + col.b * 0.15, ac = trim || (li > 0.42 ? _dk : _wh); this.acc.setColorAt(i, ac); this.no.array[i] = ((no | 0) % 100 + 100) % 100;
    const m = this.m; for (let k = 0; k < 4; k++) { const f = k < 2, s = k % 2 ? 1 : -1; _w.makeRotationFromEuler(_e.set(spin, f ? steer : 0, 0, 'YXZ')); _w.setPosition(s * m.wx, m.r, m.wz[f ? 0 : 1]); _m.multiplyMatrices(mat, _w); for (const q of this.wheels) q.setMatrixAt(i * 4 + k, _m); this.ring.setColorAt(i * 4 + k, col); }
    if (this.beam.visible) { if (!beam) { _b.makeScale(0, 0, 0); this.beam.setMatrixAt(i, _b); } else this.beam.setMatrixAt(i, mat); }
  }
  end() { for (const p of this.parts) { p.count = this.n; p.instanceMatrix.needsUpdate = true; } this.no.needsUpdate = this.paint.instanceColor.needsUpdate = this.acc.instanceColor.needsUpdate = this.ring.instanceColor.needsUpdate = true; for (const q of this.wheels) { q.count = this.n * 4; q.instanceMatrix.needsUpdate = true; } if (this.beam.visible) { this.beam.count = this.n; this.beam.instanceMatrix.needsUpdate = true; } }
  night(v) { this.beam.visible = v > 0; this.beam.material.opacity = 0.55 * v; this.lampF.material.emissiveIntensity = 1.2 + v * 4; this.lampR.material.emissiveIntensity = 0.8 + v * 1.2; }
  dispose() { this.g.parent && this.g.parent.remove(this.g); this.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map && o.material.map !== numT) o.material.map.dispose(); o.material.dispose(); } if (o.dispose) o.dispose(); }); }
}
const _s = new T.Matrix4(), _b = new T.Matrix4(), _w = new T.Matrix4(), _m = new T.Matrix4(), _e = new T.Euler(), _wh = new T.Color('#f4f6f8'), _dk = new T.Color('#15181d');
function beamTex() { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d'), d = x.createImageData(64, 128); for (let j = 0; j < 128; j++) for (let i = 0; i < 64; i++) { const v = 1 - j / 127, u = (i - 31.5) / 32, w = 0.22 + 0.75 * (1 - v), a = Math.max(0, 1 - Math.abs(u) / w), k = Math.pow(a, 1.3) * Math.pow(v, 1.5) * Math.min(1, (1 - v) * 14); const q = (j * 64 + i) * 4; d.data[q] = 255 * k; d.data[q + 1] = 228 * k; d.data[q + 2] = 176 * k; d.data[q + 3] = 255; } x.putImageData(d, 0, 0); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.flipY = false; return t; }
