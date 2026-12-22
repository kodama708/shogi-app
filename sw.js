// ページに「特別な設定」（ヘッダー）を足す部品。エンジンが使う SharedArrayBuffer に要る。
// GitHub Pages ではヘッダーを変えられないので、ここで足す。
// 同じ住所のファイルだけを扱い、GitHub との通信（鍵が入っている）には触らない。
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (new URL(e.request.url).origin !== self.location.origin) return;
  if (e.request.cache === 'only-if-cached' && e.request.mode !== 'same-origin') return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.status === 0 || r.type === 'opaqueredirect') return r;
    const headers = new Headers(r.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    // エンジンも含めて、通信できる先をこのページと GitHub だけにする
    headers.set('Content-Security-Policy', "connect-src 'self' https://api.github.com");
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
  }));
});
