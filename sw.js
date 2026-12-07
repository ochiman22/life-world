// PWA（ホーム画面に追加してアプリのように遊ぶ）のための Service Worker
// オンライン専用のゲームなので、ファイルは保存（キャッシュ）しない。
// 古いファイルが残ってサーバーとバージョンがずれるのを防ぐため、毎回ネットから読む。
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  e.respondWith(fetch(e.request));
});
