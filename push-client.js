// 세 앱(올인원·채점·새솔 노트)이 함께 쓰는 "알림 켜기" 도우미
(() => {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
  const call = async (method, path, body) => {
    const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || '잠시 뒤에 다시 해 주세요');
    return j;
  };
  const reg = async () => { await navigator.serviceWorker.register('/sw.js').catch(() => {}); return navigator.serviceWorker.ready; };
  async function current() { if (!supported) return null; const r = await reg(); return r.pushManager.getSubscription(); }
  // 지금 상태: unsupported / need-install(아이폰은 홈 화면 앱에서만) / denied / off / on
  async function state() {
    if (ios && !standalone) return 'need-install';
    if (!supported) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    const sub = await current();
    if (!sub || Notification.permission !== 'granted') return 'off';
    try { const s = await call('GET', '/api/push/status?ep=' + encodeURIComponent(sub.endpoint)); if (!s.on) await call('POST', '/api/push/subscribe', sub.toJSON()); } catch {}
    return 'on';
  }
  async function enable() {
    if (ios && !standalone) throw new Error('아이폰·아이패드는 홈 화면에 추가한 앱에서만 알림을 켤 수 있어요');
    if (!supported) throw new Error('이 브라우저는 알림을 지원하지 않아요. 크롬이나 사파리 최신 버전에서 열어 주세요');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('알림이 허용되지 않았어요. 휴대폰 설정에서 이 앱(브라우저)의 알림을 허용해 주세요');
    const r = await reg();
    const { pub } = await call('GET', '/api/push/key');
    let sub = await r.pushManager.getSubscription();
    if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(pub) });
    await call('POST', '/api/push/subscribe', sub.toJSON());
    return true;
  }
  async function disable() { const sub = await current(); if (sub) { await call('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); } }
  const test = () => call('POST', '/api/push/test');
  // 로그인한 사람이 바뀌어도 이 기기 알림이 새 사람에게 가도록 다시 등록
  async function refresh() { try { if (supported && Notification.permission === 'granted') { const sub = await current(); if (sub) await call('POST', '/api/push/subscribe', sub.toJSON()); } } catch {} }
  window.SaesolPush = { ios, standalone, supported, state, enable, disable, test, refresh };
})();
