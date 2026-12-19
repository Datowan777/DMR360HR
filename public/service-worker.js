const offlinePage = '<!doctype html><html lang="ms"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>DMR OneBiz</title><h1>DMR OneBiz</h1><p>Sambungkan telefon kepada internet untuk log masuk atau merekod kehadiran.</p><p><a href="/akses-awan.html">Cuba semula</a></p></html>';

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || event.request.method !== 'GET') return;
  // HR pages and records always come from the network.
  event.respondWith(fetch(event.request).catch(() => new Response(offlinePage, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  })));
});
