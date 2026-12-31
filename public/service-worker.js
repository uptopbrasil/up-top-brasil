/* Up Top Brasil — service worker seguro do aplicativo web (PWA).
   Regras: nunca guarda API, login, chamada, GPS ou resposta dinâmica.
   Só ajuda a abrir a casca do app/site se a rede falhar. */
const CACHE = 'up-top-pwa-v24'; // v24: só Google Maps livre oficial + 3D em passageiro/motorista/Gestão; sem Mapa/Satélite/pontos internos — apaga caches antigos
const SHELL = [
  '/',
  '/site',
  '/manifest.webmanifest',
  '/pwa-install.js',
  '/logo.png',
  '/logo-app.png',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('message', event => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data.type === 'CLEAR_OLD_CACHES') {
    event.waitUntil(caches.keys().then(keys =>
      Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))));
  }
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Google Maps/3D/GPS/externos: direto na rede
  if (url.pathname.startsWith('/api/')) return; // login/chamada/dados: nunca em cache
  if (url.pathname === '/service-worker.js') return;

  // Páginas: rede primeiro, para atualização/login/chamada sempre atuais.
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then(response => {
          if (response && response.ok && (url.pathname === '/' || url.pathname === '/site')) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(url.pathname, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(url.pathname === '/site' ? '/site' : '/');
          return cached || caches.match('/');
        })
    );
    return;
  }

  // Arquivos estáticos do próprio site: rede primeiro; cache só como reserva.
  if (SHELL.includes(url.pathname) || /\.(?:png|webp|jpg|jpeg|svg|ico|css|js|webmanifest)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
  }
});

// Notificação local do motorista online/chamada: tocar volta para o app.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/motorista';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if ('focus' in client) { client.navigate(url).catch(() => {}); return client.focus(); }
      }
      return self.clients.openWindow(url);
    })
  );
});
