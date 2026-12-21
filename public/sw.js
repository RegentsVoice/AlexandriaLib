const CACHE = "al-static-v78";
const ASSETS = [
  "/achievement-unlock.wav",
  "/", "/index.html", "/style.css", "/modern.css", "/mobile.css", "/book-detail.css", "/pronunciation.css", "/app.js",
  "/js/core.js", "/js/tts.js", "/js/reader-text.js", "/js/reader-loader.js", "/js/library.js",
  "/js/bookmark-style.js", "/js/bookmark-picker.js", "/js/reader.js", "/js/reader-sync.js", "/js/reader-notes.js", "/js/pronunciation.js", "/js/shared-pronunciations.js", "/js/settings-profile.js", "/js/settings.js", "/js/quick-actions.js", "/js/project-update.js", "/logo.png", "/favicon.png",
  "/achievements.css", "/js/achievements.js", "/manifest.webmanifest", "/statistics.css", "/js/activity-tracker.js", "/js/statistics.js", "/book-catalog.css", "/js/book-catalog.js"
];
ASSETS.push(...["a01", "a02", "a03", "a04", "a05", "a06", "a07", "a08", "a09", "a10", "a11",
  "a12", "a13", "a14", "a15", "a16", "a17", "a18", "s01", "s02", "s03", "s04", "s05", "s06", "s07", "s08", "s09", "s10", "s11", "s12", "s13", "s14", "s15", "s16", "s17", "s18", "s20", "s21", "s22"]
  .map(id => "/achievements/" + id + ".svg"));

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
