const CACHE = "al-static-v59";
const ASSETS = [
  "/", "/index.html", "/style.css", "/modern.css", "/mobile.css", "/book-detail.css", "/pronunciation.css", "/app.js",
  "/js/core.js", "/js/tts.js", "/js/reader-text.js", "/js/reader-loader.js", "/js/library.js",
  "/js/bookmark-style.js", "/js/bookmark-picker.js", "/js/reader.js", "/js/reader-sync.js", "/js/reader-notes.js", "/js/pronunciation.js", "/js/shared-pronunciations.js", "/js/settings-profile.js", "/js/settings.js", "/js/quick-actions.js", "/js/project-update.js", "/logo.png", "/favicon.png",
  "/achievements.css", "/js/achievements.js", "/manifest.webmanifest", "/statistics.css", "/js/activity-tracker.js", "/js/statistics.js", "/book-catalog.css", "/js/book-catalog.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(async (cache) => {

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
