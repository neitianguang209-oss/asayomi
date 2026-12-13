// あさよみは https://asayomi.github.io/ へ引っこした。古い控えを片づけて、この住所では案内のページだけを出す。
// 同じ住所のほかのアプリの控えは消さない(名前が asayomi で始まるものだけ)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('asayomi')) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) { try { c.navigate(c.url); } catch (err) { /* 開き直せばよい */ } }
  })());
});
