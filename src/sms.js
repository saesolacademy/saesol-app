// 문자 발송 (솔라피 SOLAPI)
//
// 기본은 "미리보기" 모드라서 실제 문자는 나가지 않고 발송 기록에만 남습니다.
// 실제로 보내려면:
//   1) Cloudflare 에 SOLAPI_API_KEY, SOLAPI_API_SECRET, SOLAPI_SENDER 세 가지를 등록하고
//   2) 앱의 [설정] 화면에서 발송 방식을 "실제 발송" 으로 바꾸면 됩니다.

export function solapiReady(env) {
  return Boolean(env.SOLAPI_API_KEY && env.SOLAPI_API_SECRET && env.SOLAPI_SENDER);
}

async function hmacHex(secret, data) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function authHeader(env) {
  const date = new Date().toISOString();
  const salt = crypto.randomUUID().replace(/-/g, '');
  const signature = await hmacHex(env.SOLAPI_API_SECRET, date + salt);
  return `HMAC-SHA256 apiKey=${env.SOLAPI_API_KEY}, date=${date}, salt=${salt}, signature=${signature}`;
}

async function solapiSend(env, items) {
  const res = await fetch('https://api.solapi.com/messages/v4/send-many/detail', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: await authHeader(env) },
    body: JSON.stringify({
      messages: items.map((m) => ({ to: m.to, from: env.SOLAPI_SENDER, text: m.text })),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.errorMessage || data.message || `솔라피 오류 (${res.status})`;
    return items.map(() => ({ status: '실패', error: msg }));
  }
  const failed = new Map();
  for (const f of data.failedMessageList || []) failed.set(f.to, f.statusMessage || '발송 실패');
  return items.map((m) => (failed.has(m.to) ? { status: '실패', error: failed.get(m.to) } : { status: '발송', error: null }));
}

// ───── 카카오 알림톡 ─────
// 템플릿 종류 (설정에서 종류마다 솔라피 템플릿 ID를 넣어요)
export const KAKAO_KINDS = [
  { key: 'attendance', label: '출결 알림', vars: ['학원', '학생', '날짜', '반', '상태', '메모'] },
  { key: 'makeup', label: '보강 안내', vars: ['학원', '학생', '일시', '반', '선생님', '사유'] },
  { key: 'makeup_cancel', label: '보강 취소', vars: ['학원', '학생', '일시', '반'] },
  { key: 'retest', label: '재시험 안내', vars: ['학원', '학생', '일시', '교재', '범위', '메모'] },
  { key: 'report', label: '학습 보고서', vars: ['학원', '학생', '기간', '코드'] },
  { key: 'bill', label: '수납 안내 (교육비·교재비)', vars: ['학원', '학생', '구분', '내역', '합계', '학원전화'] },
  { key: 'app_info', label: '새솔노트 안내', vars: ['학원', '학생', '아이디', '비밀번호'] },
  { key: 'word', label: '단어시험 결과', vars: ['학원', '학생', '차수', '교재', '범위', '점수', '결과', '코드'] },
];

export function kakaoConf(settings) {
  let tpl = {};
  try { tpl = JSON.parse(settings.kakao_tpl || '{}') || {}; } catch {}
  return { on: settings.kakao_on === '1', pfid: String(settings.kakao_pfid || '').trim(), tpl, tel: String(settings.kakao_tel || '').trim() };
}

// 알림톡으로 보낼 수 있는 문자인지 (켜져 있고 · 채널 ID · 그 종류 템플릿 ID가 있을 때)
function kakaoTemplateOf(conf, m) {
  if (!conf.on || !conf.pfid || !m.ka || !m.ka.key) return null;
  const id = String(conf.tpl[m.ka.key] || '').trim();
  return id || null;
}

function kakaoVars(m, conf, env) {
  const def = KAKAO_KINDS.find((k) => k.key === m.ka.key);
  const v = { 학원전화: conf.tel || env.SOLAPI_SENDER || '', ...(m.ka.vars || {}) };
  const out = {};
  // 빈 칸은 카카오가 받지 않아서 '-' 로 채워요
  for (const k of def ? def.vars : Object.keys(v)) out[`#{${k}}`] = String(v[k] ?? '').trim() || '-';
  return out;
}

async function kakaoSend(env, conf, items) {
  const res = await fetch('https://api.solapi.com/messages/v4/send-many/detail', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: await authHeader(env) },
    body: JSON.stringify({
      messages: items.map((m) => ({
        to: m.to,
        from: env.SOLAPI_SENDER,
        type: 'ATA',
        kakaoOptions: { pfId: conf.pfid, templateId: m.tplId, variables: kakaoVars(m, conf, env), disableSms: true },
      })),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.errorMessage || data.message || `솔라피 오류 (${res.status})`;
    return items.map(() => ({ ok: false, error: msg }));
  }
  const failed = new Map();
  for (const f of data.failedMessageList || []) {
    const k = String(f.to || '').replace(/\D/g, '');
    if (!failed.has(k)) failed.set(k, []);
    failed.get(k).push(f.statusMessage || '알림톡 접수 실패');
  }
  const ids = new Map();
  const list = Array.isArray(data.messageList) ? data.messageList : Object.values(data.messageList || {});
  for (const x of list) {
    const k = String(x.to || '').replace(/\D/g, '');
    if (!ids.has(k)) ids.set(k, []);
    ids.get(k).push(x.messageId);
  }
  return items.map((m) => {
    const k = String(m.to || '').replace(/\D/g, '');
    const f = failed.get(k);
    if (f && f.length) return { ok: false, error: f.shift() };
    const i = ids.get(k);
    return { ok: true, mid: (i && i.shift()) || null };
  });
}

// 알림톡 결과 확인 (30분마다): 실패한 건 문자로 다시 보내요
// 솔라피 상태 코드: 2000·3000 은 아직 결과 기다리는 중, 4000 은 받음, 나머지는 실패
export async function kakaoFollowup(env, db) {
  if (!solapiReady(env)) return { checked: 0 };
  const rows = await db
    .prepare(`SELECT id, to_phone, body, kakao_mid, created_at FROM messages WHERE kakao_state = '대기' AND created_at >= datetime('now', '-2 days') ORDER BY id LIMIT 60`)
    .all()
    .then((r) => r.results || []);
  let fell = 0;
  for (const r of rows) {
    let code = null, why = '';
    if (r.kakao_mid) {
      try {
        const res = await fetch(`https://api.solapi.com/messages/v4/list?messageId=${encodeURIComponent(r.kakao_mid)}`, { headers: { Authorization: await authHeader(env) } });
        const d = await res.json().catch(() => ({}));
        const list = d.messageList ? (Array.isArray(d.messageList) ? d.messageList : Object.values(d.messageList)) : [];
        const x = list.find((y) => y.messageId === r.kakao_mid) || list[0];
        if (x) { code = String(x.statusCode || ''); why = x.statusMessage || ''; }
      } catch { continue; }
    }
    if (code === '2000' || code === '3000' || (code === null && r.kakao_mid)) {
      // 6시간 넘게 결과가 없으면 문자로 보내요
      const old = Date.now() - Date.parse(r.created_at.replace(' ', 'T') + 'Z') > 6 * 3600e3;
      if (!old) continue;
    }
    if (code === '4000') {
      await db.prepare(`UPDATE messages SET kakao_state = '받음' WHERE id = ?`).bind(r.id).run();
      continue;
    }
    const s = await solapiSend(env, [{ to: r.to_phone, text: r.body }]);
    fell++;
    await db
      .prepare(`UPDATE messages SET kakao_state = '문자로 대체', status = ?, error = ? WHERE id = ?`)
      .bind(s[0].status === '실패' ? '실패' : '발송', s[0].status === '실패' ? `알림톡 실패(${why || code || '결과 없음'}) · 문자도 실패: ${s[0].error}` : `알림톡 실패(${why || code || '결과 없음'}) → 문자로 보냄`, r.id)
      .run();
  }
  return { checked: rows.length, fell };
}

// msgs: [{ kind, student_id, to, text, ref_type, ref_id, ka?: { key, vars } }]
// ka 가 있고 설정에 그 종류 알림톡 템플릿이 있으면 알림톡으로 보내요 (안 되면 문자)
// 결과를 messages 표에 기록하고, 각 문자의 결과를 돌려줍니다.
export async function sendMessages(env, db, settings, userId, msgs) {
  if (!msgs.length) return [];
  const real = settings.send_mode === 'real' && solapiReady(env);
  const results = msgs.map((m) => (m.to ? null : { status: '실패', error: '학부모 연락처가 없습니다' }));
  const toSend = msgs.map((m, i) => ({ ...m, i })).filter((m) => !results[m.i]);

  const kstate = msgs.map(() => null), kmid = msgs.map(() => null);
  if (real && toSend.length) {
    const conf = kakaoConf(settings);
    const ka = toSend.map((m) => ({ ...m, tplId: kakaoTemplateOf(conf, m) })).filter((m) => m.tplId);
    if (ka.length) {
      const r = await kakaoSend(env, conf, ka);
      ka.forEach((m, k) => {
        if (r[k].ok) { results[m.i] = { status: '알림톡', error: null }; kstate[m.i] = '대기'; kmid[m.i] = r[k].mid; }
        else { kstate[m.i] = '문자로 대체'; m.kerr = r[k].error; }
      });
    }
    const sms = toSend.filter((m) => !results[m.i]);
    if (sms.length) {
      const r = await solapiSend(env, sms);
      sms.forEach((m, k) => {
        const ke = ka.find((x) => x.i === m.i);
        results[m.i] = ke ? { ...r[k], error: r[k].status === '실패' ? `알림톡 실패(${ke.kerr}) · 문자도 실패: ${r[k].error}` : `알림톡 실패(${ke.kerr}) → 문자로 보냄` } : r[k];
      });
    }
  } else {
    toSend.forEach((m) => (results[m.i] = { status: '미리보기', error: null }));
  }

  await db.batch(
    msgs.map((m, i) =>
      db
        .prepare(
          `INSERT INTO messages (kind, student_id, to_phone, body, status, error, sent_by, ref_type, ref_id, kakao_state, kakao_mid)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(m.kind, m.student_id ?? null, m.to || null, m.text, results[i].status, results[i].error, userId, m.ref_type ?? null, m.ref_id ?? null, kstate[i], kmid[i])
    )
  );
  return results;
}

export function fillTemplate(tpl, values) {
  return String(tpl).replace(/\{([^{}]+)\}/g, (all, k) => (k in values ? values[k] ?? '' : all));
}
