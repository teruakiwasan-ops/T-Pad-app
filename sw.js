// T-PAD 完全オフライン対応 Service Worker
const CACHE_NAME = 't-pad-offline-v1';

// 事前にキャッシュするファイル（アプリ本体 ＋ 外部ライブラリ）
const PRECACHE_URLS = [
  './',
  './index.html',
  './app.html',
  'https://cdn.tailwindcss.com',
  'https://unpkg.com/react@18/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18/umd/react-dom.production.min.js',
  'https://unpkg.com/@babel/standalone@7.23.6/babel.min.js',
  'https://unpkg.com/idb-keyval@6.2.0/dist/umd.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'
];

// 1. インストール時：必要なファイルを個別にキャッシュ（一部404でも失敗させない）
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            const response = await fetch(url, { mode: 'cors' });
            if (response && response.ok) {
              await cache.put(url, response.clone());
              return;
            }
          } catch (err) {
            // CORS制限などで失敗した場合は no-cors (opaque) で再試行
            try {
              const opaqueRes = await fetch(url, { mode: 'no-cors' });
              if (opaqueRes) {
                await cache.put(url, opaqueRes.clone());
              }
            } catch (e) {
              console.warn('[SW] Precache skipped:', url);
            }
          }
        })
      );
    })
  );
});

// 2. アクティベート時：古いバージョンのキャッシュを削除して即座に制御を開始
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      )
    ).then(() => self.clients.claim())
  );
});

// 3. リクエスト時：HTMLはオンライン優先（オフライン時はキャッシュ）、ライブラリはキャッシュ優先
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // ページ本体（HTML）の読み込み
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((networkRes) => {
          // オンラインで取得できたら最新をキャッシュに保存
          if (networkRes && networkRes.ok) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return networkRes;
        })
        .catch(async () => {
          // オフライン時はキャッシュから返す
          const cached =
            (await caches.match(req, { ignoreSearch: true })) ||
            (await caches.match('./index.html')) ||
            (await caches.match('./app.html')) ||
            (await caches.match('./'));
          return cached;
        })
    );
    return;
  }

  // JSライブラリなどの静的リソース（キャッシュ優先＋未保存なら取得して保存）
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cachedRes) => {
      if (cachedRes) return cachedRes;

      return fetch(req)
        .then((networkRes) => {
          if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return networkRes;
        })
        .catch(() => caches.match(req));
    })
  );
});
