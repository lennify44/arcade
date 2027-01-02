// The level ladder: levels are the only way to get faster and smarter. XP comes from results on tracks, never from waiting.
import { clamp, spec } from './sim.js';
export const START = { speed: 1, cars: 10, rays: 5, fov: 120, range: 45, neurons: 6, layers: 1, senses: ['speed'], power: 14, night: 0, rolling: 0, drive: 0, race: 0, styles: 0, show: 0, build: 0, notes: 0, veteran: 0 };
// [title, what it means, what it gives]
export const LADDER = [
  ['School is open', 'Ten cars, one small brain, normal speed.', {}],
  ['Speed 1.5×', 'Lessons run half as fast again.', { speed: 1.5 }],
  ['14 cars', 'More cars per generation: more chances for a lucky one.', { cars: 14 }],
  ['Speed 2×, teaching styles', 'Two lessons in the time of one. And you decide what counts as good driving: safe, fast, clean or curious.', { speed: 2, styles: 1 }],
  ['You drive', 'Drive any track yourself, even before your student has found the finish line.', { drive: 1 }],
  ['Gap sensor', 'Tells the brain how far away the next hole in the road is.', { senses: 'drop' }],
  ['Speed 3×', 'Three lessons in the time of one.', { speed: 3 }],
  ['Race day', 'Five trained rivals on every track you have finished.', { race: 1 }],
  ['Seven rays', 'Two more distance sensors and a wider view.', { rays: 7, fov: 150 }],
  ['Speed 4×', 'Four lessons in the time of one.', { speed: 4 }],
  ['Show it how', 'You drive, the student watches and copies your hands.', { show: 1 }],
  ['Ice sensor', 'Tells the brain when the road ahead is frozen.', { senses: 'frost' }],
  ['Speed 6×', 'Six lessons in the time of one.', { speed: 6 }],
  ['18 cars', 'Four more cars per generation.', { cars: 18 }],
  ['Ten neurons', 'A layer can now be ten neurons wide.', { neurons: 10 }],
  ['Rolling lessons', 'A crashed car is replaced at once by a child of the best. No more waiting for the last one.', { rolling: 1 }],
  ['Speed 8×', 'Eight lessons in the time of one.', { speed: 8 }],
  ['Second brain layer', 'The brain can combine what it already combined.', { layers: 2 }],
  ['21 cars', 'Three more cars per generation.', { cars: 21 }],
  ['Drift sensor', 'The brain feels the car sliding sideways.', { senses: 'slide' }],
  ['Track workshop', 'Build your own tracks from pieces and share them.', { build: 1 }],
  ['Speed 12×', 'Twelve lessons in the time of one.', { speed: 12 }],
  ['24 cars', 'Three more cars per generation.', { cars: 24 }],
  ['Nine rays, longer sight', 'Two more rays, and all of them can reach 70 m.', { rays: 9, range: 70 }],
  ['Night school', 'Ten generations while the sun is down. A night takes a few seconds.', { night: 10 }],
  ['Teacher notes', 'Set mutation, mixing and selection yourself.', { notes: 1 }],
  ['Speed 16×', 'Sixteen lessons in the time of one.', { speed: 16 }],
  ['Lane sensor', 'The brain knows where on the road it is and which way it points.', { senses: 'lane' }],
  ['Old hands', 'A new student may start with the brain of one of your veterans.', { veteran: 1 }],
  ['16 neurons', 'A layer can now be sixteen neurons wide.', { neurons: 16 }],
  ['Longer nights', 'Night school runs fifty generations.', { night: 50 }],
  ['Speed 32×', 'Thirty-two lessons in the time of one.', { speed: 32 }],
  ['Pace notes', 'The brain hears the next corners like a rally driver.', { senses: 'notes' }],
  ['32 cars, 13 rays', 'The big class.', { cars: 32, rays: 13, fov: 180 }],
  ['Third brain layer', 'As deep as it gets here.', { layers: 3 }],
  ['Headmaster', 'Speed 64×, and two hundred generations per night.', { speed: 64, night: 200 }],
];
export const MAXL = LADDER.length;
export const SPEEDS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 32, 64];
// XP needed to reach level n (index n-1)
export const NEED = (() => { const a = [0, 10, 60, 140, 240, 350]; let step = 124; while (a.length < MAXL) { a.push(Math.round((a[a.length - 1] + step) / 10) * 10); step += 15; } return a; })();
export const levelOf = (xp) => { let l = 1; while (l < MAXL && xp >= NEED[l]) l++; return l; };
export function perks(level) { const p = { ...START, senses: [...START.senses] }; for (let i = 0; i < Math.min(level, MAXL); i++) { const g = LADDER[i][2]; for (const k in g) if (k === 'senses') p.senses.push(g[k]); else p[k] = g[k]; } p.power = 14 + Math.round((level - 1) * 0.83); return p; }
// power budget: every part of the student's equipment draws from the same battery, so more is not automatically better
export const COST = { ray: 1, neuron: 1, layer: 1, range: 1, speed: 1, wheel: 1, slide: 2, lane: 4, notes: 5, drop: 2, frost: 2 };
export const powerOf = (c) => c.rays * COST.ray + c.hidden.reduce((a, b) => a + b, 0) * COST.neuron + (c.hidden.length - 1) * COST.layer + Math.round((c.range - 45) / 12.5) * COST.range + c.senses.reduce((n, s) => n + COST[s], 0);
export const XP = { mark: 5, finish: 40, bronze: 30, silver: 60, gold: 120, record: 200, race: 50, drive: 30, exam: 2, daily: 60 };
// medals are measured against the track record (the best lap of twelve long-trained reference classes)
export const MEDALS = [['bronze', 1.12], ['silver', 1.05], ['gold', 1.015], ['record', 1]];
const EASY = [1.05, 1.025, 1.02, 1.02, 1.015, 1.01]; // small brains cannot drive like the reference classes, so the early worlds are graded kindly (not for the record itself)
export const target = (m, ref, ch) => ref * (m >= 4 ? 1 : MEDALS[m - 1][1] * (EASY[ch] || 1));
export const medalOf = (time, ref, ch) => { if (!time) return 0; for (let m = 4; m > 0; m--) if (m === 4 ? time < ref : time <= target(m, ref, ch)) return m; return 0; };
export const GATE = [0, 7, 20, 34, 46, 58]; // medal points needed to open each world (bronze 1, silver 2, gold 3, record 4)
// a sensible setup for a level: what the "Suggest a setup" button does
export function suggest(p, tr) {
  const c = { rays: 5, fov: 120, range: 45, senses: ['speed'], hidden: [6] }; const has = (s) => p.senses.includes(s), fits = () => powerOf(c) <= p.power;
  const attempt = (f, undo) => { f(); if (!fits()) undo(); };
  const jumps = !tr || tr.floor.some((v) => !v), ice = !tr || tr.ice.some((v) => v);
  for (const [s, ok] of [['drop', jumps], ['frost', ice], ['slide', true]]) if (ok && has(s)) attempt(() => c.senses.push(s), () => c.senses.pop());
  if (p.rays >= 7) attempt(() => { c.rays = 7; c.fov = Math.min(150, p.fov); }, () => { c.rays = 5; c.fov = 120; });
  if (p.range > 45) attempt(() => { c.range = 57.5; }, () => { c.range = 45; });
  if (has('lane')) attempt(() => c.senses.push('lane'), () => c.senses.pop());
  while (c.hidden[0] < Math.min(9, p.neurons) && powerOf(c) < p.power) c.hidden[0]++;
  return c;
}
// every world has its own car: records stay honest because nobody can buy or unlock more power
export const carOf = (ch) => spec(Math.min(4, ch * 0.8), Math.min(4, ch * 0.8));
export { clamp };
