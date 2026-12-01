// SynthForge's offline cache (a service worker on the app's own origin). Everything the app
// fetches from the internet (firmware packages from The Firmware Hub and the other sites the
// catalog lists, TONE3000 artwork) is kept here as it arrives, so it's there with no connection:
// on stage, a firmware that ran once (or that "Make available offline" fetched) starts anyway.
// The app's own files come from its local server and are never cached here.
const CACHE = "synthforge-remote-v1";
const IMMUTABLE = /\.(fwsc|ufw|bin|syx|nam|wav|png|jpe?g|webp|gif|svg)(\?|$)/i;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin === self.location.origin) return;
  e.respondWith(IMMUTABLE.test(req.url) ? cacheFirst(req) : networkFirst(req));
});

async function keep(req, res) {
  if (res && (res.ok || res.type === "opaque")) { const c = await caches.open(CACHE); await c.put(req, res.clone()); }
  return res;
}
async function cacheFirst(req) {
  const hit = await caches.match(req, { ignoreVary: true });
  if (hit) return hit;
  return keep(req, await fetch(req));
}
async function networkFirst(req) {
  try {
    // a slow or dead connection shouldn't hold the app up when there's a copy
    const net = fetch(req).then((r) => keep(req, r));
    const hit = await caches.match(req, { ignoreVary: true });
    if (!hit) return await net;
    return await Promise.race([net, new Promise((ok) => setTimeout(() => ok(hit), 4000))]);
  } catch (err) {
    const hit = await caches.match(req, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
}

// the app asks how much is kept
self.addEventListener("message", async (e) => {
  if (e.data?.type !== "count") return;
  const n = (await (await caches.open(CACHE)).keys()).length;
  e.source?.postMessage({ type: "count", n });
});
