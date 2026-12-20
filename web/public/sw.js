// Family Hub service worker: push notifications only. No caching, no fetch handler.
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = {}; }
  if (!d || typeof d !== 'object') d = {};
  const title = typeof d.title === 'string' && d.title ? d.title : 'Family Hub';
  const options = {
    icon: '/icon-192-coral.png',
    badge: '/icon-192-coral.png',
    data: { url: typeof d.url === 'string' ? d.url : undefined },
  };
  if (typeof d.body === 'string') options.body = d.body;
  if (typeof d.tag === 'string' && d.tag) options.tag = d.tag;
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = event.notification.data && event.notification.data.url;
  const url = typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//') ? raw : undefined;
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const own = list.find((c) => new URL(c.url).origin === self.location.origin);
    if (own) {
      try { if (url) await own.navigate(url); } catch (e) { /* ignore */ }
      try { await own.focus(); } catch (e) { /* ignore */ }
      return;
    }
    await self.clients.openWindow(url || '/');
  })());
});
