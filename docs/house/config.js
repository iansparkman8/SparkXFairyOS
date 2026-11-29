// Ara's House configuration.
// Ara Mind endpoint: POST {message, lang} -> {decision, reply, room_dim, home_action?}. home_action {action,args} is applied via act; refuse -> room_dim only.
// Empty = zero calls, no ask UI, no error.
export const BRAIN_URL = 'https://iansparkman8-ara-mind.hf.space/api/chat';

// Paths are resolved against house-embed.js (import.meta.url), so the folder can sit anywhere.
export const ASSETS = {
  // Standalone body only (when no window.AraBody shows up): snapshot of /workspace/ara-rig/ara-body.glb.
  glb: './assets/ara-body-phone-v71.glb', // walk-pinned phone LOD + Skin lit albedo 1024 (meshopt+webp, md5 02974c9c…; source smooth 699018ca…). Glide fallback via moveStyle when no walk clip.
  glbFallback: './assets/ara-body-v2.glb', // live body-v2 kept as fallback; L9 omitted (22MB over Wix limit)
  // CC0 HDRI, Poly Haven "Lythwood Room" by Greg Zaal, 1k:
  // https://polyhaven.com/a/lythwood_room  file https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/lythwood_room_1k.hdr  License CC0.
  hdri: './assets/lythwood_room_1k.hdr.bin',
  // Fallback body if the GLB can't load: the core clip.
  clip: '',
  // Her real recorded first line (core clip audio, 0-3.45 s). No TTS.
  voice: './assets/first_line.m4a'
};
