// Self-unregistering service worker: clears caches and removes itself so a returning visitor
// cannot be served the previous (removed) app out of cache.
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
})()));
