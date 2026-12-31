// Photos of surfaces and skies. Files: ../assets/ (all CC0, see CREDITS.txt there). loadHD(look) -> { kind, road, ground, ground2, concrete, ice, sky }
// The shaders that use them are in surf.js; they have their own uniforms, never material.map: World.clear() must not dispose the shared photos (freeHD does that).
import * as T from '../lib/three.module.js';
import { sign } from './textures.js';
import { keep, drop, noiseTex, bake, rng } from './bake.js';
export * from './surf.js';

// tile = metres one picture covers, n = strength of the relief
const SET = { asA: { tile: 2, n: 0.9 }, asB: { tile: 2, n: 0.8 }, grass: { tile: 1.5, n: 0.8 }, cliff: { tile: 20, n: 1.1 }, snow: { tile: 3, n: 0.7 }, ice: { tile: 4.5, n: 0.5 }, conc: { tile: 3, n: 0.9 } };
// Skies: photo, turn (share of a full circle), direction of the sun after turning, mean colour at the horizon (linear), aur = northern lights, city = lamps of a town in the reflections, g = colour correction in GLSL (c in, c out)
const SKY = {
  0: { p: 's0', sun: [0.536, 0.74, 0.407], hor: [0.344, 0.376, 0.455] },
  1: { p: 's4', rot: -0.0088, sun: [0.856, 0.151, -0.494], hor: [0.46, 0.46, 0.45], g: 'float l=dot(c,vec3(.33,.45,.22)),w=(c.r-c.b)/(l+.02),q=smoothstep(.30,1.05,w); vec3 b=mix(vec3(.72,.97,1.22),vec3(.20,.56,1.12),smoothstep(-.04,.46,h)); l=mix(l,pow(l+.001,.6),.45); c=l*mix(b*(1.05+.3*l),vec3(1.26,1.03,.74),q)*1.5;' },
  2: { p: 's2', sun: [0.52, 0.302, -0.799], hor: [0.058, 0.098, 0.164], aur: 1 },
  3: { p: 's3', sun: [-0.517, 0.625, 0.585], hor: [0.060, 0.066, 0.086], city: 1, g: 'float l=dot(c,vec3(.3,.5,.2)); c=mix(c,l*mix(vec3(1.36,1.04,.78),vec3(.58,.98,1.38),smoothstep(.02,.45,h)),.88);' },
  4: { p: 's1', rot: -0.4655, sun: [0.891, 0.08, -0.446], hor: [0.62, 0.56, 0.50], g: 'float l=dot(c,vec3(.33,.45,.22)),w=(c.r-c.b)/(l+.02),q=smoothstep(.14,.80,w); vec3 b=mix(vec3(.62,.96,1.28),vec3(.15,.50,1.10),smoothstep(-.04,.44,h)); l=mix(l,pow(l+.001,.6),.4); c=l*mix(b*(1.2+.4*l),vec3(1.26,1.04,.76),q)*1.6;' },
  5: { space: 1, sun: [-0.633, 0.576, -0.518], hor: [0, 0, 0] },
};
// what each world needs (ice everywhere: players build their own tracks)
export const HD = [
  { road: 'asA', ground: 'grass', concrete: 'conc', ice: 'ice', sky: 's0', kind: 'race' },
  { road: 'asB', concrete: 'conc', ice: 'ice', sky: 's4', kind: 'coast' },
  { road: 'asA', ground: 'snow', ground2: 'cliff', concrete: 'conc', ice: 'ice', sky: 's2', kind: 'cold' },
  { road: 'asA', ground: 'asB', concrete: 'conc', ice: 'ice', sky: 's3', kind: 'wet' },
  { road: 'conc', concrete: 'conc', ice: 'ice', sky: 's1', kind: 'deck' },
  { concrete: 'conc', ice: 'ice', kind: 'plate' },
];
/* ---------- loading ---------- */
const url = (f) => new URL('../../assets/' + f + '.webp', import.meta.url).href, aniso = () => { const t = sign(() => {}, 1, 1), a = t.anisotropy; t.dispose(); return a; }; // the value given to setAniso()
async function tex(f, srgb, mip = 1) {
  const i = new Image(); i.decoding = 'async'; await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error('photo texture not loaded: ' + f)); i.src = url(f); }); if (i.decode) await i.decode().catch(() => {});
  const t = new T.Texture(i); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = aniso(); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.generateMipmaps = !!mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; t.needsUpdate = true; return t;
}
const all = async (a) => { const r = await Promise.allSettled(a), bad = r.find((q) => q.status === 'rejected'); if (bad) { for (const q of r) if (q.value) q.value.dispose(); throw bad.reason; } return r.map((q) => q.value); };
async function part(n) {
  if (/^s\d$/.test(n)) { const [map, gain] = await all([tex(n + '_c', 1, 0), tex(n + '_g', 0, 0)]); for (const t of [map, gain]) { t.wrapT = T.ClampToEdgeWrapping; t.anisotropy = 1; } map.generateMipmaps = true; map.minFilter = T.LinearMipmapLinearFilter; return { map, gain, dispose() { map.dispose(); gain.dispose(); } }; }
  const [map, normalMap] = await all([tex(n + '_c', 1), tex(n + '_n', 0)]); return { name: n, map, normalMap, ...SET[n], dispose() { map.dispose(); normalMap.dispose(); } };
}
const parts = new Map(), worlds = new Map(), KEYS = ['road', 'ground', 'ground2', 'concrete', 'ice', 'sky']; // several worlds share a set: users are counted
const names = (look) => [...new Set(KEYS.map((k) => HD[look][k]).filter(Boolean))];
export function loadHD(look) {
  if (worlds.has(look)) return worlds.get(look); const w = HD[look], use = names(look).map((n) => { const q = parts.get(n) || { n: 0, p: part(n) }; q.n++; parts.set(n, q); return [n, q.p]; });
  const p = (async () => { const r = await Promise.allSettled(use.map((u) => u[1])), bad = r.find((q) => q.status === 'rejected'); if (bad) { if (worlds.get(look) === p) freeHD(look); throw bad.reason; } const by = Object.fromEntries(use.map(([n], i) => [n, r[i].value])), out = { kind: w.kind }; for (const k of KEYS) out[k] = w[k] ? by[w[k]] : null; out.sky = new Sky(SKY[look], out.sky); return out; })();
  worlds.set(look, p); return p;
}
export function freeHD(look) { // also after a failed load, so the next loadHD tries again
  drop(look); if (!worlds.has(look)) return; worlds.delete(look); for (const n of names(look)) { const q = parts.get(n); if (q && --q.n <= 0) { parts.delete(n); q.p.then((s) => s.dispose(), () => {}); } }
}
/* ---------- sky ---------- */
// Drawn last, only where nothing else is. GLSL for other shaders too: skyLod(direction, softness 0..5) = colour of the sky in that direction (direction.y >= 0)
const PHOTO = (o) => `uniform sampler2D skyC,skyG; vec3 grade(vec3 c,float h){ ${o.g || ''} return c; } vec3 skyLod(vec3 n,float l){ vec2 u=vec2(atan(n.z,n.x)*.15915494+.5-(${(o.rot || 0).toFixed(4)}),asin(clamp(n.y,0.,1.))*.63661977); return grade(textureLod(skyC,vec2(u.x,max(u.y,exp2(l)*.0006)),l).rgb*exp2(textureLod(skyG,u,0.).r*5.3219281),n.y); }`;
const AURORA = `vec3 aurora(vec3 n,float t){ if(n.y<.03) return vec3(0.); float az=atan(n.z,n.x)*.15915494; vec3 s=vec3(0.); for(int i=0;i<2;i++){ float k=float(i); vec4 a=texture2D(hZ,vec2(az*2.+k*.37+t*.0016,.13+k*.41+t*.0007)); float lo=.10+k*.13+a.r*.30,x=n.y-lo,ry=texture2D(hZ,vec2(az*9.+a.g*.22+k*.5,.5+t*.0045)).b,on=smoothstep(.34,.72,a.a); s+=smoothstep(-.012,.035,x)*exp(-max(x,0.)*(7.-3.*ry))*(.30+.85*ry*ry)*on*mix(vec3(.10,1.,.50),vec3(.42,.22,.85),smoothstep(.02,.34,x))*(1.-.35*k); } return s*smoothstep(.03,.14,n.y); }`;
// the planet below the space deck: a sphere at a fixed place seen from the camera, its surface is made once by planet()
const PC = [0.26, -0.883, 0.39], PR = 1 / 1.045, SPACE = `uniform sampler2D plA,plB; uniform vec3 plC,sunD; uniform float time; vec3 space(vec3 n,float fw){ vec3 L=sunD; float b=dot(n,plC),an=acos(clamp(b,-1.,1.))-${Math.asin(PR).toFixed(5)}; vec4 g=textureLod(hZ,vec2(atan(n.z,n.x)*.3183,n.y*.8),0.); float mw=dot(n,normalize(vec3(.5,.55,-.62)))/.24; vec3 c=vec3(.0022,.0028,.0055)+vec3(.020,.022,.034)*exp(-mw*mw)*(.25+1.1*g.r*g.b);
  vec3 up=normalize(n-plC*b); float day=clamp(dot(up*.92-plC*.4,L)*1.6+.35,0.,1.),lm=max(an,0.); c+=(exp(-lm*30.)*.95+exp(-lm*9.)*.10)*mix(vec3(.10,.32,1.),vec3(.55,.80,1.15),exp(-lm*40.))*day; float on=clamp(-an/fw+.5,0.,1.); // thin blue air above the edge
  float k=b-sqrt(max(${(PR * PR).toFixed(6)}-1.+b*b,0.)); vec3 P=(n*k-plC)/${PR.toFixed(5)}; vec3 X=normalize(cross(plC,vec3(0.,0.,1.))),Y=cross(X,plC); vec2 u=vec2(dot(P,X),dot(P,Y))*2.3+.31,v=u*.83+vec2(.43+time*.0003,.36+time*.0001),dx=dFdx(u),dy=dFdy(u); if(on<=0.) return c; mat2 R=mat2(.8,.6,-.6,.8)*5.3; vec4 s=textureGrad(plA,u,dx,dy),cl=textureGrad(plB,v,dx*.83,dy*.83),de=textureGrad(plB,R*v,R*dx,R*dy);
  float hh=s.a+(de.b-.5)*.10+(de.a-.5)*.05,ld=smoothstep(.495,.51,hh),cf=max(smoothstep(.44,.68,cl.b+(de.b-.5)*.70),smoothstep(.57,.76,de.b)*smoothstep(.22,.42,cl.b)*.9); vec2 cn=(cl.xy*2.-1.)*.55+(de.xy*2.-1.)*.35; vec3 cN=normalize(P+X*cn.x+Y*cn.y); float d=max(dot(P,L),0.),dc=max(dot(cN,L)*.9+.1,0.);
  vec3 sea=mix(vec3(.004,.020,.070),vec3(.012,.16,.21),smoothstep(.36,.50,hh)),q=mix(sea,s.rgb*(.65+.7*de.a),ld)*d*2.2; q+=pow(max(dot(reflect(n,P),L),0.),22.)*(1.-ld)*vec3(1.2,1.,.75); q*=1.-.6*smoothstep(.44,.72,textureGrad(plB,v+vec2(dot(L,X),dot(L,Y))*.010,dx,dy).b); q=mix(q,vec3(1.,1.02,1.06)*(dc*1.6+.06),cf);
  float ri=1.-max(dot(P,-n),0.); q=mix(q,vec3(.15,.36,.85)*(.04+d),.60*pow(ri,4.2)); q+=vec3(.30,.62,1.1)*pow(ri,9.)*(.05+d)*.75; return mix(c,q,on); }`;
// a: height above the sea (0.5 = shore), rgb: colour of the land
const PLANET = `void main(){ vec2 w=u+(vec2(pf(u,vec2(6.),5,1U),pf(u,vec2(6.),5,2U))-.5)*.16; float h=pf(w,vec2(4.),8,3U),wet=pf(w,vec2(5.),5,6U),mt=smoothstep(.58,.72,h+.12*(pf(u,vec2(48.),4,8U)-.5)); vec3 g=mix(vec3(.24,.165,.085),vec3(.028,.075,.022),smoothstep(.40,.58,wet)); g=mix(g,vec3(.17,.14,.11),mt*.8); g=mix(g,vec3(.8),smoothstep(.70,.76,h)); g*=.7+.6*pf(u,vec2(90.),3,9U); gl_FragColor=vec4(g,clamp((h-.55)*2.4+.5,0.,1.)); }`;
// b: cloud cover before the cut, rg: its slope, a: fine noise
const CLOUDS = `float cl(vec2 u){ vec2 a=vec2(pf(u,vec2(3.),3,11U),pf(u,vec2(3.),3,12U))-.5,w=u+a*.55; w+=(vec2(pf(w,vec2(8.),4,13U),pf(w,vec2(8.),4,14U))-.5)*.12; return clamp((pf(w,vec2(4.),7,15U)-.5)*1.5+(pf(u,vec2(3.),3,16U)-.5)*.75+.47,0.,1.); } void main(){ gl_FragColor=vec4(cl(u)); }`, SLOPES = `uniform sampler2D H; float ch(vec2 q){ return textureLod(H,q,0.).r; } void main(){ float e=1./1024.; gl_FragColor=vec4(clamp(vec2(ch(u-vec2(e,0.))-ch(u+vec2(e,0.)),ch(u-vec2(0.,e))-ch(u+vec2(0.,e)))*6.+.5,0.,1.),ch(u),pf(u,vec2(48.),4,21U)); }`; // height first, then its slope: a fifth of the work
class Sky {
  constructor(o, ph) { this.o = o; this.ph = ph; this.sunDir = new T.Vector3(...o.sun).normalize(); this.hor = new T.Color(...o.hor); this.glsl = o.space ? 'uniform sampler2D hZ; vec3 skyLod(vec3 n,float l){ return vec3(0.); }' : PHOTO(o); }
  uniforms() { return this.o.space ? { hZ: { value: noiseTex() } } : { skyC: { value: this.ph.map }, skyG: { value: this.ph.gain } }; }
  ready(r) { // the planet is drawn once, before the first use
    if (!this.o.space || this.pl) return; this.pl = keep(5, 'planet', () => bake(r, 1024, 1024, PLANET, {}, { srgb: 1, an: 8 })); this.pc = keep(5, 'planetc', () => { const h = bake(r, 1024, 1024, CLOUDS, {}, { type: T.HalfFloatType, mip: 0 }), q = bake(r, 1024, 1024, SLOPES, { H: h.texture }, { an: 8 }); h.dispose(); return q; }); if (this.mat) { this.mat.uniforms.plA.value = this.pl.texture; this.mat.uniforms.plB.value = this.pc.texture; }
  }
  // has the uniforms of skyMat() in world.js (low, time, night) and takes its place on the sky sphere. env 1 = version for the reflections
  material({ low = this.hor, env = 0 } = {}) {
    const o = this.o, sp = o.space, m = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { ...this.uniforms(), hZ: { value: noiseTex() }, low: { value: new T.Color(low) }, time: { value: 0 }, night: { value: 0 }, ...(sp ? { plA: { value: this.pl ? this.pl.texture : null }, plB: { value: this.pc ? this.pc.texture : null }, plC: { value: new T.Vector3(...PC).normalize() }, sunD: { value: this.sunDir } } : {}) },
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 low; uniform float night${sp ? '' : ',time'}; uniform sampler2D hZ; ${sp ? SPACE : PHOTO(o) + (o.aur ? AURORA : '')}
      void main(){ vec3 n=normalize(d); float h=n.y; ${sp ? `vec3 c=space(n,max(length(fwidth(n)),1e-4)); float s=max(dot(n,sunD),0.); c+=vec3(1.,.96,.9)*(smoothstep(.99985,.99993,s)*${env ? '0.' : '30.'}+pow(s,900.)*1.6+pow(s,60.)*.05);` : `
        vec3 q=vec3(n.x,${env ? 'abs(h)' : 'max(h,0.)'},n.z),c=skyLod(q,${env ? '3.' : 'smoothstep(.02,-.05,h)*5.'}); ${env ? 'c=mix(c,low*.35,smoothstep(.02,-.12,h));' : 'c=mix(c,low,smoothstep(-.01,-.25,h)*.6);'}
        ${env && o.city ? 'float a=atan(n.z,n.x)*9.549,i=floor(a),r=fract(sin(i*12.989)*43758.5),r2=fract(r*91.3),f=fract(a); vec3 k=r2<.34?vec3(1.,.08,.5):r2<.6?vec3(.1,.65,1.):r2<.86?vec3(1.,.55,.2):vec3(.7,.75,1.); c+=k*step(.35,r)*smoothstep(.16,.24,f)*smoothstep(.84,.72,f)*smoothstep(.0,.03,h)*smoothstep(.1+r*.34,.06+r*.3,h)*(1.2+5.*r2*r);' : ''}
        c=mix(c,vec3(.006,.009,.022)+c*.05,night);`} ${o.aur ? 'c+=aurora(n,time)*.55;' : ''}
        gl_FragColor=vec4(min(c,vec3(40.)),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
      }` }); if (!env) this.mat = m; return m;
  }
  // stars are points: sharp on every screen and almost free. Only for the space world and for night school
  stars() {
    const n = 2600, r = rng(77), P = new Float32Array(n * 3), S = new Float32Array(n), C = new Float32Array(n * 3), ax = new T.Vector3(0.5, 0.55, -0.62).normalize(), v = new T.Vector3(); for (let i = 0; i < n; i++) { do { v.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); } while (v.lengthSq() > 1 || v.lengthSq() < 0.01 || (v.normalize(), r() > 0.35 + 0.65 * Math.exp(-((v.dot(ax) / 0.3) ** 2)))); v.toArray(P, i * 3); const m = Math.pow(r(), 7); S[i] = 0.35 + 2.6 * m; const k = r(); C.set(k < 0.2 ? [1, 0.82, 0.66] : k < 0.5 ? [0.74, 0.85, 1] : [1, 0.98, 0.95], i * 3); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('s', new T.BufferAttribute(S, 1)); g.setAttribute('color', new T.BufferAttribute(C, 3));
    const sp = this.o.space, m = new T.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending, uniforms: { on: { value: sp ? 1 : this.o.aur ? 0.8 : 0 }, px: { value: 1 }, plC: { value: new T.Vector3(...PC).normalize() } }, vertexShader: `attribute float s; attribute vec3 color; varying vec3 c; uniform float on,px; uniform vec3 plC; void main(){ vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position*100.,1.); gl_Position=p.xyww; float b=dot(position,plC); float k=${sp ? `b>0.&&sqrt(max(1.-b*b,0.))<${(PR + 0.012).toFixed(4)}?0.:1.` : 'smoothstep(.02,.25,position.y)'}; gl_PointSize=(1.5+.8*min(s,1.6))*px; c=color*s*on*k*.8; if(k*on<.01) gl_Position=vec4(2.,2.,2.,1.); }`, fragmentShader: `varying vec3 c; void main(){ float r=length(gl_PointCoord-.5); gl_FragColor=vec4(c*smoothstep(.5,.12,r),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
      }` }); m.blending = T.CustomBlending; m.blendSrc = T.OneFactor; m.blendDst = T.OneFactor; m.blendSrcAlpha = T.ZeroFactor; m.blendDstAlpha = T.OneFactor; const q = new T.Points(g, m); q.frustumCulled = false; q.renderOrder = -1; q.name = 'stars'; return q;
  }
  env(pm, opt = {}) { // light and reflections: scene.environment = sky.env(pmremGenerator).texture (the caller disposes the returned target)
    this.ready(pm._renderer); const s = new T.Scene(), m = this.material({ ...opt, env: 1 }), b = new T.Mesh(new T.SphereGeometry(50, 48, 32), m); s.add(b); const rt = pm.fromScene(s, 0.012); b.geometry.dispose(); m.dispose(); return rt;
  }
}
