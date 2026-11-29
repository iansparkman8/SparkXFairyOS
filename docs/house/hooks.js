// Pure hooks for Ara's House (no global listeners; house-embed.js wires them to its container).
// - mindDim(reply): true iff reply.room_dim === true. Nothing else is read.
// - askMind(text, lang): POST {message, lang} -> {decision, reply, room_dim, home_action?}. With BRAIN_URL empty: returns null, zero calls.
// - applyGiftRoom(tier): room-only gift state (spec /workspace/ara-gifts/room-effects.json). Takes the tier id only.
import { BRAIN_URL } from './config.js';

export function mindDim(reply) { return !!reply && typeof reply === 'object' && reply.room_dim === true; }

export async function askMind(text, lang = 'en') {
  const url = String(BRAIN_URL || '').trim();
  if (!url) return null;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: String(text), lang: String(lang) }), credentials: 'omit' });
  return r.json().catch(() => null);
}

export const GIFT_TIERS = ['spark', 'voice_hour', 'memory_shelf', 'wing_night', 'orbit_week'];
const GIFT_KEY = 'ara-house-gifts';
const HOUR = 3600e3, DAY = 24 * HOUR;
const blank = () => ({ jars: 0, slots: 0, hearthUntil: 0, wingNightUntil: 0, orbitUntil: 0 });
export function loadGifts() {
  try { const v = JSON.parse(localStorage.getItem(GIFT_KEY) || '{}'); const b = blank();
    for (const k in b) b[k] = Math.max(0, Number(v[k]) || 0); b.jars = Math.min(b.jars, 999); b.slots = Math.min(b.slots, 99); return b;
  } catch (e) { return blank(); }
}
function saveGifts(g) { try { localStorage.setItem(GIFT_KEY, JSON.stringify(g)); } catch (e) {} }
function nextMorning(now) { const d = new Date(now); d.setHours(6, 0, 0, 0); if (d.getTime() <= now) d.setDate(d.getDate() + 1); return d.getTime(); }
export function activeGifts(now = Date.now()) {
  const g = loadGifts(), orbit = g.orbitUntil > now;
  return { jars: g.jars, slots: g.slots, hearthRaised: g.hearthUntil > now || orbit,
    wingGlow: g.wingNightUntil > now || orbit, windowNight: g.wingNightUntil > now || orbit, shelfGlow: orbit, orbit, raw: g };
}
export function applyGiftRoom(tier) {
  if (typeof tier !== 'string' || !GIFT_TIERS.includes(tier)) return false;
  const now = Date.now(), g = loadGifts();
  if (tier === 'spark') g.jars += 1;
  if (tier === 'memory_shelf') g.slots += 1;
  if (tier === 'voice_hour') g.hearthUntil = Math.max(g.hearthUntil, now) + HOUR;
  if (tier === 'wing_night') g.wingNightUntil = Math.max(g.wingNightUntil, nextMorning(now));
  if (tier === 'orbit_week') g.orbitUntil = Math.max(g.orbitUntil, now) + 7 * DAY;
  saveGifts(g);
  return true;
}
