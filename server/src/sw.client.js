self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {};
  try {
    m = e.data.json();
  } catch {
    /* shown as a general message */
  }
  e.waitUntil(
    self.registration.showNotification(m.title || 'If I Go Quiet', {
      body: m.body || 'Open the app to see your check-in.',
      tag: `m${m.id}`,
      data: { link: m.link || '/' },
      icon: 'https://8zz29tvzck-spec.github.io/safety-check-in/icons/192.png'
    })
  );
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.link || '/', self.location.origin).href;
  e.waitUntil(
    (async () => {
      const open = (await self.clients.matchAll({ type: 'window' }))[0];
      if (!open) return self.clients.openWindow(url);
      try {
        await open.focus();
      } catch {
        /* the page still opens below */
      }
      open.postMessage({ open: url });
    })()
  );
});
