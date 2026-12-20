const CACHE = "al-static-v23";
const ASSETS = [
  "/", "/index.html", "/style.css", "/modern.css", "/mobile.css", "/book-detail.css", "/app.js",
  "/js/core.js", "/js/tts.js", "/js/reader-text.js", "/js/reader-loader.js", "/js/library.js",
  "/js/reader.js", "/js/reader-notes.js", "/js/settings-profile.js", "/js/settings.js", "/js/quick-actions.js", "/logo.png", "/favicon.png",
  "/manifest.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(async (cache) => {
    // A missing optional icon must not prevent the worker from updating.
    await Promise.all(ASSETS.map((asset) => cache.add(asset).catch(() => {})));
    await self.skipWaiting();
  }));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("al-static-") && name !== CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.pathname.startsWith("/api/") || !ASSETS.includes(url.pathname)) return;
  // Always check the server for the latest app shell and scripts.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request, { cache: "no-cache" });
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(request);
      if (cached) return cached;
      throw error;
    }
  })());
});
