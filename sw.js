const CACHE_NAME = "salati-qada-v30";
const AUDIO_CACHE = "salati-adhan-audio-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./tailwindcss.min.js",
  "./ramadan_data.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME && k !== AUDIO_CACHE).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Serve bundled offline Adhan MP3s cache-first from dedicated persistent cache
  // Includes HTTP 206 Range handling so iOS Safari plays cached MP3s reliably offline
  if (url.origin === self.location.origin && url.pathname.includes("/audio/") && url.pathname.endsWith(".mp3")) {
    event.respondWith((async () => {
      const cache = await caches.open(AUDIO_CACHE);
      const cacheKey = url.origin + url.pathname;
      const rangeHeader = req.headers.get("range");
      let cached = await cache.match(cacheKey, { ignoreSearch: true });
      if (!cached) {
        try {
          const fullResp = await fetch(cacheKey);
          if (fullResp && fullResp.status === 200) {
            await cache.put(cacheKey, fullResp.clone());
            cached = fullResp;
          } else {
            return fullResp;
          }
        } catch (err) {
          return new Response("Offline audio not cached", { status: 503 });
        }
      }
      if (!rangeHeader) {
        return cached;
      }
      const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (!match) return cached;
      const buf = await cached.arrayBuffer();
      const total = buf.byteLength;
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
      if (isNaN(start) || isNaN(end) || start > end || start >= total) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${total}` }
        });
      }
      const sliced = buf.slice(start, end + 1);
      return new Response(sliced, {
        status: 206,
        statusText: "Partial Content",
        headers: {
          "Content-Type": cached.headers.get("content-type") || "audio/mpeg",
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Content-Length": String(sliced.byteLength),
          "Accept-Ranges": "bytes"
        }
      });
    })());
    return;
  }


  // Network-first for HTML navigation so updates propagate cleanly while staying offline-safe
  if (req.mode === "navigate" || req.headers.get("accept")?.includes("text/html")) {
    event.respondWith(
      fetch(req, { cache: "no-cache" })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html").then((cached) => cached || caches.match("./")))
    );
    return;
  }

  // Cache-first for static assets (JS, manifest, icons)
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow("./");
    })
  );
});
