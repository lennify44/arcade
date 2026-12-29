// Every surface is drawn here once at start-up (seeded noise on canvases): colour, height -> normal map, roughness. No image files.
import * as T from '../lib/three.module.js';
import { rng } from './sim.js';
const cv = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
let aniso = 4; export const setAniso = (a) => { aniso = a; };
export function tileNoise(size, cells, seed, oct = 4) { // tileable value noise 0..1
  const out = new Float32Array(size * size); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const n = cells << o, r = rng(seed + o * 101), g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = r();
    for (let y = 0; y < size; y++) { const fy = y / size * n, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % n; for (let x = 0; x < size; x++) { const fx = x / size * n, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % n; out[y * size + x] += amp * ((g[y0 * n + x0] * (1 - sx) + g[y0 * n + x1] * sx) * (1 - sy) + (g[y1 * n + x0] * (1 - sx) + g[y1 * n + x1] * sx) * sy); } }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot; return out;
}
function tex(c, srgb, rx = 1, ry = 1) { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = aniso; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; }
function normalFrom(h, w, hh, k) { // height field -> tangent space normals
  const c = cv(w, hh), x = c.getContext('2d'), d = x.createImageData(w, hh); for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) { const l = h[j * w + (i + w - 1) % w], r = h[j * w + (i + 1) % w], u = h[((j + hh - 1) % hh) * w + i], b = h[((j + 1) % hh) * w + i]; let nx = (l - r) * k, ny = (b - u) * k; const s = 1 / Math.hypot(nx, ny, 1), q = (j * w + i) * 4; d.data[q] = (nx * s * 0.5 + 0.5) * 255; d.data[q + 1] = (ny * s * 0.5 + 0.5) * 255; d.data[q + 2] = (s * 0.5 + 0.5) * 255; d.data[q + 3] = 255; } x.putImageData(d, 0, 0); return c;
}
const paint = (w, h, f) => { const c = cv(w, h), x = c.getContext('2d'), d = x.createImageData(w, h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = (j * w + i) * 4, v = f(i, j); d.data[q] = v[0]; d.data[q + 1] = v[1]; d.data[q + 2] = v[2]; d.data[q + 3] = v[3] === undefined ? 255 : v[3]; } x.putImageData(d, 0, 0); return c; };

export function road(kind) { // u across the road, v along (24 m per tile). kind: asphalt | concrete | wet | deck
  const W = 512, H = 1024, r = rng(kind.length * 77 + 5), n1 = tileNoise(512, 4, 3, 5), n2 = tileNoise(512, 64, 9, 2), h = new Float32Array(W * H), rough = new Uint8ClampedArray(W * H);
  const base = { asphalt: [66, 67, 70], concrete: [128, 122, 112], wet: [40, 42, 48], deck: [104, 112, 124] }[kind];
  const c = paint(W, H, (i, j) => {
    const a = n1[(j % 512) * 512 + i], b = n2[((j * 1) % 512) * 512 + (i * 2) % 512], g = (r() - 0.5), u = i / W; let l = 0.82 + a * 0.36 + (b - 0.5) * 0.3 + g * 0.2;
    const lane = Math.exp(-Math.pow((Math.abs(u - 0.5) - 0.13) / 0.05, 2)); l *= 1 - 0.13 * lane; // rubbered tracks where the wheels go
    let hh = b * 0.7 + g * 0.5; const seam = (kind === 'concrete' || kind === 'deck') && (j % 256 < 4 || Math.abs(i - W / 2) < 2); if (seam) { l *= 0.55; hh -= 1.2; }
    h[j * W + i] = hh; rough[j * W + i] = kind === 'wet' ? 60 + 150 * Math.min(1, Math.max(0, a * 2.2 - 0.62)) : 205 + a * 40 - lane * 30; return [base[0] * l, base[1] * l, base[2] * l];
  });
  const x = c.getContext('2d');
  if (kind === 'deck') { for (let j = 128; j < H; j += 256) for (const i of [40, 216, 296, 472]) { x.fillStyle = '#333a44'; x.beginPath(); x.arc(i, j - 100, 5, 0, 7); x.fill(); x.fillStyle = '#aab4c0'; x.fillRect(i - 1, j - 104, 2, 2); } }
  else { for (let k = 0; k < 9; k++) { // cracks and patches
    x.strokeStyle = 'rgba(18,18,20,.55)'; x.lineWidth = 1 + r() * 1.4; x.beginPath(); let px = r() * W, py = r() * H; x.moveTo(px, py); for (let q = 0; q < 14; q++) { px += (r() - 0.5) * 46; py += (r() - 0.3) * 26; x.lineTo(px, py); } x.stroke(); }
    for (let k = 0; k < 3; k++) { const w = 60 + r() * 120, hh = 60 + r() * 160, px = r() * (W - w), py = r() * (H - hh); x.fillStyle = `rgba(20,20,23,${0.16 + r() * 0.16})`; x.fillRect(px, py, w, hh); x.strokeStyle = 'rgba(12,12,14,.6)'; x.lineWidth = 2; x.strokeRect(px, py, w, hh); } }
  const worn = (px, py, w, hh, col) => { x.fillStyle = col; for (let j = 0; j < hh; j += 2) for (let i = 0; i < w; i += 2) if (n2[(((py + j) | 0) % 512) * 512 + ((px + i) * 3 % 512)] + r() * 0.35 > 0.42) x.fillRect(px + i, py + j, 2, 2); };
  const line = kind === 'concrete' ? 'rgba(236,196,60,.9)' : 'rgba(232,230,222,.92)'; worn(12, 0, 8, H, line); worn(W - 20, 0, 8, H, line); for (let j = 0; j < H; j += 256) worn(W / 2 - 4, j + 30, 8, 128, line);
  const rc = paint(W, H, (i, j) => [0, rough[j * W + i], 0]);
  return { map: tex(c, 1), normalMap: tex(normalFrom(h, W, H, 0.9), 0), roughnessMap: tex(rc, 0) };
}
export function ice() {
  const S = 512, a = tileNoise(S, 3, 21, 5), b = tileNoise(S, 24, 31, 3), h = new Float32Array(S * S), r = rng(4);
  const c = paint(S, S, (i, j) => { const n = a[j * S + i], m = b[j * S + i], v = Math.max(0, 1 - Math.abs(n - 0.5) * 26); h[j * S + i] = m * 0.3 - v * 0.5; const l = 0.7 + n * 0.4; return [150 * l + v * 80, 194 * l + v * 55, 214 * l + v * 40]; });
  const x = c.getContext('2d'); x.strokeStyle = 'rgba(245,252,255,.6)'; for (let k = 0; k < 26; k++) { x.lineWidth = 0.6 + r() * 1.6; x.beginPath(); let px = r() * S, py = r() * S; x.moveTo(px, py); const an = r() * 6.3; for (let q = 0; q < 6; q++) { px += Math.cos(an + (r() - 0.5)) * 34; py += Math.sin(an + (r() - 0.5)) * 34; x.lineTo(px, py); } x.stroke(); }
  return { map: tex(c, 1), normalMap: tex(normalFrom(h, S, S, 0.8), 0) };
}
export function ground(kind) { // tileable surface for the surroundings
  const S = 512, a = tileNoise(S, 4, 41, 5), b = tileNoise(S, 48, 51, 3), d = tileNoise(S, 8, 61, 4), r = rng(8), h = new Float32Array(S * S);
  const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t], cl = (v) => Math.max(0, Math.min(1, v));
  const P = { grass: [[58, 78, 34], [112, 116, 56]], rock: [[146, 122, 98], [196, 170, 138]], snow: [[206, 218, 230], [246, 249, 252]], city: [[44, 46, 52], [62, 64, 70]], concrete: [[116, 116, 112], [152, 150, 143]] }[kind];
  const c = paint(S, S, (i, j) => { const n = a[j * S + i], m = b[j * S + i], e = d[j * S + i], g = r() - 0.5; let t = cl((n - 0.32) * 2.2), l = 0.86 + (m - 0.5) * 0.5 + g * 0.16; if (kind === 'grass') l += (r() < 0.5 ? -1 : 1) * 0.1 * m; if (kind === 'rock') { const st = Math.abs(((e * 6) % 1) - 0.5); l *= 0.8 + st * 0.5; } if (kind === 'snow') l = 0.95 + (m - 0.5) * 0.12 + g * 0.03; h[j * S + i] = kind === 'rock' ? m * 1.6 + e * 3 : m + g * 0.4; const q = mix(P[0], P[1], t); return [q[0] * l, q[1] * l, q[2] * l]; });
  return { map: tex(c, 1), normalMap: tex(normalFrom(h, S, S, kind === 'rock' ? 1.6 : kind === 'snow' ? 0.7 : 1.1), 0) };
}
export function stripes(a, b, n = 8, diag = 1) { const c = cv(256), x = c.getContext('2d'); x.fillStyle = a; x.fillRect(0, 0, 256, 256); x.fillStyle = b; const w = 256 / n; for (let i = -n; i < n * 2; i += 2) { x.beginPath(); x.moveTo(i * w, 0); x.lineTo((i + 1) * w, 0); x.lineTo((i + 1 + diag * n / 2) * w, 256); x.lineTo((i + diag * n / 2) * w, 256); x.fill(); } const r = rng(3); for (let i = 0; i < 1500; i++) { x.fillStyle = `rgba(20,18,16,${r() * 0.18})`; x.fillRect(r() * 256, r() * 256, 1 + r() * 4, 1 + r() * 2); } return tex(c, 1); }
export function pad() { const c = cv(128, 256), x = c.getContext('2d'); x.fillStyle = '#1a1406'; x.fillRect(0, 0, 128, 256); for (let k = 0; k < 4; k++) { x.fillStyle = k % 2 ? '#ffb000' : '#ffd24a'; const y = k * 64; x.beginPath(); x.moveTo(10, y + 50); x.lineTo(64, y + 8); x.lineTo(118, y + 50); x.lineTo(118, y + 32); x.lineTo(64, y - 10 + 0); x.lineTo(10, y + 32); x.fill(); } return tex(c, 1); }
export function checker() { const c = cv(256, 64), x = c.getContext('2d'); for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#f2f0e8' : '#15161a'; x.fillRect(i * 16, j * 16, 16, 16); } return tex(c, 1); }
export function sign(draw, w = 512, h = 256) { const c = cv(w, h), x = c.getContext('2d'); draw(x, w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = aniso; return t; }
export function windows(seed, lit = 0.35) { // night facades: colour map + emissive map
  const W = 256, H = 512, r = rng(seed), a = cv(W, H), b = cv(W, H), x = a.getContext('2d'), y = b.getContext('2d'); x.fillStyle = ['#2b2d34', '#34302e', '#262b33', '#3a3734'][seed % 4]; x.fillRect(0, 0, W, H); y.fillStyle = '#000'; y.fillRect(0, 0, W, H); const nx = 6 + seed % 3 * 2, ny = 20, cw = W / nx, ch = H / ny;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const px = i * cw + cw * 0.18, py = j * ch + ch * 0.2, w = cw * 0.64, h = ch * 0.56; x.fillStyle = '#12151b'; x.fillRect(px, py, w, h); x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(px, py + h, w, 2); if (r() < lit) { const v = 0.45 + r() * 0.55, warm = r() < 0.75; y.fillStyle = warm ? `rgb(${255 * v},${188 * v},${104 * v})` : `rgb(${170 * v},${205 * v},${255 * v})`; y.fillRect(px, py, w, h); if (r() < 0.4) { y.fillStyle = 'rgba(0,0,0,.6)'; y.fillRect(px, py, w, h * (0.2 + r() * 0.5)); } } }
  for (let i = 0; i < 4000; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.12})`; x.fillRect(r() * W, r() * H, 2, 2); } return { map: tex(a, 1), emissiveMap: tex(b, 1) };
}
