/* ProMeetHub service worker.
 * - Caches immutable build assets and avatar presets (never API data, auth,
 *   sessions or user content).
 * - Navigations are network-first with an offline fallback page.
 * - Call push notifications are delivered by this worker. */
const VERSION = "v3";
const STATIC_CACHE = `promeethub-static-${VERSION}`;
const PAGES_CACHE = `promeethub-pages-${VERSION}`;

const PRECACHE = [
  "/offline.html",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/avatars/avatar-default.svg",
  "/avatars/avatar-male.svg",
  "/avatars/avatar-female.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE && k !== PAGES_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

/* Let the page ask the waiting worker to take over (e.g. after a "new
 * version" toast). Harmless if nothing is waiting. */
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }
  if (payload.type !== "incoming-call" || !payload.sessionId) return;

  event.waitUntil((async () => {
    const openClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const pageIsVisible = openClients.some((client) => {
      const url = new URL(client.url);
      return url.origin === self.location.origin && client.visibilityState === "visible";
    });
    if (pageIsVisible) return;

    await self.registration.showNotification(payload.callerName || "ProMeetHub", {
      body: "Te están llamando",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: `promeethub-call-${payload.sessionId}`,
      renotify: false,
      requireInteraction: true,
      data: { sessionId: payload.sessionId, url: `/social/call/${payload.sessionId}` },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/social", self.location.origin).toString();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.navigate(url);
      await client.focus();
      return;
    }
    await self.clients.openWindow(url);
  })());
});

/* Never intercept: non-GET, cross-origin, API calls, socket.io signaling. */
function shouldBypass(req, url) {
  if (req.method !== "GET") return true;
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/socket.io/")) return true;
  return false;
}

function isBuildAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/avatars/") ||
    url.pathname.startsWith("/audio/") ||
    url.pathname.startsWith("/icons/")
  );
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (shouldBypass(req, url)) return;

  // Navigations: always try the network first so users never see stale HTML.
  // On failure, serve the branded offline page.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).catch(async () => {
        const offline = await caches.match("/offline.html");
        return offline || Response.error();
      })
    );
    return;
  }

  // Hashed build assets + bundled media: immutable, cache-first.
  if (isBuildAsset(url)) {
    e.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // User uploads (profile photos): network-first with a short-lived cache so
  // photo updates propagate while still surviving brief offline moments.
  if (url.pathname.startsWith("/uploads/")) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(PAGES_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Everything else same-origin (manifest, icons, misc): stale-while-revalidate.
  e.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(PAGES_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});
