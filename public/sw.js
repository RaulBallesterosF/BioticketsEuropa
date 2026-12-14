// Service worker mínimo para las notificaciones del navegador. No cachea nada: la web necesita conexión para comprar.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => (ventanas.length ? ventanas[0].focus() : self.clients.openWindow('/')))
  );
});
