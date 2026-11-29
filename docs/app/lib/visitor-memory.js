/**
 * Opt-in visitor profile — localStorage only. Never network.
 * Key: ara.visitor.v1
 */
(function (root) {
  const KEY = "ara.visitor.v1";
  const NAME_MAX = 40;
  const LIKE_MAX = 40;
  const LIKES_MAX = 8;
  const CONTACT = /[\w.+-]+@[\w-]+\.[\w.-]+|(?:\+?\d[\s().-]?){7,}/;

  function cleanText(s, max) {
    const t = String(s || "")
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .trim()
      .slice(0, max);
    if (CONTACT.test(t)) return "";
    return t;
  }

  function cleanLikes(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list) {
      const t = cleanText(item, LIKE_MAX);
      if (t && !out.includes(t)) out.push(t);
      if (out.length >= LIKES_MAX) break;
    }
    return out;
  }

  function read() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || o.v !== 1 || o.optIn !== true) return null;
      return {
        v: 1,
        optIn: true,
        name: cleanText(o.name, NAME_MAX),
        likes: cleanLikes(o.likes),
        consentedAt: typeof o.consentedAt === "string" ? o.consentedAt : "",
        updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : ""
      };
    } catch (_) {
      return null;
    }
  }

  function write(profile) {
    const now = new Date().toISOString();
    const next = {
      v: 1,
      optIn: true,
      name: cleanText(profile && profile.name, NAME_MAX),
      likes: cleanLikes(profile && profile.likes),
      consentedAt: (profile && profile.consentedAt) || now,
      updatedAt: now
    };
    if (!next.name) return { ok: false, error: "name_required" };
    localStorage.setItem(KEY, JSON.stringify(next));
    return { ok: true, profile: next };
  }

  function forget() {
    localStorage.removeItem(KEY);
    return { ok: true };
  }

  function has() {
    return !!read();
  }

  /** Live must call this before any /ask body. Always returns null on purpose for wire. */
  function forWire() {
    return null;
  }

  root.AraVisitorMemory = { KEY, read, write, forget, has, forWire, cleanText, cleanLikes };
})(typeof globalThis !== "undefined" ? globalThis : window);
