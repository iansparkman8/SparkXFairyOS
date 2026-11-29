// Ara's sound design: original, synthesized live with WebAudio (no samples, no third-party audio).
let ctx = null, master = null, enabled = true;
export function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
export function out() { audioCtx(); return master; }
export function setSfx(on) { enabled = !!on; }
function tone({ f = 880, t = 0, d = 0.6, type = "sine", g = 0.12, a = 0.008, detune = 0, to = null }) {
  const c = audioCtx(); if (!c || !enabled) return;
  const now = c.currentTime + t;
  const o = c.createOscillator(), v = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, now); o.detune.value = detune;
  if (to) o.frequency.exponentialRampToValueAtTime(to, now + d);
  v.gain.setValueAtTime(0, now); v.gain.linearRampToValueAtTime(g, now + a);
  v.gain.exponentialRampToValueAtTime(0.0001, now + d);
  o.connect(v).connect(master); o.start(now); o.stop(now + d + 0.05);
}
// Glass chime when she answers: a soft pentatonic pair with a shimmer partial.
const PENTA = [1046.5, 1174.7, 1318.5, 1568, 1760];
export function chime() {
  const a = PENTA[Math.floor(Math.random() * PENTA.length)];
  tone({ f: a, d: 1.4, g: 0.06 }); tone({ f: a * 2.01, d: 0.9, g: 0.018 });
  tone({ f: a * 1.5, t: 0.09, d: 1.2, g: 0.04 });
}
// Small airy tick when you send.
export function tick() { tone({ f: 1900, d: 0.07, g: 0.03, type: "triangle", to: 1200 }); }
// Rising shimmer for entering / switching how she appears.
export function shimmer() {
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone({ f, t: i * 0.06, d: 1.1, g: 0.035, detune: (i % 2 ? 6 : -6) }));
}
// Low velvet thud for a refusal / room dim.
export function hush() { tone({ f: 180, d: 0.9, g: 0.08, to: 90 }); tone({ f: 360, d: 0.5, g: 0.02, to: 180 }); }
// Wooden door knock: filtered noise burst + body resonance.
export function knock(t = 0) {
  const c = audioCtx(); if (!c || !enabled) return;
  const now = c.currentTime + t;
  const len = Math.floor(c.sampleRate * 0.09), buf = c.createBuffer(1, len, c.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const n = c.createBufferSource(); n.buffer = buf;
  const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 420; bp.Q.value = 2.2;
  const v = c.createGain(); v.gain.value = 0.9;
  n.connect(bp).connect(v).connect(master); n.start(now);
  const o = c.createOscillator(), og = c.createGain(); o.frequency.setValueAtTime(150, now); o.frequency.exponentialRampToValueAtTime(80, now + 0.12);
  og.gain.setValueAtTime(0.35, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
  o.connect(og).connect(master); o.start(now); o.stop(now + 0.2);
}
// Door opening: soft swell of air and light.
export function swell() {
  const c = audioCtx(); if (!c || !enabled) return;
  const now = c.currentTime, len = c.sampleRate * 2.2, buf = c.createBuffer(1, len, c.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  const n = c.createBufferSource(); n.buffer = buf;
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(300, now); lp.frequency.exponentialRampToValueAtTime(3200, now + 1.6);
  const v = c.createGain(); v.gain.setValueAtTime(0, now); v.gain.linearRampToValueAtTime(0.09, now + 0.9); v.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
  n.connect(lp).connect(v).connect(master); n.start(now); n.stop(now + 2.3);
  shimmer();
}
