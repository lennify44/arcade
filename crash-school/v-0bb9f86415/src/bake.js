// Small pictures that the graphics chip draws once when a world is built (noise, grain, waves, clouds) and that the surfaces only read afterwards.
import * as T from '../lib/three.module.js';
import { rng } from './sim.js';
import { tileNoise } from './textures.js';

export const SU = { uQ: { value: 2 }, uT: { value: 0 }, uNi: { value: 0 } }; // shared by every surface: quality 0..3, seconds, night 0..1
// seamless noise for bakes: u = 0..1 over the picture, c = cells over the picture
export const TILE = `
uint hU(ivec2 p,uint s){ uvec2 q=uvec2(p)*uvec2(1597334673U,3812015801U); uint n=(q.x^q.y^(s*2654435769U))*1597334673U; n^=n>>15; n*=2246822519U; return n^(n>>13); }
float hf(ivec2 p,uint s){ return float(hU(p,s)>>8)*(1./16777216.); }
float pn(vec2 p,vec2 c,uint s){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); ivec2 a=ivec2(mod(i,c)),b=ivec2(mod(i+1.,c)); return mix(mix(hf(a,s),hf(ivec2(b.x,a.y),s),f.x),mix(hf(ivec2(a.x,b.y),s),hf(b,s),f.x),f.y); }
float pf(vec2 u,vec2 c,int oct,uint s){ float a=.5,t=0.,w=0.; for(int i=0;i<oct;i++){ t+=a*pn(u*c,c,s+uint(i)); w+=a; c*=2.; a*=.5; } return t/w; }
float wo(vec2 p,vec2 c,uint s){ vec2 i=floor(p),f=p-i; float d=9.; for(int y=-1;y<2;y++) for(int x=-1;x<2;x++){ vec2 o=vec2(x,y); ivec2 k=ivec2(mod(i+o,c)); vec2 q=o+vec2(hf(k,s),hf(k,s+91U))-f; d=min(d,dot(q,q)); } return sqrt(d); }
float ss(float a,float b,float x){ return smoothstep(a,b,x); }
`;
let QS = null, QC = null, QM = null;
export function bake(r, w, h, frag, uni = {}, o = {}) { // returns a render target; its .texture tiles and has mipmaps
  const mip = o.mip !== 0, wr = o.clamp ? T.ClampToEdgeWrapping : T.RepeatWrapping, rt = new T.WebGLRenderTarget(w, h, { depthBuffer: false, type: o.type || T.UnsignedByteType, format: T.RGBAFormat, colorSpace: o.srgb ? T.SRGBColorSpace : T.NoColorSpace, generateMipmaps: mip, minFilter: mip ? T.LinearMipmapLinearFilter : T.LinearFilter, magFilter: T.LinearFilter, wrapS: wr, wrapT: wr, anisotropy: Math.min(o.an || 1, r.capabilities.getMaxAnisotropy()) });
  if (!QS) { QS = new T.Scene(); QC = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); QM = new T.Mesh(new T.PlaneGeometry(2, 2)); QM.frustumCulled = false; QS.add(QM); }
  const m = QM.material = new T.ShaderMaterial({ uniforms: Object.fromEntries(Object.entries(uni).map(([k, v]) => [k, { value: v }])), vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'varying vec2 u;\n' + TILE + frag, depthTest: false, depthWrite: false, blending: T.NoBlending, toneMapped: false });
  const was = r.getRenderTarget(), au = r.autoClear, sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; r.autoClear = false; r.setRenderTarget(rt); r.render(QS, QC); r.setRenderTarget(was); r.autoClear = au; r.shadowMap.autoUpdate = sh; m.dispose(); return rt;
}
/* what was made for a world stays until another world is loaded (freeHD calls drop) */
const made = new Map();
export function keep(look, key, f) { let m = made.get(look); if (!m) made.set(look, m = new Map()); if (!m.has(key)) m.set(key, f()); return m.get(key); }
export function drop(look) { const m = made.get(look); if (!m) return; made.delete(look); for (const q of m.values()) if (q && q.dispose) q.dispose(); }

let nz = null; // four seamless noises in one small picture: r 4 cells, g 8, b 32, a 16
export function noiseTex() {
  if (nz) return nz; const S = 256, n = [[4, 301, 5], [8, 317, 4], [32, 331, 3], [16, 349, 4]].map(([c, s, o]) => tileNoise(S, c, s, o)), d = new Uint8Array(S * S * 4); n.forEach((a, k) => { let lo = 1, hi = 0; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < a.length; i++) d[i * 4 + k] = (a[i] - lo) / (hi - lo) * 255; });
  nz = new T.DataTexture(d, S, S); nz.wrapS = nz.wrapT = T.RepeatWrapping; nz.magFilter = T.LinearFilter; nz.minFilter = T.LinearMipmapLinearFilter; nz.generateMipmaps = true; nz.needsUpdate = true; return nz;
}
export { rng };
