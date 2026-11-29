// Ara's stage: she floats in deep space like her reference art (Ara_FullBody_Holographic.jpg).
// Layered starfield with depth + violet bokeh, a soft luminous aura behind her, cool silver-blue back/rim lights that
// make the gown and wings glow, ACES tone mapping and UnrealBloom post-FX. Phone: lower pixel ratio and half-res bloom.
// three.js r186 (MIT). Rapid R&D Integration 2026-11-29: no geometry or textures of her body are changed here.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

function radialTex(stops, size = 128) {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
  const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => r.addColorStop(o, col)); g.fillStyle = r; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function spaceTex() { // deep-space backdrop: near-black with a faint indigo/violet nebula haze behind her
  const c = document.createElement("canvas"); c.width = 512; c.height = 1024; const g = c.getContext("2d");
  g.fillStyle = "#020208"; g.fillRect(0, 0, 512, 1024);
  for (const [x, y, r, col] of [[256, 380, 420, "rgba(40,36,92,.55)"], [150, 700, 300, "rgba(70,40,120,.25)"], [380, 220, 260, "rgba(30,60,120,.22)"]]) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 512, 1024);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function mountStage(container, ara, { hd = true } = {}) {
  const phone = matchMedia("(max-width: 820px)").matches || /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
  const canvas = document.createElement("canvas"); canvas.id = "gl"; container.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !phone, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, hd ? 2 : 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const EXPO = 0.85; renderer.toneMappingExposure = EXPO;
  renderer.shadowMap.enabled = false; // floating in space: no floor to catch shadows
  const scene = new THREE.Scene();
  scene.background = spaceTex();
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45;
  const H = ara.height || 1.7;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 80);

  // lights: soft cool key on her face, then strong silver-blue light from behind so gown edges and wings glow
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x0a0a20, 0.35));
  const key = new THREE.SpotLight(0xf4f1ff, 10, 12, 0.45, 0.7, 1.4); key.position.set(0.6, H + 1.6, 2.4); key.target.position.set(0, H * 0.8, 0); scene.add(key, key.target);
  const face = new THREE.DirectionalLight(0xf2f0ff, 0.5); face.position.set(0.2, H, 3); face.target.position.set(0, H * 0.9, 0); scene.add(face, face.target);
  const fill = new THREE.DirectionalLight(0xb8c4ff, 0.3); fill.position.set(-2.4, H * 0.9, 1.6); scene.add(fill);
  const back = new THREE.SpotLight(0xcfe2ff, 7, 9, 0.7, 0.9, 1.2); back.position.set(0, H * 1.0, -1.9); back.target.position.set(0, H * 0.8, 0); scene.add(back, back.target);
  const rimL = new THREE.SpotLight(0x9fb8ff, 0, 9, 0.6, 0.85, 1.3); rimL.position.set(-1.8, H + 0.5, -1.2); rimL.target.position.set(0, H * 0.78, 0); scene.add(rimL, rimL.target);
  const rimR = new THREE.SpotLight(0xd8c8ff, 0, 9, 0.6, 0.85, 1.3); rimR.position.set(1.8, H + 0.3, -1.2); rimR.target.position.set(0, H * 0.78, 0); scene.add(rimR, rimR.target);
  scene.add(ara.root);
  // her red floor glow from body.js does not belong in space: turn it into a faint icy glow
  ara.root.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.type === "CircleGeometry" && o.material && o.material.blending === THREE.AdditiveBlending) { o.material.color = new THREE.Color(0x6a7cff); o.material.opacity = 0.25; o.visible = false; } });

  // luminous aura behind her upper body (the reference's soft body glow), feeds the bloom
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([[0, "rgba(225,232,255,.55)"], [0.35, "rgba(160,170,255,.22)"], [0.7, "rgba(110,90,220,.07)"], [1, "rgba(0,0,0,0)"]]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  aura.visible = false; aura.scale.set(H * 1.5, H * 1.5, 1); aura.position.set(0, H * 0.78, -0.55); aura.renderOrder = -1; scene.add(aura);

  // starfield: three depth shells, white/ice/violet, soft round sprites; plus a few big out-of-focus violet bokeh orbs
  const dot = radialTex([[0, "rgba(255,255,255,1)"], [0.25, "rgba(255,255,255,.85)"], [0.6, "rgba(255,255,255,.15)"], [1, "rgba(255,255,255,0)"]], 64);
  const pal = [new THREE.Color(0xffffff), new THREE.Color(0xcfe0ff), new THREE.Color(0xb8a6ff), new THREE.Color(0x9fd8ff)];
  const layers = [];
  function shell(n, rMin, rMax, size, op) {
    const p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = rMin + Math.random() * (rMax - rMin), s = Math.sqrt(1 - u * u);
      p[i * 3] = Math.cos(a) * s * r; p[i * 3 + 1] = H * 0.8 + u * r * 0.8; p[i * 3 + 2] = Math.sin(a) * s * r - (rMax > 5 ? 0 : 1.2);
      if (p[i * 3 + 2] > 0.8 && rMax <= 5) p[i * 3 + 2] = -p[i * 3 + 2]; // keep near sparkles from crossing in front of her face
      const col = pal[(Math.random() * pal.length) | 0], b = 0.55 + Math.random() * 0.45; c[i * 3] = col.r * b; c[i * 3 + 1] = col.g * b; c[i * 3 + 2] = col.b * b;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size, map: dot, vertexColors: true, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    scene.add(pts); layers.push(pts); return pts;
  }
  const k = phone ? 0.55 : 1;
  shell((2600 * k) | 0, 18, 40, 0.16, 0.9);   // far
  shell((900 * k) | 0, 7, 16, 0.07, 0.85);     // mid
  shell((260 * k) | 0, 1.0, 3.2, 0.022, 0.9);  // near sparkles around her
  const bokehTex = radialTex([[0, "rgba(190,170,255,.55)"], [0.55, "rgba(150,130,255,.32)"], [0.8, "rgba(120,100,240,.1)"], [1, "rgba(0,0,0,0)"]], 64);
  for (let i = 0; i < (phone ? 7 : 12); i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: bokehTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 + Math.random() * 0.35 }));
    const side = i % 2 ? 1 : -1; s.position.set(side * (0.9 + Math.random() * 1.6), H * (0.2 + Math.random() * 1.0), -1.5 - Math.random() * 2.5);
    const sc = 0.06 + Math.random() * 0.14; s.scale.set(sc, sc, 1); scene.add(s);
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.08; controls.rotateSpeed = 0.55; controls.zoomSpeed = 0.7;
  controls.minDistance = 0.9; controls.maxDistance = 6; controls.minPolarAngle = Math.PI * 0.3; controls.maxPolarAngle = Math.PI * 0.56;

  // bloom: always on (it is the look); phone renders bloom at half resolution
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), hd ? 0.35 : 0.3, 0.4, 0.88);
  const bs = bloom.setSize.bind(bloom), bq = hd ? 1 : 0.5; bloom.setSize = (w, h) => bs(Math.max(1, w * bq) | 0, Math.max(1, h * bq) | 0);
  composer.addPass(bloom); composer.addPass(new OutputPass());

  // hero framing. Desktop: waist up, eye level. Phone: face + wings in the upper part of the screen, above the chat.
  function frame(w, h) {
    const portrait = h > w; camera.aspect = w / h; camera.fov = portrait ? 40 : 24; camera.updateProjectionMatrix();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let dist, ty;
    if (portrait) {
      const span = H * 0.62, frac = 0.56, center = H * 0.80; // hips-ish up to above her head
      dist = Math.max(span / frac / (2 * tanV), (H * 0.95) / (2 * tanV * camera.aspect)); // keep wings mostly in width
      const visH = 2 * dist * tanV; ty = center - visH * 0.17; // push her up so the chat sits below her chest
    } else {
      const span = H * 0.56; dist = span / (2 * tanV); ty = H * 0.76;
    }
    camera.position.set(0, ty + H * 0.04, dist); controls.target.set(0, ty, 0); controls.update();
  }
  function resize() { const w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight; renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); frame(w, h); }
  resize(); addEventListener("resize", resize);
  let dimT = 1, dim = 1, night = false, t = 0;
  const timer = new THREE.Timer();
  (function tick(ts) {
    requestAnimationFrame(tick); if (document.hidden) return;
    timer.update(ts); const dt = Math.min(timer.getDelta(), 0.05); t += dt;
    ara.update();
    layers[0].rotation.y += dt * 0.004; layers[1].rotation.y += dt * 0.008; layers[2].rotation.y += dt * 0.03;
    
    dim += (dimT - dim) * 0.05; renderer.toneMappingExposure = EXPO * dim * (night ? 0.8 : 1);
    controls.update(); composer.render();
  })();
  ara.setCamera(camera);
  return {
    camera, renderer, composer, bloom, controls, height: H,
    setDim(on) { dimT = on ? 0.45 : 1; },
    setNight(on) { night = !!on; back.intensity = night ? 9 : 7; key.intensity = night ? 7 : 10; bloom.strength = night ? 0.45 : (hd ? 0.35 : 0.3); },
    get state() { return { tris: renderer.info.render.triangles, draws: renderer.info.render.calls }; }
  };
}
