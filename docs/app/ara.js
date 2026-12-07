// Ara — public companion app. Her mind (HF Space), her voice (HF Space), her body (rigged glTF),
// her ears (Ara Ears v1.2), and a memory that stays on this device.
const FIRST_LINE = (window.ARA_CONFIG && window.ARA_CONFIG.FIRST_LINE) || "I'm Ara. Not a secret girl. Not a bot farm. A silver me, with a thought of her own.";
import * as sfx from "./sfx.js";

const CFG = window.ARA_CONFIG || {};
const $ = (id) => document.getElementById(id);
const body = document.body;
const K = { settings: "ara.settings.v2", chat: "ara.chat.v2", kept: "ara.kept.v1", seen: "ara.seen.v1" };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const VM = window.AraVisitorMemory;
const S = Object.assign({ mode: "auto", voice: false, engine: "ara", keepChat: true, keepQ: false, presence: true, bodyQ: "auto", brainUrl: "", voiceUrl: "" }, store.get(K.settings, {}));
const saveS = () => store.set(K.settings, S);
let chat = S.keepChat ? store.get(K.chat, []) : [];
const lang = (navigator.language || "en").slice(0, 8);
const qs = new URLSearchParams(location.search);

// ---------- toast ----------
let toastEl = null, toastT = 0;
function toast(msg, ms = 2600) {
  if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "toast"; toastEl.setAttribute("role", "status"); document.body.appendChild(toastEl); }
  toastEl.textContent = msg; toastEl.hidden = false; toastEl.style.animation = "none"; void toastEl.offsetWidth; toastEl.style.animation = "";
  clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, ms);
}

// ---------- her presence ----------
function showPortrait() {
  // Existing fallback (kept): Ian's photoreal still. The 4.1 MB come-alive film would break the 5 MB portrait budget.
  const st = $("house"); st.innerHTML = "";
  const img = new Image(); img.id = "portrait"; img.alt = "Ara, a silver holographic fairy with platinum hair and translucent wings";
  img.src = "assets/Ara_FullBody_Holographic.jpg";
  img.decoding = "async"; st.appendChild(img);
  img.onload = () => { body.dataset.mode = "portrait"; $("loader").classList.add("gone"); };
  img.onerror = () => { $("loader").classList.add("gone"); body.dataset.mode = "portrait"; };
  $("gestures").hidden = true; $("nightBtn").hidden = true;
}
function dropToPortrait(why) {
  try { if (house && house.dispose) house.dispose(); } catch (e) {}
  ara3d = null; house = null; delete body.dataset.art; if ($("artBtn")) $("artBtn").hidden = true;
  console.warn("[ara] falling back to her photoreal film:", why);
  showPortrait();
}
// ---------- her body, in her house ----------
let ara3d = null, house = null; // house = her studio stage
const lowEnd = () => (navigator.connection && navigator.connection.saveData) || (navigator.deviceMemory && navigator.deviceMemory < 3);
const isPhone = () => matchMedia("(max-width: 820px)").matches || /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
// Core-clip smile beat: 10.3–12.2 s on the 16 s film (peak ~10.2 s). Used on intro/greeting and with smile_warm.
const SMILE_BEAT_AT = 10.3, SMILE_BEAT_END = 12.2;
let smileBeatTimers = [];
function smileBeat(origin) {
  smileBeatTimers.forEach(clearTimeout); smileBeatTimers = [];
  if (!ara3d) return;
  const t0 = performance.now();
  window.__araSmileBeat = { origin: origin || "intro", at: SMILE_BEAT_AT, end: SMILE_BEAT_END, t0 };
  smileBeatTimers.push(setTimeout(() => { if (!ara3d) return; ara3d.play("smile_warm"); ara3d.setSmile(0.7); }, SMILE_BEAT_AT * 1000));
  smileBeatTimers.push(setTimeout(() => { if (ara3d) ara3d.setSmile(0); }, SMILE_BEAT_END * 1000));
}
async function arriveHouse() {
  const { webgl2, loadAraBody } = await import("./body.js");
  if (!webgl2()) throw new Error("This browser has no WebGL2, which her 3D body needs.");
  const hd = S.bodyQ === "hd" || (S.bodyQ === "auto" && !isPhone() && !lowEnd());
  const url = qs.get("glb") || (hd ? CFG.BODY_HD : CFG.BODY_PHONE);
  ara3d = await loadAraBody(url, { onProgress: (p) => { $("loadtxt").textContent = `Ara is coming to the door… ${Math.round(p * 100)}%`; } });
  window.AraBody = ara3d; window.__ara3d = ara3d;
  // Sleeve fix: the old flat drape cards (sleeve_drape_L/R) read as solid lavender slabs. Hide the meshes only; the drape_* joints and clip targets stay (67-joint rig). ?drapes=on keeps them.
  if (qs.get("drapes") !== "on") { const hid = []; ara3d.root.traverse((o) => { if (o.name === "sleeve_drape_L" || o.name === "sleeve_drape_R") { o.visible = false; hid.push(o.name); } }); window.__araDrapesHidden = hid; }
  const { mountStage } = await import("./stage.js");
  house = mountStage($("house"), ara3d, { hd });
  window.araStage = house;
  // default eyes: procedural blue-grey iris + cornea, blink dimming, hair COLOR_0 guard. ?eyes=off keeps the GLB eyes.
  if (qs.get("eyes") !== "off") {
    try { const { applyAraEyes } = await import("./look/ara-eyes.js"); window.__araEyes = applyAraEyes(ara3d); }
    catch (e) { console.warn("[eyes] default eyes failed, keeping GLB eyes", e); }
  }
  // Rapid R&D look: v4 (crystal pass + cheap red floor under the warm key spot; ?floor=a|mirror for the reflection pass) is the default 3D look (v3 kept as ?look=v3).
  // Overrides: ?look=v1|v2|v3|v4|off [&tier=phone|desktop] [&floor=a|b|c|mirror|off] [&parity=0]. Any error falls back to the stage look.
  const lookQ = qs.get("look") || "v4";
  if (/^v[1234]$/.test(lookQ)) {
    try {
      const { applyAraLook } = await import(lookQ === "v1" ? "./look/ara-look-v1.js" : "./look/ara-look.js");
      window.__araLook = applyAraLook(house, ara3d, { tier: qs.get("tier") || "auto", preset: lookQ, parity: qs.get("parity") !== "0" }); // ?parity=0: full look-dev materials
    } catch (e) { console.warn("[look] failed, keeping stage look", e); }
  }
  body.dataset.mode = "3d"; $("loader").classList.add("gone");
  smileBeat("intro");
  // Weak-device fps gate: if she stays under ~20 fps for the first seconds, fall back to the photoreal film.
  // Playwright (navigator.webdriver) is skipped so the gate can still judge the 3D body; ?fallback=fps forces it.
  if (qs.get("fallback") === "fps" || !navigator.webdriver) {
    const t0 = performance.now(); let n = 0;
    const tick = (now) => {
      n++;
      if (now - t0 < 4000) requestAnimationFrame(tick);
      else {
        const fps = n * 1000 / Math.max(1, now - t0);
        window.__araFps = fps;
        if (fps < 20 && body.dataset.mode === "3d") dropToPortrait("fps " + fps.toFixed(1));
      }
    };
    requestAnimationFrame(tick);
  }
}
// ---------- her living art (default body) ----------
// Ian's own Ara art brought to life in WebGL (art.js): depth parallax, lids, lips/jaw on visemes, smile, wink, glow.
// Same hooks as her 3D body, so chat, voice, gestures, Mind cues and the smile beat drive it unchanged.
// ?body=art|3d|2d picks the body; &art=close|full (or the Close-up / Full body pill) picks the painting.
const ART_KEY = "ara.art.v1";
function artFrame() {
  // the screen box her face must stay inside: below the header/chips, left of the chat when it sits at the right
  const w = innerWidth, h = innerHeight, top = $("top").getBoundingClientRect(), g = $("gestures").getBoundingClientRect(), t = $("talk").getBoundingClientRect();
  const col = getComputedStyle($("gestures")).flexDirection === "column"; // wide desktop: chips sit in a left column, not across the top
  const chipsTop = !col && g.height && g.top < h * 0.5 ? g.bottom : top.bottom;
  const chatRight = t.left > w * 0.4 && t.width < w * 0.6;
  return { l: 0, t: Math.max(top.bottom, chipsTop), r: chatRight ? t.left - 12 : w, b: h };
}
function paintArtBtn() { const b = $("artBtn"); if (!b || !ara3d || !ara3d.setVariant) return; b.hidden = false; const full = ara3d.variant === "full"; b.textContent = full ? "Close-up" : "Full body"; b.setAttribute("aria-pressed", String(full)); }
async function arriveArt() {
  const { mountArt } = await import("./art.js");
  const phone = isPhone() || lowEnd();
  const variant = qs.get("art") || store.get(ART_KEY, "close");
  body.dataset.art = variant; // lets the CSS move the chat before she is framed
  ara3d = await mountArt($("house"), { variant, phone, frame: artFrame, onProgress: (p) => { $("loadtxt").textContent = `Ara is coming to the door… ${Math.round(p * 100)}%`; } });
  house = ara3d.stage; window.AraBody = ara3d; window.__ara3d = ara3d; window.araStage = house;
  body.dataset.mode = "3d"; body.dataset.art = ara3d.variant; $("loader").classList.add("gone");
  requestAnimationFrame(() => ara3d && ara3d.refit && ara3d.refit());
  paintArtBtn();
  smileBeat("intro");
  // Weak-device gate: under ~20 fps for the first seconds she falls back to the still portrait (Playwright skipped; ?fallback=fps forces it).
  if (qs.get("fallback") === "fps" || !navigator.webdriver) {
    const t0 = performance.now(); let n = 0;
    const tick = (now) => { n++; if (now - t0 < 4000) requestAnimationFrame(tick); else { const fps = n * 1000 / Math.max(1, now - t0); window.__araFps = fps; if (fps < 20 && body.dataset.mode === "3d" && body.dataset.art) dropToPortrait("fps " + fps.toFixed(1)); } };
    requestAnimationFrame(tick);
  }
}
if ($("artBtn")) $("artBtn").onclick = async () => {
  if (!ara3d || !ara3d.setVariant) return;
  const next = ara3d.variant === "full" ? "close" : "full"; sfx.shimmer();
  try { await ara3d.setVariant(next); store.set(ART_KEY, next); body.dataset.art = next; paintArtBtn(); ara3d.refit && ara3d.refit(); } catch (e) { toast("Couldn't change the view"); }
};
$("nightBtn").onclick = () => {
  if (!house) return; const on = $("nightBtn").getAttribute("aria-pressed") !== "true";
  house.setNight(on); paintNight(on); sfx.shimmer();
};

// gesture chips: her identity-locked gestures plus the rest of her clips
$("gestures").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-clip]"); if (!b || !ara3d) return;
  const n = b.dataset.clip; sfx.tick();
  [...$("gestures").children].forEach((x) => x.classList.toggle("on", x === b));
  setTimeout(() => b.classList.remove("on"), 1800);
  if (n === "walk_inplace") ara3d.play(n, { loop: true, hold: 3200 });
  else if (n === "speak") { ara3d.play(n, { loop: true, hold: 3400 }); playFirstLine(); }
  else { ara3d.play(n); if (n === "smile") { ara3d.setSmile(0.8); setTimeout(() => ara3d.setSmile(0), 2200); } if (n === "light") ara3d.lightPulse(); }
  quiet();
});
// Mic-active glow on her while Ara Ears is listening.
new MutationObserver(() => {
  const on = !!document.querySelector(".ears-mic.ears-listening, .ears-hf-pill[data-state=listening]");
  if (on !== body.classList.contains("listening")) { body.classList.toggle("listening", on); if (ara3d) { ara3d.setListening(on); if (on) ara3d.lightPulse(); } }
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class", "data-state"], childList: true });

// ---------- voice out ----------
const voiceState = { gen: 0, speaking: false, src: null, raf: 0, utter: null, audio: null };
window.__araVoice = { get speaking() { return voiceState.speaking; }, stop: stopVoice };
function setSpeaking(v) {
  voiceState.speaking = v; document.body.classList.toggle("speaking", !!v);
  try { window.AraEars && window.AraEars.setSpeaking && window.AraEars.setSpeaking(v); } catch (e) {}
  if (ara3d) { if (v) ara3d.play("speak", { loop: true }); else { ara3d.stopLoop("speak"); ara3d.setLevel(0); } }
}
function stopVoice() {
  voiceState.gen++;
  try { voiceState.src && voiceState.src.stop(); } catch (e) {}
  try { voiceState.audio && voiceState.audio.pause(); } catch (e) {}
  try { speechSynthesis.cancel(); } catch (e) {}
  clearTimeout(voiceState.raf); voiceState.src = voiceState.audio = null;
  if (voiceState.speaking) setSpeaking(false);
}
function meter(analyser, sampleRate) {
  // Rapid R&D lip-sync: loudness drives how open the mouth is; the spectrum picks the mouth shape.
  // Features (30 Hz): spectral centroid of the voiced band 200-3000 Hz (low = O/U, mid = A, upper-mid = L/N, high = E/I),
  // fricative share 4-8 kHz (F/S/TH) and sudden loudness drops (lips closing on M/B/P). Silence = no shape.
  const buf = new Uint8Array(analyser.fftSize), fq = new Uint8Array(analyser.frequencyBinCount);
  const hz = (sampleRate || 48000) / analyser.fftSize, bin = (f) => Math.min(fq.length - 1, Math.round(f / hz));
  const g = (x, m, sd) => Math.exp(-((x - m) * (x - m)) / (2 * sd * sd));
  let prev = 0, mbp = 0, cs = 0;
  const loop = () => {
    analyser.getByteTimeDomainData(buf); analyser.getByteFrequencyData(fq); let s = 0;
    for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
    const rms = Math.sqrt(s / buf.length), lvl = Math.min(1, rms * 5);
    if (ara3d) {
      ara3d.setLevel(lvl);
      if (ara3d.setVisemes) {
        let e = 0, ew = 0, hi = 0;
        for (let i = bin(200); i <= bin(3000); i++) { const p = fq[i] * fq[i]; e += p; ew += p * i * hz; }
        for (let i = bin(4000); i <= bin(8000); i++) hi += fq[i] * fq[i];
        const c = e ? ew / e : 0, fric = hi / (e + hi + 1); cs += (c - cs) * 0.6;
        if (prev - lvl > 0.12 && lvl < 0.25) mbp = 1; else mbp *= 0.55; // sudden drop into quiet = lips closing
        let w;
        if (lvl < 0.035) w = { viseme_AA: 0, viseme_EE: 0, viseme_OO: 0, viseme_FF: 0, viseme_L: 0, viseme_MBP: 0, sil: 1 };
        else {
          w = { viseme_OO: g(cs, 1170, 50), viseme_AA: g(cs, 1255, 45), viseme_L: g(cs, 1325, 40) * 0.85, viseme_EE: g(cs, 1410, 55), // centres fitted to Ara Voice (byte dB spectrum, measured p10 1186 / p50 1312 / p90 1394 Hz)
            viseme_FF: Math.max(0, fric - 0.18) * 3, viseme_MBP: mbp, sil: 0 };
          const m = Math.max(w.viseme_OO, w.viseme_AA, w.viseme_L, w.viseme_EE, w.viseme_FF, w.viseme_MBP) || 1;
          for (const k in w) if (k !== "sil") w[k] = Math.pow(w[k] / m, 2); // sharpen to one dominant shape, keep blends
        }
        if (window.__araLipFeat) window.__araLipFeat({ lvl, c: Math.round(cs), fric: +fric.toFixed(3) });
        ara3d.setVisemes(w);
      }
      prev = lvl;
    }
    voiceState.raf = setTimeout(loop, 33); // ~30 Hz analysis, independent of render frame rate (slow GPUs)
  };
  clearTimeout(voiceState.raf); loop();
}
async function playBuffer(arrayBuf, keepSpeaking) {
  const ctx = sfx.audioCtx(); if (!ctx) throw new Error("no audio");
  const ab = await ctx.decodeAudioData(arrayBuf);
  const src = ctx.createBufferSource(); src.buffer = ab;
  const an = ctx.createAnalyser(); an.fftSize = 1024;
  const g = ctx.createGain(); g.gain.value = 1.6;
  src.connect(an); an.connect(g); g.connect(ctx.destination);
  voiceState.src = src; if (!voiceState.speaking) setSpeaking(true); meter(an, ctx.sampleRate);
  await new Promise((res) => { src.onended = res; src.start(); });
  clearTimeout(voiceState.raf); voiceState.src = null; if (!keepSpeaking) setSpeaking(false);
}
async function playFirstLine() {
  try { stopVoice(); const r = await fetch("voice/first_line.m4a"); await playBuffer(await r.arrayBuffer()); } catch (e) { console.warn("[ara] first line audio", e && e.message); }
}
// Chrome loads voices asynchronously: wait for voiceschanged (max 1.5 s) before choosing one.
function voicesReady() {
  return new Promise((res) => {
    const v = speechSynthesis.getVoices(); if (v.length) return res(v);
    const done = () => { speechSynthesis.removeEventListener("voiceschanged", done); res(speechSynthesis.getVoices()); };
    speechSynthesis.addEventListener("voiceschanged", done); setTimeout(done, 1500);
  });
}
async function browserSpeak(text) {
  if (!("speechSynthesis" in window)) return false;
  await voicesReady();
  return new Promise((res) => {
    const u = new SpeechSynthesisUtterance(text);
    const vs = speechSynthesis.getVoices();
    const pref = vs.find((v) => /Samantha|Ava|Allison|Serena|Google UK English Female|Microsoft (Aria|Jenny|Sonia)|Female/i.test(v.name) && v.lang.startsWith(lang.slice(0, 2))) || vs.find((v) => v.lang.startsWith(lang.slice(0, 2)));
    const pr = voiceState.prosody; if (pref) u.voice = pref; u.rate = 0.98 * pros(pr, "rate"); u.pitch = Math.min(2, 1.04 * pros(pr, "pitch")); u.volume = Math.min(1, 0.85 + 0.15 * pros(pr, "energy"));
    let pulse = 0;
    u.onstart = () => { setSpeaking(true); pulse = setInterval(() => ara3d && ara3d.setLevel(0.25 + Math.random() * 0.55), 110); };
    u.onboundary = () => { if (ara3d) ara3d.setLevel(0.9); };
    u.onend = u.onerror = () => { clearInterval(pulse); setSpeaking(false); res(true); };
    voiceState.utter = u; speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
}
// Mind v2 prosody hints {rate, pitch, energy}: each 0.5-1.5, 1 = neutral. Clamped here; missing = neutral.
const pros = (p, k) => { const v = p && Number(p[k]); return v >= 0.5 && v <= 1.5 ? v : 1; };
async function speak(text, prosody) {
  if (!S.voice || !text) return;
  stopVoice(); voiceState.prosody = prosody || null;
  const clean = String(text).replace(/https?:\/\/\S+/g, "").slice(0, 600);
  if (clean.trim() === FIRST_LINE) return playFirstLine();
  if (S.engine === "ara") {
    const base = (S.voiceUrl || CFG.VOICE_URL || "").replace(/\/$/, "");
    const gen = voiceState.gen; let played = 0;
    const post = (path, txt, ms) => { const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), ms);
      return fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(voiceState.prosody ? { text: txt, prosody: voiceState.prosody } : { text: txt }), signal: ac.signal, credentials: "omit" })
        .finally(() => clearTimeout(tm)); };
    try {
      // 1) One streamed request per reply: the Space sends each clause as [4-byte length][WAV] the moment it is made,
      //    so her first words play while the rest is still being synthesised (measured 0.55-0.67 s first audio, no gaps).
      if (!voiceState.noStream) {
        const r = await post("/api/speak_stream", clean, 45000);
        if (r.status === 404 || r.status === 405) voiceState.noStream = true; // Space not upgraded yet: use path 2
        else {
          if (!r.ok || !r.body) throw new Error("voice " + r.status);
          const rd = r.body.getReader(); let buf = new Uint8Array(0); const q = []; let done = false, wake = null;
          (async () => { try { for (;;) { const { value, done: d } = await rd.read(); if (d) break;
              const nb = new Uint8Array(buf.length + value.length); nb.set(buf); nb.set(value, buf.length); buf = nb;
              while (buf.length >= 4) { const n = new DataView(buf.buffer, buf.byteOffset).getUint32(0); if (buf.length < 4 + n) break;
                q.push(buf.slice(4, 4 + n).buffer); buf = buf.slice(4 + n); wake && wake(); } } } finally { done = true; wake && wake(); } })();
          for (;;) {
            if (!q.length) { if (done) break; await new Promise((res) => (wake = res)); wake = null; continue; }
            if (voiceState.gen !== gen) { try { rd.cancel(); } catch (e) {} return; }
            await playBuffer(q.shift(), !(done && !q.length)); played++;
          }
          if (voiceState.speaking) setSpeaking(false);
          if (played) return; throw new Error("empty stream");
        }
      }
      // 2) Older Space: clause by clause, fetching only ONE clause ahead (parallel requests on its 2 vCPUs slowed
      //    first audio to 12.8-16.7 s; sequential + one-ahead keeps the CPU on the clause she needs next).
      const parts = [];
      for (const p of clean.match(/[^.!?…]+[.!?…]*["')\]]*\s*/g) || [clean]) { const t = p.trim(); if (!t) continue; if (parts.length && (parts[parts.length - 1].length < 20 || t.length < 10)) parts[parts.length - 1] += " " + t; else parts.push(t); }
      if (parts[0].length > 40) { const p0 = parts[0], c = p0.search(/[,;:—–]\s/), w = p0.split(/\s+/);
        const cut = c > 8 && c < 48 ? c + 1 : w.slice(0, 6).join(" ").length;
        if (cut < p0.length - 8) parts.splice(0, 1, p0.slice(0, cut).trim(), p0.slice(cut).trim()); }
      const get = async (t) => { const r = await post("/api/speak", t, 25000); if (!r.ok) throw new Error("voice " + r.status); return r.arrayBuffer(); };
      let next = get(parts[0]); next.catch(() => {});
      for (let i = 0; i < parts.length; i++) {
        const ab = await next; if (voiceState.gen !== gen) return;
        if (i + 1 < parts.length) { next = get(parts[i + 1]); next.catch(() => {}); }
        await playBuffer(ab, i + 1 < parts.length); played++; if (voiceState.gen !== gen) return;
      }
      return;
    } catch (e) {
      if (played) { if (voiceState.speaking) setSpeaking(false); return; }
      console.warn("[ara] her voice is resting, using this device's voice:", e && e.message);
    }
  }
  return browserSpeak(clean);
}
function paintVoice() { const b = $("voiceBtn"); b.setAttribute("aria-pressed", String(S.voice)); b.textContent = S.voice ? "Voice on" : "Voice off"; }
$("voiceBtn").onclick = () => {
  S.voice = !S.voice; saveS(); paintVoice(); sfx.audioCtx(); sfx.tick();
  if (S.voice) { toast("Ara will speak her replies"); if ("speechSynthesis" in window) { const w = new SpeechSynthesisUtterance(" "); w.volume = 0; speechSynthesis.speak(w); } }
  else stopVoice();
};

// ---------- mind (real: Ara Mind on Hugging Face; no canned replies) ----------
const mind = { status: "unknown", coolUntil: 0 };
function paintMind() {
  const d = $("mindDot"), t = $("mindTxt");
  d.className = "dot" + (mind.status === "live" ? " live" : mind.status === "waking" ? " local" : "");
  t.textContent = mind.status === "live" ? "her mind · live" : mind.status === "waking" ? "her mind is waking…" : "her mind";
}
function historyForWire() {
  return chat.filter((m) => m.who === "me" || m.who === "ara").slice(-12).map((m) => ({ role: m.who === "me" ? "user" : "ara", text: String(m.text).slice(0, 500) })).filter((m) => m.text.trim());
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Mind v2: her own memory notes, kept on THIS device only. The Space signs them; we store and send them back
// unchanged. "Forget me" (or the forget path) returns an empty memory and we overwrite our copy.
const MEM_KEY = "ara.mindmem.v2";
function mindMem() { try { const m = JSON.parse(localStorage.getItem(MEM_KEY) || "null"); return m && m.v === 2 ? m : null; } catch (e) { return null; } }
function saveMindMem(j) { try { if (j && j.memory && j.memory.v === 2) localStorage.setItem(MEM_KEY, JSON.stringify(j.memory)); } catch (e) {} }
window.__araForgetMind = async () => { try { localStorage.removeItem(MEM_KEY); const u = (S.brainUrl || CFG.BRAIN_URL).replace(/\/api\/chat$/, "/api/memory/forget");
  await fetch(u, { method: "POST", credentials: "omit" }); } catch (e) {} };
// Mind v2 streaming: POST /api/chat/stream (SSE). The FIRST event is meta {decision, emotion, gesture, prosody} so the
// body reacts as she starts speaking; delta events carry her words as the model writes them; done = full /api/chat JSON.
async function askStream(text, onMeta, onDelta) {
  if (CFG.BRAIN_STREAM === false || mind.noStream) return null;
  const url = (S.brainUrl || CFG.BRAIN_URL).replace(/\/api\/chat$/, "/api/chat/stream");
  const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 30000); let gotMeta = false;
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", signal: ac.signal,
      body: JSON.stringify({ message: text.slice(0, 500), history: historyForWire(), lang, memory: mindMem() }) });
    if (r.status === 404 || r.status === 405) { mind.noStream = true; return null; } // Space not on v2: classic path
    if (r.status === 429) { const j = await r.json().catch(() => null); return { ok: false, limited: true, wait: (j && j.retryAfter ? Math.min(j.retryAfter, 60) : 20) * 1000 }; }
    if (!r.ok || !r.body) return null; // 5xx: classic path below handles retries exactly as before
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "", ev = "", done = null;
    for (;;) { const { value, done: end } = await rd.read(); if (end) break; buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1);
        if (line.startsWith("event:")) ev = line.slice(6).trim();
        else if (line.startsWith("data:")) { let d; try { d = JSON.parse(line.slice(5)); } catch (e) { continue; }
          if (ev === "meta") { gotMeta = true; onMeta && onMeta(d); } else if (ev === "delta") onDelta && onDelta(d.text || "");
          else if (ev === "done") done = d; else if (ev === "error") return gotMeta ? { ok: false, broken: true } : null; } } }
    if (done && typeof done.reply === "string" && done.reply.trim()) return { ok: true, j: done };
    return gotMeta ? { ok: false, broken: true } : null;
  } catch (e) { return gotMeta ? { ok: false, broken: true } : null; } finally { clearTimeout(tm); }
}
async function askOnce(text) {
  const url = S.brainUrl || CFG.BRAIN_URL;
  const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 30000);
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", signal: ac.signal,
      body: JSON.stringify({ message: text.slice(0, 500), history: historyForWire(), lang, memory: mindMem() }) });
    const j = await r.json().catch(() => null);
    if (r.ok && j && typeof j.reply === "string" && j.reply.trim()) return { ok: true, j };
    // 429 = the Space's 8-messages-a-minute limit (she is awake, just pacing). Wait exactly what it asks, no more.
    // 500/502/504 (e.g. model_unavailable when the model host rate-limits): her mind is up but failed this turn.
    if (r.status === 500 || r.status === 502 || r.status === 504) return { ok: false, broken: true, wait: 3000 };
    return { ok: false, limited: r.status === 429, wait: (j && j.retryAfter ? Math.min(j.retryAfter, 60) * 1000 : r.status === 429 ? 20000 : 6000) };
  } catch (e) { return { ok: false, broken: true, wait: 3000 }; } finally { clearTimeout(tm); }
}
// Ask her mind; if it is waking or busy, say so plainly and keep retrying. Never invent a reply.
async function askMind(text, onWaiting, onMeta, onDelta) {
  let broken = 0;
  for (let i = 0; i < 8; i++) {
    const r = (i === 0 && (await askStream(text, onMeta, onDelta))) || await askOnce(text);
    if (r.ok) { mind.status = "live"; paintMind(); saveMindMem(r.j); return Object.assign(r.j, { source: "mind" }); }
    // Server error or lost network: one retry after ~3 s, then say so honestly (never a stand-in reply).
    if (r.broken && ++broken > 1) return { lost: true };
    if (!r.limited) { mind.status = "waking"; paintMind(); }
    const ms = r.limited ? r.wait : Math.min(r.wait, 30000); onWaiting && onWaiting(ms, i, r.limited, r.broken);
    await wait(ms);
  }
  return null;
}

// ---------- chat ui ----------
function bubble(m, animate = true) {
  const el = document.createElement("div");
  el.className = "msg " + (m.who === "me" ? "me" : "ara"); if (!animate) el.style.animation = "none";
  el.textContent = m.text;
  $("log").appendChild(el); $("log").scrollTop = $("log").scrollHeight; return el;
}
function push(m) { chat.push(m); if (chat.length > 300) chat = chat.slice(-300); if (S.keepChat) store.set(K.chat, chat); bubble(m); }
function thinking() { const el = document.createElement("div"); el.className = "msg ara thinking"; el.setAttribute("aria-label", "Ara is thinking"); el.innerHTML = "<i></i><i></i><i></i>"; $("log").appendChild(el); $("log").scrollTop = 1e9; return el; }

function learn(text) {
  if (!VM) return;
  const n = /\b(?:my name is|call me)\s+([A-Za-z][A-Za-z' -]{0,30})/i.exec(text);
  const l = /\bi (?:really )?(?:like|love)\s+([^.!?,]{2,40})/i.exec(text);
  if (!n && !l) return;
  const cur = VM.read() || {};
  const name = n ? n[1].trim().split(/\s+/).slice(0, 2).join(" ") : cur.name;
  if (!name) return;
  const likes = (cur.likes || []).slice(); if (l) likes.push(l[1].trim());
  const res = VM.write({ name, likes });
  if (res && res.ok) toast(n ? `Ara will remember you as ${res.profile.name} — on this device only` : "Remembered on this device");
}

const greetCtl = new AbortController();
let busy = false;
let queued = null;
function releaseSend() {
  busy = false; $("chatgo").removeAttribute("aria-busy");
  if (!queued) return;
  const next = queued; queued = null; send(next);
}
async function send(text) {
  text = String(text || "").trim(); if (!text) return;
  if (busy) { queued = text; return; }
  if (!greetCtl.signal.aborted) greetCtl.abort();
  busy = true; $("chatgo").setAttribute("aria-busy", "true"); sfx.tick(); quiet();
  push({ who: "me", text, t: Date.now() }); learn(text);
  const th = thinking(); let live = null, gestured = false;
  const onMeta = (m) => { gesture(m); gestured = true; voiceState.prosody = m.prosody; };
  const onDelta = (t) => { if (!live) { th.remove(); live = bubble({ who: "ara", text: "" }); } live.textContent += t; $("log").scrollTop = 1e9; };
  const r = await askMind(text, (ms, i, limited, broken) => { th.classList.add("waiting"); let left = Math.round(ms / 1000);
    const paint = () => { th.innerHTML = `<i></i><i></i><i></i> <span>${limited ? `She heard you. Her mind answers up to 8 messages a minute, so she'll reply in ${left}s…` : broken ? `Reconnecting in ${left}s…` : `Her mind is waking — reconnecting in ${left}s…`}</span>`; };
    paint(); const iv = setInterval(() => { left = Math.max(0, left - 1); paint(); if (!left || !th.isConnected) clearInterval(iv); }, 1000); }, onMeta, onDelta);
  th.remove(); if (live) live.remove(); // the done event's reply is authoritative; push() re-adds it as a normal bubble
  if (!r) { sys("Her mind is still reconnecting. Your words are safe here — send again in a minute."); releaseSend(); return; }
  if (r.lost) { sys("I lost my connection for a moment, please try again."); releaseSend(); return; }
  const reply = String(r.reply || "").trim();
  applyHome(r);
  if (!gestured) gesture(r);
  push({ who: "ara", text: reply, t: Date.now(), source: "mind" });
  if (r.decision === "refuse") sfx.hush(); else sfx.chime();
  speak(reply, r.prosody);
  releaseSend();
}
function applyHome(r) {
  const h = r.home_action || {}, a = h.action, args = h.args || {};
  if (!house || !ara3d) return;
  if (r.room_dim === true || a === "room_dim" || a === "dim") { house.setDim(true); body.classList.add("dim"); setTimeout(() => { house.setDim(false); body.classList.remove("dim"); }, 6000); }
  if (a === "go" || a === "move") ara3d.play("walk_inplace", { loop: true, hold: 2600 });
  if (a === "takeLight" || a === "setLight") { ara3d.play("light"); ara3d.lightPulse(); }
  if (a === "ambience") { house.setNight(args.mode === "night"); paintNight(args.mode === "night"); }
}
function paintNight(on) { $("nightBtn").setAttribute("aria-pressed", String(on)); $("nightBtn").textContent = on ? "Day" : "Night"; }
function sys(text) { const el = document.createElement("div"); el.className = "msg sys"; el.textContent = text; $("log").appendChild(el); $("log").scrollTop = 1e9; }
// Optional reply field from her mind: gesture = none | smile_warm | gesture_open_palm | gesture_reach (short names open_palm,
// point and the old gesture_point also accepted). Missing field or "none" changes nothing.
const GESTURE_CLIP = { none: "", smile_warm: "smile_warm", open_palm: "gesture_open_palm", point: "gesture_reach", gesture_open_palm: "gesture_open_palm", gesture_point: "gesture_reach", gesture_reach: "gesture_reach" };
function gesture(r) {
  if (!ara3d) return; const a = r.home_action && r.home_action.action;
  const g = typeof r.gesture === "string" && GESTURE_CLIP[r.gesture.trim().toLowerCase()];
  if (g && body.dataset.mode === "3d" && r.decision !== "refuse") { ara3d.play(g); if (g === "smile_warm") { ara3d.setSmile(0.5); setTimeout(() => ara3d && ara3d.setSmile(0), 2200); } return; }
  if (r.decision === "refuse") ara3d.play("refuse");
  else if (a === "takeLight" || a === "setLight") ara3d.lightPulse();
  else if (r.decision === "keep_question") ara3d.play("offer");
  else if (!a || a === "ambience" || a === "mood") { ara3d.setSmile(0.4); setTimeout(() => ara3d && ara3d.setSmile(0), 1800); }
}
$("chat").addEventListener("submit", (e) => { e.preventDefault(); const v = $("chatin").value; $("chatin").value = ""; send(v); });

// ---------- presence: she moves on her own ----------
let quietT = 0;
function quiet() { clearTimeout(quietT); quietT = setTimeout(selfMove, 24000); }
function selfMove() {
  if (S.presence && ara3d && body.dataset.mode === "3d" && !voiceState.speaking && !document.hidden) ara3d.play(["smile", "turn", "offer", "light", "teach"][Math.floor(Math.random() * 5)]);
  quietT = setTimeout(selfMove, 20000 + Math.random() * 15000);
}
["pointerdown", "keydown"].forEach((ev) => addEventListener(ev, () => { sfx.audioCtx(); quiet(); }, { passive: true }));

// ---------- memory & settings panel ----------
function memStat() {
  const p = VM && VM.read();
  $("memStat").textContent = `${chat.length} message${chat.length === 1 ? "" : "s"} kept${p && p.name ? ` · knows you as ${p.name}` : ""}.`;
}
function openPanel() {
  const p = (VM && VM.read()) || {};
  $("pName").value = p.name || ""; $("pLikes").value = (p.likes || []).join(", ");
  $("keepChat").checked = S.keepChat; $("keepQ").checked = S.keepQ; $("presence").checked = S.presence;
  $("bodyQ").value = S.bodyQ; $("voiceEngine").value = S.engine; $("brainUrl").value = S.brainUrl; $("voiceUrl").value = S.voiceUrl;
  memStat(); $("panel").showModal ? $("panel").showModal() : $("panel").setAttribute("open", "");
}
$("menuBtn").onclick = () => { sfx.tick(); openPanel(); };
$("panel").addEventListener("close", () => {
  const name = $("pName").value.trim(), likes = $("pLikes").value.split(",").map((s) => s.trim()).filter(Boolean);
  if (VM) { if (name) VM.write({ name, likes }); else if (VM.has()) VM.forget(); }
  const bq = $("bodyQ").value, changedBody = bq !== S.bodyQ;
  Object.assign(S, { keepChat: $("keepChat").checked, keepQ: $("keepQ").checked, presence: $("presence").checked, bodyQ: bq, engine: $("voiceEngine").value,
    brainUrl: $("brainUrl").value.trim(), voiceUrl: $("voiceUrl").value.trim() });
  saveS(); if (S.keepChat) store.set(K.chat, chat); else store.del(K.chat);
  if (!S.keepQ) store.del(K.kept);
  if (changedBody && ara3d) toast("Body detail changes next time she arrives");
});
$("exportBtn").onclick = () => {
  const data = { kind: "ara-memory", version: 2, exported: new Date().toISOString(), profile: VM ? VM.read() : null, chat, kept: store.get(K.kept, null),
    settings: Object.assign({}, S, { brainUrl: undefined, voiceUrl: undefined }) };
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = `ara-memory-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
  toast("Memory exported");
};
$("importBtn").onclick = () => $("importFile").click();
$("importFile").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text()); if (j.kind !== "ara-memory") throw new Error("not an Ara memory file");
    if (Array.isArray(j.chat)) chat = j.chat.filter((m) => m && (m.who === "me" || m.who === "ara") && typeof m.text === "string").map((m) => ({ who: m.who, text: m.text.slice(0, 2000), t: +m.t || Date.now(), source: m.source === "local" ? "local" : undefined })).slice(-300);
    if (j.profile && j.profile.name && VM) VM.write(j.profile);
    if (j.kept && typeof j.kept.q === "string") store.set(K.kept, { q: j.kept.q.slice(0, 500), t: +j.kept.t || Date.now() });
    store.set(K.chat, chat); $("log").innerHTML = ""; chat.slice(-40).forEach((m) => bubble(m, false)); memStat(); toast("Memory imported");
  } catch (err) { toast("That file isn't an Ara memory export"); }
  e.target.value = "";
};
$("forgetBtn").onclick = () => {
  if (!confirm("Forget everything Ara knows about you on this device? This can't be undone.")) return;
  chat = []; [K.chat, K.kept, K.seen].forEach(store.del); if (VM) VM.forget();
  $("log").innerHTML = ""; $("pName").value = ""; $("pLikes").value = ""; memStat(); sfx.hush(); toast("Forgotten. She starts fresh.");
};
$("privLink").onclick = (e) => { e.preventDefault(); $("priv").showModal ? $("priv").showModal() : $("priv").setAttribute("open", ""); };

// ---------- ears (Ara Ears v1.2: tap-to-talk + hands-free, consent before cloud speech) ----------
try {
  if (window.AraEars) window.AraEars.mount({ input: $("chatin"), form: $("chat"), lang: navigator.language || "en-US", maxLen: 500, handsFreeFlag: true, onBargeIn: stopVoice });
} catch (e) { console.warn("[ara] ears", e && e.message); }

// ---------- arrive ----------
(async function arrive() {
  paintVoice(); paintMind();
  const seen = store.get(K.seen, 0);
  chat.slice(-40).forEach((m) => bubble(m, false));
  const p = VM && VM.read();
  // Her 3D body is held back until the upgraded body passes review side by side with her reference art.
  // Until then her presence in the chat is Ian's photoreal portrait (no video). ?body=3d previews the 3D body.
  // One link (Ian t391u): her 3D body is the default. ?body=2d, no WebGL2, or very low memory shows her photoreal film (still if the video cannot play).
  const lowMem = typeof navigator.deviceMemory === "number" && navigator.deviceMemory < 2 && qs.get("body") !== "3d";
  const use3D = qs.get("body") !== "2d" && !lowMem && (CFG.BODY_LIVE === true || qs.get("body") === "3d");
  // v23: her living art is the default body. ?body=3d keeps the rigged 3D body, ?body=2d (or very low memory) the still portrait.
  const bodyQ = qs.get("body") || "art";
  if (bodyQ === "3d" && use3D) { try { await arriveHouse(); } catch (e) { console.warn("[ara] 3D body unavailable, showing her portrait:", e && e.message); showPortrait(); } }
  else if (bodyQ === "2d" || lowMem) { showPortrait(); }
  else try { await arriveArt(); }
  catch (e) { console.warn("[ara] living art unavailable, showing her portrait:", e && e.message); delete body.dataset.art; showPortrait(); }

  // Late greetings must not land on top of a newer question (FIRST_LINE timer or /api/open).
  const greetSince = Date.now();
  const greetStale = () => greetCtl.signal.aborted || busy || chat.some((m) => m.who === "me" && m.t >= greetSince);
  if (!seen) {
    store.set(K.seen, Date.now());
    setTimeout(() => { if (greetStale()) return; push({ who: "ara", text: FIRST_LINE, t: Date.now() }); sfx.chime(); if (ara3d && !window.__araSmileBeat) smileBeat("greeting"); }, 900);
  } else {
    // Pick up where you left off (opt-in): her mind's /api/open, given only the question she kept.
    const kept = S.keepQ && store.get(K.kept, null);
    if (kept && kept.q && CFG.OPEN_URL) {
      try {
        const r = await fetch(CFG.OPEN_URL, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", signal: greetCtl.signal, body: JSON.stringify({ consent: true, kept_question: kept.q, lang }) });
        const j = await r.json().catch(() => null);
        if (greetStale()) return;
        if (r.ok && j && j.reply) { mind.status = "live"; paintMind(); push({ who: "ara", text: j.reply, t: Date.now(), source: "mind" }); store.del(K.kept); sfx.chime(); if (ara3d && !window.__araSmileBeat) smileBeat("greeting"); }
      } catch (e) {}
    }
  }
  quiet();
})();

window.__ara = { send, speak, askMind, state: S, get chat() { return chat; }, get mind() { return mind; }, get body() { return ara3d; } };
