/**
 * Service Worker —— 离线缓存 & PWA 支持
 * 策略：Cache First（静态资源优先缓存），图片走网络
 */

const CACHE_NAME = 'quiz-app-v2';
const STATIC_ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/db.js',
  './js/app.js',
  './manifest.json',
];

// 安装：预缓存静态资源
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] 预缓存静态资源');
      return cache.addAll(STATIC_ASSETS);
    })
  );
  // 立即激活，不等待旧 SW
  self.skipWaiting();
});

// 激活：清理旧缓存
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  // 立即接管所有页面
  self.clients.claim();
});

// 请求拦截
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 跳过非 GET 请求
  if (request.method !== 'GET') return;

  // 跳过 chrome-extension 等非 http(s) 请求
  if (!url.protocol.startsWith('http')) return;

  // 对于静态资源，Cache First
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        return cached || fetch(request).then((response) => {
          // 网络请求成功后更新缓存
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        });
      })
    );
  } else {
    // 其他请求走网络，失败时尝试缓存
    event.respondWith(
      fetch(request).catch(() => caches.match(request))
    );
  }
});

/** 判断是否为静态资源 */
function isStaticAsset(url) {
  return STATIC_ASSETS.some((asset) => url.pathname.endsWith(asset.replace('./', '')));
}
