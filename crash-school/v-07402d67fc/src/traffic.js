// Crash School traffic: what you see of a class. The simulation lets every car drive alone, all from the same place and straight through each other.
// This layer stands between simulation and picture. It writes down what each car really did (tick by tick) and shows it a little later, so that a
// car can stand in a grid, keep its distance, steer around another one and crash where it crashed. It never changes the simulation, needs no
// graphics (runs in node for tests) and makes no garbage per picture.
//
//   tick(cars)          after every tick of the simulation
//   show(cars, focus)   once per picture: returns the shown cars. Same field names as a simulation car (s, d, psi, vx, air, dead ...), plus
//                       ghost 0..1 (dissolved share), off (sideways distance to the car's own line), car (the simulation car)
//
// Words: "way" = metres a car has driven since its first tick (what the odometer says). live = way of the simulation right now, x = way shown,
// lag = live - x. A negative way is the grid behind the start line.
// The picture runs LOOK seconds behind the simulation (you do not notice, blocks and clocks run late too), so every car knows where the others will
// be in a moment and can make room in time. Only the car you steer yourself is shown at once.
import { at, blockAt, clamp, DT } from './sim.js';

export const CAR = 4.5, WIDE = 1.95; // body of a car
const GAP = 5.25, LANE = 2.2, EDGE = 1.08; // centre to centre behind each other, side by side, centre to road edge
const ROW = 6, FAR = 34, MAXLAG = 55, UP = 1.35; // grid rows, how far a car looks ahead, dissolve above this lag, fastest catching up
export const LOOK = 0.5; const NEAR = 0.25; // seconds
const SIDE = (u) => Math.min(3.4, 0.13 * u + 0.05); // how fast a car can change its lane
const TICKS = 1024, MASK = TICKS - 1; // memory per car: 17 s
// one line of the logbook
const S = 0, D = 1, PSI = 2, VX = 3, VY = 4, R = 5, STEER = 6, GAS = 7, H = 8, PX = 9, PY = 10, PZ = 11, WX = 12, WY = 13, WZ = 14, T = 15, V = 16, AIR = 17, SCR = 18, EV = 19, HIT = 20, NF = 21;
const RUN = 0, WRECK = 1, COAST = 2, GONE = 3;

/* the frame of the road at s; behind s = 0 the road goes on straight back (the grid) */
export function frameAt(tr, s, out) { at(tr, s, out); if (s < 0) { out.px += out.tx * s; out.py += out.ty * s; out.pz += out.tz * s; } return out; }
/* how many metres of road can be added behind the start without touching another part of the track */
export function apronOf(tr, max = 30) {
  for (let b = 1; b <= max; b++) { const x = tr.x[0] - tr.T[0][0] * b, z = tr.z[0] - tr.T[2][0] * b; for (let i = 26; i < tr.n; i++) if (Math.abs(tr.y[i] - tr.y[0]) < 6 && Math.hypot(tr.x[i] - x, tr.z[i] - z) < (tr.w[i] + tr.w[0]) / 2 + 2.5) return Math.max(0, b - 3); } return max;
}

/* the painted places of the grid: [s, d, row], the middle of the first row first */
export function gridSlots(tr) {
  const lim = tr.w[8] / 2 - EDGE, cols = Math.min(3, 1 + 2 * Math.floor(lim / 2.4)), wide = Math.min(3.1, lim), out = []; for (let r = 0; ; r++) { const s = tr.start - r * ROW; if (s < 3 - (tr.apron || 0)) return out; out.push([s, 0, r]); if (cols > 1 && s - 1.2 > 2.6 - (tr.apron || 0)) out.push([s - 1.2, -wide, r], [s - 1.2, wide, r]); }
}

class Shown { // one car on the screen
  constructor() { this.f = new Float32Array(TICKS * NF); this.way = new Float64Array(TICKS); }
  begin(c, era) {
    Object.assign(this, { car: c, era, n: 0, k: 0, k0: 0, e: 0, ended: 0, phase: RUN, x: 0, u: 0, live: 0, live0: 0, live1: 0, liveV: 0, home: 0, oldV: 0, lag: 0, off: 0, ov: 0, ot: 0, own: 0, own1: 0, own2: 0, y1: 0, y2: 0, ps1: 0, u2: 0, dy: 0, mv: 0, fly: 0, exit: 0, g: 0, y: 0, sr: c.s, vr: 0, ps: 0, turn: 0, fade: 0, want: 0, held: 0, seen: 0, lost: 0, on: 0, pass: null, side: 0, think: 0, idle: 0, wt: 0, wait: 0, hurry: 0, fast: 0, t1: c.t, hr: 0, pr: 0, dr: 0, back: 0, doom: 0, tl: 0, bs: 0, by: 0, bt: 0, soft: 0, told: 0, past: null, pt: 0, hurry: 0,
      s: c.s, d: c.d, psi: c.psi, vx: c.vx, vy: c.vy, r: 0, steer: 0, gas: 0, air: 0, h: 0, px: 0, py: 0, pz: 0, wx: 0, wy: 0, wz: 0, t: 0, scr: 0, ev: 0, hitV: 0, ghost: 0, dead: 0, why: '', done: 0, out: 0, id: c.id, no: c.no, tint: null, trim: null, css: '', me: 0, vw: null }); return this;
  }
}

export class Traffic {
  constructor() { this.tr = null; this.era = 0; this.pool = []; this.all = []; this.list = []; this.ord = []; this.fresh = []; this.focus = null; this.now = 0; this.beat = 0; this.spot = { y: 0, u: 0 }; this.pic = 0; this.pace = 1; this.soon = 0.1; this.onFinish = null; }
  setTrack(tr) { this.tr = tr; this.reset(); }
  reset() { this.era++; for (const q of this.all) this.release(q); this.all.length = this.list.length = this.ord.length = 0; this.focus = null; }
  release(q) { if (q.car && q.car.sh === q) q.car.sh = q.car.vw = null; q.car = null; q.phase = GONE; q.pass = q.past = null; q.vw = null; if (this.pool.length < 40) this.pool.push(q); }
  open(c) { const q = (this.pool.pop() || new Shown()).begin(c, this.era); c.sh = q; this.write(q, c, 0); this.all.push(q); q.y = q.own = c.d; return q; }

  /* ---------- the logbook ---------- */
  tick(cars) { this.beat++; for (const c of cars) this.rec(c); }
  rec(c) {
    let q = c.sh; if (!q || q.era !== this.era) { if (!c.dead && !c.out) this.open(c); return; } if (q.ended) return;
    if (c.t - q.t1 > DT * 1.6) { q.ended = 1; q.car = null; this.open(c); return; } // somebody drove without us watching (night school): start a new book
    if (c.t > q.t1) { const e = c.ev === 1 ? 0 : (c.air ? Math.hypot(c.wx, c.wy, c.wz) : Math.hypot(c.vx, c.vy)) * DT; this.write(q, c, e + 1e-5); q.t1 = c.t; } if (c.ev === 1) q.fly = q.way[(q.n - 1) & MASK]; if (c.dead || c.out) { q.ended = 1; if (c.dead && c.why === 'fell') q.exit = q.fly; else if (c.why === 'rail' || c.why === 'edge') q.exit = q.way[(q.n - 1) & MASK]; } // exit: from here on the car has to be on its own line, it hits the wall or goes over the edge
  }
  write(q, c, step) {
    const i = (q.n & MASK) * NF, F = q.f, p = ((q.n - 1) & MASK) * NF, had = q.n > 0; let h = c.h;
    if (!c.air) { if (had && F[p + AIR] && F[p + H] < 0) q.hr = F[p + H]; h = q.hr; q.hr *= 0.8; if (q.hr > -0.004) q.hr = 0; } // came up from below the edge: a short lift instead of a jump
    // beginners like to roll backwards, right through the grid. The picture lets them stand until they are back where they were
    let cs = c.s, cd = c.d; if (!q.back && had && c.vx < 0 && !c.air && F[p + VX] < 1.5) q.back = 1; if (q.back && (c.air || c.s >= F[p + S])) { q.back = 0; q.dr = F[p + D] - c.d; } if (q.back) { cs = F[p + S]; cd = F[p + D]; step = 1e-5; } else if (q.dr) { cd += q.dr; q.dr *= 0.96; if (Math.abs(q.dr) < 0.003) q.dr = 0; }
    if (had && c.scr !== F[p + SCR]) q.pr += F[p + PSI] - q.pr - c.psi; q.pr *= 0.8; // the wall turns a car in one tick, the picture gives it five
    F[i + S] = cs; F[i + D] = cd; F[i + PSI] = q.back ? F[p + PSI] : c.psi + q.pr; F[i + VX] = c.vx; F[i + VY] = c.vy; F[i + R] = c.r; F[i + STEER] = c.steer; F[i + GAS] = c.gas; F[i + H] = h; F[i + PX] = c.px; F[i + PY] = c.py; F[i + PZ] = c.pz; F[i + WX] = c.wx; F[i + WY] = c.wy; F[i + WZ] = c.wz; F[i + T] = c.t; F[i + V] = step / DT; F[i + AIR] = c.air; F[i + SCR] = c.scr; F[i + EV] = c.ev; F[i + HIT] = c.hitV;
    q.way[q.n & MASK] = had ? q.way[(q.n - 1) & MASK] + step : 0; q.n++; q.g = this.beat;
  }
  /* where the logbook puts the car at way x: place on the road, own line, heading, speed */
  peek(q) {
    const w = q.way, F = q.f, n = q.n; let k = q.k; if (k < n - TICKS) { k = n - TICKS + 1; q.x = Math.max(q.x, w[k & MASK]); } while (k + 1 < n && w[(k + 1) & MASK] <= q.x) k++; q.k = k;
    const i = (k & MASK) * NF, a = w[k & MASK]; if (k + 1 >= n) { q.e = 0; q.sr = F[i + S] + (q.x - a) * (k ? Math.cos(F[i + PSI]) : 1); q.own = F[i + D]; q.vr = F[i + V]; q.ps = F[i + PSI]; return; }
    const j = ((k + 1) & MASK) * NF, e = q.x < 0 ? 0 : (q.x - a) / (w[(k + 1) & MASK] - a); q.e = e; q.sr = F[i + S] + (F[j + S] - F[i + S]) * e + Math.min(0, q.x); q.own = F[i + D] + (F[j + D] - F[i + D]) * e; q.vr = F[i + V] + (F[j + V] - F[i + V]) * e; q.ps = F[i + PSI] + (F[j + PSI] - F[i + PSI]) * e;
  }
  /* the car's own line ds metres further on, as far as it has already driven */
  ahead(q, ds) { const w = q.way, x = Math.min(q.x + ds, w[(q.n - 1) & MASK]); let lo = q.k, hi = q.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (w[m & MASK] <= x) lo = m; else hi = m; } return (this.ai = (hi & MASK) * NF, q.f[this.ai + D]); }
  livePlace(q, beat) { // way of the car at a moment of the simulation
    const i = q.n - 1 - (q.g - beat); if (i <= 0) return 0; if (i >= q.n - 1) return q.way[(q.n - 1) & MASK]; const k = i | 0, a = q.way[k & MASK]; return a + (q.way[(k + 1) & MASK] - a) * (i - k);
  }
  when(q) { return q.f[(q.k & MASK) * NF + T] + DT * q.e; } // class time at which the car really was where it is shown

  /* ---------- one picture ----------
     dt real seconds, sdt simulated seconds since the last picture, rest = simulated seconds between the picture and the last tick (the picture is
     that much older), clear = the next class comes in a moment: everybody dissolves, now = class time of the picture, kind: class | race | duel (you against a ghost) | still (parked), roll = rolling lesson */
  show(cars, focus, { dt = 0, sdt = 0, rest = 0, now = 0, kind = 'class', roll = 0, clear = 0, view = '' } = {}) {
    const A = this.all, fresh = this.fresh, beat = this.beat - rest / DT; let old = 0; this.pic++; this.kind = kind; this.room = view === 'chase' && kind !== 'duel' ? 12.5 : 0; /* the camera hangs 7 m behind the followed car: nobody drives there */ const v = dt > 0 ? sdt / dt : 1; this.pace = clamp(0.8 + 0.2 * v, 1, 2.4); this.soon = clamp(0.1 * v, 0.1, 0.15); /* fast forward: dissolve faster, look further ahead */ fresh.length = 0;
    for (const c of cars) { const q = c.sh && c.sh.era === this.era ? c.sh : c.dead || c.out ? null : this.open(c); if (!q) continue; if (q.seen) old++; else fresh.push(q); q.seen = this.pic; q.id = c.id; q.no = c.no; q.tint = c.tint; q.trim = c.trim; q.css = c.css; q.me = c.me; }
    const F = this.focus = focus && focus.sh && focus.sh.era === this.era ? focus.sh : null;
    if (kind === 'still') { for (const c of cars) if (c.sh) this.park(c.sh, c); } else {
      for (const q of A) { q.live0 = q.live1; q.live1 = Math.max(q.live0, this.livePlace(q, beat)); const i = q.n - 1 - (q.g - beat); q.liveV = i <= 0 || i >= q.n - 1 && (q.ended || beat > q.g) ? 0 : q.f[(Math.min(q.n - 1, Math.ceil(i)) & MASK) * NF + V]; q.lost = q.seen !== this.pic; q.home = i >= q.n - 1 && (q.ended || beat > q.g + 0.5); }
      if (fresh.length) { if (old || (roll && fresh.some((q) => q.s > this.tr.start + 6))) this.enter(fresh); else { this.grid(fresh, F); clear = 1; } }
      if (clear) for (const q of A) if (q.seen !== this.pic || !fresh.length) q.want = q.doom = 1;
      if (sdt > 0) { const m = clamp(Math.ceil(sdt / 0.034), 1, 12), h = sdt / m; this.h = sdt; for (let i = 1; i <= m; i++) { this.now = now - sdt + h * i; for (const q of A) q.live = q.live0 + (q.live1 - q.live0) * i / m; this.step(h, dt / m); } } else for (const q of A) this.peek(q);
    }
    const L = this.list; let j = 0; L.length = 0; for (const q of A) { if (q.phase === GONE) { if (q === this.focus) this.focus = null; this.release(q); continue; } A[j++] = q; if (kind !== 'still') this.fill(q); L.push(q); } A.length = j; return L; // whoever is through goes back to the pool
  }
  park(q, c) { q.s = c.s; q.d = q.y = q.own = c.d; q.psi = c.psi; q.steer = c.steer; q.vx = c.vx; q.vy = q.r = q.ghost = q.fade = 0; }

  /* ---------- coming onto the road ---------- */
  get back() { return this.tr.start + (this.tr.apron || 0) - 3; } // room behind the start
  grid(list, F) { // the followed car stands in front on its own line; in each row everybody takes the place nearest to its own line
    if (this.kind === 'duel') { for (const q of list) this.place(q, 0, q.own); return; }
    const G = this.tr.grid || (this.tr.grid = gridSlots(this.tr)), L = list.slice(), row = [], race = this.kind === 'race'; let fs = 1e9, fy = 0; if (race) L.sort((a, b) => (a.car.qual || 999) - (b.car.qual || 999)); /* race day: by lap time, everybody where they belong, the own car too. So the picture needs few overtakings and ends as judged */ else if (F && L.includes(F)) { L.splice(L.indexOf(F), 1); L.unshift(F); }
    for (let i = 0, k = 0; i < L.length;) {
      if (k >= G.length) { const q = L[i++]; this.place(q, this.back, q.own); q.wait = q.want = q.fade = 1; continue; } // no room left: comes in later
      let m = k; while (m < G.length && G[m][2] === G[k][2]) m++; row.length = 0; for (let a = k; a < m && i < L.length; a++) row.push(L[i++]);
      if (!race && row[0] === F) { this.place(F, 0, F.own); fs = this.tr.start; fy = F.own; row.shift(); k++; } const free = (G.slice(k, m)).filter((g) => !(this.room && g[0] < fs - 2 && fs - g[0] < this.room - 1 && Math.abs(g[1] - fy) < 2.45)); if (!free.length) { i -= row.length; k = m; continue; } if (row.length > free.length) { i -= row.length - free.length; row.length = free.length; } free.length = row.length; if (race && free[0][1] === 0) { const q = row.shift(), g = free.shift(); this.place(q, this.tr.start - g[0], 0); if (q === F) { fs = g[0]; fy = 0; } } /* the fastest of the row in the middle, a nose in front */ free.sort((a, b) => a[1] - b[1]); row.sort((a, b) => a.own - b.own).forEach((q, a) => { this.place(q, this.tr.start - free[a][0], free[a][1]); if (q === F) { fs = free[a][0]; fy = free[a][1]; } }); k = m;
    }
  }
  place(q, back, y) { q.x = -back; q.off = y - q.own; q.want = q.fade = q.wait = 0; this.peek(q); q.s = q.sr; q.y = y; }
  enter(list) { // rolling lessons: new cars come one after the other out of the pit lane behind the start
    for (const q of list) { this.place(q, 0, q.own); q.fade = 1; if (q.s > this.tr.start + 6) q.x = q.live1; else { q.wait = q.want = 1; q.x = -this.back; } this.peek(q); q.s = q.sr; }
  }
  letIn(q) { // is there room behind the start? Whoever has just started goes first, so nobody is far behind the simulation
    if (q.live > this.young + 6) return;
    const { tr, back } = this, lim = tr.w[8] / 2 - EDGE; let B = 1e9, Y = 0, cost = 1e9; for (let k = 0; k < 5; k++) { const y = clamp(q.own + (k & 1 ? 1 : -1) * 2.3 * ((k + 1) >> 1), -lim, lim); let s1 = tr.start - 1; for (const p of this.ord) if (p !== q && !p.wait && p.want < 1 && p.phase !== GONE && p.s < tr.start + 30 && Math.abs(p.y - y) < LANE) s1 = Math.min(s1, p.s - GAP - 1.4 - Math.max(0, 7 - p.u) * 0.8); const b = tr.start - s1; if (b <= Math.min(back, 14) && b + k < cost) { B = b; Y = y; cost = b + k; } }
    if (cost > 1e8) return; q.wait = q.want = 0; q.x = -B; q.off = Y - q.own; q.u = Math.min(8, q.live + B); this.peek(q); q.s = q.sr; q.y = Y;
  }

  /* ---------- driving ---------- */
  step(h, dt) {
    const O = this.ord; let m = 0; for (const q of O) if (q.on && q.phase !== GONE) O[m++] = q; O.length = m; for (const q of this.all) if (!q.on && q.phase !== GONE) { q.on = 1; O.push(q); }
    for (let i = 1; i < O.length; i++) { const q = O[i], s = q.s - 1.5; let j = i; while (j > 0 && O[j - 1].s < s) { O[j] = O[j - 1]; j--; } O[j] = q; } // front to back, with a little patience
    this.young = 1e9; for (const q of O) { q.mv = 0; if (q.wait && !q.lost && q.live < this.young) this.young = q.live; } const F = this.kind === 'race' ? null : this.focus; if (F) this.move(F, h, dt, -1); for (let i = 0; i < O.length; i++) if (O[i] !== F) this.move(O[i], h, dt, i);
  }
  move(q, h, dt, rank) { const s = q.s; this.drive(q, h, dt, rank); q.mv = Math.min(q.s - s, 6); } // mv: this car has already made its step, the next ones have not
  drive(q, h, dt, rank) { // cars with a smaller rank have already moved: q looks out for them
    if (q.phase === GONE) return; if (q.phase === WRECK) { q.wt += Math.max(dt, h * 0.5); if (q.doom || (q !== this.focus && (q.hurry || q.wt > 1.9))) q.want = 1; this.dissolve(q, dt, h); if (q.fade >= 1) q.phase = GONE; return; }
    if (this.kind === 'duel') { this.same(q, h, dt); return; }
    if (q.wait) { if (q.lost) { q.phase = GONE; return; } this.letIn(q); if (q.wait) return; }
    const tr = this.tr, E = this.focus, F = this.kind === 'race' ? null : E, isF = q === F, isE = q === E, O = this.ord; this.look(q); // E: the followed car. In a class it drives as if it were alone and the others make room (F); in a race it is one of many, but it never dissolves
    const lag = q.lag = q.live - q.x, u0 = q.u, home = q.home || q.phase === COAST;
    // 1 how fast, if the road were empty
    let free; if (q.phase === COAST) free = Math.max(0, u0 - (q.soft ? 34 : 9) * h); else if (home) free = Math.max(q.vr * (1 + clamp(lag * 0.012, 0, 0.3)), 2.5); else { free = q.liveV + (isF ? 4 : 1.3) * (lag - (isF && this.kind === 'duel' ? 0 : q.liveV * 0.02)); free = clamp(free, 0, (isF && this.kind === 'duel' ? 1.7 : UP) * Math.max(q.vr, q.x < 5 ? Math.max(q.liveV, 6) : 0) + 1.5); }
    if (q.s > tr.len) free = Math.min(free, Math.sqrt(50 * Math.max(0, tr.n - 6 - q.s)) + 1); // behind the finish line everybody brakes
    if (this.kind === 'race' && q.s < tr.len && q.x > 12) for (let i = 0; i < O.length; i++) { // p was in front of q when they really drove: it gets past before the finish
      const p = O[i], b = q.s - p.s, late = tr.len - q.s; if (p === q || p.want || b < -2 || b > (late < 160 ? 40 : p.lag > 10 ? 24 : 14) || p.phase !== RUN || p.wait || p.lag < 1 || !this.faster(p, q)) continue;
      if (late < 70) { free = Math.min(free, Math.max(6, 0.55 * q.vr, late / ((tr.len - p.s) / Math.max(p.u, 1.1 * p.vr, 12) + 0.12))); if (!isE && b > 0 && b < 9 && late < 45 && Math.abs(p.y - q.y) < LANE) { q.want = 1; q.held = 0.2; } } else free = Math.min(free, Math.max(6, (p.lag > 10 || late < 160 ? 0.8 : 0.9) * Math.max(q.vr, p.vr))); // it lets go early, not at the line
    }
    if (q.want && q.byLag && q.phase === RUN && !home) free = clamp(q.liveV + 2 * lag, free, q.vr * 1.9 + 4); // dissolved to get past somebody: hurry
    // 2 the others: lo..hi = how far q may move beside its own line, most = speed that keeps the distance
    const si = clamp(q.s | 0, 0, tr.n - 1), kh = tr.kh[si], met = clamp(1 - kh * q.y, 0.5, 1.5) * tr.sc[si], head = q.turn; let lo = -99, hi = 99, most = 1e9, by = null, hit = null, push = null, squeeze = 0;
    if (!isF) for (let i = -1; i < O.length; i++) {
      const p = i < 0 ? F : O[i]; if (i > rank && !q.want && p !== F && p.phase === RUN && !p.want && !p.wait) { // somebody half behind: do not cut in on them, wait until you are past
        const ds = (p.s - q.s) * met, dy = q.y - p.y - kh * ds * ds / 2; if (ds > -CAR - 0.3 && ds < 1 && Math.abs(dy) > WIDE && Math.abs(dy) < 4) { const w = Math.min(Math.abs(dy), LANE + 0.1), e = p.y + kh * ds * ds / 2 - q.own; if (dy > 0) lo = Math.max(lo, e + w); else hi = Math.min(hi, e - w); } }
      if (!p || p === q || p.want || p.wait || p.phase === GONE || (i >= 0 && p === F) || (!q.want && i >= rank && p.phase !== WRECK && p.idle < 1.2)) continue; const wr = p.phase === WRECK, ds = ((wr ? p.bs : p.s - p.mv) - q.s) * met; if (ds > FAR || ds < -9) continue;
      const py = wr ? p.by : p.y, dy = q.y - py - (Math.abs(ds) < 9 ? kh * ds * ds / 2 : 0), pt = (wr ? p.bt : p.turn) + kh * ds; if (q.want) { if (this.touch(ds, dy, head, pt, 0.15)) hit = p; continue; } // seen from q, the road bends away under p
      if (wr || (p.idle > 1.2 && p !== E)) { // lies or stands in the way: around it, or it goes
        if (ds > -CAR && ds < 24 && Math.abs(dy) < LANE + 0.6) { const w = LANE + 0.6; if (dy > 0) lo = Math.max(lo, py + w - q.own); else hi = Math.min(hi, py - w - q.own); if ((ds < 5 + u0 * 0.25 && Math.abs(dy) < LANE - 0.1 && u0 > 1) || this.touch(ds, dy, head, pt, 0.1)) { if (p === E) hit = p; /* the followed wreck stays, whoever comes dissolves */ else if (wr) p.hurry = 1; else { p.want = 1; p.held = 0.2; } } } continue;
      }
      if (p === E && this.room && !(this.kind === 'race' && this.faster(q, p) && q.pass) && ds > 1 && ds < this.room + 9 && Math.abs(dy) < 2.45) { const m = ds - this.room, v = Math.max(0, (p.u + p.u2) / 2 + (m > 2 ? Math.sqrt(17 * m) : Math.max(-4.5, 1.6 * m))); if (v < most) { most = v; by = p; } }
      const bend = Math.max(Math.abs(Math.sin(head - pt)), 0.8 * Math.abs(Math.sin(q.ps1 - p.ps1 - kh * ds))), W = LANE + 2 * bend + (p === F ? 0.3 : 0), m = Math.abs(ds) < 9 ? (head + pt) / 2 : 0, lon = ds * Math.cos(m) - dy * Math.sin(m), lat = ds * Math.sin(m) + dy * Math.cos(m), beside = Math.abs(lon) < CAR + 0.35 + 0.6 * bend; // measured along the cars, not along the road
      const side = q.pass === p ? q.side : lat > 0 ? 1 : -1, o1 = p.y1, o2 = p.y2, tilt = beside ? dy - lat : 0; // where p will be
      if (beside || (q.pass === p && ds > 0)) { const b0 = p.y + tilt + side * W - q.own, b1 = o1 + side * W - q.own1, b2 = o2 + side * W - q.own2; if (side > 0) lo = Math.max(lo, b0, b1, b2); else hi = Math.min(hi, b0, b1, b2); }
      if (beside) { if (this.touch(ds, dy, head, pt, -0.3) || this.touch(ds + ((p.u + p.u2) / 2 - u0) * this.soon, dy + q.dy - p.dy, head, pt, -0.35)) hit = p; /* now or in a tenth of a second */ if (p === F && ds > 0 && (side > 0 ? Math.min(q.y, q.y2) < Math.max(o1, o2) + W - 0.2 : Math.max(q.y, q.y2) > Math.min(o1, o2) - W + 0.2)) { const v = Math.max(1, p.u - 6); if (v < most) { most = v; by = p; squeeze = 1; } } /* the followed car comes over: let it go at once */ const short = W - 0.1 - lat * side; if (short > 0 && lon > -1) { squeeze = 1; const v = p.u - Math.min(5, 9 * short); if (v < most) { most = v; by = p; } } else if (q.pass !== p && ((side > 0 ? q.own2 < o2 + W - 0.3 : q.own2 > o2 - W + 0.3))) { const v = Math.max(1, p.u - 2.5); if (v < most) { most = v; by = p; squeeze = 1; } } } // both want the same line: the one behind lets the other go
      else if (ds > 0) {
        if (q.pass === p && dy * side > W - 0.2) continue; const d1 = q.y1 - o1, d2 = q.y2 - o2, gap = ds - GAP - bend - 0.05 * u0 * clamp(1 - lag / 14, 0, 1);
        if (Math.min(Math.abs(dy), Math.abs(d1), Math.abs(d2)) < W || dy * d2 < 0 || (ds < 13 && (Math.abs(q.own - p.y) < W || (q.own - p.y) * dy < 0))) { const v = (p.u + p.u2) / 2 + (gap > 3 ? Math.sqrt(17 * gap) : 2.4 * gap); if (v < most) { most = v; by = p; } }
      } else if (p === F && Math.abs(dy) < W && p.u > u0 - 0.5) { free = Math.max(free, Math.min(p.u + 2.4 * (ds + GAP + 0.6), UP * q.vr + 3)); push = p; } // the followed car comes from behind
    }
    // 3 overtake?
    if (q.pass) { const p = q.pass, ds = (p.s - q.s) * met, lw = this.width(q.s, 4) - EDGE; if (p.phase !== RUN || p.want || p.era !== this.era || ds < -CAR - 0.7 || ds > 26) q.pass = null; else if (ds > CAR - 0.5 && Math.abs(p.y + q.side * LANE) > lw + 0.1 && Math.abs(p.y2 + q.side * LANE) > lw + 0.1) { q.pass = null; q.think = 0; } } // no road left on that side: look at the other one
    q.think -= h; if (!q.pass && !q.want && q.think < 0) { if (push) this.plan(q, push, met); else if (by && !squeeze && most < free - 0.4 && u0 > 3 && (q.vr > by.u * 1.08 + 0.5 || (this.kind === 'race' && this.faster(q, by)))) this.plan(q, by, met); }
    // 4 steering: the own line, unless somebody is there
    q.fast = 0;
    const l0 = this.width(q.s, 4) - EDGE, l1 = this.width(q.s + u0 * NEAR, 5) - EDGE, l2 = this.width(q.s + u0 * LOOK, 5) - EDGE, rl = Math.min(0, Math.max(-l0 - q.own, -l1 - q.own1, -l2 - q.own2)), rr = Math.max(0, Math.min(l0 - q.own, l1 - q.own1, l2 - q.own2));
    let ot = lo > hi ? (lo + hi) / 2 : clamp(0, lo, hi); const tight = lo > hi + 0.05 || ot > rr + 0.2 || ot < rl - 0.2; ot = clamp(ot, rl, rr); if (q.exit) { const m = 0.16 * Math.max(0, q.exit - q.x - 0.15 * u0); if (Math.abs(ot) > m) { ot = clamp(ot, -m, m); q.fast = 1; q.pass = null; q.think = 1; } } if (q.want) { const z = this.settle(q, met, free, l0); if (z) { ot = z.y - q.own; most = z.u; if (q.fade > 0.6) q.fast = 1; } } q.ot = ot = this.blocks(q, ot + q.own, u0) - q.own;
    const fastest = q.fast ? 7 : SIDE(u0), ov = q.air ? 0 : clamp((ot - q.off) * 3.4, -fastest, fastest), k = (q.fast ? 24 : 11) * h; q.ov = clamp(q.ov + clamp(ov - q.ov, -k, k), -0.5 * u0 - 0.05, 0.5 * u0 + 0.05); q.off += q.ov * h; { const e = clamp(q.off, Math.min(0, -l0 - q.own), Math.max(0, l0 - q.own)); q.off += (e - q.off) * Math.min(1, 12 * h); } // the edge of the road is hard
    if (tight && !isF && !q.want) for (let i = 0; i < O.length; i++) { const p = O[i]; if (p !== q && !p.want && !p.wait && p.phase === RUN && Math.abs(p.s - q.s) < CAR + 1 && (i < rank || p === F)) most = Math.min(most, p.u - 5); }
    // 5 speed
    const up = (isF ? 60 : q.want ? 30 : 12) * h + Math.max(0, q.liveV - q.oldV), u = q.u = clamp(Math.min(free, Math.max(most, 0)), u0 - 34 * h, u0 + up), x0 = q.x; q.oldV = q.liveV; q.x += u * h * (q.air ? 1 : clamp((1 - kh * q.own) / Math.max(0.3, 1 - kh * q.y), 0.5, 2)); if (q.phase === RUN && home && this.quiet(q)) this.over(q); else if (q.phase === RUN && q.x >= q.live) { q.x = Math.max(x0, q.live); if (home) this.over(q); } this.peek(q);
    if (q.phase === COAST) { q.wt += h; if (!isE && (q.wt > (q.soft ? 0.5 : 0.25) || !tr.floor[clamp((q.sr | 0) + 6, 0, tr.n - 1)] || q.sr > tr.n - 14)) q.want = 1; /* the followed car brakes and stands behind the line until the camera leaves it */ if (q.fade >= 1) { q.phase = GONE; return; } }
    q.idle = u < 1.2 && q.liveV < 1.2 && q.live > 0 && q.live - q.x < 2 ? q.idle + h : 0; q.s = q.sr; q.y = q.own + q.off; q.turn = q.ps + Math.atan2(q.ov, Math.max(u, 4)); q.tl = q.x < 0 ? 0 : this.now - this.when(q);
    // 6 last resort: dissolve
    if (q.doom) { q.want = 1; if (q.fade >= 1) q.phase = GONE; } else if (isE) { if (q.phase !== GONE) q.want = 0; if (hit && hit !== q) { hit.want = 1; hit.held = 0.2; hit.hurry = 1; } } else if (q.want) { const p = q.past; if (p && (p.phase !== RUN || p.era !== this.era || p.s < q.s - CAR - 1 || lag < 3 || (q.pt += h) > 3)) { q.past = this.slower(q); q.pt = 0; } if (!hit && q.phase === RUN && (q.held -= h) < 0 && !q.past) q.want = 0; } else { q.held = most < free - 0.4 ? q.held + h : 0; if (q.phase === RUN && (hit || (q.held > 2 && lag > MAXLAG && q.vr > u * 1.3 + 1) || (this.kind === 'race' && q.held > 0.8 && lag > 10 && by && this.faster(q, by)))) { q.want = 1; q.held = 0.1; q.byLag = !hit; q.past = !hit && this.kind === 'race' ? by : null; q.pt = 0; } } /* in a race it stays away until it is past */ this.dissolve(q, dt, h);
  }
  same(q, h, dt) { // you at the wheel against a ghost: both exactly where they are, no delay, nobody makes room. The ghost dissolves while you drive through it
    const F = this.focus, x0 = q.x; if (q.phase === COAST) { q.u = Math.max(0, q.u - 9 * h); q.x += q.u * h; q.wt += h; if (q.wt > 0.25 && q !== F) q.want = 1; } else { q.x = Math.max(x0, q.live); q.u = q.live1 > q.live0 ? (q.live1 - q.live0) / (this.h || h) : q.liveV; if (q.home) this.over(q); } this.peek(q); q.off = q.ov = q.lag = 0; q.s = q.sr; q.y = q.own; q.turn = q.ps;
    if (q.doom) q.want = 1; else if (q !== F && q.phase === RUN) q.want = F && F.phase === RUN && this.touch(F.s - q.s, q.y - F.y, q.turn, F.turn, 0.9) ? 1 : 0; this.dissolve(q, dt, h); if (q.fade >= 1 && (q.doom || q.phase === COAST)) q.phase = GONE;
  }
  faster(p, q) { const a = p.car, b = q.car; return a && b && !a.dead && (a.qual && b.qual ? a.qual < b.qual : a.done ? !b.done || a.done < b.done : !b.done && a.s > b.s + 0.5); } // who will be first at the finish: the lap time if it is known (qual), else who was in front when they really drove
  slower(q) { let b = null, m = q.s + Math.min(24, q.lag + 2); for (const p of this.ord) if (p !== q && p.phase === RUN && !p.wait && !p.want && p.s > q.s && p.s < m && this.faster(q, p)) { m = p.s; b = p; } return b; } // the next one in front that it has to get past
  look(q) { // where the car is, and where its own line will be in 1/4 and 1/2 second
    this.peek(q); q.s = q.sr; q.y = q.own + q.off; const v = Math.max(q.u, q.x < 5 ? 3 : 0); q.own1 = this.ahead(q, v * NEAR); q.ps1 = q.f[this.ai + PSI]; q.own2 = this.ahead(q, v * LOOK); q.u2 = Math.min(q.u, q.u * (q.f[this.ai + V] + 1) / (q.vr + 1)); q.y1 = q.own1 + q.off + (q.ot - q.off) * 0.5; q.y2 = q.own2 + q.ot; const t = this.soon, a = Math.abs(q.ot - q.off); q.dy = (t < NEAR ? (q.own1 - q.own) * t / NEAR : q.own1 - q.own + (q.own2 - q.own1) * (t - NEAR) / (LOOK - NEAR)) + clamp(q.ov * t, -a, a); q.turn = q.ps + Math.atan2(q.ov, Math.max(q.u, 4));
  }
  touch(ds, dy, a, b, air) { // do two bodies overlap? p is ds in front of q, q is dy to the right of p, headings a (q) and b (p)
    const c = Math.cos(a - b), s = Math.abs(Math.sin(a - b)), l = CAR / 2 * (1 + c) + WIDE / 2 * s + air, w = WIDE / 2 * (1 + c) + CAR / 2 * s + air * 0.4; if (Math.abs(ds * Math.cos(a) - dy * Math.sin(a)) > l || Math.abs(ds * Math.sin(a) + dy * Math.cos(a)) > w) return 0; return Math.abs(ds * Math.cos(b) - dy * Math.sin(b)) < l && Math.abs(ds * Math.sin(b) + dy * Math.cos(b)) < w;
  }
  settle(q, met, free, lim) { // a dissolved car looks for the nearest place where it can be solid again: here, or right behind or before somebody
    const Z = this.spot, top = q.s + q.lag, race = this.kind === 'race'; let best = 1e9, held = 0; if (race && q.byLag) for (const p of this.ord) if (p !== q && p.phase === RUN && p.s > q.s && p.s < q.s + clamp(q.lag, 9, 24) && this.faster(q, p)) held = Math.max(held, p.s); // it wants to get past, so only in front of them
    for (let i = -1; i < this.ord.length; i++) { const p = i < 0 ? null : this.ord[i]; if (p && (p === q || p.want || p.wait || p.phase !== RUN || Math.abs(p.s - q.s) > 24)) continue;
      for (let e = i < 0 ? 0 : -1; e < 2; e += 2) { const s = p ? p.s + e * (GAP + 0.5) / met : q.s; if (s > top || (held && s < held)) { if (!p) break; continue; } for (let k = 0; k < 3; k++) { const y = q.own + (k === 1 ? LANE : k === 2 ? -LANE : 0); if (k && Math.abs(y) > lim) continue; const cost = Math.abs(s - q.s) + Math.abs(y - q.y) + k * 0.3; if (cost >= best || !this.empty(q, s, y, met)) continue; best = cost; Z.y = y; Z.u = p ? clamp(p.u + 2.5 * (s - q.s), 0.4 * p.u, Math.max(p.u, q.vr) * 1.8 + 3) : free; } if (!p) break; } }
    return best < 1e8 ? Z : null;
  }
  empty(q, s, y, met) { for (const p of this.ord) if (p !== q && !p.want && !p.wait && p.phase === RUN && Math.abs(p.s - s) * met < CAR + 0.4 && Math.abs(p.y - y) < LANE - 0.05) return 0; return 1; }
  /* which car the camera should look at: the one in front (rolling lessons: not one that is nearly home) */
  leader(far = 1e9) { let b = null, v = -1e9; for (const q of this.list) if (q.phase === RUN && !q.lost && !q.wait && !q.want && q.car) { const s = q.s > far ? -q.s : q.s; if (s > v) { v = s; b = q; } } return b; }
  gone(q) { return q.phase !== RUN || q.lost; }
  quiet(q) { const c = q.car; return c && c.dead && (c.why === 'stuck' || c.why === 'spin'); } // nothing was hit: no crash, it stands there and goes up in smoke
  over(q) { const c = q.car; q.wt = 0; if (c && c.dead && !this.quiet(q) && !c.done) { q.phase = WRECK; /* whoever is already behind the line has finished: no crash there, it brakes */ q.dead = 1; q.bs = q.s; q.by = q.y; q.bt = q.turn; } else if (c && c.dead && !c.done) { q.phase = COAST; q.soft = 1; q.why = c.why; } else { q.phase = COAST; q.out = c && c.out ? 1 : 0; } } // the logbook ends here
  dissolve(q, dt, h) { const k = Math.max(dt / 0.13, h / 0.9); q.fade = clamp(q.fade + (q.want ? k : -k), 0, 1); }
  width(s, m) { const w = this.tr.w, n = this.tr.n - 1, a = clamp(s | 0, 0, n); return Math.min(w[a], w[Math.min(n, (a + m / 2) | 0)], w[Math.min(n, (a + m) | 0)]) / 2; } // half width of the narrowest place within m metres
  plan(q, p, met) { // is there a free lane beside p? One decision, kept until q is past
    const tr = this.tr, W = LANE + 0.12, lim = Math.min(this.width(q.s, 12), this.width(q.s + 13, 13)) - EDGE, ds = (p.s - q.s) * met; q.think = 0.16; if (q.air || !tr.floor[clamp((q.s + 10) | 0, 0, tr.n - 1)]) return; let cost = 1e9;
    for (let k = -1; k < 2; k += 2) {
      const y = p.y + k * W, c = Math.abs(y - q.y) + 0.6 * Math.abs(y - q.own); if (Math.abs(y) > lim || Math.abs(y - q.own) > 5 || c >= cost) continue; let ok = 1;
      for (const b of tr.blocks) if (b.s > q.s - 3 && b.s < q.s + 26 && (b.amp || Math.abs(y - b.d) < b.w / 2 + 1.2)) ok = 0;
      for (const m of this.ord) { if (!ok) break; if (m === q || m === p || m.want || m.wait || m.phase === GONE) continue; const e = (m.s - q.s) * met; if (e < -CAR - 1.6 || e > Math.max(ds, 0) + CAR + 1) continue; if (Math.abs(m.y - y) < LANE || (Math.abs(e) < CAR + 0.8 && (m.y - q.y) * (m.y - y) < 0)) ok = 0; }
      if (ok) { q.pass = p; q.side = k; cost = c; }
    }
  }
  /* blocks: a car that is shown late, or beside its own line, has to find its own way through */
  blocks(q, goal, u) {
    const tr = this.tr; if (!tr.blocks.length || q.phase === COAST) return goal; const v = Math.max(u, 4), moved = Math.abs(q.off) > 0.05 || Math.abs(goal - q.own) > 0.05;
    for (const b of tr.blocks) {
      const far = b.s - q.s, r = b.w / 2 + 1.15; if (far < -3.4 || far > 32) continue; const known = q.lag > far + 1, own = known ? this.ahead(q, Math.max(0, far)) : q.own;
      if (!b.amp) { if (!moved) continue; if (known) { const side = own > b.d ? 1 : -1; if ((goal - b.d) * side < r) goal = Math.abs(own - b.d) < r ? own : b.d + side * r; } else if (far < 14) goal = q.own; continue; }
      if (q.tl < 0.03 && !moved) continue; const c = q.car, lim = this.width(b.s, 1) - EDGE;
      if (q.ended && c && c.dead && c.why === 'block' && Math.abs(c.s - b.s) < 3.4) { goal = clamp(blockAt(b, this.now + (q.live - q.x) / v) + c.d - blockAt(b, c.t), -lim, lim); q.fast = 1; continue; } // it hits the block where the block is now
      const t1 = Math.max(0, far - 3) / v, t2 = Math.max(0, far + 3) / v, b1 = blockAt(b, this.now + t1), b2 = blockAt(b, this.now + t2), b3 = blockAt(b, this.now + (t1 + t2) / 2), a0 = Math.min(b1, b2, b3) - r, a1 = Math.max(b1, b2, b3) + r, want = Math.abs(goal - q.own) > 0.2 ? goal : own;
      if (want <= a0 || want >= a1) goal = want; else { const L = a0 >= -lim, right = a1 <= lim; goal = L && right ? (Math.abs(q.y - a0) < Math.abs(q.y - a1) ? a0 : a1) : L ? a0 : right ? a1 : goal; q.fast = 1; }
    }
    return goal;
  }

  /* ---------- the car as the picture needs it ---------- */
  fill(q) {
    const F = q.f, k = q.k, i = (k & MASK) * NF, j = (Math.min(k + 1, q.n - 1) & MASK) * NF, e = q.e, g = 1 - e, c = q.car, v = q.vr, m = v > 1.5 ? q.u / v : 1;
    q.s = q.sr; q.d = q.y = q.own + q.off; q.psi = q.ps + (q.phase === WRECK ? 0 : Math.atan2(q.ov, Math.max(q.u, 4))); q.steer = clamp(F[i + STEER] * g + F[j + STEER] * e + clamp(q.ov * 0.03, -0.12, 0.12), -1, 1); q.gas = F[i + GAS] * g + F[j + GAS] * e; q.r = F[i + R] * g + F[j + R] * e; q.h = F[i + H] * g + F[j + H] * e; q.air = F[i + AIR] && F[j + AIR] ? 1 : 0; q.t = this.now; q.scr = F[i + SCR];
    q.px = F[i + PX] * g + F[j + PX] * e; q.py = F[i + PY] * g + F[j + PY] * e; q.pz = F[i + PZ] * g + F[j + PZ] * e; q.wx = F[i + WX] * g + F[j + WX] * e; q.wy = F[i + WY] * g + F[j + WY] * e; q.wz = F[i + WZ] * g + F[j + WZ] * e; q.vx = v > 1.5 ? (F[i + VX] * g + F[j + VX] * e) * m : q.u; q.vy = (F[i + VY] * g + F[j + VY] * e) * m * Math.min(1, v * 0.5);
    q.ev = 0; for (let a = Math.max(q.k0, k - TICKS) + 1; a <= k; a++) { const z = (a & MASK) * NF; if (F[z + EV]) { q.ev = F[z + EV]; if (q.ev === 4) { q.hitV = F[z + HIT]; break; } } } q.k0 = k; // what happened since the last picture
    if (q.phase === WRECK && c) { q.why = c.why; q.hitV = c.hitV; q.air = c.air; q.vx = c.vx; q.vy = c.vy; q.wx = c.wx; q.wy = c.wy; q.wz = c.wz; }
    if (c && c.done && !q.done && (q.s >= this.tr.len || q.phase)) { q.done = c.done; if (this.onFinish) this.onFinish(c); } const f = q.wait ? 1 : q.fade; q.ghost = f * f * (3 - 2 * f);
  }
}
