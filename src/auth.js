// 로그인 / 비밀번호 관련 기능

const enc = new TextEncoder();
const ITER = 100000;

function b64(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(str) {
  return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
}

async function pbkdf2(password, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await pbkdf2(password, salt, ITER);
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(password, stored) {
  const [kind, iter, salt, hash] = String(stored).split('$');
  if (kind !== 'pbkdf2') return false;
  const bits = b64(await pbkdf2(password, unb64(salt), Number(iter)));
  if (bits.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i++) diff |= bits.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}

export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const SESSION_DAYS = 30;

export async function createSession(db, userId, days = SESSION_DAYS) {
  const token = newToken();
  const expires = new Date(Date.now() + days * 864e5).toISOString();
  await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(token, userId, expires).run();
  return token;
}

// 로그인 쿠키는 2개로 나눠요.
//  · sid    : 선생님·원장·감독 (새솔 ALL IN ONE, 새솔 채점)
//  · sid_st : 학생 (새솔 노트)
// 그래서 한 휴대폰에 학생 앱과 채점 앱을 같이 깔아도 서로 덮어쓰지 않아요.
export function sessionCookie(token, maxAge = SESSION_DAYS * 86400, student = false) {
  return `${student ? 'sid_st' : 'sid'}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function cookieValue(request, name) {
  const cookie = request.headers.get('cookie') || '';
  const m = cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([a-f0-9]+)'));
  return m ? m[1] : null;
}

// 이 요청이 학생 앱(새솔 노트)에서 온 건지
function fromStudentApp(request) {
  const url = new URL(request.url);
  // /api/student/… 만 학생 앱이에요 (/api/students 학생 명부는 선생님 화면)
  if (/^\/api\/student(\/|$)/.test(url.pathname)) return true;
  const ref = request.headers.get('referer') || '';
  try { const r = new URL(ref); return r.host === url.host && r.pathname.startsWith('/study'); } catch { return false; }
}

// 요청에서 로그인한 사람 찾기
// 웹 화면은 쿠키를, 나중에 만들 학생 앱은 "Authorization: Bearer 토큰" 을 사용합니다.
export function readToken(request) {
  const auth = request.headers.get('authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return cookieValue(request, 'sid') || cookieValue(request, 'sid_st');
}

async function userForToken(db, token) {
  if (!token) return null;
  const row = await db
    .prepare(
      `SELECT u.id, u.login_id, u.name, u.role, u.staff_role, u.student_id, u.phone, u.photo_v, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND u.active = 1`
    )
    .bind(token)
    .first();
  if (!row) return null;
  if (row.expires_at < new Date().toISOString()) {
    await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
    return null;
  }
  return { ...row, token };
}

export async function currentUser(db, request) {
  const auth = request.headers.get('authorization') || '';
  if (auth.startsWith('Bearer ')) return userForToken(db, auth.slice(7).trim());
  const student = fromStudentApp(request);
  // 학생 앱에서는 학생 로그인을, 채점·관리 앱에서는 선생님 로그인을 먼저 봐요.
  // (예전 방식의 sid 쿠키에 학생이 들어 있어도 학생 앱에서는 그대로 쓰여요)
  const order = student ? ['sid_st', 'sid'] : ['sid', 'sid_st'];
  let fallback = null;
  for (const name of order) {
    const u = await userForToken(db, cookieValue(request, name));
    if (!u) continue;
    if ((u.role === 'student') === student) return u;
    if (!fallback) fallback = u;
  }
  // 선생님 화면에서 학생 로그인만 남아 있으면 "로그인 안 됨"으로 봐서 선생님 로그인 화면을 띄워요.
  if (!student && fallback && fallback.role === 'student') return null;
  return fallback;
}
