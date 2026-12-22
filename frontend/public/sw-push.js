self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = {};
  }
  const { title = 'IGD ERP', body = '', url = '/', tag, icon = '/icon-192.png' } = payload || {};
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: icon || '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      data: { url: url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  const absoluteTarget = new URL(targetUrl, self.location.origin).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clientList) => {
        const client = clientList.find(
          (c) => new URL(c.url).origin === self.location.origin,
        );
        if (client) {
          if ('navigate' in client && client.url !== absoluteTarget) {
            try {
              await client.navigate(absoluteTarget);
            } catch (e) {
              // Navigation unsupported or failed; still focus the client.
            }
          }
          return client.focus();
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
