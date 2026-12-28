// Service Worker de Mi Contabilidad
// Todas las rutas son relativas (./) para funcionar en GitHub Pages
// bajo una subruta como /mi-contabilidad/.

const CACHE_NAME = 'mi-contabilidad-v5';

// Recursos locales indispensables para cargar la app sin conexión.
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

// Recursos externos críticos (Tailwind CDN, fuente Inter y Supabase JS). Se
// precargan con modo no-cors para que la app se vea igual sin conexión desde
// la primera visita; si fallan, la instalación continúa igualmente.
const EXTERNAL_ASSETS = [
  'https://cdn.tailwindcss.com/',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
];

// Solo estos orígenes externos se cachean. Cualquier otro (por ejemplo la API
// REST de Supabase, que siempre debe traer datos frescos) va directo a la red.
const CACHEABLE_EXTERNAL_ORIGINS = new Set([
  'https://cdn.tailwindcss.com',
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
  'https://cdn.jsdelivr.net',
]);

// Instalación: precarga el shell de la app y activa la nueva versión.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(CORE_ASSETS);
        await Promise.allSettled(
          EXTERNAL_ASSETS.map(async (url) => {
            const request = new Request(url, { mode: 'no-cors' });
            const response = await fetch(request);
            if (response) await cache.put(request, response);
          })
        );
      })
      .then(() => self.skipWaiting())
  );
});

// Activación: elimina cachés antiguas y toma control de las páginas abiertas.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Solo interceptamos peticiones GET.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Ignoramos esquemas que no sean HTTP(S) (extensiones, etc.).
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Navegación: red primero y, si no hay conexión, index.html en caché.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match('./index.html')
            .then((cached) => cached || caches.match('./'))
            .then((cached) => cached || Response.error())
        )
    );
    return;
  }

  // Recursos del mismo origen: caché primero, actualizando en segundo plano.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached || Response.error());

        if (cached) {
          event.waitUntil(networkFetch.catch(() => {}));
          return cached;
        }
        return networkFetch;
      })
    );
    return;
  }

  // Otros orígenes (API de Supabase, etc.): sin interceptar para no servir
  // respuestas desactualizadas ni cachear datos privados.
  if (!CACHEABLE_EXTERNAL_ORIGINS.has(url.origin)) return;

  // Recursos externos permitidos (CDNs y fuentes): stale-while-revalidate.
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached || Response.error());

      if (cached) {
        event.waitUntil(networkFetch.catch(() => {}));
        return cached;
      }
      return networkFetch;
    })
  );
});
