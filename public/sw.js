// No caching on purpose: every request goes to the network so the site never
// serves stale content. The fetch listener is what makes the app installable.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("fetch", () => {});
