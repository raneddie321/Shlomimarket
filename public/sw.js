const cache = 'market-v3'
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches.open(cache).then((c) => c.addAll(['/small.png', '/hero.webp'])),
  ),
)
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (
    u.origin !== location.origin ||
    e.request.method !== 'GET' ||
    u.pathname.startsWith('/api')
  )
    return
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).catch(
        () =>
          new Response(
            `<html dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="text-align:center;padding:80px"><img width="130" src="/small.png"><p>אין חיבור לאינטרנט</p><a href="${u.pathname === '/admin' ? '/admin' : '/'}">נסו שוב · Retry · إعادة المحاولة · Повторить</a></body></html>`,
            { headers: { 'Content-Type': 'text/html;charset=UTF-8' } },
          ),
      ),
    )
    return
  }
  if (/\.(webp|woff2|js|css)$/.test(u.pathname))
    e.respondWith(
      caches.open(cache).then(
        async (c) =>
          (await c.match(e.request)) ||
          fetch(e.request).then((r) => {
            if (r.ok) c.put(e.request, r.clone())
            return r
          }),
      ),
    )
})

self.addEventListener('push', (e) => {
  let m = {}
  try {
    m = e.data.json()
  } catch {}
  e.waitUntil(
    self.registration.showNotification(m.title || 'שלומי מרקט', {
      body: m.body,
      tag: m.tag,
      icon: '/small.png',
      badge: '/small.png',
      dir: 'rtl',
      lang: 'he',
      data: { url: m.url || '/admin' },
    }),
  )
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data.url, location.origin)
  e.waitUntil(
    clients.matchAll({ type: 'window' }).then((all) => {
      const open = all.find((c) => new URL(c.url).pathname === url.pathname)
      return open ? open.focus() : clients.openWindow(url.href)
    }),
  )
})
