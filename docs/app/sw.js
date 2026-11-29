// Ara service worker — offline-first shell + range-capable video cache.
const VERSION = "ara-v1-2026-11-29";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./assets/Ara_CloseUp_Wink.jpg",
  "./assets/Ara_FullBody_Holographic.jpg"
];
const MEDIA = [
  "./assets/Ara_CloseUp_Wink_6s.mp4",
  "./assets/Ara_ComeAlive_10s.mp4"
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(SHELL.filter(u => !u.endsWith(".jpg")));
    await Promise.all([...MEDIA, ...SHELL.filter(u => u.endsWith(".jpg"))]
      .map(u => c.add(u).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function rangeFromCache(req, cached) {
  const range = req.headers.get("range");
  if (!range) return cached;
  const buf = await cached.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  const size = buf.byteLength;
  let start = m && m[1] ? parseInt(m[1], 10) : 0;
  let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
  if (m && !m[1] && m[2]) { start = size - parseInt(m[2], 10); end = size - 1; }
  end = Math.min(end, size - 1);
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": cached.headers.get("Content-Type") || "video/mp4",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1)
    }
  });
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const cached = await c.match(e.request);
    if (cached) return rangeFromCache(e.request, cached);
    try {
      const res = await fetch(e.request);
      if (res.ok && !e.request.headers.has("range")) c.put(e.request, res.clone());
      return res;
    } catch {
      return c.match("./index.html") || new Response("offline", {status: 503});
    }
  })());
});
