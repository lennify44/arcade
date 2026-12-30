// Photo textures and skies, loaded only when the player switches "Photo textures" on. Files: ../assets/ (all CC0, see CREDITS.txt there).
// loadHD(look) -> { kind, road, ground, ground2, concrete, ice, sky }. roadPaint + roadHD, groundHD and iceHD turn a MeshStandardMaterial into the photo version.
// The shaders use their own uniforms, never material.map: World.clear() must not dispose the shared photos (freeHD does that).
import * as T from '../lib/three.module.js';
import { rng } from './sim.js';
import { tileNoise, sign } from './textures.js';

// tile = metres one picture covers, n = normal strength, r = roughness [gain, offset], reg = regular pattern, never mix it with a turned copy
const SET = {
  asA: { tile: 2, n: 0.9, r: [1, 0] }, asB: { tile: 2, n: 0.8, r: [0.5, 0.52] }, grass: { tile: 1.5, n: 0.8, r: [0.5, 0.62] }, cliff: { tile: 20, n: 1.1, r: [1, 0] },
  snow: { tile: 3, n: 0.7, r: [0.6, 0.42] }, ice: { tile: 4.5, n: 0.5, r: [1, 0] }, conc: { tile: 3, n: 0.9, r: [0.8, 0.2] }, plate: { tile: 1.5, n: 0.65, r: [0.7, 0.26], reg: 1 },
};
// Skies: upper half only, already turned so that the sun has the azimuth of LOOK[..].sun. sun = brightest spot as it is in the picture, hor = mean colour at the horizon (linear)
const SKY = {
  s0: { sun: [0.536, 0.74, 0.407], hor: [0.344, 0.376, 0.455] }, s1: { sun: [-0.775, 0.08, 0.627], hor: [0.494, 0.33, 0.296] }, s2: { sun: [0.52, 0.302, -0.799], hor: [0.058, 0.098, 0.164], aur: 1 },
  s3: { sun: [-0.517, 0.625, 0.585], hor: [0.117, 0.059, 0.121], city: 1 }, s4: { sun: [0.883, 0.151, -0.444], hor: [0.46, 0.374, 0.251] },
};
// what each world needs (ice everywhere: players build their own tracks); kind = roadPaint() style that fits
export const HD = [
  { road: 'asA', ground: 'grass', concrete: 'conc', ice: 'ice', sky: 's0', kind: 'race' },
  { road: 'asB', ground: 'grass', ground2: 'cliff', concrete: 'conc', ice: 'ice', sky: 's1', kind: 'coast' },
  { road: 'asA', ground: 'snow', ground2: 'cliff', concrete: 'conc', ice: 'ice', sky: 's2', kind: 'cold' },
  { road: 'asA', ground: 'asB', concrete: 'conc', ice: 'ice', sky: 's3', kind: 'wet' },
  { road: 'conc', ground: 'grass', ground2: 'cliff', concrete: 'conc', ice: 'ice', sky: 's4', kind: 'deck' },
  { road: 'plate', ground: 'cliff', concrete: 'conc', ice: 'ice', kind: 'plate' },
];
/* ---------- loading ---------- */
const url = (f) => new URL('../../assets/' + f + '.webp', import.meta.url).href, aniso = () => { const t = sign(() => {}, 1, 1), a = t.anisotropy; t.dispose(); return a; }; // the value given to setAniso()
async function tex(f, srgb, mip = 1) {
  const i = new Image(); i.decoding = 'async'; await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error('photo texture not loaded: ' + f)); i.src = url(f); }); if (i.decode) await i.decode().catch(() => {});
  const t = new T.Texture(i); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = aniso(); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.generateMipmaps = !!mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; t.needsUpdate = true; return t;
}
const all = async (a) => { const r = await Promise.allSettled(a), bad = r.find((q) => q.status === 'rejected'); if (bad) { for (const q of r) if (q.value) q.value.dispose(); throw bad.reason; } return r.map((q) => q.value); };
async function part(n) {
  if (SKY[n]) { const [map, gain] = await all([tex(n + '_c', 1), tex(n + '_g', 0, 0)]); for (const t of [map, gain]) { t.wrapT = T.ClampToEdgeWrapping; t.anisotropy = 1; } return new Sky(SKY[n], map, gain); }
  const [map, normalMap, ormMap] = await all([tex(n + '_c', 1), tex(n + '_n', 0), tex(n + '_o', 0)]); return { name: n, map, normalMap, ormMap, ...SET[n], dispose() { map.dispose(); normalMap.dispose(); ormMap.dispose(); } };
}
const parts = new Map(), worlds = new Map(), KEYS = ['road', 'ground', 'ground2', 'concrete', 'ice', 'sky']; // several worlds share a set: users are counted
const names = (look) => [...new Set(KEYS.map((k) => HD[look][k]).filter(Boolean))];
export function loadHD(look) {
  if (worlds.has(look)) return worlds.get(look); const w = HD[look], use = names(look).map((n) => { const q = parts.get(n) || { n: 0, p: part(n) }; q.n++; parts.set(n, q); return [n, q.p]; });
  const p = (async () => { const r = await Promise.allSettled(use.map((u) => u[1])), bad = r.find((q) => q.status === 'rejected'); if (bad) { if (worlds.get(look) === p) freeHD(look); throw bad.reason; } const by = Object.fromEntries(use.map(([n], i) => [n, r[i].value])), out = { kind: w.kind }; for (const k of KEYS) out[k] = w[k] ? by[w[k]] : null; return out; })();
  worlds.set(look, p); return p;
}
export function freeHD(look) { // also after a failed load, so the next loadHD tries again
  if (!worlds.has(look)) return; worlds.delete(look); for (const n of names(look)) { const q = parts.get(n); if (q && --q.n <= 0) { parts.delete(n); q.p.then((s) => s.dispose(), () => {}); } }
}
/* ---------- sky ---------- */
const NOISE = `float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);} float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);} float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}`;
// skyPhoto(dir): linear colour of the photo sky, dir.y >= 0. For other shaders too (water): add the uniforms of sky.uniforms(lod), lod 0 sharp .. 5 soft
export const SKY_GLSL = `uniform sampler2D skyC,skyG; uniform float skyL; vec2 skyUv(vec3 n){ return vec2(atan(n.z,n.x)*.15915494+.5,asin(clamp(n.y,0.,1.))*.63661977); } vec3 skyAt(vec2 u){ return textureLod(skyC,u,skyL).rgb*exp2(textureLod(skyG,u,0.).r*5.3219281); } vec3 skyPhoto(vec3 n){ return skyAt(skyUv(n)); }`;
class Sky {
  constructor(o, map, gain) { this.map = map; this.gain = gain; this.rotation = 0; this.exposure = 1; this.sunDir = new T.Vector3(...o.sun).normalize(); this.hor = new T.Color(...o.hor); this.o = o; }
  uniforms(lod = 0) { return { skyC: { value: this.map }, skyG: { value: this.gain }, skyL: { value: lod } }; }
  // has the uniforms of skyMat() in world.js (low, time, night) and takes its place on the sky sphere. env 1 = version for the reflections
  material({ low = this.hor, env = 0, aurora = this.o.aur || 0 } = {}) {
    return new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { ...this.uniforms(env ? 3 : 0), low: { value: new T.Color(low) }, time: { value: 0 }, night: { value: 0 }, exp: { value: this.exposure }, aur: { value: aurora } }, defines: { ENV: env ? 1 : 0, CITY: this.o.city ? 1 : 0 },
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 low; uniform float time,night,exp,aur; ${NOISE} ${SKY_GLSL}
      float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
      void main(){ vec3 n=normalize(d); float h=n.y;
      #if ENV
        vec3 c=skyPhoto(vec3(n.x,abs(h),n.z)); c=mix(c,low*.35,smoothstep(.02,-.12,h));
      #if CITY
        float a=atan(n.z,n.x)*9.549,i=floor(a),r=h2(vec2(i,3.)),r2=h2(vec2(i,9.)),f=fract(a); vec3 q=r2<.34?vec3(1.,.08,.5):r2<.6?vec3(.1,.65,1.):r2<.86?vec3(1.,.55,.2):vec3(.7,.75,1.); // signs and windows of the city, only seen in reflections
        c+=q*step(.35,r)*smoothstep(.16,.24,f)*smoothstep(.84,.72,f)*smoothstep(.0,.03,h)*smoothstep(.1+r*.34,.06+r*.3,h)*(1.2+5.*r2*r);
      #endif
      #else
        vec2 u=skyUv(n),s=vec2(textureSize(skyC,0)),k=u*s*.3; u+=(vec2(fbm(k),fbm(k+37.))-.5)*1.4/s; // tiny warp: enlarged cloud edges stay crisp
        vec3 c=skyAt(vec2(u.x,max(u.y,.5/s.y))); c=mix(c,low,smoothstep(.05,-.01,h)*.4); c=mix(c,low,smoothstep(.002,-.06,h));
        if(night>0.&&h>-.05){ vec3 q=n*58.,id=floor(q); float b=0.; for(int i=0;i<8;i++){ vec3 o=floor(id+vec3(float(i&1),float((i>>1)&1),float(i>>2))+.001); float r=h3(o); if(r>.86){ vec3 p=o+vec3(h3(o+7.),h3(o+13.),h3(o+29.)); float d2=length(q-normalize(p)*58.); b+=smoothstep(.1+.09*h3(o+3.),.0,d2)*(.25+pow(h3(o+5.),4.)*2.6)*step(abs(length(p)-58.),.75); } } c=mix(c,vec3(.008,.011,.028)+c*.05,night)+vec3(.9,.95,1.)*b*night*smoothstep(-.05,.25,h); }
      #endif
        if(aur>0.&&h>0.){ vec2 q2=normalize(n.xz+1e-5); float w=fbm(q2*3.+vec2(time*.02,h*1.2)),b2=(h-.28-w*.22)/.13,ray=.55+.45*vn(q2*46.+vec2(w*9.,time*.12)); c+=aur*exp2(-b2*b2*1.4427)*ray*mix(vec3(.08,.85,.5),vec3(.35,.25,.8),smoothstep(.3,.62,h))*.62; }
        gl_FragColor=vec4(min(c*exp,vec3(40.)),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
      }` });
  }
  env(pm, opt = {}) { // light and reflections: scene.environment = sky.env(pmremGenerator).texture (the caller disposes the returned target)
    const s = new T.Scene(), m = this.material({ ...opt, env: 1 }), b = new T.Mesh(new T.SphereGeometry(50, 48, 32), m); s.add(b); const rt = pm.fromScene(s, 0.012); b.geometry.dispose(); m.dispose(); return rt;
  }
  dispose() { this.map.dispose(); this.gain.dispose(); }
}
/* ---------- shared shader code ---------- */
let nz = null; // four seamless noises in one small picture
function noiseTex() {
  if (nz) return nz; const S = 256, n = [[4, 301, 5], [8, 317, 4], [32, 331, 3], [16, 349, 4]].map(([c, s, o]) => tileNoise(S, c, s, o)), d = new Uint8Array(S * S * 4); n.forEach((a, k) => { let lo = 1, hi = 0; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < a.length; i++) d[i * 4 + k] = (a[i] - lo) / (hi - lo) * 255; });
  nz = new T.DataTexture(d, S, S); nz.wrapS = nz.wrapT = T.RepeatWrapping; nz.magFilter = T.LinearFilter; nz.minFilter = T.LinearMipmapLinearFilter; nz.generateMipmaps = true; nz.needsUpdate = true; return nz;
}
const COMMON = `varying vec3 vHW; varying vec2 vHU; uniform sampler2D hC,hN,hO,hZ; uniform float hT,hS; uniform vec2 hG; uniform vec3 hTint;
const mat2 hR=mat2(.7986,.6018,-.6018,.7986);
vec3 hdN=vec3(0.),hdO=vec3(1.,.8,0.),hdGlow=vec3(0.); float hdSnow=0.; // results: view space normal, occlusion/roughness/metal, light, snow cover
// two samples, the second one turned and scaled, mixed in patches: no visible repetition
void hdTwo(vec2 p,float k,out vec3 c,out vec2 n,out vec3 o){ vec2 q=hR*p*.77+vec2(.31,.64); c=mix(texture2D(hC,p).rgb,texture2D(hC,q).rgb,k); n=mix(texture2D(hN,p).xy*2.-1.,(texture2D(hN,q).xy*2.-1.)*hR,k); o=mix(texture2D(hO,p).rgb,texture2D(hO,q).rgb,k); o.g=o.g*hG.x+hG.y; }
// tangent frame from screen derivatives, p in metres
void hdFrame(vec3 N,vec2 p,out vec3 t,out vec3 b){ vec3 P=-vViewPosition,q0=dFdx(P),q1=dFdy(P); vec2 a=dFdx(p),c=dFdy(p); vec3 x=cross(q1,N),y=cross(N,q0); t=x*a.x+y*c.x; b=x*a.y+y*c.y; float d=max(dot(t,t),dot(b,b)),s=d==0.?0.:inversesqrt(d); t*=s; b*=s; }
`;
function patch(m, key, uni, decl, main) { // chains with an onBeforeCompile that is already there; mirror() from fx-hd.js may come afterwards
  const old = m.onBeforeCompile, ok = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.userData.hd = uni;
  m.onBeforeCompile = function (s, r) {
    if (old) old.call(this, s, r); Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHW; varying vec2 vHU;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 hw=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nhw=instanceMatrix*hw;\n#endif\nvHW=(modelMatrix*hw).xyz; vHU=uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + COMMON + decl).replace('#include <map_fragment>', '#include <map_fragment>\n' + main)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(roughness*hdO.g,.03,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=hdO.b;').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(hdN);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=hdGlow;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=hdO.r; reflectedLight.indirectSpecular*=mix(1.,hdO.r,.7);');
  };
  m.customProgramCacheKey = () => 'hd' + key + ok; m.needsUpdate = true; return m;
}
const base = (set, o) => ({ hC: { value: set.map }, hN: { value: set.normalMap }, hO: { value: set.ormMap }, hZ: { value: noiseTex() }, hT: { value: 1 / (o.tile || set.tile) }, hS: { value: set.n * (o.normal === undefined ? 1 : o.normal) }, hG: { value: new T.Vector2(...set.r) }, hTint: { value: new T.Color(o.tint || '#ffffff') } });
/* ---------- road ---------- */
// wear 0..1 of the painted lines, dust = [colour, amount] along the edges, slab = joints every [across, along] metres, the rest: how many of each on 48 m
const KIND = {
  race: { wear: 0.35, rubber: 1, dust: ['#6d6656', 0.35], centre: 0, cracks: 5, tar: 2, patches: 2, marks: 16 },
  coast: { wear: 0.55, rubber: 0.6, dust: ['#a08a68', 0.8], centre: 1, cracks: 16, tar: 9, patches: 5, marks: 9 },
  cold: { wear: 0.5, rubber: 0.5, dust: ['#6f747a', 0.4], centre: 1, snow: 0.8, cracks: 13, tar: 5, patches: 3, marks: 6 },
  wet: { wear: 0.45, rubber: 0.4, dust: ['#1d1b1c', 0.5], centre: 1, wet: 1, cracks: 7, tar: 6, patches: 5, marks: 7 },
  deck: { wear: 0.5, rubber: 0.5, dust: ['#6b6256', 0.45], centre: 0, slab: [4, 6], cracks: 5, tar: 0, patches: 0, marks: 9 },
  plate: { wear: 0.5, rubber: 0.45, dust: ['#4a4a50', 0.3], centre: 0, slab: [3, 3], cracks: 0, tar: 0, patches: 0, marks: 7 },
};
// everything on the road that is not the surface itself, 48 m long (2 units of v). Four data channels: r tar (black, shiny), g rubber, b cracks and joints, a repair patches (128 = none)
export function roadPaint(kind) {
  const K = KIND[kind], W = 1024, H = 2048, X = W / 12, Y = H / 48, r = rng(kind.length * 131 + kind.charCodeAt(0)), mk = (bg) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = bg; x.fillRect(0, 0, W, H); return x; }, a = mk('#000'), p = mk('rgb(128,128,128)');
  const wrap = (x, f) => { for (const o of [-H, 0, H]) { x.save(); x.translate(0, o); f(x); x.restore(); } }; a.globalCompositeOperation = 'lighter'; a.lineCap = a.lineJoin = 'round';
  const line = (pts, col, w) => wrap(a, (x) => { for (let i = 1; i < pts.length; i++) { x.strokeStyle = col(pts[i][2]); x.lineWidth = w * (pts[i][3] || 1); x.beginPath(); x.moveTo(pts[i - 1][0], pts[i - 1][1]); x.lineTo(pts[i][0], pts[i][1]); x.stroke(); } });
  const walk = (x, y, ang, len, wob, step = 0.16) => { const o = []; let q = ang; const n = Math.max(4, len / step | 0); for (let i = 0; i <= n; i++) { const e = Math.min(1, Math.min(i, n - i) / 4); o.push([x * X, y * Y, 0.35 + 0.65 * e * (0.6 + 0.4 * r()), 0.5 + r()]); q += (r() - 0.5) * wob; q += (ang - q) * 0.12; x += Math.cos(q) * step; y += Math.sin(q) * step; } return o; };
  const red = (v) => `rgba(255,0,0,${v})`, grn = (v) => `rgba(0,255,0,${v})`, blu = (k) => (v) => `rgba(0,0,255,${v * k})`, grey = (t) => `rgb(${t | 0},${t | 0},${t | 0})`;
  for (let i = 0; i < K.patches; i++) { const w = 1.2 + r() * 3.4, h = 1.6 + r() * 6, x0 = r() < 0.5 ? r() * 2 : 12 - w - r() * 2, y0 = r() * 48, t = r() < 0.7 ? 88 - r() * 45 : 153 + r() * 30; wrap(p, (x) => { x.fillStyle = grey(t); x.fillRect(x0 * X, y0 * Y, w * X, h * Y); }); if (r() < 0.8) for (const s of [[x0, y0, x0 + w, y0], [x0 + w, y0, x0 + w, y0 + h], [x0 + w, y0 + h, x0, y0 + h], [x0, y0 + h, x0, y0]]) { const n = 26, o = []; for (let k = 0; k <= n; k++) o.push([(s[0] + (s[2] - s[0]) * k / n + (r() - 0.5) * 0.03) * X, (s[1] + (s[3] - s[1]) * k / n + (r() - 0.5) * 0.05) * Y, 0.55 + 0.45 * r(), 0.7 + r() * 0.6]); line(o, red, 4.2); } }
  if (K.slab) {
    const [sw, sl] = K.slab; for (let y = 0; y < 48; y += sl) for (let x = 0; x < 12; x += sw) { p.fillStyle = grey(128 + (r() - 0.5) * 34); p.fillRect(x * X, y * Y, sw * X, sl * Y); } a.fillStyle = 'rgba(0,0,255,.9)'; for (let y = 0; y < 48; y += sl) a.fillRect(0, y * Y - 1, W, 2); for (let x = sw; x < 12; x += sw) a.fillRect(x * X - 1.5, 0, 3, H);
    if (kind === 'plate') for (let y = 0; y < 48; y += sl) for (let x = 0; x < 12; x += sw) for (const [i, j] of [[0.16, 0.16], [sw - 0.16, 0.16], [0.16, sl - 0.16], [sw - 0.16, sl - 0.16]]) { a.beginPath(); a.ellipse((x + i) * X, (y + j) * Y, 4.2, 2.1, 0, 0, 7); a.fill(); } // bolts
  } else line(walk(6, 0, Math.PI / 2, 47.6, 0.02, 0.4), blu(0.55), 1.6); // lengthwise joint between the two lanes
  for (let i = 0; i < K.cracks; i++) { const along = r() < 0.55, x = along ? [2.4, 4.6, 7.4, 9.6][r() * 4 | 0] + (r() - 0.5) : r() * 6, y = r() * 48, o = walk(x, y, along ? Math.PI / 2 : (r() - 0.5) * 0.5, along ? 2 + r() * 7 : 2 + r() * 6, 1.1, 0.1); line(o, blu(1), 1.15); for (let k = 9; k < o.length; k += 8 + (r() * 16 | 0)) line(walk(o[k][0] / X, o[k][1] / Y, r() * 6.3, 0.4 + r() * 1.3, 1.1, 0.1), blu(0.8), 0.9); }
  for (let i = 0; i < K.tar; i++) { const along = r() < 0.5; line(walk(along ? 1.5 + r() * 9 : r() * 3, r() * 48, along ? Math.PI / 2 : (r() - 0.5) * 0.3, along ? 3 + r() * 9 : 4 + r() * 8, 0.5), red, 4.4); } // cracks sealed with bitumen
  for (let i = 0; i < K.marks; i++) { // tyre marks, mostly in pairs
    const x = 6 + (r() + r() - 1) * 3.4, y = r() * 48, len = 5 + r() * 17, k = 0.1 + r() * r() * 0.5, dr = (r() - 0.5) * 0.1, bend = (r() - 0.5) * 0.004, n = 40, twin = r() < 0.75 ? [-0.8, 0.8] : [0];
    for (const s of twin) wrap(a, (g) => { g.lineCap = 'butt'; const f = (t) => [(x + s + dr * t * len + bend * (t * len) ** 2) * X, (y + t * len) * Y]; for (let z = 0; z < n; z++) { const q = f(z / n), w = f((z + 1) / n), e = k * Math.min(1, z / 5, (n - z) / 14); for (const [d, lw, v] of [[0, 17, 1], [-6, 3, 0.5], [6, 3, 0.5]]) { g.strokeStyle = grn(e * v); g.lineWidth = lw; g.beginPath(); g.moveTo(q[0] + d, q[1]); g.lineTo(w[0] + d, w[1]); g.stroke(); } } });
  }
  const A = a.getImageData(0, 0, W, H).data, B = p.getImageData(0, 0, W, H).data, d = new Uint8Array(W * H * 4); for (let i = 0; i < d.length; i += 4) { d[i] = A[i]; d[i + 1] = A[i + 1]; d[i + 2] = A[i + 2]; d[i + 3] = B[i]; }
  const map = new T.DataTexture(d, W, H); map.wrapT = T.RepeatWrapping; map.magFilter = T.LinearFilter; map.minFilter = T.LinearMipmapLinearFilter; map.generateMipmaps = true; map.anisotropy = aniso(); map.needsUpdate = true; return { map, kind, dispose() { map.dispose(); } };
}
// m: MeshStandardMaterial without maps. uv: u 0..1 across, v 24 m per unit. o: width (metres), tint, normal, centre 0/1, wear, snow, wet, lines 0,
// neon [colour, strength] = glowing rail along both sides, mirrored in the wet road (only without the screen space mirrors of fx-hd.js)
export function roadHD(m, set, paint, o = {}) {
  const K = { ...KIND[paint.kind], ...o }, u = { ...base(set, o), hP: { value: paint.map }, hW: { value: o.width || 12 }, hK: { value: new T.Vector4(K.wear, K.rubber, K.snow || 0, K.wet || 0) }, hDu: { value: new T.Color(K.dust[0]) }, hDa: { value: K.dust[1] }, hL: { value: new T.Vector2(K.lines === 0 ? 0 : 1, K.centre || 0) }, hNe: { value: new T.Color(0, 0, 0) } };
  if (o.neon) u.hNe.value.set(o.neon[0]).multiplyScalar(o.neon[1] === undefined ? 1 : o.neon[1]); m.color.set('#ffffff'); m.roughness = 1; m.metalness = 0;
  return patch(m, 'road' + (K.wet ? 'W' : '') + (K.snow ? 'S' : '') + (set.reg ? 'R' : ''), u, `uniform sampler2D hP; uniform float hW,hDa; uniform vec4 hK; uniform vec3 hDu,hNe; uniform vec2 hL;\n${K.wet ? '#define HWET\n' : ''}${K.snow ? '#define HSNOW\n' : ''}`, `
  { float x=(vHU.x-.5)*hW,e=hW*.5-abs(x),d=length(vViewPosition),fw=max(fwidth(x),.0005); vec2 p=vec2(x,vHU.y*24.);
    vec4 z1=texture2D(hZ,p*.031),z2=texture2D(hZ,p*.0083+.4),z3=texture2D(hZ,p*.17+.2);
    vec3 c,o; vec2 n; hdTwo(p*hT,${set.reg ? '0.' : 'smoothstep(.42,.58,z1.g)'},c,n,o); float far=smoothstep(14.,75.,d);
    vec3 big=texture2D(hC,p*hT*.137+.21).rgb; float mean=dot(textureLod(hC,p,9.).rgb,vec3(.3333)),g=dot(c,vec3(.3333))/mean; c=mix(c,c*big/mean,${set.reg ? '0.' : '.18+.3*far'})*hTint;
    vec4 q=texture2D(hP,vec2(vHU.x,vHU.y*.5));
    c*=mix(.8,1.2,z2.r)*mix(.88,1.12,z1.r); // large stains
    float pt=(q.a-.502)*2.; c*=1.+pt*(pt<0.?1.:.8); o.g+=pt*.1; n*=1.+.5*min(pt,0.); // repairs
    c=mix(c,hDu*(.5+.7*z3.b),hDa*smoothstep(2.4,.3,e+(z3.g-.5)*1.6)*smoothstep(.25,.75,z1.b*.5+z3.r*.5)); // dust and grit collect along the edges
    float ln=exp(-pow((abs(x+(z1.a-.5)*.7)-1.35)/.62,2.))*hK.y*(.5+.5*z2.g); // two darker tracks where everybody drives
    float rb=clamp(q.g*(.55+.3*g),0.,1.); c*=1.-.3*ln; c=mix(c,vec3(.018),rb*.8); o.g-=.09*ln+.12*rb; n*=1.-.35*ln-.35*rb;
    c=mix(c,c*.2,q.b*.85); o.g=mix(o.g,.95,q.b); o.r*=1.-.5*q.b;
    float ta=smoothstep(.25,.6,q.r); c=mix(c,vec3(.014,.014,.016),ta*.92); o.g=mix(o.g,.55,ta); n*=1.-.8*ta;
    float w2=.075,l1=clamp((w2-abs(e-.86))/fw+.5,0.,1.)*min(1.,.15/fw)*hL.x,dy=mod(p.y,12.),dash=smoothstep(0.,.06,dy)*smoothstep(3.06,3.,dy),l2=clamp((.06-abs(x))/fw+.5,0.,1.)*min(1.,.12/fw)*hL.y*dash,ls=max(l1,l2); // painted lines, worn off where the stones stick out
    float worn=smoothstep(hK.x*.95-.22,hK.x*.95+.2,z3.b*.42+z1.b*.34+(g-.7)*.42)*(1.-.75*q.b)*(1.-.8*ta); ls*=mix(worn,.75,far*.5); c=mix(c,vec3(.62,.615,.58)*mix(.8,1.06,z3.r),ls); o.g=mix(o.g,.55,ls); n*=1.-.45*ls;
    #ifdef HSNOW
    { float s=smoothstep(3.4,.2,e+(z3.r-.5)*3.2)*.95+.55*smoothstep(.56,.8,texture2D(hZ,p*vec2(.21,.035)).g)*smoothstep(.45,.7,z1.r); s=clamp(s*(1.-.55*ln),0.,1.); s=smoothstep(.18,.75,s+(.9-g)*.3)*hK.z; hdSnow=s; c=mix(c,vec3(.74,.8,.88)*(.88+.2*z3.b),s); o.g=mix(o.g,.82,s); n=mix(n,(vec2(z3.b,z3.a)-.5)*.5,s*.7); }
    #endif
    n*=hS*mix(1.,.12,far); vec3 N=normalize(vNormal),t,b; hdFrame(N,p,t,b); o.g=clamp(o.g+.06*far,.05,1.);
    #ifdef HWET
    { float rut=exp(-pow((abs(x)-1.5)/.7,2.)),lv=z1.r*.62+z2.b*.18+z3.r*.2+.1*rut+.17*smoothstep(2.6,.6,e)-(g-1.)*.035,pud=smoothstep(.525,.57,lv),rim=smoothstep(.43,.54,lv); // the water level follows the ruts and the grain
      c*=mix(.62,.4,rim); c*=1.-.25*pud; o.g=mix(mix(o.g*.58,.26,.6+.4*rim),.035,pud); n=mix(n*mix(.75,.4,rim),(vec2(texture2D(hZ,p*.35).g,texture2D(hZ,p*.35+.5).g)-.5)*.012,pud); o.g=max(o.g,.03+.1*far*(1.-pud)); o.r=mix(o.r,1.,pud); }
    #endif
    hdN=normalize(N+t*n.x+b*n.y);
    #ifdef HWET
    { vec3 V=normalize(vViewPosition),R=reflect(-V,hdN); float rx=dot(R,normalize(t)),rn=max(dot(R,N),0.),s=rx<0.?-1.:1.,L=(s*hW*.5-x)/(abs(rx)<.001?s*.001:rx),h=rn*L,k=.05+o.g*o.g*L*1.3,fr=.03+.97*pow(1.-max(dot(hdN,V),0.),5.); hdGlow=hNe*fr*(exp(-pow((h-.76)/k,2.))*.05/k)*exp(-L*.03); }
    #endif
    hdO=o; diffuseColor.rgb*=c; }`);
}
/* ---------- ground, rock, concrete ---------- */
// World space, needs no uv. o: tile, tint, normal, tri 1 = from three sides (walls, rocks, columns), set2 + slope [from, to] = second set where it is steep (y of the normal),
// mow 1 = lawn stripes, wet 1 = puddles, shore = height of the water (dark wet band above it), macro = strength of the large stains
export function groundHD(m, set, o = {}) {
  if (o.wet && !o.tint) o = { ...o, tint: '#85858f' }; // wet ground is dark
  const two = o.set2, u = { ...base(set, o), hM: { value: new T.Vector2(o.macro === undefined ? 1 : o.macro, o.shore === undefined ? -1e5 : o.shore) }, hSl: { value: new T.Vector2(...(o.slope || [0.62, 0.8])) } }; if (two) Object.assign(u, { h2C: { value: two.map }, h2N: { value: two.normalMap }, h2O: { value: two.ormMap }, h2T: { value: 1 / (o.tile2 || two.tile) }, h2S: { value: two.n }, h2G: { value: new T.Vector2(...two.r) }, h2Tint: { value: new T.Color(o.tint2 || '#ffffff') } });
  m.color.set('#ffffff'); m.roughness = 1; m.metalness = 0;
  const tri = (C, Nn, O, t, s, G) => `vec3 w=pow(abs(N),vec3(5.)); w/=w.x+w.y+w.z; vec3 P=vHW*${t}; c=texture2D(${C},P.zy).rgb*w.x+texture2D(${C},P.xz).rgb*w.y+texture2D(${C},P.xy).rgb*w.z; vec2 a=texture2D(${Nn},P.zy).xy*2.-1.,b=texture2D(${Nn},P.xz).xy*2.-1.,e=texture2D(${Nn},P.xy).xy*2.-1.; nn=(vec3(0.,a.y,a.x)*w.x+vec3(b.x,0.,b.y)*w.y+vec3(e.x,e.y,0.)*w.z)*${s}; o=texture2D(${O},P.zy).rgb*w.x+texture2D(${O},P.xz).rgb*w.y+texture2D(${O},P.xy).rgb*w.z; o.g=o.g*${G}.x+${G}.y;`;
  return patch(m, 'gnd' + (o.tri ? 'T' : '') + (two ? '2' : '') + (o.wet ? 'W' : '') + (o.mow ? 'M' : ''), u, `uniform vec2 hM,hSl; ${two ? 'uniform sampler2D h2C,h2N,h2O; uniform float h2T,h2S; uniform vec2 h2G; uniform vec3 h2Tint;' : ''}\n`, `
  { float d=length(vViewPosition),far=smoothstep(12.,90.,d); vec3 N=inverseTransformDirection(normalize(vNormal)*(gl_FrontFacing?1.:-1.),viewMatrix),c,o,nn; vec2 p=vHW.xz; vec4 z1=texture2D(hZ,p*.021),z2=texture2D(hZ,p*.0031+.4),z3=texture2D(hZ,p*.11+.2);
    ${o.tri ? `{ ${tri('hC', 'hN', 'hO', 'hT', 'hS', 'hG')} }` : `{ vec2 n; hdTwo(p*hT,smoothstep(.42,.58,z3.g),c,n,o); vec3 mid=texture2D(hC,p*hT*.113+.3).rgb,mean=textureLod(hC,p,9.).rgb; c=mix(c,c*mid/max(mean,vec3(.01)),.25+.45*smoothstep(6.,50.,d)); nn=vec3(n.x,0.,n.y)*hS; }`}
    c*=hTint; ${o.mow ? 'float aw=fwidth(p.x)*.28+.05,mw=smoothstep(-aw,aw,sin(p.x*.5712+(z3.r-.5)*.25)); c*=mix(.86,1.12,mw)*mix(vec3(1.),vec3(1.12,1.02,.8),smoothstep(.5,.95,z1.g)*.55);' : ''}
    ${two ? `{ vec3 c0=c,n0=nn,o0=o; { ${tri('h2C', 'h2N', 'h2O', 'h2T', 'h2S', 'h2G')} } c*=h2Tint; float k=smoothstep(hSl.x,hSl.y,N.y+(z3.r-.5)*.35+(z1.g-.5)*.2); c=mix(c,c0,k); nn=mix(nn,n0,k); o=mix(o,o0,k); }` : ''}
    c*=mix(1.,mix(.72,1.26,z2.r)*mix(.84,1.16,z1.r)*mix(.93,1.07,z3.r),hM.x); float sh=smoothstep(2.6,.5,vHW.y-hM.y+(z3.r-.5)*1.2)*step(-1e4,hM.y); c*=1.-.6*sh; o.g=mix(o.g,.3,sh);
    ${o.wet ? 'float lv=z1.r*.6+z2.b*.15+z3.r*.25,rim=smoothstep(.43,.55,lv),pud=smoothstep(.535,.585,lv); c*=mix(.6,.35,rim); o.g=mix(mix(o.g*.65,.3,rim),.04,pud); nn*=mix(1.,.02,pud); o.r=mix(o.r,1.,pud);' : ''}
    nn*=mix(1.,.1,far); hdN=normalize((viewMatrix*vec4(normalize(N+nn),0.)).xyz); o.g=clamp(o.g+.05*far,.04,1.); hdO=o; diffuseColor.rgb*=c; }`);
}
/* ---------- ice on the road ---------- */
// m: MeshPhysicalMaterial (clearcoat = the polished surface). uv as in world.js: u 0..1.4 across, v 10 m per unit. o: width, snow 0..1, tint
export function iceHD(m, set, o = {}) {
  m.color.set('#ffffff'); m.roughness = 1; m.metalness = 0; m.clearcoat = 1; m.clearcoatRoughness = 0.05; const u = { ...base(set, o), hW: { value: o.width || 12 }, hK: { value: o.snow === undefined ? 1 : o.snow } };
  patch(m, 'ice', u, 'uniform float hW,hK;\n', `
  { float x=(vHU.x/1.4-.5)*hW,e=hW*.5-abs(x),d=length(vViewPosition),far=smoothstep(14.,80.,d); vec2 p=vec2(x,vHU.y*10.); vec4 z1=texture2D(hZ,p*.031),z3=texture2D(hZ,p*.17+.2); vec3 c,o; vec2 n; hdTwo(p*hT,smoothstep(.4,.6,z1.g),c,n,o);
    vec3 deep=texture2D(hC,p*hT*.41+.13).rgb; c=mix(c,deep,.4)*mix(.7,1.25,z1.r)*hTint; float sc=smoothstep(.62,.72,texture2D(hZ,p*vec2(1.7,.12)).b)*smoothstep(.45,.7,z1.b); c+=vec3(.1,.13,.15)*sc; // scratches along the road
    float s=smoothstep(2.6,.1,e+(z3.r-.5)*2.6)+.7*smoothstep(.58,.78,z3.g*.45+z1.a*.55); s=clamp(s,0.,1.)*hK; hdSnow=s; c=mix(c,vec3(.74,.81,.9)*(.9+.18*z3.b),s*.92); o.g=mix(.16+.3*sc,.8,s); n=mix(n*hS,(vec2(z3.b,z3.a)-.5)*.5,s)*mix(1.,.15,far); // snow blown over the ice
    vec3 N=normalize(vNormal),t,b; hdFrame(N,p,t,b); hdN=normalize(N+t*n.x+b*n.y); hdO=vec3(1.,o.g,0.); diffuseColor.rgb*=c; }`);
  const f = m.onBeforeCompile; m.onBeforeCompile = function (s, r) { f.call(this, s, r); s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat*=1.-hdSnow;'); }; return m;
}
/* ---------- wear on finished materials ---------- */
// Adds age to a MeshStandardMaterial that keeps its own map, emissiveMap and colour (nothing is replaced, the glow gets dirty too). World space, works on instances.
// o: dirt 0..1, chips 0..1, scuff 0..1 (black strokes along a wall, rubber on flat faces), tint = colour of the dirt,
// up 1 = the strip has its bottom and top at uv.x 0 and 1 (which end is the bottom is found out), len = metres per unit of uv.y along that strip, high = its height in metres
export function weatherHD(m, o = {}) {
  const uni = { hZ: { value: noiseTex() }, hWe: { value: new T.Vector4(o.dirt === undefined ? 0.5 : o.dirt, o.chips === undefined ? 0.3 : o.chips, o.scuff || 0, o.high || 0.8) }, hWu: { value: new T.Vector2(o.up ? 1 : 0, o.len || 0) }, hWt: { value: new T.Color(o.tint || '#5a4c3a') } }, old = m.onBeforeCompile, ok = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.userData.hd = uni;
  m.onBeforeCompile = function (s, r) {
    if (old) old.call(this, s, r); Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWw; varying vec2 vWu;').replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 hw=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nhw=instanceMatrix*hw;\n#endif\nvWw=(modelMatrix*hw).xyz; vWu=uv; }');
    s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nvarying vec3 vWw; varying vec2 vWu; uniform sampler2D hZ; uniform vec4 hWe; uniform vec2 hWu; uniform vec3 hWt; float wRough=0.,wGlow=1.; vec3 wBump=vec3(0.);\n')
      .replace('#include <map_fragment>', `#include <map_fragment>
  { vec3 N=inverseTransformDirection(normalize(vNormal)*(gl_FrontFacing?1.:-1.),viewMatrix),c=diffuseColor.rgb; float side=1.-smoothstep(.45,.8,abs(N.y)),near=1.-smoothstep(20.,90.,length(vViewPosition));
    float s=dFdx(vWu.x)*dFdx(vWw.y)+dFdy(vWu.x)*dFdy(vWw.y),b=mix(.5,s<0.?1.-vWu.x:vWu.x,hWu.x),y=hWu.x>0.?b*hWe.w:vWw.y; vec2 p=vWw.xz+N.xz*y*side; // on a wall the noise plane is unrolled along its normal
    vec4 z1=texture2D(hZ,p*.047),z3=texture2D(hZ,p*.31),zf=texture2D(hZ,p*1.7),zs=texture2D(hZ,vWw.xz*.42+N.xz*y*.03);
    float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(c,vec3(l*.9+.035),hWe.x*(.12+.3*z1.g*z3.a)); float un=1.-hWe.x*(.34*(1.-z1.r)+.16*(1.-z3.b)); c*=un; // faded, uneven paint
    float gr=hWu.x*smoothstep(.22+.75*z3.r*z3.r+.25*zs.b,0.,b)*min(1.,hWe.x*1.5)+(1.-side)*hWe.x*1.1*smoothstep(.34,.7,z3.r*.45+z1.b*.35+zf.b*.2); // splashed up from the road, or lying on flat faces
    float st=side*hWe.x*smoothstep(.46,.66,zs.b*.75+zs.r*.25)*mix(1.,smoothstep(.02,.95,b),hWu.x)*(.55+.45*zf.a); // water marks
    float a=vWu.y*hWu.y,sc=hWe.z*(hWu.y>0.?side*smoothstep(.57,.68,texture2D(hZ,vec2(a*.017,y*.93+.2*z1.g)).b*.8+zf.b*.2)*smoothstep(.42,.6,texture2D(hZ,vec2(a*.0093+.3,y*.22)).g)*smoothstep(.04,.2,b)*smoothstep(.98,.7,b):0.)*(.6+.4*zf.r)+hWe.z*(1.-side)*.7*smoothstep(.4,.7,z3.g*.6+zf.b*.4);
    float e=hWu.x*(smoothstep(.12,.0,b)+smoothstep(.93,1.,b))*.1,ch=near*smoothstep(0.,.03,zf.b*.5+z3.a*.5+e+.1*(1.-side)-(.93-.3*hWe.y)); // chips, more of them at the edges
    c=mix(c,hWt*(.55+.7*zf.r),gr*.72); c=mix(c,c*vec3(.5,.45,.4),st*.75); c=mix(c,vec3(.02),sc*.82); c=mix(c,vec3(.27,.26,.245)*(.65+.7*zf.r),ch);
    wGlow=un*(1.-.72*gr)*(1.-.4*st)*(1.-.88*sc)*(1.-ch); wRough=hWe.x*(.1+.22*z3.r)+.25*gr+.3*ch-.06*sc; diffuseColor.rgb=c;
    vec2 q=(vec2(zf.b,zf.a)-.5)*(.16+.5*ch)*hWe.x*near+(vec2(z3.b,z3.a)-.5)*.05; vec3 t=side>.5?normalize(vec3(-N.z,0.,N.x)+1e-4):vec3(1.,0.,0.),u=cross(t,N); wBump=(viewMatrix*vec4(t*q.x+u*q.y,0.)).xyz; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+wRough,.04,1.);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal+wBump);').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=wGlow;');
  };
  m.customProgramCacheKey = () => 'hdwear' + ok; m.needsUpdate = true; return m;
}
