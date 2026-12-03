// 홈 화면 앱 + 푸시 알림("띵")을 맡는 작은 파일이에요. 화면 저장(캐시)은 하지 않아요.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// 서버가 "새 알림 있어요" 신호를 보내면 → 알림 내용을 가져와서 띄워요
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let items = [];
    try {
      const sub = await self.registration.pushManager.getSubscription();
      const r = await fetch('/api/push/pending?ep=' + encodeURIComponent(sub ? sub.endpoint : ''), { credentials: 'include', cache: 'no-store' });
      if (r.ok) items = (await r.json()).items || [];
    } catch (err) {}
    if (!items.length) items = [{ id: 0, title: '새솔', body: '새 알림이 있어요', url: '/' }];
    for (const n of items) {
      const study = String(n.url || '').startsWith('/study');
      await self.registration.showNotification(n.title, {
        body: n.body || '',
        icon: study ? '/icons/study-192.png?v=2' : '/icons/app-192.png?v=2',
        badge: study ? '/icons/study-192.png?v=2' : '/icons/app-192.png?v=2',
        tag: 'saesol-' + (n.id || Date.now()),
        renotify: true,
        vibrate: [200, 100, 200],
        data: { url: n.url || '/' },
      });
    }
  })());
});

// 알림을 누르면 앱을 열어 그 화면으로 가요
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/app', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = wins.find((w) => new URL(w.url).pathname === new URL(url).pathname);
    if (same) { await same.focus(); if (same.url !== url) same.navigate(url).catch(() => {}); return; }
    await self.clients.openWindow(url);
  })());
});
