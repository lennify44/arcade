// The picture is put together here, for every level and for both looks (world.js calls render() once per picture).
// scene (HDR, MSAA, depth) -> half size copy with distance -> contact shadows -> mirrors (only worlds that have mirroring surfaces) -> glow + sun rays
// -> one pass for motion blur / depth of field, mirrors, haze, exposure and film colours -> edges smoothed, scaled to the canvas, sharpened, grain.
// A material can write 1 - mirror strength into alpha (see mirror()), everything else leaves alpha at 1.
import * as T from '../lib/three.module.js';
export const NCAR = 6;
/* what each level costs: samples of the edge smoothing, contact shadow taps, steps of a mirror ray and growth of the step, taps of the motion blur / depth of field, taps of the sun rays */
export const FXL = [
  { ms: 0, ao: 0, mir: 0, gr: 1.3, mb: 0, dof: 10, ray: 14 },
  { ms: 2, ao: 6, mir: 12, gr: 1.34, mb: 5, dof: 14, ray: 18 },
  { ms: 2, ao: 8, mir: 18, gr: 1.24, mb: 7, dof: 20, ray: 22 },
  { ms: 4, ao: 14, mir: 28, gr: 1.17, mb: 11, dof: 30, ray: 28 }];
const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
// uZ, uF: distance and place in front of the camera from the depth picture
const POS = 'uniform highp sampler2D tD; uniform vec2 uZ,px,hx; uniform vec4 uF; float lz(float z){ return uZ.x/(z*2.-1.+uZ.y); } vec3 vd(vec2 u,float d){ return vec3((u*2.-1.+uF.zw)*d*uF.xy,-d); } vec3 vq(ivec2 q){ q=clamp(q,ivec2(0),textureSize(tD,0)-1); return vd((vec2(q)+.5)*px,lz(texelFetch(tD,q,0).x)); } float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }';
// normal from depth: take the neighbour on the same surface
const NOR = 'vec3 nrm(ivec2 q,vec3 p){ vec3 a=vq(q+ivec2(2,0))-p,b=p-vq(q-ivec2(2,0)),c=vq(q+ivec2(0,2))-p,d=p-vq(q-ivec2(0,2)); return normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d)); }';
const HALF = `varying vec2 vUv; uniform sampler2D tC; ${POS}
void main(){ float z=texelFetch(tD,min(ivec2(gl_FragCoord.xy)*2,textureSize(tD,0)-1),0).x; gl_FragColor=vec4(min(texture2D(tC,vUv).rgb,vec3(16.)),z>=.99999?6e4:min(lz(z),5e4)); }`;
// contact shadows: a small and a wide ring, the pattern repeats every 4x4 points so that the 4x4 average behind it takes it out completely. g = 1 / distance
const AO = `varying vec2 vUv; uniform float ps; ${POS} ${NOR}
float b4(ivec2 p){ int x=p.x&3,y=p.y&3,q=x^y; return float(((q&1)<<3)|((y&1)<<2)|((q&2))|((y&2)>>1)); }
void main(){ ivec2 h=ivec2(gl_FragCoord.xy),Q=h*2; float z=texelFetch(tD,min(Q,textureSize(tD,0)-1),0).x,D=lz(z); if(z>=.99999||D>240.){ gl_FragColor=vec4(1.,z>=.99999?0.:1./D,0.,1.); return; } vec3 p=vd((vec2(Q)+.5)*px,D),n=nrm(Q,p); float far=1.-smoothstep(150.,240.,D); p+=n*.012*(1.+D*.05);
  float b=(b4(h)+.5)/16.,c=(b4(h.yx+ivec2(1,2))+.5)/16.; vec2 o=vec2(0.),asp=vec2(1.,px.y/px.x); for(int i=0;i<AN;i++){ int k=i&1; float R=(k==0?.55:2.6)*(1.+D*.012),R2=R*R,sr=min(R*ps/D,.2),a=(float(i>>1)+c)/float(AN/2),t=b*6.2832+float(i)*2.399; if(sr<px.x*2.) continue; vec2 u=vUv+vec2(cos(t),sin(t))*asp*sr*a; vec3 v=vq(ivec2(u/px))-p; float vv=dot(v,v),l=sqrt(vv); o[k]+=max(0.,dot(v,n)-.02*l)/(l+.02)*smoothstep(R2*2.2,R2*.2,vv); }
  gl_FragColor=vec4(clamp(1.-(o.x*1.15+o.y*1.25)/float(AN/2)*far,0.,1.),1./D,0.,1.); }`;
const AOB = `varying vec2 vUv; uniform sampler2D tA; ${POS}
void main(){ vec2 c=texture2D(tA,vUv).xy; if(c.y<=0.){ gl_FragColor=vec4(1.,0.,0.,1.); return; } vec2 g=vec2(dFdx(c.y),dFdy(c.y)); g=clamp(g,-c.y*.12,c.y*.12); float s=c.x*.2,w=.2,tol=1./(c.y*.045+length(g)*.8); for(int i=0;i<4;i++){ vec2 o=vec2((i&1)==0?-1.5:.5,i<2?-1.5:.5),q=texture2D(tA,vUv+o*hx).xy; float k=max(0.,1.-abs(q.y-c.y-dot(g,o))*tol); s+=q.x*k; w+=k; } gl_FragColor=vec4(pow(s/w,1.35),c.y,0.,1.); }`;
// what a wet or polished surface mirrors: a ray through the half size copy
const MIRROR = `varying vec2 vUv; uniform sampler2D tC,tH; uniform mat4 P,iV; uniform float time,mir,rip,streak; ${POS} ${NOR}
float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); } float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+1.),f.x),f.y); }
void main(){
  ivec2 Q=min(ivec2(gl_FragCoord.xy)*2,textureSize(tD,0)-1); float z=texelFetch(tD,Q,0).x,m=clamp(1.-texelFetch(tC,Q,0).a,0.,1.); vec4 o=vec4(0.,0.,0.,-1.); if(m>.03&&z<.99999){ o.a=0.; vec3 p=vd((vec2(Q)+.5)*px,lz(z)); float d=length(p); vec3 n=nrm(Q,p);
    #ifdef RIP
    { vec2 q=(iV*vec4(p,1.)).xz; float e=.35+d*.01,a0=vn(q*.6+time*.5)+.5*vn(q*1.7-time*.6),a1=vn((q+vec2(e,0.))*.6+time*.5)+.5*vn((q+vec2(e,0.))*1.7-time*.6),a2=vn((q+vec2(0.,e))*.6+time*.5)+.5*vn((q+vec2(0.,e))*1.7-time*.6); vec3 wn=vec3(a0-a1,0.,a0-a2)/e*rip; n=normalize(n+(vec4(wn,0.)*iV).xyz); }
    #endif
    vec3 v=p/d,R=reflect(v,n); float F=.06+.94*pow(1.-max(dot(-v,n),0.),4.); if(R.z<.2){ float t=.25+d*.02,st=t,hit=0.; vec2 hu=vec2(0.); t*=.6+.8*ign(gl_FragCoord.xy); vec4 A=P*vec4(p,1.),B=P*vec4(R,0.);
      for(int i=0;i<SN;i++){ vec4 cl=A+B*t; if(cl.w<=.05) break; vec2 u=cl.xy/cl.w*.5+.5; if(u.x<0.||u.x>1.||u.y<0.||u.y>1.) break; float df=cl.w-textureLod(tH,u,0.).a; if(df>0.&&df<st*2.2+.6){ float a=t-st,b=t; for(int k=0;k<4;k++){ float mm=(a+b)*.5; vec4 c4=A+B*mm; vec2 u4=c4.xy/c4.w*.5+.5; if(textureLod(tH,u4,0.).a<c4.w) b=mm; else a=mm; hu=u4; } hit=1.; break; } st*=GR; t+=st; }
      if(hit>0.){ vec2 e=smoothstep(vec2(0.),vec2(.08),hu)*smoothstep(vec2(0.),vec2(.08),1.-hu); float w=min(F*1.2*m*mir,.92)*e.x*e.y; vec3 mc=textureLod(tH,hu,0.).rgb; o=vec4(mc*min(1.,mix(3.,30.,streak*smoothstep(.70,.40,m))/max(max(mc.r,mc.g),max(mc.b,.001)))*w,w); } } }
  gl_FragColor=o; }`;
// wet asphalt draws its mirror pictures out in height. On a wet street (streak 1, then 2) damp asphalt pulls lights into long narrow streaks, puddles stay sharp
const SOFT = `varying vec2 vUv; uniform sampler2D tA,tH,tC; uniform float soft,streak; ${POS}
void main(){ vec4 c=texture2D(tA,vUv); if(c.a<-.5){ gl_FragColor=streak>.5?c:vec4(0.); return; } float da=streak>.5?smoothstep(.70,.40,1.-texture2D(tC,vUv).a):0.,L=streak>1.5?1.+4.5*da:1.,d=texture2D(tH,vUv).a,w=1.,j=ign(gl_FragCoord.yx)-.5; if(streak>1.5&&da<.01){ gl_FragColor=c; return; } vec4 s=c;
  for(int i=0;i<8;i++){ float f=(float(i)-3.5+j*.3)*.5; vec2 u=vUv+vec2((i&1)==0?.75:-.75,f*2.8*soft*L)*hx; vec4 q=texture2D(tA,u); float k=exp(-f*f*.35)*step(-.02,q.a)*max(0.,1.-abs(texture2D(tH,u).a-d)/(.5+d*.12*L)); s+=max(q,vec4(0.))*k; w+=k; } s/=w; gl_FragColor=vec4(s.rgb*(streak>1.5?1.+da:1.),s.a); }`;
/* glow: bright parts at a quarter of the size, then smaller and smaller, and back up again */
const PRE = `varying vec2 vUv; uniform sampler2D tH; uniform float thr; uniform vec2 hx; void main(){ vec4 s=vec4(0.); for(int i=0;i<4;i++){ vec3 c=min(texture2D(tH,vUv+vec2((i&1)==0?-1.:1.,i<2?-1.:1.)*hx*.75).rgb,vec3(16.)); float l=dot(c,vec3(.2126,.7152,.0722)); s+=vec4(c*smoothstep(thr*.85,thr*1.25,l),1.)/(1.+l*.5); } gl_FragColor=vec4(s.rgb/s.w,1.); }`;
const DOWN = 'varying vec2 vUv; uniform sampler2D tA; uniform vec2 e; void main(){ gl_FragColor=vec4((texture2D(tA,vUv).rgb*4.+texture2D(tA,vUv+e).rgb+texture2D(tA,vUv-e).rgb+texture2D(tA,vUv+vec2(e.x,-e.y)).rgb+texture2D(tA,vUv-vec2(e.x,-e.y)).rgb)/8.,1.); }';
// light rays: how much bright sky lies between this point and the sun
const UP = `varying vec2 vUv; uniform sampler2D tA,tB; uniform vec2 e;
#ifdef RN
uniform sampler2D tH; uniform vec2 sun; uniform float asp; uniform vec3 ray; float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
#endif
void main(){ vec3 c=texture2D(tB,vUv).rgb+(texture2D(tA,vUv+e*.5).rgb+texture2D(tA,vUv-e*.5).rgb+texture2D(tA,vUv+vec2(e.x,-e.y)*.5).rgb+texture2D(tA,vUv-vec2(e.x,-e.y)*.5).rgb)*.25;
  #ifdef RN
  if(ray.r+ray.g+ray.b>0.){ vec2 d=sun-vUv; float l=length(d*vec2(asp,1.)); d*=min(1.,.75/max(l,1e-3))/float(RN); vec2 u=vUv+d*(.25+.5*ign(gl_FragCoord.xy)); vec3 s=vec3(0.); float w=1.,W=0.; for(int i=0;i<RN;i++){ vec4 q=textureLod(tH,u,0.); if(u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.) s+=min(q.rgb,vec3(6.))*smoothstep(3e4,5.5e4,q.a)*w; W+=w; w*=pow(.27,1./float(RN)); u+=d; } c+=s/W*ray; }
  #endif
  gl_FragColor=vec4(c,1.); }`;
const COC = 'uniform float fo,ap; float coc(float d){ return clamp(clamp(abs(d-fo)-1.9,0.,1e4)/max(d,.1)*ap,0.,1.); }';
const DOF = `varying vec2 vUv; uniform sampler2D tH; ${POS} ${COC}
void main(){ vec4 m=texture2D(tH,vUv); float c0=coc(m.a),no=ign(gl_FragCoord.xy)*6.2832; vec3 s=m.rgb; float W=1.; for(int i=0;i<DN;i++){ float r=sqrt((float(i)+.5)/float(DN)),t=no*.15+float(i)*2.399; vec4 q=texture2D(tH,vUv+vec2(cos(t),sin(t))*r*c0*hx*7.5); float c=coc(q.a),k=(q.a<m.a-1.?c:1.)*smoothstep(0.,.12,c+.02); vec3 g=min(q.rgb,vec3(14.)); k*=1.+dot(g,vec3(.2)); s+=g*k; W+=k; } gl_FragColor=vec4(s/W,m.a); }`;
const FILL = `varying vec2 vUv; uniform sampler2D tA; ${POS} ${COC}
void main(){ vec4 m=texture2D(tA,vUv); float c0=coc(m.a); vec3 s=m.rgb; float W=1.; for(int i=0;i<8;i++){ float r=sqrt((float(i)+.5)/8.),t=float(i)*2.399; vec4 q=texture2D(tA,vUv+vec2(cos(t),sin(t))*r*c0*hx*2.6); float k=smoothstep(0.,.25,coc(q.a)); s+=q.rgb*k; W+=k; } gl_FragColor=vec4(s/W,1.); }`;
const FILM = `vec3 agx(vec3 c){ const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); c=A*c; c=clamp((log2(max(c,vec3(1e-10)))+12.47393)/16.5,0.,1.); vec3 a=c*c,b=a*a; return 15.5*b*a-40.14*b*c+31.96*b-6.868*a*c+.4298*a+.1191*c-.00232; }
vec3 agxI(vec3 c){ const mat3 A=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return A*c; }`;
const MIX = `varying vec2 vUv; uniform sampler2D tC,tH,tA,tG,tM,tB; uniform mat4 iV,pVP,cI[${NCAR}],cP[${NCAR}]; uniform vec4 cC[${NCAR}]; uniform int nc; uniform vec3 cam,sunD,sunC,haze,lift,gain; uniform float den,hf,base,far,sh,glow,ex,sat,con,vig; ${POS} ${COC} ${FILM}
void main(){ vec4 s=texture2D(tC,vUv); vec3 c=s.rgb;
#ifdef REAL
  float z=texture2D(tD,vUv).x,dz=lz(z); vec3 p=vd(vUv,dz),r=mat3(iV)*p; bool sky=z>=.99999; float d=length(p); vec3 dir=r/d,W=cam+r;
  #ifdef MB
  if(sh>0.){ vec4 w=vec4(W,1.),q=w; if(!sky) for(int i=0;i<${NCAR};i++){ if(i>=nc) break; vec3 e=W-cC[i].xyz; if(dot(e,e)>9.) continue; vec4 l=cI[i]*w; if(abs(l.x)<1.25&&l.y>.04&&l.y<1.6&&abs(l.z)<2.6){ q=cP[i]*l; break; } }
    vec4 o=pVP*q; vec2 v=o.w>0.?(vUv-(o.xy/o.w*.5+.5))*sh:vec2(0.); v*=min(1.,.035/max(length(v),1e-6)); float l=length(v/px); if(l>1.2){ float j=ign(gl_FragCoord.xy)-.5,K=0.; vec3 a=vec3(0.); for(int i=0;i<MB;i++){ vec4 h=textureLod(tH,vUv+v*((float(i)+.5+j)/float(MB)-.5),0.); float k=h.a<dz*.72-.4?.03:1.; a+=h.rgb*k; K+=k; } c=mix(c,a/K,smoothstep(1.2,4.,l)); } }
  #endif
  if(fo>0.) c=mix(c,texture2D(tB,vUv).rgb,smoothstep(.02,.2,coc(sky?5e4:dz)));
  #ifdef AON
  if(!sky){ vec2 a=texture2D(tA,vUv).xy; float q=1./dz; if(abs(a.y-q)>q*.05){ ivec2 h=ivec2(vUv/hx-.5); float b=1e9; for(int i=0;i<4;i++){ vec2 t=texelFetch(tA,h+ivec2(i&1,i>>1),0).xy; float e=abs(t.y-q); if(e<b){ b=e; a=t; } } }
    float l=dot(c,vec3(.3,.59,.11)); c*=mix(vec3(1.),mix(vec3(a.x),vec3(sqrt(a.x)),c/(max(c.r,max(c.g,c.b))+.02)*.5),1.-smoothstep(.6,3.,l)); }
  #endif
  #ifdef MIR
  { vec4 m=max(texture2D(tM,vUv),vec4(0.))*smoothstep(0.,.06,1.-s.a); c=c*(1.-m.a)+m.rgb; }
  #endif
  { float D=sky?far:min(d,far),y=dir.y,k=hf*y*D,t0=exp(-hf*max(cam.y-base,0.)),f=1.-exp(-den*t0*D*(abs(k)<1e-3?1.:(1.-exp(-clamp(k,-20.,60.)))/k)); float g=max(dot(dir,sunD),0.),g2=g*g,g5=g2*g2*g,g32=g2*g2; g32*=g32; g32*=g32; g32*=g32; c=mix(c,haze+sunC*(g5*.22+g32*.5),clamp(f,0.,.94)); }
  c=min(c+texture2D(tG,vUv).rgb*glow,vec3(16.)); vec2 q=vUv-.5; c*=ex*(1.-vig*smoothstep(.12,.62,dot(q,q)*1.5)); c=agx(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=max(l+sat*(pow(max(c,vec3(0.)),vec3(con))*gain+lift*(1.-c)-l),vec3(0.)); c=clamp(agxI(c),0.,1.);
#else
  c+=texture2D(tG,vUv).rgb*glow; c*=ex/.6; const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); c=A*c; vec3 a=c*(c+.0245786)-.000090537,b=c*(.983729*c+.4329510)+.238081; c=clamp(B*(a/b),0.,1.); c=mix(pow(c,vec3(.41666))*1.055-.055,c*12.92,vec3(lessThanEqual(c,vec3(.0031308))));
#endif
  gl_FragColor=vec4(c,dot(c,vec3(.299,.587,.114))); }`;
// last pass, at the size of the canvas: smooths stair steps (looks along the edge for its ends and moves the point over by the right share), sharpens, adds grain
const OUT = `varying vec2 vUv; uniform sampler2D tC; uniform vec2 px; uniform float time,sharp,grain,up;
float L(vec2 u){ return textureLod(tC,u,0.).a; }
void main(){ vec4 m=textureLod(tC,vUv,0.),n=textureLod(tC,vUv+vec2(0.,px.y),0.),s=textureLod(tC,vUv-vec2(0.,px.y),0.),e=textureLod(tC,vUv+vec2(px.x,0.),0.),w=textureLod(tC,vUv-vec2(px.x,0.),0.); float hi=max(m.a,max(max(n.a,s.a),max(e.a,w.a))),lo=min(m.a,min(min(n.a,s.a),min(e.a,w.a))),r=hi-lo; vec3 c=m.rgb;
  #ifdef EN
  if(r>max(.045,hi*.11)){
    float ne=L(vUv+px),nw=L(vUv+vec2(-px.x,px.y)),se=L(vUv+vec2(px.x,-px.y)),sw=L(vUv-px),ns=n.a+s.a,ew=e.a+w.a,gh=abs(ne+nw-2.*n.a)+2.*abs(ns-2.*m.a)+abs(se+sw-2.*s.a),gv=abs(ne+se-2.*e.a)+2.*abs(ew-2.*m.a)+abs(nw+sw-2.*w.a); bool H=gh>=gv;
    float a=H?s.a:w.a,b=H?n.a:e.a,ga=abs(a-m.a),gb=abs(b-m.a),st=H?px.y:px.x,mean,g=max(ga,gb)*.25; if(ga>=gb){ st=-st; mean=(a+m.a)*.5; } else mean=(b+m.a)*.5; vec2 o=H?vec2(0.,st*.5):vec2(st*.5,0.),d=H?vec2(px.x,0.):vec2(0.,px.y),u0=vUv+o,A=u0,B=u0; float la=0.,lb=0.; bool da=false,db=false;
    for(int i=0;i<EN;i++){ float k=i<2?1.:i<4?2.:4.; if(!da){ A-=d*k; la=L(A)-mean; da=abs(la)>=g; } if(!db){ B+=d*k; lb=L(B)-mean; db=abs(lb)>=g; } if(da&&db) break; }
    float x=H?vUv.x-A.x:vUv.y-A.y,y=H?B.x-vUv.x:B.y-vUv.y; bool near=x<y; float lm=m.a-mean,f=((near?la:lb)<0.)==(lm<0.)?0.:.5-min(x,y)/(x+y); float avg=(2.*(ns+ew)+ne+nw+se+sw)/12.,q=clamp(abs(avg-m.a)/r,0.,1.); q=smoothstep(0.,1.,q); f=max(f,q*q*.6); c=textureLod(tC,vUv+(H?vec2(0.,st*f):vec2(st*f,0.)),0.).rgb;
  } else
  #endif
  { if(up>0.){ vec2 P=vUv/px,b=floor(P-.5)+.5,f=P-b,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),wm=w1+w2,t0=(b-1.)*px,t3=(b+2.)*px,tm=(b+w2/wm)*px; vec4 q=vec4(textureLod(tC,tm,0.).rgb,1.)*wm.x*wm.y+vec4(textureLod(tC,vec2(tm.x,t0.y),0.).rgb,1.)*wm.x*w0.y+vec4(textureLod(tC,vec2(t0.x,tm.y),0.).rgb,1.)*w0.x*wm.y+vec4(textureLod(tC,vec2(t3.x,tm.y),0.).rgb,1.)*w3.x*wm.y+vec4(textureLod(tC,vec2(tm.x,t3.y),0.).rgb,1.)*wm.x*w3.y; c=clamp(q.rgb/q.a,min(c,min(min(n.rgb,s.rgb),min(e.rgb,w.rgb))),max(c,max(max(n.rgb,s.rgb),max(e.rgb,w.rgb)))); }
    float k=-sharp*sqrt(clamp(min(lo,1.-hi)/max(hi,.02),0.,1.)); c=clamp((c+(n.rgb+s.rgb+e.rgb+w.rgb)*k)/(1.+4.*k),0.,1.); }
  c+=(fract(sin(dot(gl_FragCoord.xy+fract(time)*61.,vec2(12.9898,78.233)))*43758.5453)-.5)*grain; gl_FragColor=vec4(c,1.); }`;
const TRI = () => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)); return g; };
const CAM = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), LG = 5; // number of glow sizes, 1/4 .. 1/64
export class FxHD {
  // o: real 1 = realistic light, 0 = the plain look. mir 1 = something in this world mirrors. rip 1 = open water
  constructor(r, scene, cam, lv = 2, o = {}) {
    const K = this.K = FXL[lv], real = o.real === undefined ? 1 : o.real, u = (v) => ({ value: v }), M4 = () => new T.Matrix4(), V2 = () => new T.Vector2(), V3 = () => new T.Vector3(), H = T.HalfFloatType; this.r = r; this.scene = scene; this.cam = cam; this.lv = lv; this.real = real; this.mir = !!(real && o.mir && K.mir); this.ao = real && K.ao; this.quads = []; this.geo = TRI();
    const rt = (p = {}) => new T.WebGLRenderTarget(4, 4, { type: H, depthBuffer: false, generateMipmaps: false, ...p }), small = r.extensions.has('EXT_color_buffer_float') ? { format: T.RGBFormat, type: T.UnsignedInt101111Type } : {}; this.depth = new T.DepthTexture(4, 4, T.UnsignedIntType);
    const gl = r.getContext(), can = K.ms === 2 ? gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) : null, ms = can && !Array.from(can).includes(2) ? 0 : K.ms; // a card without 2 samples would take 4: too much for this level, the last pass smooths alone
    this.main = rt({ depthBuffer: true, depthTexture: this.depth, samples: ms, ...(this.mir ? {} : small) }); this.half = rt(); this.ldr = rt({ type: T.UnsignedByteType }); this.ld2 = rt({ type: T.UnsignedByteType });
    this.D = []; this.U = []; for (let i = 0; i < LG; i++) { this.D.push(rt(small)); if (i < LG - 1) this.U.push(rt(small)); } if (this.ao) { this.a1 = rt({ format: T.RGFormat }); this.a2 = rt({ format: T.RGFormat }); } if (this.mir) { this.m1 = rt(); this.m2 = rt(); } if (real) { this.f1 = rt(); this.f2 = rt(); }
    const S = this.S = { tD: u(this.depth), uZ: u(V2()), uF: u(new T.Vector4()), px: u(V2()), hx: u(V2()), time: u(0), tH: u(this.half.texture), tC: u(this.main.texture), iV: u(M4()), fo: u(0), ap: u(1) };
    const q = (name, fragmentShader, uniforms = {}, defines = {}) => { const m = new T.ShaderMaterial({ name, defines, vertexShader: VS, fragmentShader, uniforms: { ...S, ...uniforms }, depthTest: false, depthWrite: false, toneMapped: false, blending: T.NoBlending }), e = new T.Mesh(this.geo, m); e.frustumCulled = false; e.matrixAutoUpdate = false; e.u = m.uniforms; this.quads.push(e); return e; };
    this.qH = q('half', HALF); this.qP = q('glowpre', PRE, { thr: u(1.35) }); this.qN = q('down', DOWN, { tA: u(null), e: u(V2()) }); this.qU = q('up', UP, { tA: u(null), tB: u(null), e: u(V2()) });
    if (real) this.qR = q('uprays', UP, { tA: u(null), tB: u(null), e: u(V2()), sun: u(V2()), asp: u(1), ray: u(V3()) }, { RN: K.ray });
    if (this.ao) { this.qA = q('ao', AO, { ps: u(1) }, { AN: K.ao }); this.qB = q('aoblur', AOB, { tA: u(this.a1.texture) }); }
    if (this.mir) { this.qS = q('mirror', MIRROR, { P: u(M4()), mir: u(1), rip: u(0), streak: u(0) }, { SN: K.mir, GR: K.gr.toFixed(3), ...(o.rip ? { RIP: 1 } : {}) }); this.qT = q('mirrorblur', SOFT, { tA: u(this.m1.texture), soft: u(1), streak: u(0) }); }
    if (real) { this.qD = q('dof', DOF, {}, { DN: K.dof }); this.qE = q('dofill', FILL, { tA: u(this.f1.texture) }); }
    this.qM = q('mix', MIX, { tG: u(this.U[0].texture), tA: u(this.ao ? this.a2.texture : null), tM: u(this.mir ? this.m2.texture : null), tB: u(real ? this.f2.texture : null), pVP: u(M4()), cI: u(Array.from({ length: NCAR }, M4)), cP: u(Array.from({ length: NCAR }, M4)), cC: u(Array.from({ length: NCAR }, () => new T.Vector4())), nc: u(0), cam: u(V3()), sunD: u(V3()), sunC: u(new T.Color()), haze: u(new T.Color()), lift: u(V3()), gain: u(new T.Vector3(1, 1, 1)), den: u(0), hf: u(0.02), base: u(0), far: u(3000), sh: u(0), glow: u(0), ex: u(1), sat: u(1.12), con: u(1.12), vig: u(0.34) }, { ...(real ? { REAL: 1 } : {}), ...(real && K.mb ? { MB: K.mb } : {}), ...(this.ao ? { AON: 1 } : {}), ...(this.mir ? { MIR: 1 } : {}) });
    const out = (n, tC, sharp, grain, up, d) => q(n, OUT, { tC: u(tC.texture), sharp: u(sharp), grain: u(grain), up: u(up) }, d), EN = { EN: K.ms ? 6 : 8 }; this.qO = out('out', this.ldr, 0.11, 0.014, 0, EN);
    this.qF = out('edges', this.ldr, 0, 0, 0, EN); this.qX = out('scale', this.ld2, 0.12, 0.014, 1, {}); // a smaller picture: edges first, in its own size, then scaled up
    this.n = 0; this.pVP = M4(); this.vp = M4(); this.pp = V3(); this.ok = 0; this.v = V3(); this.w2 = V3(); this.w = this.h = 0;
  }
  setSize(w, h, cw = w, ch = h) { // size of the 3D picture, size of the canvas, both in device pixels
    w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h)); if (this.w !== w || this.h !== h) { this.w = w; this.h = h; const x = Math.ceil(w / 2), y = Math.ceil(h / 2), sz = (n) => [Math.max(1, Math.ceil(w / n)), Math.max(1, Math.ceil(h / n))]; for (const t of [this.main, this.ldr]) t.setSize(w, h); for (const t of [this.half, this.a1, this.a2, this.m1, this.m2, this.f1, this.f2]) if (t) t.setSize(x, y); this.D.forEach((t, i) => t.setSize(...sz(4 << i))); this.U.forEach((t, i) => t.setSize(...sz(4 << i))); this.S.px.value.set(1 / w, 1 / h); this.S.hx.value.set(1 / x, 1 / y); this.ok = 0; }
    const up = this.up = cw > w * 1.01 || ch > h * 1.01; this.ld2.setSize(up ? w : 8, up ? h : 8);
  }
  go(q, t) { const r = this.r; r.setRenderTarget(t); r.render(q, CAM); }
  // o: { sunD, sunC, haze, den, hf, base, ray, mir, rip, soft, streak (1 = wet street), ex, sat, con, vig, lift, gain, bloom, thr, blur (0..1), cars: [view with .m], focus (distance, 0 = no depth of field) }
  render(dt, o) {
    const { r, cam, S, K } = this, au = r.autoClear, P = cam.projectionMatrix.elements, M = this.qM.u, T0 = this.prof; r.autoClear = true; r.setRenderTarget(this.main); if (T0) T0('scene'); r.render(this.scene, cam); r.autoClear = false;
    S.uZ.value.set(P[14], P[10]); S.uF.value.set(1 / P[0], 1 / P[5], P[8], P[9]); S.time.value = (S.time.value + dt) % 1000; S.iV.value.copy(cam.matrixWorld); if (T0) T0('half'); this.go(this.qH, this.half);
    if (this.ao) { if (T0) T0('ao'); this.qA.u.ps.value = P[0] * 0.5; this.go(this.qA, this.a1); this.go(this.qB, this.a2); }
    if (this.mir) { if (T0) T0('mirror'); const u = this.qS.u; u.P.value.copy(cam.projectionMatrix); u.mir.value = o.mir; u.rip.value = o.rip; u.streak.value = o.streak || 0; this.go(this.qS, this.m1); const v = this.qT.u, st = o.streak || 0; v.soft.value = o.soft || 1; v.streak.value = st; v.tA.value = this.m1.texture; this.go(this.qT, this.m2); if (st) { v.streak.value = 2; v.tA.value = this.m2.texture; this.go(this.qT, this.m1); } this.qM.u.tM.value = (st ? this.m1 : this.m2).texture; }
    if (T0) T0('glow'); this.qP.u.thr.value = o.thr || 1.6; this.go(this.qP, this.D[0]); for (let i = 1; i < LG; i++) { const u = this.qN.u, a = this.D[i - 1]; u.tA.value = a.texture; u.e.value.set(1 / a.width, 1 / a.height); this.go(this.qN, this.D[i]); }
    let ray = this.real ? o.ray || 0 : 0; if (ray > 0) { const s = this.v.copy(o.sunD).multiplyScalar(2000).add(cam.position).project(cam), fw = cam.getWorldDirection(this.w2).dot(o.sunD); ray *= fw > 0 ? Math.max(0, 1 - Math.max(0, Math.max(Math.abs(s.x), Math.abs(s.y)) - 0.9) / 0.7) : 0; }
    for (let i = LG - 2; i >= 0; i--) { const rq = i === 1 && ray > 0.002, q = rq ? this.qR : this.qU, u = q.u, a = i === LG - 2 ? this.D[LG - 1] : this.U[i + 1]; u.tA.value = a.texture; u.tB.value = this.D[i].texture; u.e.value.set(1 / a.width, 1 / a.height); if (rq) { u.sun.value.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5); u.asp.value = this.w / this.h; u.ray.value.setScalar(ray / Math.max(0.6 * o.bloom, 1e-3)); } this.go(q, this.U[i]); }
    M.glow.value = 0.6 * o.bloom; M.ex.value = o.ex; const f = this.real ? o.focus || 0 : 0; S.fo.value = f; S.ap.value = 1.5 * this.h / 720; if (f) { if (T0) T0('dof'); this.go(this.qD, this.f1); this.go(this.qE, this.f2); }
    if (this.real) {
      M.cam.value.copy(cam.position); M.sunD.value.copy(o.sunD); M.sunC.value.copy(o.sunC); M.haze.value.copy(o.haze); M.den.value = o.den || 0; M.hf.value = o.hf || 0; M.base.value = o.base || 0; M.sat.value = o.sat || 1.12; M.con.value = o.con || 1.12; M.vig.value = o.vig === undefined ? 0.34 : o.vig; M.lift.value.fromArray(o.lift || ZERO); M.gain.value.fromArray(o.gain || ONE);
      const vp = this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), L = o.cars || [], nl = Math.min(L.length, NCAR); let sh = 0; this.n++; if (K.mb && this.ok && !f && o.blur > 0 && dt > 0.001 && this.pp.distanceToSquared(cam.position) < 40) { sh = o.blur * Math.min(1.4, 0.0085 / dt); M.pVP.value.copy(this.pVP); let n = 0; for (let i = 0; i < nl; i++) { const v = L[i]; if (v.mp && v.mf === this.n - 1) { const e = v.m.elements; M.cI.value[n].copy(v.m).invert(); M.cP.value[n].copy(v.mp); M.cC.value[n].set(e[12] + e[4] * 0.6, e[13] + e[5] * 0.6, e[14] + e[6] * 0.6, 0); n++; } } M.nc.value = n; }
      M.sh.value = sh; this.pVP.copy(vp); this.pp.copy(cam.position); this.ok = 1; for (let i = 0; i < nl; i++) { const v = L[i]; (v.mp = v.mp || new T.Matrix4()).copy(v.m); v.mf = this.n; }
    }
    if (T0) T0('mix'); this.go(this.qM, this.ldr); if (T0) T0('out'); if (this.up) { this.go(this.qF, this.ld2); this.go(this.qX, null); } else this.go(this.qO, null); r.autoClear = au; if (T0) T0('');
  }
  async compile() { // all passes, also the ones that are not needed yet
    const { r } = this, L = []; for (const q of this.quads) { r.setRenderTarget(q === this.qO || q === this.qX ? null : this.ldr); L.push(r.compileAsync(q, CAM)); } r.setRenderTarget(null); await Promise.all(L);
  }
  dispose() { for (const t of [this.main, this.half, this.ldr, this.ld2, this.a1, this.a2, this.m1, this.m2, this.f1, this.f2, ...this.D, ...this.U]) if (t) t.dispose(); this.depth.dispose(); for (const q of this.quads) q.material.dispose(); this.geo.dispose(); }
}
const ZERO = [0, 0, 0], ONE = [1, 1, 1];
// lets a material mirror its surroundings: k is a number or a GLSL expression (roughnessFactor is known there)
export function mirror(m, k) {
  const old = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.userData.mirror = 1; m.onBeforeCompile = function (s, r) { if (old) old.call(this, s, r); s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\ngl_FragColor.a=1.-clamp(${typeof k === 'number' ? k.toFixed(3) : k},0.,1.);`); }; m.customProgramCacheKey = () => key + 'mir' + k; m.needsUpdate = true; return m;
}
