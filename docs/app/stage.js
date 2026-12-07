// Ara's stage: drop-in look pass on Integration's 2026-11-29 stage.js.
// v1 face fix: a soft camera-following face key + brighter cool hemisphere so her face reads pale and lit from the
// front (the overhead spot alone left it near-black on phone); no red ground bounce on skin; the big aura is off the
// bloom layer (its blurred low mips drew a blocky grid behind her); a darker, cleaner starfield backdrop.
// v2: no red floor (later restored: identity lock needs a red floor plus spotlight on the starfield);
// glitter-only bloom: ara-materials' sparkle term (and only that) reaches the bloom pass.
// Fixes: bloom no longer washes her skin and gown (selective UnrealBloom + higher
// threshold, lower strength); tight hero framing on phone (no wing-width push-back);
// warm overhead spotlight with the existing cool rim, and a soft red floor under her feet.
// Phone: no shadows, no antialias, half-res bloom, fewer stars — 30 fps budget.
// Body geometry and textures are not changed here. three.js r186 (MIT).
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const BLOOM_SCENE = 1;

function radialTex(stops, size = 128) {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
  const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => r.addColorStop(o, col)); g.fillStyle = r; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function spaceTex() {
  const c = document.createElement("canvas"); c.width = 512; c.height = 1024; const g = c.getContext("2d");
  g.fillStyle = "#020208"; g.fillRect(0, 0, 512, 1024);
  for (const [x, y, r, col] of [[256, 380, 360, "rgba(34,30,80,.22)"], [150, 700, 260, "rgba(60,34,104,.10)"], [380, 220, 220, "rgba(26,50,104,.08)"]]) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 512, 1024);
  }
  // Fine dither so the dark gradient does not band into blocks on 8-bit phone screens.
  const im = g.getImageData(0, 0, 512, 1024), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 3; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(im, 0, 0);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; return tex;
}
export function mountStage(container, ara, { hd = true } = {}) {
  const phone = matchMedia("(max-width: 820px)").matches || /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
  const canvas = document.createElement("canvas"); canvas.id = "gl"; container.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !phone, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, hd ? 2 : 1.25));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const EXPO = 0.78; renderer.toneMappingExposure = EXPO; // Textures parity (tuned material set)
  renderer.shadowMap.enabled = !!hd; if (hd) renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const backdrop = spaceTex(); scene.background = backdrop;
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.22; // Textures parity
  const H = ara.height || 1.7;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 80);

  // Warm overhead spotlight (the key) + soft face fill + a cool silver-blue rim from behind.
  scene.add(new THREE.HemisphereLight(0xeef0ff, 0x24202e, hd ? 0.55 : 0.7));
  const key = new THREE.SpotLight(0xfff3ea, hd ? 9 : 7, 14, 0.36, 0.7, 1.45);
  key.position.set(0.3, H + 2.6, 1.7); key.target.position.set(0, H * 0.62, 0);
  key.castShadow = !!hd;
  if (hd) { key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.camera.near = 0.5; key.shadow.camera.far = 16; }
  scene.add(key, key.target);
  // Face key: follows the camera (slightly above and to her right), aimed at her face, so she is lit from the front at any orbit.
  const face = new THREE.DirectionalLight(0xfff4f0, hd ? 1.5 : 1.8); face.target.position.set(0, H * 0.9, 0); scene.add(face, face.target);
  const faceOff = new THREE.Vector3(), faceAim = new THREE.Vector3(0, H * 0.9, 0);
  const fill = new THREE.DirectionalLight(0xc8d0ff, 0.45); fill.position.set(-2.4, H * 0.9, 1.6); scene.add(fill);
  const rim = new THREE.SpotLight(0x9fe8ff, hd ? 6.5 : 5, 9, 0.7, 0.85, 1.3);
  rim.position.set(1.55, H + 0.35, -1.7); rim.target.position.set(0, H * 0.78, 0); scene.add(rim, rim.target);
  const rimV = new THREE.SpotLight(0x8f6bff, hd ? 3.2 : 2.2, 9, 0.65, 0.9, 1.4);
  rimV.position.set(-1.6, H + 0.6, -1.5); rimV.target.position.set(0, H * 0.75, 0); scene.add(rimV, rimV.target);

  scene.add(ara.root);
  // Identity lock: a tasteful red floor under the spotlight, on the starfield. Stage v2 recoded the body's
  // foot-glow as a cool disc and dropped the floor; Ian's lock needs the red floor back. Soft radial falloff,
  // no extra bounce light onto her skin. The body's own additive red foot-glow in body.js is left as authored.
  const floorTex = radialTex([[0, "rgba(160,16,36,.50)"], [0.38, "rgba(90,8,20,.22)"], [0.72, "rgba(40,0,8,.06)"], [1, "rgba(0,0,0,0)"]], 256);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(2.35, 64), new THREE.MeshStandardMaterial({ map: floorTex, transparent: true, depthWrite: false, opacity: 0.8, roughness: 0.92, metalness: 0, emissive: new THREE.Color(0x000000) }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; floor.name = "ara_red_floor"; floor.renderOrder = -1; floor.receiveShadow = !!hd; floor.castShadow = false;
  scene.add(floor);
  // Some shipped GLBs carry broken morph-target normals on one half of the face (her left half and neck went dark as
  // soon as a face shape was active, even under a front light). Expressions are small, so light the base normals.
  ara.root.traverse((o) => { if (o.isMesh && o.geometry.morphAttributes.normal && [].concat(o.material).some((m) => m && m.name === "M_skin")) delete o.geometry.morphAttributes.normal; });
  // Glitter-only bloom. ara-materials.js patches its target materials to add a twinkling sparkle term to emissive.
  // This wrapper (no edit to ara-materials.js) keeps that term in a variable and, while uAraGlitOnly = 1 (bloom pass
  // only), outputs just the sparkle and returns before lighting, so the bloom sees glitter and nothing else.
  const GLITTER_BLOOM = /[?&]glitbloom=1/.test(location.search); // off by default until the glitter bloom is proven
  const glitOnly = { value: 0 }, glitGain = { value: hd ? 4.0 : 3.5 }, glitMats = new Set(); // gain lifts sparkle peaks over the 0.92 bloom threshold (bloom input only)
  const SPARK = "totalEmissiveRadiance += g * tw * facing * uSparkStr;";
  if (GLITTER_BLOOM) ara.root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m || glitMats.has(m) || typeof m.onBeforeCompile !== "function" || !m.customProgramCacheKey) continue;
      const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.bind(m);
      m.onBeforeCompile = (sh, r) => {
        prev(sh, r);
        if (!sh.fragmentShader.includes(SPARK)) return; // not an ara-materials sparkle material: leave as is
        sh.uniforms.uAraGlitOnly = glitOnly; sh.uniforms.uAraGlitGain = glitGain;
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform float uAraGlitOnly; uniform float uAraGlitGain;")
          .replace("texture2D(uSpark, suv)", "texture2D(uSpark, suv, uAraGlitOnly * -3.0)")
          .replace(SPARK, "vec3 araGlit = g * tw * facing * uSparkStr; totalEmissiveRadiance += araGlit;\n  if (uAraGlitOnly > 0.5) { gl_FragColor = vec4(araGlit * diffuseColor.a * uAraGlitGain, 1.0); return; }");
        m.userData.araGlit = true;
      };
      m.customProgramCacheKey = () => prevKey() + "|glit";
      m.needsUpdate = true; glitMats.add(m);
    }
  });

  // Soft aura behind her — bloomable only, so it does not smear her skin.
  // Soft aura behind her, computed in the shader (float falloff + dither). The old 128 px canvas sprite held only a few
  // 8-bit alpha levels; magnified 9-18x its bilinear texels showed as the faint blocky grid behind her.
  const aura = new THREE.Mesh(new THREE.PlaneGeometry(H * 1.15, H * 1.3), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 vUv; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } void main(){ float r = length(vUv - 0.5) * 2.0; float a = 0.14 * exp(-r * r * 4.5) + 0.03 * (1.0 - smoothstep(0.4, 1.0, r)); vec3 c = mix(vec3(0.88, 0.91, 1.0), vec3(0.55, 0.5, 0.95), smoothstep(0.0, 0.8, r)); gl_FragColor = vec4(c * a * (1.0 - smoothstep(0.85, 1.0, r)) + (h(gl_FragCoord.xy) - 0.5) / 255.0, 1.0); }"
  }));
  aura.position.set(0, H * 0.72, -0.55); aura.renderOrder = -1; aura.name = "ara_stage_aura"; scene.add(aura); // a mesh, so the bloom pass blacks it out

  const dot = radialTex([[0, "rgba(255,255,255,1)"], [0.25, "rgba(255,255,255,.85)"], [0.6, "rgba(255,255,255,.15)"], [1, "rgba(255,255,255,0)"]], 64);
  const pal = [new THREE.Color(0xffffff), new THREE.Color(0xcfe0ff), new THREE.Color(0xb8a6ff), new THREE.Color(0x9fd8ff)];
  const layers = [];
  function shell(n, rMin, rMax, size, op) {
    const p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = rMin + Math.random() * (rMax - rMin), s = Math.sqrt(1 - u * u);
      p[i * 3] = Math.cos(a) * s * r; p[i * 3 + 1] = H * 0.8 + u * r * 0.8; p[i * 3 + 2] = Math.sin(a) * s * r - (rMax > 5 ? 0 : 1.2);
      if (p[i * 3 + 2] > 0.8 && rMax <= 5) p[i * 3 + 2] = -p[i * 3 + 2];
      const col = pal[(Math.random() * pal.length) | 0], b = 0.55 + Math.random() * 0.45; c[i * 3] = col.r * b; c[i * 3 + 1] = col.g * b; c[i * 3 + 2] = col.b * b;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size, map: dot, vertexColors: true, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    pts.layers.enable(BLOOM_SCENE); scene.add(pts); layers.push(pts); return pts;
  }
  const k = phone ? 0.5 : 1;
  shell((2200 * k) | 0, 18, 40, 0.16, 0.9);
  shell((700 * k) | 0, 7, 16, 0.07, 0.85);
  shell((200 * k) | 0, 1.0, 3.2, 0.022, 0.9);
  const bokehTex = radialTex([[0, "rgba(190,170,255,.55)"], [0.55, "rgba(150,130,255,.32)"], [0.8, "rgba(120,100,240,.1)"], [1, "rgba(0,0,0,0)"]], 64);
  for (let i = 0; i < (phone ? 6 : 12); i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: bokehTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 + Math.random() * 0.35 }));
    const side = i % 2 ? 1 : -1; s.position.set(side * (0.9 + Math.random() * 1.6), H * (0.2 + Math.random() * 1.0), -1.5 - Math.random() * 2.5);
    const sc = 0.04 + Math.random() * 0.09; s.scale.set(sc, sc, 1); s.layers.enable(BLOOM_SCENE); scene.add(s);
  }

  const controls = new OrbitControls(camera, canvas);
  // Self-control: she is not orbit-dragged. Hero framing stays fixed (Ian 11:01 / 11:03 PM ET).
  controls.enabled = false; controls.enableRotate = false; controls.enablePan = false; controls.enableZoom = false; controls.enableDamping = false;
  controls.minDistance = 0.9; controls.maxDistance = 7; controls.minPolarAngle = Math.PI * 0.28; controls.maxPolarAngle = Math.PI * 0.58;

  // Selective UnrealBloom: only stars, aura and bokeh bloom. Her skin and gown stay on the beauty pass.
  const bloomLayer = new THREE.Layers(); bloomLayer.set(BLOOM_SCENE);
  const darkMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const savedMats = {};
  const hiddenInBloom = [];
  function darkenNonBloomed(obj) {
    if (bloomLayer.test(obj.layers)) return;
    // Sprites/points that are not on the bloom layer (the big aura) must not reach the bloom pass either.
    if ((obj.isSprite || obj.isPoints) && obj.visible) { obj.visible = false; hiddenInBloom.push(obj); return; }
    if (!obj.isMesh) return;
    savedMats[obj.uuid] = obj.material;
    const pick = (m) => (glitMats.has(m) ? m : darkMaterial); // glitter materials stay, in glitter-only mode
    obj.material = Array.isArray(obj.material) ? obj.material.map(pick) : pick(obj.material);
  }
  function restoreMaterial(obj) {
    if (hiddenInBloom.length && obj === scene) { for (const o of hiddenInBloom) o.visible = true; hiddenInBloom.length = 0; }
    if (savedMats[obj.uuid] !== undefined) { obj.material = savedMats[obj.uuid]; delete savedMats[obj.uuid]; }
  }

  const renderScene = new RenderPass(scene, camera);
  const bloomStrength = hd ? 0.42 : 0, bloomRadius = 0.45, bloomThresh = 0.93;
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), bloomStrength, bloomRadius, bloomThresh);
  bloomPass.compositeMaterial.uniforms.bloomFactors.value = [1.0, 0.7, 0.35, 0.0, 0.0]; bloomPass.radius = 0; // no coarse-mip haze = no blocky grid (radius 0 keeps those weights at 0)
  const bloomComposer = new EffectComposer(renderer);
  bloomComposer.renderToScreen = false;
  bloomComposer.addPass(renderScene);
  bloomComposer.addPass(bloomPass);

  const mixPass = new ShaderPass(new THREE.ShaderMaterial({
    uniforms: {
      baseTexture: { value: null },
      bloomTexture: { value: bloomComposer.renderTarget2.texture }
    },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform sampler2D baseTexture; uniform sampler2D bloomTexture; varying vec2 vUv; void main(){ vec4 b = texture2D(bloomTexture, vUv); b.rgb = max(b.rgb - 0.02, 0.0); " + (/[?&]stagedbg=bloom/.test(location.search) ? "gl_FragColor = vec4(b.rgb * 4.0, 1.0); }" : "gl_FragColor = texture2D(baseTexture, vUv) + b; }")
  }), "baseTexture");
  mixPass.needsSwap = true;

  const finalComposer = new EffectComposer(renderer);
  finalComposer.addPass(renderScene);
  finalComposer.addPass(mixPass);
  finalComposer.addPass(new OutputPass());

  const black = new THREE.Color(0x000000);

  // Tight hero framing. Phone no longer fits the full wings in width (that pushed her into a small mid-screen doll).
  // Head-to-mid-thigh fills the band above the chat dock; her feet sit just above the chat dock.
  function frame(w, h) {
    const portrait = h > w; camera.aspect = w / h; camera.fov = portrait ? 34 : 26; camera.updateProjectionMatrix();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let visH, ty;
    if (portrait) { visH = H * 1.26; ty = H * 0.53; } // headroom under the gesture row; hem sits toward the chat dock
    else { visH = H * 0.92; ty = H * 0.62; }
    const dist = visH / (2 * tanV);
    camera.position.set(0, ty + H * 0.02, dist); controls.target.set(0, ty, 0); controls.update();
  }
  function resize() {
    const w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    const pr = renderer.getPixelRatio();
    finalComposer.setPixelRatio(pr); finalComposer.setSize(w, h);
    const bq = hd ? 1 : 0.5;
    bloomComposer.setPixelRatio(pr * bq); bloomComposer.setSize(w, h);
    frame(w, h);
  }
  resize(); addEventListener("resize", resize);
  let dimT = 1, dim = 1, night = false, t = 0, running = true, fpsFrames = 0, fpsWin = 0, fps = 0;
  const timer = new THREE.Timer();
  (function tick(ts) {
    if (!running) return;
    requestAnimationFrame(tick); if (document.hidden) return;
    timer.update(ts); const dt = Math.min(timer.getDelta(), 0.05); t += dt;
    fpsFrames++; fpsWin += dt; if (fpsWin >= 0.5) { fps = fpsFrames / fpsWin; fpsFrames = 0; fpsWin = 0; }
    ara.update();
    layers[0].rotation.y += dt * 0.004; layers[1].rotation.y += dt * 0.008; layers[2].rotation.y += dt * 0.03;
    dim += (dimT - dim) * 0.05; renderer.toneMappingExposure = EXPO * dim * (night ? 0.8 : 1);
    controls.update();
    aura.quaternion.copy(camera.quaternion);
    faceOff.set(0.3, 0.12, 0).applyQuaternion(camera.quaternion); face.position.copy(camera.position).add(faceOff); face.target.position.copy(faceAim);
    scene.background = black;
    scene.traverse(darkenNonBloomed); glitOnly.value = 1;
    bloomComposer.render();
    glitOnly.value = 0; scene.traverse(restoreMaterial);
    scene.background = backdrop;
    finalComposer.render();
  })();
  ara.setCamera(camera);
  return {
    camera, renderer, composer: finalComposer, bloom: bloomPass, floor, controls,
    setDim(on) { dimT = on ? 0.45 : 1; },
    setNight(on) { night = !!on; rim.intensity = night ? 8 : (hd ? 6.5 : 5); key.intensity = night ? (hd ? 6.5 : 5) : (hd ? 9 : 7); face.intensity = (night ? 0.75 : 1) * (hd ? 1.5 : 1.8); bloomPass.strength = night ? (hd ? 0.34 : 0.26) : bloomStrength; },
    get state() { return { tris: renderer.info.render.triangles, draws: renderer.info.render.calls, fps }; },
    dispose() {
      running = false;
      try { renderer.dispose(); } catch (e) {}
      try { canvas.remove(); } catch (e) {}
    }
  };
}
