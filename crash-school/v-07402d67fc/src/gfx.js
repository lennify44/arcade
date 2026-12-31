// The engine around the pictures: levels, the two sun shadows, which level fits this device, and a steady clock.
import * as T from '../lib/three.module.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), nap = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/* px: smallest and largest inner picture in points, dyn: shadow map of the moving things, still: longest side of the shadow map of everything that stands */
export const LEVELS = [
  { name: 'Smooth', about: 'For old phones and computers', px: [0.4e6, 1.0e6], dyn: 1024, still: 2048 },
  { name: 'Balanced', about: 'For most phones and laptops', px: [0.5e6, 1.5e6], dyn: 1024, still: 3072 },
  { name: 'High', about: 'Finer light and mirrors', px: [0.7e6, 2.1e6], dyn: 1536, still: 4096 },
  { name: 'Best', about: 'For strong graphics cards', px: [1.1e6, 3.7e6], dyn: 2048, still: 4096 }];
const CANVAS = 3.7e6; // more points than this nobody sees, but every browser has to move them around

/* ---------- sun shadows ---------- */
// Light 0 is the sun with the shadow map of the moving things (new in every picture, small, around the followed car). Light 1 has no light of its own: it only owns the big map of all
// standing things, drawn once per track. Light 0 is multiplied with both. Done in three's own shader pieces, so every material gets it without knowing.
export const DYN = 6, STILL = 7, ONLY = 5; // layers: moving casters, standing casters, lights (for a picture that draws nothing but shadow maps)
{ const C = T.ShaderChunk;
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(/#endif\s*$/, `
	#if NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF )
	#define TWO_SUNS
	float sunShadow() { // still map, then moving map; both fade out at their border
		float a = interleavedGradientNoise( gl_FragCoord.xy ) * PI2, ca = cos( a ), sa = sin( a ), s = 1.0; mat2 R = mat2( ca, sa, - sa, ca );
		vec3 c = vDirectionalShadowCoord[ 1 ].xyz; vec2 e = abs( c.xy - 0.5 ); float b = max( e.x, e.y );
		if ( b < 0.5 && c.z < 1.0 ) { vec2 t = directionalLightShadows[ 1 ].shadowRadius / directionalLightShadows[ 1 ].shadowMapSize; c.z += directionalLightShadows[ 1 ].shadowBias;
			float k = texture( directionalShadowMap[ 1 ], vec3( c.xy + R * vec2( 0.38, 0.05 ) * t, c.z ) ) + texture( directionalShadowMap[ 1 ], vec3( c.xy + R * vec2( - 0.5, 0.42 ) * t, c.z ) ) + texture( directionalShadowMap[ 1 ], vec3( c.xy + R * vec2( 0.06, - 0.8 ) * t, c.z ) ) + texture( directionalShadowMap[ 1 ], vec3( c.xy + R * vec2( 0.45, 0.85 ) * t, c.z ) );
			s = mix( k * 0.25, 1.0, smoothstep( 0.47, 0.5, b ) ); }
		c = vDirectionalShadowCoord[ 0 ].xyz; e = abs( c.xy - 0.5 ); b = max( e.x, e.y );
		if ( s > 0.0 && b < 0.5 && c.z < 1.0 ) { vec2 t = directionalLightShadows[ 0 ].shadowRadius / directionalLightShadows[ 0 ].shadowMapSize; c.z += directionalLightShadows[ 0 ].shadowBias;
			float k = texture( directionalShadowMap[ 0 ], vec3( c.xy + R * vec2( 0.4, 0.3 ) * t, c.z ) ) + texture( directionalShadowMap[ 0 ], vec3( c.xy + R * vec2( - 0.75, 0.25 ) * t, c.z ) ) + texture( directionalShadowMap[ 0 ], vec3( c.xy + R * vec2( 0.2, - 0.85 ) * t, c.z ) );
			s *= mix( k / 3.0, 1.0, smoothstep( 0.42, 0.5, b ) ); }
		return s;
	}
	#endif
#endif`);
  const D = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', L = C.lights_fragment_begin, i = L.indexOf(D), s = L.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )'); if (i < 0 || s < 0) console.error('shader pieces changed, shadows are off');
  C.lights_fragment_begin = L.slice(0, s) + L.slice(s, i).replace(/RE_Direct\( directLight[^;]*;/, 'if ( directLight.visible ) { vec3 sp = reflectedLight.directSpecular; $& vec3 sd = reflectedLight.directSpecular - sp; reflectedLight.directSpecular = sp + sd / ( 1.0 + 5.0 * max( sd.r, max( sd.g, sd.b ) ) ); }') + `#if defined( TWO_SUNS ) && ( NUM_DIR_LIGHTS == 2 ) && defined( RE_Direct )
	getDirectionalLightInfo( directionalLights[ 0 ], directLight );
	if ( receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) directLight.color *= sunShadow(); // no light from behind, nothing to look up
	RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#elif ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )` + L.slice(i + D.length);
  // (a head light that shines into the camera from a wet road is a sheen, not a white hole: its mirror part is limited)
  // no point brighter than this: a tiny sparkle of 100 would flicker along edges however well they are smoothed
  C.opaque_fragment = C.opaque_fragment.replace('gl_FragColor = vec4( outgoingLight', 'gl_FragColor = vec4( min( outgoingLight, vec3( 9.0 ) )'); }
const mapOf = (w, h) => { const t = new T.WebGLRenderTarget(w, h, { format: T.RedFormat, type: T.UnsignedByteType, generateMipmaps: false }), d = t.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType); d.format = T.DepthFormat; d.compareFunction = T.LessEqualCompare; d.minFilter = d.magFilter = T.LinearFilter; return t; };
const drop = (t) => { t.depthTexture.dispose(); t.dispose(); };
const _x = new T.Vector3(), _y = new T.Vector3(), _v = new T.Vector3(), _s = new T.Sphere();
export class Suns {
  // dir: unit vector towards the sun. add(object) puts it into the world
  constructor(add, colour, intensity, dir) {
    const mk = (i) => { const l = add(new T.DirectionalLight(colour, i)); l.castShadow = true; l.layers.enable(ONLY); add(l.target); l.shadow.camera.up.set(0, 1, 0); return l; }; this.sun = mk(intensity); this.still = mk(0); this.dir = dir; this.sun.shadow.camera.layers.set(DYN); this.still.shadow.camera.layers.set(STILL); this.still.shadow.autoUpdate = false; this.r = 0; this.pool = {};
  }
  // everything below `o` that casts a shadow goes into one of the two maps
  sort(o, dyn = 0) { const d = dyn || (o.userData && o.userData.dyn); if (o.castShadow && !o.isLight) { o.layers.disable(DYN); o.layers.disable(STILL); o.layers.enable(d ? DYN : STILL); } for (const c of o.children) this.sort(c, d); }
  size(l, w, h) { const s = l.shadow; if (s.map && s.map.width === w && s.map.height === h) return 0; s.mapSize.set(w, h); if (l === this.sun) s.map = this.pool[w] || (this.pool[w] = mapOf(w, h)); else { if (s.map) drop(s.map); s.map = mapOf(w, h); } return 1; } // the moving map has one size for driving and one for the whole track, both are kept
  /* the still map: P = [[x, y, z, half width], ...] along the road, max = longest side in points. The map is turned around the sun direction so that it wastes little */
  fit(P, max, root, low) {
    const d = this.dir, up = Math.abs(d.y) > 0.98 ? new T.Vector3(0, 0, 1) : new T.Vector3(0, 1, 0), X0 = new T.Vector3().crossVectors(up, d).normalize(), Y0 = new T.Vector3().crossVectors(d, X0), Q = P.map(([x, y, z, w]) => [x * X0.x + y * X0.y + z * X0.z, x * Y0.x + y * Y0.y + z * Y0.z, w + 2]); let best = null;
    for (let i = 0; i < 24; i++) { const a = i * Math.PI / 48, c = Math.cos(a), s = Math.sin(a); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y, w] of Q) { const u = x * c + y * s, v = y * c - x * s; x0 = Math.min(x0, u - w); x1 = Math.max(x1, u + w); y0 = Math.min(y0, v - w); y1 = Math.max(y1, v + w); } const A = Math.max(x1 - x0, y1 - y0) + 0.25 * Math.min(x1 - x0, y1 - y0); if (!best || A < best.A) best = { A, c, s, x0, x1, y0, y1 }; }
    const { c, s, x0, x1, y0, y1 } = best, X = _x.copy(X0).multiplyScalar(c).addScaledVector(Y0, s), Y = _y.copy(Y0).multiplyScalar(c).addScaledVector(X0, -s), long = Math.max(x1 - x0, y1 - y0), pad = clamp((max * 0.1 - long) / 2, 16, 70), W = x1 - x0 + 2 * pad, H = y1 - y0 + 2 * pad, t = Math.max(0.05, Math.max(W, H) / max), mw = Math.min(max, Math.ceil(W / t / 32) * 32), mh = Math.min(max, Math.ceil(H / t / 32) * 32);
    let zc = 0, top = -1e9; for (const [x, y, z] of P) zc += (x * d.x + y * d.y + z * d.z) / P.length; const mid = new T.Vector3().addScaledVector(X, (x0 + x1) / 2).addScaledVector(Y, (y0 + y1) / 2).addScaledVector(d, zc), look = (o) => { if (o.castShadow && !o.isLight && o.geometry) { if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); _s.copy(o.boundingSphere); } else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); _s.copy(o.geometry.boundingSphere); } if (_s.radius > 0) top = Math.max(top, _v.copy(_s.center).applyMatrix4(o.matrixWorld).sub(mid).dot(d) + _s.radius); } for (const q of o.children) look(q); }; look(root); top = clamp(top, 60, 600);
    let bot = 0; for (const [x, y, z, w] of P) bot = Math.max(bot, -(_v.set(x, y, z).sub(mid).dot(d)) + w); bot += 30 + (low || 0); const l = this.still, C = l.shadow.camera; C.up.copy(Y); l.target.position.copy(mid); l.position.copy(mid).addScaledVector(d, top + 2); C.left = -W / 2; C.right = W / 2; C.bottom = -H / 2; C.top = H / 2; C.near = 1; C.far = top + 2 + bot; C.updateProjectionMatrix(); this.size(l, mw, mh); this.texel = Math.max(W / mw, H / mh); l.shadow.radius = clamp(0.16 / this.texel, 1.1, 2.6); l.shadow.normalBias = this.texel * 0.9; l.shadow.bias = -(0.02 + this.texel * 0.35) / (C.far - C.near); l.shadow.needsUpdate = true; l.updateMatrixWorld(); l.target.updateMatrixWorld(); this.info = [Math.round(W), Math.round(H), mw, mh, +this.texel.toFixed(3)];
  }
  /* the moving map: r metres around p, moved in whole points so that nothing swims */
  at(p, r, size) {
    const l = this.sun, C = l.shadow.camera, d = this.dir; if (this.size(l, size, size) || this.r !== r) { this.r = r; C.left = C.bottom = -r; C.right = C.top = r; C.near = 1; C.far = 160 + 2 * r; C.updateProjectionMatrix(); const t = 2 * r / size; l.shadow.radius = clamp(0.09 / t, 1.2, 2.4); l.shadow.normalBias = t * 0.8; l.shadow.bias = -(0.03 + t * 0.5) / (C.far - C.near); }
    const t = 2 * r / size, X = _x.crossVectors(Math.abs(d.y) > 0.98 ? _v.set(0, 0, 1) : _v.set(0, 1, 0), d).normalize(), Y = _y.crossVectors(d, X), u = p.dot(X), v = p.dot(Y); C.up.copy(Y); l.target.position.copy(p).addScaledVector(X, Math.round(u / t) * t - u).addScaledVector(Y, Math.round(v / t) * t - v); l.position.copy(l.target.position).addScaledVector(d, 80 + r);
  }
  dispose() { for (const k in this.pool) drop(this.pool[k]); if (this.still.shadow.map) drop(this.still.shadow.map); for (const l of [this.sun, this.still]) { l.shadow.map = null; l.dispose(); } }
}

/* ---------- which level fits ---------- */
export function gpuName(r) { const g = r.getContext(); let n = ''; try { const e = g.getExtension('WEBGL_debug_renderer_info'); n = (e && g.getParameter(e.UNMASKED_RENDERER_WEBGL)) || g.getParameter(g.RENDERER) || ''; } catch (e) { /* hidden */ } return String(n); }
export const nice = (n) => { let m = n.replace(/^ANGLE \(|\)$/g, '').replace(/\(R\)|\(TM\)|Direct3D.*|OpenGL.*|Mesa |vs_\d.*|, *$/g, ''); const p = m.split(',').map((s) => s.trim()).filter(Boolean); m = p.length > 1 ? p[1] : p[0] || ''; return m.replace(/ANGLE Metal Renderer: /, '').replace(/\s*\(0x[0-9a-f]+\)/i, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'unknown'; };
export const isSoft = (n) => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(n);
const SOFT = [0.13e6, 0.3e6], KEY = 'crash-school-v1-gfx', VER = 4, B60 = 14.2, B30 = 25; // milliseconds one picture may cost for 60 / 30 pictures per second, with room for the lesson itself
export class Tuner {
  constructor(r) { this.r = r; this.gpu = gpuName(r); this.soft = isSoft(this.gpu); this.touch = typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches; let m = null; try { m = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* no storage */ } this.m = m && m.v === VER ? m : { v: VER, cap: 3, w: {} }; this.cost = 0; this.reset(); }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.m)); } catch (e) { /* no storage */ } }
  // screens are put into classes, a slightly smaller window does not start everything again
  static cls(w, h) { return Math.round(Math.log2(Math.max(1, w * h)) * 1.5) + (w > h ? 'w' : 't'); }
  bounds(lv, w, h) { const full = w * h, [a, b] = this.soft ? SOFT : LEVELS[lv].px; return [Math.min(full, Math.max(a, this.soft ? 0 : Math.min(full * 0.45, b * 0.5))), Math.min(full, b)]; } // fewest and most points for this level on a canvas of w x h
  start() { const n = this.gpu; if (this.soft) return 0; if (this.touch) return 2; return /nvidia|geforce|radeon (rx|pro)|arc|apple m\d/i.test(n) ? 3 : /intel.*\bhd graphics/i.test(n) ? 1 : /intel.*(uhd|graphics [0-9]{3}\b)/i.test(n) ? 2 : 3; }
  weak(w) { return w && (w.l < Math.min(this.start(), this.m.cap) || w.b > B60) && (w.n || 1) < 4 && Date.now() - (w.t || 0) > 60e3; } // a modest result can come from one busy moment: it is measured again up to three times, at least a minute later, and the better one stays
  kind(S) { return [this.gpu, Tuner.cls(S.w, S.h), S.pick, S.look].join('|'); }
  first(S) { const k = this.m.kind === this.kind(S) && this.m.w[S.key]; return S.pick >= 0 ? S.pick : Math.min(k ? k.l : Math.min(this.start(), this.m.lv === undefined ? 3 : this.m.lv + 1), this.m.cap); } // the level to build a world with
  // S = { w, h (canvas), key (world and look), pick (-1 or a level), set(level, points) -> Promise when shaders have to be made, draw() draws one picture and waits for it, returns which of the three views it was, screen() = milliseconds of one pass at the size of the canvas }
  async run(S) {
    const kind = this.kind(S); if (this.m.kind !== kind) { this.m.kind = kind; this.m.w = {}; this.m.lv = undefined; } this.reset(); const known = this.m.w[S.key]; if (known && known.l <= this.m.cap && !(S.pick < 0 && this.weak(known))) { this.cost = known.c; await S.set(known.l, clamp(known.p, ...this.bounds(known.l, S.w, S.h))); this.log = ['known', known]; return; }
    const L = this.log = [], all = []; let pick = null; const time = async (px, lv) => { await S.set(lv, px); const a = []; let t0 = performance.now(), n = 0, e = 0; S.draw(); while (performance.now() - t0 < (all.length ? 40 : 130)) S.draw(); /* a sleeping card needs a moment to speed up */ t0 = performance.now(); while (n < 3 || (n < 6 && e < 300) || (n < 9 && e < 140)) { const t = performance.now(), k = S.draw(); a[k] = Math.min(a[k] || 1e9, performance.now() - t); n++; e = performance.now() - t0; } const scr = Math.min(S.screen(), S.screen()); await nap(); return Math.max(...a) * 0.6 + (a[0] + a[1] + a[2]) / 3 * 0.4 + scr; }; // the browser has to bring the canvas to the screen too: about one more pass of that size
    // first the full size: when that is fast enough there is nothing more to find out. Otherwise a small size too, for the fixed part (f) and the part per point (k)
    const fit = async (lv) => { const [lo, hi] = this.bounds(lv, S.w, S.h), a = Math.max(lo, hi * 0.45), t2 = await time(hi, lv); let t1 = 0; if (t2 > B60 && hi > a * 1.2) t1 = await time(a, lv); const k = t1 && t2 > t1 ? (t2 - t1) / (hi - a) : t2 * 0.5 / hi, f = Math.max(0, t2 - k * hi), o = { lv, lo, hi, f, k, at: (ms) => (ms - f) / k, ms: (px) => f + k * px }; L.push([lv, Math.round(a / 1e3), +t1.toFixed(1), Math.round(hi / 1e3), +t2.toFixed(1)]); return o; };
    const sharp = [0.45, 0.5, 0.6, 0.75], least = this.touch ? 0 : S.w * S.h * 0.3, from = S.pick >= 0 ? S.pick : Math.min(this.start(), this.m.lv === undefined ? 3 : this.m.lv + 1, this.m.cap), to = S.pick >= 0 ? S.pick : 0, fits = (o, ms) => { const need = Math.max(o.lo, o.hi * sharp[o.lv], ms > B60 ? 0 : Math.min(o.hi, least)); let p = o.at(ms); if (p < need && ms === B60 && !o.lv && o.ms(need) <= B60 * 1.1) p = need; /* the last chance for 60 may be a little tight */ return p >= need && (pick = [o.lv, Math.min(o.hi, p), ms]); };
    // 60 first, on the highest level that can do it with a sharp picture: side by side the levels look nearly alike, 60 and 30 do not. Far away from it, lower levels will not get there either: then a steady 30 with the highest level that fits
    for (let lv = from; lv >= to; lv--) { const o = await fit(lv); all.push(o); if (fits(o, B60) || (o.ms(o.lo) > B60 * [1.1, 1.9, 2.8, 3.6][lv] && all.some((q) => fits(q, B30)))) break; }
    if (!pick) all.some((o) => fits(o, B30));
    if (!pick) { const o = all[all.length - 1]; pick = [o.lv, clamp(o.at(B30 * 1.12), o.lo, o.hi), B30]; } const o = all.find((q) => q.lv === pick[0]), px = Math.round(pick[1] > o.hi * 0.94 ? o.hi : pick[1]), old = known && known.l <= this.m.cap && S.pick < 0 ? known : null, n = old ? (old.n || 1) + 1 : 1; this.seen = L; if (old && ((old.b <= B60 ? 1 : 0) - (pick[2] <= B60 ? 1 : 0) || old.l - pick[0] || old.p - px) > 0) { old.n = n; old.t = Date.now(); this.cost = old.c; await S.set(old.l, clamp(old.p, ...this.bounds(old.l, S.w, S.h))); this.m.lv = Math.max(this.m.lv || 0, old.l); this.save(); return; } this.cost = o.ms(px); await S.set(pick[0], px); if (S.pick < 0) this.m.lv = pick[0]; this.m.w[S.key] = { l: pick[0], p: px, c: +this.cost.toFixed(1), f: +o.f.toFixed(2), k: o.k, b: pick[2], n, t: Date.now() }; this.save();
  }
  /* while playing. Nothing happens unless the game is late for a long time; then one step down in points, and minutes later at most one more (phones get hot) */
  reset() { this.n = this.late = this.bad = this.sum = this.work = 0; this.mild = 0; this.wish = 0; this.t = 0; this.steps = 0; this.lastStep = -1e9; }
  // ms: time since the last picture, want: time it should have been, busy: time the lesson itself needed. Returns 1 when a step down is due
  watch(ms, want, busy, cut) {
    this.t += ms; if (ms > 250) return 0; this.n++; this.sum += ms; this.work += busy; if (ms > want * 1.45 && busy < want * 0.5) this.late++; if (this.n >= 180) { const big = this.late > this.n * 0.3, few = this.sum > this.n * want * 1.04 && this.work < this.n * want * 0.45; /* many small delays are a judder too */ this.bad = big || few ? this.bad + 1 : 0; if (this.bad) this.mild = !big; if (!this.bad && this.late < this.n * 0.1) this.wish = 0; this.n = this.late = this.sum = this.work = 0; if (this.bad >= 5 && !this.wish && this.steps < 3 && this.t - this.lastStep > (this.steps ? 150e3 : 0)) this.wish = this.t; }
    if (this.wish && (cut || this.t - this.wish > 12e3)) { this.wish = 0; this.bad = 0; this.steps++; this.lastStep = this.t; return 1; } return 0;
  }
  lower(key, l, px) { const w = this.m.w[key] || (this.m.w[key] = { l, p: px, c: this.cost }); w.l = l; w.c = this.cost; if (w.k && px < w.p * 0.9) { w.k /= 0.7; w.f /= 0.7; } w.p = px; w.n = 2; w.t = Date.now(); this.save(); }
  points(key, lv, w, h) { const e = this.m.w[key], [lo, hi] = this.bounds(lv, w, h); return e && e.k && e.l === lv ? clamp((e.b - e.f) / e.k, lo, hi) : 0; } // for a window that changed its size while playing
  // the graphics card gave up: next time one level lower. Returns false when there is nothing lower
  crash(l) { if (l <= 0 && this.m.cap <= 0) return false; this.m.cap = Math.max(0, Math.min(this.m.cap, l) - 1); this.m.w = {}; this.m.lv = undefined; this.save(); return true; }
}

/* ---------- a steady clock ---------- */
// The time stamps of the browser jitter a little and come once per refresh of the screen. tick(now) returns the seconds to draw next, in whole refreshes, or 0 when this one is left out.
export class Clock {
  constructor() { this.R = 1000 / 60; this.h = []; this.prev = 0; this.n = 1; this.gone = 0; this.c = 0; this.e = 0; this.raw = 0; this.fps = 0; this.ff = 0; this.ft = 0; }
  pace(cost, touch) { const R = this.R; this.cost = cost; this.touch = touch; this.pR = R; let n = 1; while (n * R < Math.max(cost / (n < 2 ? 0.94 : 1.1), touch ? 15.5 : 6.5) && n < 5 && n * R < 48) n++; this.n = n; }
  stop() { this.prev = 0; this.gone = this.c = 0; this.e = 0; }
  tick(now) {
    const d = now - this.prev, first = !this.prev; this.prev = now; if (first || !(d > 0.5)) return 0; if (d > 250) { this.gone = this.c = this.e = 0; this.raw = 0; return this.n * this.R / 1000; }
    if (d < 45) { this.h.push(d); if (this.h.length >= 50) { const s = this.h.sort((a, b) => a - b), q = s[5]; let m = 0, k = 0; for (const x of s) if (x < q * 1.25) { m += x; k++; } m /= k; this.R = Math.abs(m - this.R) < 1 ? this.R + (m - this.R) * 0.3 : m; this.h.length = 0; if (this.cost && Math.abs(this.R - this.pR) > 0.08 * this.pR) this.pace(this.cost, this.touch); } }
    this.gone += d; this.c++; if (this.c < this.n && this.gone < (this.n - 0.5) * this.R) return 0; const g = this.raw = this.gone; this.gone = this.c = 0; this.ft += g; if (++this.ff >= 30) { this.fps = 1000 * this.ff / this.ft; this.ff = this.ft = 0; }
    const k = Math.max(1, Math.round(g / this.R)), t = k * this.R; if (Math.abs(g - t) > 0.4 * this.R) return Math.min(0.05, g / 1000); this.e = clamp(this.e + g - t, -20, 20); const q = clamp(this.e * 0.08, -0.06 * this.R, 0.06 * this.R); this.e -= q; return Math.min(0.05, (t + q) / 1000);
  }
}
export const canvasSize = (w, h, dpr) => { const k = Math.min(dpr, Math.sqrt(CANVAS / Math.max(1, w * h))); return k; }; // device points per css point of the canvas
