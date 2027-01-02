// What covers most of the picture: road, kerbs, walls, starting grid, ground, ice, water, sea of clouds. Colours are plain material values (asphalt 0.09, snow 0.8 ...).
// Every surface reads at most a handful of textures; what looks rich was put into them once by bake.js. Shared uniforms: uQ quality (no recompile when it changes), uT time, uNi night.
import * as T from '../lib/three.module.js';
import { rng, clamp } from './sim.js';
import { mirror } from './fx-hd.js';
import { bake, keep, noiseTex, SU } from './bake.js';
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), u = (value) => ({ value }), lin = (h, k = 1) => { const c = new T.Color(h); return V(c.r * k, c.g * k, c.b * k); };
const FONT = '"Saira Stencil One", Impact, sans-serif', FONT2 = '"Saira Semi Condensed", Arial, sans-serif';
const cv = (w, h, bg) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); } return x; };
const pic = (r, x, o = {}) => { const t = new T.CanvasTexture(x.canvas); t.wrapS = o.clamp ? T.ClampToEdgeWrapping : T.RepeatWrapping; t.wrapT = t.wrapS; t.anisotropy = Math.min(o.an || 8, r.capabilities.getMaxAnisotropy()); t.colorSpace = o.data ? T.NoColorSpace : T.SRGBColorSpace; return t; };

/* ---------- a standard material whose colour, roughness and normal come from one piece of GLSL ---------- */
// main writes: diffuseColor.rgb, sN normal (view space), sR roughness, sM metal, sA openness to the sky, sE own light, sK how much it mirrors (fx-hd.js)
const HEAD = `varying vec3 vP; uniform sampler2D hZ; uniform float uQ,uT,uNi; vec3 sN=vec3(0.,0.,1.),sE=vec3(0.); vec3 sT=vec3(1.); float sR=.8,sA=1.,sM=0.,sK=0.;
`;
function surf(m, key, uni, { vary = '', vert = '', decl = '', main, fx = 0, wet = 0 }) {
  uni = { hZ: u(noiseTex()), ...uni }; m.userData.surf = uni; m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni, SU); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;\n' + vary.replace(/attr (\w+) (\w+)=(\w+);/g, (_, t, v, a) => (a === 'uv' ? '' : `attribute ${t} ${a}; `) + `varying ${t} ${v};`)).replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 q=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nq=instanceMatrix*q;\n#endif\nvP=(modelMatrix*q).xyz; ' + vert + ' }');
    s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + HEAD + vary.replace(/attr (\w+) (\w+)=(\w+);/g, 'varying $1 $2;') + '\n' + decl).replace('#include <map_fragment>', '{\n' + main + '\n}')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(sR,.03,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=sM;').replace('#include <normal_fragment_maps>', 'normal=sN;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=sE;').replace('#include <aomap_fragment>', (wet ? '{ vec3 q=reflectedLight.directDiffuse; reflectedLight.directDiffuse=q/(1.+6.*max(q.r,max(q.g,q.b))); q=reflectedLight.directSpecular; reflectedLight.directSpecular=q/(1.+7.*max(q.r,max(q.g,q.b))); } ' : '') + 'reflectedLight.indirectDiffuse*=sA; reflectedLight.indirectSpecular*=mix(1.,sA,.7)*sT;');
  }; m.customProgramCacheKey = () => 'surf' + key; if (fx) mirror(m, 'sK'); return m;
}
const std = (o) => new T.MeshStandardMaterial(o);

/* ---------- grain: rg relief, b brightness around 0.5, a coarse stones. From a photo, without its large stains, so that nothing repeats visibly ---------- */
const PACK = `uniform sampler2D C,N; void main(){ vec3 L=vec3(.3,.55,.15); float l=dot(texture2D(C,u).rgb,L),m=0.; for(int i=0;i<4;i++) m+=dot(textureLod(C,u+(vec2(float(i&1),float(i>>1))-.5)*.03,4.5).rgb,L)*.25; float k=l/max(m,.001); gl_FragColor=vec4(texture2D(N,u).xy,clamp(.5*pow(k,CON),0.,1.),clamp((k-1.)*1.6+.5,0.,1.)); }`;
const GRIP = `float dm(vec2 q){ q*=vec2(8.,16.); float r=floor(q.y); q.x+=mod(r,2.)*.5; vec2 f=(fract(q)-.5)*vec2(1.,.5); return smoothstep(.21,.13,length(f*vec2(.62,1.5))); }
void main(){ float e=1./512.,h=dm(u); vec2 n=vec2(dm(u-vec2(e,0.))-dm(u+vec2(e,0.)),dm(u-vec2(0.,e))-dm(u+vec2(0.,e)))*.9; float s=pf(u*vec2(1.,1.),vec2(64.,8.),3,7U)*.5+pf(u,vec2(96.,96.),2,9U)*.5; gl_FragColor=vec4(n*.5+.5,clamp(.40+.16*h+(s-.5)*.22,0.,1.),h); }`;
const grain = (w, set, con = 1, size = 512) => keep(w.look, 'grain' + set.name, () => { const q = bake(w.r, size, size, PACK.replace('CON', con.toFixed(2)), { C: set.map, N: set.normalMap }, { an: 4 }); return q; });

/* ---------- the road ---------- */
// light of the street lamps and shop windows: a map from above, rgb = light, a = height of the lit place (32 m). It lights the surface itself, so stones, lines and puddles stay visible in it
const LAMP = `uniform sampler2D gL; uniform vec3 gE; uniform float gY,uLp; vec3 lampAt(float gnd){ vec4 l=texture2D(gL,(vP.xz-gE.xy)*gE.z); return l.rgb*uLp*12.*(1.-smoothstep(1.5,4.,abs(gnd>.5?l.a*32.:vP.y-gY-l.a*32.))); }\n`;
function lampMap(w) {
  const B = w.box, S = w.q ? 512 : 256, E = (B.r + (w.tr.apron || 0)) * 2 + 64, k = S / E, x0 = B.cx - E / 2, z0 = B.cz - E / 2, gy = w.edgeY - w.L.drop, d = new Uint16Array(S * S * 4), F = new Float32Array(S * S * 4), t = new T.DataTexture(d, S, S, T.RGBAFormat, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; w.lamps = { uni: { gL: u(t), gE: u(V(x0, z0, 1 / E)), gY: u(gy), uLp: u(0) }, lv: null };
  w.pools = (list, tint, dim, lv) => { // round patches from the scenery: place and size in a matrix, colour from tint(i)
    w.lamps.lv = lv; list.forEach((m, i) => { const e = m.elements, c = tint(i), g = (c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2) * 0.3, y = clamp((e[13] - gy) / 32, 0, 1), D = e[0] * e[10] - e[8] * e[2], hx = Math.abs(e[0]) + Math.abs(e[8]), hz = Math.abs(e[2]) + Math.abs(e[10]); if (!D) return; const a = Math.max(0, Math.floor((e[12] - hx - x0) * k)), b = Math.min(S - 1, Math.ceil((e[12] + hx - x0) * k)), n = Math.max(0, Math.floor((e[14] - hz - z0) * k)), o = Math.min(S - 1, Math.ceil((e[14] + hz - z0) * k));
      for (let q = n; q <= o; q++) for (let p = a; p <= b; p++) { const X = x0 + (p + 0.5) / k - e[12], Z = z0 + (q + 0.5) / k - e[14], s = (X * e[10] - Z * e[8]) / D, v = (Z * e[0] - X * e[2]) / D, r = 1 - s * s - v * v; if (r <= 0) continue; const f = (0.3 * r * r + 0.7 * r * r * r * r * r) * dim, j = (q * S + p) * 4; for (let z = 0; z < 3; z++) F[j + z] += (c[z] * 0.7 + g) * f; F[j + 3] = Math.max(F[j + 3], y); } });
    for (let i = 0; i < d.length; i++) d[i] = F[i] ? T.DataUtils.toHalfFloat(F[i]) : 0; t.needsUpdate = true; };
}
// rub: dark racing line, wear: how worn the white lines are, dust: colour and amount along the edges; the rest counts strokes on a piece of 64 m
const ROAD = {
  race: { col: [0.086, 0.088, 0.093], set: 'road', tile: 2.4, n: 0.8, rub: 1, wear: 0.2, dust: ['#6f6a5c', 0.12], tar: 1, crack: 0, patch: 1, skid: 22 },
  coast: { col: [0.105, 0.106, 0.108], set: 'road', tile: 2.4, n: 0.8, rub: 0.8, wear: 0.4, dust: ['#b8a585', 0.4], tar: 2, crack: 1, patch: 1, skid: 16 },
  cold: { col: [0.078, 0.083, 0.092], set: 'road', tile: 2.4, n: 0.8, rub: 0.6, wear: 0.35, dust: ['#6f747a', 0.1], snow: 1, tar: 3, crack: 3, patch: 1, skid: 9 },
  wet: { col: [0.062, 0.064, 0.072], set: 'road', tile: 2.4, n: 0.8, rub: 0.45, wear: 0.3, dust: ['#1d1b1c', 0.25], wet: 1, tar: 4, crack: 2, patch: 3, skid: 8 },
  deck: { col: [0.098, 0.104, 0.118], set: 'road', tile: 2.4, n: 0.8, rub: 0.7, wear: 0.15, dust: ['#8a8f98', 0.14], tar: 1, crack: 0, patch: 1, skid: 15 },
  plate: { col: [0.155, 0.162, 0.175], set: 0, tile: 1.28, n: 0.7, rub: 0.7, wear: 0.15, dust: ['#4a4a50', 0.05], panel: [2, 4], metal: 0.35, tar: 0, crack: 0, patch: 0, skid: 13 },
};
export const KINDS = ['race', 'coast', 'cold', 'wet', 'deck', 'plate'];
function strokes(kind) { // 16 x 64 m: r bitumen and cracks, g rubber, b repairs (128 = none)
  const K = ROAD[kind], W = 1024, H = 2048, X = W / 16, Y = H / 64, r = rng(kind.length * 131 + kind.charCodeAt(0)), a = cv(W, H, 'rgb(0,0,128)'); a.lineCap = a.lineJoin = 'round';
  const wrap = (f) => { for (const o of [-H, 0, H]) { a.save(); a.translate(0, o); f(a); a.restore(); } }, walk = (x, y, ang, len, wob, st = 0.25) => { const o = []; let q = ang; for (let i = 0, n = len / st; i <= n; i++) { o.push([(x + 8) * X, y * Y]); q += (r() - 0.5) * wob; q += (ang - q) * 0.12; x += Math.cos(q) * st; y += Math.sin(q) * st; } return o; };
  const line = (p, w, k) => wrap((x) => { x.strokeStyle = `rgba(255,0,0,${k})`; x.lineWidth = w; x.beginPath(); p.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.stroke(); });
  a.globalCompositeOperation = 'source-over'; for (let i = 0; i < K.patch; i++) { const w = 1.4 + r() * 1.8, h = 3 + r() * 7, x0 = r() < 0.5 ? -5 + r() : 4 - w + r(), y0 = r() * 64, t = (r() < 0.6 ? 108 : 143) + r() * 8 | 0; wrap((x) => { x.fillStyle = `rgb(0,0,${t})`; x.fillRect((x0 + 8) * X, y0 * Y, w * X, h * Y); }); a.globalCompositeOperation = 'lighter'; wrap((x) => { x.strokeStyle = 'rgba(85,0,0,1)'; x.lineWidth = 2; x.strokeRect((x0 + 8) * X, y0 * Y, w * X, h * Y); }); a.globalCompositeOperation = 'source-over'; }
  a.globalCompositeOperation = 'lighter'; for (let i = 0; i < K.tar; i++) { const al = r() < 0.6; line(walk(al ? (r() - 0.5) * 9 : -5.5 + r() * 2, r() * 64, al ? Math.PI / 2 : (r() - 0.5) * 0.2, al ? 4 + r() * 12 : 4 + r() * 6, 0.35), 3.6, 0.8); }
  for (let i = 0; i < K.crack; i++) line(walk((r() - 0.5) * 10, r() * 64, Math.PI / 2 + (r() - 0.5) * 0.6, 2 + r() * 4, 1.2, 0.16), 1.2, 0.55);
  for (let i = 0; i < K.skid; i++) { // tyre marks in pairs, fading in and out
    const x0 = (r() + r() - 1) * 3.6, y0 = r() * 64, len = 7 + r() * 20, k = 0.12 + r() * r() * 0.5, dr = (r() - 0.5) * 0.09, bd = (r() - 0.5) * 0.004, n = 26; for (const s of r() < 0.8 ? [-0.8, 0.8] : [0.3]) wrap((g) => { g.lineCap = 'butt'; const f = (t) => [(x0 + 8 + s + dr * t * len + bd * (t * len) ** 2) * X, (y0 + t * len) * Y]; for (let z = 0; z < n; z++) { const q = f(z / n), w = f((z + 1) / n), e = k * Math.min(1, z / 4, (n - z) / 10); g.strokeStyle = `rgba(0,255,0,${e})`; g.lineWidth = 15; g.beginPath(); g.moveTo(...q); g.lineTo(...w); g.stroke(); } });
  } return a;
}
// everything about the road that is not grain, for 16 x 64 m: r brightness (0.5 = 1), g roughness, b relief, a water level / drifting snow / wear
const MACRO = `uniform sampler2D S; void main(){ vec4 k=texture2D(S,u); vec2 m=vec2((u.x-.5)*16.,u.y*64.); float a=pf(u,vec2(3.,12.),5,1U),b=pf(u,vec2(24.,96.),3,2U),al=mix(.74,1.26,a)*mix(.95,1.05,b),ro=.84+.14*(b-.5),kp=1.,sp=pf(u,vec2(5.,20.),4,21U)*.75+pf(u,vec2(40.,160.),2,23U)*.25;
#ifdef PANEL
  { vec2 P=vec2(PANEL); float cx=floor(m.x/P.x),y=m.y+mod(cx+16.,2.)*P.y*.5,ry=floor(y/P.y); vec2 q=vec2(m.x-cx*P.x,y-ry*P.y),e=min(q,P-q); float j=min(e.x,e.y),id=hf(ivec2(int(cx)+16,int(mod(ry,64./P.y))),5U),jo=ss(.05,.018,j),rim=ss(.10,.05,j)*(1.-jo),bo=ss(.055,.035,length(e-.17));
    al=mix(.92,1.08,a)*mix(.9,1.1,id)*mix(.97,1.03,b); al*=1.-.72*jo; al*=1.+.14*rim; al*=1.-.4*bo; ro=.58+.16*(b-.5)+.1*(id-.5)+.2*jo; kp=1.-max(jo,rim)-bo*.6; }
#else
  al*=1.-.16*ss(.05,.0,abs(m.x+.03*sin(m.y*.2)))*ss(.3,.6,b); // joint between the two lanes
#endif
  float pt=(k.b-.502)*2.; al*=1.+pt*.75; float rb=clamp(k.g,0.,1.),ta=ss(.12,.5,k.r); al*=1.-.6*rb; ro-=.16*rb; kp*=1.-.5*rb; al=mix(al,.30,ta*.85); ro=mix(ro,.52,ta); kp*=1.-.8*ta; gl_FragColor=vec4(clamp(al*.5,0.,1.),clamp(ro,0.,1.),clamp(kp,0.,1.),clamp((sp-.5)*1.7+.5,0.,1.)); }`;
// ice, 5 m: rg relief, b white (long cracks, frost), a how deep it looks
const ICE = `uniform sampler2D C,N; float ed(vec2 p,vec2 c,uint s){ vec2 i=floor(p),f=p-i; float a=9.,b=9.; for(int y=-1;y<2;y++) for(int x=-1;x<2;x++){ vec2 o=vec2(x,y); ivec2 k=ivec2(mod(i+o,c)); vec2 q=o+vec2(hf(k,s),hf(k,s+91U))-f; float d=length(q); if(d<a){ b=a; a=d; } else b=min(b,d); } return b-a; }
void main(){ vec3 c=texture2D(C,u).rgb; float l=dot(c,vec3(.3,.5,.2)),m=dot(textureLod(C,u,9.).rgb,vec3(.3,.5,.2)),fr=ss(.75,2.6,l/m),big=pf(u,vec2(3.),4,31U); vec2 w=u+(vec2(pf(u,vec2(5.),4,41U),pf(u,vec2(5.),4,42U))-.5)*.16; float e1=ed(w*vec2(3.,2.),vec2(3.,2.),43U),e2=ed(w*vec2(5.,7.),vec2(5.,7.),44U),k1=ss(.30,.55,pf(u,vec2(4.),3,45U)),k2=ss(.48,.62,pf(u,vec2(4.),3,46U)); float cr=ss(.030,.0,e1)*k1+.32*ss(.20,.0,e1)*k1+.7*ss(.040,.0,e2)*k2+.16*ss(.25,.0,e2)*k2; float sc=ss(.62,.68,pf(u,vec2(90.,3.),3,33U))*ss(.45,.65,pf(u,vec2(6.),2,34U)); gl_FragColor=vec4(texture2D(N,u).xy,clamp(cr*.8+fr*.55+.22*sc,0.,1.),big); }`;
const roadMain = (K, ice) => `
  float x=vR.x,s=vR.y,hw=vD.x,e=hw-abs(x),d=length(vViewPosition),fw=max(fwidth(x),.0004); vec2 p=vec2(x,s);
  vec4 M=texture2D(rM,vec2(x*.0625+.5,s*.015625)),D=texture2D(rD,p*rT),Z=texture2D(hZ,vec2(x*.019+.3,s*.0067));
  float nr=1.-smoothstep(12.,70.,d),g=mix(1.,D.b*2.,.3+.7*nr),t=x-vD.y; vec3 c=rC*M.r*2.*g*mix(.88,1.12,Z.r); float ro=M.g+(D.a-.5)*.08*nr,kp=M.b;
  float w1=(abs(t)-.82)/.46,w2=t/2.4,ru=clamp((exp(-w1*w1)*.75+exp(-w2*w2)*.5)*(.6+.7*Z.g),0.,1.)*rK.x; c*=1.-.52*ru; ro-=.12*ru; kp*=1.-.3*ru; // the line everybody drives
  float du=rK.z*smoothstep(1.9,.05,e+(Z.b-.5)*1.5)*(.55+.9*D.a); c=mix(c,rU*(.7+.6*D.b),clamp(du,0.,1.)); // dust along the edges
  float st=clamp((.5-e)/fw+.5,0.,1.)*(1.-smoothstep(.3,.7,vD.w)); c=mix(c,rA*mix(.75,1.05,D.b)*(1.-.25*Z.b),st); ro=mix(ro,.5,st); sE=rA*rG*st; // coloured strip where there is no kerb
  float l=clamp((.085-abs(e-.93))/fw+.5,0.,1.)*min(1.,.17/fw)*(1.-rK.y*smoothstep(.45,.8,Z.b*.5+D.a*.5)); c=mix(c,vec3(.74,.73,.70)*mix(.9,1.05,D.b),l*.95); ro=mix(ro,.52,l); kp*=1.-.5*l; // white line
  c*=mix(.72,1.,smoothstep(-.05,.45,e));
  vec2 n=(D.xy*2.-1.)*kp;${K.snow ? `
  { float sn=smoothstep(1.5,.1,e+(Z.b-.5)*2.4-(D.a-.5)*.3)+.6*smoothstep(.62,.9,M.a+(D.a-.5)*.2)*(1.-.7*ru); sn=clamp(sn,0.,1.); sn=smoothstep(.18,.88,sn+(D.a-.5)*.26*nr); c=mix(c,vec3(.80,.84,.89),sn*.93); ro=mix(ro,.82,sn); n*=1.-.6*sn; sE*=1.-sn; }` : ''}${K.wet ? `
  { float rut=exp(-w1*w1),lv=M.a+.10*rut+.22*smoothstep(2.,.3,e)-(D.a-.5)*.07,da=smoothstep(.42,.66,lv),pu=smoothstep(.72,.78,lv)*(1.-.8*l); c*=mix(.72,.42,da); ro=mix(mix(.50,.36,da),.035,pu); n*=mix(.7,.5,da)*(1.-pu); sA=mix(1.,.72,da*(1.-pu)); if(uQ>1.5) n+=pu*(texture2D(hZ,p*.23+uT*.02).ga-.5)*.02; sK=mix(.30*da,.88,pu); sE+=c*lampAt(.0)*(1.-.92*pu); sT=vec3(.62,.80,1.12); }` : ''}${ice ? `
  float ic=smoothstep(.36,.60,vI+(Z.b-.5)*.30+(D.a-.5)*.12),ed=smoothstep(.10,.45,vI+(Z.b-.5)*.3)*(1.-ic); c=mix(c,vec3(.78,.85,.91),ed*.75); ro=mix(ro,.75,ed);
  if(ic>0.){ vec2 dx=dFdx(p)*.2,dy=dFdy(p)*.2; vec4 I=textureGrad(rI,p*.2,dx,dy); float dp=smoothstep(.25,.75,textureLod(rI,p.yx*.053+.3,1.).a),fr=I.b*mix(1.,.8,dp),lo=0.; if(uQ>1.5&&nr>0.){ vec3 E=normalize(vViewPosition),Ng=normalize(vNormal),a=normalize(vX); vec2 of=vec2(dot(E,a),dot(E,cross(Ng,a)))/max(dot(E,Ng),.3)*.16; lo=textureGrad(rI,(p-of)*.13+.41,dx*.65,dy*.65).b*nr; } // a second layer of cracks a hand below the surface
    float sn=smoothstep(1.7,.2,e+(Z.b-.5)*2.4)*rS; sn=clamp(sn+.5*rS*smoothstep(.72,.88,Z.b*.55+D.a*.2+I.a*.35),0.,1.);
    vec3 ci=mix(vec3(.105,.34,.41),vec3(.018,.125,.185),dp); ci=mix(ci,vec3(.20,.50,.58),lo*.5); ci=mix(ci,vec3(.74,.87,.93),fr*.85); ci*=1.-.10*ru; ci=mix(ci,vec3(.80,.85,.90),sn); float ri=mix(mix(.07,.42,fr),.8,sn); vec2 ni=(I.xy*2.-1.)*.45*(1.-.7*sn);
    c=mix(c,ci,ic); ro=mix(ro,ri,ic); n=mix(n,ni,ic); sE*=1.-ic; sK=mix(sK,.62*(1.-.8*fr)*(1.-sn),ic); }` : ''}
  vec3 N=normalize(vNormal); if(uQ>.5&&nr>0.){ n*=rN*nr; vec3 a=normalize(vX); N=normalize(N+a*n.x+cross(N,a)*n.y); } sN=N; sR=clamp(ro+.05*(1.-nr),.03,1.); sM=${(K.metal || 0).toFixed(2)}*(1.-l)*(1.-st); diffuseColor.rgb=c;`;
export function roadMat(w, kind, o = {}) {
  const K = ROAD[kind], set = K.set && w.hd[K.set], r = w.r, m = std({}), S = () => { const t = pic(r, strokes(kind), { data: 1, an: 1 }); const q = bake(r, 1024, 2048, (K.panel ? `#define PANEL ${K.panel[0]}.,${K.panel[1]}.\n` : '') + MACRO, { S: t }, { an: 8 }); t.dispose(); return q; };
  const D = set ? grain(w, set, 1.15) : keep(w.look, 'grip', () => bake(r, 512, 512, GRIP, {}, { an: 4 })), dk = w.L.dark;
  const uni = { rM: u(keep(w.look, 'macro' + kind, S).texture), rD: u(D.texture), rT: u(1 / K.tile), rN: u(K.n), rC: u(V(...K.col)), rK: u(V(K.rub, K.wear, K.dust[1])), rU: u(lin(K.dust[0])), rA: u(lin(w.L.acc)), rG: u(0.02 + 0.9 * dk) };
  if (K.wet) Object.assign(uni, w.lamps.uni);
  if (o.ice) { const q = w.hd.ice; uni.rI = u(keep(w.look, 'ice', () => bake(r, 1024, 1024, ICE, { C: q.map, N: q.normalMap }, { an: 8 })).texture); uni.rS = u(kind === 'cold' ? 1 : kind === 'plate' ? 0 : 0.25); }
  return surf(m, 'road' + kind + (o.ice ? 'I' : ''), uni, { vary: 'attr vec4 vD=rd; attr vec2 vR=ruv; attr vec3 vX=rx;' + (o.ice ? 'attr float vI=ric;' : ''), vert: 'vD=rd; vR=ruv; vX=normalMatrix*rx;' + (o.ice ? 'vI=ric;' : ''), decl: `uniform sampler2D rM,rD${o.ice ? ',rI' : ''}; uniform float rT,rN,rG,rS; uniform vec3 rC,rK,rU,rA;\n${K.wet ? LAMP : ''}`, main: roadMain(K, o.ice), fx: w.real.fx && (K.wet || o.ice), wet: K.wet });
}
/* the way with the widest bends: where the rubber lies */
export function raceLine(tr) {
  const n = tr.n, p = new Float32Array(n), { x, y, z, R, w } = tr; for (const k of [40, 24, 12, 6]) for (let it = 0; it < 14; it++) for (let i = 1; i < n - 1; i++) { const a = Math.max(0, i - k), b = Math.min(n - 1, i + k), f = (i - a) / (b - a), g = 1 - f, X = (x[a] + R[0][a] * p[a]) * g + (x[b] + R[0][b] * p[b]) * f - x[i], Y = (y[a] + R[1][a] * p[a]) * g + (y[b] + R[1][b] * p[b]) * f - y[i], Z = (z[a] + R[2][a] * p[a]) * g + (z[b] + R[2][b] * p[b]) * f - z[i], l = Math.max(0, w[i] / 2 - 2.3), q = tr.loop[i] ? 0 : X * R[0][i] + Y * R[1][i] + Z * R[2][i]; p[i] += (clamp(q, -l, l) - p[i]) * 0.6; } return p;
}
const soft = (n, f, r) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = -r; j <= r; j++) s += f(clamp(i + j, 0, n - 1)); o[i] = s / (2 * r + 1); } return o; };

/* ---------- paint, concrete, boards ---------- */
const kerbMat = (w, a, b) => surf(std({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 'kerb', { kA: u(lin(a)), kB: u(lin(b)) }, { vary: 'attr vec2 vR=uv;', vert: 'vR=uv;', decl: 'uniform vec3 kA,kB;\n', main: `
  float q=vR.y*.41667,fw=max(fwidth(q)*2.,.0005),st=clamp((abs(fract(q)-.5)*2.-.5)/fw+.5,0.,1.); st=mix(st,.5,smoothstep(.7,1.8,fw)); vec4 Z=texture2D(hZ,vec2(vR.x*.17+.2,vR.y*.047)),Y=texture2D(hZ,vP.xz*.7);
  vec3 c=mix(kA,kB,st)*mix(1.05,.78,smoothstep(.3,.95,Z.b*.55+Y.b*.45)); float ru=smoothstep(.52,.9,Z.a*.65+Y.g*.25)*smoothstep(.1,.5,vR.x)*.7; c=mix(c,vec3(.03),ru); sN=normalize(vNormal); sR=mix(.48,.7,Y.b)-.1*ru; diffuseColor.rgb=c;` });
// rock, concrete and the like without uv: seen from the side it faces most, one colour and one relief picture
export function groundHD(m, set, o = {}) {
  m.color.set('#ffffff'); m.roughness = 1; m.metalness = 0; return surf(m, 'conc' + (o.wet ? 'W' : ''), { cC: u(set.map), cN: u(set.normalMap), cT: u(1 / (o.tile || set.tile)), cS: u(set.n * (o.normal === undefined ? 1 : o.normal)), cU: u(lin(o.tint || '#ffffff')), cH: u(o.shore === undefined ? -1e5 : o.shore) }, { decl: 'uniform sampler2D cC,cN; uniform float cT,cS,cH; uniform vec3 cU;\n', main: `
  vec3 W=normalize((vec4(normalize(vNormal),0.)*viewMatrix).xyz)*(gl_FrontFacing?1.:-1.),A=abs(W); float d=length(vViewPosition); vec4 Z=texture2D(hZ,vP.xz*.037+vP.y*vec2(.021,.013)); A.y+=(Z.b-.5)*.1; vec2 p=A.y>max(A.x,A.z)?vP.xz:A.x>A.z?vP.zy:vP.xy; float sd=step(A.y,max(A.x,A.z)); vec2 dx=dFdx(p)*cT,dy=dFdy(p)*cT; if(max(dot(dx,dx),dot(dy,dy))>4.){ dx=vec2(.02,0.); dy=vec2(0.,.02); } p*=cT;
  vec3 c=textureGrad(cC,p,dx,dy).rgb*cU*mix(.78,1.18,Z.r); float sk=sd*smoothstep(.45,.85,texture2D(hZ,vec2(dot(vP.xz,vec2(.083,.083)),vP.y*.011)).b); c*=1.-.26*sk; float wt=smoothstep(1.7,.2,vP.y-cH+(Z.b-.5)*1.2)*step(-9e4,cH); c*=1.-.62*wt; sR=mix(.86,.3,wt);
  vec3 N=normalize(vNormal)*(gl_FrontFacing?1.:-1.); if(uQ>.5&&d<60.){ vec2 n=(textureGrad(cN,p,dx,dy).xy*2.-1.)*cS*(1.-d/60.); vec3 q=A.y>max(A.x,A.z)?vec3(n.x,0.,n.y):A.x>A.z?vec3(0.,n.y,n.x):vec3(n.x,n.y,0.); N=normalize(N+(viewMatrix*vec4(q,0.)).xyz); } sN=N; diffuseColor.rgb=c;` });
}
// age on a material that keeps its own picture and light. o: dirt, chips, scuff 0..1, tint; up 1 = strip with bottom and top at uv.x 0 and 1, len = metres per unit of uv.y, high = metres
export function weatherHD(m, o = {}) {
  const uni = { hZ: u(noiseTex()), wK: u(new T.Vector4(o.dirt === undefined ? 0.5 : o.dirt, o.chips === undefined ? 0.3 : o.chips, o.scuff || 0, o.up ? 1 : 0)), wT: u(lin(o.tint || '#4d4336')) }, old = m.onBeforeCompile, ok = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.userData.surf = uni;
  m.onBeforeCompile = function (s, r) {
    if (old) old.call(this, s, r); Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWw; varying vec2 vWu;').replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 hw=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nhw=instanceMatrix*hw;\n#endif\nvWw=(modelMatrix*hw).xyz; vWu=uv; }');
    s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nvarying vec3 vWw; varying vec2 vWu; uniform sampler2D hZ; uniform vec4 wK; uniform vec3 wT; float wR=0.,wG=1.;\n').replace('#include <map_fragment>', `#include <map_fragment>
  { vec2 p=vec2(dot(vWw.xz,vec2(.8,.6)),vWw.y+dot(vWw.xz,vec2(-.6,.8))*.35); vec4 a=texture2D(hZ,p*.06),b=texture2D(hZ,p*.55); float sg=dFdx(vWu.x)*dFdx(vWw.y)+dFdy(vWu.x)*dFdy(vWw.y),h=mix(1.,sg<0.?1.-vWu.x:vWu.x,wK.w); vec3 c=diffuseColor.rgb;
    float un=1.-wK.x*(.22*a.b+.14*b.b),gr=clamp(wK.x*(wK.w*smoothstep(.5,.0,h+(b.a-.5)*.4)*.8+(1.-wK.w)*.3*smoothstep(.5,.9,a.a*.6+b.b*.4)),0.,1.),sc=wK.z*.45*smoothstep(.6,.85,a.b*.6+b.g*.4); c=mix(c*un,wT*(.6+.6*b.b),gr*.6); c=mix(c,vec3(.03),sc); wG=un*(1.-.6*gr)*(1.-.8*sc); wR=.2*gr+.12*b.b*wK.x; diffuseColor.rgb=c; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+wR,.04,1.);').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=wG;');
  }; m.customProgramCacheKey = () => 'surfwear' + ok; m.needsUpdate = true; return m;
}
const BOARDS = 32; // metres of printed boards before they repeat
function boardPic(acc) { // eight printed panels of 4 m, drawn lying down: x along the wall, y from the top to the bottom
  const W = 128, H = 4096, a = cv(W, H, '#111'); a.translate(0, H); a.rotate(-Math.PI / 2); a.textAlign = 'left'; a.textBaseline = 'middle'; const ring = (x, y, r0, c, k = 0.42) => { a.strokeStyle = c; a.lineWidth = r0 * k; a.beginPath(); a.arc(x, y, r0, 0, 7); a.stroke(); }, chev = (x0, c, n) => { a.fillStyle = c; for (let k = 0; k < n; k++) { const o = x0 + k * 62; a.beginPath(); a.moveTo(o, 22); a.lineTo(o + 26, 22); a.lineTo(o + 58, 62); a.lineTo(o + 26, 102); a.lineTo(o, 102); a.lineTo(o + 32, 62); a.fill(); } };
  const txt = (t, x, y, px, c, max, f = FONT, al = 'left') => { a.fillStyle = c; a.font = (f === FONT ? '400 ' : '700 ') + px + 'px ' + f; a.textAlign = al; a.fillText(t, x, y, max); };
  const P = [
    [acc, (o) => { for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { a.fillStyle = (i + j) % 2 ? '#f4f3ee' : '#131417'; a.fillRect(o + 18 + i * 13, 34 + j * 14, 13, 14); } txt('CRASH SCHOOL', o + 112, 66, 58, '#101114', 385); }],
    ['#15171b', (o) => { ring(o + 62, 62, 28, '#f3c012'); ring(o + 62, 62, 9, '#f3c012', 0.9); txt('SKIDMARK', o + 114, 48, 54, '#f3c012', 380); txt('TYRES THAT LET GO', o + 116, 92, 27, '#f4f3ee', 380, FONT2); }],
    ['#f1f0ea', (o) => { a.fillStyle = '#0f4fb8'; a.fillRect(o, 0, 512, 16); a.fillRect(o, 100, 512, 28); txt('LENNIFY ARCADE', o + 256, 58, 54, '#14161a', 470, FONT, 'center'); }],
    ['#15171b', (o) => { chev(o + 20, acc, 2); txt('BRAKE LATER', o + 334, 66, 54, '#f4f3ee', 330, FONT, 'center'); }],
    ['#14457f', (o) => { a.strokeStyle = '#f4f3ee'; a.lineWidth = 5; a.strokeRect(o + 18, 20, 476, 80); txt('DENT & SONS', o + 256, 50, 46, '#f4f3ee', 440, FONT, 'center'); txt('BODYWORK SINCE LAST LAP', o + 256, 84, 23, '#f3c012', 440, FONT2, 'center'); }],
    ['#f1f0ea', (o) => { a.fillStyle = '#c4161c'; a.beginPath(); a.moveTo(o, 0); a.lineTo(o + 150, 0); a.lineTo(o + 112, 128); a.lineTo(o, 128); a.fill(); txt('OOPS!', o + 66, 66, 44, '#f4f3ee', 112, FONT, 'center'); txt('INSURANCE', o + 318, 66, 56, '#c4161c', 350, FONT, 'center'); }],
    [acc, (o) => chev(o + 40, '#131417', 7)],
    ['#1c5a3a', (o) => { a.fillStyle = '#f4f3ee'; a.beginPath(); a.arc(o + 62, 60, 36, 0, 7); a.fill(); a.fillStyle = '#1c5a3a'; a.beginPath(); a.moveTo(o + 40, 78); a.lineTo(o + 62, 32); a.lineTo(o + 84, 78); a.fill(); txt('APEX TEA', o + 120, 64, 60, '#f4f3ee', 370); }]];
  P.forEach(([bg, f], i) => { const o = i * 512; a.save(); a.beginPath(); a.rect(o, 0, 512, 128); a.clip(); a.fillStyle = bg; a.fillRect(o, 0, 512, 128); f(o); const g = a.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, 'rgba(255,255,255,.10)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.22)'); a.fillStyle = g; a.fillRect(o, 0, 512, 128); a.fillStyle = 'rgba(0,0,0,.6)'; a.fillRect(o, 0, 3, 128); a.fillRect(o + 509, 0, 3, 128); a.fillStyle = 'rgba(255,255,255,.35)'; for (const x of [10, 502]) for (const y of [9, 119]) { a.beginPath(); a.arc(o + x, y, 2.6, 0, 7); a.fill(); } a.restore(); });
  return a;
}
const boardMat = (w, tx) => surf(std({ side: T.DoubleSide }), 'board', { bB: u(tx), bG: u(0.015 + 0.42 * w.L.dark) }, { vary: 'attr vec2 vR=uv;', vert: 'vR=uv;', decl: 'uniform sampler2D bB; uniform float bG;\n', main: `
  vec3 c=texture2D(bB,vR).rgb; float s=vR.y*${BOARDS}.,h=1.-vR.x; vec4 Z=texture2D(hZ,vec2(s*.071,h*.19)),Y=texture2D(hZ,vec2(s*.011+.4,h*.33)); float ft=smoothstep(.10,.07,h+(Z.a-.5)*.03); c=mix(c,vec3(.10,.10,.10),ft); // rubber strip at the foot
  float di=smoothstep(.55,.0,h+(Z.b-.5)*.5)*.38+.10*Z.b,ru=smoothstep(.60,.78,Y.b)*smoothstep(.02,.12,h)*smoothstep(.62,.3,h)*.75; vec3 q=mix(c,vec3(.09,.083,.072),di); q=mix(q,vec3(.028),ru); sN=normalize(vNormal)*(gl_FrontFacing?1.:-1.); sR=.36+.4*di+.15*Z.b; sE=c*bG*(1.-di)*(1.-.8*ru)*(1.-ft); diffuseColor.rgb=q;` });
const lipMat = (w) => surf(std({ side: T.DoubleSide }), 'lip', { kA: u(lin(w.L.acc)), kG: u(0.03 + 1.5 * w.L.dark), kB: u(lin(w.L.dark > 0.5 ? '#2b2e35' : '#ffffff')), kD: u(w.L.dark > 0.5 ? 1 : 0) }, { vary: 'attr vec2 vR=uv;', vert: 'vR=uv;', decl: 'uniform vec3 kA,kB; uniform float kG,kD;\n', main: `
  float fw=max(fwidth(vR.x),.002),led=clamp((.13-abs(vR.x-.80))/fw+.5,0.,1.),k=mix(1.,led,kD); vec4 Z=texture2D(hZ,vP.xz*.21); vec3 c=mix(kB*.5,kA,k)*mix(1.04,.8,Z.b); sN=normalize(vNormal)*(gl_FrontFacing?1.:-1.); sR=.42+.25*Z.b; sE=kA*kG*k; diffuseColor.rgb=c;` });

/* ---------- road, body, kerbs, walls: called by buildRoad in world.js. Returns what the rest of buildRoad needs ---------- */
export function roadwork(w, lk, add, extrude) {
  const tr = w.tr, L = w.L, n = tr.n, on = (i) => tr.floor[clamp(i, 0, n - 1)], H = 0.75, kind = KINDS[lk], at = (i) => clamp(i, 0, n - 1), hd = w.hd, ice = tr.ice.some((v) => v), put = (g, m, o = {}) => { const q = add(new T.Mesh(g, m)); q.receiveShadow = true; q.castShadow = !!o.cast; q.renderOrder = o.order || 0; q.name = o.name || ''; return q; };
  const bend = new Uint8Array(n); for (let i = 0; i < n; i++) if (Math.abs(tr.kh[i]) > 0.012 && !tr.loop[i]) for (let j = Math.max(0, i - 6); j < Math.min(n, i + 7); j++) bend[j] = 1;
  const line = raceLine(tr), kb = soft(n, (i) => bend[i], 2), ic = soft(n, (i) => tr.ice[i], 3);
  // the surface. Across it is measured in metres, along too
  { const g = extrude(tr, [[[-1, 0, 0], [1, 0, 0], -1, 1]], on, 1), P = g.attributes.position, U = g.attributes.uv, c = P.count, ru = new Float32Array(c * 2), rd = new Float32Array(c * 4), ri = new Float32Array(c), rx = new Float32Array(c * 3); for (let k = 0; k + 1 < c; k += 2) { const h = Math.hypot(P.getX(k) - P.getX(k + 1), P.getY(k) - P.getY(k + 1), P.getZ(k) - P.getZ(k + 1)) / 2, s = U.getY(k), i = at(Math.round(s)); for (const j of [k, k + 1]) { ru[j * 2] = (j === k ? -1 : 1) * h; ru[j * 2 + 1] = s; rd.set([h, line[i], 0, kb[i]], j * 4); ri[j] = ic[i]; for (let q = 0; q < 3; q++) rx[j * 3 + q] = (P.array[k * 3 + 3 + q] - P.array[k * 3 + q]) / (2 * h); } } g.setAttribute('ruv', new T.BufferAttribute(ru, 2)); g.setAttribute('rx', new T.BufferAttribute(rx, 3)); g.setAttribute('rd', new T.BufferAttribute(rd, 4)); if (ice) g.setAttribute('ric', new T.BufferAttribute(ri, 1)); put(g, roadMat(w, kind, { ice }), { cast: 1, order: 1, name: 'road' }); }
  const ko = 0.55, tint = ['#d2d0ca', '#dccfbd', '#b9c2cb', '#80828c', '#e2d8c8', '#9aa3b0'][lk], conc = lk < 5 ? groundHD(std({}), hd.concrete, { tint, shore: lk === 1 ? w.edgeY - L.drop : undefined }) : std({ roughness: 0.5, color: L.body, metalness: 0.35 });
  put(extrude(tr, [[[1, 0, 0], [1, ko, 0.03], 0, 0.2], [[1, ko, 0.03], [1, ko, -H], 0, 0.25], [[1, ko, -H], [-1, -ko, -H], 0, 3], [[-1, -ko, -H], [-1, -ko, 0.03], 0, 0.25], [[-1, -ko, 0.03], [-1, 0, 0], 0, 0.2]], on, 0.22), conc, { cast: 1, name: 'body' });
  // kerbs: a raised, striped edge that runs out flat at both ends
  { const S = [[[-1, -0.04, 0], [-1, 0.0, 0.085], 1, 0.98], [[-1, 0.0, 0.085], [-1, 0.6, 0.05], 0.98, 0.2], [[-1, 0.6, 0.05], [-1, 0.78, 0.003], 0.2, 0], [[1, -0.78, 0.003], [1, -0.6, 0.05], 0, 0.2], [[1, -0.6, 0.05], [1, 0.0, 0.085], 0.2, 0.98], [[1, 0.0, 0.085], [1, 0.04, 0], 0.98, 1]], g = extrude(tr, S, (i) => on(i) && bend[at(i)], 1), P = g.attributes.position, U = g.attributes.uv; const ends = soft(n, (i) => bend[i] && tr.floor[i], 3); let k = 0; const per = P.count / S.length; for (const [A, B] of S) for (let j = 0; j < per; j += 2) { const i = at(Math.round(U.getY(k))), f = 1 - Math.min(1, Math.max(0, ends[i] - 0.5) * 2.2); for (const h of [A[2], B[2]]) { const q = (h - 0.003) * f; P.setXYZ(k, P.getX(k) - tr.U[0][i] * q, P.getY(k) - tr.U[1][i] * q, P.getZ(k) - tr.U[2][i] * q); k++; } } if (P.count) put(g, kerbMat(w, '#e9e8e2', L.acc), { name: 'kerb' }); }
  const am = w.edgeM = std({ color: L.acc, roughness: 0.45, emissive: L.acc, emissiveIntensity: 0.06 + 0.9 * L.dark, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); put(extrude(tr, [[[1, ko + 0.015, -0.28], [1, ko + 0.015, -0.42]], [[-1, -ko - 0.015, -0.42], [-1, -ko - 0.015, -0.28]]], on), am);
  // walls: printed boards inside, concrete outside, a rounded coloured top
  const rail = (i) => on(i) && tr.rail[at(i)]; let bt = null; if (tr.rail.some((v) => v)) {
    bt = keep(w.look, 'boards', () => pic(w.r, boardPic(L.acc))); const bm = boardMat(w, bt); put(extrude(tr, [[[-1, -0.03, 0], [-1, -0.06, 0.8], 1, 0]], rail, 1 / BOARDS), bm, { name: 'wall' }); put(extrude(tr, [[[1, 0.06, 0.8], [1, 0.03, 0], 0, 1]], rail, -1 / BOARDS), bm, { name: 'wall' });
    put(extrude(tr, [[[-1, -0.42, -0.05], [-1, -0.38, 0.78]], [[1, 0.38, 0.78], [1, 0.42, -0.05]]], rail, 0.22), conc.isMeshStandardMaterial && lk < 5 ? conc : std({ color: L.body, roughness: 0.55 }), { cast: 1 });
    const lip = w.lipM = lipMat(w); put(extrude(tr, [[[-1, -0.40, 0.765], [-1, -0.34, 0.83], 0, 0.2], [[-1, -0.34, 0.83], [-1, -0.09, 0.83], 0.2, 0.85], [[-1, -0.09, 0.83], [-1, -0.03, 0.765], 0.85, 1], [[1, 0.03, 0.765], [1, 0.09, 0.83], 1, 0.85], [[1, 0.09, 0.83], [1, 0.34, 0.83], 0.85, 0.2], [[1, 0.34, 0.83], [1, 0.40, 0.765], 0.2, 0]], rail), lip, { cast: 1 });
  }
  startGrid(w, add, { conc, bt, ko, H }); return { conc, bend, rail };
}
/* ---------- the start: painted boxes in rows, a barrier behind the last row ---------- */
export const slots = (tr) => { if (tr.grid && tr.grid.length) return tr.grid; const o = [], lim = tr.w[Math.min(8, tr.n - 1)] / 2 - 1.08, wide = Math.min(3.1, lim), end = 3 - (tr.apron || 0); for (let s = tr.start; s >= end; s -= 6) { o.push([s, 0]); if (lim >= 2.4 && s - 1.2 >= end) o.push([s - 1.2, -wide], [s - 1.2, wide]); } return o; }; // the same places as in traffic.js
function startGrid(w, add, { conc, bt, ko, H }) {
  const tr = w.tr, L = w.L, ap = tr.apron || 0, F = (s, d, h) => { const i = clamp(Math.round(s), 0, tr.n - 1), k = Math.min(0, s - i), m = new T.Matrix4().makeBasis(V(-tr.R[0][i], -tr.R[1][i], -tr.R[2][i]), V(tr.U[0][i], tr.U[1][i], tr.U[2][i]), V(tr.T[0][i], tr.T[1][i], tr.T[2][i])), e = s - i; return m.setPosition(tr.x[i] + tr.R[0][i] * d + tr.U[0][i] * h + tr.T[0][i] * e, tr.y[i] + tr.R[1][i] * d + tr.U[1][i] * h + tr.T[1][i] * e, tr.z[i] + tr.R[2][i] * d + tr.U[2][i] * h + tr.T[2][i] * e); };
  const list = slots(tr); if (list.length) { // one white box per car, open at the back, with a yellow line for the nose
    const t = keep(w.look, 'slot', () => { const x = cv(256, 512); x.clearRect(0, 0, 256, 512); x.fillStyle = 'rgba(240,238,230,.95)'; x.fillRect(4, 26, 248, 16); x.fillRect(4, 26, 13, 330); x.fillRect(239, 26, 13, 330); x.fillStyle = 'rgba(246,185,12,.95)'; x.fillRect(4, 6, 248, 9); x.globalCompositeOperation = 'destination-out'; const r = rng(5); for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.5})`; x.fillRect(r() * 256, r() * 512, 1 + r() * 5, 1 + r() * 3); } return pic(w.r, x, { clamp: 1 }); });
    const g = new T.PlaneGeometry(2.5, 5).rotateX(-Math.PI / 2).rotateY(Math.PI), m = new T.InstancedMesh(g, std({ map: t, transparent: true, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), list.length); list.forEach(([s, d], i) => m.setMatrixAt(i, F(s + 0.2, d, 0.012))); m.receiveShadow = true; m.computeBoundingSphere(); m.name = 'grid'; add(m); }
  // both open ends of the road get a wall: boards towards the cars, concrete behind
  const W = tr.w[0], cap = (s, wd, face) => { const f = F(s, 0, 0), G = add(new T.Group()); G.applyMatrix4(f); const box = (a, b, c, x, y, z, m) => { const q = new T.Mesh(new T.BoxGeometry(a, b, c).translate(x, y, z), m); q.castShadow = q.receiveShadow = true; G.add(q); return q; }; box(wd + ko * 2, H + 0.06, 0.3, 0, -H / 2 + 0.03, face * 0.1, conc); box(wd + 0.84, 0.8, 0.36, 0, 0.4, face * 0.05, conc); if (bt) { const b = new T.PlaneGeometry(wd, 0.8), U = b.attributes.uv; for (let i = 0; i < 4; i++) U.setXY(i, 1 - U.getY(i), (U.getX(i) * wd + 9.4) / BOARDS); const q = new T.Mesh(b.translate(0, 0.4, 0), boardMat(w, bt)); q.rotation.y = face < 0 ? 0 : Math.PI; q.position.z = -face * 0.14; q.receiveShadow = true; G.add(q); } box(wd + 0.84, 0.07, 0.38, 0, 0.83, face * 0.05, std({ color: L.acc, roughness: 0.45, emissive: L.acc, emissiveIntensity: 0.03 + L.dark })); };
  if (ap) cap(-ap, W, -1); else cap(0, W, -1);
}

/* ---------- ground ---------- */
const TURF = 'uniform sampler2D C; void main(){ vec3 c=texture2D(C,u).rgb,m=textureLod(C,u,9.).rgb,b=textureLod(C,u,5.5).rgb; c*=mix(vec3(1.),m/max(b,vec3(.01)),.7); float l=dot(c,vec3(.3,.59,.11)),k=l/dot(m,vec3(.3,.59,.11)); c=mix(vec3(l),c,.92)*vec3(.80,.95,1.05); gl_FragColor=vec4(c,clamp(k*.5,0.,1.)); }';
// 64 m of town ground: blocks of asphalt, concrete and parking places. r brightness, g roughness, b relief, a water level
const STREET = `float ln(float d,float w){ return ss(w+.05,w-.03,abs(d)); } void main(){ vec2 m=u*64.,b=floor(m/16.),q=m-b*16.; float id=hf(ivec2(b),51U),a=pf(u,vec2(5.),6,52U),f=pf(u,vec2(80.),3,53U),al=mix(.62,1.38,a)*mix(.92,1.08,f),kp=1.,pt=0.; vec2 e=min(q,16.-q); float o=min(e.x,e.y);
  if(id>.62){ vec2 s=fract(m/4.); vec2 g=min(s,1.-s)*4.; float t=hf(ivec2(floor(m/4.)),54U); al*=1.35*mix(.86,1.14,t); al*=1.-.55*ss(.06,.02,min(g.x,g.y)); } else if(id>.30){ float x=mod(q.x,2.6); float k=ln(x-1.3,.06)*step(abs(q.y-8.),5.2)*step(1.2,o); k=max(k,ln(q.y-8.,.06)*step(1.2,o)); k*=ss(.25,.6,pf(u,vec2(40.),3,55U)); pt=k*.8; kp*=1.-.5*k; } else { float t=ss(.52,.50,pf(u,vec2(3.),2,56U)); al*=mix(.86,1.1,t); }
  al*=1.-.35*ss(.10,.03,o); vec2 h=q-vec2(4.,11.); float r=length(h); if(id<.62){ al=mix(al,.8,ss(.40,.37,r)); al*=1.-.6*ln(r-.40,.02); }
  gl_FragColor=vec4(mix(clamp(al*.5,0.,.85),1.,pt),.8,kp,clamp((pf(u,vec2(6.),5,57U)-.5)*1.7+.5,0.,1.)); }`;
const GROUND = {
  turf: { decl: 'uniform sampler2D gA;', main: `
  vec2 p=vP.xz; float d=length(vViewPosition),nr=1.-smoothstep(10.,80.,d); vec4 A=texture2D(gA,p*.41),B=texture2D(gA,mat2(.8,.6,-.6,.8)*p*.083),Z=texture2D(hZ,p*.0051),Y=texture2D(hZ,p*.043); vec3 me=textureLod(gA,p,10.).rgb;
  vec3 c=mix(me,A.rgb,.35+.65*nr)*mix(vec3(1.),B.rgb/me,.30+.25*nr); // blades near, tufts further away
  vec2 q=p*.1818,f=fwidth(q),sq=clamp((abs(fract(q*.5)-.5)*4.-1.)/max(f*2.,vec2(.05)),-1.,1.)*(1.-smoothstep(.5,1.4,f)),E=normalize(cameraPosition.xz-p); c*=1.+.17*(sq.x*(.35+.65*abs(E.y))*sign(E.y+1e-4)+.45*sq.y*E.x); // mown in lanes: the blades lean away or towards you
  c=mix(c,c*vec3(1.35,1.1,.75),smoothstep(.55,.95,Z.r*.7+Y.r*.3)*.35); float rd=texture2D(gD,(p-gB.xy)*gB.z).r*24.; vec2 dx=dFdx(p),dy=dFdy(p);
  float gv=smoothstep(2.5,1.5,rd+(Y.b-.5)*1.3+(A.a-.5)*.9); if(gv>0.){ vec4 G=textureGrad(hZ,p*1.31,dx*1.31,dy*1.31); vec3 k=vec3(.215,.190,.160)*mix(1.,.45+1.1*G.b,.35+.65*nr)*mix(.85,1.15,Y.r); c=mix(c,k,gv); } c*=mix(.52,1.,smoothstep(-.3,1.5,rd)); // gravel along the walls
  c*=mix(.84,1.14,Z.g)*mix(.93,1.07,Y.b); sA=mix(1.,.55+.9*A.a,nr*.7); sN=normalize(vNormal); sR=.93; diffuseColor.rgb=c;` },
  snow: { decl: 'uniform sampler2D gA,gC,gN; uniform float gT;', main: `
  vec2 p=vP.xz; float d=length(vViewPosition),nr=1.-smoothstep(10.,70.,d),md=1.-smoothstep(60.,320.,d); vec4 A=texture2D(gA,p*.31),B=texture2D(gA,mat2(.8,.6,-.6,.8)*p*.037+.3),Z=texture2D(hZ,p*.0061),Y=texture2D(hZ,p*vec2(.031,.083)); vec3 N=normalize(vNormal),W=(vec4(N,0.)*viewMatrix).xyz;
  vec2 n=(A.xy*2.-1.)*.5*nr+(B.xy*2.-1.)*.55*md; vec3 c=vec3(.80,.845,.885)*mix(.93,1.05,A.b)*mix(.92,1.04,Z.r); c=mix(c,c*vec3(.80,.90,1.02),smoothstep(.55,.15,Y.r*.6+B.b*.4)*.55); // hollows are bluer
  c*=mix(vec3(.60,.66,.74),vec3(1.),smoothstep(-.3,1.6,texture2D(gD,(p-gB.xy)*gB.z).r*24.)); float rk=smoothstep(.80,.70,W.y+(Z.b-.5)*.2+(Y.b-.5)*.12); sR=.62+.12*A.b;
  vec3 px=dFdx(vP)*gT,py=dFdy(vP)*gT; if(rk>0.){ bool sx=abs(W.x)>abs(W.z); vec2 h=(sx?vP.zy:vP.xy)*gT,dx=sx?px.zy:px.xy,dy=sx?py.zy:py.xy; vec3 rc=textureGrad(gC,h,dx,dy).rgb*vec3(.62,.66,.74); vec2 rn=textureGrad(gN,h,dx,dy).xy*2.-1.; c=mix(c,rc,rk); n=mix(n,rn*.9,rk); sR=mix(sR,.8,rk); }
  if(uQ>.5) N=normalize(N+(viewMatrix*vec4(n.x,0.,n.y,0.)).xyz); sN=N; diffuseColor.rgb=c;
  if(uQ>1.5&&d<22.&&rk<.1){ vec2 g=mod(p*46.,1024.),i=floor(g); float h=fract(sin(dot(i,vec2(12.9898,78.233)))*43758.5453); vec3 E=normalize(vViewPosition); sE=vec3(1.,1.05,1.15)*step(.975,h)*pow(.5+.5*sin(h*6283.+dot(E.xy,vec2(95.,71.))),18.)*(1.-d/22.)*smoothstep(.5,.1,length(fract(g)-.5))*1.3*(1.-.8*uNi); }` },
  city: { decl: 'uniform sampler2D rM,gA;' + LAMP, main: `
  vec2 p=vP.xz; float d=length(vViewPosition),nr=1.-smoothstep(12.,70.,d),fa=smoothstep(60.,420.,d); vec4 M=texture2D(rM,p*.015625),A=texture2D(gA,p*.36),Z=texture2D(hZ,p*.0083); float g=mix(1.,A.b*2.,.3+.7*nr); float rd=texture2D(gD,(p-gB.xy)*gB.z).r*24.; 
  vec3 c=mix(vec3(.066,.068,.076)*M.r*2.,vec3(.40,.39,.37),smoothstep(.85,1.,M.r))*g*mix(.75,1.2,Z.r); float lv=M.a*.62+Z.b*.30+.10-(A.a-.5)*.06; vec2 q=abs(fract(p*.8)-.5),f=max(fwidth(p*.8),.001); float cu=abs(rd-3.3),w1=max(fwidth(rd),.01),sw=clamp((3.45-rd)/w1+.5,0.,1.),j=max(clamp((q.x-.485)/f.x+.5,0.,1.),clamp((q.y-.485)/f.y+.5,0.,1.))*clamp(1.4-f.x*3.,0.,1.),cs=clamp((.15-cu)/w1+.5,0.,1.); // pavement of slabs with a kerbstone along the road
  vec2 id=floor(p*.8); vec3 pv=vec3(.135,.132,.130)*(.85+.3*fract(sin(dot(id,vec2(12.9,78.2)))*43758.5))*g*(1.-.55*j); pv=mix(pv,vec3(.20,.195,.19)*g,cs); c=mix(c,pv,sw); lv-=sw*.10; lv+=.16*smoothstep(1.1,.0,rd-3.45)*(1.-sw)-cs*.2;
  float da=mix(smoothstep(.40,.60,lv),.6,fa),pu=mix(smoothstep(.655,.70,lv),.12,fa); c*=mix(.8,.45,da)*mix(.5,1.,smoothstep(-.3,1.2,rd)); sR=mix(mix(mix(.55,.30,da),.04,pu),.62,fa); sK=mix(.08*da,.8,pu)*(1.-.6*fa);
  vec3 N=normalize(vNormal); if(uQ>.5){ vec2 n=(A.xy*2.-1.)*.7*M.b*nr*(1.-pu)+pu*(texture2D(hZ,p*.21+uT*.02).ga-.5)*.02; N=normalize(N+(viewMatrix*vec4(n.x,0.,n.y,0.)).xyz); } sN=N; diffuseColor.rgb=c; sE+=c*lampAt(1.)*(1.-.9*pu);` },
};
// how far it is to the edge of the road (metres / 24), seen from above: shoulder, pavement, shade at the foot of the walls
function roadPic(w) {
  const tr = w.tr, B = w.box, S = w.q ? 512 : 256, D = 24, ap = tr.apron || 0, E = (B.r + ap) * 2 + 64, k = S / E, x0 = B.cx - E / 2, z0 = B.cz - E / 2, d = new Float32Array(S * S).fill(D); for (let i = -ap; i < tr.n; i += 2) { const j = Math.max(0, i), e = Math.min(0, i); if (!tr.floor[j] || tr.loop[j]) continue; const tl = Math.hypot(tr.T[0][j], tr.T[2][j]) || 1, tx = tr.T[0][j] / tl, tz = tr.T[2][j] / tl, x = tr.x[j] + tr.T[0][j] * e, z = tr.z[j] + tr.T[2][j] * e, hw = tr.w[j] / 2 + 0.6, h = Math.max(0, tr.y[j] - w.groundY(x, z) - 1.6) * 3, R = hw + D - h; if (R <= hw) continue; const a = Math.max(1, Math.floor((x - R - x0) * k)), b = Math.min(S - 2, Math.ceil((x + R - x0) * k)), c = Math.max(1, Math.floor((z - R - z0) * k)), f = Math.min(S - 2, Math.ceil((z + R - z0) * k)); for (let q = c; q <= f; q++) { const dz = z0 + (q + 0.5) / k - z; for (let p = a; p <= b; p++) { const dx = x0 + (p + 0.5) / k - x, g = clamp(dx * tx + dz * tz, -1.1, 1.1), u = dx - g * tx, v = dz - g * tz, m = Math.sqrt(u * u + v * v) - hw + h; if (m < d[q * S + p]) d[q * S + p] = m; } } }
  const o = new Uint8Array(S * S); for (let i = 0; i < o.length; i++) o[i] = clamp(d[i] / D * 255, 0, 255); const t = new T.DataTexture(o, S, S, T.RedFormat); t.minFilter = t.magFilter = T.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return { t, box: V(x0, z0, 1 / E) };
}
function groundMat(w, kind) {
  const r = w.r, hd = w.hd, G = GROUND[kind], uni = {}; if (kind === 'turf') uni.gA = u(keep(w.look, 'turf', () => bake(r, 1024, 1024, TURF, { C: hd.ground.map }, { an: 4, srgb: 1 })).texture); else if (kind === 'snow') { uni.gA = u(grain(w, hd.ground, 1.5, 1024).texture); uni.gC = u(hd.ground2.map); uni.gN = u(hd.ground2.normalMap); uni.gT = u(1 / 14); } else { uni.gA = u(grain(w, hd.ground, 1.1).texture); uni.rM = u(keep(w.look, 'street', () => bake(r, 1024, 1024, STREET, {}, { an: 8 })).texture); }
  if (kind === 'city') Object.assign(uni, w.lamps.uni); const rd = roadPic(w); uni.gD = u(rd.t); uni.gB = u(rd.box); const m = surf(std({}), 'gnd' + kind, uni, { ...G, decl: 'uniform sampler2D gD; uniform vec3 gB; ' + G.decl, fx: w.real.fx && kind === 'city', wet: kind === 'city' }); m.addEventListener('dispose', () => { rd.t.dispose(); if (kind === 'city') uni.gL.value.dispose(); }); return m;
}
export function groundwork(w, lk, add) { // called by buildGround in world.js
  w.mist = w.pools = w.lamps = null;
  const sk = w.root.children.find((o) => o.material === w.skyM); sk.renderOrder = 3; sk.name = 'sky'; w.stars = lk === 1 || lk === 4 ? null : add(w.hd.sky.stars()); // the sky is drawn last, where nothing else is
  const B = w.box, m = w.edgeY - w.L.drop; w.anim = [(t) => { SU.uT.value = t % 3600; SU.uQ.value = w.q; SU.uNi.value = w.nightV; if (w.lamps && w.lamps.lv) w.lamps.uni.uLp.value = w.lamps.lv.value; }]; if (lk === 3) lampMap(w); if (lk === 1) return bayWater(w, add, m); if (lk === 4) return cloudSea(w, add); if (lk === 5) return;
  const R = B.r + (lk === 0 ? 2600 : lk === 3 ? 900 : 420), n = lk !== 2 ? 8 : w.q ? 150 : 100, g = new T.PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2), p = g.attributes.position, warp = (v) => Math.sign(v) * (0.45 * Math.abs(v) + 0.55 * v * v); for (let i = 0; i < p.count; i++) { const x = B.cx + warp(p.getX(i)) * R, z = B.cz + warp(p.getZ(i)) * R; p.setXYZ(i, x, w.groundY(x, z), z); } g.computeVertexNormals();
  const mt = groundMat(w, ['turf', 0, 'snow', 'city'][lk]); if (lk === 0) { mt.polygonOffset = true; mt.polygonOffsetFactor = 3; mt.polygonOffsetUnits = 60; } const q = w.groundMesh = add(new T.Mesh(g, mt)); q.receiveShadow = true; q.renderOrder = 2; q.name = 'ground';
}

/* ---------- water ---------- */
// waves: rg slope, b height. Made of whole waves, so it tiles; it is read at three sizes that never line up
const WAVES = `void main(){ vec2 g=vec2(0.),q=u+(vec2(pf(u,vec2(5.),2,3U),pf(u,vec2(5.),2,4U))-.5)*.035; float h=0.; for(int i=0;i<34;i++){ float k=float(i)/34.,a=.6+(hf(ivec2(i,3),7U)-.5)*2.5,f=2.+pow(k,1.5)*34.; vec2 v=floor(vec2(cos(a),sin(a))*f+.5); float L=length(v); if(L<1.) continue; float A=pow(L,-1.18),ph=dot(v,q)*6.2831853+hf(ivec2(i,9),8U)*6.2831853,s=sin(ph); h+=A*(s*.5+.5)*(s*.5+.5)*2.; g+=A*v*cos(ph)*(s+1.); } gl_FragColor=vec4(clamp(g*.085+.5,0.,1.),clamp(h*.13,0.,1.),1.); }`;
function depthPic(w) { // distance to the nearest shore, 0 at the beach, 1 from 30 m on
  let L = w.shoals; if (!L) { L = []; w.root.traverse((o) => { if (o.userData && o.userData.banks) for (const b of o.userData.banks) L.push([b.x, b.z, b.R]); }); } const S = 256, B = w.box, E = B.r * 2 + 260, x0 = B.cx - E / 2, z0 = B.cz - E / 2, d = new Uint8Array(S * S).fill(255); for (const [x, z, R] of L) { const k = S / E, a = Math.max(1, Math.floor((x - R - 30 - x0) * k)), b = Math.min(S - 2, Math.ceil((x + R + 30 - x0) * k)), c = Math.max(1, Math.floor((z - R - 30 - z0) * k)), e = Math.min(S - 2, Math.ceil((z + R + 30 - z0) * k)); for (let j = c; j <= e; j++) for (let i = a; i <= b; i++) { const q = Math.hypot(x0 + (i + 0.5) / k - x, z0 + (j + 0.5) / k - z) - R, v = clamp(q / 30, 0, 1) * 255; if (v < d[j * S + i]) d[j * S + i] = v; } }
  const t = new T.DataTexture(d, S, S, T.RedFormat); t.minFilter = t.magFilter = T.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return { t, box: new T.Vector3(x0, z0, 1 / E) };
}
function bayWater(w, add, y) {
  const S = w.hd.sky, L = w.L, none = new T.DataTexture(new Uint8Array([255]), 1, 1, T.RedFormat); none.needsUpdate = true; const m = new T.ShaderMaterial({ uniforms: { ...S.uniforms(0), ...SU, wN: u(keep(w.look, 'waves', () => bake(w.r, 512, 512, WAVES, {}, { an: 4 })).texture), wD: u(none), wB: u(V()), hZ: u(noiseTex()), sunC: u(lin(L.sunC)), sunD: u(w.sunS), night: u(0) }, vertexShader: 'varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }', fragmentShader: `varying vec3 w; uniform sampler2D wN,wD,hZ; uniform vec3 sunC,sunD,wB; uniform float uQ,uT,night; ${S.glsl}
  const mat2 R1=mat2(.81,.586,-.586,.81),R2=mat2(.36,-.933,.933,.36);
  void main(){ vec3 E=cameraPosition-w; float d=length(E); E/=d; vec2 p=w.xz; vec3 a=texture2D(wN,p*.0083+uT*vec2(.0026,.0013)).xyz,b=texture2D(wN,R1*p*.031-uT*vec2(.0061,-.0035)).xyz; vec2 s=(a.xy*2.-1.)*.75+(b.xy*2.-1.)*.8; float h=a.z*.55+b.z*.45,mi=1.-smoothstep(20.,190.,d);
    if(uQ>.5&&mi>0.){ vec3 c=texture2D(wN,R2*p*.117+uT*vec2(.021,-.016)).xyz; s+=(c.xy*2.-1.)*.75*mi; h+=(c.z-.4)*.25*mi; }
    float gu=texture2D(hZ,p*.0021+uT*.0011).g,am=mix(.20,.34,gu)*mix(1.,.32,smoothstep(120.,2400.,d)); vec3 n=normalize(vec3(-s.x*am,1.,-s.y*am)); // calmer and rougher fields
    float nv=max(dot(n,E),.03),f=.02+.98*pow(1.-nv,5.)/(1.+2.2*am); vec3 r=reflect(-E,n); r.y=abs(r.y)+.015; r=normalize(r); vec3 sky=min(skyLod(r,mix(3.,5.,smoothstep(30.,600.,d))),vec3(2.4));
    float dm=texture2D(wD,(p-wB.xy)*wB.z).r,sh=exp(-dm*4.2); vec3 deep=mix(vec3(.004,.040,.066),vec3(.010,.085,.105),smoothstep(.25,.75,h)),bod=mix(deep,vec3(.055,.30,.29),sh); bod=mix(bod,vec3(.42,.40,.29),smoothstep(.55,1.,sh)*.8)*mix(.82,1.18,h);
    vec3 su=normalize(vec3(sunD.x,max(sunD.y,.12),sunD.z)); bod+=vec3(.012,.085,.075)*pow(max(dot(-E.xz,normalize(su.xz)),0.),3.)*smoothstep(.45,.95,h); // light through the crests
    float g=max(dot(r,su),0.),far=smoothstep(60.,900.,d); vec3 gl=sunC*(pow(g,18.)*.16+pow(g,mix(420.,160.,far))*mix(7.,2.6,far)); vec3 col=bod*(1.-f)+sky*f+gl*f*6.;
    float ho=smoothstep(500.,3800.,d); if(ho>0.) col=mix(col,skyLod(normalize(vec3(-E.x,.012,-E.z)),4.),ho); col*=1.-.93*night; gl_FragColor=vec4(col,${w.real.fx ? 'mix(.12,1.,smoothstep(150.,700.,d))' : '1.'});
#include <tonemapping_fragment>
#include <colorspace_fragment>
  }` }); const q = add(new T.Mesh(new T.PlaneGeometry(9000, 9000, 6, 6).rotateX(-Math.PI / 2), m)); q.position.set(w.box.cx, y, w.box.cz); q.renderOrder = 2; q.name = 'water'; w.waterM = m;
  let made = 0; w.anim.push(() => { if (made || !w.root) return; made = 1; const o = depthPic(w); m.uniforms.wD.value = o.t; m.uniforms.wB.value.copy(o.box); none.dispose(); });
}

/* ---------- a sea of clouds: a real surface with hills, seen from above ---------- */
const PUFF = `float dome(float d){ d=min(1.,d*1.28); return sqrt(max(0.,1.-d*d)); } void main(){ vec2 w=u+(vec2(pf(u,vec2(5.),4,1U),pf(u,vec2(5.),4,2U))-.5)*.05; float big=smoothstep(.22,.78,pf(u,vec2(3.),3,3U)),a=dome(wo(w*5.,vec2(5.),4U)),b=dome(wo(w*12.,vec2(12.),5U)); float h=.30*big+.30*a*(.45+.75*big)+.20*b*(.35+.65*a)+.12*dome(wo(w*27.,vec2(27.),6U))*(.4+.6*b)+.055*dome(wo(w*58.,vec2(58.),7U)); gl_FragColor=vec4(h,h,h,1.); }`;
const PUFF2 = `uniform sampler2D H; void main(){ float e=1./1024.,h=texture2D(H,u).r; vec2 a=vec2(textureLod(H,u-vec2(e,0.),0.).r-textureLod(H,u+vec2(e,0.),0.).r,textureLod(H,u-vec2(0.,e),0.).r-textureLod(H,u+vec2(0.,e),0.).r),b=vec2(textureLod(H,u-vec2(e*6.,0.),2.).r-textureLod(H,u+vec2(e*6.,0.),2.).r,textureLod(H,u-vec2(0.,e*6.),2.).r-textureLod(H,u+vec2(0.,e*6.),2.).r); float ao=(h-textureLod(H,u,4.).r)*2.2+(textureLod(H,u,3.).r-textureLod(H,u,6.).r)*1.4; gl_FragColor=vec4(clamp((a*7.+b*2.6)*.5+.5,0.,1.),clamp(h,0.,1.),clamp(ao+.5,0.,1.)); }`;
// colour of the clouds at a place, seen from E (to the eye) at distance d. The sea uses it, and everything that stands in the clouds fades into the same colour (matter() in props-kit.js)
// (its names start with cl: the shader of the crowd has its own cS)
const CLOUD = `uniform sampler2D clA; uniform vec3 clS,clD; uniform float clT,clN,clY,clQ;
const vec2 clW1=vec2(.0018,.0012),clW2=vec2(-.0036,.0052),clW3=vec2(.013,.004); // the wind moves the small puffs faster than the big ones
float cloudY(vec2 p,float l){ return (textureLod(clA,p*.0021+clT*clW1,l).b-.45)*46.; } // height of the billows in metres
vec3 cloudC(vec2 p,vec3 E,float d){
  vec2 v=p*.0021+clT*clW1,D=normalize(clD.xz)*.0021; vec4 a=texture2D(clA,v); float m1=(1.-smoothstep(300.,1500.,d))*step(.5,clQ),m2=(1.-smoothstep(90.,420.,d))*step(1.5,clQ),h=a.b,o=(a.a-.5)*1.5; vec2 s=(a.xy*2.-1.)*1.1;
  if(m1>0.){ mat2 R=mat2(.8,.6,-.6,.8); vec2 k=R*(E.xz/max(E.y,.35)),q=R*p*.0094+clT*clW2; q+=k*.075*m1*(textureLod(clA,q,1.).b-.4); vec4 b=texture2D(clA,q); s+=(b.xy*2.-1.)*R*.9*m1; h+=(b.b-.42)*.24*m1; o+=(b.a-.5)*2.1*m1; // puffs that stand out towards the eye
    if(m2>0.){ vec4 e=texture2D(clA,p.yx*.029+clT*clW3); s+=(e.yx*2.-1.)*.35*m2; o+=(e.a-.5)*1.1*m2; } }
  float sd=1.-clamp(((textureLod(clA,v+D*38.,2.5).b-h)*46.-8.)*.10,0.,1.); // big billows throw their shade on the next ones
  float t=clamp(.40+o*.5+(h-.42)*1.5,0.,1.),l=(.15+.85*smoothstep(-.15,.75,dot(normalize(vec3(s.x,1.,s.y)),normalize(clD+vec3(0.,.08,0.)))))*(.2+.8*sd)*t*t*(3.-2.*t); // lit by how far they stick out and by their slope
  vec3 c=mix(vec3(.07,.135,.36),vec3(.25,.38,.68),smoothstep(0.,.7,t))+clS*l*.95; float bk=pow(max(dot(-E,clD),0.),6.); return (c+clS*bk*.35*(1.-t*.5))*mix(vec3(1.),vec3(.055,.068,.10),clN); }`;
function cloudSea(w, add) {
  const S = w.hd.sky, tr = w.tr, L = w.L, tx = keep(w.look, 'puff', () => { const h = bake(w.r, 1024, 1024, PUFF, {}, { type: T.HalfFloatType }), q = bake(w.r, 1024, 1024, PUFF2, { H: h.texture }, { an: 2 }); h.dispose(); return q; });
  const nr = 96, ns = 144, P = new Float32Array((nr + 1) * (ns + 1) * 3), I = []; for (let i = 0; i <= nr; i++) { const r = i ? 26 * Math.pow(6600 / 26, (i - 1) / (nr - 1)) : 0; for (let j = 0; j <= ns; j++) { const a = j / ns * Math.PI * 2, k = (i * (ns + 1) + j) * 3; P[k] = Math.cos(a) * r; P[k + 2] = Math.sin(a) * r; if (i && j) { const c = i * (ns + 1) + j, b = c - ns - 1; I.push(b - 1, c, c - 1, b - 1, b, c); } } } const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setIndex(I);
  const U = { clA: u(tx.texture), clS: u(lin(L.sunC)), clD: u(w.sunD), clT: SU.uT, clN: SU.uNi, clQ: SU.uQ, clY: u(tr.minY - 46) };
  w.mist = { u: U, head: CLOUD, frag: '{ float y=vMi.y-clY; if(y<40.){ float h=textureLod(clA,vMi.xz*.0021+clT*clW1,1.5).b,t=(h-.45)*46.,k=1.-smoothstep(t-3.,t+17.,y+(texture2D(tG,vMi.xz*.021+vMi.y*.017).r-.5)*13.); outgoingLight=mix(outgoingLight,(mix(vec3(.13,.21,.46),vec3(.24,.36,.65),h)+clS*(.10+.62*h))*mix(vec3(1.),vec3(.055,.068,.10),clN),k*k*(3.-2.*k)); } }' };
  const m = new T.ShaderMaterial({ uniforms: { ...S.uniforms(0), hZ: u(noiseTex()), ...U }, side: T.DoubleSide, vertexShader: `varying vec3 w; ${CLOUD.split('vec3 cloudC')[0]} void main(){ vec4 p=modelMatrix*vec4(position,1.); float d=length(position.xz); p.y+=cloudY(p.xz,d<900.?1.5:3.)*smoothstep(5200.,1200.,d); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`, fragmentShader: `varying vec3 w; ${CLOUD} ${S.glsl}
  void main(){ vec3 E=cameraPosition-w; float d=length(E); E/=d; vec3 c=cloudC(w.xz,E,d); if(d>700.) c=mix(c,skyLod(normalize(vec3(-E.x,.02,-E.z)),4.5)*(1.-.93*clN),smoothstep(700.,4600.,d)); gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
  }` }); const q = add(new T.Mesh(g, m)); q.position.set(w.box.cx, tr.minY - 46, w.box.cz); q.frustumCulled = false; q.renderOrder = 2; q.name = 'sea';
}
