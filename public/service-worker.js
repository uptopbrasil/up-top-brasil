/* Up Top Brasil — service worker seguro do aplicativo web (PWA) v48.
   Rede instável (Wi-Fi <-> dados móveis): navegação rede primeiro com
   reserva em cache; se a rede travar e já houver casca salva, abre a
   casca em vez de deixar a tela pendurada.
   Regras: nunca guarda API, login, chamada, GPS ou dado pessoal.
   Mutação (POST/PUT/PATCH/DELETE) e GET de /api/ vão sempre direto na
   rede (network-only), sem cache. Atualizar o service worker só troca
   caches da Up Top: localStorage/sessão do aparelho nunca é tocado. */
const CACHE = 'up-top-pwa-1.5-autocomplete-lista-acima'; // cache novo mantendo versao publica 1.5: forca casca nova no celular
const TILE_CACHE = 'up-top-tiles-1.5'; // tiles Mapa/Satélite reutilizados (cache-first, teto ~240)
const VERSION = '1.5'; // versão pública; subir a cada atualização (1.1, 1.2...) troca cache e força atualização instantânea
const SHELL = [
  '/',
  '/site',
  '/manifest.webmanifest?v=' + VERSION,
  '/pwa-install.js?v=' + VERSION,
  '/logo.png',
  '/logo-app.png',
  '/pino-localizacao-up-top-brasil.png?v=' + VERSION,
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png'
];
const NAV_TIMEOUT_MS = 4500; // rede travada + casca salva = abre a casca

function isOwnCache(key) {
  return key.startsWith('up-top-pwa-') || key.startsWith('up-top-tiles-');
}
function clearOldCaches() {
  return caches.keys().then(keys => {
    const old = keys.filter(key => isOwnCache(key) && key !== CACHE && key !== TILE_CACHE);
    return Promise.all(old.map(key => caches.delete(key))).then(() => old);
  });
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      // Um arquivo falhar (rede caiu no meio) não cancela a instalação:
      // o que deu para salvar já serve de reserva offline.
      .then(cache => Promise.allSettled(
        SHELL.map(u => cache.add(new Request(u, { cache: 'reload' })))))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('message', event => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data.type === 'CLEAR_OLD_CACHES') event.waitUntil(clearOldCaches());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const oldCaches = await clearOldCaches().catch(() => []);
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      try { client.postMessage({ type: 'UPTOP_VERSION_ACTIVATED', version: VERSION }); } catch (e) {}
    }
    // v74: se havia cache de versão anterior, a página aberta pode ser a
    // antiga (ex.: pedindo senha já removida). Navega UMA vez para a mesma
    // URL com appv=VERSION; login/dados ficam no localStorage, intactos.
    if (oldCaches.length) {
      await Promise.all(clients.map(client => {
        try {
          const url = new URL(client.url);
          if (url.origin !== self.location.origin || url.searchParams.get('appv') === VERSION) return null;
          url.searchParams.set('appv', VERSION);
          return client.navigate(url.href).catch(() => {});
        } catch (e) { return null; }
      }));
    }
  })());
});

// Rede primeiro com prazo: só desiste para o cache se houver reserva;
// sem reserva, espera a rede o tempo que for (ex.: servidor acordando).
function networkFirst(request, cachedPromise) {
  return cachedPromise.then(cached => {
    const network = fetch(request, { cache: 'no-store' });
    if (!cached) return network;
    return Promise.race([
      network,
      new Promise((resolve, reject) =>
        setTimeout(() => reject(new Error('rede-lenta')), NAV_TIMEOUT_MS))
    ]).catch(err => {
      // Rede lenta/falhou: serve a casca; a resposta tardia, se vier,
      // ainda atualiza o cache para a próxima abertura.
      network.then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
        }
      }).catch(() => {});
      if (cached) return cached;
      throw err;
    });
  });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return; // mutação: network-only, nunca em cache

  const url = new URL(request.url);
  // Tiles planos (Mapa OSM / Satélite Esri): cache-first para não baixar de novo
  // a cada GPS/zoom. 3D vetorial e demais externos seguem direto na rede.
  if (/^(tile\.openstreetmap\.(org|de)|server\.arcgisonline\.com|services\.arcgisonline\.com)$/.test(url.hostname)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async cache => {
        const hit = await cache.match(request);
        if (hit) return hit;
        try {
          const response = await fetch(request);
          if (response && (response.ok || response.type === 'opaque')) {
            cache.put(request, response.clone()).then(async () => {
              const keys = await cache.keys();
              if (keys.length > 240) await Promise.all(keys.slice(0, keys.length - 200).map(k => cache.delete(k)));
            }).catch(() => {});
          }
          return response;
        } catch (e) {
          return new Response('', { status: 504, statusText: 'tile offline' });
        }
      })
    );
    return;
  }
  if (url.origin !== self.location.origin) return; // 3D/GPS/externos: direto na rede
  if (url.pathname.startsWith('/api/')) return; // API/login/chamada/dados pessoais: network-only, nunca em cache
  if (url.pathname === '/service-worker.js') return;

  // Páginas: rede primeiro, para atualização/login/chamada sempre atuais;
  // sem rede (ou rede travada), abre a casca salva de / ou /site.
  if (request.mode === 'navigate' || request.destination === 'document') {
    const fallbackPath = url.pathname === '/site' ? '/site' : '/';
    event.respondWith(
      networkFirst(request, caches.match(fallbackPath, { ignoreSearch: true }))
        .then(response => {
          if (response && response.ok && response.type === 'basic' &&
              (url.pathname === '/' || url.pathname === '/site')) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(url.pathname, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () =>
          (await caches.match(fallbackPath, { ignoreSearch: true })) ||
          (await caches.match('/', { ignoreSearch: true })) ||
          (await caches.match('/site', { ignoreSearch: true })) ||
          new Response('Up Top Brasil: sem conexão agora. Verifique o Wi-Fi ou os dados móveis e tente de novo.',
            { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))
    );
    return;
  }

  // Arquivos estáticos do próprio site: rede primeiro; cache só como reserva.
  // Arquivo com versão na URL (?v=1.5) pode vir do cache direto.
  if (/\.(?:png|webp|jpg|jpeg|svg|ico|css|js|webmanifest)$/i.test(url.pathname)) {
    const versioned = url.searchParams.get('v') === VERSION;
    event.respondWith(
      caches.match(request, { ignoreSearch: !versioned }).then(cached => {
        if (versioned && cached) return cached;
        return networkFirst(request, Promise.resolve(cached))
          .then(response => {
            if (response && response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached || new Response('', { status: 504, statusText: 'offline' }));
      })
    );
  }
});


// 1.5 Web Push gratuito: servidor avisa motorista aprovado offline próximo
// para tocar INICIAR. Payload sem nome/telefone/endereço do passageiro.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Up Top Brasil — chamada perto de você';
  const options = {
    body: data.body || 'Tem uma chamada perto de você. Toque INICIAR para ficar online e poder aceitar.',
    tag: data.tag || 'uptop-chamada-perto',
    renotify: true,
    requireInteraction: true,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: [700, 200, 700, 200, 700],
    data: { url: data.url || '/motorista?notificacao=chamada-perto' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

// Se o navegador trocar a assinatura, tenta renovar e avisa a página aberta
// para salvar de novo no servidor/banco (token fica na página, não aqui).
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    try {
      const options = event.oldSubscription && event.oldSubscription.options;
      if (options) await self.registration.pushManager.subscribe(options);
    } catch (e) { /* página ressincroniza ao abrir */ }
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      try { client.postMessage({ type: 'UPTOP_PUSH_SUBSCRIPTION_CHANGED' }); } catch (e) {}
    }
  })());
});

// Notificação local do motorista online/chamada: tocar volta para o app.
// Só caminho do próprio site; URL externa/esquema estranho cai no padrão.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  let path = '/motorista';
  try {
    const target = new URL((event.notification.data && event.notification.data.url) || path, self.location.origin);
    if (target.origin === self.location.origin) path = target.pathname + target.search;
  } catch (e) { /* mantém /motorista */ }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if ('focus' in client) { client.navigate(path).catch(() => {}); return client.focus(); }
      }
      return self.clients.openWindow(path);
    })
  );
});
