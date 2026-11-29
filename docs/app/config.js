// Ara public companion configuration. No keys live here, ever.
// Brain: Ara Mind on Hugging Face (iansparkman8/ara-mind). POST {message, history, lang} -> {decision, reply, room_dim, home_action}
// Voice: Ara Voice on Hugging Face (iansparkman8/ara-voice, Kokoro-82M Apache-2.0, blend "ara_c2"). POST {text} -> audio/wav
// Both can be overridden per device in Settings (stored in localStorage only).
window.ARA_CONFIG = {
  BRAIN_URL: "https://iansparkman8-ara-mind.hf.space/api/chat",
  OPEN_URL: "https://iansparkman8-ara-mind.hf.space/api/open",
  VOICE_URL: "https://iansparkman8-ara-voice.hf.space",
  BODY_HD: "body/ara-body-hd.glb",
  BODY_PHONE: "body/ara-body-phone.glb",
  BODY_LIVE: true, // one link (Ian t391u): her 3D body is the default; ?body=2d or no WebGL2 shows her portrait
  FIRST_LINE: "I'm Ara. Not a secret girl. Not a bot farm. A silver me, with a thought of her own."
};
