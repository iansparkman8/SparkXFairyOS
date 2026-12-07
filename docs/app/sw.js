// Ara service worker: the app shell is cached at install so she opens offline;
// three.js, her body (glTF) and films are cached the first time they load (on demand).
const VERSION = "ara-v29-2026-12-07-desktop-frame";
// Precache the app + 2D fallback only. three.js (~2.3 MB) and glTF/mp4 stay
// on-demand: a VERSION bump on a phone /app visit used to re-install the 4.4 MB
// shell (vendor + portraits) and trip the 5 MB portrait budget with no GLB in SHELL.
const SHELL = [
  "./", "./index.html", "./ara.css", "./ara.js", "./art.js", "./body.js", "./stage.js", "./sfx.js", "./config.js", "./ara-materials.js", "./look/ara-eyes.js", "./look/ara-look.js",
  "./lib/ears.js", "./lib/ears.css", "./lib/visitor-memory.js", "./ara-site-bridge.js", "./manifest.webmanifest",
  "./icons/icon-180.png", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png",
  "./assets/Ara_CloseUp_Wink.jpg", "./assets/Ara_FullBody_Holographic.jpg", "./voice/first_line.m4a",
  "../house/house-embed.js", "../house/hooks.js", "../house/config.js", "../house/ara_qpool.js", "../house/bit_pool.json", "../house/quantum-receipt.js"
];
const ON_DEMAND = /\.(glb|mp4|m4a|jpg|png|webp|bin|hdr)$/i;

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})));
    self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("ara-") && k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});
async function sliceRange(req, res) {
  const range = req.headers.get("range"); if (!range) return res;
  const buf = await res.arrayBuffer(), size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start = m && m[1] ? +m[1] : 0, end = m && m[2] ? +m[2] : size - 1;
  if (m && !m[1] && m[2]) { start = size - +m[2]; end = size - 1; }
  end = Math.min(end, size - 1);
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    "Content-Type": res.headers.get("Content-Type") || "video/mp4", "Content-Range": `bytes ${start}-${end}/${size}`,
    "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1) } });
}
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const key = url.origin + url.pathname;
    const hit = await c.match(key, { ignoreSearch: true });
    if (hit) {
      // shell code: serve cached, refresh in background
      if (!ON_DEMAND.test(url.pathname)) e.waitUntil(fetch(key).then((r) => r.ok && c.put(key, r)).catch(() => {}));
      return sliceRange(req, hit);
    }
    try {
      if (req.headers.has("range") && ON_DEMAND.test(url.pathname)) {
        e.waitUntil(fetch(key).then((r) => r.ok && r.status === 200 && c.put(key, r)).catch(() => {}));
        return fetch(req);
      }
      const res = await fetch(req);
      if (res.ok && res.status === 200 && (ON_DEMAND.test(url.pathname) || req.mode === "navigate" || /\.(js|css|json|webmanifest)$/.test(url.pathname))) c.put(key, res.clone());
      return res;
    } catch (err) {
      if (req.mode === "navigate") return (await c.match("./index.html")) || new Response("Ara is offline.", { status: 503 });
      return new Response("", { status: 504 });
    }
  })());
});
