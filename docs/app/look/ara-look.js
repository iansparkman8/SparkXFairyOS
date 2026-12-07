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
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
// Licence-clean assets beside this module (env/): NASA SVS Deep Star Maps 2020 (public domain US-gov imagery; credit
// "NASA/Goddard Space Flight Center Scientific Visualization Studio"; Gaia DR2: ESA/Gaia/DPAC), violet-graded by us, and
// Poly Haven "Dikhololo Night" HDRI (CC0). Both optional: if they fail to load the procedural sky/env stays.
const ENV_BASE = new URL("./env/", import.meta.url).href;

export const LOOK_VERSION = "v23b"; // module rev 7: v23 + cuff-only hem fade (rest-pose forearm axis). ?look=v1 loads ara-look-v1.js; ?sheer=v4 restores the old rebuild
// ?floor=a|b|c|off overrides the v4 floor variant (look-dev / A-B only).
// ---- tuning (all values documented in README) ----
export const TUNING = {
  toneMapping: "agx", exposure: 1.2,
  sky: { desktop: "nasa_starmap_2020_2k_violet.jpg", phone: "nasa_starmap_2020_1k_violet.jpg", intensity: 0.42, rotation: [0.35, 2.2, 0.55] },
  hdri: { file: "dikhololo_night_512.hdr", intensity: 1.0 },               // stage keeps writing 0.85*dim; we rescale it to this
  envIntensity: 0.6, bgStars: true,
  bloom: { strength: 0.8, radius: 0.6, threshold: 0.92, phoneStrength: 0.6, mask: 1.0, gownMask: 0.35, phoneGownMask: 0.2, skinCap: 0.9 },
  key: { color: 0xf6f3ff, intensity: 7, pos: [0.9, 1.25, 2.6] },        // positions are multiples of her height H
  face: { color: 0xfff4f0, intensity: 0.95 },                              // warm-ish soft front fill (skin warmth)
  rimL: { color: 0xc4d4ff, intensity: 8, pos: [-1.3, 1.05, -1.4] },
  rimR: { color: 0xe4dcff, intensity: 8, pos: [1.3, 0.95, -1.4] },
  back: { color: 0xe8ecff, intensity: 8, pos: [0, 0.75, -2.0] },
  hemi: { sky: 0xe2e5ff, ground: 0x0b0a18, intensity: 0.28 },
  skin: { tint: 0xfaf8fa, roughness: 0.58, sheen: 0.4, sheenColor: 0xf2e8ff, warm: 0xffc9b8, warmAmt: 0.2,
    glitter: 2.0, glitterDensity: 900, glitterTint: 0xf2eeff },
  gown: { iridescence: 1.0, ior: 1.32, thick: [300, 900], roughness: 0.4, metalness: 0.15, glow: 0.2, glitter: 3.0 },
  sheer: { opacity: 0.2, glitter: 0, rim: 0 },                              // v23: no glitter, no fresnel rim (ara-materials settings are preserved)
  wing: { glow: 0.9, opacity: 0.6, glitter: 1.8 },
  eye: { lid: 0xd8cdd6, iris: 0x8a9db0, irisInner: 0x6f8396, limbal: 0x26303c, sclera: 0xc4c8d2, irisAngle: 0.50, pupilAngle: 0.15 }, // identity lock: blue-grey
  hair: { tint: 0xe7e9f3, sheenColor: 0xe0e6ff, glitter: 0.35 },
  grade: { lift: [0.008, 0.007, 0.018], gamma: [1.0, 1.0, 0.99], gain: [1.0, 0.99, 1.01], sat: 0.95,
    shadowTint: [0.46, 0.44, 0.58], highTint: [1.0, 1.0, 1.0], split: 0.1, vignette: 0.35 },
  trails: { count: 2600, phoneCount: 900 }, stars: { count: 1800, phoneCount: 700 }, // the NASA sky carries the dense starfield
};

const MAT_NAMES = { skin: /^M_skin$/, gown: /^M_gown$/, sheer: /^(M_sheer|ara_sleeve_sheer)$/, wing: /^M_wing$/,
  hair: /^(M_hair|ara_hair_cards|Ara_Hair_Mat|Ara_Hair_Inner_Mat|Ara_Hair_Scalp_Mat)$/, accent: /^Ara_Hair_Flower_Mat$/, cornea: /cornea|eye_?wet|eye_?gloss/i,
  iris: /^(?!.*(lash|lid|brow))(M_)?(ara_)?(iris|eyeball|eye_?ball|eyes?)(_[LR])?$/i };
// identity lock: blue-grey iris. Used only when an eye mesh has NO colour map of its own.
export const IRIS_BLUE_GREY = 0x8a9db0;

const time = { value: 0 }; const resScale = { value: 1 }; // sprite sizes are authored for a 1024 px tall view
const DBG = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('lookdebug')) || '';
let WRITE_MASK = /alphamask/.test(DBG); // alpha-mask bloom: experimental, OFF (broke B2 renders in headless). Default = soft-cap selective bloom
// ---- glitter / subsurface shader patch (onBeforeCompile, chains any earlier patch) ----
function glitterPatch(mat, { glitter = 1, density = 900, tint = 0xffffff, warm = null, warmAmt = 0, rim = 0, rimColor = 0xc8c0ff, bloomBase = 0, cap = 0, edge = 0, edgeColor = 0x7c7cff }) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => "";
  const key = `aralook|${WRITE_MASK}|${glitter}|${density}|${!!warm}|${rim}|${bloomBase}|${mat.transparent}|${cap}|${edge > 0}`;
  mat.customProgramCacheKey = () => prevKey() + key;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    Object.assign(sh.uniforms, { uLookTime: time, uGlit: { value: glitter }, uGlitDen: { value: density },
      uGlitTint: { value: new THREE.Color(tint) }, uWarm: { value: new THREE.Color(warm || 0) }, uWarmAmt: { value: warmAmt },
      uRim: { value: rim }, uRimCol: { value: new THREE.Color(rimColor) }, uBloomBase: { value: bloomBase }, uCap: { value: cap }, uEdge: { value: edge }, uEdgeCol: { value: new THREE.Color(edgeColor) } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLookRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLookRest = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vLookRest; uniform float uLookTime, uGlit, uGlitDen, uWarmAmt, uRim; uniform vec3 uGlitTint, uWarm, uRimCol;
float lkH(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 lkH3(vec3 p){ return vec3(lkH(p), lkH(p + 17.31), lkH(p + 41.7)); }
uniform float uBloomBase, uCap, uEdge; uniform vec3 uEdgeCol; float lkMask = 0.0; vec3 lkGlit = vec3(0.0);`)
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
  lkGlit = gc * g * uGlit * 3.0; if (uCap <= 0.0) totalEmissiveRadiance += lkGlit; lkMask = clamp(g * uGlit * 2.0, 0.0, 1.0);
  totalEmissiveRadiance += uGlitTint * (h.z * h.x) * 0.035 * uGlit * lod; // fine micro-shimmer floor
  // soft subsurface warmth: faces toward the viewer glow faintly warm through the cool skin
  totalEmissiveRadiance += uWarm * uWarmAmt * pow(ndv, 1.5) * diffuseColor.rgb;
  // fresnel rim (wings / gown edges catch the cosmic light)
  totalEmissiveRadiance += uRimCol * uRim * pow(1.0 - ndv, 3.0);
  ${edge > 0 ? `// v4 wings: glow where the alpha cut-out changes fast (outline + vein edges); the glow edge is made a bit more opaque
  float lkEdge = smoothstep(0.08, 0.6, fwidth(diffuseColor.a) * 4.0);
  totalEmissiveRadiance += uEdgeCol * uEdge * lkEdge; diffuseColor.a = max(diffuseColor.a, lkEdge * 0.45 * step(0.02, diffuseColor.a));` : ""}
}`).replace("#include <dithering_fragment>", `#include <dithering_fragment>
  // firefly guard: no NaN / runaway specular pixel may reach the bloom (keeps the halo soft, never a blow-out)
  gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 4.0); if (any(isnan(gl_FragColor.rgb))) gl_FragColor.rgb = vec3(0.0);
  // selective bloom by soft cap: lit skin/hair asymptotically approach uCap (< bloom threshold), so they can never bloom;
  // the glitter flakes are added on top and are the only part that crosses the threshold
  if (uCap > 0.0) gl_FragColor.rgb = min(uCap * (1.0 - exp(-gl_FragColor.rgb / uCap)) + lkGlit, vec3(min(uCap, 0.95))); // hard peak .95 so a flake can't blow the face
  ${mat.transparent || !WRITE_MASK ? '' : 'gl_FragColor.a = max(lkMask, uBloomBase); // selective-bloom mask (alpha): skin = glitter only'}`);
  };
  mat.needsUpdate = true;
}

// Clamp a material's final shader output (display-referred if the shader already tone-mapped) so a sparkle flake
// on skin or hair can't push face max over .95. Chains any earlier onBeforeCompile (ara-materials sparkle included).
function capMaterialPeak(mat, peak = 0.95) {
  if (!mat || mat.userData.araLookPeak) return mat;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => "";
  mat.userData.araLookPeak = peak;
  mat.customProgramCacheKey = () => prevKey() + `|araPeak${peak}`;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    if (!sh.fragmentShader.includes("araLookPeak"))
      sh.fragmentShader = sh.fragmentShader.replace("#include <dithering_fragment>",
        `#include <dithering_fragment>\n// araLookPeak\ngl_FragColor.rgb = min(gl_FragColor.rgb, vec3(${peak.toFixed(3)}));`);
  };
  mat.needsUpdate = true;
  return mat;
}

// v26 light: platinum hair currently reads hue 242-245 (past blue toward violet) under the centred
// key. Multiply colour/sheen by a pale cyan-neutral tint so the measured hair crop lands at 236-240
// / sat ~.12. Hair materials only (not scalp, not the flower accent, not skin or gown).
function tuneHairHue(m) {
  if (!m || m.userData.araHairHue || /Scalp|Flower/i.test(m.name || "")) return m;
  m.userData.araHairHue = true;
  const mul = new THREE.Color(0xf5fbf8); // pale cyan-neutral, never lavender
  if (m.color) { m.userData.araHairCol0 = m.color.clone(); m.color.multiply(mul); }
  if (m.sheenColor) { m.userData.araHairSheen0 = m.sheenColor.clone(); m.sheenColor.multiply(mul); }
  m.needsUpdate = true;
  return m;
}

function toPhysical(m, extra) {
  if (m.isMeshPhysicalMaterial) { const p = m.clone(); Object.assign(p, extra); p.name = m.name; return p; }
  const p = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(p, m);
  p.defines = { STANDARD: "", PHYSICAL: "" }; p.name = m.name; Object.assign(p, extra); p.needsUpdate = true; return p;
}

// v23/v23b: do NOT rebuild M_sheer / ara_sleeve_sheer. body.js already ran upgradeAraMaterials, which sets
// the voile alpha/normal maps, iridescence, opacity (0.75 / phone 0.38) and colour 0xdcdcf4. Replacing
// that material (v4 and earlier) dropped the sleeve fix. We keep the incoming material and only:
//   - zero glitter / sparkle emissive (ara-materials uSparkStr, and we never add glitterPatch)
//   - zero the look fresnel rim
//   - fade alpha toward the sleeve hem.
// UV.y is monotonic along the arm (0.879 at the cap, ~1 at the wrist) but it is the WRONG axis for a
// cuff fade: 0.94 sits at the elbow (~250 mm short of the wrist), and from ~+6 mm past the wrist to
// the hem (~+34 mm, a ~106-120 mm bell) every vert is quantized to UV.y = 0.99975586. A UV fade
// therefore cannot fall off across the cuff. We tag a pose-stable `sheerHem` attribute from bind-pose
// position along the nearer forearm_L/R -> hand_L/R axis, 0 at the wrist, 1 by +30 mm (hem ~+34 mm).
// Bodies hides sleeve_drape_L/R; we do not hide body_3 (the arm sleeves).
function bindBoneWorld(skel, name) {
  if (!skel || !skel.bones || !skel.boneInverses) return null;
  const i = skel.bones.findIndex((b) => b.name === name);
  if (i < 0 || !skel.boneInverses[i]) return null;
  return new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(skel.boneInverses[i]).invert());
}
function sstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / Math.max(b - a, 1e-6)));
  return t * t * (3 - 2 * t);
}
function tagSheerHemAttribute(mesh, zero = false) {
  const geo = mesh && mesh.geometry, pos = geo && geo.getAttribute("position");
  if (!pos) return;
  if (geo.getAttribute("sheerHem") && geo.userData.araSheerHem === "v23b" && !zero) return;
  const arr = new Float32Array(pos.count);
  if (!zero && mesh.isSkinnedMesh && mesh.skeleton) {
    const sides = [];
    for (const s of ["L", "R"]) {
      const E = bindBoneWorld(mesh.skeleton, "forearm_" + s), W = bindBoneWorld(mesh.skeleton, "hand_" + s);
      if (!E || !W) continue;
      const ax = W.clone().sub(E), len = ax.length();
      if (len < 1e-4) continue;
      ax.multiplyScalar(1 / len);
      sides.push({ E, ax, len });
    }
    if (sides.length) {
      const Q = mesh.bindMatrix ? mesh.bindMatrix : new THREE.Matrix4();
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(Q);
        let best = sides[0], bd = v.distanceTo(best.E);
        for (let k = 1; k < sides.length; k++) {
          const d = v.distanceTo(sides[k].E);
          if (d < bd) { bd = d; best = sides[k]; }
        }
        const t = v.clone().sub(best.E).dot(best.ax);
        arr[i] = sstep(best.len, best.len + 0.030, t); // 0 at wrist, 1 by +30 mm (cuff / hem)
      }
    }
  }
  geo.setAttribute("sheerHem", new THREE.BufferAttribute(arr, 1));
  geo.userData.araSheerHem = "v23b";
}

function tuneSheer(m, T) {
  if (!m) return m;
  if (m.emissive) m.emissive.setHex(0x000000);
  if ("emissiveIntensity" in m) m.emissiveIntensity = 0;
  if (m.userData.araSheerTuned) {
    if (m.userData.uSparkStr) m.userData.uSparkStr.value = 0;
    if (m.userData.uRim) m.userData.uRim.value = 0;
    if (m.userData.uGlit) m.userData.uGlit.value = 0;
    return m;
  }
  m.userData.araSheerTuned = true;
  m.transparent = true; m.depthWrite = false;
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => "";
  m.customProgramCacheKey = () => prevKey() + "|sheerHemV23b";
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    if (sh.uniforms.uSparkStr) { sh.uniforms.uSparkStr.value = 0; m.userData.uSparkStr = sh.uniforms.uSparkStr; }
    if (sh.uniforms.uRim) { sh.uniforms.uRim.value = 0; m.userData.uRim = sh.uniforms.uRim; }
    if (sh.uniforms.uGlit) { sh.uniforms.uGlit.value = 0; m.userData.uGlit = sh.uniforms.uGlit; }
    if (sh.fragmentShader.includes("araSheerHemV23b")) return;
    if (!sh.vertexShader.includes("vSheerHem")) {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vSheerHem;\nattribute float sheerHem;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSheerHem = sheerHem;");
    }
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vSheerHem;")
      .replace("#include <alphamap_fragment>", `#include <alphamap_fragment>
{ // araSheerHemV23b: fade from the wrist to the cuff/hem (sheerHem bind-pose attribute, not UV.y).
  diffuseColor.a *= 1.0 - 0.88 * vSheerHem; }`);
  };
  m.needsUpdate = true;
  return m;
}

function upgradeMaterial(m, phone, T) {

  const n = m.name || "";
  if (MAT_NAMES.skin.test(n)) {
    const p = toPhysical(m, { color: new THREE.Color(T.skin.tint), roughness: T.skin.roughness, metalness: 0,
      sheen: phone ? 0 : T.skin.sheen, sheenRoughness: 0.55, sheenColor: new THREE.Color(T.skin.sheenColor),
      specularIntensity: 0.32, specularColor: new THREE.Color(0xf6f2ff), clearcoat: 0, clearcoatRoughness: 0.4,
      emissive: new THREE.Color(0x000000), envMapIntensity: 0.7 });
    glitterPatch(p, { glitter: T.skin.glitter * (phone ? 0.8 : 1), density: T.skin.glitterDensity, tint: T.skin.glitterTint, warm: T.skin.warm, warmAmt: T.skin.warmAmt, rim: T.skin.rim || 0, rimColor: T.skin.rimColor ?? 0x8a86ff, cap: T.bloom.threshold * T.bloom.skinCap });
    return p;
  }
  if (MAT_NAMES.gown.test(n)) {
    const p = toPhysical(m, { iridescence: T.gown.iridescence, iridescenceIOR: T.gown.ior, iridescenceThicknessRange: T.gown.thick,
      roughness: T.gown.roughness, metalness: T.gown.metalness, envMapIntensity: T.gown.env ?? 2.6,
      clearcoat: phone ? 0 : 0.2, clearcoatRoughness: 0.3, sheen: phone ? 0 : 0.5, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xd9dcff),
      color: (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiply(new THREE.Color(T.gown.tint ?? 0xc9cde6)),
      emissive: new THREE.Color(T.gown.glowColor ?? 0xb7b8ff), emissiveMap: m.map || null, emissiveIntensity: T.gown.glow });
    glitterPatch(p, { glitter: T.gown.glitter, density: T.gown.density ?? 260, tint: T.gown.glitterTint ?? 0xeef0ff, rim: T.gown.rim ?? 0.3, rimColor: T.gown.rimColor ?? 0xb9b0ff, bloomBase: phone ? T.bloom.phoneGownMask : T.bloom.gownMask });
    return p;
  }
  if (MAT_NAMES.sheer.test(n)) {
    // v23: never replace this material (would drop ara-materials voile maps / opacity / colour).
    return tuneSheer(m, T);
  }
  if (MAT_NAMES.wing.test(n)) {
    const p = toPhysical(m, { emissive: new THREE.Color(T.wing.glowColor ?? 0xd8dcff), emissiveMap: m.map || null, emissiveIntensity: T.wing.glow,
      iridescence: 1.0, iridescenceIOR: 1.35, iridescenceThicknessRange: T.wing.thick || [240, 720], roughness: 0.35, metalness: 0.0, specularIntensity: 0.2,
      color: (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiply(new THREE.Color(T.wing.tint ?? 0xb8bde0)),
      transparent: true, opacity: Math.min(m.opacity ?? 1, T.wing.opacity), depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
    glitterPatch(p, { glitter: T.wing.glitter, density: T.wing.density ?? 220, tint: 0xeef4ff, rim: T.wing.rim ?? 0.6, rimColor: T.wing.rimColor ?? 0x9fb2ff, edge: phone ? (T.wing.edge || 0) * 0.8 : (T.wing.edge || 0), edgeColor: T.wing.edgeColor ?? 0x7c7cff });
    return p;
  }
  if (MAT_NAMES.accent.test(n)) { // crystal hair ornament (the art's tiara flower): iridescent, sparkly, faint glow
    const p = toPhysical(m, { iridescence: 1, iridescenceIOR: 1.4, iridescenceThicknessRange: [250, 800], roughness: 0.15, metalness: 0.3,
      envMapIntensity: 2.2, emissive: new THREE.Color(0xdcdcff), emissiveIntensity: 0.25 });
    glitterPatch(p, { glitter: 2.0, density: 900, tint: 0xf4f6ff, rim: 0.4, rimColor: 0xc8d0ff, bloomBase: 0.5 }); return p;
  }
  if (MAT_NAMES.hair.test(n)) {
    // identity lock: the scalp under thin hair must read platinum, never dark (B3's scalp base is 0.3 grey)
    const p = toPhysical(m, { color: /Scalp/.test(n) ? new THREE.Color(T.hair.scalp ?? 0xc3c8d6) : (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiply(new THREE.Color(T.hair.tint)),
      roughness: 0.4, metalness: 0.1, sheen: phone ? 0.3 : 0.5, sheenRoughness: 0.3, sheenColor: new THREE.Color(T.hair.sheenColor),
      anisotropy: phone ? 0 : 0.25, anisotropyRotation: Math.PI / 2, specularIntensity: 0.55, emissive: new THREE.Color(0x000000), envMapIntensity: 1.1 });
    glitterPatch(p, { glitter: phone || /Scalp/.test(n) ? 0 : T.hair.glitter, density: 700, tint: 0xf4f6ff, cap: T.bloom.threshold * T.bloom.skinCap });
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
function eyeMaterial(phone, T, src = null) {
  const p = new THREE.MeshPhysicalMaterial({ name: "ara_look_eye", color: 0xffffff, roughness: 0.28, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.04, specularIntensity: 0.8, ior: 1.376, envMapIntensity: 0.6 });
  const E = T.eye; p.userData.front = { value: new THREE.Vector3(0, 0, 1) }; p.userData.center = { value: new THREE.Vector3() };
  p.userData.blink = { value: 0 }; const hasMap = !!(src && src.map); if (hasMap) { p.map = src.map; } // keep an authored eye texture
  p.customProgramCacheKey = () => "aralook-eye" + (hasMap ? "-map" : "");
  p.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uIris: { value: new THREE.Color(E.iris) }, uIrisIn: { value: new THREE.Color(E.irisInner) },
      uLimbal: { value: new THREE.Color(E.limbal) }, uSclera: { value: new THREE.Color(E.sclera) }, uIR: { value: E.irisAngle }, uPR: { value: E.pupilAngle }, uFront: p.userData.front, uCenter: p.userData.center, uBlink: p.userData.blink, uLid: { value: new THREE.Color(E.lid) } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vEyeP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvEyeP = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vEyeP; uniform vec3 uIris, uIrisIn, uLimbal, uSclera, uFront, uCenter, uLid; uniform float uIR, uPR, uBlink;
float eyH(float x){ return fract(sin(x * 91.17) * 43758.55); }`).replace("#include <color_fragment>", `#include <color_fragment>
{ vec3 d = normalize(vEyeP - uCenter); vec3 F = normalize(uFront); vec3 X = normalize(cross(abs(F.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), F)); vec3 Y = cross(F, X);
  float a = acos(clamp(dot(d, F), -1.0, 1.0)); float th = atan(dot(d, Y), dot(d, X));
  float k = floor(th * 9.549 * 4.0); float fib = mix(0.82, 1.12, eyH(k)) * mix(0.9, 1.08, eyH(k * 1.7 + 3.0));
  float r = a / uIR;                                            // 0 centre .. 1 limbus
  vec3 iris = mix(uIrisIn, uIris, smoothstep(0.25, 0.7, r)) * fib;
  iris = mix(iris, uLimbal, smoothstep(0.78, 0.98, r));          // dark limbal ring
  vec3 c = mix(iris, uSclera, smoothstep(0.98, 1.06, r));
  c = mix(vec3(0.015, 0.017, 0.02), c, smoothstep(uPR * 0.9, uPR * 1.15, a)); // pupil
  c *= mix(1.0, 0.82, smoothstep(1.3, 2.6, r));                  // sclera darkens toward the back (no glowing whites)
  float vein = smoothstep(0.93, 1.0, eyH(floor(th * 30.0) + floor(a * 12.0) * 7.0)) * smoothstep(1.4, 2.2, r) * 0.25;
  c = mix(c, vec3(0.75, 0.42, 0.45), vein);                       // faint sclera veins near the corners
  ${hasMap ? "" : "diffuseColor.rgb = c;"}
  diffuseColor.rgb = mix(diffuseColor.rgb, uLid, smoothstep(0.6, 0.95, uBlink)); }`).replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.rgb *= 1.0 - 0.5 * smoothstep(0.1, 0.75, normal.y) * (1.0 - smoothstep(0.6, 0.95, uBlink)); // upper-lid occlusion (view space)\n  gl_FragColor.rgb = 0.8 * (1.0 - exp(-max(gl_FragColor.rgb, 0.0) / 0.8)); // soft cap: eyes never bloom or glow white");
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
function makeEnv(renderer, phone, hdr = null, hdrIntensity = 1, P = null) {
  const s = new THREE.Scene(); s.background = hdr || new THREE.Color(0x05040c); if (hdr) s.backgroundIntensity = hdrIntensity;
  const box = new THREE.BoxGeometry(1, 1, 1);
  const panel = (c, i, pos, scl) => { const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) })); m.position.set(...pos); m.scale.set(...scl); m.lookAt(0, 0, 0); s.add(m); };
  P = P || [[0xf2f0ff, 6], [0x9fb6ff, 5], [0xc7a6ff, 5], [0x7fe0ff, 2.5], [0xffc8e6, 2]];
  panel(P[0][0], P[0][1], [2.5, 3, 4], [2.5, 2.5, 0.1]);      // big soft key softbox, front-right-up
  panel(P[1][0], P[1][1], [-5, 1.5, -3], [1, 4, 0.1]);        // ice strip left-back
  panel(P[2][0], P[2][1], [5, 1, -3], [1, 4, 0.1]);           // lavender strip right-back
  panel(P[3][0], P[3][1], [0, -4, 1], [5, 0.1, 5]);           // cyan floor bounce (thin-film greens/cyans)
  panel(P[4][0], P[4][1], [-3, 4, 3], [1.5, 1.5, 0.1]);       // pink kicker (holographic pinks)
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
  // uPeak caps a single sprite after the disc falloff so a near-camera glint can't blow the face past .95
  // (bloom can still lift background stars). uHead / uHeadR fade points in front of the head.
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time, uMap: { value: map }, uScale: { value: sizeScale }, uRes: resScale, uPeak: { value: 0.85 },
      uHead: { value: new THREE.Vector3(0, 1.5, 0) }, uHeadR: { value: 0.22 } },
    vertexShader: `attribute vec3 color; attribute vec2 seed; varying vec3 vC; varying float vA; uniform float uTime, uScale, uRes, uHeadR; uniform vec3 uHead;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        float tw = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(uTime * (0.8 + seed.y * 2.6) + seed.x * 6.2831), 2.0);
        vec3 d = position - uHead; float face = smoothstep(uHeadR, uHeadR * 2.2, length(d.xz)) * step(abs(d.y), uHeadR * 1.6);
        // in a column in front of / on the face, kill the sprite so it can't land on the chin or brow
        if (d.z > -0.15 && length(d.xz) < uHeadR * 1.8 && abs(d.y) < uHeadR * 1.8) tw = 0.0;
        vC = color * tw; vA = tw; gl_PointSize = clamp(seed.y * uScale * 300.0 * uRes / -mv.z, 1.0, 64.0); }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uPeak; varying vec3 vC; varying float vA;
      void main(){ vec4 t = texture2D(uMap, gl_PointCoord); vec3 c = min(vC * t.rgb * t.a, vec3(uPeak)); gl_FragColor = vec4(c, t.a * vA); }` });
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
    const c = PAL[(Math.random() * PAL.length) | 0], b = 0.8 + Math.pow(Math.random(), 3) * 4.0;
    col.set([c.r * b, c.g * b, c.b * b], i * 3); seed.set([Math.random(), 0.04 + Math.pow(Math.random(), 5) * 0.5], i * 2);
  }
  return [pos, col, seed];
}
function makeRibbons(n, H) { // the art's long flowing glitter ribbons: 8 S-curves sweeping from the shoulders/arms down past her feet
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), seed = new Float32Array(n * 2), RIB = 8;
  for (let i = 0; i < n; i++) {
    const k = i % RIB, side = k % 2 ? 1 : -1, ph = k * 1.37, t = Math.pow(Math.random(), 0.8);
    const y = H * (0.9 - 1.0 * t) + Math.sin(ph) * 0.08;
    const x = side * (0.22 + 0.5 * Math.sin(t * 2.6 + ph * 0.3) * (0.6 + 0.4 * (k % 3) / 2) + 0.12 * Math.sin(t * 9 + ph));
    const z = -0.35 + 0.28 * Math.cos(t * 5 + ph) - (y > H * 0.75 ? 0.15 : 0);
    const w = 0.006 + 0.02 * Math.random() * (1 - t * 0.5);
    pos.set([x + (Math.random() - 0.5) * w, y + (Math.random() - 0.5) * w, z + (Math.random() - 0.5) * w], i * 3);
    const c = PAL[(Math.random() * PAL.length) | 0], b = (1.4 + Math.pow(Math.random(), 4) * 6.0) * (1.1 - 0.5 * t);
    col.set([c.r * b, c.g * b, c.b * b], i * 3); seed.set([Math.random(), 0.09 + Math.pow(Math.random(), 6) * 0.5], i * 2);
  }
  return [pos, col, seed];
}
function makeOrbs(meshes, root, n, cols = [0xcfe0ff, 0xcfe0ff, 0xd8c8ff], bright = [1.4, 1.6]) { // glowing orbs sitting on the wings (sampled wing vertices, in her root space)
  const pts = [], v = new THREE.Vector3(); root.updateMatrixWorld(true);
  for (let i = 0; i < n * 4 && pts.length < n && meshes.length; i++) {
    const m = meshes[i % meshes.length], cnt = m.geometry.attributes.position.count, idx = (Math.random() * cnt) | 0;
    m.getVertexPosition(idx, v); if (m.isSkinnedMesh) m.applyBoneTransform(idx, v); m.localToWorld(v); root.worldToLocal(v);
    if (pts.every((p) => p.distanceTo(v) > 0.09)) pts.push(v.clone());
  }
  const k = pts.length, pos = new Float32Array(k * 3), col = new Float32Array(k * 3), seed = new Float32Array(k * 2);
  pts.forEach((p, i) => { pos.set([p.x, p.y, p.z + 0.01], i * 3); const b = bright[0] + Math.random() * bright[1], c = new THREE.Color(cols[i % cols.length]);
    col.set([c.r * b, c.g * b, c.b * b], i * 3); seed.set([Math.random(), 0.45 + Math.random() * 0.55], i * 2); });
  return [pos, col, seed];
}
// v4: small sparkle nodes along the wing veins. Samples wing vertices and, when the wing has a readable colour/emissive map,
// keeps only those whose UV lands on a bright (vein) texel. Mesh-agnostic: no attribute list assumed beyond position (+uv if any).
function makeVeinNodes(meshes, root, n, cols = [0xe8f0ff, 0xb8c8ff, 0xc8b0ff]) {
  const pts = [], v = new THREE.Vector3(); root.updateMatrixWorld(true);
  const lum = new Map(); // mesh -> sampler(u, v) -> 0..1, or null
  for (const m of meshes) {
    let f = null;
    try { const mat = [].concat(m.material).find((x) => x && (x.emissiveMap || x.map)); const img = mat && (mat.emissiveMap || mat.map).image;
      if (img && (img.width || img.videoWidth) && typeof document !== "undefined") { const S = 256, c = document.createElement("canvas"); c.width = c.height = S;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, S, S); const d = g.getImageData(0, 0, S, S).data;
        const tex = mat.emissiveMap || mat.map, q = new THREE.Vector2(); tex.updateMatrix();
        let hasA = false; for (let k = 3; k < d.length; k += 4 * 97) if (d[k] < 250) { hasA = true; break; }
        f = (u, w) => { q.set(u, w); tex.transformUv(q); const x = Math.min(S - 1, Math.max(0, (q.x * S) | 0)), y = Math.min(S - 1, Math.max(0, (q.y * S) | 0)), k = (y * S + x) * 4;
          return hasA ? d[k + 3] / 255 : (d[k] * 0.2126 + d[k + 1] * 0.7152 + d[k + 2] * 0.0722) / 255; }; } } catch (e) { f = null; }
    lum.set(m, f);
  }
  const tv = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], P = (m, i, o) => { m.getVertexPosition(i, o); if (m.isSkinnedMesh) m.applyBoneTransform(i, o); return o; };
  for (let i = 0; i < n * 30 && pts.length < n && meshes.length; i++) { // random point on a random triangle (works for any tessellation)
    const m = meshes[i % meshes.length], g = m.geometry, ix = g.index, triN = ix ? ix.count / 3 : g.attributes.position.count / 3, t = (Math.random() * triN) | 0;
    const id = [0, 1, 2].map((c) => (ix ? ix.getX(t * 3 + c) : t * 3 + c)); let r1 = Math.random(), r2 = Math.random(); if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
    const w = [1 - r1 - r2, r1, r2], f = lum.get(m), uv = g.attributes.uv;
    if (f && uv) { const u = w[0] * uv.getX(id[0]) + w[1] * uv.getX(id[1]) + w[2] * uv.getX(id[2]), vv = w[0] * uv.getY(id[0]) + w[1] * uv.getY(id[1]) + w[2] * uv.getY(id[2]);
      if (f(u, vv) < 0.85) continue; } // veins = the most opaque texels
    v.set(0, 0, 0); for (let c = 0; c < 3; c++) v.addScaledVector(P(m, id[c], tv[c]), w[c]);
    m.localToWorld(v); root.worldToLocal(v); pts.push(v.clone());
  }
  const k = pts.length, pos = new Float32Array(k * 3), col = new Float32Array(k * 3), seed = new Float32Array(k * 2);
  pts.forEach((p, i) => { pos.set([p.x, p.y, p.z + 0.004], i * 3); const b = 2.4 + Math.pow(Math.random(), 3) * 4.0, c = new THREE.Color(cols[i % cols.length]);
    col.set([c.r * b, c.g * b, c.b * b], i * 3); seed.set([Math.random(), 0.08 + Math.pow(Math.random(), 4) * 0.35], i * 2); });
  return [pos, col, seed];
}
function makeBokeh(n, H, front = 0, o = {}) { // large soft violet orbs, out of focus; a share sits in the foreground (never over her face)
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), seed = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1, fg = Math.random() < front;
    if (fg) pos.set([side * (0.35 + Math.random() * 0.6), H * (0.0 + Math.random() * 0.55), 0.6 + Math.random() * 0.8], i * 3);
    else pos.set([side * (0.7 + Math.random() * 1.6), H * (0.05 + Math.random() * 1.1), -0.8 - Math.random() * 2.5], i * 3);
    const c = new THREE.Color().setHSL((o.hue ?? 0.70) + Math.random() * 0.08, o.sat ?? 0.6, o.light ?? 0.62), b = (o.bright ?? 0.18) + Math.random() * (o.brightVar ?? 0.25);
    col.set([c.r * b, c.g * b, c.b * b], i * 3); seed.set([Math.random(), (o.size ?? 0.6) + Math.random() * (o.sizeVar ?? 0.9)], i * 2);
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
    uHigh: { value: new THREE.Vector3(1, 1, 1) }, uSplit: { value: 0 }, uVig: { value: 0 }, uCrush: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 uLift, uGamma, uGain, uShadow, uHigh; uniform float uSat, uSplit, uVig, uCrush; varying vec2 vUv;
    void main(){ vec4 t = texture2D(tDiffuse, vUv); vec3 c = t.rgb;
      c = max(c - uCrush, 0.0) / (1.0 - uCrush); // black crush: deep space around her
      c = pow(max(c * uGain + uLift * (1.0 - c), 0.0), 1.0 / uGamma);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = mix(c, c * mix(uShadow * 2.0, uHigh, smoothstep(0.0, 0.65, l)), uSplit);
      vec2 d = vUv - 0.5; c *= 1.0 - uVig * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), t.a); }` };

function deepMerge(a, b) { for (const k in b || {}) { const v = b[k]; a[k] = v && typeof v === "object" && !Array.isArray(v) ? deepMerge(Object.assign({}, a[k] || {}), v) : v; } return a; }
// Presets: "v2" = TUNING as is. "v3" = icy, luminous, sparkle-saturated pass matched to the art's measured body value/hue
// (reference torso+gown crop: mean luma .605, hue 233 deg, chroma .164).
export const PRESETS = {
  v2: {},
  v3: {
    exposure: 1.42,
    key: { color: 0xf0f0ff, intensity: 9 }, face: { color: 0xe0e4ff, intensity: 1.2 },           // icy-blue fill instead of warm
    rimL: { color: 0x5a7cff, intensity: 30 }, rimR: { color: 0x9a5cff, intensity: 34 },           // saturated blue / violet rims
    back: { color: 0xa9c4ff, intensity: 12 }, hemi: { sky: 0xc4dcff, ground: 0x05060f, intensity: 0.4 },
    envIntensity: 0.75, sky: { intensity: 0.14 },                                                 // deeper black around her
    envPanels: [[0xeef4ff, 7], [0x4fd8ff, 7], [0xa070ff, 7], [0x40f0ff, 3.5], [0xff7fd0, 4]],      // saturated cyan/violet/pink for the thin film
    skin: { tint: 0xf3f7ff, sheenColor: 0xd9e8ff, warm: 0xffd0c8, warmAmt: 0.05, glitter: 2.1, glitterTint: 0xe8f2ff },
    gown: { iridescence: 1.0, ior: 1.5, thick: [200, 1200], roughness: 0.22, metalness: 0.6, env: 3.6, tint: 0xbcc6ec,
      glow: 0.3, glowColor: 0xb4ccff, glitter: 4.5, density: 330, rim: 0.55, rimColor: 0x7aa8ff },
    sheer: { opacity: 0.24, glitter: 0, rim: 0, tint: 0xbcd0ff },            // v23: glitter/rim off; look no longer rebuilds M_sheer
    wing: { glow: 1.0, glowColor: 0xe4ecff, tint: 0xc8d6ff, rim: 1.2, rimColor: 0x6f9cff, opacity: 0.66, glitter: 2.4 },
    hair: { tint: 0xeef2fa, sheenColor: 0xdde8ff },
    bloom: { strength: 0.75, radius: 0.28, threshold: 0.95, phoneStrength: 0.55 },
    grade: { lift: [0.0, 0.0, 0.004], gamma: [1.0, 1.0, 1.0], gain: [1.0, 0.98, 1.04], sat: 1.05,
      shadowTint: [0.30, 0.36, 0.66], highTint: [0.97, 1.0, 1.04], split: 0.1, vignette: 0.6, crush: 0.05 },
    trails: { count: 3200, phoneCount: 1100 }, ribbons: { count: 5200, phoneCount: 1800 },
    bokeh: { count: 34, phoneCount: 14, front: 0.35 }, orbs: { count: 16, phoneCount: 10 },
  },
};

// "v4" = v3 + crystal pass (lead notes vs the art, 05:38): smaller/cooler/fewer bokeh and orbs; stronger pink/violet in the gown's
// thin film; translucent wings with blue-violet fresnel edges and sparkle nodes on the veins (bloom layer); finer, denser
// crystal glitter on gown and skin (each skin flake still capped, face max < .95); faint blue-violet rim on her skin silhouette.
PRESETS.v4 = deepMerge(deepMerge({}, PRESETS.v3), {
  exposure: 1.5, grade: { sat: 0.98 },
  envPanels: [[0xeef4ff, 7], [0x4fd8ff, 4.5], [0xa070ff, 8.5], [0x40f0ff, 2.5], [0xff7fd0, 7.5]], // less cyan, more violet + pink
  skin: { glitter: 2.6, glitterDensity: 1400, glitterTint: 0xeef4ff, rim: 0.22, rimColor: 0x8a86ff },
  gown: { thick: [260, 760], tint: 0xd2caf6, glowColor: 0xc0b0ff, glitter: 5.2, density: 560, glitterTint: 0xf2eeff, rim: 0.7, rimColor: 0x9a8cff },
  wing: { opacity: 0.38, glow: 0.55, glowColor: 0xd6dcff, tint: 0x9eaae6, rim: 1.2, rimColor: 0x7c7cff, edge: 1.1, edgeColor: 0x7a78ff, glitter: 2.8, density: 300, thick: [260, 620] },
  bokeh: { count: 18, phoneCount: 9, front: 0.2, scale: 0.055, hue: 0.66, sat: 0.85, light: 0.55, bright: 0.10, brightVar: 0.14, size: 0.35, sizeVar: 0.5 },
  orbs: { count: 12, phoneCount: 8, scale: 0.2, colors: [0x9fb4ff, 0xb59cff, 0xc8d4ff], bright: [1.1, 1.0] },
  veinNodes: { count: 520, phoneCount: 200, scale: 0.3, colors: [0xe8f0ff, 0xb8c8ff, 0xc8b0ff] },
  floor: { variant: "b" }, hemi: { ground: 0x12050a },                      // red floor default = cheap gloss (no mirror); ?floor=a|mirror for the reflection pass; hemi ground: faint deep red only
});


// ---- red floor (v4): dark deep-red lacquer disc under the warm key spot, radial falloff into the starfield ----
// One custom ShaderMaterial; the warm spot pool is computed IN the floor shader (no scene light, so it can't warm her).
// Default is cheap (no mirror) on desktop and phone. ?floor=a / ?floor=mirror opts into a half-res planar reflection
// (desktop only): one render of her (layer 3) + sky per frame, 5-tap blurred, tinted red and faded by fresnel.
// The floor never joins the bloom layer
// (stage v2 renders it black in the bloom pass) and its output is capped (cap) below the bloom threshold anyway.
export const FLOOR_VARIANTS = {
  // b (default): gloss look, no reflection pass on desktop or phone (cheap; still a deep red pool under the warm spot)
  b: { radius: 1.5, albedo: 0x4a0812, amb: 0.03, spot: 0xffd2b0, spotI: 2.1, cone: [0.26, 0.08], spec: 0.45, shin: 60, refl: 0, reflTint: 0xff7080, reflRes: 0.5, blur: 1.6, cap: 0.55, bounce: 0 },
  // a / mirror: same pool, plus the half-res planar reflection (desktop only; opt-in via ?floor=a or ?floor=mirror)
  a: { radius: 1.5, albedo: 0x4a0812, amb: 0.03, spot: 0xffd2b0, spotI: 2.1, cone: [0.26, 0.08], spec: 0.45, shin: 60, refl: 0.5, reflTint: 0xff7080, reflRes: 0.5, blur: 1.6, cap: 0.55, bounce: 0 },
  // c: leftover lacquer look, still cheap (no mirror, no bounce) — kept for A/B
  c: { radius: 1.7, albedo: 0x2a040b, amb: 0.008, spot: 0xffcca8, spotI: 1.0, cone: [0.2, 0.07], spec: 0.7, shin: 120, refl: 0, reflTint: 0xff8a95, reflRes: 0.5, blur: 1.2, cap: 0.6, bounce: 0 },
};
FLOOR_VARIANTS.mirror = FLOOR_VARIANTS.a;
const FloorShader = {
  vertexShader: `uniform mat4 uTexMat; varying vec3 vW; varying vec4 vUvR;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vUvR = uTexMat * vec4(position, 1.0); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform vec3 uAlb, uSpotPos, uSpotTgt, uSpotCol, uC, uReflTint; uniform vec2 uCone; uniform float uAmb, uR, uSpec, uShin, uRefl, uCap, uBlur;
uniform sampler2D tRefl; uniform vec2 uTexel; varying vec3 vW; varying vec4 vUvR;
void main() {
  float r = length(vW.xz - uC.xz) / uR; if (r > 1.0) discard;
  float fall = pow(1.0 - smoothstep(0.1, 1.0, r), 1.7);
  vec3 L = uSpotPos - vW; float dist = length(L); L /= dist;
  float cone = smoothstep(uCone.x, uCone.y, dot(-L, normalize(uSpotTgt - uSpotPos)));
  vec3 V = normalize(cameraPosition - vW); vec3 Hh = normalize(L + V);
  float fres = 0.04 + 0.96 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
  vec3 col = uAlb * (uAmb + uSpotCol * cone * L.y);
  col += uSpotCol * uAlb * 2.0 * cone * uSpec * pow(max(Hh.y, 0.0), uShin);      // tinted gloss lobe (red lacquer, not white)
  col += uAlb * uSpec * 0.25 * fres * (0.3 + cone);                                // grazing sheen so the rim of the disc reads as glossy
#ifdef FLOOR_REFL
  vec2 uv = vUvR.xy / vUvR.w; vec2 o = uTexel * uBlur;
  vec3 rf = texture2D(tRefl, uv).rgb * 0.4 + (texture2D(tRefl, uv + vec2(o.x, o.y)).rgb + texture2D(tRefl, uv + vec2(-o.x, o.y)).rgb
          + texture2D(tRefl, uv + vec2(o.x, -o.y)).rgb + texture2D(tRefl, uv - o).rgb) * 0.15;
  col += min(rf, vec3(1.2)) * uReflTint * uRefl * mix(0.35, 1.0, fres) * (0.55 + 0.45 * cone);
#endif
  gl_FragColor = vec4(min(col, vec3(uCap)), fall);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}` };
function makeFloor(renderer, scene, camera, root, H, F, phone, existing = null) { // existing = the stage's own ara_red_floor mesh: we only swap its material (no second disc)
  const g = new THREE.Group(); g.name = "ara_look_floor"; g.userData.araLook = true;
  root.updateMatrixWorld(true); const base = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
  const refl = !phone && F.refl > 0, MIRROR_LAYER = 3;
  const lin = (hex) => new THREE.Color(hex); // Color() from hex is linear-converted by three's ColorManagement
  const uni = { uAlb: { value: lin(F.albedo) }, uAmb: { value: F.amb }, uSpotCol: { value: lin(F.spot).multiplyScalar(F.spotI) },
    uSpotPos: { value: new THREE.Vector3(base.x + 0.2, base.y + H + 2.2, base.z + 0.9) }, uSpotTgt: { value: new THREE.Vector3(base.x, base.y + 0.02, base.z) }, // = the warm identity spot
    uCone: { value: new THREE.Vector2(Math.cos(F.cone[0]), Math.cos(F.cone[1])) }, uC: { value: base.clone() }, uR: { value: F.radius * H },
    uSpec: { value: F.spec }, uShin: { value: F.shin }, uRefl: { value: F.refl || 0 }, uReflTint: { value: lin(F.reflTint || 0xffffff) }, uCap: { value: F.cap },
    uBlur: { value: F.blur || 1 }, tRefl: { value: null }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) }, uTexMat: { value: new THREE.Matrix4() } };
  const mat = new THREE.ShaderMaterial({ name: "ara_look_floor", uniforms: uni, vertexShader: FloorShader.vertexShader, fragmentShader: FloorShader.fragmentShader,
    transparent: true, depthWrite: false, defines: refl ? { FLOOR_REFL: "" } : {} });
  let disc, mat0 = null;
  if (existing) { disc = existing; mat0 = existing.material; const rr = existing.geometry && existing.geometry.parameters && existing.geometry.parameters.radius; if (rr) uni.uR.value = rr; existing.material = mat; existing.updateMatrixWorld(true); uni.uC.value.setFromMatrixPosition(existing.matrixWorld); }
  else { disc = new THREE.Mesh(new THREE.CircleGeometry(F.radius * H, phone ? 48 : 96), mat);
    disc.rotation.x = -Math.PI / 2; disc.position.set(base.x, base.y + 0.002, base.z); disc.renderOrder = -1; disc.name = "ara_look_floor_disc"; disc.userData.araLook = true; g.add(disc); }
  // limited red bounce: a tiny point light at her hem (range 0.3 H): lifts the gown hem / feet only, never hair or face
  let bounce = null;
  if (F.bounce > 0) { bounce = new THREE.PointLight(lin(F.albedo).lerp(new THREE.Color(1, 0.2, 0.25), 0.6), F.bounce, 0.3 * H, 2); bounce.position.set(base.x, base.y + 0.04 * H, base.z + 0.2 * H); bounce.userData.araLook = true; g.add(bounce); }
  let rt = null, vcam = null, mirror = null; const undoL = [];
  if (refl) {
    rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }); uni.tRefl.value = rt.texture; vcam = new THREE.PerspectiveCamera();
    vcam.layers.set(MIRROR_LAYER); // her meshes only (+ the sky background): no FX points, no floor
    root.traverse((o) => { if (o.isMesh) { const m0 = o.layers.mask; o.layers.enable(MIRROR_LAYER); undoL.push(() => { o.layers.mask = m0; }); } });
    const n = new THREE.Vector3(0, 1, 0), pW = new THREE.Vector3(), cW = new THREE.Vector3(), view = new THREE.Vector3(), look = new THREE.Vector3(), tgt = new THREE.Vector3(),
      rot = new THREE.Matrix4(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), sz = new THREE.Vector2();
    mirror = () => {
      renderer.getDrawingBufferSize(sz); const w = Math.max(64, Math.round(sz.x * F.reflRes)), h = Math.max(64, Math.round(sz.y * F.reflRes));
      if (rt.width !== w || rt.height !== h) { rt.setSize(w, h); uni.uTexel.value.set(1 / w, 1 / h); }
      disc.updateMatrixWorld(); pW.setFromMatrixPosition(disc.matrixWorld); cW.setFromMatrixPosition(camera.matrixWorld);
      view.subVectors(pW, cW); if (view.dot(n) > 0) return;
      view.reflect(n).negate().add(pW);
      rot.extractRotation(camera.matrixWorld); look.set(0, 0, -1).applyMatrix4(rot).add(cW);
      tgt.subVectors(pW, look).reflect(n).negate().add(pW);
      vcam.position.copy(view); vcam.up.set(0, 1, 0).applyMatrix4(rot).reflect(n); vcam.lookAt(tgt);
      vcam.far = camera.far; vcam.updateMatrixWorld(); vcam.projectionMatrix.copy(camera.projectionMatrix);
      const tm = uni.uTexMat.value; tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      tm.multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse).multiply(disc.matrixWorld);
      plane.setFromNormalAndCoplanarPoint(n, pW).applyMatrix4(vcam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant); const e = vcam.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
      clip.multiplyScalar(2 / clip.dot(q)); e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
      const prevRT = renderer.getRenderTarget(), prevXR = renderer.xr.enabled, prevSh = renderer.shadowMap.autoUpdate;
      renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false; disc.visible = false;
      renderer.setRenderTarget(rt); renderer.state.buffers.depth.setMask(true); if (renderer.autoClear === false) renderer.clear();
      renderer.render(scene, vcam);
      renderer.setRenderTarget(prevRT); renderer.xr.enabled = prevXR; renderer.shadowMap.autoUpdate = prevSh; disc.visible = true;
    };
  }
  scene.add(g);
  return { group: g, disc, mat, bounce, refl, mirror, dispose() { scene.remove(g); undoL.forEach((f) => f()); if (existing) existing.material = mat0; else disc.geometry.dispose(); mat.dispose(); if (rt) rt.dispose(); } };
}

export function detectTier() {
  const phone = matchMedia("(max-width: 820px)").matches || /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
  const low = (navigator.deviceMemory && navigator.deviceMemory < 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 6);
  return phone || low ? "phone" : "desktop";
}

export function applyAraLook(stage, ara, opts = {}) {
  const sheerQ = (typeof location !== "undefined" && new URLSearchParams(location.search).get("sheer")) || "";
  const sheerFix = opts.sheerFix !== undefined ? opts.sheerFix : sheerQ !== "v4"; // ?sheer=v4: old look rebuild (A/B)
  const T = deepMerge(deepMerge(deepMerge({}, TUNING), PRESETS[opts.preset || "v2"] || {}), opts.tuning || {});
  const tier = !opts.tier || opts.tier === "auto" ? detectTier() : opts.tier, phone = tier === "phone";
  // Textures parity (Ian 11:03): one lighting set from textures-render-settings.md. Materials stay in ara-materials.js
  // (tuned under ACES 0.78 / RoomEnvironment 0.22). No dikhololo HDRI. Bloom desktop-only. Iris is painted on M_skin.
  const PARITY = opts.parity !== false;
  if (PARITY) {
    T.toneMapping = "aces"; T.exposure = 0.78; T.envIntensity = 0.22;
    T.bloom = Object.assign({}, T.bloom, { strength: 0.42, radius: 0.45, threshold: 0.93, phoneStrength: 0 });
  }
  const { renderer, composer, bloom, camera } = stage; const root = ara.root;
  let scene = root; while (scene.parent) scene = scene.parent;
  const H = ara.height || stage.height || 1.7;
  const undo = [];
  const set = (obj, k, v) => { const old = obj[k]; undo.push(() => { obj[k] = old; }); obj[k] = v; };

  // renderer: AgX (or ACES) tone mapping, sRGB output; the stage writes toneMappingExposure=0.85*dim each frame,
  // so intercept it and rescale to our exposure (keeps the stage's dim / night behaviour).
  set(renderer, "toneMapping", T.toneMapping === "aces" ? THREE.ACESFilmicToneMapping : THREE.AgXToneMapping);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  let expRaw = renderer.toneMappingExposure; const expBase = expRaw > 0 ? expRaw : 0.85;
  const desc = Object.getOwnPropertyDescriptor(renderer, "toneMappingExposure");
  Object.defineProperty(renderer, "toneMappingExposure", { configurable: true, enumerable: true,
    get: () => (expRaw / expBase) * T.exposure, set: (v) => { expRaw = v; } });
  undo.push(() => { delete renderer.toneMappingExposure; if (desc) Object.defineProperty(renderer, "toneMappingExposure", desc); renderer.toneMappingExposure = expRaw; });
  if (!phone) { const pr = Math.min(devicePixelRatio || 1, 2); if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); } }

  // environment + background
  const envRT = makeEnv(renderer, phone, null, 1, T.envPanels);
  set(scene, "environment", envRT.texture); set(scene, "environmentIntensity", T.envIntensity);
  const bg = spaceBg(); set(scene, "background", bg);
  set(scene, "backgroundIntensity", 1); set(scene, "backgroundRotation", new THREE.Euler(...T.sky.rotation));
  let sky = null, hdrTex = null, envRT2 = null, dead = false;
  if (opts.sky !== false) new THREE.TextureLoader().loadAsync(ENV_BASE + (phone ? T.sky.phone : T.sky.desktop)).then((t) => {
    if (dead) return t.dispose(); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; sky = t;
    scene.background = t; scene.backgroundIntensity = T.sky.intensity;
  }).catch((e) => console.warn("[look] sky fallback", e));
  if (opts.hdri !== false && !PARITY) new HDRLoader().loadAsync(ENV_BASE + T.hdri.file).then((t) => {
    if (dead) return t.dispose(); t.mapping = THREE.EquirectangularReflectionMapping; hdrTex = t;
    envRT2 = makeEnv(renderer, phone, t, T.hdri.intensity, T.envPanels); scene.environment = envRT2.texture;
  }).catch((e) => console.warn("[look] hdri fallback", e));

  // lights: hide the stage's and body's lights (body.js keeps writing its spot's intensity, so use visible), add our rig
  scene.traverse((o) => { if (o.isLight && !o.userData.araLook) set(o, "visible", false); });
  // the stage's own star shells and bokeh sprites are replaced by ours
  scene.traverse((o) => { if ((o.isPoints || o.isSprite) && !o.userData.araLook) set(o, "visible", false); });
  // ...and the stage's additive aura card (stage v2 'ara_stage_aura'): at v3 exposure it reads as a grey haze behind her head
  const underAra = (o) => { for (let q = o; q; q = q.parent) if (q === root) return true; return false; };
  scene.traverse((o) => { if (o.isMesh && !o.userData.araLook && !underAra(o) && [].concat(o.material).some((m) => m && m.blending === THREE.AdditiveBlending)) set(o, "visible", false); });
  const rig = new THREE.Group(); rig.name = "ara_look_rig"; rig.userData.araLook = true;
  const P = (p) => new THREE.Vector3(p[0] * H, p[1] * H, p[2] * H);
  let key, rimL, rimR, hemi, back = null, face = null; // (v4 fix: back/face were undeclared under PARITY -> ReferenceError at the handle)
  if (PARITY) {
    // Textures light rig (metres, Y-up). Identity lock: a modest spotlight so the red floor still reads.
    key = new THREE.DirectionalLight(0xf2eeff, 4.36); key.position.set(0, 2.5, 2.5); key.target.position.set(0, H * 0.62, 0);
    if (!phone) { key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.camera.near = 0.3; key.shadow.camera.far = 12; }
    key.userData.araLook = true; rig.add(key, key.target);
    rimL = new THREE.DirectionalLight(0x9fb4ff, 3.2); rimL.position.set(-2.5, 1.5, -2); rimL.userData.araLook = true; rig.add(rimL);
    rimR = new THREE.DirectionalLight(0xc8a8ff, 2.6); rimR.position.set(2.5, 1.8, -2); rimR.userData.araLook = true; rig.add(rimR);
    hemi = new THREE.HemisphereLight(0xb8c0ff, 0x10101a, 0.35); hemi.userData.araLook = true; rig.add(hemi);
    const ident = new THREE.SpotLight(0xfff1ea, 1.15, 8, 0.36, 0.7, 1.4);
    ident.position.set(0.2, H + 2.2, 0.9); ident.target.position.set(0, 0.02, 0); ident.userData.araLook = true; rig.add(ident, ident.target);
    scene.traverse((o) => { if (o.name === "ara_red_floor") o.receiveShadow = !phone; });
  } else {
    const spot = (cfg, angle, pen) => { const l = new THREE.SpotLight(cfg.color, cfg.intensity, 12, angle, pen, 1.6); l.position.copy(P(cfg.pos)); l.target.position.set(0, H * 0.72, 0); l.userData.araLook = true; rig.add(l, l.target); return l; };
    key = spot(T.key, 0.42, 0.8); key.target.position.set(0, H * 0.82, 0);
    rimL = spot(T.rimL, 0.6, 0.9); rimR = spot(T.rimR, 0.6, 0.9); back = spot(T.back, 0.75, 0.95);
    face = new THREE.DirectionalLight(T.face.color, T.face.intensity); face.position.set(0.1 * H, H, 3); face.target.position.set(0, H * 0.9, 0); rig.add(face, face.target);
    hemi = new THREE.HemisphereLight(T.hemi.sky, T.hemi.ground, T.hemi.intensity); rig.add(hemi);
  }
  scene.add(rig); undo.push(() => scene.remove(rig));

  // red floor (v4): replaces body.js's additive red foot-glow disc
  let floor = null; const floorQ = (typeof location !== "undefined" && new URLSearchParams(location.search).get("floor")) || "";
  const floorVar = floorQ || (T.floor && T.floor.variant) || "off";
  if (FLOOR_VARIANTS[floorVar]) {
    root.traverse((o) => { if (o.isMesh && !o.userData.araLook && o.geometry && o.geometry.type === "CircleGeometry" && [].concat(o.material).some((m) => m && m.blending === THREE.AdditiveBlending)) set(o, "visible", false); });
    let stageFloor = null; scene.traverse((o) => { if (o.isMesh && o.name === "ara_red_floor" && !o.userData.araLook) stageFloor = o; }); // stage 7762e6e+ floor: we re-skin THAT mesh
    floor = makeFloor(renderer, scene, camera, root, H, Object.assign({}, FLOOR_VARIANTS[floorVar], T.floor && T.floor.tuning), phone, stageFloor); floor.variant = floorVar;
    undo.push(() => floor.dispose());
  }

  // old helmet: when the groomed Ara_Hair* meshes are present, hide anything using M_hair (it shows through the new hair)
  let hasAraHair = false; root.traverse((o) => { if (o.isMesh && /^Ara_Hair/.test(o.name)) hasAraHair = true; });
  const hiddenMat = new THREE.MeshBasicMaterial({ visible: false }); hiddenMat.name = "ara_look_hidden";
  if (hasAraHair) root.traverse((o) => {
    if (!o.isMesh) return; const list = [].concat(o.material);
    if (o.name === "M_hair" || list.every((m) => m && m.name === "M_hair")) { set(o, "visible", false); return; }
    if (list.some((m) => m && m.name === "M_hair")) { const orig = o.material; o.material = list.map((m) => (m && m.name === "M_hair" ? hiddenMat : m)); undo.push(() => { o.material = orig; }); }
  });

  // materials (by name only)
  const swapped = new Map(), created = [], dataColor = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.araLook) return;
    const orig = o.material; if ([].concat(orig).includes(hiddenMat)) return; const list = [].concat(orig);
    const next = list.map((m) => { if (!m) return m; if (!swapped.has(m)) {
        const isSheer = MAT_NAMES.sheer.test(m.name || "");
        let p;
        if (isSheer && !sheerFix) {
          // A/B: the pre-v23 rebuild (drops ara-materials voile, adds look glitter + rim 0.4)
          p = toPhysical(m, { iridescence: 0.9, iridescenceIOR: 1.3, iridescenceThicknessRange: [220, 600], roughness: 0.25,
            sheen: phone ? 0 : 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xeef0ff), metalness: 0.1,
            color: new THREE.Color(T.sheer.tint ?? 0xa9afd6), transparent: true, opacity: T.sheer.opacity ?? 0.24, depthWrite: false, side: THREE.DoubleSide,
            emissive: new THREE.Color(0x000000) });
          glitterPatch(p, { glitter: 2.6, density: 260, tint: 0xeef0ff, rim: 0.4, rimColor: 0xa9b8ff });
        } else {
          p = PARITY ? m : upgradeMaterial(m, phone, T);
          if (isSheer && sheerFix) p = tuneSheer(p, T);
        }
        swapped.set(m, p); if (p !== m) created.push(p);
        // face-max / gown-max guard: clamp skin, hair, and gown so a flake or chest specular can't exceed .95
        // (v26 centred key made the desktop gown chest highlight reach .983).
        if (p && (MAT_NAMES.skin.test(p.name || "") || MAT_NAMES.hair.test(p.name || "") || MAT_NAMES.gown.test(p.name || ""))) {
          const prevC = p.onBeforeCompile, prevK = p.customProgramCacheKey, prevPeak = p.userData.araLookPeak;
          capMaterialPeak(p, 0.95);
          if (p === m) undo.push(() => { p.onBeforeCompile = prevC; p.customProgramCacheKey = prevK; delete p.userData.araLookPeak; if (prevPeak !== undefined) p.userData.araLookPeak = prevPeak; p.needsUpdate = true; });
        }
        if (p && MAT_NAMES.hair.test(p.name || "")) {
          const col0 = p.color ? p.color.clone() : null, sh0 = p.sheenColor ? p.sheenColor.clone() : null, wasHue = p.userData.araHairHue;
          tuneHairHue(p);
          if (p.userData.araHairHue && !wasHue) undo.push(() => {
            if (col0) p.color.copy(col0); if (sh0 && p.sheenColor) p.sheenColor.copy(sh0);
            delete p.userData.araHairHue; delete p.userData.araHairCol0; delete p.userData.araHairSheen0; p.needsUpdate = true;
          });
        }
        if (isSheer && p === m) {
          const prevC = p.onBeforeCompile, prevK = p.customProgramCacheKey, prevTuned = p.userData.araSheerTuned;
          undo.push(() => { p.onBeforeCompile = prevC; p.customProgramCacheKey = prevK; if (!prevTuned) delete p.userData.araSheerTuned; p.needsUpdate = true; });
        }
      } return swapped.get(m); });
    if (sheerFix && next.some((m) => m && MAT_NAMES.sheer.test(m.name || ""))) {
      tagSheerHemAttribute(o, /sleeve_drape/.test(o.name || ""));
    }
    // hair cards whose COLOR_0 is a data channel (B3: rgba ~ (0,0,.18,0), strand/root data for a custom shader), not a
    // colour: GLTFLoader turns on vertexColors, which multiplies the platinum to black and the alpha to 0. Ignore it.
    const ca = o.geometry && o.geometry.attributes.color;
    if (ca && next.some((m) => m && MAT_NAMES.hair.test(m.name || ""))) {
      let rgb = 0, al = 0; const N = Math.min(ca.count, 4000), step = Math.max(1, Math.floor(ca.count / N));
      for (let i = 0; i < ca.count; i += step) { rgb += (ca.getX(i) + ca.getY(i) + ca.getZ(i)) / 3; al += ca.itemSize > 3 ? ca.getW(i) : 1; }
      const k = Math.ceil(ca.count / step); rgb /= k; al /= k;
      if (rgb < 0.15 || al < 0.15) for (const m of next) if (m && MAT_NAMES.hair.test(m.name || "") && m.vertexColors) { const was = m.vertexColors; m.vertexColors = false; m.needsUpdate = true; dataColor.push(o.name); if (was) undo.push(() => { m.vertexColors = was; }); }
    }
    // anisotropy needs UV tangents: on a mesh with no UVs (B3/B3.1 Ara_Hair_Scalp) it yields NaN -> black patches
    if (o.geometry && !o.geometry.attributes.uv) for (const m of next) if (m && created.includes(m) && m.anisotropy > 0) { m.anisotropy = 0; m.needsUpdate = true; }
    o.material = Array.isArray(orig) ? next : next[0];
    undo.push(() => { o.material = orig; });
  });

  // eyes: in Textures parity the iris is painted on M_skin (no cornea mesh), so we do not rebind procedural eye materials.
  const eyeMat = PARITY ? null : eyeMaterial(phone, T); if (eyeMat) created.push(eyeMat); const eyes = [];
  if (!PARITY) {
    root.traverse((o) => { if (o.isMesh && EYE_MESH.test(o.name)) { const orig = o.material; eyes.push(o); undo.push(() => { o.material = orig; }); } });
    if (!eyes.length && opts.eyes) { const added = attachEyes(root, opts.eyes, eyeMat); added.forEach((e) => { eyes.push(e); undo.push(() => e.parent && e.parent.remove(e)); }); }
    root.updateMatrixWorld(true);
    const fwd = new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld);
    eyes.forEach((e) => {
      const src = [].concat(e.material)[0]; const m = eyeMaterial(phone, T, src && src.map ? src : null); created.push(m); e.material = m;
      e.geometry.computeBoundingSphere(); m.userData.center.value.copy(e.geometry.boundingSphere.center);
      const q = new THREE.Quaternion(); e.getWorldQuaternion(q); m.userData.front.value.copy(fwd).applyQuaternion(q.invert()).normalize();
    });
  }

  // blink: follow the face mesh's blink morphs (B2: eyeBlinkLeft / eyeBlinkRight). Past ~0.6 the eye takes the lid-skin tone and
  // the catchlight fades to 0. Eyes are NOT hidden (the lids only travel ~7.6 mm; hiding leaves voids).
  // TODO(rigging): when the stronger blink key lands, set TUNING.eye.hardHide = true to hide eyes at blink >= 0.98.
  const blinkSrc = []; root.traverse((o) => { if (o.isMesh && o.morphTargetDictionary && !blinkSrc.length) {
    const d = o.morphTargetDictionary, find = (side) => ["eyeBlink" + (side === "L" ? "Left" : "Right"), "eyeBlink_" + side, "blink_" + side, "Blink_" + side].find((k) => k in d);
    if (find("L") || find("R")) blinkSrc.push({ mesh: o, L: find("L"), R: find("R") }); } });
  const blinkNames = blinkSrc.length ? [blinkSrc[0].L, blinkSrc[0].R] : [];
  function updateBlink() {
    if (!blinkSrc.length) return; const { mesh, L, R } = blinkSrc[0], d = mesh.morphTargetDictionary, inf = mesh.morphTargetInfluences;
    for (const e of eyes) { const k = /_L/.test(e.name) ? L : R; const w = k ? inf[d[k]] || 0 : 0, m = e.material, f = 1 - THREE.MathUtils.smoothstep(w, 0.6, 0.95);
      m.userData.blink.value = w; m.clearcoat = Math.max(0.001, f); m.specularIntensity = 0.8 * f; m.envMapIntensity = 0.6 * f;
      if (T.eye.hardHide) e.visible = w < 0.98; }
  }

  // starfield, glitter trails, bokeh (3 draw calls total)
  const fx = new THREE.Group(); fx.name = "ara_look_fx"; fx.userData.araLook = true;
  const dot = dotTex(), disc = softDisc();
  const stars = points(...makeStars(phone ? T.stars.phoneCount : T.stars.count, H), sparkleMaterial(dot, 0.07));
  const trails = points(...makeTrails(phone ? T.trails.phoneCount : T.trails.count, H), sparkleMaterial(dot, 0.16));
  const BK = T.bokeh || { count: 16, phoneCount: 8, front: 0 };
  const bokeh = points(...makeBokeh(phone ? BK.phoneCount : BK.count, H, BK.front, BK), sparkleMaterial(disc, BK.scale ?? 0.09));
  const fxList = [stars, trails, bokeh];
  let ribbons = null, orbs = null, veins = null;
  if (T.ribbons) { ribbons = points(...makeRibbons(phone ? T.ribbons.phoneCount : T.ribbons.count, H), sparkleMaterial(dot, 0.12)); fxList.push(ribbons); }
  for (const p of fxList) { p.userData.araLook = true; fx.add(p); }
  if (T.orbs) { const wings = []; root.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => m && MAT_NAMES.wing.test(m.name))) wings.push(o); });
    const od = makeOrbs(wings, root, phone ? T.orbs.phoneCount : T.orbs.count, T.orbs.colors, T.orbs.bright);
    if (od[0].length) { orbs = points(...od, sparkleMaterial(disc, T.orbs.scale ?? 0.5)); orbs.userData.araLook = true; root.add(orbs); undo.push(() => root.remove(orbs)); }
    if (T.veinNodes) { const vd = makeVeinNodes(wings, root, phone ? T.veinNodes.phoneCount : T.veinNodes.count, T.veinNodes.colors);
      if (vd[0].length) { veins = points(...vd, sparkleMaterial(dot, T.veinNodes.scale ?? 0.06)); veins.userData.araLook = true; root.add(veins); undo.push(() => root.remove(veins)); } } }
  const headY = H * 0.92;
  [stars, trails, bokeh, ribbons, orbs, veins].forEach((p) => { if (p && p.material && p.material.uniforms && p.material.uniforms.uHead) { p.material.uniforms.uHead.value.set(0, headY, 0); p.material.uniforms.uHeadR.value = 0.22 * H; } });
  stars.renderOrder = -2; bokeh.renderOrder = -1;
  scene.add(fx); undo.push(() => scene.remove(fx));

  // bloom: threshold-based on HDR (pre tone mapping) values; skin stays under threshold, glints/stars/veins go over
  if (bloom && bloom.materialHighPassFilter && T.bloom.mask > 0 && WRITE_MASK) {
    const hp = bloom.materialHighPassFilter, fs0 = hp.fragmentShader;
    hp.uniforms.uMaskAmt = { value: T.bloom.mask };
    hp.fragmentShader = fs0.replace("uniform float smoothWidth;", "uniform float smoothWidth; uniform float uMaskAmt;")
      .replace("gl_FragColor = mix( outputColor, texel, alpha );", "gl_FragColor = mix( outputColor, vec4( texel.rgb * mix( 1.0, clamp( texel.a, 0.0, 1.0 ), uMaskAmt ), 1.0 ), alpha );");
    hp.needsUpdate = true; undo.push(() => { hp.fragmentShader = fs0; delete hp.uniforms.uMaskAmt; hp.needsUpdate = true; });
  }
  // Stage v2 (3ef656b+) renders a separate bloom composer where only objects on layer 1 bloom, and rewrites
  // scene.background every frame (black for the bloom pass, its backdrop for the beauty pass). Adapt to it:
  const splitBloom = !!bloom && !composer.passes.includes(bloom);
  if (splitBloom) {
    const BL = 1, onBloom = (o) => { const m0 = o.layers.mask; o.layers.enable(BL); undo.push(() => { o.layers.mask = m0; }); };
    fx.traverse(onBloom); if (orbs) onBloom(orbs); if (veins) onBloom(veins);
    if (T.bloom.wings !== false) root.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => m && MAT_NAMES.wing.test(m.name))) onBloom(o); });
    let stageBg = scene.background; const bdesc = Object.getOwnPropertyDescriptor(scene, "background");
    Object.defineProperty(scene, "background", { configurable: true, enumerable: true,
      get: () => (stageBg && stageBg.isColor ? stageBg : (sky || bg)), set: (v) => { stageBg = v; } });
    undo.push(() => { delete scene.background; if (bdesc) Object.defineProperty(scene, "background", bdesc); scene.background = stageBg; });
  }
  if (bloom) { set(bloom, "strength", phone ? T.bloom.phoneStrength : T.bloom.strength); if (!splitBloom) set(bloom, "radius", T.bloom.radius); /* stage v2 keeps radius 0: fine mips only, no coarse haze */ set(bloom, "threshold", T.bloom.threshold); }
  // grade pass after OutputPass
  const grade = new ShaderPass(GradeShader); const G = T.grade, u = grade.uniforms;
  u.uLift.value.set(...G.lift); u.uGamma.value.set(...G.gamma); u.uGain.value.set(...G.gain); u.uSat.value = G.sat;
  u.uShadow.value.set(...G.shadowTint); u.uHigh.value.set(...G.highTint); u.uSplit.value = G.split; u.uVig.value = G.vignette; u.uCrush.value = G.crush || 0;
  composer.addPass(grade); undo.push(() => { composer.removePass(grade); });
  // stage's night mode sets bloom.strength; keep it sane by clamping each frame
  const t0 = performance.now(); const render0 = composer.render.bind(composer);
  composer.render = (dt) => {
    time.value = (performance.now() - t0) / 1000;
    if (bloom) bloom.strength = phone ? 0 : Math.min(bloom.strength, 0.9);
    fx.rotation.y = Math.sin(time.value * 0.05) * 0.15;
    trails.rotation.y = time.value * 0.04; updateBlink();
    resScale.value = renderer.domElement.height / 1024;
    if (ribbons) ribbons.rotation.y = Math.sin(time.value * 0.15) * 0.08;
    if (floor && floor.mirror) floor.mirror(); // planar reflection, once per frame, outside the stage's two composers
    render0(dt);
  };
  undo.push(() => { composer.render = render0; });

  const handle = {
    version: LOOK_VERSION, tier, tuning: T, grade, floor, lights: { key, rimL, rimR, back, face, hemi },
    report() {
      const tx = []; created.forEach((m) => ["map", "normalMap", "roughnessMap", "emissiveMap", "alphaMap"].forEach((k) => { const t = m[k]; if (t && t.image) tx.push(`${m.name}.${k} ${t.image.width}x${t.image.height}`); }));
      return { version: LOOK_VERSION, hairDataColorIgnored: dataColor, tier, eyes: eyes.map((e) => e.name), blinkMorphs: blinkNames, passes: composer.passes.map((p) => p.constructor.name), materials: created.map((m) => m.name),
        preset: opts.preset || 'v2', particles: { stars: stars.geometry.attributes.position.count, trails: trails.geometry.attributes.position.count, ribbons: ribbons ? ribbons.geometry.attributes.position.count : 0, orbs: orbs ? orbs.geometry.attributes.position.count : 0, bokeh: bokeh.geometry.attributes.position.count , veinNodes: veins ? veins.geometry.attributes.position.count : 0}, textures: [...new Set(tx)],
        bloom: bloom ? { s: bloom.strength, r: bloom.radius, t: bloom.threshold, res: bloom.resolution ? [bloom.resolution.x, bloom.resolution.y] : null } : null,
        toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure, pixelRatio: renderer.getPixelRatio(),
        floor: floor ? { variant: floor.variant, mirror: !!floor.mirror, bounce: !!floor.bounce } : null, sheerFix };
    },
    revert() { dead = true; while (undo.length) undo.pop()(); if (sky) sky.dispose(); if (hdrTex) hdrTex.dispose(); if (envRT2) envRT2.dispose(); created.forEach((m) => m.dispose()); hiddenMat.dispose(); envRT.dispose(); bg.dispose(); dot.dispose(); disc.dispose();
      [stars, trails, bokeh, ribbons, orbs].forEach((p) => { if (p) { p.geometry.dispose(); p.material.dispose(); } }); },
  };
  console.info("[look] Ara look", LOOK_VERSION, "preset", opts.preset || "v2", "applied, tier", tier, "sheerFix", sheerFix);
  return handle;
}
