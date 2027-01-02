// Crash School simulation: track geometry, car physics, brains, evolution. No DOM, no graphics (also runs in node for tests).
export const G = 14;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export function rng(seed) { let a = seed >>> 0; const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.g = () => { let u = 0; while (!u) u = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.28318530718 * f()); }; return f; }

/* ---------- tracks ----------
 text language, items separated by spaces:
 s40 straight 40 m | r30,90 / l30,90 curve radius,degrees | o11 loop radius | j18 jump with an 18 m gap | g14 flat gap (floating platforms)
 h3,1.2 three humps 1.2 m high | c20,60 chicane: shift 20 m sideways over 60 m
 state: w12 width | p6 slope in degrees (p-4 down) | b30 banking in curves | R1/R0 guard rails | i1/i0 ice
 points: > boost pad | x-2,3 crash block at offset -2, 3 m wide | y4,3 sliding block, amplitude 4 m, period 3 s */
export function parse(text) {
  return text.trim().split(/\s+/).map((t) => { const k = t[0]; const a = t.slice(1) ? t.slice(1).split(',').map(Number) : []; return { k, a }; });
}
function smooth(arr, sig) {
  const n = arr.length, r = Math.ceil(sig * 2.5), ker = []; let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sig * sig)); ker.push(v); sum += v; }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = -r; j <= r; j++) s += arr[clamp(i + j, 0, n - 1)] * ker[j + r]; out[i] = s / sum; }
  return out;
}
export function buildTrack(def) {
  const segs = parse(def.t), yr = [], pit = [], bank = [], wid = [], sh = [], fl = [], rail = [], ice = [], loop = [], ampl = [];
  let w = 12, p = 0, b = 0, R = 1, I = 0, pOff = 0; const pads = [], blocks = [], D = Math.PI / 180;
  const put = (y, pp, bb, o = {}) => { yr.push(y); pit.push(pp + pOff); bank.push(bb); wid.push(o.w || w); sh.push(o.sh || 0); fl.push(o.gap ? 0 : 1); rail.push(o.gap || o.nr ? 0 : R); ice.push(I); loop.push(o.loop ? 1 : 0); };
  for (let i = 0; i < 14; i++) put(0, 0, 0);
  for (const { k, a } of segs) {
    if (k === 's') for (let i = 0; i < a[0]; i++) put(0, p, 0);
    else if (k === 'r' || k === 'l') { const n = Math.max(2, Math.round(a[0] * a[1] * D)), q = (k === 'r' ? -1 : 1) * a[1] * D / n; for (let i = 0; i < n; i++) put(q, p, (k === 'r' ? 1 : -1) * b); }
    else if (k === 'o') { const n = Math.round(6.2832 * a[0] * 1.02), side = a[1] || 1, dx = (w + 3) * side; for (let i = 0; i < 6; i++) put(0, 0, 0); for (let i = 0; i < n; i++) { const u = (i + 0.5) / n; put(0, 360 * u, 0, { sh: dx / n * (1 - Math.cos(6.2832 * u)), loop: 1, nr: 0 }); } pOff += 360; for (let i = 0; i < 8; i++) put(0, 0, 0); }
    else if (k === 'j') { const up = a[1] || 15, g = a[0]; for (let i = 0; i < 16; i++) put(0, up, 0); for (let i = 0; i < g; i++) { const u = (i + 0.5) / g; put(0, up - (up + 11) * u, 0, { gap: 1 }); } for (let i = 0; i < 20; i++) put(0, -9 + 0.3 * i, 0, { w: w + 2 }); }
    else if (k === 'g') for (let i = 0; i < a[0]; i++) put(0, p - 4, 0, { gap: 1 });
    else if (k === 'h') { const L = a[2] || 26; for (let q = 0; q < a[0]; q++) for (let i = 0; i < L; i++) put(0, p + Math.atan(a[1] * Math.PI / L * Math.sin(6.2832 * i / L)) / D, 0); }
    else if (k === 'c') { for (let i = 0; i < a[1]; i++) { const u = (i + 0.5) / a[1]; put(0, p, 0, { sh: a[0] / a[1] * (1 - Math.cos(6.2832 * u)) }); } }
    else if (k === 'w') w = a[0]; else if (k === 'p') p = a[0]; else if (k === 'b') b = a[0]; else if (k === 'R') R = a[0]; else if (k === 'i') I = a[0];
    else if (k === '>') pads.push({ s: yr.length + 2, l: 9 });
    else if (k === 'x') blocks.push({ s: yr.length, d: a[0], w: a[1] || 2.4, amp: 0, T: 1, ph: 0 });
    else if (k === 'y') blocks.push({ s: yr.length, d: a[2] || 0, w: 2.6, amp: a[0], T: a[1] || 3, ph: blocks.length * 1.7 });
  }
  const finish = yr.length; for (let i = 0; i < 46; i++) put(0, p, 0);
  const n = yr.length, Y = smooth(yr, 3), P = smooth(pit, 2.6), B = smooth(bank, 6), W = smooth(wid, 4), S = smooth(sh, 3);
  const f = () => new Float64Array(n), t = { n, len: finish, start: 8, w: W, floor: fl, rail, ice, loop, pads, blocks, def };
  const x = f(), y = f(), z = f(); let yaw = 0, cx = 0, cy = 0, cz = 0; const T = [f(), f(), f()], U = [f(), f(), f()], Rr = [f(), f(), f()];
  for (let i = 0; i < n; i++) {
    x[i] = cx; y[i] = cy; z[i] = cz; const sp = Math.sin(P[i] * D), cp = Math.cos(P[i] * D), sy = Math.sin(yaw), c = Math.cos(yaw);
    U[0][i] = -sp * sy; U[1][i] = cp; U[2][i] = -sp * c; Rr[0][i] = -c; Rr[1][i] = 0; Rr[2][i] = sy;
    cx += sy * cp - c * S[i]; cy += sp; cz += c * cp + sy * S[i]; yaw += Y[i];
  }
  const s0 = f(); // keep 1 m sample spacing close enough: side shifts stretch a little, stored as scale
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b2 = Math.min(n - 1, i + 1); let tx = x[b2] - x[a], ty = y[b2] - y[a], tz = z[b2] - z[a]; const L = Math.hypot(tx, ty, tz) || 1; s0[i] = L / (b2 - a); tx /= L; ty /= L; tz /= L;
    let ux = U[0][i], uy = U[1][i], uz = U[2][i]; const dt = ux * tx + uy * ty + uz * tz; ux -= dt * tx; uy -= dt * ty; uz -= dt * tz; const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const rx = ty * uz - tz * uy, ry = tz * ux - tx * uz, rz = tx * uy - ty * ux, cb = Math.cos(B[i] * D), sb = Math.sin(B[i] * D);
    T[0][i] = tx; T[1][i] = ty; T[2][i] = tz; Rr[0][i] = rx * cb - ux * sb; Rr[1][i] = ry * cb - uy * sb; Rr[2][i] = rz * cb - uz * sb; U[0][i] = ux * cb + rx * sb; U[1][i] = uy * cb + ry * sb; U[2][i] = uz * cb + rz * sb;
  }
  let kh = f(), kv = f();
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b2 = Math.min(n - 1, i + 1), h = (b2 - a) * s0[i]; let q = 0, v = 0; for (let c = 0; c < 3; c++) { const dT = (T[c][b2] - T[c][a]) / h; q += dT * Rr[c][i]; v += dT * U[c][i]; } kh[i] = q; kv[i] = v; }
  kh = smooth(kh, 1.5); kv = smooth(kv, 1.5);
  const gapAt = new Float32Array(n); let next = 999; for (let i = n - 1; i >= 0; i--) { next = fl[i] ? next + 1 : 0; gapAt[i] = next; }
  let minY = 1e9, maxY = -1e9; for (let i = 0; i < n; i++) { minY = Math.min(minY, y[i]); maxY = Math.max(maxY, y[i]); }
  const padAt = new Uint8Array(n); for (const q of pads) for (let i = q.s; i < q.s + q.l && i < n; i++) padAt[i] = 1;
  return Object.assign(t, { x, y, z, T, U, R: Rr, kh, kv, sc: s0, gapAt, padAt, minY, maxY });
}
export function at(tr, s, out) { // interpolated frame: p, t, u, r
  s = clamp(s, 0, tr.n - 1.001); const i = s | 0, f = s - i, g = 1 - f, j = i + 1;
  out.px = tr.x[i] * g + tr.x[j] * f; out.py = tr.y[i] * g + tr.y[j] * f; out.pz = tr.z[i] * g + tr.z[j] * f;
  out.tx = tr.T[0][i] * g + tr.T[0][j] * f; out.ty = tr.T[1][i] * g + tr.T[1][j] * f; out.tz = tr.T[2][i] * g + tr.T[2][j] * f;
  out.ux = tr.U[0][i] * g + tr.U[0][j] * f; out.uy = tr.U[1][i] * g + tr.U[1][j] * f; out.uz = tr.U[2][i] * g + tr.U[2][j] * f;
  out.rx = tr.R[0][i] * g + tr.R[0][j] * f; out.ry = tr.R[1][i] * g + tr.R[1][j] * f; out.rz = tr.R[2][i] * g + tr.R[2][j] * f;
  out.kh = tr.kh[i] * g + tr.kh[j] * f; out.kv = tr.kv[i] * g + tr.kv[j] * f; out.w = tr.w[i] * g + tr.w[j] * f; out.i = i; return out;
}
export function selfHits(tr) { // places where the road runs into itself
  const bad = []; for (let i = 0; i < tr.n; i += 3) for (let j = i + 36; j < tr.n; j += 3) { const h = Math.hypot(tr.x[i] - tr.x[j], tr.z[i] - tr.z[j]), dy = Math.abs(tr.y[i] - tr.y[j]); if (h < (tr.w[i] + tr.w[j]) / 2 + 1.5 && dy < 5 && !(tr.loop[i] || tr.loop[j])) bad.push([i, j]); } return bad;
}

/* ---------- brains ---------- */
export const SENSES = { speed: 1, wheel: 1, slide: 1, lane: 2, notes: 3, drop: 1, frost: 1 };
export const newCfg = () => ({ rays: 5, fov: 120, range: 45, senses: ['speed'], hidden: [6] });
export const nIn = (c) => c.rays + Object.keys(SENSES).reduce((n, k) => n + (c.senses.includes(k) ? SENSES[k] : 0), 0);
export const shape = (c) => [nIn(c), ...c.hidden, 2];
export function nWeights(c) { const L = shape(c); let n = 0; for (let i = 1; i < L.length; i++) n += L[i] * (L[i - 1] + 1); return n; }
/* brains are saved in steps of 1/5000, so they also learn in these steps: a saved brain drives its lap again to the hundredth */
export const exact = (w) => { for (let i = 0; i < w.length; i++) w[i] = clamp(Math.round(w[i] * 5000), -32767, 32767) / 5000; return w; };
export function randomBrain(c, r) { const L = shape(c), w = new Float32Array(nWeights(c)); let k = 0; for (let i = 1; i < L.length; i++) for (let j = 0; j < L[i]; j++) for (let q = 0; q <= L[i - 1]; q++) w[k++] = r.g() * (i === L.length - 1 ? 0.9 : 0.8); w[w.length - 1] += 0.7; return w; }
export function think(c, w, inp, act) { // act: array of layers for drawing, last = outputs
  const L = act.L || (act.L = shape(c)); let prev = inp, k = 0;
  for (let i = 1; i < L.length; i++) { const cur = act[i] || (act[i] = new Float32Array(L[i])), m = L[i - 1]; for (let j = 0; j < L[i]; j++) { let s = 0; for (let q = 0; q < m; q++) s += w[k + q] * prev[q]; s += w[k + m]; k += m + 1; cur[j] = Math.tanh(s); } prev = cur; }
  return prev;
}
// new equipment without forgetting: rays are interpolated, new senses and neurons start silent, a new layer starts as a pass-through
export function remap(w, a, b) {
  const La = shape(a), Lb = shape(b), get = []; let k = 0;
  for (let i = 1; i < La.length; i++) { const M = []; for (let j = 0; j < La[i]; j++) { M.push(Array.from(w.subarray(k, k + La[i - 1] + 1))); k += La[i - 1] + 1; } get.push(M); }
  const ang = (c, i) => (c.rays === 1 ? 0 : (i / (c.rays - 1) - 0.5) * c.fov), off = (c) => { const o = {}; let n = c.rays; for (const s in SENSES) if (c.senses.includes(s)) { o[s] = n; n += SENSES[s]; } return o; }, oa = off(a), ob = off(b), na = nIn(a), nb = nIn(b);
  let M0 = get[0].map((row) => {
    const out = new Array(nb + 1).fill(0), rs = b.range / a.range; let shift = 0; // a longer sight rescales what a ray reports
    for (let i = 0; i < a.rays; i++) { // spread the old weight over the nearest new rays
      const x = clamp((ang(a, i) / b.fov + 0.5) * (b.rays - 1), 0, b.rays - 1), l = Math.floor(x), f = x - l; out[l] += row[i] * (1 - f) * rs; if (f) out[l + 1] += row[i] * f * rs; shift += row[i] * (1 - rs);
    }
    for (const s in oa) if (s in ob) for (let q = 0; q < SENSES[s]; q++) out[ob[s] + q] = row[oa[s] + q]; out[nb] = row[na] + shift; return out;
  });
  let Ms = [M0, ...get.slice(1)]; const wantLayers = Lb.length - 1;
  while (Ms.length < wantLayers) { const last = Ms.pop(), m = last[0].length - 1; const id = []; for (let j = 0; j < m; j++) { const r = new Array(m + 1).fill(0); r[j] = 1.25; id.push(r); } Ms.push(id, last); }
  while (Ms.length > wantLayers) { const c = Ms.pop(), h = Ms.pop(); Ms.push(c.map((r) => { const m = h[0].length, o = new Array(m).fill(0); for (let j = 0; j < h.length; j++) for (let q = 0; q < m; q++) o[q] += r[j] * h[j][q] * 0.8; o[m - 1] += r[r.length - 1]; return o; })); }
  for (let i = 0; i < Ms.length - 1; i++) { // neurons
    const want = Lb[i + 1]; let H = Ms[i], N = Ms[i + 1];
    if (H.length > want) { const imp = H.map((_, j) => [N.reduce((s, r) => s + Math.abs(r[j]), 0), j]).sort((p, q) => q[0] - p[0]).slice(0, want).map((q) => q[1]).sort((p, q) => p - q); H = imp.map((j) => H[j]); N = N.map((r) => [...imp.map((j) => r[j]), r[r.length - 1]]); }
    while (H.length < want) { const m = H[0].length, r = []; for (let q = 0; q < m; q++) r.push(Math.sin(H.length * 12.9 + q * 78.2) * 0.35); H.push(r); N = N.map((q) => [...q.slice(0, -1), 0, q[q.length - 1]]); }
    Ms[i] = H; Ms[i + 1] = N;
  }
  return Float32Array.from(Ms.flat(2));
}

/* ---------- cars ---------- */
export const spec = (motor = 0, tyres = 0) => ({ vmax: 27 + 2.4 * motor, acc: 9 + 1.1 * motor, mu: 1.05 + 0.09 * tyres });
export const DT = 1 / 60;
const F = {}, F2 = {};
export function newCar(tr, d = 0, back = 0) { return { s: tr.start - back, d, psi: 0, vx: 0, vy: 0, r: 0, steer: 0, gas: 0, air: 0, h: 0, px: 0, py: 0, pz: 0, wx: 0, wy: 0, wz: 0, dead: 0, why: '', dmg: 0, t: 0, best: tr.start, bestT: 0, done: 0, scr: 0, airT: 0, top: 0, wig: 0, pad: 0, hitV: 0, ev: 0 }; }
const kill = (c, why) => { c.dead = 1; c.why = why; c.hitV = Math.hypot(c.vx, c.vy); };
export function blockAt(b, t) { return b.d + (b.amp ? b.amp * Math.sin(6.2832 * t / b.T + b.ph) : 0); }
export function stepCar(tr, sp, c, inS, inG, dt = DT) {
  c.t += dt; c.ev = 0; const ds0 = inS - c.steer; c.wig += Math.abs(ds0) * dt; c.steer += clamp(ds0, -7 * dt, 7 * dt); c.gas = inG;
  const f = at(tr, c.s, F);
  if (!c.air) {
    const cs = Math.cos(c.psi), sn = Math.sin(c.psi), vt = c.vx * cs - c.vy * sn, vr = c.vx * sn + c.vy * cs;
    const gT = -G * f.ty, gR = -G * f.ry, N = f.kv * vt * vt + G * f.uy, floor = tr.floor[f.i];
    if (!floor || N < 0.4) { // leaves the road
      c.air = 1; c.airT = 0; c.h = 0; c.px = f.px + f.rx * c.d; c.py = f.py + f.ry * c.d; c.pz = f.pz + f.rz * c.d; c.wx = f.tx * vt + f.rx * vr; c.wy = f.ty * vt + f.ry * vr; c.wz = f.tz * vt + f.rz * vr; c.ev = 1; return;
    }
    const onIce = tr.ice[f.i], mu = (onIce ? 0.3 : 1) * sp.mu, grip = mu * N;
    let a = inG > 0 ? inG * sp.acc * Math.max(0, 1 - Math.pow(Math.max(0, c.vx) / sp.vmax, 2)) : inG * 17 * (c.vx > 0.5 ? 1 : 0.15);
    a = clamp(a, -grip * 0.9, grip * 0.9) - 0.12 * Math.sign(c.vx) - 0.0016 * c.vx * Math.abs(c.vx) - Math.min(Math.abs(c.vy), 9) * 0.5 * Math.sign(c.vx);
    const pad = tr.padAt[f.i]; if (pad && c.vx > 0) { a += 34 * Math.max(0, 1 - c.vx / 58); if (!c.pad) c.ev = 2; } c.pad = pad;
    const v = Math.max(Math.abs(c.vx), 3); let r = c.steer * Math.min(c.vx / 8.5, (1.2 * grip) / v);
    const ay = clamp(-c.vy / 0.14, -grip, grip);
    c.vx += (a + gT * cs + gR * sn + r * c.vy) * dt; c.vy += (ay - gT * sn + gR * cs - r * c.vx) * dt; c.r = r;
    const den = Math.max(0.35, 1 - f.kh * c.d) * tr.sc[f.i], sd = vt / den; c.s += sd * dt; c.d += vr * dt; c.psi += (r - f.kh * sd) * dt;
    const half = f.w / 2, lim = half - 1.05;
    if (tr.rail[f.i]) {
      if (Math.abs(c.d) > lim) { const sg = Math.sign(c.d), vn = vr * sg; c.d = sg * lim; if (vn > 0) { if (vn > 5.5) return kill(c, 'rail'); c.dmg += 0.02 + vn * 0.05; c.scr++; c.ev = 3; if (c.dmg > 1) return kill(c, 'rail'); const nt = vt * (0.985 - vn * 0.03), nr = -vn * 0.25 * sg; c.psi *= 0.8; const c2 = Math.cos(c.psi), s2 = Math.sin(c.psi); c.vx = nt * c2 + nr * s2; c.vy = -nt * s2 + nr * c2; } }
    } else if (Math.abs(c.d) > half + 0.1) { at(tr, c.s, F); c.px = F.px + F.rx * c.d; c.py = F.py + F.ry * c.d; c.pz = F.pz + F.rz * c.d; c.wx = F.tx * vt + F.rx * vr; c.wy = F.ty * vt + F.ry * vr; c.wz = F.tz * vt + F.rz * vr; c.air = 1; return kill(c, 'edge'); }
    if (Math.abs(c.psi) > 1.9) return kill(c, 'spin');
    for (const b of tr.blocks) if (Math.abs(b.s - c.s) < 2.6 && Math.abs(blockAt(b, c.t) - c.d) < b.w / 2 + 0.85) return kill(c, 'block');
  } else {
    c.airT += dt; c.wy -= G * dt; c.px += c.wx * dt; c.py += c.wy * dt; c.pz += c.wz * dt; const s1 = c.s;
    for (let q = 0; q < 2; q++) { at(tr, c.s, F); c.s += clamp((c.px - F.px) * F.tx + (c.py - F.py) * F.ty + (c.pz - F.pz) * F.tz, -2, 2); } at(tr, c.s, F);
    c.psi -= F.kh * (c.s - s1); const qx = c.px - F.px, qy = c.py - F.py, qz = c.pz - F.pz; c.d = qx * F.rx + qy * F.ry + qz * F.rz; const h = qx * F.ux + qy * F.uy + qz * F.uz, ph = c.h; c.h = h;
    if (tr.floor[F.i] && h <= 0 && ph > -1.3 && Math.abs(c.d) < F.w / 2 + 0.2) {
      const vn = -(c.wx * F.ux + c.wy * F.uy + c.wz * F.uz); if (vn > 15 || F.uy < 0.1) return kill(c, 'landing');
      const vt = c.wx * F.tx + c.wy * F.ty + c.wz * F.tz, vr = c.wx * F.rx + c.wy * F.ry + c.wz * F.rz, cs = Math.cos(c.psi), sn = Math.sin(c.psi); c.vx = vt * cs + vr * sn; c.vy = -vt * sn + vr * cs; c.air = 0; c.h = 0; c.ev = 4; c.hitV = vn;
    } else if (h < -2.4 || c.airT > 5 || (tr.loop[F.i] && (h > 5 || F.uy < -0.3))) return kill(c, 'fell');
  }
  if (c.vx > c.top) c.top = c.vx;
  if (c.s > c.best + 2.5) { c.best = c.s; c.bestT = c.t; } else if (c.t - c.bestT > 3) return kill(c, 'stuck');
  if (c.s >= tr.len && !c.done) c.done = c.t;
}
const RA = [];
export function raysOf(c) { const k = c.rays + '|' + c.fov; if (RA.k !== k) { RA.k = k; RA.length = 0; for (let i = 0; i < c.rays; i++) RA.push(c.rays === 1 ? 0 : (i / (c.rays - 1) - 0.5) * c.fov * Math.PI / 180); } return RA; }
export function castRay(tr, c, ang, range) { // distance along the road surface until the edge, a rail or a block
  let s = c.s, d = c.d, th = c.psi + ang; const h = 2.5, st = tr.start - 7;
  for (let L = 0; L < range; L += h) {
    const i = s < 0 ? 0 : s > tr.n - 1 ? tr.n - 1 : s | 0, k = tr.kh[i], q = Math.max(0.35, 1 - k * d), ds = h * Math.cos(th) / q; s += ds; d += h * Math.sin(th); th -= k * ds; const lim = tr.w[i] / 2;
    if (d > lim || d < -lim) { const over = Math.abs(d) - lim; return clamp(L + h - over / Math.max(0.2, Math.abs(Math.sin(th))), 0, range); }
    if (s < st) return L;
    for (const b of tr.blocks) if (Math.abs(b.s - s) < 2 && Math.abs(blockAt(b, c.t) - d) < b.w / 2 + 0.7) return L;
  }
  return range;
}
export function sense(tr, c, cfg, inp, rayOut) {
  const A = raysOf(cfg); let k = 0;
  for (let i = 0; i < A.length; i++) { const L = castRay(tr, c, A[i], cfg.range); if (rayOut) rayOut[i] = L; inp[k++] = 1 - L / cfg.range; }
  const i = clamp(c.s | 0, 0, tr.n - 1), look = (m) => tr.kh[Math.min(tr.n - 1, i + m)], S = cfg.senses;
  if (S.includes('speed')) inp[k++] = c.vx / 30 - 0.4; if (S.includes('wheel')) inp[k++] = c.steer; if (S.includes('slide')) inp[k++] = clamp(c.vy / 6, -1.5, 1.5);
  if (S.includes('lane')) { inp[k++] = c.d / (tr.w[i] / 2); inp[k++] = clamp(c.psi * 2, -1.5, 1.5); }
  if (S.includes('notes')) { inp[k++] = clamp(look(12) * 25, -1.5, 1.5); inp[k++] = clamp(look(30) * 25, -1.5, 1.5); inp[k++] = clamp(look(55) * 25, -1.5, 1.5); }
  if (S.includes('drop')) inp[k++] = clamp(1 - tr.gapAt[i] / 60, 0, 1); if (S.includes('frost')) inp[k++] = tr.ice[i] || tr.ice[Math.min(tr.n - 1, i + 18)] ? 1 : 0;
  return inp;
}

/* ---------- evolution ---------- */
export const STYLES = { steady: { dist: 1, time: 1, clean: 0.6, top: 0.1 }, racer: { dist: 1, time: 2.4, clean: 0, top: 0.6 }, careful: { dist: 1, time: 0.5, clean: 2, top: 0 }, curious: { dist: 1.6, time: 0.4, clean: 0, top: 0.2 } };
export const LEARN = { rate: 0.18, size: 0.32, mix: 0.3, keep: 2, fresh: 0.04 };
export function score(tr, c, st) {
  const p = clamp((c.best - tr.start) / (tr.len - tr.start), 0, 1); let f = 100 * st.dist * p; if (c.done) f += 60 + 70 * st.time * clamp((tr.len / c.done) / 34, 0, 1.4); else f += 6 * st.time * p * clamp(c.best / Math.max(1, c.t) / 30, 0, 1);
  return f + st.top * c.top * 0.3 * p - st.clean * Math.min(20, c.scr * 0.35 + c.wig * 0.25);
}
/* from one start spot a copy of the best drives exactly like the best. Copies may race, but only one of them becomes a parent, or a class runs out of ideas (measured 2 Jan 2027: 18 of 560 classes never arrived, without copies 8, with the old random spots 6) */
const SAME = 0.02;
export class Class { // one training class on one track
  constructor(tr, sp, cfg, seed, brain, size = 16) { this.tr = tr; this.sp = sp; this.cfg = cfg; this.r = rng(seed); this.gen = 0; this.champ = brain ? { w: brain, f: -1 } : null; this.st = { ...STYLES.steady }; this.ln = { ...LEARN }; this.hist = []; this.bestS = tr.start; this.bestTime = 0; this.stale = 0; this.pool = []; this.count = 0; this.wave = []; this.size = size; this.bell = (tr.len - tr.start) / 11 + 4; this.spawn(); }
  ranked() { const { ln, size: n } = this, stuck = Math.max(0, this.stale - 4); return { boost: 1 + Math.min(3, stuck * 0.2), fresh: ln.fresh + Math.min(0.35, stuck * 0.03), m: Math.max(2, Math.ceil(n * (stuck > 4 ? 0.5 : 0.25))) }; }
  breed({ boost, fresh, m }) { const { r, ln, cfg, pool: P } = this, pick = () => P[Math.floor(Math.pow(r(), 1.8) * Math.min(m, P.length))].w; if (this.pet && r() < 0.5) return this.mutate(this.pet, 0.35 + r() * 0.8); if (r() < fresh) return r() < 0.5 ? randomBrain(cfg, r) : this.mutate(P[0].w, 3); let w = pick(); if (r() < ln.mix) w = this.cross(w, pick()); return this.mutate(w, boost * (0.35 + r() * 1.1)); }
  car(w, i) { /* everybody starts on the same spot with the same rhythm: only the brain makes the difference (Franz, 2 Jan 2027) */ const { cfg, tr } = this, c = newCar(tr, 0); c.w = exact(w); c.inp = new Float32Array(nIn(cfg)); c.act = []; c.rays = new Float32Array(cfg.rays); c.oS = 0; c.oG = 0; c.tick = 0; c.d0 = c.d; c.k0 = c.tick; c.id = i; c.no = ++this.count; return c; }
  spawn() {
    const { r, ln, cfg } = this, pop = [], n = this.size; this.gen++;
    if (!this.pool.length) { if (this.champ) { pop.push(this.champ.w); while (pop.length < n) pop.push(this.mutate(this.champ.w, 1)); } else while (pop.length < n) pop.push(randomBrain(cfg, r)); }
    else { const P = this.pool, k = this.ranked(); for (let i = 0; i < Math.min(ln.keep, P.length, n); i++) pop.push(P[i].w); while (pop.length < n) pop.push(this.breed(k)); }
    this.cars = pop.map((w, i) => this.car(w, i)); this.time = 0; this.over = 0; this.firstDone = 0; this.alive = n; this.wave = [];
  }
  // rolling lessons: no generations to wait for. Whoever is out is graded at once and replaced by a child of the best so far.
  get canRoll() { return !this.tr.blocks.some((b) => b.amp); } // sliding blocks need everybody on the same clock
  retire(i) {
    const c = this.cars[i], n = this.size; c.f = score(this.tr, c, this.st); this.wave.push(c); const P = this.pool, e = { w: c.w, f: c.f }; let k = P.length; while (k > 0 && P[k - 1].f < e.f) k--; if (!k || P[k - 1].f - e.f > SAME) P.splice(k, 0, e); if (P.length > n) P.length = n;
    if (c.done && (!this.bestTime || c.done < this.bestTime)) { this.bestTime = c.done; this.bestBrain = c.w; }
    let res = null; if (this.wave.length >= n) { const W = this.wave, old = this.champ ? this.champ.f : -1e9; this.stale = P[0].f > old + 0.4 ? 0 : this.stale + 1; this.champ = { w: P[0].w, f: P[0].f }; let lap = 0; for (const q of W) if (q.done && (!lap || q.done < lap)) lap = q.done; res = { gen: this.gen, dist: clamp((Math.max(...W.map((q) => q.best)) - this.tr.start) / (this.tr.len - this.tr.start), 0, 1), lap, finishers: W.filter((q) => q.done).length, top: P[0].f }; this.hist.push(res); this.gen++; this.wave = []; }
    this.cars[i] = this.car(P.length < 4 ? (this.r() < 0.5 && !this.champ ? randomBrain(this.cfg, this.r) : this.mutate(P[0].w, 1.5)) : this.breed(this.ranked()), i + 1); return res;
  }
  roll() { // one step of a rolling class, returns a result whenever a class worth of cars is through
    let res = null; const { cars } = this; this.over = 0; this.firstDone = 0; this.time = 0; this.step(); for (let i = 0; i < cars.length; i++) { const c = cars[i]; if (c.dead || c.out || c.t > this.bell) { this.gone && this.gone(c, i); res = this.retire(i) || res; } } this.over = 0; return res;
  }
  mutate(w, k) { const o = Float32Array.from(w), { r, ln } = this; let any = 0; for (let i = 0; i < o.length; i++) if (r() < ln.rate) { o[i] = clamp(o[i] + r.g() * ln.size * k, -6, 6); any = 1; } if (!any) o[(r() * o.length) | 0] += r.g() * ln.size; return o; }
  cross(a, b) { const o = Float32Array.from(a), L = shape(this.cfg); let k = 0; for (let i = 1; i < L.length; i++) for (let j = 0; j < L[i]; j++) { const m = L[i - 1] + 1; if (this.r() < 0.5) for (let q = 0; q < m; q++) o[k + q] = b[k + q]; k += m; } return o; }
  step() {
    const { tr, sp, cfg, cars } = this; this.time += DT; let alive = 0;
    for (const c of cars) { if (c.dead || c.out) continue; if (c.tick-- <= 0) { c.tick = 2; sense(tr, c, cfg, c.inp, c.rays); const o = think(cfg, c.w, c.inp, c.act); c.oS = o[0]; c.oG = o[1]; } stepCar(tr, sp, c, c.oS, c.oG); if (c.s > this.bestS) this.bestS = Math.min(tr.len, c.s); if (c.done && c.s > tr.len + 24) c.out = 1; if (c.done && !this.firstDone) this.firstDone = this.time; if (!c.dead && !c.out) alive++; }
    this.alive = alive; if (!alive || this.time > this.bell || (this.firstDone && this.time > this.firstDone + 5)) this.over = 1; return this.over;
  }
  finish() { // grade the class, prepare the next one
    const { tr, cars, st } = this; for (const c of cars) c.f = score(tr, c, st);
    const best = cars.slice().sort((a, b) => b.f - a.f); const top = best[0], old = this.champ ? this.champ.f : -1e9; let lap = 0; for (const c of cars) if (c.done && (!lap || c.done < lap)) lap = c.done;
    this.pool = best.map((c) => ({ w: c.w, f: c.f })).filter((e, i, a) => !i || a[i - 1].f - e.f > SAME); this.stale = top.f > old + 0.4 ? 0 : this.stale + 1; this.champ = { w: top.w, f: top.f }; if (lap && (!this.bestTime || lap < this.bestTime)) { this.bestTime = lap; this.bestBrain = cars.find((c) => c.done === lap).w; }
    const dist = Math.max(...cars.map((c) => c.best)), res = { gen: this.gen, dist: clamp((dist - tr.start) / (tr.len - tr.start), 0, 1), lap, finishers: cars.filter((c) => c.done).length, top: top.f }; this.hist.push(res); return res;
  }
  runGen() { while (!this.step()); const r = this.finish(); this.spawn(); return r; }
}
export function solo(tr, sp, cfg, w, d = 0, maxT = 100, k = 0) { const c = newCar(tr, d); c.inp = new Float32Array(nIn(cfg)); c.act = []; let o = [0, 0]; while (!c.dead && !c.done && c.t < maxT) { if (k-- <= 0) { k = 2; o = think(cfg, w, sense(tr, c, cfg, c.inp), c.act); } stepCar(tr, sp, c, o[0], o[1]); } return c; }

/* ---------- learning by watching: gradient descent on what the teacher did ---------- */
export function imitate(cfg, w0, data, epochs, r) { // data: [{i:Float32Array, s, g}]
  const L = shape(cfg), w = Float32Array.from(w0), m = new Float32Array(w.length), v = new Float32Array(w.length), g = new Float32Array(w.length); let t = 0, loss = 0; const off = [0]; for (let i = 1; i < L.length; i++) off[i] = off[i - 1] + L[i] * (L[i - 1] + 1);
  for (let e = 0; e < epochs; e++) {
    loss = 0; const B = 32; for (let q = 0; q < Math.ceil(data.length / B); q++) {
      g.fill(0); for (let b = 0; b < B; b++) {
        const x = data[(r() * data.length) | 0], a = [x.i]; think(cfg, w, x.i, a); a[0] = x.i; const O = a[L.length - 1]; const e0 = O[0] - x.s, e1 = O[1] - x.g; loss += e0 * e0 + 0.5 * e1 * e1; let dl = [e0 * (1 - O[0] * O[0]) + e0 * 0.05, 0.5 * (e1 * (1 - O[1] * O[1]) + e1 * 0.05)];
        for (let i = L.length - 1; i >= 1; i--) { const n = L[i - 1], P = a[i - 1], nd = new Array(n).fill(0); for (let j = 0; j < L[i]; j++) { const k = off[i - 1] + j * (n + 1); for (let z = 0; z < n; z++) { g[k + z] += dl[j] * P[z]; nd[z] += dl[j] * w[k + z]; } g[k + n] += dl[j]; } dl = nd.map((u, z) => u * (1 - P[z] * P[z])); }
      }
      t++; const lr = 0.02 * (1 - 0.7 * e / epochs); for (let i = 0; i < w.length; i++) { const G1 = g[i] / B + 1e-4 * w[i]; m[i] = 0.9 * m[i] + 0.1 * G1; v[i] = 0.99 * v[i] + 0.01 * G1 * G1; w[i] = clamp(w[i] - lr * (m[i] / (1 - Math.pow(0.9, t))) / (Math.sqrt(v[i] / (1 - Math.pow(0.99, t))) + 1e-6), -6, 6); }
    }
  }
  return { w, loss: loss / Math.max(1, data.length) };
}
