// Ara's real-time 3D body: her rigged glTF (67 bones, 11 motion clips, 8 face shapes: 7 visemes + smile).
// This module loads and animates her; Ara's House (../house/house-embed.js) is the room she lives in and renders her.
// Live layers on top of her clips every frame: breathing, head look-at toward her guest, lip motion from voice level,
// smile shape, and her own spotlight with a red glow at her feet. Honest limit: the rig has no eyelids, so no blink.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export function webgl2() { try { return !!document.createElement("canvas").getContext("webgl2"); } catch (e) { return false; } }

export async function loadAraBody(url, { onProgress = () => {} } = {}) {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise((res, rej) => loader.load(url, res, (e) => { if (e.total) onProgress(e.loaded / e.total); }, rej));
  const root = gltf.scene; root.name = "ara_body_root";
  let face = null, head = null, neck = null, chest = null, jaw = null;
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      for (const m of [].concat(o.material)) {
        if (!m) continue;
        if (m.name === "M_wing" || m.name === "M_sheer") { m.depthWrite = false; m.side = THREE.DoubleSide; }
        if (m.name === "M_gown" && "envMapIntensity" in m) m.envMapIntensity = 1.2;
      }
      if (o.morphTargetDictionary && "viseme_AA" in o.morphTargetDictionary) face = o;
    }
    if (o.isBone) { if (o.name === "head") head = o; else if (o.name === "neck") neck = o; else if (o.name === "chest") chest = o; else if (o.name === "jaw") jaw = o; }
  });
  root.updateMatrixWorld(true);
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
  let current = actions.idle; if (current) current.play();
  let loopName = null, backT = 0;
  function fadeTo(a, loop) {
    if (!a || a === current) return;
    a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.enabled = true; a.setEffectiveWeight(1); a.play();
    if (current) current.crossFadeTo(a, 0.45, false); current = a;
  }
  mixer.addEventListener("finished", (e) => { if (e.action === current && current !== actions.idle && !loopName) fadeTo(actions.idle, true); });
  function play(name, { loop = false, hold = 0 } = {}) {
    if (name === "walk") loop = true;
    const a = actions[name] || actions.idle; if (!a) return "idle";
    clearTimeout(backT); loopName = loop && name !== "idle" ? name : null;
    fadeTo(a, loop || name === "idle");
    if (hold) backT = setTimeout(() => { loopName = null; fadeTo(actions.idle, true); }, hold);
    return actions[name] ? name : "idle";
  }
  function stopLoop(name) { if (!name || loopName === name) { loopName = null; fadeTo(actions.idle, true); } }

  // Look-at: she turns her head toward her guest (the camera), and follows the pointer a little.
  let camera = null; const look = { x: 0, y: 0 }, ptr = { x: 0, y: 0 };
  addEventListener("pointermove", (e) => { ptr.x = (e.clientX / innerWidth - 0.5) * 2; ptr.y = (e.clientY / innerHeight - 0.45) * 2; }, { passive: true });
  const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), hp = new THREE.Vector3();
  const MI = face ? face.morphTargetDictionary : {}, inf = face ? face.morphTargetInfluences : [];
  const vis = ["viseme_AA", "viseme_EE", "viseme_OO", "viseme_MBP", "viseme_FF", "viseme_L"].filter((k) => k in MI);
  let level = 0, levelT = 0, smile = 0, smileT = 0, vi = 0, vclock = 0, glow = 0, glowT = 0, listening = false, t = 0;

  const clock = new THREE.Clock();
  function update() {
    const dt = Math.min(clock.getDelta(), 0.05); t += dt;
    mixer.update(dt);
    // breathing on top of every clip
    if (chest) chest.rotateX(Math.sin(t * 1.6) * 0.012);
    // head toward the guest
    let yaw = ptr.x * 0.12, pitch = ptr.y * 0.06;
    if (camera && head) {
      head.getWorldPosition(hp); tmpV.copy(camera.position).sub(hp);
      root.getWorldQuaternion(tmpQ); tmpV.applyQuaternion(tmpQ.invert());
      yaw += THREE.MathUtils.clamp(Math.atan2(tmpV.x, tmpV.z), -0.9, 0.9) * 0.55;
      pitch += THREE.MathUtils.clamp(-Math.atan2(tmpV.y, Math.hypot(tmpV.x, tmpV.z)), -0.4, 0.4) * 0.35;
    }
    look.x += (yaw - look.x) * 0.06; look.y += (pitch - look.y) * 0.06;
    if (neck) neck.rotateY(look.x * 0.35);
    if (head) { head.rotateY(look.x * 0.65); head.rotateX(look.y); }
    // lips from voice level
    level += (levelT - level) * 0.35;
    if (face) {
      vclock += dt; if (vclock > 0.1) { vclock = 0; vi = (vi + 1 + ((Math.random() * 2) | 0)) % vis.length; }
      vis.forEach((k, i) => { const want = i === vi ? Math.min(0.9, level * 1.3) : 0; inf[MI[k]] += (want - inf[MI[k]]) * 0.45; });
      if ("viseme_rest" in MI) inf[MI.viseme_rest] = 0;
      smile += (smileT - smile) * 0.08; if ("smile" in MI) inf[MI.smile] = smile;
    }
    if (jaw && level > 0.02) jaw.rotateX(level * 0.1);
    glow += (glowT - glow) * 0.06; glowT *= 0.985;
    halo.intensity = glow * 1.5 + (listening ? 1.2 + Math.sin(t * 5) * 0.6 : 0);
    spot.intensity = 5 + glow * 8;
    pool.material.opacity = 0.9 + Math.sin(t * 0.8) * 0.08;
  }

  return {
    root, mixer, clips: Object.keys(actions), hostUpdates: true, hasBlink: false, height: H,
    play, stopLoop, update,
    setCamera(c) { camera = c; },
    setLevel(v) { levelT = Math.max(0, Math.min(1, v || 0)); },
    setSmile(v) { smileT = Math.max(0, Math.min(1, v)); },
    lightPulse() { glowT = 1; },
    setListening(v) { listening = !!v; }
  };
}
