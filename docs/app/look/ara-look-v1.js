// Ara look v1: real-time look development for Ara's 3D body (three.js r160+, tested r186). Rapid R&D Lookdev, 2026-11-29.
// Target: Ara_FullBody_Holographic.jpg + Ara_CloseUp_Wink.jpg. Starfield + glitter trails, glittering pale skin with soft
// warmth, holographic thin-film gown, glowing veined wings, cool HDR environment, key/rim/spot rig, AgX tone mapping,
// threshold bloom tuned so skin never blooms (only glints, stars, wing veins), display-space colour grade.
// Mesh-agnostic: binds ONLY by material name (M_skin, M_gown, M_sheer, M_wing, M_hair, ara_hair_cards, ara_sleeve_sheer,
// cornea/eye if present). Glitter is hashed in rest-pose object space, so no UV or per-vertex assumptions.
// Everything is procedural (no external assets, no network). Fully revertible: handle.revert().
//
// Usage (after mountStage in ara.js):  const { applyAraLook } = await import("./look/ara-look.js");
//   window.__araLook = applyAraLook(stage, ara3d, { tier: "auto" | "phone" | "desktop" });
import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

export const LOOK_VERSION = "v1";
// ---- tuning (all values documented in README) ----
export const TUNING = {
  toneMapping: "agx", exposure: 1.12,               // stage keeps writing 0.85*dim; we rescale it to this
  envIntensity: 0.6, bgStars: true,
  bloom: { strength: 0.7, radius: 0.55, threshold: 0.92, phoneStrength: 0.55 },
  key: { color: 0xf6f3ff, intensity: 7, pos: [0.9, 1.25, 2.6] },        // positions are multiples of her height H
  face: { color: 0xfff2ee, intensity: 0.7 },                              // warm-ish soft front fill (skin warmth)
  rimL: { color: 0xc4d4ff, intensity: 8, pos: [-1.3, 1.05, -1.4] },
  rimR: { color: 0xe4dcff, intensity: 8, pos: [1.3, 0.95, -1.4] },
  back: { color: 0xe8ecff, intensity: 8, pos: [0, 0.75, -2.0] },
  hemi: { sky: 0xe2e5ff, ground: 0x0b0a18, intensity: 0.28 },
  skin: { tint: 0xf5f2f6, roughness: 0.58, sheen: 0.4, sheenColor: 0xf2e8ff, warm: 0xffc9b8, warmAmt: 0.2,
    glitter: 2.0, glitterDensity: 900, glitterTint: 0xf2eeff },
  gown: { iridescence: 1.0, ior: 1.32, thick: [300, 900], roughness: 0.4, metalness: 0.15, glow: 0.16, glitter: 2.4 },
  sheer: { opacity: 0.2, glitter: 1.8 },
  wing: { glow: 0.8, opacity: 0.6, glitter: 1.8 },
  eye: { iris: 0x8a9db0, irisInner: 0x6f8396, limbal: 0x26303c, sclera: 0xd9dce4, irisAngle: 0.50, pupilAngle: 0.15 }, // identity lock: blue-grey
  hair: { tint: 0xe7e9f3, sheenColor: 0xe0e6ff, glitter: 0.35 },
  grade: { lift: [0.008, 0.007, 0.018], gamma: [1.0, 1.0, 0.99], gain: [1.0, 0.99, 1.01], sat: 0.95,
    shadowTint: [0.46, 0.44, 0.58], highTint: [1.0, 1.0, 1.0], split: 0.1, vignette: 0.35 },
  trails: { count: 2600, phoneCount: 900 }, stars: { count: 3200, phoneCount: 1100 },
};

const MAT_NAMES = { skin: /^M_skin$/, gown: /^M_gown$/, sheer: /^(M_sheer|ara_sleeve_sheer)$/, wing: /^M_wing$/,
  hair: /^(M_hair|ara_hair_cards)$/, cornea: /cornea|eye_?wet|eye_?gloss/i,
  iris: /^(?!.*(lash|lid|brow))(M_)?(ara_)?(iris|eyeball|eye_?ball|eyes?)(_[LR])?$/i };
// identity lock: blue-grey iris. Used only when an eye mesh has NO colour map of its own.
export const IRIS_BLUE_GREY = 0x8a9db0;

const time = { value: 0 };
// ---- glitter / subsurface shader patch (onBeforeCompile, chains any earlier patch) ----
function glitterPatch(mat, { glitter = 1, density = 900, tint = 0xffffff, warm = null, warmAmt = 0, rim = 0, rimColor = 0xc8c0ff }) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => "";
  const key = `aralook|${glitter}|${density}|${!!warm}|${rim}`;
  mat.customProgramCacheKey = () => prevKey() + key;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    Object.assign(sh.uniforms, { uLookTime: time, uGlit: { value: glitter }, uGlitDen: { value: density },
      uGlitTint: { value: new THREE.Color(tint) }, uWarm: { value: new THREE.Color(warm || 0) }, uWarmAmt: { value: warmAmt },
      uRim: { value: rim }, uRimCol: { value: new THREE.Color(rimColor) } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLookRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLookRest = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vLookRest; uniform float uLookTime, uGlit, uGlitDen, uWarmAmt, uRim; uniform vec3 uGlitTint, uWarm, uRimCol;
float lkH(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 lkH3(vec3 p){ return vec3(lkH(p), lkH(p + 17.31), lkH(p + 41.7)); }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{ vec3 V = normalize(vViewPosition); float ndv = clamp(dot(normal, V), 0.0, 1.0);
  // glitter: one random flake per cell in rest-pose space; a flake flashes when its random normal faces the viewer
  vec3 gp = vLookRest * uGlitDen; vec3 cell = floor(gp); vec3 h = lkH3(cell);
  float cellPx = length(fwidth(gp));                          // cells per pixel: fade flakes that get sub-pixel (no shimmer)
  float lod = 1.0 - smoothstep(0.6, 1.6, cellPx);
  vec3 fn = normalize(normal + (h - 0.5) * 1.6);
  float d = length(fract(gp) - (0.25 + 0.5 * h.zxy));
  float spot = smoothstep(0.32, 0.0, d);
  float flash = pow(clamp(dot(fn, V), 0.0, 1.0), 24.0);
  float tw = 0.55 + 0.45 * sin(uLookTime * (1.5 + 3.0 * h.y) + h.x * 6.2831);
  float g = spot * flash * tw * step(0.55, h.z) * lod;
  vec3 gc = mix(uGlitTint, mix(vec3(0.75, 0.82, 1.0), vec3(0.88, 0.74, 1.0), h.x), 0.45);
  totalEmissiveRadiance += gc * g * uGlit * 3.0;
  totalEmissiveRadiance += uGlitTint * (h.z * h.x) * 0.035 * uGlit * lod; // fine micro-shimmer floor
  // soft subsurface warmth: faces toward the viewer glow faintly warm through the cool skin
  totalEmissiveRadiance += uWarm * uWarmAmt * pow(ndv, 1.5) * diffuseColor.rgb;
  // fresnel rim (wings / gown edges catch the cosmic light)
  totalEmissiveRadiance += uRimCol * uRim * pow(1.0 - ndv, 3.0);
}`).replace("#include <dithering_fragment>", `#include <dithering_fragment>
  // firefly guard: no NaN / runaway specular pixel may reach the bloom (keeps the halo soft, never a blow-out)
  gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 6.0); if (any(isnan(gl_FragColor.rgb))) gl_FragColor.rgb = vec3(0.0);`);
  };
  mat.needsUpdate = true;
}

function toPhysical(m, extra) {
  if (m.isMeshPhysicalMaterial) { const p = m.clone(); Object.assign(p, extra); p.name = m.name; return p; }
  const p = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(p, m);
  p.defines = { STANDARD: "", PHYSICAL: "" }; p.name = m.name; Object.assign(p, extra); p.needsUpdate = true; return p;
}

function upgradeMaterial(m, phone, T) {
  const n = m.name || "";
  if (MAT_NAMES.skin.test(n)) {
    const p = toPhysical(m, { color: new THREE.Color(T.skin.tint), roughness: T.skin.roughness, metalness: 0,
      sheen: phone ? 0 : T.skin.sheen, sheenRoughness: 0.55, sheenColor: new THREE.Color(T.skin.sheenColor),
      specularIntensity: 0.32, specularColor: new THREE.Color(0xf6f2ff), clearcoat: 0, clearcoatRoughness: 0.4,
      emissive: new THREE.Color(0x000000), envMapIntensity: 0.7 });
    glitterPatch(p, { glitter: T.skin.glitter * (phone ? 0.8 : 1), density: T.skin.glitterDensity, tint: T.skin.glitterTint, warm: T.skin.warm, warmAmt: T.skin.warmAmt });
    return p;
  }
  if (MAT_NAMES.gown.test(n)) {
    const p = toPhysical(m, { iridescence: T.gown.iridescence, iridescenceIOR: T.gown.ior, iridescenceThicknessRange: T.gown.thick,
      roughness: T.gown.roughness, metalness: T.gown.metalness, envMapIntensity: 2.6,
      clearcoat: phone ? 0 : 0.2, clearcoatRoughness: 0.3, sheen: phone ? 0 : 0.5, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xd9dcff),
      color: (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiply(new THREE.Color(0xc9cde6)),
      emissive: new THREE.Color(0xb7b8ff), emissiveMap: m.map || null, emissiveIntensity: T.gown.glow });
    glitterPatch(p, { glitter: T.gown.glitter, density: 260, tint: 0xeef0ff, rim: 0.3, rimColor: 0xb9b0ff });
    return p;
  }
  if (MAT_NAMES.sheer.test(n)) {
    const p = toPhysical(m, { iridescence: 0.9, iridescenceIOR: 1.3, iridescenceThicknessRange: [220, 600], roughness: 0.25,
      sheen: phone ? 0 : 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xeef0ff), metalness: 0.1,
      color: new THREE.Color(0xa9afd6), transparent: true, opacity: T.sheer.opacity, depthWrite: false, side: THREE.DoubleSide,
      emissive: new THREE.Color(0x000000) });
    glitterPatch(p, { glitter: T.sheer.glitter, density: 260, tint: 0xeef0ff, rim: 0.4, rimColor: 0xa9b8ff });
    return p;
  }
  if (MAT_NAMES.wing.test(n)) {
    const p = toPhysical(m, { emissive: new THREE.Color(0xd8dcff), emissiveMap: m.map || null, emissiveIntensity: T.wing.glow,
      iridescence: 1.0, iridescenceIOR: 1.35, iridescenceThicknessRange: [240, 720], roughness: 0.3, metalness: 0.0, specularIntensity: 0.45,
      color: (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiply(new THREE.Color(0xb8bde0)),
      transparent: true, opacity: Math.min(m.opacity ?? 1, T.wing.opacity), depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
    glitterPatch(p, { glitter: T.wing.glitter, density: 220, tint: 0xeef4ff, rim: 0.6, rimColor: 0x9fb2ff });
    return p;
  }
  if (MAT_NAMES.hair.test(n)) {
    const p = toPhysical(m, { color: (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiply(new THREE.Color(T.hair.tint)),
      roughness: 0.4, metalness: 0.1, sheen: phone ? 0.3 : 0.5, sheenRoughness: 0.3, sheenColor: new THREE.Color(T.hair.sheenColor),
      anisotropy: phone ? 0 : 0.25, anisotropyRotation: Math.PI / 2, specularIntensity: 0.55, emissive: new THREE.Color(0x000000), envMapIntensity: 1.1 });
    glitterPatch(p, { glitter: phone ? 0 : T.hair.glitter, density: 700, tint: 0xf4f6ff });
    return p;
  }
  // Eyes are optional (guarded): these branches only run if the GLB contains eye meshes with these material names
  // (expected from Base Body's ara-eyes-v2.glb: "cornea"/"M_cornea" and "iris"/"M_iris"/"M_eye"/"eyeball", _L/_R allowed).
  if (MAT_NAMES.cornea.test(n)) { // clear wet dome: catches the key/env as a crisp catchlight
    return toPhysical(m, { color: new THREE.Color(0xffffff), roughness: 0.0, metalness: 0, ior: 1.376, specularIntensity: 1,
      clearcoat: 1, clearcoatRoughness: 0.0, envMapIntensity: 2.2, transparent: true, depthWrite: false,
      ...(phone ? { opacity: 0.12, transmission: 0 } : { transmission: 1, thickness: 0.0005, opacity: 1 }) });
  }
  if (MAT_NAMES.iris.test(n)) {
    return toPhysical(m, { color: m.map ? (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)) : new THREE.Color(IRIS_BLUE_GREY),
      roughness: 0.35, clearcoat: phone ? 0.6 : 1, clearcoatRoughness: 0.03, envMapIntensity: 1.2, emissive: new THREE.Color(0x000000) });
  }
  return m; // untouched (mouth interior etc.)
}

// ---- eyes: procedural blue-grey iris / dark limbal ring / pupil / sclera on an eyeball pivoted at its centre, front = +Z.
// Glossy clearcoat acts as the cornea: the key + face lights give a crisp catchlight. No textures needed.
export const EYE_MESH = /^eye_[LR](\.\d+)?$/;
function eyeMaterial(phone, T) {
  const p = new THREE.MeshPhysicalMaterial({ name: "ara_look_eye", color: 0xffffff, roughness: 0.28, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.04, specularIntensity: 1, ior: 1.376, envMapIntensity: 1.3 });
  const E = T.eye;
  p.customProgramCacheKey = () => "aralook-eye";
  p.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uIris: { value: new THREE.Color(E.iris) }, uIrisIn: { value: new THREE.Color(E.irisInner) },
      uLimbal: { value: new THREE.Color(E.limbal) }, uSclera: { value: new THREE.Color(E.sclera) }, uIR: { value: E.irisAngle }, uPR: { value: E.pupilAngle } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vEyeP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvEyeP = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vEyeP; uniform vec3 uIris, uIrisIn, uLimbal, uSclera; uniform float uIR, uPR;
float eyH(float x){ return fract(sin(x * 91.17) * 43758.55); }`).replace("#include <color_fragment>", `#include <color_fragment>
{ vec3 d = normalize(vEyeP); float a = acos(clamp(d.z, -1.0, 1.0)); float th = atan(d.y, d.x);
  float k = floor(th * 9.549 * 4.0); float fib = mix(0.82, 1.12, eyH(k)) * mix(0.9, 1.08, eyH(k * 1.7 + 3.0));
  float r = a / uIR;                                            // 0 centre .. 1 limbus
  vec3 iris = mix(uIrisIn, uIris, smoothstep(0.25, 0.7, r)) * fib;
  iris = mix(iris, uLimbal, smoothstep(0.78, 0.98, r));          // dark limbal ring
  vec3 c = mix(iris, uSclera, smoothstep(0.98, 1.06, r));
  c = mix(vec3(0.015, 0.017, 0.02), c, smoothstep(uPR * 0.9, uPR * 1.15, a)); // pupil
  c *= mix(1.0, 0.82, smoothstep(1.3, 2.6, r));                  // sclera darkens toward the back (no glowing whites)
  diffuseColor.rgb = c; }`).replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 6.0);");
  };
  return p;
}
// Attach an eye GLB scene (meshes eye_L / eye_R in rig rest world space) to the head bone, preserving the rest placement.
function attachEyes(root, eyesScene, mat) {
  let skinned = null, headIdx = -1;
  root.traverse((o) => { if (!skinned && o.isSkinnedMesh && o.skeleton) { const i = o.skeleton.bones.findIndex((b) => b.name === "head"); if (i >= 0) { skinned = o; headIdx = i; } } });
  if (!skinned) return [];
  const head = skinned.skeleton.bones[headIdx], inv = skinned.skeleton.boneInverses[headIdx];
  const out = []; eyesScene.updateMatrixWorld(true);
  const list = []; eyesScene.traverse((o) => { if (o.isMesh && (EYE_MESH.test(o.name) || EYE_MESH.test(o.parent && o.parent.name || ""))) list.push(o); });
  for (const o of list) {
    // rest world -> bind space (mesh bindMatrix) -> head-bone local
    const bindInv = skinned.bindMatrixInverse; const m = new THREE.Matrix4().multiplyMatrices(inv, bindInv).multiply(o.matrixWorld);
    const e = new THREE.Mesh(o.geometry, mat); e.name = o.name.replace(/\.\d+$/, ""); e.userData.araLook = true; e.frustumCulled = false;
    m.decompose(e.position, e.quaternion, e.scale); head.add(e); out.push(e);
  }
  return out;
}

// ---- procedural environment: dark space with lavender / ice / white light panels (gives the thin film its colours) ----
function makeEnv(renderer, phone) {
  const s = new THREE.Scene(); s.background = new THREE.Color(0x05040c);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const panel = (c, i, pos, scl) => { const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) })); m.position.set(...pos); m.scale.set(...scl); m.lookAt(0, 0, 0); s.add(m); };
  panel(0xf2f0ff, 6, [2.5, 3, 4], [2.5, 2.5, 0.1]);      // big soft key softbox, front-right-up
  panel(0x9fb6ff, 5, [-5, 1.5, -3], [1, 4, 0.1]);        // ice strip left-back
  panel(0xc7a6ff, 5, [5, 1, -3], [1, 4, 0.1]);           // lavender strip right-back
  panel(0x7fe0ff, 2.5, [0, -4, 1], [5, 0.1, 5]);         // faint cyan floor bounce (thin-film greens/cyans)
  panel(0xffc8e6, 2, [-3, 4, 3], [1.5, 1.5, 0.1]);       // pink kicker (holographic pinks)
  const pm = new THREE.PMREMGenerator(renderer); const rt = pm.fromScene(s, 0.03, 0.1, 100, { size: phone ? 64 : 128 }); pm.dispose();
  box.dispose(); return rt;
}

function dotTex(size = 64) {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
  const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.18, "rgba(255,255,255,.8)"); r.addColorStop(0.45, "rgba(255,255,255,.12)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, size, size);
  // 4-point star cross for the brightest sparkles
  g.globalCompositeOperation = "lighter"; g.fillStyle = "rgba(255,255,255,.55)";
  g.fillRect(size / 2 - 0.6, 2, 1.2, size - 4); g.fillRect(2, size / 2 - 0.6, size - 4, 1.2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// twinkling point sprites (stars + glitter trails share one shader; one draw call each)
function sparkleMaterial(map, sizeScale) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time, uMap: { value: map }, uScale: { value: sizeScale } },
    vertexShader: `attribute vec3 color; attribute vec2 seed; varying vec3 vC; varying float vA; uniform float uTime, uScale;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        float tw = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(uTime * (0.8 + seed.y * 2.6) + seed.x * 6.2831), 2.0);
        vC = color * tw; vA = tw; gl_PointSize = clamp(seed.y * uScale * 300.0 / -mv.z, 1.0, 48.0); }`,
    fragmentShader: `uniform sampler2D uMap; varying vec3 vC; varying float vA;
      void main(){ vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vC * t.rgb * t.a, 1.0); }` });
}
function points(pos, col, seed, mat) {
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setAttribute("seed", new THREE.BufferAttribute(seed, 2));
  const p = new THREE.Points(g, mat); p.frustumCulled = false; return p;
}
const PAL = [0xffffff, 0xd6e4ff, 0xbfaeff, 0xa8dcff, 0xe3c8ff].map((c) => new THREE.Color(c));
function makeStars(n, H) { // deep shell behind and around, slight bias to the background
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), seed = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const r = 6 + Math.random() * 22, u = Math.random() * 2 - 1, a = Math.random() * 6.2831, s = Math.sqrt(1 - u * u);
    pos[i * 3] = Math.cos(a) * s * r; pos[i * 3 + 1] = H * 0.6 + u * r; pos[i * 3 + 2] = -Math.abs(Math.sin(a) * s * r) * 0.9 - 2;
    const c = PAL[(Math.random() * PAL.length) | 0], b = Math.pow(Math.random(), 2.2) * 2.4 + 0.15;
    col.set([c.r * b, c.g * b, c.b * b], i * 3); seed.set([Math.random(), 0.25 + Math.pow(Math.random(), 4) * 1.6], i * 2);
  }
  return [pos, col, seed];
}
function makeTrails(n, H) { // flowing glitter ribbons that spiral around her like the reference's sparkle streams
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), seed = new Float32Array(n * 2);
  const RIB = 7;
  for (let i = 0; i < n; i++) {
    const k = i % RIB, t = Math.random(), ph = k * 0.897 + (k % 2) * 1.3;
    const y = H * (0.02 + t * 1.05), R = 0.38 + 0.32 * Math.sin(t * 3.1 + ph) + (k % 3) * 0.12;
    const ang = ph + t * (5.5 + k * 0.4) * (k % 2 ? 1 : -1);
    const j = 0.035 + 0.05 * Math.random();
    let x = Math.cos(ang) * R + (Math.random() - 0.5) * j, z = Math.sin(ang) * R * 0.55 + (Math.random() - 0.5) * j - 0.15;
    if (z > 0.25 && y > H * 0.8) z = 0.25 - (z - 0.25); // never in front of her face
    pos.set([x, y + (Math.random() - 0.5) * j, z], i * 3);
    const c = PAL[(Math.random() * PAL.length) | 0], b = 0.6 + Math.pow(Math.random(), 3) * 3.2;
    col.set([c.r * b, c.g * b, c.b * b], i * 3); seed.set([Math.random(), 0.04 + Math.pow(Math.random(), 5) * 0.5], i * 2);
  }
  return [pos, col, seed];
}
function makeBokeh(n, H) { // large soft violet orbs, out of focus
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), seed = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1; pos.set([side * (0.7 + Math.random() * 1.6), H * (0.05 + Math.random() * 1.1), -0.8 - Math.random() * 2.5], i * 3);
    const c = new THREE.Color().setHSL(0.70 + Math.random() * 0.08, 0.6, 0.62), b = 0.18 + Math.random() * 0.25;
    col.set([c.r * b, c.g * b, c.b * b], i * 3); seed.set([Math.random(), 0.6 + Math.random() * 0.9], i * 2);
  }
  return [pos, col, seed];
}
function softDisc(size = 64) {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
  const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  r.addColorStop(0, "rgba(255,255,255,.9)"); r.addColorStop(0.75, "rgba(255,255,255,.75)"); r.addColorStop(0.92, "rgba(255,255,255,.35)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, size, size); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function spaceBg() {
  const c = document.createElement("canvas"); c.width = 256; c.height = 512; const g = c.getContext("2d");
  g.fillStyle = "#020107"; g.fillRect(0, 0, 256, 512);
  for (const [x, y, r, col] of [[128, 200, 230, "rgba(34,30,78,.55)"], [70, 380, 160, "rgba(52,30,92,.28)"], [200, 110, 140, "rgba(22,40,90,.25)"]]) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---- display-space colour grade (runs after OutputPass: input is tone-mapped sRGB) ----
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uLift: { value: new THREE.Vector3() }, uGamma: { value: new THREE.Vector3(1, 1, 1) },
    uGain: { value: new THREE.Vector3(1, 1, 1) }, uSat: { value: 1 }, uShadow: { value: new THREE.Vector3() },
    uHigh: { value: new THREE.Vector3(1, 1, 1) }, uSplit: { value: 0 }, uVig: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 uLift, uGamma, uGain, uShadow, uHigh; uniform float uSat, uSplit, uVig; varying vec2 vUv;
    void main(){ vec4 t = texture2D(tDiffuse, vUv); vec3 c = t.rgb;
      c = pow(max(c * uGain + uLift * (1.0 - c), 0.0), 1.0 / uGamma);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = mix(c, c * mix(uShadow * 2.0, uHigh, smoothstep(0.0, 0.65, l)), uSplit);
      vec2 d = vUv - 0.5; c *= 1.0 - uVig * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), t.a); }` };

export function detectTier() {
  const phone = matchMedia("(max-width: 820px)").matches || /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
  const low = (navigator.deviceMemory && navigator.deviceMemory < 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 6);
  return phone || low ? "phone" : "desktop";
}

export function applyAraLook(stage, ara, opts = {}) {
  const T = Object.assign({}, TUNING, opts.tuning || {});
  const tier = !opts.tier || opts.tier === "auto" ? detectTier() : opts.tier, phone = tier === "phone";
  const { renderer, composer, bloom, camera } = stage; const root = ara.root;
  let scene = root; while (scene.parent) scene = scene.parent;
  const H = ara.height || stage.height || 1.7;
  const undo = [];
  const set = (obj, k, v) => { const old = obj[k]; undo.push(() => { obj[k] = old; }); obj[k] = v; };

  // renderer: AgX (or ACES) tone mapping, sRGB output; the stage writes toneMappingExposure=0.85*dim each frame,
  // so intercept it and rescale to our exposure (keeps the stage's dim / night behaviour).
  set(renderer, "toneMapping", T.toneMapping === "aces" ? THREE.ACESFilmicToneMapping : THREE.AgXToneMapping);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  let expRaw = renderer.toneMappingExposure;
  const desc = Object.getOwnPropertyDescriptor(renderer, "toneMappingExposure");
  Object.defineProperty(renderer, "toneMappingExposure", { configurable: true, enumerable: true,
    get: () => (expRaw / 0.85) * T.exposure, set: (v) => { expRaw = v; } });
  undo.push(() => { delete renderer.toneMappingExposure; if (desc) Object.defineProperty(renderer, "toneMappingExposure", desc); renderer.toneMappingExposure = expRaw; });
  if (!phone) { const pr = Math.min(devicePixelRatio || 1, 2); if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); } }

  // environment + background
  const envRT = makeEnv(renderer, phone);
  set(scene, "environment", envRT.texture); set(scene, "environmentIntensity", T.envIntensity);
  const bg = spaceBg(); set(scene, "background", bg);

  // lights: hide the stage's and body's lights (body.js keeps writing its spot's intensity, so use visible), add our rig
  scene.traverse((o) => { if (o.isLight && !o.userData.araLook) set(o, "visible", false); });
  // the stage's own star shells and bokeh sprites are replaced by ours
  scene.traverse((o) => { if ((o.isPoints || o.isSprite) && !o.userData.araLook) set(o, "visible", false); });
  const rig = new THREE.Group(); rig.name = "ara_look_rig"; rig.userData.araLook = true;
  const P = (p) => new THREE.Vector3(p[0] * H, p[1] * H, p[2] * H);
  const spot = (cfg, angle, pen) => { const l = new THREE.SpotLight(cfg.color, cfg.intensity, 12, angle, pen, 1.6); l.position.copy(P(cfg.pos)); l.target.position.set(0, H * 0.72, 0); l.userData.araLook = true; rig.add(l, l.target); return l; };
  const key = spot(T.key, 0.42, 0.8); key.target.position.set(0, H * 0.82, 0);
  const rimL = spot(T.rimL, 0.6, 0.9), rimR = spot(T.rimR, 0.6, 0.9), back = spot(T.back, 0.75, 0.95);
  const face = new THREE.DirectionalLight(T.face.color, T.face.intensity); face.position.set(0.1 * H, H, 3); face.target.position.set(0, H * 0.9, 0); rig.add(face, face.target);
  const hemi = new THREE.HemisphereLight(T.hemi.sky, T.hemi.ground, T.hemi.intensity); rig.add(hemi);
  scene.add(rig); undo.push(() => scene.remove(rig));

  // materials (by name only)
  const swapped = new Map(), created = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.araLook) return;
    const orig = o.material; const list = [].concat(orig);
    const next = list.map((m) => { if (!m) return m; if (!swapped.has(m)) { const p = upgradeMaterial(m, phone, T); swapped.set(m, p); if (p !== m) created.push(p); } return swapped.get(m); });
    o.material = Array.isArray(orig) ? next : next[0];
    undo.push(() => { o.material = orig; });
  });

  // eyes: bind by mesh name if they are in the body GLB; else attach opts.eyes (a loaded glTF scene) to the head bone
  const eyeMat = eyeMaterial(phone, T); created.push(eyeMat); const eyes = [];
  root.traverse((o) => { if (o.isMesh && EYE_MESH.test(o.name)) { const orig = o.material; o.material = eyeMat; eyes.push(o); undo.push(() => { o.material = orig; }); } });
  if (!eyes.length && opts.eyes) { const added = attachEyes(root, opts.eyes, eyeMat); added.forEach((e) => { eyes.push(e); undo.push(() => e.parent && e.parent.remove(e)); }); }

  // starfield, glitter trails, bokeh (3 draw calls total)
  const fx = new THREE.Group(); fx.name = "ara_look_fx"; fx.userData.araLook = true;
  const dot = dotTex(), disc = softDisc();
  const stars = points(...makeStars(phone ? T.stars.phoneCount : T.stars.count, H), sparkleMaterial(dot, 0.14));
  const trails = points(...makeTrails(phone ? T.trails.phoneCount : T.trails.count, H), sparkleMaterial(dot, 0.16));
  const bokeh = points(...makeBokeh(phone ? 8 : 16, H), sparkleMaterial(disc, 0.09));
  for (const p of [stars, trails, bokeh]) { p.userData.araLook = true; fx.add(p); }
  stars.renderOrder = -2; bokeh.renderOrder = -1;
  scene.add(fx); undo.push(() => scene.remove(fx));

  // bloom: threshold-based on HDR (pre tone mapping) values; skin stays under threshold, glints/stars/veins go over
  if (bloom) { set(bloom, "strength", phone ? T.bloom.phoneStrength : T.bloom.strength); set(bloom, "radius", T.bloom.radius); set(bloom, "threshold", T.bloom.threshold); }
  // grade pass after OutputPass
  const grade = new ShaderPass(GradeShader); const G = T.grade, u = grade.uniforms;
  u.uLift.value.set(...G.lift); u.uGamma.value.set(...G.gamma); u.uGain.value.set(...G.gain); u.uSat.value = G.sat;
  u.uShadow.value.set(...G.shadowTint); u.uHigh.value.set(...G.highTint); u.uSplit.value = G.split; u.uVig.value = G.vignette;
  composer.addPass(grade); undo.push(() => { composer.removePass(grade); });
  // stage's night mode sets bloom.strength; keep it sane by clamping each frame
  const t0 = performance.now(); const render0 = composer.render.bind(composer);
  composer.render = (dt) => {
    time.value = (performance.now() - t0) / 1000;
    if (bloom) bloom.strength = Math.min(bloom.strength, 0.9);
    fx.rotation.y = Math.sin(time.value * 0.05) * 0.15;
    trails.rotation.y = time.value * 0.04;
    render0(dt);
  };
  undo.push(() => { composer.render = render0; });

  const handle = {
    version: LOOK_VERSION, tier, tuning: T, grade, lights: { key, rimL, rimR, back, face, hemi },
    report() {
      const tx = []; created.forEach((m) => ["map", "normalMap", "roughnessMap", "emissiveMap", "alphaMap"].forEach((k) => { const t = m[k]; if (t && t.image) tx.push(`${m.name}.${k} ${t.image.width}x${t.image.height}`); }));
      return { version: LOOK_VERSION, tier, eyes: eyes.map((e) => e.name), passes: composer.passes.map((p) => p.constructor.name), materials: created.map((m) => m.name),
        particles: { stars: stars.geometry.attributes.position.count, trails: trails.geometry.attributes.position.count }, textures: [...new Set(tx)],
        bloom: bloom ? { s: bloom.strength, r: bloom.radius, t: bloom.threshold, res: bloom.resolution ? [bloom.resolution.x, bloom.resolution.y] : null } : null,
        toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure, pixelRatio: renderer.getPixelRatio() };
    },
    revert() { while (undo.length) undo.pop()(); created.forEach((m) => m.dispose()); envRT.dispose(); bg.dispose(); dot.dispose(); disc.dispose();
      [stars, trails, bokeh].forEach((p) => { p.geometry.dispose(); p.material.dispose(); }); },
  };
  console.info("[look] Ara look", LOOK_VERSION, "applied, tier", tier);
  return handle;
}
