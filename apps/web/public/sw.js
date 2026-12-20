/* Caches small static assets and delivers call alerts, without intercepting APIs or signaling. */
const CACHE = "vynk-static-v1";
const PRECACHE = ["/avatars/avatar-default.svg", "/avatars/avatar-male.svg", "/avatars/avatar-female.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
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
      icon: payload.callerAvatarUrl || "/icon.svg",
      badge: "/icon.svg",
      tag: `vynk-call-${payload.sessionId}`,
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

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/avatars/") ||
    url.pathname.startsWith("/audio/") ||
    url.pathname.startsWith("/uploads/")
  );
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !isStaticAsset(url)) return;

  // Cache-first for hashed build assets and avatar presets; uploads get a
  // short network-first window so profile photo updates propagate.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/avatars/") || url.pathname.startsWith("/audio/")) {
    e.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(req, clone));
          }
          return res;
        });
      })
    );
  } else {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
  }
});
