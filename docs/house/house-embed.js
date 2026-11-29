// Ara's House, embeddable. One Ara: Live's window.AraBody (reparented in), else (standalone only)
// her ara-body.glb, else the core clip. Gifts change the room, never her. No personal data stored or sent.
//   import { mountHouse } from './house-embed.js';
//   const house = await mountHouse(el, { lang, mode: 'embed' | 'standalone', ara: window.AraBody });
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ASSETS } from './config.js';
import { mindDim, askMind, applyGiftRoom, activeGifts } from './hooks.js';
import { loadQPool, MOODS as QMOODS } from './ara_qpool.js';

const CSS = `
.ah-root{position:relative;width:100%;height:100%;overflow:hidden;background:#07061a;color:#e9e6ff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.ah-root canvas{display:block;width:100%;height:100%;touch-action:none;cursor:pointer;filter:brightness(1);transition:filter 1.8s ease}
.ah-root.ah-dim canvas{filter:brightness(.45)}
.ah-labels{position:absolute;inset:0;pointer-events:none}
.ah-root .spot{position:absolute;transform:translate(-50%,-100%);pointer-events:none;background:rgba(20,16,54,.62);color:#dff7ff;border:1px solid rgba(140,220,255,.45);border-radius:999px;padding:6px 12px;font-size:14px;cursor:pointer;white-space:nowrap}
.ah-ui{position:absolute;left:0;right:0;bottom:12px;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none}
.ah-hint{min-height:1.4em;font-size:15px;color:#cfeaff;text-shadow:0 0 10px #4b2fd0;opacity:0;transition:opacity .5s}
.ah-hint.show{opacity:1}
.ah-ui .row{display:flex;gap:8px}
.ah-ui button{pointer-events:auto;background:rgba(20,16,54,.7);color:#e9e6ff;border:1px solid rgba(180,150,255,.5);border-radius:999px;padding:8px 16px;font-size:14px;cursor:pointer}
.ah-ui button[aria-pressed="true"]{background:rgba(90,60,200,.85);border-color:#9fe8ff}
.ah-root video.clip{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.ah-root .memcard{position:absolute;transform:translate(-50%,-50%);pointer-events:none;background:rgba(20,16,54,.72);color:#fff3d6;border:1px solid rgba(255,210,140,.5);border-radius:6px;padding:2px 6px;font-size:11px;white-space:nowrap}`;

async function loadHDR(url, renderer, scene, done) {
  let L; try { L = +THREE.REVISION >= 180 ? (await import('three/addons/loaders/HDRLoader.js')).HDRLoader
    : (await import('three/addons/loaders/RGBELoader.js')).RGBELoader; } catch (e) { return; }
  new L().load(url, (hdr) => { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(hdr).texture; hdr.dispose(); pm.dispose(); done(); }, undefined, () => {});
}

export async function mountHouse(container, opts = {}) {
  if (!document.getElementById('ah-css')) { const st = document.createElement('style'); st.id = 'ah-css'; st.textContent = CSS; document.head.appendChild(st); }
  const base = new URL('.', import.meta.url);
  const A = {}; for (const k in ASSETS) A[k] = new URL((opts.assets && opts.assets[k]) || ASSETS[k], base).href;
  const root = document.createElement('div'); root.className = 'ah-root';
  root.innerHTML = '<canvas></canvas><div class="ah-labels"></div><div class="ah-ui"><div class="ah-hint" role="status" aria-live="polite"></div><div class="row"><button class="ah-hear" type="button" aria-pressed="false"></button><button class="ah-daynight" type="button" aria-pressed="false"></button></div></div>';
  container.appendChild(root);
  const params = new URLSearchParams(location.search);
  let brainCalls = 0;
  // room_dim: dims only when reply.room_dim === true; touches nothing else.
  // Mood: answer warms, keep cools; refuse resets mood and dims only via room_dim.
  let mood = 'none';
  function setMood(m) { mood = (m === 'answer' || m === 'keep') ? m : 'none'; return mood; }
  function applyMindReply(reply) { if (!reply || typeof reply !== 'object') return false;
    const dec = String(reply.decision || '').toLowerCase().replace(/[\s_]+/g, '');
    if (dec === 'answer') setMood('answer'); else if (dec === 'keepquestion' || dec === 'keep') setMood('keep'); else if (dec === 'refuse') setMood('none');
    if (!('room_dim' in reply)) return false; const d = mindDim(reply); root.classList.toggle('ah-dim', d); return d; }
  async function ask(text) { const r = await askMind(text, lang); if (r) { brainCalls++; applyMindReply(r);
    // home_action: Mind sends House contract {action, args} (refuse: {action:'room_dim', args:{room_dim:true}}). No verb adapter.
    if (r.home_action && typeof r.home_action === 'object' && r.home_action.action != null)
      act({ action: r.home_action.action, args: r.home_action.args || {} });
  } return r; }
  function giftRoom(tier) { const ok = applyGiftRoom(tier); if (ok) drawGifts(); return ok; } // tier only
  /* Visitor off-switch: any visitor pointer/key/wheel pauses Mind acts for this page load.
     Presence still re-arms after idle; Mind {action,args} / araHouse.act stay rejected until reload. */
  let mindPaused = false;
  function visitorOff(why) { if (!opts.keepMindActs) mindPaused = true; presencePause(why || 'visitor'); } // keepMindActs: the guest asked in chat, so her acts stay on
  const onMsg = (e) => { if (e.source !== window && e.source !== window.parent) return; const d = e.data; if (!d || typeof d !== 'object') return;
    // Prefer: gift_room → top-level action → home_action → room_dim/decision.
    if (d.type === 'gift_room') { giftRoom(d.tier); return; }
    if (d.action != null) { act({ action: d.action, args: d.args || {} }); return; }
    if (d.home_action && typeof d.home_action === 'object' && d.home_action.action != null)
      act({ action: d.home_action.action, args: d.home_action.args || {} });
    if ('room_dim' in d || 'decision' in d) applyMindReply(d); };
  window.addEventListener('message', onMsg);
  /* ---------- language ---------- */
  const LANG = {
    en: { hearth: 'Hearth', shelf: 'Shelf', bench: 'Bench', window: 'Window', garden: 'Garden',
          hint: 'Bring a light from the shelf.', hear: 'Hear her', daynight: 'Day / night' },
    es: { hearth: 'Chimenea', shelf: 'Estante', bench: 'Banco', window: 'Ventana', garden: 'Jardín',
          hint: 'Trae una luz del estante.', hear: 'Escúchala', daynight: 'Día / noche' },
    fr: { hearth: 'Foyer', shelf: 'Étagère', bench: 'Banc', window: 'Fenêtre', garden: 'Jardin',
          hint: "Apporte une lumière de l'étagère.", hear: "L'écouter", daynight: 'Jour / nuit' }
  };
  function pickLang() {
    const cands = [opts.lang, params.get('lang'), ...(navigator.languages || []), navigator.language].filter(Boolean);
    for (const c of cands) { const k = String(c).toLowerCase().slice(0, 2); if (LANG[k]) return k; }
    return 'en';
  }
  const lang = pickLang(), T = LANG[lang];
  root.lang = lang;

  /* ---------- quality ---------- */
  const coarse = matchMedia('(pointer: coarse)').matches;
  const LOW = params.get('q') === 'low';
  const DTCAP = Math.min(1, Math.max(.05, +params.get('dtcap') || .05)); // per-frame time clamp; ?dtcap= is for slow software-GL test runs only, default .05
  const MAX_PX = 520000; const PR_CAP = LOW ? 1 : coarse ? 1 : 1.25; // draft-light: was 1.25/1.75
  const SHADOW = (LOW || params.get('shadow') === '0') ? 0 : coarse ? 0 : 512; // draft-light: was 512/1024

  /* ---------- renderer / scene ---------- */
  const canvas = root.querySelector('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: params.get('aa') === '1', /* draft-light: MSAA off by default (fill cost) */ powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PR_CAP));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = SHADOW > 0; renderer.shadowMap.autoUpdate = false; let shadowN = 0; // draft-light: shadow map every 3rd frame
  renderer.shadowMap.type = +THREE.REVISION >= 182 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07061a);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60);

  const hemi = new THREE.HemisphereLight(0x8a7dff, 0x1a1030, 0.6); scene.add(hemi); let hemiBase = 0.6; const HEMI_SKY = new THREE.Color(0x8a7dff), MOOD_WARM = new THREE.Color(0xffc48a), MOOD_COOL = new THREE.Color(0x7fb8ff);
  const sun = new THREE.DirectionalLight(0x9fc8ff, 0.4); // light through the window
  sun.position.set(0.8, 5.5, -9); sun.target.position.set(0, 0, 0.5); scene.add(sun, sun.target);
  if (SHADOW) { sun.castShadow = true; sun.shadow.mapSize.set(SHADOW, SHADOW); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 4; Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 22 }); }

  // warm sun shaft through the window: one non-shadow spot light + an additive cone (cheap, no extra shadow map)
  const warmSun = new THREE.SpotLight(0xffc27a, LOW ? 0 : 6, 14, 0.42, 0.7, 1.5);
  warmSun.position.set(0.4, 4.2, -7.5); warmSun.target.position.set(0.9, 0, 0.6); scene.add(warmSun, warmSun.target);
  const shaft = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7.2, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: LOW ? 0 : 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  shaft.name = 'sun-shaft'; shaft.position.set(0.65, 2.0, -2.6); shaft.rotation.x = -1.05; scene.add(shaft);
  // cheap bloom (half-res UnrealBloom). Off at ?q=low, ?bloom=0, or after the adaptive drop.
  const bloom = { composer: null, on: false };
  if (!LOW && params.get('bloom') === '1') Promise.all([import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'), import('three/addons/postprocessing/UnrealBloomPass.js'), import('three/addons/postprocessing/OutputPass.js')])
    .then(([E, R, U, O]) => { const c = new E.EffectComposer(renderer); c.addPass(new R.RenderPass(scene, camera));
      const w = Math.max(64, (container.clientWidth || 300) >> 1), h = Math.max(64, (container.clientHeight || 300) >> 1);
      c.addPass(new U.UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.6, 0.82)); c.addPass(new O.OutputPass()); c.setSize(container.clientWidth || 300, container.clientHeight || 300);
      bloom.composer = c; bloom.on = true; }).catch(() => {});
  // Live LOOK.md rim lights (violet 9, cyan 4 per Ara Live's update), attached to Ara so they follow her. No shadows.
  const rimV = new THREE.SpotLight(0x7c4dff, LOW ? 0 : 9, 8, 0.6, 0.8, 2), rimC = new THREE.SpotLight(0x00e5ff, LOW ? 0 : 4, 8, 0.6, 0.8, 2);
  rimV.position.set(-1.6, 2.4, -1.8); rimC.position.set(1.7, 2.0, -1.6);
  let envReady = false;
  if (!LOW) loadHDR(A.hdri, renderer, scene, () => { envReady = true; applyLook(); });

  function glowTex(inner, outer) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, inner); r.addColorStop(1, outer); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const GLOW = glowTex('rgba(210,244,255,1)', 'rgba(120,90,255,0)');
  const WARM = glowTex('rgba(255,214,160,1)', 'rgba(255,110,60,0)');
  function glowSprite(tex, size) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.scale.set(size, size, 1); return s;
  }
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...o });
  function shadowy(o, cast = true, receive = true) { o.traverse(m => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = receive; } }); return o; }
  function plankTexture() { // procedural floorboards (no external image)
    const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d');
    for (let i = 0; i < 8; i++) { const l = 30 + (i * 37 % 14); g.fillStyle = `hsl(258, 22%, ${l}%)`; g.fillRect(0, i * 32, 256, 32);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, i * 32, 256, 1.5); g.fillRect((i * 97) % 256, i * 32, 1.5, 32); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4);
    t.anisotropy = 4; return t;
  }

  /* ---------- room ---------- */
  const FLOOR = 6;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR * 2, FLOOR * 2), std(0xc49aa2, { map: plankTexture(), roughness: 0.62 }) /* tinted toward the clip's crimson floor */);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.userData.floor = true; scene.add(floor);
  const wallMat = std(0x37306a, { roughness: 0.92 });
  function wall(w, h, x, z, ry) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat); m.position.set(x, h / 2, z); m.rotation.y = ry; m.receiveShadow = true; scene.add(m); return m; }
  // back wall with a window hole (built from 4 pieces so light can come through)
  const WIN = { x: 0.4, y: 2.0, w: 2.0, h: 1.5 };
  { const H = 3.6, L = -FLOOR, R = FLOOR, wl = WIN.x - WIN.w / 2, wr = WIN.x + WIN.w / 2, wb = WIN.y - WIN.h / 2, wt = WIN.y + WIN.h / 2;
    const piece = (x0, x1, y0, y1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), wallMat); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, -FLOOR); m.receiveShadow = true; m.castShadow = true; scene.add(m); };
    piece(L, wl, 0, H); piece(wr, R, 0, H); piece(wl, wr, 0, wb); piece(wl, wr, wt, H); }
  wall(FLOOR * 2, 3.6, -FLOOR, 0, Math.PI / 2); wall(FLOOR * 2, 3.6, FLOOR, 0, -Math.PI / 2);
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1.8, 40), std(0x5b4a9a, { roughness: 1 })); rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.004, 0.2); rug.receiveShadow = true; scene.add(rug);

  const spots = {}; const pickables = [floor, rug];
  rug.userData.floor = true;
  function addSpot(name, group, stand, labelY, face) {
    group.traverse(o => { if (o.isMesh) { o.userData.spot = name; pickables.push(o); } });
    scene.add(group);
    spots[name] = { group, stand: new THREE.Vector3(stand[0], 0, stand[1]), labelAt: new THREE.Vector3(group.position.x, labelY, group.position.z), face };
  }
  // hearth: flickering warm point light
  const hearth = {};
  { const g = new THREE.Group(); g.position.set(-4, 0, -5.55);
    const stone = std(0x6a6378, { roughness: 0.95 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.7, .8), stone); body.position.y = .85; g.add(body);
    const mantel = new THREE.Mesh(new THREE.BoxGeometry(2.4, .12, .95), std(0x4a3a5e, { roughness: .6 })); mantel.position.y = 1.76; g.add(mantel);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(1.1, .8, .12), std(0x120808, { emissive: 0xff7a3a, emissiveIntensity: 1.4 })); mouth.position.set(0, .55, .36); g.add(mouth);
    for (let i = 0; i < 3; i++) { const log = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, .8, 8), std(0x3a2418)); log.rotation.z = Math.PI / 2; log.position.set(0, .22 + i * .05, .5 - i * .06); g.add(log); }
    hearth.fire = glowSprite(WARM, 1.5); hearth.fire.position.set(0, .6, .62); g.add(hearth.fire);
    hearth.light = new THREE.PointLight(0xff9a5a, 8, 9, 2); hearth.light.position.set(0, .8, 1.1); g.add(hearth.light);
    hearth.mouth = mouth;
    shadowy(g); addSpot('hearth', g, [-4, -4.1], 2.15, 'camera'); }
  // shelf (orbs of light to carry)
  const shelfOrbs = []; const shelf = {};
  { const g = new THREE.Group(); g.position.set(5.5, 0, -3);
    const wood = std(0x4b3c6e, { roughness: .55 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(.08, 2.4, 1.8), wood); back.position.set(.26, 1.2, 0); g.add(back);
    for (const z of [-.9, .9]) { const side = new THREE.Mesh(new THREE.BoxGeometry(.6, 2.4, .06), wood); side.position.set(0, 1.2, z); g.add(side); }
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.6, .05, 1.8), wood); b.position.set(0, .05 + i * .7, 0); g.add(b); }
    for (let i = 0; i < 5; i++) {
      const o = new THREE.Mesh(new THREE.SphereGeometry(.08, 16, 12), new THREE.MeshBasicMaterial({ color: 0xbfefff }));
      const y = .17 + (i % 3) * .7; o.position.set(-.2, y, -.6 + i * .3); o.userData.baseY = y; o.add(glowSprite(GLOW, .45)); g.add(o); shelfOrbs.push(o);
    }
    shelf.glow = new THREE.PointLight(0x9fe8ff, 0, 4, 2); shelf.glow.position.set(-.8, 1.4, 0); g.add(shelf.glow);
    shelf.jars = new THREE.Group(); g.add(shelf.jars);
    shadowy(g); addSpot('shelf', g, [4.2, -3], 2.75, 'object'); }
  // memory shelf slots (gift): small empty wall shelves on the right wall
  const slotsGroup = new THREE.Group(); scene.add(slotsGroup);
  // bench (lights placed here stay)
  const benchTop = new THREE.Vector3(-5.1, .55, 1.3);
  { const g = new THREE.Group(); g.position.set(-5.1, 0, 1.3);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(.8, .1, 2.6), std(0x6a5a9a, { roughness: .5 })); seat.position.y = .48; g.add(seat);
    for (const z of [-1.1, 1.1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(.7, .44, .1), std(0x4b3c6e)); leg.position.set(0, .22, z); g.add(leg); }
    shadowy(g); addSpot('bench', g, [-3.9, 1.3], 1.3, 'object'); }
  // window: day/night
  const win = {};
  { const g = new THREE.Group(); g.position.set(WIN.x, 0, -FLOOR);
    win.glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1a3a, emissive: 0x1a3a7a, emissiveIntensity: .6, roughness: .1, transparent: true, opacity: .55 });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(WIN.w, WIN.h), win.glassMat); glass.position.set(0, WIN.y, -.02); glass.userData.noShadow = true; g.add(glass);
    win.sky = new THREE.Mesh(new THREE.PlaneGeometry(WIN.w * 1.6, WIN.h * 1.6), new THREE.MeshBasicMaterial({ color: 0x0a1430 })); win.sky.position.set(0, WIN.y, -.6); g.add(win.sky);
    win.moon = glowSprite(GLOW, .8); win.moon.position.set(.5, WIN.y + .35, -.5); g.add(win.moon);
    const frame = std(0xd9d2f0, { roughness: .4 });
    for (const [w, h, x, y] of [[WIN.w + .14, .08, 0, WIN.y + WIN.h / 2], [WIN.w + .14, .1, 0, WIN.y - WIN.h / 2], [.08, WIN.h, -WIN.w / 2, WIN.y], [.08, WIN.h, WIN.w / 2, WIN.y], [.04, WIN.h, 0, WIN.y], [WIN.w, .04, 0, WIN.y]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, .08), frame); b.position.set(x, y, .02); b.castShadow = true; g.add(b); }
    scene.add(g);
    g.traverse(o => { if (o.isMesh) { o.userData.spot = 'window'; pickables.push(o); } });
    spots.window = { group: g, stand: new THREE.Vector3(WIN.x, 0, -4.5), labelAt: new THREE.Vector3(WIN.x, 3.15, -FLOOR), face: 'camera' }; }
  // garden
  { const g = new THREE.Group(); g.position.set(3.9, 0, 2.1);
    const bed = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.3, .2, 32), std(0x3a2a24, { roughness: 1 })); bed.position.y = .1; g.add(bed);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.25, .06, 8, 40), std(0x8a84a8, { roughness: .7 })); rim.rotation.x = Math.PI / 2; rim.position.y = .2; g.add(rim);
    for (let i = 0; i < 11; i++) { const a = i * 2.3, r = .25 + (i % 3) * .3, h = .45 + (i % 3) * .2;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(.02, .03, h, 6), std(0x3f8f63)); stem.position.set(Math.cos(a) * r, .2 + h / 2, Math.sin(a) * r); g.add(stem);
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(.09, 8, 6), std(0x4fa070)); leaf.scale.set(1.4, .4, .8); leaf.position.set(stem.position.x + .06, .2 + h * .5, stem.position.z); g.add(leaf);
      const fl = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 8), std(i % 2 ? 0xc6a8ff : 0x9fe8ff, { emissive: i % 2 ? 0x6a40c0 : 0x2a8ab0, emissiveIntensity: .5 }));
      fl.position.set(stem.position.x, .2 + h + .03, stem.position.z); g.add(fl); }
    shadowy(g); addSpot('garden', g, [2.5, 1.5], 1.5, 'camera'); }

  /* orbit of light (gift) */
  const orbit = new THREE.Group(); orbit.visible = false; scene.add(orbit);
  { const s = glowSprite(GLOW, .9); orbit.add(s); const l = new THREE.PointLight(0xbfe8ff, 3, 6, 2); orbit.add(l); orbit.userData.light = l; }

  /* labels */
  const labelsEl = root.querySelector('.ah-labels'); const labelEls = {};
  for (const name of ['hearth', 'shelf', 'bench', 'window', 'garden']) {
    const b = document.createElement('button'); b.className = 'spot'; b.type = 'button'; b.textContent = T[name]; b.dataset.spot = name;
    b.addEventListener('click', (e) => { e.stopPropagation(); goSpot(name); }); labelsEl.appendChild(b); labelEls[name] = b;
  }

  /* ---------- state ---------- */
  const BENCH_KEY = 'ara-house-bench';
  function loadBench() { try { const v = JSON.parse(localStorage.getItem(BENCH_KEY) || '{}'); return Math.max(0, Math.min(999, v.count | 0)); } catch (e) { return 0; } }
  function saveBench(n) { try { localStorage.setItem(BENCH_KEY, JSON.stringify({ count: n })); } catch (e) {} }
  const state = { lightHeld: false, benchCount: loadBench(), action: 'idle', moving: false, target: null, pendingSpot: null, at: null, day: false, hear: false, clipsPlayed: [] };

  /* ---------- Ara's body ---------- */
  const ara = new THREE.Group(); scene.add(ara);
  const heldOrb = new THREE.Mesh(new THREE.SphereGeometry(.07, 14, 10), new THREE.MeshBasicMaterial({ color: 0xe6faff }));
  heldOrb.add(glowSprite(GLOW, .55)); heldOrb.visible = false;
  const heldLight = new THREE.PointLight(0x9fe8ff, 0, 3, 2); heldOrb.add(heldLight);
  { const tg = new THREE.Object3D(); tg.position.set(0, 1.3, 0); ara.add(rimV, rimC, tg); rimV.target = tg; rimC.target = tg; }
  let body = null; // { kind, play(name), update(dt, t), clips }
  let faceYaw = 0, wantYaw = 0;
  const wingMats = [];

  // default GLB: Live's compressed body-v2 (meshopt + webp); fallback: the L9 rig GLB (md5 d7a27e39). Same Ara.
  async function startGLB() {
    // draft-phone: primary is phone LOD (walk clip). Label by URL; v2 stays fallback. Live publish still uses ara-body-v2.
    try {
      const b = await loadGLB(A.glb);
      state.glbFile = /phone-v71/i.test(A.glb) ? 'phone-v71' : (/v2/i.test(A.glb) ? 'v2' : 'glb');
      return b;
    }
    catch (e) {
      if (!A.glbFallback) throw e;
      state.glbV2Error = String(e && e.message || e);
      const b = await loadGLB(A.glbFallback);
      state.glbFile = /phone-v71/i.test(A.glbFallback) ? 'phone-v71' : (/v2/i.test(A.glbFallback) ? 'v2' : 'L9');
      return b;
    }
  }
  function loadGLB(url) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('GLB timeout')), 90000);
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(url, (gltf) => {
        clearTimeout(timer);
        const model = gltf.scene;
        model.traverse(o => {
          if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) if (/wing/i.test(m.name) || /wing/i.test(o.name)) { if (!wingMats.includes(m)) wingMats.push(m); } }
        });
        for (const m of wingMats) { if (m.emissive) { m.emissive.set(0x9fe8ff); m.emissiveMap = m.map || null; m.emissiveIntensity = 0; m.needsUpdate = true; } }
        ara.add(model);
        const hand = model.getObjectByName('hand_R');
        if (hand) { heldOrb.position.set(0, -.06, .06); hand.add(heldOrb); } else { heldOrb.position.set(.35, 1.0, .2); ara.add(heldOrb); }
        const mixer = new THREE.AnimationMixer(model);
        const actions = {};
        for (const clip of gltf.animations) actions[clip.name.trim().toLowerCase()] = mixer.clipAction(clip);
        let cur = null, curName = '';
        resolve({ kind: 'glb', clips: Object.keys(actions), mixer, dispose() { mixer.stopAllAction(); ara.remove(model); },
          has: (n) => !!actions[n],
          play(name) {
            const n = actions[name] ? name : 'idle'; const a = actions[n] || Object.values(actions)[0]; if (!a || (a === cur && curName === n)) return n;
            a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.enabled = true; a.fadeIn(.35).play(); if (cur) cur.fadeOut(.35);
            cur = a; curName = n; return n;
          },
          update(dt) { mixer.update(dt); }
        });
      }, undefined, (err) => { clearTimeout(timer); reject(err); });
    });
  }

  function startClip() { // fallback: the 16.0 s core clip on an upright plane
    const SEG = { speak: [0.1, 3.2], offer: [4.0, 7.4], light: [8.0, 10.4], smile: [10.3, 12.2], turn: [12.2, 15.4] };
    const video = document.createElement('video');
    Object.assign(video, { crossOrigin: 'anonymous', muted: true, loop: true, playsInline: true, autoplay: true, preload: 'auto' });
    video.setAttribute('playsinline', ''); video.setAttribute('muted', ''); video.className = 'clip'; video.src = A.clip;
    root.appendChild(video);
    let act = SEG.speak, actName = 'speak';
    const clamp = () => { if (video.currentTime >= act[1] || video.currentTime < act[0] - 0.3) video.currentTime = act[0]; };
    video.addEventListener('timeupdate', clamp);
    video.addEventListener('loadedmetadata', () => { video.currentTime = act[0]; });
    const tex = new THREE.VideoTexture(video); tex.colorSpace = THREE.SRGBColorSpace;
    const H = 2.2, W = H * 720 / 1280;
    const edge = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d'); const img = g.createImageData(64, 128);
      for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const v = Math.max(0, Math.min(1, Math.min(Math.min(x, 63 - x) / 16, Math.min(y, 127 - y) / 22))); const v2 = Math.pow(v, 1.6) * 255;
        const i = (y * 64 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v2; img.data[i + 3] = 255; }
      g.putImageData(img, 0, 0); return new THREE.CanvasTexture(c); })();
    const geo = new THREE.PlaneGeometry(W, H); geo.translate(0, H / 2, 0);
    const plane = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, alphaMap: edge, transparent: true, toneMapped: false }));
    plane.name = 'ara-core-clip'; ara.add(plane);
    heldOrb.position.set(-W * .42, 1.05, .08); ara.add(heldOrb);
    const map = { idle: 'speak', walk: 'turn' };
    return { kind: 'clip', clips: Object.keys(SEG), video, dispose() { video.pause(); video.remove(); ara.remove(plane); }, has: (n) => !!SEG[n] || n === 'idle',
      play(name) { const n = SEG[name] ? name : map[name] || 'speak';
        if (n === actName && !video.paused) return n; actName = n; act = SEG[n];
        try { video.currentTime = act[0]; } catch (e) {} video.play().catch(() => {}); return n; },
      update() { if (!video.paused) clamp(); plane.rotation.y = Math.atan2(camera.position.x - ara.position.x, camera.position.z - ara.position.z); }
    };
  }

  function setAction(name) {
    state.action = name;
    if (!body) return;
    const used = body.play(name);
    if (state.clipsPlayed[state.clipsPlayed.length - 1] !== used) { state.clipsPlayed.push(used); if (state.clipsPlayed.length > 40) state.clipsPlayed.shift(); }
  }
  // No walk clip: never fake one. She glides, playing her turn clip if present (else idle), facing where she goes.
  function moveStyle() { return !body ? 'loading' : body.kind === 'clip' ? 'glide' : body.has('walk') ? 'walk' : 'glide'; } // 'glide' = turn in place + step-teleport, no sliding
  function movingClip() { return body && (body.kind === 'glb' || body.kind === 'host') ? (body.has('walk') ? 'walk' : body.has('turn') ? 'turn' : 'idle') : 'turn'; }

  const wantGLB = params.get('body') === 'glb' || opts.body === 'glb'; // default demo body: the core clip (real ara.mp4); GLB is the fallback
  function adoptHost(h) { // one Ara: reparent the Baby's own body into the house, never load a second
    if (!h || (body && (body.kind === 'host' || body.kind === 'host-video'))) return null;
    if (!h.root) { if (h.mode !== 'video' || typeof h.play !== 'function') return null; // Live fell back to video: Ara stays in Live's panel, house steers it
      if (body && body.dispose) body.dispose(); heldOrb.position.set(0, 1.0, 0); ara.add(heldOrb);
      const SEG = ['speak', 'offer', 'light', 'smile', 'turn'], map = { idle: 'speak', walk: 'turn' };
      return { kind: 'host-video', clips: SEG, has: n => SEG.includes(n), play(name) { const n = SEG.includes(name) ? name : map[name] || 'speak'; try { h.play(n); } catch (e) {} return n; }, update() {} }; }
    if (body && body.dispose) body.dispose();
    const prevParent = h.root.parent; ara.add(h.root);
    hostRestore = () => { if (prevParent) prevParent.add(h.root); else ara.remove(h.root); };
    h.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if ((/wing/i.test(m.name) || /wing/i.test(o.name)) && !wingMats.includes(m)) { wingMats.push(m); if (m.emissive) { m.emissive.set(0x9fe8ff); m.emissiveIntensity = 0; m.needsUpdate = true; } } } });
    const hand = h.root.getObjectByName && h.root.getObjectByName('hand_R');
    if (hand) { heldOrb.position.set(0, -.06, .06); hand.add(heldOrb); } else { heldOrb.position.set(.35, 1.0, .2); ara.add(heldOrb); }
    const names = (h.clips || (h.mixer && h.mixer._actions || []).map(a => a.getClip().name) || []).map(n => (n.name || n).toString().toLowerCase());
    const selfUpdate = h.hostUpdates === false; // default: the Baby keeps ticking its own mixer
    return { kind: 'host', clips: names, has: n => names.includes(n),
      play(name) { const n = names.includes(name) ? name : 'idle'; try { h.play(n); } catch (e) {} return n; },
      update(dt) { if (selfUpdate && h.mixer) h.mixer.update(dt); } };
  }
  let hostRestore = null;
  function useBody(b) { body = b; setAction(state.moving ? movingClip() : 'idle'); applyLook(); }
  const onReady = (e) => { const b = adoptHost((e && e.detail) || window.AraBody); if (b) useBody(b); };
  window.addEventListener('ara-body-ready', onReady);
  (async () => {
    await Promise.resolve(); // let the rest of the house (buttons, look) initialise before adopting a host body
    const host = opts.ara || window.AraBody;
    if (host && (host.root || host.mode === 'video')) { const b = adoptHost(host); if (b) { useBody(b); return; } }
    if (opts.mode === 'embed') { state.waitingForHost = true; return; } // embedded: only ever Live's body
    await new Promise(r => setTimeout(r, opts.hostWaitMs ?? 1500));
    if (window.AraBody) { const b = adoptHost(window.AraBody); if (b) { useBody(b); return; } }
    let b;
    if (wantGLB) { try { b = await startGLB(); } catch (err) { state.glbError = String(err && err.message || err); b = startClip(); } }
    else { b = startClip(); b.video.addEventListener('error', async () => { if (body !== b) return; state.clipError = 'clip failed'; try { const g = await startGLB(); b.dispose(); useBody(g); } catch (e) {} }, { once: true }); }
    if (body && body.kind.startsWith('host')) { b.dispose && b.dispose(); return; } // host arrived meanwhile
    useBody(b);
  })();

  /* ---------- bench lights ---------- */
  const benchGroup = new THREE.Group(); scene.add(benchGroup);
  const benchGlow = new THREE.PointLight(0x9fe8ff, 0, 4, 2); benchGlow.position.set(-5.0, 1.0, 1.3); scene.add(benchGlow);
  function benchSlot(i) { const k = i % 12, row = Math.floor(k / 6); return new THREE.Vector3(benchTop.x - .18 + row * .36, benchTop.y + .09 + Math.floor(i / 12) * .02, benchTop.z - 1.0 + (k % 6) * .4); }
  function drawBench() {
    while (benchGroup.children.length) benchGroup.remove(benchGroup.children[0]);
    const n = Math.min(state.benchCount, 24);
    for (let i = 0; i < n; i++) { const o = new THREE.Mesh(new THREE.SphereGeometry(.08, 14, 10), new THREE.MeshBasicMaterial({ color: 0xe6faff }));
      o.position.copy(benchSlot(i)); o.add(glowSprite(GLOW, .5)); benchGroup.add(o); }
    benchGlow.intensity = n ? Math.min(6, 2 + n * .6) : 0;
  }
  drawBench();

  /* ---------- gift visuals (room only) ---------- */
  let gifts = activeGifts();
  const jarGeo = new THREE.CylinderGeometry(.065, .065, .17, 16, 1, true), lidGeo = new THREE.CylinderGeometry(.07, .07, .025, 16);
  const jarMat = new THREE.MeshPhysicalMaterial({ color: 0xe8f6ff, roughness: .05, metalness: 0, transparent: true, opacity: .32, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  function drawGifts() {
    gifts = activeGifts();
    while (shelf.jars.children.length) shelf.jars.remove(shelf.jars.children[0]);
    for (let i = 0; i < Math.min(gifts.jars, 12); i++) { const j = new THREE.Group(); const board = Math.floor(i / 4), k = i % 4;
      j.position.set(.06, .16 + board * .7, -.7 + k * .45 + (board % 2) * .12);
      j.add(new THREE.Mesh(jarGeo, jarMat)); const lid = new THREE.Mesh(lidGeo, std(0xbfb6dd, { metalness: .6, roughness: .3 })); lid.position.y = .095; j.add(lid);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(.035, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff1c8 })); flame.add(glowSprite(WARM, .32)); j.add(flame);
      shelf.jars.add(j); }
    while (slotsGroup.children.length) slotsGroup.remove(slotsGroup.children[0]);
    for (let i = 0; i < Math.min(gifts.slots, 8); i++) { const s = new THREE.Group(); const col = i % 4, row = Math.floor(i / 4);
      s.position.set(FLOOR - .2, 1.1 + row * .5, -1.4 + col * .55);
      const plank = new THREE.Mesh(new THREE.BoxGeometry(.32, .04, .44), std(0x6a5a9a, { roughness: .5 })); plank.castShadow = true; s.add(plank);
      const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(.3, .32, .42)), new THREE.LineBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: .35 }));
      frame.position.y = .18; s.add(frame); slotsGroup.add(s); } // stays empty until she chooses
    orbit.visible = gifts.orbit;
    applyLook();
  }

  const giftTimer = setInterval(() => { const g = activeGifts(); if (JSON.stringify({ ...g, raw: 0 }) !== JSON.stringify({ ...gifts, raw: 0 })) drawGifts(); }, 5000);

  /* ---------- day / night ---------- */
  function isNight() { return !state.day || gifts.windowNight; }
  function applyLook() {
    const night = isNight();
    win.glassMat.color.set(night ? 0x0b1a3a : 0xdfeeff); win.glassMat.emissive.set(night ? 0x1a3a7a : 0xcfe6ff); win.glassMat.emissiveIntensity = night ? .6 : 1.1;
    win.sky.material.color.set(night ? 0x0a1430 : 0xbfdcff); win.moon.visible = night;
    sun.color.set(night ? 0x9fc8ff : 0xfff1dc); sun.intensity = night ? 0.45 : 3.2;
    hemi.intensity = night ? 0.5 : 1.1; hemi.color.set(night ? 0x8a7dff : 0xdfe6ff);
    scene.environmentIntensity = envReady ? (night ? 0.22 : 0.85) : 0;
    scene.background.set(night ? 0x060509 : 0x141218); // graded toward the clip: near-black room, cool silver key
    dnBtn.setAttribute('aria-pressed', String(!night)); dnBtn.textContent = night ? '☾' : '☀';
  }

  /* ---------- UI ---------- */
  const hintEl = root.querySelector('.ah-hint'); let hintTimer = 0;
  function hint(text) { hintEl.textContent = text; hintEl.classList.add('show'); clearTimeout(hintTimer); hintTimer = setTimeout(() => hintEl.classList.remove('show'), 3600); }
  const hearBtn = root.querySelector('.ah-hear'); hearBtn.textContent = T.hear;
  let voice = null;
  hearBtn.addEventListener('click', () => {
    state.hear = !state.hear; hearBtn.setAttribute('aria-pressed', String(state.hear));
    if (body && body.kind === 'clip') { body.video.muted = !state.hear; body.video.play().catch(() => {}); }
    else if (state.hear && !voice) { voice = new Audio(A.voice); voice.preload = 'auto'; }
    if (!state.hear && voice) voice.pause();
  });
  const dnBtn = root.querySelector('.ah-daynight'); dnBtn.setAttribute('aria-label', T.daynight); dnBtn.title = T.daynight;
  dnBtn.addEventListener('click', () => { state.day = !state.day; applyLook(); });
  drawGifts();

  /* ---------- walking ---------- */
  function walkTo(v, spotName) {
    const p = v.clone(); p.y = 0; p.x = Math.max(-FLOOR + .5, Math.min(FLOOR - .5, p.x)); p.z = Math.max(-FLOOR + .5, Math.min(FLOOR - .5, p.z));
    state.target = p; state.pendingSpot = spotName || null; state.at = null;
    if (ara.position.distanceTo(p) < .05) { arrive(); return; }
    state.moving = true; state.hopT = 0; state.hopStart = performance.now(); setAction(movingClip());
  }
  function goSpot(name) { walkTo(spots[name].stand, name); }
  function faceTowards(v) { wantYaw = Math.atan2(v.x - ara.position.x, v.z - ara.position.z); }
  function arrive() {
    state.moving = false; const s = state.pendingSpot; state.at = s || 'floor'; state.pendingSpot = null;
    if (s) { const sp = spots[s]; if (sp.face === 'object') faceTowards(sp.group.position); else faceTowards(camera.position); } else faceTowards(camera.position);
    if (s === 'hearth') { setAction('speak'); if (state.hear && voice && body && body.kind === 'glb') { voice.currentTime = 0; voice.play().catch(() => {}); } }
    else if (s === 'shelf') { setAction('light'); state.lightHeld = true; heldOrb.visible = true; }
    else if (s === 'bench') {
      if (state.lightHeld) { setAction('offer'); state.lightHeld = false; heldOrb.visible = false; state.benchCount++; saveBench(state.benchCount); drawBench(); }
      else { hint(T.hint); setAction('idle'); }
    }
    else if (s === 'window') setAction('smile');
    else if (s === 'garden') setAction('offer');
    else setAction('idle'); // floor: never drops a held light
  }

  /* ---------- camera ---------- */
  const GUEST = !!opts.guest; const DMIN = GUEST ? 1.6 : 5; // guest: the visitor stands in the room with her, at eye level
  let yaw = 0, dist = GUEST ? 2.9 : 10.5, pitch = GUEST ? .06 : .6; const focus = new THREE.Vector3(0, GUEST ? 1.32 : 1.0, 0);
  let lightDropped = false; function resize() { const w = container.clientWidth || 300, h = container.clientHeight || 300; if (!lightDropped) renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PR_CAP, Math.max(.6, Math.sqrt(MAX_PX / (w * h))))); /* draft-light: cap backbuffer pixels */ renderer.setSize(w, h, false); if (bloom.composer) bloom.composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); if (w < h && !GUEST) dist = Math.max(dist, 14); if (w < h && GUEST) dist = Math.max(dist, 3.6); }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  // cinematic intro: slow 5 s ease from wide to the room; skipped by any click, prefers-reduced-motion, or ?nointro=1
  const INTRO_DUR = 5;
  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const intro = { on: !(opts.nointro || params.get('nointro') === '1' || reduceMotion), t: 0, skipped: false, reason: reduceMotion ? 'reduced-motion' : (opts.nointro || params.get('nointro') === '1') ? 'nointro' : null };
  let swallowPick = false; // the tap that skips the intro only skips it; it never also moves Ara (camera was mid-flight)
  function skipIntro(why) { if (intro.on) { intro.on = false; intro.skipped = true; intro.reason = why; swallowPick = true; introDt = 0; placeCamera(); } }
  root.addEventListener('pointerdown', () => { swallowPick = false; skipIntro('click'); }, { capture: true });
  function introK(dt) { if (!intro.on) return 0; intro.t += dt; if (intro.t >= INTRO_DUR) { intro.on = false; intro.reason = 'done'; return 0; }
    const x = intro.t / INTRO_DUR; return 1 - (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2); }
  let introDt = 0;
  function placeCamera() {
    const fx = Math.max(-3, Math.min(3, ara.position.x)), fz = Math.max(-2.5, Math.min(1, ara.position.z));
    focus.x += (fx - focus.x) * .05; focus.z += (fz - focus.z) * .05;
    const k = introK(introDt), D = dist * (1 + 1.3 * k), P = pitch + .35 * k, Y = yaw + .6 * k;
    camera.position.set(focus.x + Math.sin(Y) * Math.cos(P) * D, focus.y + Math.sin(P) * D, focus.z + Math.cos(Y) * Math.cos(P) * D);
    camera.lookAt(focus);
  }

  /* ---------- input (touch = click) ---------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pointers = new Map(); let down = null, pinch0 = 0;
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) down = { t: performance.now(), moved: 0 };
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); down = null; } });
  canvas.addEventListener('pointermove', e => { const p = pointers.get(e.pointerId); if (!p) return;
    if (pointers.size === 2) { p.x = e.clientX; p.y = e.clientY; const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch0) dist = Math.max(DMIN, Math.min(16, dist * pinch0 / d)); pinch0 = d; return; }
    const dx = e.clientX - p.x; p.x = e.clientX; p.y = e.clientY; if (down) { down.moved += Math.abs(dx); if (down.moved > 8) yaw -= dx * .006; } });
  canvas.addEventListener('pointerup', e => { pointers.delete(e.pointerId);
    if (down && pointers.size === 0) { if (down.moved <= 8 && performance.now() - down.t < 700) pick(e.clientX, e.clientY); down = null; } });
  canvas.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); down = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); dist = Math.max(DMIN, Math.min(16, dist * (1 + Math.sign(e.deltaY) * .08))); }, { passive: false });
  function pick(x, y) {
    if (swallowPick) { swallowPick = false; return; }
    const r = canvas.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, false)[0]; if (!hit) return;
    if (hit.object.userData.spot) goSpot(hit.object.userData.spot); else if (hit.object.userData.floor) walkTo(hit.point, null);
  }

  /* ---------- presence mode (DEFAULT ON; ?presence=0 or opts.presence===false to disable) ----------
     After PRESENCE_IDLE ms with no user input, Ara walks a calm seeded loop:
     hearth, window, garden, shelf (takes a light), bench (sets it down), then repeats.
     Visitor input pauses presence (re-arms after idle) AND pauses Mind acts for this page load.
     Scene state only; nothing is stored except the existing bench count written by the normal bench action. */
  const PRESENCE_ON = !(opts.presence === false || params.get('presence') === '0');
  const PRESENCE_IDLE = Math.max(1000, +params.get('presenceIdle') || opts.presenceIdle || 20000);
  const PRESENCE_ROUTE = ['hearth', 'window', 'garden', 'shelf', 'bench'];
  const SPOTS_OK = new Set(['hearth', 'shelf', 'bench', 'window', 'garden']);
  let pSeed = (+params.get('seed') || opts.seed || 7) >>> 0;
  function pRand() { pSeed = (pSeed + 0x6D2B79F5) >>> 0; let x = pSeed; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }
  /* Quantum picker (ara_qpool): mood-loop / presence order, idle gestures, daily spark.
     Pool seeds from IBM ibm_fez job; hash expansion + CSPRNG fallback. NOT FOR SECURITY. */
  const qState = { ready: false, hasPool: false, route: PRESENCE_ROUTE.slice(), spark: null, lastIdle: null, lastMood: null, source: null, reshuffling: false };
  let qpool = null;
  async function qShuffleRoute() {
    if (!qpool || qState.reshuffling) return;
    qState.reshuffling = true;
    try {
      const left = PRESENCE_ROUTE.slice(); const out = [];
      while (left.length) {
        const r = await qpool.pickIdle(left);
        out.push(r.value); left.splice(left.indexOf(r.value), 1); qState.source = r.source;
      }
      qState.route = out;
    } catch (e) { /* keep prior route */ }
    qState.reshuffling = false;
  }
  async function qPlayIdleGesture() {
    if (!qpool || !body) return;
    try {
      const avail = (QMOODS || []).filter(n => n === 'calm' || (body.has && body.has(n)));
      const list = avail.length ? avail : ['idle'];
      const r = await qpool.pickIdle(list);
      qState.lastIdle = r; qState.source = r.source;
      if (r.value !== 'calm' && r.value !== 'idle' && body.has && body.has(r.value)) setAction(r.value);
    } catch (e) {}
  }
  (async () => {
    try {
      qpool = await loadQPool(new URL('./bit_pool.json', import.meta.url).href);
      qState.hasPool = !!qpool.hasPool;
      const day = new Date().toLocaleString('en-CA', { timeZone: 'America/New_York' }).slice(0, 10);
      qState.spark = await qpool.dailySpark(QMOODS, day);
      await qShuffleRoute();
      // one mood pick up front (mood-loop seed); presence uses route order
      try { qState.lastMood = await qpool.pickMood(QMOODS); } catch (e) {}
      qState.ready = true;
    } catch (e) { qState.ready = true; qState.hasPool = false; }
  })();
  const presence = { enabled: PRESENCE_ON, active: false, cancelled: false, step: -1, visited: [], dwellUntil: 0, lastInput: performance.now(), startedAt: null, cancelledAt: null };
  function presencePause(why) {
    presence.lastInput = performance.now();
    if (presence.active) { presence.active = false; presence.cancelled = true; presence.cancelledAt = presence.visited.length; }
    // keep presence.enabled so it re-arms after idle (unless presence was forced off via act)
  }
  function presenceInput() { visitorOff('visitor'); }
  for (const ev of ['pointerdown', 'keydown', 'wheel']) root.addEventListener(ev, presenceInput, { capture: true, passive: true });
  function presenceTick() {
    if (!presence.enabled || !body) return; const now = performance.now();
    if (!presence.active) { if (now - presence.lastInput >= PRESENCE_IDLE) { presence.active = true; presence.cancelled = false; presence.startedAt = now; presence.step = -1; presence.dwellUntil = 0; } else return; }
    if (state.moving || now < presence.dwellUntil) return;
    if (presence.step >= 0 && presence.dwellUntil === 0) {
      presence.dwellUntil = now + 1500 + Math.floor(pRand() * 1500);
      qPlayIdleGesture(); // quantum idle gesture while she dwells
      return;
    }
    const route = qState.route && qState.route.length ? qState.route : PRESENCE_ROUTE;
    const next = (presence.step + 1) % route.length;
    if (presence.step >= 0 && next === 0) qShuffleRoute(); // new mood-loop order each full cycle
    presence.step = next; presence.dwellUntil = 0;
    const name = route[presence.step]; presence.visited.push(name); goSpot(name);
  }

  /* ---------- Mind / parent allow-list act API ----------
     araHouse.act({action, args}) and postMessage({action, args}) only.
     Rejects unknown actions/args. No eval, URLs, or PII. Visitor off-switch respected. */
  function act(msg) {
    if (!msg || typeof msg !== 'object') return { ok: false, reason: 'bad_msg' };
    const action = String(msg.action || '').trim();
    const args = (msg.args && typeof msg.args === 'object') ? msg.args : {};
    if (mindPaused && action !== 'presence') return { ok: false, reason: 'visitor_off' };
    // presence on/off is allowed even when paused so a host can document the switch; visitor_off still blocks other Mind acts
    if (action === 'go' || action === 'move') {
      const spot = String(args.spot || '');
      if (!SPOTS_OK.has(spot)) return { ok: false, reason: 'bad_spot' };
      goSpot(spot); return { ok: true };
    }
    if (action === 'takeLight') { goSpot('shelf'); return { ok: true }; }
    if (action === 'setLight') { goSpot('bench'); return { ok: true }; }
    if (action === 'mood') {
      const m = String(args.mood || args.value || args.decision || '').toLowerCase().replace(/[\s_]+/g, '');
      if (m === 'answer') { setMood('answer'); root.classList.remove('ah-dim'); return { ok: true }; }
      if (m === 'keep' || m === 'keepquestion') { setMood('keep'); root.classList.remove('ah-dim'); return { ok: true }; }
      if (m === 'refuse') { setMood('none'); root.classList.add('ah-dim'); return { ok: true }; } // refuse → room_dim only
      if (m === 'none' || m === '') { setMood('none'); root.classList.remove('ah-dim'); return { ok: true }; }
      return { ok: false, reason: 'bad_mood' };
    }
    if (action === 'dim' || action === 'room_dim') {
      const on = args === true || args.dim === true || args.room_dim === true || args.value === true;
      if (!on && !(args.dim === false || args.room_dim === false || args.value === false || args === false)) return { ok: false, reason: 'bad_dim' };
      root.classList.toggle('ah-dim', !!on); return { ok: true };
    }
    if (action === 'ambience') {
      const a = String(args.mode || args.value || args.ambience || '').toLowerCase();
      if (a === 'day') { state.day = true; applyLook(); return { ok: true }; }
      if (a === 'night') { state.day = false; applyLook(); return { ok: true }; }
      return { ok: false, reason: 'bad_ambience' };
    }
    if (action === 'presence') {
      const v = args.on != null ? args.on : args.value != null ? args.value : args.enabled;
      if (v === true || v === 'on' || v === 1 || v === '1') { presence.enabled = true; presence.lastInput = performance.now(); return { ok: true }; }
      if (v === false || v === 'off' || v === 0 || v === '0') { presence.enabled = false; presence.active = false; return { ok: true }; }
      return { ok: false, reason: 'bad_presence' };
    }
    return { ok: false, reason: 'unknown_action' };
  }

  /* ---------- frame loop ---------- */
  let lastT = performance.now() / 1000, elapsed = 0; const tmp = new THREE.Vector3();
  // adaptive quality: after 2 s warm-up, average fps over 3 s; under 50 -> drop shadows, pixel ratio 1, HDRI env off. ?adaptive=0 disables.
  const perf = { on: params.get('adaptive') !== '0' && opts.adaptive !== false, t0: 0, n: 0, fps: null, dropped: false };
  function perfTick(now) { if (!perf.on || perf.fps !== null) return; if (!perf.t0) { perf.t0 = now + 2; return; } if (now < perf.t0) return; perf.n++;
    if (now - perf.t0 >= 3) { perf.fps = +(perf.n / (now - perf.t0)).toFixed(1); if (perf.fps < 50) { perf.dropped = true;
      renderer.shadowMap.enabled = false; scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
      lightDropped = true; renderer.setPixelRatio(1); resize(); scene.environment = null; hemiBase = .9; } } }
  const GLIDE_HOP_MS = 700; // glide hop wall-clock; long enough that a 400ms mid-sample sees moving=true
  function frame() {
    const nowT = performance.now() / 1000, dt = Math.min(nowT - lastT, DTCAP); lastT = nowT; elapsed += dt; const t = elapsed;
    presenceTick();
    if (state.moving && state.target && moveStyle() === 'glide') {
      // no walk clip: never slide her feet. Turn in place (turn clip), then one step-teleport to the target.
      tmp.subVectors(state.target, ara.position); tmp.y = 0; if (tmp.length() > .01) wantYaw = Math.atan2(tmp.x, tmp.z);
      state.hopT += dt; if (performance.now() - state.hopStart >= GLIDE_HOP_MS) { /* wall clock: exact target at any fps */ ara.position.x = state.target.x; ara.position.z = state.target.z; state.hops = (state.hops || 0) + 1; arrive(); }
    } else if (state.moving && state.target) {
      tmp.subVectors(state.target, ara.position); tmp.y = 0; const d = tmp.length(), step = 1.6 * dt;
      if (d > .01) wantYaw = Math.atan2(tmp.x, tmp.z);
      if (d <= step) { ara.position.x = state.target.x; ara.position.z = state.target.z; arrive(); } else ara.position.addScaledVector(tmp.normalize(), step);
    }
    let dy = wantYaw - faceYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); faceYaw += dy * Math.min(1, dt * 6);
    if (body && (body.kind === 'glb' || body.kind === 'host')) ara.rotation.y = faceYaw;
    if (body) body.update(dt, t);
    heldLight.intensity = heldOrb.visible ? 2.5 + Math.sin(t * 3) * .4 : 0;
    const rising = state.action === 'light' && state.at === 'shelf';
    shelfOrbs.forEach((o, i) => { o.position.y = o.userData.baseY + (rising ? .1 + .05 * Math.sin(t * 2 + i) : 0); });
    // hearth flicker (+ gift: fire rises warmer and brighter) + mood tint
    const mk = mood === 'answer' ? 1.25 : mood === 'keep' ? .8 : 1;
    hemi.intensity = hemiBase * mk; hemi.color.copy(HEMI_SKY); if (mood === 'answer') hemi.color.lerp(MOOD_WARM, .35); else if (mood === 'keep') hemi.color.lerp(MOOD_COOL, .35);
    const raise = (gifts.hearthRaised ? 1.8 : 1) * (mood === 'answer' ? 1.3 : mood === 'keep' ? .7 : 1), fl = .85 + Math.sin(t * 9.1) * .08 + Math.sin(t * 23.7) * .05 + Math.random() * .04;
    hearth.light.intensity = 8 * raise * fl; hearth.light.color.setHex(gifts.hearthRaised ? 0xffb066 : 0xff9a5a);
    hearth.fire.scale.setScalar(1.5 * (gifts.hearthRaised ? 1.4 : 1) * (.95 + fl * .08)); hearth.mouth.material.emissiveIntensity = 1.4 * raise * fl;
    shelf.glow.intensity = gifts.shelfGlow ? 3 + Math.sin(t * 1.5) * .6 : 0;
    const wg = gifts.wingGlow ? .9 + Math.sin(t * 1.2) * .35 : 0; for (const m of wingMats) m.emissiveIntensity = wg;
    if (orbit.visible) { const a = t * (Math.PI * 2 / 40); orbit.position.set(Math.cos(a) * 4.3, 2.7 + Math.sin(t * .7) * .2, Math.sin(a) * 4.3 - .8); }
    if (!LOW) { warmSun.intensity = 6 * (.94 + .06 * Math.sin(t * .5)); shaft.material.opacity = .06 * (.85 + .15 * Math.sin(t * .37)); }
    perfTick(nowT);
    if (renderer.shadowMap.enabled && (shadowN++ % 3 === 0)) renderer.shadowMap.needsUpdate = true;
    if (!onScreen) { if (alive) raf = requestAnimationFrame(frame); return; } // draft-light: skip render offscreen
    introDt = dt; placeCamera(); if (bloom.composer && !perf.dropped) bloom.composer.render(); else renderer.render(scene, camera);
    const w = canvas.clientWidth, h = canvas.clientHeight; const cr = canvas.getBoundingClientRect(), rr = root.getBoundingClientRect();
    for (const n in labelEls) { tmp.copy(spots[n].labelAt).project(camera); const el = labelEls[n];
      if (tmp.z > 1) { el.style.display = 'none'; continue; } el.style.display = '';
      el.style.left = (cr.left - rr.left + (tmp.x + 1) / 2 * w) + 'px'; el.style.top = (cr.top - rr.top + (1 - tmp.y) / 2 * h) + 'px'; }
    if (alive) raf = requestAnimationFrame(frame);
  }
  let onScreen = true; try { new IntersectionObserver(es => { onScreen = es[es.length - 1].isIntersecting; }).observe(container); } catch (e) {}
  let alive = true, raf = requestAnimationFrame(frame);

  /* ---------- read-only handle (tests / a parent page) ---------- */
  function screenOf(v) { const p = v.clone().project(camera); const r = canvas.getBoundingClientRect(); return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height }; }
  const handle = {
    get state() { return { mood, mindPaused, dimmedByMind: root.classList.contains('ah-dim'), hemi: +hemi.intensity.toFixed(3), hearthI: +hearth.light.intensity.toFixed(2), draws: renderer.info.render.calls, tris: renderer.info.render.triangles, body: body ? body.kind : (state.waitingForHost ? 'waiting' : 'loading'), clips: body ? body.clips : [], walkClip: !!(body && (body.kind === 'glb' || body.kind === 'host') && body.has('walk')), moveStyle: moveStyle(), glbFile: state.glbFile || null, rim: { violet: rimV.intensity, cyan: rimC.intensity }, bloom: !!bloom.composer && !perf.dropped, clipError: state.clipError || null, toneMapping: renderer.toneMapping, hops: state.hops || 0, perf: { on: perf.on, fps: perf.fps, dropped: perf.dropped, pr: renderer.getPixelRatio() }, intro: { on: intro.on, t: +intro.t.toFixed(2), skipped: intro.skipped, reason: intro.reason, dur: INTRO_DUR }, warm: { hearth: !!hearth.light, sun: warmSun.intensity > 0, shaft: shaft.material.opacity > 0 }, waiting: !!state.waitingForHost && !body, dimmed: root.classList.contains('ah-dim'), brainCalls,
      glbError: state.glbError || null, lightHeld: state.lightHeld, benchCount: state.benchCount, action: state.action, moving: state.moving, at: state.at,
      pos: [+ara.position.x.toFixed(2), +ara.position.z.toFixed(2)], clipsPlayed: state.clipsPlayed.slice(), night: isNight(), env: envReady,
      shadows: renderer.shadowMap.enabled, shadowType: renderer.shadowMap.type, threeRev: THREE.REVISION, wingMaterials: wingMats.map(m => m.name), wingGlow: wingMats.length ? wingMats[0].emissiveIntensity : null,
      hearthIntensity: +hearth.light.intensity.toFixed(2), gifts: (({ raw, ...g }) => g)(gifts), jarsDrawn: shelf.jars.children.length, slotsDrawn: slotsGroup.children.length,
      lang, low: LOW, qpool: { ready: qState.ready, hasPool: qState.hasPool, source: qState.source, route: qState.route.slice(), spark: qState.spark, lastIdle: qState.lastIdle, lastMood: qState.lastMood }, presence: { enabled: presence.enabled, active: presence.active, cancelled: presence.cancelled, visited: presence.visited.slice(), cancelledAt: presence.cancelledAt, idleMs: PRESENCE_IDLE } } },
    spotScreen(name) { const box = new THREE.Box3().setFromObject(spots[name].group); return screenOf(box.getCenter(new THREE.Vector3())); },
    floorScreen(x, z) { return screenOf(new THREE.Vector3(x, 0, z)); },
    act, setMood, applyMindReply, applyGiftRoom: giftRoom, askMind: ask, camera, setNight: (on) => act({ action: 'ambience', args: { mode: on ? 'night' : 'day' } }),
    unmount() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); clearInterval(giftTimer);
      window.removeEventListener('message', onMsg); window.removeEventListener('ara-body-ready', onReady);
      if (hostRestore) hostRestore(); if (body && body.kind !== 'host' && body.dispose) body.dispose();
      renderer.dispose(); root.remove(); }
  };
  return handle;

}