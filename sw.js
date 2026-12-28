const CACHE_NAME = 'rikezhi-offline-v1';
const CORE_ASSETS = ['./', './index.html'];
const NETWORK_TIMEOUT_MS = 2000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.all(
          CORE_ASSETS.map(async (asset) => {
            try {
              const res = await fetch(new Request(asset, { cache: 'reload' }));
              if (res && res.ok && !res.redirected) {
                await cache.put(asset, res);
              }
            } catch (_) {
              // 单个预缓存失败时不阻断安装，后续访问会自动补齐
            }
          })
        );
      })
      .then(() => self.skipWaiting())
  );
});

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

async function saveToCache(cache, request, response) {
  const copy1 = response.clone();
  const copy2 = request.mode === 'navigate' ? response.clone() : null;
  await cache.put(request, copy1);
  if (copy2) {
    await cache.put('./index.html', copy2);
  }
}

async function networkFirstWithTimeout(request, timeoutMs) {
  const cache = await caches.open(CACHE_NAME);
  const cached =
    (await cache.match(request, { ignoreSearch: true })) ||
    (request.mode === 'navigate'
      ? (await cache.match('./index.html')) || (await cache.match('./'))
      : null);

  // 首次打开尚未建立缓存时，不设 2 秒短超时，避免弱网首次加载失败
  if (!cached) {
    const response = await fetch(request.url, { cache: 'no-cache' });
    if (response && response.ok && response.type === 'basic' && !response.redirected) {
      await saveToCache(cache, request, response);
    }
    return response;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(request.url, {
      signal: controller.signal,
      cache: 'no-cache',
    });
    clearTimeout(timer);

    if (response && response.ok && response.type === 'basic' && !response.redirected) {
      await saveToCache(cache, request, response);
      return response;
    }
    return cached;
  } catch (_) {
    clearTimeout(timer);
    return cached;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  event.respondWith(networkFirstWithTimeout(req, NETWORK_TIMEOUT_MS));
});
