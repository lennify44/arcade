// The race cars of all six worlds. Everything is computed: body skins from rounded cross-sections, a livery sheet (colour masks, no colours, so every
// car keeps its own paint), a detail sheet (panel gaps, windows) and one shader that knows every part of the car.
// A car exists in four levels of detail made from the same surfaces. Each level is ONE mesh and one draw call for all cars; wheels turn in the vertex shader.
// Which level a car gets depends on its size in the picture; between two levels it is dissolved from one into the other, so nobody sees a switch.
import * as T from '../lib/three.module.js';
import { MAXC, beamTex } from './cars.js';
const { sin, cos, PI, min, max, abs, hypot, sqrt, round, floor, pow, sign } = Math, TAU = PI * 2;
const lerp = (a, b, t) => a + (b - a) * t, cl = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a, b, x) => { x = cl((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const SIZE = [84, 47, 18]; // picture points per metre from which on level 0, 1, 2 is used; smaller = level 3
const MOST = [2, 6, 20]; // at most so many cars at level 0, at level 0 + 1, at level 0 + 1 + 2
const BLEND = 0.16; // width of the zone in which two levels are mixed

/* ---------- small geometry tools ---------- */
function curve(p, soft = 0.09) { // smooth line through [[z, v], ...] that never overshoots, then blurred over `soft` metres so that highlights run without a kink
  p = p.slice().sort((a, b) => a[0] - b[0]); const n = p.length, d = [], t = []; for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / max(1e-6, p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) { const a = d[i - 1], b = d[i]; t.push(a === undefined ? b : b === undefined ? a : a * b <= 0 ? 0 : 2 * a * b / (a + b)); }
  const f = (z) => { if (z <= p[0][0]) return p[0][1]; if (z >= p[n - 1][0]) return p[n - 1][1]; let i = 0; while (z > p[i + 1][0]) i++; const h = p[i + 1][0] - p[i][0], u = (z - p[i][0]) / h, v = u * u, w = v * u; return (2 * w - 3 * v + 1) * p[i][1] + (w - 2 * v + u) * h * t[i] + (3 * v - 2 * w) * p[i + 1][1] + (w - v) * h * t[i + 1]; };
  const a = p[0][0], b = p[n - 1][0], M = 200, st = (b - a) / M, r = round(soft / st); let q = new Float64Array(M + 1); for (let i = 0; i <= M; i++) q[i] = f(a + i * st);
  for (let k = 0; r > 0 && k < 3; k++) { const s = new Float64Array(M + 2), o = new Float64Array(M + 1); for (let i = 0; i <= M; i++) s[i + 1] = s[i] + q[i]; for (let i = 0; i <= M; i++) { const w = min(r, i, M - i); o[i] = (s[i + w + 1] - s[i - w]) / (2 * w + 1); } q = o; }
  return (z) => { const u = cl((z - a) / st, 0, M), i = min(M - 1, u | 0), g = u - i, y0 = q[max(0, i - 1)], y1 = q[i], y2 = q[i + 1], y3 = q[min(M, i + 2)]; return y1 + 0.5 * g * (y2 - y0 + g * (2 * y0 - 5 * y1 + 4 * y2 - y3 + g * (3 * (y1 - y2) + y3 - y0))); };
}
function section(c, seg, k = 3) { // corners [x, y, corner cut, bulge of the next edge] -> points; crisp rounded corners between almost flat panels
  const P = [], n = c.length, mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)], cut = (a, b) => min(a[2] || 0, hypot(b[0] - a[0], b[1] - a[1]) * 0.46) / max(1e-6, hypot(b[0] - a[0], b[1] - a[1]));
  for (let i = 0; i < n; i++) {
    const q = c[i]; if (i === 0 || i === n - 1 || !q[2]) P.push([q[0], q[1]]); else { const a = mix(q, c[i - 1], cut(q, c[i - 1])), b = mix(q, c[i + 1], cut(q, c[i + 1])); for (let j = 0; j <= k; j++) { const u = j / k, v = 1 - u; P.push([v * v * a[0] + 2 * u * v * q[0] + u * u * b[0], v * v * a[1] + 2 * u * v * q[1] + u * u * b[1]]); } }
    if (i < n - 1) { const a = P[P.length - 1], e = c[i + 1], b = i + 1 < n - 1 && e[2] ? mix(e, q, cut(e, q)) : e, dx = b[0] - a[0], dy = b[1] - a[1], l = hypot(dx, dy) || 1, g = q[3] || 0; for (let j = 1; j < seg[i]; j++) { const u = j / seg[i], h = g * 4 * u * (1 - u); P.push([a[0] + dx * u - dy / l * h, a[1] + dy * u + dx / l * h]); } }
  }
  return P;
}
function round_(p, r, k = 4) { // polygon with rounded corners
  const o = [], n = p.length; for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], q = p[i], b = p[(i + 1) % n], la = hypot(a[0] - q[0], a[1] - q[1]), lb = hypot(b[0] - q[0], b[1] - q[1]), rr = q[2] === undefined ? r : q[2], s = min(rr, la * 0.48) / la, t = min(rr, lb * 0.48) / lb; if (!rr) { o.push([q[0], q[1]]); continue; } for (let j = 0; j <= k; j++) { const u = j / k, v = 1 - u; o.push([v * v * lerp(q[0], a[0], s) + 2 * u * v * q[0] + u * u * lerp(q[0], b[0], t), v * v * lerp(q[1], a[1], s) + 2 * u * v * q[1] + u * u * lerp(q[1], b[1], t)]); } } return o;
}
function normals(Q, flip = 0, loop = 0) { // Q[row][column]; the visible side is cross(along rows, along columns)
  const nr = Q.length, nc = Q[0].length, s = flip ? -1 : 1, N = []; for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
    const a = Q[min(r + 1, nr - 1)][c], b = Q[max(r - 1, 0)][c], d = Q[r][loop && c === nc - 1 ? 1 : min(c + 1, nc - 1)], f = Q[r][loop && c === 0 ? nc - 2 : max(c - 1, 0)];
    const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2], vx = d[0] - f[0], vy = d[1] - f[1], vz = d[2] - f[2]; const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = hypot(x, y, z); N.push(l > 1e-10 ? [x * s / l, y * s / l, z * s / l] : null); }
  for (let i = 0; i < N.length; i++) if (!N[i]) N[i] = (N[i + nc] || N[i - nc] || N[i + 1] || N[i - 1] || [0, 1, 0]).slice(); return N;
}
const TOL = [0.0018, 0.011, 0.032, 0.07, 0.07], BEND = [0.0055, 0.055, 0.28, 0.4, 0.8]; // how far a level may leave the true surface (m) and bend its light (1 - cos)
function pick(Q, N, col, l, must) { // the rows (or columns) of a fine grid that a level of detail needs
  const nr = Q.length, nc = Q[0].length, n = col ? nc : nr, m = col ? nr : nc, st = m > 24 ? 2 : 1, tol = TOL[l] * TOL[l], bend = BEND[l], o = [0];
  const ok = (a, b) => { for (let i = a + 1; i < b; i++) { if (must && must(i)) return 0; for (let j = 0; j < m; j += st) {
    const A = col ? Q[j][a] : Q[a][j], B = col ? Q[j][b] : Q[b][j], P = col ? Q[j][i] : Q[i][j], x = B[0] - A[0], y = B[1] - A[1], z = B[2] - A[2], p = P[0] - A[0], q = P[1] - A[1], r = P[2] - A[2], L = x * x + y * y + z * z, t = L > 1e-12 ? cl((x * p + y * q + z * r) / L) : 0, dx = p - x * t, dy = q - y * t, dz = r - z * t; if (dx * dx + dy * dy + dz * dz > tol) return 0;
    const U = col ? N[j * nc + a] : N[a * nc + j], V = col ? N[j * nc + b] : N[b * nc + j], W = col ? N[j * nc + i] : N[i * nc + j], u = U[0] + (V[0] - U[0]) * t, v = U[1] + (V[1] - U[1]) * t, w = U[2] + (V[2] - U[2]) * t; if (1 - (u * W[0] + v * W[1] + w * W[2]) / (sqrt(u * u + v * v + w * w) || 1) > bend) return 0; } } return 1; };
  for (let a = 0; a < n - 1;) { let b = a + 1; while (b < n - 1 && ok(a, b + 1)) b++; o.push(b); a = b; } return o;
}
/* kinds of surface, the shader knows them: sheet (livery), carbon, plain colour, number plate, head light, tail light, brake light, tyre lettering, body colour, glowing disc */
const SHEET = 0, CARBON = 1, PLAIN = 2, PLATE = 3, HEAD = 4, TAIL = 5, BRAKE = 6, TYRE = 7, BODY = 8, DISC = 9, TRIM = 10;
class Bag { // the triangles of one level: position, normal, [sheet u, v, shade, kind, r, g, b, rough, metal], wheel
  constructor() { this.P = []; this.N = []; this.E = []; this.W = []; this.I = []; this.w = 0; }
  get size() { return this.W.length; }
  put(p, n, e) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.E.push(e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8]); this.W.push(this.w); }
  grid(Q, N, e, rs, ks, flip, o) { // chosen rows and columns; seam = column at which the sheet position jumps, gap = no surface between row r and r + 1, hole = cells to leave out
    const nc = Q[0].length, K = [], b = this.size, seam = o.seam === undefined ? -1 : o.seam; for (const c of ks) { K.push([c, seam >= 0 && c > seam ? 1 : 0]); if (c === seam) K.push([c, 1]); } const w = K.length, fn = typeof e === 'function';
    for (const r of rs) for (const [c, k] of K) this.put(Q[r][c], N[r * nc + c], fn ? e(Q[r][c], N[r * nc + c], r, c, k) : e);
    for (let i = 0; i < rs.length - 1; i++) { if (o.gap && rs[i + 1] === rs[i] + 1 && o.gap(rs[i])) continue; for (let j = 0; j < w - 1; j++) { if (K[j][0] === K[j + 1][0]) continue;
      if (o.hole) { let all = 1; for (let r = rs[i]; all && r < rs[i + 1]; r++) for (let c = K[j][0]; all && c < K[j + 1][0]; c++) if (!o.hole(r, c)) all = 0; if (all) continue; }
      const p = b + i * w + j, q = p + w; if (flip) this.I.push(p, p + 1, q, q, p + 1, q + 1); else this.I.push(p, q, p + 1, q, q + 1, p + 1); } }
  }
  add(g, e, mir = 0) { // a three.js geometry, mir = also its mirror image on the other side
    const p = g.attributes.position.array, n = g.attributes.normal.array, c = p.length / 3, fn = typeof e === 'function'; for (const s of mir ? [1, -1] : [1]) { const o = this.size; for (let i = 0; i < c; i++) { const q = [p[i * 3] * s, p[i * 3 + 1], p[i * 3 + 2]], m = [n[i * 3] * s, n[i * 3 + 1], n[i * 3 + 2]]; this.put(q, m, fn ? e(q, m, s) : e); } const I = g.index ? g.index.array : null, l = I ? I.length : c; for (let i = 0; i < l; i += 3) { const a = I ? I[i] : i, b = I ? I[i + 1] : i + 1, d = I ? I[i + 2] : i + 2; if (s > 0) this.I.push(o + a, o + b, o + d); else this.I.push(o + a, o + d, o + b); } } return this;
  }
  pack() { // -> plain arrays, 36 bytes per corner
    const v = this.size, N = new Int16Array(v * 4), U = new Float32Array(v * 2), C = new Uint8Array(v * 4), K = new Uint8Array(v * 4), E = this.E, u8 = (x) => round(cl(x) * 255);
    for (let i = 0; i < v; i++) { const e = i * 9; for (let k = 0; k < 3; k++) { N[i * 4 + k] = round(cl(this.N[i * 3 + k], -1, 1) * 32767); C[i * 4 + k] = u8(sqrt(max(0, E[e + 4 + k]))); } U[i * 2] = E[e]; U[i * 2 + 1] = E[e + 1]; C[i * 4 + 3] = u8(E[e + 7]); K[i * 4] = u8(E[e + 8]); K[i * 4 + 1] = E[e + 3]; K[i * 4 + 2] = this.W[i]; K[i * 4 + 3] = u8(E[e + 2]); }
    return { P: new Float32Array(this.P), N, U, C, K, I: v > 65535 ? new Uint32Array(this.I) : new Uint16Array(this.I) };
  }
}
const geoOf = (d) => { const g = new T.BufferGeometry(), a = (k, x, n, u) => g.setAttribute(k, new T.BufferAttribute(x, n, u)); a('position', d.P, 3); a('normal', d.N, 4, true); a('aU', d.U, 2); a('aC', d.C, 4, true); a('aK', d.K, 4); g.setIndex(new T.BufferAttribute(d.I, 1)); return g; };
const V3 = (p) => new T.Vector3(p[0], p[1], p[2]);
const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => { const g = new T.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); return g.translate(x, y, z); };
const cyl = (r, l, x, y, z, axis = 'x', n = 14, r2 = r, open = false) => { const g = new T.CylinderGeometry(r2, r, l, n, 1, open); if (axis === 'x') g.rotateZ(-PI / 2); if (axis === 'z') g.rotateX(PI / 2); return g.translate(x, y, z); };
const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1, w = 14, h = 10) => new T.SphereGeometry(r, w, h).scale(sx, sy, sz).translate(x, y, z);
const tube = (pts, r, n = 10, k = 6) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(V3), false, 'centripetal'), n, r, k);
const podQ = (st, seg = 14, pw = 3) => { // soft block through stations [z, half width, y low, y high, x], closed at both ends
  const R = st.map(([z, w, a, b, x = 0]) => { const o = []; for (let k = 0; k <= seg; k++) { const q = -k / seg * TAU, c = cos(q), s = sin(q); o.push([x + sign(c) * pow(abs(c), 2 / pw) * w, (a + b) / 2 + sign(s) * pow(abs(s), 2 / pw) * (b - a) / 2, z]); } return o; }), mid = (r) => { const m = [0, 0, 0]; for (let k = 0; k < seg; k++) for (let i = 0; i < 3; i++) m[i] += r[k][i] / seg; return r.map(() => m); };
  return [[mid(R[0]), R[0]], R, [R[R.length - 1], mid(R[R.length - 1])]];
};
function plate(pts, d, ex, ey, o, bevel = 0.003) { // flat part cut from a sheet: outline in the plane ex/ey, thickness d
  const g = new T.ExtrudeGeometry(new T.Shape(pts.map((p) => new T.Vector2(p[0], p[1]))), { depth: d - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1, curveSegments: 1 }), X = V3(ex), Y = V3(ey), Z = X.clone().cross(Y); g.translate(0, 0, -d / 2 + bevel); return g.applyMatrix4(new T.Matrix4().makeBasis(X, Y, Z).setPosition(o[0], o[1], o[2]));
}
const upright = (pts, d, x, bevel) => plate(pts, d, [0, 0, 1], [0, 1, 0], [x, 0, 0], bevel), level = (pts, d, y, bevel) => plate(pts, d, [1, 0, 0], [0, 0, 1], [0, y, 0], bevel);
const strip = (path, w) => { const a = [], b = []; path.forEach((p, i) => { const q = path[min(i + 1, path.length - 1)], r = path[max(i - 1, 0)], dx = q[0] - r[0], dy = q[1] - r[1], l = hypot(dx, dy), h = (typeof w === 'function' ? w(i / (path.length - 1)) : w) / 2; a.push([p[0] - dy / l * h, p[1] + dx / l * h]); b.unshift([p[0] + dy / l * h, p[1] - dx / l * h]); }); return a.concat(b); };
function thin(p, d) { // leaves out points of a closed outline that lie closer than d to the line between their neighbours
  const o = [p[0]]; for (let a = 0; a < p.length - 1;) { let b = a + 1; for (let c = a + 2; c < p.length; c++) { let ok = 1; const x = p[c][0] - p[a][0], y = p[c][1] - p[a][1], l = hypot(x, y) || 1; for (let i = a + 1; ok && i < c; i++) if (abs((p[i][0] - p[a][0]) * y - (p[i][1] - p[a][1]) * x) / l > d) ok = 0; if (!ok) break; b = c; } o.push(p[b]); a = b; } return o;
}
const lin = (h) => { const c = new T.Color(h); return [c.r, c.g, c.b]; }, mt = (h, rough = 0.6, metal = 0, ao = 1, kind = PLAIN) => [0, 0, ao, kind, ...lin(h), rough, metal];

/* ---------- the six cars in numbers ---------- */
const BASE = { n: 2.26, t: -2.16, c: [-0.9, 1.08, 1.0, 0.365], f: 0.74, r: 0.8, wr: 0.34, ww: 0.3, wx: 0.8, wing: [1.03, 1.8, 0.4], fin: 'fin', nose: 0.3, pods: 0.27, bar: 'line', eyes: 'slit', ride: 0, liv: 0, rim: 'twin' };
const MODELS = [ // n nose tip, t tail, c canopy [back, front, height, half width], f/r height of the front and rear fender, wr/ww wheel, wing [height, width, depth]
  {}, // stadium: the classic, one tall fin
  { n: 2.32, t: -2.18, fin: 'twin', wing: [0.97, 1.84, 0.36], c: [-0.85, 1.12, 0.97, 0.365], f: 0.72, r: 0.78, bar: 'rings', eyes: 'pair', liv: 1, rim: 'five' }, // bay: low, twin tails
  { n: 2.18, t: -2.12, wr: 0.37, ww: 0.32, ride: 0.05, f: 0.81, r: 0.88, wing: [1.14, 1.76, 0.4], c: [-0.95, 1.0, 1.08, 0.4], nose: 0.36, eyes: 'pair', bar: 'arrow', liv: 2, rim: 'twin', pod: 1 }, // ice: higher, wider wheels, a row of lamps on the nose
  { n: 2.34, t: -2.26, fin: 'twin', wing: [0.93, 1.78, 0.32], c: [-1.05, 1.14, 0.96, 0.4], f: 0.7, r: 0.76, eyes: 'blade', nose: 0.34, liv: 3, rim: 'aero' }, // night: long and flat, closed wheels
  { n: 2.4, t: -2.1, wing: [1.1, 1.9, 0.46], c: [-0.7, 1.05, 0.97, 0.34], f: 0.72, r: 0.81, nose: 0.24, pods: 0.24, bar: 'rings', eyes: 'slit', liv: 4, rim: 'five' }, // clouds: needle nose, big wing
  { n: 2.36, t: -2.2, wr: 0.36, wing: [1.05, 1.86, 0.42], fin: 'twin', c: [-0.85, 1.18, 0.98, 0.355], f: 0.76, r: 0.83, nose: 0.27, eyes: 'blade', bar: 'arrow', liv: 5, rim: 'turbine' }, // orbit
];
const ZF = 1.32, ZR = -1.3;
function shape(o) { // all outlines of one car as functions of z (forward) in metres
  const m = { ...BASE, ...o }, y = m.ride, { n, t, f, r, wr, ww, wx, nose } = m, [cb, cf, ch0, cw] = m.c, S = { m, y }, R = S.R = wr * 1.075, zp = S.zp = 0.56, zt = S.zt = t + 0.06, zfn = S.zfn = n - 0.09, L = zfn - 0.07 - ZF, ch = S.ch = ch0 + y, zpk = S.zpk = cb + 0.72, wo = wx + ww / 2;
  S.floor = 0.125 + y * 0.6; S.low = 0.165 + y * 0.8; const cy = (p, s) => curve(p.map(([z, v]) => [z, v + y]), s);
  S.ny = cy([[n, 0.285], [n - 0.12, 0.325], [n - 0.35, 0.385], [n - 0.65, 0.445], [1.25, 0.505], [0.95, 0.55], [0.5, 0.605], [0, 0.655], [-0.45, 0.7], [-0.9, 0.715], [t + 0.75, 0.695], [t + 0.35, 0.65], [zt, 0.61]]); // centre line without the cabin
  S.hw = curve([[n, nose * 0.8], [n - 0.2, nose * 0.98], [n - 0.55, nose + 0.04], [1.2, nose * 0.5 + 0.27], [0.8, 0.465], [0.35, 0.5], [-0.2, 0.52], [-0.8, 0.49], [-1.35, 0.4], [t + 0.4, 0.33], [zt, 0.3]]);
  S.nl = cy([[n, 0.22], [n - 0.3, 0.195], [n - 0.52, 0.13]]); // underside of the raised nose
  S.yf = cy([[zfn - 0.07, 0.36], [ZF + L * 0.88, f - 0.235], [ZF + L * 0.7, f - 0.125], [ZF + L * 0.5, f - 0.045], [ZF + L * 0.27, f + 0.004], [ZF, f + 0.014], [ZF - 0.22, f - 0.004], [ZF - 0.48, f - 0.05], [zp + 0.1, 0.635], [zp - 0.2, 0.608], [-0.15, 0.61], [-0.45, 0.652], [-0.78, r - 0.062], [-1.05, r - 0.006], [ZR, r + 0.01], [ZR - 0.35, r], [t + 0.2, r - 0.03], [zt, r - 0.04]]); // fender crests and pods, front to back
  S.xi = curve([[zfn, wx - 0.2], [ZF + 0.35, wx - 0.23], [ZF, wx - 0.225], [0.95, wx - 0.2], [0.78, wx - 0.12], [zp, wx + 0.005]], 0.03); // inner wall of the front fender
  S.W = curve([[zfn, wo - 0.075], [ZF + 0.45, wo], [ZF, wo + 0.024], [0.85, wo + 0.008], [zp, 0.94], [0, 0.66 + m.pods], [-0.5, 0.945], [-0.92, wo + 0.022], [ZR, wo + 0.034], [t + 0.38, wo + 0.012], [zt, wo - 0.03]]);
  S.yv = cy([[zp, 0.548], [0, 0.555], [-0.5, 0.57], [-0.95, 0.575], [-1.35, 0.565], [zt, 0.55]]); S.v1 = (z) => S.hw(z) + 0.055 + 0.03 * ss(-0.4, -1.2, z); S.fi = curve([[zp, wx - 0.07], [-0.15, wx - 0.07], [-0.6, wx - 0.14], [-1.0, wx - 0.2], [zt, wx - 0.225]]);
  S.tail = curve([[ZR - R, 0.27 + y], [t + 0.2, 0.36 + y], [zt, 0.42 + y]]); // lower edge behind the rear wheel
  S.X = (yy, z) => { const w = S.W(z), b = 0.47 + y, mid = ss(-0.82, -0.5, z) * ss(0.86, 0.6, z); return yy > b ? w - (yy - b) * 0.11 - pow(max(0, yy - b), 2) * 0.12 : w - pow((b - yy) / 0.3, 1.7) * 0.04 - mid * 0.03 * Math.exp(-pow((yy - 0.335 - y) / 0.085, 2)); };
  const zq = cf - 0.58, bwm = cw + 0.075, ct = S.ct = max(cb - 0.62, t + 0.34); S.cf = cf; S.cb = cb;
  const bwb = curve([[zq, 1], [zpk - 0.1, 0.985], [cb + 0.2, 0.88], [cb - 0.1, 0.66], [ct + 0.1, 0.36], [ct, 0.27]]); S.bw = (z) => z > zq ? bwm * pow(max(0, 1 - pow((z - zq) / (cf - zq), 2.3)), 0.52) : bwm * bwb(z);
  const rise = curve([[cf, 0], [cf - 0.05, 0.1], [cf - 0.2, 0.42], [cf - 0.38, 0.715], [cf - 0.58, 0.915], [zpk + 0.12, 0.99], [zpk, 1], [zpk - 0.32, 0.97], [cb, 0.78], [cb - 0.3, 0.46], [ct, 0.12]], 0.05);
  S.can = (z) => { const h0 = S.ny(z), u = rise(z), yt = lerp(h0 - 0.012, ch, u), b = S.bw(z), front = ss(cf - 0.62, cf, z), yb = h0 - 0.035, back = ss(cb + 0.1, ct, z); return { yt, rw: b * lerp(lerp(0.70, 0.62, back), 0.72, front), ys: yt - lerp(0.04 * u, (yt - yb) * 0.3, front) - 0.012, bw: b, yb }; };
  S.zAt = zpk + 0.25; S.zAb = cf - 0.27; S.zh = zpk + 0.31; // screen frame: at the roof edge, at the bottom, in the middle of the roof
  S.finZ = m.fin === 'fin' ? [max(t + 0.28, cb + 0.16 - 1.28), cb + 0.16] : [zt + 0.015, -0.8]; S.finY = m.fin === 'fin' ? max(ch - 0.01, m.wing[0] - 0.05) : min(m.r + y + 0.18, m.wing[0] - 0.05);
  return S;
}

/* ---------- where everything sits on the 2048 px sheets (K pixels per metre) ---------- */
const SZ = 2048, K = 420, ROW = { top: 424, L: 850, R: 1208, can: 1566, low: 1812 }, LET = [1846, 1822, 196, 40]; // LET = tyre lettering
function charts(S) {
  const { m, y } = S, z0 = m.t - 0.1, z1 = z0 + 4.75, yS = m.r + y + 0.02, wh = m.wing[0], wz = m.t + 0.2, wd = m.wing[2], kc = S.kc = min(K, 985 / (S.cf - S.ct)); return {
    top: (z, x) => [20 + (z - z0) * K, ROW.top - x * K], side: (s) => s > 0 ? (z, yy) => [20 + (z1 - z) * K, ROW.L + (yS - yy) * K] : (z, yy) => [20 + (z - z0) * K, ROW.R + (yS - yy) * K],
    can: (s) => s > 0 ? (z, yy) => [1040 + (S.cf - z) * kc, ROW.can + 6 + (S.ch - yy) * K] : (z, yy) => [20 + (z - S.ct) * kc, ROW.can + 6 + (S.ch - yy) * K],
    fin: (z, yy, s = -1) => [12 + (s > 0 ? S.finZ[1] - z : z - S.finZ[0]) * K, ROW.low + 6 + (S.finY - yy) * K], ep: (z, yy, s = -1) => [580 + 140 + (s > 0 ? wz - z : z - wz) * K, ROW.low + 4 + (wh + 0.17 - yy) * K], wing: (x, z) => [880 + (0.96 - x) * K, ROW.low + 6 + (wz + wd * 0.62 - z) * K],
  };
}
const FT = (px, st = 1) => st ? `400 ${px}px "Saira Stencil One", Impact, sans-serif` : `700 ${px}px "Saira Semi Condensed", Arial, sans-serif`;
const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const BO = '#000', TR = '#f00', INK = '#0f0', CA = '#00f', SHADE = '#f0f', GB = '#0ff', WH = '#fff'; // livery sheet: body colour, trim, ink (white, dark on a light car), bare carbon, dark shade of the body colour, gloss black, always white. Ink ADDED on trim (#ff0) = readable on the trim colour, added on shade = white
function outlines(S) { // cut-outs, used by the painter and by the parts behind them
  const { m } = S, zz = S.zfn - 0.07 - ZF, lz = ZF + zz * 0.8, lx = m.wx - 0.035, eye = { slit: [[-0.15, 0.085], [0.135, 0.02], [0.15, -0.04], [0.115, -0.056], [-0.14, 0.018]], pair: [[-0.14, 0.09], [0.115, 0.035], [0.155, -0.08], [0.08, -0.105], [-0.13, -0.03]], blade: [[-0.07, 0.1], [0.1, 0.045], [0.155, -0.13], [0.125, -0.17], [0.04, -0.055], [-0.085, 0.045]] }[m.eyes];
  const O = { lamp: round_(eye.map(([a, b]) => [lx + a, lz + b]), 0.02), lampC: [lx, lz], fl: [], rl: [], ev: [], sl: [] };
  for (let i = 0; i < 5; i++) { const z = ZF - 0.13 + i * 0.056; O.fl.push(round_([[m.wx - 0.1, z], [m.wx + 0.085, z], [m.wx + 0.085, z + 0.03], [m.wx - 0.1, z + 0.03]], 0.008, 2)); }
  for (let i = 0; i < 4; i++) { const z = ZR - 0.15 + i * 0.068, w = 0.1 - i * 0.006; O.rl.push(round_([[m.wx + 0.01 - w, z], [m.wx + 0.01 + w, z], [m.wx + 0.01 + w, z + 0.038], [m.wx + 0.01 - w, z + 0.038]], 0.01, 2)); }
  for (let i = 0; i < 3; i++) { const z = m.t + 0.32 + i * 0.07; O.ev.push(round_([[0.12, z], [0.255, z - 0.02], [0.255, z + 0.016], [0.12, z + 0.036]], 0.008, 2)); }
  for (let i = 0; i < 4; i++) { const z = 0.88 - i * 0.052; O.sl.push(round_([[z, 0.235 + S.y], [z - 0.03, 0.235 + S.y], [z - 0.075, 0.44 + S.y - i * 0.014], [z - 0.045, 0.44 + S.y - i * 0.014]], 0.009, 2)); }
  const e = 0.04, zB = S.zpk - 0.16, ys = (z) => S.can(z).ys - 0.022, yb = (z) => S.ny(z) + 0.028, w = []; for (let i = 0; i <= 6; i++) { const z = lerp(S.zAt - e - 0.01, zB, i / 6); w.push([z, ys(z), i ? 0 : 0.03]); } w[6][2] = 0.03; w.push([zB - 0.05, yb(zB - 0.05), 0.03], [lerp(zB, S.zAb, 0.5), yb(lerp(zB, S.zAb, 0.5)), 0], [S.zAb - e - 0.03, yb(S.zAb - e - 0.03), 0.02]); O.win = round_(w, 0.03);
  const fo = []; for (let i = 0; i <= 30; i++) { const z = S.cf - 0.004 - pow(i / 30, 1.8) * (S.cf - S.zAt - 0.02); fo.push([z, max(0, S.bw(z) - 0.012)]); } O.foot = fo; return O;
}
function paintSheets(S, O, C, sc) { // -> [livery, detail]; detail: red = 1 clean .. 0 gap, green = window
  const { m, y } = S, a = canvas(SZ * sc), b = canvas(SZ * sc), x = a.getContext('2d'), d = b.getContext('2d'), top = C.top, side = [C.side(1), C.side(-1)], cab = [C.can(1), C.can(-1)], mir = [1, -1], zp = S.zp, zs = -0.62, yy = (v) => v + y; x.scale(sc, sc); d.scale(sc, sc);
  const path = (g, p, close = 1) => { g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); if (close) g.closePath(); }, fill = (g, p, c) => { path(g, p); g.fillStyle = c; g.fill(); }, line = (g, p, c, w, close = 0) => { path(g, p, close); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
  const word = (s, [u, v], ang, px, c, wmax, st = 1, al = 'center', halo = 0) => { x.save(); x.translate(u, v); x.rotate(ang); x.font = FT(px, st); x.textAlign = al; x.textBaseline = 'middle'; if (halo) { x.strokeStyle = halo; x.lineWidth = px * 0.2; x.strokeText(s, 0, px * 0.04, wmax); } x.fillStyle = c; if (c === INK) x.globalCompositeOperation = 'lighter'; x.fillText(s, 0, px * 0.04, wmax); x.restore(); };
  x.fillStyle = BO; x.fillRect(0, 0, SZ, SZ); d.fillStyle = 'rgb(255,0,0)'; d.fillRect(0, 0, SZ, SZ); x.lineJoin = d.lineJoin = 'round'; x.lineCap = d.lineCap = 'round';
  const tq = (p, c) => fill(x, p.map((q) => top(...q)), c), tm = (p, c) => mir.forEach((s) => tq(p.map(([z, w]) => [z, w * s]), c)), sq = (p, c) => side.forEach((q) => fill(x, p.map((r) => q(r[0], yy(r[1]))), c)), cq = (p, c) => cab.forEach((q) => fill(x, p.map((r) => q(...r)), c));
  const E = (z) => S.yf(z) - y - 0.03, band = (z0, w, dzT, xIn, dzS, c) => { tm([[z0, 1.02], [z0, 0.92], [z0 + dzT, xIn], [z0 + dzT - w, xIn], [z0 - w, 0.92], [z0 - w, 1.02]], c); const e = E(z0 - w / 2); sq([[z0, e + 0.3], [z0, e], [z0 + dzS, 0.1], [z0 + dzS - w, 0.1], [z0 - w, e], [z0 - w, e + 0.3]], c); }; // a stripe that runs from the flank over the edge onto the deck
  const flow = (f, c) => { const p = [], q = []; for (let i = 0; i <= 40; i++) { const z = lerp(m.n, m.t, i / 40), [lo, hi] = f(z); p.push([z, lo]); q.unshift([z, hi]); } return [p.concat(q), c]; };
  const [f0, f1] = S.finZ, finQ = (p, c) => fill(x, p.map(([u, v]) => C.fin(lerp(f0, f1, u), S.finY - v)), c); let FI = 0, EP = TR, WI = CA;
  const spine = (nw, c, e) => { tq([[m.n, -nw * 0.72], [m.n, nw * 0.72], [S.cb, nw * 1.45], [m.t, nw * 1.1], [m.t, -nw * 1.1], [S.cb, -nw * 1.45]], c); if (e) tm([[m.n, nw * 0.72 + 0.016], [m.n, nw * 0.72 + 0.03], [S.cb, nw * 1.45 + 0.034], [m.t, nw * 1.1 + 0.03], [m.t, nw * 1.1 + 0.016], [S.cb, nw * 1.45 + 0.018]], e); };
  /* six designs, one per world */
  if (m.liv === 0) { // broad stripe over the middle, a band up the rear flank
    spine(0.105, TR, INK); band(-0.98, 0.24, -0.46, 0.54, 0.42, TR); band(-0.93, 0.022, -0.46, 0.54, 0.42, INK); sq([[2.4, 0.32], [1.7, 0.3], [0.9, 0.275], [0.2, 0.25], [-0.5, 0.26], [-0.62, 0.3], [-0.5, 0.2], [2.4, 0.2]], SHADE); cq([[S.zpk - 0.2, 0.4], [S.zpk - 0.14, S.ch], [S.zpk - 0.4, S.ch], [S.zpk - 0.55, 0.4]], TR); cq([[S.zpk - 0.4, S.ch], [S.zpk - 0.55, 0.4], [S.zpk - 0.572, 0.4], [S.zpk - 0.422, S.ch]], INK); FI = 0;
  } else if (m.liv === 1) { // waves
    const w1 = (z) => 0.36 + 0.13 * sin((z + 0.35) * 1.5), sw = (lo, hi, c) => { const [p] = flow((z) => [w1(z) + lo * (0.5 + 0.5 * ss(2.3, -1.6, z)), w1(z) + hi * (0.35 + 0.65 * ss(2.3, -1.6, z))], c); sq(p, c); }; sw(-0.5, -0.06, SHADE); sw(-0.05, 0.13, TR); sw(0.155, 0.18, INK);
    for (const [o, w, c] of [[0, 0.075, TR], [0.09, 0.014, INK]]) { const [p] = flow((z) => { const q = 0.15 + 0.09 * sin(z * 1.4 + 0.7) + 0.05 * ss(0.5, -1.5, z); return [q + o, q + o + w]; }, c); tm(p, c); } tm([[m.t, 0.56], [m.t, 1.02], [ZR + 0.1, 1.02], [ZR - 0.25, 0.8]], SHADE); cq([[S.zpk - 0.12, 0.4], [S.zpk - 0.2, S.ch], [S.ct, S.ch], [S.ct, 0.4]], SHADE); FI = TR;
  } else if (m.liv === 2) { // shards of ice
    tm([[m.n + 0.1, 0], [m.n + 0.1, 0.5], [m.n - 0.75, 0.3], [m.n - 0.42, 0.12], [m.n - 0.95, 0]], TR); tm([[1.0, 0.0], [0.7, 0.25], [1.32, 0.12]], SHADE); sq([[-2.3, 0.9], [-0.75, 0.9], [-1.0, 0.62], [-0.42, 0.5], [-1.0, 0.36], [-0.72, 0.1], [-2.3, 0.1]], TR); sq([[-0.7, 0.66], [-0.36, 0.5], [0.12, 0.42], [-0.32, 0.36], [-0.62, 0.2], [-0.9, 0.36], [-0.34, 0.5]], SHADE); sq([[-0.66, 0.9], [-0.9, 0.62], [-0.3, 0.5], [-0.93, 0.63], [-0.7, 0.9]], INK);
    tm([[-0.78, 1.02], [-1.02, 0.75], [-0.86, 0.55], [-1.45, 0.4], [m.t, 0.34], [m.t, 1.02]], TR); sq([[2.4, 0.42], [1.62, 0.3], [1.9, 0.1], [2.4, 0.1]], TR); cq([[S.zpk - 0.2, 0.4], [S.zpk - 0.3, 0.86 + y], [S.zpk - 0.16, S.ch], [S.ct, S.ch], [S.ct, 0.4]], SHADE); FI = TR; EP = SHADE; tm([[S.zpk - 0.1, 0], [S.zpk - 0.35, 0.3], [S.cb - 0.2, 0.14], [m.t, 0.05], [m.t, 0]], TR);
  } else if (m.liv === 3) { // thin lines of light along the whole car
    for (const [o, w, c] of [[0.05, 0.012, TR], [0.085, 0.012, TR], [0.12, 0.03, TR]]) tm([[m.n, o * 0.9], [m.n, (o + w) * 0.9], [0.9, (o + w) * 2.1], [-0.2, (o + w) * 2.2], [m.t, (o + w) * 1.5], [m.t, o * 1.5], [-0.2, o * 2.2], [0.9, o * 2.1]], c); sq([[2.4, 0.1], [2.4, 0.3], [0.5, 0.26], [-0.3, 0.33], [-0.95, 0.56], [-2.3, 0.6], [-2.3, 0.1]], SHADE); for (const [o, w] of [[0.015, 0.018], [0.05, 0.01]]) sq([[2.4, 0.3 + o], [0.5, 0.26 + o], [-0.3, 0.33 + o], [-0.95, 0.56 + o], [-2.3, 0.6 + o], [-2.3, 0.6 + o + w], [-0.95, 0.56 + o + w], [-0.3, 0.33 + o + w], [0.5, 0.26 + o + w], [2.4, 0.3 + o + w]], TR);
    tm([[m.t, 0.5], [m.t, 1.02], [-0.95, 1.02], [-1.25, 0.55]], SHADE); tm([[-0.9, 1.02], [-0.925, 1.02], [-1.225, 0.55], [-1.2, 0.55]], TR); cq([[S.zpk - 0.18, 0.4], [S.zpk - 0.12, S.ch], [S.ct, S.ch], [S.ct, 0.4]], SHADE); FI = SHADE; EP = SHADE;
  } else if (m.liv === 4) { // speed lines out of the tail, painted nose
    tq([[m.n + 0.1, -0.5], [m.n + 0.1, 0.5], [m.n - 0.5, 0.4], [m.n - 0.62, 0], [m.n - 0.5, -0.4]], TR); tm([[m.n - 0.56, 0.4], [m.n - 0.68, 0], [m.n - 0.71, 0], [m.n - 0.59, 0.4]], INK); [[0.76, -0.45, 0.035], [0.685, -0.2, 0.03], [0.61, -0.62, 0.028], [0.56, 0.62, 0.032], [0.5, -0.78, 0.04], [0.42, -0.68, 0.036], [0.312, 0.3, 0.02], [0.27, 0.62, 0.026]].forEach(([v, z, w], i) => { const c = i % 3 === 2 ? INK : i % 3 ? TR : SHADE; sq([[-2.3, v], [z, v + 0.004], [z + 0.09, v + w * 0.5], [z, v + w], [-2.3, v + w + 0.004]], c); });
    [[0.93, -0.75, 0.05], [0.86, -0.4, 0.035], [0.79, -0.95, 0.045], [0.72, -0.62, 0.03], [0.64, -1.1, 0.04]].forEach(([v, z, w], i) => tm([[m.t, v], [z, v], [z + 0.09, v + w / 2], [z, v + w], [m.t, v + w]], [TR, SHADE, TR, INK, TR][i])); tm([[S.cb, 0.02], [m.t, 0.03], [m.t, 0.1], [S.cb - 0.2, 0.12], [S.cb + 0.5, 0.05]], TR); cq([[S.zpk - 0.16, 0.4], [S.zpk - 0.26, S.ch], [S.zpk - 0.5, S.ch], [S.zpk - 0.42, 0.4]], TR); FI = 0;
  } else { // orbit: arrows and one big ring on the flank
    for (let i = 0; i < 4; i++) { const z = m.n - 0.3 - i * 0.24, w = 0.12 - i * 0.02; tm([[z, 0], [z - 0.3, 0.42], [z - 0.3 - w, 0.42], [z - w, 0]], i % 2 ? SHADE : TR); } band(-0.72, 0.5, -0.3, 0.5, -0.36, TR); band(-0.66, 0.03, -0.3, 0.5, -0.36, INK); band(-1.27, 0.03, -0.3, 0.5, -0.36, SHADE); side.forEach((q) => { const [u, v] = q(-0.2, yy(0.4)); x.save(); path(x, [[-0.62, 0.62], [0.55, 0.62], [0.55, 0.2], [-0.62, 0.2]].map((r) => q(r[0], yy(r[1])))); x.clip(); x.strokeStyle = SHADE; x.lineWidth = 46; x.beginPath(); x.arc(u, v, 120, 0, TAU); x.stroke(); x.strokeStyle = TR; x.lineWidth = 7; x.beginPath(); x.arc(u, v, 154, 0, TAU); x.stroke(); x.restore(); });
    tm([[S.zpk - 0.1, 0], [S.zpk - 0.4, 0.3], [S.zpk - 0.62, 0.3], [S.zpk - 0.32, 0]], TR); tm([[m.t, 0], [m.t, 0.14], [S.cb - 0.1, 0.2], [S.cb - 0.3, 0]], SHADE); cq([[S.zpk - 0.2, 0.4], [S.zpk - 0.4, S.ch], [S.zpk - 0.62, S.ch], [S.zpk - 0.42, 0.4]], TR); FI = SHADE;
  }
  sq([[2.4, 0.03], [2.4, 0.262], [1.7, 0.243], [0.9, 0.232], [0.2, 0.2], [-0.35, 0.212], [-0.8, 0.31], [-1.4, 0.45], [-2.3, 0.56], [-2.3, 0]], CA); sq([[2.4, 0.262], [1.7, 0.243], [0.9, 0.232], [0.2, 0.2], [-0.35, 0.212], [-0.8, 0.31], [-1.4, 0.45], [-2.3, 0.56], [-2.3, 0.573], [-1.4, 0.462], [-0.8, 0.322], [-0.35, 0.223], [0.2, 0.211], [0.9, 0.243], [1.7, 0.254], [2.4, 0.273]], INK); // carbon sill
  /* sponsors and small print */
  mir.forEach((s) => { word('BRAKE LATER', top((ZR - S.R - 0.03 + m.t) / 2 + 0.03, s * (m.wx + 0.02)), PI / 2, 30, INK, 108); word('GENERATION NEXT', top(ZF + 0.34, s * (m.wx - 0.03)), -PI / 2, 14, INK, 84, 0); });
  word('CRASH SCHOOL', top(m.n - 0.2, 0), -PI / 2, 32, GB, m.nose * 1.6 * K, 1, 'center', WH); tq([[m.t, -0.54], [m.t + 0.165, -0.54], [m.t + 0.165, 0.54], [m.t, 0.54]], CA); tq([[m.t + 0.172, -0.54], [m.t + 0.18, -0.54], [m.t + 0.18, 0.54], [m.t + 0.172, 0.54]], INK); word('CRASH SCHOOL', top(m.t + 0.115, 0), PI / 2, 30, WH, 0.56 * K);
  side.forEach((q) => { word('LENNIFY ARCADE', q(-0.2, yy(0.455)), 0, 36, INK, 0.6 * K); word('LEARN BY CRASHING', q(-0.2, yy(0.372)), 0, 17, INK, 0.42 * K, 0); word('CRASH', q(m.t + 0.22, yy(0.7)), 0, 26, INK, 0.24 * K); word('SCHOOL', q(m.t + 0.22, yy(0.645)), 0, 22, INK, 0.24 * K);
    word('LIFT', q(0.66, yy(0.2)), 0, 10, WH, 40, 0); fill(x, [q(-0.7, yy(0.225)), q(-0.715, yy(0.25)), q(-0.73, yy(0.225))], WH); const [eu, ev] = q(0.05, yy(0.255)); x.fillStyle = WH; x.beginPath(); x.arc(eu, ev, 9, 0, TAU); x.fill(); word('E', [eu, ev], 0, 14, GB, 20, 0); });
  cab.forEach((h) => word('BRAKE LATER', h(S.cb - 0.12, S.ny(S.cb - 0.12) + 0.075), 0, 17, INK, 0.32 * K));
  /* fin, end plates, wing, tyre lettering */
  finQ([[-0.1, -0.05], [1.1, -0.05], [1.1, 0.6], [-0.1, 0.6]], FI || BO); if (m.fin === 'fin') { finQ([[-0.1, 0.16], [1.1, 0.02], [1.1, 0.05], [-0.1, 0.2]], TR); const u = C.fin((f0 + f1) / 2 - 0.13, S.finY - 0.115); word('CRASH SCHOOL', u, 0, 40, INK, 0.56 * K); word('LEARN BY CRASHING', [u[0], u[1] + 30], 0, 15, INK, 0.4 * K, 0); } else { finQ([[-0.1, 0.075], [1.1, 0.24], [1.1, 0.6], [-0.1, 0.6]], BO); word('BRAKE LATER', C.fin((f0 + f1) / 2 - 0.12, S.finY - 0.105), 0, 22, INK, 0.4 * K); }
  { const wz = m.t + 0.2, wh = m.wing[0], e = (z, v) => C.ep(z, v); fill(x, [e(wz - 0.34, wh + 0.18), e(wz + 0.34, wh + 0.18), e(wz + 0.34, wh - 0.38), e(wz - 0.34, wh - 0.38)], EP); fill(x, [e(wz - 0.34, wh - 0.135), e(wz + 0.34, wh - 0.135), e(wz + 0.34, wh - 0.38), e(wz - 0.34, wh - 0.38)], CA); word('LENNIFY ARCADE', e(wz, wh - 0.175), 0, 19, WH, 0.34 * K);
    x.fillStyle = WI; x.fillRect(862, ROW.low, 822, 236); word('CRASH SCHOOL', C.wing(0, wz + m.wing[2] * 0.3), 0, m.wing[2] * 150, WH, 1.0 * K); for (const s of mir) word('GEN NEXT', C.wing(s * 0.68, wz + m.wing[2] * 0.3), 0, 26, WH, 0.24 * K); fill(x, [C.wing(0.96, wz - m.wing[2] * 0.17), C.wing(-0.96, wz - m.wing[2] * 0.17), C.wing(-0.96, wz - m.wing[2]), C.wing(0.96, wz - m.wing[2])], TR); }
  { const [u, v, w, h] = LET; x.fillStyle = BO; x.fillRect(u - 4, v - 4, 206, 100); word('LENNIFY', [u + w / 2, v + h / 2], 0, 38, INK, w - 8); word('SLICK 31/71-18', [u + w / 2, v + h * 1.6], 0, 22, INK, w - 20, 0); }
  /* detail sheet: gaps between the panels */
  const gap = (p, close = 0, w = 1) => { line(d, p, 'rgb(196,0,0)', 8 * w, close); line(d, p, 'rgb(16,0,0)', 2.7 * w, close); }, tg = (p, c) => mir.forEach((s) => gap(p.map(([z, xx]) => top(z, xx * s)), c)), bolt = (g, u, v) => { g.fillStyle = 'rgb(90,0,0)'; g.beginPath(); g.arc(u, v, 4.4, 0, TAU); g.fill(); g.fillStyle = 'rgb(225,0,0)'; g.beginPath(); g.arc(u, v, 2.9, 0, TAU); g.fill(); }, tb = (l) => l.forEach(([z, xx]) => mir.forEach((s) => bolt(d, ...top(z, xx * s))));
  const zc = ZF + S.R + 0.035, zn = 1.3; tg([[zc, 0.5], [zc, 1.02]]); tg([[zn, 0], [zn, 0.3], [zn + 0.05, 0.5]]); tg([[zp, 0.3], [zp, 1.02]]); tg([[zs, 1.02], [zs, 0.62], [zs + 0.12, 0.5], [zs + 0.2, 0.43]]); tg([[zs + 0.05, S.v1(zs) - 0.012], [-0.9, S.v1(-0.9) - 0.012], [-1.3, S.v1(-1.3) - 0.012], [m.t, S.v1(m.t) - 0.012]]); tg([[zp - 0.1, 0.62], [zp - 0.1, 0.8], [zp - 0.34, 0.8], [zp - 0.34, 0.62]], 1);
  tb([[zn + 0.03, 0.12], [zn + 0.045, 0.27], [zc + 0.03, 0.66], [zc + 0.03, 0.86], [zs - 0.03, 0.7], [zs - 0.03, 0.88], [zp - 0.12, 0.64], [zp - 0.12, 0.78], [zp - 0.32, 0.64], [zp - 0.32, 0.78], [-0.95, S.v1(-0.95) - 0.045], [-1.35, S.v1(-1.35) - 0.045], [m.t + 0.12, S.v1(m.t) - 0.045]]);
  gap(round_([[1.62, -0.12], [1.62, 0.12], [1.78, 0.1], [1.78, -0.1]], 0.02).map((q) => top(...q)), 1); { const [u, v] = top(-1.02, 0.3); line(d, [...Array(25)].map((_, i) => [u + cos(i / 24 * TAU) * 24, v + sin(i / 24 * TAU) * 24]), 'rgb(16,0,0)', 2.6, 1); line(d, [[u - 9, v], [u + 9, v]], 'rgb(60,0,0)', 3); }
  side.forEach((q) => { const g = (p, c) => gap(p.map((r) => q(...r)), c); g([[zc, 0], [zc, 0.99]]); g([[zp, 0], [zp, 0.66 + y]]); g([[zs, 0], [zs, 0.95]]); g([[zp, 0.225 + y], [0.1, 0.198 + y], [zs, 0.255 + y]]); for (const [z, v] of [[zp - 0.03, 0.55], [zp - 0.03, 0.27], [zs + 0.03, 0.31], [zs + 0.03, 0.58], [zc + 0.03, 0.5], [zc + 0.03, 0.3], [m.t + 0.35, 0.55], [m.t + 0.35, 0.7]]) bolt(d, ...q(z, v + y)); g(round_([[-0.4, 0.27], [-0.4, 0.345], [-0.54, 0.345], [-0.54, 0.27]].map(([z, v]) => [z, v + y]), 0.02), 1); });
  cab.forEach((q) => { const g = (p, c) => gap(p.map((r) => q(...r)), c), zB = S.zpk - 0.27; g([[zB, 0.3], [zB, S.can(zB).ys + 0.03]]); g([[S.zAb - 0.005, 0.4], [S.zAb - 0.005, S.ny(S.zAb)], [S.zAt - 0.012, S.can(S.zAt).ys + 0.03]]); const [u, v] = q(zB + 0.06, S.ny(zB) + 0.12); d.fillStyle = 'rgb(30,0,0)'; d.fillRect(u - 14, v - 5, 28, 10); d.fillStyle = 'rgb(240,0,0)'; d.fillRect(u - 11, v - 3, 22, 5); }); { const zB = S.zpk - 0.27, c = (z) => S.can(z).rw * 0.9; mir.forEach((s) => gap([top(zB, s * 0.42), top(zB, s * c(zB)), top(S.zAt, s * c(S.zAt)), top(S.zAt, s * 0.42)])); }
  /* dark slots and windows */
  const PANE = 'rgb(255,255,0)', slot = (p) => { fill(x, p, GB); line(d, p, 'rgb(120,0,0)', 5, 1); fill(d, p, 'rgb(20,0,0)'); }, pane = (g, p, frit) => { fill(x, p, GB); line(x, p, GB, 5, 1); fill(d, p, PANE); if (frit) { d.save(); path(d, p); d.clip(); line(d, p, 'rgb(255,0,0)', frit * 2, 1); d.restore(); } };
  mir.forEach((s) => { const f = (p) => p.map(([xx, z]) => top(z, xx * s)), g = O.lamp.map(([xx, z]) => { const [u, v] = C.tf(xx, z); return [u, ROW.top - (ROW.top - v) * s]; }); line(d, g, 'rgb(90,0,0)', 6, 1); pane(d, g, 5); for (const l of [O.fl, O.rl, O.ev]) l.forEach((p) => slot(f(p))); }); side.forEach((q) => O.sl.forEach((p) => slot(p.map((r) => q(...r)))));
  { const f = O.foot, L = f.map(([z, w]) => top(z, w)).reverse(), Rr = f.map(([z, w]) => top(z, -w)), rx = S.can(S.zAt).rw * 0.96, we = S.bw(S.zAt) - 0.014; // the screen: from the roof edge to the bonnet, clipped to the cabin's own footprint
    const hd = [top(S.zAt, we), top(S.zAt, rx), top(S.zh - 0.005, rx * 0.5), top(S.zh, 0), top(S.zh - 0.005, -rx * 0.5), top(S.zAt, -rx), top(S.zAt, -we)], pol = [...hd.reverse(), ...L.filter((q) => q[0] > hd[0][0]), ...Rr.filter((q) => q[0] > hd[0][0])], sun = [top(S.zAt - 0.05, 0.5), top(S.zAt - 0.05, -0.5), top(S.zAt + 0.085, -0.5), top(S.zh + 0.092, 0), top(S.zAt + 0.085, 0.5)];
    fill(x, pol, GB); fill(d, pol, PANE); d.save(); path(d, pol); d.clip(); fill(d, sun, 'rgb(255,0,0)'); line(d, hd, 'rgb(255,0,0)', 14); line(d, [...L, ...Rr], 'rgb(255,0,0)', 26); d.restore(); x.save(); path(x, pol); x.clip(); fill(x, sun, TR); x.restore(); word('CRASH SCHOOL', top(S.zh + 0.047, 0), -PI / 2, 27, BO, 0.42 * K); }
  cab.forEach((q, i) => { const A = [[S.zAt, 1.3], [S.zAt, S.can(S.zAt).ys + 0.02], [S.zAb, S.ny(S.zAb)], [S.zAb + 0.01, 0.3], [S.cf + 0.05, 0.3], [S.cf + 0.05, 1.3]].map((r) => q(...r)), h = S.can(S.zAt + 0.085).ys, sun = [[S.zAt - 0.1, h + 0.12], [S.zAt + 0.085, h + 0.12], [S.zAt + 0.085, h - 0.01], [S.zAt + 0.13, h - 0.13]].map((r) => q(...r)), W = O.win.map((r) => q(...r));
    for (const g of [x, d]) { g.save(); g.beginPath(); g.rect(i ? 0 : 1030, ROW.can, i ? 1028 : 1018, 244); g.clip(); } pane(d, A, 9); x.save(); path(x, A); x.clip(); fill(x, sun, TR); x.restore(); d.save(); path(d, A); d.clip(); fill(d, sun, 'rgb(255,0,0)'); const e = []; for (let z = S.zAb - 0.1; z < S.cf; z += 0.03) e.push(q(z, S.ny(z) + 0.01)); line(d, e, 'rgb(255,0,0)', 22); d.restore(); pane(d, W, 7); for (const g of [x, d]) g.restore(); });
  return [a, b];
}

/* ---------- small shared pictures: start numbers, carbon weave, paint flakes and dirt ---------- */
let shared = null;
function rnd(s) { return () => { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; }; }
const texOf = (src, o = {}) => { const t = new T.CanvasTexture(src); t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 4; Object.assign(t, o); return t; };
const dataTex = (d, w, h) => { const t = new T.DataTexture(d, w, h, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t; };
function pictures() { // stay in memory, all fleets share them
  if (shared) return shared; const n = canvas(1024), x = n.getContext('2d'), q = 102.4; x.fillStyle = '#000'; x.fillRect(0, 0, 1024, 1024); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let i = 0; i < 100; i++) { x.font = `700 ${i > 9 ? 82 : 92}px "Saira Semi Condensed", Arial, sans-serif`; x.fillText(i, (i % 10 + 0.5) * q, (floor(i / 10) + 0.53) * q, q * 0.82); }
  const W = 64, w = new Uint8Array(W * W * 4); for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const c = i >> 4, r = j >> 4, up = ((c + r) & 3) < 2, a = (i & 15) / 15 - 0.5, b = (j & 15) / 15 - 0.5, k = (j * W + i) * 4; w[k] = 128 + (up ? a * 210 : 0); w[k + 1] = 128 + (up ? 0 : b * 210); w[k + 2] = up ? 220 : 90; w[k + 3] = 255 * (1 - 0.8 * pow(abs(up ? a : b) * 2, 6)); } // 2x2 twill
  const F = 128, f = new Uint8Array(F * F * 4), r = rnd(77), oct = (cells, seed) => { const g = rnd(seed), v = Array.from({ length: cells * cells }, g); return (i, j) => { const u = i / F * cells, t = j / F * cells, a = u | 0, b = t | 0, p = u - a, s = t - b, P = p * p * (3 - 2 * p), S = s * s * (3 - 2 * s), at = (X, Y) => v[(Y % cells) * cells + X % cells]; return lerp(lerp(at(a, b), at(a + 1, b), P), lerp(at(a, b + 1), at(a + 1, b + 1), P), S); }; }, o1 = oct(5, 3), o2 = oct(14, 5), o3 = oct(40, 7);
  for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) { const k = (j * F + i) * 4, a = r() * TAU, t = pow(r(), 0.7) * 120, c = o3(i, j); f[k] = 128 + cos(a) * t; f[k + 1] = 128 + sin(a) * t; f[k + 2] = 255 * cl(o1(i, j) * 0.45 + o2(i, j) * 0.33 + c * 0.22); f[k + 3] = 255 * cl(c * 0.6 + r() * 0.4); } // flake tilt, dirt clouds, grain
  return shared = { num: texOf(n), weave: dataTex(w, W, W), fl: dataTex(f, F, F) };
}

/* ---------- the car itself: every part goes into the levels it belongs to ---------- */
function build(S) {
  const { m, y } = S, { R, zp, zt, zfn, ch, zpk, cf, cb, ct } = S, { wr, ww, wx, t, n } = m, [wh, wwd, wd] = m.wing, wz = t + 0.2;
  const C = charts(S), O = outlines(S), bags = [new Bag(), new Bag(), new Bag(), new Bag()], glass = new Bag(), cast = new Bag(), px = ([u, v]) => [u / SZ, v / SZ];
  const DK = mt('#08090a', 0.9, 0, 0.35), BLK = mt('#0c0d0f', 0.5, 0.1, 0.8), cc = (u, v, ao = 1) => [u, v, ao, CARBON, 0.02, 0.02, 0.02, 0.34, 0], carbon = (ao = 1) => (p, q) => abs(q[1]) > 0.6 ? cc(p[0], p[2], ao) : abs(q[0]) > 0.6 ? cc(p[2], p[1], ao) : cc(p[0], p[1], ao), sk = (uv, ao = 1) => [uv[0] / SZ, uv[1] / SZ, ao, SHEET, 1, 1, 1, 0.4, 0];
  const flipX = (Q, s) => s > 0 ? Q : Q.map((r) => r.map((p) => [-p[0], p[1], p[2]])), faces = (Q, to) => { let q = 0; const mr = Q.length >> 1, mc = Q[0].length >> 1; for (const [r, c] of [[mr, mc], [1, 1], [mr, 1], [1, mc]]) { const R1 = min(r, Q.length - 1), c0 = max(0, c - 1), a = Q[R1][c0], b = Q[max(0, R1 - 1)][c0], d = Q[R1][min(c, Q[0].length - 1)], u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; q += (u[1] * v[2] - u[2] * v[1]) * (to[0] - a[0]) + (u[2] * v[0] - u[0] * v[2]) * (to[1] - a[1]) + (u[0] * v[1] - u[1] * v[0]) * (to[2] - a[2]); } return q < 0 ? 1 : 0; };
  const on = (lo, hi, f) => { for (let l = lo; l <= hi; l++) f(bags[l], l); }, all = (n) => [...Array(n).keys()];
  const skin = (Q, e, o = {}) => { // a surface on all levels lo..hi, each with just the rows and columns it needs; to = the point its visible side looks at, cast = also throws the shadow
    const flip = o.to ? faces(Q, o.to) : o.flip || 0, N = normals(Q, flip, o.loop), rm = o.gap ? (i) => o.gap(i) || o.gap(i - 1) : null, cm = o.seam !== undefined ? (c) => c === o.seam : null;
    on(o.lo || 0, o.hi === undefined ? 3 : o.hi, (B, l) => B.grid(Q, N, e, pick(Q, N, 0, l, rm), pick(Q, N, 1, l, cm), flip, l ? { ...o, hole: null } : o));
    if (o.cast) { const nc = Q[0].length, D = Q.map((r, i) => r.map((p, c) => { const q = N[i * nc + c]; return [p[0] - q[0] * 0.016, p[1] - q[1] * 0.016, p[2] - q[2] * 0.016]; })); cast.grid(D, N, DK, pick(Q, N, 0, 4, rm), pick(Q, N, 1, 4), flip, { gap: o.gap }); } return N;
  };
  const pod = (st, e, lo = 0, hi = 0, mir = 0, seg = 14, pw = 3, o = {}) => { for (const s of mir ? [1, -1] : [1]) for (const Q0 of podQ(st, seg, pw)) { const Q = flipX(Q0, s), f = st[0][0] > st[st.length - 1][0] ? 1 : 0; skin(Q, e, { lo, hi, loop: 1, flip: s > 0 ? f : 1 - f, ...o }); } };
  const cut = (P, d, x, e, lo, hi, mir = 0, up = 1) => on(lo, hi, (B, l) => B.add((up ? upright : level)(l ? thin(P, TOL[l]) : P, d, x, l ? 0 : min(0.004, d * 0.3)), e, mir)); // flat part: bevelled edges only close up
  const gapped = (Q) => (r) => r >= 0 && r < Q.length - 1 && abs(Q[r][0][2] - Q[r + 1][0][2]) < 1e-6; // two rows at the same z: the straight edge of a wheel arch
  const start = (c, seg, k) => { const o = [0]; for (let i = 1; i < c.length; i++) o.push(o[i - 1] + (i > 1 && c[i - 1][2] ? k + 1 : 1) + seg[i - 1] - 1); return o; };
  const arc = (zc, z) => wr + sqrt(max(0, R * R - (z - zc) * (z - zc))), rows = (a, b, k, low) => [...Array(k + 1)].map((_, i) => [lerp(a, b, i / k), low]), wheel = (zc) => [...Array(25)].map((_, i) => { const z = i === 0 ? zc - R : i === 24 ? zc + R : zc - R * cos(i / 24 * PI); return [z, (q) => arc(zc, q)]; });
  const wall = (Q, i0, z) => { for (const q of Q.slice(i0)) q[0] = S.X(q[1], z); return Q; }, low = () => S.low, dn = (z) => lerp(0.05, 0.034, ss(0.3, 1.3, z));

  /* front fenders with their wheel arches */
  const rA = [...rows(zp, ZF - R, 9, low), ...wheel(ZF), ...rows(ZF + R, zfn - 0.07, 14, low), ...[1, 2, 3, 4, 5, 6].map((i) => [zfn - 0.07 + 0.07 * sin(i / 6 * PI / 2), low])], segA = [3, 8, 1, 6];
  let iA; const zA = ZF + R + 0.02, warpA = (x, z) => z - 0.14 * pow(abs(x) / S.W(z), 2.6) * pow(max(0, (z - zA) / (zfn - zA)), 1.7), QA = rA.map(([z, lo]) => {
    const f = S.yf(z), x0 = S.xi(z), y5 = f - 0.025, l = min(lo(z), y5 - 0.012), dd = min(0.05, (y5 - l) * 0.4), c = [[x0, S.floor + 0.01, 0], [x0 + 0.014, f - 0.03, 0.05, 0.016], [S.X(y5, z), y5, 0.06], [S.X(y5 - dd, z), y5 - dd, 0], [S.X(l, z), l, 0]]; iA = iA || start(c, segA, 3);
    const q = wall(section(c, segA), iA[3], z), e = z > zfn - 0.07 ? 1 - sqrt(max(0, 1 - pow((z - zfn + 0.07) / 0.07, 2))) : 0, k = lerp(1, (0.27 + y - S.low) / (f - S.low), e); return q.map(([a, b]) => [a, S.low + (b - S.low) * k, warpA(a, z)]); });
  const sA = [], cm = iA[1] + 6; QA.forEach((r, i) => { const z = rA[i][0], q = QA[max(0, i - 1)]; sA.push(z <= zA ? z : sA[i - 1] + hypot(z - rA[i - 1][0], r[cm][1] - q[cm][1])); }); // sheet position of every row
  C.tf = (x, z) => { let a = zA, b = zfn; if (z <= zA) return C.top(z, x); for (let i = 0; i < 22; i++) { const k = (a + b) / 2; if (warpA(x, k) < z) a = k; else b = k; } let i = 1; while (i < rA.length - 1 && rA[i][0] < a) i++; return C.top(lerp(sA[i - 1], sA[i], cl((a - rA[i - 1][0]) / max(1e-6, rA[i][0] - rA[i - 1][0]))), x); };
  const csA = iA[2] + 1, archAO = (p) => 1 - 0.45 * ss(0.22, 0, p[1] - S.low) * ss(1.7, 1.3, abs(p[2])), gA = gapped(QA); for (const s of [1, -1]) {
    const Q = flipX(QA, s), side = C.side(s); skin(Q, (p, q, r, c, k) => sk(k ? side(p[2], p[1]) : C.top(sA[r], p[0]), c < iA[1] ? lerp(0.35, 0.95, ss(S.floor, S.yf(p[2]) - 0.02, p[1])) : archAO(p)), { flip: s < 0, gap: gA, seam: csA, cast: 1 });
    skin(Q.map((r) => { const p = r[r.length - 1]; return [p, [p[0] - 0.024 * s, p[1], p[2]]]; }), (p) => sk(side(p[2], p[1]), 0.5), { flip: s < 0, gap: gA, hi: 1 });
    const e = Q[Q.length - 1].slice(iA[1], iA[3] + 1), lo = S.floor + 0.012, f = [0, 0.06, 0.12, 1].map((u) => e.map((p) => [p[0], lerp(p[1], lo, u), p[2] - (u === 0.06 ? 0.003 : u ? 0.012 : 0)])); skin(f.slice(0, 3), (p) => sk(C.top(sA[sA.length - 1] - 0.04, p[0]), 0.6), { flip: s < 0, hi: 1 }); skin(f.slice(2), (p, q, r) => cc(p[0], p[1], r ? 0.3 : 0.75), { flip: s < 0, hi: 2 }); // front face down to the splitter
  }
  const drop = (Q, x, z) => { for (let r = 0; r < Q.length - 1; r++) for (let c = 0; c < Q[0].length - 1; c++) for (const [a, b, d] of [[Q[r][c], Q[r + 1][c], Q[r][c + 1]], [Q[r + 1][c], Q[r + 1][c + 1], Q[r][c + 1]]]) { if (min(a[0], b[0], d[0]) > x || max(a[0], b[0], d[0]) < x || min(a[2], b[2], d[2]) > z || max(a[2], b[2], d[2]) < z) continue; const e = (b[2] - d[2]) * (a[0] - d[0]) + (d[0] - b[0]) * (a[2] - d[2]); if (abs(e) < 1e-9) continue; const u = ((b[2] - d[2]) * (x - d[0]) + (d[0] - b[0]) * (z - d[2])) / e, v = ((d[2] - a[2]) * (x - d[0]) + (a[0] - d[0]) * (z - d[2])) / e; if (u > -1e-4 && v > -1e-4 && u + v < 1.0001) return u * a[1] + v * b[1] + (1 - u - v) * d[1]; } return null; }; // height of a surface above a point
  const topA = QA.map((r) => r.slice(iA[1], iA[3] + 1));

  /* nose and cockpit tub */
  const rB = [...rows(zp - 0.3, zp, 3), ...rows(zp, 1.1, 9).slice(1), ...rows(1.1, n - 0.05, 13).slice(1), ...[1, 2, 3, 4, 5, 6].map((i) => [n - 0.05 + 0.05 * sin(i / 6 * PI / 2)])], segB = [7, 4, 2], iB = start([[0], [0, 0, 1], [0, 0, 0], [0]], segB, 3);
  const QB = rB.map(([z]) => { const h = S.hw(z), a = S.ny(z), l = S.nl(z), e = z > n - 0.05 ? sqrt(max(0, 1 - pow((z - n + 0.05) / 0.05, 2))) : 1, ym = 0.25 + y; return section([[0, a, 0, 0.012], [h, a - dn(z), 0.075, 0.004], [h + 0.012, l, 0], [0, l, 0]], segB).map(([p, q]) => [p, ym + (q - ym) * e, z - 0.09 * pow(p / (h + 0.01), 2.2) * pow(max(0, (z - 1.5) / (n - 1.5)), 1.5)]); });
  const inTub = (p) => p[2] < cf - 0.1 && p[2] > cb + 0.12 && abs(p[0]) < S.bw(p[2]) - 0.028, under = (p) => p[2] < cf - 0.03 && p[2] > ct && abs(p[0]) < S.bw(p[2]) - 0.004;
  for (const s of [1, -1]) skin(flipX(QB, s), (p, q, r, c) => sk(C.top(p[2], p[0]), c >= iB[2] ? 0.2 : under(p) && c < iB[1] + 2 ? 0.1 : c > iB[1] + 1 ? lerp(0.4, 1, ss(S.nl(p[2]), S.ny(p[2]) - 0.04, p[1])) : 1), { flip: s < 0, cast: 1, hole: (r, c) => c < iB[1] + 1 && (rB[r][0] < zp - 0.01 || (inTub(QB[r][c + 1]) && inTub(QB[r + 1][c + 1]))) });
  const topB = QB.map((r) => r.slice(0, iB[1] + 1));

  /* side pods, engine cover and rear fenders in one skin */
  const rC = [...rows(zt, ZR - R, 6, S.tail), ...wheel(ZR), ...rows(ZR + R, zp - 0.022, 18, low), ...[1, 2, 3].map((i) => [zp - 0.022 + 0.022 * sin(i / 3 * PI / 2), low])], segC = [6, 3, 2, 3, 6, 1, 6]; let iC;
  const QC = rC.map(([z, lo]) => {
    const f = S.yf(z), h = S.hw(z), a = S.ny(z), v = S.yv(z), i = S.fi(z), y5 = f - 0.025, l = min(lo(z), y5 - 0.012), dd = min(0.05, (y5 - l) * 0.4), c = [[0, a, 0, 0.012], [h, a - dn(z), 0.08], [S.v1(z), v, 0.07], [i, v + 0.008, 0.06], [i + 0.045, max(v + 0.012, f - 0.02), 0.05, 0.014], [S.X(y5, z), y5, 0.06], [S.X(y5 - dd, z), y5 - dd, 0], [S.X(l, z), l, 0]]; iC = iC || start(c, segC, 3);
    const lip = z > zp - 0.022 ? 1 - sqrt(max(0, 1 - pow((z - zp + 0.022) / 0.022, 2))) : 0, q = wall(section(c, segC), iC[6], z); return q.map(([p, b], k) => [p, b - (k > iC[1] + 2 && k < iC[5] ? lip * 0.02 : 0), z]); });
  const csC = iC[5] + 1, gC = gapped(QC), valley = (p) => { const z = p[2], H = max(S.ny(z), S.yf(z)); return 1 - 0.45 * ss(0.01, 0.26, H - p[1]) * ss(0.99, 0.8, abs(p[0])); };
  for (const s of [1, -1]) {
    const Q = flipX(QC, s), side = C.side(s); const N = skin(Q, (p, q, r, c, k) => sk(k ? side(p[2], p[1]) : C.top(p[2], p[0]), c < iC[2] && under(p) ? 0.1 : c <= csC ? valley(p) : archAO(p)), { flip: s < 0, seam: csC, cast: 1, gap: gC, hole: (r, c) => c < iC[1] + 1 && inTub(QC[r][c + 1]) && inTub(QC[r + 1][c + 1]) });
    skin(Q.map((r) => { const p = r[r.length - 1]; return [p, [p[0] - 0.024 * s, p[1], p[2]]]; }), (p) => sk(side(p[2], p[1]), 0.5), { flip: s < 0, gap: gC, hi: 1 });
    const ks = Q[0].map((_, k) => k), off = (k, d, z) => { const p = Q[0][k], q = N[k], l = hypot(q[0], q[1]) || 1; return [p[0] - q[0] / l * d, p[1] - q[1] / l * d, z]; }; const e1 = ks.map((k) => off(k, 0.016, zt - 0.002)); skin([ks.map((k) => Q[0][k]), e1], (p, q, r, c) => sk(c <= csC ? C.top(zt + 0.03, p[0]) : side(zt + 0.03, p[1]), 0.75), { flip: s > 0, hi: 1, seam: csC }); skin([e1, ks.map((k) => off(k, 0.022, zt + 0.06))], (p) => cc(p[0], p[1], 0.3), { flip: s > 0, hi: 1 }); // the tail edge has thickness
    { const w = ks.filter((k) => k > csC), g = [zt + 0.06, ZR - R + 0.01].map((z) => w.map((k) => { const v = max(Q[0][k][1], S.tail(z) + 0.004); return [s * (S.X(min(v, S.yf(z) - 0.03), z) - 0.028), min(v, S.yf(z) - 0.03), z]; })); skin(g, mt('#0b0c0d', 0.8, 0, 0.3), { to: [0, 0.6, zt + 0.1], hi: 1 }); }
  }
  const topC = QC.map((r) => r.slice(0, iC[6] + 1)), deck = (x, z) => drop(topC, abs(x), z);

  /* wheel housings: dark tubs behind the arches */
  for (const s of [1, -1]) for (const zc of [ZF, ZR]) {
    const r = R + 0.004, xi = wx - ww / 2 - 0.03, P = zc > 0 ? [[zc + r, S.floor]] : []; for (let i = zc > 0 ? 0 : 3; i <= 18; i++) { const a = i / 18 * PI; P.push([zc > 0 ? zc + r * cos(a) : zc - r * cos(a), wr + r * sin(a)]); } P.push([zc > 0 ? zc - r : zc + r, S.floor]);
    const xh = (z) => max(xi, zc > 0 ? S.xi(z) + 0.046 : S.fi(z) + 0.05); skin(P.map(([z, b]) => [[s * (S.X(b, z) - 0.02), b, z], [s * xh(z), b, z]]), (p) => mt('#0b0b0c', 0.95, 0, abs(p[0]) > wx ? 0.5 : 0.16), { to: [s * wx, wr, zc], hi: 2 }); skin(P.map(([z, b]) => [[s * xh(z), b, z], [s * xh(zc), wr, zc]]), mt('#0a0a0b', 0.95, 0, 0.16), { to: [s * 2, wr, zc] });
  }

  /* cabin: painted shell with windows, dark lining, glass */
  const zq = cf - 0.58, rD = [...rows(ct, zq, 21), ...[...Array(12)].map((_, i) => [zq + 0.58 * sin((i + 1) / 12.3 * PI / 2)])], segD = [6, 7], iD = start([[0], [0, 0, 1], [0]], segD, 5), csD = iD[1] + 2, cabQ = (z) => { const c = S.can(z); return section([[0, c.yt, 0, 0.01], [c.rw, c.ys, 0.13, 0.016], [c.bw, c.yb, 0]], segD, 5); }, QD = rD.map(([z]) => cabQ(z).map(([a, b]) => [a, b, z]));
  const inset = (Q, N, d) => Q.map((r, i) => r.map((p, c) => { const q = N[i * r.length + c]; return [p[0] - q[0] * d, p[1] - q[1] * d, p[2] - q[2] * d]; }));
  for (const s of [1, -1]) {
    const Q = flipX(QD, s), can = C.can(s), foot = (p) => lerp(0.35, 1, ss(-0.02, 0.07, p[1] - S.ny(p[2]) + 0.02)), e = (p, q, r, c, k) => sk(k ? can(p[2], p[1]) : C.top(p[2], p[0]), foot(p)), N = skin(Q, e, { flip: s < 0, seam: csD, cast: 1 });
    const k0 = rD.findIndex(([z]) => z > cb + 0.02), k1 = rD.findIndex(([z]) => z > zpk - 0.3); { const Qi = inset(Q, N, 0.012).slice(k0), Ni = normals(Qi, s > 0); bags[0].grid(Qi, Ni, (p, q, r, c, k) => { const v = e(p, q, r, c, k); v[2] = 0.3; v[7] = 0; return v; }, pick(Qi, Ni, 0, 1), pick(Qi, Ni, 1, 1, (c) => c === csD), s > 0, { seam: csD }); } // rough 0 = the inner side, plain dark
    const Gq = inset(Q, N, 0.003).slice(k1), Ng = normals(Gq, s < 0); glass.grid(Gq, Ng, e, pick(Gq, Ng, 0, 0), pick(Gq, Ng, 1, 0, (c) => c === csD), s < 0, { seam: csD });
  }
  { const z = []; for (let i = 0; i <= 8; i++) z.push(lerp(cb + 0.12, cf - 0.07, i / 8)); skin(z.map((q) => { const w = max(0.03, S.bw(q) - 0.022), h = S.ny(q) - 0.02; return [[-w, h, q], [-w * 0.96, 0.24, q], [0, 0.22, q], [w * 0.96, 0.24, q], [w, h, q]]; }), DK, { to: [0, 0.9, 0.1], hi: 0 }); } // floor of the cockpit
  const roofAt = (z) => S.can(z).yt, canAt = (x, z, d = 0) => { const Q = cabQ(z); for (let i = 0; i < Q.length - 1; i++) if (Q[i + 1][0] >= abs(x)) return [x, lerp(Q[i][1], Q[i + 1][1], (abs(x) - Q[i][0]) / max(1e-6, Q[i + 1][0] - Q[i][0])) + d, z]; return [x, S.can(z).yb, z]; };

  /* inside: dashboard, wheel, seat, driver, cage. Only the nearest car has it */
  const A0 = bags[0], add = (g, e, mir) => A0.add(g, e, mir), zD = cf - 0.53, dx = -0.05, hy = ch - 0.215, hz = zD - 0.42, sy = hy - 0.2; pod([[zD + 0.3, 0.2, 0.4, S.ny(zD + 0.3) - 0.03], [zD + 0.14, 0.3, 0.4, S.ny(zD + 0.14) + 0.05], [zD + 0.02, 0.34, 0.42, S.ny(zD) + 0.075], [zD - 0.02, 0.335, 0.44, S.ny(zD) + 0.055]], mt('#15161a', 0.85, 0, 0.7), 0, 0, 0, 14, 4);
  add(box(0.16, 0.085, 0.012, dx, sy + 0.055, zD - 0.115, 0.42), mt('#1a1b1f', 0.5, 0.1, 0.8)); add(box(0.085, 0.045, 0.004, dx, sy + 0.064, zD - 0.123, 0.42), mt('#7ec8ff', 0.2, 0, 1)); add(box(0.034, 0.11, 0.034, dx + 0.098, sy + 0.055, zD - 0.115, 0.42), mt('#0d0e10', 0.8, 0, 0.8)); add(box(0.034, 0.11, 0.034, dx - 0.098, sy + 0.055, zD - 0.115, 0.42), mt('#0d0e10', 0.8, 0, 0.8));
  pod([[hz - 0.13, 0.17, 0.26, hy + 0.06, dx], [hz - 0.09, 0.185, 0.26, hy + 0.08, dx], [hz - 0.05, 0.18, 0.26, hy + 0.05, dx]], mt('#17181b', 0.75, 0, 0.55), 0, 0, 0, 12, 3.6); // seat
  pod([[hz - 0.06, 0.13, 0.3, sy + 0.1, dx], [hz, 0.205, 0.3, sy + 0.075, dx], [hz + 0.07, 0.2, 0.3, sy + 0.02, dx], [hz + 0.16, 0.16, 0.28, sy - 0.1, dx], [hz + 0.42, 0.15, 0.26, sy - 0.2, dx]], (p) => abs(abs(p[0] - dx) - 0.085) < 0.03 && p[2] > hz - 0.01 ? mt('#c33a1e', 0.8, 0, 0.9) : mt('#23272f', 0.9, 0, 0.8), 0, 0, 0, 16, 2.5);
  for (const s of [1, -1]) { add(tube([[dx + s * 0.185, sy + 0.03, hz + 0.01], [dx + s * 0.215, sy - 0.06, hz + 0.16], [dx + s * 0.15, sy + 0.005, zD - 0.19], [dx + s * 0.105, sy + 0.045, zD - 0.14]], 0.036, 6, 6), mt('#23272f', 0.9, 0, 0.8)); add(ball(0.036, dx + s * 0.1, sy + 0.05, zD - 0.135, 0.9, 1.2, 1, 7, 5), mt('#c33a1e', 0.8, 0, 0.8)); }
  { const sec = (r, a0, a1, t0, t1, w, h) => new T.SphereGeometry(r, w, h, a0, a1, t0, t1).scale(0.92, 1, 1.12).translate(dx, hy, hz), F = PI / 2; add(sec(0.128, 0, TAU, 0, PI * 0.82, 16, 9), mt('#e9ebed', 0.2, 0, 0.95)); add(sec(0.1305, F - 1.25, 2.5, PI * 0.36, PI * 0.23, 12, 3), mt('#07090c', 0.05, 0.3, 1)); add(sec(0.1295, F - 1.5, 3, PI * 0.315, PI * 0.04, 12, 1), [0, 0, 1, TRIM, 1, 1, 1, 0.25, 0]); add(sec(0.1292, F - 0.3, 0.6, PI * 0.02, PI * 0.29, 3, 5), [0, 0, 1, BODY, 1, 1, 1, 0.25, 0]); add(ball(0.13, dx, hy - 0.055, hz + 0.022, 0.84, 0.56, 1.1, 10, 6), mt('#d9dbdd', 0.25, 0, 0.8)); }
  { const zh = zpk - 0.24, cg = mt('#7c8188', 0.45, 0.35, 0.6), h = S.can(zh), f = S.can(S.zAt), l = S.can(S.zAb - 0.06), w0 = h.rw - 0.02, w1 = f.rw - 0.025, w2 = l.bw - 0.05; add(tube([[h.bw - 0.075, h.yb + 0.1, zh], [w0, h.ys - 0.05, zh], [w0 * 0.7, h.yt - 0.045, zh], [0, h.yt - 0.04, zh], [-w0 * 0.7, h.yt - 0.045, zh], [-w0, h.ys - 0.05, zh], [-h.bw + 0.075, h.yb + 0.1, zh]], 0.017, 16, 5), cg); add(tube([[w0 * 0.9, h.ys - 0.03, zh], [w1, f.ys - 0.03, S.zAt - 0.03], [lerp(w1, w2, 0.5), lerp(f.ys, l.yb, 0.5) + 0.01, lerp(S.zAt, S.zAb, 0.5) - 0.045], [w2, l.yb + 0.02, S.zAb - 0.07]], 0.015, 10, 5), cg, 1); add(tube([[w0 * 0.8, h.ys - 0.04, zh - 0.01], [-h.bw + 0.09, h.yb, zh - 0.02]], 0.014, 1, 5), cg); skin([-0.42, -0.2, 0.2, 0.42].map((a) => { const w = S.bw(zh - 0.12) - 0.03, q = cl(a, -w, w); return [[q, 0.24, zh - 0.12], [q, abs(a) > 0.3 ? h.yb + 0.12 : h.ys - 0.03, zh - 0.12]]; }), mt('#0e0f11', 0.8, 0, 0.4), { to: [0, 0.7, 2], hi: 0 }); }

  /* roof scoop, fin, aerial, wiper */
  { const z0 = zpk - 0.04, z1 = max(ct + 0.1, z0 - 0.62), k = 14, Q = []; for (let i = 0; i <= 10; i++) { const u = i / 10, z = lerp(z0, z1, u), w = lerp(0.105, 0.03, ss(0.1, 1, u)), h = lerp(0.078, 0.012, ss(0.25, 1, u)), b = roofAt(z) - 0.02 - (u > 0.8 ? 0.01 : 0); Q.push([...Array(k + 1)].map((_, j) => { const a = j / k * PI, c = cos(a), e = sin(a); return [sign(c) * pow(abs(c), 0.6) * w, b + pow(e, 0.6) * (h + 0.02), z]; })); }
    skin(Q, (p) => sk(C.top(p[2], p[0]), lerp(0.55, 1, ss(-0.01, 0.03, p[1] - roofAt(p[2])))), { to: [0, 3, z0 - 0.3], hi: 2 }); const f = Q[0], g = f.map(([a, b]) => [a * 0.85, lerp(roofAt(z0), b, 0.84), z0 + 0.004]), d = g.map(([a, b]) => [a * 0.8, b - 0.012, z0 - 0.12]); skin([f, g], carbon(0.8), { to: [0, ch, z0 + 3], hi: 1 }); skin([g, d], (p) => mt('#050506', 0.9, 0, p[2] > z0 - 0.05 ? 0.4 : 0.05), { to: [0, roofAt(z0) + 0.03, z0 - 0.08], hi: 0 }); on(0, 2, (B, l) => B.add(plate(thin(g, TOL[l] * 0.7).concat([[-0.08, roofAt(z0) - 0.02], [0.08, roofAt(z0) - 0.02]]), 0.004, [1, 0, 0], [0, 1, 0], [0, 0, l ? z0 + 0.002 : z0 - 0.1], 0), mt('#040405', 0.95, 0, 0.12)));
    add(cyl(0.0045, 0.17, 0.09, roofAt(zpk + 0.12) + 0.08, zpk + 0.12, 'y', 5, 0.002), BLK); }
  { const [f0, f1] = S.finZ, uvF = (p, q) => abs(q[0]) > 0.5 ? sk(C.fin(p[2], p[1], q[0] > 0 ? 1 : -1)) : sk(C.fin(cl(p[2], f0 + 0.03, f1 - 0.03), min(p[1], S.finY - 0.03))); let P;
    if (m.fin === 'fin') { const b = []; for (let i = 0; i <= 10; i++) { const z = lerp(f0, f1, i / 10); b.push([z, max(S.ny(z), z > ct ? roofAt(z) : 0) - 0.03, 0]); } P = round_([...b, [f1 - 0.06, roofAt(f1 - 0.06) + 0.03, 0.05], [f1 - 0.34, max(ch - 0.02, roofAt(f1 - 0.34) + 0.05), 0.24], [f0 + 0.1, S.finY, 0.07], [f0, S.finY - 0.16, 0.07]], 0.03); cut(P, 0.018, 0, uvF, 0, 3); cast.add(upright(thin(P, 0.03), 0.01, 0, 0), DK); }
    else { const x = S.fi(ZR) + 0.065, b = []; for (let i = 0; i <= 8; i++) { const z = lerp(f0, f1, i / 8); b.push([z, S.yf(z) - 0.03, 0]); } P = round_([...b, [f1 - 0.28, S.yf(f1 - 0.28) + 0.035, 0.2], [f0 + 0.16, S.finY, 0.06], [f0 + 0.03, S.finY - 0.02, 0.04]], 0.03); cut(P, 0.016, x, uvF, 0, 3, 1); cast.add(upright(thin(P, 0.03), 0.01, x, 0), DK, 1); } }
  { const a = [0.03, cf - 0.11], b = [-0.13, cf - 0.4], p = (u, d) => canAt(lerp(a[0], b[0], u), lerp(a[1], b[1], u), d); add(tube([0, 0.25, 0.5, 0.75, 1].map((u) => p(u, 0.014)), 0.006, 8, 4), mt('#060607', 0.7)); }

  /* carbon underneath: splitter, floor, diffuser */
  const fl = S.floor, zs = (x) => n + 0.045 - 0.19 * pow(abs(x) / 0.94, 2.6), hwS = wx + ww / 2 - 0.03, sp = []; for (let i = -10; i <= 10; i++) sp.push([i / 10 * hwS, zs(i / 10 * hwS)]);
  cut([...sp, [hwS, ZF + R + 0.01], [wx - ww / 2 - 0.05, ZF + R - 0.02], [-wx + ww / 2 + 0.05, ZF + R - 0.02], [-hwS, ZF + R + 0.01]], 0.02, fl, (p, q) => q[1] > 0.6 ? cc(p[0], p[2], lerp(abs(p[0]) < m.nose * 1.05 ? 0.2 : 0.3, 0.55, ss(-0.16, 0.0, p[2] - zs(p[0]) + 0.03))) : carbon(0.8)(p, q), 0, 3, 0, 0); cast.add(level(thin(sp, 0.03).concat([[hwS, ZF], [-hwS, ZF]]), 0.02, fl, 0), DK);
  const wi = wx - ww / 2 - 0.05, fw = 0.94, FL = [[wi, ZF + 0.36], [wi, 0.95], [fw, 0.9], [fw + 0.005, 0], [fw + 0.01, -0.86], [wi, -0.91], [wi, t + 0.42], [-wi, t + 0.42], [-wi, -0.91], [-fw - 0.01, -0.86], [-fw - 0.005, 0], [-fw, 0.9], [-wi, 0.95], [-wi, ZF + 0.36]]; cut(FL, 0.018, fl - 0.001, (p) => cc(p[0], p[2], abs(p[0]) > 0.86 ? 0.9 : 0.4), 0, 3, 0, 0); cast.add(level(FL, 0.018, fl, 0), DK);
  const trimUV = () => sk(C.ep(wz - 0.27, wh + 0.1), 0.95), sheet = (Q, d, e, o) => { const N = normals(Q), B = inset(Q, N, d), nr = Q.length - 1, nc = Q[0].length - 1; for (const s of [1, -1]) { const f = (W) => flipX(W, s); skin(f(Q), e, { ...o, flip: s < 0 }); skin(f(B), e, { ...o, flip: s > 0 }); skin(f([Q[0], B[0]]), e, { ...o, flip: s > 0 }); skin(f([Q[nr], B[nr]]), e, { ...o, flip: s < 0 }); skin(f([Q.map((r) => r[nc]), B.map((r) => r[nc])]), e, { ...o, flip: s > 0 }); } }; // thin curved plate on both sides of the car
  for (const [a, b, h] of [[0.0, 0.27, 0.05], [0.055, 0.385, 0.05]]) { const Q = []; for (let i = 0; i <= 8; i++) { const u = i / 8, z = lerp(zfn - 0.1 - a, ZF + R + 0.04, u), v = lerp(b - 0.045, b + 0.045, u * u) + y, x = S.X(v, z), zz = warpA(x, z), w = h * ss(0, 0.35, u) * (1 - 0.25 * u); Q.push([[x - 0.02, v - 0.004, zz], [x + w * 0.5, v, zz], [x + w, v + 0.012, zz]]); } sheet(Q.reverse(), 0.007, carbon(0.95), { hi: 0 }); } // dive planes
  cut(round_([[ZF + R + 0.05, fl], [n - 0.15, fl], [n - 0.16, fl + 0.06], [n - 0.3, fl + 0.105], [ZF + R + 0.05, fl + 0.085]], 0.02), 0.014, hwS + 0.004, trimUV, 0, 2, 1); { const x0 = m.nose - 0.02, x1 = wx - 0.19; add(box(x1 - x0, 0.012, 0.13, (x0 + x1) / 2, 0.255 + y, n - 0.38, 0.28), carbon(0.8), 1); }
  { const z0 = -1.62, zd = [0, 0.2, 0.45, 0.72, 1].map((u) => [lerp(z0, t + 0.035, u), lerp(fl + 0.004, fl + 0.185, pow(u, 1.25))]).reverse(), Q = zd.map(([z, b]) => [0, 0.32, 0.64].map((x) => [x, b, z])); sheet(Q, 0.012, (p) => cc(p[0], p[2], lerp(0.1, 0.22, ss(t + 0.18, t + 0.05, p[2]))), { hi: 2 }); on(0, 2, (B, l) => B.add(box(1.27, 0.016 + l * 0.006, 0.02, 0, zd[0][1] - 0.004, t + 0.035), [...trimUV().slice(0, 2), 0.9, SHEET, 1, 1, 1, 0.4, 0])); const fin = (x, o) => { const P = [[z0, fl - 0.008], ...(o ? [[t + 0.16, fl - 0.01], [t + 0.02, fl + 0.05], [t + 0.015, fl + 0.2]] : [[t + 0.42, fl - 0.004], [t + 0.08, fl + 0.088], [t + 0.06, fl + 0.165]]), ...zd.map(([z, b]) => [z, b + (o ? 0.016 : -0.002)]).slice(o ? 0 : 1, 4)]; cut(P, 0.01, x, carbon(0.8), 0, o ? 2 : 1, 1); }; fin(0.13); fin(0.3); fin(0.47); fin(0.645, 1); on(3, 3, (B) => B.add(box(1.28, 0.2, 0.4, 0, fl + 0.1, t + 0.17), cc(0, 0, 0.5))); cast.add(box(1.28, 0.2, 0.5, 0, fl + 0.12, t + 0.22), DK); }

  /* rear wing with end plates on swan necks */
  const foil = (z0, z1, y0, y1, cam, th, hw, e1, e2) => { const c = hypot(z1 - z0, y1 - y0), U = [0, 0.012, 0.05, 0.12, 0.25, 0.42, 0.62, 0.82, 1], xs = [-1, -0.62, -0.25, 0, 0.25, 0.62, 1], pt = (u, k, x) => { const w = 5 * th * (0.2969 * sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4) * c, h = lerp(y0, y1, u) - cam * 4 * u * (1 - u) + 0.012 * (1 - x * x); return [x * hw, h + w * k, lerp(z0, z1, u) - 0.02 * x * x]; }; skin(U.map((u) => xs.map((x) => pt(u, 1, x))), e1, { to: [0, 9, 0] }); skin(U.map((u) => xs.map((x) => pt(u, -1, x))), e2, { to: [0, -9, 0] }); };
  const hw = wwd / 2 - 0.004; foil(wz + wd * 0.52, wz - wd * 0.2, wh + 0.002, wh + 0.04, 0.018, 0.12, hw, (p) => sk(C.wing(p[0], p[2])), carbon(0.6)); foil(wz - wd * 0.17, wz - wd * 0.47, wh + 0.055, wh + 0.115, 0.012, 0.11, hw, (p) => sk(C.wing(p[0], p[2])), (p) => sk(C.wing(p[0], min(p[2], wz - wd * 0.2)), 0.9)); cast.add(box(hw * 2, 0.012, wd * 0.95, 0, wh + 0.045, wz, 0.12), DK); on(0, 3, (B, l) => B.add(box(hw * 2, 0.026, 0.006 + l * 0.004, 0, wh + 0.13, wz - wd * 0.47), sk(C.wing(0, wz - wd * 0.3))));
  { const h = wd / 2, P = round_([[wz + h + 0.06, wh - 0.05], [wz + h + 0.03, wh + 0.06], [wz - h - 0.05, wh + 0.135], [wz - h - 0.07, wh + 0.05], [wz - h - 0.02, wh - 0.14], [wz - h * 0.3, wh - 0.21], [wz + h * 0.65, wh - 0.21], [wz + h + 0.04, wh - 0.14]], 0.035); cut(P, 0.016, wwd / 2, (p, q) => abs(q[0]) > 0.5 ? sk(C.ep(p[2], p[1], q[0] > 0 ? 1 : -1)) : trimUV(p), 0, 3, 1); cast.add(upright(thin(P, 0.03), 0.008, wwd / 2, 0), DK, 1); }
  { const x = m.fin === 'fin' ? 0.29 : 0.24, zb = wz + wd * 0.52, b = (deck(x, zb + 0.12) || S.ny(zb)) - 0.02, g = new T.CatmullRomCurve3([[zb + 0.13, b, 0], [zb + 0.115, lerp(b, wh, 0.45), 0], [zb + 0.08, wh + 0.012, 0], [zb + 0.02, wh + 0.062, 0], [zb - 0.07, wh + 0.062, 0], [zb - wd * 0.42, wh + 0.03, 0]].map(V3), false, 'centripetal').getPoints(13).map((p) => [p.x, p.y]); cut(strip(g, (u) => lerp(0.085, 0.034, ss(0, 0.5, u))), 0.012, x, carbon(0.95), 0, 2, 1); }

  /* louvres and what lies behind them */
  const blade = (p, Q, tilt, w) => { const xs = p.map((q) => q[0]), z = p.map((q) => q[1]), a = min(...xs), b = max(...xs), c = (min(...z) + max(...z)) / 2, h = drop(Q, (a + b) / 2, c); if (h !== null) add(box(b - a + 0.004, 0.0045, w, (a + b) / 2, h, c, tilt), carbon(0.9), 1); }; O.fl.forEach((p) => blade(p, topA, 0.35, 0.034)); O.rl.forEach((p) => blade(p, topC, 0.3, 0.042)); O.ev.forEach((p) => blade(p, topC, 0.32, 0.034));
  /* side intakes: tunnel, vane and radiator */
  { const a = S.hw(zp) + 0.005, b = S.xi(zp) + 0.004, c = S.yv(zp) - 0.018, z1 = zp - 0.26; for (const s of [1, -1]) { const g = (p) => mt('#0c0d0e', 0.8, 0, p[2] > zp - 0.04 ? 0.55 : 0.12); skin([[[s * a, c, zp - 0.004], [s * b, c, zp - 0.004]], [[s * a, c - 0.05, z1], [s * b, c - 0.05, z1]]], g, { to: [s * 0.65, 0.3, zp], hi: 0 }); skin([[[s * b, c, zp - 0.004], [s * b, fl, zp - 0.004]], [[s * b, c - 0.05, z1], [s * b, fl, z1]]], g, { to: [s * 0.65, 0.3, zp], hi: 0 }); skin([[[s * a, c, z1], [s * b, c, z1]], [[s * a, fl, z1], [s * b, fl, z1]]], mt('#1a1b1d', 0.6, 0.4, 0.35), { to: [s * 0.65, 0.3, 9], hi: 0 }); skin([[[s * a, c, zp - 0.03], [s * b, c, zp - 0.03]], [[s * a, fl, zp - 0.03], [s * b, fl, zp - 0.03]]], mt('#040404', 0.9, 0, 0.1), { to: [s * 0.65, 0.3, 9], lo: 1 }); } for (const k of [0.3, 0.6]) add(level([[a, zp - 0.02], [b, zp - 0.02], [b, z1 + 0.02], [a, z1 + 0.02]], 0.008, lerp(fl, c, k), 0.002), carbon(0.5), 1); }
  for (const z of [ZF + 0.13, ZF - 0.12]) for (const h of [0.27, 0.42]) add(tube([[S.hw(z) - 0.02, h + y + 0.015, z + (h > 0.3 ? -0.02 : 0)], [S.xi(z) + 0.02, h + y, ZF]], 0.011, 1, 5), mt('#131416', 0.4, 0.2, 0.7), 1); // wishbones in the channel

  /* tail: one dark panel across the whole width, lamps along the edge of the bodywork, exhausts, crash structure */
  { const E = QC[0].slice(0, iC[5] + 1), topAt = (x) => { x = abs(x); for (let i = 0; i < E.length - 1; i++) if (E[i + 1][0] >= x) return lerp(E[i][1], E[i + 1][1], (x - E[i][0]) / max(1e-6, E[i + 1][0] - E[i][0])); return E[E.length - 1][1]; }, xo = S.X(0.6 + y, zt) - 0.018, r0 = S.fi(zt), zg = zt + 0.045, bot = (x) => lerp(0.31, 0.47, ss(r0 - 0.02, r0 + 0.06, abs(x))) + y;
    const xs = [...new Set([...E.map((p) => p[0]).filter((x) => x < xo - 0.01), xo])], P = [...xs.map((x) => -x).reverse(), ...xs.slice(1)]; skin(P.map((x) => { const a = min(topAt(x), abs(x) > xo - 0.01 ? topAt(xo - 0.03) - 0.03 : 9) - 0.012, b = bot(x); return [[x, a, zg], [x, lerp(a, b, 0.5), zg + 0.008], [x, b, zg + 0.02]]; }), (p) => { const u = abs(p[0]) > r0 + 0.02 ? 1 : 0; return u ? [0, 0, 0.9, PLAIN, ...lin('#070809'), 0.1, 0] : cc(p[0], p[1], 0.45); }, { to: [0, 0.5, -9] });
    const LW = [1, 1.25, 2, 3.4], band_ = (path, w, kind, o = {}) => { for (const s of o.one ? [1] : [1, -1]) for (let l = o.lo || 0; l <= (o.hi === undefined ? 3 : o.hi); l++) { const h = w * LW[l], z0 = zg - 0.01 - l * 0.004, n1 = path.length, Q = path.map((p, i) => { const q = path[min(i + 1, n1 - 1)], r = path[max(i - 1, 0)], tx = q[0] - r[0], ty = q[1] - r[1], len = hypot(tx, ty) || 1, nx = -ty / len, ny = tx / len; return [[-1, 0.004], [-0.6, -0.005], [0.6, -0.005], [1, 0.004]].map(([k, zz]) => [s * (p[0] + nx * h * k), p[1] + ny * h * k, z0 + zz]); }); skin(Q, [0, 0, 1, kind, 1, 0.012, 0.006, 0.2, 0], { lo: l, hi: l, to: [0, 0.5, -9] }); } };
    const a = r0 + 0.075, b = xo - 0.035, h = S.yf(zt) - 0.05, l = h - 0.19, w = b - a, ed = []; for (let i = 0; i <= 18; i++) { const x = i / 18 * (r0 + 0.02); ed.push([x, topAt(x) - 0.036]); }
    if (m.bar === 'line') { band_(round_([...ed, [a - 0.005, h], [b - 0.04, h - 0.004], [b, h - 0.05], [b, l + 0.02]].map((p, i, A) => [...p, i === 0 || i === A.length - 1 ? 0 : i > ed.length - 2 ? 0.03 : 0]), 0, 3), 0.0075, TAIL); band_(round_([[a + 0.02, h - 0.04, 0], [b - 0.07, h - 0.044, 0.03], [b - 0.035, h - 0.075, 0.03], [b - 0.035, l + 0.03, 0]], 0, 3), 0.009, BRAKE); }
    else if (m.bar === 'rings') { for (const u of [0.24, 0.74]) { const cx = a + w * u, cy_ = (h + l) / 2 + 0.018, q = []; for (let i = 0; i <= 20; i++) { const k = i / 20 * TAU; q.push([cx + cos(k) * 0.058, cy_ + sin(k) * 0.058]); } band_(q, 0.0085, TAIL); on(0, 3, (B, l) => { const g = new T.CircleGeometry(0.03, [14, 10, 6, 4][l]).rotateY(PI).translate(cx, cy_, zg - 0.012 - l * 0.004); B.add(g, [0, 0, 1, BRAKE, 1, 0.012, 0.006, 0.2, 0], 1); }); } band_(ed, 0.0055, TAIL); }
    else { for (const u of [0.02, 0.3, 0.58]) band_([[a + w * u, h - 0.01], [a + w * (u + 0.24), (h + l) / 2 + 0.018], [a + w * u, l + 0.045]], 0.0095, u === 0.3 ? BRAKE : TAIL); band_(ed, 0.0055, TAIL); }
    pod([[zg + 0.05, 0.115, 0.29 + y, 0.47 + y], [zt - 0.01, 0.085, 0.32 + y, 0.44 + y], [t - 0.035, 0.07, 0.335 + y, 0.425 + y]], carbon(0.8), 0, 1, 0, 14, 4.5); on(0, 2, (B, l) => B.add(box(0.1, l > 1 ? 0.075 : 0.05, 0.01, 0, 0.38 + y, l > 1 ? zt - 0.02 : t - 0.038), [0, 0, 1, BRAKE, 1, 0.012, 0.006, 0.2, 0])); // rain and brake light in the middle
    on(0, 1, (B, l) => { for (const s of [1, -1]) { const k = l ? 9 : 16; B.add(cyl(0.043, 0.1, s * 0.235, 0.455 + y, zt + 0.0, 'z', k, 0.043, true), mt('#a9a39a', 0.25, 0.95, 0.9)); B.add(cyl(0.041, 0.004, s * 0.235, 0.455 + y, zt - 0.03, 'z', k), mt('#030303', 1, 0, 0.1)); if (!l) B.add(new T.TorusGeometry(0.0415, 0.004, 5, 16).translate(s * 0.235, 0.455 + y, zt - 0.05), mt('#b08a55', 0.25, 0.95, 0.9)); } });
    for (let i = 0; i < 3; i++) add(box(0.84 - i * 0.03, 0.008, 0.02, 0, 0.35 + y + i * 0.05, zg + 0.002, 0.5), carbon(0.7)); const hook = (x, v, z) => add(new T.TorusGeometry(0.028, 0.0065, 5, 12).scale(1, 1.15, 1).rotateY(PI / 2).translate(x, v, z), mt('#c22014', 0.45, 0.2, 0.9)); hook(0.155, 0.36 + y, zt + 0.0); hook(m.nose * 0.55, 0.218 + y, n - 0.028); }

  /* head lamps: a dark bowl behind clear glass, projectors and a daytime strip */
  { const surf = (x, z) => drop(topA, x, z), D = [0, -0.055, -0.05], c = O.lampC, cy_ = surf(c[0], c[1]) || 0.6, P = O.lamp.map(([x, z]) => [x, (surf(x, z) || S.yf(z) - 0.02) - 0.001, z]), Q = [...P, P[0]], G = Q.map((p) => [lerp(p[0], c[0], 0.08), p[1] + D[1], lerp(p[2], c[1], 0.08) + D[2]]), HL = [0, 0, 1, HEAD, 0.9, 0.96, 1, 0.1, 0]; for (const s of [1, -1]) { const F = (a) => a.map((p) => [p[0] * s, p[1], p[2]]); skin([F(Q), F(G)], (p, q, r) => mt('#1b1d21', 0.3, 0.4, r ? 0.4 : 0.9), { to: [c[0] * s, cy_, c[1]], hi: 0 }); const g = new T.ShapeGeometry(new T.Shape(G.slice(0, -1).map((p) => new T.Vector2(p[0], p[2])))), pp = g.attributes.position; for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), z = pp.getY(i); let b = 0, bd = 9; for (const e of G) { const d = hypot(e[0] - x, e[2] - z); if (d < bd) { bd = d; b = e[1]; } } pp.setXYZ(i, x * s, b, z); } const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 0.75, 0.66); if (s > 0) g.index.array.reverse(); add(g, mt('#121317', 0.35, 0.3, 0.5)); }
    for (const s of [1, -1]) { const i0 = QA.findIndex((r, i) => rA[i][0] > ZF + R + 0.06), LQ = flipX(QA, s).slice(i0, -3).map((r) => r.slice(iA[1], iA[3] + 1)), Nl = normals(LQ, s < 0); glass.grid(LQ, Nl, (p, q, r) => { const e = sk(C.top(sA[r + i0], p[0])); e[8] = 1; return e; }, pick(LQ, Nl, 0, 0), pick(LQ, Nl, 1, 0), s < 0, {}); } // metal 1 = clear lamp cover
    const nrm = (x, z) => { const e = 0.012, a = surf(x - e, z), b = surf(x + e, z), d = surf(x, z - e), f = surf(x, z + e); if (a === null || b === null || d === null || f === null) return [0, 0.8, 0.6]; const v = [-(b - a) / (2 * e), 1, -(f - d) / (2 * e)], l = hypot(...v); return v.map((q) => q / l); }, disc = (B, x, z, r, k, up) => { const h = surf(x, z), q = nrm(x, z); if (h === null) return; const g = new T.CircleGeometry(r, k).lookAt(V3(q)).translate(x + q[0] * up, h + q[1] * up, z + q[2] * up); B.add(g, HL, 1); };
    const eye = { slit: [[-0.085, 0.042, 0.019], [-0.02, 0.022, 0.019], [0.045, 0.0, 0.019]], pair: [[-0.06, 0.012, 0.034], [0.05, -0.022, 0.034]], blade: [[-0.005, 0.045, 0.021], [0.055, 0.0, 0.021], [0.1, -0.07, 0.021]] }[m.eyes]; for (const [a, b, r] of eye) { const x = c[0] + a, z = c[1] + b, h = (surf(x, z) || cy_) - 0.032; add(cyl(r * 1.22, 0.035, x, h, z - 0.012, 'z', 14, r * 1.22, true), mt('#c8ccd0', 0.18, 1, 0.9), 1); add(cyl(r * 1.2, 0.004, x, h, z - 0.02, 'z', 12), mt('#25272c', 0.25, 0.8, 0.8), 1); add(ball(r * 0.92, x, h, z - 0.012, 1, 1, 0.62, 9, 5), HL, 1); on(1, 2, (B, l) => disc(B, x, z, r * (l > 1 ? 1.25 : 1), l > 1 ? 4 : 8, 0.003 + l * 0.003)); } on(3, 3, (B) => disc(B, c[0], c[1], 0.075, 4, 0.02));
    const k = O.lamp, k0 = m.eyes === 'blade' ? 12 : 14, k1 = m.eyes === 'blade' ? 25 : 27, S2 = []; for (let i = k0; i <= k1; i++) { const q = k[i % k.length], x = lerp(q[0], c[0], 0.13), z = lerp(q[1], c[1], 0.13); S2.push([x, surf(x, z) || cy_, z]); } add(tube(S2.map((p) => [p[0], p[1] - 0.013, p[2]]), 0.0048, 12, 5), HL, 1); on(1, 2, (B, l) => B.add(tube(S2.map((p) => [p[0], p[1] + 0.002, p[2]]), l > 1 ? 0.009 : 0.006, l > 1 ? 3 : 7, 3), HL, 1));
    if (m.pod) { const z = n - 0.44, h = (drop(topB, 0.1, z) || 0.4) + 0.045; pod([[z + 0.03, 0.27, h - 0.04, h + 0.03], [z, 0.285, h - 0.045, h + 0.045], [z - 0.12, 0.25, h - 0.05, h + 0.03], [z - 0.2, 0.18, h - 0.05, h - 0.01]], mt('#0a0b0d', 0.3, 0.2, 0.9), 0, 2, 0, 16, 4); on(0, 3, (B, l) => { for (const x of [0.065, 0.195]) B.add(new T.CircleGeometry(0.034 + l * 0.003, [16, 10, 6, 4][l]).translate(x, h - 0.004, z + 0.035 + l * 0.004), HL, 1); }); } } // four extra lamps on the nose

  /* mirrors on short arms */
  { const mx = m.c[3] + 0.25, my = 0.8 + y, mz = 0.5, bx = S.bw(0.5) - 0.02, by = S.ny(0.5) + 0.02; pod([[mz + 0.075, 0.03, my - 0.012, my + 0.02, mx], [mz + 0.055, 0.066, my - 0.03, my + 0.034, mx], [mz + 0.0, 0.086, my - 0.04, my + 0.044, mx], [mz - 0.05, 0.088, my - 0.042, my + 0.045, mx]], (p) => sk(C.top(p[2] - 0.6, 0.72 * sign(p[0]))), 0, 2, 1, 14, 3.2); on(0, 1, (B) => B.add(box(0.155, 0.074, 0.003, mx, my + 0.0015, mz - 0.0515), mt('#cfd6dc', 0.03, 1, 1), 1)); on(0, 1, (B, l) => B.add(tube([[bx, by, 0.52], [lerp(bx, mx, 0.55), lerp(by, my, 0.62), 0.53], [mx - 0.03, my - 0.03, mz + 0.012]], 0.012, l ? 2 : 6, l ? 3 : 6), carbon(0.9), 1)); }

  /* start numbers: patches that lie on the bodywork, sheet position = -1..1 on the plate */
  { const PL = (u, v) => [u, v, 1, PLATE, 1, 1, 1, 0.35, 0], hN = 0.145, zN = 0.335, yN = 0.395 + y, zM = m.pod ? 1.33 : 1.42, hM = 0.105; for (const [l, up] of [[0, 0.0035], [1, 0.011], [2, 0.026], [3, 0.055]]) { for (const s of [1, -1]) skin([-1, -0.5, 0, 0.5, 1].map((v) => [-1, 0, 1].map((u) => { const z = zN - u * hN * s, b = yN + v * hN * 0.9; return [s * (S.X(b, z) + up), b, z]; })), (p, q, r, c) => PL(c - 1, r / 2 - 1), { to: [s * 9, 0.4, 0.3], lo: l, hi: l });
    skin([-1, -0.5, 0, 0.5, 1].map((v) => [-1, -0.5, 0, 0.5, 1].map((u) => { const z = zM + v * hM * 0.9, x = -u * hM; return [x, (drop(topB, abs(x), z) || S.ny(z)) + up, z]; })), (p, q, r, c) => PL(-(c / 2 - 1), -(r / 2 - 1)), { to: [0, 9, 1.4], lo: l, hi: l }); }
    const q0 = 0.115; for (const s of [1, -1]) for (const o of [1, -1]) skin([-1, 1].map((v) => [-1, 1].map((u) => [s * wwd / 2 + s * o * 0.0105, wh - 0.02 + v * q0 * 0.86, wz + 0.01 - u * q0 * s * o])), (p, q, r, c) => PL(c * 2 - 1, r * 2 - 1), { to: [s * wwd / 2 + s * o * 9, 1, wz] }); }

  /* wheels: built once with the outside at +x, the shader turns them. wheel 1 front left, 2 front right, 3 rear left, 4 rear right; + 4 = steers, but does not spin */
  { const h = ww / 2, r = wr, rr = r * 0.7, W = (w, f) => { for (const B of bags) B.w = w; f(w % 2 ? -1 : 1); for (const B of bags) B.w = 0; }, tn = (Q, s) => s > 0 ? Q : Q.map((q) => q.map((p) => [-p[0], p[1], -p[2]])), RUB = lin('#101113'), lathe = (P, n, e, s, o) => { const Q = []; for (let i = 0; i <= n; i++) { const a = i / n * TAU; Q.push(P.map(([x, q]) => [x, q * cos(a), q * sin(a)])); } skin(tn(Q, s), e, o); }, met = (c, a, b, ao = 1, kind = PLAIN) => mt(c, a, b, ao, kind), addW = (B, g, e, s) => B.add(s > 0 ? g : g.rotateY(PI), e);
    for (let w = 1; w <= 4; w++) W(w, (s) => {
      lathe([[-h + 0.012, rr], [-h, r - 0.055], [-h + 0.008, r - 0.022], [-h + 0.03, r - 0.005], [0, r], [h - 0.03, r - 0.005], [h - 0.008, r - 0.022], [h, r - 0.055], [h - 0.002, rr + 0.03], [h - 0.012, rr]], 40, (p, q) => [0, 0, 1, PLAIN, ...RUB, hypot(p[1], p[2]) > r - 0.02 ? 0.78 : 0.62, 0], s, { hi: 1 }); lathe([[-h + 0.006, r - 0.012], [h - 0.025, r - 0.002], [h - 0.002, r - 0.035], [h - 0.01, rr]], 10, [0, 0, 1, PLAIN, ...RUB, 0.7, 0], s, { lo: 2, hi: 2 }); lathe([[-h + 0.006, r - 0.012], [h - 0.006, r - 0.012], [h - 0.004, rr]], 8, [0, 0, 1, PLAIN, ...RUB, 0.7, 0], s, { lo: 3 });
      const x1 = h - 0.012; lathe([[x1, rr + 0.001], [x1 + 0.005, rr - 0.005], [x1 - 0.004, rr - 0.016]], 40, met('#ffffff', 0.28, 0.3, 1, BODY), s, { hi: 1 }); lathe([[x1 + 0.004, rr + 0.004], [x1, rr - 0.022]], 10, met('#ffffff', 0.28, 0.3, 1, BODY), s, { lo: 2, hi: 2 }); lathe([[x1 - 0.004, rr - 0.016], [x1 - 0.03, rr - 0.024], [-h + 0.03, rr - 0.03]], 32, (p, q, i, c) => met('#3a3d41', 0.4, 0.85, c < 2 ? 0.8 : 0.22), s, { hi: 1 });
      const spoke = (B, a, q0, q1, w0, w1, off0, off1, xa, xb, c = '#7b8087', d = 0.022, th = 0) => { const P = [[xa, q0, off0 - w0], [xa, q0, off0 + w0], [xb, q1, off1 + w1], [xb, q1, off1 - w1]], tr = ([X, Y, Z]) => [X, Y * cos(a) - Z * sin(a), Y * sin(a) + Z * cos(a)], F = [[tr(P[0]), tr(P[1])], [tr(P[3]), tr(P[2])]]; const e = met(c, 0.28, 0.9); const g = (Q, to) => { Q = tn(Q, s); const f = faces(Q, tn([[to]], s)[0][0]); B.grid(Q, normals(Q, f), e, [0, 1], [0, 1], f, {}); }; g(F, tr([9, (q0 + q1) / 2, 0])); if (th) for (const k of [0, 1]) g([[tr(P[k]), tr([P[k][0] - d, P[k][1], P[k][2]])], [tr(P[3 - k]), tr([P[3 - k][0] - d, P[3 - k][1], P[3 - k][2]])]], tr([xa, (q0 + q1) / 2, k ? 9 : -9])); };
      const q0 = 0.045, q1 = rr - 0.016, xa = h - 0.055, xb = x1 - 0.008; on(0, 2, (B, l) => {
        if (l === 2) { if (m.rim !== 'aero') for (let i = 0; i < 10; i++) spoke(B, i / 10 * TAU, q0, q1, 0.012, 0.016, 0, 0.015, xa, xb); } else if (m.rim === 'twin') for (let i = 0; i < 10; i++) for (const o of [-1, 1]) spoke(B, i / 10 * TAU, q0, q1, 0.007, 0.008, o * 0.008, o * 0.042, xa, xb, '#7b8087', 0.024, l === 0); else if (m.rim === 'five') for (let i = 0; i < 5; i++) { spoke(B, i / 5 * TAU, q0, q1 * 0.55, 0.02, 0.026, 0, 0, xa, xb - 0.012, '#8d9299', 0.03, l === 0); for (const o of [-1, 1]) spoke(B, i / 5 * TAU, q1 * 0.52, q1, 0.013, 0.015, o * 0.014, o * 0.062, xb - 0.013, xb, '#8d9299', 0.03, l === 0); }
        else if (m.rim === 'turbine') for (let i = 0; i < 14; i++) spoke(B, i / 14 * TAU, q0, q1, 0.007, 0.022, 0, 0.052, xa, xb, '#8a9097', 0.02, l === 0); else for (let i = 0; i < 6; i++) spoke(B, i / 6 * TAU, q1 * 0.28, q1 * 0.66, 0.02, 0.012, 0.0, 0.0, xb + 0.003, xb + 0.0062, '#050607', 0.0, 0); });
      if (m.rim === 'aero') { lathe([[xb, q1 + 0.004], [xb + 0.0035, q1 * 0.8]], 40, met('#17191c', 0.3, 0.5), s, { hi: 2 }); lathe([[xb + 0.0035, q1 * 0.8], [xb + 0.004, q1 * 0.7]], 40, met('#ffffff', 0.3, 0.3, 1, TRIM), s, { hi: 2 }); lathe([[xb + 0.004, q1 * 0.7], [xb - 0.004, 0.04], [xb - 0.012, 0.0005]], 40, met('#1d2024', 0.3, 0.6), s, { hi: 2 }); } else { const xd = h - 0.12; lathe([[xd, rr - 0.03], [xd, 0.085]], 32, met('#8f8b86', 0.36, 0.98, 0.7, DISC), s, { hi: 1 }); lathe([[xd + 0.004, 0.09], [xd + 0.012, 0.045], [xd + 0.012, 0.001]], 20, met('#1d1e20', 0.5, 0.5, 0.6), s, { hi: 1 }); lathe([[h - 0.085, rr - 0.012], [h - 0.09, 0.001]], 10, met('#17181a', 0.5, 0.5, 0.5), s, { lo: 2, hi: 2 }); }
      on(0, 1, (B, l) => addW(B, cyl(0.032, 0.03, h - 0.04, 0, 0, 'x', l ? 6 : 12, 0.026), met('#b3261b', 0.32, 0.6), s)); lathe([[h, rr], [h - 0.02, 0.001]], 8, met('#4a4d52', 0.4, 0.6, 0.6), s, { lo: 3 });
      for (const [v0, v1, tw, off] of [[0, 1, 0.8, 0], [1.2, 2, 0.62, PI / 2]]) for (const k of [0, 1]) { const [u, v, uw, uh] = LET, rm = lerp(rr + 0.03, r - 0.055, 0.52), hh = (v1 - v0) * 0.021, Q = []; for (let i = 0; i <= 10; i++) { const a = off + k * PI + (0.5 - i / 10) * tw; Q.push([-1, 1].map((b) => { const q = rm + b * hh; return [h + 0.0005 - 0.0012 * abs(b), q * cos(a), q * sin(a)]; })); } skin(tn(Q, s), (p, q, i, c) => [(u + uw * i / 10) / SZ, (v + uh * (c ? v0 : v1)) / SZ, 1, TYRE, ...RUB, 0.6, 0], { to: [s * 9, 0, 0], hi: 1 }); }
    });
    if (m.rim !== 'aero') for (let w = 1; w <= 4; w++) W(w + 4, () => { const s = w % 2 ? -1 : 1, xd = h - 0.12, Q = [], a0 = w < 3 ? 0.45 : 2.0, r0 = rr - 0.115, r1 = rr - 0.032; for (let i = 0; i <= 6; i++) { const a = lerp(a0, a0 + 1.1, i / 6); Q.push([[r0, xd - 0.04], [r0, xd + 0.045], [r1 - 0.012, xd + 0.05], [r1, xd + 0.04], [r1, xd - 0.04]].map(([q, x]) => [s * x, q * cos(a), q * sin(a)])); } skin(Q, mt('#a8741c', 0.38, 0.6, 0.95), { to: [s * 9, (r0 + r1) / 2 * cos(a0 + 0.55), (r0 + r1) / 2 * sin(a0 + 0.55)], hi: 0 }); }); // brake calipers
    for (const s of [1, -1]) for (const z of [ZF, ZR]) cast.add(cyl(wr * 0.97, ww * 0.9, s * wx, wr, z, 'x', 8), DK); }
  return { C, O, bags, glass, cast };
}

/* ---------- the shader ---------- */
const IGN = 'fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))', FADE = `if(vG!=0.){ float q=${IGN}; if(vG>0.?q<vG:q>=-vG) discard; }`; // vG > 0: that share is dissolved, vG < 0: only the share -vG is there (the other half of a change between two levels)
const VERT = `
attribute vec2 aU; attribute vec4 aC, aK, iA, iB, iC; uniform vec4 uW; varying vec3 vViewPosition; varying vec3 vN; varying vec3 vO; varying vec2 vU; varying vec4 vC; varying vec3 vK; flat varying float vKind; flat varying vec3 vBody, vTrim, vInk, vInk2, vUp; flat varying vec4 vI; flat varying float vG; invariant gl_Position;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
void main(){
  vec3 transformed=position, objectNormal=normal.xyz;
  if(aK.z>.5){ float w=mod(aK.z-1.,4.), sp=aK.z<4.5?iC.x:0., st=w<1.5?iC.y:0., c=cos(sp), s=sin(sp), d=cos(st), e=sin(st); mat3 M=mat3(d,0.,-e, e*s,c,d*s, e*c,-s,d*c); transformed=M*transformed+vec3(mod(w,2.)<.5?-uW.x:uW.x,uW.y,w<1.5?uW.z:uW.w); objectNormal=M*objectNormal; }
  vU=aU; vC=aC; vK=vec3(aK.x/255.,aK.w/255.,aK.z); vKind=aK.y; vBody=iA.rgb; vTrim=iB.rgb; vG=iB.w; vI=vec4(iA.w,iC.zw,0.); vInk=dot(iA.rgb,vec3(.3,.55,.15))>.42?vec3(.012):vec3(.82); vInk2=dot(iB.rgb,vec3(.3,.55,.15))>.3?vec3(.012):vec3(.82); vO=transformed;
  #include <defaultnormal_vertex>
  vN=transformedNormal; vUp=normalize((viewMatrix*instanceMatrix*vec4(0.,1.,0.,0.)).xyz);
  #include <project_vertex>
  vViewPosition=-mvPosition.xyz;
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;
const NOENV = `#ifndef USE_ENVMAP
vec3 getIBLIrradiance(const in vec3 n){ return vec3(.5); }
vec3 getIBLRadiance(const in vec3 v,const in vec3 n,const in float r){ return vec3(.2); }
#endif
`; // a scene without a picture of its surroundings still works
const FRAG = `
uniform sampler2D tL, tD, tN;
#ifdef BEST
uniform sampler2D tW, tF;
#endif
uniform vec4 uG; uniform vec4 uL; varying vec3 vViewPosition; varying vec3 vN; varying vec3 vO; varying vec2 vU; varying vec4 vC; varying vec3 vK; flat varying float vKind; flat varying vec3 vBody, vTrim, vInk, vInk2, vUp; flat varying vec4 vI; flat varying float vG;
#include <common>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
${NOENV}#include <fog_pars_fragment>
#include <lights_pars_begin>
struct Car { vec3 dif; vec3 spc; float a2; float coat; vec3 cn; };
void RE_Car(const in IncidentLight L, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 cN, const in Car m, inout ReflectedLight o){ // one lamp: matt, base shine, clear coat
  float nl=saturate(dot(N,L.direction)); vec3 I=L.color*nl, H=normalize(L.direction+V); float nh=saturate(dot(N,H)), lh=saturate(dot(L.direction,H)), k=.25/max(.1,lh*lh), d=nh*nh*(m.a2-1.)+1.; o.directDiffuse+=I*m.dif*RECIPROCAL_PI; o.directSpecular+=I*m.spc*(m.a2*RECIPROCAL_PI/(d*d)*k);
  float ch=saturate(dot(m.cn,H)), e=ch*ch*(.0014-1.)+1., f=1.-lh; o.indirectSpecular+=I*(m.coat*(.05+.95*f*f*f*f*f)*.0014*RECIPROCAL_PI/(e*e)*k);
}
#define RE_Direct RE_Car
#define RE_IndirectDiffuse(a,b,c,d,e,f,g)
#include <shadowmap_pars_fragment>
#ifdef BEST
vec3 bump(vec3 p,vec3 n,vec2 h){ vec3 x=dFdx(p),y=dFdy(p),a=cross(y,n),b=cross(n,x); float d=dot(x,a); vec3 g=sign(d)*(h.x*a+h.y*b); return normalize(abs(d)*n-g); }
#endif
void main(){
#ifndef SOLO
  ${FADE}
#endif
  float kind=vKind, ao=vK.y, rough=max(vC.w,.03), metal=vK.x, coat=0.; vec3 alb=vC.rgb*vC.rgb, em=vec3(0.), V=normalize(vViewPosition), normal=normalize(vN); Car material; material.cn=normal;
  bool sheet=kind<.5||kind==7.; vec2 ax=dFdx(vU), ay=dFdy(vU), no=vec2(mod(vI.x,10.),floor((vI.x+.5)/10.)); vec3 L=vec3(0.); vec2 D=vec2(1.,0.);
  if(sheet){ L=textureGrad(tL,vU,ax,ay).rgb; D=textureGrad(tD,vU,ax,ay).rg; }
#ifdef BEST
  vec4 f1=texture2D(tF,vO.zy*vec2(.9,1.3)+vO.x*.31); vec2 wu=(kind==1.?vU:vU*${(SZ / K).toFixed(4)})*46.; vec4 wv=texture2D(tW,wu);
#else
  vec4 f1=vec4(.5); vec4 wv=vec4(.5,.5,.6,.72);
#endif
  float carb=kind==1.?1.:0.;
  if(kind<.5){ // the painted skin
    if(vC.w<.01){ alb=vec3(.012); if(D.y>.5) discard; rough=.8; metal=0.; } else {
      vec3 r=vec3(L.r,L.r,L.r), a=mix(vBody,vTrim,r), b=mix(vInk,vInk2,r), c=mix(vec3(.02),vBody*.3,r), d=mix(vec3(.004),vec3(.82),r); float pane=smoothstep(.35,.65,D.y); carb=L.b*(1.-L.g)*(1.-L.r); float solid=max(L.g,carb);
      alb=mix(mix(a,b,L.g),mix(c,d,L.g),L.b); rough=mix(.36,.42,solid); metal=.5*(1.-solid); coat=mix(1.,.35,carb);
#ifdef BEST
      if(pane>.5) discard;
      float h=D.x; vec2 dh=vec2(textureGrad(tD,vU+ax,ax,ay).r-h,textureGrad(tD,vU+ay,ax,ay).r-h); normal=bump(-vViewPosition,normal,dh*.0035); material.cn=normal; vec3 an=abs(vO); vec2 fu=vO.xz*6.+vO.y*3.; normal=normalize(normal+(texture2D(tF,fu).rgr-.5)*.13*(1.-solid));
#else
      alb=mix(alb,vec3(.004),pane); metal*=1.-pane; coat=mix(coat,1.6,pane);
#endif
      float hy=vO.y-uG.z, low=smoothstep(.46,.1,hy), rub=(smoothstep(.02,-.05,vO.z-uG.x)*smoothstep(-.8,-.05,vO.z-uG.x)*smoothstep(.6,.18,hy)+smoothstep(.02,-.05,vO.z-uG.y)*smoothstep(.75,.28,hy))*(1.-pane), dn=smoothstep(.25,.75,f1.b), w=clamp(low*.55*dn+rub*(.25+.5*dn),0.,1.)*.62; // road dust low down, rubber behind the wheels
      alb=mix(alb,vec3(.075,.066,.055),w*.8); coat*=1.-w*.9; metal*=1.-w; rough=mix(rough,.85,w); alb*=mix(.1,1.,D.x); coat*=mix(.15,1.,D.x);
    }
  } else if(kind==3.){ // number plate
    vec2 w=abs(vU)-vec2(1.)+.24; float sd=length(max(w,0.))+min(max(w.x,w.y),0.)-.24, fw=length(vec2(ax.x,ay.x))+1e-5; if(sd>0.) discard; float g=textureGrad(tN,(no+.5+vU*vec2(.5,-.5)*.86)/10.,ax*vec2(.043,-.043),ay*vec2(.043,-.043)).r, rim=clamp(.5-(abs(sd+.1)-.028)/fw,0.,1.); alb=mix(vec3(.84),vec3(.012),max(g,rim)); coat=.8; rough=.4;
  } else if(kind==4.){ em=alb*uL.x; alb=vec3(.3); coat=1.; }
  else if(kind==5.){ em=alb*uL.y*(.8+vI.y*.7); alb=vec3(.1,.004,.003); coat=1.; }
  else if(kind==6.){ em=alb*uL.y*(.15+vI.y*1.05); alb=vec3(.12,.004,.003); coat=1.; }
  else if(kind==7.){ alb=mix(alb,vec3(.55),L.g); }
  else if(kind==8.) alb*=vBody;
  else if(kind==9.) em=vec3(1.,.09,.01)*vI.z*smoothstep(.0,.6,ao)*.9;
  else if(kind==10.){ alb*=vTrim; coat=1.; }
  if(carb>0.){ alb=mix(alb,mix(vec3(.004),vec3(.022),wv.b)*wv.a,kind==1.?1.:carb); coat=max(coat,.3*carb); rough=mix(rough,.36,carb);
#ifdef BEST
    vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition),q1p=cross(q1,normal),q0p=cross(normal,q0),tt=q1p*ax.x+q0p*ay.x,bb=q1p*ax.y+q0p*ay.y; float dt=max(dot(tt,tt),dot(bb,bb)); if(dt>0.) normal=normalize(normal+carb*.3*(tt*(wv.r*2.-1.)+bb*(wv.g*2.-1.))*inversesqrt(dt));
#endif
  }
  { float tip=smoothstep(.75,.2,dot(vUp,normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz)))*smoothstep(-.2,-.6,dot(normal,vUp)); ao=max(ao,.85*tip); alb+=tip*vec3(.016,.017,.019); } // rolling over: no road below that could keep the light away
  float nv=saturate(dot(normal,V)), nc=saturate(dot(material.cn,V)), up=dot(reflect(-V,material.cn),vUp), occ=smoothstep(.0,.75,ao)*mix(.3,1.,smoothstep(-.75,.1,up)); // near the road the paint mirrors the dark ground under the car
  material.dif=alb*(1.-metal)*smoothstep(.0,.5,ao+.12); material.spc=mix(vec3(.04),alb,metal)*smoothstep(.0,.5,ao); material.a2=rough*rough*rough*rough; material.coat=coat*step(.2,ao);
  ReflectedLight reflectedLight=ReflectedLight(vec3(0.),vec3(0.),vec3(0.),vec3(0.));
  #include <lights_fragment_begin>
  irradiance+=getIBLIrradiance(normal); vec3 col=reflectedLight.directDiffuse+irradiance*alb*(1.-metal)*RECIPROCAL_PI*ao;
  col+=alb*(1.-.6*metal)*ao*uL.z*(.3+.7*saturate(dot(normal,normalize(V+vUp*.7)))); // soft light from the camera's side: the paint keeps its colour in the shade and at night
  vec4 e0=rough*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a4=min(e0.x*e0.x,exp2(-9.28*nv))*e0.x+e0.y; vec2 ab=vec2(-1.04,1.04)*a4+e0.zw; vec3 F0=mix(vec3(.04),alb,metal); // base shine
  float rc=min(.6,.03+.55*length(fwidth(vN))); // the smaller the car, the softer its mirror image: no flicker, and far cheaper
#ifdef BEST
  vec3 shine=getIBLRadiance(V,normal,rough);
#else
  vec3 shine=irradiance*RECIPROCAL_PI;
#endif
  col+=reflectedLight.directSpecular+shine*(F0*ab.x+ab.y*(1.-.75*min(1.,coat)))*occ;
  if(coat>0.){ float f=1.-nc; f=min(1.,coat)*(.045+.7*f*f*f*f*f); col=col*(1.-f)+getIBLRadiance(V,material.cn,rc)*f*max(1.,coat)*occ+reflectedLight.indirectSpecular; }
#ifdef SOLO
  float rim=1.-saturate(dot(normal,V)); float on=1.-vG; gl_FragColor=vec4(col+em*on*on,(SOLO+.35*rim*rim)*on);
#else
  gl_FragColor=vec4(col+em,1.);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
function carMat(U, best) { const m = new T.MeshStandardMaterial({ name: best ? 'car' : 'car-far' }); m.defines = {}; m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = VERT; s.fragmentShader = (best ? '#define BEST\n' : '') + FRAG; }; m.customProgramCacheKey = () => 'car' + best; return m; }
/* a car that shares its place with another one: first only its shape goes into the depth picture, then its colour, half see-through, on the nearest surface alone. So the inside never shows and there is no grain */
const SOLO = 0.5, THROUGH = { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor };
function soloMat(U) { const m = new T.MeshStandardMaterial({ name: 'car-solo', ...THROUGH }); m.defines = {}; m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = VERT; s.fragmentShader = `#define SOLO ${SOLO.toFixed(2)}\n` + FRAG; }; m.customProgramCacheKey = () => 'carsolo'; return m; }
function shapeMat(U) { const m = new T.MeshStandardMaterial({ name: 'car-shape', transparent: true, colorWrite: false }); m.defines = {}; m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = VERT; s.fragmentShader = `uniform sampler2D tL, tD; varying vec2 vU; varying vec4 vC; flat varying float vKind; flat varying float vG;
void main(){ if(vG>.9) discard; if(vKind<.5&&vC.w<.01&&texture2D(tD,vU).g>.5) discard; if(vKind==3.){ vec2 w=abs(vU)-vec2(1.)+.24; if(length(max(w,0.))+min(max(w.x,w.y),0.)>.24) discard; } gl_FragColor=vec4(0.); }`; }; m.customProgramCacheKey = () => 'carshape'; return m; }
function glassMat(U) { // tinted panes and clear lamp covers of the nearest car; mirrors stay at full strength
  const m = new T.MeshStandardMaterial({ name: 'car-glass', transparent: true, depthWrite: false }); m.defines = {}; m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = VERT; s.fragmentShader = `uniform sampler2D tD; varying vec3 vViewPosition; varying vec3 vN; varying vec2 vU; varying vec3 vK; flat varying vec3 vUp; flat varying float vG;
#include <common>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
${NOENV}#include <fog_pars_fragment>
#include <lights_pars_begin>
struct Car { float x; }; void RE_Car(const in IncidentLight L, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 cN, const in Car m, inout ReflectedLight o){ float nh=saturate(dot(N,normalize(L.direction+V))), e=nh*nh*(.0014-1.)+1.; o.directSpecular+=L.color*step(0.,dot(N,L.direction))*(.06*.0014*RECIPROCAL_PI*.3/(e*e)); }
#define RE_Direct RE_Car
#include <shadowmap_pars_fragment>
void main(){ ${FADE} float D=texture2D(tD,vU).g, cov=clamp((D-.5)/max(fwidth(D),1e-3)+.5,0.,1.); if(cov<.03) discard; vec3 normal=normalize(vN), V=normalize(vViewPosition); Car material; ReflectedLight reflectedLight=ReflectedLight(vec3(0.),vec3(0.),vec3(0.),vec3(0.));
  #include <lights_fragment_begin>
  float f=1.-saturate(dot(normal,V)); f=.075+.925*f*f*f*f*f; vec3 s=getIBLRadiance(V,normal,.02)*f*mix(.35,1.,vK.y)+reflectedLight.directSpecular; float op=vK.x>.5?.06:.5, hl=min(1.,max(s.r,max(s.g,s.b))), al=clamp(op+(1.-op)*hl,.001,1.); gl_FragColor=vec4((vec3(.004,.006,.007)*op+s)/al,al*cov);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`; }; m.customProgramCacheKey = () => 'carglass'; return m;
}
function shadowMat() { const m = new T.MeshDepthMaterial({ side: T.DoubleSide }); m.onBeforeCompile = (s) => { s.vertexShader = 'attribute float iG; flat varying float vG;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=iG;'); s.fragmentShader = 'flat varying float vG;\n' + s.fragmentShader.replace('void main() {', `void main() { ${FADE}`); }; m.customProgramCacheKey = () => 'carshadow'; return m; }
function softMat() { // the dark, soft patch under a car that stands on the road
  return new T.ShaderMaterial({ name: 'car-under', transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, uniforms: T.UniformsUtils.clone(T.UniformsLib.fog),
    vertexShader: `attribute float iG; varying vec2 vQ; varying float vA;\n#include <fog_pars_vertex>\nvoid main(){ vQ=position.xz; vA=iG; vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `varying vec2 vQ; varying float vA;\n#include <common>\n#include <fog_pars_fragment>\nvoid main(){ vec2 q=abs(vQ)-vec2(.62,1.85); float d=length(max(q,0.))+min(max(q.x,q.y),0.), a=smoothstep(.62,-.28,d); a*=a*.82; vec2 w=abs(vec2(abs(vQ.x)-.8,abs(vQ.y)-1.31)); a=max(a,.75*smoothstep(.34,.06,length(w*vec2(1.25,1.)))); a*=vA;\n#ifdef USE_FOG\na*=1.-smoothstep(fogNear,fogFar,vFogDepth);\n#endif\ngl_FragColor=vec4(0.,0.,0.,a); }` });
}

/* ---------- the fleet ---------- */
const cache = new Map(); // finished numbers of a body: the second visit to a world costs nothing
function body(model) { let c = cache.get(model); if (!c) { const S = shape(MODELS[model]), B = build(S); c = { S, C: B.C, O: B.O, L: B.bags.map((b) => b.pack()), glass: B.glass.pack(), cast: B.cast.pack() }; cache.set(model, c); } return c; }
export class FleetHD {
  constructor(scene, model, max_ = MAXC, opt = {}) {
    const B = body(model), S = this.S = B.S, m = this.m = S.m, g = this.g = new T.Group(), P = pictures(), small = opt.small === undefined ? typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches && min(screen.width, screen.height) < 500 : opt.small; this.max = max_; this.n = 0; this.pool = []; this.eye = new T.Vector3(); this.cam = null; this.k = 1; this.h = 720; this.key = ''; this.seen = null;
    const sh = this.sheets = paintSheets(S, B.O, B.C, small ? 0.5 : 1).map((c, i) => texOf(c, i ? { format: T.RGFormat } : {}));
    const U = this.U = { tL: { value: sh[0] }, tD: { value: sh[1] }, tN: { value: P.num }, tW: { value: P.weave }, tF: { value: P.fl }, uW: { value: new T.Vector4(m.wx, m.wr, ZF, ZR) }, uG: { value: new T.Vector4(ZF - S.R, ZR - S.R, S.y, S.floor) }, uL: { value: new T.Vector4(1.6, 1, 0, 0) } };
    const mats = [carMat(U, 1), carMat(U, 0)], note = (r, s, c) => { if (c.isPerspectiveCamera && (!this.cam || c === this.cam)) { this.seen = c; const t = r.getRenderTarget(); this.h = t ? t.height : r.domElement.height; } };
    const inst = (geo, mat, room) => { const q = new T.InstancedMesh(geo, mat, room); q.instanceMatrix.setUsage(T.DynamicDrawUsage); q.frustumCulled = false; q.castShadow = false; q.receiveShadow = true; q.count = 0; q.visible = false; q.onBeforeRender = note; g.add(q); return q; }, attr = (n, k) => { const a = new T.InstancedBufferAttribute(new Float32Array(n * k), k); a.setUsage(T.DynamicDrawUsage); return a; };
    this.L = B.L.map((d, l) => { const room = l ? max_ : min(max_, 8), geo = geoOf(d), a = attr(room, 4), b = attr(room, 4), c = attr(room, 4); geo.setAttribute('iA', a).setAttribute('iB', b).setAttribute('iC', c); return { mesh: inst(geo, mats[l ? 1 : 0], room), a, b, c, n: 0, room }; });
    { const A = shapeMat(U), M = soloMat(U); this.G = this.L.slice(1).map((o) => { const geo = new T.BufferGeometry(), a = attr(max_, 4), b = attr(max_, 4), c = attr(max_, 4); for (const [k, x] of Object.entries(o.mesh.geometry.attributes)) if (!x.isInstancedBufferAttribute) geo.setAttribute(k, x); geo.setIndex(o.mesh.geometry.index).setAttribute('iA', a).setAttribute('iB', b).setAttribute('iC', c); const mesh = inst(geo, A, max_), over = inst(geo, M, max_); over.instanceMatrix = mesh.instanceMatrix; mesh.renderOrder = 1.4; over.renderOrder = 1.5; mesh.receiveShadow = false; return { mesh, over, a, b, c, n: 0, room: max_ }; }); }
    { const o = this.L[0], geo = geoOf(B.glass).setAttribute('iA', o.a).setAttribute('iB', o.b).setAttribute('iC', o.c); this.glass = inst(geo, glassMat(U), o.room); this.glass.instanceMatrix = o.mesh.instanceMatrix; this.glass.renderOrder = 2; }
    { const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(B.cast.P, 3)); geo.setIndex(new T.BufferAttribute(B.cast.I, 1)); this.cg = attr(max_, 1); geo.setAttribute('iG', this.cg); const q = this.caster = inst(geo, new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), max_); q.castShadow = true; q.receiveShadow = false; q.userData.dyn = 1; q.customDepthMaterial = shadowMat(); q.material.shadowSide = T.DoubleSide; q.onBeforeShadow = () => { q.count = this.nc; }; q.onBeforeRender = () => { q.count = 0; }; } // only its shadow is seen
    { const geo = new T.PlaneGeometry(3.2, 5.7).rotateX(-PI / 2).translate(0, 0.025, 0.05); this.sg = attr(max_, 1); geo.setAttribute('iG', this.sg); this.soft = inst(geo, softMat(), max_); this.soft.receiveShadow = false; this.soft.renderOrder = 1; }
    this.beam = inst(new T.PlaneGeometry(5.2, 15).rotateX(-PI / 2).translate(0, 0.07, 9.4), new T.MeshBasicMaterial({ map: beamTex(), transparent: true, opacity: 0.5, blending: T.AdditiveBlending, depthWrite: false }), max_); this.beam.receiveShadow = false; this.beam.setColorAt(0, _g.setScalar(1)); this.dark = 0;
    this.parts = [...this.L.map((o) => o.mesh), ...this.G.flatMap((o) => [o.mesh, o.over]), this.glass, this.caster, this.soft, this.beam]; this.tris = B.L.map((d) => d.I.length / 3); this.tris.push(B.glass.I.length / 3, B.cast.I.length / 3);
    const up = g.updateMatrixWorld; g.updateMatrixWorld = (f) => { this.sort(); up.call(g, f); }; scene.add(g); // sorted when the picture is drawn, with the camera as it is then
  }
  light(q) { this.k = [0.62, 0.82, 1, 1.12][q] || 1; }
  night(v, fill = 0) { this.dark = v; this.U.uL.value.set(1.5 + v * 4, 1 + v * 0.35, fill, 0); this.beam.material.opacity = 0.55 * v; }
  begin() { this.n = 0; }
  put(mat, col, spin, steer, squash = 0, beam = 1, no = 0, trim = null, ghost = 0, view = 0, gas = 0, sit = 0, glass = 0, faint = 1) { // ghost: share that is gone (comes or leaves), glass 0..1: solid or see-through, faint: how strong the glass is
    if (this.n >= this.max || ghost > 0.985) return; const i = this.n++, p = this.pool[i] || (this.pool[i] = { m: new T.Matrix4(), c: new T.Color(), t: new T.Color(), q: 0, s: 1 }); p.m.copy(mat); if (squash) p.m.multiply(_s.makeScale(1, 1 - squash, 1)); p.c.copy(col); if (trim) p.t.copy(trim); else p.t.copy(col.r * 0.3 + col.g * 0.55 + col.b * 0.15 > 0.42 ? _dk : _wh);
    p.spin = spin % TAU; p.steer = steer; p.beam = beam; p.no = ((no | 0) % 100 + 100) % 100; p.g = cl(ghost); p.v = view; p.brake = gas < -0.05 ? min(1, 0.45 - gas) : 0; p.l = cl(glass); p.f = 1 - cl(faint); p.sit = sit * (1 - p.g) * (1 - p.l * (0.5 + 0.5 * p.f)); const e = mat.elements; p.s = hypot(e[0], e[1], e[2]) || 1;
  }
  end() { this.key = ''; this.sort(); }
  sort() { // hands every car to its level of detail; the followed car (view = 1, or else the largest one) counts as larger than it is
    const cam = this.cam || this.seen; if (!this.g.visible) return; let k = 640, on = null; if (cam) { const p = cam.position, r = cam.quaternion, P = cam.projectionMatrix.elements, key = p.x + ',' + p.y + ',' + p.z + ',' + r.x + ',' + r.y + ',' + r.z + ',' + P[5] + ',' + P[8] + ',' + P[9] + ',' + this.h; if (key === this.key) return; this.key = key; this.eye.copy(p); k = P[5] * this.h / 2; on = _f.setFromProjectionMatrix(_s.multiplyMatrices(cam.projectionMatrix, _b.compose(p, r, _1).invert()), cam.coordinateSystem, cam.reversedDepth); } else if (this.key === '-') return; else this.key = '-';
    const eye = this.eye, S = this.see || (this.see = []); S.length = 0; for (let i = 0; i < this.n; i++) { const p = this.pool[i], e = p.m.elements; _c.center.set(e[12], e[13], e[14]); _c.radius = 3 * p.s; p.d = max(0.5, _c.center.distanceTo(eye) - 1); p.q = k * this.k * p.s / p.d * (p.v ? 1.5 : 1); if (!on || on.intersectsSphere(_c)) S.push(p); }
    S.sort((a, b) => b.q - a.q); if (S.length && !S.some((p) => p.v)) S[0].q *= 1.5; const T1 = SIZE.map((s, l) => max(s, S[MOST[l]] ? S[MOST[l]].q : 0)); for (const o of this.L) o.n = 0; for (const o of this.G) o.n = 0;
    for (const p of S) { if (p.l > 0.01) { { const a = 1 - (1 - p.g) * (1 - p.f); if (a < 0.97) this.add(p.q > T1[1] ? 0 : p.q > T1[2] ? 1 : 2, p, a, this.G); } if (p.l > 0.99) continue; const l = p.q > T1[0] ? 0 : p.q > T1[1] ? 1 : p.q > T1[2] ? 2 : 3; this.add(l, p, max(p.g, p.l)); continue; } let l = p.q > T1[0] ? 0 : p.q > T1[1] ? 1 : p.q > T1[2] ? 2 : 3; const t = T1[l], w = l < 3 && !p.g ? (p.q / t - 1) / BLEND : 1; if (w < 1 && t > 0) { const f = cl(w); if (f > 0.02) this.add(l, p, f > 0.98 ? 0 : -f); if (f < 0.98) this.add(l + 1, p, f < 0.02 ? 0 : f); } else this.add(l, p, p.g); }
    let nc = 0, ns = 0, nb = 0; for (let i = 0; i < this.n; i++) { const p = this.pool[i]; if (p.d < 170) { this.caster.setMatrixAt(nc, p.m); this.cg.array[nc++] = max(p.g, p.l * (0.55 + 0.45 * p.f)); } } for (const p of S) { if (p.sit > 0.02 && p.d < 90) { this.soft.setMatrixAt(ns, p.m); this.sg.array[ns++] = p.sit * ss(90, 60, p.d); } if (this.dark > 0 && p.beam && p.g < 0.5 && p.l < 0.98) { this.beam.setColorAt(nb, _g.setScalar(1 - p.l)); this.beam.setMatrixAt(nb++, p.m); } }
    this.nc = nc; const put = (a, n) => { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }, set = (q, n, ...a) => { q.count = n; q.visible = n > 0 || !!this.all; if (n) { put(q.instanceMatrix, n); for (const x of a) put(x, n); } }; for (const o of this.L) set(o.mesh, o.n, o.a, o.b, o.c); for (const o of this.G) { set(o.mesh, o.n, o.a, o.b, o.c); o.over.count = o.n; o.over.visible = o.mesh.visible; } this.glass.count = this.L[0].n; this.glass.visible = this.L[0].n > 0 || !!this.all; set(this.caster, nc, this.cg); set(this.soft, ns, this.sg); set(this.beam, nb); if (nb && this.beam.instanceColor) this.beam.instanceColor.needsUpdate = true;
  }
  add(l, p, g, L = this.L) { const o = L[l], i = o.n; if (i >= o.room) return; o.n++; p.m.toArray(o.mesh.instanceMatrix.array, i * 16); const A = o.a.array, B = o.b.array, C = o.c.array, k = i * 4; p.c.toArray(A, k); A[k + 3] = p.no; p.t.toArray(B, k); B[k + 3] = g; C[k] = p.spin; C[k + 1] = p.steer; C[k + 2] = p.brake; C[k + 3] = p.brake > 0.7 ? p.brake : 0; }
  warm(on) { this.all = on; for (const q of this.parts) q.visible = on || q.count > 0; } // everything visible for one renderer.compile()
  dispose() { this.g.parent && this.g.parent.remove(this.g); const M = new Set(); for (const q of this.parts) { q.geometry.dispose(); M.add(q.material); if (q.customDepthMaterial) M.add(q.customDepthMaterial); q.dispose(); } for (const x of M) { if (x.map) x.map.dispose(); x.dispose(); } this.sheets.forEach((t) => t.dispose()); }
}
const _s = new T.Matrix4(), _b = new T.Matrix4(), _f = new T.Frustum(), _c = new T.Sphere(), _1 = new T.Vector3(1, 1, 1), _wh = new T.Color('#f4f6f8'), _dk = new T.Color('#15181d'), _g = new T.Color();
