// Service Worker для PWA приложения аренды жилья
const STATIC_CACHE = 'rental-static-v8';
const API_CACHE = 'rental-api-v6';

// Файлы для кэширования при установке
const urlsToCache = [
  '/static/css/style.css',
  '/static/js/app.js',
  '/static/manifest.json',
  '/static/icons/icon-192.png',
  '/static/icons/icon-512.png'
];

// ============ УСТАНОВКА ============
self.addEventListener('install', event => {
  console.log('[SW] Установка');
  event.waitUntil(
    caches.open(STATIC_CACHE).then(cache => {
      console.log('[SW] Кэширование статики');

      // 1. Кэшируем статику обычным способом
      const staticPromises = urlsToCache.map(url =>
        cache.add(url).catch(err => {
          console.warn('[SW] Не удалось закэшировать:', url, err);
        })
      );

      // 2. Кэшируем HTML-страницу отдельно — читаем body явно
      const htmlPromise = fetch('/')
        .then(response => {
          console.log('[SW] HTML получен, статус:', response.status);
          return response.text(); // читаем тело явно
        })
        .then(htmlText => {
          console.log('[SW] HTML размер:', htmlText.length, 'байт');
          // Создаём новый Response с явно заданными заголовками
          const htmlResponse = new Response(htmlText, {
            status: 200,
            statusText: 'OK',
            headers: new Headers({
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Length': htmlText.length.toString()
            })
          });
          return cache.put('/', htmlResponse);
        })
        .catch(err => console.warn('[SW] Ошибка кэширования HTML:', err));

      return Promise.all([...staticPromises, htmlPromise]);
    }).then(() => self.skipWaiting())
  );
});

// ============ АКТИВАЦИЯ ============
self.addEventListener('activate', event => {
  console.log('[SW] Активация');
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== STATIC_CACHE && cacheName !== API_CACHE) {
            console.log('[SW] Удаление старого кэша:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// ============ ПЕРЕХВАТ ЗАПРОСОВ ============
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Игнорируем не-GET запросы
  if (event.request.method !== 'GET') return;

  // Игнорируем запросы к другим доменам (CDN и т.п.)
  if (url.origin !== location.origin) return;

  // === 1. НАВИГАЦИЯ (HTML-страница) ===
  // Сначала сеть, при ошибке — кэшированный HTML
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .catch(() => {
          console.log('[SW] Офлайн: отдаём кэшированный HTML');
          return caches.match('/');
        })
    );
    return;
  }

  // === 2. API (Network First) ===
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response.status === 200) {
            const responseClone = response.clone();
            caches.open(API_CACHE).then(cache => {
              cache.put(event.request, responseClone);
            });
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // === 3. СТАТИКА (Cache First) ===
  event.respondWith(
    caches.match(event.request).then(response => {
      if (response) return response;
      return fetch(event.request).then(response => {
        if (response.status === 200) {
          const responseClone = response.clone();
          caches.open(STATIC_CACHE).then(cache => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      });
    })
  );
});
