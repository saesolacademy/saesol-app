// 새솔학원 관리 앱 - 서버
// 화면(public 폴더)은 그대로 보여 주고, /api/ 로 시작하는 주소만 여기서 처리합니다.

import { BUILTIN_TOC } from './toc.js';
import { ensureSchema, DEFAULT_SETTINGS, TEACHER_VIEW_LABELS } from './schema.js';
import { hashPassword, verifyPassword, createSession, sessionCookie, currentUser, newToken } from './auth.js';
import { sendMessages, fillTemplate, solapiReady, kakaoFollowup, kakaoConf, KAKAO_KINDS } from './sms.js';
import { vapidKeys, pushPing } from './push.js';

// ───────── 공통 도구 ─────────

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

const q = {
  all: async (db, sql, ...p) => (await db.prepare(sql).bind(...p).all()).results || [],
  first: (db, sql, ...p) => db.prepare(sql).bind(...p).first(),
  run: (db, sql, ...p) => db.prepare(sql).bind(...p).run(),
};

const clean = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
const phone = (v) => {
  const d = String(v ?? '').replace(/[^0-9]/g, '');
  return d || null;
};
const money = (v) => {
  const n = Number(String(v ?? '').replace(/[^0-9]/g, ''));
  if (!Number.isFinite(n) || n > 100000000) fail(400, '금액이 올바르지 않아요');
  return n;
};
const need = (v, label) => {
  const s = clean(v);
  if (!s) fail(400, `${label}을(를) 입력해 주세요`);
  return s;
};
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// 한국 시간 기준 날짜
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
function today() {
  return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
}
function weekdayOf(date) {
  return WEEK[new Date(date + 'T00:00:00Z').getUTCDay()];
}
function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function diffDays(a, b) {
  return Math.round((new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / 864e5);
}
function prettyDate(date) {
  const [, m, d] = date.split('-');
  return `${Number(m)}월 ${Number(d)}일(${weekdayOf(date)})`;
}

const SUBJECTS = ['국어', '영어', '수학', '과학', '사회', '기타'];
const ATT_STATUS = ['출석', '지각', '결석', '조퇴'];

// 감독: 학원 전체 학생을 보고, 학생 등록·수정과 반 배정을 할 수 있는 강사 (원장 전용 메뉴·돈 관련은 제외)
const isManager = (user) => user.role === 'teacher' && user.staff_role === 'manager';
const seesAll = (user) => user.role === 'owner' || isManager(user);

// 강사는 "내 반에 있는 학생" 만 볼 수 있습니다.
const MY_STUDENTS = `SELECT e.student_id FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ?`;
function studentScope(user, col = 's.id') {
  if (seesAll(user)) return { sql: '1=1', params: [] };
  return { sql: `${col} IN (${MY_STUDENTS})`, params: [user.id] };
}
async function canSeeStudent(db, user, studentId) {
  if (seesAll(user)) return true;
  const r = await q.first(db, `SELECT 1 AS ok FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ? AND e.student_id = ?`, user.id, studentId);
  return !!r;
}
async function mustSeeStudent(db, user, studentId) {
  const s = await q.first(db, 'SELECT * FROM students WHERE id = ?', studentId);
  if (!s) fail(404, '학생을 찾을 수 없어요');
  if (!(await canSeeStudent(db, user, studentId))) fail(403, '담당 학생이 아니에요');
  return s;
}
async function mustSeeCourse(db, user, courseId) {
  const c = await q.first(db, 'SELECT c.*, u.name AS teacher_name FROM courses c LEFT JOIN users u ON u.id = c.teacher_id WHERE c.id = ?', courseId);
  if (!c) fail(404, '반을 찾을 수 없어요');
  if (!seesAll(user) && c.teacher_id !== user.id) fail(403, '담당 반이 아니에요');
  return c;
}

async function getSettings(db) {
  const s = { ...DEFAULT_SETTINGS };
  for (const r of await q.all(db, 'SELECT key, value FROM settings')) s[r.key] = r.value;
  return s;
}
function parseMottos(s) {
  try {
    const arr = JSON.parse(s.mottos);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

const publicUser = (u) => ({ id: u.id, login_id: u.login_id, name: u.name, role: u.role, staff_role: u.staff_role ?? null, student_id: u.student_id ?? null, phone: u.phone ?? null, photo_v: u.photo_v ?? null });

// ───────── 주소(라우트) 등록 ─────────

const routes = [];
// 감독이 쓸 수 없는 기능 (수업 일지·상담·피드백 작성·진도·이탈 신호·숙제 검사·요청 외)
const MANAGER_BLOCK = [/^\/api\/school-notes/, /^\/api\/schools\/[^/]+\/(notes|sync)/, /^\/api\/work\/(ips|\d+)/, /^\/api\/course-changes/, /^\/api\/courses\/\d+\/changes/, /^\/api\/riy/, /^\/api\/recordings/, /^\/api\/online/, /^\/api\/reports/, /^\/api\/makeups/, /^\/api\/sms-queue/, /^\/api\/classlog/, /^\/api\/logs/, /^\/api\/progress/, /^\/api\/consultations/, /^\/api\/feedback/, /^\/api\/risks/, /^\/api\/hwchecks/, /^\/api\/courses\/\d+\/(units|tracks|indiv|toc|log-fields|copy-setup)/];
function route(method, path, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, handler, roles: opts.roles || ['owner', 'teacher'], om: !!opts.om, public: !!opts.public });
}
const OWNER = { roles: ['owner'] };
const OM = { roles: ['owner', 'teacher'], om: true }; // 원장 또는 감독
const EVERYONE = { roles: ['owner', 'teacher', 'student'] };

// ───────── 처음 설정 / 로그인 ─────────

route(
  'GET',
  '/api/setup-status',
  async ({ db }) => {
    const r = await q.first(db, 'SELECT COUNT(*) AS n FROM users');
    const s = await getSettings(db);
    return { needsSetup: r.n === 0, academy_name: s.academy_name };
  },
  { public: true }
);

function checkLoginId(id) {
  if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(id || '')) fail(400, '아이디는 영어·숫자 3~30자로 만들어 주세요');
}
function checkPassword(pw) {
  if (!pw || String(pw).length < 8) fail(400, '비밀번호는 8자 이상으로 만들어 주세요');
}

route(
  'POST',
  '/api/setup',
  async ({ db, body }) => {
    const r = await q.first(db, 'SELECT COUNT(*) AS n FROM users');
    if (r.n > 0) fail(400, '이미 원장 계정이 만들어져 있어요');
    checkLoginId(body.login_id);
    checkPassword(body.password);
    const name = need(body.name, '이름');
    const res = await q.run(db, `INSERT INTO users (login_id, password_hash, name, role) VALUES (?, ?, ?, 'owner')`, body.login_id, await hashPassword(body.password), name);
    const academy = clean(body.academy_name);
    if (academy) await q.run(db, `INSERT OR REPLACE INTO settings (key, value) VALUES ('academy_name', ?)`, academy);
    const userId = res.meta.last_row_id;
    const token = await createSession(db, userId);
    const user = await q.first(db, 'SELECT * FROM users WHERE id = ?', userId);
    return json({ ok: true, token, user: publicUser(user) }, 200, { 'set-cookie': sessionCookie(token) });
  },
  { public: true }
);

route(
  'POST',
  '/api/login',
  async ({ db, body }) => {
    const u = await q.first(db, 'SELECT * FROM users WHERE login_id = ? AND active = 1', String(body.login_id || '').trim());
    if (!u || !(await verifyPassword(String(body.password || ''), u.password_hash))) fail(401, '아이디 또는 비밀번호가 맞지 않아요');
    if (u.role === 'student') fail(401, '학생은 학생 앱(/study)에서 휴대폰 번호로 로그인해 주세요');
    await q.run(db, 'DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString());
    const token = await createSession(db, u.id);
    return json({ ok: true, token, user: publicUser(u) }, 200, { 'set-cookie': sessionCookie(token) });
  },
  { public: true }
);

route(
  'POST',
  '/api/logout',
  async ({ db, user }) => {
    await q.run(db, 'DELETE FROM sessions WHERE token = ?', user.token);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0, user.role === 'student') });
  },
  EVERYONE
);

route('GET', '/api/me', async ({ user }) => ({ user: publicUser(user) }), EVERYONE);

route(
  'POST',
  '/api/me/password',
  async ({ db, user, body }) => {
    const u = await q.first(db, 'SELECT * FROM users WHERE id = ?', user.id);
    if (!(await verifyPassword(String(body.current || ''), u.password_hash))) fail(400, '지금 비밀번호가 맞지 않아요');
    checkPassword(body.next);
    await q.run(db, 'UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(body.next), user.id);
    await q.run(db, 'DELETE FROM sessions WHERE user_id = ? AND token != ?', user.id, user.token);
    return { ok: true };
  },
  EVERYONE
);

// ───────── 선생님 계정 (원장 전용) ─────────

route(
  'GET',
  '/api/users',
  async ({ db }) => ({
    users: await q.all(
      db,
      `SELECT u.id, u.login_id, u.name, u.role, u.staff_role, u.phone, u.photo_v, u.active, u.created_at, u.employ_type, u.show_count,
        (SELECT COUNT(*) FROM courses c WHERE c.teacher_id = u.id AND c.active = 1) AS course_count
       FROM users u WHERE u.role IN ('owner','teacher')
       ORDER BY u.active DESC, u.role = 'owner' DESC, u.name`
    ),
  }),
  OWNER
);

route(
  'POST',
  '/api/users',
  async ({ db, body }) => {
    checkLoginId(body.login_id);
    checkPassword(body.password);
    const role = body.role === 'owner' ? 'owner' : 'teacher';
    const staffRole = body.role === 'manager' ? 'manager' : null;
    const exists = await q.first(db, 'SELECT id FROM users WHERE login_id = ?', body.login_id);
    if (exists) fail(400, '이미 쓰고 있는 아이디예요');
    const et = ['근로자', '프리랜서'].includes(body.employ_type) ? body.employ_type : null;
    const sc = 'show_count' in body ? (body.show_count ? 1 : 0) : et === '프리랜서' ? 1 : 0;
    const r = await q.run(db, 'INSERT INTO users (login_id, password_hash, name, role, staff_role, phone, employ_type, show_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', body.login_id, await hashPassword(body.password), need(body.name, '이름'), role, staffRole, phone(body.phone), et, sc);
    return { ok: true, id: r.meta.last_row_id };
  },
  OWNER
);

route(
  'PATCH',
  '/api/users/:id',
  async ({ db, body, params, user }) => {
    const id = Number(params.id);
    const u = await q.first(db, `SELECT * FROM users WHERE id = ? AND role IN ('owner','teacher')`, id);
    if (!u) fail(404, '계정을 찾을 수 없어요');
    if ('name' in body) await q.run(db, 'UPDATE users SET name = ? WHERE id = ?', need(body.name, '이름'), id);
    if ('phone' in body) await q.run(db, 'UPDATE users SET phone = ? WHERE id = ?', phone(body.phone), id);
    if ('employ_type' in body) await q.run(db, 'UPDATE users SET employ_type = ? WHERE id = ?', ['근로자', '프리랜서'].includes(body.employ_type) ? body.employ_type : null, id);
    if ('show_count' in body) await q.run(db, 'UPDATE users SET show_count = ? WHERE id = ?', body.show_count ? 1 : 0, id);
    if ('role' in body && u.role === 'teacher') {
      await q.run(db, 'UPDATE users SET staff_role = ? WHERE id = ?', body.role === 'manager' ? 'manager' : null, id);
    }
    if ('active' in body) {
      if (id === user.id && !body.active) fail(400, '내 계정은 사용 중지할 수 없어요');
      await q.run(db, 'UPDATE users SET active = ? WHERE id = ?', body.active ? 1 : 0, id);
      if (!body.active) await q.run(db, 'DELETE FROM sessions WHERE user_id = ?', id);
    }
    if (body.password) {
      checkPassword(body.password);
      await q.run(db, 'UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(body.password), id);
      await q.run(db, 'DELETE FROM sessions WHERE user_id = ?', id);
    }
    return { ok: true };
  },
  OWNER
);

// 반 배정용 강사 목록 (원장만)
route('GET', '/api/teachers', async ({ db }) => ({ teachers: await q.all(db, `SELECT id, name, role, staff_role, photo_v FROM users WHERE role IN ('owner','teacher') AND active = 1 ORDER BY name`) }), OWNER);

// ───────── 선생님 사진 ─────────
// 사진은 화면에서 작게(정사각형) 줄인 뒤 데이터베이스에 저장합니다.

const PHOTO_MAX = 400 * 1024;

route('PUT', '/api/users/:id/photo', async ({ db, user, body, params }) => {
  const id = Number(params.id);
  if (user.role !== 'owner' && id !== user.id) fail(403, '내 사진만 바꿀 수 있어요');
  const target = await q.first(db, `SELECT id FROM users WHERE id = ? AND role IN ('owner','teacher')`, id);
  if (!target) fail(404, '계정을 찾을 수 없어요');
  const data = String(body.data || '');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) fail(400, '사진 파일(jpg, png)만 올릴 수 있어요');
  if (data.length > PHOTO_MAX) fail(400, '사진이 너무 커요. 다른 사진으로 해 주세요');
  const v = Date.now();
  await q.run(db, 'UPDATE users SET photo = ?, photo_v = ? WHERE id = ?', data, v, id);
  return { ok: true, photo_v: v };
});

route('DELETE', '/api/users/:id/photo', async ({ db, user, params }) => {
  const id = Number(params.id);
  if (user.role !== 'owner' && id !== user.id) fail(403, '내 사진만 지울 수 있어요');
  await q.run(db, 'UPDATE users SET photo = NULL, photo_v = NULL WHERE id = ?', id);
  return { ok: true };
});

// 사진 보여 주기 (로그인한 사람만)
route('GET', '/api/photos/:id', async ({ db, params }) => {
  const r = await q.first(db, 'SELECT photo FROM users WHERE id = ?', Number(params.id));
  if (!r || !r.photo) fail(404, '사진이 없어요');
  return photoResponse(r.photo);
}, EVERYONE);

function photoResponse(dataUrl) {
  const m = dataUrl.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  const bin = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { 'content-type': m[1], 'cache-control': 'private, max-age=604800' } });
}

// ───────── 학생 ─────────

// 강사에게 보여 줄 항목 (원장은 항상 전부)
async function viewOf(db, user) {
  if (user.role === 'owner') return Object.fromEntries(Object.keys(TEACHER_VIEW_LABELS).map((k) => [k, true]));
  const s = await getSettings(db);
  let v = {};
  try { v = JSON.parse(s.teacher_view); } catch {}
  const def = JSON.parse(DEFAULT_SETTINGS.teacher_view);
  const out = Object.fromEntries(Object.keys(TEACHER_VIEW_LABELS).map((k) => [k, k in v ? !!v[k] : def[k]]));
  if (isManager(user)) {
    // 학생 등록·수정을 맡으므로 인적사항은 열고, 수강료·수납은 닫습니다
    Object.assign(out, { birth: true, parents: true, siblings: true, memo: true, books: true, fees: false, tuition: false, bookpay: false });
  }
  return out;
}

const maskPhone = (p) => (p ? String(p).replace(/^(\d{3})\d+(\d{4})$/, '$1-****-$2') : p);

// 보여 주면 안 되는 칸을 지웁니다. 사진 원본은 절대 목록에 넣지 않습니다.
function shapeStudent(s, view) {
  const o = { ...s };
  delete o.photo;
  o.has_phone = recipients(s).length > 0;
  if (!view.birth) delete o.birth_date;
  if (!view.address) delete o.address;
  if (!view.parents) for (const k of ['father_name', 'father_phone', 'mother_name', 'mother_phone', 'sms_target', 'student_phone', 'cr_no']) delete o[k];
  if (!view.siblings) delete o.sibling_note, delete o.family_id;
  if (!view.memo) delete o.memo, delete o.status_reason;
  return o;
}

// 할인: 항목은 설정(discount_items), 학생별 체크는 student_discounts
function discountItems(settings) {
  try {
    const a = JSON.parse(settings.discount_items);
    return Array.isArray(a) ? a.filter((x) => x && x.id && x.name) : [];
  } catch {
    return [];
  }
}
// 추가 수업료: 항목은 설정(extra_items, id가 x로 시작), 학생별 체크는 할인과 같은 표(student_discounts)에 저장
function extraItems(settings) {
  try {
    const a = JSON.parse(settings.extra_items || '[]');
    return Array.isArray(a) ? a.filter((x) => x && x.id && x.name) : [];
  } catch {
    return [];
  }
}
// 사고력수학 같은 추가 수업은 초등부 수학을 듣는 학생만 (학년·학교가 초등이거나 반 이름에 '초등'이 있으면)
function elemMath(student, courses) {
  const math = courses.filter((c) => c.active !== 0 && c.subject === '수학');
  if (!math.length) return false;
  const elem = /초/.test(student.grade || '') || /초(등학교)?$/.test(String(student.school || '').trim());
  return elem || math.some((c) => /초등|초\s?\d/.test(c.name || ''));
}
// 학생별 할인 합계(disc)와 추가 수업료 합계(extra)
async function adjTotals(db) {
  const settings = await getSettings(db);
  const di = new Map(discountItems(settings).map((i) => [i.id, i]));
  const xi = new Map(extraItems(settings).map((i) => [i.id, i]));
  const disc = new Map(), extra = new Map();
  for (const r of await q.all(db, 'SELECT student_id, item_id FROM student_discounts')) {
    const d = di.get(r.item_id), x = xi.get(r.item_id);
    if (d) disc.set(r.student_id, (disc.get(r.student_id) || 0) + (Number(d.amount) || 0));
    if (x) extra.set(r.student_id, (extra.get(r.student_id) || 0) + (Number(x.amount) || 0));
  }
  return { disc, extra };
}
// 수강료에서 뺄 금액 = 할인 − 추가 수업료 (추가가 더 크면 음수 → 수강료가 늘어나요)
async function discountTotals(db) {
  const { disc, extra } = await adjTotals(db);
  const m = new Map();
  for (const id of new Set([...disc.keys(), ...extra.keys()])) m.set(id, (disc.get(id) || 0) - (extra.get(id) || 0));
  return m;
}

// 이번 달 교육비 상태 (나눠 내는 경우 합계로 판단)
function tuitionStatus(fee, paid) {
  fee = fee || 0;
  paid = paid || 0;
  if (!fee) return { state: paid ? '납부' : '-', fee, paid, due: 0 };
  if (paid >= fee) return { state: '완납', fee, paid, due: 0 };
  if (paid > 0) return { state: '부분', fee, paid, due: fee - paid };
  return { state: '미납', fee, paid, due: fee };
}

// 💳 교육비 계산 시작 달 (그 전 달은 앱에서 교육비·미납을 계산하지 않아요) + 달마다 직접 정한 교육비
const TUITION_START_DEFAULT = '2027-01';
const tuitionStart = (settings) => (/^\d{4}-\d{2}$/.test(settings.tuition_start || '') ? settings.tuition_start : TUITION_START_DEFAULT);
// 밀린 교육비: 적어 둔 금액 − 그달 교육비 수납 (학생별 합계·달 목록)
async function oldDues(db, sid = null) {
  const rows = await q.all(db, `SELECT d.student_id, d.month, d.amount, d.memo, (SELECT IFNULL(SUM(p.amount), 0) FROM payments p WHERE p.student_id = d.student_id AND p.kind = '교육비' AND p.month = d.month) AS paid FROM tuition_dues d ${sid ? 'WHERE d.student_id = ?' : ''} ORDER BY d.month`, ...(sid ? [sid] : []));
  const by = new Map();
  for (const r of rows) { const left = Math.max(0, r.amount - r.paid); const o = by.get(r.student_id) || { total: 0, months: [], list: [] }; o.list.push({ month: r.month, amount: r.amount, paid: r.paid, memo: r.memo, left }); if (left > 0) { o.total += left; o.months.push(r.month); } by.set(r.student_id, o); }
  return by;
}
async function tuitionCtx(db, month) {
  const start = tuitionStart(await getSettings(db));
  const on = month >= start;
  const ov = on ? new Map((await q.all(db, 'SELECT student_id, amount, memo FROM tuition_overrides WHERE month = ?', month)).map((r) => [r.student_id, r])) : new Map();
  return { start, on, ov, fee: (sid, auto) => (!on ? 0 : ov.has(sid) ? ov.get(sid).amount : auto) };
}

// 문자 받을 번호 (어머니 / 아버지 / 둘 다)
function recipients(s) {
  const t = s.sms_target || '어머니';
  const list = [];
  if ((t === '어머니' || t === '둘 다') && s.mother_phone) list.push(s.mother_phone);
  if ((t === '아버지' || t === '둘 다') && s.father_phone) list.push(s.father_phone);
  if (!list.length) {
    const any = s.mother_phone || s.father_phone;
    if (any) list.push(any);
  }
  return list;
}
// 한 학생에게 보낼 문자들 (번호가 없으면 "실패" 기록용 1건)
function messagesFor(s, base) {
  const to = recipients(s);
  return (to.length ? to : [null]).map((n) => ({ ...base, student_id: s.id, to: n }));
}

const PHONES = 's.father_phone, s.mother_phone, s.sms_target';

route('GET', '/api/students', async ({ db, user, query }) => {
  const sc = studentScope(user);
  const where = [sc.sql];
  const params = [...sc.params];
  if (query.status) where.push('s.status = ?'), params.push(query.status);
  const view0 = await viewOf(db, user);
  if (query.q) {
    // 부모님 성함·연락처 뒷자리로도 찾아요 (부모님 정보를 볼 수 있는 분만)
    const qq = `%${String(query.q).trim()}%`, dig = String(query.q).replace(/\D/g, '');
    if (view0.parents) {
      where.push(`(s.name LIKE ? OR s.school LIKE ? OR s.mother_name LIKE ? OR s.father_name LIKE ?${dig.length >= 4 ? " OR REPLACE(IFNULL(s.mother_phone, ''), '-', '') LIKE ? OR REPLACE(IFNULL(s.father_phone, ''), '-', '') LIKE ?" : ''})`);
      params.push(qq, qq, qq, qq, ...(dig.length >= 4 ? [`%${dig}%`, `%${dig}%`] : []));
    } else where.push('(s.name LIKE ? OR s.school LIKE ?)'), params.push(qq, qq);
  }
  const rows = await q.all(
    db,
    `SELECT s.*,
      (SELECT group_concat(c.subject || ' ' || c.name, ', ') FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = s.id AND c.active = 1) AS courses,
      (SELECT group_concat(c.id) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = s.id AND c.active = 1) AS course_ids,
      (SELECT COUNT(*) FROM students x WHERE s.family_id IS NOT NULL AND x.family_id = s.family_id AND x.id != s.id) AS sibling_count,
      (SELECT IFNULL(SUM(IFNULL(e.fee, c.fee)), 0) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = s.id AND c.active = 1) AS fee_month,
      (SELECT IFNULL(SUM(p.amount), 0) FROM payments p WHERE p.student_id = s.id AND p.kind = '교육비' AND p.month = ?) AS tuition_paid,
      (SELECT IFNULL(SUM(IFNULL(b.price, 0) * b.qty), 0) FROM book_deliveries b WHERE b.student_id = s.id) AS book_total,
      (SELECT IFNULL(SUM(p.amount), 0) FROM payments p WHERE p.student_id = s.id AND p.kind = '교재비') AS book_paid
     FROM students s WHERE ${where.join(' AND ')}
     ORDER BY CASE s.status WHEN '재원' THEN 0 WHEN '휴원' THEN 1 ELSE 2 END, s.name`,
    today().slice(0, 7),
    ...params
  );
  const view = view0;
  const disc = view.fees ? await discountTotals(db) : new Map();
  const tc = await tuitionCtx(db, today().slice(0, 7));
  const dues = view.fees ? await oldDues(db) : new Map();
  const xNames = new Map(extraItems(await getSettings(db)).map((i) => [i.id, i.name]));
  const xOf = new Map();
  for (const r of await q.all(db, "SELECT student_id, item_id FROM student_discounts WHERE item_id LIKE 'x%'")) if (xNames.has(r.item_id)) xOf.set(r.student_id, [...(xOf.get(r.student_id) || []), xNames.get(r.item_id)]);
  return { month: today().slice(0, 7), students: rows.map((s) => {
    const o = shapeStudent(s, view);
    if (!view.siblings) delete o.sibling_count;
    if (xOf.has(s.id)) o.extras = xOf.get(s.id);
    if (view.tuition && view.fees && tc.on) o.tuition = tuitionStatus(tc.fee(s.id, Math.max(0, s.fee_month - (disc.get(s.id) || 0))), s.tuition_paid);
    if (view.bookpay) o.book_due = Math.max(0, s.book_total - s.book_paid), o.book_total = s.book_total, o.book_paid = s.book_paid;
    if (dues.has(s.id) && dues.get(s.id).total) o.old_due = { total: dues.get(s.id).total, months: dues.get(s.id).months };
    for (const k of ['fee_month', 'tuition_paid']) delete o[k];
    if (!view.bookpay) delete o.book_total, delete o.book_paid;
    return o;
  }), view };
});

route('GET', '/api/students/:id', async ({ db, user, params }) => {
  const id = Number(params.id);
  const raw = await mustSeeStudent(db, user, id);
  const view = await viewOf(db, user);
  const student = shapeStudent(raw, view);
  const month = today().slice(0, 7);
  const jobs = {
    courses: q.all(db, `SELECT c.id, c.name, c.subject, c.days, c.times, c.start_time, c.end_time, c.teacher_id, c.fee AS course_fee, e.fee AS own_fee, c.active, u.name AS teacher_name, u.photo_v AS teacher_photo_v
                        FROM enrollments e JOIN courses c ON c.id = e.course_id LEFT JOIN users u ON u.id = c.teacher_id WHERE e.student_id = ? ORDER BY c.active DESC, c.subject`, id),
    attendance: q.all(db, `SELECT a.date, a.status, a.memo, c.name AS course_name, c.subject FROM attendance a JOIN courses c ON c.id = a.course_id WHERE a.student_id = ? AND a.date >= ? ORDER BY a.date DESC`, id, addDays(today(), -180)),
    logs: q.all(db, `SELECT l.id, l.date, l.content, l.homework, l.books, l.extras, l.course_id, c.name AS course_name, c.subject, u.name AS teacher_name, u.photo_v AS teacher_photo_v, l.teacher_id, n.note, n.hw, n.achieve, a.status AS att_status
                     FROM class_logs l JOIN enrollments e ON e.course_id = l.course_id AND e.student_id = ?
                     JOIN courses c ON c.id = l.course_id LEFT JOIN users u ON u.id = l.teacher_id
                     LEFT JOIN class_log_notes n ON n.log_id = l.id AND n.student_id = ?
                     LEFT JOIN attendance a ON a.course_id = l.course_id AND a.student_id = ? AND a.date = l.date
                     ORDER BY l.date DESC, l.id DESC LIMIT 200`, id, id, id),
    feedbacks: q.all(db, `SELECT f.id, f.content, f.status, f.sent_at, f.updated_at, p.title AS period_title, c.name AS course_name, c.subject FROM feedbacks f JOIN feedback_periods p ON p.id = f.period_id JOIN courses c ON c.id = f.course_id WHERE f.student_id = ? AND f.content != '' ORDER BY p.start_date DESC`, id),
    consultations: q.all(db, `SELECT k.*, u.name AS teacher_name, u.photo_v AS teacher_photo_v FROM consultations k LEFT JOIN users u ON u.id = k.teacher_id WHERE k.student_id = ? ORDER BY k.date DESC, k.id DESC`, id),
    flags: q.all(db, `SELECT r.*, u.name AS created_by_name FROM risk_flags r LEFT JOIN users u ON u.id = r.created_by WHERE r.student_id = ? ORDER BY r.resolved, r.created_at DESC`, id),
    messages: q.all(db, `SELECT m.id, m.kind, m.body, m.status, m.error, m.to_phone, m.created_at, u.name AS sent_by_name FROM messages m LEFT JOIN users u ON u.id = m.sent_by WHERE m.student_id = ? ORDER BY m.id DESC LIMIT 20`, id),
  };
  if (view.siblings && raw.family_id) jobs.siblings = q.all(db, `SELECT id, name, school, grade, status, photo_v FROM students WHERE family_id = ? AND id != ? ORDER BY birth_date, name`, raw.family_id, id);
  if (view.books || view.bookpay) jobs.books = q.all(db, `SELECT b.*, u.name AS given_by_name, bk.image_v AS book_image_v FROM book_deliveries b LEFT JOIN users u ON u.id = b.given_by LEFT JOIN books bk ON bk.id = b.book_id WHERE b.student_id = ? ORDER BY b.date DESC, b.id DESC`, id);
  jobs.subjects = q.all(db, 'SELECT subject, start_date, end_date FROM student_subjects WHERE student_id = ?', id);
  jobs.hw_checks = q.all(db, `SELECT h.id, h.item_text, h.status, h.check_date, h.done_at, l.date AS src_date, c.name AS course_name, c.subject, u.name AS teacher_name
    FROM hw_checks h JOIN class_logs l ON l.id = h.src_log_id JOIN courses c ON c.id = h.course_id LEFT JOIN users u ON u.id = h.checked_by
    WHERE h.student_id = ? AND h.check_date >= ? ORDER BY h.check_date DESC, h.id DESC`, id, addDays(today(), -60));
  // 성취도 누적: 지금 반에서 빠졌어도 그동안 쓴 기록은 모두 보여요
  jobs.achieves = q.all(db, `SELECT l.date, l.course_id, c.name AS course_name, c.subject, l.teacher_id, u.name AS teacher_name, u.photo_v AS teacher_photo_v, n.achieve, n.hw, n.note, l.lessons, l.toc_lessons, n.progress, n.hw_items
    FROM class_log_notes n JOIN class_logs l ON l.id = n.log_id JOIN courses c ON c.id = l.course_id LEFT JOIN users u ON u.id = l.teacher_id
    WHERE n.student_id = ? AND (IFNULL(n.achieve, '') != '' OR IFNULL(n.hw, '') != '' OR IFNULL(n.note, '') != '' OR IFNULL(n.progress, '') != '') ORDER BY l.date DESC, l.id DESC LIMIT 1000`, id);
  jobs.online = onlineOfStudent(db, id);
  jobs.makeups = q.all(db, `SELECT m.id, m.date, m.start_time, m.end_time, m.reason, m.content, m.class_note, m.status, m.course_id, c.name AS course_name, c.subject, m.teacher_id, u.name AS teacher_name, u.photo_v AS teacher_photo_v, ms.attend, ms.achieve, ms.note
    FROM makeup_students ms JOIN makeups m ON m.id = ms.makeup_id LEFT JOIN courses c ON c.id = m.course_id LEFT JOIN users u ON u.id = m.teacher_id
    WHERE ms.student_id = ? ORDER BY m.date DESC, m.start_time DESC LIMIT 300`, id);
  jobs.words = q.all(db, `SELECT w.id, w.date, w.book, w.range, w.kind, w.tag, w.total, w.score, w.pass_score, w.passed, w.attempt, w.parent_id, w.retest_at, w.retest_memo, w.photo_v, w.memo, w.teacher_id, u.name AS teacher_name, c.name AS course_name FROM word_tests w LEFT JOIN users u ON u.id = w.teacher_id LEFT JOIN courses c ON c.id = w.course_id WHERE w.student_id = ? ORDER BY w.date DESC, w.id DESC LIMIT 200`, id);
  if (view.fees) jobs.my_discounts = q.all(db, 'SELECT item_id FROM student_discounts WHERE student_id = ?', id);
  if (user.role === 'owner') jobs.bills = q.all(db, `SELECT bl.*, u.name AS sent_by_name FROM bills bl LEFT JOIN users u ON u.id = bl.sent_by WHERE bl.student_id = ? ORDER BY bl.id DESC LIMIT 24`, id);
  if (view.tuition) jobs.tuition = q.all(db, `SELECT p.*, u.name AS created_by_name FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.student_id = ? AND p.kind = '교육비' ORDER BY p.paid_date DESC, p.id DESC`, id);
  if (view.bookpay) jobs.bookpay = q.all(db, `SELECT p.*, u.name AS created_by_name FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.student_id = ? AND p.kind = '교재비' ORDER BY p.paid_date DESC, p.id DESC`, id);

  const keys = Object.keys(jobs);
  const vals = await Promise.all(keys.map((k) => jobs[k]));
  const out = Object.fromEntries(keys.map((k, i) => [k, vals[i]]));

  // 수강료: 학생별 금액이 있으면 그것, 없으면 반 기본 금액
  out.courses = out.courses.map((c) => {
    const fee = c.own_fee ?? c.course_fee ?? null;
    const o = { ...c, fee, fee_custom: c.own_fee != null };
    delete o.own_fee;
    if (!view.fees) delete o.fee, delete o.course_fee, delete o.fee_custom;
    return o;
  });
  // 과목별 등록·퇴원: 기록이 없는 수강 과목도 보여 줍니다
  const subjMap = new Map(out.subjects.map((x) => [x.subject, x]));
  for (const c of out.courses) if (c.active && !subjMap.has(c.subject)) subjMap.set(c.subject, { subject: c.subject, start_date: null, end_date: null });
  out.subjects = [...subjMap.values()].sort((a, b) => SUBJECTS.indexOf(a.subject) - SUBJECTS.indexOf(b.subject));
  if (view.fees) {
    out.gross_fee = out.courses.filter((c) => c.active).reduce((a, c) => a + (c.fee || 0), 0);
    const checked = new Set(out.my_discounts.map((x) => x.item_id));
    out.discount_items = discountItems(await getSettings(db)).map((i) => ({ ...i, on: checked.has(i.id) }));
    out.discount_total = out.discount_items.filter((i) => i.on).reduce((a, i) => a + (Number(i.amount) || 0), 0);
    out.extra_items = extraItems(await getSettings(db)).map((i) => ({ ...i, on: checked.has(i.id) }));
    out.extra_eligible = elemMath(raw, out.courses);
    out.extra_total = out.extra_items.filter((i) => i.on).reduce((a, i) => a + (Number(i.amount) || 0), 0);
    out.monthly_fee = Math.max(0, out.gross_fee + out.extra_total - out.discount_total);
    delete out.my_discounts;
  }
  if (view.tuition) {
    out.tuition_paid_this_month = out.tuition.some((p) => p.month === month);
    const tc = await tuitionCtx(db, month);
    if (view.fees && tc.on) out.tuition_status = tuitionStatus(tc.fee(id, out.monthly_fee), out.tuition.filter((p) => p.month === month).reduce((a, p) => a + p.amount, 0));
    if (view.fees && tc.ov.has(id)) out.tuition_override = tc.ov.get(id);
    if (view.fees) out.old_dues = ((await oldDues(db, id)).get(id) || { list: [] }).list;
    // 달마다 합계 (나눠 낸 경우를 한 줄로)
    const byMonth = {};
    for (const p of out.tuition) if (p.month) (byMonth[p.month] = byMonth[p.month] || { month: p.month, paid: 0, count: 0 }), (byMonth[p.month].paid += p.amount), byMonth[p.month].count++;
    out.tuition_months = Object.values(byMonth).sort((a, b) => b.month.localeCompare(a.month));
  }
  if (view.bookpay) {
    const total = (out.books || []).reduce((a, b) => a + (b.price || 0) * b.qty, 0);
    const paid = out.bookpay.reduce((a, p) => a + p.amount, 0);
    out.book_status = { total, paid, due: Math.max(0, total - paid), over: Math.max(0, paid - total) };
  }
  if (!view.parents) out.messages = out.messages.map((m) => ({ ...m, to_phone: maskPhone(m.to_phone) }));
  // 감독: 인적사항·연락처·출결·영단어 결과·재시험 일정만 (수업 일지·상담·성취도·숙제·교재·문자는 안 보여요)
  if (isManager(user)) {
    for (const k of ['consultations', 'logs', 'achieves', 'feedbacks', 'flags', 'books', 'hw_checks', 'messages', 'makeups', 'online']) out[k] = [];
    view.books = false;
    return { student, view, month, ...out, limited: true };
  }

  out.consultations = (out.consultations || []).map((k) => hideTranscript(user, k));
  return { student, view, month, ...out };
});

const STUDENT_FIELDS = ['name', 'birth_date', 'school', 'grade', 'address', 'student_phone', 'father_name', 'father_phone', 'mother_name', 'mother_phone', 'sms_target', 'sibling_note', 'status', 'enrolled_date', 'status_date', 'status_reason', 'memo', 'cr_no'];
function studentValues(body, base = {}) {
  const v = { ...base };
  for (const f of STUDENT_FIELDS) if (f in body) v[f] = f.endsWith('phone') ? phone(body[f]) : clean(body[f]);
  if (!v.name) fail(400, '학생 이름을 입력해 주세요');
  v.status = v.status || '재원';
  if (!['재원', '휴원', '퇴원'].includes(v.status)) fail(400, '상태는 재원/휴원/퇴원 중 하나예요');
  v.sms_target = ['어머니', '아버지', '둘 다'].includes(v.sms_target) ? v.sms_target : '어머니';
  for (const d of ['birth_date', 'enrolled_date', 'status_date']) if (v[d] && !isDate(v[d])) fail(400, '날짜 형식이 맞지 않아요');
  // 상태가 바뀌었는데 날짜가 없으면 오늘로
  if (base.status && base.status !== v.status && !('status_date' in body && body.status_date)) v.status_date = today();
  return v;
}

route(
  'POST',
  '/api/students',
  async ({ db, body }) => {
    const v = studentValues(body);
    if (!v.enrolled_date) v.enrolled_date = today();
    const r = await q.run(db, `INSERT INTO students (${STUDENT_FIELDS.join(',')}) VALUES (${STUDENT_FIELDS.map(() => '?').join(',')})`, ...STUDENT_FIELDS.map((f) => v[f] ?? null));
    return { ok: true, id: r.meta.last_row_id };
  },
  OM
);

// 여러 명 한꺼번에 등록
// 엑셀에서 제목 줄까지 복사해 붙여 넣으면 제목을 보고 칸을 맞춥니다 (순서 상관없음).
// 제목 줄이 없으면 "이름, 학교, 학년, 어머니 연락처, 아버지 연락처" 순서로 읽습니다.
const BULK_LABELS = {
  name: '이름', school: '학교', grade: '학년', birth_date: '생년월일', address: '주소', student_phone: '학생 연락처',
  father_name: '아버지 성함', father_phone: '아버지 연락처', mother_name: '어머니 성함', mother_phone: '어머니 연락처',
  sms_target: '문자 받을 분', enrolled_date: '등록일', sibling_note: '형제·자매 메모', memo: '특이사항',
};
function bulkField(header) {
  const n = String(header || '').replace(/[\s()·._\-\/]/g, '');
  if (!n) return null;
  // 국어등록일 / 수학 퇴원일 같은 과목별 날짜
  const subj = SUBJECTS.find((x) => x !== '기타' && n.includes(x));
  if (subj && /(등록|입원|시작)/.test(n)) return `start:${subj}`;
  if (subj && /(퇴원|종료|그만)/.test(n)) return `end:${subj}`;
  const tel = /(연락처|전화|휴대|핸드폰|번호|폰)/;
  if (/(학생|본인)/.test(n) && tel.test(n)) return 'student_phone';
  if (/(학부모|보호자|부모)/.test(n)) return tel.test(n) ? 'mother_phone' : 'mother_name';
  if (/(아버지|부친|아빠|^부)/.test(n)) return tel.test(n) ? 'father_phone' : 'father_name';
  if (/(어머니|모친|엄마|^모)/.test(n)) return tel.test(n) ? 'mother_phone' : 'mother_name';
  if (/문자/.test(n)) return 'sms_target';
  if (/(생년월일|생일|출생)/.test(n)) return 'birth_date';
  if (/(등록일|입학일|입원일|등록날짜)/.test(n)) return 'enrolled_date';
  if (/주소/.test(n)) return 'address';
  if (/학교/.test(n)) return 'school';
  if (/학년/.test(n)) return 'grade';
  if (/(형제|자매|남매)/.test(n)) return 'sibling_note';
  if (/(메모|특이|비고)/.test(n)) return 'memo';
  if (/(이름|성명|학생명|^학생$)/.test(n)) return 'name';
  if (tel.test(n)) return 'mother_phone';
  return null;
}
// 2012.5.14 / 2012-05-14 / 20120514 / 2012년 5월 14일 → 2012-05-14
function toDate(v) {
  const sraw = String(v || '').trim();
  if (!sraw) return { value: null };
  let m = sraw.match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})/) || sraw.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) {
    // 130319- / 130319 / 130319-4 → 2013-03-19 (앞 6자리만 씁니다)
    const y6 = sraw.match(/^(\d{2})(\d{2})(\d{2})(?:-\d*)?$/);
    if (y6) {
      const yy = Number(y6[1]);
      const cur = Number(today().slice(2, 4));
      m = [null, String(yy <= cur ? 2000 + yy : 1900 + yy), y6[2], y6[3]];
    }
  }
  if (!m) return { value: null, bad: true };
  const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const ok = !isNaN(new Date(d + 'T00:00:00Z')) && Number(m[2]) <= 12 && Number(m[3]) <= 31;
  return ok ? { value: d } : { value: null, bad: true };
}
function parseBulk(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) fail(400, '등록할 학생을 붙여 넣어 주세요');
  const split = (l) => (l.includes('\t') ? l.split('\t') : l.split(',')).map((x) => x.trim());
  const first = split(lines[0]);
  const mapped = first.map(bulkField);
  const hasHeader = mapped.includes('name');
  const columns = hasHeader
    ? first.map((hd, i) => ({ header: hd, field: mapped[i], label: mapped[i] ? BULK_LABELS[mapped[i]] : null }))
    : ['name', 'school', 'grade', 'mother_phone', 'father_phone'].map((f) => ({ header: BULK_LABELS[f], field: f, label: BULK_LABELS[f] }));
  for (const c of columns) if (c.field && c.field.includes(':')) c.label = `${c.field.split(':')[1]} ${c.field.startsWith('start') ? '등록일' : '퇴원일'}`;
  const body = hasHeader ? lines.slice(1) : lines;
  if (body.length > 300) fail(400, '한 번에 300명까지 등록할 수 있어요');
  const warnings = [];
  const rows = [];
  body.forEach((l, idx) => {
    const cells = split(l);
    const r = {};
    columns.forEach((c, i) => {
      if (!c.field || cells[i] == null || cells[i] === '') return;
      if (r[c.field] != null) return; // 같은 칸이 두 번 나오면 앞의 것을 씁니다
      r[c.field] = cells[i];
    });
    const lineNo = idx + (hasHeader ? 2 : 1);
    if (!clean(r.name)) { warnings.push(`${lineNo}번째 줄: 이름이 없어서 건너뛰어요`); return; }
    const out = { name: clean(r.name) };
    for (const f of ['school', 'grade', 'address', 'father_name', 'mother_name', 'sibling_note', 'memo']) out[f] = clean(r[f]);
    // 학년이 숫자만 있으면 학교 이름을 보고 초/중/고를 붙입니다 (예: 영주여중 + 1 → 중1)
    if (out.grade && /^\d$/.test(out.grade) && out.school) {
      const lv = /초(등학교)?$/.test(out.school) ? '초' : /중(학교)?$/.test(out.school) ? '중' : /고(등학교)?$/.test(out.school) ? '고' : '';
      if (lv) out.grade = lv + out.grade;
    }
    for (const f of ['student_phone', 'father_phone', 'mother_phone']) out[f] = phone(r[f]);
    for (const f of ['birth_date', 'enrolled_date']) {
      const d = toDate(r[f]);
      out[f] = d.value;
      if (d.bad) warnings.push(`${lineNo}번째 줄 ${out.name}: ${BULK_LABELS[f]} "${r[f]}"를 읽지 못해 비워 둬요`);
    }
    // 과목별 날짜
    out.subjects = {};
    for (const [k, v] of Object.entries(r)) {
      if (!k.includes(':')) continue;
      const [kind, subj] = k.split(':');
      const d = toDate(v);
      if (d.bad) warnings.push(`${lineNo}번째 줄 ${out.name}: ${subj} ${kind === 'start' ? '등록일' : '퇴원일'} "${v}"를 읽지 못해 비워 둬요`);
      if (!d.value) continue;
      out.subjects[subj] = out.subjects[subj] || {};
      out.subjects[subj][kind] = d.value;
    }
    const t = String(r.sms_target || '');
    out.sms_target = /둘|모두|양/.test(t) ? '둘 다' : /(아버지|부|아빠)/.test(t) ? '아버지' : '어머니';
    if (!r.sms_target && !out.mother_phone && out.father_phone) out.sms_target = '아버지';
    rows.push(out);
  });
  return { hasHeader, columns: columns.map((c) => ({ header: c.header, label: c.label })), rows, warnings };
}
const BULK_FIELDS = ['name', 'school', 'grade', 'birth_date', 'address', 'student_phone', 'father_name', 'father_phone', 'mother_name', 'mother_phone', 'sms_target', 'enrolled_date', 'sibling_note', 'memo'];

route(
  'POST',
  '/api/students/bulk',
  async ({ db, body }) => {
    const parsed = parseBulk(body.text);
    if (body.preview) return { ok: true, preview: true, ...parsed, total: parsed.rows.length, rows: parsed.rows.slice(0, 8) };
    if (!parsed.rows.length) fail(400, '등록할 학생이 없어요. 이름 칸을 확인해 주세요');
    const t = today();
    // 학생을 넣고, 바로 뒤에 그 학생의 과목별 날짜를 넣습니다 (MAX(id) = 방금 넣은 학생)
    const stmts = [];
    for (const r of parsed.rows) {
      stmts.push(db.prepare(`INSERT INTO students (${BULK_FIELDS.join(',')}) VALUES (${BULK_FIELDS.map(() => '?').join(',')})`).bind(...BULK_FIELDS.map((f) => (f === 'enrolled_date' ? r[f] || t : r[f] ?? null))));
      for (const [subj, d] of Object.entries(r.subjects || {}))
        stmts.push(db.prepare('INSERT OR REPLACE INTO student_subjects (student_id, subject, start_date, end_date) VALUES ((SELECT MAX(id) FROM students), ?, ?, ?)').bind(subj, d.start || null, d.end || null));
    }
    await db.batch(stmts);
    return { ok: true, added: parsed.rows.length, warnings: parsed.warnings };
  },
  OM
);

route(
  'PATCH',
  '/api/students/:id',
  async ({ db, body, params }) => {
    const cur = await q.first(db, 'SELECT * FROM students WHERE id = ?', Number(params.id));
    if (!cur) fail(404, '학생을 찾을 수 없어요');
    const v = studentValues(body, cur);
    await q.run(db, `UPDATE students SET ${STUDENT_FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, ...STUDENT_FIELDS.map((f) => v[f] ?? null), cur.id);
    return { ok: true };
  },
  OM
);

// 학생 사진 (원장, 또는 그 학생을 맡은 강사)
route('PUT', '/api/students/:id/photo', async ({ db, user, body, params }) => {
  const id = Number(params.id);
  await mustSeeStudent(db, user, id);
  const data = String(body.data || '');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) fail(400, '사진 파일(jpg, png)만 올릴 수 있어요');
  if (data.length > PHOTO_MAX) fail(400, '사진이 너무 커요. 다른 사진으로 해 주세요');
  const v = Date.now();
  await q.run(db, 'UPDATE students SET photo = ?, photo_v = ? WHERE id = ?', data, v, id);
  return { ok: true, photo_v: v };
});
route('DELETE', '/api/students/:id/photo', async ({ db, user, params }) => {
  const id = Number(params.id);
  await mustSeeStudent(db, user, id);
  await q.run(db, 'UPDATE students SET photo = NULL, photo_v = NULL WHERE id = ?', id);
  return { ok: true };
});
// 학생 기록 완전히 삭제 (원장만). 되돌릴 수 없어요.
// 교재 재고 숫자가 틀어지지 않도록 교재 배부 기록은 이름 없이(학생 0번) 남겨요.
route('DELETE', '/api/students/:id', async ({ db, params, body }) => {
  const id = Number(params.id);
  const s = await q.first(db, 'SELECT id, name FROM students WHERE id = ?', id);
  if (!s) fail(404, '학생을 찾을 수 없어요');
  if (String((body && body.confirm_name) || '').replace(/\s/g, '') !== String(s.name).replace(/\s/g, '')) fail(400, '확인용 이름이 학생 이름과 달라요');
  const del = (table) => db.prepare(`DELETE FROM ${table} WHERE student_id = ?`).bind(id);
  const stmts = [
    db.prepare('DELETE FROM class_log_notes WHERE student_id = ?').bind(id),
    ...['enrollments', 'attendance', 'feedbacks', 'messages', 'consultations', 'risk_flags', 'student_discounts', 'student_subjects', 'bills', 'word_tests', 'payments', 'hw_checks', 'makeup_students', 'online_checks', 'monthly_reports', 'recordings'].map(del),
    db.prepare('UPDATE book_deliveries SET student_id = 0, memo = NULL WHERE student_id = ?').bind(id),
    db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE student_id = ?)').bind(id),
    db.prepare('DELETE FROM users WHERE student_id = ? AND role = ?').bind(id, 'student'),
    db.prepare('DELETE FROM students WHERE id = ?').bind(id),
  ];
  await db.batch(stmts);
  return { ok: true };
}, OWNER);
route('GET', '/api/student-photos/:id', async ({ db, user, params }) => {
  const id = Number(params.id);
  if (!(await canSeeStudent(db, user, id))) {
    // 형제·자매 사진은 볼 수 있게 합니다 (내 학생의 형제일 때)
    const view = await viewOf(db, user);
    const sib = view.siblings && (await q.first(db, `SELECT 1 AS ok FROM students a JOIN students b ON a.family_id = b.family_id WHERE a.id = ? AND b.id IN (${MY_STUDENTS})`, id, user.id));
    if (!sib) fail(403, '볼 수 없는 사진이에요');
  }
  const r = await q.first(db, 'SELECT photo FROM students WHERE id = ?', id);
  if (!r || !r.photo) fail(404, '사진이 없어요');
  return photoResponse(r.photo);
});

// 형제·자매 연결 (원장)
route('POST', '/api/students/:id/siblings', async ({ db, body, params }) => {
  const a = await q.first(db, 'SELECT id, family_id FROM students WHERE id = ?', Number(params.id));
  const b = await q.first(db, 'SELECT id, family_id FROM students WHERE id = ?', Number(body.sibling_id));
  if (!a || !b) fail(404, '학생을 찾을 수 없어요');
  if (a.id === b.id) fail(400, '같은 학생이에요');
  const fam = a.family_id || b.family_id || Math.min(a.id, b.id);
  // 두 가족을 하나로 합칩니다
  const stmts = [db.prepare('UPDATE students SET family_id = ? WHERE id IN (?, ?)').bind(fam, a.id, b.id)];
  for (const old of [a.family_id, b.family_id]) if (old && old !== fam) stmts.push(db.prepare('UPDATE students SET family_id = ? WHERE family_id = ?').bind(fam, old));
  await db.batch(stmts);
  return { ok: true };
}, OM);

route('DELETE', '/api/students/:id/siblings/:other', async ({ db, params }) => {
  const other = await q.first(db, 'SELECT id, family_id FROM students WHERE id = ?', Number(params.other));
  if (!other || !other.family_id) return { ok: true };
  await q.run(db, 'UPDATE students SET family_id = NULL WHERE id = ?', other.id);
  // 한 명만 남으면 가족 표시도 지웁니다
  const left = await q.all(db, 'SELECT id FROM students WHERE family_id = ?', other.family_id);
  if (left.length === 1) await q.run(db, 'UPDATE students SET family_id = NULL WHERE id = ?', left[0].id);
  return { ok: true };
}, OM);

// 학생별 할인 체크 (원장)
route('PUT', '/api/students/:id/discounts', async ({ db, body, params }) => {
  const id = Number(params.id);
  if (!(await q.first(db, 'SELECT id FROM students WHERE id = ?', id))) fail(404, '학생을 찾을 수 없어요');
  const valid = new Set(discountItems(await getSettings(db)).map((i) => i.id));
  const ids = [...new Set((body.item_ids || []).map(String))].filter((x) => valid.has(x));
  await db.batch([db.prepare("DELETE FROM student_discounts WHERE student_id = ? AND item_id NOT LIKE 'x%'").bind(id), ...ids.map((x) => db.prepare('INSERT INTO student_discounts (student_id, item_id) VALUES (?, ?)').bind(id, x))]);
  return { ok: true };
}, OWNER);

// 과목별 등록일·퇴원일 (원장·감독). 퇴원하면서 그 과목 반에서 빼기도 할 수 있어요.
route('PUT', '/api/students/:id/subjects', async ({ db, body, params }) => {
  const id = Number(params.id);
  if (!(await q.first(db, 'SELECT id FROM students WHERE id = ?', id))) fail(404, '학생을 찾을 수 없어요');
  if (!SUBJECTS.includes(body.subject)) fail(400, '과목을 골라 주세요');
  const start = isDate(body.start_date) ? body.start_date : null;
  const end = isDate(body.end_date) ? body.end_date : null;
  if (start && end && end < start) fail(400, '퇴원일이 등록일보다 빨라요');
  const stmts = [
    !start && !end
      ? db.prepare('DELETE FROM student_subjects WHERE student_id = ? AND subject = ?').bind(id, body.subject)
      : db.prepare(`INSERT INTO student_subjects (student_id, subject, start_date, end_date) VALUES (?, ?, ?, ?)
                    ON CONFLICT (student_id, subject) DO UPDATE SET start_date = excluded.start_date, end_date = excluded.end_date`).bind(id, body.subject, start, end),
  ];
  if (end && body.remove_from_courses) stmts.push(db.prepare('DELETE FROM enrollments WHERE student_id = ? AND course_id IN (SELECT id FROM courses WHERE subject = ?)').bind(id, body.subject));
  await db.batch(stmts);
  return { ok: true };
}, OM);

// 학생별 수강료 (원장) — 비우면 반 기본 금액을 씁니다
route('PATCH', '/api/enrollments', async ({ db, body }) => {
  const e = await q.first(db, 'SELECT * FROM enrollments WHERE course_id = ? AND student_id = ?', Number(body.course_id), Number(body.student_id));
  if (!e) fail(404, '수강 정보를 찾을 수 없어요');
  const fee = body.fee === '' || body.fee == null ? null : money(body.fee);
  await q.run(db, 'UPDATE enrollments SET fee = ? WHERE course_id = ? AND student_id = ?', fee, e.course_id, e.student_id);
  return { ok: true };
}, OWNER);

// 교재 배부
route('POST', '/api/students/:id/books', async ({ db, user, body, params }) => {
  const id = Number(params.id);
  await mustSeeStudent(db, user, id);
  if (!(await viewOf(db, user)).books) fail(403, '교재 배부 내역을 쓸 권한이 없어요');
  const qty = Math.max(1, Math.min(99, Number(body.qty) || 1));
  const bk = body.book_id ? await q.first(db, 'SELECT * FROM books WHERE id = ?', Number(body.book_id)) : null;
  if (body.book_id && !bk) fail(404, '교재를 찾을 수 없어요');
  const r = await q.run(
    db,
    'INSERT INTO book_deliveries (student_id, book_id, date, title, subject, qty, price, memo, given_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    bk ? bk.id : null,
    isDate(body.date) ? body.date : today(),
    bk ? bk.name : need(body.title, '교재 이름'),
    SUBJECTS.includes(body.subject) ? body.subject : bk ? bk.subject : null,
    qty,
    body.price === '' || body.price == null ? (bk ? bk.sale_price ?? bk.list_price ?? null : null) : money(body.price),
    clean(body.memo),
    user.id
  );
  return { ok: true, id: r.meta.last_row_id };
});
route('PUT', '/api/students/:id/extras', async ({ db, body, params }) => {
  const id = Number(params.id);
  if (!(await q.first(db, 'SELECT id FROM students WHERE id = ?', id))) fail(404, '학생을 찾을 수 없어요');
  const valid = new Set(extraItems(await getSettings(db)).map((i) => i.id));
  const ids = [...new Set((body.item_ids || []).map(String))].filter((x) => valid.has(x));
  if (ids.length) {
    const st = await q.first(db, 'SELECT grade, school FROM students WHERE id = ?', id);
    const cs = await q.all(db, 'SELECT c.name, c.subject, c.active FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ?', id);
    if (!elemMath(st, cs)) fail(400, '사고력수학 같은 추가 수업은 초등부 수학을 듣는 학생만 넣을 수 있어요');
  }
  await db.batch([db.prepare("DELETE FROM student_discounts WHERE student_id = ? AND item_id LIKE 'x%'").bind(id), ...ids.map((x) => db.prepare('INSERT INTO student_discounts (student_id, item_id) VALUES (?, ?)').bind(id, x))]);
  return { ok: true };
}, OWNER);

// 과목별 등록일·퇴원일 (원장·감독). 퇴원하면서 그 과목 반에서 빼기도 할 수 있어요.
route('PUT', '/api/students/:id/subjects', async ({ db, body, params }) => {
  const id = Number(params.id);
  if (!(await q.first(db, 'SELECT id FROM students WHERE id = ?', id))) fail(404, '학생을 찾을 수 없어요');
  if (!SUBJECTS.includes(body.subject)) fail(400, '과목을 골라 주세요');
  const start = isDate(body.start_date) ? body.start_date : null;
  const end = isDate(body.end_date) ? body.end_date : null;
  if (start && end && end < start) fail(400, '퇴원일이 등록일보다 빨라요');
  const stmts = [
    !start && !end
      ? db.prepare('DELETE FROM student_subjects WHERE student_id = ? AND subject = ?').bind(id, body.subject)
      : db.prepare(`INSERT INTO student_subjects (student_id, subject, start_date, end_date) VALUES (?, ?, ?, ?)
                    ON CONFLICT (student_id, subject) DO UPDATE SET start_date = excluded.start_date, end_date = excluded.end_date`).bind(id, body.subject, start, end),
  ];
  if (end && body.remove_from_courses) stmts.push(db.prepare('DELETE FROM enrollments WHERE student_id = ? AND course_id IN (SELECT id FROM courses WHERE subject = ?)').bind(id, body.subject));
  await db.batch(stmts);
  return { ok: true };
}, OM);

// 학생별 수강료 (원장) — 비우면 반 기본 금액을 씁니다
route('PATCH', '/api/enrollments', async ({ db, body }) => {
  const e = await q.first(db, 'SELECT * FROM enrollments WHERE course_id = ? AND student_id = ?', Number(body.course_id), Number(body.student_id));
  if (!e) fail(404, '수강 정보를 찾을 수 없어요');
  const fee = body.fee === '' || body.fee == null ? null : money(body.fee);
  await q.run(db, 'UPDATE enrollments SET fee = ? WHERE course_id = ? AND student_id = ?', fee, e.course_id, e.student_id);
  return { ok: true };
}, OWNER);

// 교재 배부
route('POST', '/api/students/:id/books', async ({ db, user, body, params }) => {
  const id = Number(params.id);
  await mustSeeStudent(db, user, id);
  if (!(await viewOf(db, user)).books) fail(403, '교재 배부 내역을 쓸 권한이 없어요');
  const qty = Math.max(1, Math.min(99, Number(body.qty) || 1));
  const bk = body.book_id ? await q.first(db, 'SELECT * FROM books WHERE id = ?', Number(body.book_id)) : null;
  if (body.book_id && !bk) fail(404, '교재를 찾을 수 없어요');
  const r = await q.run(
    db,
    'INSERT INTO book_deliveries (student_id, book_id, date, title, subject, qty, price, memo, given_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    bk ? bk.id : null,
    isDate(body.date) ? body.date : today(),
    bk ? bk.name : need(body.title, '교재 이름'),
    SUBJECTS.includes(body.subject) ? body.subject : bk ? bk.subject : null,
    qty,
    body.price === '' || body.price == null ? (bk ? bk.sale_price ?? bk.list_price ?? null : null) : money(body.price),
    clean(body.memo),
    user.id
  );
  return { ok: true, id: r.meta.last_row_id };
});
route('DELETE', '/api/deliveries/:id', async ({ db, user, params }) => {
  const b = await q.first(db, 'SELECT * FROM book_deliveries WHERE id = ?', Number(params.id));
  if (!b) fail(404, '기록을 찾을 수 없어요');
  if (user.role !== 'owner' && b.given_by !== user.id) fail(403, '내가 쓴 기록만 지울 수 있어요');
  await q.run(db, 'DELETE FROM book_deliveries WHERE id = ?', b.id);
  return { ok: true };
});

// 수납 (원장만 기록) — 강사는 설정에서 허락한 경우 보기만
route('POST', '/api/students/:id/payments', async ({ db, user, body, params }) => {
  const id = Number(params.id);
  if (!(await q.first(db, 'SELECT id FROM students WHERE id = ?', id))) fail(404, '학생을 찾을 수 없어요');
  const kind = body.kind === '교재비' ? '교재비' : '교육비';
  const month = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : null;
  if (kind === '교육비' && !month) fail(400, '몇 월 교육비인지 골라 주세요');
  const amount = money(body.amount);
  if (!amount) fail(400, '금액을 입력해 주세요');
  const PAY_METHODS = ['계좌', '영주사랑 모바일', '영주사랑 상품권', '신용카드', '현금', '카드', '계좌이체', '지역화폐', '기타'];
  const picked = (Array.isArray(body.methods) ? body.methods : [body.method]).map((x) => String(x || '').trim()).filter((x) => PAY_METHODS.includes(x));
  const method = [...new Set(picked)].join(', ') || '기타';
  const r = await q.run(db, 'INSERT INTO payments (student_id, kind, month, amount, paid_date, method, memo, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, kind, month, amount, isDate(body.paid_date) ? body.paid_date : today(), method, clean(body.memo), user.id);
  return { ok: true, id: r.meta.last_row_id };
}, OWNER);
route('DELETE', '/api/payments/:id', async ({ db, params }) => {
  await q.run(db, 'DELETE FROM payments WHERE id = ?', Number(params.id));
  return { ok: true };
}, OWNER);



// ───────── 단체·개별 문자 (원장·감독) ─────────
// target: selected(고른 학생) / course(반) / school(학교) / all(재원생 전체)
// to: student(학생) / parent(학부모) / both(둘 다)
route('POST', '/api/messages/bulk', async ({ db, env, user, body }) => {
  const target = ['selected', 'course', 'school', 'all'].includes(body.target) ? body.target : fail(400, '보낼 대상을 골라 주세요');
  const to = ['student', 'parent', 'both'].includes(body.to) ? body.to : fail(400, '받는 사람을 골라 주세요');
  const text = String(body.text || '').trim();
  if (!body.preview && !text) fail(400, '보낼 내용을 적어 주세요');
  if (text.length > 1500) fail(400, '문자 내용이 너무 길어요 (1500자까지)');
  let rows;
  const cols = 'SELECT s.id, s.name, s.school, s.grade, s.student_phone, s.father_phone, s.mother_phone, s.sms_target FROM students s';
  if (target === 'selected') {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean).slice(0, 1000);
    if (!ids.length) fail(400, '학생을 먼저 골라 주세요');
    rows = await q.all(db, `${cols} WHERE s.id IN (${ids.map(() => '?').join(',')})`, ...ids);
  } else if (target === 'course') {
    rows = await q.all(db, `${cols} JOIN enrollments e ON e.student_id = s.id WHERE e.course_id = ? AND s.status = '재원'`, Number(body.course_id) || 0);
  } else if (target === 'school') {
    if (!clean(body.school)) fail(400, '학교를 골라 주세요');
    rows = await q.all(db, `${cols} WHERE s.school = ? AND s.status = '재원'${clean(body.grade) ? ' AND s.grade = ?' : ''}`, clean(body.school), ...(clean(body.grade) ? [clean(body.grade)] : []));
  } else rows = await q.all(db, `${cols} WHERE s.status = '재원'`);
  const settings = await getSettings(db);
  const kind = target === 'selected' && rows.length === 1 ? (to === 'student' ? '학생 문자' : '학부모 문자') : '단체 문자';
  const msgs = [];
  let noPhone = 0;
  for (const st of rows) {
    const nums = [];
    if (to !== 'parent') { if (st.student_phone) nums.push(st.student_phone); }
    if (to !== 'student') nums.push(...recipients(st));
    const uniq = [...new Set(nums.filter(Boolean))];
    if (!uniq.length) { noPhone++; continue; }
    const t = fillTemplate(text, { 학생: st.name, 학원: settings.academy_name, 학교: st.school || '', 학년: st.grade || '' });
    for (const n of uniq) msgs.push({ kind, student_id: st.id, to: n, text: t });
  }
  const out = { students: rows.length, messages: msgs.length, no_phone: noPhone, names: rows.slice(0, 30).map((r) => r.name), send_mode: settings.send_mode };
  if (body.preview) return { ...out, sample: msgs[0] ? msgs[0].text : fillTemplate(text, { 학생: '홍길동', 학원: settings.academy_name }) };
  if (!msgs.length) fail(400, '보낼 수 있는 번호가 없어요');
  const results = [];
  for (let i = 0; i < msgs.length; i += 40) results.push(...(await sendMessages(env, db, settings, user.id, msgs.slice(i, i + 40))));
  return { ...out, ok: true, sent: results.filter((r) => r.status !== '실패').length, failed: results.filter((r) => r.status === '실패').length };
}, OM);

// ───────── 원장 전용: 매출·비용·선생님별 수익률 (보안 영역) ─────────
// 지키는 겹:
//  1) 원장 계정 로그인  2) 원장님이 등록한 기기에서만  3) 매출 비밀번호(PIN) — 15분 뒤 자동 잠금
//  4) PIN 5번 틀리면 30분 잠금  5) 등록 안 된 기기에서 들어오면 기록하고 원장님께 알림(대시보드 + 문자)
const FIN_MIN = 15;
async function sha256(text) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const secGet = async (db, k) => (await q.first(db, 'SELECT v FROM finance_secure WHERE k = ?', k))?.v ?? null;
const secSet = (db, k, v) => q.run(db, 'INSERT INTO finance_secure (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, v == null ? null : String(v));
function reqInfo(request) {
  return { ip: request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '', ua: (request.headers.get('user-agent') || '').slice(0, 300) };
}
function deviceName(ua) {
  const os = /iPhone/.test(ua) ? '아이폰' : /iPad/.test(ua) ? '아이패드' : /Android/.test(ua) ? '안드로이드' : /Windows/.test(ua) ? '윈도우 PC' : /Mac/.test(ua) ? '맥' : '알 수 없는 기기';
  const br = /Edg\//.test(ua) ? '엣지' : /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /CriOS|Chrome\//.test(ua) ? '크롬' : /Safari\//.test(ua) ? '사파리' : '';
  return `${os}${br ? ' · ' + br : ''}`;
}
async function securityAlert(db, env, request, user, kind, detail, devTok) {
  const { ip, ua } = reqInfo(request);
  const hint = devTok ? (await sha256(devTok)).slice(0, 8) : 'none';
  // 같은 기기·같은 일은 1시간에 한 번만 알려요 (기록은 매번 남겨요)
  const recent = await q.first(db, `SELECT id FROM security_events WHERE kind = ? AND device_hint = ? AND created_at > datetime('now', '-1 hour')`, kind, hint);
  await q.run(db, 'INSERT INTO security_events (kind, detail, ip, user_agent, device_hint, user_id) VALUES (?, ?, ?, ?, ?, ?)', kind, detail, ip, ua, hint, user ? user.id : null);
  if (recent) return;
  await notifySafe(env, db, await ownerIds(db), { title: `🚨 보안 알림: ${kind}`, body: `${deviceName(ua)}${ip ? ` · IP ${ip}` : ''} · 본인이 아니면 비밀번호를 바꿔 주세요`, url: '/app#/', dedupe: `sec|${Date.now()}` });
  const phone = await secGet(db, 'alert_phone');
  if (!phone) return;
  const settings = await getSettings(db);
  const when = new Date(Date.now() + 9 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');
  await sendMessages(env, db, settings, null, [{ kind: '보안 알림', to: phone, text: `[${settings.academy_name} 보안] ${kind}\n${when} · ${deviceName(ua)}${ip ? ` · IP ${ip}` : ''}\n본인이 아니면 바로 비밀번호를 바꿔 주세요.` }]);
}
async function trustedDevice(db, user, request) {
  const tok = request.headers.get('x-device') || '';
  if (!/^[a-f0-9]{64}$/.test(tok)) return { tok: '', dev: null };
  const dev = await q.first(db, 'SELECT * FROM trusted_devices WHERE token_hash = ? AND user_id = ?', await sha256(tok), user.id);
  return { tok, dev };
}
async function mustFinance(ctx) {
  const { db, env, user, request } = ctx;
  if (user.role !== 'owner') {
    await securityAlert(db, env, request, user, '원장이 아닌 계정이 매출 화면에 접근 시도', user.name, request.headers.get('x-device'));
    fail(403, '원장님만 볼 수 있어요');
  }
  const { tok, dev } = await trustedDevice(db, user, request);
  if (!dev) {
    await securityAlert(db, env, request, user, '등록 안 된 기기에서 매출 화면 접근 시도', '', tok);
    fail(403, '등록된 기기에서만 볼 수 있어요');
  }
  const ft = request.headers.get('x-finance') || '';
  const fs = /^[a-f0-9]{64}$/.test(ft) ? await q.first(db, `SELECT * FROM finance_sessions WHERE token_hash = ? AND user_id = ? AND device_id = ? AND expires_at > datetime('now')`, await sha256(ft), user.id, dev.id) : null;
  if (!fs) fail(428, '매출 비밀번호를 다시 넣어 주세요 (15분이 지나면 자동으로 잠겨요)');
  return dev;
}
async function pinLocked(db) {
  const until = await secGet(db, 'lock_until');
  return until && until > new Date().toISOString() ? until : null;
}
async function checkPin(ctx, pin) {
  const { db, env, user, request } = ctx;
  const locked = await pinLocked(db);
  if (locked) fail(423, `비밀번호를 여러 번 틀려서 잠겨 있어요. ${new Date(new Date(locked).getTime() + 9 * 3600e3).toISOString().slice(11, 16)} 이후에 다시 해 주세요`);
  const hash = await secGet(db, 'pin_hash');
  if (hash && (await verifyPassword(String(pin || ''), hash))) { await secSet(db, 'fails', 0); return true; }
  const fails = Number((await secGet(db, 'fails')) || 0) + 1;
  await secSet(db, 'fails', fails);
  if (fails >= 5) {
    await secSet(db, 'lock_until', new Date(Date.now() + 30 * 60e3).toISOString());
    await secSet(db, 'fails', 0);
    await securityAlert(db, env, request, user, '매출 비밀번호 5번 틀려서 30분 잠금', '', request.headers.get('x-device'));
    fail(423, '매출 비밀번호를 5번 틀려서 30분 동안 잠겼어요');
  }
  fail(400, `매출 비밀번호가 맞지 않아요 (${fails}/5)`);
}
const validPin = (p) => /^\d{6}$/.test(String(p || ''));

route('GET', '/api/finance/status', async ({ db, env, user, request }) => {
  if (user.role !== 'owner') return { owner: false };
  const { tok, dev } = await trustedDevice(db, user, request);
  const count = (await q.first(db, 'SELECT COUNT(*) AS n FROM trusted_devices WHERE user_id = ?', user.id)).n;
  if (!dev && count) await securityAlert(db, env, request, user, '등록 안 된 기기에서 매출 화면을 열었어요', '', tok);
  return { owner: true, pin_set: !!(await secGet(db, 'pin_hash')), device_ok: !!dev, device_name: dev ? dev.name : null, devices: count, locked: await pinLocked(db), alert_phone_set: !!(await secGet(db, 'alert_phone')), suggest_name: deviceName(reqInfo(request).ua) };
});
// 이 기기 등록: 원장 로그인 비밀번호 + 매출 비밀번호(처음이면 새로 정해요). 등록되면 알림을 보내요.
route('POST', '/api/finance/devices', async (ctx) => {
  const { db, env, user, request, body } = ctx;
  const tok = request.headers.get('x-device') || '';
  if (!/^[a-f0-9]{64}$/.test(tok)) fail(400, '이 기기 정보를 읽지 못했어요. 새로고침 후 다시 해 주세요');
  const me = await q.first(db, 'SELECT password_hash FROM users WHERE id = ?', user.id);
  if (!(await verifyPassword(String(body.password || ''), me.password_hash))) {
    await securityAlert(db, env, request, user, '기기 등록 중 로그인 비밀번호 틀림', '', tok);
    fail(400, '로그인 비밀번호가 맞지 않아요');
  }
  const firstTime = !(await secGet(db, 'pin_hash'));
  if (firstTime) {
    if (!validPin(body.pin)) fail(400, '매출 비밀번호는 숫자 6자리로 정해 주세요');
    if (/^(\d)\1{5}$/.test(body.pin) || ['123456', '654321', '012345'].includes(body.pin)) fail(400, '너무 쉬운 번호예요. 다른 6자리로 정해 주세요');
    await secSet(db, 'pin_hash', await hashPassword(body.pin));
  } else await checkPin(ctx, body.pin);
  const th = await sha256(tok);
  const name = clean(body.name) || deviceName(reqInfo(request).ua);
  await q.run(db, `INSERT INTO trusted_devices (user_id, name, token_hash, user_agent) VALUES (?, ?, ?, ?) ON CONFLICT (token_hash) DO UPDATE SET name = excluded.name`, user.id, name.slice(0, 40), th, reqInfo(request).ua);
  if (clean(body.alert_phone)) await secSet(db, 'alert_phone', clean(body.alert_phone).replace(/[^\d]/g, ''));
  const count = (await q.first(db, 'SELECT COUNT(*) AS n FROM trusted_devices WHERE user_id = ?', user.id)).n;
  if (count > 1) await securityAlert(db, env, request, user, `새 기기가 매출 화면에 등록됐어요 (${name})`, '', tok);
  return { ok: true, first_time: firstTime };
}, OWNER);
// 잠금 풀기 → 15분짜리 열쇠
route('POST', '/api/finance/unlock', async (ctx) => {
  const { db, env, user, request, body } = ctx;
  const { tok, dev } = await trustedDevice(db, user, request);
  if (!dev) { await securityAlert(db, env, request, user, '등록 안 된 기기에서 매출 비밀번호 입력 시도', '', tok); fail(403, '등록된 기기에서만 열 수 있어요'); }
  await checkPin(ctx, body.pin);
  const ft = newToken();
  await q.run(db, `DELETE FROM finance_sessions WHERE expires_at < datetime('now') OR user_id = ?`, user.id);
  await q.run(db, `INSERT INTO finance_sessions (token_hash, user_id, device_id, expires_at) VALUES (?, ?, ?, datetime('now', '+${FIN_MIN} minutes'))`, await sha256(ft), user.id, dev.id);
  await q.run(db, `UPDATE trusted_devices SET last_used = datetime('now') WHERE id = ?`, dev.id);
  return { ok: true, token: ft, minutes: FIN_MIN };
}, OWNER);
route('POST', '/api/finance/lock', async ({ db, user }) => {
  await q.run(db, 'DELETE FROM finance_sessions WHERE user_id = ?', user.id);
  return { ok: true };
}, OWNER);
// 원장님 대시보드에 띄울 보안 알림 (내용 없이 건수와 종류만)
route('GET', '/api/security/alerts', async ({ db }) => {
  const rows = await q.all(db, `SELECT id, kind, created_at, user_agent, ip FROM security_events WHERE seen = 0 ORDER BY id DESC LIMIT 20`);
  return { count: rows.length, events: rows.map((r) => ({ id: r.id, kind: r.kind, created_at: r.created_at, device: deviceName(r.user_agent || ''), ip: r.ip })) };
}, OWNER);
route('POST', '/api/security/alerts/seen', async ({ db }) => {
  await q.run(db, 'UPDATE security_events SET seen = 1 WHERE seen = 0');
  return { ok: true };
}, OWNER);

route('GET', '/api/finance/security', async (ctx) => {
  await mustFinance(ctx);
  const { db, user } = ctx;
  return {
    devices: await q.all(db, 'SELECT id, name, created_at, last_used FROM trusted_devices WHERE user_id = ? ORDER BY id', user.id),
    events: (await q.all(db, 'SELECT id, kind, ip, user_agent, created_at, seen FROM security_events ORDER BY id DESC LIMIT 100')).map((r) => ({ ...r, device: deviceName(r.user_agent || '') })),
    alert_phone: await secGet(db, 'alert_phone'),
  };
});
route('DELETE', '/api/finance/devices/:id', async (ctx) => {
  const dev = await mustFinance(ctx);
  const id = Number(ctx.params.id);
  if (id === dev.id) fail(400, '지금 쓰는 기기는 지울 수 없어요. 다른 등록 기기에서 지워 주세요');
  await q.run(ctx.db, 'DELETE FROM trusted_devices WHERE id = ? AND user_id = ?', id, ctx.user.id);
  await q.run(ctx.db, 'DELETE FROM finance_sessions WHERE device_id = ?', id);
  return { ok: true };
});
route('PUT', '/api/finance/security', async (ctx) => {
  await mustFinance(ctx);
  const { db, body } = ctx;
  if ('alert_phone' in body) await secSet(db, 'alert_phone', String(body.alert_phone || '').replace(/[^\d]/g, '') || null);
  if (body.new_pin) {
    if (!validPin(body.new_pin)) fail(400, '매출 비밀번호는 숫자 6자리예요');
    await checkPin(ctx, body.old_pin);
    await secSet(db, 'pin_hash', await hashPassword(body.new_pin));
  }
  return { ok: true };
});

// 비용
const EXPENSE_CATS = ['강사 급여', '강사 수당', '임대료', '관리비·공과금', '교재 구입', '광고·홍보', '차량', '간식·소모품', '세금·보험', '기타'];
route('POST', '/api/finance/expenses', async (ctx) => {
  await mustFinance(ctx);
  const { db, body } = ctx;
  const month = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : fail(400, '몇 월 비용인지 골라 주세요');
  const amount = Number(String(body.amount ?? '').replace(/[^\d]/g, ''));
  if (!amount) fail(400, '금액을 적어 주세요');
  const cat = EXPENSE_CATS.includes(body.category) ? body.category : '기타';
  const r = await q.run(db, 'INSERT INTO expenses (month, category, amount, teacher_id, memo) VALUES (?, ?, ?, ?, ?)', month, cat, amount, Number(body.teacher_id) || null, clean(body.memo));
  return { ok: true, id: r.meta.last_row_id };
});
route('DELETE', '/api/finance/expenses/:id', async (ctx) => {
  await mustFinance(ctx);
  await q.run(ctx.db, 'DELETE FROM expenses WHERE id = ?', Number(ctx.params.id));
  return { ok: true };
});
// 지난달 비용 그대로 가져오기 (월세·급여처럼 매달 같은 것)
route('POST', '/api/finance/expenses/copy', async (ctx) => {
  await mustFinance(ctx);
  const { db, body } = ctx;
  const month = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : fail(400, '달을 골라 주세요');
  const [y, m] = month.split('-').map(Number);
  const prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
  const rows = await q.all(db, 'SELECT * FROM expenses WHERE month = ?', prev);
  if (!rows.length) fail(400, '지난달 비용이 없어요');
  await db.batch(rows.map((r) => db.prepare('INSERT INTO expenses (month, category, amount, teacher_id, memo) VALUES (?, ?, ?, ?, ?)').bind(month, r.category, r.amount, r.teacher_id, r.memo)));
  return { ok: true, count: rows.length };
});

// 월 요약: 교육비(청구·수납), 교재(배부·수납), 비용, 선생님별 매출·비용·순이익
route('GET', '/api/finance/summary', async (ctx) => {
  await mustFinance(ctx);
  const { db, query } = ctx;
  const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : today().slice(0, 7);
  const ym = `${month}%`;
  const teachers = await q.all(db, `SELECT id, name, photo_v, staff_role, role FROM users WHERE role IN ('owner', 'teacher') ORDER BY role = 'owner' DESC, active DESC, name`);
  // 학생별 반 수강료 (반별 담당 선생님에게 나눠 담아요)
  const enr = await q.all(db, `SELECT e.student_id, c.id AS course_id, c.name AS course_name, c.subject, c.teacher_id, IFNULL(e.fee, c.fee) AS fee
    FROM enrollments e JOIN courses c ON c.id = e.course_id JOIN students s ON s.id = e.student_id WHERE c.active = 1 AND s.status = '재원'`);
  const disc = await discountTotals(db);
  const paid = new Map((await q.all(db, `SELECT student_id, SUM(amount) AS a FROM payments WHERE kind = '교육비' AND month = ? GROUP BY student_id`, month)).map((r) => [r.student_id, r.a]));
  const byStudent = new Map();
  for (const e of enr) { if (!byStudent.has(e.student_id)) byStudent.set(e.student_id, []); byStudent.get(e.student_id).push(e); }
  const T = new Map();
  const tget = (id) => { if (!T.has(id)) T.set(id, { teacher_id: id, billed: 0, received: 0, students: new Set(), courses: new Set(), cost: 0 }); return T.get(id); };
  let billedAll = 0;
  for (const [sid, list] of byStudent) {
    const gross = list.reduce((a, x) => a + (x.fee || 0), 0);
    const net = Math.max(0, gross - (disc.get(sid) || 0));
    const got = Math.min(paid.get(sid) || 0, net || (paid.get(sid) || 0));
    billedAll += net;
    for (const x of list) {
      const share = gross ? (x.fee || 0) / gross : 1 / list.length;
      const t = tget(x.teacher_id || 0);
      t.billed += net * share; t.received += got * share; t.students.add(sid); t.courses.add(x.course_id);
    }
  }
  const tuitionReceived = (await q.first(db, `SELECT IFNULL(SUM(amount), 0) AS a FROM payments WHERE kind = '교육비' AND month = ?`, month)).a;
  const bookGiven = await q.first(db, `SELECT IFNULL(SUM(IFNULL(price, 0) * qty), 0) AS a, IFNULL(SUM(qty), 0) AS n FROM book_deliveries WHERE date LIKE ?`, ym);
  const bookReceived = (await q.first(db, `SELECT IFNULL(SUM(amount), 0) AS a FROM payments WHERE kind = '교재비' AND paid_date LIKE ?`, ym)).a;
  const expenses = await q.all(db, `SELECT x.*, u.name AS teacher_name FROM expenses x LEFT JOIN users u ON u.id = x.teacher_id WHERE x.month = ? ORDER BY x.teacher_id IS NULL, x.category, x.id`, month);
  for (const x of expenses) if (x.teacher_id) tget(x.teacher_id).cost += x.amount;
  const totalCost = expenses.reduce((a, x) => a + x.amount, 0);
  const teacherCost = expenses.filter((x) => x.teacher_id).reduce((a, x) => a + x.amount, 0);
  const revenue = tuitionReceived + bookReceived;
  const tn = new Map(teachers.map((t) => [t.id, t]));
  const rows = [...T.values()].map((t) => {
    const received = Math.round(t.received), billed = Math.round(t.billed);
    const profit = received - t.cost;
    return { teacher_id: t.teacher_id || null, name: t.teacher_id ? (tn.get(t.teacher_id) || {}).name || '(지운 선생님)' : '담당 없음', photo_v: (tn.get(t.teacher_id) || {}).photo_v || null,
      courses: t.courses.size, students: t.students.size, billed, received, unpaid: Math.max(0, billed - received), cost: t.cost, profit,
      margin: received ? Math.round((profit / received) * 1000) / 10 : null, share: tuitionReceived ? Math.round((received / tuitionReceived) * 1000) / 10 : 0 };
  }).sort((a, b) => b.profit - a.profit);
  for (const t of teachers) if (!rows.some((r) => r.teacher_id === t.id) && expenses.some((x) => x.teacher_id === t.id)) {/* 비용만 있는 선생님은 위에서 이미 들어가요 */}
  // 최근 6개월 흐름
  const months = [];
  for (let i = 5; i >= 0; i--) { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 - i, 1)); months.push(d.toISOString().slice(0, 7)); }
  const trend = [];
  for (const mo of months) {
    const tu = (await q.first(db, `SELECT IFNULL(SUM(amount), 0) AS a FROM payments WHERE kind = '교육비' AND month = ?`, mo)).a;
    const bk = (await q.first(db, `SELECT IFNULL(SUM(amount), 0) AS a FROM payments WHERE kind = '교재비' AND paid_date LIKE ?`, `${mo}%`)).a;
    const co = (await q.first(db, `SELECT IFNULL(SUM(amount), 0) AS a FROM expenses WHERE month = ?`, mo)).a;
    trend.push({ month: mo, revenue: tu + bk, cost: co, profit: tu + bk - co });
  }
  return {
    month, categories: EXPENSE_CATS, teachers: teachers.map((t) => ({ id: t.id, name: t.role === 'owner' ? `${t.name} (원장)` : t.name })),
    totals: { tuition_billed: Math.round(billedAll), tuition_received: tuitionReceived, tuition_unpaid: Math.max(0, Math.round(billedAll) - tuitionReceived), book_given: bookGiven.a, book_qty: bookGiven.n, book_received: bookReceived, revenue, cost: totalCost, teacher_cost: teacherCost, common_cost: totalCost - teacherCost, profit: revenue - totalCost, margin: revenue ? Math.round(((revenue - totalCost) / revenue) * 1000) / 10 : null },
    by_teacher: rows, expenses, trend,
    course_count: await courseCounts(db, await getSettings(db)),
  };
});


// ───────── 수강 강좌 수 (초·중·고 × 국·영·수) ─────────
// 재원생이 듣는 (학생 × 반) 개수예요. LEDDI(레디)반·몬스터매스(월수)반처럼 원장님이 뺀 반은 세지 않아요.
const COUNT_LEVELS = ['유치', '초등', '중등', '고등'];
const COUNT_SUBJ = ['국어', '영어', '수학'];
function autoExcluded(c) {
  const n = String(c.name || '');
  // 내신분반: 기존 반에서 일지만 따로 쓰려고 나눈 반이라 강좌·수강생 수에 넣지 않아요
  return /^\s*[\[(]?\s*내신\s*분반/.test(n) || /le+d+i|레디|레띠/i.test(n) || (/몬스터\s*(매스|math)/i.test(n) && /월\s*[·,/]?\s*수/.test(n));
}
function countLevel(st, c) {
  const g = String(st.grade || '').trim(), sc = String(st.school || '').trim();
  if (/유치|^\d\s*세|어린이집|킨더|kinder/i.test(g) || /유치원|어린이집|킨더|kinder/i.test(sc)) return '유치';
  if (/^초|초\s?\d/.test(g) || /초(등학교)?$/.test(sc)) return '초등';
  if (/^중|중\s?\d/.test(g) || /중(학교)?$/.test(sc)) return '중등';
  if (/^고|고\s?\d/.test(g) || /고(등학교)?$/.test(sc)) return '고등';
  const n = String(c.name || '');
  if (/유치|키즈|kids|^K\d?/i.test(n)) return '유치';
  if (/초등|^E/i.test(n)) return '초등';
  if (/중등|^M/i.test(n)) return '중등';
  if (/고등|^H/i.test(n)) return '고등';
  return '미분류';
}
function countExcludeIds(settings, courses) {
  try {
    const a = JSON.parse(settings.count_exclude || 'null');
    if (Array.isArray(a)) return new Set(a.map(Number));
  } catch {}
  return new Set(courses.filter(autoExcluded).map((c) => c.id));
}
async function courseCounts(db, settings) {
  const courses = await q.all(db, `SELECT c.id, c.name, c.subject, (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = c.id AND s.status = '재원') AS n FROM courses c WHERE c.active = 1 ORDER BY c.name`);
  const ex = countExcludeIds(settings, courses);
  const rows = await q.all(db, `SELECT e.student_id, s.grade, s.school, c.id, c.name, c.subject, c.teacher_id, u.name AS teacher_name, u.role AS teacher_role, u.photo_v AS teacher_photo_v FROM enrollments e JOIN courses c ON c.id = e.course_id JOIN students s ON s.id = e.student_id LEFT JOIN users u ON u.id = c.teacher_id WHERE c.active = 1 AND s.status = '재원'`);
  const levels = [...COUNT_LEVELS, '미분류'], subjs = [...COUNT_SUBJ, '기타'];
  const T = new Map();
  const m = {}; const stu = {};
  for (const l of levels) { m[l] = Object.fromEntries(subjs.map((x) => [x, 0])); m[l].합계 = 0; stu[l] = new Set(); }
  const col = Object.fromEntries(subjs.map((x) => [x, 0]));
  const allStu = new Set();
  let total = 0;
  for (const r of rows) {
    if (ex.has(r.id)) continue;
    const l = countLevel(r, r), sj = COUNT_SUBJ.includes(r.subject) ? r.subject : '기타';
    m[l][sj]++; m[l].합계++; col[sj]++; total++; stu[l].add(r.student_id); allStu.add(r.student_id);
    const tk = r.teacher_id || 0;
    if (!T.has(tk)) T.set(tk, { teacher_id: r.teacher_id || null, name: r.teacher_id ? (r.teacher_role === 'owner' ? `${r.teacher_name} (원장)` : r.teacher_name || '(지운 선생님)') : '담당 없음', photo_v: r.teacher_photo_v || null, total: 0, levels: Object.fromEntries(levels.map((x) => [x, 0])), subjects: Object.fromEntries(subjs.map((x) => [x, 0])), courses: new Set(), stu: new Set() });
    const t = T.get(tk);
    t.total++; t.levels[l]++; t.subjects[sj]++; t.courses.add(r.id); t.stu.add(r.student_id);
  }
  const by_teacher = [...T.values()].map((t) => ({ teacher_id: t.teacher_id, name: t.name, photo_v: t.photo_v, total: t.total, levels: t.levels, subjects: t.subjects, courses: t.courses.size, students: t.stu.size })).sort((a, b) => b.total - a.total);
  const table = levels.filter((l) => l !== '미분류' || m[l].합계).map((l) => ({ level: l, ...m[l], students: stu[l].size }));
  return {
    subjects: subjs.filter((x) => x !== '기타' || col[x]), levels: table.map((x) => x.level), table, col, total, students: allStu.size, by_teacher,
    excluded: courses.filter((c) => ex.has(c.id)).map((c) => ({ id: c.id, name: c.name, n: c.n })),
    courses: courses.map((c) => ({ id: c.id, name: c.name, subject: c.subject, n: c.n, off: ex.has(c.id) })),
  };
}
route('PUT', '/api/course-count/exclude', async ({ db, body }) => {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((x) => x > 0);
  await q.run(db, `INSERT OR REPLACE INTO settings (key, value) VALUES ('count_exclude', ?)`, JSON.stringify(ids));
  return { ok: true, ...(await courseCounts(db, await getSettings(db))) };
}, OWNER);

// ───────── 선생님 시간표 (원장 전용): 선생님 × 요일 ─────────
route('GET', '/api/timetable', async ({ db }) => {
  const teachers = await q.all(db, `SELECT id, name, role, phone, photo_v, staff_role, employ_type FROM users WHERE role IN ('owner', 'teacher') AND active = 1 ORDER BY role = 'owner', name`);
  const courses = await q.all(db, `SELECT c.id, c.name, c.subject, c.teacher_id, c.days, c.times, c.start_time, c.end_time, c.room FROM courses c WHERE c.active = 1`);
  const enr = await q.all(db, `SELECT e.course_id, s.id, s.name, s.grade FROM enrollments e JOIN students s ON s.id = e.student_id JOIN courses c ON c.id = e.course_id WHERE c.active = 1 AND s.status = '재원' ORDER BY s.name`);
  const stuOf = new Map();
  for (const e of enr) { if (!stuOf.has(e.course_id)) stuOf.set(e.course_id, []); stuOf.get(e.course_id).push({ id: e.id, name: e.name, grade: e.grade }); }
  const rows = new Map();
  const rowOf = (t) => { const k = t ? t.id : 0; if (!rows.has(k)) rows.set(k, { teacher_id: t ? t.id : null, name: t ? t.name : '담당 없음', role: t ? t.role : null, phone: t ? t.phone : null, photo_v: t ? t.photo_v : null, manager: !!(t && t.staff_role === 'manager'), days: Object.fromEntries(WEEK.map((d) => [d, []])), stu: new Set(), seats: 0, courses: 0 }); return rows.get(k); };
  for (const t of teachers) rowOf(t);
  const tById = new Map(teachers.map((t) => [t.id, t]));
  for (const c of courses) {
    const t = c.teacher_id ? tById.get(c.teacher_id) : null;
    if (c.teacher_id && !t) continue; // 퇴사한 선생님 반은 빼요
    const r = rowOf(t);
    const st = stuOf.get(c.id) || [];
    r.courses++; r.seats += st.length; st.forEach((x) => r.stu.add(x.id));
    for (const d of String(c.days || '').split(',').map((x) => x.trim()).filter((x) => WEEK.includes(x))) {
      const tm = timeOn(c, d);
      r.days[d].push({ id: c.id, name: c.name, subject: c.subject, room: c.room, start: tm.start, end: tm.end, n: st.length, students: st });
    }
  }
  const out = [...rows.values()].filter((r) => r.teacher_id || r.courses).map((r) => {
    for (const d of WEEK) r.days[d].sort((a, b) => (a.start || '99').localeCompare(b.start || '99') || a.name.localeCompare(b.name));
    const { stu, ...x } = r;
    return { ...x, students: stu.size };
  });
  out.sort((a, b) => (a.teacher_id ? 0 : 1) - (b.teacher_id ? 0 : 1) || a.name.localeCompare(b.name));
  return { week: ['월', '화', '수', '목', '금', '토', '일'], today: weekdayOf(today()), rows: out };
}, OWNER);

// ───────── 보강 수업 ─────────
// 선생님이 날짜·시간·반·학생·사유를 정해 등록 → 원장·학생·학부모에게 문자 (늦은 시간이면 예약)
// 수업 뒤에 수업 내용·학생별 출석·성취도·메모를 적으면 학생 명부에 쌓여요.
const MK_QUIET = { start: '21:00', end: '08:00' }; // 이 시간에는 바로 보내지 말고 예약을 권해요
const isQuiet = (hhmm) => hhmm >= MK_QUIET.start || hhmm < MK_QUIET.end;
const MK_ATTEND = ['출석', '지각', '결석'];
function mkWhen(m) {
  return `${m.date.slice(5).replace('-', '/')}(${weekdayOf(m.date)}) ${m.start_time || ''}${m.end_time ? `~${m.end_time}` : ''}`.trim();
}
async function mkLoad(db, ids) {
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  const list = await q.all(db, `SELECT m.*, c.name AS course_name, c.subject, u.name AS teacher_name, u.photo_v AS teacher_photo_v FROM makeups m LEFT JOIN courses c ON c.id = m.course_id LEFT JOIN users u ON u.id = m.teacher_id WHERE m.id IN (${ph}) ORDER BY m.date DESC, m.start_time DESC`, ...ids);
  const stus = await q.all(db, `SELECT ms.*, s.name, s.grade, s.school FROM makeup_students ms JOIN students s ON s.id = ms.student_id WHERE ms.makeup_id IN (${ph}) ORDER BY s.name`, ...ids);
  const qs = await q.all(db, `SELECT id, ref_id, send_at, status, sent_at, msgs FROM sms_queue WHERE ref_type = 'makeup' AND ref_id IN (${ph}) ORDER BY id`, ...ids);
  const sent = await q.all(db, `SELECT ref_id, COUNT(*) AS n, MAX(created_at) AS at FROM messages WHERE ref_type = 'makeup' AND ref_id IN (${ph}) GROUP BY ref_id`, ...ids);
  const sentOf = new Map(sent.map((x) => [x.ref_id, x]));
  return list.map((m) => ({
    ...m, when: mkWhen(m),
    students: stus.filter((x) => x.makeup_id === m.id),
    queue: qs.filter((x) => x.ref_id === m.id).map((x) => ({ id: x.id, send_at: x.send_at, status: x.status, sent_at: x.sent_at, count: (() => { try { return JSON.parse(x.msgs).length; } catch { return 0; } })() })),
    sms_sent: sentOf.get(m.id) ? sentOf.get(m.id).n : 0,
  }));
}
async function mkMust(db, user, id) {
  const m = await q.first(db, 'SELECT * FROM makeups WHERE id = ?', id);
  if (!m) fail(404, '보강 수업을 찾을 수 없어요');
  if (user.role !== 'owner' && m.teacher_id !== user.id && m.created_by !== user.id) fail(403, '내가 맡은 보강 수업이 아니에요');
  return m;
}
async function mkMessages(db, settings, m, who, sids = null) {
  const c = m.course_id ? await q.first(db, 'SELECT name FROM courses WHERE id = ?', m.course_id) : null;
  const t = m.teacher_id ? await q.first(db, 'SELECT name FROM users WHERE id = ?', m.teacher_id) : null;
  const stus = sids ? (sids.length ? await q.all(db, `SELECT s.* FROM students s WHERE s.id IN (${sids.map(() => '?').join(',')}) ORDER BY s.name`, ...sids) : [])
    : await q.all(db, `SELECT s.* FROM makeup_students ms JOIN students s ON s.id = ms.student_id WHERE ms.makeup_id = ? ORDER BY s.name`, m.id);
  const msgs = [];
  const base = { 학원: settings.academy_name, 일시: mkWhen(m), 반: c ? c.name : '보강', 선생님: t ? t.name : '', 사유: m.reason || '' };
  for (const st of stus) {
    const text = fillTemplate(settings.tpl_makeup, { ...base, 학생: st.name });
    const nums = [];
    if (who.student && st.student_phone) nums.push(st.student_phone);
    if (who.parent) nums.push(...recipients(st));
    const ka = { key: 'makeup', vars: { ...base, 학생: st.name } };
    for (const n of [...new Set(nums.filter(Boolean))]) msgs.push({ kind: '보강 안내', student_id: st.id, to: n, text, ref_type: 'makeup', ref_id: m.id, ka });
  }
  if (who.owner) {
    const owner = await q.first(db, `SELECT phone FROM users WHERE role = 'owner' AND active = 1 AND IFNULL(phone, '') != '' ORDER BY id LIMIT 1`);
    if (owner) msgs.push({ kind: '보강 안내', student_id: null, to: owner.phone, text: `[${settings.academy_name} 보강 등록] ${base.선생님} 선생님\n${base.반} · ${base.일시}\n학생: ${stus.map((x) => x.name).join(', ')}\n사유: ${base.사유}`, ref_type: 'makeup', ref_id: m.id });
  }
  return { msgs, students: stus };
}
async function mkSaveStudents(db, user, id, ids) {
  ids = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((x) => x > 0))].slice(0, 60);
  if (!ids.length) fail(400, '보강 수업을 들을 학생을 골라 주세요');
  for (const sid of ids) await mustSeeStudent(db, user, sid);
  const keep = await q.all(db, 'SELECT student_id FROM makeup_students WHERE makeup_id = ?', id);
  const have = new Set(keep.map((x) => x.student_id));
  const stmts = [db.prepare(`DELETE FROM makeup_students WHERE makeup_id = ? AND student_id NOT IN (${ids.map(() => '?').join(',')})`).bind(id, ...ids)];
  for (const sid of ids) if (!have.has(sid)) stmts.push(db.prepare('INSERT INTO makeup_students (makeup_id, student_id) VALUES (?, ?)').bind(id, sid));
  await db.batch(stmts);
}
function mkFields(body) {
  const date = clean(body.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) fail(400, '보강 날짜를 골라 주세요');
  const start = isTime(body.start_time) ? body.start_time : null, end = isTime(body.end_time) ? body.end_time : null;
  if (!start) fail(400, '보강 시작 시간을 골라 주세요');
  if (end && end <= start) fail(400, '끝 시간이 시작 시간보다 빨라요');
  const reason = clean(body.reason);
  if (!reason) fail(400, '보강 사유를 적어 주세요');
  return { date, start, end, reason: reason.slice(0, 300) };
}
async function mkSend(env, db, user, settings, m, body) {
  const who = { owner: !!(body.notify && body.notify.owner), student: !!(body.notify && body.notify.student), parent: !!(body.notify && body.notify.parent) };
  if (!who.owner && !who.student && !who.parent) return { mode: 'none' };
  const { msgs } = await mkMessages(db, settings, m, who);
  if (!msgs.length) return { mode: 'none', no_phone: true };
  if (body.send === 'later') {
    const at = clean(body.send_at);
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(at || '')) fail(400, '문자 예약 시간을 골라 주세요');
    const now = nowKST();
    if (at <= `${now.date} ${now.time}`) fail(400, '예약 시간은 지금보다 뒤여야 해요');
    await q.run(db, `INSERT INTO sms_queue (send_at, msgs, ref_type, ref_id, created_by) VALUES (?, ?, 'makeup', ?, ?)`, at, JSON.stringify(msgs), m.id, user.id);
    return { mode: 'later', send_at: at, count: msgs.length };
  }
  const res = await sendMessages(env, db, settings, user.id, msgs);
  return { mode: 'now', count: msgs.length, sent: res.filter((r) => r.status !== '실패').length, failed: res.filter((r) => r.status === '실패').length, send_mode: settings.send_mode };
}
// 예약 문자 보내기 (30분마다 도는 알림에서 같이 처리)
async function runSmsQueue(env) {
  const db = env.DB;
  await ensureSchema(db);
  const now = nowKST();
  const due = await q.all(db, `SELECT * FROM sms_queue WHERE status = '대기' AND send_at <= ? ORDER BY send_at LIMIT 20`, `${now.date} ${now.time}`);
  if (!due.length) return { sent: 0 };
  const settings = await getSettings(db);
  let n = 0;
  for (const j of due) {
    const r = await q.run(db, `UPDATE sms_queue SET status = '발송 중' WHERE id = ? AND status = '대기'`, j.id);
    if (!r.meta || !r.meta.changes) continue;
    let msgs = [];
    try { msgs = JSON.parse(j.msgs); } catch {}
    const res = msgs.length ? await sendMessages(env, db, settings, j.created_by, msgs) : [];
    n += res.filter((x) => x.status !== '실패').length;
    await q.run(db, `UPDATE sms_queue SET status = '발송', sent_at = datetime('now') WHERE id = ?`, j.id);
    const rids = [...new Set(msgs.filter((m, i) => m.ref_type === 'report' && res[i] && res[i].status !== '실패').map((m) => m.ref_id))];
    if (rids.length) await db.batch(rids.map((id) => db.prepare(`UPDATE monthly_reports SET status = '보냄', sent_at = datetime('now') WHERE id = ?`).bind(id)));
  }
  return { sent: n };
}

route('GET', '/api/makeups/options', async ({ db, user }) => {
  const own = user.role === 'owner';
  const courses = await q.all(db, `SELECT c.id, c.name, c.subject, c.teacher_id, u.name AS teacher_name FROM courses c LEFT JOIN users u ON u.id = c.teacher_id WHERE c.active = 1 ${own ? '' : 'AND c.teacher_id = ?'} ORDER BY c.name`, ...(own ? [] : [user.id]));
  const enr = courses.length ? await q.all(db, `SELECT e.course_id, e.student_id FROM enrollments e JOIN students s ON s.id = e.student_id WHERE s.status = '재원' AND e.course_id IN (${courses.map(() => '?').join(',')})`, ...courses.map((c) => c.id)) : [];
  for (const c of courses) c.student_ids = enr.filter((e) => e.course_id === c.id).map((e) => e.student_id);
  const sc = studentScope(user);
  const students = await q.all(db, `SELECT s.id, s.name, s.school, s.grade, (IFNULL(s.student_phone, '') != '') AS has_student_phone, (IFNULL(s.mother_phone, '') != '' OR IFNULL(s.father_phone, '') != '') AS has_parent_phone FROM students s WHERE s.status = '재원' AND ${sc.sql} ORDER BY s.name`, ...sc.params);
  const teachers = own ? await q.all(db, `SELECT id, name FROM users WHERE role IN ('owner', 'teacher') AND active = 1 AND IFNULL(staff_role, '') != 'manager' ORDER BY name`) : [];
  const owner = await q.first(db, `SELECT IFNULL(phone, '') != '' AS ok FROM users WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1`);
  const settings = await getSettings(db);
  return { now: nowKST(), quiet: MK_QUIET, courses, students, teachers, owner_phone: !!(owner && owner.ok), send_mode: settings.send_mode, tpl: settings.tpl_makeup };
});

route('GET', '/api/makeups', async ({ db, user, query }) => {
  const own = user.role === 'owner';
  const scope = own ? '1=1' : '(m.teacher_id = ? OR m.created_by = ?)';
  const sp = own ? [] : [user.id, user.id];
  const tid = Number(query.teacher) || 0;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || '') ? query.from : addDays(today(), -60);
  const rows = await q.all(db, `SELECT m.id FROM makeups m WHERE ${scope} ${tid ? 'AND m.teacher_id = ?' : ''} AND (m.date >= ? OR m.status = '예정') ORDER BY m.date DESC LIMIT 300`, ...sp, ...(tid ? [tid] : []), from);
  const list = await mkLoad(db, rows.map((r) => r.id));
  const now = nowKST();
  const started = (m) => m.date < now.date || (m.date === now.date && (m.start_time || '00:00') <= now.time);
  return {
    today: now.date, now,
    todo: list.filter((m) => m.status === '예정' && started(m)).sort((a, b) => a.date.localeCompare(b.date) || (a.start_time || '').localeCompare(b.start_time || '')),
    upcoming: list.filter((m) => m.status === '예정' && !started(m)).sort((a, b) => a.date.localeCompare(b.date) || (a.start_time || '').localeCompare(b.start_time || '')),
    done: list.filter((m) => m.status === '완료'),
  };
});

function mkCheckSchedule(body, f) {
  if (body.send !== 'later' || !body.notify || !(body.notify.owner || body.notify.student || body.notify.parent)) return;
  const at = clean(body.send_at);
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(at || '')) fail(400, '문자 예약 시간을 골라 주세요');
  const now = nowKST();
  if (at <= `${now.date} ${now.time}`) fail(400, '예약 시간은 지금보다 뒤여야 해요');
  if (f && at >= `${f.date} ${f.start}`) fail(400, '예약 시간이 보강 시작 시간보다 늦어요. 보강 전에 보내도록 골라 주세요');
}
route('POST', '/api/makeups', async ({ env, db, user, body }) => {
  const f = mkFields(body);
  mkCheckSchedule(body, f);
  if (!(Array.isArray(body.student_ids) && body.student_ids.length)) fail(400, '보강 들을 학생을 골라 주세요');
  const courseId = Number(body.course_id) || null;
  let teacherId = user.id;
  if (courseId) { const c = await mustSeeCourse(db, user, courseId); if (user.role === 'owner') teacherId = Number(body.teacher_id) || c.teacher_id || user.id; }
  else if (user.role === 'owner' && Number(body.teacher_id)) teacherId = Number(body.teacher_id);
  for (const sid of (Array.isArray(body.student_ids) ? body.student_ids : [])) await mustSeeStudent(db, user, Number(sid));
  if (body.dry_run) {
    const n = body.notify || {};
    if (!n.owner && !n.student && !n.parent) return { dry_run: true, messages: [] };
    const settings = await getSettings(db);
    const { msgs } = await mkMessages(db, settings, { id: 0, course_id: courseId, teacher_id: teacherId, date: f.date, start_time: f.start, end_time: f.end, reason: f.reason }, { owner: !!n.owner, student: !!n.student, parent: !!n.parent }, body.student_ids.map(Number));
    return smsPreview(db, user, settings, msgs);
  }
  const r = await q.run(db, `INSERT INTO makeups (course_id, teacher_id, date, start_time, end_time, reason, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`, courseId, teacherId, f.date, f.start, f.end, f.reason, user.id);
  const id = r.meta.last_row_id;
  try { await mkSaveStudents(db, user, id, body.student_ids); } catch (e) { await q.run(db, 'DELETE FROM makeups WHERE id = ?', id); throw e; }
  const m = await q.first(db, 'SELECT * FROM makeups WHERE id = ?', id);
  const sms = await mkSend(env, db, user, await getSettings(db), m, body);
  const cn = courseId ? (await q.first(db, 'SELECT name FROM courses WHERE id = ?', courseId) || {}).name : '';
  const when = mkWhen(m);
  if (user.role !== 'owner') await notifySafe(env, db, await ownerIds(db), { title: `🔁 보강 등록 · ${user.name} 선생님`, body: `${cn || '보강'} ${when} · ${body.student_ids.length}명 · ${f.reason}`, url: '/app#/makeup', dedupe: `mk|${id}` });
  await notifySafe(env, db, await studentUserIds(db, body.student_ids.map(Number)), { title: '🔁 보강 수업 안내', body: `${when} ${cn}`.trim(), url: '/study', dedupe: `mks|${id}` });
  return { ok: true, id, sms };
}, { roles: ['owner', 'teacher'] });

route('PUT', '/api/makeups/:id', async ({ db, user, body, params }) => {
  const m = await mkMust(db, user, Number(params.id));
  const f = mkFields({ date: m.date, start_time: m.start_time, end_time: m.end_time, reason: m.reason, ...body });
  await q.run(db, `UPDATE makeups SET date = ?, start_time = ?, end_time = ?, reason = ? WHERE id = ?`, f.date, f.start, f.end, f.reason, m.id);
  if (body.student_ids) await mkSaveStudents(db, user, m.id, body.student_ids);
  return { ok: true };
});

route('POST', '/api/makeups/:id/notify', async ({ env, db, user, body, params }) => {
  const m = await mkMust(db, user, Number(params.id));
  mkCheckSchedule(body, { date: m.date, start: m.start_time || '23:59' });
  if (body.dry_run) {
    const n = body.notify || {};
    const settings = await getSettings(db);
    const { msgs } = await mkMessages(db, settings, m, { owner: !!n.owner, student: !!n.student, parent: !!n.parent });
    return smsPreview(db, user, settings, msgs);
  }
  return { ok: true, sms: await mkSend(env, db, user, await getSettings(db), m, body) };
});

route('PUT', '/api/makeups/:id/log', async ({ db, user, body, params }) => {
  const m = await mkMust(db, user, Number(params.id));
  const content = clean(body.content);
  if (!content) fail(400, '보강 수업 내용을 적어 주세요');
  const notes = Array.isArray(body.notes) ? body.notes : [];
  const mine = new Set((await q.all(db, 'SELECT student_id FROM makeup_students WHERE makeup_id = ?', m.id)).map((x) => x.student_id));
  const stmts = [db.prepare(`UPDATE makeups SET content = ?, class_note = ?, status = '완료', logged_at = datetime('now') WHERE id = ?`).bind(content.slice(0, 3000), (clean(body.class_note) || '').slice(0, 1000) || null, m.id)];
  for (const n of notes) {
    const sid = Number(n.student_id);
    if (!mine.has(sid)) continue;
    stmts.push(db.prepare('UPDATE makeup_students SET attend = ?, achieve = ?, note = ? WHERE makeup_id = ? AND student_id = ?')
      .bind(MK_ATTEND.includes(n.attend) ? n.attend : null, ['상', '중', '하'].includes(n.achieve) ? n.achieve : null, (clean(n.note) || '').slice(0, 500) || null, m.id, sid));
  }
  await db.batch(stmts);
  return { ok: true };
});

route('DELETE', '/api/makeups/:id', async ({ env, db, user, body, params }) => {
  const m = await mkMust(db, user, Number(params.id));
  let cancel = null;
  const sent = await q.first(db, `SELECT COUNT(*) AS n FROM messages WHERE ref_type = 'makeup' AND ref_id = ? AND kind = '보강 안내'`, m.id);
  if (body && body.notice && sent.n) {
    const settings = await getSettings(db);
    const { msgs } = await mkMessages(db, settings, m, { student: true, parent: true, owner: false });
    const nums = new Set((await q.all(db, `SELECT to_phone FROM messages WHERE ref_type = 'makeup' AND ref_id = ? AND kind = '보강 안내'`, m.id)).map((x) => x.to_phone));
    const cm = msgs.filter((x) => nums.has(x.to)).map((x) => ({ ...x, kind: '보강 취소', ref_type: 'makeup_cancel', text: `[${settings.academy_name}] ${mkWhen(m)} 보강 수업이 취소되었어요.` }));
    const stuName = new Map((await q.all(db, `SELECT s.id, s.name FROM makeup_students ms JOIN students s ON s.id = ms.student_id WHERE ms.makeup_id = ?`, m.id)).map((x) => [x.id, x.name]));
    for (const x of cm) {
      x.text = `[${settings.academy_name}] ${stuName.get(x.student_id) || ''} 학생 ${mkWhen(m)} 보강 수업이 취소되었어요.`;
      const v = (x.ka && x.ka.vars) || {};
      x.ka = { key: 'makeup_cancel', vars: { 학원: settings.academy_name, 학생: stuName.get(x.student_id) || v.학생 || '', 일시: mkWhen(m), 반: v.반 || '' } };
    }
    if (cm.length) cancel = (await sendMessages(env, db, settings, user.id, cm)).length;
  }
  await db.batch([
    db.prepare(`UPDATE sms_queue SET status = '취소' WHERE ref_type = 'makeup' AND ref_id = ? AND status = '대기'`).bind(m.id),
    db.prepare('DELETE FROM makeup_students WHERE makeup_id = ?').bind(m.id),
    db.prepare('DELETE FROM makeups WHERE id = ?').bind(m.id),
  ]);
  return { ok: true, cancel_sent: cancel };
});

route('DELETE', '/api/sms-queue/:id', async ({ db, user, params }) => {
  const j = await q.first(db, 'SELECT * FROM sms_queue WHERE id = ?', Number(params.id));
  if (!j) fail(404, '예약 문자를 찾을 수 없어요');
  if (user.role !== 'owner' && j.created_by !== user.id) fail(403, '내가 예약한 문자가 아니에요');
  if (j.status !== '대기') fail(400, '이미 보냈거나 취소한 문자예요');
  await q.run(db, `UPDATE sms_queue SET status = '취소' WHERE id = ?`, j.id);
  return { ok: true };
});

// ───────── 온라인 과제 (LEDDI) ─────────
// LEDDI로 낸 과제를 건별로 ○(다 함) △(일부) ×(안 함) 체크해요. 학생 명부·새솔 노트·월간 보고서에 나와요.
// 💻 과제만 내는 반 (수업 일지 없음): LEDDI반 + 초등연산반처럼 이름에 '연산반'·'과제반'이 들어간 반
const LEDDI_RE = /le+d+i|레디|레띠|리디/i;
const ONLINE_RE = /le+d+i|레디|레띠|리디|연산반|과제반/i;
const AI_GRADE_RE = /연산/; // 이 반 과제는 기본으로 학생 사진 AI 채점
const aiOn = (t, courseName) => (t.ai_grade == null ? AI_GRADE_RE.test(courseName || t.course_name || '') : !!t.ai_grade);
const OK3 = ['○', '△', '×'];
function taskFor(t, sid) {
  if (!t.student_ids) return true;
  try { const a = JSON.parse(t.student_ids); return !Array.isArray(a) || a.includes(sid); } catch { return true; }
}
async function onlineCourses(db, user) {
  const own = seesAll(user);
  const list = await q.all(db, `SELECT c.id, c.name, c.subject, c.teacher_id, c.active, u.name AS teacher_name FROM courses c LEFT JOIN users u ON u.id = c.teacher_id
    WHERE (c.active = 1 OR EXISTS (SELECT 1 FROM online_tasks t WHERE t.course_id = c.id)) ${own ? '' : 'AND c.teacher_id = ?'} ORDER BY c.active DESC, c.name`, ...(own ? [] : [user.id]));
  const used = new Set((await q.all(db, 'SELECT c.id AS course_id FROM courses c WHERE EXISTS (SELECT 1 FROM online_tasks t WHERE t.course_id = c.id)')).map((x) => x.course_id)); // 색인으로 반마다 한 줄만 읽어요
  return list.filter((c) => ONLINE_RE.test(c.name) || used.has(c.id));
}
function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
async function onlineTaskMust(db, user, id) {
  const t = await q.first(db, 'SELECT * FROM online_tasks WHERE id = ?', id);
  if (!t) fail(404, '과제를 찾을 수 없어요');
  await mustSeeCourse(db, user, t.course_id);
  return t;
}
function onlineFields(body, base = {}) {
  const v = { ...base };
  if ('riy_book_id' in body) v.riy_book_id = Number(body.riy_book_id) || null;
  if ('title' in body) { v.title = clean(body.title); if (!v.title) fail(400, '과제 이름을 적어 주세요'); v.title = v.title.slice(0, 200); }
  if ('assigned_date' in body) { if (!isDate(body.assigned_date)) fail(400, '과제 낸 날을 골라 주세요'); v.assigned_date = body.assigned_date; }
  if ('due_date' in body) v.due_date = isDate(body.due_date) ? body.due_date : null;
  if (v.due_date && v.assigned_date && v.due_date < v.assigned_date) fail(400, '마감일이 과제 낸 날보다 빨라요');
  if ('memo' in body) v.memo = (clean(body.memo) || '').slice(0, 500) || null;
  if ('student_ids' in body) { const a = Array.isArray(body.student_ids) ? [...new Set(body.student_ids.map(Number).filter((x) => x > 0))] : null; v.student_ids = a && a.length ? JSON.stringify(a) : null; }
  return v;
}
async function onlineOpen(db, { courseIds = null, studentId = null }) {
  // 마감이 지났는데 체크 안 했거나 △·×인 과제 (늦게 해 온 건 빼요)
  const now = today();
  const where = [];
  const prm = [now, addDays(now, -60)];
  if (courseIds) { if (!courseIds.length) return []; where.push(`t.course_id IN (${courseIds.map(() => '?').join(',')})`); prm.push(...courseIds); }
  const tasks = await q.all(db, `SELECT t.*, c.name AS course_name FROM online_tasks t JOIN courses c ON c.id = t.course_id WHERE IFNULL(t.due_date, t.assigned_date) < ? AND t.assigned_date >= ? ${where.length ? 'AND ' + where.join(' AND ') : ''} ORDER BY t.due_date, t.id`, ...prm);
  if (!tasks.length) return [];
  const ids = tasks.map((t) => t.id);
  const checks = await q.all(db, `SELECT * FROM online_checks WHERE task_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  const ck = new Map(checks.map((c) => [`${c.task_id}|${c.student_id}`, c]));
  const cids = [...new Set(tasks.map((t) => t.course_id))];
  const enr = await q.all(db, `SELECT e.course_id, s.id, s.name FROM enrollments e JOIN students s ON s.id = e.student_id WHERE s.status = '재원' AND e.course_id IN (${cids.map(() => '?').join(',')})${studentId ? ' AND s.id = ?' : ''}`, ...cids, ...(studentId ? [studentId] : []));
  const out = [];
  for (const t of tasks) for (const e of enr.filter((x) => x.course_id === t.course_id && taskFor(t, x.id))) {
    const c = ck.get(`${t.id}|${e.id}`);
    if (c && (c.status === '○' || c.done_late_at)) continue;
    out.push({ task_id: t.id, title: t.title, course_id: t.course_id, course_name: t.course_name, assigned_date: t.assigned_date, due_date: t.due_date, student_id: e.id, student_name: e.name, status: c ? c.status : null });
  }
  return out;
}

route('GET', '/api/online', async ({ env, db, user, query }) => {
  const courses = await onlineCourses(db, user);
  const course = courses.find((c) => c.id === Number(query.course_id)) || courses[0] || null;
  const month = isMonth(query.month) ? query.month : today().slice(0, 7);
  if (!course) return { courses, course: null, month, students: [], tasks: [], checks: [], open: [] };
  const { from, to } = monthRange(month);
  const students = await q.all(db, `SELECT s.id, s.name, s.grade, s.school, s.photo_v FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? AND s.status = '재원' ORDER BY s.name`, course.id);
  const tasks = await q.all(db, `SELECT t.*, u.name AS created_by_name FROM online_tasks t LEFT JOIN users u ON u.id = t.created_by WHERE t.course_id = ? AND t.assigned_date BETWEEN ? AND ? ORDER BY t.assigned_date, t.id`, course.id, from, to);
  const checks = tasks.length ? await q.all(db, `SELECT * FROM online_checks WHERE task_id IN (${tasks.map(() => '?').join(',')})`, ...tasks.map((t) => t.id)) : [];
  const open = await onlineOpen(db, { courseIds: [course.id] });
  const books = new Map((await q.all(db, `SELECT ${RIY_COLS} FROM riy_books`)).map((b) => [b.id, b]));
  const recs = (await recLatest(db, [...new Set([...tasks.map((t) => t.id), ...open.map((o) => o.task_id)])])).map(recPublic);
  return { today: today(), courses, course, month, students, tasks: tasks.map((t) => ({ ...t, student_ids: t.student_ids ? JSON.parse(t.student_ids) : null, riy: t.riy_book_id ? books.get(t.riy_book_id) || null : null })), checks, open, recordings: recs, rec_ready: !!env.REC };
});
route('POST', '/api/online/tasks', async ({ env, db, user, body }) => {
  const c = await mustSeeCourse(db, user, Number(body.course_id));
  let book = null;
  if (Number(body.riy_book_id)) { book = await q.first(db, `SELECT ${RIY_COLS} FROM riy_books WHERE id = ?`, Number(body.riy_book_id)); if (!book) fail(404, 'Read It Yourself 교재를 찾을 수 없어요'); }
  const v = onlineFields({ assigned_date: today(), ...body, ...(book && !clean(body.title) ? { title: riyTitle(book) } : {}) });
  if (!v.title) fail(400, '과제 이름을 적어 주세요');
  const r = await q.run(db, 'INSERT INTO online_tasks (course_id, title, assigned_date, due_date, memo, student_ids, created_by, riy_book_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', c.id, v.title, v.assigned_date, v.due_date || null, v.memo || null, v.student_ids || null, user.id, book ? book.id : null);
  // 미리 낸 숙제는 그날(크론)에 알려요 · LEDDI반은 올라가는 시간(오후 2시)에
  if (onlineVisible({ assigned_date: v.assigned_date, course_name: c.name }, leddiAuto(await getSettings(db)))) await onlineNotify(env, db, { ...v, id: r.meta.last_row_id, course_id: c.id }, !!book);
  return { ok: true, id: r.meta.last_row_id };
});
async function onlineNotify(env, db, t, riy = false) {
  const cn = t.course_name || ((await q.first(db, 'SELECT name FROM courses WHERE id = ?', t.course_id)) || {}).name || '';
  const sids = t.student_ids ? JSON.parse(t.student_ids) : (await q.all(db, `SELECT e.student_id FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? AND s.status = '재원'`, t.course_id)).map((x) => x.student_id);
  await notifySafe(env, db, await studentUserIds(db, sids), { title: riy ? '📚 새 리딩 숙제' : LEDDI_RE.test(cn) || !cn ? '💻 오늘의 LEDDI 숙제' : `📝 오늘의 ${cn} 숙제`, body: `${t.title}${t.due_date && t.due_date !== t.assigned_date ? ` · 마감 ${prettyDate(t.due_date)}` : ''}`, url: '/study', dedupe: `ot|${t.id}` });
}
// ⏰ LEDDI 매일 자동 과제: 정한 요일·시간(기본 평일 오후 2시)에 저절로 올라가요. 공휴일도 올리고, 설·추석 연휴는 쉬어요
const LEDDI_SKIP_DEFAULT = [
  '2026-02-16', '2026-02-17', '2026-02-18', '2026-09-24', '2026-09-25', '2026-09-26',
  '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-09-14', '2027-09-15', '2027-09-16',
  '2028-01-26', '2028-01-27', '2028-01-28', '2028-10-02', '2028-10-03', '2028-10-04', '2028-10-05',
];
function leddiAuto(set) {
  let v = {};
  try { v = set.leddi_auto ? JSON.parse(set.leddi_auto) : {}; } catch {}
  const time = /^\d{2}:\d{2}$/.test(v.time || '') ? v.time : '14:00';
  const days = Array.isArray(v.days) && v.days.length ? v.days.map(Number).filter((d) => d >= 0 && d <= 6) : [1, 2, 3, 4, 5];
  const titles = Array.isArray(v.titles) ? v.titles.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 10) : ['LEDDI 오늘의 학습 (끝나면 화면 사진 올리기)'];
  const skip = Array.isArray(v.skip) ? v.skip.filter(isDate) : LEDDI_SKIP_DEFAULT;
  return { on: v.on !== false, time, days, titles, skip, skip_manual: v.skip_manual !== false, due: v.due === 'next' ? 'next' : 'same' };
}
const kstHM = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16);
// LEDDI반 오늘 과제는 올라가는 시간(기본 오후 2시)이 되어야 학생에게 보여요
const onlineVisible = (t, cfg) => t.assigned_date < today() || (t.assigned_date === today() && (!ONLINE_RE.test(t.course_name || '') || kstHM() >= cfg.time));
route('GET', '/api/online/auto', async ({ db }) => {
  const cfg = leddiAuto(await getSettings(db));
  const courses = (await q.all(db, 'SELECT id, name FROM courses WHERE active = 1 ORDER BY name')).filter((c) => LEDDI_RE.test(c.name || ''));
  return { ...cfg, courses, today: today() };
});
route('PUT', '/api/online/auto', async ({ db, body }) => {
  const days = (Array.isArray(body.days) ? body.days : []).map(Number).filter((d) => d >= 0 && d <= 6);
  if (body.on && !days.length) fail(400, '과제를 올릴 요일을 골라 주세요');
  const titles = (Array.isArray(body.titles) ? body.titles : []).map((t) => (clean(t) || '').slice(0, 200)).filter(Boolean).slice(0, 10);
  if (body.on && !titles.length) fail(400, '매일 올릴 과제를 한 줄 이상 적어 주세요');
  const time = /^\d{2}:\d{2}$/.test(body.time || '') ? body.time : '14:00';
  const skip = [...new Set((Array.isArray(body.skip) ? body.skip : []).map((x) => String(x).trim()).filter(isDate))].sort();
  const v = { on: !!body.on, time, days, titles, skip, skip_manual: body.skip_manual !== false, due: body.due === 'next' ? 'next' : 'same' };
  await q.run(db, 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'leddi_auto', JSON.stringify(v));
  return { ok: true, ...v };
}, OM);
async function runOnlineAuto(env, force = false) {
  const db = env.DB;
  await ensureSchema(db);
  const set = await getSettings(db);
  const cfg = leddiAuto(set);
  const d = today();
  if (!cfg.on || cfg.skip.includes(d) || !cfg.days.includes(new Date(d + 'T00:00:00Z').getUTCDay())) return { made: 0, why: 'off' };
  if (!force && kstHM() < cfg.time) return { made: 0, why: 'early' };
  let done = {};
  try { done = set.leddi_auto_done ? JSON.parse(set.leddi_auto_done) : {}; } catch {}
  const courses = (await q.all(db, 'SELECT id, name FROM courses WHERE active = 1')).filter((c) => LEDDI_RE.test(c.name || '')); // 매일 자동 과제는 LEDDI반만
  let made = 0;
  for (const c of courses) {
    if (done[c.id] === d) continue;
    done[c.id] = d; // 한 번만: 선생님이 지운 자동 과제는 다시 만들지 않아요
    if (cfg.skip_manual && (await q.first(db, 'SELECT 1 AS y FROM online_tasks WHERE course_id = ? AND assigned_date = ?', c.id, d))) continue;
    const md = `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} (${'일월화수목금토'[new Date(d + 'T00:00:00Z').getUTCDay()]}) `;
    for (const t0 of cfg.titles) {
      const title = /^\d{1,2}\/\d{1,2}\s*\(/.test(t0) ? t0 : md + t0; // 예: 12/21 (월) LEDDI 오늘의 학습
      const due = d; // 자동 과제 마감은 그날
      const r = await q.run(db, 'INSERT INTO online_tasks (course_id, title, assigned_date, due_date, memo, created_by) VALUES (?, ?, ?, ?, ?, NULL)', c.id, title, d, due, '⏰ 매일 자동 과제');
      await onlineNotify(env, db, { id: r.meta.last_row_id, course_id: c.id, title, assigned_date: d, due_date: due });
      made++;
    }
  }
  await q.run(db, 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'leddi_auto_done', JSON.stringify(done));
  return { made };
}
async function runOnlineToday(env) {
  const db = env.DB;
  await ensureSchema(db);
  const cfg = leddiAuto(await getSettings(db));
  const ts = await q.all(db, `SELECT t.*, c.name AS course_name FROM online_tasks t JOIN courses c ON c.id = t.course_id WHERE t.assigned_date = ? LIMIT 100`, today());
  for (const t of ts) if (onlineVisible(t, cfg)) await onlineNotify(env, db, t, !!t.riy_book_id); // 같은 숙제는 한 번만 알려요(dedupe) · LEDDI는 오후 2시에
}
// LEDDI 반 '수업 일지' 자리: 그날 과제 + 학생별 체크·사진 (출결은 안 써요)
route('GET', '/api/online/day', async ({ env, db, user, query }) => {
  const c = await mustSeeCourse(db, user, Number(query.course_id));
  const date = isDate(query.date) ? query.date : today();
  const students = await q.all(db, `SELECT s.id, s.name, s.grade, s.photo_v FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? AND s.status = '재원' ORDER BY s.name`, c.id);
  const tasks = (await q.all(db, `SELECT * FROM online_tasks WHERE course_id = ? AND assigned_date = ? ORDER BY id`, c.id, date)).map((t) => ({ ...t, student_ids: t.student_ids ? JSON.parse(t.student_ids) : null }));
  const week = await q.all(db, `SELECT assigned_date, COUNT(*) AS n FROM online_tasks WHERE course_id = ? AND assigned_date BETWEEN ? AND ? GROUP BY assigned_date`, c.id, addDays(date, -7), addDays(date, 14));
  const ids = tasks.map((t) => t.id);
  const checks = ids.length ? await q.all(db, `SELECT * FROM online_checks WHERE task_id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
  const subs = ids.length ? await q.all(db, `SELECT * FROM hwi_subs WHERE kind = 'on' AND check_id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
  const photos = await hwpPhotos(db, subs.map((x) => x.id));
  return { course: { id: c.id, name: c.name, leddi: LEDDI_RE.test(c.name || '') }, date, today: today(), students, tasks: tasks.map((t) => ({ ...t, ai_on: aiOn(t, c.name), ak_n: akList(t).length, ak_keys: undefined })), checks, week, ai_ready: !!env.ANTHROPIC_API_KEY,
    subs: subs.map((x) => ({ id: x.id, task_id: x.check_id, student_id: x.student_id, status: x.status, comment: x.comment, ai: aiParse(x.ai_result), photos: photos.filter((p) => p.sub_id === x.id).map((p) => p.id), marked: photos.filter((p) => p.sub_id === x.id && p.marked_at).map((p) => p.id) })) };
});
// 📅 일주일 숙제 한 번에: days = [{date, titles:[...]}] — 날마다 그날 새솔 노트에 올라가요
route('POST', '/api/online/tasks/week', async ({ env, db, user, body }) => {
  const c = await mustSeeCourse(db, user, Number(body.course_id));
  const days = (Array.isArray(body.days) ? body.days : []).slice(0, 42); // 한 달치(최대 6주)까지
  const cfg = leddiAuto(await getSettings(db));
  const ai = body.ai == null ? null : body.ai ? 1 : 0;
  let n = 0; const ids = [];
  for (const d of days) {
    if (!isDate(d.date)) continue;
    for (const raw of (Array.isArray(d.titles) ? d.titles : []).slice(0, 10)) {
      const title = (clean(raw) || '').slice(0, 200);
      if (!title) continue;
      const due = body.due === 'next' ? addDays(d.date, 1) : d.date;
      const r = await q.run(db, 'INSERT INTO online_tasks (course_id, title, assigned_date, due_date, memo, student_ids, created_by, ai_grade) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', c.id, title, d.date, due, null, null, user.id, ai);
      if (d.date <= today() && onlineVisible({ assigned_date: d.date, course_name: c.name }, cfg)) await onlineNotify(env, db, { id: r.meta.last_row_id, course_id: c.id, course_name: c.name, title, assigned_date: d.date, due_date: due, student_ids: null });
      ids.push({ date: d.date, id: r.meta.last_row_id });
      n++;
    }
  }
  if (!n) fail(400, '숙제를 하나 이상 적어 주세요');
  return { ok: true, count: n, ids };
});
route('PUT', '/api/online/tasks/:id', async ({ db, user, body, params }) => {
  const t = await onlineTaskMust(db, user, Number(params.id));
  const v = onlineFields(body, t);
  await q.run(db, 'UPDATE online_tasks SET title = ?, assigned_date = ?, due_date = ?, memo = ?, student_ids = ?, riy_book_id = ? WHERE id = ?', v.title, v.assigned_date, v.due_date || null, v.memo || null, v.student_ids || null, v.riy_book_id || null, t.id);
  return { ok: true };
});
route('DELETE', '/api/online/tasks/:id', async ({ env, db, user, params }) => {
  const t = await onlineTaskMust(db, user, Number(params.id));
  const recs = await q.all(db, 'SELECT r2_key FROM recordings WHERE task_id = ? AND deleted_at IS NULL', t.id);
  if (recs.length && env.REC) await env.REC.delete(recs.map((x) => x.r2_key));
  if (akList(t).length && env.REC) await env.REC.delete(akList(t).map((x) => x.key));
  await db.batch([db.prepare('DELETE FROM online_checks WHERE task_id = ?').bind(t.id), db.prepare('DELETE FROM recordings WHERE task_id = ?').bind(t.id), db.prepare('DELETE FROM online_tasks WHERE id = ?').bind(t.id),
    // 학생이 낸 사진·제출 기록도 같이 정리해요 (사진 파일은 정리 작업이 지워요)
    db.prepare(`UPDATE hw_photos SET deleted_at = datetime('now') WHERE deleted_at IS NULL AND sub_id IN (SELECT id FROM hwi_subs WHERE kind = 'on' AND check_id = ?)`).bind(t.id),
    db.prepare(`DELETE FROM hwi_subs WHERE kind = 'on' AND check_id = ?`).bind(t.id)]);
  return { ok: true };
});
route('PUT', '/api/online/tasks/:id/checks', async ({ env, db, user, body, params }) => {
  const t = await onlineTaskMust(db, user, Number(params.id));
  const stmts = [];
  const before = new Map((await q.all(db, 'SELECT student_id, memo FROM online_checks WHERE task_id = ?', t.id)).map((r) => [r.student_id, r.memo || '']));
  const newMemo = [];
  for (const c of (Array.isArray(body.checks) ? body.checks : []).slice(0, 200)) {
    const sid = Number(c.student_id);
    if (!sid) continue;
    if (!OK3.includes(c.status)) { stmts.push(db.prepare('DELETE FROM online_checks WHERE task_id = ? AND student_id = ?').bind(t.id, sid)); continue; }
    const score = c.score === '' || c.score == null ? null : Math.max(0, Math.min(1000, Math.round(Number(c.score)) || 0));
    stmts.push(db.prepare(`INSERT INTO online_checks (task_id, student_id, status, score, memo, checked_by) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (task_id, student_id) DO UPDATE SET status = excluded.status, score = excluded.score, memo = excluded.memo, checked_by = excluded.checked_by, checked_at = datetime('now'),
        done_late_at = CASE WHEN excluded.status = '○' THEN NULL ELSE online_checks.done_late_at END`).bind(t.id, sid, c.status, score, (clean(c.memo) || '').slice(0, 300) || null, user.id));
    const m = (clean(c.memo) || '').slice(0, 300);
    if (m && m !== (before.get(sid) || '')) newMemo.push([sid, m, c.status]);
  }
  if (stmts.length) await db.batch(stmts);
  // 💬 메모를 새로 쓰면 학생에게 알림
  for (const [sid, m, st] of newMemo) await notifySafe(env, db, await studentUserIds(db, [sid]), { title: `💬 LEDDI 숙제 피드백 · ${st}`, body: `${String(t.title || '').slice(0, 50)} · ${m.slice(0, 80)}`, url: '/study', dedupe: `onmemo|${t.id}|${sid}|${Date.now() >> 16}` });
  return { ok: true };
});
route('POST', '/api/online/late', async ({ db, user, body }) => {
  const t = await onlineTaskMust(db, user, Number(body.task_id));
  const sid = Number(body.student_id);
  const undo = !!body.undo;
  const c = await q.first(db, 'SELECT * FROM online_checks WHERE task_id = ? AND student_id = ?', t.id, sid);
  if (undo) { if (c) await q.run(db, 'UPDATE online_checks SET done_late_at = NULL WHERE task_id = ? AND student_id = ?', t.id, sid); return { ok: true }; }
  if (c) await q.run(db, `UPDATE online_checks SET done_late_at = datetime('now'), checked_by = ? WHERE task_id = ? AND student_id = ?`, user.id, t.id, sid);
  else await q.run(db, `INSERT INTO online_checks (task_id, student_id, status, done_late_at, checked_by) VALUES (?, ?, '×', datetime('now'), ?)`, t.id, sid, user.id);
  return { ok: true };
});
// 학생 한 명의 온라인 과제 기록
async function onlineOfStudent(db, sid, from = null, to = null) {
  const tasks = await q.all(db, `SELECT t.*, c.name AS course_name FROM online_tasks t JOIN courses c ON c.id = t.course_id
    WHERE (t.course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?) OR t.id IN (SELECT task_id FROM online_checks WHERE student_id = ?))
    ${from ? 'AND t.assigned_date BETWEEN ? AND ?' : ''} ORDER BY t.assigned_date DESC, t.id DESC LIMIT 300`, sid, sid, ...(from ? [from, to] : []));
  const vcfg = leddiAuto(await getSettings(db));
  // 학원에 등록한 날·반에 들어온 날보다 앞선 과제는 보이지 않아요 (선생님이 체크한 과제는 보여요)
  const st = await q.first(db, 'SELECT enrolled_date, created_at FROM students WHERE id = ?', sid);
  const regDay = [st && isDate(st.enrolled_date) ? st.enrolled_date : '', st && st.created_at ? new Date(Date.parse(String(st.created_at).replace(' ', 'T') + 'Z') + 9 * 3600e3).toISOString().slice(0, 10) : ''].filter(Boolean).sort().pop() || '';
  const joined = new Map((await q.all(db, 'SELECT course_id, joined_at FROM enrollments WHERE student_id = ?', sid)).map((r) => [r.course_id, r.joined_at || '']));
  const checks0 = tasks.length ? await q.all(db, `SELECT task_id FROM online_checks WHERE student_id = ? AND task_id IN (${tasks.map(() => '?').join(',')})`, sid, ...tasks.map((t) => t.id)) : [];
  const checked = new Set(checks0.map((c) => c.task_id));
  const startOf = (t) => [regDay, joined.get(t.course_id) || ''].sort().pop();
  const mine = tasks.filter((t) => taskFor(t, sid) && (t.assigned_date !== today() || onlineVisible(t, vcfg)) && (checked.has(t.id) || t.assigned_date >= startOf(t)));
  if (!mine.length) return [];
  const checks = await q.all(db, `SELECT * FROM online_checks WHERE student_id = ? AND task_id IN (${mine.map(() => '?').join(',')})`, sid, ...mine.map((t) => t.id));
  const ck = new Map(checks.map((c) => [c.task_id, c]));
  const now = today();
  const bookIds = [...new Set(mine.map((t) => t.riy_book_id).filter(Boolean))];
  const books = new Map(bookIds.length ? (await q.all(db, `SELECT ${RIY_COLS} FROM riy_books WHERE id IN (${bookIds.map(() => '?').join(',')})`, ...bookIds)).map((b) => [b.id, b]) : []);
  const recs = new Map((await recLatest(db, mine.map((t) => t.id), sid)).map((r) => [r.task_id, recPublic(r)]));
  return mine.map((t) => { const c = ck.get(t.id); const b = t.riy_book_id ? books.get(t.riy_book_id) : null; return { id: t.id, title: t.title, course_name: t.course_name, assigned_date: t.assigned_date, due_date: t.due_date, memo: t.memo, ai_on: aiOn(t), status: c ? c.status : null, score: c ? c.score : null, check_memo: c ? c.memo : null, done_late_at: c ? c.done_late_at : null, overdue: (t.due_date || t.assigned_date) < now,
    riy: b ? { id: b.id, level: b.level, title: b.title, anim_url: b.anim_url, audio_url: b.audio_url, vocab_url: b.vocab_url, cover_v: b.cover_v || null } : null, recording: recs.get(t.id) || null }; });
}

// ───────── Read It Yourself (원서 리딩 주간 숙제) ─────────
// 교재마다 구글 드라이브 링크(애니메이션·음원·어휘)를 걸어 두면, 새솔 노트에 버튼으로 나와요.
// 학생은 새솔 노트에서 바로 녹음해서 내요. 녹음 파일은 앱 데이터베이스가 아닌 R2 파일 창고(REC)에 두고 30일 뒤 자동으로 지워요.
const RIY_SERIES = 'Read It Yourself';
const RIY_COLS = 'id, series, level, title, anim_url, audio_url, vocab_url, seq, cover_v'; // 표지 그림(cover)은 무거워서 목록에는 안 담아요
const REC_KEEP_DAYS = 30;
const REC_MAX = 15 * 1024 * 1024;
const okUrl = (u) => { const v = clean(u); if (!v) return null; if (!/^https:\/\/[^\s]+$/i.test(v)) fail(400, `링크는 https:// 로 시작하는 주소를 넣어 주세요 (${v.slice(0, 40)})`); return v.slice(0, 500); };
function riyFields(b) {
  const level = Math.trunc(Number(b.level));
  if (!(level >= 1 && level <= 4)) fail(400, '레벨은 1~4 중에서 골라 주세요');
  const title = clean(b.title);
  if (!title) fail(400, '교재 이름을 적어 주세요');
  return { level, title: title.slice(0, 120), anim_url: okUrl(b.anim_url), audio_url: okUrl(b.audio_url), vocab_url: okUrl(b.vocab_url) };
}
const riyTitle = (b) => `${RIY_SERIES} L${b.level} · ${b.title}`;
route('GET', '/api/riy/books', async ({ db, env }) => {
  const books = await q.all(db, `SELECT ${RIY_COLS} FROM riy_books ORDER BY level, seq, id`);
  return { series: RIY_SERIES, books, rec_ready: !!env.REC };
});
route('POST', '/api/riy/books', async ({ db, body }) => {
  const v = riyFields(body);
  const seq = (await q.first(db, 'SELECT IFNULL(MAX(seq), 0) + 1 AS n FROM riy_books WHERE level = ?', v.level)).n;
  const r = await q.run(db, 'INSERT INTO riy_books (level, title, anim_url, audio_url, vocab_url, seq) VALUES (?, ?, ?, ?, ?, ?)', v.level, v.title, v.anim_url, v.audio_url, v.vocab_url, seq);
  return { ok: true, id: r.meta.last_row_id };
}, OWNER);
route('PUT', '/api/riy/books/:id', async ({ db, body, params }) => {
  const b = await q.first(db, `SELECT ${RIY_COLS} FROM riy_books WHERE id = ?`, Number(params.id));
  if (!b) fail(404, '교재를 찾을 수 없어요');
  const v = riyFields({ ...b, ...body });
  await q.run(db, 'UPDATE riy_books SET level = ?, title = ?, anim_url = ?, audio_url = ?, vocab_url = ? WHERE id = ?', v.level, v.title, v.anim_url, v.audio_url, v.vocab_url, b.id);
  return { ok: true };
}, OWNER);
route('DELETE', '/api/riy/books/:id', async ({ db, params }) => {
  const id = Number(params.id);
  const used = await q.first(db, 'SELECT COUNT(*) AS n FROM online_tasks WHERE riy_book_id = ?', id);
  await q.run(db, 'DELETE FROM riy_books WHERE id = ?', id);
  return { ok: true, used: used.n };
}, OWNER);
// 책 표지 그림 (작게 줄인 jpg)
route('PUT', '/api/riy/books/:id/cover', async ({ db, body, params }) => {
  const data = String(body.data || '');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) fail(400, '그림 파일(jpg, png)만 올릴 수 있어요');
  if (data.length > PHOTO_MAX) fail(400, '그림이 너무 커요');
  const v = Date.now();
  const r = await q.run(db, 'UPDATE riy_books SET cover = ?, cover_v = ? WHERE id = ?', data, v, Number(params.id));
  if (!r.meta.changes) fail(404, '교재를 찾을 수 없어요');
  return { ok: true, cover_v: v };
}, OWNER);
route('DELETE', '/api/riy/books/:id/cover', async ({ db, params }) => {
  await q.run(db, 'UPDATE riy_books SET cover = NULL, cover_v = NULL WHERE id = ?', Number(params.id));
  return { ok: true };
}, OWNER);
route('GET', '/api/riy-covers/:id', async ({ db, params }) => {
  const r = await q.first(db, 'SELECT cover FROM riy_books WHERE id = ?', Number(params.id));
  if (!r || !r.cover) fail(404, '표지가 없어요');
  return photoResponse(r.cover);
}, { roles: ['owner', 'teacher', 'student'] });
// 엑셀로 한꺼번에: [{level, title, anim_url, audio_url, vocab_url}] — 같은 레벨·이름이 있으면 링크만 바꿔요
route('POST', '/api/riy/books/import', async ({ db, body }) => {
  const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 500);
  if (!rows.length) fail(400, '올릴 교재가 없어요');
  const have = new Map((await q.all(db, 'SELECT id, level, title FROM riy_books')).map((b) => [`${b.level}|${b.title}`, b.id]));
  let added = 0, updated = 0;
  const errors = [];
  const keys = rows.map(() => null);
  const seqs = new Map((await q.all(db, 'SELECT level, IFNULL(MAX(seq), 0) AS n FROM riy_books GROUP BY level')).map((x) => [x.level, x.n]));
  const stmts = [];
  rows.forEach((r, i) => {
    try {
      const v = riyFields(r);
      const id = have.get(`${v.level}|${v.title}`);
      if (id) { stmts.push(db.prepare('UPDATE riy_books SET anim_url = COALESCE(?, anim_url), audio_url = COALESCE(?, audio_url), vocab_url = COALESCE(?, vocab_url) WHERE id = ?').bind(v.anim_url, v.audio_url, v.vocab_url, id)); updated++; }
      else { const n = (seqs.get(v.level) || 0) + 1; seqs.set(v.level, n); stmts.push(db.prepare('INSERT INTO riy_books (level, title, anim_url, audio_url, vocab_url, seq) VALUES (?, ?, ?, ?, ?, ?)').bind(v.level, v.title, v.anim_url, v.audio_url, v.vocab_url, n)); have.set(`${v.level}|${v.title}`, -1); added++; }
      keys[i] = `${v.level}|${v.title}`;
    } catch (e) { errors.push(`${i + 2}번째 줄: ${e.message}`); }
  });
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  const idOf = new Map((await q.all(db, 'SELECT id, level, title FROM riy_books')).map((b) => [`${b.level}|${b.title}`, b.id]));
  return { ok: true, added, updated, errors: errors.slice(0, 20), ids: keys.map((k) => (k ? idOf.get(k) || null : null)) };
}, OWNER);

// 녹음
async function recLatest(db, taskIds, studentId = null) {
  if (!taskIds.length) return [];
  return q.all(db, `SELECT r.* FROM recordings r WHERE r.deleted_at IS NULL AND r.task_id IN (${taskIds.map(() => '?').join(',')}) ${studentId ? 'AND r.student_id = ?' : ''}
    AND r.id = (SELECT MAX(x.id) FROM recordings x WHERE x.task_id = r.task_id AND x.student_id = r.student_id AND x.deleted_at IS NULL)`, ...taskIds, ...(studentId ? [studentId] : []));
}
const recPublic = (r) => r && { id: r.id, task_id: r.task_id, student_id: r.student_id, seconds: r.seconds, size: r.size, created_at: r.created_at };
async function recStream(env, request, rec) {
  if (!env.REC) fail(503, '녹음 저장소(R2)가 아직 연결되지 않았어요');
  if (!rec || rec.deleted_at) fail(404, '녹음을 찾을 수 없어요 (30일이 지나 지워졌을 수 있어요)');
  const range = request.headers.get('range');
  const m = range && range.match(/bytes=(\d+)-(\d*)/);
  const opts = m ? { range: m[2] ? { offset: Number(m[1]), length: Number(m[2]) - Number(m[1]) + 1 } : { offset: Number(m[1]) } } : {};
  const obj = await env.REC.get(rec.r2_key, opts);
  if (!obj) fail(404, '녹음 파일이 없어요');
  const h = new Headers({ 'content-type': rec.mime || 'audio/webm', 'cache-control': 'private, max-age=3600', 'accept-ranges': 'bytes' });
  if (m) {
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : obj.size - 1;
    h.set('content-range', `bytes ${start}-${end}/${obj.size}`);
    h.set('content-length', String(end - start + 1));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('content-length', String(obj.size));
  return new Response(obj.body, { headers: h });
}
route('POST', '/api/student/recordings', async ({ env, db, user, request, query }) => {
  if (!env.REC) fail(503, '녹음 저장소가 아직 준비되지 않았어요. 선생님께 말씀해 주세요');
  const sid = user.student_id;
  const t = await q.first(db, 'SELECT * FROM online_tasks WHERE id = ?', Number(query.task_id));
  if (!t || !taskFor(t, sid) || !(await q.first(db, 'SELECT 1 AS ok FROM enrollments WHERE course_id = ? AND student_id = ?', t.course_id, sid))) fail(404, '숙제를 찾을 수 없어요');
  const mime = (request.headers.get('content-type') || 'audio/webm').split(';')[0].trim();
  if (!/^audio\/[a-z0-9.+-]+$/i.test(mime) && mime !== 'video/webm' && mime !== 'video/mp4') fail(400, '녹음 파일만 낼 수 있어요');
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) fail(400, '녹음이 비어 있어요');
  if (buf.byteLength > REC_MAX) fail(400, '녹음이 너무 길어요 (15MB까지)');
  const seconds = Math.max(0, Math.min(3600, Math.round(Number(query.seconds) || 0)));
  const ext = /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : 'webm';
  const key = `rec/${t.id}/${sid}/${Date.now()}.${ext}`;
  await env.REC.put(key, buf, { httpMetadata: { contentType: mime.startsWith('video/') ? mime.replace('video/', 'audio/') : mime } });
  // 같은 숙제의 예전 녹음은 지워서 공간을 아껴요 (마지막 녹음만 남겨요)
  const old = await q.all(db, 'SELECT id, r2_key FROM recordings WHERE task_id = ? AND student_id = ? AND deleted_at IS NULL', t.id, sid);
  if (old.length) { await env.REC.delete(old.map((o) => o.r2_key)); await db.batch(old.map((o) => db.prepare(`UPDATE recordings SET deleted_at = datetime('now') WHERE id = ?`).bind(o.id))); }
  const r = await q.run(db, 'INSERT INTO recordings (task_id, student_id, r2_key, mime, size, seconds) VALUES (?, ?, ?, ?, ?, ?)', t.id, sid, key, mime.startsWith('video/') ? mime.replace('video/', 'audio/') : mime, buf.byteLength, seconds);
  const c = await q.first(db, 'SELECT teacher_id FROM courses WHERE id = ?', t.course_id);
  const st = await q.first(db, 'SELECT name FROM students WHERE id = ?', sid);
  await notifySafe(env, db, [c && c.teacher_id, ...(await ownerIds(db))], { title: `🎙 ${st ? st.name : ''} 리딩 녹음 도착`, body: t.title, url: `/app#/online?course=${t.course_id}`, dedupe: `rec|${r.meta.last_row_id}` });
  return { ok: true, id: r.meta.last_row_id };
}, { roles: ['student'] });
route('GET', '/api/student/recordings/:id/audio', async ({ env, db, user, request, params }) => {
  const rec = await q.first(db, 'SELECT * FROM recordings WHERE id = ? AND student_id = ?', Number(params.id), user.student_id);
  return recStream(env, request, rec);
}, { roles: ['student'] });
route('GET', '/api/recordings/:id/audio', async ({ env, db, user, request, params }) => {
  const rec = await q.first(db, 'SELECT * FROM recordings WHERE id = ?', Number(params.id));
  if (rec) { const t = await q.first(db, 'SELECT course_id FROM online_tasks WHERE id = ?', rec.task_id); if (t) await mustSeeCourse(db, user, t.course_id); }
  return recStream(env, request, rec);
});
async function runRecCleanup(env) {
  if (!env.REC) return { deleted: 0 };
  const db = env.DB;
  await ensureSchema(db);
  const old = await q.all(db, `SELECT id, r2_key FROM recordings WHERE deleted_at IS NULL AND created_at < datetime('now', ?) LIMIT 200`, `-${REC_KEEP_DAYS} days`);
  if (!old.length) return { deleted: 0 };
  await env.REC.delete(old.map((o) => o.r2_key));
  await db.batch(old.map((o) => db.prepare(`UPDATE recordings SET deleted_at = datetime('now') WHERE id = ?`).bind(o.id)));
  return { deleted: old.length };
}

// ───────── 월간 학습 보고서 (원장 전용) ─────────
// 한 달 동안 쌓인 기록(출결·수업 성취도·숙제·단어시험·LEDDI·보강·피드백)을 모아 학부모님께 링크로 보내요.
// 보고서 기간: 'YYYY-MM' 월간 · 'YYYY-S1' 1학기(3~8월) · 'YYYY-S2' 2학기(9~다음 해 2월) · 'YYYY-Y' 학년도(3월~다음 해 2월)
function periodInfo(key) {
  key = String(key || '');
  if (isMonth(key)) { const r = monthRange(key); return { key, kind: 'month', ...r, label: `${Number(key.slice(5))}월`, long: `${key.slice(0, 4)}년 ${Number(key.slice(5))}월` }; }
  let m = key.match(/^(\d{4})-S([12])$/);
  if (m) { const y = Number(m[1]); return m[2] === '1' ? { key, kind: 'sem', from: `${y}-03-01`, to: `${y}-08-31`, label: `${y}년 1학기`, long: `${y}년 1학기 (3~8월)` } : { key, kind: 'sem', from: `${y}-09-01`, to: monthRange(`${y + 1}-02`).to, label: `${y}년 2학기`, long: `${y}년 2학기 (9월~${y + 1}년 2월)` }; }
  m = key.match(/^(\d{4})-Y$/);
  if (m) { const y = Number(m[1]); return { key, kind: 'year', from: `${y}-03-01`, to: monthRange(`${y + 1}-02`).to, label: `${y}학년도`, long: `${y}학년도 (${y}년 3월~${y + 1}년 2월)` }; }
  return null;
}
const addMonth = (ym, n) => { const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const mustPeriod = (k) => periodInfo(k) || fail(400, '기간을 골라 주세요');
const REPORT_SECTIONS = { subj: '과목별 한눈에', trend: '달마다 변화 (학기·학년)', att: '출결', class: '수업 · 성취도', notes: '선생님 수업 메모', hw: '숙제', word: '영단어 시험', online: 'LEDDI 과제', makeup: '보강 수업', feedback: '선생님 피드백' };
const REPORT_DEFAULT = ['subj', 'trend', 'att', 'class', 'hw', 'word', 'online', 'makeup', 'feedback'];
function reportSections(r) { try { const a = JSON.parse(r && r.sections); if (Array.isArray(a)) return a.filter((k) => k in REPORT_SECTIONS); } catch {} return REPORT_DEFAULT; }
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
function lessonLine(l) {
  const parts = [];
  try { for (const x of JSON.parse(l.lessons || '[]')) parts.push([x.area, x.book, x.unit ? `UNIT ${x.unit}` : ''].filter(Boolean).join(' ')); } catch {}
  try { for (const x of JSON.parse(l.toc_lessons || '[]')) parts.push([x.book, [x.big, x.mid, x.small].filter(Boolean).join(' › '), x.page].filter(Boolean).join(' ')); } catch {}
  try { for (const x of JSON.parse(l.progress || '[]')) parts.push([x.book, x.memo].filter(Boolean).join(' ')); } catch {}
  if (!parts.length && l.content) parts.push(String(l.content).split('\n')[0].slice(0, 80));
  return parts.join(' / ');
}
async function reportData(db, sid, key) {
  const P = mustPeriod(key);
  const { from, to } = P;
  const month = key;
  const st = await q.first(db, 'SELECT id, name, school, grade FROM students WHERE id = ?', sid);
  if (!st) fail(404, '학생을 찾을 수 없어요');
  const att = await q.all(db, `SELECT a.date, a.status, c.name AS course_name, c.subject FROM attendance a JOIN courses c ON c.id = a.course_id WHERE a.student_id = ? AND a.date BETWEEN ? AND ? ORDER BY a.date`, sid, from, to);
  const cls = await q.all(db, `SELECT l.date, l.course_id, c.name AS course_name, c.subject, u.name AS teacher_name, l.content, l.lessons, l.toc_lessons, n.progress, n.achieve, n.note, n.hw
    FROM class_logs l JOIN courses c ON c.id = l.course_id LEFT JOIN users u ON u.id = l.teacher_id
    LEFT JOIN class_log_notes n ON n.log_id = l.id AND n.student_id = ?
    WHERE l.date BETWEEN ? AND ? AND IFNULL(l.draft, 0) = 0 AND l.course_id IN (SELECT course_id FROM enrollments WHERE student_id = ? UNION SELECT course_id FROM attendance WHERE student_id = ? AND date BETWEEN ? AND ?)
    ORDER BY l.date`, sid, from, to, sid, sid, from, to);
  // 결석한 날 수업은 성취도에서 빼요
  const absent = new Set(att.filter((a) => a.status === '결석').map((a) => `${a.course_name}|${a.date}`));
  const byCourse = new Map();
  for (const l of cls) {
    if (!byCourse.has(l.course_id)) byCourse.set(l.course_id, { course_name: l.course_name, subject: l.subject, teacher_name: l.teacher_name, classes: 0, ach: { 상: 0, 중: 0, 하: 0 }, lessons: [], notes: [] });
    const b = byCourse.get(l.course_id);
    if (absent.has(`${l.course_name}|${l.date}`)) continue;
    b.classes++;
    if (l.achieve) b.ach[l.achieve]++;
    const line = lessonLine(l);
    if (line) b.lessons.push({ date: l.date, text: line });
    if (l.note) b.notes.push({ date: l.date, text: l.note, achieve: l.achieve });
    if (l.teacher_name) b.teacher_name = l.teacher_name;
  }
  const hw = await q.all(db, `SELECT h.status, h.item_text, h.check_date, h.done_at, h.course_id, c.name AS course_name, c.subject FROM hw_checks h JOIN courses c ON c.id = h.course_id WHERE h.student_id = ? AND h.check_date BETWEEN ? AND ? ORDER BY h.check_date`, sid, from, to);
  const words = await q.all(db, `SELECT date, book, range, score, total, passed, attempt FROM word_tests WHERE student_id = ? AND date BETWEEN ? AND ? ORDER BY date, attempt`, sid, from, to);
  const online = await onlineOfStudent(db, sid, from, to);
  const makeups = await q.all(db, `SELECT m.date, m.start_time, m.end_time, m.reason, m.content, m.status, c.name AS course_name, ms.attend, ms.achieve, ms.note FROM makeup_students ms JOIN makeups m ON m.id = ms.makeup_id LEFT JOIN courses c ON c.id = m.course_id WHERE ms.student_id = ? AND m.date BETWEEN ? AND ? ORDER BY m.date`, sid, from, to);
  const feedbacks = await q.all(db, `SELECT f.content, f.sent_at, c.name AS course_name, c.subject, u.name AS teacher_name FROM feedbacks f JOIN courses c ON c.id = f.course_id LEFT JOIN users u ON u.id = f.teacher_id WHERE f.student_id = ? AND f.status = '발송완료' AND substr(f.sent_at, 1, 10) BETWEEN ? AND ? ORDER BY f.sent_at`, sid, from, to);
  const cnt = (list, k, v) => list.filter((x) => x[k] === v).length;
  const firsts = words.filter((w) => w.attempt <= 1);
  const onlineDue = online.filter((t) => t.status || t.overdue);
  // 과목별 한눈에 (전과목)
  const subj = new Map();
  const sOf = (k) => { if (!subj.has(k)) subj.set(k, { subject: k, courses: new Set(), teachers: new Set(), classes: 0, ach: { 상: 0, 중: 0, 하: 0 }, att: 0, attOk: 0, hw: 0, hwOk: 0 }); return subj.get(k); };
  for (const b of byCourse.values()) { const x = sOf(b.subject || '기타'); x.courses.add(b.course_name); if (b.teacher_name) x.teachers.add(b.teacher_name); x.classes += b.classes; for (const k of ['상', '중', '하']) x.ach[k] += b.ach[k]; }
  for (const a of att) { const x = sOf(a.subject || '기타'); x.courses.add(a.course_name); x.att++; if (a.status !== '결석') x.attOk++; }
  for (const h of hw) { const x = sOf(h.subject || '기타'); x.hw++; if (h.status === '○') x.hwOk++; }
  const subjects = [...subj.values()].map((x) => ({ subject: x.subject, courses: [...x.courses].join(', '), teachers: [...x.teachers].join(', '), classes: x.classes, ach: x.ach, att_rate: pct(x.attOk, x.att), hw_rate: pct(x.hwOk, x.hw), hw_total: x.hw }))
    .sort((a, b) => ['국어', '영어', '수학'].indexOf(a.subject) - ['국어', '영어', '수학'].indexOf(b.subject));
  // 달마다 변화 (학기·학년 보고서)
  const trend = [];
  if (P.kind !== 'month') {
    const now = today();
    for (let d = from.slice(0, 7); d <= to.slice(0, 7) && `${d}-01` <= now; d = addMonth(d, 1)) {
      const inM = (x) => String(x || '').slice(0, 7) === d;
      const a = att.filter((x) => inM(x.date)), hh = hw.filter((x) => inM(x.check_date)), ww = words.filter((x) => inM(x.date) && x.attempt <= 1), oo = online.filter((x) => inM(x.assigned_date) && (x.status || x.overdue));
      const ach = { 상: 0, 중: 0, 하: 0 }; for (const l of cls) if (inM(l.date) && l.achieve) ach[l.achieve]++;
      trend.push({ month: d, att_rate: pct(a.filter((x) => x.status !== '결석').length, a.length), att: a.length, hw_rate: pct(hh.filter((x) => x.status === '○').length, hh.length), word_rate: pct(ww.filter((x) => x.passed).length, ww.length), online_rate: pct(oo.filter((x) => x.status === '○').length, oo.length), ach });
    }
  }
  return {
    student: st, month, period: P, subjects, trend,
    att: { list: att, 출석: cnt(att, 'status', '출석'), 지각: cnt(att, 'status', '지각'), 결석: cnt(att, 'status', '결석'), 조퇴: cnt(att, 'status', '조퇴'), total: att.length },
    classes: [...byCourse.values()].map((b) => ({ ...b, lessons: b.lessons.slice(P.kind === 'month' ? -8 : -12), notes: b.notes.slice(P.kind === 'month' ? -10 : -15) })),
    hw: { list: hw, ok: cnt(hw, 'status', '○'), part: cnt(hw, 'status', '△'), no: cnt(hw, 'status', '×'), late: hw.filter((x) => x.done_at).length, total: hw.length, rate: pct(cnt(hw, 'status', '○'), hw.length) },
    word: { list: words, tests: firsts.length, first_pass: firsts.filter((w) => w.passed).length, first_rate: pct(firsts.filter((w) => w.passed).length, firsts.length), avg: firsts.length ? Math.round(firsts.reduce((a, w) => a + (w.total ? (w.score / w.total) * 100 : 0), 0) / firsts.length) : null, retests: words.length - firsts.length },
    online: { list: online.slice().reverse(), total: online.length, ok: cnt(online, 'status', '○'), part: cnt(online, 'status', '△'), no: cnt(online, 'status', '×'), late: online.filter((t) => t.done_late_at).length, rate: pct(cnt(online, 'status', '○'), onlineDue.length) },
    makeups, feedbacks,
  };
}
async function reportRow(db, sid, month, user) {
  let r = await q.first(db, 'SELECT * FROM monthly_reports WHERE student_id = ? AND month = ?', sid, month);
  if (!r) {
    await q.run(db, 'INSERT OR IGNORE INTO monthly_reports (student_id, month, token, sections, updated_by) VALUES (?, ?, ?, ?, ?)', sid, month, newToken().slice(0, 24), JSON.stringify(REPORT_DEFAULT), user ? user.id : null);
    r = await q.first(db, 'SELECT * FROM monthly_reports WHERE student_id = ? AND month = ?', sid, month);
  }
  return r;
}
route('GET', '/api/reports', async ({ db, query }) => {
  const P = periodInfo(query.period || query.month) || periodInfo(today().slice(0, 7));
  const month = P.key;
  const { from, to } = P;
  const students = await q.all(db, `SELECT s.id, s.name, s.school, s.grade, (IFNULL(s.mother_phone, '') != '' OR IFNULL(s.father_phone, '') != '') AS has_parent,
      (SELECT group_concat(c.name, ', ') FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = s.id AND c.active = 1) AS courses,
      (SELECT group_concat(DISTINCT e.course_id) FROM enrollments e WHERE e.student_id = s.id) AS course_ids
    FROM students s WHERE s.status = '재원' ORDER BY s.name`);
  const grp = async (sql, ...p) => { const m = new Map(); for (const r of await q.all(db, sql, ...p)) { if (!m.has(r.student_id)) m.set(r.student_id, {}); m.get(r.student_id)[r.k] = r.n; } return m; };
  const att = await grp(`SELECT student_id, status AS k, COUNT(*) AS n FROM attendance WHERE date BETWEEN ? AND ? GROUP BY student_id, status`, from, to);
  const ach = await grp(`SELECT n.student_id, n.achieve AS k, COUNT(*) AS n FROM class_log_notes n JOIN class_logs l ON l.id = n.log_id WHERE l.date BETWEEN ? AND ? AND n.achieve IS NOT NULL GROUP BY n.student_id, n.achieve`, from, to);
  const hw = await grp(`SELECT student_id, status AS k, COUNT(*) AS n FROM hw_checks WHERE check_date BETWEEN ? AND ? GROUP BY student_id, status`, from, to);
  const wd = await grp(`SELECT student_id, CASE WHEN passed = 1 THEN 'p' ELSE 'f' END AS k, COUNT(*) AS n FROM word_tests WHERE date BETWEEN ? AND ? AND attempt <= 1 GROUP BY student_id, k`, from, to);
  const reps = new Map((await q.all(db, 'SELECT student_id, status, sent_at, updated_at, IFNULL(comment, \'\') != \'\' AS has_comment FROM monthly_reports WHERE month = ?', month)).map((r) => [r.student_id, r]));
  // LEDDI
  const tasks = await q.all(db, 'SELECT * FROM online_tasks WHERE assigned_date BETWEEN ? AND ?', from, to);
  const ochk = tasks.length ? await q.all(db, `SELECT task_id, student_id, status FROM online_checks WHERE task_id IN (${tasks.map(() => '?').join(',')})`, ...tasks.map((t) => t.id)) : [];
  const ock = new Map(ochk.map((c) => [`${c.task_id}|${c.student_id}`, c.status]));
  const sumOk = (o, k) => (o && o[k]) || 0;
  const rows = students.map((s) => {
    const cids = String(s.course_ids || '').split(',').map(Number);
    const my = tasks.filter((t) => cids.includes(t.course_id) && taskFor(t, s.id));
    const okN = my.filter((t) => ock.get(`${t.id}|${s.id}`) === '○').length;
    const a = att.get(s.id), h = hw.get(s.id), w = wd.get(s.id), c = ach.get(s.id);
    const hwT = sumOk(h, '○') + sumOk(h, '△') + sumOk(h, '×');
    const wT = sumOk(w, 'p') + sumOk(w, 'f');
    return { id: s.id, name: s.name, school: s.school, grade: s.grade, courses: s.courses, has_parent: !!s.has_parent,
      att: { 출석: sumOk(a, '출석'), 지각: sumOk(a, '지각'), 결석: sumOk(a, '결석') },
      ach: { 상: sumOk(c, '상'), 중: sumOk(c, '중'), 하: sumOk(c, '하') },
      hw_rate: pct(sumOk(h, '○'), hwT), hw_total: hwT, word_rate: pct(sumOk(w, 'p'), wT), word_total: wT, online_rate: my.length ? pct(okN, my.length) : null, online_total: my.length,
      report: reps.get(s.id) || null };
  });
  const settings = await getSettings(db);
  return { month, period: P, rows, sections: REPORT_SECTIONS, send_mode: settings.send_mode, tpl: settings.tpl_report, now: nowKST() };
}, OWNER);
route('GET', '/api/reports/:sid/:month', async ({ db, user, params, url }) => {
  mustPeriod(params.month);
  const sid = Number(params.sid);
  const data = await reportData(db, sid, params.month);
  const r = await reportRow(db, sid, params.month, user);
  return { report: { ...r, sections: reportSections(r) }, data, sections: REPORT_SECTIONS, link: `${url.origin}/r/${r.token}` };
}, OWNER);
route('PUT', '/api/reports/:sid/:month', async ({ db, user, body, params }) => {
  mustPeriod(params.month);
  const r = await reportRow(db, Number(params.sid), params.month, user);
  const secs = Array.isArray(body.sections) ? body.sections.filter((k) => k in REPORT_SECTIONS) : reportSections(r);
  await q.run(db, `UPDATE monthly_reports SET comment = ?, sections = ?, updated_by = ?, updated_at = datetime('now'), status = CASE WHEN status = '보냄' THEN status ELSE '작성함' END WHERE id = ?`, (clean(body.comment) || '').slice(0, 3000) || null, JSON.stringify(secs), user.id, r.id);
  return { ok: true };
}, OWNER);
route('POST', '/api/reports/send', async ({ env, db, user, body, url }) => {
  const P = mustPeriod(body.period || body.month);
  const month = P.key;
  const ids = [...new Set((Array.isArray(body.student_ids) ? body.student_ids : []).map(Number).filter(Boolean))].slice(0, 300);
  if (!ids.length) fail(400, '보낼 학생을 골라 주세요');
  const later = body.send === 'later';
  let at = null;
  if (later) {
    at = clean(body.send_at);
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(at || '')) fail(400, '문자 예약 시간을 골라 주세요');
    const now = nowKST();
    if (at <= `${now.date} ${now.time}`) fail(400, '예약 시간은 지금보다 뒤여야 해요');
  }
  const settings = await getSettings(db);
  const mm = P.kind === 'month' ? String(Number(month.slice(5))) : '';
  const msgs = [];
  const repIds = [];
  for (const sid of ids) {
    const s = await q.first(db, `SELECT s.id, s.name, s.student_phone, ${PHONES} FROM students s WHERE s.id = ?`, sid);
    if (!s) continue;
    const r = await reportRow(db, sid, month, user);
    repIds.push(r.id);
    const tpl = P.kind === 'month' ? settings.tpl_report : String(settings.tpl_report).replace(/\{월\}월/g, '{기간}');
    const text = fillTemplate(tpl, { 학원: settings.academy_name, 학생: s.name, 월: P.kind === 'month' ? mm : P.label, 기간: P.label, 링크: `${url.origin}/r/${r.token}` });
    const base = { kind: '월간 보고서', text, ref_type: 'report', ref_id: r.id, ka: { key: 'report', vars: { 학원: settings.academy_name, 학생: s.name, 기간: P.label, 코드: r.token } } };
    msgs.push(...messagesFor(s, base).filter((m) => m.to));
    if (body.to === 'both' && s.student_phone) msgs.push({ ...base, student_id: s.id, to: s.student_phone });
  }
  if (!msgs.length) fail(400, '보낼 수 있는 번호가 없어요');
  if (body.dry_run) return smsPreview(db, user, settings, msgs);
  if (later) {
    await q.run(db, `INSERT INTO sms_queue (send_at, msgs, ref_type, ref_id, created_by) VALUES (?, ?, 'report', NULL, ?)`, at, JSON.stringify(msgs), user.id);
    await db.batch(repIds.map((id) => db.prepare(`UPDATE monthly_reports SET status = '예약', sent_at = ? WHERE id = ?`).bind(at, id)));
    return { ok: true, mode: 'later', send_at: at, count: msgs.length, students: repIds.length };
  }
  const res = [];
  for (let i = 0; i < msgs.length; i += 40) res.push(...(await sendMessages(env, db, settings, user.id, msgs.slice(i, i + 40))));
  const okRep = new Set(msgs.filter((m, i) => res[i].status !== '실패').map((m) => m.ref_id));
  if (okRep.size) await db.batch([...okRep].map((id) => db.prepare(`UPDATE monthly_reports SET status = '보냄', sent_at = datetime('now') WHERE id = ?`).bind(id)));
  return { ok: true, mode: 'now', count: msgs.length, sent: res.filter((x) => x.status !== '실패').length, failed: res.filter((x) => x.status === '실패').length, students: okRep.size, send_mode: settings.send_mode };
}, OWNER);

// 학부모님이 보는 보고서 페이지 (/r/토큰)
async function reportPage(db, token) {
  const r = await q.first(db, 'SELECT * FROM monthly_reports WHERE token = ?', token);
  const html = (t, b) => new Response(`<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t}</title>${REPORT_CSS}</head><body>${b}</body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });
  if (!r) return new Response('보고서를 찾을 수 없어요', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const settings = await getSettings(db);
  const d = await reportData(db, r.student_id, r.month);
  const on = new Set(reportSections(r));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = (x) => `${Number(x.slice(5, 7))}/${Number(x.slice(8, 10))}`;
  const bar = (label, v, sub) => `<div class="bar"><div class="bl">${label}</div><div class="bt"><i style="width:${v == null ? 0 : v}%"></i></div><div class="bv">${v == null ? '-' : v + '%'}</div>${sub ? `<div class="bs">${sub}</div>` : ''}</div>`;
  const mark = (v) => `<span class="mk m${v === '○' ? 'o' : v === '△' ? 'p' : v === '×' ? 'x' : 'n'}">${v || '–'}</span>`;
  const P = d.period;
  const parts = [];
  parts.push(`<div class="head"><div class="ac">${esc(settings.academy_name)}</div><h1>${esc(d.student.name)} 학생 <span>${esc(P.label)} 학습 보고서</span></h1><div class="sub">${esc(P.long)} · ${esc([d.student.school, d.student.grade].filter(Boolean).join(' '))}</div></div>`);
  // 한눈에
  const tiles = [];
  if (on.has('att') && d.att.total) tiles.push(`<div class="t"><b>${pct(d.att.출석 + d.att.지각, d.att.total)}%</b><span>출석률</span></div>`);
  if (on.has('hw') && d.hw.total) tiles.push(`<div class="t"><b>${d.hw.rate == null ? '-' : d.hw.rate + '%'}</b><span>숙제 이행</span></div>`);
  if (on.has('word') && d.word.tests) tiles.push(`<div class="t"><b>${d.word.first_rate}%</b><span>단어 한 번에 통과</span></div>`);
  if (on.has('online') && d.online.total) tiles.push(`<div class="t"><b>${d.online.rate == null ? '-' : d.online.rate + '%'}</b><span>LEDDI 과제</span></div>`);
  if (tiles.length) parts.push(`<div class="tiles">${tiles.join('')}</div>`);
  if (r.comment) parts.push(`<div class="c note"><h2>💌 원장 코멘트</h2><p>${esc(r.comment).replace(/\n/g, '<br>')}</p></div>`);
  if (on.has('subj') && d.subjects.length) parts.push(`<div class="c"><h2>📚 과목별 한눈에</h2><table><tr><th>과목</th><th>수업</th><th>출석</th><th>성취도 상·중·하</th><th>숙제</th></tr>${d.subjects.map((x) => `<tr><td><b>${esc(x.subject)}</b><br><small>${esc(x.courses)}${x.teachers ? ` · ${esc(x.teachers)} 선생님` : ''}</small></td><td>${x.classes}회</td><td>${x.att_rate == null ? '-' : x.att_rate + '%'}</td><td>${x.ach.상 + x.ach.중 + x.ach.하 ? `${x.ach.상} · ${x.ach.중} · ${x.ach.하}` : '-'}</td><td>${x.hw_rate == null ? '-' : x.hw_rate + '%'}</td></tr>`).join('')}</table></div>`);
  const trendRows = d.trend.filter((t) => t.att || t.hw_rate != null || t.word_rate != null || t.online_rate != null || t.ach.상 + t.ach.중 + t.ach.하);
  if (on.has('trend') && trendRows.length > 1) parts.push(`<div class="c"><h2>📈 달마다 변화</h2><table><tr><th>달</th><th>출석</th><th>숙제</th><th>단어</th><th>LEDDI</th><th>성취도 상·중·하</th></tr>${trendRows.map((t) => `<tr><td><b>${Number(t.month.slice(5))}월</b></td>${[t.att_rate, t.hw_rate, t.word_rate, t.online_rate].map((v) => `<td>${v == null ? '<small>-</small>' : `<div class="tb"><i style="width:${v}%"></i></div>${v}%`}</td>`).join('')}<td>${t.ach.상 + t.ach.중 + t.ach.하 ? `${t.ach.상} · ${t.ach.중} · ${t.ach.하}` : '<small>-</small>'}</td></tr>`).join('')}</table></div>`);
  if (on.has('att')) parts.push(`<div class="c"><h2>📅 출결</h2><div class="row4"><div><b>${d.att.출석}</b>출석</div><div><b>${d.att.지각}</b>지각</div><div><b>${d.att.결석}</b>결석</div><div><b>${d.att.조퇴}</b>조퇴</div></div>${d.att.list.filter((a) => a.status !== '출석').length ? `<div class="small">${d.att.list.filter((a) => a.status !== '출석').map((a) => `${md(a.date)} ${esc(a.course_name)} ${a.status}`).join(' · ')}</div>` : ''}</div>`);
  if (on.has('class') && d.classes.length) parts.push(`<div class="c"><h2>📘 수업 · 성취도</h2>${d.classes.map((c) => { const t = c.ach.상 + c.ach.중 + c.ach.하; return `<div class="crs"><div class="ch"><b>${esc(c.course_name)}</b><span>${esc(c.teacher_name || '')} 선생님 · 수업 ${c.classes}회</span></div>
    ${t ? `<div class="ach"><span class="a1" style="flex:${c.ach.상 || 0.001}">상 ${c.ach.상}</span><span class="a2" style="flex:${c.ach.중 || 0.001}">중 ${c.ach.중}</span><span class="a3" style="flex:${c.ach.하 || 0.001}">하 ${c.ach.하}</span></div>` : ''}
    ${c.lessons.length ? `<ul class="ls">${c.lessons.map((l) => `<li><em>${md(l.date)}</em> ${esc(l.text)}</li>`).join('')}</ul>` : ''}
    ${on.has('notes') && c.notes.length ? `<div class="nt">${c.notes.map((n) => `<div><em>${md(n.date)}</em> ${esc(n.text)}</div>`).join('')}</div>` : ''}</div>`; }).join('')}</div>`);
  if (on.has('hw') && d.hw.total) parts.push(`<div class="c"><h2>✏️ 숙제</h2>${bar('다 해 옴', d.hw.rate, `○ ${d.hw.ok} · △ ${d.hw.part} · × ${d.hw.no}${d.hw.late ? ` · 늦게 해 옴 ${d.hw.late}` : ''} (총 ${d.hw.total}건)`)}</div>`);
  if (on.has('word') && d.word.list.length) parts.push(`<div class="c"><h2>🔤 영단어 시험</h2>${bar('한 번에 통과', d.word.first_rate, `시험 ${d.word.tests}번 · 평균 ${d.word.avg}점${d.word.retests ? ` · 재시험 ${d.word.retests}번` : ''}`)}
    <table><tr><th>날짜</th><th>범위</th><th>점수</th><th></th></tr>${d.word.list.map((w) => `<tr><td>${md(w.date)}</td><td>${esc(w.book || '')} ${esc(w.range || '')}${w.attempt > 1 ? ' <small>(재시험)</small>' : ''}</td><td>${w.score}/${w.total}</td><td>${w.passed ? '<span class="ok">통과</span>' : '<span class="no">재시험</span>'}</td></tr>`).join('')}</table></div>`);
  if (on.has('online') && d.online.total) parts.push(`<div class="c"><h2>💻 LEDDI 과제</h2>${bar('다 함', d.online.rate, `○ ${d.online.ok} · △ ${d.online.part} · × ${d.online.no}${d.online.late ? ` · 늦게 함 ${d.online.late}` : ''} (총 ${d.online.total}개)`)}
    <table><tr><th>낸 날</th><th>과제</th><th>결과</th></tr>${d.online.list.map((t) => `<tr><td>${md(t.assigned_date)}</td><td>${esc(t.title)}${t.score != null ? ` <small>${t.score}점</small>` : ''}</td><td>${mark(t.status)}${t.done_late_at ? ' <small>늦게 함</small>' : ''}</td></tr>`).join('')}</table></div>`);
  if (on.has('makeup') && d.makeups.length) parts.push(`<div class="c"><h2>🔁 보강 수업</h2>${d.makeups.map((x) => `<div class="mk2"><b>${md(x.date)} ${esc(x.start_time || '')}</b> ${esc(x.course_name || '')}${x.attend ? ` · ${esc(x.attend)}` : ''}<div class="small">사유: ${esc(x.reason || '')}${x.content ? `<br>내용: ${esc(x.content)}` : ''}</div></div>`).join('')}</div>`);
  if (on.has('feedback') && d.feedbacks.length) parts.push(`<div class="c"><h2>📝 선생님 피드백</h2>${d.feedbacks.map((f) => `<div class="fb"><div class="small"><b>${esc(f.course_name)}</b> · ${esc(f.teacher_name || '')} 선생님</div><p>${esc(f.content).replace(/\n/g, '<br>')}</p></div>`).join('')}</div>`);
  parts.push(`<div class="foot">${esc(settings.academy_name)} · 궁금한 점은 학원으로 연락 주세요<br><button onclick="print()">🖨️ 인쇄 · PDF로 저장</button></div>`);
  return html(`${esc(d.student.name)} ${esc(P.label)} 학습 보고서`, `<div class="w">${parts.join('')}</div>`);
}
const REPORT_CSS = `<style>
body{margin:0;font-family:Pretendard,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;background:#f4f8ec;color:#1f330a;font-size:15px;line-height:1.5}
.w{max-width:640px;margin:0 auto;padding:16px}.head{background:linear-gradient(135deg,#8dc63f,#b5dc72);border-radius:20px;padding:20px;color:#17300a;margin-bottom:12px}
.ac{font-size:13px;font-weight:700;opacity:.8}h1{margin:4px 0;font-size:22px}h1 span{display:block;font-size:17px;font-weight:700}.sub{font-size:13px;opacity:.8}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:12px}.t{background:#fff;border-radius:14px;padding:12px;text-align:center;box-shadow:0 1px 6px rgba(0,0,0,.05)}.t b{display:block;font-size:24px;color:#4f8a10}.t span{font-size:12px;color:#667}
.c{background:#fff;border-radius:16px;padding:16px;margin-bottom:12px;box-shadow:0 1px 8px rgba(0,0,0,.05)}h2{margin:0 0 10px;font-size:16px}
.note{border:2px solid #cfe7a8;background:#fbfef6}.note p{margin:0;white-space:normal}
.row4{display:grid;grid-template-columns:repeat(4,1fr);text-align:center;gap:6px}.row4 div{background:#f5f8f0;border-radius:10px;padding:8px 0;font-size:13px;color:#667}.row4 b{display:block;font-size:20px;color:#1f330a}
.small{font-size:13px;color:#667;margin-top:6px}.crs{border-top:1px solid #eef1ea;padding:10px 0}.crs:first-of-type{border-top:0;padding-top:0}.ch{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}.ch span{font-size:13px;color:#667}
.ach{display:flex;gap:2px;margin:8px 0;border-radius:8px;overflow:hidden;font-size:12px;font-weight:700;text-align:center}.ach span{padding:4px 0;min-width:44px}.a1{background:#8dc63f}.a2{background:#ffcf7a}.a3{background:#f7b0a8}
.ls{margin:6px 0 0;padding-left:18px;font-size:14px}.ls em,.nt em{font-style:normal;color:#8a9a78;font-size:12px;margin-right:4px}.nt{background:#f8faf4;border-radius:10px;padding:8px 10px;margin-top:8px;font-size:14px}
.bar{display:grid;grid-template-columns:86px 1fr 46px;gap:8px;align-items:center}.bl{font-size:13px;color:#667}.bt{height:12px;background:#eef1ea;border-radius:99px;overflow:hidden}.bt i{display:block;height:100%;background:#8dc63f;border-radius:99px}.bv{font-weight:800;text-align:right}.bs{grid-column:1/-1;font-size:12px;color:#8a9a78}
table{width:100%;border-collapse:collapse;margin-top:10px;font-size:14px}th{text-align:left;font-size:12px;color:#8a9a78;font-weight:600;border-bottom:1px solid #eef1ea;padding:4px}td{padding:6px 4px;border-bottom:1px solid #f3f5f0}small{color:#8a9a78}
.ok{color:#4f8a10;font-weight:700}.no{color:#c8443c;font-weight:700}.mk{display:inline-block;min-width:26px;text-align:center;border-radius:8px;font-weight:800}.mo{background:#dff0c6}.mp{background:#ffe7bd}.mx{background:#fbd9d4}.mn{background:#eee;color:#999}
.mk2,.fb{border-top:1px solid #eef1ea;padding:8px 0}.mk2:first-of-type,.fb:first-of-type{border-top:0}.fb p{margin:4px 0 0}
.tb{height:6px;background:#eef1ea;border-radius:99px;overflow:hidden;margin-bottom:2px}.tb i{display:block;height:100%;background:#8dc63f}
.foot{text-align:center;color:#8a9a78;font-size:13px;margin:18px 0 30px}.foot button{margin-top:10px;border:1px solid #cfe7a8;background:#fff;border-radius:10px;padding:8px 14px;font-size:14px}
@media print{body{background:#fff}.foot button{display:none}.c,.t{box-shadow:none;border:1px solid #e5e9df}.c{break-inside:avoid}}
</style>`;

// ───────── 선생님 근태 (출근·퇴근) ─────────
// 원장님이 학원 인터넷 주소(IP)를 등록해 두면, 그 인터넷에 연결된 기기에서만 [출근하기]가 눌려요.
// [출근하기]를 안 눌러도 학원 인터넷으로 앱을 처음 연 시각(첫 접속)이 참고로 남아요.
function clientIp(request) { return (request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim(); }
function academyIps(settings) { try { const a = JSON.parse(settings.academy_ips || '[]'); return Array.isArray(a) ? a.filter((x) => x && x.ip) : []; } catch { return []; } }
function ipMatch(ip, list) {
  if (!ip) return null;
  const v6 = (x) => x.includes(':') ? x.toLowerCase().split(':').slice(0, 4).join(':') : null; // IPv6는 앞 4칸(같은 공유기)이 같으면 같은 곳
  return list.find((x) => x.ip === ip || (v6(ip) && v6(ip) === v6(x.ip))) || null;
}
const nowHMS = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 19);
const minOf = (hm) => (hm ? Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)) : null);
// 출근 기준 시각: 선생님마다 정한 시각, 없으면 그날 첫 수업 시작 시각
async function workStd(db, uid, date) {
  const u = await q.first(db, 'SELECT work_start FROM users WHERE id = ?', uid);
  if (u && u.work_start) return { time: u.work_start, from: '정한 출근 시각' };
  const cs = await coursesOnDate(db, await q.all(db, 'SELECT * FROM courses WHERE active = 1 AND teacher_id = ?', uid), date);
  const first = cs.map((c) => c.start_time).filter(Boolean).sort()[0];
  return first ? { time: first, from: '첫 수업 시작' } : { time: null, from: '오늘 수업 없음' };
}
const seenToday = new Set(); // 같은 날 같은 선생님은 한 번만 기록 (요청마다 DB를 덜 건드려요)
async function noteFirstSeen(env, db, user, request) {
  if (!user || user.role !== 'teacher') return;
  const date = today();
  const k = `${user.id}|${date}`;
  if (seenToday.has(k)) return;
  const settings = await getSettings(db);
  const ip = clientIp(request);
  if (!ipMatch(ip, academyIps(settings))) return;
  seenToday.add(k);
  const before = await q.first(db, 'SELECT first_seen FROM staff_attendance WHERE user_id = ? AND date = ?', user.id, date);
  if (before && before.first_seen) return;
  const t = nowHMS();
  await q.run(db, `INSERT INTO staff_attendance (user_id, date, first_seen, first_seen_ip) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, date) DO UPDATE SET first_seen = COALESCE(staff_attendance.first_seen, excluded.first_seen), first_seen_ip = COALESCE(staff_attendance.first_seen_ip, excluded.first_seen_ip)`, user.id, date, t, ip);
  // 원장님께만 알림 (문자 아님) — 하루에 한 번
  const place = (ipMatch(ip, academyIps(settings)) || {}).label || '학원';
  await notifySafe(env, db, await ownerIds(db), { title: `🏫 ${user.name} 선생님 학원 접속`, body: `${t.slice(0, 5)} · ${place} 인터넷으로 올인원에 들어왔어요`, url: '/app#/work', dedupe: `seen|${user.id}|${date}` });
}
route('GET', '/api/work/me', async ({ db, user, request }) => {
  const settings = await getSettings(db);
  const ip = clientIp(request);
  const at = ipMatch(ip, academyIps(settings));
  const date = today();
  const rec = await q.first(db, 'SELECT * FROM staff_attendance WHERE user_id = ? AND date = ?', user.id, date);
  const std = await workStd(db, user.id, date);
  const month = await q.first(db, `SELECT COUNT(in_at) AS days, SUM(CASE WHEN late_min > 0 THEN 1 ELSE 0 END) AS late FROM staff_attendance WHERE user_id = ? AND substr(date, 1, 7) = ?`, user.id, date.slice(0, 7));
  return { date, ip, at_academy: !!at, place: at ? at.label || '학원' : null, ips_set: academyIps(settings).length > 0, button: WORK_BUTTON, record: rec, std, month };
});
async function workPunch(env, db, user, request, kind) {
  const settings = await getSettings(db);
  const ip = clientIp(request);
  const list = academyIps(settings);
  if (!list.length) fail(400, '원장님이 아직 학원 인터넷을 등록하지 않았어요');
  if (!ipMatch(ip, list)) fail(403, '학원 와이파이(인터넷)에 연결된 기기에서만 누를 수 있어요');
  const date = today(), t = nowHMS();
  if (kind === 'in') {
    const cur = await q.first(db, 'SELECT in_at FROM staff_attendance WHERE user_id = ? AND date = ?', user.id, date);
    if (cur && cur.in_at) fail(400, `오늘은 이미 ${cur.in_at.slice(0, 5)}에 출근했어요`);
    const std = await workStd(db, user.id, date);
    const late = std.time ? Math.max(0, minOf(t.slice(0, 5)) - minOf(std.time)) : null;
    await q.run(db, `INSERT INTO staff_attendance (user_id, date, in_at, in_ip, std_time, late_min, first_seen, first_seen_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, date) DO UPDATE SET in_at = excluded.in_at, in_ip = excluded.in_ip, std_time = excluded.std_time, late_min = excluded.late_min, first_seen = COALESCE(staff_attendance.first_seen, excluded.first_seen), first_seen_ip = COALESCE(staff_attendance.first_seen_ip, excluded.first_seen_ip)`,
      user.id, date, t, ip, std.time, late, t, ip);
    await notifySafe(env, db, await ownerIds(db), { title: `🕘 ${user.name} 선생님 출근`, body: `${t.slice(0, 5)} 출근${late > 0 ? ` · ${late}분 지각 (기준 ${std.time})` : std.time ? ' · 정시' : ''}`, url: '/app#/work', dedupe: `in|${user.id}|${date}` });
    return { ok: true, in_at: t, std: std.time, late_min: late };
  }
  const cur = await q.first(db, 'SELECT in_at FROM staff_attendance WHERE user_id = ? AND date = ?', user.id, date);
  if (!cur || !cur.in_at) fail(400, '출근을 먼저 눌러 주세요');
  await q.run(db, 'UPDATE staff_attendance SET out_at = ?, out_ip = ? WHERE user_id = ? AND date = ?', t, ip, user.id, date);
  return { ok: true, out_at: t };
}
const WORK_BUTTON = false; // 출근하기·퇴근하기 버튼: 나중에 선생님들과 이야기한 뒤 true 로
route('POST', '/api/work/in', ({ env, db, user, request }) => (WORK_BUTTON ? workPunch(env, db, user, request, 'in') : fail(403, '지금은 출근 버튼을 쓰지 않아요')), { roles: ['teacher'] });
route('POST', '/api/work/out', ({ env, db, user, request }) => (WORK_BUTTON ? workPunch(env, db, user, request, 'out') : fail(403, '지금은 퇴근 버튼을 쓰지 않아요')), { roles: ['teacher'] });
route('GET', '/api/work', async ({ db, user, query }) => {
  const month = isMonth(query.month) ? query.month : today().slice(0, 7);
  const own = user.role === 'owner';
  const staff = await q.all(db, `SELECT id, name, photo_v, work_start, employ_type, staff_role FROM users WHERE role = 'teacher' AND active = 1 ${own ? '' : 'AND id = ?'} ORDER BY name`, ...(own ? [] : [user.id]));
  const recs = await q.all(db, `SELECT * FROM staff_attendance WHERE substr(date, 1, 7) = ? ${own ? '' : 'AND user_id = ?'} ORDER BY date`, month, ...(own ? [] : [user.id]));
  return { month, staff, records: recs };
});
route('PATCH', '/api/work/:id', async ({ db, body, params }) => {
  await q.run(db, 'UPDATE staff_attendance SET memo = ? WHERE id = ?', (clean(body.memo) || '').slice(0, 300) || null, Number(params.id));
  return { ok: true };
}, OWNER);
route('GET', '/api/work/ips', async ({ db, request }) => ({ ips: academyIps(await getSettings(db)), my_ip: clientIp(request) }), OWNER);
route('PUT', '/api/work/ips', async ({ db, body }) => {
  const ips = (Array.isArray(body.ips) ? body.ips : []).map((x) => ({ ip: clean(x.ip), label: (clean(x.label) || '').slice(0, 30) })).filter((x) => x.ip && /^[0-9a-f.:]+$/i.test(x.ip)).slice(0, 10);
  await q.run(db, `INSERT OR REPLACE INTO settings (key, value) VALUES ('academy_ips', ?)`, JSON.stringify(ips));
  return { ok: true, ips };
}, OWNER);
route('PUT', '/api/users/:id/work-start', async ({ db, body, params }) => {
  const v = isTime(body.work_start) ? body.work_start : null;
  await q.run(db, 'UPDATE users SET work_start = ? WHERE id = ?', v, Number(params.id));
  return { ok: true };
}, OWNER);
// 기준 시각이 10분 넘게 지났는데 출근을 안 누른 선생님 → 원장님께 알림 (30분마다 확인)
async function runStaffLate(env) {
  const db = env.DB;
  await ensureSchema(db);
  if (!academyIps(await getSettings(db)).length) return;
  const list = await staffToday(db);
  const owners = await ownerIds(db);
  for (const x of list) if (!x.in_at && x.waiting_late >= 10) await notifySafe(env, db, owners, { title: `⏰ ${x.name} 선생님 아직 출근 전`, body: `기준 ${x.std} · ${x.waiting_late}분 지났어요${x.first_seen ? ` (학원 첫 접속 ${x.first_seen.slice(0, 5)})` : ''}`, url: '/app#/work', dedupe: `late|${x.id}|${today()}` });
}
// 원장 대시보드: 오늘 선생님 출근 현황
async function staffToday(db) {
  const date = today();
  const staff = await q.all(db, `SELECT id, name, photo_v, work_start, staff_role FROM users WHERE role = 'teacher' AND active = 1 ORDER BY name`);
  const recs = new Map((await q.all(db, 'SELECT * FROM staff_attendance WHERE date = ?', date)).map((r) => [r.user_id, r]));
  const now = nowKST().time;
  const out = [];
  for (const u of staff) {
    const std = await workStd(db, u.id, date);
    const r = recs.get(u.id);
    if (!std.time && !r) continue; // 오늘 수업도 기록도 없는 선생님은 빼요
    const lateNow = !r?.in_at && std.time && now > std.time ? minOf(now) - minOf(std.time) : null;
    out.push({ id: u.id, name: u.name, photo_v: u.photo_v, std: std.time, std_from: std.from, in_at: r?.in_at || null, out_at: r?.out_at || null, late_min: r?.late_min ?? null, first_seen: r?.first_seen || null, waiting_late: lateNow });
  }
  return out;
}

// ───────── 푸시 알림 (휴대폰·태블릿·PC "띵") ─────────
// notify(): 알림을 저장하고 그 사람이 알림을 켠 모든 기기에 신호를 보내요.
const PUSH_SUBJECT = 'mailto:admin@saesol.academy';
async function notify(env, db, userIds, { title, body = '', url = '/', dedupe = null }) {
  const ids = [...new Set((userIds || []).map(Number).filter(Boolean))];
  if (!ids.length) return 0;
  const stmts = ids.map((uid) => db.prepare('INSERT OR IGNORE INTO notifications (user_id, title, body, url, dedupe) VALUES (?, ?, ?, ?, ?)').bind(uid, String(title).slice(0, 80), String(body || '').slice(0, 300), url, dedupe));
  const res = await db.batch(stmts);
  const fresh = ids.filter((_, i) => res[i] && res[i].meta && res[i].meta.changes);
  if (!fresh.length) return 0;
  const subs = await q.all(db, `SELECT * FROM push_subs WHERE user_id IN (${fresh.map(() => '?').join(',')})`, ...fresh);
  if (!subs.length) return 0;
  const keys = await vapidKeys(db);
  const out = await Promise.all(subs.map((sb) => pushPing(keys, sb.endpoint, PUSH_SUBJECT)));
  const gone = subs.filter((_, i) => out[i].gone);
  const bad = subs.filter((_, i) => !out[i].ok && !out[i].gone);
  const upd = [...gone.map((sb) => db.prepare('DELETE FROM push_subs WHERE id = ?').bind(sb.id)), ...bad.map((sb) => db.prepare('UPDATE push_subs SET fails = fails + 1 WHERE id = ?').bind(sb.id))];
  if (upd.length) await db.batch(upd);
  return out.filter((x) => x.ok).length;
}
const notifySafe = (...a) => notify(...a).catch((e) => console.error('푸시 오류', e));
const ownerIds = async (db) => (await q.all(db, `SELECT id FROM users WHERE role = 'owner' AND active = 1`)).map((x) => x.id);
const studentUserIds = async (db, sids) => (sids.length ? (await q.all(db, `SELECT id FROM users WHERE role = 'student' AND active = 1 AND student_id IN (${sids.map(() => '?').join(',')})`, ...sids)).map((x) => x.id) : []);
const ALL_ROLES = { roles: ['owner', 'teacher', 'student'] };
route('GET', '/api/push/key', async ({ db }) => ({ pub: (await vapidKeys(db)).pub }), ALL_ROLES);
route('POST', '/api/push/subscribe', async ({ db, user, body, request }) => {
  const ep = clean(body.endpoint);
  if (!ep || !/^https:\/\//.test(ep)) fail(400, '알림 주소가 올바르지 않아요');
  const last = (await q.first(db, 'SELECT IFNULL(MAX(id), 0) AS n FROM notifications WHERE user_id = ?', user.id)).n;
  await q.run(db, `INSERT INTO push_subs (user_id, endpoint, device, last_id) VALUES (?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, device = excluded.device, last_id = excluded.last_id, fails = 0`,
    user.id, ep.slice(0, 600), deviceName(request.headers.get('user-agent') || ''), last);
  return { ok: true };
}, ALL_ROLES);
route('POST', '/api/push/unsubscribe', async ({ db, user, body }) => {
  await q.run(db, 'DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?', clean(body.endpoint) || '', user.id);
  return { ok: true };
}, ALL_ROLES);
route('GET', '/api/push/status', async ({ db, user, query }) => {
  const sb = query.ep ? await q.first(db, 'SELECT id FROM push_subs WHERE endpoint = ? AND user_id = ?', query.ep, user.id) : null;
  const n = await q.first(db, 'SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ?', user.id);
  return { on: !!sb, devices: n.n };
}, ALL_ROLES);
// 신호를 받은 휴대폰이 가져가는 알림 내용 (그 기기가 아직 안 받은 것만)
route('GET', '/api/push/pending', async ({ db, user, query }) => {
  const sb = query.ep ? await q.first(db, 'SELECT * FROM push_subs WHERE endpoint = ? AND user_id = ?', query.ep, user.id) : null;
  const since = sb ? sb.last_id : 0;
  const items = await q.all(db, `SELECT id, title, body, url FROM notifications WHERE user_id = ? AND id > ? AND created_at > datetime('now', '-2 days') ORDER BY id DESC LIMIT 4`, user.id, since);
  if (sb && items.length) await q.run(db, 'UPDATE push_subs SET last_id = ? WHERE id = ?', items[0].id, sb.id);
  return { items: items.reverse() };
}, ALL_ROLES);
route('POST', '/api/push/test', async ({ env, db, user }) => {
  const n = await notify(env, db, [user.id], { title: '🔔 알림이 잘 와요!', body: `${user.name}님, 이제 새솔 알림을 이 기기로 받아요.`, url: user.role === 'student' ? '/study' : '/app', dedupe: `test|${Date.now()}` });
  return { ok: true, sent: n };
}, ALL_ROLES);

// ───────── 요청사항 (원장 ↔ 선생님) ─────────
const REQ_STATUS = ['미완료', '확인 중', '답변 중', '완료'];
async function reqFor(db, user, id) {
  const r = await q.first(db, 'SELECT * FROM requests WHERE id = ?', Number(id));
  if (!r) fail(404, '요청을 찾을 수 없어요');
  const mine = r.from_id === user.id || r.to_id === user.id || (r.to_id == null && user.role === 'teacher') || user.role === 'owner';
  if (!mine) fail(403, '내 요청이 아니에요');
  return r;
}
route('GET', '/api/requests', async ({ db, user }) => {
  const cols = `SELECT r.*, f.name AS from_name, f.photo_v AS from_photo_v, f.role AS from_role, t.name AS to_name, t.photo_v AS to_photo_v, rb.name AS reply_name
    FROM requests r JOIN users f ON f.id = r.from_id LEFT JOIN users t ON t.id = r.to_id LEFT JOIN users rb ON rb.id = r.reply_by`;
  const recent = `(r.status != '완료' OR r.updated_at > datetime('now', '-14 days'))`;
  const received = await q.all(db, `${cols} WHERE r.from_id != ? AND (r.to_id = ? ${user.role === 'teacher' ? 'OR r.to_id IS NULL' : ''}) AND ${recent} ORDER BY r.status = '완료', r.id DESC LIMIT 100`, user.id, user.id);
  const sent = await q.all(db, `${cols} WHERE r.from_id = ? AND ${recent} ORDER BY r.status = '완료', r.id DESC LIMIT 100`, user.id);
  // 받을 사람: 원장은 선생님들(모두에게도), 선생님은 원장님
  const people = user.role === 'owner'
    ? await q.all(db, `SELECT id, name, staff_role FROM users WHERE role = 'teacher' AND active = 1 ORDER BY name`)
    : await q.all(db, `SELECT id, name FROM users WHERE role = 'owner' AND active = 1 ORDER BY id`);
  return { received, sent, people, statuses: REQ_STATUS };
});
route('POST', '/api/requests', async ({ env, db, user, body }) => {
  const content = clean(body.content);
  if (!content) fail(400, '요청 내용을 적어 주세요');
  let to = Number(body.to_id) || null;
  if (user.role === 'owner') {
    // 여러 선생님을 고르면 선생님마다 따로 요청이 가요 (각자 상태·회신)
    const ids = [...new Set((Array.isArray(body.to_ids) ? body.to_ids : []).map(Number).filter(Boolean))];
    if (ids.length) {
      const ok = await q.all(db, `SELECT id FROM users WHERE role = 'teacher' AND active = 1 AND id IN (${ids.map(() => '?').join(',')})`, ...ids);
      if (ok.length !== ids.length) fail(400, '받을 선생님을 다시 골라 주세요');
      await db.batch(ok.map((u) => db.prepare('INSERT INTO requests (from_id, to_id, content) VALUES (?, ?, ?)').bind(user.id, u.id, content.slice(0, 2000))));
      await notifySafe(env, db, ok.map((u) => u.id), { title: `📮 ${user.name} 원장님 요청`, body: content.slice(0, 120), url: '/app#/', dedupe: `req|${Date.now()}` });
      return { ok: true, count: ok.length };
    }
    if (to && !(await q.first(db, `SELECT id FROM users WHERE id = ? AND role = 'teacher'`, to))) fail(400, '받을 선생님을 골라 주세요');
  } else {
    const owner = to ? await q.first(db, `SELECT id FROM users WHERE id = ? AND role = 'owner'`, to) : await q.first(db, `SELECT id FROM users WHERE role = 'owner' AND active = 1 ORDER BY id`);
    if (!owner) fail(400, '원장님 계정을 찾을 수 없어요');
    to = owner.id;
  }
  const r = await q.run(db, 'INSERT INTO requests (from_id, to_id, content) VALUES (?, ?, ?)', user.id, to, content.slice(0, 2000));
  await notifySafe(env, db, [to], { title: `📮 ${user.name}${user.role === 'owner' ? ' 원장님' : ' 선생님'} 요청`, body: content.slice(0, 120), url: '/app#/', dedupe: `req|${r.meta.last_row_id}` });
  return { ok: true, id: r.meta.last_row_id };
});
// 상태·회신 메모 바꾸기 (보낸 사람·받은 사람 모두)
route('PATCH', '/api/requests/:id', async ({ env, db, user, body, params }) => {
  const r = await reqFor(db, user, params.id);
  const status = REQ_STATUS.includes(body.status) ? body.status : r.status;
  const replyChanged = 'reply' in body && clean(body.reply) !== (r.reply || null);
  const reply = 'reply' in body ? clean(body.reply) : r.reply;
  await q.run(db, `UPDATE requests SET status = ?, reply = ?, reply_by = ?, replied_at = ?, updated_at = datetime('now') WHERE id = ?`,
    status, reply, replyChanged ? user.id : r.reply_by, replyChanged ? new Date().toISOString().slice(0, 19).replace('T', ' ') : r.replied_at, r.id);
  if (replyChanged || status !== r.status) {
    const other = user.id === r.from_id ? r.to_id : r.from_id;
    await notifySafe(env, db, [other], { title: `📮 요청 ${status}${replyChanged ? ' · 회신' : ''}`, body: `${user.name}: ${(replyChanged ? reply : r.content || '').slice(0, 110)}`, url: '/app#/', dedupe: `reqr|${r.id}|${Date.now()}` });
  }
  return { ok: true };
});
route('DELETE', '/api/requests/:id', async ({ db, user, params }) => {
  const r = await reqFor(db, user, params.id);
  if (r.from_id !== user.id && user.role !== 'owner') fail(403, '보낸 사람만 지울 수 있어요');
  await q.run(db, 'DELETE FROM requests WHERE id = ?', r.id);
  return { ok: true };
});


// ───────── 학생 앱 (/study) ─────────
// 로그인: 원장·감독이 학생 카드에서 아이디·비밀번호를 만들어 줘요. 학생은 앱에서 비밀번호를 바꿀 수 있어요.
// 한 번 로그인하면 180일 동안 앱을 열자마자 바로 들어가져요.
const STUDENT = { roles: ['student'] };
const STUDENT_DAYS = 180;
function checkStudentPw(pw) { if (!pw || String(pw).length < 4) fail(400, '비밀번호는 4자 이상으로 해 주세요'); }
route('GET', '/api/students/:id/app', async ({ db, params }) => {
  const u = await q.first(db, `SELECT id, login_id, active FROM users WHERE student_id = ? AND role = 'student'`, Number(params.id));
  const last = u ? await q.first(db, 'SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', u.id) : null;
  return { on: !!(u && u.active), login_id: u ? u.login_id : null, logged_in: !!(last && last.n) };
}, OM);
// action: save(아이디·비밀번호 만들기/바꾸기) / off(끄기)
route('POST', '/api/students/:id/app', async ({ db, env, user, body, params, request }) => {
  const s = await q.first(db, 'SELECT id, name, student_phone FROM students WHERE id = ?', Number(params.id));
  if (!s) fail(404, '학생을 찾을 수 없어요');
  const u = await q.first(db, `SELECT id, login_id FROM users WHERE student_id = ? AND role = 'student'`, s.id);
  if (body.action === 'off') {
    if (u) { await q.run(db, 'UPDATE users SET active = 0 WHERE id = ?', u.id); await q.run(db, 'DELETE FROM sessions WHERE user_id = ?', u.id); }
    return { ok: true, on: false };
  }
  const loginId = String(body.login_id || '').trim();
  checkLoginId(loginId);
  const dup = await q.first(db, 'SELECT id FROM users WHERE login_id = ?', loginId);
  if (dup && (!u || dup.id !== u.id)) fail(400, '이미 쓰고 있는 아이디예요. 다른 아이디로 해 주세요');
  const pw = String(body.password || '');
  if (!u || pw) checkStudentPw(pw);
  if (u) {
    await q.run(db, `UPDATE users SET login_id = ?, name = ?, active = 1${pw ? ', password_hash = ?' : ''} WHERE id = ?`, ...[loginId, s.name, ...(pw ? [await hashPassword(pw)] : []), u.id]);
    if (pw) await q.run(db, 'DELETE FROM sessions WHERE user_id = ?', u.id);
  } else {
    await q.run(db, `INSERT INTO users (login_id, password_hash, name, role, student_id) VALUES (?, ?, ?, 'student', ?)`, loginId, await hashPassword(pw), s.name, s.id);
  }
  await q.run(db, 'DELETE FROM student_app_fails WHERE student_id = ?', s.id);
  let sent = null;
  if (body.send && pw) {
    if (!s.student_phone) sent = '학생 번호 없음';
    else {
      const settings = await getSettings(db);
      const url = `${new URL(request.url).origin}/study`;
      const r = await sendMessages(env, db, settings, user.id, [{ kind: '학생 앱 안내', student_id: s.id, to: s.student_phone, text: `[${settings.academy_name}] ${s.name} 학생 앱 「새솔 노트」\n${url}\n아이디: ${loginId}\n비밀번호: ${pw}\n처음 들어가면 비밀번호를 바꿔 주세요.`, ka: { key: 'app_info', vars: { 학원: settings.academy_name, 학생: s.name, 아이디: loginId, 비밀번호: pw } } }]);
      sent = r[0].status;
    }
  }
  return { ok: true, on: true, login_id: loginId, sent };
}, OM);
route('POST', '/api/student/login', async ({ db, body }) => {
  const loginId = String(body.login_id || '').trim(), pw = String(body.password || '');
  if (!loginId || !pw) fail(400, '아이디와 비밀번호를 넣어 주세요');
  const u = await q.first(db, `SELECT u.* FROM users u JOIN students s ON s.id = u.student_id WHERE u.login_id = ? AND u.role = 'student' AND u.active = 1 AND s.status = '재원'`, loginId);
  if (!u) fail(401, '아이디 또는 비밀번호가 맞지 않아요');
  const f = await q.first(db, 'SELECT * FROM student_app_fails WHERE student_id = ?', u.student_id);
  if (f && f.lock_until && f.lock_until > new Date().toISOString()) fail(423, '여러 번 틀려서 10분 동안 잠겼어요. 잠시 뒤에 다시 해 주세요');
  if (!(await verifyPassword(pw, u.password_hash))) {
    const n = (f ? f.fails : 0) + 1;
    await q.run(db, `INSERT INTO student_app_fails (student_id, fails, lock_until) VALUES (?, ?, ?) ON CONFLICT (student_id) DO UPDATE SET fails = excluded.fails, lock_until = excluded.lock_until`,
      u.student_id, n >= 5 ? 0 : n, n >= 5 ? new Date(Date.now() + 10 * 60e3).toISOString() : null);
    fail(401, n >= 5 ? '5번 틀려서 10분 동안 잠겼어요' : `아이디 또는 비밀번호가 맞지 않아요 (${n}/5)`);
  }
  await q.run(db, 'DELETE FROM student_app_fails WHERE student_id = ?', u.student_id);
  const token = await createSession(db, u.id, STUDENT_DAYS);
  return json({ ok: true, token, user: { name: u.name, role: 'student' } }, 200, { 'set-cookie': sessionCookie(token, STUDENT_DAYS * 86400, true) });
}, { public: true });
// 학생이 직접 비밀번호 바꾸기
route('POST', '/api/student/password', async ({ db, user, body }) => {
  const u = await q.first(db, 'SELECT * FROM users WHERE id = ?', user.id);
  if (!(await verifyPassword(String(body.old_password || ''), u.password_hash))) fail(400, '지금 비밀번호가 맞지 않아요');
  checkStudentPw(body.new_password);
  if (String(body.new_password) === String(body.old_password)) fail(400, '새 비밀번호를 지금과 다르게 해 주세요');
  await q.run(db, 'UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(String(body.new_password)), u.id);
  await q.run(db, 'DELETE FROM sessions WHERE user_id = ? AND token != ?', u.id, user.token);
  return { ok: true };
}, STUDENT);
// 학생 첫 화면: 안 끝난 숙제(밀린 숙제 + 이번 숙제) + 재시험 일정
route('GET', '/api/student/home', async ({ env, db, user }) => {
  const sid = user.student_id;
  const st = await q.first(db, 'SELECT id, name, school, grade FROM students WHERE id = ?', sid);
  if (!st) fail(404, '학생 정보를 찾을 수 없어요');
  const settings = await getSettings(db);
  const late = await q.all(db, `SELECT h.id, h.item_text, h.status, h.check_date, h.memo, l.date AS src_date, c.name AS course_name, c.subject
    FROM hw_checks h JOIN class_logs l ON l.id = h.src_log_id JOIN courses c ON c.id = h.course_id
    WHERE h.student_id = ? AND h.done_at IS NULL AND h.status IN ('△', '×') ORDER BY h.check_date`, sid);
  // 이번 숙제: 최근 14일 안에 받은 숙제 중 아직 검사 전인 것
  const logs = await q.all(db, `SELECT l.id, l.date, l.homework, l.homework_items, l.course_id, c.name AS course_name, c.subject, n.hw_items AS my_items
    FROM class_logs l JOIN courses c ON c.id = l.course_id JOIN enrollments e ON e.course_id = c.id AND e.student_id = ?
    LEFT JOIN class_log_notes n ON n.log_id = l.id AND n.student_id = ?
    WHERE c.active = 1 AND l.date >= ? AND (IFNULL(l.homework, '') != '' OR IFNULL(l.homework_items, '') != '' OR IFNULL(n.hw_items, '') != '')
    ORDER BY l.date DESC`, sid, sid, addDays(today(), -14));
  const checkedSet = new Set((await q.all(db, `SELECT src_log_id, item_idx FROM hw_checks WHERE student_id = ? AND check_date >= ?`, sid, addDays(today(), -30))).map((x) => `${x.src_log_id}:${x.item_idx}`));
  const seenCourse = new Set();
  const current = [];
  for (const l of logs) {
    if (seenCourse.has(l.course_id)) continue; // 반마다 가장 최근 숙제만
    let objs = [];
    if (l.my_items) { try { objs = JSON.parse(l.my_items).map((t, idx) => ({ text: indivText(t), idx })); } catch {} }
    if (!objs.length) {
      const own = await q.first(db, `SELECT COUNT(*) AS n FROM class_log_notes WHERE log_id = ? AND IFNULL(hw_items, '') != ''`, l.id);
      if (own.n) continue; // 개별 숙제 반인데 내 숙제가 없으면 건너뛰어요
      objs = hwItemsFor(l, sid);
      if (!objs.length && hwItemsOf(l).length) { seenCourse.add(l.course_id); continue; } // 이번 숙제는 다른 학생만 받았어요
    }
    if (!objs.length) continue;
    // 검사가 끝난 건은 빼요 (모두 끝났으면 이 숙제는 안 보여요)
    const open = objs.filter((o) => !checkedSet.has(`${l.id}:${o.idx}`));
    if (!open.length) { if (objs.some((o) => checkedSet.has(`${l.id}:${o.idx}`))) seenCourse.add(l.course_id); continue; }
    seenCourse.add(l.course_id);
    current.push({ log_id: l.id, date: l.date, course_name: l.course_name, subject: l.subject, items: open.map((o) => o.text), idxs: open.map((o) => o.idx), refs: open.map((o) => `hw:${l.id}:${o.idx}`) });
  }
  // 📸 숙제 사진 (건마다): 낸 것 + 최근 채점 결과
  const mySubs = await q.all(db, `SELECT s.*, c.name AS course_name FROM hwi_subs s LEFT JOIN courses c ON c.id = s.course_id WHERE s.student_id = ? AND s.submitted_at >= datetime('now', '-30 days') ORDER BY s.submitted_at DESC`, sid);
  const myPhotos = await hwpPhotos(db, mySubs.map((x) => x.id));
  const subOf = (x) => ({ id: x.id, ref: x.ref, item_text: x.item_text, status: x.status, score: x.score, comment: x.comment, ai: aiStudent(aiParse(x.ai_result)), ai_tries: x.ai_tries || 0, checked_at: x.checked_at, course_name: x.course_name, photos: myPhotos.filter((p) => p.sub_id === x.id).map((p) => p.id), marked: myPhotos.filter((p) => p.sub_id === x.id && p.marked_at).map((p) => p.id) });
  const subByRef = new Map(mySubs.map((x) => [x.ref, x]));
  const shown = new Set();
  const subFor = (ref) => { shown.add(ref); const m = subByRef.get(ref); return m && !m.status ? subOf(m) : null; };
  for (const cu of current) cu.subs = cu.refs.map(subFor);
  for (const x of late) { x.ref = `chk:${x.id}`; x.sub = subFor(x.ref); }
  const retests = await q.all(db, `SELECT w.id, w.date, w.book, w.range, w.score, w.total, w.attempt, w.retest_at, w.retest_memo, c.name AS course_name
    FROM word_tests w LEFT JOIN courses c ON c.id = w.course_id
    WHERE w.student_id = ? AND w.passed = 0 AND w.date >= ? AND NOT EXISTS (SELECT 1 FROM word_tests x WHERE x.parent_id = IFNULL(w.parent_id, w.id) AND x.attempt > w.attempt)
    ORDER BY CASE WHEN w.retest_at IS NULL THEN 1 ELSE 0 END, w.retest_at`, sid, addDays(today(), -60)).then((r) => r.filter((w) => hasRetest(w.book, st.grade)));
  const makeups = await q.all(db, `SELECT m.id, m.date, m.start_time, m.end_time, c.name AS course_name, u.name AS teacher_name FROM makeup_students ms JOIN makeups m ON m.id = ms.makeup_id LEFT JOIN courses c ON c.id = m.course_id LEFT JOIN users u ON u.id = m.teacher_id
    WHERE ms.student_id = ? AND m.status = '예정' AND m.date >= ? ORDER BY m.date, m.start_time`, sid, today());
  // 미리 낸 숙제는 그날이 되어야 보여요
  const online = (await onlineOfStudent(db, sid, addDays(today(), -45), today())).filter((t) => !(t.status === '○' || t.done_late_at)).reverse();
  for (const t of online) { t.ref = `on:${t.id}`; t.sub = subFor(t.ref); }
  const ai_ready = !!env.ANTHROPIC_API_KEY;
  const wh = await q.all(db, `SELECT w.id, w.date, w.book, w.range, w.score, w.total, w.hw_status, c.name AS course_name FROM word_tests w LEFT JOIN courses c ON c.id = w.course_id
    WHERE w.student_id = ? AND w.score < w.total AND IFNULL(w.hw_status, '') != '○' AND w.date >= ?
      AND NOT EXISTS (SELECT 1 FROM word_tests x WHERE x.parent_id = IFNULL(w.parent_id, w.id) AND x.attempt > w.attempt)
    ORDER BY w.date DESC`, sid, addDays(today(), -14));
  const word_hw = wh.filter((w) => wordHwElem(st.grade, w.course_name)).map((w) => ({ ref: `word:${w.id}`, sub: subFor(`word:${w.id}`), id: w.id, date: w.date, course_name: w.course_name, status: w.hw_status, text: wordHwText(w, settings, isElemGrade(st.grade) || isElemCourseName(w.course_name)), wrong: w.total - w.score }));
  const word_tests = (await q.all(db, `SELECT w.id, w.date, w.book, w.range, w.kind, w.tag, w.score, w.total, w.passed, w.attempt, w.photo_v, c.name AS course_name FROM word_tests w LEFT JOIN courses c ON c.id = w.course_id
    WHERE w.student_id = ? AND w.date >= ? ORDER BY w.date DESC, w.id DESC LIMIT 60`, sid, addDays(today(), -WORD_PHOTO_KEEP_DAYS))).map((w) => ({ ...w, passed: !!w.passed, has_photo: !!w.photo_v }));
  const hw_results = mySubs.filter((x) => x.status).slice(0, 10).map(subOf);
  // 💬 선생님이 숙제 검사하며 남긴 메모 (최근 30일)
  const hw_memos = await q.all(db, `SELECT h.id, h.item_text, h.status, h.check_date, h.memo, h.memo_at AS at, c.name AS course_name, c.subject FROM hw_checks h JOIN courses c ON c.id = h.course_id
    WHERE h.student_id = ? AND IFNULL(h.memo, '') != '' AND h.check_date >= ? ORDER BY IFNULL(h.memo_at, h.check_date) DESC LIMIT 15`, sid, addDays(today(), -30));
  // LEDDI 과제 체크에 쓴 메모도 같이 (사진 채점 코멘트로 이미 보이는 것은 빼요)
  const onMemos = await q.all(db, `SELECT o.task_id AS id, t.title AS item_text, o.status, t.assigned_date AS check_date, o.memo, o.checked_at AS at, c.name AS course_name, c.subject
    FROM online_checks o JOIN online_tasks t ON t.id = o.task_id JOIN courses c ON c.id = t.course_id
    WHERE o.student_id = ? AND IFNULL(o.memo, '') != '' AND t.assigned_date >= ?
      AND NOT EXISTS (SELECT 1 FROM hwi_subs x WHERE x.kind = 'on' AND x.check_id = o.task_id AND x.student_id = o.student_id AND x.status IS NOT NULL AND IFNULL(x.comment, '') = IFNULL(o.memo, ''))
    ORDER BY o.checked_at DESC LIMIT 15`, sid, addDays(today(), -30));
  hw_memos.push(...onMemos.map((x) => ({ ...x, leddi: true })));
  hw_memos.sort((a, b) => String(b.at || b.check_date).localeCompare(String(a.at || a.check_date)));
  hw_memos.splice(20);
  // 📑 공개한 시험 분석 (내가 본 시험만): 총평, 문항별 내 결과·학원 정답률
  const myAn = await q.all(db, `SELECT a.id FROM analyses a JOIN analysis_answers x ON x.analysis_id = a.id WHERE a.published = 1 AND x.student_id = ? ORDER BY IFNULL(a.exam_date, a.created_at) DESC LIMIT 6`, sid);
  const analyses = [];
  for (const r of myAn) {
    const f = await analysisFull(db, { role: 'owner' }, r.id);
    const me = f.answers.find((x) => x.student_id === sid);
    const w = new Set(parseWrong(me && me.wrong));
    analyses.push({ id: f.analysis.id, kind: f.analysis.kind, title: f.analysis.title, subject: f.analysis.subject, exam_date: f.analysis.exam_date, scope: f.analysis.scope, summary: f.analysis.summary, total_points: f.total_points, avg: f.avg, my_score: me ? me.score : null, absent: me ? !!me.absent : false, comment: me ? me.comment || null : null, took: f.took,
      items: f.items.map((it) => ({ no: it.no, points: it.points, unit: it.unit, qtype: it.qtype, difficulty: it.difficulty, nat_rate: it.nat_rate, acad_rate: it.acad_rate, mine: me && !me.absent ? (w.has(it.no) ? 'x' : 'o') : null })) });
  }
  // 🏆 공개한 시험 점수 (메모는 선생님용이라 빼요)
  const exams = await q.all(db, `SELECT id, exam_date, kind, title, subject, score, max_score, grade_text, rank_text, avg_score FROM exam_scores WHERE student_id = ? AND published = 1 ORDER BY exam_date DESC, id DESC LIMIT 40`, sid);
  return { today: today(), academy: settings.academy_name, student: st, late, current, hw_results, hw_memos, word_hw, exams, analyses, word_tests, retests, makeups, online, rec_ready: !!env.REC, ai_ready };
}, STUDENT);

// ───────── 오늘 할 일 ─────────
// 학원 업무(원장이 정함): 담당자 한 명 또는 모든 선생님. 보고가 필요한 업무는 완료할 때 보고를 남기고, 원장이 확인해요.
// 내 할 일: 나만 보여요.
const TASK_REPEATS = ['once', 'daily', 'weekly'];
function taskOn(t, date) {
  if (t.repeat === 'daily') return (t.date || '') <= date;
  if (t.repeat === 'weekly') return (t.date || '') <= date && String(t.days || '').split(',').includes(weekdayOf(date));
  return t.date === date;
}
function cleanTask(body, isAcademy) {
  const title = clean(body.title);
  if (!title) fail(400, '할 일을 적어 주세요');
  const repeat = TASK_REPEATS.includes(body.repeat) ? body.repeat : 'once';
  const days = repeat === 'weekly' ? String(body.days || '').split(',').map((x) => x.trim()).filter((x) => WEEK.includes(x)).join(',') : null;
  if (repeat === 'weekly' && !days) fail(400, '요일을 하나 이상 골라 주세요');
  return {
    title: title.slice(0, 200), memo: clean(body.memo), repeat, days,
    date: isDate(body.date) ? body.date : today(),
    needs_report: isAcademy && body.needs_report ? 1 : 0,
    assignee_id: isAcademy && Number(body.assignee_id) ? Number(body.assignee_id) : null,
  };
}
async function staffList(db) {
  return q.all(db, `SELECT id, name, role, staff_role, photo_v FROM users WHERE active = 1 AND role IN ('owner', 'teacher') ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, name`);
}
route('GET', '/api/tasks/today', async ({ db, user, query }) => {
  const date = isDate(query.date) ? query.date : today();
  const all = await q.all(db, `SELECT t.*, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
    WHERE t.active = 1 AND ((t.scope = 'personal' AND t.created_by = ?) OR (t.scope = 'academy' AND (t.assignee_id IS NULL OR t.assignee_id = ?)))
    ORDER BY t.scope, t.id`, user.id, user.id);
  const done = await q.all(db, 'SELECT * FROM task_done WHERE user_id = ? AND (date = ? OR task_id IN (SELECT id FROM tasks WHERE repeat = \'once\' AND active = 1))', user.id, date);
  const doneMap = new Map(done.map((x) => [`${x.task_id}|${x.date}`, x]));
  const onceDone = new Set(done.map((x) => x.task_id));
  const mine = [];
  for (const t of all) {
    if (t.scope === 'academy' && t.assignee_id == null && user.role === 'owner' && t.created_by === user.id) continue; // 원장이 모두에게 준 업무는 현황으로 봐요
    let late = false;
    if (t.repeat === 'once') {
      if (t.date > date) continue;
      if (t.date < date) { if (onceDone.has(t.id)) continue; late = true; } // 못 한 일은 다음 날로 넘어와요
    } else if (!taskOn(t, date)) continue;
    const dkey = t.repeat === 'once' ? t.date : date;
    const d = doneMap.get(`${t.id}|${dkey}`) || null;
    mine.push({ ...t, late, done: d ? { id: d.id, done_at: d.done_at, report: d.report, report_status: d.report_status, checked_at: d.checked_at } : null, done_date: dkey });
  }
  const out = { date, weekday: weekdayOf(date), mine };
  if (user.role === 'owner') {
    const staff = await staffList(db);
    const academy = await q.all(db, `SELECT * FROM tasks WHERE scope = 'academy' AND active = 1 ORDER BY id`);
    const rows = await q.all(db, `SELECT d.*, t.title, t.needs_report, u.name AS user_name, u.photo_v AS user_photo_v FROM task_done d JOIN tasks t ON t.id = d.task_id JOIN users u ON u.id = d.user_id WHERE t.scope = 'academy' AND (d.date = ? OR d.report_status = 'sent')`, date);
    const byKey = new Map(rows.map((r) => [`${r.task_id}|${r.user_id}|${r.date}`, r]));
    out.board = academy.filter((t) => (t.repeat === 'once' ? t.date <= date : taskOn(t, date))).map((t) => {
      const people = (t.assignee_id ? staff.filter((u) => u.id === t.assignee_id) : staff.filter((u) => u.role !== 'owner'));
      const dkey = t.repeat === 'once' ? t.date : date;
      const list = people.map((u) => { const r = byKey.get(`${t.id}|${u.id}|${dkey}`); return { user_id: u.id, name: u.name, photo_v: u.photo_v, done: !!r, report_status: r ? r.report_status : null }; });
      return { ...t, people: list, done_count: list.filter((x) => x.done).length };
    }).filter((t) => t.repeat !== 'once' || t.date === date || t.done_count < t.people.length);
    out.reports = rows.filter((r) => r.report_status === 'sent').sort((a, b) => b.done_at.localeCompare(a.done_at));
    out.staff = staff;
  }
  return out;
});
route('GET', '/api/tasks', async ({ db, user }) => {
  const personal = await q.all(db, `SELECT * FROM tasks WHERE scope = 'personal' AND created_by = ? AND active = 1 ORDER BY id DESC`, user.id);
  const out = { personal };
  if (user.role === 'owner') {
    out.academy = await q.all(db, `SELECT t.*, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.scope = 'academy' AND t.active = 1 ORDER BY t.id DESC`);
    out.staff = await staffList(db);
  }
  return out;
});
route('POST', '/api/tasks', async ({ db, user, body }) => {
  const academy = body.scope === 'academy';
  if (academy && user.role !== 'owner') fail(403, '학원 업무는 원장님만 정할 수 있어요');
  const t = cleanTask(body, academy);
  const r = await q.run(db, 'INSERT INTO tasks (scope, title, memo, assignee_id, repeat, days, date, needs_report, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    academy ? 'academy' : 'personal', t.title, t.memo, t.assignee_id, t.repeat, t.days, t.date, t.needs_report, user.id);
  return { ok: true, id: r.meta.last_row_id };
});
async function myTask(db, user, id) {
  const t = await q.first(db, 'SELECT * FROM tasks WHERE id = ?', Number(id));
  if (!t) fail(404, '할 일을 찾을 수 없어요');
  if (t.scope === 'academy' ? user.role !== 'owner' : t.created_by !== user.id) fail(403, '고칠 수 없는 할 일이에요');
  return t;
}
route('PATCH', '/api/tasks/:id', async ({ db, user, body, params }) => {
  const t0 = await myTask(db, user, params.id);
  const t = cleanTask({ ...t0, ...body }, t0.scope === 'academy');
  await q.run(db, 'UPDATE tasks SET title = ?, memo = ?, assignee_id = ?, repeat = ?, days = ?, date = ?, needs_report = ? WHERE id = ?', t.title, t.memo, t.assignee_id, t.repeat, t.days, t.date, t.needs_report, t0.id);
  return { ok: true };
});
route('DELETE', '/api/tasks/:id', async ({ db, user, params }) => {
  const t = await myTask(db, user, params.id);
  await q.run(db, 'UPDATE tasks SET active = 0 WHERE id = ?', t.id);
  return { ok: true };
});
// 완료 표시 (보고가 필요한 업무면 report 를 함께 보내요)
route('POST', '/api/tasks/:id/done', async ({ db, user, body, params }) => {
  const t = await q.first(db, 'SELECT * FROM tasks WHERE id = ? AND active = 1', Number(params.id));
  if (!t) fail(404, '할 일을 찾을 수 없어요');
  const mineOk = t.scope === 'personal' ? t.created_by === user.id : (t.assignee_id == null || t.assignee_id === user.id);
  if (!mineOk) fail(403, '내 할 일이 아니에요');
  const date = t.repeat === 'once' ? t.date : (isDate(body.date) ? body.date : today());
  const report = clean(body.report);
  const status = t.scope === 'academy' && t.needs_report ? 'sent' : null;
  if (status && !report) fail(400, '원장님께 보고할 내용을 적어 주세요');
  await q.run(db, `INSERT INTO task_done (task_id, user_id, date, report, report_status) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (task_id, user_id, date) DO UPDATE SET report = excluded.report, report_status = excluded.report_status, done_at = datetime('now'), checked_at = NULL`, t.id, user.id, date, report, status);
  return { ok: true, reported: !!status };
});
route('DELETE', '/api/tasks/:id/done', async ({ db, user, params, query }) => {
  const t = await q.first(db, 'SELECT * FROM tasks WHERE id = ?', Number(params.id));
  if (!t) fail(404, '할 일을 찾을 수 없어요');
  const date = t.repeat === 'once' ? t.date : (isDate(query.date) ? query.date : today());
  await q.run(db, 'DELETE FROM task_done WHERE task_id = ? AND user_id = ? AND date = ?', t.id, user.id, date);
  return { ok: true };
});
// 원장: 보고 확인
route('POST', '/api/task-done/:id/check', async ({ db, params }) => {
  await q.run(db, `UPDATE task_done SET report_status = 'checked', checked_at = datetime('now') WHERE id = ?`, Number(params.id));
  return { ok: true };
}, OWNER);

// ───────── 반(강좌) ─────────

route('GET', '/api/courses', async ({ db, user, query }) => {
  const where = [];
  const params = [];
  if (!seesAll(user)) where.push('c.teacher_id = ?'), params.push(user.id);
  if (query.active !== 'all') where.push('c.active = 1');
  const courses = await q.all(
    db,
    `SELECT c.*, u.name AS teacher_name, u.photo_v AS teacher_photo_v,
      (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = c.id AND s.status = '재원') AS student_count
     FROM courses c LEFT JOIN users u ON u.id = c.teacher_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY c.active DESC, c.subject, c.name`,
    ...params
  );
  if (!(await viewOf(db, user)).fees) for (const c of courses) delete c.fee;
  return { courses, subjects: SUBJECTS };
});

route('GET', '/api/courses/:id', async ({ db, user, params }) => {
  const course = await mustSeeCourse(db, user, Number(params.id));
  const students = await q.all(db, `SELECT s.id, s.name, s.school, s.grade, s.status, s.photo_v FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? ORDER BY s.name`, course.id);
  return { course, students };
});

// 학생 넣기·빼기 창: 가벼운 재원생 목록 (수납·교재 계산 없이 이름·학교·학년만)
route('GET', '/api/courses/:id/pick', async ({ db, user, params }) => {
  const course = await mustSeeCourse(db, user, Number(params.id));
  const [cur, all] = await Promise.all([
    q.all(db, `SELECT s.id, s.name, s.school, s.grade, s.status FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? ORDER BY s.name`, course.id),
    q.all(db, `SELECT s.id, s.name, s.school, s.grade, s.status FROM students s WHERE s.status = '재원' ORDER BY s.name`),
  ]);
  return { students: cur, all };
}, OM);

// 요일별 수업 시간: { "월": { start: "18:00", end: "20:00" }, "수": { start: "19:00", end: "21:00" } }
const isTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || ''));
function parseTimes(raw) {
  if (!raw) return {};
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}
// 그 요일의 시작·끝 시간 (요일별 시간이 없으면 반 기본 시간)
function timeOn(c, wd) {
  const t = parseTimes(c.times)[wd];
  return { start: (t && t.start) || c.start_time || '', end: (t && t.end) || c.end_time || '' };
}
function withTodayTime(list, wd) {
  for (const c of list) {
    const t = timeOn(c, wd);
    c.start_time = t.start;
    c.end_time = t.end;
  }
  return list.sort((a, b) => (a.start_time || '99').localeCompare(b.start_time || '99') || a.name.localeCompare(b.name));
}

function courseValues(body, base = {}) {
  const v = { ...base };
  for (const f of ['name', 'subject', 'days', 'start_time', 'end_time', 'room']) if (f in body) v[f] = clean(body[f]);
  if ('times' in body) {
    const src = parseTimes(body.times);
    const times = {};
    for (const d of WEEK) {
      if (!src[d]) continue;
      const start = isTime(src[d].start) ? src[d].start : null;
      const end = isTime(src[d].end) ? src[d].end : null;
      if (start && end && end <= start) fail(400, `${d}요일 끝 시간이 시작 시간보다 빨라요`);
      times[d] = { start, end };
    }
    const order = ['월', '화', '수', '목', '금', '토', '일'];
    const days = order.filter((d) => times[d]);
    v.days = days.join(',');
    v.times = days.length ? JSON.stringify(Object.fromEntries(days.map((d) => [d, times[d]]))) : null;
    // 예전 칸(대표 시간)도 첫 요일 시간으로 맞춰 둡니다
    v.start_time = days.length ? times[days[0]].start : null;
    v.end_time = days.length ? times[days[0]].end : null;
  }
  if ('fee' in body) v.fee = body.fee === '' || body.fee == null ? null : money(body.fee);
  if ('teacher_id' in body) v.teacher_id = body.teacher_id ? Number(body.teacher_id) : null;
  if ('active' in body) v.active = body.active ? 1 : 0;
  if ('period_start' in body) v.period_start = isDate(body.period_start) ? body.period_start : null;
  if ('period_end' in body) v.period_end = isDate(body.period_end) ? body.period_end : null;
  if (v.period_start && v.period_end && v.period_end < v.period_start) fail(400, '종료일이 시작일보다 빨라요');
  if (!v.name) fail(400, '반 이름을 입력해 주세요');
  if (!SUBJECTS.includes(v.subject)) fail(400, '과목을 골라 주세요');
  if (v.days) v.days = v.days.split(/[,\s]+/).filter((d) => WEEK.includes(d)).join(',');
  return v;
}
const COURSE_FIELDS = ['name', 'subject', 'teacher_id', 'days', 'times', 'start_time', 'end_time', 'room', 'fee', 'active', 'period_start', 'period_end'];

route(
  'POST',
  '/api/courses',
  async ({ db, body }) => {
    const v = courseValues(body, { active: 1 });
    const r = await q.run(db, `INSERT INTO courses (${COURSE_FIELDS.join(',')}) VALUES (${COURSE_FIELDS.map(() => '?').join(',')})`, ...COURSE_FIELDS.map((f) => v[f] ?? null));
    return { ok: true, id: r.meta.last_row_id };
  },
  OWNER
);

route(
  'PATCH',
  '/api/courses/:id',
  async ({ db, body, params }) => {
    const cur = await q.first(db, 'SELECT * FROM courses WHERE id = ?', Number(params.id));
    if (!cur) fail(404, '반을 찾을 수 없어요');
    const v = courseValues(body, cur);
    await q.run(db, `UPDATE courses SET ${COURSE_FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, ...COURSE_FIELDS.map((f) => v[f] ?? null), cur.id);
    return { ok: true };
  },
  OWNER
);

route(
  'PUT',
  '/api/courses/:id/students',
  async ({ db, body, params }) => {
    const id = Number(params.id);
    if (!(await q.first(db, 'SELECT id FROM courses WHERE id = ?', id))) fail(404, '반을 찾을 수 없어요');
    const ids = [...new Set((body.student_ids || []).map(Number).filter(Boolean))];
    const course = await q.first(db, 'SELECT subject FROM courses WHERE id = ?', id);
    const before = new Set((await q.all(db, 'SELECT student_id FROM enrollments WHERE course_id = ?', id)).map((r) => r.student_id));
    const added = ids.filter((sid) => !before.has(sid));
    const keep = new Set(ids);
    const removed = [...before].filter((sid) => !keep.has(sid));
    const t = today();
    // 뺀 학생만 지우고 새 학생만 넣어요 (남는 학생의 개별 수강료는 그대로)
    await db.batch([
      ...removed.map((sid) => db.prepare('DELETE FROM enrollments WHERE course_id = ? AND student_id = ?').bind(id, sid)),
      ...added.map((sid) => db.prepare('INSERT OR IGNORE INTO enrollments (course_id, student_id, joined_at) VALUES (?, ?, ?)').bind(id, sid, t)),
      // 새로 들어온 학생: 그 과목 등록일이 없거나 퇴원했던 경우 오늘로 다시 등록
      ...added.map((sid) => db.prepare(`INSERT INTO student_subjects (student_id, subject, start_date) VALUES (?, ?, ?)
        ON CONFLICT (student_id, subject) DO UPDATE SET start_date = CASE WHEN student_subjects.end_date IS NOT NULL OR student_subjects.start_date IS NULL THEN excluded.start_date ELSE student_subjects.start_date END, end_date = NULL`).bind(sid, course.subject, t)),
    ]);
    return { ok: true, count: ids.length, added: added.length, removed: removed.length };
  },
  OM
);

// ───────── 수업 날짜·시간 변경 (고등부) ─────────
// 원래 수업(orig_date)을 다른 날·시간(new_date)으로 옮겨요. 같은 날이면 시간만 바뀌어요.
// 옮긴 날에는 수업 목록·출결·일지에 나오고, 원래 날에는 빠져요 (일지 안 쓴 수업으로도 안 세요).
async function changesBetween(db, from, to) {
  return q.all(db, `SELECT * FROM course_changes WHERE (orig_date BETWEEN ? AND ?) OR (new_date BETWEEN ? AND ?)`, from, to, from, to);
}
function sessionOn(c, date, changes) {
  const moved = changes.find((x) => x.course_id === c.id && x.new_date === date);
  if (moved) {
    const base = timeOn(c, weekdayOf(moved.orig_date));
    return { meets: true, start: moved.start_time || base.start, end: moved.end_time || base.end, change: moved };
  }
  if (changes.some((x) => x.course_id === c.id && x.orig_date === date && x.new_date !== date)) return { meets: false, movedTo: changes.find((x) => x.course_id === c.id && x.orig_date === date) };
  // 운영 기간(시작일~종료일)을 정한 반은 그 기간에만 수업이 있어요
  if ((c.period_start && date < c.period_start) || (c.period_end && date > c.period_end)) return { meets: false, outOfPeriod: true };
  const wd = weekdayOf(date);
  if (!(',' + (c.days || '') + ',').includes(',' + wd + ',')) return { meets: false };
  const t = timeOn(c, wd);
  return { meets: true, start: t.start, end: t.end, change: null };
}
// 그날 열리는 수업만 골라서 시간을 맞춰 줘요
async function coursesOnDate(db, list, date) {
  const ch = await changesBetween(db, date, date);
  const out = [];
  for (const c of list) {
    const ss = sessionOn(c, date, ch);
    if (!ss.meets) continue;
    c.start_time = ss.start; c.end_time = ss.end;
    if (ss.change) c.change = { id: ss.change.id, orig_date: ss.change.orig_date, new_date: ss.change.new_date, reason: ss.change.reason };
    out.push(c);
  }
  return out.sort((a, b) => (a.start_time || '99').localeCompare(b.start_time || '99') || a.name.localeCompare(b.name));
}
function isHighCourse(c, grades = []) {
  const n = String(c.name || '');
  if (/고등|^H|고\s?[1-3]|여고|고교|고_|고-/.test(n)) return true;
  if (/초등|중등|^M|^E|유치/.test(n)) return false;
  return grades.length > 0 && grades.filter((g) => /^고|고\s?[1-3]/.test(String(g || ''))).length * 2 >= grades.length;
}
route('GET', '/api/courses/:id/changes', async ({ db, user, params }) => {
  const c = await mustSeeCourse(db, user, Number(params.id));
  const grades = (await q.all(db, `SELECT s.grade FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? AND s.status = '재원'`, c.id)).map((x) => x.grade);
  const list = await q.all(db, `SELECT k.*, u.name AS created_by_name FROM course_changes k LEFT JOIN users u ON u.id = k.created_by WHERE k.course_id = ? AND (k.orig_date >= ? OR k.new_date >= ?) ORDER BY k.orig_date`, c.id, addDays(today(), -60), addDays(today(), -60));
  return { high: isHighCourse(c, grades), changes: list };
});
route('POST', '/api/courses/:id/changes', async ({ db, user, body, params }) => {
  const c = await mustSeeCourse(db, user, Number(params.id));
  if (!isDate(body.orig_date)) fail(400, '원래 수업 날짜를 골라 주세요');
  if (!isDate(body.new_date)) fail(400, '바뀐 수업 날짜를 골라 주세요');
  const reason = clean(body.reason);
  if (!reason) fail(400, '바꾼 사유를 적어 주세요');
  const st = isTime(body.start_time) ? body.start_time : null, en = isTime(body.end_time) ? body.end_time : null;
  if (!st) fail(400, '바뀐 시작 시간을 골라 주세요');
  if (en && en <= st) fail(400, '끝 시간이 시작 시간보다 빨라요');
  const orig = sessionOn(c, body.orig_date, (await changesBetween(db, body.orig_date, body.orig_date)).filter((x) => x.orig_date !== body.orig_date));
  if (!orig.meets) fail(400, `${prettyDate(body.orig_date)}에는 이 반 수업이 없어요`);
  if (body.new_date !== body.orig_date) {
    const clash = await q.first(db, 'SELECT id FROM course_changes WHERE course_id = ? AND new_date = ? AND orig_date != ?', c.id, body.new_date, body.orig_date);
    if (clash) fail(400, `${prettyDate(body.new_date)}로 옮긴 수업이 이미 있어요`);
  }
  await q.run(db, `INSERT INTO course_changes (course_id, orig_date, new_date, start_time, end_time, reason, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (course_id, orig_date) DO UPDATE SET new_date = excluded.new_date, start_time = excluded.start_time, end_time = excluded.end_time, reason = excluded.reason, created_by = excluded.created_by, created_at = datetime('now')`,
    c.id, body.orig_date, body.new_date, st, en, reason.slice(0, 300), user.id);
  return { ok: true };
});
route('DELETE', '/api/course-changes/:id', async ({ db, user, params }) => {
  const k = await q.first(db, 'SELECT * FROM course_changes WHERE id = ?', Number(params.id));
  if (!k) fail(404, '변경 기록을 찾을 수 없어요');
  await mustSeeCourse(db, user, k.course_id);
  await q.run(db, 'DELETE FROM course_changes WHERE id = ?', k.id);
  return { ok: true };
});

// ───────── 출결 알림 ─────────

route('GET', '/api/attendance/today', async ({ db, user, query }) => {
  const date = isDate(query.date) ? query.date : today();
  const wd = weekdayOf(date);
  const params = [date, wd];
  let mine = '';
  if (!seesAll(user)) (mine = 'AND c.teacher_id = ?'), params.push(user.id);
  const courses = await q.all(
    db,
    `SELECT c.id, c.name, c.subject, c.days, c.start_time, c.end_time, c.times, c.room, c.teacher_id, c.period_start, c.period_end, u.name AS teacher_name, u.photo_v AS teacher_photo_v,
      (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = c.id AND s.status = '재원') AS student_count,
      (SELECT COUNT(*) FROM attendance a WHERE a.course_id = c.id AND a.date = ?) AS checked_count
     FROM courses c LEFT JOIN users u ON u.id = c.teacher_id
     WHERE c.active = 1 ${mine}
     ORDER BY c.start_time, c.name`,
    ...params.filter((x) => x !== wd)
  );
  const moved = (await changesBetween(db, date, date)).filter((x) => x.orig_date === date && x.new_date !== date);
  const ids = new Set(courses.map((c) => c.id));
  return { date, weekday: wd, courses: (await coursesOnDate(db, courses, date)).map((c) => ({ ...c, online: ONLINE_RE.test(c.name || '') })),
    moved_away: moved.filter((x) => ids.has(x.course_id)).map((x) => ({ ...x, course_name: courses.find((c) => c.id === x.course_id).name })) };
});

route('GET', '/api/attendance', async ({ db, user, query }) => {
  const course = await mustSeeCourse(db, user, Number(query.course_id));
  const date = isDate(query.date) ? query.date : today();
  const rows = await q.all(
    db,
    `SELECT s.id AS student_id, s.name, s.school, s.grade, s.photo_v, ${PHONES}, a.status, a.memo, a.notified_status, a.auto_from, af.name AS auto_from_name, af.start_time AS auto_from_start, af.times AS auto_from_times
     FROM enrollments e JOIN students s ON s.id = e.student_id
     LEFT JOIN attendance a ON a.course_id = e.course_id AND a.student_id = s.id AND a.date = ?
     LEFT JOIN courses af ON af.id = a.auto_from
     WHERE e.course_id = ? AND s.status = '재원'
     ORDER BY s.name`,
    date,
    course.id
  );
  for (const r of rows) {
    r.has_phone = recipients(r).length > 0;
    if (r.auto_from) r.auto_from_start = timeOn({ times: r.auto_from_times, start_time: r.auto_from_start }, weekdayOf(date)).start;
    delete r.auto_from_times;
    delete r.father_phone, delete r.mother_phone, delete r.sms_target;
  }
  return { course, date, rows };
});

// 문자 미리 보기: 보내기 전에 어떤 문자가 누구에게 가는지 돌려줘요 (저장·발송 안 함)
async function smsPreview(db, user, settings, msgs) {
  const ids = [...new Set(msgs.map((m) => m.student_id).filter(Boolean))];
  const names = new Map(ids.length ? (await q.all(db, `SELECT id, name FROM students WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids)).map((x) => [x.id, x.name]) : []);
  return { dry_run: true, send_mode: settings.send_mode, messages: msgs.map((m) => ({ kind: m.kind, student_id: m.student_id || null, student_name: names.get(m.student_id) || null, to: m.to ? (seesAll(user) ? m.to : maskPhone(m.to)) : null, text: m.text })) };
}
// 같은 날 앞 수업(예: 3시 수학)에 출석·지각으로 체크하면, 그 학생의 뒤 수업(4시 영어)에 '출석'이 자동으로 들어가요.
// 자동으로 들어간 출석은 알림을 보낸 걸로 쳐서, 뒤 수업 알림은 앞 수업에 안 온 학생에게만 가요.
// 앞 수업을 결석으로 바꾸면 자동으로 넣었던 출석은 지워요 (뒤 수업 선생님이 고친 기록은 그대로).
async function linkLaterAttendance(db, user, course, date, records) {
  const wd = weekdayOf(date);
  const chg = await changesBetween(db, date, date);
  const mySs = sessionOn(course, date, chg);
  const myStart = mySs.meets ? mySs.start : timeOn(course, wd).start;
  if (!myStart) return [];
  const came = records.filter((r) => r.status === '출석' || r.status === '지각').map((r) => Number(r.student_id));
  const gone = records.filter((r) => r.status === '결석').map((r) => Number(r.student_id));
  const stmts = [];
  if (gone.length) stmts.push(db.prepare(`DELETE FROM attendance WHERE date = ? AND auto_from = ? AND student_id IN (${gone.map(() => '?').join(',')})`).bind(date, course.id, ...gone));
  const out = [];
  if (came.length) {
    const later = await q.all(db, `SELECT c.*, e.student_id FROM enrollments e JOIN courses c ON c.id = e.course_id
      WHERE c.active = 1 AND c.id != ? AND e.student_id IN (${came.map(() => '?').join(',')})`, course.id, ...came);
    const have = new Set((await q.all(db, `SELECT course_id, student_id FROM attendance WHERE date = ? AND student_id IN (${came.map(() => '?').join(',')})`, date, ...came)).map((x) => `${x.course_id}|${x.student_id}`));
    for (const c of later) {
      const ss = sessionOn(c, date, chg);
      if (!ss.meets) continue;
      const st = ss.start;
      if (!st || st <= myStart || have.has(`${c.id}|${c.student_id}`)) continue;
      stmts.push(db.prepare(`INSERT OR IGNORE INTO attendance (course_id, student_id, date, status, memo, checked_by, notified_status, auto_from, updated_at) VALUES (?, ?, ?, '출석', NULL, ?, '출석', ?, datetime('now'))`).bind(c.id, c.student_id, date, user.id, course.id));
      out.push({ student_id: c.student_id, course_id: c.id, course_name: c.name, start: st });
    }
  }
  if (stmts.length) await db.batch(stmts);
  return out;
}

route('POST', '/api/attendance', async ({ db, env, user, body }) => {
  const course = await mustSeeCourse(db, user, Number(body.course_id));
  const date = isDate(body.date) ? body.date : today();
  const records = (body.records || []).filter((r) => ATT_STATUS.includes(r.status));
  if (!records.length) fail(400, '출결을 하나 이상 골라 주세요');

  const enrolled = new Map((await q.all(db, `SELECT s.id, s.name, ${PHONES} FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ?`, course.id)).map((s) => [s.id, s]));
  const existing = new Map((await q.all(db, 'SELECT student_id, notified_status FROM attendance WHERE course_id = ? AND date = ?', course.id, date)).map((r) => [r.student_id, r.notified_status]));

  const settings = await getSettings(db);
  const toNotify = [];
  const stmts = [];
  for (const r of records) {
    const sid = Number(r.student_id);
    const st = enrolled.get(sid);
    if (!st) continue;
    const memo = clean(r.memo);
    stmts.push(
      db
        .prepare(
          `INSERT INTO attendance (course_id, student_id, date, status, memo, checked_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT (course_id, student_id, date) DO UPDATE SET status = excluded.status, memo = excluded.memo, checked_by = excluded.checked_by, updated_at = excluded.updated_at,
             auto_from = CASE WHEN attendance.status = excluded.status AND IFNULL(attendance.memo, '') = IFNULL(excluded.memo, '') THEN attendance.auto_from ELSE NULL END`
        )
        .bind(course.id, sid, date, r.status, memo, user.id)
    );
    const wants = body.send && (r.status !== '출석' || body.include_present);
    if (wants && existing.get(sid) !== r.status) {
      toNotify.push(
        ...messagesFor(st, {
          kind: '출결',
          ref_type: 'attendance',
          ka: { key: 'attendance', vars: { 학원: settings.academy_name, 학생: st.name, 날짜: prettyDate(date), 반: course.name, 상태: r.status, 메모: memo || '' } },
          text: fillTemplate(settings.tpl_attendance, {
            학원: settings.academy_name,
            학생: st.name,
            날짜: prettyDate(date),
            반: course.name,
            상태: r.status,
            메모: memo ? `\n(${memo})` : '',
          }),
        })
      );
    }
  }
  if (body.dry_run) return smsPreview(db, user, settings, toNotify);
  await db.batch(stmts);
  const results = await sendMessages(env, db, settings, user.id, toNotify);
  const okIds = [...new Set(toNotify.filter((m, i) => results[i].status !== '실패').map((m) => m.student_id))];
  const marks = okIds.map((sid) => db.prepare('UPDATE attendance SET notified_status = status WHERE course_id = ? AND student_id = ? AND date = ?').bind(course.id, sid, date));
  if (marks.length) await db.batch(marks);
  const linked = await linkLaterAttendance(db, user, course, date, records);
  return {
    ok: true,
    saved: stmts.length,
    linked,
    messages: toNotify.map((m, i) => ({ student_id: m.student_id, text: m.text, to: seesAll(user) ? m.to : maskPhone(m.to), ...results[i] })),
  };
});

// ───────── 💳 교육비 납부 현황 (원장 전용): 원장님 엑셀 항목 그대로 · 현금영수증 번호·금액 ─────────
const SUBJ_SHORT = { 국어: '국', 영어: '영', 수학: '수' };
const addMonthsStr = (m, n) => { const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const CR_METHODS_DEFAULT = ['영주사랑 상품권', '계좌', '계좌이체', '현금'];
const PAY_METHODS_ALL = ['계좌', '계좌이체', '현금', '영주사랑 상품권', '영주사랑 모바일', '지역화폐', '신용카드', '카드', '기타'];
route('GET', '/api/tuition-board', async ({ db, query }) => {
  const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : today().slice(0, 7);
  const settings = await getSettings(db);
  const di = discountItems(settings), xi = extraItems(settings);
  const ratio = (() => { try { return JSON.parse(settings.tuition_ratio || '{}') || {}; } catch { return {}; } })();
  // 현금영수증을 발급해야 하는 결제 방법 (원장님 설정)
  const crMethods = (() => { try { const a = JSON.parse(settings.cr_methods || 'null'); return Array.isArray(a) ? a : CR_METHODS_DEFAULT; } catch { return CR_METHODS_DEFAULT; } })();
  const crSet = new Set(crMethods);
  const needCr = (m) => String(m || '').split(/\s*,\s*/).some((x) => crSet.has(x));
  const owner = await q.first(db, `SELECT id, name FROM users WHERE role = 'owner' ORDER BY id LIMIT 1`);
  const pays = await q.all(db, `SELECT * FROM payments WHERE kind = '교육비' AND month = ? ORDER BY paid_date, id`, month);
  const paidIds = new Set(pays.map((p) => p.student_id));
  const students = (await q.all(db, `SELECT id, name, school, grade, status, family_id, cr_no FROM students`)).filter((s) => s.status === '재원' || paidIds.has(s.id));
  const enr = await q.all(db, `SELECT e.student_id, c.id AS course_id, c.name AS course_name, c.subject, c.teacher_id, IFNULL(e.fee, c.fee) AS fee FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.active = 1`);
  const sd = await q.all(db, 'SELECT student_id, item_id FROM student_discounts');
  const crs = await q.all(db, 'SELECT * FROM cash_receipts WHERE month = ? ORDER BY id', month);
  const tUsers = new Map((await q.all(db, `SELECT id, name FROM users WHERE role IN ('owner','teacher')`)).map((u) => [u.id, u.name]));
  const teacherTotals = new Map();
  const tc = await tuitionCtx(db, month);
  const rows = students.map((s) => {
    const my = enr.filter((e) => e.student_id === s.id);
    const subj = { 국: 0, 영: 0, 수: 0 }, byT = {};
    let gross = 0;
    const mine = new Set(sd.filter((x) => x.student_id === s.id).map((x) => x.item_id));
    const dis = di.filter((i) => mine.has(i.id));
    const FAM = /형제|자매|남매|가족/;
    const sib = dis.filter((i) => FAM.test(i.name || '')).reduce((a, i) => a + (Number(i.amount) || 0), 0);
    const sub = dis.filter((i) => !FAM.test(i.name || '')).reduce((a, i) => a + (Number(i.amount) || 0), 0);
    const extra = xi.filter((i) => mine.has(i.id)).reduce((a, i) => a + (Number(i.amount) || 0), 0);
    // 선생님 매출 = 반 수강료 − 나눠 맡은 할인 (원장님 규칙)
    //  · 과목 할인: 과목 수대로 똑같이 (2과목 2만 → 1만씩). 3과목 이상이고 국어가 있으면 국어 2만, 나머지는 다른 과목끼리 똑같이 (4만 → 영1·수1·국2, 5만 → 영1.5·수1.5·국2)
    //  · 가족(형제) 할인·추가 수업료: 과목 수대로 똑같이
    const paidC = my.filter((e) => (Number(e.fee) || 0) > 0);
    const share = new Map(paidC.map((e) => [e, 0]));
    const even = (amt, list) => { if (!list.length || !amt) return; const base = Math.floor(amt / list.length); let left = amt - base * list.length; list.forEach((e) => { const add = left > 0 ? 1 : 0; left -= add; share.set(e, share.get(e) + base + add); }); };
    const kor = paidC.filter((e) => e.subject === '국어');
    if (sub && paidC.length >= 3 && kor.length && paidC.length > kor.length) {
      const k = Math.min(sub, 20000); even(k, kor); even(sub - k, paidC.filter((e) => e.subject !== '국어'));
    } else even(sub, paidC);
    even(sib, paidC);
    even(-extra, paidC);
    for (const e of my) {
      const f = Number(e.fee) || 0; gross += f;
      const k = SUBJ_SHORT[e.subject]; if (k) subj[k] += f;
      const tid = e.teacher_id && tUsers.has(e.teacher_id) ? e.teacher_id : owner ? owner.id : 0;
      byT[tid] = (byT[tid] || 0) + Math.max(0, f - (share.get(e) || 0));
    }
    // 이달 교육비를 직접 정했으면(첫 달 등) 선생님 매출도 같은 비율로 줄여요 · 계산 시작 전 달은 0
    const autoFee = Math.max(0, gross - sub - sib + extra);
    const fee0 = tc.fee(s.id, autoFee);
    if (fee0 !== autoFee) { const k2 = autoFee ? fee0 / autoFee : 0; let acc = 0; const keys = Object.keys(byT); keys.forEach((t2, j) => { const v = j === keys.length - 1 ? fee0 - acc : Math.round(byT[t2] * k2); acc += v; byT[t2] = Math.max(0, v); }); }
    for (const [tid, v] of Object.entries(byT)) teacherTotals.set(Number(tid), (teacherTotals.get(Number(tid)) || 0) + v);
    const fee = fee0;
    const ps = pays.filter((p) => p.student_id === s.id);
    const paid = ps.reduce((a, p) => a + (Number(p.amount) || 0), 0);
    const cr_need = ps.filter((p) => needCr(p.method)).reduce((a, p) => a + (Number(p.amount) || 0), 0);
    // 과목 표시: 몬스터매스는 '몬매', 나머지는 국·영·수 줄임말
    const tags = [...new Set(my.map((e) => (/몬스터|몬매/.test(e.course_name || '') ? '몬매' : SUBJ_SHORT[e.subject] || (e.subject || '').slice(0, 1))))];
    const order = ['몬매', '국', '영', '수'];
    tags.sort((a, b) => (order.indexOf(a) + 9) % 13 - (order.indexOf(b) + 9) % 13);
    const cr = crs.filter((c) => c.student_id === s.id);
    // 비율제: 고등학생이면 고등 %, 나머지(유·초·중)는 초중등 %
    const high = /고\s*\d/.test(s.grade || '') || /(고|고등학교|여고)$/.test(String(s.school || '').trim());
    const ratio_amt = {};
    for (const [tid, rr] of Object.entries(ratio)) { const pct = typeof rr === 'object' ? Number(high ? rr.h : rr.e) || 0 : Number(rr) || 0; if (pct && byT[tid]) ratio_amt[tid] = Math.round((byT[tid] * pct) / 100); }
    return {
      id: s.id, name: s.name, school: s.school, grade: s.grade, status: s.status, cr_no: s.cr_no || '', high, ratio_amt,
      subjects: tags.join(''), subj, gross, net: Object.values(byT).reduce((a, v) => a + v, 0), sub_disc: sub, sib_disc: sib, extra, fee, by_teacher: byT,
      auto_fee: autoFee, override: tc.ov.get(s.id) || null, paid, cr_need, state: tc.on ? tuitionStatus(fee, paid).state : '-', due: Math.max(0, fee - paid),
      pay_dates: [...new Set(ps.map((p) => p.paid_date))], methods: [...new Set(ps.map((p) => p.method).filter(Boolean))], payments: ps.map((p) => ({ id: p.id, date: p.paid_date, amount: p.amount, method: p.method, cr: needCr(p.method) })),
      receipts: cr.map((c) => ({ id: c.id, no: c.no, amount: c.amount, issued_date: c.issued_date, memo: c.memo })), receipt_total: cr.reduce((a, c) => a + (Number(c.amount) || 0), 0),
    };
  });
  // 학년 순서: 유치(세) → 초 → 중 → 고 → 그 밖
  const gkey = (r) => { const g = String(r.grade || ''); const m = g.match(/(\d+)\s*세/); if (m) return [0, Number(m[1])]; const n = g.match(/(유|초|중|고)\s*(\d)/); if (n) return [{ 유: 0, 초: 1, 중: 2, 고: 3 }[n[1]], Number(n[2])]; return [4, 0]; };
  rows.sort((a, b) => { const x = gkey(a), y = gkey(b); return x[0] - y[0] || x[1] - y[1] || a.name.localeCompare(b.name, 'ko'); });
  const rOf = (id) => { const rr = ratio[id]; if (!rr) return null; return typeof rr === 'object' ? { e: Number(rr.e) || 0, h: Number(rr.h) || 0 } : { e: Number(rr) || 0, h: Number(rr) || 0 }; };
  const teachers = [...teacherTotals.keys()].map((id) => ({ id, name: tUsers.get(id) || '담당 없음', owner: owner && id === owner.id, ratio: rOf(id) }))
    .sort((a, b) => (b.owner - a.owner) || a.name.localeCompare(b.name, 'ko'));
  const used = (await q.all(db, `SELECT DISTINCT method FROM payments WHERE month >= ? AND method IS NOT NULL`, addMonthsStr(month, -3))).flatMap((r) => String(r.method).split(/\s*,\s*/));
  const all_methods = [...new Set([...PAY_METHODS_ALL, ...used].filter(Boolean))];
  return { month, rows, teachers, cr_methods: crMethods, all_methods, calc_on: tc.on, tuition_start: tc.start };
}, OWNER);
route('PUT', '/api/tuition-board/start', async ({ db, body }) => {
  if (!/^\d{4}-\d{2}$/.test(body.month || '')) fail(400, '시작 달을 골라 주세요');
  await q.run(db, 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'tuition_start', body.month);
  return { ok: true };
}, OWNER);
// 이달 교육비 직접 정하기 (예: 달 중간에 들어온 첫 달) · amount 비우면 원래대로
route('PUT', '/api/tuition-override', async ({ db, body }) => {
  const sid = Number(body.student_id), month = String(body.month || '');
  if (!sid || !/^\d{4}-\d{2}$/.test(month)) fail(400, '학생과 달을 확인해 주세요');
  if (body.amount === '' || body.amount == null) { await q.run(db, 'DELETE FROM tuition_overrides WHERE student_id = ? AND month = ?', sid, month); return { ok: true, cleared: true }; }
  const amount = won0(body.amount);
  if (amount < 0) fail(400, '금액을 확인해 주세요');
  await q.run(db, `INSERT OR REPLACE INTO tuition_overrides (student_id, month, amount, memo, updated_at) VALUES (?, ?, ?, ?, datetime('now'))`, sid, month, amount, clean(body.memo));
  return { ok: true };
}, OWNER);
// 첫 달 교육비 추천: 들어온 날부터 그달 남은 수업 횟수 ÷ 그달 전체 수업 횟수 (반마다)
// 밀린 교육비 적기·지우기 (원장) — amount 비우면 지워요
route('PUT', '/api/students/:id/dues', async ({ db, params, body }) => {
  const sid = Number(params.id), month = String(body.month || '');
  if (!(await q.first(db, 'SELECT id FROM students WHERE id = ?', sid))) fail(404, '학생을 찾을 수 없어요');
  if (!/^\d{4}-\d{2}$/.test(month)) fail(400, '몇 월 교육비인지 골라 주세요');
  if (body.amount === '' || body.amount == null || won0(body.amount) <= 0) { await q.run(db, 'DELETE FROM tuition_dues WHERE student_id = ? AND month = ?', sid, month); return { ok: true, cleared: true }; }
  await q.run(db, 'INSERT OR REPLACE INTO tuition_dues (student_id, month, amount, memo) VALUES (?, ?, ?, ?)', sid, month, won0(body.amount), clean(body.memo));
  return { ok: true };
}, OWNER);
route('GET', '/api/tuition-override/suggest', async ({ db, query }) => {
  const sid = Number(query.student_id), month = String(query.month || ''), from = isDate(query.from) ? query.from : null;
  if (!sid || !/^\d{4}-\d{2}$/.test(month)) fail(400, '학생과 달을 확인해 주세요');
  const st = await q.first(db, 'SELECT enrolled_date FROM students WHERE id = ?', sid);
  const start = from || (st && st.enrolled_date && st.enrolled_date.slice(0, 7) === month ? st.enrolled_date : `${month}-01`);
  const cs = await q.all(db, `SELECT c.*, IFNULL(e.fee, c.fee) AS my_fee FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ? AND c.active = 1`, sid);
  const y0 = Number(month.slice(0, 4)), m0 = Number(month.slice(5));
  const last = addDays(m0 === 12 ? `${y0 + 1}-01-01` : `${y0}-${String(m0 + 1).padStart(2, '0')}-01`, -1);
  const chg = await changesBetween(db, `${month}-01`, last);
  const items = cs.map((c) => {
    let total = 0, left = 0;
    for (let d = `${month}-01`; d <= last; d = addDays(d, 1)) { if (sessionOn(c, d, chg).meets) { total++; if (d >= start) left++; } }
    const fee = Number(c.my_fee) || 0;
    return { course: c.name, fee, total, left, amount: total ? Math.round((fee * left) / total) : fee };
  });
  const disc = (await discountTotals(db)).get(sid) || 0;
  const gross = items.reduce((a, i) => a + i.fee, 0), pro = items.reduce((a, i) => a + i.amount, 0);
  const discPro = gross ? Math.round((disc * pro) / gross) : 0; // 할인도 같은 비율로
  const amount = Math.max(0, Math.round((pro - discPro) / 1000) * 1000);
  return { start, items, discount: disc, discount_pro: discPro, amount };
}, OWNER);
route('PUT', '/api/tuition-board/cr-methods', async ({ db, body }) => {
  const list = [...new Set((Array.isArray(body.methods) ? body.methods : []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 30);
  await q.run(db, 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'cr_methods', JSON.stringify(list));
  return { ok: true, methods: list };
}, OWNER);
route('PUT', '/api/tuition-board/ratio', async ({ db, body }) => {
  const out = {};
  const pct = (v) => { const n = Number(v); return n > 0 && n <= 100 ? n : 0; };
  for (const [k, v] of Object.entries(body.ratio || {})) { if (!(Number(k) > 0)) continue; const e = pct(v && typeof v === 'object' ? v.e : v), h = pct(v && typeof v === 'object' ? v.h : v); if (e || h) out[k] = { e, h }; }
  await q.run(db, 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'tuition_ratio', JSON.stringify(out));
  return { ok: true, ratio: out };
}, OWNER);
// 현금영수증: 학생·월마다 여러 줄 (발급일·번호·금액·메모)를 통째로 저장
route('PUT', '/api/cash-receipts', async ({ db, user, body }) => {
  const sid = Number(body.student_id), month = String(body.month || '');
  if (!sid || !/^\d{4}-\d{2}$/.test(month)) fail(400, '학생과 월을 확인해 주세요');
  if (!(await q.first(db, 'SELECT id FROM students WHERE id = ?', sid))) fail(404, '학생을 찾을 수 없어요');
  if ('cr_no' in body) await q.run(db, 'UPDATE students SET cr_no = ? WHERE id = ?', clean(body.cr_no), sid); // 발급번호는 학생 명부에 저장
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 20).map((i) => ({ no: clean(i.no), amount: won0(i.amount), issued_date: isDate(i.issued_date) ? i.issued_date : null, memo: clean(i.memo) })).filter((i) => i.no || i.amount);
  const stmts = [db.prepare('DELETE FROM cash_receipts WHERE student_id = ? AND month = ?').bind(sid, month)];
  for (const i of items) stmts.push(db.prepare('INSERT INTO cash_receipts (student_id, month, no, amount, issued_date, memo, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(sid, month, i.no, i.amount, i.issued_date, i.memo, user.id));
  await db.batch(stmts);
  return { ok: true, n: items.length };
}, OWNER);
// ───────── 영주사랑(지역화폐) 결제 대조 ─────────
// 결제자 "최*희(2650)" = 학부모 이름 첫·끝 글자 + 핸드폰 뒷자리 4개
// 메모에 학생 이름이 있으면 그 학생으로 확정합니다.

function parsePayer(raw) {
  const t = String(raw || '').trim();
  const m = t.match(/^(.*?)\s*\((\d{4})\)\s*$/);
  const mask = (m ? m[1] : t).trim();
  const last4 = m ? m[2] : (t.match(/(\d{4})\D*$/) || [])[1] || null;
  let re = null;
  if (mask) {
    const src = mask.split('').map((ch) => (ch === '*' ? '.*' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
    try { re = new RegExp('^' + src + '$'); } catch {}
  }
  return { mask, last4, re };
}
const won0 = (v) => Number(String(v ?? '').replace(/[^0-9.-]/g, '')) || 0;
function payDate(v) {
  const t = String(v || '').trim();
  const m = t.match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
}
const payRef = (r) => `ys|${String(r.date || '').trim()}|${String(r.payer || '').trim()}|${won0(r.amount)}`;

route('POST', '/api/payments/import/preview', async ({ db, body }) => {
  const input = (body.rows || []).slice(0, 1000);
  if (!input.length) fail(400, '결제 내역이 없어요');
  const students = await q.all(
    db,
    `SELECT s.id, s.name, s.school, s.grade, s.status, s.family_id, s.mother_name, s.mother_phone, s.father_name, s.father_phone,
      (SELECT IFNULL(SUM(IFNULL(e.fee, c.fee)), 0) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = s.id AND c.active = 1) AS fee_month,
      (SELECT IFNULL(SUM(IFNULL(b.price, 0) * b.qty), 0) FROM book_deliveries b WHERE b.student_id = s.id) AS book_total,
      (SELECT IFNULL(SUM(p.amount), 0) FROM payments p WHERE p.student_id = s.id AND p.kind = '교재비') AS book_paid
     FROM students s`
  );
  const disc = await discountTotals(db);
  const tcNow = await tuitionCtx(db, today().slice(0, 7));
  for (const s of students) s.fee_month = tcNow.fee(s.id, Math.max(0, s.fee_month - (disc.get(s.id) || 0)));
  const paidRows = await q.all(db, `SELECT student_id, month, SUM(amount) AS paid FROM payments WHERE kind = '교육비' AND month IS NOT NULL GROUP BY student_id, month`);
  const paidOf = new Map(paidRows.map((r) => [`${r.student_id}|${r.month}`, r.paid]));
  const refs = new Set((await q.all(db, `SELECT ref FROM payments WHERE ref LIKE 'ys|%'`)).map((r) => r.ref.replace(/#\d+$/, '')));
  const last4 = (p) => (p ? String(p).slice(-4) : null);

  const rows = input.map((r, i) => {
    const date = payDate(r.date);
    const amount = won0(r.amount);
    const ref = payRef(r);
    const payer = parsePayer(r.payer);
    const memo = clean(r.memo) || '';
    const cancelled = /취소|환불|실패/.test(String(r.status || ''));
    // 메모의 "2월" → 그 달 교육비
    let month = date ? date.slice(0, 7) : today().slice(0, 7);
    const mm = memo.match(/(\d{1,2})\s*월/);
    if (mm && date && Number(mm[1]) >= 1 && Number(mm[1]) <= 12) {
      let y = Number(date.slice(0, 4));
      const want = Number(mm[1]), have = Number(date.slice(5, 7));
      if (want - have > 6) y--; else if (have - want > 6) y++;
      month = `${y}-${String(want).padStart(2, '0')}`;
    }
    const cands = [];
    for (const s of students) {
      let score = 0;
      const why = [];
      if (memo && s.name && memo.includes(s.name)) (score += 6), why.push('메모에 학생 이름');
      // 통장 입금자처럼 이름이 다 보일 때 (가림표 * 없음)
      const full = payer.mask && !payer.mask.includes('*') ? payer.mask.replace(/\s/g, '') : null;
      if (full && full === s.name) (score += 6), why.push('입금자 = 학생 이름');
      for (const [who, nm, ph] of [['어머니', s.mother_name, s.mother_phone], ['아버지', s.father_name, s.father_phone]]) {
        const phoneHit = payer.last4 && last4(ph) === payer.last4;
        // 상품권처럼 이름이 다 가려져 있으면(***) 뒷자리 4개만으로 찾아요
        const hidden = !payer.mask || /^\*+$/.test(payer.mask);
        if (phoneHit && hidden) { score += 5; why.push(`${who} 핸드폰 뒷자리 ${payer.last4}`); continue; }
        const nameHit = !hidden && payer.re && nm && payer.re.test(nm);
        if (full && nm && full === nm.replace(/\s/g, '') && !phoneHit) { score += 5; why.push(`입금자 = ${who} ${nm}`); continue; }
        if (phoneHit && nameHit) (score += 5), why.push(`${who} ${nm}·뒷자리 일치`);
        else if (phoneHit) (score += 3), why.push(`${who} 뒷자리 일치`);
        else if (nameHit && payer.mask.length >= 2) (score += 1), why.push(`${who} 이름 비슷함`);
      }
      if (score < 2) continue;
      const paidNow = paidOf.get(`${s.id}|${month}`) || 0;
      const bookDue = Math.max(0, s.book_total - s.book_paid);
      cands.push({
        student_id: s.id, name: s.name, school: s.school, grade: s.grade, status: s.status, family_id: s.family_id,
        score, why: why.join(', '), fee: s.fee_month, paid: paidNow, book_due: bookDue,
      });
    }
    cands.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    const top = cands[0];
    const tied = top ? cands.filter((c) => c.score === top.score) : [];
    let state = 'none';
    if (cancelled) state = 'cancelled';
    else if (refs.has(ref)) state = 'done';
    else if (top && tied.length === 1 && top.score >= 5) state = 'sure';
    else if (top && top.score >= 3) state = 'check';
    // 교재비 추천: 메모에 "교재" 또는 금액이 교재비 미납과 같을 때
    let kind = '교육비';
    if (top && (/교재|책/.test(memo) || (top.book_due > 0 && amount === top.book_due))) kind = '교재비';
    return {
      i, ref, date, time: String(r.date || '').slice(11, 16), payer: String(r.payer || ''), method_raw: String(r.method || ''),
      method: /상품권|지류/.test(String(r.method || '')) ? '영주사랑 상품권' : /모바일/.test(String(r.method || '')) ? '영주사랑 모바일' : /카드/.test(String(r.method || '')) ? '카드' : /계좌|이체|입금|통장|은행/.test(String(r.method || '')) ? '계좌이체' : '지역화폐', amount, memo, month, state, kind,
      student_id: state === 'sure' || state === 'check' ? top.student_id : null,
      siblings: tied.length > 1,
      candidates: cands.slice(0, 6),
    };
  });
  return { rows };
}, OWNER);

route('POST', '/api/payments/import', async ({ db, user, body }) => {
  const items = (body.items || []).slice(0, 2000);
  if (!items.length) fail(400, '기록할 결제를 골라 주세요');
  const exist = new Set((await q.all(db, `SELECT ref FROM payments WHERE ref LIKE 'ys|%'`)).map((r) => r.ref));
  const ids = new Set((await q.all(db, 'SELECT id FROM students')).map((r) => r.id));
  const stmts = [];
  let skipped = 0;
  for (const it of items) {
    const ref = String(it.ref || '');
    if (!ref.startsWith('ys|') || exist.has(ref) || !ids.has(Number(it.student_id))) { skipped++; continue; }
    const kind = it.kind === '교재비' ? '교재비' : '교육비';
    const month = /^\d{4}-\d{2}$/.test(it.month || '') ? it.month : null;
    if (kind === '교육비' && !month) { skipped++; continue; }
    const amount = won0(it.amount);
    if (amount <= 0) { skipped++; continue; }
    exist.add(ref);
    stmts.push(
      db.prepare('INSERT INTO payments (student_id, kind, month, amount, paid_date, method, memo, created_by, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(Number(it.student_id), kind, kind === '교육비' ? month : null, amount, isDate(it.paid_date) ? it.paid_date : today(), ['카드', '계좌이체', '영주사랑 상품권', '영주사랑 모바일'].includes(it.method) ? it.method : '지역화폐', clean(it.memo), user.id, ref)
    );
  }
  if (stmts.length) await db.batch(stmts);
  return { ok: true, added: stmts.length, skipped };
}, OWNER);

// ───────── 교재 관리 ─────────
const BOOK_LEVELS = ['유아', '초등', '중등', '고등'];
function suppliersOf(settings) {
  try { const a = JSON.parse(settings.book_suppliers); return Array.isArray(a) ? a : []; } catch { return []; }
}
const BOOK_STOCK_SQL = `
  (SELECT IFNULL(SUM(qty), 0) FROM book_stock st WHERE st.book_id = bk.id) AS stock_in,
  (SELECT IFNULL(SUM(qty), 0) FROM book_deliveries d WHERE d.book_id = bk.id) AS delivered`;

route('GET', '/api/catalog', async ({ db, query }) => {
  const where = [];
  const params = [];
  if (query.level) where.push('bk.level = ?'), params.push(query.level);
  if (query.subject) where.push('bk.subject = ?'), params.push(query.subject);
  if (query.supplier) where.push('bk.supplier = ?'), params.push(query.supplier);
  if (query.q) where.push('bk.name LIKE ?'), params.push(`%${query.q}%`);
  // 사용 / 종료 / 숨김 나눠 보기 (숨긴 교재는 [숨김]에서만 보여요)
  if (query.status === 'hidden') where.push('IFNULL(bk.hidden, 0) = 1');
  else {
    if (query.active !== 'all') where.push('IFNULL(bk.hidden, 0) = 0');
    if (query.status === 'off') where.push('bk.active = 0');
    else if (query.active !== 'all') where.push('bk.active = 1');
  }
  const books = await q.all(
    db,
    `SELECT bk.id, bk.level, bk.subject, bk.supplier, bk.name, bk.list_price, bk.sale_price, bk.image_v, bk.memo, bk.active, bk.end_reason, bk.ended_at, IFNULL(bk.hidden, 0) AS hidden, ${BOOK_STOCK_SQL},
      (SELECT MAX(date) FROM book_stock st WHERE st.book_id = bk.id) AS last_in
     FROM books bk ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY bk.active DESC, CASE bk.level WHEN '유아' THEN 0 WHEN '초등' THEN 1 WHEN '중등' THEN 2 ELSE 3 END, bk.subject, bk.name`,
    ...params
  );
  for (const b of books) b.stock = b.stock_in - b.delivered;
  const cnt = await q.first(db, 'SELECT SUM(active = 1 AND IFNULL(hidden, 0) = 0) AS on_n, SUM(active = 0 AND IFNULL(hidden, 0) = 0) AS off_n, SUM(IFNULL(hidden, 0) = 1) AS hid_n FROM books');
  return { books, on_n: cnt.on_n || 0, off_n: cnt.off_n || 0, hid_n: cnt.hid_n || 0, end_reasons: BOOK_END_REASONS, levels: BOOK_LEVELS, subjects: SUBJECTS, suppliers: suppliersOf(await getSettings(db)) };
});

route('GET', '/api/catalog/:id', async ({ db, user, params }) => {
  const book = await q.first(db, `SELECT bk.id, bk.level, bk.subject, bk.supplier, bk.name, bk.list_price, bk.sale_price, bk.image_v, bk.memo, bk.active, bk.end_reason, bk.ended_at, IFNULL(bk.hidden, 0) AS hidden, ${BOOK_STOCK_SQL} FROM books bk WHERE bk.id = ?`, Number(params.id));
  if (!book) fail(404, '교재를 찾을 수 없어요');
  book.stock = book.stock_in - book.delivered;
  const stock = await q.all(db, `SELECT st.*, u.name AS created_by_name FROM book_stock st LEFT JOIN users u ON u.id = st.created_by WHERE st.book_id = ? ORDER BY st.date DESC, st.id DESC`, book.id);
  const sc = studentScope(user);
  const deliveries = await q.all(
    db,
    `SELECT d.id, d.date, d.qty, d.price, d.memo, d.given_by, s.id AS student_id, s.name AS student_name, s.school, s.grade, u.name AS given_by_name
     FROM book_deliveries d JOIN students s ON s.id = d.student_id LEFT JOIN users u ON u.id = d.given_by
     WHERE d.book_id = ? AND ${sc.sql} ORDER BY d.date DESC, d.id DESC`,
    book.id, ...sc.params
  );
  return { book, stock, deliveries };
});

function bookValues(body, base = {}) {
  const v = { ...base };
  if ('name' in body) v.name = need(body.name, '교재명');
  if ('level' in body) v.level = BOOK_LEVELS.includes(body.level) ? body.level : null;
  if ('subject' in body) v.subject = SUBJECTS.includes(body.subject) ? body.subject : null;
  if ('supplier' in body) v.supplier = clean(body.supplier);
  if ('list_price' in body) v.list_price = body.list_price === '' || body.list_price == null ? null : money(body.list_price);
  if ('sale_price' in body) v.sale_price = body.sale_price === '' || body.sale_price == null ? null : money(body.sale_price);
  if ('memo' in body) v.memo = clean(body.memo);
  if (!v.name) fail(400, '교재명을 입력해 주세요');
  return v;
}
const BOOK_FIELDS = ['level', 'subject', 'supplier', 'name', 'list_price', 'sale_price', 'memo', 'active'];
route('POST', '/api/catalog', async ({ db, user, body }) => {
  const v = bookValues(body, { active: 1 });
  const r = await q.run(db, `INSERT INTO books (${BOOK_FIELDS.join(',')}) VALUES (${BOOK_FIELDS.map(() => '?').join(',')})`, ...BOOK_FIELDS.map((f) => v[f] ?? null));
  const id = r.meta.last_row_id;
  // 처음 입고 수량을 같이 적었으면 입고도 기록
  const qty = Math.trunc(Number(body.first_qty) || 0);
  if (qty) await q.run(db, 'INSERT INTO book_stock (book_id, date, qty, supplier, created_by) VALUES (?, ?, ?, ?, ?)', id, isDate(body.first_date) ? body.first_date : today(), qty, v.supplier ?? null, user.id);
  return { ok: true, id };
}, OM);
route('PATCH', '/api/catalog/:id', async ({ db, body, params }) => {
  const cur = await q.first(db, 'SELECT * FROM books WHERE id = ?', Number(params.id));
  if (!cur) fail(404, '교재를 찾을 수 없어요');
  const v = bookValues(body, cur);
  await q.run(db, `UPDATE books SET ${BOOK_FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, ...BOOK_FIELDS.map((f) => v[f] ?? null), cur.id);
  return { ok: true };
}, OM);
// ── 교재 종료: ① 입고 0 · 배부 0 (한 번도 안 쓴 교재) 또는 ② 재고 0 · 배부된 교재가 모두 완납
const BOOK_END_REASONS = ['사용안함', '교재리뉴얼'];
// 학생마다 교재비 낸 돈을 오래된 배부부터 채워서, 배부 한 건마다 남은 돈을 구해요 (청구서와 같은 방식)
async function deliveryUnpaid(db, studentIds) {
  const out = new Map();
  if (!studentIds.length) return out;
  const ph = studentIds.map(() => '?').join(',');
  const dels = await q.all(db, `SELECT id, student_id, IFNULL(price, 0) * qty AS amount FROM book_deliveries WHERE student_id IN (${ph}) ORDER BY student_id, date, id`, ...studentIds);
  const paid = new Map((await q.all(db, `SELECT student_id, IFNULL(SUM(amount), 0) AS n FROM payments WHERE kind = '교재비' AND student_id IN (${ph}) GROUP BY student_id`, ...studentIds)).map((r) => [r.student_id, r.n]));
  const left = new Map(paid);
  for (const d of dels) {
    const have = left.get(d.student_id) || 0;
    const use = Math.min(have, d.amount);
    left.set(d.student_id, have - use);
    out.set(d.id, d.amount - use);
  }
  return out;
}
async function bookEndCheck(db, bookId) {
  const b = await q.first(db, `SELECT bk.id, bk.name, bk.active, ${BOOK_STOCK_SQL} FROM books bk WHERE bk.id = ?`, Number(bookId));
  if (!b) fail(404, '교재를 찾을 수 없어요');
  const stock = b.stock_in - b.delivered;
  const dels = await q.all(db, `SELECT d.id, d.student_id, d.qty, IFNULL(d.price, 0) * d.qty AS amount, s.name AS student_name FROM book_deliveries d LEFT JOIN students s ON s.id = d.student_id WHERE d.book_id = ?`, b.id);
  const unpaidMap = await deliveryUnpaid(db, [...new Set(dels.map((d) => d.student_id))]);
  const byStu = new Map();
  for (const d of dels) { const u = unpaidMap.get(d.id) || 0; if (u <= 0) continue; const x = byStu.get(d.student_id) || { student_name: d.student_name, unpaid: 0 }; x.unpaid += u; byStu.set(d.student_id, x); }
  const unpaid = [...byStu.values()];
  const neverUsed = b.stock_in === 0 && b.delivered === 0;
  const allPaid = stock <= 0 && unpaid.length === 0;
  const can = neverUsed || allPaid;
  const why = can ? '' : stock > 0 ? `재고가 ${stock}권 남아 있어요` : `아직 교재비를 다 내지 않은 학생이 ${unpaid.length}명 있어요`;
  return { stock_in: b.stock_in, delivered: b.delivered, stock, unpaid, unpaid_amount: unpaid.reduce((a, x) => a + x.unpaid, 0), never_used: neverUsed, all_paid: allPaid, can, why };
}
route('GET', '/api/catalog/:id/end-check', async ({ db, params }) => bookEndCheck(db, params.id), OM);
route('POST', '/api/catalog/:id/end', async ({ db, body, params }) => {
  if (!BOOK_END_REASONS.includes(body.reason)) fail(400, '종료 이유를 골라 주세요 (사용안함 / 교재리뉴얼)');
  const c = await bookEndCheck(db, params.id);
  if (!c.can) fail(400, `아직 종료할 수 없어요 · ${c.why}`);
  await q.run(db, `UPDATE books SET active = 0, end_reason = ?, ended_at = datetime('now') WHERE id = ?`, body.reason, Number(params.id));
  return { ok: true };
}, OM);
route('POST', '/api/catalog/:id/reopen', async ({ db, params }) => {
  await q.run(db, `UPDATE books SET active = 1, end_reason = NULL, ended_at = NULL WHERE id = ?`, Number(params.id));
  return { ok: true };
}, OM);
// 숨기기 / 다시 보이기
route('POST', '/api/catalog/:id/hide', async ({ db, body, params }) => {
  const b = await q.first(db, 'SELECT id FROM books WHERE id = ?', Number(params.id));
  if (!b) fail(404, '교재를 찾을 수 없어요');
  await q.run(db, 'UPDATE books SET hidden = ? WHERE id = ?', body.hidden ? 1 : 0, b.id);
  return { ok: true };
}, OM);
// 삭제: 종료된 교재만 (원장)
// 교재와 입고 기록은 지우고, 학생에게 배부한 기록은 학생 명부·교재비·청구서에 그대로 남겨요 (교재 이름이 배부 기록에 따로 적혀 있어요)
route('DELETE', '/api/catalog/:id', async ({ db, params }) => {
  const b = await q.first(db, `SELECT bk.id, bk.active FROM books bk WHERE bk.id = ?`, Number(params.id));
  if (!b) fail(404, '교재를 찾을 수 없어요');
  if (b.active) fail(400, '먼저 교재를 종료해 주세요');
  await db.batch([
    db.prepare('DELETE FROM book_stock WHERE book_id = ?').bind(b.id),
    db.prepare('DELETE FROM books WHERE id = ?').bind(b.id),
  ]);
  return { ok: true };
}, OWNER);
route('PUT', '/api/catalog/:id/image', async ({ db, body, params }) => {
  const data = String(body.data || '');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) fail(400, '사진 파일(jpg, png)만 올릴 수 있어요');
  if (data.length > PHOTO_MAX) fail(400, '사진이 너무 커요. 다른 사진으로 해 주세요');
  const v = Date.now();
  await q.run(db, 'UPDATE books SET image = ?, image_v = ? WHERE id = ?', data, v, Number(params.id));
  return { ok: true, image_v: v };
}, OM);
route('DELETE', '/api/catalog/:id/image', async ({ db, params }) => {
  await q.run(db, 'UPDATE books SET image = NULL, image_v = NULL WHERE id = ?', Number(params.id));
  return { ok: true };
}, OM);
route('GET', '/api/book-images/:id', async ({ db, params }) => {
  const r = await q.first(db, 'SELECT image FROM books WHERE id = ?', Number(params.id));
  if (!r || !r.image) fail(404, '사진이 없어요');
  return photoResponse(r.image);
});
route('POST', '/api/catalog/:id/stock', async ({ db, user, body, params }) => {
  const bk = await q.first(db, 'SELECT * FROM books WHERE id = ?', Number(params.id));
  if (!bk) fail(404, '교재를 찾을 수 없어요');
  const qty = Math.trunc(Number(body.qty) || 0);
  if (!qty) fail(400, '수량을 입력해 주세요 (반품은 -2처럼 적어요)');
  const r = await q.run(db, 'INSERT INTO book_stock (book_id, date, qty, supplier, memo, created_by) VALUES (?, ?, ?, ?, ?, ?)', bk.id, isDate(body.date) ? body.date : today(), qty, clean(body.supplier) || bk.supplier, clean(body.memo), user.id);
  return { ok: true, id: r.meta.last_row_id };
}, OM);
route('DELETE', '/api/book-stock/:id', async ({ db, params }) => {
  await q.run(db, 'DELETE FROM book_stock WHERE id = ?', Number(params.id));
  return { ok: true };
}, OM);
// 여러 학생에게 한 번에 배부 (반 전체 등)
route('POST', '/api/catalog/:id/deliver', async ({ db, user, body, params }) => {
  const bk = await q.first(db, 'SELECT * FROM books WHERE id = ?', Number(params.id));
  if (!bk) fail(404, '교재를 찾을 수 없어요');
  if (!(await viewOf(db, user)).books) fail(403, '교재 배부를 기록할 권한이 없어요');
  const ids = [...new Set((body.student_ids || []).map(Number).filter(Boolean))];
  if (!ids.length) fail(400, '학생을 골라 주세요');
  for (const sid of ids) if (!(await canSeeStudent(db, user, sid))) fail(403, '담당 학생이 아닌 학생이 있어요');
  const price = body.price === '' || body.price == null ? bk.sale_price ?? bk.list_price ?? null : money(body.price);
  const date = isDate(body.date) ? body.date : today();
  await db.batch(ids.map((sid) => db.prepare('INSERT INTO book_deliveries (student_id, book_id, date, title, subject, qty, price, memo, given_by) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)').bind(sid, bk.id, date, bk.name, bk.subject, price, clean(body.memo), user.id)));
  return { ok: true, count: ids.length };
});

// ── 예전 프로그램(아이키즈 등) 배부 내역 옮기기: 줄마다 그날 입고 → 같은 날 배부 (재고는 그대로, 안 받은 돈은 청구서로)
route('POST', '/api/catalog/import-deliveries', async ({ db, user, body }) => {
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 2000) : [];
  if (!rows.length) fail(400, '가져올 줄이 없어요');
  const studs = await q.all(db, `SELECT id, name, status FROM students WHERE id > 0`);
  const books = await q.all(db, `SELECT id, name, subject, supplier, sale_price, list_price FROM books`);
  const bookBy = new Map(books.map((b) => [normName(b.name), b]));
  const out = [];
  for (const [i, r] of rows.entries()) {
    const o = { i, date: String(r.date || '').trim(), student: String(r.student || '').trim(), book: String(r.book || '').trim(), qty: Math.max(1, Math.min(99, Number(r.qty) || 1)), price: r.price === '' || r.price == null ? null : money(r.price), memo: clean(r.memo) };
    if (/^\d{4}[.\/]\d{1,2}[.\/]\d{1,2}$/.test(o.date)) { const [y, m, d] = o.date.split(/[.\/]/); o.date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; }
    if (!isDate(o.date)) { out.push({ ...o, error: '날짜를 읽을 수 없어요 (예: 2026-11-07)' }); continue; }
    if (!o.student || !o.book) { out.push({ ...o, error: '학생 또는 교재 이름이 비었어요' }); continue; }
    let ss = studs.filter((s) => normName(s.name) === normName(o.student));
    if (ss.length > 1) { const on = ss.filter((s) => s.status === '재원'); if (on.length === 1) ss = on; }
    if (!ss.length) { out.push({ ...o, error: '학생 명부에 없는 이름이에요' }); continue; }
    if (ss.length > 1) { out.push({ ...o, error: '같은 이름 학생이 여러 명이에요' }); continue; }
    o.student_id = ss[0].id;
    const bk = bookBy.get(normName(o.book));
    o.book_id = bk ? bk.id : null;
    o.new_book = !bk;
    if (o.price == null) o.price = bk ? bk.sale_price ?? bk.list_price ?? null : null;
    if (o.price == null) { out.push({ ...o, error: '금액이 없어요 (새 교재는 금액을 꼭 적어 주세요)' }); continue; }
    if (o.book_id && (await q.first(db, 'SELECT id FROM book_deliveries WHERE student_id = ? AND book_id = ? AND date = ?', o.student_id, o.book_id, o.date))) { out.push({ ...o, error: '이미 가져온 배부예요 (같은 날 같은 교재)' }); continue; }
    out.push(o);
  }
  const good = out.filter((o) => !o.error);
  if (body.dry) return { rows: out, ok_n: good.length, err_n: out.length - good.length, new_books: [...new Set(good.filter((o) => o.new_book).map((o) => o.book))] };
  // 새 교재 만들기 (교재 관리에 새로 생겨요)
  for (const o of good.filter((x) => x.new_book)) {
    const k = normName(o.book);
    if (!bookBy.has(k)) {
      const r = await q.run(db, 'INSERT INTO books (name, sale_price, memo) VALUES (?, ?, ?)', o.book, o.price, '예전 배부 내역 옮기며 만든 교재');
      bookBy.set(k, { id: r.meta.last_row_id, name: o.book, subject: null });
    }
    o.book_id = bookBy.get(k).id;
  }
  const memo = clean(body.memo) || '아이키즈에서 옮김';
  const stmts = [];
  for (const o of good) {
    const bk = bookBy.get(normName(o.book));
    stmts.push(db.prepare('INSERT INTO book_stock (book_id, date, qty, supplier, memo, created_by) VALUES (?, ?, ?, ?, ?, ?)').bind(o.book_id, o.date, o.qty, bk.supplier || null, memo, user.id));
    stmts.push(db.prepare('INSERT INTO book_deliveries (student_id, book_id, date, title, subject, qty, price, memo, given_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(o.student_id, o.book_id, o.date, bk.name, bk.subject || null, o.qty, o.price, o.memo || memo, user.id));
  }
  for (let i = 0; i < stmts.length; i += 80) await db.batch(stmts.slice(i, i + 80));
  return { ok: true, count: good.length, skipped: out.length - good.length, rows: out };
}, OM);

// ───────── 청구서 ─────────
// 계좌 글: 청구하는 항목에 맞는 계좌만 넣어요 (교육비 계좌 / 교재비 계좌)
function accountText(settings, hasTuition, hasBook) {
  const t = settings.bank_account || '', b = settings.bank_account_book || '';
  if (!t && !b) return '(학원으로 문의해 주세요)';
  if (hasTuition && hasBook && t && b && t !== b) return `\n· 교육비: ${t}\n· 교재비: ${b}`;
  if (hasBook && !hasTuition) return b || t;
  return t || b;
}

// 이번 달 교육비(할인 반영) 남은 금액 + 교재비 미납을 학부모님께 문자로 보냅니다.
// kind: tuition(교육비만) / book(교재비만) / all(함께)
const BILL_KINDS = ['tuition', 'book', 'all'];
async function billRows(db, month, kind = 'all') {
  const rows = await q.all(
    db,
    `SELECT s.id, s.name, s.school, s.grade, s.photo_v, s.father_phone, s.mother_phone, s.sms_target,
      (SELECT IFNULL(SUM(IFNULL(e.fee, c.fee)), 0) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = s.id AND c.active = 1) AS gross,
      (SELECT IFNULL(SUM(p.amount), 0) FROM payments p WHERE p.student_id = s.id AND p.kind = '교육비' AND p.month = ?) AS paid,
      (SELECT IFNULL(SUM(p.amount), 0) FROM payments p WHERE p.student_id = s.id AND p.kind = '교재비') AS book_paid
     FROM students s WHERE s.status = '재원' ORDER BY s.name`,
    month
  );
  // 교재비: 청구서를 만드는 지금까지 배부된 모든 교재 중, 아직 수납 안 된 것만 (낸 돈은 오래된 배부부터 채워요)
  const dels = await q.all(db, `SELECT b.id, b.student_id, b.date, b.title, b.qty, IFNULL(b.price, 0) * b.qty AS amount FROM book_deliveries b JOIN students s ON s.id = b.student_id
    WHERE s.status = '재원' AND IFNULL(b.price, 0) > 0 AND b.date <= ? ORDER BY b.student_id, b.date, b.id`, today());
  const delOf = new Map();
  for (const d of dels) { if (!delOf.has(d.student_id)) delOf.set(d.student_id, []); delOf.get(d.student_id).push(d); }
  const { disc: discOnly, extra: extraOnly } = await adjTotals(db);
  const last = new Map((await q.all(db, `SELECT student_id, MAX(id) AS id FROM bills WHERE month = ? AND IFNULL(kind, 'all') = ? GROUP BY student_id`, month, kind)).map((r) => [r.student_id, r.id]));
  const lastBills = last.size ? new Map((await q.all(db, `SELECT * FROM bills WHERE id IN (${[...last.values()].join(',')})`)).map((b) => [b.student_id, b])) : new Map();
  const counts = new Map((await q.all(db, `SELECT student_id, COUNT(*) AS n FROM bills WHERE month = ? AND IFNULL(kind, 'all') = ? GROUP BY student_id`, month, kind)).map((r) => [r.student_id, r.n]));
  const tc = await tuitionCtx(db, month);
  return rows.map((r) => {
    const discount = discOnly.get(r.id) || 0, extra = extraOnly.get(r.id) || 0;
    const fee = tc.fee(r.id, Math.max(0, r.gross + extra - discount));
    const tuition_due = Math.max(0, fee - r.paid);
    let left = r.book_paid;
    const book_items = [];
    for (const d of delOf.get(r.id) || []) {
      const use = Math.min(left, d.amount); left -= use;
      if (d.amount - use > 0) book_items.push({ id: d.id, date: d.date, title: d.title, qty: d.qty, amount: d.amount, unpaid: d.amount - use });
    }
    const book_due = book_items.reduce((a, x) => a + x.unpaid, 0);
    r.recent_books = book_items.map((x) => `${x.title}${x.qty > 1 ? ` x${x.qty}` : ''}${x.unpaid < x.amount ? ` 남은 ${x.unpaid.toLocaleString('ko-KR')}원` : ''}`).join(', ');
    const b = lastBills.get(r.id);
    return {
      id: r.id, name: r.name, school: r.school, grade: r.grade, photo_v: r.photo_v, has_phone: recipients(r).length > 0,
      gross: r.gross, discount, extra, fee, paid: r.paid, tuition_due, book_due, book_items, recent_books: r.recent_books,
      total: kind === 'tuition' ? tuition_due : kind === 'book' ? book_due : tuition_due + book_due,
      last_bill: b ? { sent_at: b.sent_at, total: b.total, status: b.status } : null,
      bill_count: counts.get(r.id) || 0,
      _r: r,
    };
  });
}
route('GET', '/api/bills', async ({ db, query }) => {
  const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : today().slice(0, 7);
  const kind = BILL_KINDS.includes(query.kind) ? query.kind : 'tuition';
  const rows = (await billRows(db, month, kind)).map(({ _r, ...x }) => x);
  const s = await getSettings(db);
  return { month, kind, rows, bank_account: s.bank_account || '', bank_account_book: s.bank_account_book || '' };
}, OWNER);
route('POST', '/api/bills/send', async ({ db, env, user, body }) => {
  const month = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : today().slice(0, 7);
  const ids = new Set((body.student_ids || []).map(Number));
  if (!ids.size) fail(400, '청구서를 보낼 학생을 골라 주세요');
  const settings = await getSettings(db);
  const mm = Number(month.slice(5));
  const kind = BILL_KINDS.includes(body.kind) ? body.kind : 'tuition';
  const targets = (await billRows(db, month, kind)).filter((r) => ids.has(r.id) && r.total > 0);
  if (!targets.length) fail(400, '보낼 금액이 있는 학생이 없어요 (이미 다 냈어요)');
  const msgs = [];
  const billInfo = [];
  for (const t of targets) {
    const lines = [];
    const useT = kind !== 'book' && t.tuition_due > 0, useB = kind !== 'tuition' && t.book_due > 0;
    if (useT) lines.push(`· ${mm}월 교육비 ${t.tuition_due.toLocaleString('ko-KR')}원${t.discount ? ` (할인 ${t.discount.toLocaleString('ko-KR')}원 적용)` : ''}${t.extra ? ` (추가 수업 ${t.extra.toLocaleString('ko-KR')}원 포함)` : ''}${t.paid ? ` (이미 ${t.paid.toLocaleString('ko-KR')}원 납부)` : ''}`);
    if (useB) lines.push(`· 교재비 ${t.book_due.toLocaleString('ko-KR')}원${t.recent_books ? ` (${t.recent_books})` : ''}`);
    const tpl = kind === 'tuition' ? settings.tpl_bill_tuition : kind === 'book' ? settings.tpl_bill_book : settings.tpl_bill;
    const text = fillTemplate(tpl, { 학원: settings.academy_name, 학생: t.name, 월: mm, 내역: lines.join('\n'), 합계: `${t.total.toLocaleString('ko-KR')}원`, 계좌: accountText(settings, useT, useB) });
    const parts = messagesFor(t._r, { kind: '청구서', text, ref_type: 'bill', ka: { key: 'bill', vars: { 학원: settings.academy_name, 학생: t.name, 구분: kind === 'tuition' ? `${mm}월 교육비` : kind === 'book' ? '교재비' : `${mm}월 수납`, 내역: lines.join('\n'), 합계: `${t.total.toLocaleString('ko-KR')}원` } } });
    msgs.push(...parts);
    billInfo.push({ t, lines, n: parts.length });
  }
  const results = await sendMessages(env, db, settings, user.id, msgs);
  let k = 0;
  const stmts = [];
  const out = [];
  for (const bi of billInfo) {
    const rs = results.slice(k, k + bi.n);
    k += bi.n;
    const status = rs.some((x) => x.status === '발송' || x.status === '알림톡') ? '발송' : rs.some((x) => x.status === '미리보기') ? '미리보기' : '실패';
    stmts.push(db.prepare('INSERT INTO bills (student_id, month, kind, items, total, status, sent_by) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(bi.t.id, month, kind, JSON.stringify({ tuition: kind === 'book' ? 0 : bi.t.tuition_due, book: kind === 'tuition' ? 0 : bi.t.book_due, discount: bi.t.discount, lines: bi.lines }), bi.t.total, status, user.id));
    out.push({ student_id: bi.t.id, name: bi.t.name, total: bi.t.total, status, error: (rs.find((x) => x.error) || {}).error || null });
  }
  await db.batch(stmts);
  return { ok: true, sent: out.filter((x) => x.status !== '실패').length, failed: out.filter((x) => x.status === '실패').length, results: out };
}, OWNER);

// ───────── 수업 일지 ─────────
// 반·날짜마다 한 장: 수업 내용(진도), 숙제, 학생별 메모(학부모에게 가지 않음)

// ── 수업 영역(트랙): 영역 → 교재 → UNIT. 초등영어 A·B반은 처음부터 아래 구성이 들어가 있어요.
const rng = (n) => Array.from({ length: n }, (_, i) => i + 1);
const ELEM_ENG_TRACKS = [
  { name: 'Speaking', books: rng(6).map((n) => `Come On Everyone ${n}`) },
  { name: 'Grammar', books: [...rng(3).map((n) => `Grammar Stage Start ${n}`), ...rng(3).map((n) => `Grammar Stage ${n}`), ...rng(3).map((n) => `Grammar Stage Plus ${n}`)] },
  { name: 'Reading', books: ['Read It 60-1', 'Read It 60-2', 'Read It 100-1', 'Read It 100-2', 'Read It 100-3'] },
  { name: 'Listening', books: [...rng(3).map((n) => `Listening Stage Start ${n}`), ...rng(3).map((n) => `Listening Stage ${n}`), ...rng(3).map((n) => `Listening Stage Plus ${n}`)] },
  { name: 'Voca', books: [] },
].map((t) => ({ ...t, units: 16 }));
// Voca 교재: 초등영어 A반 = 리스닝스테이지 + 서브젝트링크 / B반 = 리드잇 + 리스닝스테이지
const VOCA_KINDS = ['한글뜻', '스펠링', '혼합'];
const LS_BOOKS = ELEM_ENG_TRACKS.find((t) => t.name === 'Listening').books;
const RI_BOOKS = ELEM_ENG_TRACKS.find((t) => t.name === 'Reading').books;
const SL_BOOKS = [...rng(3).map((n) => `Subject Link Starter ${n}`), ...rng(9).map((n) => `Subject Link ${n}`)];
// 초등영어 반 Voca 교재는 4권으로만
const ELEM_VOCA4 = ['Read It_Key Word', 'Read It_Word', 'Listening Stage', 'SubjectLink'];
// 초등 단어 교재는 시리즈 이름으로 묶어요: 'Listening Stage 3' → 'Listening Stage', 'Read It 60-2 키워드' → 'Read It_Key Word'
function vocaSeries(name) {
  const n = String(name || '');
  if (/listening\s*stage|리스닝\s*스테이지/i.test(n)) return 'Listening Stage';
  if (/subject\s*link|서브젝트?\s*링크/i.test(n)) return 'SubjectLink';
  if (/read\s*it|리드\s*잇/i.test(n)) return /key\s*word|키\s*워드/i.test(n) ? 'Read It_Key Word' : /word|워드|단어/i.test(n) ? 'Read It_Word' : null;
  return null;
}
function vocaDefaults(courseName) {
  return /초등\s*영어/i.test(String(courseName || '')) ? [...ELEM_VOCA4] : [];
}
const isVocaTrack = (name) => /voca|보카|단어/i.test(String(name || ''));
const MOODS = ['집중 잘함', '활발함', '보통', '산만함', '지쳐 보임'];
// ── 개별 수업 반(초등수학 A·B): 학생마다 진도·숙제를 따로 써요. 교재는 고르기만.
const ELEM_MATH_BOOKS = ['왕수학 기본편', '왕수학 실력편', '플라토', '수학독해', '수학리더 연산', '몬스터 연산'];
function courseIndiv(course) {
  if (course.log_indiv) { try { const o = JSON.parse(course.log_indiv); if (o && Array.isArray(o.books)) return o.on ? o : null; } catch {} }
  return /초등\s*수학\s*[AB]/i.test(course.name || '') ? { on: true, books: ELEM_MATH_BOOKS } : null;
}
// 학생 한 명의 진도·숙제 줄: [{book, memo}]
const indivLines = (raw) => (Array.isArray(raw) ? raw : []).slice(0, 8).map((x) => ({ book: clean(x.book), memo: clean(x.memo) })).filter((x) => x.book || x.memo);
const indivText = (x) => [x.book, x.memo].filter(Boolean).join(' ') || '숙제';
route('PUT', '/api/courses/:id/indiv', async ({ db, user, body, params }) => {
  const course = await mustEditCourse(db, user, Number(params.id));
  const books = (Array.isArray(body.books) ? body.books : String(body.books || '').split('\n')).map((b) => String(b).trim()).filter(Boolean).slice(0, 30);
  const val = body.on ? JSON.stringify({ on: true, books }) : JSON.stringify({ on: false, books: [] });
  await q.run(db, 'UPDATE courses SET log_indiv = ? WHERE id = ?', val, course.id);
  return { ok: true, indiv: courseIndiv({ ...course, log_indiv: val }) };
});
// 반별로 기본 영역 교재에 더 넣는 교재 (처음 한 번만 넣어요 · 나중에 [교재·단원 고치기]에서 빼도 다시 안 생겨요)
const TRACK_EXTRA_BOOKS = [
  { re: /초등\s*영어\s*A/i, area: 'Reading', book: 'Subject Link Starter 3', key: 'a_sl3' },
  // Voca 교재를 4권으로 바꿔요 (한 번만)
  { re: /초등\s*영어/i, area: 'Voca', set: ELEM_VOCA4, key: 'voca4' },
];
async function applyTrackExtras(db, course) {
  const todo = TRACK_EXTRA_BOOKS.filter((x) => x.re.test(course.name || ''));
  if (!todo.length) return course;
  const done = new Set(String(course.track_extras || '').split(',').filter(Boolean));
  const need = todo.filter((x) => !done.has(x.key));
  if (!need.length) return course;
  const tracks = courseTracks(course).map((t) => ({ ...t, books: [...(t.books || [])] }));
  for (const x of need) {
    const t = tracks.find((y) => y.name === x.area);
    if (t && x.set) t.books = [...x.set];
    else if (t && x.book && !t.books.includes(x.book)) t.books.push(x.book);
    done.add(x.key);
  }
  const lt = JSON.stringify(tracks), te = [...done].join(',');
  await q.run(db, 'UPDATE courses SET log_tracks = ?, track_extras = ? WHERE id = ?', lt, te, course.id);
  return { ...course, log_tracks: lt, track_extras: te };
}
function courseTracks(course) {
  let a = null;
  if (course.log_tracks) { try { const x = JSON.parse(course.log_tracks); if (Array.isArray(x)) a = x; } catch {} }
  if (!a) a = /초등\s*영어\s*[AB]/i.test(course.name || '') ? ELEM_ENG_TRACKS : [];
  // Voca 교재를 따로 안 정했으면 반 이름(A·B)에 맞는 기본 교재를 넣어요
  return a.map((t) => (isVocaTrack(t.name) && !(t.books || []).length ? { ...t, books: vocaDefaults(course.name) } : t));
}
function cleanTracks(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 12).map((t) => ({
    name: clean(t.name),
    books: (Array.isArray(t.books) ? t.books : String(t.books || '').split('\n')).map((b) => String(b).trim()).filter(Boolean).slice(0, 40),
    units: Math.max(0, Math.min(60, Math.trunc(Number(t.units) || 0))),
  })).filter((t) => t.name);
}
route('PUT', '/api/courses/:id/tracks', async ({ db, user, body, params }) => {
  const course = await mustEditCourse(db, user, Number(params.id));
  const tracks = body.preset === 'elem_english' ? ELEM_ENG_TRACKS : cleanTracks(body.tracks);
  await q.run(db, 'UPDATE courses SET log_tracks = ? WHERE id = ?', JSON.stringify(tracks), course.id);
  return { ok: true, tracks };
});


// ── 교재 목차: 앱에 들어 있는 것 + 엑셀로 올린 것. 반마다 쓸 목차를 골라요(log_toc = ["교재|과목"]).
async function tocLibrary(db) {
  const lib = new Map(BUILTIN_TOC.map((t) => [`${t.book}|${t.subject}`, { book: t.book, subject: t.subject, rows: t.rows, builtin: true }]));
  for (const r of await q.all(db, 'SELECT book, subject, big, mid, small, page FROM book_toc ORDER BY book, subject, seq')) {
    const k = `${r.book}|${r.subject}`;
    if (!lib.has(k) || lib.get(k).builtin && !lib.get(k).replaced) lib.set(k, { book: r.book, subject: r.subject, rows: [], replaced: true });
    lib.get(k).rows.push({ big: r.big, mid: r.mid || '', small: r.small || '', page: r.page });
  }
  return lib;
}
function courseTocKeys(course) {
  if (course.log_toc) { try { const a = JSON.parse(course.log_toc); if (Array.isArray(a)) return a; } catch {} }
  return /HM\s*1\s*-\s*1/i.test(course.name || '') ? ['개념원리|공통수학1'] : [];
}
route('GET', '/api/toc', async ({ db }) => {
  const lib = await tocLibrary(db);
  return { books: [...lib.entries()].map(([key, t]) => ({ key, book: t.book, subject: t.subject, count: t.rows.length, builtin: !!t.builtin })) };
});
// 목차 엑셀 올리기: rows = [{book, subject, big, mid, small, page}] — 같은 교재·과목은 통째로 바꿔요
route('POST', '/api/toc', async ({ db, body }) => {
  const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 3000).map((r) => ({ book: clean(r.book), subject: clean(r.subject), big: clean(r.big), mid: clean(r.mid), small: clean(r.small), page: Math.trunc(Number(String(r.page ?? '').replace(/[^\d]/g, ''))) || null }));
  let lastBig = '', lastMid = '', lastBook = '', lastSub = '';
  const ok = [];
  for (const r of rows) {
    r.book = r.book || lastBook; r.subject = r.subject || lastSub;
    if (r.big) { lastBig = r.big; if (!r.mid) lastMid = ''; } else r.big = lastBig;
    if (r.mid) lastMid = r.mid; else r.mid = lastMid;
    lastBook = r.book; lastSub = r.subject;
    if (r.book && r.subject && r.big && (r.small || r.mid)) ok.push(r);
  }
  if (!ok.length) fail(400, '목차를 읽지 못했어요. 첫 줄 제목을 "교재 · 과목 · 대단원 · 중단원 · 소단원 · 페이지"로 해 주세요');
  const keys = [...new Set(ok.map((r) => `${r.book}|${r.subject}`))];
  if (body.preview) return { ok: true, preview: true, books: keys.map((k) => ({ key: k, count: ok.filter((r) => `${r.book}|${r.subject}` === k).length })), sample: ok.slice(0, 8) };
  const stmts = keys.map((k) => { const [b, sj] = k.split('|'); return db.prepare('DELETE FROM book_toc WHERE book = ? AND subject = ?').bind(b, sj); });
  ok.forEach((r, i) => stmts.push(db.prepare('INSERT INTO book_toc (book, subject, big, mid, small, page, seq) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(r.book, r.subject, r.big, r.mid || null, r.small || null, r.page, i)));
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  return { ok: true, books: keys, count: ok.length };
}, OM);
route('PUT', '/api/courses/:id/toc', async ({ db, user, body, params }) => {
  const course = await mustEditCourse(db, user, Number(params.id));
  const lib = await tocLibrary(db);
  const keys = (Array.isArray(body.keys) ? body.keys : []).map(String).filter((k) => lib.has(k)).slice(0, 10);
  await q.run(db, 'UPDATE courses SET log_toc = ? WHERE id = ?', JSON.stringify(keys), course.id);
  return { ok: true, keys };
});
async function courseToc(db, course) {
  const keys = courseTocKeys(course);
  if (!keys.length) return [];
  const lib = await tocLibrary(db);
  return keys.filter((k) => lib.has(k)).map((k) => ({ key: k, ...lib.get(k) }));
}

// ── 운영 종료된 반 삭제 (원장만, 종료된 반만). 학생 단어시험 기록은 학생에게 남겨요.
route('DELETE', '/api/courses/:id', async ({ db, body, params }) => {
  const c = await q.first(db, 'SELECT * FROM courses WHERE id = ?', Number(params.id));
  if (!c) fail(404, '반을 찾을 수 없어요');
  if (c.active) fail(400, '운영 중인 반은 지울 수 없어요. 먼저 [고치기]에서 "운영 중인 반"을 끄고 종료된 반으로 바꿔 주세요');
  if (String((body && body.confirm_name) || '').replace(/\s/g, '') !== String(c.name).replace(/\s/g, '')) fail(400, '확인용 반 이름이 달라요');
  const id = c.id;
  await db.batch([
    db.prepare('DELETE FROM class_log_notes WHERE log_id IN (SELECT id FROM class_logs WHERE course_id = ?)').bind(id),
    ...['class_logs', 'enrollments', 'attendance', 'feedbacks', 'course_units', 'log_reminders', 'hw_checks'].map((t) => db.prepare(`DELETE FROM ${t} WHERE course_id = ?`).bind(id)),
    db.prepare('UPDATE word_tests SET course_id = NULL WHERE course_id = ?').bind(id),
    db.prepare('UPDATE makeups SET course_id = NULL WHERE course_id = ?').bind(id),
    db.prepare('DELETE FROM online_checks WHERE task_id IN (SELECT id FROM online_tasks WHERE course_id = ?)').bind(id),
    db.prepare('DELETE FROM online_tasks WHERE course_id = ?').bind(id),
    db.prepare('DELETE FROM courses WHERE id = ?').bind(id),
  ]);
  return { ok: true };
}, OWNER);

route('GET', '/api/classlog', async ({ db, user, query }) => {
  const course = await mustSeeCourse(db, user, Number(query.course_id));
  const date = isDate(query.date) ? query.date : today();
  const log = await q.first(db, `SELECT l.*, u.name AS teacher_name FROM class_logs l LEFT JOIN users u ON u.id = l.teacher_id WHERE l.course_id = ? AND l.date = ?`, course.id, date);
  const notes = log ? await q.all(db, 'SELECT student_id, note, hw, achieve, progress, hw_items FROM class_log_notes WHERE log_id = ?', log.id) : [];
  const recent = await q.all(db, `SELECT date, content, homework, books, lessons, toc_lessons, class_mood, class_achieve, class_note FROM class_logs WHERE course_id = ? AND date < ? ORDER BY date DESC LIMIT 3`, course.id, date);
  const units = await q.all(db, 'SELECT * FROM course_units WHERE course_id = ? ORDER BY seq, id', course.id);
  // 지난 수업 숙제 검사 누적 (최근 30일 × 횟수)
  const hwMiss = await q.all(db, `SELECT n.student_id, SUM(CASE WHEN n.hw = '×' THEN 1 ELSE 0 END) AS miss, SUM(CASE WHEN n.hw = '△' THEN 1 ELSE 0 END) AS part
    FROM class_log_notes n JOIN class_logs l ON l.id = n.log_id WHERE l.course_id = ? AND l.date >= ? AND l.date < ? GROUP BY n.student_id`, course.id, addDays(date, -30), date);
  const words = await q.all(db, 'SELECT id, student_id, score, total, passed, attempt, book, range, kind, tag, photo_v FROM word_tests WHERE course_id = ? AND date = ? ORDER BY attempt, id', course.id, date);
  const indiv = courseIndiv(course);
  let indivSrc = [], lastBook = [];
  if (indiv) {
    // 학생마다 가장 최근에 낸 숙제 (검사할 것)
    const rows = await q.all(db, `SELECT n.student_id, n.log_id, l.date, n.hw_items FROM class_log_notes n JOIN class_logs l ON l.id = n.log_id
      WHERE l.course_id = ? AND l.date < ? AND IFNULL(n.hw_items, '') != '' ORDER BY l.date DESC LIMIT 400`, course.id, date);
    const seen = new Set();
    for (const r of rows) { if (seen.has(r.student_id)) continue; seen.add(r.student_id); let it = []; try { it = JSON.parse(r.hw_items); } catch {} if (it.length) indivSrc.push({ student_id: r.student_id, log_id: r.log_id, date: r.date, items: it.map(indivText) }); }
    // 학생마다 지난번에 쓴 교재 (오늘 진도 칸에 미리 골라 둬요)
    const pr = await q.all(db, `SELECT n.student_id, n.progress FROM class_log_notes n JOIN class_logs l ON l.id = n.log_id WHERE l.course_id = ? AND l.date < ? AND IFNULL(n.progress, '') != '' ORDER BY l.date DESC LIMIT 400`, course.id, date);
    const seen2 = new Set();
    for (const r of pr) { if (seen2.has(r.student_id)) continue; seen2.add(r.student_id); try { const a = JSON.parse(r.progress); if (a[0] && a[0].book) lastBook.push({ student_id: r.student_id, book: a[0].book }); } catch {} }
  }
  const indivChecks = indivSrc.length ? await q.all(db, `SELECT id, src_log_id, item_idx, student_id, status, check_date, done_at, memo FROM hw_checks WHERE ${indivSrc.map(() => '(src_log_id = ? AND student_id = ?)').join(' OR ')}`, ...indivSrc.flatMap((x) => [x.log_id, x.student_id])) : [];
  const hwSrc = indiv ? null : await hwSource(db, course.id, date);
  // 교재 고정: 지난 일지에서 고른 영역·교재 (오늘 일지가 비어 있으면 미리 골라 둬요)
  const prevL = await q.first(db, `SELECT lessons FROM class_logs WHERE course_id = ? AND date < ? AND IFNULL(lessons, '') != '' ORDER BY date DESC LIMIT 1`, course.id, date);
  const lastHwBook = [];
  if (indiv) {
    const hr = await q.all(db, `SELECT n.student_id, n.hw_items FROM class_log_notes n JOIN class_logs l ON l.id = n.log_id WHERE l.course_id = ? AND l.date < ? AND IFNULL(n.hw_items, '') != '' ORDER BY l.date DESC LIMIT 400`, course.id, date);
    const seen = new Set();
    for (const r of hr) { if (seen.has(r.student_id)) continue; seen.add(r.student_id); try { const a = JSON.parse(r.hw_items).map((x) => x.book).filter(Boolean); if (a.length) lastHwBook.push({ student_id: r.student_id, books: [...new Set(a)] }); } catch {} }
  }
  const hwChecks = hwSrc ? await q.all(db, 'SELECT id, item_idx, student_id, status, check_date, done_at, memo FROM hw_checks WHERE src_log_id = ?', hwSrc.log_id) : [];
  const hwOpen = await q.all(db, `SELECT h.student_id, COUNT(*) AS n FROM hw_checks h JOIN enrollments e ON e.student_id = h.student_id AND e.course_id = ? WHERE h.done_at IS NULL AND h.status IN ('△', '×') AND h.check_date < ? GROUP BY h.student_id`, course.id, date);
  // 교재별 진도: 그 반의 [📚 교재·일지]에 등록한 교재만 골라요 (등록 안 한 반은 직접 적기)
  const progBooks = isElemCourseName(course.name) ? [] : (await q.all(db, `SELECT book, MIN(id) AS o FROM course_units WHERE course_id = ? AND IFNULL(TRIM(book), '') != '' GROUP BY book ORDER BY o`, course.id)).map((b) => b.book);
  return { prog_books: progBooks, hw_pick: hwPickCourse(course), log, notes, recent, units, hw_miss: hwMiss, fields: parseFields(course.log_fields), words, tracks: courseTracks(await applyTrackExtras(db, course)), moods: MOODS, hw_src: hwSrc, hw_checks: hwChecks, hw_open: hwOpen, toc: await courseToc(db, course), indiv, indiv_src: indivSrc, indiv_checks: indivChecks, last_book: lastBook, prev_lessons: prevL ? prevL.lessons : null, last_hw_books: lastHwBook };
});

// 숙제가 올라가면 그 반 학생 새솔 노트로 알림 (일지 하나에 한 번만)
const hwSids = (x, course) => (hwPickCourse(course) && Array.isArray(x.sids) && x.sids.length ? { sids: [...new Set(x.sids.map(Number).filter((n) => n > 0))].slice(0, 80) } : {});
async function hwNotify(env, db, course, logId) {
  const L = await q.first(db, 'SELECT homework, homework_items FROM class_logs WHERE id = ?', logId);
  const indiv = await q.all(db, `SELECT student_id FROM class_log_notes WHERE log_id = ? AND IFNULL(hw_items, '') != ''`, logId);
  const sids = L && L.homework ? (await q.all(db, `SELECT e.student_id FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? AND s.status = '재원'`, course.id)).map((x) => x.student_id) : indiv.map((x) => x.student_id);
  // 학생을 골라 낸 숙제는 받은 학생에게만 알려요
  const tg = hwTargetsOf(L);
  const sids2 = tg.length && tg.every(Boolean) ? sids.filter((x) => tg.some((t) => t.includes(x))) : sids;
  if (!sids2.length) return;
  await notifySafe(env, db, await studentUserIds(db, sids2), { title: `✏️ ${course.name} 새 숙제`, body: L && L.homework ? L.homework.slice(0, 120) : '선생님이 숙제를 올렸어요', url: '/study', dedupe: `hw|${logId}` });
}
route('PUT', '/api/classlog', async ({ env, db, user, body }) => {
  const course = await mustSeeCourse(db, user, Number(body.course_id));
  const date = isDate(body.date) ? body.date : today();
  // 숙제만 먼저 저장: 숙제 칸만 저장하고 나머지는 그대로 둬요. 일지는 "아직 안 씀"으로 남아서 알림이 계속 가요.
  if (body.hw_only) {
    const old = await q.first(db, 'SELECT * FROM class_logs WHERE course_id = ? AND date = ?', course.id, date);
    const hwArr = (Array.isArray(body.homework_items) ? body.homework_items : []).slice(0, 30).map((x) => ({ area: clean(x.area), book: clean(x.book), unit: Math.trunc(Number(x.unit)) || null, memo: clean(x.memo), ...hwSids(x, course) })).filter((x) => x.book || x.unit || x.memo);
    const items = hwArr.length ? JSON.stringify(hwArr) : null;
    const hwText = hwArr.length ? hwArr.map((x) => [x.area && x.book ? x.book : x.area, x.unit ? `UNIT ${x.unit}` : '', x.memo].filter(Boolean).join(' ')).join(' / ').slice(0, 500) : clean(body.homework);
    const indivHw = (body.notes || []).map((n) => ({ sid: Number(n.student_id), items: indivLines(n.hw_items) }));
    if (!hwText && !indivHw.some((n) => n.items.length)) fail(400, '숙제를 적어 주세요');
    if (old) {
      await q.run(db, `UPDATE class_logs SET homework = ?, homework_items = ?, updated_at = datetime('now') WHERE id = ?`, hwText, items, old.id);
    } else {
      await q.run(db, `INSERT INTO class_logs (course_id, date, teacher_id, homework, homework_items, draft, updated_at) VALUES (?, ?, ?, ?, ?, 1, datetime('now'))`, course.id, date, user.id, hwText, items);
    }
    const log = await q.first(db, 'SELECT id, draft FROM class_logs WHERE course_id = ? AND date = ?', course.id, date);
    const enrolled = new Set((await q.all(db, 'SELECT student_id FROM enrollments WHERE course_id = ?', course.id)).map((r) => r.student_id));
    const st = indivHw.filter((n) => enrolled.has(n.sid)).map((n) => db.prepare(`INSERT INTO class_log_notes (log_id, student_id, hw_items) VALUES (?, ?, ?) ON CONFLICT (log_id, student_id) DO UPDATE SET hw_items = excluded.hw_items`).bind(log.id, n.sid, n.items.length ? JSON.stringify(n.items) : null));
    if (st.length) await db.batch(st);
    await hwNotify(env, db, course, log.id);
    return { ok: true, id: log.id, hw_only: true, draft: !!log.draft };
  }
  const content = clean(body.content);
  let homework = clean(body.homework);
  const HW = ['○', '△', '×'], ACH = ['상', '중', '하'];
  const notes = (body.notes || []).map((n) => { const pg = indivLines(n.progress), hi = indivLines(n.hw_items); return { sid: Number(n.student_id), note: clean(n.note), hw: HW.includes(n.hw) ? n.hw : null, achieve: ACH.includes(n.achieve) ? n.achieve : null, progress: pg.length ? JSON.stringify(pg) : null, hw_items: hi.length ? JSON.stringify(hi) : null }; });
  const unitIds = [...new Set((body.unit_ids || []).map(Number).filter(Boolean))];
  const books = [...new Set((body.books || []).map(clean).filter(Boolean))].slice(0, 10).join(', ') || null;
  const ex = {};
  for (const [k, v] of Object.entries(body.extras || {}).slice(0, 20)) { const kk = clean(k), vv = clean(v); if (kk && vv) ex[kk] = vv.slice(0, 200); }
  const extras = Object.keys(ex).length ? JSON.stringify(ex) : null;
  // 영역별 수업 내용: [{area, book, unit, memo}]
  const lessonsArr = (Array.isArray(body.lessons) ? body.lessons : []).slice(0, 10).map((x) => ({
    area: clean(x.area), book: clean(x.book), unit: Math.trunc(Number(x.unit)) || null, memo: clean(x.memo), ...(VOCA_KINDS.includes(x.kind) ? { kind: x.kind } : {}),
  })).filter((x) => x.area && (x.book || x.unit || x.memo || x.kind));
  const lessons = lessonsArr.length ? JSON.stringify(lessonsArr) : null;
  // 숙제(영역 반): 교재·UNIT·메모 줄 + 교재 없는 메모 줄
  const hwArr = (Array.isArray(body.homework_items) ? body.homework_items : []).slice(0, 30).map((x) => ({
    area: clean(x.area), book: clean(x.book), unit: Math.trunc(Number(x.unit)) || null, memo: clean(x.memo), ...hwSids(x, course),
  })).filter((x) => x.book || x.unit || x.memo);
  const homeworkItems = hwArr.length ? JSON.stringify(hwArr) : null;
  const hwText = hwArr.map((x) => [x.area && x.book ? x.book : x.area, x.unit ? `UNIT ${x.unit}` : '', x.memo].filter(Boolean).join(' ')).join(' / ');
  const tocArr = (Array.isArray(body.toc_lessons) ? body.toc_lessons : []).slice(0, 10).map((x) => ({ book: clean(x.book), subject: clean(x.subject), big: clean(x.big), mid: clean(x.mid), small: clean(x.small), page: clean(x.page) })).filter((x) => x.big || x.page);
  const tocLessons = tocArr.length ? JSON.stringify(tocArr) : null;
  const classMood = MOODS.includes(body.class_mood) ? body.class_mood : null;
  const classAch = ACH.includes(body.class_achieve) ? body.class_achieve : null;
  const classNote = clean(body.class_note);
  if (homeworkItems && !homework) homework = hwText.slice(0, 500);
  if (!content && !homework && !books && !extras && !lessons && !tocLessons && !classMood && !classAch && !classNote && !notes.some((n) => n.note || n.hw || n.achieve || n.progress || n.hw_items) && !unitIds.length) fail(400, '수업 내용이나 숙제를 적거나, 교재·단원을 골라 주세요');
  await q.run(
    db,
    `INSERT INTO class_logs (course_id, date, teacher_id, content, homework, books, extras, lessons, homework_items, toc_lessons, class_mood, class_achieve, class_note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT (course_id, date) DO UPDATE SET teacher_id = excluded.teacher_id, content = excluded.content, homework = excluded.homework, books = excluded.books, extras = excluded.extras,
       lessons = excluded.lessons, homework_items = excluded.homework_items, toc_lessons = excluded.toc_lessons, draft = 0, class_mood = excluded.class_mood, class_achieve = excluded.class_achieve, class_note = excluded.class_note, updated_at = excluded.updated_at`,
    course.id, date, user.id, content, homework, books, extras, lessons, homeworkItems, tocLessons, classMood, classAch, classNote
  );
  const log = await q.first(db, 'SELECT id FROM class_logs WHERE course_id = ? AND date = ?', course.id, date);
  const enrolled = new Set((await q.all(db, 'SELECT student_id FROM enrollments WHERE course_id = ?', course.id)).map((r) => r.student_id));
  const stmts = [];
  for (const n of notes) {
    if (!enrolled.has(n.sid)) continue;
    stmts.push(n.note || n.hw || n.achieve || n.progress || n.hw_items
      ? db.prepare('INSERT INTO class_log_notes (log_id, student_id, note, hw, achieve, progress, hw_items) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (log_id, student_id) DO UPDATE SET note = excluded.note, hw = excluded.hw, achieve = excluded.achieve, progress = excluded.progress, hw_items = excluded.hw_items').bind(log.id, n.sid, n.note, n.hw, n.achieve, n.progress, n.hw_items)
      : db.prepare('DELETE FROM class_log_notes WHERE log_id = ? AND student_id = ?').bind(log.id, n.sid));
  }
  // 진도: 이 일지에서 체크한 단원을 "완료"로, 체크를 푼 단원은 되돌림
  if (Array.isArray(body.unit_ids)) {
    stmts.push(db.prepare('UPDATE course_units SET done_date = NULL, done_log_id = NULL WHERE course_id = ? AND done_log_id = ?').bind(course.id, log.id));
    for (const uid of unitIds) stmts.push(db.prepare('UPDATE course_units SET done_date = ?, done_log_id = ? WHERE id = ? AND course_id = ? AND (done_log_id IS NULL OR done_log_id = ?)').bind(date, log.id, uid, course.id, log.id));
  }
  if (stmts.length) await db.batch(stmts);
  await fillWordFromLog(db, course, date, lessons);
  await deriveHw(db, course.id, date);
  await hwNotify(env, db, course, log.id);
  return { ok: true, id: log.id };
});
// 일지 Voca(교재·UNIT·시험 유형)를 그날 단어시험 기록의 빈칸에 채워요 (이미 적힌 건 그대로)
async function fillWordFromLog(db, course, date, lessonsJson) {
  let ls = []; try { ls = lessonsJson ? JSON.parse(lessonsJson) : []; } catch {}
  const v = ls.find((x) => isVocaTrack(x.area) && (x.book || x.unit || x.kind));
  if (!v) return;
  const book = (isElemCourseName(course.name) && vocaSeries(v.book)) || v.book || null;
  const range = v.unit ? `UNIT ${String(v.unit).padStart(2, '0')}` : null;
  await q.run(db, `UPDATE word_tests SET book = CASE WHEN IFNULL(book, '') = '' THEN ? ELSE book END, range = CASE WHEN IFNULL(range, '') = '' THEN ? ELSE range END, kind = IFNULL(kind, ?)
    WHERE course_id = ? AND date = ? AND (IFNULL(book, '') = '' OR IFNULL(range, '') = '' OR kind IS NULL)`, book, range, v.kind || null, course.id, date);
}



// 성취도 지우기: 학생 한 명(성취도·메모) 또는 반 전체(분위기·성취도·메모). 숙제·진도 기록은 그대로 둬요.
route('POST', '/api/classlog/clear-achieve', async ({ db, user, body }) => {
  const course = await mustSeeCourse(db, user, Number(body.course_id));
  const date = isDate(body.date) ? body.date : fail(400, '날짜가 없어요');
  const log = await q.first(db, 'SELECT id FROM class_logs WHERE course_id = ? AND date = ?', course.id, date);
  if (!log) return { ok: true, nothing: true };
  if (body.whole_class) {
    await q.run(db, `UPDATE class_logs SET class_mood = NULL, class_achieve = NULL, class_note = NULL, updated_at = datetime('now') WHERE id = ?`, log.id);
  } else {
    const sid = Number(body.student_id);
    await q.run(db, 'UPDATE class_log_notes SET achieve = NULL, note = NULL WHERE log_id = ? AND student_id = ?', log.id, sid);
    await q.run(db, `DELETE FROM class_log_notes WHERE log_id = ? AND student_id = ? AND IFNULL(hw, '') = '' AND IFNULL(progress, '') = '' AND IFNULL(hw_items, '') = ''`, log.id, sid);
  }
  return { ok: true };
});

// ───────── 숙제 건별 검사 ─────────
// 숙제 목록: 영역 반은 homework_items, 다른 반은 숙제 한 줄을 한 건으로 봐요
// 초등 반을 뺀 모든 반: 숙제 줄마다 받을 학생을 고를 수 있어요 (sids 가 없으면 반 전체)
const hwPickCourse = (c) => !isElemCourseName(c && c.name);
function hwTargetsOf(log) {
  let a = [];
  try { a = log && log.homework_items ? JSON.parse(log.homework_items) : []; } catch {}
  return a.length ? a.map((x) => (Array.isArray(x.sids) && x.sids.length ? x.sids.map(Number) : null)) : [];
}
const hwForStudent = (log, sid) => { const t = hwTargetsOf(log); return (idx) => !t[idx] || t[idx].includes(Number(sid)); };
// 이 학생이 받은 숙제만 (번호는 원래 번호 그대로)
function hwItemsFor(log, sid) {
  const ok = hwForStudent(log, sid);
  return hwItemsOf(log).map((text, idx) => ({ text, idx })).filter((x) => ok(x.idx));
}
function hwItemsOf(log) {
  if (!log) return [];
  let a = [];
  try { a = log.homework_items ? JSON.parse(log.homework_items) : []; } catch {}
  if (a.length) return a.map((x) => [x.area && x.book ? x.book : x.area || '', x.unit ? `UNIT ${x.unit}` : '', x.memo || ''].filter(Boolean).join(' ') || '숙제');
  return log.homework ? [log.homework] : [];
}
const HWS = ['○', '△', '×'];
// 검사한 날 일지의 학생별 숙제 칸(○△×)을 건별 검사로 자동 계산해요 (나중에 해 오면 ○로 바뀌어요)
async function deriveHw(db, courseId, date) {
  const log = await q.first(db, 'SELECT id FROM class_logs WHERE course_id = ? AND date = ?', courseId, date);
  if (!log) return;
  const rows = await q.all(db, 'SELECT student_id, status, done_at FROM hw_checks WHERE course_id = ? AND check_date = ?', courseId, date);
  const by = new Map();
  for (const r of rows) { if (!by.has(r.student_id)) by.set(r.student_id, []); by.get(r.student_id).push(r.done_at ? '○' : r.status); }
  const stmts = [];
  for (const [sid, list] of by) {
    const hw = list.every((x) => x === '○') ? '○' : list.every((x) => x === '×') ? '×' : '△';
    stmts.push(db.prepare(`INSERT INTO class_log_notes (log_id, student_id, hw) VALUES (?, ?, ?) ON CONFLICT (log_id, student_id) DO UPDATE SET hw = excluded.hw`).bind(log.id, sid, hw));
  }
  if (stmts.length) await db.batch(stmts);
}
async function hwSource(db, courseId, date) {
  const src = await q.first(db, `SELECT id, date, homework, homework_items FROM class_logs WHERE course_id = ? AND date < ? AND (IFNULL(homework, '') != '' OR IFNULL(homework_items, '') != '') ORDER BY date DESC LIMIT 1`, courseId, date);
  return src ? { log_id: src.id, date: src.date, items: hwItemsOf(src), targets: hwTargetsOf(src) } : null;
}
async function mustHwLog(db, user, srcLogId) {
  const src = await q.first(db, 'SELECT * FROM class_logs WHERE id = ?', Number(srcLogId));
  if (!src) fail(404, '숙제를 낸 일지를 찾을 수 없어요');
  const course = await mustSeeCourse(db, user, src.course_id);
  return { src, course, items: hwItemsOf(src), targets: hwTargetsOf(src) };
}
// 한 칸 체크 (status 가 비면 지워요). student_ids 를 주면 여러 명 한꺼번에.
route('POST', '/api/hwchecks', async ({ db, user, body }) => {
  const { src, course, items: logItems, targets } = await mustHwLog(db, user, body.src_log_id);
  const idx = Math.trunc(Number(body.item_idx));
  // 개별 숙제가 있는 학생은 그 학생 숙제 목록으로 봐요
  const own = new Map();
  for (const r of await q.all(db, `SELECT student_id, hw_items FROM class_log_notes WHERE log_id = ? AND IFNULL(hw_items, '') != ''`, src.id)) { try { own.set(r.student_id, JSON.parse(r.hw_items).map(indivText)); } catch {} }
  const itemsOf = (sid) => own.get(sid) || logItems;
  const date = isDate(body.check_date) ? body.check_date : today();
  if (date <= src.date) fail(400, '숙제를 낸 날 다음 수업에서 검사해 주세요');
  const status = HWS.includes(body.status) ? body.status : '';
  const enrolled = new Set((await q.all(db, 'SELECT student_id FROM enrollments WHERE course_id = ?', course.id)).map((r) => r.student_id));
  const ids = (Array.isArray(body.student_ids) ? body.student_ids : [body.student_id]).map(Number).filter((x) => enrolled.has(x)).filter((x) => idx >= 0 && idx < itemsOf(x).length).filter((x) => own.has(x) || !targets[idx] || targets[idx].includes(x));
  if (!ids.length) fail(400, idx >= 0 ? '숙제를 골라 주세요' : '이 반 학생이 아니에요');
  await db.batch(ids.map((sid) => status
    ? db.prepare(`INSERT INTO hw_checks (src_log_id, item_idx, item_text, course_id, student_id, check_date, status, checked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (src_log_id, item_idx, student_id) DO UPDATE SET status = excluded.status, check_date = excluded.check_date, checked_by = excluded.checked_by, checked_at = datetime('now'),
          done_at = CASE WHEN excluded.status = '○' THEN NULL ELSE hw_checks.done_at END, done_by = CASE WHEN excluded.status = '○' THEN NULL ELSE hw_checks.done_by END`)
      .bind(src.id, idx, itemsOf(sid)[idx], course.id, sid, date, status, user.id)
    : db.prepare('DELETE FROM hw_checks WHERE src_log_id = ? AND item_idx = ? AND student_id = ?').bind(src.id, idx, sid)));
  await deriveHw(db, course.id, date);
  return { ok: true, count: ids.length };
});
// 💬 숙제 검사 메모: 선생님이 적으면 학생 새솔 노트에 보이고 알림이 가요
route('POST', '/api/hwchecks/memo', async ({ env, db, user, body }) => {
  const c = body.id ? await q.first(db, 'SELECT * FROM hw_checks WHERE id = ?', Number(body.id))
    : await q.first(db, 'SELECT * FROM hw_checks WHERE src_log_id = ? AND item_idx = ? AND student_id = ?', Number(body.src_log_id), Number(body.item_idx), Number(body.student_id));
  if (!c) fail(400, '먼저 ○ △ × 를 눌러 숙제를 검사해 주세요');
  await mustSeeCourse(db, user, c.course_id);
  const memo = clean(body.memo) ? String(clean(body.memo)).slice(0, 300) : null;
  await q.run(db, `UPDATE hw_checks SET memo = ?, memo_at = ${memo ? "datetime('now')" : 'NULL'} WHERE id = ?`, memo, c.id);
  if (memo && memo !== c.memo) await notifySafe(env, db, await studentUserIds(db, [c.student_id]), { title: `💬 숙제 피드백 · ${c.status}`, body: `${String(c.item_text || '숙제').slice(0, 50)} · ${memo.slice(0, 80)}`, url: '/study', dedupe: `hwmemo|${c.id}|${Date.now() >> 16}` });
  return { ok: true, memo };
});
// 나중에 해 왔어요 → 미이행에서 빠지고, 검사한 날 일지의 숙제 칸도 다시 계산돼요
route('POST', '/api/hwchecks/:id/done', async ({ db, user, body, params }) => {
  const c = await q.first(db, 'SELECT * FROM hw_checks WHERE id = ?', Number(params.id));
  if (!c) fail(404, '숙제 기록을 찾을 수 없어요');
  await mustSeeCourse(db, user, c.course_id);
  const undo = !!body.undo;
  await q.run(db, `UPDATE hw_checks SET done_at = ${undo ? 'NULL' : "datetime('now')"}, done_by = ?, done_memo = ? WHERE id = ?`, undo ? null : user.id, undo ? null : clean(body.memo), c.id);
  await deriveHw(db, c.course_id, c.check_date);
  return { ok: true };
});
// 여러 건 한꺼번에 "해 왔어요"
route('POST', '/api/hwchecks/done-many', async ({ db, user, body }) => {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean).slice(0, 200);
  if (!ids.length) fail(400, '고른 숙제가 없어요');
  const rows = await q.all(db, `SELECT * FROM hw_checks WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  for (const c of rows) await mustSeeCourse(db, user, c.course_id);
  await db.batch(rows.map((c) => db.prepare(`UPDATE hw_checks SET done_at = datetime('now'), done_by = ? WHERE id = ? AND done_at IS NULL`).bind(user.id, c.id)));
  for (const k of new Set(rows.map((c) => `${c.course_id}|${c.check_date}`))) { const [cid, d] = k.split('|'); await deriveHw(db, Number(cid), d); }
  return { ok: true, count: rows.length };
});
// 대시보드: 미이행 숙제 + 아직 검사 안 한 숙제 (선생님은 내 반, 원장·감독은 전체)
route('GET', '/api/hwchecks/pending', async ({ db, user }) => {
  const mine = !seesAll(user);
  const open = await q.all(db, `SELECT h.*, s.name AS student_name, s.photo_v AS student_photo_v, c.name AS course_name, c.subject, c.teacher_id, u.name AS teacher_name, l.date AS src_date
    FROM hw_checks h JOIN students s ON s.id = h.student_id JOIN courses c ON c.id = h.course_id JOIN class_logs l ON l.id = h.src_log_id LEFT JOIN users u ON u.id = c.teacher_id
    WHERE h.done_at IS NULL AND h.status IN ('△', '×') AND s.status = '재원' ${mine ? 'AND c.teacher_id = ?' : ''}
    ORDER BY h.check_date, s.name LIMIT 500`, ...(mine ? [user.id] : []));
  // 숙제를 내고 다음 수업 일지까지 썼는데 검사를 한 건도 안 한 경우 (최근 14일)
  const unchecked = await q.all(db, `SELECT l.id AS src_log_id, l.date AS src_date, l.course_id, c.name AS course_name, c.teacher_id, u.name AS teacher_name,
      (SELECT MIN(n.date) FROM class_logs n WHERE n.course_id = l.course_id AND n.date > l.date) AS next_date
    FROM class_logs l JOIN courses c ON c.id = l.course_id LEFT JOIN users u ON u.id = c.teacher_id
    WHERE c.active = 1 AND l.date >= ? AND (IFNULL(l.homework, '') != '' OR IFNULL(l.homework_items, '') != '' OR EXISTS (SELECT 1 FROM class_log_notes x WHERE x.log_id = l.id AND IFNULL(x.hw_items, '') != ''))
      AND EXISTS (SELECT 1 FROM class_logs n WHERE n.course_id = l.course_id AND n.date > l.date)
      AND NOT EXISTS (SELECT 1 FROM hw_checks h WHERE h.src_log_id = l.id) ${mine ? 'AND c.teacher_id = ?' : ''}
    ORDER BY l.date`, addDays(today(), -14), ...(mine ? [user.id] : []));
  // 같은 학생 최근 30일 미이행 횟수 (많을수록 위로)
  const counts = new Map((await q.all(db, `SELECT student_id, COUNT(*) AS n FROM hw_checks INDEXED BY idx_hwc_date_status WHERE status IN ('△', '×') AND check_date >= ? GROUP BY student_id`, addDays(today(), -30))).map((r) => [r.student_id, r.n]));
  return { today: today(), open: open.map((x) => ({ ...x, miss30: counts.get(x.student_id) || 0, days: diffDays(today(), x.check_date) })), unchecked };
});

// ───────── 영단어 시험 채점 ─────────
const WORD_PHOTO_MAX = 900 * 1024;
// 재시험은 워드마스터 시리즈만 봐요 (초등 교재 등 다른 단어시험은 통과/불통만 기록)
const hasRetest = (book, grade) => /워드\s*마스터|word\s*master/i.test(String(book || '')) && !isElemGrade(grade);
// 초등(유치 포함) 학생은 재시험이 아예 없어요
// 반 이름으로 초등 반 알아보기: '초등…', '초4 영어' 처럼
const isElemCourseName = (n) => /초등|(^|\s)초\s?\d/.test(String(n || ''));
const isElemGrade = (g) => /^\s*(초|유)/.test(String(g || ''));
// 단어 숙제(틀린 단어 10번 쓰기)는 초등부만 — 중고등부는 불통이면 재시험이에요 (원장님 요청)
const wordHwElem = (grade, courseName) => isElemGrade(grade) || isElemCourseName(courseName);
const WORD_HW_DEFAULT = '틀린 단어 스펠링·뜻(한글) 10번씩 쓰기';
const WORD_HW_ELEM = '틀린단어 10번 쓰기(한글뜻+스펠링)';
const wordHwText = (t, settings, elem) => `${[t.book, t.range].filter(Boolean).join(' ')}${t.book || t.range ? ' · ' : ''}틀린 ${t.total - t.score}개 — ${elem ? WORD_HW_ELEM : (settings && settings.word_hw_text) || WORD_HW_DEFAULT}`;
// 초등 영어 교재(리드잇·그래머스테이지·리스닝스테이지)는 Day가 아니라 UNIT 01~16
const UNIT_BOOK_RE = /read\s*it|grammar\s*stage|listening\s*stage|리드\s*잇|그래머\s*스테이지|리스닝\s*스테이지/i;
const ELEM_WORD_BOOKS = ELEM_ENG_TRACKS.filter((t) => ['Grammar', 'Reading', 'Listening'].includes(t.name)).flatMap((t) => t.books).map((name) => ({ name, days: 16, unit: 'UNIT' }));
function wordBook(b) {
  const unit = b.unit === 'UNIT' || b.unit === 'Day' ? b.unit : UNIT_BOOK_RE.test(b.name) ? 'UNIT' : 'Day';
  const days = Math.max(1, Math.min(200, Math.trunc(Number(b.days) || 0) || (unit === 'UNIT' ? 16 : 40)));
  return { name: clean(b.name), days, unit };
}
function wordBooks(s) {
  let a = [];
  try { a = JSON.parse(s.word_books); if (!Array.isArray(a)) a = []; } catch {}
  a = a.filter((b) => b && b.name).map(wordBook);
  // 초등 영단어 교재는 4권으로만 (예전 초등 교재 그래머·리드잇·리스닝스테이지 권별 목록은 빼요)
  if (s.word_books_elem4 !== '1') {
    const old = new Set(ELEM_WORD_BOOKS.map((b) => b.name));
    a = a.filter((b) => !old.has(b.name));
    const have = new Set(a.map((b) => b.name));
    a.push(...ELEM_VOCA4.filter((name) => !have.has(name)).map((name) => ({ name, days: 16, unit: 'UNIT' })));
  }
  // 직접 넣었던 "초등) …" 교재도 지워요 (초등 교재는 위 4권만)
  if (s.word_books_clean2 !== '1') {
    a = a.filter((b) => !/^\s*초등\s*\)/.test(b.name));
    const have = new Set(a.map((b) => b.name));
    a.push(...ELEM_VOCA4.filter((name) => !have.has(name)).map((name) => ({ name, days: 16, unit: 'UNIT' })));
  }
  return a;
}
const attemptLabel = (n) => (n <= 1 ? '본시험' : `재시험${n > 2 ? ' ' + (n - 1) + '차' : ''}`);
const wordPublic = (t) => ({ id: t.id, student_id: t.student_id, course_id: t.course_id, teacher_id: t.teacher_id, date: t.date, book: t.book, range: t.range, total: t.total, score: t.score, pass_score: t.pass_score, passed: !!t.passed, attempt: t.attempt, parent_id: t.parent_id, memo: t.memo, photo_v: t.photo_v, sent_at: t.sent_at, teacher_name: t.teacher_name, student_name: t.student_name, retest_at: t.retest_at || null, retest_memo: t.retest_memo || null, hw_status: t.hw_status || null, kind: t.kind || null, tag: t.tag || null });

// 채점 화면: 반 학생 + 그날 시험 결과
route('GET', '/api/word/class', async ({ db, user, query }) => {
  const course = await mustSeeCourse(db, user, Number(query.course_id));
  const date = isDate(query.date) ? query.date : today();
  const students = await q.all(db, `SELECT s.id, s.name, s.school, s.grade, s.photo_v, s.student_phone FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? AND s.status = '재원' ORDER BY s.name`, course.id);
  const tests = await q.all(db, `SELECT w.*, u.name AS teacher_name FROM word_tests w LEFT JOIN users u ON u.id = w.teacher_id WHERE w.course_id = ? AND w.date = ? ORDER BY w.attempt, w.id`, course.id, date);
  // 아직 통과 못 한 지난 시험 (재시험 대기)
  const pending = await q.all(db, `SELECT w.*, s.grade AS student_grade FROM word_tests w JOIN students s ON s.id = w.student_id WHERE w.course_id = ? AND w.date < ? AND w.date >= ? AND w.passed = 0
      AND NOT EXISTS (SELECT 1 FROM word_tests x WHERE x.parent_id = IFNULL(w.parent_id, w.id) AND x.attempt > w.attempt)
      ORDER BY w.date DESC`, course.id, date, addDays(date, -30)).then((r) => r.filter((w) => hasRetest(w.book, w.student_grade)));
  // 지난 시험의 단어 숙제 (만점 아님) — 해 왔는지 확인
  const wordHw = await q.all(db, `SELECT w.* FROM word_tests w WHERE w.course_id = ? AND w.date < ? AND w.date >= ? AND w.score < w.total AND IFNULL(w.hw_status, '') != '○'
      AND NOT EXISTS (SELECT 1 FROM word_tests x WHERE x.parent_id = IFNULL(w.parent_id, w.id) AND x.attempt > w.attempt)
      ORDER BY w.date DESC`, course.id, date, addDays(date, -14));
  const settings = await getSettings(db);
  const units = await q.all(db, 'SELECT book, title FROM course_units WHERE course_id = ? ORDER BY seq, id', course.id);
  const last = await q.first(db, 'SELECT book, range, total, kind FROM word_tests WHERE course_id = ? ORDER BY id DESC LIMIT 1', course.id);
  // 오늘 수업 일지의 Voca(교재·UNIT·시험 유형)를 채점 화면에 미리 넣어 줘요
  let fromLog = null;
  {
    const lg = await q.first(db, 'SELECT lessons FROM class_logs WHERE course_id = ? AND date = ?', course.id, date);
    let ls = []; try { ls = lg && lg.lessons ? JSON.parse(lg.lessons) : []; } catch {}
    const v = ls.find((x) => isVocaTrack(x.area) && (x.book || x.unit || x.kind));
    if (v) fromLog = { book: (isElemCourseName(course.name) && vocaSeries(v.book)) || v.book || '', range: v.unit ? `UNIT ${String(v.unit).padStart(2, '0')}` : '', kind: v.kind || '' };
  }
  return {
    course, date, units, last, from_log: fromLog, voca_books: (courseTracks(await applyTrackExtras(db, course)).find((t) => isVocaTrack(t.name)) || {}).books || [], kinds: VOCA_KINDS,
    students: students.map((s) => ({ id: s.id, name: s.name, school: s.school, grade: s.grade, photo_v: s.photo_v, has_phone: !!s.student_phone })),
    tests: tests.map(wordPublic), pending: pending.map(wordPublic), word_hw: wordHw.filter((t) => wordHwElem((students.find((x) => x.id === t.student_id) || {}).grade, course.name)).map((t) => ({ ...wordPublic(t), hw_text: wordHwText(t, settings, isElemGrade((students.find((x) => x.id === t.student_id) || {}).grade) || isElemCourseName(course.name)) })),
    pass_pct: isElemCourseName(course.name) ? 100 : Number(settings.word_pass_pct) || 90, word_books: wordBooks(settings), teacher_has_phone: !!(await q.first(db, 'SELECT phone FROM users WHERE id = ?', course.teacher_id || user.id) || {}).phone,
  };
});

// 시험 결과 저장 (+ 사진) → 학생·담당 선생님께 문자
route('POST', '/api/word/tests', async ({ db, env, user, body, url }) => {
  const sid = Number(body.student_id);
  const s = await mustSeeStudent(db, user, sid);
  const course = body.course_id ? await mustSeeCourse(db, user, Number(body.course_id)) : null;
  const total = Math.trunc(Number(body.total) || 0), score = Math.trunc(Number(body.score));
  if (total < 1 || total > 500) fail(400, '문항 수를 입력해 주세요');
  if (!(score >= 0 && score <= total)) fail(400, '맞은 개수가 문항 수보다 많아요');
  const settings = await getSettings(db);
  // 초등(유치 포함)·초등 반은 만점이어야 통과예요
  const elemTest = isElemGrade(s.grade) || isElemCourseName(course ? course.name : '');
  const pass = elemTest ? total : body.pass_score != null && body.pass_score !== '' ? Math.trunc(Number(body.pass_score)) : Math.ceil((total * (Number(settings.word_pass_pct) || 90)) / 100);
  let attempt = 1, parentId = null, prevTest = null;
  if (body.retest_of) {
    const prev = await q.first(db, 'SELECT * FROM word_tests WHERE id = ?', Number(body.retest_of));
    if (!prev || prev.student_id !== sid) fail(400, '재시험할 시험을 찾을 수 없어요');
    parentId = prev.parent_id || prev.id;
    prevTest = prev;
    attempt = (await q.first(db, 'SELECT MAX(attempt) AS m FROM word_tests WHERE id = ? OR parent_id = ?', parentId, parentId)).m + 1;
  }
  let photo = null;
  if (body.photo) {
    photo = String(body.photo);
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo)) fail(400, '사진 파일만 올릴 수 있어요');
    if (photo.length > WORD_PHOTO_MAX) fail(400, '사진이 너무 커요');
  }
  const token = newToken().slice(0, 24);
  const date = isDate(body.date) ? body.date : today();
  const r = await q.run(db, `INSERT INTO word_tests (student_id, course_id, teacher_id, date, book, range, total, score, pass_score, passed, attempt, parent_id, memo, photo, photo_v, token, kind, tag)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    sid, course ? course.id : null, user.id, date, (elemTest && vocaSeries(body.book)) || clean(body.book) || (prevTest && prevTest.book) || null, clean(body.range) || (prevTest && prevTest.range) || null, total, score, pass, score >= pass ? 1 : 0, attempt, parentId, clean(body.memo), photo, photo ? Date.now() : null, token, VOCA_KINDS.includes(body.kind) ? body.kind : (prevTest && prevTest.kind) || null, score === 0 && ZERO_TAGS.includes(body.tag) ? body.tag : null);
  const id = r.meta.last_row_id;
  if (score < total && elemTest) await notifySafe(env, db, await studentUserIds(db, [sid]), { title: '🔤 단어 숙제', body: `틀린 ${total - score}개 — ${WORD_HW_ELEM}`, url: '/study', dedupe: `whw|${id}` });
  // 보내기: 학생 + 담당 선생님 (사진이 있거나 보내기를 골랐을 때)
  let sent = [];
  if (false) { // 단어시험 결과 문자는 보내지 않아요 (원장님 요청 · 새솔 노트에서 결과·시험지를 봐요)
    const link = `${url.origin}/w/${token}`;
    const text = fillTemplate(settings.tpl_word, { 학원: settings.academy_name, 학생: s.name, 차수: attemptLabel(attempt), 교재: clean(body.book) || '', 범위: clean(body.range) || '', 점수: `${score}/${total}`, 결과: score >= pass ? '통과' : `불통 · 통과 기준 ${pass}개`, 링크: link });
    const tchId = course && course.teacher_id ? course.teacher_id : user.id;
    const tch = await q.first(db, 'SELECT name, phone FROM users WHERE id = ?', tchId);
    const msgs = [];
    if (s.student_phone) msgs.push({ kind: '단어시험', student_id: sid, to: s.student_phone, text, ref_type: 'word', ref_id: id, ka: { key: 'word', vars: { 학원: settings.academy_name, 학생: s.name, 차수: attemptLabel(attempt), 교재: clean(body.book) || '', 범위: clean(body.range) || '', 점수: `${score}/${total}`, 결과: score >= pass ? '통과' : `불통 · 통과 기준 ${pass}개`, 코드: token } } });
    if (tch && tch.phone) msgs.push({ kind: '단어시험', student_id: sid, to: phone(tch.phone), text: `[담당 선생님용] ${text}`, ref_type: 'word', ref_id: id });
    if (msgs.length) {
      const res = await sendMessages(env, db, settings, user.id, msgs);
      sent = msgs.map((m, i) => ({ to: m === msgs[0] && s.student_phone ? '학생' : '선생님', status: res[i].status, error: res[i].error }));
      await q.run(db, `UPDATE word_tests SET sent_at = datetime('now') WHERE id = ?`, id);
    }
  }
  return { ok: true, id, passed: score >= pass, pass_score: pass, attempt, sent };
});

route('PATCH', '/api/word/tests/:id', async ({ db, user, body, params }) => {
  const t = await q.first(db, 'SELECT * FROM word_tests WHERE id = ?', Number(params.id));
  if (!t) fail(404, '시험을 찾을 수 없어요');
  await mustSeeStudent(db, user, t.student_id);
  if (!seesAll(user) && t.teacher_id !== user.id) fail(403, '내가 기록한 시험만 고칠 수 있어요');
  const total = 'total' in body ? Math.trunc(Number(body.total) || 0) : t.total;
  const score = 'score' in body ? Math.trunc(Number(body.score)) : t.score;
  if (total < 1 || !(score >= 0 && score <= total)) fail(400, '점수를 확인해 주세요');
  const pass = 'pass_score' in body ? Math.trunc(Number(body.pass_score)) : t.pass_score;
  let photo = t.photo, pv = t.photo_v;
  if (body.photo) {
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(body.photo)) || String(body.photo).length > WORD_PHOTO_MAX) fail(400, '사진을 확인해 주세요');
    photo = String(body.photo); pv = Date.now();
  }
  await q.run(db, 'UPDATE word_tests SET total = ?, score = ?, pass_score = ?, passed = ?, book = ?, range = ?, memo = ?, photo = ?, photo_v = ?, tag = ? WHERE id = ?',
    total, score, pass, score >= pass ? 1 : 0, 'book' in body ? clean(body.book) : t.book, 'range' in body ? clean(body.range) : t.range, 'memo' in body ? clean(body.memo) : t.memo, photo, pv, score === 0 ? ('tag' in body ? (ZERO_TAGS.includes(body.tag) ? body.tag : null) : t.tag) : null, t.id);
  return { ok: true };
});
route('DELETE', '/api/word/tests/:id', async ({ db, user, params }) => {
  const t = await q.first(db, 'SELECT * FROM word_tests WHERE id = ?', Number(params.id));
  if (!t) fail(404, '시험을 찾을 수 없어요');
  if (!seesAll(user) && t.teacher_id !== user.id) fail(403, '내가 기록한 시험만 지울 수 있어요');
  await q.run(db, 'DELETE FROM word_tests WHERE id = ?', t.id);
  return { ok: true };
});
route('GET', '/api/word/photos/:id', async ({ db, user, params }) => {
  const t = await q.first(db, 'SELECT student_id, photo FROM word_tests WHERE id = ?', Number(params.id));
  if (!t || !t.photo) fail(404, '사진이 없어요');
  if (!(await canSeeStudent(db, user, t.student_id))) fail(403, '볼 수 없는 사진이에요');
  return photoResponse(t.photo);
});

// ── 재시험 예약: 불통한 시험(가장 최근 차수)에 날짜·시간을 정해요. 재시험 결과를 기록하면 예약은 자동으로 끝나요.
const RETEST_SLOTS = ['16:30', '17:30', '19:30'];
// fixed: 다음 날 + 네 칸 / pickday: 금요일 시험 → 날짜 고르고 네 칸 / free: 2차 재시험부터 날짜·시간 자유
const retestMode = (t) => (t.attempt >= 2 ? 'free' : weekdayOf(t.date) === '금' ? 'pickday' : 'fixed');
const retestText = (at) => { const [d, t] = String(at).split(' '); const [hh, mm] = (t || '').split(':').map(Number); return `${prettyDate(d)}${t ? ` ${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}시${mm ? ` ${mm}분` : ''}` : ' (기타)'}`; };
async function openFailedTest(db, user, id) {
  const t = await q.first(db, 'SELECT * FROM word_tests WHERE id = ?', Number(id));
  if (!t) fail(404, '시험을 찾을 수 없어요');
  await mustSeeStudent(db, user, t.student_id);
  if (t.passed) fail(400, '통과한 시험이에요');
  const later = await q.first(db, 'SELECT id FROM word_tests WHERE parent_id = ? AND attempt > ?', t.parent_id || t.id, t.attempt);
  if (later) fail(400, '이미 다음 재시험 결과가 있어요');
  return t;
}
route('PUT', '/api/word/tests/:id/retest', async ({ db, env, user, body, params }) => {
  if (!(user.role === 'teacher' && !isManager(user))) fail(403, '재시험 일정은 선생님만 정할 수 있어요');
  const t = await openFailedTest(db, user, params.id);
  const stG = await q.first(db, 'SELECT grade FROM students WHERE id = ?', t.student_id);
  if (stG && isElemGrade(stG.grade)) fail(400, '초등부는 재시험이 없어요');
  if (!hasRetest(t.book)) fail(400, '재시험은 워드마스터 시리즈만 있어요');
  // 1차 재시험: 시험 본 다음 날 4시 30분 / 5시 30분 / 7시 30분 / 기타(메모)
  //   금요일 시험이면 다음 날이 토요일이라 날짜를 골라요.
  // 2차 재시험부터: 날짜와 시간을 자유롭게 정해요.
  const mode = retestMode(t);
  const memo = clean(body.memo);
  let at, saveMemo;
  if (mode === 'free') {
    if (!isDate(body.date) || body.date < t.date) fail(400, '재시험 날짜를 골라 주세요');
    if (!/^\d{2}:\d{2}$/.test(body.time || '')) fail(400, '재시험 시간을 골라 주세요');
    at = `${body.date} ${body.time}`; saveMemo = memo;
  } else {
    const day = mode === 'pickday' ? body.date : addDays(t.date, 1);
    if (!isDate(day) || day <= t.date) fail(400, '재시험 날짜를 골라 주세요');
    const slot = String(body.slot || '');
    if (!RETEST_SLOTS.includes(slot) && slot !== 'etc') fail(400, '재시험 시간을 골라 주세요');
    if (slot === 'etc' && !memo) fail(400, '기타를 골랐으면 메모를 적어 주세요');
    at = slot === 'etc' ? day : `${day} ${slot}`; saveMemo = slot === 'etc' ? memo : null;
  }
  await q.run(db, 'UPDATE word_tests SET retest_at = ?, retest_memo = ?, retest_by = ? WHERE id = ?', at, saveMemo, user.id, t.id);
  await notifySafe(env, db, await studentUserIds(db, [t.student_id]), { title: '🔤 영어 재시험 일정', body: `${at.slice(5, 16).replace('-', '/').replace('T', ' ')}${saveMemo ? ` · ${saveMemo}` : ''}`, url: '/study', dedupe: `rt|${t.id}|${at}` });
  let sent = null;
  if (body.notify) {
    const s = await q.first(db, 'SELECT name, student_phone FROM students WHERE id = ?', t.student_id);
    if (s && s.student_phone) {
      const settings = await getSettings(db);
      const text = fillTemplate(settings.tpl_word_retest, { 학원: settings.academy_name, 학생: s.name, 일시: retestText(at), 교재: t.book || '', 범위: t.range || '', 메모: clean(body.memo) ? `\n${clean(body.memo)}` : '' });
      const res = await sendMessages(env, db, settings, user.id, [{ kind: '재시험 안내', student_id: t.student_id, to: s.student_phone, text, ref_type: 'word', ref_id: t.id, ka: { key: 'retest', vars: { 학원: settings.academy_name, 학생: s.name, 일시: retestText(at), 교재: t.book || '', 범위: t.range || '', 메모: clean(body.memo) || '' } } }]);
      sent = res[0].status;
    } else sent = '학생 번호 없음';
  }
  return { ok: true, retest_at: at, sent };
});
route('DELETE', '/api/word/tests/:id/retest', async ({ db, user, params }) => {
  if (!(user.role === 'teacher' && !isManager(user))) fail(403, '재시험 일정은 선생님만 정할 수 있어요');
  const t = await openFailedTest(db, user, params.id);
  await q.run(db, 'UPDATE word_tests SET retest_at = NULL, retest_memo = NULL, retest_by = NULL WHERE id = ?', t.id);
  return { ok: true };
});
// 재시험 일정: 아직 통과 못 한 시험(최근 60일) — 예약된 것은 시간순, 예약 안 된 것은 뒤에
// 0점일 때 사유: 결석 · 지각 · 조퇴 (빈 값이면 지우기)
const ZERO_TAGS = ['결석', '지각', '조퇴'];
route('PUT', '/api/word/tests/:id/tag', async ({ db, user, body, params }) => {
  const t = await q.first(db, 'SELECT * FROM word_tests WHERE id = ?', Number(params.id));
  if (!t) fail(404, '시험을 찾을 수 없어요');
  await mustSeeStudent(db, user, t.student_id);
  if (t.score !== 0) fail(400, '0점일 때만 결석·지각·조퇴를 적을 수 있어요');
  const tag = body.tag ? String(body.tag) : null;
  if (tag && !ZERO_TAGS.includes(tag)) fail(400, '결석 · 지각 · 조퇴 중에서 골라 주세요');
  await q.run(db, 'UPDATE word_tests SET tag = ? WHERE id = ?', tag, t.id);
  return { ok: true, tag };
});
// 학생: 내 단어시험 시험지 (2주 보관)
route('GET', '/api/student/word-photos/:id', async ({ db, user, params }) => {
  const t = await q.first(db, 'SELECT photo FROM word_tests WHERE id = ? AND student_id = ?', Number(params.id), user.student_id);
  if (!t || !t.photo) fail(404, '시험지가 없어요 (2주가 지나면 지워져요)');
  return photoResponse(t.photo);
}, { roles: ['student'] });
const WORD_PHOTO_KEEP_DAYS = 14;
async function runWordPhotoCleanup(env) {
  const db = env.DB;
  await ensureSchema(db);
  await q.run(db, `UPDATE word_tests SET photo = NULL, photo_v = NULL WHERE photo IS NOT NULL AND date < ?`, addDays(today(), -WORD_PHOTO_KEEP_DAYS));
}
// 단어 숙제 확인: ○ 해 옴 / × 안 해 옴 (× 는 학생 앱 밀린 숙제로) / 빈 값이면 되돌리기
route('PUT', '/api/word/tests/:id/hw', async ({ db, user, body, params }) => {
  const t = await q.first(db, 'SELECT * FROM word_tests WHERE id = ?', Number(params.id));
  if (!t) fail(404, '시험을 찾을 수 없어요');
  await mustSeeStudent(db, user, t.student_id);
  if (t.score >= t.total) fail(400, '만점이라 단어 숙제가 없어요');
  const st = body.status ? String(body.status) : null;
  if (st && !['○', '×'].includes(st)) fail(400, '○ 또는 × 를 골라 주세요');
  await q.run(db, `UPDATE word_tests SET hw_status = ?, hw_at = ${st ? "datetime('now')" : 'NULL'}, hw_by = ? WHERE id = ?`, st, st ? user.id : null, t.id);
  return { ok: true };
});
route('GET', '/api/word/retests', async ({ db, user }) => {
  const mineOnly = !seesAll(user);
  const rows = await q.all(db, `SELECT w.*, s.name AS student_name, s.grade AS student_grade, s.photo_v AS student_photo_v, c.name AS course_name, c.teacher_id AS course_teacher_id, u.name AS teacher_name
    FROM word_tests w JOIN students s ON s.id = w.student_id LEFT JOIN courses c ON c.id = w.course_id LEFT JOIN users u ON u.id = w.teacher_id
    WHERE w.passed = 0 AND w.date >= ? AND s.status = '재원'
      AND NOT EXISTS (SELECT 1 FROM word_tests x WHERE x.parent_id = IFNULL(w.parent_id, w.id) AND x.attempt > w.attempt)
      ${mineOnly ? 'AND (c.teacher_id = ? OR w.teacher_id = ?)' : ''}
    ORDER BY CASE WHEN w.retest_at IS NULL THEN 1 ELSE 0 END, w.retest_at, w.date`, addDays(today(), -60), ...(mineOnly ? [user.id, user.id] : []));
  return { today: today(), retests: rows.filter((t) => hasRetest(t.book, t.student_grade)).map((t) => ({ ...wordPublic(t), course_name: t.course_name, student_photo_v: t.student_photo_v })) };
});
// 📑 시험지 분석기: 내신·모의고사·형성평가. 분석은 ① 채팅에서 만든 파일 ② 앱 AI 분석 ③ 직접 입력 중 편한 걸로
const ANALYSIS_KINDS = ['내신', '모의고사', '형성평가', '학원 테스트', '기타'];
const DIFFS = ['하', '중하', '중', '중상', '상'];
const parseWrong = (t) => [...new Set(String(t || '').split(/[^0-9]+/).map(Number).filter((n) => n > 0 && n < 200))].sort((a, b) => a - b);
function analysisItem(x, i) {
  const n = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const diff = String(x.difficulty || '').trim();
  return { no: Number(x.no) || i + 1, points: n(x.points), answer: clean(x.answer) ? String(clean(x.answer)).slice(0, 40) : null, unit: clean(x.unit) ? String(clean(x.unit)).slice(0, 60) : null,
    qtype: clean(x.qtype || x.type) ? String(clean(x.qtype || x.type)).slice(0, 120) : null, difficulty: DIFFS.includes(diff) ? diff : diff ? diff.slice(0, 6) : null,
    nat_rate: n(String(x.nat_rate ?? '').replace('%', '')), memo: clean(x.memo) ? String(clean(x.memo)).slice(0, 200) : null };
}
async function analysisFull(db, user, id) {
  const a = await q.first(db, 'SELECT * FROM analyses WHERE id = ?', id);
  if (!a) fail(404, '분석을 찾을 수 없어요');
  const items = await q.all(db, 'SELECT * FROM analysis_items WHERE analysis_id = ? ORDER BY no', id);
  let answers = await q.all(db, `SELECT x.student_id, x.wrong, x.absent, x.comment, s.name, s.school, s.grade FROM analysis_answers x JOIN students s ON s.id = x.student_id WHERE x.analysis_id = ? ORDER BY s.name`, id);
  // 학원 정답률은 시험 본 학생 전체로 계산 (강사에게는 자기 반 학생 이름만 보여요)
  const took = answers.filter((x) => !x.absent);
  const wrongCnt = {};
  for (const x of took) for (const n of parseWrong(x.wrong)) wrongCnt[n] = (wrongCnt[n] || 0) + 1;
  const total = items.reduce((t, it) => t + (it.points || 0), 0);
  for (const it of items) it.acad_rate = took.length ? Math.round(((took.length - (wrongCnt[it.no] || 0)) / took.length) * 1000) / 10 : null;
  for (const x of answers) { const w = new Set(parseWrong(x.wrong)); x.score = x.absent ? null : items.reduce((t, it) => t + (w.has(it.no) ? 0 : it.points || 0), 0); }
  if (!seesAll(user)) {
    const mine = new Set((await q.all(db, 'SELECT e.student_id FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ?', user.id)).map((r) => r.student_id));
    answers = answers.filter((x) => mine.has(x.student_id));
  }
  return { analysis: a, items, answers, total_points: total, took: took.length, avg: took.length ? Math.round((took.reduce((t, x) => { const w = new Set(parseWrong(x.wrong)); return t + items.reduce((s2, it) => s2 + (w.has(it.no) ? 0 : it.points || 0), 0); }, 0) / took.length) * 10) / 10 : null, can_edit: seesAll(user), kinds: ANALYSIS_KINDS, diffs: DIFFS, ai_ready: false };
}
route('GET', '/api/analyses', async ({ db, env, user, query }) => {
  const where = [], params = [];
  if (query.kind) where.push('a.kind = ?'), params.push(query.kind);
  if (query.q) where.push('(a.title LIKE ? OR a.school LIKE ?)'), params.push(`%${query.q}%`, `%${query.q}%`);
  const rows = await q.all(db, `SELECT a.id, a.kind, a.title, a.school, a.grade, a.subject, a.exam_date, a.published, a.source,
      (SELECT COUNT(*) FROM analysis_items i WHERE i.analysis_id = a.id) AS q_n, (SELECT COUNT(*) FROM analysis_answers x WHERE x.analysis_id = a.id AND x.absent = 0) AS took
    FROM analyses a ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY IFNULL(a.exam_date, a.created_at) DESC, a.id DESC LIMIT 300`, ...params);
  return { rows, kinds: ANALYSIS_KINDS, subjects: SUBJECTS, can_edit: seesAll(user), ai_ready: !!env.ANTHROPIC_API_KEY };
});
route('GET', '/api/analyses/:id', async ({ db, env, user, params }) => ({ ...(await analysisFull(db, user, Number(params.id))), ai_ready: !!env.ANTHROPIC_API_KEY, subjects: SUBJECTS }));
function analysisMeta(b) {
  const title = clean(b.title);
  if (!title) fail(400, '시험 이름을 적어 주세요');
  return { kind: ANALYSIS_KINDS.includes(b.kind) ? b.kind : '기타', title: String(title).slice(0, 100), school: clean(b.school) || null, grade: clean(b.grade) || null, subject: clean(b.subject) || null,
    exam_date: isDate(b.exam_date) ? b.exam_date : null, scope: clean(b.scope) ? String(clean(b.scope)).slice(0, 300) : null, summary: clean(b.summary) ? String(b.summary).slice(0, 6000) : null };
}
async function saveItems(db, id, items) {
  const list = (Array.isArray(items) ? items : []).slice(0, 150).map(analysisItem).filter((x) => x.no > 0);
  await db.batch([db.prepare('DELETE FROM analysis_items WHERE analysis_id = ?').bind(id),
    ...list.map((x) => db.prepare('INSERT INTO analysis_items (analysis_id, no, points, answer, unit, qtype, difficulty, nat_rate, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, x.no, x.points, x.answer, x.unit, x.qtype, x.difficulty, x.nat_rate, x.memo))]);
  return list.length;
}
route('POST', '/api/analyses', async ({ db, user, body }) => {
  const m = analysisMeta(body);
  const r = await q.run(db, 'INSERT INTO analyses (kind, title, school, grade, subject, exam_date, scope, summary, source, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', m.kind, m.title, m.school, m.grade, m.subject, m.exam_date, m.scope, m.summary, clean(body.source) || '직접', user.id);
  const id = r.meta.last_row_id;
  if (body.items) await saveItems(db, id, body.items);
  return { ok: true, id };
}, OM);
route('PUT', '/api/analyses/:id', async ({ db, body, params }) => {
  const a = await q.first(db, 'SELECT * FROM analyses WHERE id = ?', Number(params.id));
  if (!a) fail(404, '분석을 찾을 수 없어요');
  const m = analysisMeta({ ...a, ...body });
  await q.run(db, `UPDATE analyses SET kind = ?, title = ?, school = ?, grade = ?, subject = ?, exam_date = ?, scope = ?, summary = ?, source = COALESCE(?, source), updated_at = datetime('now') WHERE id = ?`, m.kind, m.title, m.school, m.grade, m.subject, m.exam_date, m.scope, m.summary, clean(body.source) || null, a.id);
  if (body.items) await saveItems(db, a.id, body.items);
  return { ok: true };
}, OM);
route('DELETE', '/api/analyses/:id', async ({ db, params }) => {
  const id = Number(params.id);
  await db.batch([db.prepare('DELETE FROM analysis_items WHERE analysis_id = ?').bind(id), db.prepare('DELETE FROM analysis_answers WHERE analysis_id = ?').bind(id), db.prepare('DELETE FROM analyses WHERE id = ?').bind(id)]);
  return { ok: true };
}, OM);
route('POST', '/api/analyses/:id/publish', async ({ db, body, params }) => {
  await q.run(db, 'UPDATE analyses SET published = ? WHERE id = ?', body.published ? 1 : 0, Number(params.id));
  return { ok: true };
}, OM);
// 학원 학생 답: 틀린 번호만 (예: "3, 7, 15")
route('PUT', '/api/analyses/:id/answers', async ({ db, body, params }) => {
  const id = Number(params.id);
  if (!(await q.first(db, 'SELECT id FROM analyses WHERE id = ?', id))) fail(404, '분석을 찾을 수 없어요');
  const list = (Array.isArray(body.answers) ? body.answers : []).filter((x) => Number(x.student_id)).slice(0, 500);
  if (!list.length) return { ok: true, count: 0 }; // 학생이 없으면 저장할 게 없어요 (빈 묶음은 D1 오류가 나요)
  await db.batch(list.map((x) => (x.remove
    ? db.prepare('DELETE FROM analysis_answers WHERE analysis_id = ? AND student_id = ?').bind(id, Number(x.student_id))
    : db.prepare(`INSERT INTO analysis_answers (analysis_id, student_id, wrong, absent, updated_at) VALUES (?, ?, ?, ?, datetime('now')) ON CONFLICT (analysis_id, student_id) DO UPDATE SET wrong = excluded.wrong, absent = excluded.absent, updated_at = excluded.updated_at`).bind(id, Number(x.student_id), parseWrong(x.wrong).join(','), x.absent ? 1 : 0))));
  return { ok: true, count: list.length };
}, OM);
// 📥 학생 결과를 엑셀로 한꺼번에: 이름으로 학생을 찾아 틀린 번호를 넣고, 적힌 점수와 계산한 점수를 맞춰 봐요
const nameKey = (v) => String(v ?? '').replace(/\s/g, '');
const isYes = (v) => /^(o|y|yes|true|1|결시|결석|미응시|○|✓|v)$/i.test(String(v ?? '').trim());
route('POST', '/api/analyses/:id/answers-import', async ({ db, user, body, params }) => {
  const id = Number(params.id);
  if (!(await q.first(db, 'SELECT id FROM analyses WHERE id = ?', id))) fail(404, '분석을 찾을 수 없어요');
  const rows = (Array.isArray(body.rows) ? body.rows : []).map((r) => ({ name: nameKey(r.name), wrong: parseWrong(r.wrong).join(','), absent: isYes(r.absent), score: r.score === '' || r.score == null || !Number.isFinite(Number(r.score)) ? null : Number(r.score) })).filter((r) => r.name).slice(0, 300);
  if (!rows.length) fail(400, '파일에서 학생 이름을 찾지 못했어요. 첫 줄에 "이름", "틀린 번호" 칸이 있어야 해요');
  const saved = [], missing = [], ambiguous = [], stmts = [];
  for (const r of rows) {
    let cands = await q.all(db, `SELECT id, name, school, grade, status FROM students WHERE REPLACE(name, ' ', '') = ? ORDER BY CASE status WHEN '재원' THEN 0 WHEN '휴원' THEN 1 ELSE 2 END, id`, r.name);
    if (cands.length > 1 && cands.filter((c) => c.status === '재원').length === 1) cands = cands.filter((c) => c.status === '재원');
    if (!cands.length) { missing.push(r.name); continue; }
    if (cands.length > 1) { ambiguous.push({ ...r, candidates: cands.map((c) => ({ id: c.id, label: [c.name, c.school, c.grade, c.status !== '재원' ? c.status : ''].filter(Boolean).join(' ') })) }); continue; }
    saved.push({ ...r, student_id: cands[0].id });
    stmts.push(db.prepare(`INSERT INTO analysis_answers (analysis_id, student_id, wrong, absent, updated_at) VALUES (?, ?, ?, ?, datetime('now')) ON CONFLICT (analysis_id, student_id) DO UPDATE SET wrong = excluded.wrong, absent = excluded.absent, updated_at = excluded.updated_at`).bind(id, cands[0].id, r.wrong, r.absent ? 1 : 0));
  }
  if (stmts.length) await db.batch(stmts);
  const f = await analysisFull(db, user, id);
  const calc = new Map(f.answers.map((x) => [x.student_id, x.score]));
  return { saved: saved.map((r) => ({ name: r.name, given: r.score, score: calc.get(r.student_id) ?? null, absent: r.absent })), missing, ambiguous };
}, OM);
// 💬 개인별 분석: 학생에게 남기는 선생님 한마디 (공개하면 학생 새솔 노트에도 보여요)
route('PUT', '/api/analyses/:id/answers/:sid/comment', async ({ db, body, params }) => {
  const r = await q.run(db, 'UPDATE analysis_answers SET comment = ? WHERE analysis_id = ? AND student_id = ?', clean(body.comment) ? String(clean(body.comment)).slice(0, 3000) : null, Number(params.id), Number(params.sid));
  if (!r.meta || !r.meta.changes) fail(404, '먼저 학생 결과를 저장해 주세요');
  return { ok: true };
}, OM);
// 🤖 앱에서 바로 AI 분석 (원장님이 Cloudflare에 ANTHROPIC_API_KEY 를 넣었을 때만)
route('POST', '/api/analyses/:id/ai', async ({ db, env, body, params }) => {
  if (!env.ANTHROPIC_API_KEY) fail(400, 'AI 분석을 쓰려면 먼저 API 키를 넣어야 해요 (안내를 확인해 주세요)');
  const a = await q.first(db, 'SELECT * FROM analyses WHERE id = ?', Number(params.id));
  if (!a) fail(404, '분석을 찾을 수 없어요');
  const files = (Array.isArray(body.files) ? body.files : []).slice(0, 20);
  if (!files.length) fail(400, '시험지 사진이나 PDF를 올려 주세요');
  const content = [];
  let size = 0;
  for (const f of files) {
    const m = String(f.data || '').match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) fail(400, '사진(jpg·png) 또는 PDF만 올릴 수 있어요');
    size += m[2].length;
    content.push(m[1] === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: m[1], data: m[2] } } : { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
    if (f.label) content.push({ type: 'text', text: `↑ ${String(f.label).slice(0, 40)}` });
  }
  if (size > 25 * 1024 * 1024) fail(400, '파일이 너무 커요. 사진 수를 줄여 주세요');
  content.push({ type: 'text', text: `위 자료는 ${[a.school, a.grade, a.subject].filter(Boolean).join(' ')} "${a.title}" (${a.kind}) 시험지${files.some((f) => /답|정답/.test(f.label || '')) ? '와 답안지' : ''}입니다.
한국 학원 선생님이 학부모 안내용으로 쓰는 문항 분석을 만들어 주세요. 문제 원문은 옮겨 적지 말고, 각 문항을 직접 풀어 본 뒤 정리해 주세요.
반드시 아래 JSON 한 개만 답하세요 (설명 문장 없이):
{"items":[{"no":1,"points":3,"answer":"②","unit":"단원 이름","qtype":"문항 유형을 한 줄로 (예: 그래프 위의 점으로 a 구하기)","difficulty":"하|중하|중|중상|상"}],"scope":"시험 범위 한 줄","summary":"총평 4~6문단: 출제 범위·전체 난이도, 점수를 가른 문항(번호), 단원별 특징, 다음 시험 대비 조언"}
배점이 안 보이면 null, 답안지가 없으면 직접 푼 답을 쓰세요.` });
  let res;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(240000),
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 12000, messages: [{ role: 'user', content }] }) });
  } catch (e) { fail(502, `AI 연결 오류: ${e.message}`); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) fail(502, `AI 오류: ${(j.error && j.error.message) || res.status}`);
  const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  let out;
  try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { fail(502, 'AI 답을 읽지 못했어요. 한 번 더 눌러 주세요'); }
  const n = await saveItems(db, a.id, out.items || []);
  await q.run(db, `UPDATE analyses SET summary = COALESCE(?, summary), scope = COALESCE(scope, ?), source = 'AI', updated_at = datetime('now') WHERE id = ?`, clean(out.summary) ? String(out.summary).slice(0, 6000) : null, clean(out.scope) || null, a.id);
  return { ok: true, items: n, usage: j.usage || null };
}, OM);

// 🏆 시험 점수 게시판: 원장·감독만 기록, 강사는 자기 반 학생 점수만 봐요
const EXAM_KINDS = ['중간고사', '기말고사', '수행평가', '모의고사', '학원 테스트', '레벨 테스트', '단원 평가', '기타'];
function examRow(b) {
  const r = {
    exam_date: isDate(b.exam_date) ? b.exam_date : null, kind: clean(b.kind), title: clean(b.title) ? String(clean(b.title)).slice(0, 80) : null, subject: clean(b.subject) || null,
    score: b.score === '' || b.score == null ? null : Number(b.score), max_score: b.max_score === '' || b.max_score == null ? 100 : Number(b.max_score),
    grade_text: clean(b.grade_text) ? String(clean(b.grade_text)).slice(0, 20) : null, rank_text: clean(b.rank_text) ? String(clean(b.rank_text)).slice(0, 30) : null,
    avg_score: b.avg_score === '' || b.avg_score == null ? null : Number(b.avg_score), memo: clean(b.memo) ? String(clean(b.memo)).slice(0, 300) : null,
  };
  if (!r.exam_date) fail(400, '시험 날짜를 골라 주세요');
  if (!r.kind) fail(400, '시험 종류를 골라 주세요');
  for (const k of ['score', 'max_score', 'avg_score']) if (r[k] != null && !Number.isFinite(r[k])) fail(400, '점수는 숫자로 적어 주세요');
  if (!(r.max_score > 0)) fail(400, '만점은 0보다 커야 해요');
  return r;
}
const EXAM_COLS = 'e.id, e.student_id, e.exam_date, e.kind, e.title, e.subject, e.score, e.max_score, e.grade_text, e.rank_text, e.avg_score, e.memo, e.school, e.grade, e.published, e.created_at, e.updated_at';
route('GET', '/api/exam-scores', async ({ db, user, query }) => {
  const where = [], params = [];
  const from = isDate(query.from) ? query.from : `${today().slice(0, 4)}-01-01`, to = isDate(query.to) ? query.to : `${today().slice(0, 4)}-12-31`;
  where.push('e.exam_date BETWEEN ? AND ?'); params.push(from, to);
  if (query.kind) where.push('e.kind = ?'), params.push(query.kind);
  if (query.subject) where.push('e.subject = ?'), params.push(query.subject);
  if (query.q) where.push('(s.name LIKE ? OR e.title LIKE ? OR s.school LIKE ?)'), params.push(`%${query.q}%`, `%${query.q}%`, `%${query.q}%`);
  if (Number(query.course_id)) where.push('e.student_id IN (SELECT student_id FROM enrollments WHERE course_id = ?)'), params.push(Number(query.course_id));
  if (!seesAll(user)) where.push('e.student_id IN (SELECT e2.student_id FROM enrollments e2 JOIN courses c2 ON c2.id = e2.course_id WHERE c2.teacher_id = ?)'), params.push(user.id);
  const rows = await q.all(db, `SELECT ${EXAM_COLS}, s.name AS student_name, s.school AS cur_school, s.grade AS cur_grade, s.status AS student_status
    FROM exam_scores e JOIN students s ON s.id = e.student_id WHERE ${where.join(' AND ')} ORDER BY e.exam_date DESC, e.kind, e.title, e.subject, e.score DESC LIMIT 3000`, ...params);
  const courses = seesAll(user) ? await q.all(db, 'SELECT id, name FROM courses WHERE active = 1 ORDER BY name') : await q.all(db, 'SELECT id, name FROM courses WHERE active = 1 AND teacher_id = ? ORDER BY name', user.id);
  return { from, to, rows, kinds: EXAM_KINDS, subjects: SUBJECTS, courses, can_edit: seesAll(user) };
});
route('GET', '/api/students/:id/exam-scores', async ({ db, user, params }) => {
  const s = await mustSeeStudent(db, user, Number(params.id));
  const rows = await q.all(db, `SELECT ${EXAM_COLS} FROM exam_scores e WHERE e.student_id = ? ORDER BY e.exam_date DESC, e.id DESC`, s.id);
  return { rows, kinds: EXAM_KINDS, subjects: SUBJECTS, can_edit: seesAll(user) };
});
// 여러 학생 한 번에 (같은 시험) 또는 한 명
route('POST', '/api/exam-scores', async ({ db, user, body }) => {
  const base = examRow(body);
  const list = Array.isArray(body.scores) ? body.scores : [{ student_id: body.student_id, score: body.score, grade_text: body.grade_text, rank_text: body.rank_text, memo: body.memo }];
  const good = list.filter((x) => x && Number(x.student_id) && (!(x.score === '' || x.score == null) || clean(x.grade_text) || clean(x.rank_text)));
  if (!good.length) fail(400, '점수를 한 명 이상 적어 주세요');
  const ids = [...new Set(good.map((x) => Number(x.student_id)))];
  const studs = new Map((await q.all(db, `SELECT id, school, grade FROM students WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids)).map((r) => [r.id, r]));
  const stmts = [];
  for (const x of good) {
    const st = studs.get(Number(x.student_id));
    if (!st) continue;
    const r = examRow({ ...body, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) });
    // 같은 학생·같은 날·같은 시험·같은 과목이면 고쳐 써요 (두 번 저장돼도 한 줄)
    stmts.push(db.prepare(`DELETE FROM exam_scores WHERE student_id = ? AND exam_date = ? AND kind = ? AND IFNULL(title, '') = IFNULL(?, '') AND IFNULL(subject, '') = IFNULL(?, '')`).bind(st.id, r.exam_date, r.kind, r.title, r.subject));
    stmts.push(db.prepare(`INSERT INTO exam_scores (student_id, exam_date, kind, title, subject, score, max_score, grade_text, rank_text, avg_score, memo, school, grade, created_by, published) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(st.id, r.exam_date, r.kind, r.title, r.subject, r.score, r.max_score, r.grade_text, r.rank_text, r.avg_score, r.memo, st.school || null, st.grade || null, user.id, body.published ? 1 : 0));
  }
  if (!stmts.length) fail(400, '학생을 찾을 수 없어요');
  await db.batch(stmts);
  return { ok: true, count: stmts.length / 2 };
}, OM);
route('PUT', '/api/exam-scores/:id', async ({ db, body, params }) => {
  const e = await q.first(db, 'SELECT * FROM exam_scores WHERE id = ?', Number(params.id));
  if (!e) fail(404, '점수 기록을 찾을 수 없어요');
  const r = examRow({ ...e, ...body });
  const pub = 'published' in body ? (body.published ? 1 : 0) : e.published;
  await q.run(db, `UPDATE exam_scores SET exam_date = ?, kind = ?, title = ?, subject = ?, score = ?, max_score = ?, grade_text = ?, rank_text = ?, avg_score = ?, memo = ?, published = ?, updated_at = datetime('now') WHERE id = ?`,
    r.exam_date, r.kind, r.title, r.subject, r.score, r.max_score, r.grade_text, r.rank_text, r.avg_score, r.memo, pub, e.id);
  return { ok: true };
}, OM);
// 공개·비공개 한꺼번에 (시험 하나 전체)
route('POST', '/api/exam-scores/publish', async ({ db, body }) => {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean).slice(0, 2000);
  if (!ids.length) fail(400, '고른 점수가 없어요');
  await q.run(db, `UPDATE exam_scores SET published = ? WHERE id IN (${ids.map(() => '?').join(',')})`, body.published ? 1 : 0, ...ids);
  return { ok: true, count: ids.length };
}, OM);
route('DELETE', '/api/exam-scores/:id', async ({ db, params }) => {
  await q.run(db, 'DELETE FROM exam_scores WHERE id = ?', Number(params.id));
  return { ok: true };
}, OM);

// 📊 영단어 점수판: 기간 안 첫 시험(재시험 제외) 맞은 개수 합계로 반 등수·전체 등수
route('GET', '/api/word/rank', async ({ db, user, query }) => {
  const from = isDate(query.from) ? query.from : today().slice(0, 7) + '-01';
  const to = isDate(query.to) ? query.to : today();
  const mineOnly = !seesAll(user);
  let courses = await q.all(db, `SELECT id, name, teacher_id FROM courses WHERE active = 1 AND subject = '영어' ${mineOnly ? 'AND teacher_id = ?' : ''} ORDER BY name`, ...(mineOnly ? [user.id] : []));
  courses = courses.filter((c) => !ONLINE_RE.test(c.name || ''));
  const pick = String(query.courses || '').split(',').map(Number).filter((id) => courses.some((c) => c.id === id));
  const ids = pick.length ? pick : courses.map((c) => c.id);
  if (!ids.length) return { from, to, courses, rows: [], picked: [] };
  const rows = await q.all(db, `SELECT w.student_id, w.course_id, COUNT(*) AS n, SUM(w.score) AS score, SUM(w.total) AS total, SUM(w.passed) AS passed, MAX(w.date) AS last_date,
      s.name, s.school, s.grade, c.name AS course_name
    FROM word_tests w JOIN students s ON s.id = w.student_id JOIN courses c ON c.id = w.course_id
    WHERE w.date BETWEEN ? AND ? AND w.attempt = 1 AND w.course_id IN (${ids.map(() => '?').join(',')}) AND s.status = '재원'
    GROUP BY w.student_id, w.course_id`, from, to, ...ids);
  const rate = (r) => (r.total ? r.score / r.total : 0);
  const cmp = (a, b) => b.score - a.score || rate(b) - rate(a);
  const rankIn = (list, key) => { list.sort(cmp); let prev = null, rk = 0; list.forEach((r, i) => { if (!prev || cmp(prev, r) !== 0) rk = i + 1; r[key] = rk; prev = r; }); };
  for (const cid of ids) rankIn(rows.filter((r) => r.course_id === cid), 'class_rank');
  rankIn(rows, 'all_rank');
  return { from, to, courses, picked: ids, rows: rows.map((r) => ({ ...r, rate: r.total ? Math.round((r.score / r.total) * 1000) / 10 : 0 })) };
});
// 학생별 단어시험 기록
route('GET', '/api/word/student/:id', async ({ db, user, params }) => {
  const sid = Number(params.id);
  await mustSeeStudent(db, user, sid);
  const tests = await q.all(db, `SELECT w.*, u.name AS teacher_name, c.name AS course_name FROM word_tests w LEFT JOIN users u ON u.id = w.teacher_id LEFT JOIN courses c ON c.id = w.course_id WHERE w.student_id = ? ORDER BY w.date DESC, w.id DESC LIMIT 200`, sid);
  return { tests: tests.map((t) => ({ ...wordPublic(t), course_name: t.course_name })) };
});

// 링크로 여는 시험지 (로그인 없이, 링크를 받은 사람만)
async function wordSheetPage(db, token, wantPhoto) {
  const t = await q.first(db, 'SELECT w.*, s.name AS student_name FROM word_tests w JOIN students s ON s.id = w.student_id WHERE w.token = ?', token);
  if (!t) return new Response('시험지를 찾을 수 없어요', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  if (wantPhoto) return t.photo ? photoResponse(t.photo) : new Response('사진 없음', { status: 404 });
  const settings = await getSettings(db);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(t.student_name)} 단어시험</title>
<style>body{margin:0;font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;background:#f7f9f2;color:#1f330a}.w{max-width:560px;margin:0 auto;padding:18px}.c{background:#fff;border-radius:16px;padding:18px;box-shadow:0 2px 10px rgba(0,0,0,.06);margin-bottom:12px}h1{font-size:20px;margin:0 0 4px}.m{color:#6b7a5c;font-size:14px}.s{font-size:40px;font-weight:800;margin:10px 0}.p{display:inline-block;padding:4px 12px;border-radius:99px;font-weight:700}.ok{background:#8dc63f}.no{background:#fdeeec;color:#c8443c}img{width:100%;border-radius:12px;display:block}</style></head>
<body><div class="w"><div class="c"><div class="m">${esc(settings.academy_name)} · ${esc(t.date)}</div><h1>${esc(t.student_name)} 단어시험 ${esc(attemptLabel(t.attempt))}</h1><div class="m">${esc(t.book || '')} ${esc(t.range || '')}</div>
<div class="s">${t.score} / ${t.total}</div><span class="p ${t.passed ? 'ok' : 'no'}">${t.passed ? '통과' : '불통 · 통과 기준 ' + t.pass_score + '개'}</span>${t.memo ? `<p>${esc(t.memo)}</p>` : ''}</div>
${t.photo ? `<div class="c"><img src="/w/${esc(token)}/photo" alt="시험지"></div>` : ''}</div></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });
}

// ───────── 진도표 ─────────
async function mustEditCourse(db, user, courseId) {
  const c = await mustSeeCourse(db, user, courseId);
  return c; // 원장·감독은 모든 반, 강사는 자기 반
}
route('GET', '/api/progress', async ({ db, user }) => {
  const where = seesAll(user) ? '' : 'AND c.teacher_id = ?';
  const params = seesAll(user) ? [] : [user.id];
  const rows = await q.all(db, `SELECT c.id, c.name, c.subject, c.teacher_id, u.name AS teacher_name, u.photo_v AS teacher_photo_v,
      (SELECT COUNT(*) FROM course_units x WHERE x.course_id = c.id) AS total,
      (SELECT COUNT(*) FROM course_units x WHERE x.course_id = c.id AND x.done_date IS NOT NULL) AS done,
      (SELECT COUNT(*) FROM course_units x WHERE x.course_id = c.id AND x.done_date IS NULL AND x.planned_date IS NOT NULL AND x.planned_date < ?) AS late,
      (SELECT title FROM course_units x WHERE x.course_id = c.id AND x.done_date IS NULL ORDER BY seq, id LIMIT 1) AS next_unit,
      (SELECT MAX(date) FROM class_logs l WHERE l.course_id = c.id AND IFNULL(l.draft, 0) = 0) AS last_log
     FROM courses c LEFT JOIN users u ON u.id = c.teacher_id WHERE c.active = 1 ${where} ORDER BY c.subject, c.name`, today(), ...params);
  return { courses: rows };
});
route('GET', '/api/courses/:id/units', async ({ db, user, params }) => {
  const course = await mustSeeCourse(db, user, Number(params.id));
  const units = await q.all(db, 'SELECT * FROM course_units WHERE course_id = ? ORDER BY seq, id', course.id);
  return { course, units, tracks: courseTracks(await applyTrackExtras(db, course)), indiv: courseIndiv(course), toc_keys: courseTocKeys(course), toc_books: [...(await tocLibrary(db)).entries()].map(([key, t]) => ({ key, book: t.book, subject: t.subject, count: t.rows.length })) };
});
// 진도표 통째로 저장: [{id?, title, planned_date}] 순서대로. 이미 완료된 단원 기록은 지켜요.
route('PUT', '/api/courses/:id/units', async ({ db, user, body, params }) => {
  const course = await mustEditCourse(db, user, Number(params.id));
  const list = (body.units || []).map((u) => ({ id: Number(u.id) || null, book: clean(u.book), title: clean(u.title), planned_date: isDate(u.planned_date) ? u.planned_date : null })).filter((u) => u.title);
  if (list.length > 300) fail(400, '단원은 300개까지 넣을 수 있어요');
  const existing = new Set((await q.all(db, 'SELECT id FROM course_units WHERE course_id = ?', course.id)).map((r) => r.id));
  const keep = new Set(list.filter((u) => u.id && existing.has(u.id)).map((u) => u.id));
  const stmts = [...existing].filter((id) => !keep.has(id)).map((id) => db.prepare('DELETE FROM course_units WHERE id = ?').bind(id));
  list.forEach((u, i) => stmts.push(u.id && existing.has(u.id)
    ? db.prepare('UPDATE course_units SET seq = ?, book = ?, title = ?, planned_date = ? WHERE id = ?').bind(i, u.book, u.title, u.planned_date, u.id)
    : db.prepare('INSERT INTO course_units (course_id, seq, book, title, planned_date) VALUES (?, ?, ?, ?, ?)').bind(course.id, i, u.book, u.title, u.planned_date)));
  if (stmts.length) await db.batch(stmts);
  return { ok: true, count: list.length };
});
// 진도표 엑셀로 한꺼번에 올리기: rows = [{course, book, title, planned_date}]
// mode: 'add'(뒤에 이어 붙이기, 같은 단원은 건너뛰기) | 'replace'(아직 안 나간 단원을 새 것으로 바꾸기, 나간 단원 기록은 지킴)
function unitDate(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})/);
  if (m) {
    const z = (n) => String(n).padStart(2, '0');
    const d = `${m[1]}-${z(m[2])}-${z(m[3])}`;
    return isDate(d) && Number(m[2]) <= 12 && Number(m[3]) <= 31 ? d : null;
  }
  return null;
}
const normName = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
route('POST', '/api/units/import', async ({ db, user, body }) => {
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 3000) : [];
  const mode = body.mode === 'replace' ? 'replace' : 'add';
  const defaultId = Number(body.default_course_id) || null;
  const where = seesAll(user) ? '' : 'AND teacher_id = ?';
  const courses = await q.all(db, `SELECT id, name, subject FROM courses WHERE active = 1 ${where} ORDER BY subject, name`, ...(seesAll(user) ? [] : [user.id]));
  const byName = new Map(courses.map((c) => [normName(c.name), c]));
  const byId = new Map(courses.map((c) => [c.id, c]));
  if (defaultId && !byId.has(defaultId)) fail(403, '담당 반이 아니에요');
  const groups = new Map();
  const unknown = new Map();
  let noTitle = 0, badDate = 0;
  for (const r of rows) {
    const title = clean(r.title);
    const cname = clean(r.course);
    if (!title) { if (cname || clean(r.book)) noTitle++; continue; }
    const c = cname ? byName.get(normName(cname)) : byId.get(defaultId);
    if (!c) { const k = cname || '(반 이름 없음)'; unknown.set(k, (unknown.get(k) || 0) + 1); continue; }
    const pd = unitDate(r.planned_date);
    if (clean(r.planned_date) && !pd) badDate++;
    if (!groups.has(c.id)) groups.set(c.id, { course: c, list: [] });
    groups.get(c.id).list.push({ book: clean(r.book), title: title.slice(0, 200), planned_date: pd });
  }
  const result = [];
  const stmts = [];
  for (const { course, list } of groups.values()) {
    const existing = await q.all(db, 'SELECT id, seq, book, title, done_date FROM course_units WHERE course_id = ? ORDER BY seq, id', course.id);
    const kept = mode === 'replace' ? existing.filter((u) => u.done_date) : existing;
    const seen = new Set(kept.map((u) => `${u.book || ''}|${u.title}`));
    const add = [];
    let dup = 0;
    for (const u of list) {
      const k = `${u.book || ''}|${u.title}`;
      if (seen.has(k)) { dup++; continue; }
      seen.add(k);
      add.push(u);
    }
    if (kept.length + add.length > 300) fail(400, `${course.name}: 단원은 반마다 300개까지 넣을 수 있어요`);
    const removed = mode === 'replace' ? existing.length - kept.length : 0;
    result.push({ course_id: course.id, name: course.name, subject: course.subject, before: existing.length, add: add.length, dup, removed, sample: add.slice(0, 5) });
    if (!body.preview) {
      if (mode === 'replace') stmts.push(db.prepare('DELETE FROM course_units WHERE course_id = ? AND done_date IS NULL').bind(course.id));
      let seq = kept.reduce((m, u) => Math.max(m, u.seq || 0), 0);
      for (const u of add) stmts.push(db.prepare('INSERT INTO course_units (course_id, seq, book, title, planned_date) VALUES (?, ?, ?, ?, ?)').bind(course.id, ++seq, u.book, u.title, u.planned_date));
    }
  }
  if (!body.preview && stmts.length) {
    for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  }
  return {
    ok: true, preview: !!body.preview, mode,
    courses: result,
    unknown: [...unknown].map(([name, count]) => ({ name, count })),
    no_title: noTitle, bad_date: badDate,
    total: result.reduce((s, c) => s + c.add, 0),
    my_courses: courses.map((c) => c.name),
  };
});

// 일지 기타 항목: [{name, options: [..]}] (선택지가 없으면 글로 적는 칸)
function parseFields(raw) {
  try { const a = typeof raw === 'string' ? JSON.parse(raw) : raw; return Array.isArray(a) ? a : []; } catch { return []; }
}
route('PUT', '/api/courses/:id/log-fields', async ({ db, user, body, params }) => {
  const course = await mustEditCourse(db, user, Number(params.id));
  const fields = (body.fields || []).slice(0, 20).map((f) => ({
    name: clean(f.name),
    options: (Array.isArray(f.options) ? f.options : String(f.options || '').split(/[,，\/]/)).map((o) => String(o).trim()).filter(Boolean).slice(0, 12),
  })).filter((f) => f.name);
  await q.run(db, 'UPDATE courses SET log_fields = ? WHERE id = ?', JSON.stringify(fields), course.id);
  return { ok: true, count: fields.length };
});
// 다른 반 설정 복사 (교재·단원·기타 항목)
route('POST', '/api/courses/:id/copy-setup', async ({ db, user, body, params }) => {
  const course = await mustEditCourse(db, user, Number(params.id));
  const src = await mustSeeCourse(db, user, Number(body.from_course_id));
  const units = await q.all(db, 'SELECT * FROM course_units WHERE course_id = ? ORDER BY seq, id', src.id);
  const stmts = [db.prepare('DELETE FROM course_units WHERE course_id = ? AND done_date IS NULL').bind(course.id)];
  units.forEach((u, i) => stmts.push(db.prepare('INSERT INTO course_units (course_id, seq, book, title, planned_date) VALUES (?, ?, ?, ?, ?)').bind(course.id, 1000 + i, u.book, u.title, u.planned_date)));
  stmts.push(db.prepare('UPDATE courses SET log_fields = ?, log_tracks = ?, log_indiv = ?, log_toc = ? WHERE id = ?').bind(src.log_fields, src.log_tracks || (courseTracks(src).length ? JSON.stringify(courseTracks(src)) : null), courseIndiv(src) ? JSON.stringify(courseIndiv(src)) : src.log_indiv || null, JSON.stringify(courseTocKeys(src)), course.id));
  await db.batch(stmts);
  return { ok: true, units: units.length };
});

route('PATCH', '/api/units/:id', async ({ db, user, body, params }) => {
  const u = await q.first(db, 'SELECT * FROM course_units WHERE id = ?', Number(params.id));
  if (!u) fail(404, '단원을 찾을 수 없어요');
  await mustEditCourse(db, user, u.course_id);
  const done = body.done ? (isDate(body.done_date) ? body.done_date : today()) : null;
  await q.run(db, 'UPDATE course_units SET done_date = ?, done_log_id = NULL WHERE id = ?', done, u.id);
  return { ok: true };
});

// ───────── 수업 일지 모아 보기 / 안 쓴 일지 ─────────
function nowKST() {
  const d = new Date(Date.now() + 9 * 3600e3);
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) };
}
const plusMin = (hhmm, m) => {
  const [h, mi] = String(hhmm).split(':').map(Number);
  const t = h * 60 + mi + m;
  return t >= 24 * 60 ? '23:59' : `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
function remindSettings(s) {
  let v = {};
  try { v = JSON.parse(s.log_remind || '{}'); } catch {}
  return { on: true, after_min: 60, start_date: '', ...v, sms: false, at: /^\d{2}:\d{2}$/.test(v.at || '') ? v.at : '13:00' };
}
// UTC로 저장된 시각 → 한국 날짜
const kstDate = (utc) => (utc ? new Date(new Date(String(utc).replace(' ', 'T') + 'Z').getTime() + 9 * 3600e3).toISOString().slice(0, 10) : '0000-00-00');
// from~to 사이에 수업이 있었는데 일지가 없는 반 (오늘은 수업이 끝나고 after_min 분이 지난 것만)
const LOG_START = '2026-12-01';
async function missingLogs(db, { from, to, teacherId = null, courseId = null, afterMin = 0, startDate = '' }) {
  const now = nowKST();
  if (to > now.date) to = now.date;
  // 실사용 시작: 2026년 12월 1일 수업부터 일지를 확인해요 (그 전 수업은 세지 않아요)
  const floor = startDate && startDate > LOG_START ? startDate : LOG_START;
  if (from < floor) from = floor;
  if (from > to) return [];
  const courses = await q.all(db, `SELECT c.id, c.name, c.subject, c.days, c.times, c.start_time, c.end_time, c.teacher_id, c.created_at, c.period_start, c.period_end, u.name AS teacher_name, u.phone AS teacher_phone, u.photo_v AS teacher_photo_v
    FROM courses c LEFT JOIN users u ON u.id = c.teacher_id WHERE c.active = 1 ${teacherId ? 'AND c.teacher_id = ?' : ''} ${courseId ? 'AND c.id = ?' : ''}`, ...[teacherId, courseId].filter(Boolean)).then((r) => r.filter((c) => !ONLINE_RE.test(c.name || ''))); // LEDDI 반은 일지를 안 써요
  if (!courses.length) return [];
  const have = new Set((await q.all(db, 'SELECT course_id, date FROM class_logs WHERE date BETWEEN ? AND ? AND IFNULL(draft, 0) = 0', from, to)).map((r) => `${r.course_id}|${r.date}`));
  const chg = await changesBetween(db, from, to);
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const c of courses) {
      const ss = sessionOn(c, d, chg);
      if (!ss.meets) continue;
      if (d < kstDate(c.created_at) && !ss.change) continue; // 반을 만들기 전 수업은 세지 않아요
      if (have.has(`${c.id}|${d}`)) continue;
      const t = { start: ss.start, end: ss.end };
      if (d === now.date) {
        const endAt = t.end || t.start;
        if (!endAt || plusMin(endAt, afterMin) > now.time) continue;
      }
      out.push({ course_id: c.id, course_name: c.name, subject: c.subject, date: d, start: t.start, end: t.end, teacher_id: c.teacher_id, teacher_name: c.teacher_name, teacher_photo_v: c.teacher_photo_v, teacher_phone: c.teacher_phone });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || (a.start || '').localeCompare(b.start || ''));
}

route('GET', '/api/logs', async ({ db, user, query }) => {
  const to = isDate(query.to) ? query.to : today();
  let from = isDate(query.from) ? query.from : addDays(to, -6);
  if (diffDays(to, from) > 62) from = addDays(to, -62);
  const params = [from, to];
  let extra = '';
  if (!seesAll(user)) (extra += ' AND c.teacher_id = ?'), params.push(user.id);
  else if (query.teacher_id) (extra += ' AND c.teacher_id = ?'), params.push(Number(query.teacher_id));
  if (query.course_id) (extra += ' AND c.id = ?'), params.push(Number(query.course_id));
  const logs = await q.all(db, `SELECT l.*, c.name AS course_name, c.subject, u.name AS teacher_name, u.photo_v AS teacher_photo_v,
      (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = c.id AND s.status = '재원') AS student_count,
      (SELECT COUNT(*) FROM attendance a WHERE a.course_id = c.id AND a.date = l.date AND a.status IN ('출석','지각','조퇴')) AS present,
      (SELECT COUNT(*) FROM attendance a WHERE a.course_id = c.id AND a.date = l.date AND a.status = '결석') AS absent,
      (SELECT COUNT(*) FROM class_log_notes n WHERE n.log_id = l.id AND n.hw = '○') AS hw_o,
      (SELECT COUNT(*) FROM class_log_notes n WHERE n.log_id = l.id AND n.hw = '△') AS hw_p,
      (SELECT COUNT(*) FROM class_log_notes n WHERE n.log_id = l.id AND n.hw = '×') AS hw_x,
      (SELECT COUNT(*) FROM class_log_notes n WHERE n.log_id = l.id AND n.achieve = '상') AS ach_h,
      (SELECT COUNT(*) FROM class_log_notes n WHERE n.log_id = l.id AND n.achieve = '중') AS ach_m,
      (SELECT COUNT(*) FROM class_log_notes n WHERE n.log_id = l.id AND n.achieve = '하') AS ach_l,
      (SELECT group_concat(x.title, ', ') FROM course_units x WHERE x.done_log_id = l.id) AS units,
      (SELECT COUNT(*) FROM class_log_notes n WHERE n.log_id = l.id AND IFNULL(n.progress, '') != '') AS indiv_prog,
      (SELECT COUNT(*) FROM class_log_notes n WHERE n.log_id = l.id AND IFNULL(n.hw_items, '') != '') AS indiv_hw,
      (SELECT COUNT(DISTINCT w.student_id) FROM word_tests w WHERE w.course_id = c.id AND w.date = l.date AND w.attempt = 1) AS word_n,
      (SELECT COUNT(DISTINCT w.student_id) FROM word_tests w WHERE w.course_id = c.id AND w.date = l.date AND w.passed = 1) AS word_pass
     FROM class_logs l JOIN courses c ON c.id = l.course_id LEFT JOIN users u ON u.id = l.teacher_id
     WHERE l.date BETWEEN ? AND ? ${extra} ORDER BY l.date DESC, c.name`, ...params);
  const missing = await missingLogs(db, { from, to, startDate: remindSettings(await getSettings(db)).start_date, teacherId: !seesAll(user) ? user.id : query.teacher_id ? Number(query.teacher_id) : null, courseId: query.course_id ? Number(query.course_id) : null });
  for (const m of missing) delete m.teacher_phone;
  const teachers = seesAll(user) ? await q.all(db, `SELECT id, name FROM users WHERE role IN ('owner','teacher') AND active = 1 ORDER BY name`) : [];
  return { from, to, logs, missing, teachers };
});

// 일지 안 쓴 수업 → 선생님께 문자 (크론이 30분마다 부름)
async function runLogReminders(env, force = false) {
  // 수업 일지 알림: 전날 수업 일지가 없으면 다음 날 오후 1시(설정 시간)에 그 선생님께 앱 알림만 보내요 (문자는 안 가요)
  const db = env.DB;
  await ensureSchema(db);
  const settings = await getSettings(db);
  const rs = remindSettings(settings);
  if (!rs.on) return { sent: 0 };
  const now = nowKST();
  if (!force && now.time < rs.at) return { sent: 0 };
  const day = addDays(now.date, -1);
  const list = await missingLogs(db, { from: day, to: day, startDate: rs.start_date });
  if (!list.length) return { sent: 0 };
  const done = new Set((await q.all(db, 'SELECT course_id FROM log_reminders WHERE date = ?', day)).map((r) => r.course_id));
  const todo = list.filter((m) => !done.has(m.course_id) && m.teacher_id);
  if (!todo.length) return { sent: 0 };
  for (const m of todo) await notifySafe(env, db, [m.teacher_id], { title: '📒 어제 수업 일지를 써 주세요', body: `${prettyDate(m.date)} ${m.course_name} ${[m.start, m.end].filter(Boolean).join('~')} 수업 일지가 아직이에요`, url: `/app#/attendance?date=${m.date}&course=${m.course_id}`, dedupe: `log|${m.course_id}|${m.date}` });
  await db.batch(todo.map((m) => db.prepare('INSERT OR IGNORE INTO log_reminders (course_id, date) VALUES (?, ?)').bind(m.course_id, m.date)));
  return { sent: todo.length };
}
// 원장님이 바로 확인해 볼 수 있게
route('POST', '/api/logs/remind-now', async ({ env }) => runLogReminders(env, true), OWNER);

// ───────── 피드백 기간 ─────────

function periodCard(p, unsent, total, now) {
  const subjects = p.subjects.split(',');
  if (now < p.start_date) return { ...p, subjects, unsent, total, phase: 'upcoming', badge: '시작', dday: `D-${diffDays(p.start_date, now)}` };
  if (now <= p.end_date) {
    const left = diffDays(p.end_date, now);
    return { ...p, subjects, unsent, total, phase: 'open', badge: '마감', dday: left === 0 ? 'D-DAY' : `D-${left}` };
  }
  return { ...p, subjects, unsent, total, phase: unsent > 0 ? 'overdue' : 'done', badge: unsent > 0 ? '마감 지남' : '완료', dday: `D+${diffDays(now, p.end_date)}` };
}

async function periodCounts(db, user, p) {
  const params = [p.id, p.subjects];
  let mine = '';
  if (!seesAll(user)) (mine = 'AND c.teacher_id = ?'), params.push(user.id);
  const r = await q.first(
    db,
    `SELECT COUNT(*) AS total, SUM(CASE WHEN f.status = '발송완료' THEN 0 ELSE 1 END) AS unsent
     FROM enrollments e JOIN courses c ON c.id = e.course_id JOIN students s ON s.id = e.student_id
     LEFT JOIN feedbacks f ON f.period_id = ? AND f.course_id = c.id AND f.student_id = s.id
     WHERE c.active = 1 AND s.status = '재원' AND instr(',' || ? || ',', ',' || c.subject || ',') > 0 ${mine}`,
    ...params
  );
  return { total: r.total || 0, unsent: r.unsent || 0 };
}

route('GET', '/api/periods', async ({ db, user }) => {
  const now = today();
  const periods = await q.all(db, 'SELECT * FROM feedback_periods ORDER BY start_date DESC LIMIT 30');
  const out = [];
  for (const p of periods) {
    const c = await periodCounts(db, user, p);
    out.push(periodCard(p, c.unsent, c.total, now));
  }
  return { periods: out, subjects: SUBJECTS };
});

function periodValues(body) {
  const title = need(body.title, '기간 이름');
  const subjects = (Array.isArray(body.subjects) ? body.subjects : String(body.subjects || '').split(',')).map((s) => s.trim()).filter((s) => SUBJECTS.includes(s));
  if (!subjects.length) fail(400, '과목을 하나 이상 골라 주세요');
  if (!isDate(body.start_date) || !isDate(body.end_date)) fail(400, '시작일과 마감일을 골라 주세요');
  if (body.start_date > body.end_date) fail(400, '마감일이 시작일보다 빨라요');
  return [title, subjects.join(','), body.start_date, body.end_date];
}

route('POST', '/api/periods', async ({ db, body }) => {
  const r = await q.run(db, 'INSERT INTO feedback_periods (title, subjects, start_date, end_date) VALUES (?, ?, ?, ?)', ...periodValues(body));
  return { ok: true, id: r.meta.last_row_id };
}, OWNER);

route('PATCH', '/api/periods/:id', async ({ db, body, params }) => {
  await q.run(db, 'UPDATE feedback_periods SET title = ?, subjects = ?, start_date = ?, end_date = ? WHERE id = ?', ...periodValues(body), Number(params.id));
  return { ok: true };
}, OWNER);

route('DELETE', '/api/periods/:id', async ({ db, params }) => {
  const id = Number(params.id);
  const used = await q.first(db, `SELECT COUNT(*) AS n FROM feedbacks WHERE period_id = ? AND content != ''`, id);
  if (used.n > 0) fail(400, '이미 작성된 피드백이 있어서 지울 수 없어요');
  await db.batch([db.prepare('DELETE FROM feedbacks WHERE period_id = ?').bind(id), db.prepare('DELETE FROM feedback_periods WHERE id = ?').bind(id)]);
  return { ok: true };
}, OWNER);

// ───────── 피드백 작성 / 발송 ─────────

function feedbackText(settings, row, teacherName) {
  return fillTemplate(settings.tpl_feedback, {
    학원: settings.academy_name,
    학생: row.student_name,
    과목: row.subject,
    반: row.course_name,
    내용: row.content || '',
    선생님: teacherName || '',
  });
}

route('GET', '/api/feedbacks', async ({ db, user, query }) => {
  const period = await q.first(db, 'SELECT * FROM feedback_periods WHERE id = ?', Number(query.period_id));
  if (!period) fail(404, '피드백 기간을 찾을 수 없어요');
  const params = [period.id, period.subjects];
  let mine = '';
  if (!seesAll(user)) (mine = 'AND c.teacher_id = ?'), params.push(user.id);
  const rows = await q.all(
    db,
    `SELECT c.id AS course_id, c.name AS course_name, c.subject, u.name AS teacher_name,
            s.id AS student_id, s.name AS student_name, s.school, s.grade, s.photo_v, ${PHONES},
            f.id AS feedback_id, IFNULL(f.content, '') AS content, IFNULL(f.status, '미작성') AS status, f.sent_at, f.updated_at
     FROM enrollments e JOIN courses c ON c.id = e.course_id JOIN students s ON s.id = e.student_id
     LEFT JOIN users u ON u.id = c.teacher_id
     LEFT JOIN feedbacks f ON f.period_id = ? AND f.course_id = c.id AND f.student_id = s.id
     WHERE c.active = 1 AND s.status = '재원' AND instr(',' || ? || ',', ',' || c.subject || ',') > 0 ${mine}
     ORDER BY c.subject, c.name, s.name`,
    ...params
  );
  const settings = await getSettings(db);
  for (const r of rows) {
    r.preview = feedbackText(settings, r, r.teacher_name);
    r.has_phone = recipients(r).length > 0;
    delete r.father_phone, delete r.mother_phone, delete r.sms_target;
  }
  return { period: periodCard(period, rows.filter((r) => r.status !== '발송완료').length, rows.length, today()), rows };
});

route('PUT', '/api/feedbacks', async ({ db, user, body }) => {
  const period = await q.first(db, 'SELECT * FROM feedback_periods WHERE id = ?', Number(body.period_id));
  if (!period) fail(404, '피드백 기간을 찾을 수 없어요');
  const course = await mustSeeCourse(db, user, Number(body.course_id));
  const sid = Number(body.student_id);
  const enrolled = await q.first(db, 'SELECT 1 AS ok FROM enrollments WHERE course_id = ? AND student_id = ?', course.id, sid);
  if (!enrolled) fail(400, '이 반 학생이 아니에요');
  const content = String(body.content ?? '').trim();
  await q.run(
    db,
    `INSERT INTO feedbacks (period_id, course_id, student_id, teacher_id, content, status, updated_at) VALUES (?, ?, ?, ?, ?, '작성중', datetime('now'))
     ON CONFLICT (period_id, course_id, student_id) DO UPDATE SET content = excluded.content, teacher_id = excluded.teacher_id, updated_at = excluded.updated_at`,
    period.id,
    course.id,
    sid,
    user.id,
    content
  );
  const f = await q.first(db, 'SELECT id, status, updated_at FROM feedbacks WHERE period_id = ? AND course_id = ? AND student_id = ?', period.id, course.id, sid);
  const st = await q.first(db, 'SELECT name FROM students WHERE id = ?', sid);
  const preview = feedbackText(await getSettings(db), { student_name: st.name, subject: course.subject, course_name: course.name, content }, course.teacher_name);
  return { ok: true, feedback: f, preview };
});

route('POST', '/api/feedbacks/send', async ({ db, env, user, body }) => {
  const ids = [...new Set((body.feedback_ids || []).map(Number).filter(Boolean))];
  if (!ids.length) fail(400, '보낼 피드백을 골라 주세요');
  if (ids.length > 200) fail(400, '한 번에 200건까지 보낼 수 있어요');
  const rows = await q.all(
    db,
    `SELECT f.id, f.content, f.course_id, f.student_id, c.name AS course_name, c.subject, c.teacher_id, u.name AS teacher_name,
            s.name AS student_name, ${PHONES}
     FROM feedbacks f JOIN courses c ON c.id = f.course_id JOIN students s ON s.id = f.student_id LEFT JOIN users u ON u.id = c.teacher_id
     WHERE f.id IN (${ids.map(() => '?').join(',')})`,
    ...ids
  );
  const allowed = rows.filter((r) => (seesAll(user) || r.teacher_id === user.id) && r.content.trim());
  if (!allowed.length) fail(400, '보낼 수 있는 피드백이 없어요 (내용이 비어 있거나 담당 반이 아니에요)');
  // 피드백은 문자로 보내지 않고 '완료'로만 표시해요 (학습 보고서에 들어가요)
  if (body.dry_run) return { count: allowed.length };
  await db.batch(allowed.map((r) => db.prepare(`UPDATE feedbacks SET status = '발송완료', sent_at = datetime('now') WHERE id = ?`).bind(r.id)));
  return { ok: true, sent: allowed.length, failed: 0, skipped: ids.length - allowed.length, mode: 'none', results: [] };
});

// ───────── 발송 기록 ─────────

route('GET', '/api/messages', async ({ db, user, query }) => {
  const where = [];
  const params = [];
  if (user.role !== 'owner') where.push('m.sent_by = ?'), params.push(user.id);
  if (query.kind) where.push('m.kind = ?'), params.push(query.kind);
  if (query.status) where.push('m.status = ?'), params.push(query.status);
  if (query.q) where.push('s.name LIKE ?'), params.push(`%${query.q}%`);
  if (query.before) where.push('m.id < ?'), params.push(Number(query.before));
  const messages = await q.all(
    db,
    `SELECT m.*, s.name AS student_name, u.name AS sent_by_name
     FROM messages m LEFT JOIN students s ON s.id = m.student_id LEFT JOIN users u ON u.id = m.sent_by
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY m.id DESC LIMIT 100`,
    ...params
  );
  const view = await viewOf(db, user);
  if (!view.parents) for (const m of messages) m.to_phone = maskPhone(m.to_phone);
  return { messages };
});

// ───────── 이탈 신호 ─────────
// 최근 30일 출결과 원장·강사가 직접 표시한 신호를 모아서 "그만둘 수도 있는 학생" 을 보여 줍니다.

async function computeRisks(db, user) {
  const since = addDays(today(), -30);
  const sc = studentScope(user);
  const students = await q.all(db, `SELECT s.id, s.name, s.school, s.grade, s.photo_v FROM students s WHERE s.status = '재원' AND ${sc.sql}`, ...sc.params);
  if (!students.length) return [];
  const sc2 = studentScope(user, 'a.student_id');
  const att = await q.all(db, `SELECT a.student_id, a.date, a.status FROM attendance a WHERE a.date >= ? AND ${sc2.sql} ORDER BY a.date DESC, a.id DESC`, since, ...sc2.params);
  const sc3 = studentScope(user, 'r.student_id');
  const flags = await q.all(db, `SELECT r.*, u.name AS created_by_name FROM risk_flags r LEFT JOIN users u ON u.id = r.created_by WHERE r.resolved = 0 AND ${sc3.sql} ORDER BY r.created_at DESC`, ...sc3.params);
  const sc4 = studentScope(user, 'k.student_id');
  const lastConsult = new Map((await q.all(db, `SELECT k.student_id, MAX(k.date) AS last FROM consultations k WHERE ${sc4.sql} GROUP BY k.student_id`, ...sc4.params)).map((r) => [r.student_id, r.last]));

  const byStudent = new Map();
  for (const a of att) {
    if (!byStudent.has(a.student_id)) byStudent.set(a.student_id, []);
    byStudent.get(a.student_id).push(a);
  }
  const out = [];
  for (const s of students) {
    const list = byStudent.get(s.id) || [];
    const absent = list.filter((a) => a.status === '결석').length;
    const late = list.filter((a) => a.status === '지각' || a.status === '조퇴').length;
    const streak = list.length >= 2 && list[0].status === '결석' && list[1].status === '결석';
    const myFlags = flags.filter((f) => f.student_id === s.id);
    const reasons = [];
    if (streak) reasons.push('최근 2번 연속 결석');
    if (absent >= 2) reasons.push(`최근 30일 결석 ${absent}번`);
    if (late >= 3) reasons.push(`최근 30일 지각·조퇴 ${late}번`);
    for (const f of myFlags) reasons.push(`${f.subjects ? `[${f.subjects}] ` : ''}${f.reason} (${f.created_by_name || ''} 표시)`);
    if (!reasons.length) continue;
    const level = streak || absent >= 3 || myFlags.length ? '높음' : '주의';
    out.push({ ...s, absent, late, reasons, level, flags: myFlags, last_consult: lastConsult.get(s.id) || null });
  }
  out.sort((a, b) => (a.level === b.level ? b.absent - a.absent : a.level === '높음' ? -1 : 1));
  return out;
}

route('GET', '/api/risks', async ({ db, user }) => ({ risks: await computeRisks(db, user) }));

route('POST', '/api/risks', async ({ db, user, body }) => {
  const sid = Number(body.student_id);
  await mustSeeStudent(db, user, sid);
  // 과목: 학생이 듣는 과목 중에서 여러 개 (안 고르면 전체)
  const mySubjects = (await q.all(db, `SELECT DISTINCT c.subject FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ? AND c.active = 1`, sid)).map((r) => r.subject);
  const subjects = [...new Set((Array.isArray(body.subjects) ? body.subjects : []).map(String))].filter((x) => mySubjects.includes(x));
  const r = await q.run(db, 'INSERT INTO risk_flags (student_id, reason, subjects, created_by) VALUES (?, ?, ?, ?)', sid, need(body.reason, '이유'), subjects.join(', ') || null, user.id);
  return { ok: true, id: r.meta.last_row_id };
});
// 대시보드 알림: 직접 표시한 이탈 신호 (해지 전까지 계속). 학생이 듣는 반 선생님 모두에게 보여요.
route('GET', '/api/risks/flags', async ({ db, user }) => {
  const sc = studentScope(user, 'r.student_id');
  const flags = await q.all(db, `SELECT r.id, r.student_id, r.reason, r.subjects, r.created_at, u.name AS created_by_name, s.name AS student_name, s.school, s.grade, s.photo_v,
      (SELECT group_concat(c.subject || ' ' || c.name || IFNULL(' (' || t.name || ')', ''), ', ') FROM enrollments e JOIN courses c ON c.id = e.course_id LEFT JOIN users t ON t.id = c.teacher_id WHERE e.student_id = s.id AND c.active = 1) AS courses
    FROM risk_flags r JOIN students s ON s.id = r.student_id LEFT JOIN users u ON u.id = r.created_by
    WHERE r.resolved = 0 AND s.status = '재원' AND ${sc.sql} ORDER BY r.created_at DESC`, ...sc.params);
  return { flags };
});

route('PATCH', '/api/risks/:id', async ({ db, user, body, params }) => {
  const f = await q.first(db, 'SELECT * FROM risk_flags WHERE id = ?', Number(params.id));
  if (!f) fail(404, '표시를 찾을 수 없어요');
  await mustSeeStudent(db, user, f.student_id);
  await q.run(db, `UPDATE risk_flags SET resolved = 1, resolution = ?, resolved_at = datetime('now') WHERE id = ?`, clean(body.resolution), f.id);
  return { ok: true };
});

// ───────── 상담 정리 ─────────

const CONSULT_KINDS = ['학부모 상담', '학생 상담', '전화 상담', '등록 상담', '기타'];

// 통화 녹취 원문은 원장님과 직접 쓴 선생님만 볼 수 있어요 (가정사 등 민감한 이야기가 섞이기 쉬워서)
function hideTranscript(user, k) {
  if (!k || !k.transcript) return k;
  if (user.role === 'owner' || k.teacher_id === user.id) return { ...k, has_transcript: 1 };
  return { ...k, transcript: null, has_transcript: 1 };
}
const cleanTranscript = (v) => { const t = clean(v); return t ? t.slice(0, 60000) : null; };

route('GET', '/api/consultations', async ({ db, user, query }) => {
  const sc = studentScope(user, 'k.student_id');
  const where = [sc.sql];
  const params = [...sc.params];
  if (query.student_id) where.push('k.student_id = ?'), params.push(Number(query.student_id));
  if (query.subject) where.push('k.subject = ?'), params.push(query.subject);
  if (query.pending === '1') where.push(`k.follow_up IS NOT NULL AND k.follow_up != '' AND k.follow_up_done = 0`);
  if (query.q) where.push('(s.name LIKE ? OR k.content LIKE ?)'), params.push(`%${query.q}%`, `%${query.q}%`);
  const consultations = await q.all(
    db,
    `SELECT k.*, s.name AS student_name, s.school, s.grade, u.name AS teacher_name, u.photo_v AS teacher_photo_v
     FROM consultations k JOIN students s ON s.id = k.student_id LEFT JOIN users u ON u.id = k.teacher_id
     WHERE ${where.join(' AND ')}
     ORDER BY k.date DESC, k.id DESC LIMIT 200`,
    ...params
  );
  return { consultations: consultations.map((k) => hideTranscript(user, k)), kinds: CONSULT_KINDS, subjects: ['공통', ...SUBJECTS] };
});

route('POST', '/api/consultations', async ({ db, user, body }) => {
  const sid = Number(body.student_id);
  await mustSeeStudent(db, user, sid);
  const date = isDate(body.date) ? body.date : today();
  const kind = CONSULT_KINDS.includes(body.kind) ? body.kind : '기타';
  // 과목을 안 고르면 이 선생님이 그 학생을 가르치는 반의 과목으로 채웁니다
  let subject = SUBJECTS.includes(body.subject) ? body.subject : body.subject === '공통' ? '공통' : null;
  if (!subject) {
    const c = await q.first(db, 'SELECT c.subject FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ? AND c.teacher_id = ? ORDER BY c.active DESC LIMIT 1', sid, user.id);
    subject = c ? c.subject : '공통';
  }
  const r = await q.run(db, 'INSERT INTO consultations (student_id, teacher_id, subject, date, kind, content, follow_up, follow_up_date, transcript) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', sid, user.id, subject, date, kind, need(body.content, '상담 내용'), clean(body.follow_up), isDate(body.follow_up_date) ? body.follow_up_date : null, cleanTranscript(body.transcript));
  return { ok: true, id: r.meta.last_row_id };
});

// ── 통화 녹취를 AI(Claude)가 상담 기록으로 정리 ──
// Cloudflare 이 앱 설정 → 변수에 ANTHROPIC_API_KEY 를 "비밀(Secret)"로 넣어야 작동해요.
const CONSULT_AI_MODEL = 'claude-sonnet-5-5';

route('POST', '/api/consultations/ai', async ({ db, user, env, body }) => {
  if (!env.ANTHROPIC_API_KEY) fail(503, 'AI 정리를 쓰려면 Cloudflare 설정에 ANTHROPIC_API_KEY 를 먼저 넣어 주세요');
  const transcript = cleanTranscript(body.transcript);
  if (!transcript || transcript.length < 20) fail(400, '통화 녹취 텍스트를 붙여넣어 주세요');
  let student = '';
  if (body.student_id) {
    const sid = Number(body.student_id);
    await mustSeeStudent(db, user, sid);
    const st = await q.first(db, 'SELECT name, school, grade FROM students WHERE id = ?', sid);
    if (st) student = `${st.name} (${st.school || ''} ${st.grade || ''})`.trim();
  }
  const settings = await getSettings(db);
  const now = today();
  const system = `당신은 ${settings.academy_name || '학원'}의 상담 기록 도우미예요. 학부모(또는 학생)와 학원 선생님의 통화를 음성 인식으로 받아 적은 텍스트가 주어져요.
받아 적기 오류(잘못 들린 단어, 화자 구분 없음)가 있을 수 있으니 문맥으로 이해하되, 통화에 없는 내용은 절대 지어내지 마세요.
학원 상담 기록부에 남길 수 있게 존댓말 없이 간결한 기록체(~함, ~하기로 함)로 써 주세요.
오늘 날짜는 ${now}예요. "다음 주", "월말" 같은 말은 오늘 기준으로 실제 날짜(YYYY-MM-DD)로 바꿔 주세요.`;
  const tool = {
    name: 'save_consultation',
    description: '통화 내용을 상담 기록 항목으로 정리해 저장해요',
    input_schema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: CONSULT_KINDS, description: '상담 종류. 학부모와의 전화면 보통 "전화 상담"' },
        subject: { type: 'string', enum: ['공통', ...SUBJECTS], description: '주로 이야기한 과목. 여러 과목이거나 과목과 무관하면 "공통"' },
        summary: { type: 'string', description: '상담 요약 2~4줄' },
        parent_requests: { type: 'string', description: '학부모님 요청·걱정 (줄마다 "- "로 시작). 없으면 빈 문자열' },
        actions: { type: 'string', description: '학원이 하기로 약속한 조치 (줄마다 "- "로 시작). 없으면 빈 문자열' },
        follow_up: { type: 'string', description: '선생님이 다음에 해야 할 가장 중요한 일 한 줄. 없으면 빈 문자열' },
        follow_up_date: { type: 'string', description: '그 일을 확인할 날짜 YYYY-MM-DD. 통화에 단서가 없으면 빈 문자열' },
      },
      required: ['kind', 'subject', 'summary', 'parent_requests', 'actions', 'follow_up', 'follow_up_date'],
    },
  };
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL || CONSULT_AI_MODEL,
      max_tokens: 2000,
      system,
      tools: [tool],
      tool_choice: { type: 'tool', name: 'save_consultation' },
      messages: [{ role: 'user', content: `${student ? `학생: ${student}\n` : ''}통화 녹취:\n<transcript>\n${transcript}\n</transcript>` }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data.error && data.error.message) || res.status;
    if (res.status === 401) fail(502, 'AI 키(ANTHROPIC_API_KEY)가 맞지 않아요. 키를 다시 확인해 주세요');
    if (/credit|balance/i.test(String(msg))) fail(502, 'AI 사용 충전금이 부족해요. Claude Console에서 충전해 주세요');
    fail(502, 'AI 정리 중 오류가 났어요: ' + msg);
  }
  const out = ((data.content || []).find((c) => c.type === 'tool_use') || {}).input;
  if (!out) fail(502, 'AI가 정리 결과를 돌려주지 않았어요. 다시 눌러 주세요');
  const parts = [`■ 상담 요약\n${(out.summary || '').trim()}`];
  if ((out.parent_requests || '').trim()) parts.push(`■ 학부모님 요청·걱정\n${out.parent_requests.trim()}`);
  if ((out.actions || '').trim()) parts.push(`■ 학원 조치·약속\n${out.actions.trim()}`);
  return {
    content: parts.join('\n\n'),
    follow_up: (out.follow_up || '').trim(),
    follow_up_date: isDate(out.follow_up_date) ? out.follow_up_date : '',
    kind: CONSULT_KINDS.includes(out.kind) ? out.kind : '전화 상담',
    subject: out.subject,
  };
});

async function mustOwnConsult(db, user, id) {
  const k = await q.first(db, 'SELECT * FROM consultations WHERE id = ?', id);
  if (!k) fail(404, '상담 기록을 찾을 수 없어요');
  if (user.role !== 'owner' && k.teacher_id !== user.id) fail(403, '내가 쓴 상담 기록만 고칠 수 있어요');
  return k;
}

route('PATCH', '/api/consultations/:id', async ({ db, user, body, params }) => {
  const k = await mustOwnConsult(db, user, Number(params.id));
  const v = {
    date: isDate(body.date) ? body.date : k.date,
    kind: CONSULT_KINDS.includes(body.kind) ? body.kind : k.kind,
    subject: SUBJECTS.includes(body.subject) || body.subject === '공통' ? body.subject : k.subject,
    content: 'content' in body ? need(body.content, '상담 내용') : k.content,
    follow_up: 'follow_up' in body ? clean(body.follow_up) : k.follow_up,
    follow_up_done: 'follow_up_done' in body ? (body.follow_up_done ? 1 : 0) : k.follow_up_done,
    follow_up_date: 'follow_up_date' in body ? (isDate(body.follow_up_date) ? body.follow_up_date : null) : k.follow_up_date,
    transcript: 'transcript' in body ? cleanTranscript(body.transcript) : k.transcript,
  };
  await q.run(db, 'UPDATE consultations SET date = ?, kind = ?, subject = ?, content = ?, follow_up = ?, follow_up_done = ?, follow_up_date = ?, transcript = ? WHERE id = ?', v.date, v.kind, v.subject, v.content, v.follow_up, v.follow_up_done, v.follow_up_date, v.transcript, k.id);
  return { ok: true };
});

route('DELETE', '/api/consultations/:id', async ({ db, user, params }) => {
  const k = await mustOwnConsult(db, user, Number(params.id));
  await q.run(db, 'DELETE FROM consultations WHERE id = ?', k.id);
  return { ok: true };
});

// ───────── 대시보드 ─────────

route('GET', '/api/dashboard', async ({ db, user }) => {
  const now = today();
  const settings = await getSettings(db);
  const sc = studentScope(user);

  const periods = await q.all(db, 'SELECT * FROM feedback_periods WHERE end_date >= ? ORDER BY start_date LIMIT 20', addDays(now, -30));
  const cards = [];
  for (const p of periods) {
    const c = await periodCounts(db, user, p);
    if (c.total === 0) continue;
    const card = periodCard(p, c.unsent, c.total, now);
    if (card.phase !== 'done') cards.push(card);
  }
  const order = { overdue: 0, open: 1, upcoming: 2 };
  cards.sort((a, b) => order[a.phase] - order[b.phase] || a.end_date.localeCompare(b.end_date));

  // 원장이 선생님마다 정해요: 재원생 수 보이기(프리랜서 보통 켬) / 숨기기(근로자 보통 끔)
  const hideCount = user.role !== 'owner' && !(await q.first(db, 'SELECT show_count FROM users WHERE id = ?', user.id)).show_count;
  const studentCount = await q.first(db, `SELECT COUNT(*) AS n FROM students s WHERE s.status = '재원' AND ${sc.sql}`, ...sc.params);
  const newThisMonth = await q.first(db, `SELECT COUNT(*) AS n FROM students s WHERE s.status = '재원' AND substr(s.created_at, 1, 7) = ? AND ${sc.sql}`, now.slice(0, 7), ...sc.params);

  const courseWhere = seesAll(user) ? '' : 'AND c.teacher_id = ?';
  const courseParams = seesAll(user) ? [] : [user.id];
  const bySubject = await q.all(db, `SELECT c.subject, COUNT(*) AS n FROM courses c WHERE c.active = 1 ${courseWhere} GROUP BY c.subject ORDER BY n DESC`, ...courseParams);

  const wd = weekdayOf(now);
  const todayCourses = await q.all(
    db,
    `SELECT c.id, c.name, c.subject, c.days, c.start_time, c.end_time, c.times, c.room, c.teacher_id, c.period_start, c.period_end, u.name AS teacher_name, u.photo_v AS teacher_photo_v,
      (SELECT COUNT(*) FROM attendance a WHERE a.course_id = c.id AND a.date = ?) AS checked_count,
      (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = c.id AND s.status = '재원') AS student_count
     FROM courses c LEFT JOIN users u ON u.id = c.teacher_id
     WHERE c.active = 1 ${courseWhere}
     ORDER BY c.start_time, c.name`,
    now,
    ...courseParams
  );

  const sc2 = studentScope(user, 'a.student_id');
  const alerts = await q.all(db, `SELECT a.status, COUNT(*) AS n FROM attendance a WHERE a.date = ? AND a.status != '출석' AND ${sc2.sql} GROUP BY a.status`, now, ...sc2.params);

  const sc3 = studentScope(user, 'k.student_id');
  const consultMonth = await q.first(db, `SELECT COUNT(*) AS n FROM consultations k WHERE substr(k.date, 1, 7) = ? AND ${sc3.sql}`, now.slice(0, 7), ...sc3.params);
  const consultPending = await q.first(db, `SELECT COUNT(*) AS n FROM consultations k WHERE k.follow_up IS NOT NULL AND k.follow_up != '' AND k.follow_up_done = 0 AND ${sc3.sql}`, ...sc3.params);
  const consultDue = await q.first(db, `SELECT COUNT(*) AS n FROM consultations k WHERE k.follow_up IS NOT NULL AND k.follow_up != '' AND k.follow_up_done = 0 AND k.follow_up_date IS NOT NULL AND k.follow_up_date <= ? AND ${sc3.sql}`, now, ...sc3.params);

  const risks = await computeRisks(db, user);
  const rset = remindSettings(settings);
  const missLogs = rset.on ? await missingLogs(db, { from: addDays(now, -6), to: now, startDate: rset.start_date, teacherId: seesAll(user) ? null : user.id, afterMin: Number(rset.after_min) || 0 }) : [];
  for (const m of missLogs) delete m.teacher_phone;

  return {
    missing_logs: missLogs.slice(0, 30),
    user: publicUser(user),
    academy_name: settings.academy_name,
    mottos: parseMottos(settings),
    today: now,
    weekday: wd,
    send_mode: settings.send_mode === 'real' ? 'real' : 'preview',
    periods: cards.slice(0, 6),
    stats: {
      students: hideCount ? null : studentCount.n,
      new_this_month: hideCount ? null : newThisMonth.n,
      count_hidden: hideCount,
      courses_by_subject: bySubject,
      today_courses: (await coursesOnDate(db, todayCourses, now)).map((c) => ({ ...c, online: ONLINE_RE.test(c.name || '') })),
      today_alerts: alerts,
      consult_month: consultMonth.n,
      consult_pending: consultPending.n,
      consult_due: consultDue.n,
      risk_high: risks.filter((r) => r.level === '높음').length,
      risk_total: risks.length,
    },
    risks: risks.slice(0, 5),
    course_count: user.role === 'owner' ? await courseCounts(db, settings) : null,
    staff_today: user.role === 'owner' ? await staffToday(db) : null,
    online_open: isManager(user) ? 0 : await (async () => { const cs = await onlineCourses(db, user); return cs.length ? (await onlineOpen(db, { courseIds: cs.map((c) => c.id) })).length : 0; })(),
    makeups: isManager(user) ? null : await (async () => {
      const own = user.role === 'owner', now = nowKST();
      const sc = own ? '' : 'AND (m.teacher_id = ? OR m.created_by = ?)';
      const sp = own ? [] : [user.id, user.id];
      const today_ = await q.all(db, `SELECT m.id, m.date, m.start_time, m.end_time, m.status, c.name AS course_name, u.name AS teacher_name, (SELECT COUNT(*) FROM makeup_students x WHERE x.makeup_id = m.id) AS n FROM makeups m LEFT JOIN courses c ON c.id = m.course_id LEFT JOIN users u ON u.id = m.teacher_id WHERE m.date = ? ${sc} ORDER BY m.start_time`, now.date, ...sp);
      const todo = await q.first(db, `SELECT COUNT(*) AS n FROM makeups m WHERE m.status = '예정' AND (m.date < ? OR (m.date = ? AND IFNULL(m.end_time, m.start_time) <= ?)) ${sc}`, now.date, now.date, now.time, ...sp);
      // 앞으로 7일 안 보강 (등록하면 바로 보여요)
      const soon = await q.all(db, `SELECT m.id, m.date, m.start_time, m.end_time, m.status, c.name AS course_name, u.name AS teacher_name, (SELECT COUNT(*) FROM makeup_students x WHERE x.makeup_id = m.id) AS n FROM makeups m LEFT JOIN courses c ON c.id = m.course_id LEFT JOIN users u ON u.id = m.teacher_id WHERE m.date > ? AND m.date <= ? AND m.status = '예정' ${sc} ORDER BY m.date, m.start_time LIMIT 12`, now.date, addDays(now.date, 7), ...sp);
      return { today: today_, todo: todo.n, soon };
    })(),
  };
});

// ───────── 설정 ─────────

route('GET', '/api/settings', async ({ db, env, user }) => {
  const s = await getSettings(db);
  const view = await viewOf(db, { role: 'teacher' });
  if (user.role !== 'owner') return { academy_name: s.academy_name, mottos: parseMottos(s), teacher_view: view };
  delete s.neis_key;
  return { ...s, mottos: parseMottos(s), teacher_view: view, teacher_view_labels: TEACHER_VIEW_LABELS, solapi_ready: solapiReady(env), kakao: kakaoConf(s), kakao_kinds: KAKAO_KINDS, discount_items: discountItems(s), extra_items: extraItems(s), book_suppliers: suppliersOf(s), log_remind: remindSettings(s), word_books: wordBooks(s) };
});

// 📒 교습비등 영수증 원부 (학원 보관용): 교육비 수납 기록으로 원할 때 출력해요
route('GET', '/api/receipts', async ({ db, query }) => {
  const from = isDate(query.from) ? query.from : today().slice(0, 7) + '-01';
  const to = isDate(query.to) ? query.to : today();
  const set = await getSettings(db);
  // 일련번호는 수납한 달 안에서 날짜 순서로 매겨요 (예: 2026-10-012)
  const rows = await q.all(db, `SELECT p.id, p.student_id, p.month, p.amount, p.paid_date, p.method, s.name, s.birth_date, s.grade,
      (SELECT COUNT(*) FROM payments p2 WHERE p2.kind = '교육비' AND p2.amount > 0 AND substr(p2.paid_date, 1, 7) = substr(p.paid_date, 1, 7) AND (p2.paid_date < p.paid_date OR (p2.paid_date = p.paid_date AND p2.id <= p.id))) AS seq
    FROM payments p JOIN students s ON s.id = p.student_id
    WHERE p.kind = '교육비' AND p.amount > 0 AND p.paid_date BETWEEN ? AND ? ORDER BY p.paid_date, p.id`, from, to);
  const sids = [...new Set(rows.map((r) => r.student_id))];
  const subs = sids.length ? await q.all(db, `SELECT student_id, subject, start_date, end_date FROM student_subjects WHERE student_id IN (${sids.map(() => '?').join(',')})`, ...sids) : [];
  const enr = sids.length ? await q.all(db, `SELECT DISTINCT e.student_id, c.subject FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE IFNULL(c.subject, '') != '' AND e.student_id IN (${sids.map(() => '?').join(',')})`, ...sids) : [];
  const level = (g) => (/^(초|유)/.test(g || '') ? '초등' : /^중/.test(g || '') ? '중등' : /^고/.test(g || '') ? '고등' : '');
  const out = rows.map((r) => {
    let sj = subs.filter((x) => x.student_id === r.student_id && (!x.start_date || x.start_date <= r.paid_date) && (!x.end_date || x.end_date >= r.paid_date)).map((x) => x.subject);
    if (!sj.length) sj = enr.filter((x) => x.student_id === r.student_id).map((x) => x.subject);
    const ym = /^\d{4}-\d{2}$/.test(r.month || '') ? r.month : r.paid_date.slice(0, 7);
    return { id: r.id, serial: `${r.paid_date.slice(0, 7)}-${String(r.seq).padStart(3, '0')}`, ym, name: r.name, birth: r.birth_date || '', subject: [level(r.grade), [...new Set(sj)].join('·')].filter(Boolean).join(' '), tuition: r.amount, other: 0, paid_date: r.paid_date, method: r.method || '' };
  });
  return { from, to, rows: out, regno: set.receipt_regno || '제751호', academy: set.academy_name || '', stamp: set.receipt_stamp || '' };
}, OWNER);

route('PUT', '/api/settings', async ({ db, env, body }) => {
  const set = [];
  if ('academy_name' in body) set.push(['academy_name', need(body.academy_name, '학원 이름')]);
  if ('receipt_regno' in body) set.push(['receipt_regno', clean(body.receipt_regno) || '제751호']);
  if ('receipt_stamp' in body) {
    const v = String(body.receipt_stamp || '');
    if (v && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v)) fail(400, '도장 사진을 읽지 못했어요');
    if (v.length > 400000) fail(400, '도장 사진이 너무 커요');
    set.push(['receipt_stamp', v]);
  }
  if ('mottos' in body) set.push(['mottos', JSON.stringify((body.mottos || []).map((m) => String(m).trim()).filter(Boolean).slice(0, 3))]);
  if ('tpl_attendance' in body) set.push(['tpl_attendance', need(body.tpl_attendance, '출결 문자 문구')]);
  if ('tpl_feedback' in body) set.push(['tpl_feedback', need(body.tpl_feedback, '피드백 문자 문구')]);
  if ('log_remind' in body) {
    const r = body.log_remind || {};
    const after = Math.max(0, Math.min(600, Math.trunc(Number(r.after_min) || 0)));
    set.push(['log_remind', JSON.stringify({ on: !!r.on, after_min: after, sms: false, at: /^\d{2}:\d{2}$/.test(r.at || '') ? r.at : '13:00', start_date: isDate(r.start_date) ? r.start_date : '' })]);
  }
  if ('tpl_log_remind' in body) set.push(['tpl_log_remind', need(body.tpl_log_remind, '일지 알림 문구')]);
  if ('word_pass_pct' in body) set.push(['word_pass_pct', String(Math.max(1, Math.min(100, Math.trunc(Number(body.word_pass_pct) || 90))))]);
  if ('word_books' in body) { set.push(['word_books', JSON.stringify((body.word_books || []).filter((b) => b && clean(b.name)).map(wordBook))]); set.push(['word_books_elem', '1'], ['word_books_elem4', '1'], ['word_books_clean2', '1']); }
  if ('tpl_word' in body) set.push(['tpl_word', need(body.tpl_word, '단어시험 문자 문구')]);
  if ('tpl_word_retest' in body) set.push(['tpl_word_retest', need(body.tpl_word_retest, '재시험 안내 문자 문구')]);
  if ('word_hw_text' in body) set.push(['word_hw_text', clean(body.word_hw_text) || WORD_HW_DEFAULT]);
  if ('tpl_makeup' in body) set.push(['tpl_makeup', need(body.tpl_makeup, '보강 안내 문자 문구')]);
  if ('tpl_report' in body) set.push(['tpl_report', need(body.tpl_report, '월간 보고서 문자 문구')]);
  if ('discount_items' in body) {
    const items = (body.discount_items || [])
      .map((x, i) => ({ id: clean(x.id) && !/^x/.test(clean(x.id)) ? clean(x.id) : `d${Date.now().toString(36)}${i}`, name: clean(x.name), amount: money(x.amount) }))
      .filter((x) => x.name);
    set.push(['discount_items', JSON.stringify(items)]);
  }
  if ('extra_items' in body) {
    const items = (body.extra_items || [])
      .map((x, i) => ({ id: /^x/.test(clean(x.id) || '') ? clean(x.id) : `x${Date.now().toString(36)}${i}`, name: clean(x.name), amount: money(x.amount) }))
      .filter((x) => x.name);
    set.push(['extra_items', JSON.stringify(items)]);
  }
  if ('book_suppliers' in body) set.push(['book_suppliers', JSON.stringify((body.book_suppliers || []).map(clean).filter(Boolean))]);
  if ('bank_account' in body) set.push(['bank_account', clean(body.bank_account) || '']);
  if ('bank_account_book' in body) set.push(['bank_account_book', clean(body.bank_account_book) || '']);
  if ('tpl_bill' in body) set.push(['tpl_bill', need(body.tpl_bill, '함께 청구 문구')]);
  if ('tpl_bill_tuition' in body) set.push(['tpl_bill_tuition', need(body.tpl_bill_tuition, '교육비 청구서 문구')]);
  if ('tpl_bill_book' in body) set.push(['tpl_bill_book', need(body.tpl_bill_book, '교재비 청구서 문구')]);
  if ('teacher_view' in body) {
    const tv = body.teacher_view || {};
    set.push(['teacher_view', JSON.stringify(Object.fromEntries(Object.keys(TEACHER_VIEW_LABELS).map((k) => [k, !!tv[k]])))]);
  }
  if (body.kakao && typeof body.kakao === 'object') {
    const k = body.kakao;
    const tpl = {};
    for (const d of KAKAO_KINDS) { const v = String((k.tpl || {})[d.key] || '').trim(); if (v) tpl[d.key] = v.slice(0, 80); }
    const pfid = String(k.pfid || '').trim().slice(0, 80);
    if (k.on && !pfid) fail(400, '알림톡을 켜려면 카카오 채널 ID(pfId)를 넣어 주세요');
    set.push(['kakao_on', k.on ? '1' : '0'], ['kakao_pfid', pfid], ['kakao_tpl', JSON.stringify(tpl)], ['kakao_tel', String(k.tel || '').replace(/[^\d-]/g, '').slice(0, 20)]);
  }
  if ('send_mode' in body) {
    const mode = body.send_mode === 'real' ? 'real' : 'preview';
    if (mode === 'real' && !solapiReady(env)) fail(400, '솔라피 키가 아직 등록되지 않아서 실제 발송으로 바꿀 수 없어요');
    set.push(['send_mode', mode]);
  }
  if (set.length) await db.batch(set.map(([k, v]) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(k, v)));
  return { ok: true };
}, OWNER);

// ───────── 📸 숙제 사진 (숙제 한 건마다 찍어 올리고 선생님이 앱에서 채점) ─────────
// ref: 'hw:<일지>:<번호>' 이번 숙제 한 건 · 'chk:<검사 기록>' 밀린 숙제 한 건 · 'word:<시험>' 단어 숙제 · 'hw:<일지>:all' 예전(숙제 전체)
const HWP_MAX = 4 * 1024 * 1024;      // 한 장 4MB까지 (앱에서 줄여서 보내요)
const HWP_PER_SUB = 8;                // 한 건에 8장까지
const HWP_KEEP_DAYS = 60;             // 사진은 60일 뒤 지워요 (채점 결과는 남아요)
const HWP_MARK = { '○': '다 했어요', '△': '조금 덜 했어요', '×': '안 했어요' };
// 학생이 받은 숙제 일지 (최근 14일)
async function studentHwLog(db, sid, logId) {
  const l = await q.first(db, `SELECT l.id, l.date, l.course_id, l.homework, l.homework_items, c.name AS course_name, n.hw_items AS my_items
    FROM class_logs l JOIN courses c ON c.id = l.course_id JOIN enrollments e ON e.course_id = c.id AND e.student_id = ?
    LEFT JOIN class_log_notes n ON n.log_id = l.id AND n.student_id = ?
    WHERE l.id = ? AND c.active = 1`, sid, sid, Number(logId));
  if (!l) fail(404, '숙제를 찾을 수 없어요');
  if (l.date < addDays(today(), -14)) fail(400, '2주가 지난 숙제는 사진을 낼 수 없어요');
  let items = [];
  if (l.my_items) { try { items = JSON.parse(l.my_items).map((t, idx) => ({ text: indivText(t), idx })); } catch {} }
  if (!items.length) items = hwItemsFor(l, sid);
  if (!items.length) fail(400, '이 수업에는 숙제가 없어요');
  return { ...l, items };
}
// ref 가 이 학생 숙제인지 확인하고 숙제 정보를 돌려줘요
// ───── 🧮 과제반 AI 채점: 선생님이 답지 사진을 올려 두면, 학생이 낸 숙제 사진을 Claude가 채점해요 ─────
const AK_MAX = 10;               // 과제 하나에 답지 10장(쪽)까지
const AI_STUDENT_TRIES = 3;      // 학생은 한 숙제에 3번까지 '채점 받기'
const akList = (t) => { try { const a = JSON.parse(t.ak_keys || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const aiParse = (v) => { if (!v) return null; try { return JSON.parse(v); } catch { return null; } };
// 학생에게는 정답을 보여 주지 않아요 (틀린 번호와 한마디만)
const aiStudent = (r) => (r ? { total: r.total, correct: r.correct, wrong: (r.items || []).filter((i) => i.ok === false).map((i) => i.no), unclear: (r.items || []).filter((i) => i.ok == null).map((i) => i.no), note: r.note_student || '', unreadable: !!r.unreadable, at: r.at } : null);
const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
route('GET', '/api/online/tasks/:id/answer-key', async ({ db, user, params }) => {
  const t = await onlineTaskMust(db, user, Number(params.id));
  return { items: akList(t).map((x, i) => ({ n: i, mime: x.mime })), ai_on: aiOn(t, ((await q.first(db, 'SELECT name FROM courses WHERE id = ?', t.course_id)) || {}).name) };
});
route('GET', '/api/online/tasks/:id/answer-key/:n', async ({ env, db, user, params }) => {
  const t = await onlineTaskMust(db, user, Number(params.id));
  const x = akList(t)[Number(params.n)];
  if (!x || !env.REC) fail(404, '답지가 없어요');
  const obj = await env.REC.get(x.key);
  if (!obj) fail(404, '답지가 없어요');
  return new Response(obj.body, { headers: { 'content-type': x.mime || 'image/jpeg', 'cache-control': 'private, no-cache' } });
});
// 답지 올리기: files = [{data:'data:image/jpeg;base64,...'}] (PDF도 돼요) · replace=true 면 있던 답지를 바꿔요
route('POST', '/api/online/tasks/:id/answer-key', async ({ env, db, user, params, body }) => {
  if (!env.REC) fail(503, '사진 저장소가 아직 준비되지 않았어요');
  const t = await onlineTaskMust(db, user, Number(params.id));
  let list = body.replace ? [] : akList(t);
  if (body.replace && akList(t).length) await env.REC.delete(akList(t).map((x) => x.key));
  for (const f of (Array.isArray(body.files) ? body.files : []).slice(0, AK_MAX)) {
    const m = String(f.data || '').match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) fail(400, '답지는 사진(jpg·png) 또는 PDF만 올릴 수 있어요');
    if (list.length >= AK_MAX) fail(400, `답지는 ${AK_MAX}장까지 올릴 수 있어요`);
    const buf = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
    if (buf.byteLength > 8 * 1024 * 1024) fail(400, '답지 파일이 너무 커요 (8MB까지)');
    const key = `ak/${t.id}/${Date.now()}-${list.length}.${m[1] === 'application/pdf' ? 'pdf' : 'jpg'}`;
    await env.REC.put(key, buf, { httpMetadata: { contentType: m[1] } });
    list.push({ key, mime: m[1] });
  }
  await q.run(db, 'UPDATE online_tasks SET ak_keys = ?, ai_grade = COALESCE(?, ai_grade) WHERE id = ?', list.length ? JSON.stringify(list) : null, body.ai == null ? null : body.ai ? 1 : 0, t.id);
  return { ok: true, n: list.length };
});
route('DELETE', '/api/online/tasks/:id/answer-key', async ({ env, db, user, params }) => {
  const t = await onlineTaskMust(db, user, Number(params.id));
  if (akList(t).length && env.REC) await env.REC.delete(akList(t).map((x) => x.key));
  await q.run(db, 'UPDATE online_tasks SET ak_keys = NULL WHERE id = ?', t.id);
  return { ok: true };
});
route('PUT', '/api/online/tasks/:id/ai', async ({ db, user, params, body }) => {
  const t = await onlineTaskMust(db, user, Number(params.id));
  await q.run(db, 'UPDATE online_tasks SET ai_grade = ? WHERE id = ?', body.on ? 1 : 0, t.id);
  return { ok: true };
});
// Claude에게 답지 + 학생 사진을 보내 채점해요
async function aiGradeSub(env, db, sub) {
  if (!env.ANTHROPIC_API_KEY) fail(400, 'AI 채점을 쓰려면 먼저 Cloudflare에 ANTHROPIC_API_KEY 를 넣어야 해요');
  if (!env.REC) fail(503, '사진 저장소가 아직 준비되지 않았어요');
  const t = await q.first(db, 'SELECT t.*, c.name AS course_name FROM online_tasks t JOIN courses c ON c.id = t.course_id WHERE t.id = ?', sub.check_id);
  if (!t) fail(404, '과제를 찾을 수 없어요');
  const photos = await q.all(db, 'SELECT * FROM hw_photos WHERE sub_id = ? AND deleted_at IS NULL ORDER BY id', sub.id);
  if (!photos.length) fail(400, '채점할 숙제 사진이 없어요');
  const content = [];
  const put = async (key, mime, label) => {
    const obj = await env.REC.get(key); if (!obj) return;
    const data = b64(await obj.arrayBuffer());
    content.push(mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: mime, data } } : { type: 'image', source: { type: 'base64', media_type: /^image\/(jpeg|png|webp)$/.test(mime || '') ? mime : 'image/jpeg', data } });
    content.push({ type: 'text', text: `↑ ${label}` });
  };
  const ak = akList(t);
  for (const [i, x] of ak.entries()) await put(x.key, x.mime, `답지 ${i + 1}`);
  for (const [i, p] of photos.entries()) await put(p.r2_key, p.mime, `학생 숙제 사진 ${i + 1}`);
  const st = await q.first(db, 'SELECT grade FROM students WHERE id = ?', sub.student_id);
  content.push({ type: 'text', text: `${st && st.grade ? st.grade + ' ' : ''}학생의 "${t.title}" 숙제(${t.course_name}) 사진입니다.
${ak.length ? '위의 답지와 비교해서' : '답지가 없으니 문제를 직접 정확히 풀어서'} 학생이 쓴 답을 문제마다 채점해 주세요.
- 학생이 연필로 쓴 답을 그대로 읽고, 답지${ak.length ? '' : '(직접 푼 답)'}와 같으면 맞음이에요. 단위·표기만 다른 경우(예: 0.5와 1/2이 같은 값이고 문제에서 형식을 정하지 않았을 때)는 맞음.
- 답을 안 썼거나 지운 자국만 있으면 틀림, 글씨를 정말 알아볼 수 없으면 ok를 null로.
- 숙제 사진에 이미 선생님 채점 표시(○, /)가 있어도 무시하고 새로 채점해요.
- 사진이 이 숙제와 상관없거나 너무 흐려서 채점이 안 되면 unreadable을 true로.
반드시 아래 JSON 한 개만 답하세요 (설명 문장 없이):
{"total":20,"correct":18,"unreadable":false,"items":[{"no":"1","student":"학생 답","answer":"정답","ok":true}],"note_student":"초등학생에게 하는 따뜻한 한두 문장 (틀린 문제를 다시 풀어 보라는 말, 정답은 쓰지 말 것)","note_teacher":"선생님께: 자주 틀린 유형·실수 습관 한두 줄"}
no는 교재에 적힌 문제 번호를 그대로 (쪽이 여러 개면 "12쪽-3"처럼).` });
  let res;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(180000),
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 8000, messages: [{ role: 'user', content }] }) });
  } catch (e) { fail(502, `AI 연결 오류: ${e.message}`); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) fail(502, `AI 오류: ${(j.error && j.error.message) || res.status}`);
  const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  let out;
  try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { fail(502, 'AI 답을 읽지 못했어요. 한 번 더 눌러 주세요'); }
  const items = (Array.isArray(out.items) ? out.items : []).slice(0, 300).map((i) => ({ no: String(i.no ?? '').slice(0, 20), student: String(i.student ?? '').slice(0, 40), answer: String(i.answer ?? '').slice(0, 40), ok: i.ok === true ? true : i.ok === false ? false : null }));
  const r = { total: items.length || Number(out.total) || 0, correct: items.filter((i) => i.ok === true).length, unreadable: !!out.unreadable, items, note_student: String(out.note_student || '').slice(0, 300), note_teacher: String(out.note_teacher || '').slice(0, 400), with_key: ak.length > 0, photos: photos.length, at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') };
  await q.run(db, `UPDATE hwi_subs SET ai_result = ?, ai_at = datetime('now') WHERE id = ?`, JSON.stringify(r), sub.id);
  return r;
}
// 학생: 🤖 채점 받기 (한 숙제에 3번까지)
route('POST', '/api/student/hw-ai', async ({ env, db, user, query }) => {
  const sid = user.student_id;
  const info = await hwRefInfo(db, sid, query.ref);
  if (info.kind !== 'on') fail(400, '이 숙제는 AI 채점이 없어요');
  const t = await q.first(db, 'SELECT t.*, c.name AS course_name FROM online_tasks t JOIN courses c ON c.id = t.course_id WHERE t.id = ?', info.online_task_id);
  if (!aiOn(t)) fail(400, '이 숙제는 선생님이 직접 채점해요');
  const sub = await q.first(db, 'SELECT * FROM hwi_subs WHERE ref = ? AND student_id = ?', query.ref, sid);
  if (!sub) fail(400, '먼저 숙제 사진을 올려 주세요');
  if (sub.status) fail(400, '선생님이 이미 확인한 숙제예요');
  if ((sub.ai_tries || 0) >= AI_STUDENT_TRIES) fail(400, `채점 받기는 한 숙제에 ${AI_STUDENT_TRIES}번까지예요. 선생님이 확인해 주실 거예요`);
  if (!env.ANTHROPIC_API_KEY) fail(400, 'AI 채점이 아직 준비되지 않았어요. 선생님께 말씀해 주세요');
  await q.run(db, 'UPDATE hwi_subs SET ai_tries = IFNULL(ai_tries, 0) + 1 WHERE id = ?', sub.id);
  let r;
  try { r = await aiGradeSub(env, db, sub); } catch (e) { await q.run(db, 'UPDATE hwi_subs SET ai_tries = MAX(0, IFNULL(ai_tries, 1) - 1) WHERE id = ?', sub.id); throw e; } // 오류 난 건 횟수에서 빼요
  return { ok: true, result: aiStudent(r), tries_left: AI_STUDENT_TRIES - (sub.ai_tries || 0) - 1 };
}, { roles: ['student'] });
// 선생님: 🤖 AI 채점 (몇 번이든)
route('POST', '/api/hwi/:id/ai', async ({ env, db, user, params }) => {
  const sub = await q.first(db, `SELECT * FROM hwi_subs WHERE id = ? AND kind = 'on'`, Number(params.id));
  if (!sub) fail(404, '제출한 숙제를 찾을 수 없어요');
  await mustSeeCourse(db, user, sub.course_id);
  return { ok: true, result: await aiGradeSub(env, db, sub) };
});
async function hwRefInfo(db, sid, ref) {
  const mo = String(ref || '').match(/^on:(\d+)$/);
  if (mo) {
    const t = await q.first(db, `SELECT t.*, c.name AS course_name FROM online_tasks t JOIN courses c ON c.id = t.course_id WHERE t.id = ?`, Number(mo[1]));
    if (!t || !taskFor(t, sid) || t.assigned_date > today() || !onlineVisible(t, leddiAuto(await getSettings(db)))) fail(404, '숙제를 찾을 수 없어요');
    const en = await q.first(db, 'SELECT 1 AS ok FROM enrollments WHERE course_id = ? AND student_id = ?', t.course_id, sid);
    if (!en) fail(404, '숙제를 찾을 수 없어요');
    const ck = await q.first(db, 'SELECT status, done_late_at FROM online_checks WHERE task_id = ? AND student_id = ?', t.id, sid);
    return { ref, kind: 'on', course_id: t.course_id, course_name: t.course_name, online_task_id: t.id, item_text: t.title, date: t.assigned_date, done: !!(ck && (ck.status === '○' || ck.done_late_at)) };
  }
  const m = String(ref || '').match(/^(hw):(\d+):(\d+|all)$|^(chk):(\d+)$|^(word):(\d+)$/);
  if (!m) fail(400, '어떤 숙제인지 알 수 없어요');
  if (m[1]) {
    const l = await studentHwLog(db, sid, m[2]);
    if (m[3] === 'all') return { ref, kind: 'hw', course_id: l.course_id, course_name: l.course_name, log_id: l.id, item_idx: -1, item_text: l.items.map((x) => x.text).join(' / '), date: l.date };
    const it = l.items.find((x) => x.idx === Number(m[3]));
    if (!it) fail(404, '숙제를 찾을 수 없어요');
    return { ref, kind: 'hw', course_id: l.course_id, course_name: l.course_name, log_id: l.id, item_idx: it.idx, item_text: it.text, date: l.date };
  }
  if (m[4]) {
    const h2 = await q.first(db, `SELECT h.*, c.name AS course_name, l.date AS src_date FROM hw_checks h JOIN courses c ON c.id = h.course_id JOIN class_logs l ON l.id = h.src_log_id WHERE h.id = ? AND h.student_id = ?`, Number(m[5]), sid);
    if (!h2) fail(404, '숙제를 찾을 수 없어요');
    return { ref, kind: 'chk', course_id: h2.course_id, course_name: h2.course_name, log_id: h2.src_log_id, item_idx: h2.item_idx, check_id: h2.id, item_text: h2.item_text, date: h2.src_date, done: !!h2.done_at };
  }
  const w = await q.first(db, `SELECT w.*, c.name AS course_name FROM word_tests w LEFT JOIN courses c ON c.id = w.course_id WHERE w.id = ? AND w.student_id = ?`, Number(m[7]), sid);
  if (!w || w.score >= w.total) fail(404, '단어 숙제를 찾을 수 없어요');
  const st = await q.first(db, 'SELECT grade FROM students WHERE id = ?', sid);
  if (!wordHwElem(st && st.grade, w.course_name)) fail(404, '단어 숙제를 찾을 수 없어요');
  return { ref, kind: 'word', course_id: w.course_id, course_name: w.course_name, word_test_id: w.id, item_text: wordHwText(w, await getSettings(db), isElemGrade(st && st.grade) || isElemCourseName(w.course_name)), date: w.date };
}
const hwpPhotos = (db, subIds) => (subIds.length ? q.all(db, `SELECT id, sub_id, created_at, marked_at FROM hw_photos WHERE deleted_at IS NULL AND sub_id IN (${subIds.map(() => '?').join(',')}) ORDER BY id`, ...subIds) : Promise.resolve([]));

route('POST', '/api/student/hw-photos', async ({ env, db, user, request, query }) => {
  if (!env.REC) fail(503, '사진 저장소가 아직 준비되지 않았어요. 선생님께 말씀해 주세요');
  const sid = user.student_id;
  const ref = query.ref || (query.log_id ? `hw:${Number(query.log_id)}:all` : '');
  const info = await hwRefInfo(db, sid, ref);
  if (info.done) fail(400, '이미 해 온 숙제예요');
  const mime = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) fail(400, '사진 파일만 낼 수 있어요');
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) fail(400, '사진이 비어 있어요');
  if (buf.byteLength > HWP_MAX) fail(400, '사진이 너무 커요');
  await q.run(db, `INSERT INTO hwi_subs (ref, kind, course_id, student_id, log_id, item_idx, check_id, word_test_id, item_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (ref, student_id) DO NOTHING`,
    ref, info.kind, info.course_id || null, sid, info.log_id || null, info.item_idx ?? null, info.check_id || info.online_task_id || null, info.word_test_id || null, info.item_text);
  const sub = await q.first(db, 'SELECT * FROM hwi_subs WHERE ref = ? AND student_id = ?', ref, sid);
  if (sub.status === '○') fail(400, '선생님이 이미 "다 했어요"로 채점한 숙제예요');
  const n = await q.first(db, 'SELECT COUNT(*) AS n FROM hw_photos WHERE sub_id = ? AND deleted_at IS NULL', sub.id);
  if (n.n >= HWP_PER_SUB) fail(400, `사진은 한 숙제에 ${HWP_PER_SUB}장까지 낼 수 있어요`);
  const key = `hwp/${info.course_id || 0}/${sid}/${sub.id}-${Date.now()}.${mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'}`;
  await env.REC.put(key, buf, { httpMetadata: { contentType: mime } });
  const r = await q.run(db, 'INSERT INTO hw_photos (sub_id, r2_key, mime, size) VALUES (?, ?, ?, ?)', sub.id, key, mime, buf.byteLength);
  // 덜 함·안 함으로 채점된 걸 다시 내면 다시 채점 대기로 돌아가요
  await q.run(db, `UPDATE hwi_subs SET submitted_at = datetime('now'), item_text = ?, ai_result = NULL, status = CASE WHEN status IN ('△', '×') THEN NULL ELSE status END WHERE id = ?`, info.item_text, sub.id);
  const c = info.course_id ? await q.first(db, 'SELECT teacher_id FROM courses WHERE id = ?', info.course_id) : null;
  const stn = await q.first(db, 'SELECT name FROM students WHERE id = ?', sid);
  await notifySafe(env, db, [c && c.teacher_id], { title: `📸 ${stn ? stn.name : ''} 숙제 사진`, body: `${info.course_name || ''} · ${String(info.item_text || '').slice(0, 60)}`, url: `/app#/hwphotos?sub=${sub.id}`, dedupe: `hwp|${sub.id}|${today()}` });
  return { ok: true, id: r.meta.last_row_id, sub_id: sub.id };
}, { roles: ['student'] });

route('DELETE', '/api/student/hw-photos/:id', async ({ env, db, user, params }) => {
  const p = await q.first(db, `SELECT p.*, s.status, s.student_id FROM hw_photos p JOIN hwi_subs s ON s.id = p.sub_id WHERE p.id = ? AND p.deleted_at IS NULL`, Number(params.id));
  if (!p || p.student_id !== user.student_id) fail(404, '사진을 찾을 수 없어요');
  if (p.status) fail(400, '채점이 끝난 숙제는 사진을 지울 수 없어요');
  if (env.REC) await env.REC.delete(p.r2_key);
  await q.run(db, `UPDATE hw_photos SET deleted_at = datetime('now') WHERE id = ?`, p.id);
  return { ok: true };
}, { roles: ['student'] });

async function hwpImage(env, p, orig = false) {
  if (!p || p.deleted_at) fail(404, '사진이 없어요 (60일이 지나 지워졌을 수 있어요)');
  if (!env.REC) fail(503, '사진 저장소가 아직 준비되지 않았어요');
  // 선생님이 전자펜으로 채점한 사진이 있으면 그걸 보여 줘요 (orig=1 이면 원본)
  if (p.marked_key && !orig) {
    const mk = await env.REC.get(p.marked_key);
    if (mk) return new Response(mk.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-cache' } });
  }
  const obj = await env.REC.get(p.r2_key);
  if (!obj) fail(404, '사진이 없어요');
  return new Response(obj.body, { headers: { 'content-type': p.mime || 'image/jpeg', 'cache-control': 'private, no-cache' } });
}
route('GET', '/api/student/hw-photos/:id', async ({ env, db, user, params }) => {
  const p = await q.first(db, `SELECT p.* FROM hw_photos p JOIN hwi_subs s ON s.id = p.sub_id WHERE p.id = ? AND s.student_id = ?`, Number(params.id), user.student_id);
  return hwpImage(env, p);
}, { roles: ['student'] });
route('GET', '/api/hw-photos/:id', async ({ env, db, user, params, query }) => {
  const p = await q.first(db, `SELECT p.*, s.course_id, s.student_id FROM hw_photos p JOIN hwi_subs s ON s.id = p.sub_id WHERE p.id = ?`, Number(params.id));
  if (p) { if (p.course_id) await mustSeeCourse(db, user, p.course_id); else await mustSeeStudent(db, user, p.student_id); }
  return hwpImage(env, p, query.orig === '1');
});
// ↻ 사진 돌리기: 앱에서 90도 돌린 사진을 받아 원본(과 채점본)을 바꿔 저장해요
const jpegOf = (data) => {
  const m = String(data || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) fail(400, '돌린 사진을 읽지 못했어요');
  const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  if (bin.byteLength > HWP_MAX) fail(400, '사진이 너무 커요');
  return bin;
};
async function hwpRotateSave(env, db, p, body) {
  if (!env.REC) fail(503, '사진 저장소가 아직 준비되지 않았어요');
  const orig = jpegOf(body.orig);
  const marked = p.marked_key && body.marked ? jpegOf(body.marked) : null;
  const key = p.r2_key.replace(/(-r\d+)?\.[a-z]+$/, '') + `-r${Date.now()}.jpg`;
  await env.REC.put(key, orig, { httpMetadata: { contentType: 'image/jpeg' } });
  if (marked) await env.REC.put(p.marked_key, marked, { httpMetadata: { contentType: 'image/jpeg' } });
  await q.run(db, 'UPDATE hw_photos SET r2_key = ?, mime = ?, size = ? WHERE id = ?', key, 'image/jpeg', orig.byteLength, p.id);
  if (key !== p.r2_key) await env.REC.delete(p.r2_key);
  return { ok: true };
}
route('PUT', '/api/hw-photos/:id/rotate', async ({ env, db, user, params, body }) => {
  const p = await q.first(db, `SELECT p.*, s.course_id, s.student_id FROM hw_photos p JOIN hwi_subs s ON s.id = p.sub_id WHERE p.id = ? AND p.deleted_at IS NULL`, Number(params.id));
  if (!p) fail(404, '사진을 찾을 수 없어요');
  if (p.course_id) await mustSeeCourse(db, user, p.course_id); else await mustSeeStudent(db, user, p.student_id);
  return hwpRotateSave(env, db, p, body);
});
route('PUT', '/api/student/hw-photos/:id/rotate', async ({ env, db, user, params, body }) => {
  const p = await q.first(db, `SELECT p.*, s.status, s.student_id FROM hw_photos p JOIN hwi_subs s ON s.id = p.sub_id WHERE p.id = ? AND p.deleted_at IS NULL`, Number(params.id));
  if (!p || p.student_id !== user.student_id) fail(404, '사진을 찾을 수 없어요');
  if (p.status || p.marked_key) fail(400, '선생님이 채점한 사진은 돌릴 수 없어요');
  return hwpRotateSave(env, db, p, { orig: body.orig });
}, { roles: ['student'] });
// ✏️ 전자펜 채점: 사진 위에 그린 그림을 저장해요 (원본은 그대로 두고 채점본을 따로)
route('PUT', '/api/hw-photos/:id/marked', async ({ env, db, user, params, body }) => {
  const p = await q.first(db, `SELECT p.*, s.course_id, s.student_id FROM hw_photos p JOIN hwi_subs s ON s.id = p.sub_id WHERE p.id = ? AND p.deleted_at IS NULL`, Number(params.id));
  if (!p) fail(404, '사진을 찾을 수 없어요');
  if (p.course_id) await mustSeeCourse(db, user, p.course_id); else await mustSeeStudent(db, user, p.student_id);
  if (!env.REC) fail(503, '사진 저장소가 아직 준비되지 않았어요');
  if (body.clear) {
    if (p.marked_key) await env.REC.delete(p.marked_key);
    await q.run(db, 'UPDATE hw_photos SET marked_key = NULL, marked_at = NULL, marked_by = NULL WHERE id = ?', p.id);
    return { ok: true };
  }
  const m = String(body.data || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) fail(400, '채점 그림을 읽지 못했어요');
  const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  if (bin.byteLength > HWP_MAX) fail(400, '그림이 너무 커요');
  const key = p.r2_key.replace(/\.[a-z]+$/, '') + '-marked.jpg';
  await env.REC.put(key, bin, { httpMetadata: { contentType: 'image/jpeg' } });
  await q.run(db, `UPDATE hw_photos SET marked_key = ?, marked_at = datetime('now'), marked_by = ? WHERE id = ?`, key, user.id, p.id);
  return { ok: true };
});

// 선생님: 낸 숙제 사진 목록 (채점 전 먼저) · 한 줄 = 숙제 한 건
route('GET', '/api/hw-subs', async ({ db, user, query }) => {
  const mine = !seesAll(user);
  const state = query.state === 'done' ? 'done' : query.state === 'all' ? 'all' : 'todo';
  const cid = Number(query.course_id) || null;
  const rows = await q.all(db, `SELECT s.*, st.name AS student_name, st.grade, st.photo_v AS student_photo_v, c.name AS course_name, l.date AS log_date, w.date AS word_date, u.name AS checker_name,
      (SELECT COUNT(*) FROM hw_photos p WHERE p.sub_id = s.id AND p.deleted_at IS NULL) AS photos
    FROM hwi_subs s JOIN students st ON st.id = s.student_id LEFT JOIN courses c ON c.id = s.course_id LEFT JOIN class_logs l ON l.id = s.log_id LEFT JOIN word_tests w ON w.id = s.word_test_id LEFT JOIN users u ON u.id = s.checked_by
    WHERE s.submitted_at >= datetime('now', '-60 days') ${state === 'todo' ? 'AND s.status IS NULL' : state === 'done' ? 'AND s.status IS NOT NULL' : ''}
      ${mine ? 'AND c.teacher_id = ?' : ''} ${cid ? 'AND s.course_id = ?' : ''}
    ORDER BY ${state === 'todo' ? 's.submitted_at' : 'IFNULL(s.checked_at, s.submitted_at) DESC'} LIMIT 300`,
    ...(mine ? [user.id] : []), ...(cid ? [cid] : []));
  const list = rows.filter((r) => r.photos > 0 || r.status);
  const photos = await hwpPhotos(db, list.map((r) => r.id));
  const courses = await q.all(db, `SELECT id, name FROM courses WHERE active = 1 ${mine ? 'AND teacher_id = ?' : ''} ORDER BY name`, ...(mine ? [user.id] : []));
  const todo = await q.first(db, `SELECT COUNT(*) AS n FROM hwi_subs s LEFT JOIN courses c ON c.id = s.course_id WHERE s.status IS NULL AND EXISTS (SELECT 1 FROM hw_photos p WHERE p.sub_id = s.id AND p.deleted_at IS NULL) ${mine ? 'AND c.teacher_id = ?' : ''}`, ...(mine ? [user.id] : []));
  const KIND = { hw: '숙제', chk: '밀린 숙제', word: '단어 숙제', on: 'LEDDI 과제' };
  return {
    today: today(), todo: todo.n, courses, keep_days: HWP_KEEP_DAYS,
    subs: list.map((r) => ({ id: r.id, ref: r.ref, kind: r.kind, kind_label: KIND[r.kind] || '숙제', log_id: r.log_id, course_id: r.course_id, course_name: r.course_name, student_id: r.student_id, student_name: r.student_name, grade: r.grade, student_photo_v: r.student_photo_v,
      log_date: r.log_date || r.word_date, items: [r.item_text || '숙제'], item_text: r.item_text, submitted_at: r.submitted_at, status: r.status, score: r.score, comment: r.comment, checked_at: r.checked_at, checker_name: r.checker_name,
      photos: photos.filter((p) => p.sub_id === r.id).map((p) => p.id), marked: photos.filter((p) => p.sub_id === r.id && p.marked_at).map((p) => p.id) })),
  };
});

// 채점: ○ 다 함 / △ 덜 함 / × 안 함 + 점수·한마디 → 숙제 검사 기록에도 그 건만 들어가요
route('PUT', '/api/hw-subs/:id', async ({ env, db, user, body, params }) => {
  const sub = await q.first(db, 'SELECT * FROM hwi_subs WHERE id = ?', Number(params.id));
  if (!sub) fail(404, '낸 숙제를 찾을 수 없어요');
  if (sub.course_id) await mustSeeCourse(db, user, sub.course_id); else await mustSeeStudent(db, user, sub.student_id);
  if (body.status === null || body.status === '') {
    await q.run(db, 'UPDATE hwi_subs SET status = NULL, score = NULL, comment = NULL, checked_by = NULL, checked_at = NULL WHERE id = ?', sub.id);
    return { ok: true };
  }
  if (!HWS.includes(body.status)) fail(400, '○ / △ / × 중에서 골라 주세요');
  const score = clean(body.score); if (score && score.length > 20) fail(400, '점수는 짧게 적어 주세요 (예: 18/20, 90점, A)');
  const comment = clean(body.comment); if (comment && comment.length > 500) fail(400, '한마디는 500자까지예요');
  await q.run(db, `UPDATE hwi_subs SET status = ?, score = ?, comment = ?, checked_by = ?, checked_at = datetime('now') WHERE id = ?`, body.status, score, comment, user.id, sub.id);
  if (body.to_checks !== false) {
    if (sub.kind === 'hw' && sub.log_id) {
      const l = await q.first(db, 'SELECT * FROM class_logs WHERE id = ?', sub.log_id);
      let items = [];
      const n = await q.first(db, 'SELECT hw_items FROM class_log_notes WHERE log_id = ? AND student_id = ?', sub.log_id, sub.student_id);
      if (n && n.hw_items) { try { items = JSON.parse(n.hw_items).map((t, idx) => ({ text: indivText(t), idx })); } catch {} }
      if (!items.length && l) items = hwItemsFor(l, sub.student_id);
      if (sub.item_idx >= 0) items = items.filter((x) => x.idx === sub.item_idx);
      if (l && items.length) {
        const next = await q.first(db, `SELECT date FROM class_logs WHERE course_id = ? AND date > ? ORDER BY date LIMIT 1`, sub.course_id, l.date);
        const date = next ? next.date : today() > l.date ? today() : addDays(l.date, 1);
        await db.batch(items.map(({ text: t, idx: i }) => db.prepare(`INSERT INTO hw_checks (src_log_id, item_idx, item_text, course_id, student_id, check_date, status, checked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (src_log_id, item_idx, student_id) DO UPDATE SET status = excluded.status, checked_by = excluded.checked_by, checked_at = datetime('now'),
              done_at = CASE WHEN excluded.status = '○' THEN NULL ELSE hw_checks.done_at END, done_by = CASE WHEN excluded.status = '○' THEN NULL ELSE hw_checks.done_by END`)
          .bind(l.id, i, t, sub.course_id, sub.student_id, date, body.status, user.id)));
        await deriveHw(db, sub.course_id, date);
      }
    } else if (sub.kind === 'chk' && sub.check_id) {
      // 밀린 숙제: 다 했으면 "늦게 해 옴"으로 빠져요
      const c = await q.first(db, 'SELECT * FROM hw_checks WHERE id = ?', sub.check_id);
      if (c) {
        if (body.status === '○') await q.run(db, `UPDATE hw_checks SET done_at = datetime('now'), done_by = ?, done_memo = ? WHERE id = ?`, user.id, '사진으로 확인', c.id);
        else await q.run(db, `UPDATE hw_checks SET done_at = NULL, done_by = NULL WHERE id = ? AND done_memo = '사진으로 확인'`, c.id);
        await deriveHw(db, c.course_id, c.check_date);
      }
    } else if (sub.kind === 'on' && sub.check_id) {
      // LEDDI 과제: 사진 채점 결과가 과제 체크(○△×)로 들어가요
      await q.run(db, `INSERT INTO online_checks (task_id, student_id, status, memo, checked_by) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (task_id, student_id) DO UPDATE SET status = excluded.status, memo = IFNULL(excluded.memo, online_checks.memo), checked_by = excluded.checked_by, checked_at = datetime('now'), done_late_at = CASE WHEN excluded.status = '○' THEN NULL ELSE online_checks.done_late_at END`,
        sub.check_id, sub.student_id, body.status, comment ? comment.slice(0, 300) : null, user.id);
    } else if (sub.kind === 'word' && sub.word_test_id) {
      await q.run(db, `UPDATE word_tests SET hw_status = ?, hw_at = datetime('now'), hw_by = ? WHERE id = ?`, body.status === '○' ? '○' : '×', user.id, sub.word_test_id);
    }
  }
  await notifySafe(env, db, await studentUserIds(db, [sub.student_id]), { title: `📸 숙제 채점 · ${HWP_MARK[body.status]}`, body: `${String(sub.item_text || '').slice(0, 60)}${score ? ` · ${score}` : ''}${comment ? ` · ${comment.slice(0, 60)}` : ''}`, url: '/study', dedupe: `hwpc|${sub.id}|${body.status}|${score || ''}|${Date.now() >> 16}` });
  return { ok: true };
});

async function runHwPhotoCleanup(env) {
  if (!env.REC) return { deleted: 0 };
  const db = env.DB;
  await ensureSchema(db);
  const old = await q.all(db, `SELECT id, r2_key, marked_key FROM hw_photos WHERE deleted_at IS NULL AND created_at < datetime('now', ?) LIMIT 200`, `-${HWP_KEEP_DAYS} days`);
  if (!old.length) return { deleted: 0 };
  await env.REC.delete(old.flatMap((o) => [o.r2_key, o.marked_key].filter(Boolean)));
  await db.batch(old.map((o) => db.prepare(`UPDATE hw_photos SET deleted_at = datetime('now') WHERE id = ?`).bind(o.id)));
  return { deleted: old.length };
}

// ───────── 영주 학교 정보 (학사일정·수행평가 메모) ─────────
// 학교 기본 정보는 나이스(NEIS) 학교기본정보로 주소가 '경상북도 영주시'인 학교만 확인해 넣었어요 (2026-12-03).
const NEIS_OFFICE = 'R10'; // 경상북도교육청
const SCHOOL_SEED = [
  ['8811067', '영주가흥초등학교', '영주가흥초', '초', '경상북도 영주시 대동로70번길 8-9', '054-630-0606', 'http://school.gyo6.net/yjgh', '가흥초'],
  ['8811043', '영주남부초등학교', '영주남부초', '초', '경상북도 영주시 대학로71번길 19', '054-632-3205', 'http://school.gyo6.net/yjnambu', '남부초'],
  ['8811044', '영주동부초등학교', '영주동부초', '초', '경상북도 영주시 남간로25번길 46', '054-638-4234', 'http://school.gyo6.net/yjdb', '동부초'],
  ['8811046', '영주중앙초등학교', '영주중앙초', '초', '경상북도 영주시 중앙로 126', '054-638-9438', 'https://school.gyo6.net/yjjae', '중앙초'],
  ['8811035', '남산초등학교', '영주남산초', '초', '경상북도 영주시 구성로 257', '054-632-8883', 'https://school.gyo6.net/yjnamsan', '남산초,영주남산초등학교'],
  ['8811042', '영일초등학교', '영주영일초', '초', '경상북도 영주시 영주로147번길 17', '054-638-9891', 'https://school.gyo6.net/yeongil', '영일초,영주영일초등학교'],
  ['8811057', '영주여자중학교', '영주여중', '중', '경상북도 영주시 신재로 14', '054-639-2700', 'https://school.gyo6.net/ygm', ''],
  ['8811063', '영광여자중학교', '영광여중', '중', '경상북도 영주시 두서길 120', '054-634-1621', 'https://school.gyo6.net/yeongju-ykg', ''],
  ['8811062', '동산여자중학교', '동산여중', '중', '경상북도 영주시 영봉로 49', '054-630-7620', 'http://school.gyo6.net/yjds', ''],
  ['8811058', '영주중학교', '영주중', '중', '경상북도 영주시 남간로 29', '054-700-0546', 'https://school.gyo6.net/yeongju-m', ''],
  ['8811061', '대영중학교', '대영중', '중', '경상북도 영주시 구성로150번길 45', '054-630-7702', 'https://school.gyo6.net/dy', ''],
  ['8811064', '영광중학교', '영광중', '중', '경상북도 영주시 광복로 17', '054-630-3100', 'http://school.gyo6.net/yeonggwang', ''],
  ['8750118', '영주여자고등학교', '영주여고', '고', '경상북도 영주시 명륜길 58', '', 'https://school.gyo6.net/yeongju-girl', ''],
  ['8750189', '영광여자고등학교', '영광여고', '고', '경상북도 영주시 숫골길23번길 39', '054-634-5303', 'https://school.gyo6.net/yg', ''],
  ['8750456', '영주제일고등학교', '영주제일고', '고', '경상북도 영주시 신재로 36', '054-639-4520', 'https://school.gyo6.net/yeongjujeil', '제일고'],
  ['8750188', '영광고등학교', '영광고', '고', '경상북도 영주시 의상로 62', '054-633-6613', 'http://school.gyo6.net/yeong-gwang', ''],
  ['8750161', '대영고등학교', '대영고', '고', '경상북도 영주시 구성로150번길 45', '054-630-7803', 'https://school.gyo6.net/daeyoung', ''],
];
const ALIMI_SEED = { '8811044': 'https://www.schoolinfo.go.kr/ei/ss/Pneiss_b01_s0.do?HG_CD=R100002690' };
let schoolsSeeded = false;
async function seedSchools(db) {
  if (schoolsSeeded) return;
  const n = await q.first(db, 'SELECT COUNT(*) AS n FROM schools');
  if (!n.n) {
    await db.batch(SCHOOL_SEED.map((r, i) => db.prepare(`INSERT OR IGNORE INTO schools (code, name, short, level, address, phone, homepage, aliases, alimi, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(r[0], r[1], r[2], r[3], r[4], r[5] || null, r[6], r[7] || null, ALIMI_SEED[r[0]] || null, i + 1)));
  }
  schoolsSeeded = true;
}
const normSchool = (s) => String(s || '').replace(/\s+/g, '');
function schoolNames(sc) {
  const out = new Set([sc.name, sc.short, ...String(sc.aliases || '').split(',')].map(normSchool).filter(Boolean));
  // '영주여자고등학교' → '영주여고' 같이 흔히 쓰는 줄임말도 맞춰 봐요
  const n = normSchool(sc.name);
  out.add(n.replace(/여자중학교$/, '여중').replace(/여자고등학교$/, '여고').replace(/초등학교$/, '초').replace(/중학교$/, '중').replace(/고등학교$/, '고'));
  return out;
}
function schoolOfStudent(schools, raw) {
  const s = normSchool(raw);
  if (!s) return null;
  return schools.find((sc) => schoolNames(sc).has(s)) || null;
}

// 학사일정 종류 나누기
function eventKind(name, dayType) {
  const n = String(name || '');
  if (/방학식|여름방학|겨울방학|봄방학|학년말방학|방학/.test(n)) return '방학';
  if (/개학/.test(n)) return '개학';
  if (/지필|정기고사|정기시험|중간고사|기말고사|고사|학력평가|모의평가|모의고사|진단평가|수능|시험/.test(n) && !/수행/.test(n)) return '시험';
  if (/졸업/.test(n)) return '졸업';
  if (/입학/.test(n)) return '입학';
  if (/재량휴업|학교장재량|휴업/.test(n) && !/토요휴업/.test(n)) return '휴업';
  if (/수행평가/.test(n)) return '수행';
  if (dayType === '공휴일') return '공휴일';
  return '기타';
}
const SKIP_EVENT = /^토요휴업일$|^금요일 수업 실시$/;
function neisGrades(r) {
  const keys = ['ONE', 'TW', 'THREE', 'FR', 'FIV', 'SIX'];
  return keys.map((k, i) => (r[`${k}_GRADE_EVENT_YN`] === 'Y' ? i + 1 : null)).filter(Boolean).join(',');
}
const ymd = (d) => d.replace(/-/g, '');
const fromYmd = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

async function neisKey(env, db) {
  if (env.NEIS_KEY) return env.NEIS_KEY;
  const r = await q.first(db, `SELECT value FROM settings WHERE key = 'neis_key'`);
  return r && r.value ? r.value : '';
}
// 한 기간 학사일정을 받아 와요. 열쇠(인증키)가 없으면 한 번에 5줄만 와서, 넘치면 기간을 반으로 나눠 다시 받아요.
async function neisFetchRange(code, from, to, key, budget) {
  const rows = [];
  const get = async (a, b) => {
    if (budget.left <= 0 || (budget.until && Date.now() > budget.until)) throw Object.assign(new Error('budget'), { budget: true });
    budget.left--;
    const u = new URL('https://open.neis.go.kr/hub/SchoolSchedule');
    u.searchParams.set('Type', 'json');
    u.searchParams.set('ATPT_OFCDC_SC_CODE', NEIS_OFFICE);
    u.searchParams.set('SD_SCHUL_CODE', code);
    u.searchParams.set('AA_FROM_YMD', ymd(a));
    u.searchParams.set('AA_TO_YMD', ymd(b));
    if (key) { u.searchParams.set('KEY', key); u.searchParams.set('pSize', '1000'); }
    // 나이스가 늦게 답하면 12초에서 끊어요 (멈춘 것처럼 보이지 않게)
    let res;
    try { res = await fetch(u.toString(), { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12000) }); }
    catch (e) { throw new Error(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? '나이스가 응답하지 않아요 (잠시 뒤 다시 받아져요)' : `나이스 연결 오류: ${e.message}`); }
    if (!res.ok) throw new Error(`나이스 응답 오류 ${res.status}`);
    const j = await res.json().catch(() => ({}));
    if (j.RESULT) {
      if (j.RESULT.CODE === 'INFO-200') return; // 일정 없음
      throw new Error(`나이스: ${j.RESULT.MESSAGE || j.RESULT.CODE}`);
    }
    const blk = j.SchoolSchedule || [];
    const head = (blk[0] && blk[0].head) || [];
    const total = Number((head[0] || {}).list_total_count) || 0;
    const got = (blk[1] && blk[1].row) || [];
    if (got.length < total && a !== b) {
      const mid = addDays(a, Math.floor(diffDays(b, a) / 2));
      await get(a, mid);
      await get(addDays(mid, 1), b);
      return;
    }
    rows.push(...got);
  };
  await get(from, to);
  return rows;
}
async function saveSchoolWindow(db, code, from, to, rows) {
  const stmts = [db.prepare(`DELETE FROM school_events WHERE school_code = ? AND source = 'neis' AND date BETWEEN ? AND ?`).bind(code, from, to)];
  const seen = new Set();
  for (const r of rows) {
    const date = fromYmd(String(r.AA_YMD || ''));
    const name = String(r.EVENT_NM || '').trim();
    if (!isDate(date) || !name || SKIP_EVENT.test(name) || seen.has(date + name)) continue;
    seen.add(date + name);
    stmts.push(db.prepare(`INSERT INTO school_events (school_code, date, name, kind, grades, holiday, source) VALUES (?, ?, ?, ?, ?, ?, 'neis')`)
      .bind(code, date, name, eventKind(name, r.SBTR_DD_SC_NM), neisGrades(r) || null, r.SBTR_DD_SC_NM === '휴업일' || r.SBTR_DD_SC_NM === '공휴일' ? 1 : 0));
  }
  stmts.push(db.prepare(`INSERT OR REPLACE INTO school_sync (school_code, win_from, win_to, fetched_at) VALUES (?, ?, ?, datetime('now'))`).bind(code, from, to));
  await db.batch(stmts);
}
// 받아 둘 기간: 지난 2달 ~ 앞으로 8달, 월요일부터 1주씩 나눠요 (열쇠가 있으면 학교마다 한 번에)
function schoolWindows(now) {
  let start = addDays(now, -60);
  start = addDays(start, -((new Date(start + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const end = addDays(now, 240);
  const out = [];
  for (let a = start; a <= end; a = addDays(a, 7)) out.push([a, addDays(a, 6)]);
  return out;
}
const SYNC_STALE_DAYS = 3;
async function syncSchools(env, db, { codes = null, maxReq = 40, near = false, maxMs = 0 } = {}) {
  await seedSchools(db);
  const key = await neisKey(env, db);
  const schools = (await q.all(db, 'SELECT code FROM schools WHERE active = 1 ORDER BY seq')).map((s) => s.code).filter((c) => !codes || codes.includes(c));
  const now = today();
  const budget = { left: maxReq, until: maxMs ? Date.now() + maxMs : 0 };
  const done = { windows: 0, errors: [] };
  const synced = new Map((await q.all(db, `SELECT school_code, win_from, fetched_at FROM school_sync`)).map((r) => [r.school_code + '|' + r.win_from, r.fetched_at]));
  const fresh = (c, f) => {
    const t = synced.get(c + '|' + f);
    return t && Date.now() - new Date(t.replace(' ', 'T') + 'Z').getTime() < SYNC_STALE_DAYS * 864e5;
  };
  let wins = schoolWindows(now);
  if (near) wins = wins.filter(([a, b]) => b >= addDays(now, -7) && a <= addDays(now, 120));
  try {
    if (key) {
      const from = wins[0][0], to = wins[wins.length - 1][1];
      for (const c of schools) {
        if (!near && fresh(c, from)) continue;
        const rows = await neisFetchRange(c, from, to, key, budget);
        await saveSchoolWindow(db, c, from, to, rows);
        done.windows++;
      }
    } else {
      // 가까운 날짜부터 채워요
      const order = [...wins].sort((x, y) => Math.abs(diffDays(x[0], now)) - Math.abs(diffDays(y[0], now)));
      for (const [a, b] of order) {
        for (const c of schools) {
          if (fresh(c, a) && !near) continue;
          if (near && fresh(c, a) && synced.get(c + '|' + a) && Date.now() - new Date(synced.get(c + '|' + a).replace(' ', 'T') + 'Z').getTime() < 3600e3) continue;
          const rows = await neisFetchRange(c, a, b, '', budget);
          await saveSchoolWindow(db, c, a, b, rows);
          done.windows++;
        }
      }
    }
  } catch (e) {
    if (!e.budget) done.errors.push(e.message);
  }
  done.more = budget.left <= 0 || (!!budget.until && Date.now() > budget.until);
  if (done.more) { // 남은 학교 수 (화면에 진행 상황으로 보여요)
    const syn = new Set((await q.all(db, `SELECT school_code FROM school_sync WHERE fetched_at >= datetime('now', '-' || ? || ' days')`, SYNC_STALE_DAYS)).map((r) => r.school_code));
    done.left = schools.filter((c) => !syn.has(c)).length; done.total = schools.length;
  }
  return done;
}
async function runSchoolSync(env) {
  const db = env.DB;
  await ensureSchema(db);
  return syncSchools(env, db, { maxReq: 30 });
}

function schoolEventGroups(events) {
  // 같은 이름의 일정이 이어지면 (주말 포함 3일 이내) 한 줄로 묶어요
  const out = [];
  const last = new Map();
  for (const e of events) {
    const k = e.school_code + '|' + e.name;
    const g = last.get(k);
    if (g && diffDays(e.date, g.end) <= 3) { g.end = e.date; g.days++; continue; }
    const ng = { school_code: e.school_code, name: e.name, kind: e.kind, grades: e.grades, start: e.date, end: e.date, days: 1, holiday: e.holiday };
    out.push(ng);
    last.set(k, ng);
  }
  return out;
}
const KEY_KINDS = ['개학', '방학', '시험', '휴업', '졸업', '입학', '수행'];

async function schoolStudentMap(db, schools) {
  const studs = await q.all(db, `SELECT id, name, school, grade FROM students WHERE status = '재원' AND IFNULL(school, '') != ''`);
  const map = new Map(schools.map((s) => [s.code, []]));
  const other = new Map();
  for (const st of studs) {
    const sc = schoolOfStudent(schools, st.school);
    if (sc) map.get(sc.code).push(st);
    else other.set(st.school, (other.get(st.school) || 0) + 1);
  }
  return { map, other };
}

route('GET', '/api/schools', async ({ db, env, user }) => {
  await seedSchools(db);
  const now = today();
  const schools = await q.all(db, 'SELECT * FROM schools WHERE active = 1 ORDER BY seq, name');
  const { map, other } = await schoolStudentMap(db, schools);
  const evs = await q.all(db, `SELECT school_code, date, name, kind, grades, holiday FROM school_events WHERE date >= ? AND date <= ? ORDER BY school_code, date`, addDays(now, -3), addDays(now, 200));
  const groups = schoolEventGroups(evs).filter((g) => KEY_KINDS.includes(g.kind) && g.end >= now);
  const notes = new Map((await q.all(db, `SELECT school_code, COUNT(*) AS n FROM school_notes GROUP BY school_code`)).map((r) => [r.school_code, r.n]));
  const sync = new Map((await q.all(db, `SELECT school_code, COUNT(*) AS n, MAX(fetched_at) AS last FROM school_sync GROUP BY school_code`)).map((r) => [r.school_code, r]));
  const key = await neisKey(env, db);
  return {
    today: now,
    has_key: !!key,
    schools: schools.map((s) => ({
      ...s,
      students: map.get(s.code).length,
      upcoming: groups.filter((g) => g.school_code === s.code).slice(0, 4),
      notes: notes.get(s.code) || 0,
      synced_at: (sync.get(s.code) || {}).last || null,
    })),
    other_schools: user.role === 'owner' ? [...other.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n) : [],
  };
});

route('GET', '/api/schools/upcoming', async ({ db }) => {
  await seedSchools(db);
  const now = today();
  const schools = await q.all(db, 'SELECT code, name, short, level, aliases FROM schools WHERE active = 1 ORDER BY seq');
  const { map } = await schoolStudentMap(db, schools);
  const evs = await q.all(db, `SELECT school_code, date, name, kind, grades, holiday FROM school_events WHERE date >= ? AND date <= ? ORDER BY school_code, date`, addDays(now, -3), addDays(now, 45));
  const byCode = new Map(schools.map((s) => [s.code, s]));
  const items = schoolEventGroups(evs).filter((g) => ['시험', '방학', '개학'].includes(g.kind) && g.end >= now && g.start <= addDays(now, 30))
    .map((g) => ({ ...g, short: byCode.get(g.school_code).short, level: byCode.get(g.school_code).level, students: map.get(g.school_code).length, d: diffDays(g.start, now) }))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return { today: now, items: items.slice(0, 20) };
});

route('GET', '/api/schools/:code', async ({ db, env, params, user, query }) => {
  await seedSchools(db);
  const s = await q.first(db, 'SELECT * FROM schools WHERE code = ?', params.code);
  if (!s) fail(404, '학교를 찾을 수 없어요');
  const now = today();
  const from = isDate(query.from) ? query.from : addDays(now, -60);
  const to = isDate(query.to) ? query.to : addDays(now, 240);
  const evs = await q.all(db, `SELECT school_code, date, name, kind, grades, holiday FROM school_events WHERE school_code = ? AND date BETWEEN ? AND ? ORDER BY date`, s.code, from, to);
  const notes = await q.all(db, `SELECT n.*, u.name AS author FROM school_notes n LEFT JOIN users u ON u.id = n.created_by WHERE n.school_code = ? ORDER BY n.year DESC, n.term DESC, n.grade, n.subject, n.id DESC`, s.code);
  const all = await q.all(db, 'SELECT * FROM schools WHERE active = 1');
  const { map } = await schoolStudentMap(db, all);
  const studs = map.get(s.code) || [];
  const byGrade = {};
  for (const st of studs) byGrade[st.grade || '학년 없음'] = (byGrade[st.grade || '학년 없음'] || 0) + 1;
  const sync = await q.first(db, `SELECT COUNT(*) AS n, MIN(win_from) AS a, MAX(win_to) AS b, MAX(fetched_at) AS last FROM school_sync WHERE school_code = ?`, s.code);
  return {
    today: now,
    school: s,
    events: schoolEventGroups(evs),
    notes: notes.map((n) => ({ ...n, mine: n.created_by === user.id })),
    students: { total: studs.length, by_grade: byGrade, list: studs.map((x) => ({ id: x.id, name: x.name, grade: x.grade })) },
    sync,
    has_key: !!(await neisKey(env, db)),
  };
});

route('POST', '/api/schools/:code/sync', async ({ db, env, params }) => {
  await seedSchools(db);
  const s = await q.first(db, 'SELECT code FROM schools WHERE code = ?', params.code);
  if (!s) fail(404, '학교를 찾을 수 없어요');
  const r = await syncSchools(env, db, { codes: [s.code], maxReq: 40, near: true });
  if (r.errors.length && !r.windows) fail(502, `학사일정을 가져오지 못했어요 (${r.errors[0]})`);
  return r;
});

route('POST', '/api/schools/sync', async ({ db, env }) => syncSchools(env, db, { maxReq: 40, maxMs: 20000 }), OWNER);

route('PUT', '/api/schools/neis-key', async ({ db, body }) => {
  const k = clean(body.key);
  if (k && !/^[A-Za-z0-9]{16,64}$/.test(k)) fail(400, '인증키 모양이 올바르지 않아요 (영문·숫자만)');
  await q.run(db, `INSERT OR REPLACE INTO settings (key, value) VALUES ('neis_key', ?)`, k || '');
  if (k) await q.run(db, `DELETE FROM school_sync`); // 열쇠가 생기면 전체를 다시 받아요
  return { ok: true, has_key: !!k };
}, OWNER);

route('PUT', '/api/schools/:code', async ({ db, params, body }) => {
  const s = await q.first(db, 'SELECT code FROM schools WHERE code = ?', params.code);
  if (!s) fail(404, '학교를 찾을 수 없어요');
  const set = [], vals = [];
  for (const f of ['short', 'phone', 'homepage', 'alimi', 'aliases', 'memo']) if (f in body) { set.push(`${f} = ?`); vals.push(clean(body[f])); }
  for (const f of ['homepage', 'alimi']) if (body[f] && !/^https?:\/\//.test(String(body[f]).trim())) fail(400, '주소는 http:// 또는 https:// 로 시작해야 해요');
  if (!set.length) fail(400, '바꿀 내용이 없어요');
  await q.run(db, `UPDATE schools SET ${set.join(', ')} WHERE code = ?`, ...vals, s.code);
  return { ok: true };
}, OWNER);

function cleanNote(body) {
  const content = need(body.content, '내용');
  if (content.length > 4000) fail(400, '내용이 너무 길어요 (4000자까지)');
  const source = clean(body.source);
  return {
    year: clean(body.year) || today().slice(0, 4),
    term: ['1학기', '2학기', '연간'].includes(body.term) ? body.term : '연간',
    grade: clean(body.grade),
    subject: clean(body.subject),
    content,
    source: source ? source.slice(0, 500) : null,
  };
}
route('POST', '/api/schools/:code/notes', async ({ db, params, body, user }) => {
  const s = await q.first(db, 'SELECT code FROM schools WHERE code = ?', params.code);
  if (!s) fail(404, '학교를 찾을 수 없어요');
  const n = cleanNote(body);
  const r = await q.run(db, `INSERT INTO school_notes (school_code, year, term, grade, subject, content, source, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, s.code, n.year, n.term, n.grade, n.subject, n.content, n.source, user.id);
  return { id: r.meta.last_row_id };
});
async function mustOwnNote(db, user, id) {
  const n = await q.first(db, 'SELECT * FROM school_notes WHERE id = ?', id);
  if (!n) fail(404, '메모를 찾을 수 없어요');
  if (user.role !== 'owner' && n.created_by !== user.id) fail(403, '직접 쓴 메모만 고칠 수 있어요');
  return n;
}
route('PUT', '/api/school-notes/:id', async ({ db, params, body, user }) => {
  await mustOwnNote(db, user, params.id);
  const n = cleanNote(body);
  await q.run(db, `UPDATE school_notes SET year = ?, term = ?, grade = ?, subject = ?, content = ?, source = ?, updated_at = datetime('now') WHERE id = ?`, n.year, n.term, n.grade, n.subject, n.content, n.source, params.id);
  return { ok: true };
});
route('DELETE', '/api/school-notes/:id', async ({ db, params, user }) => {
  await mustOwnNote(db, user, params.id);
  await q.run(db, 'DELETE FROM school_notes WHERE id = ?', params.id);
  return { ok: true };
});

// ───────── 요청 처리 ─────────

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runLogReminders(env).catch((e) => console.error('일지 알림 오류', e)));
    ctx.waitUntil(runSmsQueue(env).catch((e) => console.error('예약 문자 오류', e)));
    ctx.waitUntil(ensureSchema(env.DB).then(() => kakaoFollowup(env, env.DB)).catch((e) => console.error('알림톡 확인 오류', e)));
    // 정리 작업은 하루 한 번(새벽 3시대)만 — D1 읽기 한도 아끼기
    const kstH = new Date(Date.now() + 9 * 3600e3).getUTCHours();
    const daily = kstH === 3 || event.force === true;
    if (daily) ctx.waitUntil(runRecCleanup(env).catch((e) => console.error('녹음 정리 오류', e)));
    ctx.waitUntil(runOnlineAuto(env).then(() => runOnlineToday(env)).catch((e) => console.error('LEDDI 알림 오류', e)));
    if (daily) ctx.waitUntil(runWordPhotoCleanup(env).catch((e) => console.error('시험지 정리 오류', e)));
    if (daily) ctx.waitUntil(runHwPhotoCleanup(env).catch((e) => console.error('숙제 사진 정리 오류', e)));
    ctx.waitUntil(runSchoolSync(env).catch((e) => console.error('학사일정 오류', e)));
    // ctx.waitUntil(runStaffLate(env)…) — '아직 출근 전' 알림은 원장님이 선생님들과 이야기한 뒤 켜요
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const rm = url.pathname.match(/^\/r\/([a-f0-9]{24})$/);
    if (rm && env.DB) {
      await ensureSchema(env.DB);
      return reportPage(env.DB, rm[1]);
    }
    const wm = url.pathname.match(/^\/w\/([a-f0-9]{24})(\/photo)?$/);
    if (wm && env.DB) {
      await ensureSchema(env.DB);
      return wordSheetPage(env.DB, wm[1], !!wm[2]);
    }
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    }
    try {
      if (!env.DB) fail(500, '데이터베이스(D1)가 연결되지 않았어요. wrangler.toml 의 database_id 를 확인해 주세요');
      await ensureSchema(env.DB);

      // 다른 사이트에서 몰래 요청을 보내는 것을 막습니다.
      if (request.method !== 'GET') {
        const origin = request.headers.get('origin');
        if (origin && new URL(origin).host !== url.host) fail(403, '허용되지 않은 요청이에요');
      }

      for (const r of routes) {
        if (r.method !== request.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = {};
        r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
        const ctx = { request, env, db: env.DB, url, params, query: Object.fromEntries(url.searchParams) };
        if (!r.public) {
          ctx.user = await currentUser(env.DB, request);
          if (!ctx.user) fail(401, '로그인이 필요해요');
          if (!r.roles.includes(ctx.user.role)) fail(403, '이 메뉴를 쓸 권한이 없어요');
          if (r.om && !seesAll(ctx.user)) fail(403, '원장님이나 감독님만 할 수 있어요');
          if (isManager(ctx.user) && MANAGER_BLOCK.some((re) => re.test(url.pathname))) fail(403, '감독 계정은 이 기능을 쓸 수 없어요');
          if (ctx.user.role === 'teacher') await noteFirstSeen(env, env.DB, ctx.user, request).catch(() => {});
        }
        if (request.method !== 'GET') ctx.body = /^(audio|video|image)\//i.test(request.headers.get('content-type') || '') ? {} : await request.json().catch(() => ({}));
        const res = await r.handler(ctx);
        return res instanceof Response ? res : json(res ?? { ok: true });
      }
      fail(404, '없는 주소예요');
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: '서버에서 오류가 났어요: ' + (e && e.message) }, 500);
    }
  },
};

// ───────── 📖 도서 대여 (바코드) ─────────
// 책(lib_books) 한 종류에 여러 권(lib_copies)이 있고, 한 권마다 6자리 숫자 바코드가 붙어요.
//   책 바코드: 100001 ~ 899999 (번호 = 100000 + 권 번호)
//   학생 카드: 9 + 학생 번호 5자리 (예: 900012) — 데스크에서 찍으면 그 학생이 골라져요
// 숫자만 쓰는 이유: USB 스캐너가 한글 자판 상태에서도 글자가 깨지지 않아요.
const LIB_COPY_STATUS = ['정상', '분실', '파손', '폐기'];
const libCodeOfStudent = (id) => String(900000 + Number(id));
function libSettings(s) {
  const days = Math.max(1, Math.min(90, Math.trunc(Number(s.lib_days) || 14)));
  const max = Math.max(1, Math.min(20, Math.trunc(Number(s.lib_max) || 3)));
  return { days, max };
}
const libNorm = (code) => String(code ?? '').replace(/[^0-9]/g, '');
async function libFindCopy(db, raw, studentId) {
  const code = libNorm(raw);
  if (!code) fail(400, '바코드 번호가 없어요');
  let c = await q.first(db, `SELECT c.*, b.title, b.level, b.series FROM lib_copies c JOIN lib_books b ON b.id = c.book_id WHERE c.code = ?`, code);
  if (c) return c;
  // 책 뒤의 ISBN(13자리)을 찍은 경우: 그 학생이 빌린 권 → 없으면 빌릴 수 있는 권
  if (code.length === 13 || code.length === 10) {
    const books = await q.all(db, 'SELECT id FROM lib_books WHERE active = 1 AND isbn = ?', code);
    if (books.length) {
      const ids = books.map((b) => b.id);
      const marks = ids.map(() => '?').join(',');
      if (studentId) c = await q.first(db, `SELECT c.*, b.title, b.level, b.series FROM lib_loans l JOIN lib_copies c ON c.id = l.copy_id JOIN lib_books b ON b.id = c.book_id WHERE l.in_at IS NULL AND l.student_id = ? AND c.book_id IN (${marks}) ORDER BY l.id LIMIT 1`, studentId, ...ids);
      if (!c) c = await q.first(db, `SELECT c.*, b.title, b.level, b.series FROM lib_copies c JOIN lib_books b ON b.id = c.book_id WHERE c.book_id IN (${marks}) AND c.status = '정상' AND NOT EXISTS (SELECT 1 FROM lib_loans l WHERE l.copy_id = c.id AND l.in_at IS NULL) ORDER BY c.id LIMIT 1`, ...ids);
      if (!c) fail(400, '이 책은 남은 권이 없어요 (모두 빌려 갔어요)');
      return c;
    }
  }
  fail(404, `등록되지 않은 바코드예요 (${code})`);
}
const libOpenLoan = (db, copyId) => q.first(db, `SELECT l.*, s.name AS student_name FROM lib_loans l LEFT JOIN students s ON s.id = l.student_id WHERE l.copy_id = ? AND l.in_at IS NULL ORDER BY l.id DESC LIMIT 1`, copyId);
const libBookOut = (c) => ({ copy_id: c.id, code: c.code, book_id: c.book_id, title: c.title, level: c.level, series: c.series });
// 도서 대여는 LEDDI반 수강생만 (반 이름에 LEDDI·레디가 들어간 반)
async function libCourseIds(db) {
  return (await q.all(db, 'SELECT id, name FROM courses WHERE active = 1')).filter((c) => LEDDI_RE.test(c.name || '')).map((c) => c.id);
}
async function libIsMember(db, sid) {
  const ids = await libCourseIds(db);
  if (!ids.length) return false;
  return !!(await q.first(db, `SELECT 1 AS y FROM enrollments WHERE student_id = ? AND course_id IN (${ids.map(() => '?').join(',')})`, sid, ...ids));
}
async function libLend(db, settings, copy, studentId, userId, via) {
  if (copy.status !== '정상') fail(400, `이 책은 '${copy.status}'(으)로 표시되어 있어서 빌려줄 수 없어요`);
  const st = await q.first(db, 'SELECT id, name, status FROM students WHERE id = ?', studentId);
  if (!st) fail(404, '학생을 찾을 수 없어요');
  if (!(await libIsMember(db, st.id))) fail(400, `${st.name} 학생은 LEDDI반 학생이 아니라서 책을 빌릴 수 없어요`);
  const { days, max } = libSettings(settings);
  const now = await q.first(db, 'SELECT COUNT(*) AS n FROM lib_loans WHERE student_id = ? AND in_at IS NULL', studentId);
  if (via === 'student' && now.n >= max) fail(400, `한 번에 ${max}권까지 빌릴 수 있어요. 다 읽은 책을 먼저 반납해 주세요`);
  const due = addDays(today(), days);
  await q.run(db, 'INSERT INTO lib_loans (copy_id, book_id, student_id, due_date, out_by, out_via) VALUES (?, ?, ?, ?, ?, ?)', copy.id, copy.book_id, studentId, due, userId, via);
  const before = await q.first(db, 'SELECT COUNT(*) AS n FROM lib_loans WHERE student_id = ? AND book_id = ? AND in_at IS NOT NULL', studentId, copy.book_id);
  return { action: 'lent', book: libBookOut(copy), student: { id: st.id, name: st.name }, due_date: due, holding: now.n + 1, over_max: now.n + 1 > max, max, read_before: before.n };
}
async function libReturn(db, loan, copy, userId, via) {
  await q.run(db, `UPDATE lib_loans SET in_at = datetime('now'), in_by = ?, in_via = ? WHERE id = ?`, userId, via, loan.id);
  return { action: 'returned', book: libBookOut(copy), student: { id: loan.student_id, name: loan.student_name }, late_days: loan.due_date && loan.due_date < today() ? diffDays(today(), loan.due_date) : 0 };
}

// 데스크: 바코드 하나 찍기 → (학생 카드면 학생 고르기) / 빌려 간 책이면 반납 / 아니면 고른 학생에게 대여
// mode: auto(자동) · out(빌려주기만) · in(반납만)
route('POST', '/api/library/scan', async ({ db, user, body }) => {
  const code = libNorm(body.code);
  const mode = ['out', 'in'].includes(body.mode) ? body.mode : 'auto';
  const sid = Number(body.student_id) || null;
  if (/^9\d{5}$/.test(code)) {
    const st = await q.first(db, `SELECT id, name, school, grade, status FROM students WHERE id = ?`, Number(code) - 900000);
    if (!st) fail(404, '없는 학생 카드예요');
    if (!(await libIsMember(db, st.id))) fail(400, `${st.name} 학생은 LEDDI반 학생이 아니에요 (도서 대여는 LEDDI반만)`);
    return { action: 'student', student: st };
  }
  const copy = await libFindCopy(db, code, sid);
  const loan = await libOpenLoan(db, copy.id);
  if (loan) {
    if (mode === 'out') fail(400, `「${copy.title}」은(는) ${loan.student_name || '다른 학생'} 학생이 빌려 간 책이에요. 반납부터 해 주세요`);
    // 스캐너가 두 번 읽히는 실수 막기: 방금(30초 안) 빌려 간 책은 자동 반납하지 않아요
    const fresh = await q.first(db, `SELECT 1 AS y FROM lib_loans WHERE id = ? AND out_at > datetime('now', '-30 seconds')`, loan.id);
    if (fresh && mode === 'auto') return { action: 'same', book: libBookOut(copy), student: { id: loan.student_id, name: loan.student_name } };
    return libReturn(db, loan, copy, user.id, 'staff');
  }
  if (mode === 'in') fail(400, `「${copy.title}」은(는) 빌려 간 기록이 없어요 (이미 반납됐어요)`);
  if (!sid) return { action: 'need_student', book: libBookOut(copy) };
  return libLend(db, await getSettings(db), copy, sid, user.id, 'staff');
});
// 반납 버튼 (바코드 없이)
route('POST', '/api/library/loans/:id/return', async ({ db, user, params }) => {
  const loan = await q.first(db, `SELECT l.*, s.name AS student_name FROM lib_loans l LEFT JOIN students s ON s.id = l.student_id WHERE l.id = ?`, Number(params.id));
  if (!loan) fail(404, '대여 기록을 찾을 수 없어요');
  if (loan.in_at) return { ok: true, already: true };
  const copy = await q.first(db, `SELECT c.*, b.title, b.level, b.series FROM lib_copies c JOIN lib_books b ON b.id = c.book_id WHERE c.id = ?`, loan.copy_id);
  return libReturn(db, loan, copy, user.id, 'staff');
});
// 반납 날짜 바꾸기(연장)
route('PATCH', '/api/library/loans/:id', async ({ db, body, params }) => {
  if (!isDate(body.due_date)) fail(400, '날짜를 골라 주세요');
  await q.run(db, 'UPDATE lib_loans SET due_date = ? WHERE id = ? AND in_at IS NULL', body.due_date, Number(params.id));
  return { ok: true };
});
// 잘못 찍은 기록 지우기 / 반납 취소
route('DELETE', '/api/library/loans/:id', async ({ db, params }) => {
  await q.run(db, 'DELETE FROM lib_loans WHERE id = ?', Number(params.id));
  return { ok: true };
}, OM);
route('POST', '/api/library/loans/:id/undo-return', async ({ db, params }) => {
  const l = await q.first(db, 'SELECT * FROM lib_loans WHERE id = ?', Number(params.id));
  if (!l) fail(404, '대여 기록을 찾을 수 없어요');
  const other = await q.first(db, 'SELECT 1 AS y FROM lib_loans WHERE copy_id = ? AND in_at IS NULL AND id != ?', l.copy_id, l.id);
  if (other) fail(400, '그 책은 이미 다른 학생이 빌려 갔어요');
  await q.run(db, 'UPDATE lib_loans SET in_at = NULL, in_by = NULL, in_via = NULL WHERE id = ?', l.id);
  return { ok: true };
});

const LOAN_SELECT = `SELECT l.id, l.copy_id, l.book_id, l.student_id, l.out_at, l.due_date, l.in_at, l.out_via, l.in_via,
  c.code, b.title, b.level, b.series, s.name AS student_name, s.grade, s.school, uo.name AS out_by_name, ui.name AS in_by_name
  FROM lib_loans l JOIN lib_copies c ON c.id = l.copy_id JOIN lib_books b ON b.id = l.book_id LEFT JOIN students s ON s.id = l.student_id
  LEFT JOIN users uo ON uo.id = l.out_by LEFT JOIN users ui ON ui.id = l.in_by`;

// 첫 화면에 필요한 것 한 번에: 설정 · 학생 목록(빌린 권수·읽은 권수) · 빌려 간 책 · 오늘 기록
route('GET', '/api/library', async ({ db }) => {
  const s = libSettings(await getSettings(db));
  const lids = await libCourseIds(db);
  const students = !lids.length ? [] : await q.all(db, `SELECT s.id, s.name, s.school, s.grade,
      (SELECT COUNT(*) FROM lib_loans l WHERE l.student_id = s.id AND l.in_at IS NULL) AS holding,
      (SELECT COUNT(DISTINCT l.book_id) FROM lib_loans l WHERE l.student_id = s.id AND l.in_at IS NOT NULL) AS read_n,
      (SELECT MAX(l.out_at) FROM lib_loans l WHERE l.student_id = s.id) AS last_out
    FROM students s WHERE s.status = '재원' AND EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.course_id IN (${lids.map(() => '?').join(',')})) ORDER BY s.name`, ...lids);
  const out = await q.all(db, `${LOAN_SELECT} WHERE l.in_at IS NULL ORDER BY l.due_date, l.id`);
  const recent = await q.all(db, `${LOAN_SELECT} WHERE l.out_at >= datetime('now', '-2 days') OR l.in_at >= datetime('now', '-2 days') ORDER BY MAX(l.out_at, IFNULL(l.in_at, '')) DESC LIMIT 80`);
  const totals = await q.first(db, `SELECT (SELECT COUNT(*) FROM lib_books WHERE active = 1) AS books, (SELECT COUNT(*) FROM lib_copies c JOIN lib_books b ON b.id = c.book_id WHERE b.active = 1 AND c.status = '정상') AS copies`);
  return { today: today(), settings: s, students, out, recent, totals };
});
route('PUT', '/api/library/settings', async ({ db, body }) => {
  const v = libSettings({ lib_days: body.days, lib_max: body.max });
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind('lib_days', String(v.days)),
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind('lib_max', String(v.max)),
  ]);
  return { ok: true, ...v };
}, OM);

// 학생 한 명의 독서(대여) 기록 — 학생 명부에서도 써요
route('GET', '/api/library/students/:id', async ({ db, user, params }) => {
  const st = await q.first(db, 'SELECT id, name, school, grade FROM students WHERE id = ?', Number(params.id));
  if (!st) fail(404, '학생을 찾을 수 없어요');
  const loans = await q.all(db, `${LOAN_SELECT} WHERE l.student_id = ? ORDER BY l.out_at DESC, l.id DESC LIMIT 500`, st.id);
  return { student: { ...st, card: libCodeOfStudent(st.id) }, loans, today: today() };
});

// 책 목록 (권마다 지금 누가 빌려 갔는지)
route('GET', '/api/library/books', async ({ db }) => {
  const books = await q.all(db, `SELECT b.*, (SELECT COUNT(*) FROM lib_loans l WHERE l.book_id = b.id) AS loans_n FROM lib_books b WHERE b.active = 1 ORDER BY b.level, b.series, b.title`);
  const copies = await q.all(db, `SELECT c.id, c.book_id, c.code, c.status, c.memo, l.id AS loan_id, l.student_id, l.due_date, s.name AS student_name
    FROM lib_copies c JOIN lib_books b ON b.id = c.book_id AND b.active = 1
    LEFT JOIN lib_loans l ON l.copy_id = c.id AND l.in_at IS NULL LEFT JOIN students s ON s.id = l.student_id ORDER BY c.id`);
  const by = new Map(books.map((b) => [b.id, (b.copies = [], b)]));
  for (const c of copies) { const b = by.get(c.book_id); if (b) b.copies.push(c); }
  return { books, today: today() };
});
function libBookFields(b) {
  const title = clean(b.title);
  if (!title) fail(400, '책 이름을 적어 주세요');
  const isbn = libNorm(b.isbn);
  return { title: title.slice(0, 150), level: (clean(b.level) || '').slice(0, 30) || null, series: (clean(b.series) || '').slice(0, 60) || null, isbn: isbn.length === 10 || isbn.length === 13 ? isbn : null, memo: (clean(b.memo) || '').slice(0, 300) || null };
}
async function libAddCopies(db, bookId, n) {
  n = Math.max(0, Math.min(50, Math.trunc(Number(n) || 0)));
  if (!n) return 0;
  const tag = 't' + newToken().slice(0, 10);
  const stmts = [];
  for (let i = 0; i < n; i++) stmts.push(db.prepare('INSERT INTO lib_copies (book_id, code) VALUES (?, ?)').bind(bookId, `${tag}-${i}`));
  await db.batch(stmts);
  await q.run(db, `UPDATE lib_copies SET code = CAST(100000 + id AS TEXT) WHERE code LIKE ?`, `${tag}-%`);
  return n;
}
route('POST', '/api/library/books', async ({ db, body }) => {
  const v = libBookFields(body);
  const dup = await q.first(db, 'SELECT id FROM lib_books WHERE active = 1 AND title = ? AND IFNULL(level, \'\') = IFNULL(?, \'\')', v.title, v.level);
  if (dup) fail(400, '같은 이름·레벨의 책이 이미 있어요. 그 책에서 [＋ 권 추가]를 눌러 주세요');
  const r = await q.run(db, 'INSERT INTO lib_books (title, level, series, isbn, memo) VALUES (?, ?, ?, ?, ?)', v.title, v.level, v.series, v.isbn, v.memo);
  const id = r.meta.last_row_id;
  await libAddCopies(db, id, body.copies ?? 1);
  return { ok: true, id };
}, OM);
route('PUT', '/api/library/books/:id', async ({ db, body, params }) => {
  const b = await q.first(db, 'SELECT * FROM lib_books WHERE id = ?', Number(params.id));
  if (!b) fail(404, '책을 찾을 수 없어요');
  const v = libBookFields({ ...b, ...body });
  await q.run(db, 'UPDATE lib_books SET title = ?, level = ?, series = ?, isbn = ?, memo = ? WHERE id = ?', v.title, v.level, v.series, v.isbn, v.memo, b.id);
  return { ok: true };
}, OM);
// 지우기: 빌려 간 기록이 있으면 기록은 남기고 목록에서만 빼요
route('DELETE', '/api/library/books/:id', async ({ db, params }) => {
  const id = Number(params.id);
  const open = await q.first(db, 'SELECT COUNT(*) AS n FROM lib_loans WHERE book_id = ? AND in_at IS NULL', id);
  if (open.n) fail(400, `아직 반납 안 된 권이 ${open.n}권 있어요. 반납 뒤에 지워 주세요`);
  const used = await q.first(db, 'SELECT COUNT(*) AS n FROM lib_loans WHERE book_id = ?', id);
  if (used.n) await q.run(db, 'UPDATE lib_books SET active = 0 WHERE id = ?', id);
  else await db.batch([db.prepare('DELETE FROM lib_copies WHERE book_id = ?').bind(id), db.prepare('DELETE FROM lib_books WHERE id = ?').bind(id)]);
  return { ok: true, kept: !!used.n };
}, OM);
route('POST', '/api/library/books/:id/copies', async ({ db, body, params }) => {
  const b = await q.first(db, 'SELECT id FROM lib_books WHERE id = ? AND active = 1', Number(params.id));
  if (!b) fail(404, '책을 찾을 수 없어요');
  const n = await libAddCopies(db, b.id, body.n ?? 1);
  const added = await q.all(db, 'SELECT id, code FROM lib_copies WHERE book_id = ? ORDER BY id DESC LIMIT ?', b.id, n);
  return { ok: true, added: added.reverse() };
}, OM);
route('PATCH', '/api/library/copies/:id', async ({ db, body, params }) => {
  const c = await q.first(db, 'SELECT * FROM lib_copies WHERE id = ?', Number(params.id));
  if (!c) fail(404, '책을 찾을 수 없어요');
  const status = LIB_COPY_STATUS.includes(body.status) ? body.status : c.status;
  await q.run(db, 'UPDATE lib_copies SET status = ?, memo = ? WHERE id = ?', status, 'memo' in body ? (clean(body.memo) || '').slice(0, 200) || null : c.memo, c.id);
  return { ok: true };
}, OM);
route('DELETE', '/api/library/copies/:id', async ({ db, params }) => {
  const id = Number(params.id);
  const used = await q.first(db, 'SELECT COUNT(*) AS n FROM lib_loans WHERE copy_id = ?', id);
  if (used.n) { await q.run(db, `UPDATE lib_copies SET status = '폐기' WHERE id = ?`, id); return { ok: true, kept: true }; }
  await q.run(db, 'DELETE FROM lib_copies WHERE id = ?', id);
  return { ok: true };
}, OM);
// 엑셀로 한꺼번에: [{title, level, series, isbn, copies}] — 같은 이름·레벨이 있으면 모자란 권수만 더 만들어요
route('POST', '/api/library/books/import', async ({ db, body }) => {
  const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 150); // 화면에서 100줄씩 나눠 보내요
  if (!rows.length) fail(400, '올릴 책이 없어요');
  let added = 0, copies = 0, same = 0;
  const errors = [];
  for (let i = 0; i < rows.length; i++) {
    try {
      const v = libBookFields(rows[i]);
      const want = Math.max(1, Math.min(50, Math.trunc(Number(rows[i].copies) || 1)));
      const ex = await q.first(db, `SELECT id, (SELECT COUNT(*) FROM lib_copies c WHERE c.book_id = b.id AND c.status != '폐기') AS n FROM lib_books b WHERE active = 1 AND title = ? AND IFNULL(level, '') = IFNULL(?, '')`, v.title, v.level);
      if (ex) {
        if (ex.n < want) copies += await libAddCopies(db, ex.id, want - ex.n); else same++;
        if (v.isbn || v.series) await q.run(db, 'UPDATE lib_books SET isbn = COALESCE(?, isbn), series = COALESCE(?, series) WHERE id = ?', v.isbn, v.series, ex.id);
      } else {
        const r = await q.run(db, 'INSERT INTO lib_books (title, level, series, isbn, memo) VALUES (?, ?, ?, ?, ?)', v.title, v.level, v.series, v.isbn, v.memo);
        copies += await libAddCopies(db, r.meta.last_row_id, want);
        added++;
      }
    } catch (e) { errors.push(`${i + 2}번째 줄: ${e.message}`); }
  }
  return { ok: true, added, copies, same, errors: errors.slice(0, 20) };
}, OM);

// ── 새솔 노트(학생): 내가 빌린 책 · 읽은 책, 카메라로 찍어 빌리기·반납하기
route('GET', '/api/student/library', async ({ db, user }) => {
  const s = libSettings(await getSettings(db));
  const loans = await q.all(db, `SELECT l.id, l.out_at, l.due_date, l.in_at, c.code, b.title, b.level, b.series FROM lib_loans l JOIN lib_copies c ON c.id = l.copy_id JOIN lib_books b ON b.id = l.book_id
    WHERE l.student_id = ? ORDER BY l.out_at DESC, l.id DESC LIMIT 300`, user.student_id);
  return { today: today(), settings: s, loans, member: await libIsMember(db, user.student_id) };
}, STUDENT);
route('POST', '/api/student/library/scan', async ({ db, user, body }) => {
  fail(403, '책은 학원에서 선생님께 빌리고 반납해요'); // 새솔 노트에서 스스로 빌리기·반납하기는 막아요 (원장님 요청)
  const sid = user.student_id;
  const code = libNorm(body.code);
  if (/^9\d{5}$/.test(code)) fail(400, '학생 카드 말고 책에 붙은 바코드를 찍어 주세요');
  const copy = await libFindCopy(db, code, sid);
  const loan = await libOpenLoan(db, copy.id);
  if (loan) {
    if (loan.student_id !== sid) fail(400, `「${copy.title}」은(는) 다른 친구가 빌려 간 책이에요. 선생님께 보여 드려요`);
    if (body.mode === 'out') return { action: 'mine', book: libBookOut(copy) };
    return libReturn(db, loan, copy, user.id, 'student');
  }
  if (body.mode === 'in') fail(400, `「${copy.title}」은(는) 내가 빌린 책이 아니에요`);
  return libLend(db, await getSettings(db), copy, sid, user.id, 'student');
}, STUDENT);
