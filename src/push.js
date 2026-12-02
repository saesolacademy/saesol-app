// 웹 푸시 (휴대폰·태블릿·PC에 "띵" 알림)
// - VAPID 열쇠는 처음 쓸 때 앱이 스스로 만들어 데이터베이스에 보관해요 (따로 설정할 것 없음)
// - 알림 내용은 서버에 두고, 푸시는 "새 알림 있어요" 신호만 보내요. 휴대폰이 신호를 받으면 내용을 가져와 띄워요.
const enc = new TextEncoder();
export const b64u = (buf) => {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export async function vapidKeys(db) {
  const row = await db.prepare(`SELECT value FROM settings WHERE key = 'vapid'`).first();
  if (row && row.value) { try { const v = JSON.parse(row.value); if (v.pub && v.jwk) return v; } catch {} }
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const v = { pub, jwk };
  await db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('vapid', ?)`).bind(JSON.stringify(v)).run();
  const again = await db.prepare(`SELECT value FROM settings WHERE key = 'vapid'`).first();
  return JSON.parse(again.value);
}
async function vapidAuth(keys, endpoint, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.pub}`;
}
// 한 기기에 신호 보내기 → { ok, gone } (gone: 그 기기 알림이 꺼졌거나 지워졌어요)
export async function pushPing(keys, endpoint, subject) {
  try {
    const res = await fetch(endpoint, { method: 'POST', headers: { TTL: '86400', Urgency: 'high', Authorization: await vapidAuth(keys, endpoint, subject) } });
    return { ok: res.status >= 200 && res.status < 300, gone: res.status === 404 || res.status === 410, status: res.status };
  } catch (e) { return { ok: false, gone: false, status: 0 }; }
}
