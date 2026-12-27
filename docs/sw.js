// Shows notifications while the site is closed. It does not cache anything.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()))
self.addEventListener("push", (e) => {
  let n = {}; try { n = e.data.json() } catch {}
  e.waitUntil(self.registration.showNotification(n.title ?? "shelf of us", { body: n.body ?? "", tag: n.tag, icon: "icon-192.png", data: { open: n.open } }))
})
self.addEventListener("notificationclick", (e) => {
  e.notification.close()
  const open = e.notification.data?.open
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: "window" })
    if (page) { page.postMessage({ open }); return page.focus() }
    return self.clients.openWindow(self.registration.scope + (open ? `?open=${open}` : ""))
  })())
})
