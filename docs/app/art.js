// Ara "living art" body (default; ?body=art, &art=close|full): Ian's own Ara art brought to life in WebGL (2.5D).
// One full-screen shader over his painting + a Depth Anything V2 Small depth map (Apache-2.0, baked offline on CPU).
// Her own idle gaze moves her head by depth parallax (the pointer never drives her). Lids close over the eyes (no iris
// squash), lips and jaw open and shape to the voice level + visemes (legacy 6 or Oculus 15) over a procedural inner
// mouth, a smile lifts the corners and cheeks and softens the eyes, she winks on the smile beat, breathes, and her
// glitter twinkles under a soft glow. Same hooks as body.js, so ara.js chat, voice, gestures and Mind cues drive it.
// The art itself is never repainted: every effect is a warp or an additive light on top of Ian's pixels.
import * as THREE from "three";

// Feature geometry in art pixels (y down): centre, radii, tilt (deg); sag = how far the lip parting dips (in mouth ry).
const ART = {
  close: { W: 1008, H: 1792, face: [560, 900], faceTop: 380, head: [12, 7], sag: 0.45, open: 1.05,
    eyeL: { c: [395, 725], r: [90, 34], a: 14 }, eyeR: { c: [772, 803], r: [82, 32], a: 12 }, mouth: { c: [517, 1104], r: [133, 24], a: 11.3 },
    cheekL: [330, 900, 120, 90], cheekR: [760, 960, 110, 90], cheekLift: 9,
    // body life (v26): face held still inside prot; hair roots pinned at the crown; no wings/arms in this crop; the pointed shape at top left is pinned (Ian's call)
    body: { prot: [550, 830, 400, 530], crown: [560, 250, 520], wing: [0, 0, 0, 0], arm: [0, 0, 0, 0], chest: [420, 1760, 620, 380], hem: [1380, 1792],
      amp: [11, 0, 2.5, 0], breath: 4, keep: 1.3 }, crop: 0.2 },
  // full body: landmarks measured by hand on 7x crops of Ara_FullBody_Holographic.jpg (corners, lid lines, iris, lip parting)
  full: { W: 1008, H: 1792, face: [470, 290], faceTop: 170, head: [9, 5], sag: 0.0, open: 1.8,
    eyeL: { c: [438, 282], r: [12.5, 6.5], a: -19 }, eyeR: { c: [496, 255], r: [18, 7.5], a: -25 }, mouth: { c: [477.5, 309.5], r: [12.1, 2.3], a: -23.6 },
    cheekL: [446, 298, 10, 8], cheekR: [505, 281, 11, 8], cheekLift: 1.3,
    // body life (v26): wing bases (left, right) and shoulder pivots (left, right) pinned; bodice above hem.x stays put; legs move with the gown
    body: { prot: [468, 283, 54, 70], crown: [455, 178, 330], wing: [318, 410, 600, 405], arm: [432, 398, 614, 412], chest: [495, 415, 125, 85], hem: [640, 1560],
      amp: [4, 0.011, 6, 0.007], breath: 1.3, keep: 1.45 }, crop: 0.14 }
};

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tCol, tDep;
uniform vec2 uRes, uOff, uImg, uFeath, uFace; uniform float uScale, uTime, uBreath, uGlow, uSpark, uNight, uPulse, uTilt;
uniform float uOpen, uSmile, uRound, uWide, uPress, uSoft, uSag, uOpenK, uCheekLift;
uniform vec2 uHead, uGaze; uniform vec4 uEyeL, uEyeR, uMouth, uCheekL, uCheekR; uniform vec3 uAng; uniform vec2 uBlink;
uniform sampler2D tMask; uniform vec4 uProt, uWing, uArm, uChest, uAmp; uniform vec3 uCrown; uniform vec2 uHem; uniform float uBr, uBreathPx, uLife, uKeep;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); } // column-major: rotates by +a (y down)
vec2 tuv(vec2 ip){ return vec2(ip.x / uImg.x, 1.0 - ip.y / uImg.y); }
float dep(vec2 ip){ return texture2D(tDep, tuv(ip)).r; }
// Eye: iris glance, upper lid slides down OVER the eye (the eye is never scaled), lower lid rises late / on a smile.
vec2 eye(vec2 ip, vec4 E, float ang, float b, float soft, inout float sh){
  vec2 q = rot(-ang) * (ip - E.xy); vec2 e = q / E.zw; float ax = abs(e.x);
  if (ax > 1.35 || e.y < -2.6 || e.y > 1.9) return ip;
  float wg = smoothstep(1.05, 0.45, length(e));
  e.x -= uGaze.x * 0.10 * wg; e.y -= uGaze.y * 0.12 * wg;
  float m = min(ax, 1.0), h = sqrt(max(0.0, 1.0 - m * m));
  float top = -h, closed = 0.40 * h, lid = mix(top, closed, b), y0 = top - 1.35, yb = h + 0.75;
  float ll = mix(h, closed, max(smoothstep(0.55, 1.0, b), soft));
  float wx = smoothstep(1.3, 0.9, ax), ny = e.y;
  if (e.y > y0 && e.y < lid) ny = mix(y0, top, (e.y - y0) / max(lid - y0, 1e-3));
  else if (e.y > ll && e.y < yb) ny = mix(h, yb, (e.y - ll) / max(yb - ll, 1e-3));
  e.y = mix(e.y, ny, wx);
  float dl = (q.y / E.w) - lid, lw = max(0.02, 1.0 / (E.w * E.w)); sh *= 1.0 - 0.35 * b * wx * exp(-dl * dl / lw);
  return E.xy + rot(ang) * (e * E.zw);
}
// Mouth: lips + jaw on a smooth field that follows the art's curved parting; the gap shows a painted inner mouth.
vec2 mouth(vec2 ip, inout float sh, inout vec4 inner, inout float gb){
  vec2 q = rot(-uAng.z) * (ip - uMouth.xy); vec2 e = q / uMouth.zw;
  if (abs(e.x) > 3.0 || e.y < -5.0 || e.y > 10.0) return ip;
  float ypt = uSag * clamp(1.0 - e.x * e.x, 0.0, 1.0); e.y -= ypt;
  float wreg = exp(-pow(e.y / 3.0, 2.0)) * smoothstep(2.6, 1.2, abs(e.x));
  e.x /= 1.0 + (-0.16 * uRound + 0.07 * uWide + 0.06 * uSmile) * wreg;
  float ax = abs(e.x);
  float lip = pow(clamp(1.0 - ax * ax, 0.0, 1.0), 0.75) * (1.0 - 0.25 * uRound * ax);
  float jaw = exp(-pow(e.x / 1.7, 2.0));
  float prof = mix(lip, jaw, smoothstep(0.6, 2.6, e.y)), fall = 1.0 - smoothstep(3.5, 8.0, e.y);
  float O = uOpen * uOpenK;
  float D = O * prof * fall - uPress * 0.22 * lip * exp(-pow(e.y / 1.6, 2.0));
  float U = uOpen * 0.22 * lip * exp(-pow(e.y / 1.4, 2.0));
  float yl = O * lip, yu = -uOpen * 0.22 * lip;
  float sy = e.y < 0.0 ? e.y + U : e.y - D;
  if (uOpen > 0.02 && e.y > yu && e.y < yl) {
    sy = 0.0;
    float gh = max(yl - yu, 0.0), g = clamp((e.y - yu) / max(gh, 1e-3), 0.0, 1.0);
    float px1 = 1.2 / uMouth.w; // keep the lip edges at least ~1 art px soft (small full-body mouth)
    float edge = smoothstep(0.0, max(0.16, px1), e.y - yu) * smoothstep(0.0, max(0.22, px1 * 1.3), yl - e.y) * smoothstep(0.0, max(0.04, px1), gh);
    float tb = smoothstep(0.42, 0.12, g) * smoothstep(0.25, 0.7, gh) * (1.0 - 0.6 * uRound) * smoothstep(1.0, 0.4, ax);
    float tg = smoothstep(0.55, 1.0, g) * smoothstep(0.6, 1.2, gh) * 0.6;
    float big = smoothstep(3.0, 7.0, gh * uMouth.w); tb *= big; tg *= big; // gap under ~3 art px: no teeth/tongue stripes (they alias into a zipper)
    vec3 c = mix(vec3(0.16, 0.09, 0.17), vec3(0.66, 0.64, 0.72), tb);
    c = mix(c, vec3(0.42, 0.20, 0.30), tg) * (0.55 + 0.45 * smoothstep(1.0, 0.2, ax));
    c = mix(vec3(0.34, 0.19, 0.25), c, big); // a small parting reads as shaded lip, not a black slash
    inner = vec4(c, edge); gb = 1.0; // the stretched parting row is sampled soft (no stair-step on small mouths)
  }
  sy += uSmile * 0.75 * smoothstep(0.3, 1.05, ax) * smoothstep(2.2, 1.0, ax) * exp(-e.y * e.y / 6.0);
  float ypt2 = uSag * clamp(1.0 - e.x * e.x, 0.0, 1.0);
  return uMouth.xy + rot(uAng.z) * (vec2(e.x, sy + ypt2) * uMouth.zw);
}
vec2 cheek(vec2 ip, vec4 C){ vec2 d = (ip - C.xy) / C.zw; return ip + vec2(0.0, uSmile * uCheekLift * exp(-dot(d, d) * 1.2)); }
vec3 stars(vec2 p){
  vec3 c = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float sc = i == 0 ? 7.0 : 3.2; vec2 g = p / (sc * 6.0); vec2 id = floor(g), f = fract(g) - 0.5;
    float h = hash(id + float(i) * 17.0); vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5;
    float d = length(f - o * 0.7); float tw = 0.55 + 0.45 * sin(uTime * (0.8 + h * 2.0) + h * 40.0);
    c += step(0.82, h) * tw * smoothstep(0.08 + 0.05 * float(i), 0.0, d) * mix(vec3(0.8, 0.82, 1.0), vec3(0.75, 0.6, 1.0), hash(id + 9.0)) * (i == 0 ? 0.6 : 1.0);
  }
  return c;
}
// Body life: soft region masks (R hair, G wings, B gown + sheer sleeves + legs, A arms/hands) drive tiny smooth warps.
// The face ellipse is held still; roots, wing bases and shoulders are pinned. Returns the displaced lookup; wl = wing light.
vec2 body(vec2 ip, inout float wl){
  if (uLife <= 0.0) return ip;
  vec4 m = texture2D(tMask, tuv(ip)) * uLife;
  vec2 pe = (ip - uProt.xy) / uProt.zw; float keep = smoothstep(1.0, uKeep, length(pe)); // 0 on the face
  float t = uTime; vec2 d = vec2(0.0);
  // breathing: chest + shoulders rise a hair with the idle breath
  vec2 ce = (ip - uChest.xy) / uChest.zw; d.y -= uBreathPx * uBr * exp(-dot(ce, ce) * 1.6) * keep;
  // hair: roots pinned at the crown, tips sway; strands that frame the face lag a little behind
  float hr = length(ip - uCrown.xy) / uCrown.z, pin = smoothstep(0.12, 0.9, hr);
  float lag = 0.9 * exp(-pow((ip.x - uProt.x) / (uProt.z * 2.2), 2.0));
  float ph = t * 0.85 - lag - hr * 1.4;
  d.x += uAmp.x * m.r * pin * keep * (sin(ph) + 0.3 * sin(t * 1.9 - hr * 3.0));
  d.y += uAmp.x * 0.3 * m.r * pin * keep * sin(ph * 0.8 + 1.3);
  // wings: slow breathe about the bases at her back (left / right by side of the body)
  float side = smoothstep(uWing.x, uWing.z, ip.x);
  vec2 wb = mix(uWing.xy, uWing.zw, side); float wa = uAmp.y * sin(t * 0.75 + side * 0.6) * (side > 0.5 ? 1.0 : -1.0);
  d += (rot(wa) * (ip - wb) - (ip - wb)) * m.g * keep;
  wl = m.g * keep * (0.5 + 0.5 * sin(t * 0.75 + side * 0.6 + 0.8));
  // gown: hem and sheer layers drift, bodice above uHem.x stays put
  float gw = m.b * smoothstep(uHem.x, uHem.y, ip.y) * keep;
  d.x += uAmp.z * gw * (0.7 * sin(t * 0.55 + ip.y / 170.0 + ip.x / 420.0) + 0.3 * sin(t * 1.25 + ip.y / 85.0));
  d.y += uAmp.z * 0.25 * gw * sin(t * 0.7 + ip.x / 140.0);
  // arms/hands: very small idle drift about each shoulder
  float as = smoothstep(uArm.x, uArm.z, ip.x); vec2 ap = mix(uArm.xy, uArm.zw, as);
  float aa = uAmp.w * sin(t * 0.5 + as * 2.1);
  d += (rot(aa) * (ip - ap) - (ip - ap)) * m.a * keep;
  return ip - d;
}
void main(){
  vec2 sp = vec2(vUv.x, 1.0 - vUv.y) * uRes;
  vec2 ip = (sp - uOff) / uScale;
  vec2 anc = vec2(uImg.x * 0.5, uImg.y);
  ip = anc + rot(uTilt) * (ip - anc) / (1.0 + uBreath);   // breathing + sway about her base
  float wl = 0.0; ip = body(ip, wl);
  float d0 = dep(ip); vec2 p1 = ip - uHead * (d0 - 0.62);
  float d1 = dep(p1); ip = ip - uHead * (d1 - 0.62);
  float sh = 1.0, gb = 0.0; vec4 inner = vec4(0.0);
  ip = cheek(ip, uCheekL); ip = cheek(ip, uCheekR);
  ip = mouth(ip, sh, inner, gb);
  ip = eye(ip, uEyeL, uAng.x, uBlink.x, uSoft, sh);
  ip = eye(ip, uEyeR, uAng.y, uBlink.y, uSoft, sh);
  vec2 cuv = clamp(tuv(ip), 0.0, 1.0);
  vec3 col = (gb > 0.0 ? texture2D(tCol, cuv, 2.0).rgb : texture2D(tCol, cuv).rgb) * sh;
  col = mix(col, inner.rgb, inner.a);
  col += col * wl * 0.07 * vec3(0.9, 0.92, 1.0); // wings: translucent breathe (added light only)
  vec3 blur = texture2D(tCol, cuv, 4.0).rgb;
  float L = dot(col, vec3(0.299, 0.587, 0.114)), Lb = dot(blur, vec3(0.299, 0.587, 0.114));
  vec2 cell = floor(ip / 3.0); float ph = hash(cell);
  float tw = pow(0.5 + 0.5 * sin(uTime * (1.3 + ph * 2.4) + ph * 60.0), 6.0);
  float hp = clamp((L - Lb - 0.05) * 5.0, 0.0, 1.0) * smoothstep(0.45, 0.8, L);
  col += hp * tw * uSpark * vec3(0.95, 0.93, 1.0) * (1.0 - inner.a);
  float sweep = exp(-pow(fract((ip.x * 0.6 + ip.y) / (uImg.y * 1.4) - uTime * 0.045) - 0.5, 2.0) * 90.0);
  col += sweep * smoothstep(0.5, 0.85, Lb) * 0.07 * vec3(0.8, 0.85, 1.0);
  vec3 glo = texture2D(tCol, cuv, 6.0).rgb; col += max(glo - 0.35, 0.0) * uGlow * vec3(0.85, 0.82, 1.0);
  // light pulse: a soft ring of her light expanding from her face
  float rr = length((ip - uFace) / uImg.y), R = 0.05 + (1.0 - uPulse) * 0.45;
  col += uPulse * (0.10 * exp(-pow((rr - R) / 0.035, 2.0)) + 0.06 * exp(-rr * rr / 0.02)) * vec3(0.75, 0.82, 1.0);
  vec2 ed = min(ip, uImg - ip);
  float a = smoothstep(-uFeath.x * 0.05, uFeath.x, ed.x) * smoothstep(-uFeath.y * 0.05, uFeath.y, ed.y);
  vec3 haze = texture2D(tCol, vec2(0.5, cuv.y), 9.0).rgb;
  float mx = abs(mod(ip.x / uImg.x + 1.0, 2.0) - 1.0); // mirrored, very soft copy of her own painting fills the sides (nebula, not flat black)
  float outd = max(-min(ed.x, 0.0), 0.0) / uImg.x;
  vec3 neb = texture2D(tCol, vec2(mx, cuv.y), 8.0).rgb * smoothstep(1.6, 0.0, outd) * (0.40 + 0.25 * sin(uTime * 0.12 + ip.y / 500.0));
  vec3 bg = vec3(0.014, 0.016, 0.042) + haze * 0.05 * exp(-outd * uImg.x / 500.0) + neb * 0.20 + stars(sp);
  vec3 c = mix(bg, col, a);
  c += stars(sp + 333.0) * 0.35 * smoothstep(0.18, 0.02, L) * a;
  c *= mix(1.0, 0.86, uNight); c += uNight * 0.03 * vec3(0.3, 0.3, 0.6);
  gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
}`;

function loadTex(url) {
  return new Promise((res, rej) => new THREE.TextureLoader().load(url, (t) => {
    t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; res(t);
  }, undefined, () => rej(new Error("art texture failed: " + url))));
}
const damp = (x, v, tgt, k, dt) => {
  const n = Math.max(1, Math.ceil(dt * k * 2)), h = dt / n; // substeps keep the spring stable on slow frames
  for (let i = 0; i < n; i++) { v.v += ((tgt - x) * k * k - 2 * k * v.v) * h; x += v.v * h; }
  return Number.isFinite(x) ? x : (v.v = 0, tgt);
};
const clamp01 = (x) => Math.max(0, Math.min(1, x || 0));
// Visemes -> mouth shape. Accepts ara.js' 6 legacy keys and the 15 Oculus names (with or without "viseme_").
const VSHAPE = { // [open, round, wide, press]
  aa: [1, 0, 0.1, 0], AA: [1, 0, 0.1, 0], O: [0.75, 0.85, 0, 0], OO: [0.6, 1, 0, 0], U: [0.45, 1, 0, 0], E: [0.5, 0, 0.9, 0], EE: [0.45, 0, 1, 0],
  I: [0.35, 0, 1, 0], DD: [0.4, 0, 0.3, 0], nn: [0.3, 0, 0.3, 0], kk: [0.45, 0, 0.2, 0], RR: [0.35, 0.4, 0, 0], L: [0.4, 0, 0.3, 0],
  CH: [0.3, 0.5, 0.3, 0], SS: [0.2, 0, 0.7, 0], TH: [0.25, 0, 0.3, 0], FF: [0.12, 0, 0.3, 0.5], PP: [0, 0, 0, 1], MBP: [0, 0, 0, 1], sil: [0, 0, 0, 0] };
function shapeOf(w) {
  let tw = 0, o = 0, r = 0, wd = 0, p = 0;
  for (const k in w) { const n = k.replace(/^viseme_/, ""), s = VSHAPE[n], x = +w[k] || 0; if (!s || x <= 0) continue; tw += x; o += s[0] * x; r += s[1] * x; wd += s[2] * x; p += s[3] * x; }
  return tw > 0 ? { open: o / tw, round: r / tw, wide: wd / tw, press: p / tw, sil: (w.sil || w.viseme_sil || 0) > 0.5 && tw <= (w.sil || w.viseme_sil) } : null;
}

export async function mountArt(container, { variant = "close", phone = false, onProgress = () => {}, frame = null } = {}) {
  variant = ART[variant] ? variant : "close"; let A = ART[variant];
  const canvas = document.createElement("canvas"); canvas.id = "gl"; container.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: phone ? "low-power" : "high-performance" });
  if (!renderer.capabilities.isWebGL2) { renderer.dispose(); canvas.remove(); throw new Error("no WebGL2"); }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // Ian's pixels pass straight through
  onProgress(0.1);
  const noMask = () => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; }; // no mask: body life off, art still works
  const load = (v) => Promise.all([loadTex(`art/${v}${phone ? "-sm" : ""}.webp`), loadTex(`art/${v}-depth.png`), loadTex(`art/${v}-mask.png`).catch(noMask)]);
  let [tCol, tDep, tMask] = await load(variant);
  onProgress(1);
  const V2 = (a, b) => new THREE.Vector2(a, b), V4 = (a) => new THREE.Vector4(...a);
  const U = {
    tCol: { value: tCol }, tDep: { value: tDep }, tMask: { value: tMask }, uProt: { value: new THREE.Vector4() }, uWing: { value: new THREE.Vector4() }, uArm: { value: new THREE.Vector4() },
    uChest: { value: new THREE.Vector4() }, uAmp: { value: new THREE.Vector4() }, uCrown: { value: new THREE.Vector3() }, uHem: { value: V2() }, uBr: { value: 0 }, uBreathPx: { value: 0 }, uLife: { value: 1 }, uKeep: { value: 1.45 }, uRes: { value: V2() }, uOff: { value: V2() }, uImg: { value: V2(A.W, A.H) }, uFeath: { value: V2(1, 1) }, uFace: { value: V2() },
    uScale: { value: 1 }, uTime: { value: 0 }, uBreath: { value: 0 }, uGlow: { value: 0.16 }, uSpark: { value: phone ? 0.4 : 0.5 }, uNight: { value: 0 }, uPulse: { value: 0 }, uTilt: { value: 0 },
    uOpen: { value: 0 }, uSmile: { value: 0 }, uRound: { value: 0 }, uWide: { value: 0 }, uPress: { value: 0 }, uSoft: { value: 0 }, uSag: { value: 0 }, uOpenK: { value: 1 }, uCheekLift: { value: 0 },
    uHead: { value: V2() }, uGaze: { value: V2() }, uBlink: { value: V2() },
    uEyeL: { value: new THREE.Vector4() }, uEyeR: { value: new THREE.Vector4() }, uMouth: { value: new THREE.Vector4() }, uCheekL: { value: new THREE.Vector4() }, uCheekR: { value: new THREE.Vector4() },
    uAng: { value: new THREE.Vector3() }
  };
  function bindGeom() {
    U.uImg.value.set(A.W, A.H); U.uFace.value.set(...A.face); U.uSag.value = A.sag; U.uOpenK.value = A.open; U.uCheekLift.value = A.cheekLift;
    U.uEyeL.value.copy(V4([...A.eyeL.c, ...A.eyeL.r])); U.uEyeR.value.copy(V4([...A.eyeR.c, ...A.eyeR.r])); U.uMouth.value.copy(V4([...A.mouth.c, ...A.mouth.r]));
    U.uCheekL.value.copy(V4(A.cheekL)); U.uCheekR.value.copy(V4(A.cheekR));
    U.uAng.value.set(A.eyeL.a, A.eyeR.a, A.mouth.a).multiplyScalar(Math.PI / 180);
    const B = A.body; U.uProt.value.copy(V4(B.prot)); U.uWing.value.copy(V4(B.wing)); U.uArm.value.copy(V4(B.arm)); U.uChest.value.copy(V4(B.chest));
    U.uAmp.value.copy(V4(B.amp)); U.uCrown.value.set(...B.crown); U.uHem.value.set(...B.hem); U.uBreathPx.value = B.breath; U.uKeep.value = B.keep;
  }
  bindGeom();
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: U, depthTest: false, depthWrite: false });
  const scene = new THREE.Scene(), cam = new THREE.Camera();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));

  // Framing: keep her face clear of the UI. frame() (from ara.js) returns the free screen box {l, t, r, b} in CSS px.
  let dprCap = phone ? 1.5 : 2;
  function fit() {
    const w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight, dpr = Math.min(devicePixelRatio || 1, dprCap);
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
    const W = w * dpr, H = h * dpr; U.uRes.value.set(W, H);
    const box = (frame && frame()) || { l: 0, t: 0, r: w, b: h };
    const bl = box.l * dpr, br = box.r * dpr, bt = box.t * dpr, bw = br - bl;
    let s, ox, oy;
    if (W / H < 0.8) { // narrow: cover the screen, face centred
      s = Math.max(W / A.W, H / A.H); ox = W * 0.5 - A.face[0] * s; ox = Math.min(0, Math.max(W - A.W * s, ox)); oy = (H - A.H * s) / 2;
      const need = bt + 6 * dpr - A.faceTop * s; if (oy < need) oy = Math.min(need, H * 0.25); // her face below the header/chips
      U.uFeath.value.set(1, oy > 1 ? 120 : 1);
    } else { // wide: her full height in the free box beside the chat
      // wide desktop: as large as the free height allows (the dress tail / shoulders may run off the bottom a little), face just under the chips,
      // centred on the screen (shifted left only enough to keep her face and hands clear of the chat), starfield + soft nebula on the sides
      const bt2 = bt + 6 * dpr, crop = (A.crop || 0) * H; s = Math.min((H + crop - bt2) / Math.max(1, A.H - A.faceTop), 1.35 * H / A.H); oy = bt2 - A.faceTop * s; if (oy > 0) oy = Math.min(oy, H - A.H * s > 0 ? H - A.H * s : 0);
      const aw = A.W * s, cx = Math.min(W / 2, br - aw / 2 + 0.16 * aw); ox = Math.max(bl - 0.1 * aw, cx - aw / 2);
      if (aw > bw * 1.25) ox = bl + bw * 0.5 - A.face[0] * s;
      U.uFeath.value.set(200, oy > 1 ? 120 : 1);
    }
    U.uScale.value = s; U.uOff.value.set(ox, oy);
  }
  fit(); const ro = new ResizeObserver(fit); ro.observe(container); addEventListener("resize", fit);

  const st = { t: 0, level: 0, levelT: 0, smile: 0, smileT: 0, glow: 0, pulse: 0, spark: 0, listening: false, speaking: false, vis: null, visT: -9,
    hx: 0, hy: 0, hvx: { v: 0 }, hvy: { v: 0 }, gx: 0, gy: 0, gvx: { v: 0 }, gvy: { v: 0 }, tilt: 0, tv: { v: 0 }, tx: 0, ty: 0, next: 1.5,
    blinkWait: 2.2, blinkPh: -1, blinkW: 0, wink: -1, winkW: 0, gests: [], mood: "idle", forced: null, open: 0, round: 0, wide: 0, press: 0, loopUntil: 0 };
  // Gestures: [duration s, fn(u 0..1, env, tSec) -> {hx, hy, tilt, smile, glow, pulse, spark, gx, gy}]
  const S = Math.sin, PI = Math.PI;
  const GEST = {
    offer: [2.4, (u, e) => ({ hy: 0.9 * S(PI * Math.min(1, u * 1.6)), tilt: 0.012 * e, smile: 0.5 * e, glow: 0.5 * e, hx: 0.3 * e })],
    gesture_open_palm: [2.2, (u, e) => ({ hy: 0.7 * e, tilt: 0.01 * e, smile: 0.4 * e, glow: 0.4 * e })],
    gesture_reach: [2.2, (u, e) => ({ hx: 0.8 * e, hy: 0.4 * e, glow: 0.3 * e })],
    light: [2.2, (u, e) => ({ glow: 1.0 * e, pulse: 1 - u, spark: 1.0 * e, hy: -0.4 * e })],
    smile: [2.4, (u, e) => ({ smile: 0.95 * e, hy: 0.3 * e, tilt: -0.01 * e })],
    smile_warm: [2.4, (u, e) => ({ smile: 0.85 * e, hy: 0.3 * e, tilt: -0.01 * e })],
    turn: [3.4, (u, e) => ({ hx: 1.9 * S(u * PI * 2), hy: 0.25 * e, tilt: 0.014 * S(u * PI * 2), gx: 0.6 * S(u * PI * 2) })],
    teach: [2.8, (u, e, t) => ({ hy: 0.7 * S(u * PI * 4) * e, gy: -0.6 * e, gx: 0.3 * e, tilt: 0.012 * e, glow: 0.25 * e })],
    build: [2.8, (u, e) => ({ spark: 1.4 * e, glow: 0.6 * e, pulse: u < 0.5 ? 1 - u * 2 : 0, hx: -0.5 * e, gy: 0.5 * e })],
    walk_inplace: [3.2, (u, e, t) => ({ hy: 0.55 * S(t * 6.0), hx: 0.35 * S(t * 3.0), tilt: 0.02 * S(t * 3.0) })],
    refuse: [1.8, (u, e, t) => ({ hx: 0.9 * S(t * 13) * e, tilt: -0.006 * e })],
    talk_loop: [3.4, (u, e, t) => ({ hy: 0.35 * S(t * 4.2) * e, glow: 0.15 * e })],
    nod: [1.6, (u, e) => ({ hy: 0.8 * S(u * PI * 2) * e })]
  };
  let acc = 0, nacc = 0, raf = 0, last = performance.now(), night = false, alive = true, skip = 0, frames = 0, manual = false;
  function update(dt) {
    const t = (st.t += dt);
    st.next -= dt;
    const mood = st.forced || (st.speaking ? "speaking" : st.listening ? "listening" : "idle"); st.mood = mood;
    if (st.next <= 0) {
      if (mood === "speaking") { st.tx = (Math.random() - 0.5) * 0.35; st.ty = (Math.random() - 0.5) * 0.25; st.next = 1.2 + Math.random() * 1.6; }
      else if (mood === "listening" || mood === "thinking") { st.tx = -0.55 + Math.random() * 0.2; st.ty = -0.5 + Math.random() * 0.2; st.next = 1.6 + Math.random(); }
      else { st.tx = (Math.random() * 2 - 1) * 0.85; st.ty = (Math.random() * 2 - 1) * 0.55; if (Math.random() < 0.3) { st.tx = 0; st.ty = 0; } st.next = 1.4 + Math.random() * 2.6; }
    }
    let gx = st.tx, gy = st.ty, hx = st.tx * 0.6 + Math.sin(t * 0.23) * 0.35, hy = st.ty * 0.5 + Math.sin(t * 0.31 + 1.0) * 0.25, tilt = Math.sin(t * 0.17) * 0.004;
    let smileG = 0, glowG = 0, pulseG = 0, sparkG = 0;
    st.gests = st.gests.filter((g) => {
      g.t += dt; const [d, fn] = GEST[g.n]; const loopOn = g.until && performance.now() < g.until;
      const u = loopOn ? (g.t % d) / d : Math.min(1, g.t / d), env = loopOn ? Math.min(1, g.t / 0.4) : Math.sin(PI * u);
      const r = fn(u, env, g.t);
      hx += r.hx || 0; hy += r.hy || 0; tilt += r.tilt || 0; gx += r.gx || 0; gy += r.gy || 0;
      smileG = Math.max(smileG, r.smile || 0); glowG = Math.max(glowG, r.glow || 0); pulseG = Math.max(pulseG, r.pulse || 0); sparkG = Math.max(sparkG, r.spark || 0);
      return loopOn || g.t < d;
    });
    if (st.speaking) hy += st.level * 0.35 * Math.sin(t * 7.0);
    st.hx = damp(st.hx, st.hvx, Math.max(-2.2, Math.min(2.2, hx)), 2.6, dt); st.hy = damp(st.hy, st.hvy, Math.max(-1.4, Math.min(1.4, hy)), 2.8, dt);
    st.tilt = damp(st.tilt, st.tv, Math.max(-0.03, Math.min(0.03, tilt)), 2.4, dt);
    st.gx = damp(st.gx, st.gvx, Math.max(-1, Math.min(1, gx)), 14, dt); st.gy = damp(st.gy, st.gvy, Math.max(-1, Math.min(1, gy)), 14, dt);
    U.uHead.value.set(st.hx * A.head[0], st.hy * A.head[1]); U.uGaze.value.set(st.gx, st.gy); U.uTilt.value = st.tilt;
    U.uBr.value = Math.sin(t * PI * 2 / 4.4); U.uBreath.value = 0.0035 * U.uBr.value;
    const bdt = Math.min(dt, 0.05);
    if (st.blinkPh < 0) { st.blinkWait -= dt; if (st.blinkWait <= 0) { st.blinkPh = 0; st.blinkWait = 3.0 + Math.random() * 2.4; } }
    if (st.blinkPh >= 0) { st.blinkPh += bdt / 0.3; const x = st.blinkPh; st.blinkW = x < 0.33 ? x / 0.33 : x < 0.45 ? 1 : x < 1 ? 1 - (x - 0.45) / 0.55 : 0; if (x >= 1) { st.blinkPh = -1; st.blinkW = 0; } }
    if (st.wink >= 0) { st.wink += bdt / 0.8; const x = st.wink; st.winkW = x < 0.2 ? x / 0.2 : x < 0.6 ? 1 : x < 1 ? 1 - (x - 0.6) / 0.4 : 0; if (x >= 1) { st.wink = -1; st.winkW = 0; } }
    const sb = (b) => b * b * (3 - 2 * b);
    U.uBlink.value.set(sb(st.blinkW), sb(Math.max(st.blinkW, st.winkW)));
    // voice -> mouth: loudness opens the jaw, the viseme picks the shape
    st.level += (st.levelT - st.level) * Math.min(1, dt * 22);
    const sh = (st.vis && t - st.visT < 0.3) ? shapeOf(st.vis) : null;
    const amp = st.speaking ? Math.min(1, st.level * 1.35) : 0;
    let openT = amp, roundT = 0, wideT = 0, pressT = 0;
    if (sh) { openT = sh.sil ? 0 : amp * (0.25 + 0.75 * sh.open); roundT = sh.round * Math.min(1, amp * 2); wideT = sh.wide * Math.min(1, amp * 2); pressT = sh.press * (st.speaking ? 1 : 0); }
    const k = (x) => Math.min(1, dt * x);
    st.open += (openT - st.open) * k(24); st.round += (roundT - st.round) * k(16); st.wide += (wideT - st.wide) * k(16); st.press += (pressT - st.press) * k(20);
    st.smile += (Math.max(st.smileT, smileG) - st.smile) * k(6);
    U.uOpen.value = st.open; U.uRound.value = st.round; U.uWide.value = st.wide; U.uPress.value = st.press * (1 - st.open);
    U.uSmile.value = st.smile; U.uSoft.value = 0.35 * st.smile;
    st.glow = Math.max(0, st.glow - dt * 0.8); st.pulse = Math.max(0, st.pulse - dt * 0.7);
    U.uGlow.value = (night ? 0.24 : 0.16) + Math.max(st.glow, glowG) * 0.32 + (st.listening ? 0.06 : 0) + (st.speaking ? st.level * 0.05 : 0);
    U.uPulse.value = Math.max(st.pulse, pulseG); U.uSpark.value = (phone ? 0.4 : 0.5) * (1 + 1.2 * sparkG);
    U.uTime.value = t; U.uNight.value += ((night ? 1 : 0) - U.uNight.value) * k(3);
  }
  function frameLoop(now) {
    if (!alive) return; raf = requestAnimationFrame(frameLoop);
    if (manual) return;
    if (document.hidden) { last = now; return; }
    if (phone && (skip ^= 1)) return;  // phones: ~30 fps
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    // cheap fps win: if the real frame rate stays low, drop the render resolution one step (never below 1x); close-ups stay sharp otherwise
    if (dt > 0) { acc += dt; nacc++; if (acc > 2.5) { const f = nacc / acc; acc = 0; nacc = 0; if (f < (phone ? 24 : 45) && dprCap > 1.01) { dprCap = Math.max(1, dprCap - 0.5); fit(); } } }
    update(dt); renderer.render(scene, cam); frames++;
  }
  raf = requestAnimationFrame(frameLoop);
  const startG = (n, hold) => { if (!GEST[n]) n = "nod"; st.gests = st.gests.filter((g) => g.n !== n); st.gests.push({ n, t: 0, until: hold ? performance.now() + hold : 0 }); };

  const api = {
    kind: "art", get variant() { return variant; }, clips: Object.keys(GEST).concat(["speak", "idle"]), hostUpdates: true, hasBlink: true,
    play(name, { loop = false, hold = 0 } = {}) {
      if (name === "speak" || name === "talk_loop") { st.speaking = true; if (hold) startG("talk_loop", hold); return; }
      if (name === "smile_warm" || name === "smile") st.wink = 0;
      if (name === "light") { st.glow = 1; st.pulse = 1; }
      startG(name, loop ? (hold || 3200) : 0);
    },
    stopLoop(name) { if (name === "speak" || name === "talk_loop") { st.speaking = false; st.levelT = 0; st.gests = st.gests.filter((g) => g.n !== "talk_loop"); } else st.gests = st.gests.filter((g) => g.n !== name); },
    update() {}, weightOf() { return 0; }, get current() { return (st.gests[0] && st.gests[0].n) || (st.speaking ? "talk_loop" : "idle"); },
    setLevel(v) { st.levelT = clamp01(v); },
    setVisemes(w) { if (w) { st.vis = w; st.visT = st.t; } },
    visemeKeys: ["viseme_AA", "viseme_EE", "viseme_OO", "viseme_MBP", "viseme_FF", "viseme_L"],
    setSmile(v) { st.smileT = clamp01(v); },
    setPointer() { /* no-op: the pointer must not drive her head */ },
    setGaze(m) { st.forced = m || null; st.next = 0; },
    wink() { st.wink = 0; }, blink() { st.blinkPh = 0; },
    faceState() { return { smile: st.smile, blink: st.blinkW, wink: st.winkW, level: st.level, open: st.open, round: st.round, wide: st.wide, press: st.press,
      look: { x: st.hx, y: st.hy, tilt: st.tilt }, gaze: { mood: st.mood, x: st.gx, y: st.gy }, gestures: st.gests.map((g) => g.n), glow: U.uGlow.value, pulse: U.uPulse.value, variant, frames }; },
    lightPulse() { st.glow = 1; st.pulse = 1; },
    setListening(v) { st.listening = !!v; st.next = 0; },
    async setVariant(v) {
      if (!ART[v] || v === variant) return variant;
      const [c, d, mk] = await load(v); const oc = tCol, od = tDep, om = tMask;
      tCol = c; tDep = d; tMask = mk; U.tCol.value = c; U.tDep.value = d; U.tMask.value = mk; variant = v; A = ART[v]; bindGeom(); fit(); oc.dispose(); od.dispose(); om.dispose();
      return variant;
    },
    refit: fit,
    setLife(v) { U.uLife.value = v ? 1 : 0; }, // QA/before-after: body life on/off (face life unaffected)
    layout() { return { ox: U.uOff.value.x, oy: U.uOff.value.y, s: U.uScale.value, dpr: renderer.getPixelRatio(), faceTop: A.faceTop, face: A.face, eyes: [A.eyeL.c, A.eyeR.c] }; },
    // QA only: freeze the clock and render deterministic frames (video capture on slow headless GPUs).
    step(dt) { manual = true; update(dt); renderer.render(scene, cam); frames++; },
    resume() { manual = false; last = performance.now(); },
    stage: {
      setNight(on) { night = !!on; },
      dispose() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); removeEventListener("resize", fit); try { tCol.dispose(); tDep.dispose(); tMask.dispose(); mat.dispose(); renderer.dispose(); } catch (e) {} canvas.remove(); }
    }
  };
  return api;
}
