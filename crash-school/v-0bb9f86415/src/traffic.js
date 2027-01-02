// Crash School shown cars: what you see of a class. Every car drives ALONE, all on the same road and straight through each other. Nobody waits for
// anybody, nobody makes room, nobody can crash into another car (Franz, 31 Dec 2026: "no collision with each other, without competition crashing
// into you"). Where two cars are in the same place, world.js alone() draws one of them like glass.
// This layer stands between simulation and picture. It writes down what each car really did (tick by tick) and shows exactly that, LOOK seconds
// later. It never changes the simulation, needs no graphics (runs in node for tests) and makes no garbage per picture.
//
//   tick(cars)          after every tick of the simulation
//   show(cars, focus)   once per picture: returns the shown cars. Same field names as a simulation car (s, d, psi, vx, air, dead ...), plus
//                       ghost 0..1 (faded out: a car that comes or leaves), car (the simulation car)
//
// Words: "way" = metres a car has driven since its first tick (what the odometer says), x = way shown.
// The picture runs LOOK seconds behind the simulation (you do not notice, blocks and clocks run late too). Only the car you steer yourself is shown at once.
import { at, clamp, DT } from './sim.js';

const EDGE = 1.08, ROW = 6; // car centre to road edge, metres between two painted rows of the start
export const LOOK = 0.5; // seconds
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

/* the painted places behind the start line: [s, d, row]. Only paint, every car starts at the line */
export function gridSlots(tr) {
  const lim = tr.w[8] / 2 - EDGE, cols = Math.min(3, 1 + 2 * Math.floor(lim / 2.4)), wide = Math.min(3.1, lim), out = []; for (let r = 0; ; r++) { const s = tr.start - r * ROW; if (s < 3 - (tr.apron || 0)) return out; out.push([s, 0, r]); if (cols > 1 && s - 1.2 > 2.6 - (tr.apron || 0)) out.push([s - 1.2, -wide, r], [s - 1.2, wide, r]); }
}

class Shown { // one car on the screen
  constructor() { this.f = new Float32Array(TICKS * NF); this.way = new Float64Array(TICKS); }
  begin(c, era) {
    Object.assign(this, { car: c, era, n: 0, k: 0, k0: 0, e: 0, ended: 0, phase: RUN, x: 0, u: 0, home: 0, own: 0, sr: c.s, vr: 0, ps: 0, g: 0, fade: 0, want: 0, doom: 0, seen: 0, lost: 0, wt: 0, t1: c.t, hr: 0, pr: 0, dr: 0, back: 0, soft: 0, told: 0,
      s: c.s, d: c.d, psi: c.psi, vx: c.vx, vy: c.vy, r: 0, steer: 0, gas: 0, air: 0, h: 0, px: 0, py: 0, pz: 0, wx: 0, wy: 0, wz: 0, t: 0, scr: 0, ev: 0, hitV: 0, ghost: 0, veil: 0, dead: 0, why: '', done: 0, out: 0, id: c.id, no: c.no, tint: null, trim: null, css: '', me: 0, vw: null }); return this;
  }
}

export class Traffic {
  constructor() { this.tr = null; this.era = 0; this.pool = []; this.all = []; this.list = []; this.focus = null; this.now = 0; this.beat = 0; this.pic = 0; this.onFinish = null; }
  setTrack(tr) { this.tr = tr; this.reset(); }
  reset() { this.era++; for (const q of this.all) this.release(q); this.all.length = this.list.length = 0; this.focus = null; }
  release(q) { if (q.car && q.car.sh === q) q.car.sh = q.car.vw = null; q.car = null; q.phase = GONE; q.vw = null; if (this.pool.length < 40) this.pool.push(q); }
  open(c) { const q = (this.pool.pop() || new Shown()).begin(c, this.era); c.sh = q; this.write(q, c, 0); this.all.push(q); q.own = c.d; return q; }

  /* ---------- the logbook ---------- */
  tick(cars) { this.beat++; for (const c of cars) this.rec(c); }
  rec(c) {
    let q = c.sh; if (!q || q.era !== this.era) { if (!c.dead && !c.out) this.open(c); return; } if (q.ended) return;
    if (c.t - q.t1 > DT * 1.6) { q.ended = 1; q.car = null; this.open(c); return; } // somebody drove without us watching (night school): start a new book
    if (c.t > q.t1) { const e = c.ev === 1 ? 0 : (c.air ? Math.hypot(c.wx, c.wy, c.wz) : Math.hypot(c.vx, c.vy)) * DT; this.write(q, c, e + 1e-5); q.t1 = c.t; } if (c.dead || c.out) q.ended = 1;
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
  livePlace(q, beat) { // way of the car at a moment of the simulation
    const i = q.n - 1 - (q.g - beat); if (i <= 0) return 0; if (i >= q.n - 1) return q.way[(q.n - 1) & MASK]; const k = i | 0, a = q.way[k & MASK]; return a + (q.way[(k + 1) & MASK] - a) * (i - k);
  }

  /* ---------- one picture ----------
     dt real seconds, sdt simulated seconds since the last picture, rest = simulated seconds between the picture and the last tick (the picture is
     that much older), clear = the next class comes in a moment: everybody fades out, now = class time of the picture, kind: still = parked, roll = rolling lesson */
  show(cars, focus, { dt = 0, sdt = 0, rest = 0, now = 0, kind = 'class', roll = 0, clear = 0 } = {}) {
    const A = this.all, beat = this.beat - rest / DT; let old = 0, fresh = 0, late = 0; this.pic++; this.now = now;
    for (const c of cars) { const q = c.sh && c.sh.era === this.era ? c.sh : c.dead || c.out ? null : this.open(c); if (!q) continue; if (q.seen) old++; else { fresh++; if (q.s > this.tr.start + 6) late = 1; q.fade = 2; } q.seen = this.pic; q.id = c.id; q.no = c.no; q.tint = c.rt || c.tint; q.trim = c.trim; q.css = c.rcss || c.css; q.me = c.me; q.veil = c.veil || 0; }
    const F = this.focus = focus && focus.sh && focus.sh.era === this.era ? focus.sh : null;
    if (kind === 'still') { for (const c of cars) if (c.sh) this.park(c.sh, c); } else {
      const join = old || (roll && late); if (fresh && !join) clear = 1; // a new class stands there at once, a car that joins a running lesson fades in
      for (const q of A) {
        if (q.fade > 1) q.fade = join ? 1 : 0; q.lost = q.seen !== this.pic; const i = q.n - 1 - (q.g - beat); q.home = i >= q.n - 1 && (q.ended || beat > q.g + 0.5); if (clear && (q.lost || !fresh)) q.doom = 1;
        if (sdt > 0) this.drive(q, sdt, dt, beat, q === F); else this.peek(q); q.s = q.sr;
      }
    }
    const L = this.list; let j = 0; L.length = 0; for (const q of A) { if (q.phase === GONE) { if (q === this.focus) this.focus = null; this.release(q); continue; } A[j++] = q; if (kind !== 'still') this.fill(q); L.push(q); } A.length = j; return L; // whoever is through goes back to the pool
  }
  park(q, c) { q.s = c.s; q.d = q.own = c.d; q.psi = c.psi; q.steer = c.steer; q.vx = c.vx; q.vy = q.r = q.ghost = q.fade = 0; }
  drive(q, h, dt, beat, isF) { // each car where it really was, nothing else
    if (q.phase === GONE) return; const tr = this.tr;
    if (q.phase === WRECK) { q.wt += Math.max(dt, h * 0.5); if (!isF && q.wt > 1.9) q.want = 1; }
    else if (q.phase === COAST) { // through the finish or stuck: it rolls out. The followed car stands there until the camera leaves it
      q.u = Math.max(0, q.u - (q.soft ? 34 : 9) * h); if (q.s > tr.len) q.u = Math.min(q.u, Math.sqrt(50 * Math.max(0, tr.n - 6 - q.s)) + 1); q.x += q.u * h; q.wt += h; this.peek(q); if (!isF && (q.wt > (q.soft ? 0.5 : 0.25) || !tr.floor[clamp((q.sr | 0) + 6, 0, tr.n - 1)] || q.sr > tr.n - 14)) q.want = 1;
    } else { q.x = Math.max(q.x, this.livePlace(q, beat)); this.peek(q); q.u = q.vr; q.s = q.sr; if (q.home) this.over(q); }
    if (q.doom) q.want = 1; const k = Math.max(dt / 0.13, h / 0.9); q.fade = clamp(q.fade + (q.want ? k : -k), 0, 1); if (q.want && q.fade >= 1) q.phase = GONE;
  }
  /* which car the camera should look at: the one in front (rolling lessons: not one that is nearly home) */
  leader(far = 1e9) { let b = null, v = -1e9; for (const q of this.list) if (q.phase === RUN && !q.lost && !q.want && q.car) { const s = q.s > far ? -q.s : q.s; if (s > v) { v = s; b = q; } } return b; }
  /* where this car was n ticks ago: q.bs along the road, q.bd across, q.bh above it. 0 = the logbook does not go back that far */
  back(q, n) { const k = q.k - n; if (k < 0 || k <= q.n - TICKS) return 0; const i = (k & MASK) * NF, F = q.f; q.bs = F[i + S]; q.bd = F[i + D]; q.bh = F[i + AIR] ? Math.max(0, F[i + H]) : 0; return 1; }
  gone(q) { return q.phase !== RUN || q.lost; }
  quiet(q) { const c = q.car; return c && c.dead && (c.why === 'stuck' || c.why === 'spin'); } // nothing was hit: no crash, it stands there and goes up in smoke
  over(q) { const c = q.car; q.wt = 0; if (c && c.dead && !this.quiet(q) && !c.done) { q.phase = WRECK; /* whoever is already behind the line has finished: no crash there, it brakes */ q.dead = 1; } else if (c && c.dead && !c.done) { q.phase = COAST; q.soft = 1; q.why = c.why; } else { q.phase = COAST; q.out = c && c.out ? 1 : 0; } } // the logbook ends here

  /* ---------- the car as the picture needs it ---------- */
  fill(q) {
    const F = q.f, k = q.k, i = (k & MASK) * NF, j = (Math.min(k + 1, q.n - 1) & MASK) * NF, e = q.e, g = 1 - e, c = q.car, v = q.vr, m = q.phase === COAST && v > 1.5 ? q.u / v : 1;
    q.s = q.sr; q.d = q.own; q.psi = q.ps; q.steer = clamp(F[i + STEER] * g + F[j + STEER] * e, -1, 1); q.gas = F[i + GAS] * g + F[j + GAS] * e; q.r = F[i + R] * g + F[j + R] * e; q.h = F[i + H] * g + F[j + H] * e; q.air = F[i + AIR] && F[j + AIR] ? 1 : 0; q.t = this.now; q.ct = F[i + T] * g + F[j + T] * e; q.scr = F[i + SCR];
    q.px = F[i + PX] * g + F[j + PX] * e; q.py = F[i + PY] * g + F[j + PY] * e; q.pz = F[i + PZ] * g + F[j + PZ] * e; q.wx = F[i + WX] * g + F[j + WX] * e; q.wy = F[i + WY] * g + F[j + WY] * e; q.wz = F[i + WZ] * g + F[j + WZ] * e; q.vx = v > 1.5 ? (F[i + VX] * g + F[j + VX] * e) * m : q.u; q.vy = (F[i + VY] * g + F[j + VY] * e) * m * Math.min(1, v * 0.5);
    q.ev = 0; for (let a = Math.max(q.k0, k - TICKS) + 1; a <= k; a++) { const z = (a & MASK) * NF; if (F[z + EV]) { q.ev = F[z + EV]; if (q.ev === 4) { q.hitV = F[z + HIT]; break; } } } q.k0 = k; // what happened since the last picture
    if (q.phase === WRECK && c) { q.why = c.why; q.hitV = c.hitV; q.air = c.air; q.vx = c.vx; q.vy = c.vy; q.wx = c.wx; q.wy = c.wy; q.wz = c.wz; }
    if (c && c.done && !q.done && (q.s >= this.tr.len || q.phase)) { q.done = c.done; if (this.onFinish) this.onFinish(c); } const f = clamp(q.fade, 0, 1); q.ghost = f * f * (3 - 2 * f);
  }
}
