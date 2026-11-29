// Ara material upgrade v2 for three.js r160+ (tested r186). Rapid R&D: Textures & Materials, 2026-11-29.
// Matches Ian's reference art (Ara_FullBody_Holographic / Ara_CloseUp_Wink): glittering pale skin, holographic
// thin-film gown, glowing veined wings. Twinkling sparkle is emissive, so a bloom pass makes it glow.
// Usage (after GLTFLoader):
//   const ara = await upgradeAraMaterials(gltf.scene, { base: "<dir>/tex/", phone, faceMap: "<dir>/face/ara_face_hd.webp" });
//   each frame: ara.update(elapsedSeconds);
// Targets material names: M_skin, M_hair, M_gown, M_sheer, M_wing, ara_hair_cards, ara_sleeve_sheer.
import * as THREE from "three";

const loader = new THREE.TextureLoader();
function tex(url, repeat = 1, srgb = false, wrap = true) {
  if (!url) return Promise.resolve(null);
  return new Promise((res) => loader.load(url, (t) => {
    if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.flipY = false; res(t);
  }, undefined, () => res(null)));
}
function toPhysical(m, extra) {
  const p = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(p, m);
  p.defines = { STANDARD: "", PHYSICAL: "" }; p.name = m.name; Object.assign(p, extra); p.needsUpdate = true; return p;
}
const time = { value: 0 };
// Adds twinkling glitter to emissive, and an optional high-res face overlay inside a UV rect of the base map.
function patch(p, { sparkle, rep = 20, strength = 1, face = null, faceRect = null }) {
  const key = [p.name, !!sparkle, rep, strength, !!face].join("|");
  p.customProgramCacheKey = () => key;
  p.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time; sh.uniforms.uSpark = { value: sparkle }; sh.uniforms.uSparkRep = { value: rep };
    sh.uniforms.uSparkStr = { value: strength }; sh.uniforms.uFace = { value: face };
    sh.uniforms.uFaceRect = { value: faceRect || new THREE.Vector4(0, 0, 1, 1) };
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
uniform float uTime; uniform sampler2D uSpark; uniform float uSparkRep; uniform float uSparkStr;
${face ? "uniform sampler2D uFace; uniform vec4 uFaceRect;" : ""}
float araHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`);
    if (face) sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
{ vec2 fuv = (vMapUv - uFaceRect.xy) / (uFaceRect.zw - uFaceRect.xy);
  if (all(greaterThanEqual(fuv, vec2(0.0))) && all(lessThanEqual(fuv, vec2(1.0)))) {
    vec4 fc = texture2D(uFace, fuv); diffuseColor.rgb = mix(diffuseColor.rgb, fc.rgb, fc.a); } }`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
#if defined(USE_MAP)
  #define ARA_UV vMapUv
#elif defined(USE_ALPHAMAP)
  #define ARA_UV vAlphaMapUv
#elif defined(USE_NORMALMAP)
  #define ARA_UV vNormalMapUv
#else
  #define ARA_UV vec2(0.5)
#endif
{ vec2 suv = ARA_UV * uSparkRep; vec3 g = texture2D(uSpark, suv).rgb;
  float tw = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 2.6 + araHash(floor(suv * 48.0)) * 6.2831), 3.0);
  float facing = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 0.6) * 0.6 + 0.4;
  totalEmissiveRadiance += g * tw * facing * uSparkStr; }`);
  };
}

export async function upgradeAraMaterials(root, { base = "./tex/", phone = false, faceMap = null, faceRect = null } = {}) {
  const [skinN, sparkle, hairN, hairA, weaveN, face, voileA, voileN] = await Promise.all([
    tex(`${base}skin_detail_normal.webp`, 28), tex(`${base}sparkle.webp`, 1, true),
    tex(`${base}hair_strand_normal.webp`, 6), tex(`${base}hair_aniso.webp`, 6),
    phone ? null : tex(`${base}gown_weave_normal.webp`, 40), tex(faceMap, 1, true, false),
    tex(`${base}sleeve_voile_alpha.webp`, 3), tex(`${base}sleeve_voile_normal.webp`, 3),
  ]);
  // Face island of the shipped skin map (image-space UV, glTF convention), measured in Blender.
  const fr = faceRect || new THREE.Vector4(0.0732, 0.1123, 0.4346, 0.4736);
  const done = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = [].concat(o.material).map((m) => {
      if (!m || done.has(m)) return done.get(m) || m;
      let p = m;
      switch (m.name) {
        case "M_skin": p = toPhysical(m, {
          normalMap: skinN, normalScale: new THREE.Vector2(0.16, 0.16), color: new THREE.Color(0xf4f2fa),
          roughness: 0.5, specularIntensity: 0.55, specularColor: new THREE.Color(0xf4f0ff),
          sheen: 0.45, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xe6d4ff), // cool lavender sheen like the reference
          clearcoat: phone ? 0 : 0.12, clearcoatRoughness: 0.35, emissive: new THREE.Color(0x000000),
        }); patch(p, { sparkle, rep: 22, strength: phone ? 0.8 : 1.3, face, faceRect: fr }) /* glitter skin like the reference */; break;
        case "M_hair": case "ara_hair_cards": p = toPhysical(m, {
          normalMap: m.normalMap || hairN, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.36,
          anisotropy: phone ? 0.4 : 0.75, anisotropyMap: m.name === "M_hair" ? hairA : null, anisotropyRotation: Math.PI / 2,
          sheen: 0.7, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xe4e8ff), specularIntensity: 0.9,
          emissive: new THREE.Color(0x000000),
          ...(m.name === "ara_hair_cards" ? { alphaTest: 0.35, transparent: false, side: THREE.DoubleSide } : {}),
        }); patch(p, { sparkle, rep: 10, strength: phone ? 0.25 : 0.45 }); break;
        case "M_gown": p = toPhysical(m, {
          iridescence: 1.0, iridescenceIOR: 1.4, iridescenceThicknessRange: [140, 760],
          color: new THREE.Color(0xeef0ff), metalness: 0.35, roughness: 0.2, envMapIntensity: 1.8, // pale silver like the art
          clearcoat: phone ? 0 : 0.6, clearcoatRoughness: 0.15, clearcoatNormalMap: weaveN, clearcoatNormalScale: new THREE.Vector2(0.35, 0.35),
          sheen: 0.6, sheenRoughness: 0.25, sheenColor: new THREE.Color(0xd8dcff),
          emissive: new THREE.Color(0xc8d0ff), emissiveMap: m.map, emissiveIntensity: 0.75, // holographic inner glow
        }); patch(p, { sparkle, rep: 96, strength: phone ? 1.8 : 3.0 }); break; // glitter everywhere
        case "M_sheer": case "ara_sleeve_sheer": p = toPhysical(m, {
          iridescence: 0.8, iridescenceIOR: 1.3, iridescenceThicknessRange: [200, 520],
          roughness: 0.3, sheen: 0.9, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xeef0ff),
          alphaMap: voileA, normalMap: voileN, normalScale: new THREE.Vector2(0.8, 0.8), // gathered voile folds + weave
          transparent: true, opacity: 0.75, color: new THREE.Color(0xdcdcf4), depthWrite: false, side: THREE.DoubleSide,
          emissive: new THREE.Color(0x000000),
        }); patch(p, { sparkle, rep: 18, strength: phone ? 0.5 : 0.9 }); break;
        case "M_wing": p = toPhysical(m, {
          emissive: new THREE.Color(0xe8e6ff), emissiveMap: m.map, emissiveIntensity: 0.45, // veins glow from their own texture
          iridescence: 1.0, iridescenceIOR: 1.35, iridescenceThicknessRange: [220, 700],
          roughness: 0.12, specularIntensity: 1.0, depthWrite: false, side: THREE.DoubleSide,
        }); patch(p, { sparkle, rep: 14, strength: phone ? 1.0 : 1.6 }); break;
      }
      done.set(m, p); return p;
    });
    o.material = mats.length === 1 ? mats[0] : mats;
  });
  return { update(t) { time.value = t; } };
}
