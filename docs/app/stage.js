// Ara's studio stage: she is the whole frame. Overhead spotlight on a red floor, soft face key,
// silver/violet/ice rims for the wings and gown, drifting motes. three.js r186 (MIT).
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

export function mountStage(container, ara, { hd = true } = {}) {
  const canvas = document.createElement("canvas"); canvas.id = "gl"; container.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, hd ? 2 : 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.32;
  const H = ara.height || 1.7;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);

  scene.add(new THREE.HemisphereLight(0xe8ecff, 0x2a0610, 0.18));
  const key = new THREE.SpotLight(0xfff3ea, 16, 12, 0.4, 0.55, 1.5); key.position.set(0.5, H + 2.6, 2.0); key.target.position.set(0, H * 0.6, 0);
  key.castShadow = true; key.shadow.mapSize.set(hd ? 2048 : 1024, hd ? 2048 : 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; scene.add(key, key.target);
  const face = new THREE.DirectionalLight(0xfff0ea, 0.45); face.position.set(0.3, H, 3); face.target.position.set(0, H * 0.9, 0); scene.add(face, face.target);
  const fill = new THREE.DirectionalLight(0xdfe4ff, 0.25); fill.position.set(-2.4, H * 0.9, 1.6); scene.add(fill);
  const rimV = new THREE.SpotLight(0x8f6bff, 9, 9, 0.7, 0.85, 1.4); rimV.position.set(-1.6, H + 0.8, -1.8); rimV.target.position.set(0, H * 0.75, 0); scene.add(rimV, rimV.target);
  const rimC = new THREE.SpotLight(0x9fe8ff, 7, 9, 0.7, 0.85, 1.4); rimC.position.set(1.7, H + 0.4, -1.6); rimC.target.position.set(0, H * 0.75, 0); scene.add(rimC, rimC.target);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(5, 96), new THREE.MeshStandardMaterial({ color: 0x8a0d1c, roughness: 0.36, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  scene.fog = new THREE.Fog(0x05060c, 4, 11);
  scene.add(ara.root);

  // motes
  const n = hd ? 240 : 110, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = 0.4 + Math.random() * 1.4; pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = Math.random() * 2.6; pos[i * 3 + 2] = Math.sin(a) * r - 0.2; }
  const mg = new THREE.BufferGeometry(); mg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const motes = new THREE.Points(mg, new THREE.PointsMaterial({ color: 0xdfe8ff, size: hd ? 0.011 : 0.016, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending })); scene.add(motes);

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.08; controls.rotateSpeed = 0.55; controls.zoomSpeed = 0.7;
  controls.minDistance = 0.9; controls.maxDistance = 6; controls.minPolarAngle = Math.PI * 0.3; controls.maxPolarAngle = Math.PI * 0.56;
  let composer = null;
  if (hd) { composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.12, 0.4, 0.96)); composer.addPass(new OutputPass()); }
  // tight hero framing: head to hips with wings in frame, camera at her eye level (you are her guest)
  function frame(w, h) {
    const portrait = h > w; camera.aspect = w / h; camera.fov = portrait ? 36 : 26; camera.updateProjectionMatrix();
    const fitH = H * (portrait ? 0.78 : 0.62), dist = fitH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const ty = H * (portrait ? 0.68 : 0.72);
    camera.position.set(0, H * 0.9, dist); controls.target.set(0, ty, 0); controls.update();
  }
  function resize() { const w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight; renderer.setSize(w, h, false); composer && composer.setSize(w, h); frame(w, h); }
  resize(); addEventListener("resize", resize);
  let dimT = 1, dim = 1, night = false;
  const clock = new THREE.Clock();
  (function tick() {
    requestAnimationFrame(tick); if (document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    ara.update(); motes.rotation.y += dt * 0.03;
    dim += (dimT - dim) * 0.05; renderer.toneMappingExposure = 0.9 * dim * (night ? 0.8 : 1);
    controls.update(); composer ? composer.render() : renderer.render(scene, camera);
  })();
  ara.setCamera(camera);
  return {
    camera, renderer,
    setDim(on) { dimT = on ? 0.45 : 1; },
    setNight(on) { night = !!on; rimV.intensity = night ? 13 : 9; key.intensity = night ? 11 : 16; },
    get state() { return { tris: renderer.info.render.triangles, draws: renderer.info.render.calls }; }
  };
}
