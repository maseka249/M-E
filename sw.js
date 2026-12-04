const CACHE_NAME = 'zbs-v8';
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './phaser.min.js',
  './assets/intro.mp4',
  './assets/esranur_sheet.png',
  './assets/msefa_sheet.png',
  './assets/final_portrait.jpg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(PRECACHE_URLS.map((url) => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function buildRangeResponse(req, cachedRes) {
  const buf = await cachedRes.arrayBuffer();
  const total = buf.byteLength;
  const rangeHeader = req.headers.get('range') || '';
  const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);

  if (!match) {
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': cachedRes.headers.get('Content-Type') || 'video/mp4',
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes'
      }
    });
  }

  let start = match[1] ? Number(match[1]) : 0;
  let end = match[2] ? Number(match[2]) : total - 1;

  if (!match[1] && match[2]) {
    start = Math.max(0, total - Number(match[2]));
    end = total - 1;
  }

  if (start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }

  end = Math.min(end, total - 1);
  const sliced = buf.slice(start, end + 1);

  return new Response(sliced, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': cachedRes.headers.get('Content-Type') || 'video/mp4',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(sliced.byteLength),
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Sayfa gezintileri (index.html): Ağ öncelikli, çevrimdışı ise önbellekten
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }

  // Video ve Range istekleri: Önbellekte varsa 206 Partial Content olarak servis et
  if (req.headers.has('range') || /\.(mp4|webm|mov)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(url.href, { ignoreSearch: true });
      if (cached) {
        return req.headers.has('range') ? buildRangeResponse(req, cached) : cached;
      }
      const res = await fetch(req);
      if (res && res.ok && res.status === 200) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(url.href, copy));
      }
      return res;
    })());
    return;
  }

  // Diğer oyun dosyaları ve görseller: Önbellek öncelikli
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
