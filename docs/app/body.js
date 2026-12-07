// Ara's real-time 3D body: her rigged glTF (67 bones, 11 motion clips, 8 face shapes: 7 visemes + smile).
// This module loads and animates her; Ara's House (../house/house-embed.js) is the room she lives in and renders her.
// Live layers on top of her clips every frame: breathing, head look-at toward her guest, lip motion from voice level,
// smile shape, a blink cadence on the eyeBlink morphs, and her own spotlight with a red glow at her feet.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { upgradeAraMaterials } from "./ara-materials.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export function webgl2() { try { return !!document.createElement("canvas").getContext("webgl2"); } catch (e) { return false; } }

export async function loadAraBody(url, { onProgress = () => {} } = {}) {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise((res, rej) => loader.load(url, res, (e) => { if (e.total) onProgress(e.loaded / e.total); }, rej));
  const root = gltf.scene; root.name = "ara_body_root"; const faces = []; // every body primitive that carries her face shapes
  let face = null, head = null, neck = null, chest = null, jaw = null, spine = null;
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      for (const m of [].concat(o.material)) {
        if (!m) continue;
        if (m.name === "M_wing" || m.name === "M_sheer") { m.depthWrite = false; m.side = THREE.DoubleSide; }
        if (m.name === "M_gown" && "envMapIntensity" in m) m.envMapIntensity = 1.2;
      }
      if (o.morphTargetDictionary && ("viseme_AA" in o.morphTargetDictionary || "viseme_aa" in o.morphTargetDictionary)) { face = o; faces.push(o); }
    }
    if (o.isBone) { if (o.name === "head") head = o; else if (o.name === "neck") neck = o; else if (o.name === "chest") chest = o; else if (o.name === "jaw") jaw = o; else if (o.name === "spine") spine = o; }
  });
  root.updateMatrixWorld(true);
  // Textures & Materials drop-in: holographic gown, glitter skin/wings, voile sleeves, hair. Phone gets lighter sparkle.
  let araMat = { update() {} };
  try { araMat = await upgradeAraMaterials(root, { base: new URL("./body/tex/", import.meta.url).href, phone: matchMedia("(max-width: 760px)").matches, gownRibbons: false }); } catch (e) { console.warn("ara-materials failed, keeping GLB materials", e); }
  const box = new THREE.Box3().setFromObject(root), H = box.getSize(new THREE.Vector3()).y || 1.7;

  // Her spotlight and the red glow at her feet travel with her.
  const spot = new THREE.SpotLight(0xfff1ea, 5, 7, 0.36, 0.6, 1.4);
  spot.position.set(0.2, H + 2.2, 0.9); spot.target.position.set(0, H * 0.55, 0); spot.castShadow = false;
  root.add(spot, spot.target);
  const glowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, "rgba(255,70,90,.75)"); r.addColorStop(.45, "rgba(200,20,40,.35)"); r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const pool = new THREE.Mesh(new THREE.CircleGeometry(0.95, 48), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.012; root.add(pool);
  const faceFill = new THREE.SpotLight(0xfff4f0, 1.2, 3.5, 0.5, 0.8, 1.5); faceFill.position.set(0, H * 0.95, 1.4); faceFill.target.position.set(0, H * 0.9, 0); root.add(faceFill, faceFill.target);
  const halo = new THREE.PointLight(0xbfe8ff, 0, 2.2, 2); halo.position.set(0, H * 0.75, 0.25); root.add(halo);

  const mixer = new THREE.AnimationMixer(root);
  const actions = {}; gltf.animations.forEach((c) => { actions[c.name] = mixer.clipAction(c); });
  // Rapid R&D clips (Rigging ara-clips-v2): idle_float, idle_breathe, talk_loop, smile_warm, gesture_open_palm, gesture_reach, pose_reference.
  // Bone-named tracks merged onto this body; a missing or broken file just leaves her original 11 clips.
  try {
    const r = await fetch(new URL("./body/ara-clips-v2.clips.json", import.meta.url));
    if (r.ok) for (const c of (await r.json()).clips || []) if (!actions[c.name]) actions[c.name] = mixer.clipAction(THREE.AnimationClip.parse(c));
  } catch (e) { console.warn("[ara] extra clips unavailable:", e && e.message); }
  if (actions.gesture_reach && !actions.gesture_point) actions.gesture_point = actions.gesture_reach; // old name -> renamed clip
  if (actions.gesture_point && !actions.gesture_reach) actions.gesture_reach = actions.gesture_point;
  // Keep every face weights binding alive with a silent all-zero track (weight 0): with no face clip weighted, the
  // mixer then blends to rest (0) instead of restoring a stale snapshot when the last face clip stops.
  const morphTracks = new Set(); for (const n in actions) for (const tr of actions[n].getClip().tracks) if (/\.morphTargetInfluences$/.test(tr.name)) morphTracks.add(tr.name);
  if (morphTracks.size && faces.length) { const n = faces[0].morphTargetInfluences.length;
    const rest = mixer.clipAction(new THREE.AnimationClip("__face_rest", -1, [...morphTracks].map((tn) => new THREE.NumberKeyframeTrack(tn, [0], new Array(n).fill(0)))));
    rest.setLoop(THREE.LoopRepeat, Infinity); rest.setEffectiveWeight(0); rest.play(); }
  const ALIAS = { speak: "talk_loop", open_palm: "gesture_open_palm", point: "gesture_reach", reach: "gesture_reach" };
  const resolve = (n) => (ALIAS[n] && actions[ALIAS[n]] ? ALIAS[n] : n);
  const idleName = ["idle_float", "idle_breathe", "idle"].find((n) => actions[n]) || "idle"; // hover loop if Rigging ships it
  let current = actions[idleName]; if (current) current.play();
  let loopName = null, backT = 0;
  const base = () => (loopName && actions[loopName]) || actions[idleName]; // what she returns to: talk_loop while speaking, else idle
  function fadeTo(a, loop) {
    if (!a || a === current) return;
    a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.enabled = true; a.setEffectiveWeight(1); a.play();
    if (current) current.crossFadeTo(a, 0.45, false); current = a;
  }
  const oneShotRunning = () => current && current.loop === THREE.LoopOnce && current.isRunning();
  mixer.addEventListener("finished", (e) => { if (e.action === current && current !== base()) fadeTo(base(), true); });
  function play(name, { loop = false, hold = 0 } = {}) {
    name = resolve(name);
    if (name === "walk" || name === "talk_loop") loop = true;
    if (name === "idle") name = idleName;
    const a = actions[name] || actions[idleName]; if (!a) return "idle";
    clearTimeout(backT); if (loop) loopName = name !== idleName ? name : null;
    if (loop && loopName && !hold && oneShotRunning()) return name; // let a gesture finish; "finished" then fades to the loop
    fadeTo(a, loop || name === idleName);
    if (hold) backT = setTimeout(() => { loopName = null; fadeTo(actions[idleName], true); }, hold);
    return actions[name] ? name : idleName;
  }
  // Leaving a loop: back to idle now, unless a one-shot gesture is still playing (it returns to idle when it ends).
  function stopLoop(name) { name = name && resolve(name); if (!name || loopName === name) { loopName = null; if (!oneShotRunning()) fadeTo(actions[idleName], true); } }
  const weightOf = (n) => { n = resolve(n); const a = actions[n]; return a && a.isRunning() ? +a.getEffectiveWeight().toFixed(3) : 0; };

  // Self-directed gaze (Ian 11:01): she controls her own head. No pointer tracking, no orbit drag.
  // Eyes glance first, the head follows, clamped and critically damped. Mood comes from her own state, not the cursor.
  let camera = null;
  const YAW_MAX = 25 * Math.PI / 180, PITCH_MAX = 15 * Math.PI / 180, ROLL_MAX = 8 * Math.PI / 180;
  const spring = (st, target, dt, omega) => { const a = omega * omega * (target - st.x) - 2 * omega * st.v; st.v += a * dt; st.x += st.v * dt; return st.x; };
  const clampA = (v, m) => THREE.MathUtils.clamp(v, -m, m);
  const eyeY = { x: 0, v: 0 }, eyeP = { x: 0, v: 0 }, headY = { x: 0, v: 0 }, headP = { x: 0, v: 0 }, headR = { x: 0, v: 0 };
  let gazeMood = "idle", gazeForced = null, saccadeT = 0.6 + Math.random(), away = { yaw: 0, pitch: 0 }, lookAwayOn = false;
  const eyeT = { yaw: 0, pitch: 0 }, headT = { yaw: 0, pitch: 0, roll: 0 };
  const gazeLog = [];
  function readMood() {
    if (gazeForced) return gazeForced;
    try {
      const b = document.body;
      if (b.classList.contains("speaking")) return "speaking";
      if (b.classList.contains("listening")) return "listening";
      if (document.querySelector("#log .thinking, #log .waiting")) return "thinking";
    } catch (e) {}
    return "idle";
  }
  const MI = face ? face.morphTargetDictionary : {}, inf = face ? face.morphTargetInfluences : [];
  // Name-tolerant visemes: the voice estimator speaks 6 legacy shapes (+ silence). Map each onto whatever this GLB has:
  // the legacy names (viseme_AA/EE/OO/MBP/FF/L) or the 15 Oculus names (viseme_sil, PP, FF, TH, DD, kk, CH, SS, nn, RR, aa, E, I, O, U).
  // Each entry: [morph name, share of the estimator weight]. A GLB with the 15 Oculus names uses them (preferred); only if they are missing does it fall back to the legacy names.
  const VMAP = { viseme_AA: [["viseme_AA", 1], ["viseme_aa", 1]], viseme_EE: [["viseme_EE", 1], ["viseme_E", 1], ["viseme_I", 0.45]],
    viseme_OO: [["viseme_OO", 1], ["viseme_O", 1], ["viseme_U", 0.5]], viseme_MBP: [["viseme_MBP", 1], ["viseme_PP", 1]],
    viseme_FF: [["viseme_FF", 1], ["viseme_FF", 1], ["viseme_SS", 0.55], ["viseme_TH", 0.25]], viseme_L: [["viseme_L", 1], ["viseme_nn", 1], ["viseme_DD", 0.5]] };
  const route = {}; // estimator key -> [[morph index, share]]
  for (const k in VMAP) { const oculus = ["viseme_aa", "viseme_E", "viseme_O", "viseme_PP"].every((n) => n in MI), legacy = !oculus && VMAP[k][0][0] in MI; route[k] = (legacy ? [VMAP[k][0]] : VMAP[k].slice(1).filter(([n]) => n in MI)).map(([n, f]) => [MI[n], f]); }
  const visIdx = [...new Set(Object.values(route).flat().map(([i]) => i))];
  const silIdx = "viseme_sil" in MI ? MI.viseme_sil : -1;
  const vis = Object.keys(route).filter((k) => route[k].length); // shapes the fallback cycler can use
  const want = new Float32Array(inf.length || 0), cur = new Float32Array(inf.length || 0); // our own lip state (clips' weights tracks rewrite all shapes)
  // Shapes our code writes that a clip may also key: write max(clip, ours) so we never cancel her smile_warm smile.
  const smileIdx = "smile" in MI ? MI.smile : -1;
  const MAXED = ["mouthSmileLeft", "mouthSmileRight", "eyeSquintLeft", "eyeSquintRight", "eyeSquint"].filter((n) => n in MI).map((n) => MI[n]);
  const clipVals = faces.map((m) => new Float32Array(m.morphTargetInfluences.length));
  const writeAll = (i, v) => { for (const m of faces) m.morphTargetInfluences[i] = v; };
  // Bones we turn on top of the clips (breath, look-at, jaw). Several clips hold them at a constant value (jaw in every
  // clip, spine and neck in idle_float), and the mixer only writes a bone when its blended value changes, so those turns
  // piled up frame after frame (jaw tear, head drift). Each frame, before the mixer, put them back: to the mixer's last
  // output while an action plays, to the rest pose cached here at load when none does (gaps between clips).
  const poseBones = [spine, chest, neck, head, jaw].filter(Boolean);
  const restPose = poseBones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
  const mixPose = restPose.map(([p, q, s]) => [p.clone(), q.clone(), s.clone()]);
  const anyAction = () => { for (const n in actions) { const a = actions[n]; if (a.isRunning() && a.getEffectiveWeight() > 0) return true; } return false; };
  const blinkL = "eyeBlinkLeft" in MI ? MI.eyeBlinkLeft : -1, blinkR = "eyeBlinkRight" in MI ? MI.eyeBlinkRight : -1;
  let blinkWait = 2.4 + Math.random() * 1.6, blinkPhase = -1, blinkW = 0;
  let ext = null, extT = -1, extFrames = 0, level = 0, levelT = 0, smile = 0, smileT = 0, vi = 0, vclock = 0, glow = 0, glowT = 0, listening = false, t = 0;

  const clock = new THREE.Clock();
  function update() {
    const rawDt = clock.getDelta(); const dt = Math.min(rawDt, 0.05); t += rawDt;
    // The mixer only writes a face shape when the clips' blended value changes, so put back the clips' own last values
    // (not ours) before it runs; afterwards inf holds exactly what the clips say this frame.
    for (let k = 0; k < faces.length; k++) { const f = faces[k].morphTargetInfluences, c = clipVals[k]; for (let i = 0; i < c.length; i++) f[i] = c[i]; }
    const pose = anyAction() ? mixPose : restPose;
    for (let k = 0; k < poseBones.length; k++) { const b = poseBones[k], [p, q, sc] = pose[k]; b.position.copy(p); b.quaternion.copy(q); b.scale.copy(sc); }
    mixer.update(dt); // clips first; lip-sync and smile are written after, so the clip can't overwrite the mouth
    for (let k = 0; k < faces.length; k++) clipVals[k].set(faces[k].morphTargetInfluences);
    for (let k = 0; k < poseBones.length; k++) { const b = poseBones[k], m = mixPose[k]; m[0].copy(b.position); m[1].copy(b.quaternion); m[2].copy(b.scale); }
    araMat.update(t);
    // breathing on top of every clip
    if (chest) chest.rotateX(Math.sin(t * 1.6) * 0.012);
    // Self-directed gaze: default is the viewer (rest, ~0 with a fixed hero camera). No pointer, no orbit chase.
    const mood = readMood();
    if (mood !== gazeMood) {
      gazeMood = mood;
      if (mood === "thinking") { away.yaw = (Math.random() < 0.5 ? -1 : 1) * (12 + Math.random() * 8) * Math.PI / 180; away.pitch = -6 * Math.PI / 180; lookAwayOn = true; }
      else lookAwayOn = false;
    }
    saccadeT -= dt;
    if (mood === "idle" && saccadeT <= 0) {
      saccadeT = 0.8 + Math.random() * 1.6;
      if (Math.random() < 0.7) { eyeT.yaw = (Math.random() - 0.5) * 0.22; eyeT.pitch = (Math.random() - 0.5) * 0.12; }
      else { eyeT.yaw = 0; eyeT.pitch = 0; }
    } else if (mood === "listening") {
      if (saccadeT <= 0) { saccadeT = 1.2 + Math.random() * 1.5; eyeT.yaw = (Math.random() - 0.5) * 0.12; eyeT.pitch = (Math.random() - 0.5) * 0.06; }
    } else if (mood === "thinking" && lookAwayOn) { eyeT.yaw = away.yaw; eyeT.pitch = away.pitch; }
    else if (mood === "speaking") { eyeT.yaw = 0; eyeT.pitch = 0; saccadeT = 0.4; }
    // Head follows the eyes, a little slower. Clamps: ±25° yaw, ±15° pitch, ±8° roll.
    headT.yaw = eyeT.yaw; headT.pitch = eyeT.pitch; headT.roll = mood === "thinking" ? away.yaw * 0.08 : 0;
    const eYaw = clampA(spring(eyeY, eyeT.yaw, dt, 18), YAW_MAX);
    const ePitch = clampA(spring(eyeP, eyeT.pitch, dt, 18), PITCH_MAX);
    const hYaw = clampA(spring(headY, headT.yaw, dt, 8), YAW_MAX);
    const hPitch = clampA(spring(headP, headT.pitch, dt, 8), PITCH_MAX);
    const hRoll = clampA(spring(headR, headT.roll, dt, 7), ROLL_MAX);
    if (neck) neck.rotateY(hYaw * 0.35);
    if (head) { head.rotateY(hYaw * 0.65); head.rotateX(hPitch); head.rotateZ(hRoll); }
    // Eyes first: ARKit look morphs, if present (painted-iris body may still carry them).
    if (face) {
      const d = MI, w = (deg) => Math.min(1, Math.abs(deg) / 0.3), sgn = (v) => v >= 0;
      const setM = (name, v) => { if (name in d) writeAll(d[name], Math.max(face.morphTargetInfluences[d[name]] || 0, v)); };
      if (eYaw >= 0) { setM("eyeLookOutLeft", w(eYaw)); setM("eyeLookInRight", w(eYaw)); setM("eyeLookInLeft", 0); setM("eyeLookOutRight", 0); }
      else { setM("eyeLookInLeft", w(eYaw)); setM("eyeLookOutRight", w(eYaw)); setM("eyeLookOutLeft", 0); setM("eyeLookInRight", 0); }
      if (ePitch >= 0) { setM("eyeLookUpLeft", w(ePitch)); setM("eyeLookUpRight", w(ePitch)); setM("eyeLookDownLeft", 0); setM("eyeLookDownRight", 0); }
      else { setM("eyeLookDownLeft", w(ePitch)); setM("eyeLookDownRight", w(ePitch)); setM("eyeLookUpLeft", 0); setM("eyeLookUpRight", 0); }
    }
    if (gazeLog.length < 2400) gazeLog.push({ t, mood, yaw: hYaw, pitch: hPitch, roll: hRoll, eyeYaw: eYaw, eyePitch: ePitch });
    window.__araGazeLog = gazeLog;
    // lips from voice level
    level += (levelT - level) * (1 - Math.exp(-8 * dt));
    if (face) {
      want.fill(0);
      if (ext && (extFrames > 0 || t - extT < 0.8)) { if (extFrames > 0) extFrames--;
        // Rapid R&D lip-sync: viseme weights estimated from the live voice spectrum (see ara.js meter()).
        const open = Math.min(1, level * 1.6);
        for (const k of vis) for (const [i, f] of route[k]) want[i] = Math.max(want[i], Math.min(0.95, (ext[k] || 0) * f * open));
      } else {
        vclock += dt; if (vclock > 0.1) { vclock = 0; vi = (vi + 1 + ((Math.random() * 2) | 0)) % Math.max(1, vis.length); }
        if (vis.length) for (const [i, f] of route[vis[vi]]) want[i] = Math.min(0.9, level * 1.3) * f;
      }
      // Visemes: ours win (talk_loop has no mouth track). Smoothed in our own buffer, written to every face primitive.
      for (const i of visIdx) { cur[i] += (want[i] - cur[i]) * 0.5; writeAll(i, cur[i]); }
      if (silIdx >= 0) { cur[silIdx] += (Math.max(0, 1 - level * 4) * 0.6 - cur[silIdx]) * 0.3; writeAll(silIdx, cur[silIdx]); }
      if ("viseme_rest" in MI) writeAll(MI.viseme_rest, 0);
      smile += (smileT - smile) * (1 - Math.exp(-5 * dt)); if (smileIdx >= 0) writeAll(smileIdx, Math.max(inf[smileIdx], smile));
      for (const i of MAXED) writeAll(i, Math.max(inf[i], 0)); // we drive none of these today; the clip's value always survives
      // Blink cadence (~every 3–5 s, ~0.28 s close/open). max() with the clip so idle_breathe / smile_warm blinks still show.
      if (blinkL >= 0 || blinkR >= 0) {
        // Cap the close/open step so a hitch or a slow frame cannot skip the whole blink.
        const bdt = Math.min(dt, 0.05);
        if (blinkPhase < 0) { blinkWait -= rawDt; if (blinkWait <= 0) { blinkPhase = 0; blinkWait = 3.2 + Math.random() * 2.4; } }
        if (blinkPhase >= 0) {
          blinkPhase += bdt / 0.28;
          const x = blinkPhase;
          blinkW = x < 0.35 ? x / 0.35 : x < 0.5 ? 1 : x < 1 ? 1 - (x - 0.5) / 0.5 : 0;
          if (x >= 1) { blinkPhase = -1; blinkW = 0; }
        }
        if (blinkL >= 0) writeAll(blinkL, Math.max(inf[blinkL], blinkW));
        if (blinkR >= 0) writeAll(blinkR, Math.max(inf[blinkR], blinkW));
      }
    }
    if (jaw && level > 0.02) jaw.rotateX(level * 0.1);
    glow += (glowT - glow) * 0.06; glowT *= 0.985;
    halo.intensity = glow * 1.5 + (listening ? 1.2 + Math.sin(t * 5) * 0.6 : 0);
    spot.intensity = 5 + glow * 8;
    pool.material.opacity = 0.9 + Math.sin(t * 0.8) * 0.08;
  }

  return {
    root, mixer, clips: Object.keys(actions), hostUpdates: true, hasBlink: blinkL >= 0 || blinkR >= 0 || !!(actions.idle_float || actions.idle_breathe), height: H,
    play, stopLoop, update, weightOf, get current() { return current ? current.getClip().name : null; },
    setCamera(c) { camera = c; },
    setLevel(v) { levelT = Math.max(0, Math.min(1, v || 0)); },
    setVisemes(w) { ext = w; extT = t; extFrames = 8; if (window.__araLipProbe) window.__araLipProbe(w, inf.slice ? Array.from(inf) : null); },
    visemeKeys: vis, visemeMorphs: Object.fromEntries(Object.entries(route).map(([k, a]) => [k, a.map(([i]) => Object.keys(MI).find((n) => MI[n] === i))])),
    setSmile(v) { smileT = Math.max(0, Math.min(1, v)); },
    setPointer() { /* no-op: pointer must not drive her head */ },
    setGaze(m) { gazeForced = m || null; },
    faceState() {
      const morphs = {};
      if (face) { const d = face.morphTargetDictionary, infs = face.morphTargetInfluences;
        for (const n of ["smile", "eyeBlinkLeft", "eyeBlinkRight", "jawOpen", "viseme_aa", "viseme_AA", "viseme_E", "viseme_EE", "viseme_O", "viseme_OO"]) if (n in d) morphs[n] = infs[d[n]]; }
      return { smile, blink: blinkW, level, look: { x: headY.x, y: headP.x, roll: headR.x }, gaze: { mood: gazeMood, yaw: headY.x, pitch: headP.x, roll: headR.x, eyeYaw: eyeY.x, eyePitch: eyeP.x }, chest: chest ? chest.rotation.x : 0, headY: headY.x, neckY: neck ? neck.rotation.y : 0, jawX: jaw ? jaw.rotation.x : 0, morphs };
    },
    lightPulse() { glowT = 1; },
    setListening(v) { listening = !!v; }
  };
}
