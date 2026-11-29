// Ara default eyes (Rapid R&D Lookdev, 2026-11-29). On by default, independent of ?look. Disable with ?eyes=off.
// Binds eye_L / eye_R (fallback: any mesh or material whose name matches /eye/i, excluding lash/brow/lid/socket/hidden)
// to a procedural blue-grey iris + clearcoat cornea (identity lock: blue-grey, never violet, never glowing white), and
// dims the eye to lid tone from the eyeBlinkLeft/Right morphs. Also a hair safety net: Ara_Hair* materials (not Ara_Hair_Flower) ignore COLOR_0
// (hair v2 stores strand data there, alpha ~0.1, which would discard most cards and leave her nearly bald).
// Everything is guarded: missing meshes are skipped, nothing throws. revert() restores the original materials.
import * as THREE from "three";

export const IRIS_BLUE_GREY = 0x8a9db0;
const E = { lid: 0xd8cdd6, iris: IRIS_BLUE_GREY, irisInner: 0x6f8396, limbal: 0x26303c, sclera: 0xc4c8d2, irisAngle: 0.50, pupilAngle: 0.15 };
const HAIR_CLAMP = 0.85; // hair output cap (below the stage bloom's knee: platinum, never a glowing haze)
const EYE_MESH = /^eye_[LR](\.\d+)?$/;
const EYE_ANY = /eye/i, EYE_NOT = /lash|brow|lid|socket|hidden|shadow|liner|bag/i;

function eyeMaterial(src) {
  const p = new THREE.MeshPhysicalMaterial({ name: "ara_eye_default", color: 0xffffff, roughness: 0.28, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.04, specularIntensity: 0.8, ior: 1.376, envMapIntensity: 0.6 });
  p.userData.front = { value: new THREE.Vector3(0, 0, 1) }; p.userData.center = { value: new THREE.Vector3() }; p.userData.blink = { value: 0 };
  const hasMap = !!(src && src.map); if (hasMap) p.map = src.map; // keep an authored eye texture if the GLB has one
  p.customProgramCacheKey = () => "araeye-default" + (hasMap ? "-map" : "");
  p.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uIris: { value: new THREE.Color(E.iris) }, uIrisIn: { value: new THREE.Color(E.irisInner) },
      uLimbal: { value: new THREE.Color(E.limbal) }, uSclera: { value: new THREE.Color(E.sclera) }, uIR: { value: E.irisAngle }, uPR: { value: E.pupilAngle },
      uFront: p.userData.front, uCenter: p.userData.center, uBlink: p.userData.blink, uLid: { value: new THREE.Color(E.lid) } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vEyeP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvEyeP = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vEyeP; uniform vec3 uIris, uIrisIn, uLimbal, uSclera, uFront, uCenter, uLid; uniform float uIR, uPR, uBlink;
float eyH(float x){ return fract(sin(x * 91.17) * 43758.55); }`).replace("#include <color_fragment>", `#include <color_fragment>
{ vec3 d = normalize(vEyeP - uCenter); vec3 F = normalize(uFront); vec3 X = normalize(cross(abs(F.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), F)); vec3 Y = cross(F, X);
  float a = acos(clamp(dot(d, F), -1.0, 1.0)); float th = atan(dot(d, Y), dot(d, X));
  float k = floor(th * 9.549 * 4.0); float fib = mix(0.82, 1.12, eyH(k)) * mix(0.9, 1.08, eyH(k * 1.7 + 3.0));
  float r = a / uIR;
  vec3 iris = mix(uIrisIn, uIris, smoothstep(0.25, 0.7, r)) * fib;
  iris = mix(iris, uLimbal, smoothstep(0.78, 0.98, r));
  vec3 c = mix(iris, uSclera, smoothstep(0.98, 1.06, r));
  c = mix(vec3(0.015, 0.017, 0.02), c, smoothstep(uPR * 0.9, uPR * 1.15, a));
  c *= mix(1.0, 0.82, smoothstep(1.3, 2.6, r));
  float vein = smoothstep(0.93, 1.0, eyH(floor(th * 30.0) + floor(a * 12.0) * 7.0)) * smoothstep(1.4, 2.2, r) * 0.25;
  c = mix(c, vec3(0.75, 0.42, 0.45), vein);
  ${hasMap ? "" : "diffuseColor.rgb = c;"}
  diffuseColor.rgb = mix(diffuseColor.rgb, uLid, smoothstep(0.6, 0.95, uBlink)); }`).replace("#include <dithering_fragment>", `#include <dithering_fragment>
  gl_FragColor.rgb *= 1.0 - 0.5 * smoothstep(0.1, 0.75, normal.y) * (1.0 - smoothstep(0.6, 0.95, uBlink));
  gl_FragColor.rgb = 0.8 * (1.0 - exp(-max(gl_FragColor.rgb, 0.0) / 0.8)); // soft cap: eyes never bloom or glow white`);
  };
  return p;
}

export function applyAraEyes(ara, opts = {}) {
  const undo = [], report = { eyes: [], blinkMorphs: [], hairVertexColorsOff: [] };
  try {
    const root = ara && (ara.root || ara.scene || ara); if (!root || !root.traverse) return { ...report, revert() {} };
    // hair safety net
    root.traverse((o) => {
      if (!o.isMesh || !/^Ara_Hair(?!_Flower)/.test(o.name || "")) return; // hair cards + scalp only: the flower accent keeps its colour
      for (const m of [].concat(o.material)) {
        if (!m) continue;
        if (m.vertexColors) { m.vertexColors = false; m.needsUpdate = true; report.hairVertexColorsOff.push(o.name); undo.push(() => { m.vertexColors = true; m.needsUpdate = true; }); }
        // anisotropic hair cards throw fireflies (inf/NaN) that the stage bloom turns into a white haze over the frame and
        // black specks: clamp the hair's output and drop NaNs. Chains any existing onBeforeCompile.
        if (!m.userData.araHairClamp) {
          const prevC = m.onBeforeCompile, prevK = m.customProgramCacheKey;
          m.onBeforeCompile = function (sh, r) { if (prevC) prevC.call(this, sh, r);
            sh.fragmentShader = sh.fragmentShader.replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  if (any(isnan(gl_FragColor.rgb)) || any(isinf(gl_FragColor.rgb))) gl_FragColor.rgb = vec3(0.0);\n  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(" + HAIR_CLAMP.toFixed(2) + "));"); };
          m.customProgramCacheKey = function () { return (prevK ? prevK.call(this) : "") + "|arahairclamp"; };
          m.userData.araHairClamp = true; m.needsUpdate = true;
          undo.push(() => { m.onBeforeCompile = prevC; m.customProgramCacheKey = prevK; delete m.userData.araHairClamp; m.needsUpdate = true; });
        }
      }
    });
    // eyes: exact names first, then the guarded /eye/i fallback
    let eyes = []; root.traverse((o) => { if (o.isMesh && EYE_MESH.test(o.name || "")) eyes.push(o); });
    if (!eyes.length) root.traverse((o) => {
      if (!o.isMesh || o.morphTargetDictionary) return; const mn = [].concat(o.material).map((m) => (m && m.name) || "").join(" ");
      const n = o.name || ""; if (!EYE_NOT.test(n) && (EYE_ANY.test(n) || (EYE_ANY.test(mn) && !EYE_NOT.test(mn)))) eyes.push(o);
    });
    root.updateMatrixWorld(true);
    const fwd = new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld);
    // blink source: the first mesh with eyeBlink morphs
    let blink = null; root.traverse((o) => { if (blink || !o.isMesh || !o.morphTargetDictionary) return; const d = o.morphTargetDictionary;
      const f = (s) => ["eyeBlink" + (s === "L" ? "Left" : "Right"), "eyeBlink_" + s, "blink_" + s, "Blink_" + s].find((k) => k in d);
      if (f("L") || f("R")) blink = { mesh: o, L: f("L"), R: f("R") }; });
    if (blink) report.blinkMorphs = [blink.L, blink.R];
    for (const e of eyes) {
      try {
        const orig = e.material, src = [].concat(orig)[0], m = eyeMaterial(src && src.map ? src : null);
        e.geometry.computeBoundingSphere(); m.userData.center.value.copy(e.geometry.boundingSphere.center);
        const q = new THREE.Quaternion(); e.getWorldQuaternion(q); m.userData.front.value.copy(fwd).applyQuaternion(q.invert()).normalize();
        e.material = m; report.eyes.push(e.name || "(unnamed)");
        const side = /(_|\.|\b)L\b|left/i.test(e.name || "") ? "L" : "R";
        const prev = e.onBeforeRender;
        e.onBeforeRender = function (...a) {
          try { if (blink && e.material === m) { const k = blink[side], inf = blink.mesh.morphTargetInfluences, w = k && inf ? inf[blink.mesh.morphTargetDictionary[k]] || 0 : 0;
            const f = 1 - THREE.MathUtils.smoothstep(w, 0.6, 0.95); m.userData.blink.value = w; m.clearcoat = Math.max(0.001, f); m.specularIntensity = 0.8 * f; m.envMapIntensity = 0.6 * f; } } catch (_) {}
          return prev && prev.apply(this, a);
        };
        undo.push(() => { e.material = orig; e.onBeforeRender = prev; m.dispose(); });
      } catch (err) { console.warn("[eyes] skipped", e.name, err); }
    }
    console.info("[eyes] default eyes:", report.eyes.join(",") || "none found", "| blink:", report.blinkMorphs.join(",") || "none", "| hair COLOR_0 off:", report.hairVertexColorsOff.join(",") || "none");
  } catch (err) { console.warn("[eyes] failed, keeping GLB eyes", err); }
  return { ...report, revert() { while (undo.length) try { undo.pop()(); } catch (_) {} } };
}
