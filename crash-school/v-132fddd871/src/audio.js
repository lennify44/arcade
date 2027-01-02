// All sounds are made here: engine, tyres, crashes, chimes, the place around the track. No files.
// Levels measured with game-factory/crash-school/audio.sh: about -20 dB on average while driving, peaks under -1 dB.
let ac = null, out, eng, skid, wind, vol = 1, last = 0, air = null, kind = 0; const MASTER = 1.9;
const noiseBuf = () => { const b = ac.createBuffer(1, ac.sampleRate * 1.5, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }; let nb;
export function start() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C(); nb = noiseBuf(); out = ac.createGain(); out.gain.value = vol * MASTER; const cmp = ac.createDynamicsCompressor(); cmp.threshold.value = -12; cmp.knee.value = 8; cmp.ratio.value = 14; cmp.attack.value = 0.002; cmp.release.value = 0.16; const end = ac.createGain(); end.gain.value = 0.66; out.connect(cmp); cmp.connect(end); end.connect(ac.destination);
  const g = ac.createGain(), f = ac.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 600; f.Q.value = 2; const o = [['sawtooth', 1], ['square', 0.5], ['sawtooth', 1.503]].map(([t, k], i) => { const q = ac.createOscillator(), a = ac.createGain(); q.type = t; a.gain.value = [0.5, 0.36, 0.14][i]; q.connect(a); a.connect(f); q.start(); return [q, k]; }); f.connect(g); g.connect(out); eng = { g, f, o };
  const loop = (type, fr, q) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), a = ac.createGain(); s.buffer = nb; s.loop = true; b.type = type; b.frequency.value = fr; b.Q.value = q; a.gain.value = 0; s.connect(b); b.connect(a); a.connect(out); s.start(); return { a, b }; }; skid = loop('bandpass', 1900, 5); wind = loop('lowpass', 420, 0.4); place(kind);
}
/* the place: crowd, sea, wind or the hum of a city, always far behind the engine */
const PLACE = [
  { n: [['bandpass', 520, 0.7, 0.05, 0.23, 0.35], ['bandpass', 1250, 1.1, 0.022, 0.37, 0.5]] }, // stadium: a full house murmuring
  { n: [['lowpass', 420, 0.3, 0.05, 0.11, 0.75], ['highpass', 2600, 0.3, 0.006, 0.11, 0.9]] }, // bay: waves
  { n: [['bandpass', 640, 2.6, 0.05, 0.13, 0.6], ['bandpass', 1500, 5, 0.012, 0.21, 0.8]] }, // glacier: thin wind
  { n: [['lowpass', 190, 0.6, 0.07, 0.17, 0.3]], t: [[55, 0.012], [82.6, 0.008], [165.4, 0.003]] }, // city at night
  { n: [['bandpass', 380, 1.4, 0.055, 0.09, 0.6], ['highpass', 3200, 0.3, 0.004, 0.16, 0.8]] }, // clouds: open air
  { n: [['lowpass', 260, 0.5, 0.035, 0.07, 0.4]], t: [[65.4, 0.012], [98.3, 0.009], [196.4, 0.004]] }, // very high up
];
export function place(k) {
  kind = k; if (!ac || (air && air.k === k)) return; const t = ac.currentTime; if (air) { const o = air; o.g.gain.setTargetAtTime(0, t, 0.35); setTimeout(() => { for (const s of o.s) s.stop(); o.g.disconnect(); }, 2200); } const g = ac.createGain(), s = []; g.gain.value = 0; g.gain.setTargetAtTime(1, t + 0.2, 0.9); g.connect(out); const P = PLACE[k] || PLACE[0];
  for (const [type, f, q, v, sp, dep] of P.n) { const n = ac.createBufferSource(), b = ac.createBiquadFilter(), a = ac.createGain(), l = ac.createOscillator(), lg = ac.createGain(); n.buffer = nb; n.loop = true; n.playbackRate.value = 0.86 + Math.random() * 0.2; b.type = type; b.frequency.value = f; b.Q.value = q; a.gain.value = v * (1 - dep / 2); l.frequency.value = sp; lg.gain.value = v * dep / 2; l.connect(lg); lg.connect(a.gain); n.connect(b); b.connect(a); a.connect(g); n.start(t, Math.random()); l.start(); s.push(n, l); }
  for (const [f, v] of P.t || []) { const o = ac.createOscillator(), a = ac.createGain(); o.type = 'triangle'; o.frequency.value = f; a.gain.value = v; o.connect(a); a.connect(g); o.start(); s.push(o); } air = { k, g, s };
}
export const setVol = (v) => { vol = v; if (ac) out.gain.setTargetAtTime(v * MASTER, ac.currentTime, 0.05); };
export const hush = () => { if (ac && ac.state === 'running') ac.suspend(); }; export const wake = () => { if (ac && ac.state === 'suspended') ac.resume(); };
export function engine(v, gas, slip, air, level = 1) { // follow one car
  if (!ac || !vol) return; const t = ac.currentTime, gear = v < 9 ? v / 9 : v < 17 ? 0.45 + (v - 9) / 16 : v < 26 ? 0.5 + (v - 17) / 18 : 0.55 + (v - 26) / 26, hz = 46 + gear * 92; for (const [o, k] of eng.o) o.frequency.setTargetAtTime(hz * k * (air ? 1.25 : 1), t, 0.05); eng.f.frequency.setTargetAtTime(320 + gear * 900 + Math.max(0, gas) * 500, t, 0.06); eng.g.gain.setTargetAtTime(level * (0.045 + Math.max(0, gas) * 0.03), t, 0.08); skid.a.gain.setTargetAtTime(level * Math.min(0.09, slip * 0.12), t, 0.05); skid.b.frequency.setTargetAtTime(1500 + v * 24, t, 0.1); wind.a.gain.setTargetAtTime(level * Math.min(0.1, v * v * 0.00009), t, 0.2);
}
const tone = (f, t0, d, type = 'triangle', g = 0.16, f2 = 0) => { const o = ac.createOscillator(), a = ac.createGain(), t = ac.currentTime + t0; o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.008); a.gain.exponentialRampToValueAtTime(0.0008, t + d); o.connect(a); a.connect(out); o.start(t); o.stop(t + d + 0.02); };
const burst = (t0, d, fr, g, type = 'lowpass', q = 0.8) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), a = ac.createGain(), t = ac.currentTime + t0; s.buffer = nb; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(fr, t); b.frequency.exponentialRampToValueAtTime(Math.max(60, fr * 0.2), t + d); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0008, t + d); s.connect(b); b.connect(a); a.connect(out); s.start(t, Math.random()); s.stop(t + d); };
const cheer = (v = 1, d = 1.8) => { const t = ac.currentTime; for (const [f, q, g] of [[760, 0.9, 0.1], [1650, 1.4, 0.05]]) { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), a = ac.createGain(); s.buffer = nb; s.loop = true; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f * 0.8, t); b.frequency.linearRampToValueAtTime(f * 1.15, t + 0.35); a.gain.setValueAtTime(0.0008, t); a.gain.exponentialRampToValueAtTime(g * v, t + 0.22); a.gain.setTargetAtTime(0.0001, t + 0.5, d * 0.3); s.connect(b); b.connect(a); a.connect(out); s.start(t, Math.random()); s.stop(t + d + 1); } };
const on = () => ac && ac.state === 'running' && vol > 0;
export const sfx = {
  crash(v = 1) { if (!on() || ac.currentTime - last < 0.05) return; last = ac.currentTime; const p = 0.9 + Math.random() * 0.25; burst(0, 0.22 + v * 0.16, 1700 * p, 0.2 * Math.min(1.3, v)); tone(95 * p, 0, 0.2, 'sine', 0.24 * v, 38); burst(0.07, 0.3, 4200 * p, 0.05 * v, 'highpass'); },
  click() { if (on()) { tone(620, 0, 0.05, 'square', 0.03); burst(0, 0.03, 2400, 0.05); } }, no() { if (on()) tone(170, 0, 0.14, 'square', 0.05, 120); },
  mark() { if (on()) { tone(587, 0, 0.16, 'triangle', 0.1); tone(880, 0.08, 0.22, 'triangle', 0.1); } },
  finish() { if (on()) [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.085, 0.34, 'triangle', 0.13)); if (on()) cheer(1); }, cheer(v) { if (on()) cheer(v); },
  medal(m) { if (on()) { cheer(0.7 + m * 0.2, 1.4 + m * 0.4); burst(0, 0.08, 900, 0.22); tone(130, 0, 0.16, 'sine', 0.24, 70); [392, 494, 587, 784, 988].slice(0, m + 1).forEach((f, i) => { tone(f, 0.12 + i * 0.09, 0.5, 'triangle', 0.12); tone(f * 2, 0.12 + i * 0.09, 0.3, 'sine', 0.04); }); } },
  level() { if (on()) [294, 370, 440, 587, 740].forEach((f, i) => { tone(f, i * 0.07, 0.5, 'sawtooth', 0.045); tone(f, i * 0.07, 0.5, 'triangle', 0.1); }); },
  best() { if (on()) { tone(784, 0, 0.14, 'triangle', 0.08); tone(1175, 0.07, 0.2, 'triangle', 0.08); } }, light(g) { if (on()) tone(g ? 880 : 440, 0, g ? 0.5 : 0.2, 'square', 0.06); },
  dusk() { if (on()) { tone(330, 0, 1.4, 'sine', 0.09, 165); tone(247, 0.2, 1.4, 'sine', 0.07, 123); } }, dawn() { if (on()) [262, 330, 392, 523].forEach((f, i) => tone(f, i * 0.16, 0.8, 'sine', 0.08)); }, tick(u = 0) { if (on()) tone(500 + u * 900, 0, 0.03, 'triangle', 0.025); },
};
