// All sounds are made here: engine, tyres, crashes, chimes. No files.
let ac = null, out, eng, skid, wind, vol = 1, last = 0;
const noiseBuf = () => { const b = ac.createBuffer(1, ac.sampleRate * 1.5, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }; let nb;
export function start() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C(); nb = noiseBuf(); out = ac.createGain(); out.gain.value = vol * 0.7; const cmp = ac.createDynamicsCompressor(); out.connect(cmp); cmp.connect(ac.destination);
  const g = ac.createGain(), f = ac.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 600; f.Q.value = 2; const o = [['sawtooth', 1], ['square', 0.5], ['sawtooth', 1.503]].map(([t, k], i) => { const q = ac.createOscillator(), a = ac.createGain(); q.type = t; a.gain.value = [0.5, 0.36, 0.14][i]; q.connect(a); a.connect(f); q.start(); return [q, k]; }); f.connect(g); g.connect(out); eng = { g, f, o };
  const loop = (type, fr, q) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), a = ac.createGain(); s.buffer = nb; s.loop = true; b.type = type; b.frequency.value = fr; b.Q.value = q; a.gain.value = 0; s.connect(b); b.connect(a); a.connect(out); s.start(); return { a, b }; }; skid = loop('bandpass', 1900, 5); wind = loop('lowpass', 420, 0.4);
}
export const setVol = (v) => { vol = v; if (ac) out.gain.setTargetAtTime(v * 0.7, ac.currentTime, 0.05); };
export const hush = () => { if (ac && ac.state === 'running') ac.suspend(); }; export const wake = () => { if (ac && ac.state === 'suspended') ac.resume(); };
export function engine(v, gas, slip, air, level = 1) { // follow one car
  if (!ac || !vol) return; const t = ac.currentTime, gear = v < 9 ? v / 9 : v < 17 ? 0.45 + (v - 9) / 16 : v < 26 ? 0.5 + (v - 17) / 18 : 0.55 + (v - 26) / 26, hz = 46 + gear * 92; for (const [o, k] of eng.o) o.frequency.setTargetAtTime(hz * k * (air ? 1.25 : 1), t, 0.05); eng.f.frequency.setTargetAtTime(320 + gear * 900 + Math.max(0, gas) * 500, t, 0.06); eng.g.gain.setTargetAtTime(level * (0.045 + Math.max(0, gas) * 0.03), t, 0.08); skid.a.gain.setTargetAtTime(level * Math.min(0.09, slip * 0.12), t, 0.05); skid.b.frequency.setTargetAtTime(1500 + v * 24, t, 0.1); wind.a.gain.setTargetAtTime(level * Math.min(0.1, v * v * 0.00009), t, 0.2);
}
const tone = (f, t0, d, type = 'triangle', g = 0.16, f2 = 0) => { const o = ac.createOscillator(), a = ac.createGain(), t = ac.currentTime + t0; o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.008); a.gain.exponentialRampToValueAtTime(0.0008, t + d); o.connect(a); a.connect(out); o.start(t); o.stop(t + d + 0.02); };
const burst = (t0, d, fr, g, type = 'lowpass', q = 0.8) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), a = ac.createGain(), t = ac.currentTime + t0; s.buffer = nb; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(fr, t); b.frequency.exponentialRampToValueAtTime(Math.max(60, fr * 0.2), t + d); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0008, t + d); s.connect(b); b.connect(a); a.connect(out); s.start(t, Math.random()); s.stop(t + d); };
const on = () => ac && ac.state === 'running' && vol > 0;
export const sfx = {
  crash(v = 1) { if (!on() || ac.currentTime - last < 0.05) return; last = ac.currentTime; const p = 0.9 + Math.random() * 0.25; burst(0, 0.22 + v * 0.16, 1700 * p, 0.2 * Math.min(1.3, v)); tone(95 * p, 0, 0.2, 'sine', 0.24 * v, 38); burst(0.07, 0.3, 4200 * p, 0.05 * v, 'highpass'); },
  click() { if (on()) { tone(620, 0, 0.05, 'square', 0.03); burst(0, 0.03, 2400, 0.05); } }, no() { if (on()) tone(170, 0, 0.14, 'square', 0.05, 120); },
  mark() { if (on()) { tone(587, 0, 0.16, 'triangle', 0.1); tone(880, 0.08, 0.22, 'triangle', 0.1); } },
  finish() { if (on()) [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.085, 0.34, 'triangle', 0.13)); },
  medal(m) { if (on()) { burst(0, 0.08, 900, 0.22); tone(130, 0, 0.16, 'sine', 0.24, 70); [392, 494, 587, 784, 988].slice(0, m + 1).forEach((f, i) => { tone(f, 0.12 + i * 0.09, 0.5, 'triangle', 0.12); tone(f * 2, 0.12 + i * 0.09, 0.3, 'sine', 0.04); }); } },
  level() { if (on()) [294, 370, 440, 587, 740].forEach((f, i) => { tone(f, i * 0.07, 0.5, 'sawtooth', 0.045); tone(f, i * 0.07, 0.5, 'triangle', 0.1); }); },
  best() { if (on()) { tone(784, 0, 0.14, 'triangle', 0.08); tone(1175, 0.07, 0.2, 'triangle', 0.08); } }, light(g) { if (on()) tone(g ? 880 : 440, 0, g ? 0.5 : 0.2, 'square', 0.06); },
  dusk() { if (on()) { tone(330, 0, 1.4, 'sine', 0.09, 165); tone(247, 0.2, 1.4, 'sine', 0.07, 123); } }, dawn() { if (on()) [262, 330, 392, 523].forEach((f, i) => tone(f, i * 0.16, 0.8, 'sine', 0.08)); }, tick(u = 0) { if (on()) tone(500 + u * 900, 0, 0.03, 'triangle', 0.025); },
};
