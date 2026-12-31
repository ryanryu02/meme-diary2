/* 밈다이어리 Service Worker — 오프라인 지원 (비행기 모드에서도 열림) */
const CACHE_NAME = 'meme-diary2-v1';

/* 저장소의 모든 로컬 정적 자산 (100% pre-cache) */
const PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './saehayan.ttf',
  './seolseol.ttf'
];

const STATIC_RE = /\.(?:ttf|otf|woff2?|png|jpe?g|gif|svg|ico|webp|css)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(PRECACHE.map(async (url) => {
      const req = new Request(url, { cache: 'reload' });
      const res = await fetch(req);
      if (!res.ok) throw new Error('precache failed: ' + url + ' ' + res.status);
      await cache.put(url, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith('meme-diary2-') && k !== CACHE_NAME)
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  const scopePath = new URL('./', self.location.href).pathname;
  if (!url.pathname.startsWith(scopePath)) return;

  // Service Worker 스크립트 자체는 캐시하지 않음
  if (url.pathname === new URL('./sw.js', self.location.href).pathname) return;

  // 문서 네비게이션: Network-first → 실패/비정상 응답 시 캐시된 index.html
  if (req.mode === 'navigate') {
    event.respondWith(handleNavigate(req, event));
    return;
  }

  // 폰트·아이콘 등 정적 자산: Stale-While-Revalidate (오프라인 즉시 응답)
  if (STATIC_RE.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(req, event));
    return;
  }

  // 그 밖의 같은 출처 요청: Network-first → 실패 시 캐시
  event.respondWith(networkFirst(req, event));
});

async function safePut(cache, key, res) {
  if (!res || !res.ok || res.status !== 200) return;
  try {
    let copy = res.clone();
    if (copy.redirected) {
      copy = new Response(copy.body, {
        status: copy.status,
        statusText: copy.statusText,
        headers: copy.headers
      });
    }
    await cache.put(key, copy);
  } catch (e) { /* 저장 실패는 무시 */ }
}

async function handleNavigate(req, event) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      await safePut(cache, './index.html', res);
      await safePut(cache, './', res);
      return res;
    }
    // 네트워크가 비정상(404/5xx 등)이면 앱 셸로 폴백
    const cached = await cache.match('./index.html');
    if (cached) return cached;
    return res;
  } catch (e) {
    const cached = (await cache.match('./index.html')) || (await cache.match('./'));
    if (cached) return cached;
    return new Response(
      '<!doctype html><html lang="ko"><meta charset="utf-8"><title>밈다이어리</title>' +
      '<p>오프라인 상태예요. 인터넷에 연결된 상태에서 밈다이어리를 한 번 열어 캐시를 저장해 주세요.</p></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function staleWhileRevalidate(req, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  const network = fetch(req).then(async (res) => {
    await safePut(cache, req, res);
    return res;
  }).catch(() => null);

  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const res = await network;
  if (res) return res;
  return new Response('', { status: 504, statusText: 'Offline' });
}

async function networkFirst(req, event) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(req);
    await safePut(cache, req, res);
    return res;
  } catch (e) {
    const cached = await cache.match(req);
    if (cached) return cached;
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}
