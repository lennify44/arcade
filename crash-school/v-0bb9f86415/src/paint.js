// what the class has left on the road: a green line at the furthest place so far, and names for the corners that eat the most cars
import * as T from '../lib/three.module.js';
import { frameAt } from './traffic.js';
const E = {}, FAT = '"Saira Stencil One", Impact, sans-serif', SEMI = '"Saira Semi Condensed", Arial, sans-serif', clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/* a piece of canvas that lies on the road from s to s + long */
class Sheet {
  constructor(add, px, py, rows = 11) {
    const c = this.cv = document.createElement('canvas'); c.width = px; c.height = py; this.x = c.getContext('2d'); this.rows = rows; const t = this.t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    const g = new T.BufferGeometry(), I = [], U = []; for (let i = 0; i < rows; i++) { const v = i / (rows - 1); U.push(0, v, 1, v); if (i) { const a = i * 2; I.push(a - 2, a - 1, a, a - 1, a + 1, a); } } this.P = new Float32Array(rows * 6); this.N = new Float32Array(rows * 6);
    g.setAttribute('position', new T.BufferAttribute(this.P, 3)); g.setAttribute('normal', new T.BufferAttribute(this.N, 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(U), 2)); g.setIndex(I);
    // the alpha of the picture belongs to the film passes: leave it alone
    const m = new T.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, side: T.DoubleSide, roughness: 0.75, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.16, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor });
    this.m = add(new T.Mesh(g, m)); this.m.renderOrder = 2; this.m.frustumCulled = false; this.m.visible = false;
  }
  lay(tr, s, long, half) { for (let i = 0; i < this.rows; i++) { const f = frameAt(tr, s + long * i / (this.rows - 1), E); for (let j = 0; j < 2; j++) { const d = j ? half : -half, k = i * 6 + j * 3; this.P[k] = f.px + f.rx * d + f.ux * 0.03; this.P[k + 1] = f.py + f.ry * d + f.uy * 0.03; this.P[k + 2] = f.pz + f.rz * d + f.uz * 0.03; this.N[k] = f.ux; this.N[k + 1] = f.uy; this.N[k + 2] = f.uz; } } const a = this.m.geometry.attributes; a.position.needsUpdate = a.normal.needsUpdate = true; this.m.visible = true; }
  draw(f) { const { x, cv } = this; x.clearRect(0, 0, cv.width, cv.height); x.textAlign = 'center'; x.textBaseline = 'middle'; f(x, cv.width, cv.height); this.t.needsUpdate = true; }
}
const wide = (x, t, px, w, f) => { x.font = `400 ${px}px ${f}`; const q = x.measureText(t).width; if (q > w) x.font = `400 ${Math.floor(px * w / q)}px ${f}`; };
export class RoadPaint {
  constructor(tr, add) { this.tr = tr; this.add = add; this.list = []; this.s = 0; this.still = 0; this.txt = ''; }
  free(s, long) { const tr = this.tr; if (s < tr.start + 3 || s + long > tr.len - 4) return 0; for (let i = s | 0; i <= s + long + 1; i++) if (!tr.floor[i] || tr.loop[i]) return 0; return 1; }
  place(s, long = 8) { for (let b = 0; b < 30; b += 2) if (this.free(s - long - b, long)) return s - long - b; return -1; }
  /* s: how far anybody came, 0 takes the line away */
  mile(s, dt) {
    const tr = this.tr; if (!s) { if (this.line) this.line.m.visible = this.num.m.visible = false; this.s = 0; this.txt = ''; return; }
    if (!this.line) { this.line = new Sheet(this.add, 64, 16, 2); this.line.m.material.emissiveIntensity = 0.7; this.line.draw((x, W, H) => { x.fillStyle = '#35d06d'; x.fillRect(0, 0, W, H); }); this.num = new Sheet(this.add, 512, 256); }
    if (Math.abs(s - this.s) > 0.05) { this.s = s; this.still = 0; let i = clamp(s, 0, tr.n - 1) | 0; while (i > 1 && !tr.floor[i]) i--; this.line.lay(tr, tr.floor[clamp(s, 0, tr.n - 1) | 0] ? s : i - 1, 0.4, tr.w[i] / 2 - 0.35); this.num.m.visible = false; return; }
    this.still += dt; if (this.still < 0.35 || this.num.m.visible || this.still > 9e8) return; this.still = 1e9; // it rests: say how far that was
    const p = this.place(s - 0.6, 5); if (p < 0 || this.list.some((q) => q.at > 0 && Math.abs(q.at - p) < 9)) return; const t = `${Math.round(100 * clamp((s - tr.start) / (tr.len - tr.start), 0, 1))} %`;
    if (t !== this.txt) { this.txt = t; this.num.draw((x, W, H) => { x.fillStyle = '#35d06d'; wide(x, t, 190, W - 20, FAT); x.fillText(t, W / 2, H * 0.4); x.font = `700 52px ${SEMI}`; x.fillText('FURTHEST', W / 2, H * 0.87); }); } this.num.lay(tr, p, 5, 2.7);
  }
  /* list of [s, name, crashes] */
  names(list) {
    while (this.list.length > list.length) { const q = this.list.pop(); q.sh.m.visible = false; (this.spare || (this.spare = [])).push(q.sh); }
    list.forEach(([s, name, n], i) => {
      const q = this.list[i] || (this.list[i] = { sh: (this.spare && this.spare.pop()) || new Sheet(this.add, 1024, 512) }), key = name + n; if (q.key === key) return; q.key = key; if (q.s !== s) { q.s = s; q.at = this.place(s - 5, 8); if (q.at > 0) q.sh.lay(this.tr, q.at, 8, Math.min(5.2, this.tr.w[q.at | 0] / 2 - 1)); else q.sh.m.visible = false; } if (q.at < 0) return;
      q.sh.draw((x, W, H) => {
        const up = name.toUpperCase(), sp = up.indexOf(' '), two = sp > 0 ? [up.slice(0, sp), up.slice(sp + 1)] : [up]; x.fillStyle = '#f2efe6'; two.forEach((t, k) => { wide(x, t, 178, W - 40, FAT); x.fillText(t, W / 2, H * (two.length > 1 ? 0.19 + k * 0.345 : 0.35)); });
        x.fillStyle = '#f6b90c'; x.font = `700 92px ${SEMI}`; x.fillText(`${n.toLocaleString('en')} CRASHES`, W / 2, H * 0.87); x.globalCompositeOperation = 'destination-out'; for (let k = 0; k < 420; k++) { const a = Math.sin(k * 12.9898) * 43758.5453, b = Math.sin(k * 78.233) * 12543.123, r = 1 + (k % 5); x.globalAlpha = 0.35 + (k % 4) * 0.15; x.fillRect((a - Math.floor(a)) * W, (b - Math.floor(b)) * H, r * 3, r); } x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
      });
    });
  }
}
