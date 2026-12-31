// 비밀번호 보기: 모든 비밀번호 칸 옆에 👁 버튼 (누르면 보이고, 다시 누르면 숨겨요)
(() => {
  const wrap = (inp) => {
    if (inp.dataset.pwEye) return;
    inp.dataset.pwEye = '1';
    const box = document.createElement('span');
    box.className = 'pw-wrap';
    inp.parentNode.insertBefore(box, inp);
    box.appendChild(inp);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pw-eye'; b.tabIndex = -1;
    b.title = '비밀번호 보기'; b.setAttribute('aria-label', '비밀번호 보기'); b.textContent = '👁';
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      b.classList.toggle('on', show);
      b.title = show ? '비밀번호 숨기기' : '비밀번호 보기';
      b.textContent = show ? '🙈' : '👁';
      inp.focus();
    };
    box.appendChild(b);
  };
  const scan = (root) => { if (root.querySelectorAll) root.querySelectorAll('input[type=password]').forEach(wrap); };
  const start = () => {
    scan(document);
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && (n.matches && n.matches('input[type=password]') ? wrap(n) : scan(n))))).observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
// 학원 관리 앱 - 화면
(() => {
  'use strict';

  // ───────── 기본 도구 ─────────
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const SUBJECTS = ['국어', '영어', '수학', '과학', '사회', '기타'];

  const state = { me: null, academy: '학원' };

  async function api(method, path, body) {
    const res = await fetch(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.status === 401 && !path.startsWith('/api/login') && !path.startsWith('/api/setup')) {
      state.me = null;
      showLogin();
      throw new Error(data.error || '로그인이 필요해요');
    }
    if (!res.ok) throw new Error(data.error || '오류가 났어요');
    return data;
  }

  // 버튼을 눌렀는데 오류가 나면 조용히 멈추지 않고 화면에 알려 줘요
  window.addEventListener('unhandledrejection', (e) => { const m = e.reason && e.reason.message; if (m) try { toast('오류: ' + m); } catch {} });
  function toast(msg) {
    const box = $('#toast');
    const d = document.createElement('div');
    d.textContent = msg;
    box.appendChild(d);
    setTimeout(() => d.remove(), 2800);
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function prettyDate(s) {
    if (!s) return '';
    const [y, m, d] = s.slice(0, 10).split('-').map(Number);
    const wd = WEEK[new Date(y, m - 1, d).getDay()];
    return `${m}월 ${d}일(${wd})`;
  }
  function prettyTime(s) {
    // DB 시간은 UTC 로 저장되어 있어 한국 시간으로 바꿔 보여 줍니다.
    if (!s) return '';
    const d = new Date(s.replace(' ', 'T') + 'Z');
    if (isNaN(d)) return s;
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  const fmtPhone = (p) => (!p ? '' : p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : p.length === 10 ? `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}` : p);
  const isOwner = () => state.me && state.me.role === 'owner';
  const isManager = () => state.me && state.me.role === 'teacher' && state.me.staff_role === 'manager';
  const canEditStudents = () => isOwner() || isManager(); // 원장·감독
  const roleLabel = (u) => (u.role === 'owner' ? '원장' : u.staff_role === 'manager' ? '감독' : '강사');
  const roleChip = (u) => (u.role === 'owner' ? '<span class="chip gold">원장</span>' : u.staff_role === 'manager' ? '<span class="chip blue">감독</span>' : '<span class="chip">강사</span>');
  const statusChip = (s) => {
    const map = { 출석: 'green', 지각: 'orange', 결석: 'red', 조퇴: 'blue', 미리보기: 'gold', 발송: 'green', 알림톡: 'green', 실패: 'red', 발송완료: 'green', 작성중: 'blue', 미작성: '', 재원: 'green', 휴원: 'orange', 퇴원: '', 높음: 'red', 주의: 'orange' };
    return `<span class="chip ${map[s] || ''}">${h(s)}</span>`;
  };
  // 선생님 사진 (없으면 이름 첫 글자)
  const avatar = (id, v, name, size = 28) => v
    ? `<img class="avatar" src="/api/photos/${id}?v=${v}" alt="${h(name)}" style="width:${size}px;height:${size}px">`
    : `<span class="avatar ini" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px">${h(String(name || '?').slice(0, 1))}</span>`;
  const withAvatar = (id, v, name, size = 22) => (name ? `<span class="who-tag">${avatar(id, v, name, size)}${h(name)}</span>` : '');

  // 사진 고르기 → 정사각형으로 잘라 작게 줄여서 올리기
  function pickPhoto(userId, done) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const url = URL.createObjectURL(file);
        const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('사진을 열 수 없어요')); i.src = url; });
        const S = 320, side = Math.min(img.width, img.height);
        const c = document.createElement('canvas');
        c.width = c.height = S;
        c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, S, S);
        URL.revokeObjectURL(url);
        const r = await api('PUT', `/api/users/${userId}/photo`, { data: c.toDataURL('image/jpeg', 0.85) });
        if (state.me && state.me.id === userId) state.me.photo_v = r.photo_v;
        toast('사진을 바꿨어요');
        done && done(r.photo_v);
      } catch (e) { toast(e.message); }
    };
    input.click();
  }

  // 반 시간표 글자: "월·수 18:00~20:00 / 금 19:00~21:00"
  const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
  function courseTimes(c) {
    let t = {};
    try { t = c.times ? JSON.parse(c.times) : {}; } catch {}
    const days = (c.days || '').split(',').filter(Boolean);
    const out = {};
    for (const d of DAYS) {
      if (t[d]) out[d] = { start: t[d].start || '', end: t[d].end || '' };
      else if (days.includes(d)) out[d] = { start: c.start_time || '', end: c.end_time || '' };
    }
    return out;
  }
  function scheduleText(c) {
    const t = courseTimes(c);
    const groups = [];
    for (const d of DAYS) {
      if (!t[d]) continue;
      const span = t[d].start ? `${t[d].start}${t[d].end ? '~' + t[d].end : ''}` : '';
      const g = groups.find((x) => x.span === span);
      if (g) g.days.push(d); else groups.push({ span, days: [d] });
    }
    return groups.map((g) => `${g.days.join('·')} ${g.span}`.trim()).join(' / ') || '-';
  }

  const errBox = (e) => `<div class="card empty">😥 ${h(e.message || e)}</div>`;

  // ───────── 모달 ─────────
  function modal({ title, body, submitText = '저장', wide = false, onSubmit, onOpen, foot }) {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `
      <form class="modal ${wide ? 'wide' : ''}" autocomplete="off">
        <div class="modal-head"><h3>${h(title)}</h3><button type="button" class="btn sm" data-close>닫기</button></div>
        <div class="modal-body">${body}<div class="err"></div></div>
        <div class="modal-foot">${foot || ''}<span class="space"></span>${onSubmit ? `<button class="btn primary" type="submit">${h(submitText)}</button>` : ''}</div>
      </form>`;
    document.body.appendChild(back);
    const form = $('form', back);
    const close = () => back.remove();
    $('[data-close]', back).onclick = close;
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!onSubmit) return;
      const btn = $('button[type=submit]', form);
      btn.disabled = true;
      $('.err', back).textContent = '';
      try {
        const data = Object.fromEntries(new FormData(form));
        const keep = await onSubmit(data, form, close);
        if (keep !== true) close();
      } catch (err) {
        $('.err', back).textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    };
    if (onOpen) onOpen(form, close);
    const first = $('input:not([type=hidden]):not([type=checkbox]), textarea, select', form);
    if (first) first.focus();
    return close;
  }

  // ───────── 로그인 / 처음 설정 ─────────
  async function showLogin() {
    const app = $('#app');
    let status = { needsSetup: false, academy_name: '' };
    try { status = await api('GET', '/api/setup-status'); } catch (e) {
      app.innerHTML = `<div class="auth"><div class="card"><h1>연결 오류</h1><p>${h(e.message)}</p></div></div>`;
      return;
    }
    document.title = '새솔 ALL IN ONE';
    if (status.needsSetup) {
      app.innerHTML = `
        <div class="auth"><form class="card" id="f">
          <h1>처음 오셨네요 👋</h1>
          <p>원장님 계정을 먼저 만들어 주세요. 선생님 계정은 들어가서 만들 수 있어요.</p>
          <label class="field"><span>학원 이름</span><input type="text" name="academy_name" value="${h(status.academy_name)}" required></label>
          <label class="field"><span>원장님 이름</span><input type="text" name="name" required></label>
          <label class="field"><span>아이디 (영어·숫자 3자 이상)</span><input type="text" name="login_id" required autocapitalize="off"></label>
          <label class="field"><span>비밀번호 (8자 이상)</span><input type="password" name="password" required minlength="8"></label>
          <label class="field"><span>비밀번호 한 번 더</span><input type="password" name="password2" required></label>
          <div class="err"></div>
          <button class="btn primary" style="width:100%;justify-content:center;margin-top:8px">원장 계정 만들기</button>
        </form></div>`;
      $('#f').onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        if (d.password !== d.password2) return ($('.err').textContent = '비밀번호 두 개가 서로 달라요');
        try {
          const r = await api('POST', '/api/setup', d);
          state.me = r.user;
          start();
        } catch (err) { $('.err').textContent = err.message; }
      };
      return;
    }
    app.innerHTML = `
      <div class="auth"><form class="card" id="f">
        <h1>${h(status.academy_name)}${SCORE ? ' 채점' : ''}</h1>
        <p>${SCORE ? '단어시험 채점 · 선생님 로그인' : '새솔 ALL IN ONE · 원장님·선생님 로그인'}</p>
        <label class="field"><span>아이디</span><input type="text" name="login_id" required autocapitalize="off" autocomplete="username"></label>
        <label class="field"><span>비밀번호</span><input type="password" name="password" required autocomplete="current-password"></label>
        <div class="err"></div>
        <button class="btn primary" style="width:100%;justify-content:center;margin-top:8px">로그인</button>
      </form></div>`;
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api('POST', '/api/login', Object.fromEntries(new FormData(e.target)));
        if (r.user.role === 'student') throw new Error('학생 계정은 학생 앱에서 로그인해 주세요');
        state.me = r.user;
        start();
      } catch (err) { $('.err').textContent = err.message; }
    };
  }

  // ───────── 메뉴 ─────────
  const NAV = [
    { group: null, items: [['', '🏠', '대시보드']] },
    { group: '원장 전용', owner: true, items: [['teachers', '👥', '선생님 계정'], ['work', '🏫', '학원 접속 기록'], ['courses', '🗂️', '반 관리'], ['timetable', '📅', '선생님 시간표'], ['periods', '🗓️', '피드백 기간'], ['bills', '🧾', '청구서 보내기'], ['receipts', '📒', '영수증 원부'], ['tuition', '📋', '교육비 납부 현황'], ['payimport', '💳', '결제·입금 대조'], ['finance', '💰', '매출·수익 🔒'], ['reports', '📊', '학습 보고서'], ['settings', '⚙️', '설정']] },
    { group: '학생 관리', items: [['attendance', '✅', '출결·수업 일지'], ['makeup', '🔁', '보강 수업'], ['online', '💻', 'LEDDI·과제반', 'owner'], ['word', '📝', '단어시험 채점'], ['exams', '🏆', '시험 점수'], ['analysis', '📑', '시험지 분석'], ['library', '📖', '도서 대여'], ['hwphotos', '📸', '숙제 사진'], ['logs', '📒', '일지 모아 보기'], ['progress', '📈', '진도표'], ['feedback', '📝', '피드백 작성'], ['risks', '🚨', '이탈 신호 관리'], ['messages', '📨', '피드백·문자 발송 기록'], ['consultations', '💬', '상담 정리']] },
    { group: '기본 정보', items: [['students', '🎒', '학생 명부'], ['schools', '🏫', '영주 학교 정보'], ['books', '📚', '교재 관리'], ['courses', '🗂️', '반 학생 넣기', 'manager']] },
  ];

  // 감독 계정이 볼 수 있는 화면: 대시보드 · 출결 · 단어시험 채점 · 문자 발송 기록 · 학생 명부(제한)
  const MANAGER_PAGES = ['', 'attendance', 'word', 'library', 'messages', 'students', 'schools', 'books', 'courses', 'me'];
  // 채점 전용 앱(/score): 메뉴 없이 채점 화면만
  const SCORE = window.APP_MODE === 'score';
  function renderScoreShell() {
    const me = state.me;
    $('#app').innerHTML = `
      <div class="score-shell" id="shell">
        <div class="score-top"><div class="brand-mark">채</div><div style="flex:1"><b>${h(state.academy)} 채점</b><div class="small">${h(me.name)} ${roleLabel(me)}</div></div>
          <button class="btn sm" id="pushBtn" title="알림 설정">🔔</button><button class="btn sm" id="logout">로그아웃</button></div>
        <main class="main" id="main"></main>
      </div>`;
    $('#pushBtn').onclick = (e) => { e.preventDefault(); pushModal(); };
    $('#logout').onclick = async () => { if (window.SaesolPush) await SaesolPush.disable().catch(() => {}); await api('POST', '/api/logout').catch(() => {}); state.me = null; location.hash = '#/'; showLogin(); };
  }
  function renderShell() {
    if (SCORE) return renderScoreShell();
    const me = state.me;
    $('#app').innerHTML = `
      <div class="shell" id="shell">
        <div class="topbar"><button id="menuBtn" aria-label="메뉴">☰</button><b>${h(state.academy)}</b></div>
        <aside class="side">
          <div class="brand"><div class="brand-mark">${h(state.academy.slice(0, 1))}</div><div><div class="brand-name">${h(state.academy)}</div><div class="brand-sub">새솔 ALL IN ONE</div></div></div>
          <nav class="nav">
            ${NAV.filter((g) => (!g.owner || me.role === 'owner') && (!isManager() || g.items.some((it) => MANAGER_PAGES.includes(it[0])))).map((g) => `
              <div class="nav-group ${g.owner ? 'owner' : ''}">
                ${g.group ? `<div class="nav-title">${g.owner ? '☆ ' : ''}${h(g.group)}</div>` : ''}
                ${g.items.filter((it) => (it[3] !== 'manager' || isManager()) && (it[3] !== 'owner' || me.role === 'owner') && (!isManager() || MANAGER_PAGES.includes(it[0]))).map(([k, ico, label]) => `<a href="#/${k}" data-nav="${k}"><span class="ico">${ico}</span>${h(isManager() && k === 'attendance' ? '출결' : label)}</a>`).join('')}
              </div>`).join('')}
          </nav>
          <div class="side-foot">
            <div class="who">${avatar(me.id, me.photo_v, me.name, 36)}<div>${h(me.name)} <small>${roleLabel(me)} · ${h(me.login_id)}</small></div></div>
            <nav class="nav"><a href="#" id="pushBtn"><span class="ico">🔔</span>알림 설정</a><a href="#/me"><span class="ico">🔑</span>내 정보·비밀번호</a><a href="#" id="logout"><span class="ico">🚪</span>로그아웃</a></nav>
          </div>
        </aside>
        <main class="main" id="main"></main>
      </div>`;
    $('#menuBtn').onclick = () => $('#shell').classList.toggle('menu-open');
    $('#pushBtn').onclick = (e) => { e.preventDefault(); $('#shell').classList.remove('menu-open'); pushModal(); };
    $('#logout').onclick = async (e) => {
      e.preventDefault();
      if (window.SaesolPush) await SaesolPush.disable().catch(() => {});
      await api('POST', '/api/logout').catch(() => {});
      state.me = null;
      location.hash = '#/';
      showLogin();
    };
  }

  // ───────── 주소에 따라 화면 바꾸기 ─────────
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, qs] = raw.split('?');
    const parts = path.split('/').filter(Boolean);
    return { parts, query: Object.fromEntries(new URLSearchParams(qs || '')) };
  }

  async function router() {
    if (!state.me) return;
    const { parts, query } = parseHash();
    const key = SCORE ? 'word' : parts[0] || '';
    if (key !== 'finance') finLock(false); // 매출 화면을 떠나면 바로 잠가요
    $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === key));
    if (!SCORE) $('#shell').classList.remove('menu-open');
    const main = $('#main');
    const page = PAGES[key];
    if (!page || (page.owner && !isOwner()) || (page.allow && !page.allow()) || (isManager() && !MANAGER_PAGES.includes(key))) {
      main.innerHTML = errBox('없는 화면이에요');
      return;
    }
    main.innerHTML = '<div class="muted">불러오는 중…</div>';
    window.scrollTo(0, 0);
    try {
      await page.render(main, parts.slice(1), query);
      addXlsButton(main, key);
    } catch (e) {
      main.innerHTML = errBox(e);
    }
  }
  const reload = () => router();
  // 표가 있는 화면에는 언제나 [⬇ 엑셀] 버튼을 달아요 (학생 명부·매출은 따로 있어요)
  const XLS_TITLES = { library: '도서대여', attendance: '출결', logs: '일지모아보기', progress: '진도표', messages: '문자발송기록', consultations: '상담', books: '교재', bills: '청구서', courses: '반', teachers: '선생님', risks: '이탈신호', payimport: '입금대조', feedback: '피드백' };
  function addXlsButton(main, key) {
    if (SCORE || key === 'students' || key === 'tuition' || key === 'finance' || key === 'timetable' || key === 'makeup' || key === 'online' || key === 'riy' || key === 'reports' || key === 'work' || key === 'schools' || key === '' || $('#xlsBtn', main)) return;
    const head = $('.page-head', main);
    if (!head) return;
    const btn = document.createElement('button');
    btn.className = 'btn'; btn.id = 'xlsBtn'; btn.textContent = '⬇ 엑셀';
    btn.onclick = () => {
      const tables = $$('table.list', main).filter((t) => t.offsetParent !== null);
      if (!tables.length) return toast('내려받을 표가 없어요');
      const title = XLS_TITLES[key] || (($('h1', head) || {}).textContent || '목록').trim();
      downloadXlsx(`${title}_${todayStr()}.xlsx`, tables.map((t, i) => ({ name: tables.length > 1 ? `${title} ${i + 1}` : title, rows: tableToRows(t) })));
    };
    const box = head.querySelector(':scope > .row') || head;
    box.appendChild(btn);
  }


  // ───────── 대시보드 ─────────
  // ───────── 요청사항 (원장 ↔ 선생님) ─────────
  const REQ_CLS = { 미완료: 'red', '확인 중': 'orange', '답변 중': 'blue', 완료: 'green' };
  function reqBoard(rq) {
    const tab = state.reqTab || 'received';
    const list = tab === 'sent' ? rq.sent : rq.received;
    const openR = rq.received.filter((r) => r.status !== '완료').length, openS = rq.sent.filter((r) => r.status !== '완료').length;
    const owner = isOwner();
    const item = (r) => {
      const who = tab === 'sent' ? `→ ${r.to_id ? h(r.to_name || '') : '모든 선생님'}` : `${h(r.from_name)}${r.from_role === 'owner' ? ' (원장)' : ''}${r.to_id ? '' : ' → 모든 선생님'}`;
      return `<div class="req-item ${r.status === '완료' ? 'done' : ''}" data-rid="${r.id}">
        <div class="row" style="gap:8px"><span class="chip ${REQ_CLS[r.status] || ''}">${h(r.status)}</span><b>${who}</b><span class="small muted">${prettyTime(r.created_at)}</span><span class="space"></span>
          ${tab === 'sent' || owner ? `<button class="btn sm" data-rqdel="${r.id}" title="지우기">✕</button>` : ''}</div>
        <div class="req-content">${h(r.content)}</div>
        <div class="req-reply row">
          <select data-rqstatus>${rq.statuses.map((x) => `<option ${x === r.status ? 'selected' : ''}>${x}</option>`).join('')}</select>
          <input type="text" data-rqreply value="${h(r.reply || '')}" placeholder="회신 메모 (예: 내일까지 할게요)">
          <button class="btn sm primary" data-rqsave>저장</button></div>
        ${r.reply ? `<div class="small muted">💬 ${h(r.reply_name || '')} · ${r.replied_at ? prettyTime(r.replied_at) : ''}</div>` : ''}
      </div>`;
    };
    return `<div class="card mt reqboard">
      <div class="row"><h2 style="margin:0">📨 요청사항</h2>
        <div class="tabs" style="margin-left:8px"><button class="btn sm ${tab === 'received' ? 'primary' : ''}" data-rqtab="received">받은 요청${openR ? ` <span class="chip red" style="padding:0 6px">${openR}</span>` : ''}</button><button class="btn sm ${tab === 'sent' ? 'primary' : ''}" data-rqtab="sent">보낸 요청${openS ? ` ${openS}` : ''}</button></div>
        <span class="space"></span><button class="btn sm primary" id="rqNew">＋ ${owner ? '선생님께 요청' : '원장님께 요청'}</button></div>
      <div class="mt-s">${list.map(item).join('') || `<div class="small muted" style="padding:8px 2px">${tab === 'sent' ? '보낸 요청이 없어요' : '받은 요청이 없어요'}</div>`}</div>
      <div class="small muted">완료된 요청은 2주 동안 보이고 사라져요.</div></div>`;
  }
  function wireReqBoard(box, rq, redraw) {
    $$('[data-rqtab]', box).forEach((b) => (b.onclick = () => { state.reqTab = b.dataset.rqtab; redraw(); }));
    $('#rqNew', box).onclick = () => modal({
      title: isOwner() ? '선생님께 요청 남기기' : '원장님께 요청 남기기',
      body: `${isOwner() ? `<div class="field"><span>누구에게? <span class="small muted">(여러 명 골라도 돼요 · 아무도 안 고르면 모든 선생님)</span></span>
          <div class="chips mt-s">${rq.people.map((p) => `<label class="pick"><input type="checkbox" class="rqto" value="${p.id}" hidden>${h(p.name)}${p.staff_role === 'manager' ? ' (감독)' : ''}</label>`).join('')}</div></div>` : ''}
        <label class="field"><span>요청 내용</span><textarea name="content" required placeholder="${isOwner() ? '예: 이번 주 금요일까지 중2 시험 범위 정리해 주세요' : '예: 3층 교실 프린터 토너가 떨어졌어요'}"></textarea></label>`,
      onOpen: (f) => $$('.rqto', f).forEach((c) => (c.onchange = () => c.parentElement.classList.toggle('on', c.checked))),
      onSubmit: async (d, f) => {
        const ids = $$('.rqto:checked', f).map((c) => Number(c.value));
        const r = await api('POST', '/api/requests', { content: d.content, ...(ids.length ? { to_ids: ids } : {}) });
        state.reqTab = 'sent'; toast(ids.length > 1 ? `${ids.length}명에게 요청을 남겼어요` : '요청을 남겼어요'); redraw();
      },
    });
    $$('[data-rqsave]', box).forEach((b) => (b.onclick = async () => {
      const it = b.closest('.req-item');
      try { await api('PATCH', `/api/requests/${it.dataset.rid}`, { status: $('[data-rqstatus]', it).value, reply: $('[data-rqreply]', it).value }); toast('저장했어요'); redraw(); } catch (e) { toast(e.message); }
    }));
    $$('[data-rqreply]', box).forEach((i) => (i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('[data-rqsave]', i.closest('.req-item')).click(); } }));
    $$('[data-rqdel]', box).forEach((b) => (b.onclick = async () => { if (!confirm('이 요청을 지울까요?')) return; await api('DELETE', `/api/requests/${b.dataset.rqdel}`); redraw(); }));
  }

  // ───────── 미이행 숙제 (대시보드) ─────────
  function hwBoard(d) {
    const byStu = new Map();
    for (const x of d.open) { if (!byStu.has(x.student_id)) byStu.set(x.student_id, []); byStu.get(x.student_id).push(x); }
    const groups = [...byStu.values()].sort((a, b) => b.length - a.length || b[0].days - a[0].days);
    return `<div class="card hwboard" style="margin-bottom:14px">
      <div class="row"><h2 style="margin:0">📋 미이행 숙제 <span class="${d.open.length ? 'red-t' : ''}">${d.open.length}건</span></h2><span class="small muted">${byStu.size}명 · 해 왔으면 ✓를 누르세요 → 수업 일지에 자동 반영돼요</span><span class="space"></span>
        ${d.open.length ? `<button class="btn sm" id="hwXls">⬇ 엑셀</button>` : ''}</div>
      ${d.unchecked.length ? `<div class="banner warn mt-s">🔎 <b>아직 검사 안 한 숙제 ${d.unchecked.length}건</b> — ${d.unchecked.map((u) => `<a href="#/attendance?date=${u.next_date}&course=${u.course_id}">${h(u.course_name)} ${prettyDate(u.src_date)} 숙제${isOwner() || isManager() ? ` (${h(u.teacher_name || '-')})` : ''}</a>`).join(' · ')}</div>` : ''}
      ${groups.map((list) => { const f = list[0]; return `<div class="hw-stu">
        <div class="row" style="gap:8px">${sAvatar({ id: f.student_id, name: f.student_name, photo_v: f.student_photo_v }, 28)}<b><a href="#/students/${f.student_id}">${h(f.student_name)}</a></b>
          <span class="small muted">${h(f.course_name)}${isOwner() || isManager() ? ` · ${h(f.teacher_name || '')}` : ''}</span>${f.miss30 >= 3 ? `<span class="chip red">최근 30일 ${f.miss30}번 안 해 옴</span>` : ''}<span class="space"></span>
          ${list.length > 1 ? `<button class="btn sm primary" data-hwdoneall="${list.map((x) => x.id).join(',')}">✓ 모두 해 옴</button>` : ''}</div>
        ${list.map((x) => `<div class="row hw-item"><span class="chip ${x.status === '×' ? 'red' : 'orange'}">${x.status === '×' ? '안 함' : '덜 함'}</span>
          <span style="flex:1">${h(x.item_text || '숙제')} <span class="small muted">· ${prettyDate(x.src_date)} 숙제 · ${prettyDate(x.check_date)} 검사</span>${x.days >= 3 ? ` <span class="small red-t">${x.days}일째</span>` : ''}</span>
          <button class="btn sm" data-hwdone="${x.id}">✓ 해 옴</button></div>`).join('')}
      </div>`; }).join('') || '<div class="small muted mt-s">미이행 숙제가 없어요 👏</div>'}
    </div>`;
  }
  function wireHwBoard(box, redraw) {
    $$('[data-hwdone]', box).forEach((b) => (b.onclick = async () => { try { await api('POST', `/api/hwchecks/${b.dataset.hwdone}/done`, {}); toast('해 온 것으로 바꿨어요 · 수업 일지에도 반영됐어요'); redraw(); } catch (e) { toast(e.message); } }));
    $$('[data-hwdoneall]', box).forEach((b) => (b.onclick = async () => { try { const r = await api('POST', '/api/hwchecks/done-many', { ids: b.dataset.hwdoneall.split(',').map(Number) }); toast(`${r.count}건 해 온 것으로 바꿨어요`); redraw(); } catch (e) { toast(e.message); } }));
    if ($('#hwXls', box)) $('#hwXls', box).onclick = async () => {
      const d = await api('GET', '/api/hwchecks/pending');
      downloadXlsx(`미이행숙제_${todayStr()}.xlsx`, [{ name: '미이행 숙제', rows: [['학생', '반', '선생님', '숙제', '숙제 낸 날', '검사한 날', '결과', '밀린 날 수', '최근 30일 미이행'], ...d.open.map((x) => [x.student_name, x.course_name, x.teacher_name || '', x.item_text || '', x.src_date, x.check_date, x.status === '×' ? '안 함' : '덜 함', x.days, x.miss30])] }]);
    };
  }

  // ───────── 오늘 할 일 (대시보드) ─────────
  const REPEAT_TXT = (t) => t.repeat === 'daily' ? '매일' : t.repeat === 'weekly' ? `매주 ${t.days}` : prettyDate(t.date);
  function taskModal(t, scope, staff, done) {
    const academy = scope === 'academy';
    const days = (t && t.days ? t.days.split(',') : []);
    modal({
      title: t ? '할 일 고치기' : academy ? '학원 업무 추가' : '내 할 일 추가',
      body: `
        <label class="field"><span>할 일</span><input type="text" name="title" required value="${h(t ? t.title : '')}" placeholder="${academy ? '예: 교실 정리·소등 확인' : '예: 중2 시험지 출력'}"></label>
        <label class="field"><span>자세한 내용 <span class="muted small">(없어도 돼요)</span></span><input type="text" name="memo" value="${h(t ? t.memo || '' : '')}"></label>
        ${academy ? `<label class="field"><span>누가 하나요?</span><select name="assignee_id"><option value="">모든 선생님 (각자 해요)</option>${staff.map((u) => `<option value="${u.id}" ${t && t.assignee_id === u.id ? 'selected' : ''}>${h(u.name)}${u.role === 'owner' ? ' (원장)' : u.staff_role === 'manager' ? ' (감독)' : ''}</option>`).join('')}</select></label>` : ''}
        <div class="field"><span>언제 하나요?</span>
          <div class="seg"><label><input type="radio" name="repeat" value="once" ${!t || t.repeat === 'once' ? 'checked' : ''}> 하루만</label><label><input type="radio" name="repeat" value="daily" ${t && t.repeat === 'daily' ? 'checked' : ''}> 매일</label><label><input type="radio" name="repeat" value="weekly" ${t && t.repeat === 'weekly' ? 'checked' : ''}> 요일 고르기</label></div></div>
        <label class="field" data-w="once"><span>날짜 <span class="muted small">(못 끝내면 다음 날로 넘어와요)</span></span><input type="date" name="date" value="${t ? t.date : todayStr()}"></label>
        <div class="field" data-w="weekly"><span>요일</span><div class="days">${DAYS.map((x) => `<label class="${days.includes(x) ? 'on' : ''}"><input type="checkbox" name="wd" value="${x}" ${days.includes(x) ? 'checked' : ''}> ${x}</label>`).join('')}</div></div>
        ${academy ? `<label class="field row" style="gap:8px"><input type="checkbox" name="needs_report" ${t && t.needs_report ? 'checked' : ''} style="width:auto"> <span><b>원장에게 보고가 필요한 업무</b><br><span class="small muted">끝낼 때 보고 내용을 적어야 하고, 원장님 대시보드에 "보고 도착" 알림이 떠요</span></span></label>` : ''}`,
      onOpen: (f) => {
        const sync = () => { const r = $('input[name=repeat]:checked', f).value; $$('[data-w]', f).forEach((x) => (x.style.display = x.dataset.w === r ? '' : 'none')); };
        $$('input[name=repeat]', f).forEach((x) => (x.onchange = sync)); sync();
        $$('input[name=wd]', f).forEach((c) => (c.onchange = () => c.parentElement.classList.toggle('on', c.checked)));
      },
      onSubmit: async (d, f) => {
        const body = { scope, title: d.title, memo: d.memo, assignee_id: d.assignee_id, repeat: d.repeat, date: d.date, needs_report: !!d.needs_report, days: $$('input[name=wd]:checked', f).map((c) => c.value).join(',') };
        if (t) await api('PATCH', `/api/tasks/${t.id}`, body); else await api('POST', '/api/tasks', body);
        toast('저장했어요'); done();
      },
    });
  }
  function taskManageModal(scope, done) {
    const academy = scope === 'academy';
    modal({
      title: academy ? '학원 업무 관리' : '내 할 일 관리', wide: true,
      body: '<div id="tmList">불러오는 중…</div>',
      onOpen: async (f, close) => {
        const draw = async () => {
          const r = await api('GET', '/api/tasks');
          const list = academy ? r.academy : r.personal;
          $('#tmList', f).innerHTML = `<button type="button" class="btn sm primary" id="tmAdd">＋ ${academy ? '학원 업무' : '할 일'} 추가</button>
            ${list.length ? `<table class="list mt"><thead><tr><th>할 일</th>${academy ? '<th>담당</th>' : ''}<th>언제</th>${academy ? '<th>보고</th>' : ''}<th></th></tr></thead><tbody>${list.map((t) => `<tr>
              <td><b>${h(t.title)}</b>${t.memo ? `<div class="small muted">${h(t.memo)}</div>` : ''}</td>${academy ? `<td style="white-space:nowrap">${h(t.assignee_name || '모든 선생님')}</td>` : ''}
              <td style="white-space:nowrap">${REPEAT_TXT(t)}</td>${academy ? `<td>${t.needs_report ? '<span class="chip orange">보고</span>' : '-'}</td>` : ''}
              <td style="text-align:right;white-space:nowrap"><button type="button" class="btn sm" data-tme="${t.id}">고치기</button> <button type="button" class="btn sm danger" data-tmd="${t.id}">삭제</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">아직 없어요</div>'}`;
          $('#tmAdd', f).onclick = () => { close(); taskModal(null, scope, r.staff || [], () => { done(); taskManageModal(scope, done); }); };
          $$('[data-tme]', f).forEach((b) => (b.onclick = () => { close(); taskModal(list.find((x) => x.id === Number(b.dataset.tme)), scope, r.staff || [], () => { done(); taskManageModal(scope, done); }); }));
          $$('[data-tmd]', f).forEach((b) => (b.onclick = async () => { if (!confirm('이 할 일을 지울까요?')) return; await api('DELETE', `/api/tasks/${b.dataset.tmd}`); done(); draw(); }));
        };
        draw();
      },
    });
  }
  async function renderTodo(box) {
    const d = await api('GET', '/api/tasks/today');
    const owner = isOwner();
    const draw = () => renderTodo(box);
    const item = (t) => {
      const dn = t.done;
      const rep = t.scope === 'academy' && t.needs_report;
      const state = !dn ? '' : rep ? (dn.report_status === 'checked' ? '<span class="chip green">✓ 원장님 확인</span>' : '<span class="chip orange">보고 완료 · 확인 기다리는 중</span>') : '<span class="chip green">완료</span>';
      return `<div class="todo-item ${dn ? 'done' : ''}">
        <button class="todo-check ${dn ? 'on' : ''}" data-tdone="${t.id}" data-date="${t.done_date}" title="${dn ? '완료 취소' : '완료'}">${dn ? '✓' : ''}</button>
        <div style="flex:1"><div class="row" style="gap:6px"><span class="todo-title">${h(t.title)}</span>${rep ? '<span class="chip orange">보고 필요</span>' : ''}${t.late ? `<span class="chip red">${prettyDate(t.date)}부터 밀림</span>` : ''}${t.repeat !== 'once' ? `<span class="small muted">${REPEAT_TXT(t)}</span>` : ''}${state}</div>
          ${t.memo ? `<div class="small muted">${h(t.memo)}</div>` : ''}${dn && dn.report ? `<div class="follow">📝 ${h(dn.report)}</div>` : ''}</div></div>`;
    };
    const academy = d.mine.filter((t) => t.scope === 'academy'), personal = d.mine.filter((t) => t.scope === 'personal');
    const left = d.mine.filter((t) => !t.done).length;
    const reports = d.reports || [];
    const checkedNew = d.mine.filter((t) => t.done && t.done.report_status === 'checked' && t.done.checked_at && t.done_date === d.date);
    const sec = owner ? await api('GET', '/api/security/alerts').catch(() => ({ count: 0, events: [] })) : { count: 0, events: [] };
    const rf = await api('GET', '/api/risks/flags').catch(() => ({ flags: [] }));
    const rq = await api('GET', '/api/requests').catch(() => ({ received: [], sent: [], people: [], statuses: [] }));
    const hwp = await api('GET', '/api/hwchecks/pending').catch(() => ({ open: [], unchecked: [] }));
    const rts = await api('GET', '/api/word/retests').then((r) => r.retests.filter((t) => t.retest_at && t.retest_at.slice(0, 10) <= d.date)).catch(() => []);
    box.innerHTML = `
      ${sec.count ? `<div class="banner" style="background:#fde3e1;border-color:#f3b0aa;color:#7a1a12;margin-bottom:14px">🚨 <b>보안 알림 ${sec.count}건</b> — ${sec.events.slice(0, 3).map((e) => `${prettyTime(e.created_at)} ${h(e.kind)} (${h(e.device)})`).join(' · ')}
        <div class="small" style="margin-top:4px">원장님이 아니라면 <b>내 정보에서 로그인 비밀번호</b>와 <b>매출 비밀번호</b>를 바로 바꿔 주세요. <button class="btn sm" id="secSeen" style="margin-left:6px">확인했어요</button></div></div>` : ''}
      ${rf.flags.length ? `<div class="card riskboard" style="margin-bottom:14px"><div class="row"><h2 style="margin:0">🚨 이탈 신호 <span class="red-t">${rf.flags.length}건</span></h2><span class="small muted">해지할 때까지 계속 떠 있어요</span><span class="space"></span><a class="btn sm" href="#/risks">전체 보기</a></div>
        ${rf.flags.map((x) => `<div class="hw-stu"><div class="row" style="gap:8px">${sAvatar({ id: x.student_id, name: x.student_name, photo_v: x.photo_v }, 28)}<b><a href="#/students/${x.student_id}">${h(x.student_name)}</a></b>${x.subjects ? x.subjects.split(', ').map((sb) => `<span class="chip red">${h(sb)}</span>`).join('') : '<span class="chip red">전체</span>'}<span class="small muted">${h(x.created_by_name || '')} 표시 · ${prettyTime(x.created_at)}</span><span class="space"></span><button class="btn sm danger-ghost" data-rfres="${x.id}">🔓 해지</button></div>
          <div style="margin:4px 0 0 36px">${h(x.reason)}</div><div class="small muted" style="margin-left:36px">수강: ${h(x.courses || '-')}</div></div>`).join('')}</div>` : ''}
      ${hwp.open.length || hwp.unchecked.length ? hwBoard(hwp) : ''}
      ${rts.length ? `<div class="card" style="margin-bottom:14px"><div class="row"><h2 style="margin:0">🔤 오늘 영어 재시험 ${rts.length}명</h2><span class="space"></span><a class="btn sm" href="#/word">재시험 일정 전체 보기</a></div>${retestBoard(rts, true)}</div>` : ''}
      ${reports.length ? `<div class="banner warn">📨 <b>보고 도착 ${reports.length}건</b> — 아래 "보고 도착"에서 확인해 주세요</div>` : ''}
      <div class="grid ${owner ? 'g2' : ''}">
        <div class="card">
          <div class="row"><h2 style="margin:0">✅ 오늘 할 일</h2><span class="small muted">${left ? `${left}개 남음` : d.mine.length ? '다 했어요 👏' : ''}</span><span class="space"></span>
            <button class="btn sm" id="tdMine">＋ 내 할 일</button></div>
          ${academy.length ? `<div class="small muted mt">🏫 학원 업무</div>${academy.map(item).join('')}` : ''}
          <div class="small muted mt">🙋 내 할 일 <a href="javascript:void 0" id="tdMineMng" class="small">관리</a></div>
          ${personal.length ? personal.map(item).join('') : '<div class="small muted" style="padding:6px 2px">없어요. [＋ 내 할 일]로 추가해 보세요.</div>'}
        </div>
        ${owner ? `<div class="card">
          <div class="row"><h2 style="margin:0">🏫 학원 업무 현황</h2><span class="space"></span><button class="btn sm primary" id="tdAcad">＋ 학원 업무</button><button class="btn sm" id="tdAcadMng">관리</button></div>
          ${reports.length ? `<div class="mt"><b>📨 보고 도착</b>${reports.map((r) => `<div class="todo-item"><div style="flex:1"><div class="row" style="gap:6px">${withAvatar(r.user_id, r.user_photo_v, r.user_name, 20)}<b>${h(r.title)}</b><span class="small muted">${prettyDate(r.date)} ${prettyTime(r.done_at)}</span></div><div class="follow">📝 ${h(r.report || '')}</div></div><button class="btn sm primary" data-rchk="${r.id}">확인</button></div>`).join('')}</div>` : ''}
          ${d.board.length ? `<div class="mt">${d.board.map((t) => `<div class="todo-item"><div style="flex:1">
            <div class="row" style="gap:6px"><b>${h(t.title)}</b>${t.needs_report ? '<span class="chip orange">보고</span>' : ''}<span class="small muted">${REPEAT_TXT(t)}</span><span class="space"></span><span class="chip ${t.done_count === t.people.length && t.people.length ? 'green' : ''}">${t.done_count}/${t.people.length} 완료</span></div>
            <div class="todo-people">${t.people.map((p) => `<span class="chip ${p.done ? (p.report_status === 'sent' ? 'orange' : 'green') : ''}">${p.done ? '✓' : '·'} ${h(p.name)}</span>`).join('') || '<span class="small muted">담당 선생님이 없어요</span>'}</div></div></div>`).join('')}</div>`
            : '<div class="empty">오늘 정해 둔 학원 업무가 없어요. [＋ 학원 업무]로 선생님들 업무를 정해 보세요.</div>'}
        </div>` : ''}
      </div>
      ${reqBoard(rq)}`;
    wireReqBoard(box, rq, draw);
    $$('[data-rgo]', box).forEach((b) => (b.onclick = () => (location.hash = `#/word?date=${todayStr()}&course=${b.dataset.course}&re=${b.dataset.rgo}`)));
    wireHwBoard(box, draw);
    $$('[data-rfres]', box).forEach((b) => (b.onclick = () => modal({
      title: '이탈 신호 해지', submitText: '해지',
      body: `<label class="field"><span>어떻게 해결됐나요? (선택)</span><textarea name="resolution" placeholder="예: 상담 후 계속 다니기로 함"></textarea></label>`,
      onSubmit: async (d) => { await api('PATCH', `/api/risks/${b.dataset.rfres}`, d); toast('이탈 신호를 해지했어요'); draw(); },
    })));
    if ($('#secSeen', box)) $('#secSeen', box).onclick = async () => { await api('POST', '/api/security/alerts/seen'); draw(); };
    $('#tdMine', box).onclick = () => taskModal(null, 'personal', [], draw);
    $('#tdMineMng', box).onclick = () => taskManageModal('personal', draw);
    if (owner) {
      $('#tdAcad', box).onclick = () => taskModal(null, 'academy', d.staff, draw);
      $('#tdAcadMng', box).onclick = () => taskManageModal('academy', draw);
      $$('[data-rchk]', box).forEach((b) => (b.onclick = async () => { await api('POST', `/api/task-done/${b.dataset.rchk}/check`); toast('확인했어요'); draw(); }));
    }
    $$('[data-tdone]', box).forEach((b) => (b.onclick = async () => {
      const t = d.mine.find((x) => x.id === Number(b.dataset.tdone));
      if (t.done) { await api('DELETE', `/api/tasks/${t.id}/done?date=${b.dataset.date}`); return draw(); }
      if (t.scope === 'academy' && t.needs_report) {
        return modal({
          title: `원장님께 보고 · ${t.title}`, submitText: '완료하고 보고 보내기',
          body: `<label class="field"><span>어떻게 했는지 적어 주세요</span><textarea name="report" required placeholder="예: 3층 교실 정리 끝, 프린터 토너 부족해요"></textarea></label>`,
          onSubmit: async (f) => { await api('POST', `/api/tasks/${t.id}/done`, { date: b.dataset.date, report: f.report }); toast('보고를 보냈어요'); draw(); },
        });
      }
      await api('POST', `/api/tasks/${t.id}/done`, { date: b.dataset.date });
      draw();
    }));
  }


  // ───────── 수강 강좌 수 표 (원장 대시보드·매출 화면) ─────────
  function countCardHtml(cc, id) {
    if (!cc) return '';
    const sj = cc.subjects;
    return `<div class="card mt" id="${id}">
      <div class="row"><h2 style="margin:0">📚 수강 강좌 수 <span class="chip green" style="vertical-align:middle">총 ${cc.total}강좌 · ${cc.students}명</span></h2><span class="space"></span><button class="btn sm" data-ccex>빼는 반 고르기</button></div>
      <div class="table-wrap mt"><table class="list cc-table" id="${id}Tbl"><thead><tr><th>구분</th>${sj.map((x) => `<th>${x}</th>`).join('')}<th>합계</th><th>학생 수</th></tr></thead><tbody>
        ${cc.table.map((r) => `<tr><td><b>${r.level}</b></td>${sj.map((x) => `<td>${r[x] || 0}</td>`).join('')}<td><b>${r.합계}</b></td><td>${r.students}명</td></tr>`).join('')}
        <tr style="background:#eef6e3"><td><b>합계</b></td>${sj.map((x) => `<td><b>${cc.col[x] || 0}</b></td>`).join('')}<td><b>${cc.total}</b></td><td><b>${cc.students}명</b></td></tr>
      </tbody></table></div>
      <h3 style="margin:16px 0 0">👩‍🏫 선생님별 강좌 수</h3>
      <div class="table-wrap mt"><table class="list cc-table" id="${id}T"><thead><tr><th>선생님</th>${cc.levels.map((x) => `<th>${x}</th>`).join('')}${sj.map((x) => `<th>${x}</th>`).join('')}<th>합계</th><th>반</th><th>학생 수</th></tr></thead><tbody>
        ${cc.by_teacher.map((t) => `<tr><td style="white-space:nowrap">${t.teacher_id ? withAvatar(t.teacher_id, t.photo_v, t.name, 22) : h(t.name)}</td>${cc.levels.map((x) => `<td>${t.levels[x] || 0}</td>`).join('')}${sj.map((x) => `<td>${t.subjects[x] || 0}</td>`).join('')}<td><b>${t.total}</b></td><td>${t.courses}</td><td>${t.students}명</td></tr>`).join('') || `<tr><td colspan="${cc.levels.length + sj.length + 4}" class="empty">아직 반에 학생이 없어요</td></tr>`}
      </tbody></table></div>
      <div class="small muted mt">재원생이 듣는 반을 한 명·한 반씩 셌어요 (예: 한 학생이 영어·수학을 들으면 2강좌). 유치·초·중·고는 학생 학년으로 나눠요 (유치부는 학년에 '유치' 또는 '7세'처럼 적어 주세요).
        ${cc.excluded.length ? `<br>🚫 세지 않는 반: <b>${cc.excluded.map((c) => `${h(c.name)} (${c.n}명)`).join(', ')}</b>` : ''}</div>
    </div>`;
  }
  function wireCountCard(root, cc, save, rerender) {
    const b = root && $('[data-ccex]', root);
    if (!b) return;
    b.onclick = () => modal({
      title: '강좌 수에서 뺄 반 고르기', submitText: '저장',
      body: `<p class="small muted">체크한 반의 학생은 강좌 수에 넣지 않아요. (매출 계산에는 영향이 없어요)</p>
        <div style="max-height:50vh;overflow:auto">${cc.courses.map((c) => `<label class="row" style="padding:6px 2px;border-bottom:1px solid var(--line);gap:8px"><input type="checkbox" name="ex" value="${c.id}" ${c.off ? 'checked' : ''} style="width:auto"><b>${h(c.name)}</b><span class="small muted">${h(c.subject)} · ${c.n}명</span></label>`).join('') || '<div class="empty">운영 중인 반이 없어요</div>'}</div>`,
      onSubmit: async (f, form) => {
        const ids = $$('input[name=ex]:checked', form).map((x) => Number(x.value));
        const r = await save(ids);
        toast('저장했어요'); rerender(r);
      },
    });
  }
  async function pageDashboard(el) {
    const d = await api('GET', '/api/dashboard');
    const s = d.stats;
    const greet = d.user.role === 'owner' ? `${h(d.user.name)} 원장님, 오늘도 좋은 하루 되세요.` : d.user.staff_role === 'manager' ? `${h(d.user.name)} 감독님, 오늘도 잘 부탁드려요.` : `${h(d.user.name)}쌤, 오늘도 잘 부탁드려요.`;
    const [y, m, dd] = d.today.split('-');
    const alertTxt = s.today_alerts.length ? s.today_alerts.map((a) => `${a.status} ${a.n}`).join(' · ') : '지각·결석 없음';
    const checked = s.today_courses.filter((c) => c.checked_count > 0 || c.online).length;
    const MG = isManager();
    const ml = MG ? [] : d.missing_logs || [];
    el.innerHTML = `
      ${ml.length ? `<div class="banner warn">📘 <b>아직 안 쓴 수업 일지 ${ml.length}개</b> — ${ml.slice(0, 3).map((m) => `<a href="#/attendance?date=${m.date}&course=${m.course_id}">${prettyDate(m.date)} ${h(m.course_name)}${isOwner() || isManager() ? ` (${h(m.teacher_name || '')})` : ''}</a>`).join(', ')}${ml.length > 3 ? ` 외 ${ml.length - 3}개` : ''} <a href="#/logs" class="space-l">모아 보기 →</a></div>` : ''}
      ${d.send_mode === 'preview' ? `<div class="banner info">🔔 지금은 <b>미리보기 모드</b>예요. 문자가 실제로 나가지 않고 발송 기록에만 남아요.${isOwner() ? ' <a href="#/settings">설정에서 바꾸기</a>' : ''}</div>` : ''}
      <section class="hero">
        <div class="date">${y}년 ${Number(m)}월 ${Number(dd)}일 ${d.weekday}요일</div>
        <div class="hero-who">${avatar(d.user.id, d.user.photo_v, d.user.name, 54)}<h1>${greet}</h1></div>
        ${d.mottos.length ? `<div class="mottos">${d.mottos.map((t, i) => `<div class="motto"><small>0${i + 1}</small><div>${h(t)}</div></div>`).join('')}</div>` : ''}
      </section>

      <div id="todo" class="mt"></div>

      ${d.periods.length && !MG ? `<div class="grid g3 mt">${d.periods.map((p) => `
        <a class="card dcard ${p.phase}" href="#/feedback?period=${p.id}">
          <div>
            <div class="t">📝 ${h(p.title)}</div>
            <div class="s">${prettyDate(p.start_date)} ~ ${prettyDate(p.end_date)}</div>
            <div class="s">${p.phase === 'overdue' ? `마감이 지났어요 · ${p.unsent}건 아직 안 보냄` : p.phase === 'open' ? `${p.total}건 중 ${p.unsent}건 남음` : '곧 시작해요'}</div>
          </div>
          <div class="dbadge"><small>${h(p.badge)}</small><b>${h(p.dday)}</b></div>
        </a>`).join('')}</div>` : ''}

      <div class="grid ${s.count_hidden ? 'g3' : 'g4'} mt">
        ${s.count_hidden ? '' : `<div class="card stat"><div class="label">🎒 재원생</div><div class="num">${s.students}<small>명</small></div><div class="sub">이번 달 신규 ${s.new_this_month}명</div></div>`}
        <a class="card stat" href="#/attendance" style="text-decoration:none"><div class="label">📅 오늘 수업</div><div class="num">${s.today_courses.length}<small>개</small></div><div class="sub">출결 완료 ${checked} · 남음 ${s.today_courses.length - checked}</div></a>
        <a class="card stat ${s.today_alerts.length ? 'warn' : ''}" href="#/attendance" style="text-decoration:none"><div class="label">🔔 오늘 출결 알림</div><div class="num">${s.today_alerts.reduce((a, b) => a + b.n, 0)}<small>건</small></div><div class="sub">${h(alertTxt)}</div></a>
        ${MG ? '' : `<a class="card stat ${s.risk_high ? 'warn' : ''}" href="#/risks" style="text-decoration:none"><div class="label">🚨 이탈 신호</div><div class="num">${s.risk_total}<small>명</small></div><div class="sub">높음 ${s.risk_high} · 상담 후속 ${s.consult_pending}건${s.consult_due ? ` <b style="color:#d33">(오늘까지 ${s.consult_due}건)</b>` : ''}</div></a>`}
      </div>
      <div id="workCard"></div>
      <div id="hwpDash"></div>
      <div id="scDash"></div>
      ${d.online_open ? `<div class="card mt mk-banner"><b>💻 LEDDI</b><span class="chip red">밀린 과제 ${d.online_open}건</span><span class="small muted">마감이 지났는데 체크 안 했거나 △·×인 과제</span><span class="space"></span><a class="btn sm" href="#/online">LEDDI 과제 →</a></div>` : ''}
      ${d.makeups && (d.makeups.today.length || d.makeups.todo || (d.makeups.soon || []).length) ? `<div class="card mt mk-banner"><b>🔁 보강</b>${d.makeups.today.length ? '<span class="small muted">오늘</span>' : ''}${d.makeups.today.map((m) => `<span class="chip ${m.status === '완료' ? 'green' : ''}">${h(m.start_time || '')} ${h(m.course_name || '반 없음')} · ${m.n}명${isOwner() && m.teacher_name ? ` · ${h(m.teacher_name)}` : ''}${m.status === '완료' ? ' ✓' : ''}</span>`).join('')}${(d.makeups.soon || []).length ? '<span class="small muted">다가오는</span>' : ''}${(d.makeups.soon || []).map((m) => `<span class="chip blue">${h(prettyDate(m.date))} ${h(m.start_time || '')} ${h(m.course_name || '반 없음')} · ${m.n}명${isOwner() && m.teacher_name ? ` · ${h(m.teacher_name)}` : ''}</span>`).join('')}${d.makeups.todo ? `<span class="chip red">일지 안 쓴 보강 ${d.makeups.todo}건</span>` : ''}<span class="space"></span><a class="btn sm" href="#/makeup">보강 수업 →</a></div>` : ''}
      ${d.course_count ? countCardHtml(d.course_count, 'ccDash') : ''}

      <div class="grid g2 mt">
        <div class="card">
          <h2>오늘 수업</h2>
          ${s.today_courses.length ? `<table class="list"><tbody>${s.today_courses.map((c) => `
            <tr class="click" data-go="#/attendance?course=${c.id}">
              <td style="width:110px">${h(c.start_time || '')}${c.end_time ? `<div class="small muted">~${h(c.end_time)}</div>` : ''}</td>
              <td><b>${h(c.name)}</b><div class="small muted row" style="gap:6px">${h(c.subject)} · ${c.teacher_name ? withAvatar(c.teacher_id, c.teacher_photo_v, c.teacher_name, 18) : '담당 없음'}${c.room ? ' · ' + h(c.room) : ''}</div></td>
              <td style="text-align:right">${c.online ? '<span class="btn sm">💻 과제 체크</span>' : c.checked_count ? `<span class="chip green">출결 ${c.checked_count}/${c.student_count}</span>` : '<span class="btn sm">출결하기</span>'}</td>
            </tr>`).join('')}</tbody></table>` : '<div class="empty">오늘은 수업이 없어요</div>'}
        </div>
        <div class="card" ${MG ? 'hidden' : ''}>
          <h2>살펴볼 학생</h2>
          ${d.risks.length ? d.risks.map((r) => `
            <div class="item"><div class="row"><a class="title" href="#/students/${r.id}">${h(r.name)}</a><span class="small muted">${h(r.school || '')} ${h(r.grade || '')}</span><span class="space"></span>${statusChip(r.level)}</div>
            <div class="small muted">${r.reasons.map(h).join(' · ')}</div></div>`).join('') : '<div class="empty">지금은 걱정되는 학생이 없어요 🙂</div>'}
          <div class="small muted mt">이번 달 상담 ${s.consult_month}건 · 수강 반 ${s.courses_by_subject.map((x) => `${h(x.subject)} ${x.n}`).join(', ') || '없음'}</div>
        </div>
      </div>`;
    $$('[data-go]', el).forEach((tr) => (tr.onclick = () => (location.hash = tr.dataset.go)));
    { const pb = document.createElement('div'); pb.id = 'pushBanner'; const hero = $('.hero', el) || el.firstElementChild; hero.after(pb); renderPushBanner(pb); }
    renderWorkCard($('#workCard', el), d);
    if (!isManager()) renderHwpDash($('#hwpDash', el));
    renderSchoolUpcoming($('#scDash', el));
    if (d.course_count) {
      wireCountCard($('#ccDash', el), d.course_count, (ids) => api('PUT', '/api/course-count/exclude', { ids }), () => router());
    }
    renderTodo($('#todo', el)).catch((e) => ($('#todo', el).innerHTML = `<div class="card small muted">할 일을 불러오지 못했어요: ${h(e.message)}</div>`));
  }

  // ───────── 출결 알림 ─────────
  async function pageAttendance(el, _p, query) {
    const date = query.date || todayStr();
    const [todayData, all] = await Promise.all([api('GET', `/api/attendance/today?date=${date}`), api('GET', '/api/courses')]);
    const courseId = Number(query.course) || (todayData.courses[0] && todayData.courses[0].id) || null;
    const others = all.courses.filter((c) => !todayData.courses.some((t) => t.id === c.id));

    el.innerHTML = `
      <div class="page-head"><div><h1>출결·수업 일지</h1><p>출결을 체크하면 지각·결석·조퇴는 학부모님께 바로 문자가 가요. 아래에 그날 수업 일지도 적어 주세요.</p></div>
        <div class="row"><input type="date" id="date" value="${h(date)}" style="width:auto"></div></div>
      <div class="card">
        <h2>${prettyDate(date)} 수업</h2>
        ${todayData.courses.length ? `<div class="course-pick">${todayData.courses.map((c) => `
          <button data-course="${c.id}" class="${c.id === courseId ? 'on' : ''}"><b>${h(c.name)}</b>
          <span class="small muted row" style="gap:6px;margin:3px 0">${h(c.start_time || '')}${c.end_time ? `~${h(c.end_time)}` : ''} ${withAvatar(c.teacher_id, c.teacher_photo_v, c.teacher_name, 18)}</span>
          ${c.change ? `<span class="chip orange" title="${h(c.change.reason || '')}">🔁 ${c.change.orig_date === c.change.new_date ? '시간 변경' : `${prettyDate(c.change.orig_date)} 수업 옮김`}</span>` : ''}
          ${c.online ? '<span class="chip blue">💻 과제만 체크</span>' : c.checked_count ? `<span class="chip green">완료 ${c.checked_count}/${c.student_count}</span>` : `<span class="chip">${c.student_count}명 · 아직</span>`}</button>`).join('')}</div>`
          : '<div class="muted">이 날짜에 잡힌 수업이 없어요.</div>'}
        ${(todayData.moved_away || []).map((x) => `<div class="banner mt-s">📅 <b>${h(x.course_name)}</b> 수업은 <a href="#/attendance?date=${x.new_date}&course=${x.course_id}"><b>${prettyDate(x.new_date)} ${h(x.start_time || '')}</b></a>로 옮겼어요 · 사유: ${h(x.reason || '')}</div>`).join('')}
        ${others.length ? `<div class="row mt"><span class="small muted">다른 반 고르기</span><select id="other" style="width:auto"><option value="">선택</option>${others.map((c) => `<option value="${c.id}" ${c.id === courseId ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select></div>` : ''}
      </div>
      <div id="chgbox"></div>
      <div id="sheet"></div>
      <div id="logbox"></div>`;

    const go = (cid, dt = date) => (location.hash = `#/attendance?date=${dt}${cid ? `&course=${cid}` : ''}`);
    $('#date').onchange = (e) => go(null, e.target.value);
    $$('[data-course]', el).forEach((b) => (b.onclick = () => go(b.dataset.course)));
    if ($('#other')) $('#other').onchange = (e) => e.target.value && go(e.target.value);
    const isOnline = !!(all.courses.find((c) => c.id === courseId) || {}).online || /le+d+i|레디|레띠|리디|연산반|과제반/i.test((all.courses.find((c) => c.id === courseId) || {}).name || "");
    if (courseId && isOnline) { await renderOnlineDay($('#sheet'), courseId, date); return; } // LEDDI 반: 출결 없이 과제만 체크
    if (courseId) {
      if (!isManager()) renderChanges($('#chgbox'), courseId, date, todayData.courses.find((c) => c.id === courseId), all.courses.find((c) => c.id === courseId));
      await renderSheet($('#sheet'), courseId, date);
      if (!isManager()) await renderLog($('#logbox'), courseId, date); // 감독은 출결만 (수업 일지는 안 보여요)
    }
  }


  // 고등부: 학생 결석 등으로 수업 날짜·시간이 바뀔 때 (원래 수업 → 바뀐 날짜·시간·사유)
  async function renderChanges(box, courseId, date, today_, course) {
    const d = await api('GET', `/api/courses/${courseId}/changes`);
    if (!d.high && !d.changes.length) { box.innerHTML = ''; return; }
    const ch = today_ && today_.change;
    box.innerHTML = `<div class="card chg-card">
      <div class="row"><b>📅 수업 날짜·시간 변경</b> <span class="small muted">고등부 수업</span><span class="space"></span><button class="btn sm primary" id="chgAdd">＋ 이 수업 바꾸기</button></div>
      ${ch ? `<div class="banner mt-s">🔁 이 날 수업은 ${ch.orig_date === ch.new_date ? '<b>시간을 바꾼</b> 수업이에요' : `<b>${prettyDate(ch.orig_date)}</b> 수업을 옮겨 온 거예요`} · 사유: ${h(ch.reason || '')}</div>` : ''}
      ${d.changes.length ? `<div class="chg-list mt-s">${d.changes.map((x) => `<div class="chg-row"><span>${prettyDate(x.orig_date)}</span><span>→</span><b>${prettyDate(x.new_date)} ${h(x.start_time || '')}${x.end_time ? `~${h(x.end_time)}` : ''}</b><span class="small muted">${h(x.reason || '')} · ${h(x.created_by_name || '')}</span><span class="space"></span><a class="btn sm" href="#/attendance?date=${x.new_date}&course=${courseId}">그날 출결·일지</a><button class="btn sm danger-ghost" data-chdel="${x.id}">취소</button></div>`).join('')}</div>`
        : '<div class="small muted mt-s">학생 결석 등으로 수업을 다른 날·시간으로 옮기면, 옮긴 날 수업 목록에 나와서 그날 출결과 일지를 쓸 수 있어요.</div>'}
    </div>`;
    $('#chgAdd', box).onclick = () => modal({
      title: `📅 ${course ? course.name : ''} 수업 바꾸기`, submitText: '바꾸기',
      body: `<div class="grid g2"><label class="field"><span>원래 수업 날짜</span><input type="date" name="orig_date" value="${h(ch ? ch.orig_date : date)}" required></label>
          <label class="field"><span>바뀐 수업 날짜</span><input type="date" name="new_date" value="${h(date)}" required></label></div>
        <div class="grid g2 mt-s"><label class="field"><span>바뀐 시작 시간</span><input type="time" name="start_time" step="600" value="${h(today_ ? today_.start_time || '' : course && course.start_time || '')}" required></label>
          <label class="field"><span>바뀐 끝 시간</span><input type="time" name="end_time" step="600" value="${h(today_ ? today_.end_time || '' : course && course.end_time || '')}"></label></div>
        <label class="field mt-s"><span>바꾼 사유</span><textarea name="reason" required placeholder="예: 학생 2명 수행평가로 결석 → 금요일로 옮김" style="min-height:70px"></textarea></label>
        <div class="small muted mt-s">시간만 바꿀 땐 두 날짜를 똑같이 두세요. 원래 날짜에는 이 수업이 빠지고, 바뀐 날짜 수업 목록에 나와요. 바꾼 걸 학부모님께 알리려면 [학생 명부 → 문자 보내기]를 써 주세요.</div>`,
      onSubmit: async (v) => { await api('POST', `/api/courses/${courseId}/changes`, v); toast('수업을 바꿨어요'); location.hash = `#/attendance?date=${v.new_date}&course=${courseId}`; router(); },
    });
    $$('[data-chdel]', box).forEach((b) => (b.onclick = async () => { if (!confirm('이 변경을 취소하고 원래 날짜·시간으로 되돌릴까요?\n(옮긴 날에 쓴 출결·일지는 그대로 남아요)')) return; await api('DELETE', `/api/course-changes/${b.dataset.chdel}`); toast('되돌렸어요'); router(); }));
  }
  const VOCA_KINDS_C = ['한글뜻', '스펠링', '혼합'];
  // ───────── 수업 일지 ─────────
  // 목차 수업 한 줄 요약: "개념원리 공통수학1 · Ⅰ. 다항식 › 1. 다항식의 연산 › 01 … · p.10~13"
  function tocText(raw) {
    let a = [];
    try { a = typeof raw === 'string' ? JSON.parse(raw) : raw || []; } catch {}
    return a.map((x) => `<span class="chip lesson-chip">📗 ${h([x.book, x.subject].filter(Boolean).join(' '))}</span> <span class="small">${h([x.big, x.mid, x.small].filter(Boolean).join(' › '))}${x.page ? ` · ${h(x.page)}` : ''}</span>`).join('<br>');
  }
  // 영역별 수업 한 줄 요약: "Speaking · Come On Everyone 5 · UNIT 7"
  function lessonText(raw, withMemo) {
    let a = [];
    try { a = typeof raw === 'string' ? JSON.parse(raw) : raw || []; } catch {}
    return a.map((x) => `<span class="chip lesson-chip">${h(x.area)}${x.book ? ` · ${h(x.book)}` : ''}${x.unit ? ` · UNIT ${x.unit}` : ''}${x.kind ? ` · ${h(x.kind)}` : ''}</span>${withMemo && x.memo ? ` <span class="small">${h(x.memo)}</span>` : ''} `).join(withMemo ? '<br>' : '');
  }
  async function renderLog(box, courseId, date) {
    const [{ prog_books: progBooks = [], hw_pick: hwPick = false, log, notes, recent, units, hw_miss, fields, words, tracks = [], moods = [], hw_src: hwSrc = null, hw_checks: hwChecks = [], hw_open: hwOpen = [], indiv = null, indiv_src: indivSrc = [], indiv_checks: indivChecks = [], last_book: lastBookArr = [], toc = [], prev_lessons: prevLessons = null, last_hw_books: lastHwBooks = [] }, att] = await Promise.all([api('GET', `/api/classlog?course_id=${courseId}&date=${date}`), api('GET', `/api/attendance?course_id=${courseId}&date=${date}`)]);
    const noteOf = new Map(notes.map((n) => [n.student_id, n]));
    const wordOf = new Map();
    for (const w of words || []) { if (!wordOf.has(w.student_id)) wordOf.set(w.student_id, []); wordOf.get(w.student_id).push(w); }
    const hasWords = (words || []).length > 0;
    const missOf = new Map(hw_miss.map((x) => [x.student_id, x]));
    const logId = log ? log.id : -1;
    const openUnits = units.filter((u) => !u.done_date || u.done_log_id === logId);
    const doneN = units.filter((u) => u.done_date).length;
    const bookNames = [...new Set(units.map((u) => u.book || ''))];
    const chosenBooks = new Set(log && log.books ? log.books.split(', ') : units.filter((u) => u.done_log_id === logId).map((u) => u.book || ''));
    let extras = {};
    try { extras = log && log.extras ? JSON.parse(log.extras) : {}; } catch {}
    const T = tracks.length > 0; // 영역(Speaking·Grammar…)으로 쓰는 반
    let lessons = [];
    try { lessons = log && log.lessons ? JSON.parse(log.lessons) : []; } catch {}
    // 교재 고정: 오늘 아직 안 썼으면 지난 수업의 영역·교재를 그대로 골라 둬요 (UNIT·내용은 비워 둬요)
    const stickyL = !lessons.length && !!prevLessons;
    if (stickyL) { try { lessons = JSON.parse(prevLessons).map((x) => ({ area: x.area, book: x.book })); } catch {} }
    const lessonOf = new Map(lessons.map((x) => [x.area, x]));
    // 오늘 이 반 단어시험 결과 (교재·범위별로 묶어요)
    const nameOf = new Map(att.rows.map((r) => [r.student_id, r.name]));
    const wordGroups = [];
    for (const w of words || []) {
      const k = `${w.book || ''}|${w.range || ''}|${w.kind || ''}`;
      let g = wordGroups.find((x) => x.k === k);
      if (!g) { g = { k, book: w.book || '', range: w.range || '', kind: w.kind || '', rows: [] }; wordGroups.push(g); }
      g.rows.push(w);
    }
    const isVoca = (name) => /voca|보카|단어|word/i.test(name || '');
    const wordBlockHtml = () => `<div class="voca-res mt-s"><div class="row"><b class="small">🔤 오늘 단어시험 결과</b><span class="space"></span><a class="small" href="#/word?date=${date}&course=${courseId}">단어시험 채점하기 →</a></div>
      ${wordGroups.length ? wordGroups.map((g) => `<div class="voca-grp"><div class="voca-h">📘 ${h(g.book || '교재 미입력')}${g.range ? ` · ${h(g.range)}` : ''}${g.kind ? ` <span class="chip blue">${h(g.kind)}</span>` : ''} <span class="small muted">${g.rows.length}명 · 통과 ${g.rows.filter((w) => w.passed).length}명</span></div>
        <table class="list voca-tbl"><thead><tr><th>학생</th><th>맞은 개수</th><th>결과</th></tr></thead><tbody>${g.rows.map((w) => `<tr><td>${h(nameOf.get(w.student_id) || '')}${w.attempt > 1 ? ` <span class="small muted">(${w.attempt}차)</span>` : ''}</td><td><b>${w.score}</b> / ${w.total}</td><td>${w.passed ? '<span class="chip green">통과</span>' : '<span class="chip red">불통</span>'}${w.tag ? ` <span class="chip orange">${h(w.tag)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`).join('')
        : '<div class="small muted">아직 오늘 단어시험 기록이 없어요. 채점하면 여기에 바로 보여요.</div>'}</div>`;
    const lessonHtml = !T ? '' : `
          <div class="sec sec-prog"><div class="sec-title">📘 수업 진도</div><div class="sec-help">영역을 누르면 교재 · UNIT · 수업 내용 칸이 열려요 (여러 개 골라도 돼요)</div>
            <div class="chips mt-s">${tracks.map((t) => `<button type="button" class="pick area-pick ${lessonOf.has(t.name) ? 'on' : ''}" data-area="${h(t.name)}">${h(t.name)}</button>`).join('')}</div>
            ${tracks.map((t) => { const L = lessonOf.get(t.name) || {}; return `
            <div class="lesson-card" data-larea="${h(t.name)}" ${lessonOf.has(t.name) ? '' : 'hidden'}>
              <div class="row"><b>${h(t.name)}</b><span class="space"></span><button type="button" class="btn sm" data-lclose="${h(t.name)}">빼기</button></div>
              <div class="small muted mt-s">교재</div>
              ${t.books.length ? `<div class="chips">${t.books.map((bk) => `<button type="button" class="pick" data-lbook="${h(bk)}" ${L.book === bk ? 'data-on="1"' : ''}>${h(bk)}</button>`).join('')}</div>`
                : `<input type="text" data-lbooktxt value="${h(L.book || (isVoca(t.name) && wordGroups[0] ? wordGroups[0].book : ''))}" placeholder="교재 이름 (교재가 정해지면 적어 주세요)">`}
              ${t.units ? `<div class="small muted mt-s">UNIT</div><div class="chips unit-chips">${Array.from({ length: t.units }, (_, i) => i + 1).map((n) => `<button type="button" class="pick unit" data-lunit="${n}" ${L.unit === n ? 'data-on="1"' : ''}>${n}</button>`).join('')}</div>` : ''}
              ${isVoca(t.name) ? `<div class="small muted mt-s">시험 유형</div><div class="chips">${VOCA_KINDS_C.map((k) => `<button type="button" class="pick" data-lkind="${k}" ${(L.kind || (wordGroups[0] && wordGroups[0].kind)) === k ? 'data-on="1"' : ''}>${k}</button>`).join('')}</div>` : ''}
              <div class="small muted mt-s">수업 내용</div>
              <textarea data-lmemo placeholder="예: 7과 대화문 따라 말하기, 역할극">${h(L.memo || '')}</textarea>
              ${isVoca(t.name) ? wordBlockHtml() : ''}
            </div>`; }).join('')}
          </div>`;
    const classHtml = !T ? '' : `
          <div class="field"><span class="small muted">✨ 성취도 — 반 전체 분위기를 적거나, 학생을 골라 따로 적을 수 있어요</span>
            <div class="grid g2 mt-s">
              <div class="lesson-card"><div class="row"><b>👥 반 전체</b><span class="space"></span><button type="button" class="btn sm danger-ghost" id="classClr">🗑 지우기</button></div>
                <div class="small muted mt-s">수업 분위기</div>
                <div class="chips">${moods.map((m) => `<button type="button" class="pick" data-mood="${h(m)}" ${log && log.class_mood === m ? 'data-on="1"' : ''}>${h(m)}</button>`).join('')}</div>
                <div class="small muted mt-s">반 전체 성취도</div>
                ${'__CLASSACH__'}
                <div class="small muted mt-s">메모</div>
                <textarea name="class_note" placeholder="예: 다들 집중 잘 함, 새 단어 어려워함">${h(log ? log.class_note || '' : '')}</textarea>
              </div>
              <div class="lesson-card"><b>🙋 학생별</b>
                <div class="small muted mt-s">따로 적을 학생을 누르세요 → 아래 표에 나와요 · 학생 카드에도 날짜·선생님·반과 함께 쌓여요</div>
                <div class="chips">${att.rows.map((r) => { const n = noteOf.get(r.student_id) || {}; const on = !!(n.note || n.achieve); return `<button type="button" class="pick ${on ? 'on' : ''}" data-pickstu="${r.student_id}">${h(r.name)}</button>`; }).join('')}</div>
              </div>
            </div>
          </div>`;
    // ── 지난 숙제 건별 검사
    const chkOf = new Map(hwChecks.map((c) => [`${c.item_idx}|${c.student_id}`, c]));
    const openOf = new Map(hwOpen.map((x) => [x.student_id, x.n]));
    // 💬 숙제 검사 메모 (학생 새솔 노트에 보여요)
    const HMEMO = (c, sid, i, srcId) => `<button type="button" class="hwmemo-btn ${c && c.memo ? 'on' : ''}" data-hmemo data-hsid="${sid}" data-hidx="${i}" ${srcId ? `data-hsrc="${srcId}"` : ''} data-memo="${h((c && c.memo) || '')}" title="학생에게 보일 메모 쓰기">💬${c && c.memo ? '' : ' 메모'}</button>${c && c.memo ? `<div class="small hwmemo-txt">💬 ${h(c.memo)}</div>` : ''}`;
    const HWC = (sid, i) => {
      const c = chkOf.get(`${i}|${sid}`);
      const tg = hwSrc && hwSrc.targets && hwSrc.targets[i];
      if (tg && !tg.includes(sid) && !c) return '<span class="muted small" title="이 숙제를 받지 않은 학생">—</span>';
      return `<div class="row" style="gap:4px;flex-wrap:nowrap"><div class="seg sm hwc" data-hsid="${sid}" data-hidx="${i}">${['○', '△', '×'].map((v) => `<button type="button" data-hv="${v}" class="${c && c.status === v ? 'on' : ''}">${v}</button>`).join('')}</div>${HMEMO(c, sid, i)}</div>${c && c.done_at ? `<div class="small green-t">✓ 늦게 해 옴 ${prettyDate(c.done_at.slice(0, 10))}</div>` : ''}`;
    };
    const hwCheckHtml = !hwSrc || !hwSrc.items.length || !att.rows.length ? '' : `
          <div class="sec sec-chk hwcheck"><div class="sec-title">📋 지난 숙제 검사</div><div class="sec-help">${prettyDate(hwSrc.date)}에 낸 숙제 ${hwSrc.items.length}건 · 누르면 바로 저장돼요 · △·×는 대시보드 "미이행 숙제"에 올라가요</div>
            <div class="table-wrap"><table class="list"><thead><tr><th>학생</th>${hwSrc.items.map((t, i) => `<th style="min-width:150px"><div class="small">${i + 1}. ${h(t)}${hwSrc.targets && hwSrc.targets[i] ? ` <span class="chip">👥 ${hwSrc.targets[i].length}명</span>` : ''}</div><button type="button" class="btn sm mt-s" data-hwall="${i}">모두 ○</button></th>`).join('')}</tr></thead>
              <tbody>${att.rows.map((r) => `<tr><td style="white-space:nowrap"><b>${h(r.name)}</b>${openOf.get(r.student_id) ? `<div class="small red-t">밀린 숙제 ${openOf.get(r.student_id)}건</div>` : ''}</td>${hwSrc.items.map((_, i) => `<td>${HWC(r.student_id, i)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
    // ── 교재 목차로 쓰는 반 (HM1-1 등): 교재 → 대단원 → 중단원 → 소단원 → 페이지
    // 📘 교재별 진도: 목차가 있는 교재는 대·중·소단원으로, 다른 교재는 단원·쪽을 적어요 (초등 반 빼고 모든 반)
    const TOC = toc.length > 0 || (!T && !indiv && hwPick);
    const tocByKey = new Map(toc.map((t) => [t.key, t]));
    let tocSaved = [];
    try { tocSaved = log && log.toc_lessons ? JSON.parse(log.toc_lessons) : []; } catch {}
    // 처음 쓰는 날은 지난 수업 바로 다음 소단원을 미리 골라 둬요
    const tocNext = () => {
      for (const x of recent) { let a = []; try { a = x.toc_lessons ? JSON.parse(x.toc_lessons) : []; } catch {} if (!a.length) continue;
        // 지난 수업에 나간 교재마다 한 줄씩 (목차 교재는 다음 소단원을 미리 골라 둬요)
        return a.map((last) => {
          const t = tocByKey.get(`${last.book}|${last.subject}`);
          if (!t) return { book: last.book, subject: '', free: true };
          const i = t.rows.findIndex((r) => r.big === last.big && r.mid === last.mid && r.small === last.small);
          const n = t.rows[i + 1] || t.rows[i]; return n ? { key: t.key, ...n } : { key: t.key };
        });
      }
      return [toc[0] ? { key: toc[0].key } : { free: true, book: progBooks[0] || '' }];
    };
    const opt = (v, cur, label) => `<option value="${h(v)}" ${v === cur ? 'selected' : ''}>${h(label || v)}</option>`;
    const bookOpts = (cur) => `${toc.length ? `<optgroup label="📗 목차가 있는 교재">${toc.map((b2) => opt(`toc:${b2.key}`, cur, `${b2.book} ${b2.subject}`)).join('')}</optgroup>` : ''}
      ${progBooks.length ? `<optgroup label="📚 이 반에 등록한 교재">${progBooks.map((n) => opt(`free:${n}`, cur, n)).join('')}</optgroup>` : ''}
      <option value="free:" ${cur === 'free:' ? 'selected' : ''}>✏️ 직접 적기</option>`;
    const tocSelHtml = (t, x) => {
      const uniq = (a) => [...new Set(a)];
      const bigs = uniq(t.rows.map((r) => r.big)), mids = uniq(t.rows.filter((r) => r.big === x.big).map((r) => r.mid).filter(Boolean)), smalls = t.rows.filter((r) => r.big === x.big && (r.mid || '') === (x.mid || '') && r.small);
      return `<select data-tbig><option value="">대단원</option>${bigs.map((v) => opt(v, x.big)).join('')}</select>
          <select data-tmid ${mids.length ? '' : 'disabled'}><option value="">중단원</option>${mids.map((v) => opt(v, x.mid)).join('')}</select>
          <select data-tsmall ${smalls.length ? '' : 'disabled'}><option value="">소단원</option>${smalls.map((r) => opt(r.small, x.small, `${r.small}${r.page ? ` (p.${r.page})` : ''}`)).join('')}</select>`;
    };
    const tocLine = (x = {}) => {
      const key = x.key || (x.book && !x.free ? `${x.book}|${x.subject}` : '');
      const t = key ? tocByKey.get(key) : null;
      const freeBook = t ? '' : x.book || '';
      const cur = t ? `toc:${t.key}` : progBooks.includes(freeBook) ? `free:${freeBook}` : 'free:';
      return `<div class="lesson-card tocline" data-tkey="${h(t ? t.key : '')}">
        <div class="row" style="gap:6px"><select data-tbook style="width:auto;max-width:100%" ${toc.length || progBooks.length ? '' : 'hidden'}>${bookOpts(cur)}</select>
          <input type="text" data-tfree value="${h(cur === 'free:' ? freeBook : '')}" placeholder="교재 이름" style="flex:1;min-width:120px" ${cur === 'free:' ? '' : 'hidden'}>
          <span class="space"></span><button type="button" class="btn sm" data-tdel>✕</button></div>
        <div class="toc-sel mt-s" ${t ? '' : 'hidden'}>${t ? tocSelHtml(t, x) : ''}</div>
        <input type="text" data-tunit class="mt-s" value="${h(t ? '' : x.big || '')}" placeholder="단원 (예: 2. 일차방정식 · 유형 05~08)" ${t ? 'hidden' : ''}>
        <input type="text" data-tpage class="mt-s" value="${h(x.page || '')}" placeholder="페이지 · 메모 (예: p.36~40, 예제 3까지)"></div>`;
    };
    const tocHtml = !TOC ? '' : `
          <div class="sec sec-prog"><div class="sec-title">📘 교재별 진도</div><div class="sec-help">교재마다 한 줄씩 · 목차가 있는 교재는 대단원 → 중단원 → 소단원을 고르고, 다른 교재는 단원·쪽을 적어요</div>
            <div id="tocLines">${(tocSaved.length ? tocSaved.map((x) => (tocByKey.has(`${x.book}|${x.subject}`) ? x : { ...x, free: true })) : tocNext()).map(tocLine).join('')}</div>
            <button type="button" class="linkbtn small" id="tocAdd">＋ 교재 줄 추가</button></div>`;
    // ── 개별 수업 반 (초등수학 A·B): 학생마다 진도·숙제 줄
    const I = !!indiv;
    const IB = indiv ? indiv.books : [];
    const lastBookOf = new Map(lastBookArr.map((x) => [x.student_id, x.book]));
    const hwBooksOf = new Map(lastHwBooks.map((x) => [x.student_id, x.books]));
    const srcOf = new Map(indivSrc.map((x) => [x.student_id, x]));
    const ichk = new Map(indivChecks.map((c) => [`${c.src_log_id}|${c.item_idx}|${c.student_id}`, c]));
    const jparse = (v) => { try { return v ? JSON.parse(v) : []; } catch { return []; } };
    const lineHtml = (kind, x = {}) => `<div class="row iline" data-kind="${kind}"><select data-ibook style="width:auto;min-width:130px"><option value="">교재</option>${IB.map((b) => `<option ${x.book === b ? 'selected' : ''}>${h(b)}</option>`).join('')}${x.book && !IB.includes(x.book) ? `<option selected>${h(x.book)}</option>` : ''}</select>
      <input type="text" data-imemo value="${h(x.memo || '')}" placeholder="${kind === 'p' ? '예: p.24~27 분수의 덧셈' : '예: p.28~30, 오답 다시 풀기'}" style="flex:1;min-width:140px"><button type="button" class="btn sm" data-idel title="이 줄 지우기">✕</button></div>`;
    const indivHtml = () => !I || !att.rows.length ? '' : `
          <div class="field"><div class="row"><span class="small muted">👤 <b>학생별 진도 · 숙제</b> — 학생마다 교재를 고르고 메모만 적으면 돼요 · 지난 숙제는 바로 ○△× 누르면 저장돼요</span></div>
            ${att.rows.map((r) => {
              const n = noteOf.get(r.student_id) || {};
              const pg = jparse(n.progress), hw = jparse(n.hw_items);
              const src = srcOf.get(r.student_id);
              const open = openOf.get(r.student_id);
              return `<div class="lesson-card istu" data-isid="${r.student_id}">
                <div class="row" style="gap:8px">${sAvatar({ id: r.student_id, name: r.name, photo_v: r.photo_v }, 28)}<b>${h(r.name)}</b>${r.status ? statusChip(r.status) : ''}${open ? `<span class="chip red">밀린 숙제 ${open}건</span>` : ''}</div>
                ${src ? `<div class="ichk sec-chk"><div class="isec-title">📋 지난 숙제 검사 <span class="small muted">${prettyDate(src.date)}</span></div>${src.items.map((t, i) => { const c = ichk.get(`${src.log_id}|${i}|${r.student_id}`); return `<div class="row" style="gap:6px;margin-top:4px"><span class="small" style="flex:1">${i + 1}. ${h(t)}</span><div class="seg sm hwc" data-hsrc="${src.log_id}" data-hsid="${r.student_id}" data-hidx="${i}">${['○', '△', '×'].map((v) => `<button type="button" data-hv="${v}" class="${c && c.status === v ? 'on' : ''}">${v}</button>`).join('')}</div>${HMEMO(c, r.student_id, i, src.log_id)}${c && c.done_at ? '<span class="small green-t">✓ 늦게 해 옴</span>' : ''}</div>`; }).join('')}</div>` : ''}
                <div class="isec sec-prog"><div class="isec-title">📘 수업 진도</div>
                <div class="ilines" data-kind="p">${(pg.length ? pg : [{ book: lastBookOf.get(r.student_id) || '' }]).map((x) => lineHtml('p', x)).join('')}</div>
                <button type="button" class="linkbtn small" data-iadd="p">＋ 진도 줄</button></div>
                <div class="isec sec-hw"><div class="isec-title">✏️ 숙제</div>
                <div class="ilines" data-kind="h">${(hw.length ? hw : (hwBooksOf.get(r.student_id) || [lastBookOf.get(r.student_id) || '']).map((b2) => ({ book: b2 }))).map((x) => lineHtml('h', x)).join('')}</div>
                <button type="button" class="linkbtn small" data-iadd="h">＋ 숙제 줄</button></div>
                <details class="mt-s" ${n.achieve || n.note ? 'open' : ''}><summary class="small muted">성취도 · 메모</summary>
                  <div class="row mt-s" style="gap:8px">${seg('ach_' + r.student_id, [['상', '상'], ['중', '중'], ['하', '하']], n.achieve)}<input type="text" name="note_${r.student_id}" value="${h(n.note || '')}" placeholder="예: 계산 실수 줄었음" style="flex:1"><button type="button" class="btn sm danger-ghost" data-achclr="${r.student_id}" title="성취도·메모 지우기">🗑</button></div></details>
                <input type="hidden" name="hw_${r.student_id}" value="${h(n.hw || '')}">
              </div>`;
            }).join('')}
          </div>`;
    const seg = (name, opts, val) => `<div class="seg sm">${opts.map(([v, l]) => `<button type="button" data-seg="${name}" data-v="${v}" class="${val === v ? 'on' : ''}">${l}</button>`).join('')}<input type="hidden" name="${name}" value="${h(val || '')}"></div>`;
    box.innerHTML = `
      <div class="card mt">
        <div class="row"><h2 style="margin:0">📘 ${prettyDate(date)} 수업 일지</h2><span class="space"></span>${log && log.draft ? `<span class="chip orange">✏️ 숙제만 저장됨 · 일지는 아직 안 씀</span>` : log ? `<span class="small muted">${h(log.teacher_name || '')} · ${prettyTime(log.updated_at)} 저장</span>` : '<span class="chip orange">아직 안 씀</span>'}</div>
        <form id="logf" class="mt">
          <div class="today-sum" id="todaySum"></div>
          ${stickyL ? '<div class="small muted">📌 지난 수업 교재를 그대로 골라 뒀어요. 바뀌었으면 다른 교재를 누르세요.</div>' : ''}
          ${lessonHtml}${tocHtml}
          ${T || I || TOC ? `<details ${log && log.content ? 'open' : ''}><summary class="small muted">✏️ ${I ? '반 전체 메모 (필요할 때만)' : '기타 메모 (필요할 때만)'}</summary><textarea name="content" class="mt-s" placeholder="예: 다음 시간 준비물">${h(log ? log.content || '' : '')}</textarea></details>`
            : `<div class="sec sec-prog"><div class="sec-title">📘 수업 진도</div><textarea name="content" placeholder="예: 일차함수 그래프 그리기, 교재 p.38~44">${h(log ? log.content || '' : '')}</textarea></div>`}
          <div class="field" ${(T || I || TOC) && !units.length ? 'hidden' : ''}><div class="row"><span class="small muted">📚 교재 · 단원 — 눌러서 고르세요 · ${units.length ? `진도율 ${Math.round((doneN / units.length) * 100)}% (${doneN}/${units.length})` : '아직 교재·단원이 없어요'}</span><span class="space"></span><a href="#" id="editUnits" class="small">교재·단원·기타 항목 ${units.length || fields.length ? '고치기' : '설정하기'}</a></div>
            ${bookNames.filter(Boolean).length ? `<div class="chips mt-s">${bookNames.filter(Boolean).map((b) => `<button type="button" class="pick ${chosenBooks.has(b) ? 'on' : ''}" data-book="${h(b)}">📘 ${h(b)}</button>`).join('')}</div>` : ''}
            <div id="unitArea">${bookNames.map((b) => {
              const list = units.filter((u) => (u.book || '') === b && (!u.done_date || u.done_log_id === logId));
              const show = !b || chosenBooks.has(b) || !bookNames.filter(Boolean).length;
              return `<div class="unitgrp" data-ubook="${h(b)}" ${show ? '' : 'hidden'}>${b ? `<div class="small muted" style="margin:8px 0 4px">${h(b)} 단원</div>` : ''}${list.length ? `<div class="chips">${list.map((u) => `<label class="pick ${u.done_log_id === logId ? 'on' : ''}"><input type="checkbox" name="u_${u.id}" ${u.done_log_id === logId ? 'checked' : ''} hidden>${h(u.title)}${u.planned_date ? ` <span class="small ${u.planned_date < date && !u.done_date ? 'red-t' : 'muted'}">${u.planned_date.slice(5).replace('-', '/')}</span>` : ''}</label>`).join('')}</div>` : '<div class="small muted">🎉 이 교재 단원을 모두 마쳤어요</div>'}</div>`;
            }).join('')}</div>
          </div>
          ${att.course.subject === '영어' || hasWords ? `<div class="field"><span class="small muted">🔤 영단어 시험: ${hasWords ? `${new Set(words.map((w) => w.student_id)).size}명 · 통과 ${new Set(words.filter((w) => w.passed).map((w) => w.student_id)).size}명 (학생별 표에 보여요)` : '아직 기록이 없어요'} · <a href="#/word?date=${date}&course=${courseId}">단어시험 채점하기 →</a></span></div>` : ''}
          ${fields.length ? `<div class="field"><span class="small muted">🗂️ 기타 항목</span>${fields.map((fd, i) => `
            <div class="row" style="margin-top:6px"><b class="small" style="min-width:90px">${h(fd.name)}</b>
              ${fd.options && fd.options.length ? `<div class="chips">${fd.options.map((o) => `<button type="button" class="pick ${extras[fd.name] === o ? 'on' : ''}" data-ex="${i}" data-v="${h(o)}">${h(o)}</button>`).join('')}</div>` : `<input type="text" data-ext="${i}" value="${h(extras[fd.name] || '')}" style="flex:1">`}
            </div>`).join('')}</div>` : ''}
          ${T ? `<div class="sec sec-hw"><div class="sec-title">✏️ 숙제</div><div class="sec-help">오늘 수업한 교재가 자동으로 들어가요 · UNIT이나 메모를 넣은 것만 숙제로 저장돼요</div>
            <div id="hwRows"></div>
            <div id="hwLines"></div>
            <button type="button" class="btn sm mt-s" id="hwLineAdd">＋ 메모 줄 추가 (교재 말고 다른 과제)</button>
          </div>`
            : I ? '' : `<div class="sec sec-hw"><div class="sec-title">✏️ 숙제</div><div class="sec-help">한 줄에 숙제 하나씩 적어요 · 다음 수업에 줄마다 따로 ○△× 검사해요</div>
            <div id="hwLines"></div>
            <button type="button" class="btn sm mt-s" id="hwLineAdd">＋ 숙제 줄 추가</button></div>`}
          ${classHtml.replace("${'__CLASSACH__'}", '').replace('__CLASSACH__', seg('class_achieve', [['상', '상'], ['중', '중'], ['하', '하']], log ? log.class_achieve : ''))}
          ${hwCheckHtml}
          ${indivHtml()}
          ${att.rows.length && !I ? `<div class="field"><div class="row"><span class="small muted">학생별 ${hwCheckHtml ? '' : '숙제 검사 · '}성취도 · 메모 (선생님들끼리만 봐요 · 학부모 문자로 나가지 않아요)</span><span class="space"></span>${hwCheckHtml ? '' : '<button type="button" class="btn sm" id="hwAll">숙제 모두 ○</button>'}</div>
            <div class="table-wrap"><table class="list logtable"><thead><tr><th>학생</th><th>출결</th>${hasWords ? '<th>단어시험</th>' : ''}${hwCheckHtml ? '' : '<th>숙제 검사</th>'}<th>성취도</th><th>메모</th><th></th></tr></thead><tbody>${att.rows.map((r) => {
              const n = noteOf.get(r.student_id) || {};
              const m = missOf.get(r.student_id);
              return `<tr data-sid="${r.student_id}" ${T && !(n.note || n.achieve || (!hwCheckHtml && n.hw)) ? 'hidden' : ''}><td style="min-width:130px"><div class="row" style="flex-wrap:nowrap">${sAvatar({ id: r.student_id, name: r.name, photo_v: r.photo_v }, 26)}<div><b>${h(r.name)}</b>${m && m.miss ? `<div class="small red-t">최근 숙제 × ${m.miss}번</div>` : ''}</div></div></td>
                <td>${r.status ? statusChip(r.status) : '<span class="muted small">-</span>'}</td>
                ${hasWords ? `<td>${(wordOf.get(r.student_id) || []).map((w) => `<span class="wchip ${w.passed ? 'ok' : 'no'}">${w.attempt > 1 ? '재 ' : ''}${w.score}/${w.total} ${w.passed ? '✓' : '✗'}</span>`).join(' ') || '<span class="muted small">-</span>'}</td>` : ''}
                ${hwCheckHtml ? `<td hidden><input type="hidden" name="hw_${r.student_id}" value="${h(n.hw || '')}"></td>` : `<td>${seg('hw_' + r.student_id, [['○', '○'], ['△', '△'], ['×', '×']], n.hw)}</td>`}
                <td>${seg('ach_' + r.student_id, [['상', '상'], ['중', '중'], ['하', '하']], n.achieve)}</td>
                <td style="min-width:200px"><input type="text" name="note_${r.student_id}" value="${h(n.note || '')}" placeholder="예: 질문 많이 함, 계산 실수"></td>
                <td><button type="button" class="btn sm danger-ghost" data-achclr="${r.student_id}" title="이 학생 성취도·메모 지우기">🗑 지우기</button></td></tr>`;
            }).join('')}</tbody></table></div></div>` : ''}
          <div class="row hwonly-bar"><span class="small muted">수업 끝나자마자 숙제만 먼저 저장하면 <b>새솔 노트</b>에 바로 떠요. 일지는 퇴근 전에 마저 쓰세요.</span><span class="space"></span>
            <button type="button" class="btn" id="hwOnly">✏️ 숙제만 먼저 저장</button><button class="btn primary">일지 저장</button></div>
        </form>
        ${recent.length ? `<div class="small muted mt"><b>지난 수업</b>${recent.map((x) => `<div style="margin-top:4px">${prettyDate(x.date)} — ${x.toc_lessons ? tocText(x.toc_lessons) + ' ' : ''}${lessonText(x.lessons)}${x.books ? `📘 ${h(x.books)} ` : ''}${h(x.content || '')}${x.homework ? ` · 숙제: ${h(x.homework)}` : ''}</div>`).join('')}</div>` : ''}
      </div>`;
    $$('[data-seg]', box).forEach((b) => (b.onclick = () => {
      const wrap = b.parentElement, hid = $('input[type=hidden]', wrap);
      const on = !b.classList.contains('on');
      $$('button', wrap).forEach((x) => x.classList.remove('on'));
      if (on) b.classList.add('on');
      hid.value = on ? b.dataset.v : '';
    }));
    $$('label.pick input', box).forEach((cb) => (cb.onchange = () => {
      cb.parentElement.classList.toggle('on', cb.checked);
      const g = cb.closest('.unitgrp');
      if (cb.checked && g && g.dataset.ubook) { const bb = $(`[data-book="${CSS.escape(g.dataset.ubook)}"]`, box); if (bb && !bb.classList.contains('on')) bb.click(); }
    }));
    $$('[data-book]', box).forEach((b) => (b.onclick = () => {
      b.classList.toggle('on');
      const on = b.classList.contains('on');
      const g = $(`.unitgrp[data-ubook="${CSS.escape(b.dataset.book)}"]`, box);
      if (g) g.hidden = !on;
      if (!on && g) $$('input', g).forEach((i) => { i.checked = false; i.parentElement.classList.remove('on'); });
    }));
    $$('[data-ex]', box).forEach((b) => (b.onclick = () => {
      const on = !b.classList.contains('on');
      $$(`[data-ex="${b.dataset.ex}"]`, box).forEach((x) => x.classList.remove('on'));
      if (on) b.classList.add('on');
    }));
    if ($('#hwAll', box)) $('#hwAll', box).onclick = () => { $$('tr[data-sid]', box).forEach((tr) => (tr.hidden = false)); $$('[data-seg^="hw_"][data-v="○"]', box).forEach((b) => { if (!b.classList.contains('on')) b.click(); }); };
    // 숙제 건별 검사: 누르면 바로 저장
    const saveHwc = async (idx, ids, status, srcId) => api('POST', '/api/hwchecks', { src_log_id: srcId || hwSrc.log_id, item_idx: idx, student_ids: ids, status, check_date: date });
    $$('.hwc button', box).forEach((b) => (b.onclick = async () => {
      const wrap = b.parentElement, on = !b.classList.contains('on');
      try {
        await saveHwc(Number(wrap.dataset.hidx), [Number(wrap.dataset.hsid)], on ? b.dataset.hv : '', wrap.dataset.hsrc ? Number(wrap.dataset.hsrc) : null);
        $$('button', wrap).forEach((x) => x.classList.remove('on'));
        if (on) b.classList.add('on');
      } catch (e) { toast(e.message); }
    }));
    $$('[data-hmemo]', box).forEach((b) => (b.onclick = async () => {
      const seg = b.parentElement.querySelector('.hwc');
      if (seg && !$('button.on', seg)) return toast('먼저 ○ △ × 를 눌러 검사해 주세요');
      const v = prompt('학생에게 보일 숙제 메모를 적어 주세요 (지우려면 비워요)', b.dataset.memo || '');
      if (v === null) return;
      try {
        const r = await api('POST', '/api/hwchecks/memo', { src_log_id: Number(b.dataset.hsrc) || hwSrc.log_id, item_idx: Number(b.dataset.hidx), student_id: Number(b.dataset.hsid), memo: v });
        b.dataset.memo = r.memo || ''; b.classList.toggle('on', !!r.memo); b.textContent = r.memo ? '💬' : '💬 메모';
        let t = b.nextElementSibling && b.nextElementSibling.classList.contains('hwmemo-txt') ? b.nextElementSibling : null;
        if (r.memo) { if (!t) { t = document.createElement('div'); t.className = 'small hwmemo-txt'; b.after(t); } t.textContent = '💬 ' + r.memo; } else if (t) t.remove();
        toast(r.memo ? '메모를 저장했어요 · 학생 새솔 노트에 보여요' : '메모를 지웠어요');
      } catch (e) { toast(e.message); }
    }));
    $$('[data-hwall]', box).forEach((b) => (b.onclick = async () => {
      const i = Number(b.dataset.hwall);
      const ids = att.rows.map((r) => r.student_id).filter((sid) => !$(`.hwc[data-hsid="${sid}"][data-hidx="${i}"] button.on`, box));
      if (!ids.length) return toast('이미 모두 검사했어요');
      try { await saveHwc(i, ids, '○'); ids.forEach((sid) => { const btn = $(`.hwc[data-hsid="${sid}"][data-hidx="${i}"] [data-hv="○"]`, box); btn && btn.classList.add('on'); }); toast(`${ids.length}명 ○`); } catch (e) { toast(e.message); }
    }));
    if (TOC) {
      const rowsOf = (key) => (tocByKey.get(key) || { rows: [] }).rows;
      const fill = (sel, list, ph, lab) => { sel.innerHTML = `<option value="">${ph}</option>` + list.map((v) => `<option value="${h(lab ? v.small : v)}">${h(lab ? `${v.small}${v.page ? ` (p.${v.page})` : ''}` : v)}</option>`).join(''); sel.disabled = !list.length; };
      const wireToc = (card) => {
        const g = (k) => $(`[data-t${k}]`, card);
        const key = () => (g('book') ? g('book').value : card.dataset.tkey);
        const mids = () => [...new Set(rowsOf(key()).filter((r) => r.big === g('big').value).map((r) => r.mid).filter(Boolean))];
        const smalls = () => rowsOf(key()).filter((r) => r.big === g('big').value && (r.mid || '') === (g('mid').value || '') && r.small);
        const wireSel = () => {
          if (!g('big')) return;
          g('big').onchange = () => { fill(g('mid'), mids(), '중단원'); fill(g('small'), mids().length ? [] : smalls(), '소단원', true); };
          g('mid').onchange = () => fill(g('small'), smalls(), '소단원', true);
          g('small').onchange = () => { const r = smalls().find((x) => x.small === g('small').value); const pg = g('page'); if (r && r.page && (!pg.value.trim() || /^p\.\d+~?$/.test(pg.value.trim()))) pg.value = `p.${r.page}~`; };
        };
        g('book').onchange = () => {
          const v = g('book').value;
          const isToc = v.startsWith('toc:');
          card.dataset.tkey = isToc ? v.slice(4) : '';
          const sel = $('.toc-sel', card);
          sel.hidden = !isToc; g('unit').hidden = isToc; g('free').hidden = v !== 'free:';
          sel.innerHTML = isToc ? tocSelHtml(tocByKey.get(card.dataset.tkey), {}) : '';
          if (v === 'free:') g('free').focus();
          wireSel();
        };
        wireSel();
        $('[data-tdel]', card).onclick = () => { if ($$('.tocline', box).length > 1) card.remove(); else { if (g('big')) { g('big').value = ''; fill(g('mid'), [], '중단원'); fill(g('small'), [], '소단원'); } g('unit').value = ''; g('page').value = ''; } };
      };
      $$('.tocline', box).forEach(wireToc);
      $('#tocAdd', box).onclick = () => {
        // 새 줄도 첫 줄처럼: 목차 교재가 있으면 목차(대·중·소단원)로, 아직 안 쓴 교재부터
        const used = new Set($$('.tocline', box).map((c) => ($('[data-tbook]', c) || {}).value));
        const tk = toc.find((t) => !used.has(`toc:${t.key}`)) || toc[0];
        const pb = progBooks.find((n) => !used.has(`free:${n}`));
        const pre = tk && (!pb || !used.has(`toc:${tk.key}`)) ? { key: tk.key } : pb ? { free: true, book: pb } : { free: true, book: '' };
        const d = document.createElement('div'); d.innerHTML = tocLine(pre); const card = d.firstElementChild; $('#tocLines', box).appendChild(card); wireToc(card);
      };
    }
    if (I) {
      const wireLine = (ln) => ($('[data-idel]', ln).onclick = () => { const wrap = ln.parentElement; if ($$('.iline', wrap).length > 1) ln.remove(); else { $('[data-ibook]', ln).value = ''; $('[data-imemo]', ln).value = ''; } });
      $$('.iline', box).forEach(wireLine);
      $$('[data-iadd]', box).forEach((b) => (b.onclick = () => {
        const wrap = $(`.ilines[data-kind="${b.dataset.iadd}"]`, b.closest('.istu'));
        const prev = $$('.iline', wrap).pop();
        const d = document.createElement('div'); d.innerHTML = lineHtml(b.dataset.iadd, {}); const ln = d.firstElementChild;
        wrap.appendChild(ln); wireLine(ln); $('[data-ibook]', ln).focus();
      }));
    }
    // 영역(Speaking…)·교재·UNIT·분위기: 하나만 고르는 칩
    const single = (sel) => $$(sel, box).forEach((b) => {
      if (b.dataset.on) b.classList.add('on');
      b.onclick = () => { const on = !b.classList.contains('on'); $$(sel, b.closest('.lesson-card') || box).forEach((x) => x.classList.remove('on')); if (on) b.classList.add('on'); };
    });
    single('[data-lbook]'); single('[data-lunit]'); single('[data-mood]'); single('[data-lkind]');
    $$('[data-area]', box).forEach((b) => (b.onclick = () => {
      const on = b.classList.toggle('on');
      const card = $(`.lesson-card[data-larea="${CSS.escape(b.dataset.area)}"]`, box);
      card.hidden = !on;
      if (on) { const first = $('[data-lbook], [data-lbooktxt]', card); if (first) first.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    }));
    $$('[data-lclose]', box).forEach((b) => (b.onclick = () => { const a = $(`[data-area="${CSS.escape(b.dataset.lclose)}"]`, box); if (a && a.classList.contains('on')) a.click(); }));
    // ── 숙제 (영역 반): 수업한 교재를 그대로 가져와요
    let hwSaved = [];
    try { hwSaved = log && log.homework_items ? JSON.parse(log.homework_items) : []; } catch {}
    const trackOf = new Map(tracks.map((t) => [t.name, t]));
    const hwRowHtml = (area, it = {}) => {
      const t = trackOf.get(area) || { books: [], units: 16 };
      return `<div class="lesson-card hw-row" data-hwarea="${h(area)}">
        <div class="row"><b>${h(area)}</b>${t.books.length ? `<select data-hwbook style="width:auto;flex:1;max-width:320px"><option value="">교재 고르기</option>${t.books.map((bk) => `<option ${it.book === bk ? 'selected' : ''}>${h(bk)}</option>`).join('')}</select>` : `<input type="text" data-hwbooktxt value="${h(it.book || '')}" placeholder="교재 이름" style="flex:1;max-width:320px">`}</div>
        ${t.units ? `<div class="small muted mt-s">UNIT</div><div class="chips unit-chips">${Array.from({ length: t.units }, (_, i) => i + 1).map((n) => `<button type="button" class="pick unit ${it.unit === n ? 'on' : ''}" data-hwunit="${n}">${n}</button>`).join('')}</div>` : ''}
        ${isVoca(area) ? `<div class="hw-vbtns mt-s"><div class="chips">${VOCA_HW[0].map((k) => `<button type="button" class="pick" data-vhw="${h(k)}">${h(k)}</button>`).join('')}</div><div class="small muted mt-s">초등부는 단어시험에서 틀리면 틀린단어 10번 쓰기가 자동으로 나가요 · 중고등부는 불통이면 재시험이에요</div></div>` : ''}
        <div class="hw-mlines">${(it.memos && it.memos.length ? it.memos : [it.memo || '']).map((m) => hwMLineHtml(m, isVoca(area))).join('')}</div>
        <button type="button" class="btn sm mt-s" data-hwmadd>＋ 숙제 줄 추가</button></div>`;
    };
    // 교재 숙제 한 줄 = 숙제 한 건 (SB·WB 따로 검사해요)
    // Voca 숙제 버튼 (두 줄): 암기 방법 / 틀린 단어 쓰기
    // 틀린단어 10번 쓰기는 단어시험 채점하면 틀린 학생에게만 자동으로 나가요 (버튼 없음)
    const VOCA_HW = [['한글 뜻 암기', '스펠링 암기', '혼합 암기']];
    const hwMLineHtml = (memo = '', voca = false) => `<div class="row hw-mline mt-s">${voca ? '' : `<div class="seg sm">${['SB', 'WB'].map((k) => `<button type="button" data-hwtag="${k}" class="${memo.startsWith(`[${k}]`) ? 'on' : ''}">${k}</button>`).join('')}</div>`}<input type="text" data-hwmemo value="${h(memo)}" placeholder="${voca ? '위 버튼을 누르거나 직접 적어요' : '예: [SB] 49~50쪽 풀기'}" style="flex:1"><button type="button" class="btn sm danger" data-hwmdel>✕</button></div>`;
    const wireMLine = (ln) => {
      const inp = $('[data-hwmemo]', ln);
      $$('[data-hwtag]', ln).forEach((b) => (b.onclick = () => {
        const on = !b.classList.contains('on');
        $$('[data-hwtag]', ln).forEach((x) => x.classList.remove('on'));
        const rest = inp.value.replace(/^\s*\[(SB|WB)\]\s*/i, '');
        inp.value = on ? `[${b.dataset.hwtag}] ${rest}` : rest;
        if (on) b.classList.add('on');
        inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
      }));
      inp.addEventListener('input', () => { const m = inp.value.match(/^\s*\[(SB|WB)\]/i); $$('[data-hwtag]', ln).forEach((x) => x.classList.toggle('on', !!m && x.dataset.hwtag === m[1].toUpperCase())); });
      $('[data-hwmdel]', ln).onclick = () => { const wrap = ln.parentElement; if ($$('.hw-mline', wrap).length > 1) ln.remove(); else { inp.value = ''; $$('[data-hwtag]', ln).forEach((x) => x.classList.remove('on')); } };
    };
    // 숙제 받을 학생 고르기 (초등 반 빼고): 비어 있으면 반 전체
    const pickLabel = (sids) => (sids.length ? `👥 ${sids.length}명` : '👥 모두');
    const hwLineHtml = (memo = '', sids = []) => `<div class="hw-line mt-s" data-sids="${sids.join(',')}"><div class="row"><span class="small muted">📝</span><input type="text" data-hwline value="${h(memo)}" placeholder="예: 쎈 p.45~50" style="flex:1">${hwPick ? `<button type="button" class="btn sm ${sids.length ? 'primary' : ''}" data-hwpick>${pickLabel(sids)}</button>` : ''}<button type="button" class="btn sm danger" data-hwdel>✕</button></div>
      ${hwPick ? `<div class="hw-pickbox" hidden><div class="chips"><button type="button" class="pick ${sids.length ? '' : 'on'}" data-pall>모두</button>${att.rows.map((r) => `<button type="button" class="pick ${sids.includes(r.student_id) ? 'on' : ''}" data-psid="${r.student_id}">${h(r.name)}</button>`).join('')}</div><div class="small muted">고른 학생 숙제함에만 들어가요 · 아무도 안 고르면 반 전체</div></div>` : ''}</div>`;
    const wireHwRow = (row) => {
      $$('[data-hwunit]', row).forEach((u) => (u.onclick = () => { const on = !u.classList.contains('on'); $$('[data-hwunit]', row).forEach((x) => x.classList.remove('on')); if (on) u.classList.add('on'); }));
      const sel = $('[data-hwbook], [data-hwbooktxt]', row);
      if (sel) sel.addEventListener('input', () => (row.dataset.touched = '1'));
      $$('.hw-mline', row).forEach(wireMLine);
      // Voca: 버튼을 누르면 그 숙제 줄이 생기고, 다시 누르면 빠져요
      const vSync = () => $$('[data-vhw]', row).forEach((b) => b.classList.toggle('on', $$('[data-hwmemo]', row).some((i) => i.value.trim() === b.dataset.vhw)));
      $$('[data-vhw]', row).forEach((b) => (b.onclick = () => {
        const txt = b.dataset.vhw;
        const ins = $$('[data-hwmemo]', row);
        const same = ins.find((i) => i.value.trim() === txt);
        if (same) { if (ins.length > 1) same.closest('.hw-mline').remove(); else same.value = ''; }
        else {
          // 같은 줄(암기 방법끼리)은 바꿔 끼우고, 아니면 빈 줄을 쓰거나 새 줄을 만들어요
          const group = VOCA_HW.find((g) => g.includes(txt));
          const swap = ins.find((i) => group.includes(i.value.trim()));
          const empty = ins.find((i) => !i.value.trim());
          if (swap) swap.value = txt;
          else if (empty) empty.value = txt;
          else { const d2 = document.createElement('div'); d2.innerHTML = hwMLineHtml(txt, true); const ln = d2.firstElementChild; $('.hw-mlines', row).appendChild(ln); wireMLine(ln); }
        }
        vSync(); row.dataset.touched = '1';
      }));
      row.addEventListener('input', vSync);
      row.addEventListener('click', () => setTimeout(vSync));
      vSync();
      $('[data-hwmadd]', row).onclick = () => {
        const d = document.createElement('div');
        const prev = $$('[data-hwmemo]', row).map((i) => i.value.match(/^\s*\[(SB|WB)\]/i)).filter(Boolean).pop();
        d.innerHTML = isVoca(row.dataset.hwarea) ? hwMLineHtml('', true) : hwMLineHtml(prev && prev[1].toUpperCase() === 'SB' ? '[WB] ' : '');
        const ln = d.firstElementChild; $('.hw-mlines', row).appendChild(ln); wireMLine(ln); const ni = $('[data-hwmemo]', ln); ni.focus(); ni.setSelectionRange(ni.value.length, ni.value.length);
      };
    };
    // 숙제 모으기: 교재 줄은 줄마다 한 건, 메모 줄도 한 건
    const collectHw = () => [
      ...$$('.hw-row', box).flatMap((r) => {
        const sel = $('[data-hwbook], [data-hwbooktxt]', r), un = $('[data-hwunit].on', r);
        const base = { area: r.dataset.hwarea, book: sel ? sel.value.trim() : '', unit: un ? Number(un.dataset.hwunit) : null };
        const memos = $$('[data-hwmemo]', r).map((i) => i.value.trim()).filter((m) => m && !/^\[(SB|WB)\]$/i.test(m));
        return memos.length ? memos.map((memo) => ({ ...base, memo })) : base.unit ? [{ ...base, memo: '' }] : [];
      }),
      ...$$('.hw-line', box).map((ln) => ({ area: '', book: '', unit: null, memo: $('[data-hwline]', ln).value.trim(), sids: (ln.dataset.sids || '').split(',').filter(Boolean).map(Number) })).filter((x) => x.memo),
    ];
    const wireHwLine = (ln) => {
      $('[data-hwdel]', ln).onclick = () => ln.remove();
      const pb = $('[data-hwpick]', ln);
      if (!pb) return;
      const box2 = $('.hw-pickbox', ln);
      const upd = () => { const ids = $$('[data-psid].on', ln).map((b) => Number(b.dataset.psid)); ln.dataset.sids = ids.join(','); $('[data-pall]', ln).classList.toggle('on', !ids.length); pb.textContent = pickLabel(ids); pb.classList.toggle('primary', !!ids.length); };
      pb.onclick = () => (box2.hidden = !box2.hidden);
      $('[data-pall]', ln).onclick = () => { $$('[data-psid]', ln).forEach((b) => b.classList.remove('on')); upd(); };
      $$('[data-psid]', ln).forEach((b) => (b.onclick = () => { b.classList.toggle('on'); upd(); }));
    };
    const lessonBook = (area) => { const c = $(`.lesson-card[data-larea="${CSS.escape(area)}"]`, box); if (!c) return ''; const b2 = $('[data-lbook].on', c); const t2 = $('[data-lbooktxt]', c); return b2 ? b2.dataset.lbook : t2 ? t2.value.trim() : ''; };
    const syncHw = () => {
      const wrap = $('#hwRows', box);
      if (!wrap) return;
      const areas = $$('.lesson-card[data-larea]', box).filter((c) => !c.hidden).map((c) => c.dataset.larea);
      for (const row of $$('.hw-row', wrap)) {
        const filled = $('[data-hwunit].on', row) || $$('[data-hwmemo]', row).some((i) => i.value.replace(/^\s*\[(SB|WB)\]\s*/i, '').trim());
        if (!areas.includes(row.dataset.hwarea) && !filled) row.remove();
      }
      for (const a of areas) {
        let row = $(`.hw-row[data-hwarea="${CSS.escape(a)}"]`, wrap);
        if (!row) { const d = document.createElement('div'); d.innerHTML = hwRowHtml(a, { book: lessonBook(a) }); row = d.firstElementChild; wrap.appendChild(row); wireHwRow(row); }
        else if (!row.dataset.touched) { const sel = $('[data-hwbook], [data-hwbooktxt]', row); const lb = lessonBook(a); if (sel && lb) sel.value = lb; }
      }
    };
    if (!T && !I) {
      const savedLines = hwSaved.filter((x) => !x.area);
      const legacy = !hwSaved.length && log && log.homework ? String(log.homework).split(/\s*\/\s*|\n/).filter(Boolean).map((memo) => ({ memo })) : [];
      $('#hwLines', box).innerHTML = (savedLines.length ? savedLines : legacy.length ? legacy : [{ memo: '' }]).map((x) => hwLineHtml(x.memo, x.sids || [])).join('');
      $$('.hw-line', box).forEach(wireHwLine);
      $('#hwLineAdd', box).onclick = () => { const d = document.createElement('div'); d.innerHTML = hwLineHtml(); const ln = d.firstElementChild; $('#hwLines', box).appendChild(ln); wireHwLine(ln); $('input', ln).focus(); };
    }
    if (T) {
      const saved = [];
      for (const x of hwSaved.filter((y) => y.area)) {
        const last = saved[saved.length - 1];
        if (last && last.area === x.area && (last.book || '') === (x.book || '') && (last.unit || null) === (x.unit || null)) last.memos.push(x.memo || '');
        else saved.push({ ...x, memos: [x.memo || ''] });
      }
      $('#hwRows', box).innerHTML = saved.map((x) => hwRowHtml(x.area, x)).join('');
      $$('.hw-row', box).forEach((r) => { r.dataset.touched = '1'; wireHwRow(r); });
      $('#hwLines', box).innerHTML = hwSaved.filter((x) => !x.area).map((x) => hwLineHtml(x.memo)).join('') || (log && log.homework && !hwSaved.length ? hwLineHtml(log.homework) : '');
      $$('.hw-line', box).forEach(wireHwLine);
      $('#hwLineAdd', box).onclick = () => { const d = document.createElement('div'); d.innerHTML = hwLineHtml(); const ln = d.firstElementChild; $('#hwLines', box).appendChild(ln); wireHwLine(ln); $('input', ln).focus(); };
      syncHw();
      $$('[data-area], [data-lclose], [data-lbook]', box).forEach((x) => x.addEventListener('click', () => setTimeout(syncHw)));
      $$('[data-lbooktxt]', box).forEach((x) => x.addEventListener('input', syncHw));
    }
    $$('[data-pickstu]', box).forEach((b) => (b.onclick = () => {
      const on = b.classList.toggle('on');
      const tr = $(`tr[data-sid="${b.dataset.pickstu}"]`, box);
      if (!tr) return;
      tr.hidden = !on;
      if (on) { const inp = $('input[name^=note_]', tr); inp && inp.focus(); }
      else { $$('[data-seg^="ach_"].on', tr).forEach((x) => x.click()); const inp = $('input[name^=note_]', tr); if (inp) inp.value = ''; }
    }));
    $('#editUnits', box).onclick = (e) => { e.preventDefault(); setupModal(courseId, () => renderLog(box, courseId, date)); };
    // 성취도 지우기 (저장된 일지면 바로 지워져요)
    $$('[data-achclr]', box).forEach((b) => (b.onclick = async () => {
      const sid = b.dataset.achclr;
      const name = (att.rows.find((r) => String(r.student_id) === sid) || {}).name || '';
      if (!confirm(`${name} 학생의 성취도와 메모를 지울까요? (숙제·진도는 그대로 남아요)`)) return;
      try {
        await api('POST', '/api/classlog/clear-achieve', { course_id: courseId, date, student_id: Number(sid) });
        $$(`[data-seg="ach_${sid}"].on`, box).forEach((x) => x.click());
        const inp = $(`input[name="note_${sid}"]`, box); if (inp) inp.value = '';
        if (T) { const chip = $(`[data-pickstu="${sid}"]`, box); if (chip && chip.classList.contains('on')) { chip.classList.remove('on'); const tr = $(`tr[data-sid="${sid}"]`, box); if (tr) tr.hidden = true; } }
        toast(`${name} 학생 성취도를 지웠어요`);
      } catch (e) { toast(e.message); }
    }));
    if ($('#classClr', box)) $('#classClr', box).onclick = async () => {
      if (!confirm('반 전체 분위기·성취도·메모를 지울까요?')) return;
      try {
        await api('POST', '/api/classlog/clear-achieve', { course_id: courseId, date, whole_class: true });
        $$('[data-mood].on', box).forEach((x) => x.classList.remove('on'));
        $$('[data-seg="class_achieve"].on', box).forEach((x) => x.click());
        const t = $('textarea[name=class_note]', box); if (t) t.value = '';
        toast('반 전체 성취도를 지웠어요');
      } catch (e) { toast(e.message); }
    };
    // ── 📋 오늘 수업 한눈에 (고르는 대로 바로 바뀌어요)
    const drawSum = () => {
      const el = $('#todaySum', box);
      if (!el) return;
      const lines = [];
      if (T) {
        for (const c of $$('.lesson-card[data-larea]', box).filter((x) => !x.hidden)) {
          const bk = $('[data-lbook].on', c), bt = $('[data-lbooktxt]', c), un = $('[data-lunit].on', c), memo = $('[data-lmemo]', c).value.trim(), kd = $('[data-lkind].on', c);
          const book = bk ? bk.dataset.lbook : bt ? bt.value.trim() : '';
          lines.push(`<div class="ts-row"><span class="ts-k">${h(c.dataset.larea)}</span><span>${h(book || '교재 안 고름')}${un ? ` · <b>UNIT ${un.dataset.lunit}</b>` : ''}${kd ? ` · <span class="chip blue">${h(kd.dataset.lkind)}</span>` : ''}${memo ? ` <span class="muted">— ${h(memo)}</span>` : ''}</span></div>`);
        }
      } else {
        const ct = $('textarea[name=content]', box);
        const picked = $$('#unitArea input[type=checkbox]:checked', box).map((i) => i.closest('label').textContent.trim());
        if (ct && ct.value.trim()) lines.push(`<div class="ts-row"><span class="ts-k">진도</span><span>${h(ct.value.trim())}</span></div>`);
        if (picked.length) lines.push(`<div class="ts-row"><span class="ts-k">단원</span><span>${h(picked.join(', '))}</span></div>`);
      }
      for (const c of $$('.tocline', box)) {
        const t = tocByKey.get(c.dataset.tkey);
        const v = $('[data-tbook]', c).value;
        const book = t ? `${t.book} ${t.subject}` : v === 'free:' ? $('[data-tfree]', c).value.trim() : v.slice(5);
        const where = t ? [$('[data-tbig]', c) && $('[data-tbig]', c).value, $('[data-tmid]', c) && $('[data-tmid]', c).value, $('[data-tsmall]', c) && $('[data-tsmall]', c).value].filter(Boolean).join(' › ') : $('[data-tunit]', c).value.trim();
        const pg = $('[data-tpage]', c).value.trim();
        if (where || pg) lines.push(`<div class="ts-row"><span class="ts-k">진도</span><span>📗 <b>${h(book || '교재')}</b>${where ? ` · ${h(where)}` : ''}${pg ? ` <span class="muted">— ${h(pg)}</span>` : ''}</span></div>`);
      }
      for (const g of wordGroups) lines.push(`<div class="ts-row"><span class="ts-k">단어시험</span><span>${h(g.book || '')}${g.range ? ` · ${h(g.range)}` : ''}${g.kind ? ` · ${h(g.kind)}` : ''} · <b>${g.rows.length}명 중 통과 ${g.rows.filter((w) => w.passed).length}명</b>${g.rows.some((w) => !w.passed) ? ` <span class="red-t small">불통: ${h(g.rows.filter((w) => !w.passed).map((w) => nameOf.get(w.student_id) || '').join(', '))}</span>` : ''}</span></div>`);
      const hw = I ? [] : collectHw();
      if (hw.length) lines.push(`<div class="ts-row"><span class="ts-k">숙제 ${hw.length}건</span><span>${hw.map((x) => h([x.area && x.book ? x.book : x.area, x.unit ? `UNIT ${x.unit}` : '', x.memo].filter(Boolean).join(' '))).join(' <span class="muted">/</span> ')}</span></div>`);
      const st = att.rows.reduce((m, r) => { if (r.status) m[r.status] = (m[r.status] || 0) + 1; return m; }, {});
      const stTxt = Object.entries(st).map(([k, n]) => `${k} ${n}`).join(' · ');
      el.innerHTML = `<div class="row"><b>📋 오늘 수업 한눈에</b><span class="small muted">${prettyDate(date)} · 학생 ${att.rows.length}명${stTxt ? ` (${h(stTxt)})` : ''}</span></div>
        ${lines.length ? lines.join('') : '<div class="small muted mt-s">아래에서 영역·교재·UNIT을 고르고 숙제를 적으면 여기에 정리돼요.</div>'}`;
    };
    drawSum();
    const logForm = $('#logf', box);
    logForm.addEventListener('input', () => setTimeout(drawSum));
    logForm.addEventListener('click', () => setTimeout(drawSum));
    $('#hwOnly', box).onclick = async () => {
      const f = Object.fromEntries(new FormData($('#logf', box)));
      const hwItems = I ? [] : collectHw();
      const notesHw = !I ? [] : att.rows.map((r) => { const card = $(`.istu[data-isid="${r.student_id}"]`, box); return { student_id: r.student_id, hw_items: card ? $$('.ilines[data-kind="h"] .iline', card).map((ln) => ({ book: $('[data-ibook]', ln).value, memo: $('[data-imemo]', ln).value.trim() })).filter((x) => x.memo) : [] }; });
      try {
        await api('PUT', '/api/classlog', { course_id: courseId, date, hw_only: true, homework: '', homework_items: hwItems, notes: notesHw });
        toast('숙제를 저장했어요 · 새솔 노트에 바로 보여요 (일지는 나중에 마저 써 주세요)');
        renderLog(box, courseId, date);
      } catch (err) { toast(err.message); }
    };
    $('#logf', box).onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const linesOf = (sid, kind) => { const card = $(`.istu[data-isid="${sid}"]`, box); if (!card) return []; return $$(`.ilines[data-kind="${kind}"] .iline`, card).map((ln) => ({ book: $('[data-ibook]', ln).value, memo: $('[data-imemo]', ln).value.trim() })).filter((x) => x.memo); };
      const notesBody = att.rows.map((r) => ({ student_id: r.student_id, note: f['note_' + r.student_id] || '', hw: f['hw_' + r.student_id] || '', achieve: f['ach_' + r.student_id] || '', progress: linesOf(r.student_id, 'p'), hw_items: linesOf(r.student_id, 'h') }));
      const unit_ids = Object.keys(f).filter((k) => k.startsWith('u_')).map((k) => Number(k.slice(2)));
      try {
        const books = $$('[data-book].on', box).map((b) => b.dataset.book);
        const ex = {};
        fields.forEach((fd, i) => {
          const on = $(`[data-ex="${i}"].on`, box), tx = $(`[data-ext="${i}"]`, box);
          const v = on ? on.dataset.v : tx ? tx.value.trim() : '';
          if (v) ex[fd.name] = v;
        });
        const lessonsBody = $$('.lesson-card[data-larea]', box).filter((c) => !c.hidden).map((c) => {
          const bk = $('[data-lbook].on', c), bt = $('[data-lbooktxt]', c), un = $('[data-lunit].on', c);
          const kd = $('[data-lkind].on', c); return { area: c.dataset.larea, book: bk ? bk.dataset.lbook : bt ? bt.value.trim() : '', unit: un ? Number(un.dataset.lunit) : null, memo: $('[data-lmemo]', c).value.trim(), kind: kd ? kd.dataset.lkind : '' };
        });
        if (T) for (const L of lessonsBody) if (!L.book && !L.unit && !L.memo) throw new Error(`${L.area}: 교재나 UNIT을 고르거나 수업 내용을 적어 주세요`);
        const tocBody = !TOC ? [] : $$('.tocline', box).map((c) => {
          const t = tocByKey.get(c.dataset.tkey);
          if (t) return { book: t.book, subject: t.subject, big: $('[data-tbig]', c).value, mid: $('[data-tmid]', c).value, small: $('[data-tsmall]', c).value, page: $('[data-tpage]', c).value.trim() };
          const v = $('[data-tbook]', c).value;
          const book = v === 'free:' ? $('[data-tfree]', c).value.trim() : v.slice(5);
          return { book, subject: '', big: $('[data-tunit]', c).value.trim(), mid: '', small: '', page: $('[data-tpage]', c).value.trim() };
        }).filter((x) => x.big || x.page);
        const md = $('[data-mood].on', box);
        const hwItems = I ? [] : collectHw();
        await api('PUT', '/api/classlog', { course_id: courseId, date, content: f.content, homework: '', homework_items: hwItems, notes: notesBody, unit_ids, books, extras: ex, lessons: lessonsBody, toc_lessons: tocBody, class_mood: md ? md.dataset.mood : '', class_achieve: f.class_achieve || '', class_note: f.class_note || '' });
        toast('수업 일지를 저장했어요');
        renderLog(box, courseId, date);
      } catch (err) { toast(err.message); }
    };
  }

  // 반 수업 설정: 교재명 · 교재별 단원 · 일지 기타 항목 (반 관리 / 진도표 / 일지에서 열어요)
  async function unitsModal(courseId, done) { return setupModal(courseId, done); }
  async function setupModal(courseId, done) {
    const [{ course, units, tracks = [], indiv = null, toc_keys: tocKeys = [], toc_books: tocBooks = [] }, cat, crs] = await Promise.all([api('GET', `/api/courses/${courseId}/units`), api('GET', '/api/catalog').catch(() => ({ books: [] })), api('GET', '/api/courses')]);
    let fields = [];
    try { fields = JSON.parse(course.log_fields || '[]') || []; } catch {}
    const groups = [];
    for (const u of units) {
      const k = u.book || '';
      let g = groups.find((x) => x.book === k);
      if (!g) groups.push((g = { book: k, units: [] }));
      g.units.push(u);
    }
    if (!groups.length) groups.push({ book: '', units: [] });
    const others = crs.courses.filter((c) => c.id !== courseId);
    const bookBlock = (g) => `<div class="bkblock card">
      <div class="row"><input type="text" class="bk-name-in" list="catList" value="${h(g.book)}" placeholder="교재명 (예: 쎈 수학 중2-1)" style="flex:1"><button type="button" class="btn sm danger" data-rmbk>교재 빼기</button></div>
      <textarea class="bk-units" style="min-height:120px;margin-top:6px" placeholder="한 줄에 한 단원 (예정일은 | 뒤에, 선택)&#10;1단원 일차함수의 뜻 | 2026-12-01&#10;2단원 일차함수의 그래프">${h(g.units.map((u) => `${u.title}${u.planned_date ? ' | ' + u.planned_date : ''}`).join('\n'))}</textarea>
      ${g.units.some((u) => u.done_date) ? `<div class="small muted">완료: ${g.units.filter((u) => u.done_date).map((u) => h(u.title)).join(', ')}</div>` : ''}
    </div>`;
    const trackRow = (t = { name: '', books: [], units: 16 }) => `<div class="bkblock card trackrow">
      <div class="row"><input type="text" class="t-name" value="${h(t.name)}" placeholder="영역 (예: Speaking)" style="flex:1"><span class="small muted">UNIT</span><input type="number" class="t-units" value="${t.units || ''}" min="0" max="60" style="width:80px" placeholder="16"><button type="button" class="btn sm danger" data-rmt>✕</button></div>
      <textarea class="t-books" style="min-height:80px;margin-top:6px" placeholder="교재 — 한 줄에 하나 (비워 두면 교재 이름을 글로 적어요)&#10;Come On Everyone 1&#10;Come On Everyone 2">${h((t.books || []).join('\n'))}</textarea></div>`;
    const fieldRow = (f = { name: '', options: [] }) => `<div class="row fieldrow" style="margin-bottom:6px"><input type="text" class="f-name" value="${h(f.name)}" placeholder="항목 이름 (예: 단어시험)" style="flex:1"><input type="text" class="f-opts" value="${h((f.options || []).join(', '))}" placeholder="선택지를 쉼표로 (예: 통과, 재시험) · 비우면 글로 적기" style="flex:2"><button type="button" class="btn sm danger" data-rmf>✕</button></div>`;
    modal({
      title: `${course.name} · 수업 일지 설정`, wide: true, submitText: '저장',
      body: `
        <datalist id="catList">${cat.books.map((b) => `<option value="${h(b.name)}">`).join('')}</datalist>
        ${others.length ? `<div class="row small" style="margin-bottom:10px"><span class="muted">다른 반 설정 그대로 가져오기</span><select id="copyFrom" style="width:auto"><option value="">— 반 고르기 —</option>${others.map((c) => `<option value="${c.id}">${h(c.name)}</option>`).join('')}</select><button type="button" class="btn sm" id="copyGo">가져오기</button></div>` : ''}
        <div class="form-sec">📗 교재 목차로 쓰기 (교재 → 대단원 → 중단원 → 소단원 → 페이지)</div>
        <div class="chips">${tocBooks.map((t) => `<label class="pick ${tocKeys.includes(t.key) ? 'on' : ''}"><input type="checkbox" class="tockey" value="${h(t.key)}" ${tocKeys.includes(t.key) ? 'checked' : ''} hidden>${h(t.book)} ${h(t.subject)} <span class="small muted">${t.count}개</span></label>`).join('') || '<span class="small muted">아직 목차가 없어요</span>'}</div>
        ${isOwner() || isManager() ? `<div class="row small mt-s"><label class="btn sm" style="cursor:pointer">📂 목차 엑셀 올리기<input type="file" id="tocFile" accept=".xlsx,.csv" hidden></label><span class="muted">첫 줄: 교재 · 과목 · 대단원 · 중단원 · 소단원 · 페이지 (같은 교재·과목은 새 목차로 바뀌어요)</span></div>` : ''}
        <div class="form-sec mt">👤 학생별(개별) 수업</div>
        <label class="inline-check"><input type="checkbox" id="indivOn" ${indiv ? 'checked' : ''}> 학생마다 진도·숙제를 따로 써요 (개별 수업 반)</label>
        <div id="indivBox" ${indiv ? '' : 'hidden'}><textarea id="indivBooks" style="min-height:110px;margin-top:6px" placeholder="고를 교재 — 한 줄에 하나">${h((indiv ? indiv.books : []).join('\n'))}</textarea>
          <button type="button" class="btn sm" id="indivPreset">초등수학 교재 넣기 (왕수학 기본편 · 왕수학 실력편 · 플라토 · 수학독해 · 수학리더 연산 · 몬스터 연산)</button></div>
        <div class="form-sec mt">📗 수업 영역 (영역 → 교재 → UNIT)</div>
        <p class="small muted" style="margin-top:-4px">영역을 넣으면 수업 일지에서 <b>영역 → 교재 → UNIT → 수업 내용</b> 순서로 눌러서 써요. 영어 반처럼 여러 교재를 같이 쓰는 반에 좋아요. 비워 두면 예전처럼 써요.</p>
        <div id="tList">${tracks.map(trackRow).join('')}</div>
        <div class="row"><button type="button" class="btn sm" id="tAdd">＋ 영역 추가</button><button type="button" class="btn sm" id="tPreset">초등영어 구성 넣기 (Speaking·Grammar·Reading·Listening·Voca)</button>${tracks.length ? '<button type="button" class="btn sm danger" id="tClear">영역 모두 빼기</button>' : ''}</div>
        <div class="form-sec mt">📚 교재와 단원 (진도표)</div>
        <p class="small muted" style="margin-top:-4px">수업 일지에서 교재를 누르면 그 교재의 단원이 나와요. 단원을 누르면 진도표에 "완료"로 기록돼요. 교재명은 [교재 관리]에 있는 교재를 목록에서 고를 수도 있어요.</p>
        <div id="bkList">${groups.map(bookBlock).join('')}</div>
        <button type="button" class="btn sm" id="bkAdd">＋ 교재 추가</button>
        <div class="form-sec mt">🗂️ 기타 항목 (원하는 만큼)</div>
        <p class="small muted" style="margin-top:-4px">예) 단어시험: 통과, 재시험 / 수업 태도: 좋음, 보통, 산만 / 클리닉: 함, 안 함 / 다음 수업 준비물 (선택지 없이 글로)</p>
        <div id="fList">${(fields.length ? fields : [{ name: '', options: [] }]).map(fieldRow).join('')}</div>
        <button type="button" class="btn sm" id="fAdd">＋ 항목 추가</button>`,
      onOpen: (f, close) => {
        const wireBk = (el) => ($('[data-rmbk]', el).onclick = () => el.remove());
        const wireF = (el) => ($('[data-rmf]', el).onclick = () => el.remove());
        $$('.bkblock', f).forEach(wireBk);
        $$('.fieldrow', f).forEach(wireF);
        $$('.tockey', f).forEach((c) => (c.onchange = () => c.parentElement.classList.toggle('on', c.checked)));
        if ($('#tocFile', f)) $('#tocFile', f).onchange = async (e) => {
          const file = e.target.files[0]; if (!file) return;
          try {
            const grid = /\.csv$/i.test(file.name) ? (await file.text()).replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.split(',')) : await readXlsx(file);
            const n = (c) => String(c ?? '').replace(/\s/g, '');
            const hi = grid.findIndex((r) => r.some((c) => /대단원/.test(n(c))));
            const head = (hi >= 0 ? grid[hi] : ['교재', '과목', '대단원', '중단원', '소단원', '페이지']).map(n);
            const col = (re) => head.findIndex((x) => re.test(x));
            const C = { book: col(/교재/), subject: col(/과목|책/), big: col(/대단원/), mid: col(/중단원/), small: col(/소단원/), page: col(/페이지|쪽/) };
            const rows = grid.slice(hi + 1).map((r) => Object.fromEntries(Object.entries(C).map(([k, i]) => [k, i >= 0 ? String(r[i] ?? '').trim() : '']))).filter((r) => Object.values(r).some(Boolean));
            const p = await api('POST', '/api/toc', { rows, preview: true });
            if (!confirm(`${p.books.map((b) => `${b.key.replace('|', ' ')} (${b.count}개)`).join(', ')} 목차를 올릴까요?`)) return;
            await api('POST', '/api/toc', { rows });
            toast('목차를 올렸어요'); close(); setupModal(courseId, done);
          } catch (err) { toast(err.message); }
          e.target.value = '';
        };
        $('#indivOn', f).onchange = (e) => { $('#indivBox', f).hidden = !e.target.checked; if (e.target.checked && !$('#indivBooks', f).value.trim()) $('#indivPreset', f).click(); };
        $('#indivPreset', f).onclick = () => ($('#indivBooks', f).value = ['왕수학 기본편', '왕수학 실력편', '플라토', '수학독해', '수학리더 연산', '몬스터 연산'].join('\n'));
        const wireT = (el) => ($('[data-rmt]', el).onclick = () => el.remove());
        $$('.trackrow', f).forEach(wireT);
        const addT = (t) => { const d = document.createElement('div'); d.innerHTML = trackRow(t); const el = d.firstElementChild; $('#tList', f).appendChild(el); wireT(el); return el; };
        $('#tAdd', f).onclick = () => $('.t-name', addT()).focus();
        $('#tPreset', f).onclick = () => {
          if ($$('.trackrow', f).length && !confirm('지금 영역을 초등영어 구성으로 바꿀까요?')) return;
          $('#tList', f).innerHTML = '';
          const r = (n, fn) => Array.from({ length: n }, (_, i) => fn(i + 1));
          [['Speaking', r(6, (n) => `Come On Everyone ${n}`)], ['Grammar', [...r(3, (n) => `Grammar Stage Start ${n}`), ...r(3, (n) => `Grammar Stage ${n}`), ...r(3, (n) => `Grammar Stage Plus ${n}`)]],
            ['Reading', ['Read It 60-1', 'Read It 60-2', 'Read It 100-1', 'Read It 100-2', 'Read It 100-3']], ['Listening', [...r(3, (n) => `Listening Stage Start ${n}`), ...r(3, (n) => `Listening Stage ${n}`), ...r(3, (n) => `Listening Stage Plus ${n}`)]], ['Voca', []]]
            .forEach(([name, books]) => addT({ name, books, units: 16 }));
        };
        if ($('#tClear', f)) $('#tClear', f).onclick = () => { $('#tList', f).innerHTML = ''; };
        $('#bkAdd', f).onclick = () => { const d = document.createElement('div'); d.innerHTML = bookBlock({ book: '', units: [] }); const el = d.firstElementChild; $('#bkList', f).appendChild(el); wireBk(el); $('.bk-name-in', el).focus(); };
        $('#fAdd', f).onclick = () => { const d = document.createElement('div'); d.innerHTML = fieldRow(); const el = d.firstElementChild; $('#fList', f).appendChild(el); wireF(el); $('.f-name', el).focus(); };
        if ($('#copyGo', f)) $('#copyGo', f).onclick = async () => {
          const from = $('#copyFrom', f).value;
          if (!from) return toast('가져올 반을 골라 주세요');
          if (!confirm('그 반의 수업 영역·교재·단원·기타 항목으로 바꿀까요? (이미 완료한 단원 기록은 남아요)')) return;
          await api('POST', `/api/courses/${courseId}/copy-setup`, { from_course_id: Number(from) });
          toast('가져왔어요');
          close();
          setupModal(courseId, done);
        };
      },
      onSubmit: async (_d, f) => {
        const keyOf = new Map(units.map((u) => [`${u.book || ''}|${u.title}`, u.id]));
        const list = [];
        for (const blk of $$('.bkblock', f)) {
          const book = $('.bk-name-in', blk).value.trim();
          for (const line of $('.bk-units', blk).value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
            const [t, dt] = line.split('|').map((x) => x.trim());
            const m = (dt || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
            list.push({ id: keyOf.get(`${book}|${t}`) || null, book, title: t, planned_date: m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null });
          }
          if (book && !$('.bk-units', blk).value.trim()) list.push({ id: keyOf.get(`${book}|(전체)`) || null, book, title: '(전체)' });
        }
        const fieldsBody = $$('.fieldrow', f).map((r) => ({ name: $('.f-name', r).value.trim(), options: $('.f-opts', r).value })).filter((x) => x.name);
        await api('PUT', `/api/courses/${courseId}/units`, { units: list });
        await api('PUT', `/api/courses/${courseId}/log-fields`, { fields: fieldsBody });
        const tracksBody = $$('.trackrow', f).map((r) => ({ name: $('.t-name', r).value.trim(), units: $('.t-units', r).value, books: $('.t-books', r).value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) })).filter((x) => x.name);
        await api('PUT', `/api/courses/${courseId}/tracks`, { tracks: tracksBody });
        await api('PUT', `/api/courses/${courseId}/toc`, { keys: $$('.tockey:checked', f).map((c) => c.value) });
        await api('PUT', `/api/courses/${courseId}/indiv`, { on: $('#indivOn', f).checked, books: $('#indivBooks', f).value });
        toast('수업 일지 설정을 저장했어요');
        done && done();
      },
    });
  }


  // ───────── 영단어 시험 채점 (휴대폰용) ─────────
  // 시험지 사진을 작게 줄여요 (긴 쪽 1400px, 용량이 크면 화질을 낮춰요)
  async function shrinkPhoto(file) {
    const u = URL.createObjectURL(file);
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('사진을 열 수 없어요')); i.src = u; });
    const M = 1400, sc = Math.min(1, M / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(u);
    let q = 0.72, out = c.toDataURL('image/jpeg', q);
    while (out.length > 850000 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
    return out;
  }

  // 📑 시험지 분석기
  const AN_HEAD = ['번호', '배점', '정답', '단원', '유형', '난이도', '전국 정답률(%)', '메모'];
  const DIFF_CLS = { 하: 'blue', 중하: 'green', 중: 'gold', 중상: 'orange', 상: 'red' };
  const diffChip = (d) => (d ? `<span class="chip ${DIFF_CLS[d] || ''}">${h(d)}</span>` : '');
  function analysisMetaModal(a, meta, onDone) {
    modal({
      title: a ? '📑 시험 정보 고치기' : '📑 새 시험 분석', submitText: a ? '저장' : '만들기',
      body: `<div class="grid2"><label class="field"><span>종류</span><select name="kind">${meta.kinds.map((k) => `<option ${k === ((a && a.kind) || '내신') ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label class="field"><span>시험 이름</span><input name="title" value="${h((a && a.title) || '')}" placeholder="예: 2026학년도 2학기 기말고사"></label>
        <label class="field"><span>학교 <span class="small muted">(모의고사는 비워도 돼요)</span></span><input name="school" value="${h((a && a.school) || '')}" placeholder="예: 영주중"></label>
        <label class="field"><span>학년</span><input name="grade" value="${h((a && a.grade) || '')}" placeholder="예: 중1, 고2"></label>
        <label class="field"><span>과목</span><select name="subject"><option value="">(없음)</option>${meta.subjects.map((x) => `<option ${x === ((a && a.subject) || '') ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="field"><span>시험 날짜</span><input type="date" name="exam_date" value="${h((a && a.exam_date) || todayStr())}"></label></div>
        <label class="field"><span>시험 범위</span><input name="scope" value="${h((a && a.scope) || '')}" placeholder="예: 1학기 정비례·반비례 + 2학기 원과 부채꼴~상대도수"></label>`,
      onSubmit: async (v) => {
        if (a) { await api('PUT', `/api/analyses/${a.id}`, v); toast('저장했어요'); onDone && onDone(); }
        else { const r = await api('POST', '/api/analyses', v); location.hash = `#/analysis/${r.id}`; }
      },
    });
  }
  // 이미지는 긴 쪽 1600px로 줄여서 보내요 (PDF는 그대로)
  const fileToData = (file) => new Promise((res, rej) => {
    if (file.type === 'application/pdf') { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('파일을 읽지 못했어요')); fr.readAsDataURL(file); return; }
    const im = new Image();
    im.onload = () => { const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)); const cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(im.src); res(cv.toDataURL('image/jpeg', 0.85)); };
    im.onerror = () => rej(new Error('사진을 읽지 못했어요'));
    im.src = URL.createObjectURL(file);
  });
  function analysisAiModal(a, onDone) {
    let files = [];
    modal({
      title: '🤖 AI로 시험지 분석', wide: true, submitText: '분석 시작',
      body: `<p class="small">시험지 사진(또는 PDF)을 <b>모든 쪽</b> 올려 주세요. 답안지가 있으면 같이 올리고 <b>답안지</b>에 체크하면 더 정확해요.</p>
        <label class="btn" style="cursor:pointer">📂 사진·PDF 고르기<input type="file" id="aiFiles" accept="image/*,application/pdf" multiple hidden></label>
        <div id="aiList" class="mt-s"></div>
        <div class="small muted mt-s">⏱ 1~3분쯤 걸려요. 창을 닫지 말고 기다려 주세요. 지금 표에 있는 문항 분석은 새 결과로 바뀌어요(학원 학생 답은 그대로).<br>💡 문항 원문은 옮겨 적지 않고 단원·유형·난이도만 정리해요. 결과는 꼭 한 번 훑어보고 고쳐 주세요.</div>`,
      onOpen: (f) => {
        const draw = () => { $('#aiList', f).innerHTML = files.map((x, i) => `<div class="row small"><span>${x.file.type === 'application/pdf' ? '📄' : '🖼️'} ${h(x.file.name)}</span><label class="inline-check"><input type="checkbox" data-aik="${i}" ${x.key ? 'checked' : ''}> 답안지</label><button type="button" class="linkbtn small" data-aid="${i}">빼기</button></div>`).join('') || '<div class="small muted">아직 고른 파일이 없어요</div>';
          $$('[data-aik]', f).forEach((c) => (c.onchange = () => (files[Number(c.dataset.aik)].key = c.checked)));
          $$('[data-aid]', f).forEach((b) => (b.onclick = () => { files.splice(Number(b.dataset.aid), 1); draw(); })); };
        $('#aiFiles', f).onchange = (e) => { for (const file of e.target.files) files.push({ file, key: /답|정답|answer/i.test(file.name) }); e.target.value = ''; draw(); };
        draw();
      },
      onSubmit: async (v, f) => {
        if (!files.length) throw new Error('시험지를 먼저 골라 주세요');
        const btn = $('button[type=submit]', f.closest('.modal-back')); if (btn) { btn.disabled = true; btn.textContent = '🤖 분석 중… (1~3분)'; }
        try {
          const data = [];
          for (const [i, x] of files.entries()) data.push({ data: await fileToData(x.file), label: x.key ? `답안지 ${i + 1}` : `시험지 ${i + 1}쪽` });
          const r = await api('POST', `/api/analyses/${a.id}/ai`, { files: data });
          toast(`${r.items}문항을 분석했어요. 꼭 확인하고 고쳐 주세요`);
          onDone && onDone();
        } catch (e) { if (btn) { btn.disabled = false; btn.textContent = '분석 시작'; } throw e; }
      },
    });
  }
  // ───── 📊 개인별 시험지 분석 (채팅에서 만든 엑셀 분석처럼) ─────
  const anWrongSet = (x) => new Set(String((x && x.wrong) || '').split(/[^0-9]+/).map(Number).filter((n) => n > 0));
  const anRound = (v) => Math.round(v * 10) / 10;
  function analysisPersonal(d, sid) {
    const items = d.items, x = d.answers.find((y) => y.student_id === sid);
    if (!x) return null;
    const w = anWrongSet(x), took = d.answers.filter((y) => !y.absent && y.score != null);
    const total = anRound(items.reduce((t, i) => t + (i.points || 0), 0));
    const right = items.filter((i) => !w.has(i.no)), wrong = items.filter((i) => w.has(i.no));
    const rank = took.length ? 1 + took.filter((y) => y.score > x.score).length : null;
    const groups = (keyf) => [...new Set(items.map(keyf))].map((k) => { const l = items.filter((i) => keyf(i) === k); return { k, n: l.length, pts: anRound(l.reduce((t, i) => t + (i.points || 0), 0)), ok: l.filter((i) => !w.has(i.no)).length, lost: anRound(l.filter((i) => w.has(i.no)).reduce((t, i) => t + (i.points || 0), 0)) }; });
    const units = groups((i) => i.unit || '(단원 없음)');
    const diffs = d.diffs.map((k) => groups((i) => i.difficulty || '').find((g) => g.k === k)).filter(Boolean);
    const easy = (i) => (i.nat_rate != null ? i.nat_rate >= 60 : i.acad_rate != null ? i.acad_rate >= 70 : ['하', '중하'].includes(i.difficulty));
    const hard = (i) => (i.nat_rate != null ? i.nat_rate < 40 : ['상', '중상'].includes(i.difficulty));
    const missedEasy = wrong.filter(easy), gotHard = right.filter(hard);
    const runs = []; let st = null;
    const nos = items.map((i) => i.no).sort((p, q2) => p - q2);
    nos.forEach((n, k) => { if (w.has(n)) { if (st == null) st = k; } else if (st != null) { if (k - st >= 4) runs.push([nos[st], nos[k - 1], k - st]); st = null; } });
    if (st != null && nos.length - st >= 4) runs.push([nos[st], nos[nos.length - 1], nos.length - st]);
    const ptsKinds = [...new Set(items.map((i) => i.points).filter((v) => v != null))].sort((p, q2) => p - q2);
    const byPts = ptsKinds.map((p) => ({ p, n: items.filter((i) => i.points === p).length, ok: right.filter((i) => i.points === p).length }));
    const notes = [];
    const worst = [...units].filter((u) => u.lost > 0).sort((p, q2) => q2.lost - p.lost)[0];
    const best = units.filter((u) => u.n >= 2 && u.ok === u.n);
    if (best.length) notes.push(`👍 ${best.map((u) => h(u.k)).join(', ')} 영역은 모두 맞혔어요.`);
    if (worst) notes.push(`📌 가장 많이 잃은 영역: <b>${h(worst.k)}</b> (${worst.n}문항 중 ${worst.n - worst.ok}개 오답, -${worst.lost}점)`);
    if (missedEasy.length) notes.push(`⚠️ 정답률이 높은(쉬운) 문항 ${missedEasy.length}개를 놓쳤어요: ${missedEasy.map((i) => i.no + '번').join(', ')} — 실수·시간 관리부터 잡으면 바로 오를 점수예요 (${anRound(missedEasy.reduce((t, i) => t + (i.points || 0), 0))}점).`);
    if (gotHard.length) notes.push(`🌟 어려운 문항 ${gotHard.map((i) => i.no + '번').join(', ')}을 맞혔어요.`);
    runs.forEach(([p, q2, n]) => notes.push(`⏱️ ${p}~${q2}번 ${n}문항을 연속으로 틀렸어요 — 시간이 모자랐는지, 이 구간 유형이 약한지 확인해 주세요.`));
    const common = wrong.filter((i) => i.acad_rate != null && i.acad_rate < 40);
    if (common.length && took.length > 2) notes.push(`👥 학원 친구들도 많이 틀린 문항: ${common.map((i) => i.no + '번').join(', ')} — 수업에서 함께 다룰 문항이에요.`);
    return { x, items, w, total, right, wrong, rank, took: took.length, units, diffs, byPts, notes, missedEasy };
  }
  function analysisPersonalHtml(d, P) {
    const a = d.analysis, rate = (v) => (v == null ? '-' : v + '%');
    const bar = (g) => `<div class="an-bar"><span class="an-bl">${h(g.k || '-')}</span><span class="an-track"><span class="an-fill ${g.ok === g.n ? 'green' : g.ok / g.n < 0.5 ? 'red' : 'gold'}" style="width:${Math.max(3, (g.ok / g.n) * 100)}%"></span></span><span class="an-bv"><b>${g.ok}/${g.n}</b> · -${g.lost}점</span></div>`;
    return `<div class="row" style="gap:20px;flex-wrap:wrap"><div><span class="small muted">점수</span><br><b style="font-size:26px">${P.x.score ?? '-'}</b><span class="muted"> / ${P.total}</span></div>
        <div><span class="small muted">맞은 문항</span><br><b style="font-size:20px">${P.right.length}</b><span class="muted"> / ${P.items.length}</span></div>
        ${d.avg != null ? `<div><span class="small muted">학원 평균</span><br><b style="font-size:20px">${d.avg}</b></div>` : ''}
        ${P.rank ? `<div><span class="small muted">학원 순위</span><br><b style="font-size:20px">${P.rank}</b><span class="muted"> / ${P.took}명</span></div>` : ''}
        ${P.byPts.length > 1 ? `<div><span class="small muted">배점별</span><br>${P.byPts.map((b) => `<span class="chip">${b.p}점 ${b.ok}/${b.n}</span>`).join(' ')}</div>` : ''}</div>
      <h3 class="small mt-s">🩺 진단</h3><ul class="small" style="line-height:1.7;margin:4px 0 0 18px;padding:0">${P.notes.map((n) => `<li>${n}</li>`).join('') || '<li>모두 맞혔어요! 🎉</li>'}</ul>
      <div class="an-cols mt-s"><div><h3 class="small">단원별 (맞은 수 / 문항)</h3>${P.units.map(bar).join('')}</div><div><h3 class="small">난이도별</h3>${P.diffs.map(bar).join('') || '<div class="small muted">난이도를 넣으면 보여요</div>'}</div></div>
      <h3 class="small mt-s">❌ 틀린 문항 ${P.wrong.length}개</h3>
      <div class="table-wrap"><table class="list"><thead><tr><th>번호</th><th>배점</th><th>정답</th><th>단원</th><th>유형</th><th>난이도</th><th style="text-align:right">전국</th><th style="text-align:right">학원</th></tr></thead><tbody>
        ${P.wrong.map((i) => `<tr${P.missedEasy.includes(i) ? ' style="background:#fff7e6"' : ''}><td><b>${i.no}</b></td><td>${i.points ?? ''}</td><td>${h(i.answer || '')}</td><td>${h(i.unit || '')}</td><td>${h(i.qtype || '')}</td><td>${diffChip(i.difficulty)}</td><td style="text-align:right">${rate(i.nat_rate)}</td><td style="text-align:right">${rate(i.acad_rate)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">없어요 🎉</td></tr>'}
      </tbody></table></div><div class="small muted">노란 줄 = 정답률이 높은데 놓친 문항</div>
      <h3 class="small mt-s">문항별 O·X</h3><div class="an-ox1">${P.items.map((i) => `<span class="${P.w.has(i.no) ? 'x' : 'o'}"><b>${i.no}</b>${P.w.has(i.no) ? '✕' : '○'}</span>`).join('')}</div>`;
  }
  function analysisPersonalModal(d, sid, onDone) {
    const P = analysisPersonal(d, sid); if (!P) return;
    const a = d.analysis, E = d.can_edit;
    modal({
      title: `📊 ${P.x.name} · ${a.title}`, wide: true, submitText: '한마디 저장',
      body: `<div id="anMeBody">${analysisPersonalHtml(d, P)}</div>
        <h3 class="small mt-s">💬 선생님 한마디 <span class="muted">${a.published ? '(학생 새솔 노트에도 보여요)' : '(공개하면 학생 새솔 노트에 보여요)'}</span></h3>
        ${E ? `<textarea name="comment" rows="4" placeholder="예: 듣기는 완벽해요. 빈칸 추론은 앞뒤 문장 근거 찾기 연습을 해 봐요.">${h(P.x.comment || '')}</textarea>` : `<div class="small">${h(P.x.comment || '아직 없어요').replace(/\n/g, '<br>')}</div>`}`,
      foot: `<button type="button" class="btn" id="anMePrint">🖨️ 보고서 인쇄</button><button type="button" class="btn" id="anMeXls">⬇ 엑셀</button>`,
      onOpen: (f) => {
        $('#anMePrint', f).onclick = () => analysisReportModal(d, sid, E ? $('[name=comment]', f).value : null);
        $('#anMeXls', f).onclick = () => {
          const strip = (t) => String(t).replace(/<[^>]+>/g, '');
          downloadXlsx(`${P.x.name}_${a.title}_분석.xlsx`, [
            { name: '요약', rows: [['항목', '내용'], ['학생', P.x.name], ['시험', a.title], ['점수', `${P.x.score} / ${P.total}`], ['맞은 문항', `${P.right.length} / ${P.items.length}`], ['학원 평균', d.avg ?? ''], ['학원 순위', P.rank ? `${P.rank} / ${P.took}` : ''], ['틀린 번호', [...P.w].sort((p, q2) => p - q2).join(', ')], ...P.notes.map((n, k) => [k ? '' : '진단', strip(n)]), ['선생님 한마디', E ? $('[name=comment]', f).value : P.x.comment || '']] },
            { name: '단원별', rows: [['단원', '문항 수', '맞은 수', '배점', '잃은 점수'], ...P.units.map((u) => [u.k, u.n, u.ok, u.pts, u.lost])] },
            { name: '문항', rows: [['번호', '배점', '정답', '단원', '유형', '난이도', '전국 정답률(%)', '학원 정답률(%)', '결과'], ...P.items.map((i) => [i.no, i.points ?? '', i.answer || '', i.unit || '', i.qtype || '', i.difficulty || '', i.nat_rate ?? '', i.acad_rate ?? '', P.w.has(i.no) ? 'X' : 'O'])] },
          ]);
        };
      },
      onSubmit: E ? async (v) => { await api('PUT', `/api/analyses/${a.id}/answers/${sid}/comment`, { comment: v.comment }); toast('한마디를 저장했어요'); onDone && onDone(); } : null,
    });
  }

  // ───── 🖨️ 개인별 시험 분석 보고서 (A4 세로 · 학생마다 한 장) ─────
  const AN_REP_SECS = [['sum', '점수 요약'], ['diag', '진단'], ['unit', '단원(영역)별 성취도'], ['diff', '난이도별 성취도'], ['ox', '문항별 O·X 한눈에'], ['items', '문항표'], ['review', '시험 총평'], ['cmt', '선생님 한마디'], ['sign', '확인란 (선생님·학부모)']];
  function anReportPrefs() { let p = {}; try { p = JSON.parse(localStorage.getItem('saesol_an_report') || '{}') || {}; } catch {} return { secs: Array.isArray(p.secs) ? p.secs : ['sum', 'diag', 'unit', 'diff', 'ox', 'items', 'review', 'cmt', 'sign'], items: p.items === 'all' ? 'all' : 'wrong' }; }
  function analysisReportModal(d, sid, cmtOverride) {
    const pref = anReportPrefs(), took = d.answers.filter((x) => !x.absent && x.score != null);
    if (!took.length) return toast('먼저 학생 결과(틀린 번호)를 넣어 주세요');
    modal({
      title: '🖨️ 개인별 시험 분석 보고서', submitText: '🖨️ 보고서 인쇄',
      body: `<div class="small muted">A4 세로 · 학생마다 새 페이지에서 시작해요 (내용이 많으면 2장). 인쇄 창에서 <b>PDF로 저장</b>을 고르면 파일로도 받을 수 있어요.</div>
        <h3 class="small mt">누구 보고서를 뽑을까요?</h3>
        ${sid ? `<label class="inline-check"><input type="radio" name="who" value="one" checked> ${h((d.answers.find((x) => x.student_id === sid) || {}).name || '')} 학생만</label>` : ''}
        <label class="inline-check"><input type="radio" name="who" value="all" ${sid ? '' : 'checked'}> 시험 본 학생 모두 (${took.length}명)</label>
        <label class="inline-check"><input type="radio" name="who" value="pick"> 골라서</label>
        <div id="anRepPick" class="chips mt-s" style="display:none">${took.map((x) => `<label class="inline-check" style="margin-right:10px"><input type="checkbox" name="pk" value="${x.student_id}" ${x.student_id === sid ? 'checked' : ''}> ${h(x.name)}</label>`).join('')}</div>
        <h3 class="small mt">보고서에 넣을 내용</h3>
        <div>${AN_REP_SECS.map(([k, t]) => `<label class="inline-check" style="margin-right:12px"><input type="checkbox" name="sec" value="${k}" ${pref.secs.includes(k) ? 'checked' : ''}> ${t}</label>`).join('')}</div>
        <h3 class="small mt">문항표</h3>
        <label class="inline-check"><input type="radio" name="items" value="wrong" ${pref.items === 'wrong' ? 'checked' : ''}> 틀린 문항만</label>
        <label class="inline-check"><input type="radio" name="items" value="all" ${pref.items === 'all' ? 'checked' : ''}> 전체 문항 (정답·결과 모두)</label>`,
      onOpen: (f) => { $$('[name=who]', f).forEach((r) => (r.onchange = () => ($('#anRepPick', f).style.display = $('[name=who]:checked', f).value === 'pick' ? '' : 'none'))); },
      onSubmit: (v, f) => {
        const who = $('[name=who]:checked', f).value;
        const sids = who === 'one' ? [sid] : who === 'all' ? took.map((x) => x.student_id) : $$('[name=pk]:checked', f).map((c) => Number(c.value));
        if (!sids.length) throw new Error('학생을 한 명 이상 골라 주세요');
        const secs = $$('[name=sec]:checked', f).map((c) => c.value), items = $('[name=items]:checked', f).value;
        try { localStorage.setItem('saesol_an_report', JSON.stringify({ secs, items })); } catch {}
        const win = window.open('', '_blank'); if (!win) throw new Error('팝업이 막혔어요. 주소창 오른쪽에서 팝업을 허용해 주세요');
        win.document.write(analysisReportHtml(d, sids, { secs, items, cmt: cmtOverride && sids.length === 1 && sids[0] === sid ? cmtOverride : null }));
        win.document.close();
      },
    });
  }
  function analysisReportHtml(d, sids, o) {
    const a = d.analysis, S = new Set(o.secs), rate = (v) => (v == null ? '-' : v + '%'), pc = (g) => (g.n ? Math.round((g.ok / g.n) * 100) : 0);
    const col = (p) => (p >= 80 ? '#5aa02c' : p >= 50 ? '#e0a100' : '#d9534f');
    const meta = [a.kind, a.school, a.grade, a.subject].filter(Boolean).join(' · ');
    const gTable = (title, gs) => `<section><h3>${title}</h3><table class="g"><thead><tr><th style="text-align:left">구분</th><th>문항</th><th>맞음</th><th>정답률</th><th>잃은 점수</th><th style="width:36%"></th></tr></thead><tbody>${gs.map((g) => `<tr><td style="text-align:left">${h(g.k || '-')}</td><td>${g.n}</td><td>${g.ok}</td><td><b style="color:${col(pc(g))}">${pc(g)}%</b></td><td>${g.lost ? '-' + g.lost : '0'}</td><td><span class="trk"><span style="width:${Math.max(2, pc(g))}%;background:${col(pc(g))}"></span></span></td></tr>`).join('')}</tbody></table></section>`;
    const page = (sid) => {
      const P = analysisPersonal(d, sid); if (!P) return '';
      const x = P.x, cmt = o.cmt != null ? o.cmt : x.comment || '';
      const list = o.items === 'all' ? P.items : P.wrong;
      const half = Math.ceil(list.length / 2), cols = list.length > 8 ? [list.slice(0, half), list.slice(half)] : [list];
      const iTable = (l) => `<table class="g it"><thead><tr><th>번호</th><th>배점</th><th>정답</th><th style="text-align:left">유형</th><th>난이도</th><th>전국</th><th>학원</th>${o.items === 'all' ? '<th>결과</th>' : ''}</tr></thead><tbody>${l.map((i) => `<tr class="${P.w.has(i.no) ? (P.missedEasy.includes(i) ? 'xe' : 'x') : ''}"><td><b>${i.no}</b></td><td>${i.points ?? ''}</td><td>${h(i.answer || '')}</td><td style="text-align:left">${h(i.qtype || i.unit || '')}</td><td>${h(i.difficulty || '')}</td><td>${rate(i.nat_rate)}</td><td>${rate(i.acad_rate)}</td>${o.items === 'all' ? `<td><b class="${P.w.has(i.no) ? 'rx' : 'ro'}">${P.w.has(i.no) ? '✕' : '○'}</b></td>` : ''}</tr>`).join('') || `<tr><td colspan="8">틀린 문항이 없어요 🎉</td></tr>`}</tbody></table>`;
      const myPct = P.total ? Math.round((x.score / P.total) * 100) : 0, avgPct = P.total && d.avg != null ? Math.round((d.avg / P.total) * 100) : null;
      return `<div class="page">
        <header><div><div class="ac">${h(state.academy || '')}</div><h1>시험 분석 보고서</h1></div><div class="hr">${h(a.title)}<br><span>${a.exam_date ? h(a.exam_date) + ' 시행' : ''}</span></div></header>
        <table class="info"><tr><th>학생</th><td><b>${h(x.name)}</b></td><th>학교·학년</th><td>${h([x.school, x.grade].filter(Boolean).join(' ')) || '-'}</td></tr>
          <tr><th>시험</th><td colspan="3">${h(meta || '-')}${a.scope ? ` · 범위: ${h(a.scope)}` : ''}</td></tr></table>
        ${S.has('sum') ? `<section class="cards"><div><span>내 점수</span><b>${x.score}<small> / ${P.total}</small></b></div><div><span>맞은 문항</span><b>${P.right.length}<small> / ${P.items.length}</small></b></div>${d.avg != null ? `<div><span>학원 평균</span><b>${d.avg}<small>점</small></b><em>${x.score >= d.avg ? '▲ ' : '▼ '}${anRound(Math.abs(x.score - d.avg))}점</em></div>` : ''}${P.rank && P.took > 1 ? `<div><span>학원 순위</span><b>${P.rank}<small> / ${P.took}명</small></b></div>` : ''}${P.byPts.length > 1 ? `<div><span>배점별 맞음</span><b class="sm">${P.byPts.map((b) => `${b.p}점 ${b.ok}/${b.n}`).join('<br>')}</b></div>` : ''}</section>
          <div class="cmp"><div><span>나</span><span class="trk"><span style="width:${Math.max(2, myPct)}%;background:#8cc63f"></span></span><b>${x.score}</b></div>${avgPct != null ? `<div><span>학원 평균</span><span class="trk"><span style="width:${Math.max(2, avgPct)}%;background:#b9c4cc"></span></span><b>${d.avg}</b></div>` : ''}</div>` : ''}
        ${S.has('diag') ? `<section><h3>진단</h3><ul class="diag">${P.notes.map((n) => `<li>${n}</li>`).join('') || '<li>모두 맞혔어요! 🎉</li>'}</ul></section>` : ''}
        ${S.has('unit') || S.has('diff') ? `<div class="two">${S.has('unit') ? gTable('단원(영역)별 성취도', P.units) : ''}${S.has('diff') && P.diffs.length ? gTable('난이도별 성취도', P.diffs) : ''}</div>` : ''}
        ${S.has('ox') ? `<section><h3>문항별 O·X</h3><div class="ox">${P.items.map((i) => `<span class="${P.w.has(i.no) ? 'x' : 'o'}"><small>${i.no}</small>${P.w.has(i.no) ? '✕' : '○'}</span>`).join('')}</div></section>` : ''}
        ${S.has('items') ? `<section><h3>${o.items === 'all' ? '전체 문항' : `틀린 문항 (${P.wrong.length}개)`}</h3><div class="two">${cols.map(iTable).join('')}</div>${P.missedEasy.length ? '<div class="note">주황색 줄 = 정답률이 높은데 놓친 문항 (실수 점검)</div>' : ''}</section>` : ''}
        ${S.has('review') && a.summary ? `<section><h3>시험 총평</h3><div class="box">${h(a.summary).replace(/\n/g, '<br>')}</div></section>` : ''}
        ${S.has('cmt') && cmt ? `<section><h3>선생님 한마디</h3><div class="box cmt">${h(cmt).replace(/\n/g, '<br>')}</div></section>` : ''}
        ${S.has('sign') ? `<div class="sign"><div>담당 선생님 <span></span></div><div>학부모 확인 <span></span></div></div>` : ''}
        <footer>${h(state.academy || '')} · ${h(a.title)} · ${h(x.name)}</footer></div>`;
    };
    return `<!doctype html><html><head><meta charset="utf-8"><title>${h(a.title)} 분석 보고서</title><style>
      @page { size: A4 portrait; margin: 11mm 12mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { margin: 0; font-family: 'Pretendard', 'Noto Sans KR', 'Malgun Gothic', sans-serif; color: #222; font-size: 11.5px; background: #f2f4ef; }
      .page { width: 186mm; margin: 12px auto; padding: 0; background: #fff; position: relative; page-break-after: always; break-after: page; }
      .page:last-child { page-break-after: auto; break-after: auto; }
      @media screen { .page { padding: 10mm 12mm; width: 210mm; box-shadow: 0 2px 10px rgba(0,0,0,.12); } .bar { position: sticky; top: 0; background: #fff; padding: 8px; text-align: center; box-shadow: 0 1px 4px rgba(0,0,0,.1); z-index: 2; } .bar button { font-size: 15px; padding: 8px 18px; border-radius: 8px; border: 0; background: #8cc63f; color: #fff; font-weight: 700; cursor: pointer; } }
      @media print { body { background: #fff; } .bar { display: none; } .page { margin: 0; } }
      header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #8cc63f; padding-bottom: 6px; margin-bottom: 8px; }
      header .ac { color: #5a8f1f; font-weight: 700; font-size: 12px; } header h1 { margin: 2px 0 0; font-size: 22px; letter-spacing: -0.5px; }
      header .hr { text-align: right; font-weight: 700; font-size: 13px; } header .hr span { font-weight: 400; color: #777; font-size: 11px; }
      table { border-collapse: collapse; width: 100%; }
      .info th { background: #f3f9ea; width: 16%; font-weight: 600; } .info th, .info td { border: 1px solid #dde5d3; padding: 5px 8px; text-align: left; }
      section { margin-top: 10px; break-inside: avoid; } h3 { font-size: 13px; margin: 0 0 5px; padding-left: 7px; border-left: 4px solid #8cc63f; }
      .cards { display: flex; gap: 8px; } .cards > div { flex: 1; border: 1px solid #dde5d3; border-radius: 8px; padding: 7px 8px; background: #fafdf6; }
      .cards span { display: block; color: #777; font-size: 10.5px; } .cards b { font-size: 22px; color: #2f5d0e; } .cards b.sm { font-size: 11.5px; line-height: 1.5; } .cards small { font-size: 11px; color: #888; font-weight: 400; } .cards em { display: block; font-style: normal; font-size: 10.5px; color: #777; }
      .cmp { margin-top: 6px; } .cmp > div { display: grid; grid-template-columns: 62px 1fr 40px; align-items: center; gap: 6px; margin: 2px 0; } .cmp > div > span:first-child { color: #666; font-size: 10.5px; } .cmp b { text-align: right; }
      .trk { display: block; height: 10px; background: #eef2e8; border-radius: 99px; overflow: hidden; } .trk > span { display: block; height: 100%; border-radius: 99px; }
      .diag { margin: 0; padding-left: 18px; line-height: 1.65; }
      .two { display: flex; gap: 10px; align-items: flex-start; } .two > * { flex: 1; min-width: 0; margin-top: 10px; } .two > table { margin-top: 0; }
      .g th, .g td { border-bottom: 1px solid #e6eadf; padding: 3px 4px; text-align: center; } .g thead th { background: #f3f9ea; font-weight: 600; font-size: 10.5px; border-bottom: 1px solid #cfdcbf; }
      .it td, .it th { font-size: 10.5px; padding: 2.5px 3px; } .it tr.x td { background: #fdf0ef; } .it tr.xe td { background: #fff1dc; } .ro { color: #2e7d32; } .rx { color: #c62828; }
      .ox { display: flex; flex-wrap: wrap; gap: 3px; } .ox span { width: 28px; text-align: center; border-radius: 5px; padding: 1px 0 2px; background: #eef7ee; color: #2e7d32; font-weight: 700; font-size: 12px; line-height: 1.1; } .ox span small { display: block; font-size: 9px; font-weight: 400; color: #666; } .ox span.x { background: #fdecea; color: #c62828; }
      .note { font-size: 10px; color: #888; margin-top: 3px; }
      .box { border: 1px solid #dde5d3; border-radius: 8px; padding: 8px 10px; line-height: 1.6; background: #fcfdfa; } .box.cmt { background: #f6fbef; border-color: #c9e2a6; }
      .sign { display: flex; justify-content: flex-end; gap: 28px; margin-top: 14px; font-size: 11.5px; } .sign span { display: inline-block; width: 90px; border-bottom: 1px solid #999; margin-left: 6px; height: 16px; vertical-align: bottom; }
      footer { margin-top: 10px; padding-top: 4px; border-top: 1px solid #e6eadf; color: #999; font-size: 9.5px; text-align: right; }
    </style></head><body><div class="bar"><button onclick="print()">🖨️ 인쇄 / PDF 저장</button></div>${sids.map(page).join('')}<script>setTimeout(()=>print(),600)<\/script></body></html>`;
  }
  // 학생별 O·X 한눈에 보기 (문항 = 줄, 학생 = 칸)
  function anOxCard(d) {
    const st = d.answers.filter((x) => !x.absent && x.score != null);
    if (!st.length || !d.items.length) return '';
    const sets = st.map(anWrongSet);
    return `<div class="card"><div class="row"><h2 style="margin:0">학생별 문항 O·X</h2><span class="small muted">✕ 빨간 칸 = 틀림 · 학생 이름을 누르면 개인 분석</span><span class="space"></span><button class="btn sm no-print" id="anOxXls">⬇ 결과 엑셀</button></div>
      <div class="table-wrap mt-s"><table class="list an-ox"><thead><tr><th>번호</th><th>배점</th><th>단원</th>${st.map((x) => `<th><button type="button" class="linkbtn" data-anme="${x.student_id}">${h(x.name)}</button></th>`).join('')}<th style="text-align:right">학원 정답률</th></tr></thead><tbody>
        ${d.items.map((i) => `<tr><td><b>${i.no}</b></td><td>${i.points ?? ''}</td><td class="small">${h(i.unit || '')}</td>${sets.map((w) => (w.has(i.no) ? '<td class="x">✕</td>' : '<td class="o">○</td>')).join('')}<td style="text-align:right">${i.acad_rate == null ? '-' : i.acad_rate + '%'}</td></tr>`).join('')}
        <tr><td colspan="3"><b>점수</b></td>${st.map((x) => `<td><b>${x.score}</b></td>`).join('')}<td style="text-align:right">평균 ${d.avg ?? '-'}</td></tr>
      </tbody></table></div></div>`;
  }
  function analysisResultXlsx(d) {
    const a = d.analysis, st = d.answers.filter((x) => !x.absent && x.score != null), sets = st.map(anWrongSet);
    downloadXlsx(`${a.title}_학생결과.xlsx`, [
      { name: '문항', rows: [[...AN_HEAD, '학원 정답률(%)', ...st.map((x) => x.name)], ...d.items.map((i) => [i.no, i.points ?? '', i.answer || '', i.unit || '', i.qtype || '', i.difficulty || '', i.nat_rate ?? '', i.memo || '', i.acad_rate ?? '', ...sets.map((w) => (w.has(i.no) ? 'x' : 'o'))])] },
      { name: '학생 결과', rows: [['이름', '점수', '틀린 번호', '결시'], ...d.answers.map((x) => [x.name, x.score ?? '', String(x.wrong || '').replace(/,/g, ', '), x.absent ? '결시' : ''])] },
    ]);
  }
  // 📥 학생 결과 파일을 넣은 뒤: 몇 명 넣었는지, 못 찾은 이름, 동명이인 고르기, 점수 검산
  function analysisImportResult(a, res, onDone) {
    const bad = res.saved.filter((r) => r.given != null && !r.absent && r.score != null && Math.abs(r.given - r.score) > 0.001);
    modal({
      title: '📥 학생 결과 넣기 결과', wide: true, submitText: res.ambiguous.length ? '고른 학생도 넣기' : '확인',
      body: `<p>✅ <b>${res.saved.length}명</b> 넣었어요.</p>
        ${res.saved.length ? `<div class="table-wrap"><table class="list"><thead><tr><th>이름</th><th style="text-align:right">파일 점수</th><th style="text-align:right">계산 점수</th><th>검산</th></tr></thead><tbody>${res.saved.map((r) => `<tr><td>${h(r.name)}</td><td style="text-align:right">${r.given ?? '-'}</td><td style="text-align:right">${r.absent ? '결시' : r.score ?? '-'}</td><td>${r.absent || r.given == null ? '' : Math.abs(r.given - r.score) > 0.001 ? '<span class="chip red">다름 — 틀린 번호 확인</span>' : '<span class="chip green">일치</span>'}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${bad.length ? `<p class="small" style="color:#c62828">⚠️ ${bad.map((r) => h(r.name)).join(', ')}: 파일 점수와 계산 점수가 달라요. 틀린 번호나 배점을 확인해 주세요.</p>` : ''}
        ${res.missing.length ? `<p class="small">❓ 학생 명부에 없는 이름: <b>${res.missing.map(h).join(', ')}</b> — 이름이 다르게 등록돼 있으면 명부 이름으로 고쳐서 다시 넣거나, "반에서 학생 불러오기"로 넣어 주세요.</p>` : ''}
        ${res.ambiguous.length ? `<p class="small">👥 같은 이름이 여러 명이에요. 누구인지 골라 주세요.</p>${res.ambiguous.map((r, k) => `<label class="field"><span>${h(r.name)} <span class="muted">(틀린 번호 ${h(r.wrong || '없음')})</span></span><select name="amb${k}"><option value="">(넣지 않기)</option>${r.candidates.map((c) => `<option value="${c.id}">${h(c.label)}</option>`).join('')}</select></label>`).join('')}` : ''}`,
      onSubmit: async (v) => {
        const answers = res.ambiguous.map((r, k) => ({ student_id: Number(v['amb' + k]), wrong: r.wrong, absent: r.absent })).filter((x) => x.student_id);
        if (answers.length) await api('PUT', `/api/analyses/${a.id}/answers`, { answers });
        onDone && onDone();
      },
    });
    onDone && setTimeout(onDone, 0); // 넣은 학생은 바로 표에 보이게
  }
  async function pageAnalysis(el, parts, query) {
    const id = Number(parts[0]);
    if (!id) return pageAnalysisList(el, query);
    const d = await api('GET', `/api/analyses/${id}`);
    const a = d.analysis, E = d.can_edit;
    const items = d.items;
    const byDiff = d.diffs.map((k) => ({ k, list: items.filter((x) => x.difficulty === k) })).filter((x) => x.list.length);
    const units = [...new Set(items.map((x) => x.unit || '(단원 없음)'))].map((u) => ({ u, list: items.filter((x) => (x.unit || '(단원 없음)') === u) })).sort((x, y) => y.list.reduce((t, i) => t + (i.points || 0), 0) - x.list.reduce((t, i) => t + (i.points || 0), 0));
    const pts = (l) => Math.round(l.reduce((t, i) => t + (i.points || 0), 0) * 10) / 10;
    const maxP = Math.max(1, ...byDiff.map((x) => pts(x.list)), ...units.map((x) => pts(x.list)));
    const bar = (label, l, cls) => `<div class="an-bar"><span class="an-bl">${label}</span><span class="an-track"><span class="an-fill ${cls}" style="width:${Math.max(3, (pts(l) / maxP) * 100)}%"></span></span><span class="an-bv"><b>${pts(l)}점</b> · ${l.length}문항</span></div>`;
    const rateTxt = (v) => (v == null ? '<span class="muted">-</span>' : `${v}%`);
    el.innerHTML = `
      <div class="page-head"><div><a class="small" href="#/analysis">← 시험지 분석 목록</a><h1>📑 ${h(a.title)}</h1>
        <p>${[a.kind, a.school, a.grade, a.subject, a.exam_date && prettyDate(a.exam_date)].filter(Boolean).map(h).join(' · ')}${a.scope ? `<br>범위: ${h(a.scope)}` : ''}</p></div>
        <div class="row no-print">${E ? `<button class="btn" id="anPub">${a.published ? '🔒 학생 비공개로' : '👀 학생에게 공개'}</button><button class="btn" id="anMeta">✏️ 시험 정보</button>` : ''}${d.took && items.length ? '<button class="btn" id="anRep">🖨️ 개인별 보고서</button>' : ''}<button class="btn" id="anPrint">🖨️ 화면 인쇄</button>${E ? '<button class="btn danger" id="anDel">지우기</button>' : ''}</div></div>
      <div class="card"><div class="row"><span class="chip ${a.published ? 'green' : ''}">${a.published ? '👀 학생 공개 중 (시험 본 학생 새솔 노트에 보여요)' : '🔒 선생님만 봐요'}</span>
        <span class="small muted">${items.length}문항 · ${pts(items)}점 만점${d.took ? ` · 학원 응시 ${d.took}명 · 학원 평균 ${d.avg}점` : ''}${a.source ? ` · 분석: ${h(a.source)}` : ''}</span></div>
        ${E ? `<div class="row mt-s no-print"><b class="small">분석 채우기</b>
          <button class="btn sm" id="anAi">🤖 AI로 분석${d.ai_ready ? '' : ' (설정 필요)'}</button>
          <label class="btn sm" style="cursor:pointer">📥 파일로 넣기<input type="file" id="anFile" accept=".xlsx,.csv" hidden></label>
          <button class="btn sm" id="anTpl">⬇ 엑셀 양식</button>
          <span class="small muted">이 채팅에서 받은 분석 파일은 📥로 넣어요 · 아래 표에서 직접 고쳐도 돼요</span></div>` : ''}</div>
      <div class="card"><div class="row"><h2 style="margin:0">문항별 분석</h2><span class="space"></span>${E ? '<button class="btn sm no-print" id="anAddQ">＋ 문항</button><button class="btn sm primary no-print" id="anSaveQ">문항 저장</button>' : ''}</div>
        <div class="table-wrap mt-s"><table class="list an-table"><thead><tr><th>번호</th><th>배점</th><th>정답</th><th>단원</th><th>유형</th><th>난이도</th><th style="text-align:right">전국 정답률</th><th style="text-align:right">학원 정답률</th></tr></thead><tbody id="anRows">
          ${items.map((it) => E ? `<tr data-q><td><input data-f="no" value="${it.no}" style="width:44px"></td><td><input data-f="points" value="${it.points ?? ''}" style="width:50px"></td><td><input data-f="answer" value="${h(it.answer || '')}" style="width:56px"></td><td><input data-f="unit" value="${h(it.unit || '')}" style="width:110px"></td><td><input data-f="qtype" value="${h(it.qtype || '')}"></td><td><select data-f="difficulty" style="width:auto"><option></option>${d.diffs.map((k) => `<option ${k === it.difficulty ? 'selected' : ''}>${k}</option>`).join('')}</select></td><td><input data-f="nat_rate" value="${it.nat_rate ?? ''}" style="width:60px"></td><td style="text-align:right">${rateTxt(it.acad_rate)}</td></tr>`
            : `<tr><td><b>${it.no}</b></td><td>${it.points ?? ''}</td><td>${h(it.answer || '')}</td><td>${h(it.unit || '')}</td><td>${h(it.qtype || '')}</td><td>${diffChip(it.difficulty)}</td><td style="text-align:right">${rateTxt(it.nat_rate)}</td><td style="text-align:right">${rateTxt(it.acad_rate)}</td></tr>`).join('') || `<tr><td colspan="8" class="muted">아직 문항 분석이 없어요${E ? ' · 위에서 AI 분석, 파일 넣기, 또는 ＋ 문항으로 채워 주세요' : ''}</td></tr>`}
        </tbody></table></div></div>
      ${items.length ? `<div class="card"><h2>한눈에 보는 구성</h2><div class="an-cols"><div><h3 class="small">난이도별 배점</h3>${byDiff.map((x) => bar(diffChip(x.k), x.list, DIFF_CLS[x.k] || '')).join('') || '<div class="small muted">난이도를 넣으면 보여요</div>'}</div>
        <div><h3 class="small">단원별 배점</h3>${units.map((x) => bar(h(x.u), x.list, 'blue')).join('')}</div></div></div>` : ''}
      <div class="card"><div class="row"><h2 style="margin:0">총평</h2><span class="space"></span>${E ? '<button class="btn sm primary no-print" id="anSaveSum">총평 저장</button>' : ''}</div>
        ${E ? `<textarea id="anSum" rows="8" class="mt-s" placeholder="출제 범위·난이도, 점수를 가른 문항, 다음 시험 대비 포인트">${h(a.summary || '')}</textarea>` : `<div class="an-sum mt-s">${h(a.summary || '아직 총평이 없어요').replace(/\n/g, '<br>')}</div>`}</div>
      <div class="card"><div class="row"><h2 style="margin:0">학원 학생 결과</h2><span class="small muted">틀린 번호만 적으면 점수와 학원 정답률이 계산돼요</span><span class="space"></span>
        ${E ? `<label class="btn sm no-print" style="cursor:pointer" title="첫 줄: 이름 · 틀린 번호 (점수·결시는 있어도 돼요)">📥 파일로 넣기<input type="file" id="anAnsFile" accept=".xlsx,.csv" hidden></label><select id="anCourse" style="width:auto" class="no-print"><option value="">반에서 학생 불러오기</option></select><button class="btn sm primary no-print" id="anSaveAns">결과 저장</button>` : ''}</div>
        <div class="table-wrap mt-s"><table class="list"><thead><tr><th>학생</th><th>틀린 번호 <span class="small muted">(예: 3, 7, 15)</span></th><th>결시</th><th style="text-align:right">점수</th>${E ? '<th></th>' : ''}</tr></thead><tbody id="anAns">
          ${d.answers.map((x) => E ? `<tr data-sid="${x.student_id}"><td><b>${h(x.name)}</b> <span class="small muted">${h([x.school, x.grade].filter(Boolean).join(' '))}</span></td><td><input data-w value="${h((x.wrong || '').replace(/,/g, ', '))}"></td><td><input type="checkbox" data-ab ${x.absent ? 'checked' : ''}></td><td style="text-align:right">${x.score == null ? '-' : `<b>${x.score}</b>`}</td><td style="white-space:nowrap">${x.absent || !items.length ? '' : `<button type="button" class="btn sm" data-anme="${x.student_id}">📊 개인 분석</button> `}<button type="button" class="linkbtn small" data-anrm>빼기</button></td></tr>`
            : `<tr><td><b>${h(x.name)}</b></td><td>${h((x.wrong || '').replace(/,/g, ', ')) || '없음 🎉'}</td><td>${x.absent ? '결시' : ''}</td><td style="text-align:right">${x.score == null ? '-' : `<b>${x.score}</b>`}${x.absent || !items.length ? '' : ` <button type="button" class="btn sm" data-anme="${x.student_id}">📊 개인 분석</button>`}</td></tr>`).join('') || `<tr class="an-empty"><td colspan="5" class="muted">아직 학생 결과가 없어요</td></tr>`}
        </tbody></table></div></div>
      ${anOxCard(d)}`;
    const reload = () => router();
    $('#anPrint').onclick = () => window.print();
    if ($('#anRep')) $('#anRep').onclick = () => analysisReportModal(d, null);
    $$('[data-anme]').forEach((b) => (b.onclick = () => analysisPersonalModal(d, Number(b.dataset.anme), reload)));
    if ($('#anOxXls')) $('#anOxXls').onclick = () => analysisResultXlsx(d);
    if (!E) return;
    $('#anAnsFile').onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = ''; if (!file) return;
      try {
        if (!items.length) throw new Error('먼저 위에서 문항(배점)을 넣어 주세요. 점수는 배점으로 계산해요');
        const grid = /\.csv$/i.test(file.name) ? (await file.text()).replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((v) => v.replace(/^"|"$/g, ''))) : await readXlsx(file, /학생|결과/);
        const hi = grid.findIndex((r) => (r || []).some((v) => /^(이름|학생|학생명|성명)$/.test(String(v || '').replace(/\s/g, ''))));
        if (hi < 0) throw new Error('첫 줄에 "이름"과 "틀린 번호" 칸이 있어야 해요 (채팅에서 받은 분석 파일의 "학생 결과" 시트)');
        const head = grid[hi].map((v) => String(v || '').replace(/\s/g, ''));
        const col = (re) => head.findIndex((v) => re.test(v));
        const c = { name: col(/^(이름|학생|학생명|성명)$/), wrong: col(/틀린|오답/), score: col(/점수/), absent: col(/결시|결석/) };
        if (c.wrong < 0) throw new Error('"틀린 번호" 칸을 찾지 못했어요');
        const rows = grid.slice(hi + 1).filter((r) => r && String(r[c.name] ?? '').trim()).map((r) => ({ name: r[c.name], wrong: r[c.wrong] ?? '', score: c.score >= 0 ? r[c.score] : '', absent: c.absent >= 0 ? r[c.absent] : '' }));
        if (!rows.length) throw new Error('넣을 학생이 없어요');
        const res = await api('POST', `/api/analyses/${a.id}/answers-import`, { rows });
        analysisImportResult(a, res, reload);
      } catch (err) { toast(err.message); }
    };
    $('#anMeta').onclick = () => analysisMetaModal(a, d, reload);
    $('#anDel').onclick = async () => { if (!confirm('이 분석과 학생 결과를 모두 지울까요?')) return; await api('DELETE', `/api/analyses/${a.id}`); location.hash = '#/analysis'; };
    $('#anPub').onclick = async () => { const on = !a.published; if (on && !confirm('시험을 본 학생들 새솔 노트에 이 분석과 자기 결과가 보여요. 공개할까요?')) return; await api('POST', `/api/analyses/${a.id}/publish`, { published: on }); toast(on ? '학생에게 공개했어요' : '비공개로 바꿨어요'); reload(); };
    $('#anAi').onclick = () => {
      if (d.ai_ready) return analysisAiModal(a, reload);
      modal({ title: '🤖 AI 분석 설정 방법', submitText: '확인', body: `<p>앱에서 바로 AI 분석을 쓰려면 <b>Claude API 키</b>를 한 번만 넣으면 돼요. 분석할 때마다 사용료가 조금 나와요(시험지 1부에 수십~수백 원).</p>
        <ol class="small"><li>console.anthropic.com 에서 로그인 → <b>API Keys</b> → 키 만들기 (결제 수단 등록은 원장님이 직접)</li><li>Cloudflare → Workers → <b>saesol-app</b> → <b>Settings → Variables and Secrets</b> → <b>Add</b></li><li>종류 <b>Secret</b>, 이름 <code>ANTHROPIC_API_KEY</code>, 값에 키를 붙여 넣고 <b>Deploy</b></li></ol>
        <p class="small muted">키는 채팅이나 다른 곳에 보내지 말고 Cloudflare 칸에만 넣어 주세요. 설정 전에는 이 채팅에서 시험지를 분석해 파일로 받아 📥로 넣으면 돼요.</p>`, onSubmit: async () => {} });
    };
    $('#anTpl').onclick = () => downloadXlsx('시험지분석_양식.xlsx', [{ name: '문항', rows: [AN_HEAD, [1, 3, '②', '정비례', '그래프 위의 점으로 a 구하기', '하', 92.5, '']] }]);
    $('#anFile').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const grid = /\.csv$/i.test(file.name) ? (await file.text()).replace(/^﻿/, '').split(/\r?\n/).map((l) => l.split(',')) : await readXlsx(file);
        const head = (grid[0] || []).map((x) => String(x || '').replace(/\s/g, ''));
        const col = (re) => head.findIndex((x) => re.test(x));
        const c = { no: col(/^번호|문항/), points: col(/배점/), answer: col(/정답$|^답/), unit: col(/단원/), qtype: col(/유형/), difficulty: col(/난이도/), nat_rate: col(/전국|정답률/), memo: col(/메모|비고/) };
        if (c.no < 0) throw new Error('첫 줄에 "번호" 칸이 있어야 해요 (⬇ 엑셀 양식 참고)');
        const rows = grid.slice(1).filter((r) => r && String(r[c.no] ?? '').trim()).map((r) => Object.fromEntries(Object.entries(c).filter(([, i]) => i >= 0).map(([k, i]) => [k, r[i]])));
        if (!rows.length) throw new Error('넣을 문항이 없어요');
        if (items.length && !confirm(`지금 문항 ${items.length}개를 파일의 ${rows.length}문항으로 바꿀까요?`)) return;
        await api('PUT', `/api/analyses/${a.id}`, { items: rows, source: '파일' });
        toast(`${rows.length}문항을 넣었어요`); reload();
      } catch (err) { toast(err.message); }
    };
    $('#anAddQ').onclick = () => {
      const tb = $('#anRows'); const n = $$('tr[data-q]', tb).length + 1;
      if (!$$('tr[data-q]', tb).length) tb.innerHTML = '';
      tb.insertAdjacentHTML('beforeend', `<tr data-q><td><input data-f="no" value="${n}" style="width:44px"></td><td><input data-f="points" style="width:50px"></td><td><input data-f="answer" style="width:56px"></td><td><input data-f="unit" style="width:110px"></td><td><input data-f="qtype"></td><td><select data-f="difficulty" style="width:auto"><option></option>${d.diffs.map((k) => `<option>${k}</option>`).join('')}</select></td><td><input data-f="nat_rate" style="width:60px"></td><td></td></tr>`);
    };
    $('#anSaveQ').onclick = async () => {
      const rows = $$('tr[data-q]').map((tr) => Object.fromEntries($$('[data-f]', tr).map((x) => [x.dataset.f, x.value]))).filter((r) => String(r.no).trim());
      await api('PUT', `/api/analyses/${a.id}`, { items: rows }); toast('문항을 저장했어요'); reload();
    };
    $('#anSaveSum').onclick = async () => { await api('PUT', `/api/analyses/${a.id}`, { summary: $('#anSum').value }); toast('총평을 저장했어요'); };
    // 학원 학생 결과
    api('GET', '/api/exam-scores?from=1900-01-01&to=1900-01-01').then((m) => { const sel = $('#anCourse'); if (sel) sel.insertAdjacentHTML('beforeend', m.courses.map((c) => `<option value="${c.id}">${h(c.name)}</option>`).join('')); });
    const wireRm = () => $$('[data-anrm]').forEach((b) => (b.onclick = () => { const tr = b.closest('tr'); tr.dataset.rm = '1'; tr.style.display = 'none'; }));
    wireRm();
    $('#anCourse').onchange = async (e) => {
      if (!e.target.value) return;
      const r = await api('GET', `/api/courses/${e.target.value}/pick`);
      const tb = $('#anAns'); $$('.an-empty', tb).forEach((x) => x.remove());
      for (const x of r.students) if (!$(`tr[data-sid="${x.id}"]`, tb)) tb.insertAdjacentHTML('beforeend', `<tr data-sid="${x.id}"><td><b>${h(x.name)}</b> <span class="small muted">${h([x.school, x.grade].filter(Boolean).join(' '))}</span></td><td><input data-w></td><td><input type="checkbox" data-ab></td><td></td><td><button type="button" class="linkbtn small" data-anrm>빼기</button></td></tr>`);
      e.target.value = ''; wireRm();
    };
    $('#anSaveAns').onclick = async () => {
      const answers = $$('#anAns tr[data-sid]').map((tr) => ({ student_id: Number(tr.dataset.sid), wrong: $('[data-w]', tr).value, absent: $('[data-ab]', tr).checked, remove: tr.dataset.rm === '1' }));
      if (!answers.length) return toast('먼저 오른쪽 위 "반에서 학생 불러오기"로 학생을 넣어 주세요');
      await api('PUT', `/api/analyses/${a.id}/answers`, { answers }); toast('학생 결과를 저장했어요'); reload();
    };
  }
  async function pageAnalysisList(el, query) {
    const d = await api('GET', `/api/analyses?kind=${encodeURIComponent(query.kind || '')}&q=${encodeURIComponent(query.q || '')}`);
    el.innerHTML = `
      <div class="page-head"><div><h1>📑 시험지 분석</h1><p>내신·모의고사·형성평가 시험지의 문항별 단원·유형·난이도와 정답률(전국·학원)을 모아 둬요. 공개하면 시험 본 학생 새솔 노트에 보여요.</p></div>
        ${d.can_edit ? '<button class="btn primary" id="anNew">＋ 새 분석</button>' : ''}</div>
      <div class="card"><div class="row"><span class="seg sm"><button type="button" data-ank="" class="${!query.kind ? 'on' : ''}">전체</button>${d.kinds.map((k) => `<button type="button" data-ank="${k}" class="${k === query.kind ? 'on' : ''}">${k}</button>`).join('')}</span>
        <input id="anQ" placeholder="시험·학교 이름" value="${h(query.q || '')}" style="width:160px"><span class="space"></span><span class="small muted">${d.ai_ready ? '🤖 AI 분석 켜짐' : '🤖 AI 분석은 설정 후 사용 가능'}</span></div></div>
      <div class="card"><div class="table-wrap"><table class="list"><thead><tr><th>날짜</th><th>종류</th><th>시험</th><th>학교·학년</th><th>과목</th><th style="text-align:right">문항</th><th style="text-align:right">학원 응시</th><th>공개</th></tr></thead><tbody>
        ${d.rows.map((r) => `<tr class="clickable" data-ano="${r.id}"><td class="small">${r.exam_date ? prettyDate(r.exam_date) : ''}</td><td>${h(r.kind)}</td><td><b>${h(r.title)}</b></td><td>${h([r.school, r.grade].filter(Boolean).join(' '))}</td><td>${h(r.subject || '')}</td><td style="text-align:right">${r.q_n}</td><td style="text-align:right">${r.took}명</td><td>${r.published ? '<span class="chip green">👀 공개</span>' : '<span class="chip">🔒</span>'}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">아직 분석한 시험지가 없어요</td></tr>'}
      </tbody></table></div></div>`;
    $$('[data-ano]').forEach((tr) => (tr.onclick = () => (location.hash = `#/analysis/${tr.dataset.ano}`)));
    $$('[data-ank]').forEach((b) => (b.onclick = () => (location.hash = `#/analysis?kind=${encodeURIComponent(b.dataset.ank)}`)));
    $('#anQ').onkeydown = (e) => { if (e.key === 'Enter') location.hash = `#/analysis?q=${encodeURIComponent(e.target.value)}`; };
    if ($('#anNew')) $('#anNew').onclick = () => analysisMetaModal(null, { kinds: d.kinds, subjects: d.subjects }, null);
  }
  // 🏆 시험 점수 게시판
  const EXAM_TITLES = ['1학기 중간고사', '1학기 기말고사', '2학기 중간고사', '2학기 기말고사', '3월 모의고사', '6월 모의고사', '9월 모의고사', '11월 모의고사', '월말 평가', '단원 평가', '입학 레벨 테스트'];
  const pubChip = (r) => (r.published ? '<span class="chip green" title="학생에게 보여요">👀 공개</span>' : '<span class="chip" title="선생님만 봐요">🔒</span>');
  const examScoreTxt = (r) => (r.score == null ? '-' : `<b>${+r.score}</b>${+r.max_score !== 100 ? `<span class="small muted"> / ${+r.max_score}</span>` : ''}`);
  // 점수 입력: 같은 시험을 여러 학생 한 번에 (fixed = 한 학생만)
  async function examEntryModal({ fixed = null, preset = {}, onDone } = {}) {
    const meta = await api('GET', `/api/exam-scores?from=1900-01-01&to=1900-01-01`);
    let studs = fixed ? [fixed] : [];
    const t = todayStr();
    modal({
      title: fixed ? `🏆 ${fixed.name} 시험 점수 넣기` : '🏆 시험 점수 넣기', wide: true, submitText: '저장',
      body: `<div class="grid2"><label class="field"><span>시험 종류</span><select name="kind">${meta.kinds.map((k) => `<option ${k === (preset.kind || '기말고사') ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
          <label class="field"><span>시험 이름 <span class="small muted">(예: 2학기 기말고사, 12월 월말 평가)</span></span><input name="title" list="exTitles" value="${h(preset.title || '')}"><datalist id="exTitles">${EXAM_TITLES.map((x) => `<option value="${x}">`).join('')}</datalist></label>
          <label class="field"><span>날짜</span><input type="date" name="exam_date" value="${h(preset.exam_date || t)}"></label>
          <label class="field"><span>과목</span><select name="subject"><option value="">(과목 없음)</option>${meta.subjects.map((x) => `<option ${x === (preset.subject || '') ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>만점</span><input type="number" name="max_score" value="${h(preset.max_score || 100)}" step="0.1"></label>
          <label class="field"><span>평균 <span class="small muted">(학교·시험 평균, 있으면)</span></span><input type="number" name="avg_score" step="0.1" value="${h(preset.avg_score ?? '')}"></label></div>
        <label class="inline-check mt-s"><input type="checkbox" name="published" ${preset.published ? 'checked' : ''}> 👀 <b>학생에게 공개</b> <span class="small muted">(체크하면 학생 새솔 노트에 점수가 보여요 · 메모는 안 보여요)</span></label>
        ${fixed ? '' : `<div class="row mt-s"><span class="small">반에서 학생 불러오기</span><select id="exCourse" style="width:auto"><option value="">반 고르기</option>${meta.courses.map((c) => `<option value="${c.id}">${h(c.name)}</option>`).join('')}</select><span class="small muted">여러 반을 차례로 고르면 계속 더해져요</span></div>`}
        <div id="exRows" class="mt-s"></div>
        <div class="small muted mt-s">점수를 비워 둔 학생은 저장하지 않아요. 같은 학생·같은 날·같은 시험·같은 과목을 다시 저장하면 고쳐져요.</div>`,
      onOpen: (f) => {
        const draw = () => {
          const old = Object.fromEntries($$('[data-exs]', f).map((x) => [x.dataset.exs + '|' + x.dataset.k, x.value]));
          $('#exRows', f).innerHTML = studs.length ? `<div class="table-wrap"><table class="list"><thead><tr><th>학생</th><th>점수</th><th>등급</th><th>석차 <span class="small muted">(예: 3/120)</span></th><th>메모</th>${fixed ? '' : '<th></th>'}</tr></thead><tbody>
            ${studs.map((x) => `<tr><td><b>${h(x.name)}</b> <span class="small muted">${h([x.school, x.grade].filter(Boolean).join(' '))}</span></td>
              <td><input data-exs="${x.id}" data-k="score" type="number" step="0.1" style="width:80px" value="${h(old[x.id + '|score'] ?? '')}"></td>
              <td><input data-exs="${x.id}" data-k="grade_text" style="width:60px" value="${h(old[x.id + '|grade_text'] ?? '')}"></td>
              <td><input data-exs="${x.id}" data-k="rank_text" style="width:90px" value="${h(old[x.id + '|rank_text'] ?? '')}"></td>
              <td><input data-exs="${x.id}" data-k="memo" value="${h(old[x.id + '|memo'] ?? '')}"></td>${fixed ? '' : `<td><button type="button" class="linkbtn small" data-exdel="${x.id}">빼기</button></td>`}</tr>`).join('')}</tbody></table></div>` : '<div class="empty small">위에서 반을 고르면 학생이 나와요</div>';
          $$('[data-exdel]', f).forEach((b) => (b.onclick = () => { studs = studs.filter((x) => x.id !== Number(b.dataset.exdel)); draw(); }));
        };
        if ($('#exCourse', f)) $('#exCourse', f).onchange = async (e) => {
          if (!e.target.value) return;
          const r = await api('GET', `/api/courses/${e.target.value}/pick`);
          for (const x of r.students) if (!studs.some((y) => y.id === x.id)) studs.push(x);
          e.target.value = ''; draw();
        };
        draw();
      },
      onSubmit: async (v, f) => {
        const by = {};
        $$('[data-exs]', f).forEach((x) => { (by[x.dataset.exs] = by[x.dataset.exs] || { student_id: Number(x.dataset.exs) })[x.dataset.k] = x.value; });
        const scores = Object.values(by).filter((x) => String(x.score).trim() !== '' || String(x.grade_text).trim() || String(x.rank_text).trim());
        if (!scores.length) throw new Error('점수를 한 명 이상 적어 주세요');
        const r = await api('POST', '/api/exam-scores', { ...v, published: !!v.published, scores });
        toast(`${r.count}명 저장했어요`);
        onDone && onDone();
      },
    });
  }
  function examEditModal(r, onDone) {
    modal({
      title: `🏆 ${r.student_name || ''} 점수 고치기`, submitText: '저장',
      body: `<div class="grid2"><label class="field"><span>날짜</span><input type="date" name="exam_date" value="${h(r.exam_date)}"></label><label class="field"><span>시험 이름</span><input name="title" value="${h(r.title || '')}"></label>
        <label class="field"><span>점수</span><input type="number" step="0.1" name="score" value="${h(r.score ?? '')}"></label><label class="field"><span>만점</span><input type="number" step="0.1" name="max_score" value="${h(r.max_score)}"></label>
        <label class="field"><span>등급</span><input name="grade_text" value="${h(r.grade_text || '')}"></label><label class="field"><span>석차</span><input name="rank_text" value="${h(r.rank_text || '')}"></label>
        <label class="field"><span>평균</span><input type="number" step="0.1" name="avg_score" value="${h(r.avg_score ?? '')}"></label><label class="field"><span>메모</span><input name="memo" value="${h(r.memo || '')}"></label></div>
        <label class="inline-check mt-s"><input type="checkbox" name="published" ${r.published ? 'checked' : ''}> 👀 학생에게 공개</label>
        <div><button type="button" class="btn sm danger mt-s" id="exDel">이 점수 지우기</button></div>`,
      onOpen: (f) => { $('#exDel', f).onclick = async () => { if (!confirm('이 점수를 지울까요?')) return; await api('DELETE', `/api/exam-scores/${r.id}`); toast('지웠어요'); f.closest('.modal-back').remove(); onDone && onDone(); }; },
      onSubmit: async (v) => { await api('PUT', `/api/exam-scores/${r.id}`, { ...v, published: !!v.published }); toast('고쳤어요'); onDone && onDone(); },
    });
  }
  async function pageExams(el, _p, query) {
    const y = todayStr().slice(0, 4);
    const from = query.from || `${y}-01-01`, to = query.to || `${y}-12-31`;
    const qs = new URLSearchParams({ from, to, kind: query.kind || '', subject: query.subject || '', course_id: query.course || '', q: query.q || '' });
    const d = await api('GET', '/api/exam-scores?' + qs.toString());
    const view = query.view === 'student' ? 'student' : 'exam';
    const groups = [];
    if (view === 'exam') {
      const m = new Map();
      for (const r of d.rows) { const k = [r.exam_date, r.kind, r.title || '', r.subject || ''].join('|'); if (!m.has(k)) { m.set(k, { r, list: [] }); groups.push(m.get(k)); } m.get(k).list.push(r); }
    } else {
      const m = new Map();
      for (const r of [...d.rows].sort((a, b) => a.student_name.localeCompare(b.student_name, 'ko') || b.exam_date.localeCompare(a.exam_date))) { if (!m.has(r.student_id)) { m.set(r.student_id, { r, list: [] }); groups.push(m.get(r.student_id)); } m.get(r.student_id).list.push(r); }
    }
    const avg = (list) => { const xs = list.filter((x) => x.score != null).map((x) => (x.score / x.max_score) * 100); return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null; };
    const line = (r) => `<tr>${view === 'exam' ? `<td><a href="#/students/${r.student_id}"><b>${h(r.student_name)}</b></a></td><td class="small muted">${h([r.school || r.cur_school, r.grade || r.cur_grade].filter(Boolean).join(' '))}</td>` : `<td class="small">${prettyDate(r.exam_date)}</td><td>${h(r.kind)}${r.title ? ` · ${h(r.title)}` : ''}</td><td>${h(r.subject || '')}</td>`}
      <td style="text-align:right">${examScoreTxt(r)}</td><td>${h(r.grade_text || '')}</td><td>${h(r.rank_text || '')}</td><td class="small muted">${r.avg_score != null ? `평균 ${+r.avg_score} · ` : ''}${h(r.memo || '')}</td><td>${pubChip(r)}</td>${d.can_edit ? `<td><button class="linkbtn small" data-exe="${r.id}">고치기</button></td>` : ''}</tr>`;
    el.innerHTML = `
      <div class="page-head"><div><h1>🏆 시험 점수</h1><p>학교 중간·기말, 모의고사, 학원 시험 점수를 모두 모아 봐요. ${d.can_edit ? '원장님·감독님만 점수를 넣고 고칠 수 있어요.' : '내 반 학생 점수만 보여요.'}</p></div>
        ${d.can_edit ? '<button class="btn primary" id="exAdd">＋ 점수 넣기</button>' : ''}</div>
      <div class="card"><div class="row">
        <input type="date" id="exFrom" value="${from}" style="width:auto"> ~ <input type="date" id="exTo" value="${to}" style="width:auto">
        <select id="exKind" style="width:auto"><option value="">모든 시험</option>${d.kinds.map((k) => `<option ${k === query.kind ? 'selected' : ''}>${k}</option>`).join('')}</select>
        <select id="exSub" style="width:auto"><option value="">모든 과목</option>${d.subjects.map((k) => `<option ${k === query.subject ? 'selected' : ''}>${k}</option>`).join('')}</select>
        <select id="exCrs" style="width:auto"><option value="">모든 반</option>${d.courses.map((c) => `<option value="${c.id}" ${String(c.id) === String(query.course || '') ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select>
        <input id="exQ" placeholder="학생·학교·시험 이름" value="${h(query.q || '')}" style="width:160px"><button class="btn sm" id="exGo">찾기</button>
        <span class="space"></span><span class="seg sm"><button type="button" data-exv="exam" class="${view === 'exam' ? 'on' : ''}">시험별</button><button type="button" data-exv="student" class="${view === 'student' ? 'on' : ''}">학생별</button></span></div></div>
      ${groups.map((g) => `<div class="card"><div class="row"><h2 style="margin:0">${view === 'exam' ? `${h(g.r.kind)}${g.r.title ? ` · ${h(g.r.title)}` : ''} ${g.r.subject ? `<span class="chip">${h(g.r.subject)}</span>` : ''}` : `<a href="#/students/${g.r.student_id}">${h(g.r.student_name)}</a> <span class="small muted">${h([g.r.cur_school, g.r.cur_grade].filter(Boolean).join(' '))}</span>`}</h2>
          <span class="small muted">${view === 'exam' ? `${prettyDate(g.r.exam_date)} · ${g.list.length}명` : `${g.list.length}건`}${avg(g.list) != null ? ` · 평균 ${avg(g.list)}점(100점 기준)` : ''}</span>
          ${view === 'exam' ? (() => { const n = g.list.filter((x) => x.published).length; return ` ${n === g.list.length ? '<span class="chip green">👀 학생 공개</span>' : n ? `<span class="chip orange">👀 ${n}/${g.list.length}명 공개</span>` : '<span class="chip">🔒 비공개</span>'}`; })() : ''}
          ${view === 'exam' && d.can_edit ? `<span class="space"></span><button class="btn sm" data-expub="${g.list.map((x) => x.id).join(',')}" data-on="${g.list.every((x) => x.published) ? 0 : 1}">${g.list.every((x) => x.published) ? '🔒 비공개로' : '👀 학생에게 공개'}</button><button class="btn sm" data-exmore="${g.r.id}">＋ 학생 더 넣기</button>` : ''}</div>
        <div class="table-wrap mt-s"><table class="list"><thead><tr>${view === 'exam' ? '<th>학생</th><th>학교·학년</th>' : '<th>날짜</th><th>시험</th><th>과목</th>'}<th style="text-align:right">점수</th><th>등급</th><th>석차</th><th>메모</th><th>학생</th>${d.can_edit ? '<th></th>' : ''}</tr></thead><tbody>${g.list.map(line).join('')}</tbody></table></div></div>`).join('') || '<div class="card empty">이 조건에 맞는 시험 점수가 없어요</div>'}`;
    const go = (extra = {}) => {
      const p = new URLSearchParams({ from: $('#exFrom').value, to: $('#exTo').value, kind: $('#exKind').value, subject: $('#exSub').value, course: $('#exCrs').value, q: $('#exQ').value, view, ...extra });
      for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
      location.hash = '#/exams?' + p.toString();
    };
    $('#exGo').onclick = () => go();
    ['#exKind', '#exSub', '#exCrs', '#exFrom', '#exTo'].forEach((id) => ($(id).onchange = () => go()));
    $('#exQ').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    $$('[data-exv]').forEach((b) => (b.onclick = () => go({ view: b.dataset.exv })));
    if ($('#exAdd')) $('#exAdd').onclick = () => examEntryModal({ onDone: router });
    $$('[data-exmore]').forEach((b) => (b.onclick = () => { const r = d.rows.find((x) => x.id === Number(b.dataset.exmore)); examEntryModal({ preset: r, onDone: router }); }));
    $$('[data-exe]').forEach((b) => (b.onclick = () => examEditModal(d.rows.find((x) => x.id === Number(b.dataset.exe)), router)));
    $$('[data-expub]').forEach((b) => (b.onclick = async () => {
      const on = b.dataset.on === '1';
      if (on && !confirm('이 시험 점수를 학생 새솔 노트에 공개할까요?\n(메모는 공개되지 않아요)')) return;
      await api('POST', '/api/exam-scores/publish', { ids: b.dataset.expub.split(',').map(Number), published: on }); toast(on ? '학생에게 공개했어요' : '비공개로 바꿨어요'); router();
    }));
  }
  // 학생 명부: 🏆 시험 점수 카드
  async function examStudentCard(el, s) {
    let d;
    try { d = await api('GET', `/api/students/${s.id}/exam-scores`); } catch { return; }
    let box = null;
    for (let i = 0; i < 30 && !(box = $('#examCard', el)); i++) await new Promise((r) => setTimeout(r, 100));
    if (!box || (!d.rows.length && !d.can_edit)) return;
    const reload = () => examStudentCard(el, s);
    box.innerHTML = `<div class="card mt"><div class="row"><h2 style="margin:0">🏆 시험 점수 <span class="small muted">${d.rows.length}건</span></h2><span class="space"></span>${d.can_edit ? '<button class="btn sm no-print" id="exStAdd">＋ 점수 넣기</button>' : ''}</div>
      ${d.rows.length ? `<div class="table-wrap mt-s"><table class="list"><thead><tr><th>날짜</th><th>시험</th><th>과목</th><th style="text-align:right">점수</th><th>등급</th><th>석차</th><th>메모</th><th>학생</th>${d.can_edit ? '<th></th>' : ''}</tr></thead><tbody>
        ${d.rows.map((r) => `<tr><td class="small">${prettyDate(r.exam_date)}</td><td>${h(r.kind)}${r.title ? ` · ${h(r.title)}` : ''}</td><td>${h(r.subject || '')}</td><td style="text-align:right">${examScoreTxt(r)}</td><td>${h(r.grade_text || '')}</td><td>${h(r.rank_text || '')}</td><td class="small muted">${r.avg_score != null ? `평균 ${+r.avg_score} · ` : ''}${h(r.memo || '')}</td><td>${pubChip(r)}</td>${d.can_edit ? `<td><button class="linkbtn small" data-exse="${r.id}">고치기</button></td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<div class="empty small mt-s">아직 넣은 시험 점수가 없어요</div>'}</div>`;
    if ($('#exStAdd', box)) $('#exStAdd', box).onclick = () => examEntryModal({ fixed: { id: s.id, name: s.name, school: s.school, grade: s.grade }, onDone: reload });
    $$('[data-exse]', box).forEach((b) => (b.onclick = () => examEditModal({ ...d.rows.find((x) => x.id === Number(b.dataset.exse)), student_name: s.name }, reload)));
  }
  // 📊 영단어 점수판: 기간별 맞은 개수 합계와 반 등수·전체 등수
  async function pageWordRank(el, _p, query) {
    const t = todayStr();
    const wd = new Date(t + 'T00:00:00Z').getUTCDay();
    const monday = new Date(Date.parse(t + 'T00:00:00Z') - ((wd + 6) % 7) * 864e5).toISOString().slice(0, 10);
    const from = query.from || t.slice(0, 7) + '-01', to = query.to || t;
    const pickQ = query.courses || '';
    const d = await api('GET', `/api/word/rank?from=${from}&to=${to}&courses=${pickQ}`);
    const sort = query.sort === 'all' ? 'all' : query.sort === 'sum' ? 'sum' : 'class';
    // 반별 합계: 고른 반마다 맞은 개수를 다 더해요 (첫 시험만)
    const sums = d.picked.map((cid) => { const c = d.courses.find((x) => x.id === cid) || {}; const rs = d.rows.filter((r) => r.course_id === cid); const score = rs.reduce((a, r) => a + r.score, 0), total = rs.reduce((a, r) => a + r.total, 0), n = rs.reduce((a, r) => a + r.n, 0);
      return { id: cid, name: c.name || '', students: rs.length, n, score, total, rate: total ? Math.round((score / total) * 1000) / 10 : 0, avg: rs.length ? Math.round((score / rs.length) * 10) / 10 : 0 }; })
      .sort((a, b) => b.score - a.score || b.rate - a.rate);
    { let prev = null, rk = 0; sums.forEach((x, i) => { if (!prev || prev.score !== x.score || prev.rate !== x.rate) rk = i + 1; x.rank = rk; prev = x; }); }
    const rows = [...d.rows].sort((a, b) => (sort === 'all' ? a.all_rank - b.all_rank : a.course_name.localeCompare(b.course_name, 'ko', { numeric: true }) || a.class_rank - b.class_rank));
    const medal = (n) => (n === 1 ? '🥇' : n === 2 ? '🥈' : n === 3 ? '🥉' : '');
    const lm = (y, m) => { const a = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); const b = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10); return [a, b]; };
    const [y, m] = [Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1];
    const quick = [['이번 주', monday, t], ['이번 달', t.slice(0, 7) + '-01', t], ['지난달', ...lm(y, m - 1)], ['최근 3개월', lm(y, m - 2)[0], t]];
    el.innerHTML = `
      <div class="page-head"><div><h1>📊 영단어 점수판</h1><p>기간 안에 본 단어시험의 <b>맞은 개수 합계</b>로 등수를 매겨요. 같으면 정답률이 높은 학생이 앞이에요. 재시험은 빼고 <b>첫 시험</b>만 세요.</p></div>
        <div class="row"><a class="btn" href="#/word">← 단어시험 채점</a><button class="btn" id="wrPrint">🖨️ 인쇄</button></div></div>
      <div class="card">
        <div class="row"><input type="date" id="wrFrom" value="${from}" style="width:auto"> ~ <input type="date" id="wrTo" value="${to}" style="width:auto"><button class="btn primary sm" id="wrGo">보기</button>
          <span class="seg sm">${quick.map(([n, a, b]) => `<button type="button" data-wq="${a}|${b}" class="${a === from && b === to ? 'on' : ''}">${n}</button>`).join('')}</span></div>
        <div class="course-pick mt-s">${d.courses.map((c) => `<label class="inline-check"><input type="checkbox" data-wrc="${c.id}" ${d.picked.includes(c.id) ? 'checked' : ''}> ${h(c.name)}</label>`).join('')}</div>
        <div class="row mt-s"><span class="small muted">보기</span><span class="seg sm"><button type="button" data-wsort="sum" class="${sort === 'sum' ? 'on' : ''}">반별 합계</button><button type="button" data-wsort="class" class="${sort === 'class' ? 'on' : ''}">반별 등수</button><button type="button" data-wsort="all" class="${sort === 'all' ? 'on' : ''}">전체 등수 순</button></span></div>
      </div>
      ${sort === 'sum' ? `<div class="card"><div class="row"><h2 style="margin:0">반별 맞은 개수 합계</h2><span class="small muted">${from.slice(5).replace('-', '/')} ~ ${to.slice(5).replace('-', '/')} · 첫 시험만 · 재원생</span><span class="space"></span><button class="btn sm" id="wrXls">⬇ 엑셀</button></div>
        <div class="table-wrap mt-s"><table class="list"><thead><tr><th style="text-align:center">순위</th><th>반</th><th style="text-align:right">시험 본 학생</th><th style="text-align:right">시험 횟수</th><th style="text-align:right">맞은 개수 합계</th><th style="text-align:right">문제 수 합계</th><th style="text-align:right">정답률</th><th style="text-align:right">학생 1명 평균</th><th></th></tr></thead><tbody>
        ${sums.map((x) => `<tr><td style="text-align:center"><b>${medal(x.rank)} ${x.rank}</b>등</td><td><b>${h(x.name)}</b></td><td style="text-align:right">${x.students}명</td><td style="text-align:right">${x.n}회</td><td style="text-align:right"><b style="font-size:16px">${x.score.toLocaleString('ko-KR')}</b>개</td><td style="text-align:right" class="muted">${x.total.toLocaleString('ko-KR')}</td><td style="text-align:right">${x.rate}%</td><td style="text-align:right">${x.avg}개</td><td><button class="linkbtn small" data-wsee="${x.id}">학생 보기 →</button></td></tr>`).join('') || '<tr><td colspan="9" class="muted">반을 골라 주세요</td></tr>'}
        </tbody>${sums.length > 1 ? `<tfoot><tr><td></td><td><b>전체</b></td><td style="text-align:right">${sums.reduce((a, x) => a + x.students, 0)}명</td><td style="text-align:right">${sums.reduce((a, x) => a + x.n, 0)}회</td><td style="text-align:right"><b>${sums.reduce((a, x) => a + x.score, 0).toLocaleString('ko-KR')}</b>개</td><td style="text-align:right" class="muted">${sums.reduce((a, x) => a + x.total, 0).toLocaleString('ko-KR')}</td><td></td><td></td><td></td></tr></tfoot>` : ''}</table></div>
        <div class="small muted mt-s">반 사람 수가 달라서 비교할 땐 <b>학생 1명 평균</b>도 같이 보세요.</div></div>` : `<div class="card"><div class="table-wrap"><table class="list" id="wrTable"><thead><tr><th>반</th><th style="text-align:center">반 등수</th><th style="text-align:center">전체 등수</th><th>학생</th><th style="text-align:right">시험</th><th style="text-align:right">맞은 개수 합계</th><th style="text-align:right">정답률</th><th style="text-align:right">통과</th></tr></thead><tbody>
        ${rows.map((r, i) => `${sort === 'class' && (i === 0 || rows[i - 1].course_id !== r.course_id) ? `<tr class="lib-grp"><td colspan="8">${h(r.course_name)} <span class="small muted">${rows.filter((x) => x.course_id === r.course_id).length}명</span></td></tr>` : ''}<tr>
          <td class="small">${h(r.course_name)}</td><td style="text-align:center"><b>${medal(r.class_rank)} ${r.class_rank}</b>등</td><td style="text-align:center">${r.all_rank}등</td>
          <td><b>${h(r.name)}</b> <span class="small muted">${h(r.grade || '')}</span></td><td style="text-align:right">${r.n}회</td>
          <td style="text-align:right"><b>${r.score}</b> <span class="small muted">/ ${r.total}</span></td><td style="text-align:right">${r.rate}%</td><td style="text-align:right">${r.passed}/${r.n}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">이 기간에 본 단어시험이 없어요</td></tr>'}
      </tbody></table></div></div>`}`;
    const go = (a, b, extra = {}) => {
      const cs = $$('[data-wrc]').filter((x) => x.checked).map((x) => x.dataset.wrc);
      const all = cs.length === d.courses.length;
      const p = new URLSearchParams({ from: a, to: b, sort: extra.sort || sort });
      if (!all && cs.length) p.set('courses', cs.join(','));
      location.hash = '#/wordrank?' + p.toString();
    };
    $('#wrGo').onclick = () => go($('#wrFrom').value, $('#wrTo').value);
    $$('[data-wq]').forEach((b) => (b.onclick = () => go(...b.dataset.wq.split('|'))));
    $$('[data-wrc]').forEach((x) => (x.onchange = () => go(from, to)));
    $$('[data-wsort]').forEach((b) => (b.onclick = () => go(from, to, { sort: b.dataset.wsort })));
    $('#wrPrint').onclick = () => window.print();
    $$('[data-wsee]').forEach((b) => (b.onclick = () => { const p = new URLSearchParams({ from, to, sort: 'class', courses: b.dataset.wsee }); location.hash = '#/wordrank?' + p.toString(); }));
    if ($('#wrXls')) $('#wrXls').onclick = () => downloadXlsx(`영단어_반별합계_${from}_${to}.xlsx`, [{ name: '반별 합계', rows: [[`영단어 반별 맞은 개수 합계 (${from} ~ ${to}, 첫 시험만)`], ['순위', '반', '시험 본 학생', '시험 횟수', '맞은 개수 합계', '문제 수 합계', '정답률(%)', '학생 1명 평균'], ...sums.map((x) => [x.rank, x.name, x.students, x.n, x.score, x.total, x.rate, x.avg])] }]);
  }
  async function pageWord(el, _p, query) {
    const date = query.date || todayStr();
    const [todayRaw, allRaw] = await Promise.all([api('GET', `/api/attendance/today?date=${date}`), api('GET', '/api/courses')]);
    // 영어 반만 보여요
    const todayData = { courses: todayRaw.courses.filter((c) => c.subject === '영어') };
    const all = { courses: allRaw.courses.filter((c) => c.subject === '영어') };
    const courseId = (all.courses.some((c) => c.id === Number(query.course)) && Number(query.course)) || (todayData.courses[0] && todayData.courses[0].id) || (all.courses[0] && all.courses[0].id) || null;
    const others = all.courses.filter((c) => !todayData.courses.some((t) => t.id === c.id));
    if (!all.courses.length) {
      el.innerHTML = `<div class="page-head"><div><h1>📝 단어시험 채점</h1></div></div><div class="card empty">${isOwner() ? '과목이 "영어"인 반이 없어요. [반 관리]에서 영어 반의 과목을 "영어"로 정해 주세요.' : '내가 맡은 영어 반이 없어요.'}</div>`;
      return;
    }
    el.innerHTML = `
      <div class="page-head"><div><h1>📝 단어시험 채점</h1><p>채점한 시험지를 찍고 맞은 개수만 누르면 돼요. 결과와 시험지가 학생·담당 선생님께 가고, 수업 일지에 기록돼요.</p></div>
        <div class="row"><a class="btn" href="#/wordrank">📊 점수판·등수</a><input type="date" id="wdate" value="${h(date)}" style="width:auto"></div></div>
      <div class="card">
        <div class="small muted" style="margin-bottom:8px">영어 반 ${all.courses.length}개${todayData.courses.length ? ` · 오늘 수업 ${todayData.courses.length}개는 앞에 있어요` : ''}</div>
        <div class="course-pick">${[...todayData.courses.map((c) => ({ ...c, today: true })), ...others].map((c) => `<button data-wc="${c.id}" class="${c.id === courseId ? 'on' : ''}"><b>${h(c.name)}</b><span class="small muted">${c.today ? `오늘 ${h(c.start_time || '')} · ` : ''}${h(c.teacher_name || '')}</span>${c.today ? '<span class="chip green" style="margin-top:4px">오늘</span>' : ''}</button>`).join('')}</div>
      </div>
      <div class="card mt" id="rtCard" style="display:none"></div>
      <div id="wbox"></div>`;
    const go = (cid, dt = date) => (location.hash = `#/word?date=${dt}${cid ? `&course=${cid}` : ''}`);
    const drawRt = async () => {
      const { retests } = await api('GET', '/api/word/retests');
      const card = $('#rtCard', el);
      if (!card) return;
      card.style.display = retests.length ? '' : 'none';
      card.innerHTML = `<div class="row"><h2 style="margin:0">📅 재시험 일정</h2><span class="small muted">통과 못 한 학생 ${retests.length}명 · 내 영어 반 전체</span></div>${retestBoard(retests)}`;
      $$('[data-rbook]', card).forEach((b) => (b.onclick = () => { const t = retests.find((x) => x.id === Number(b.dataset.rbook)); retestModal(t, t.student_name, () => { drawRt(); if (courseId) renderWordClass($('#wbox'), courseId, date); }); }));
      $$('[data-rgo]', card).forEach((b) => (b.onclick = () => (location.hash = `#/word?date=${todayStr()}&course=${b.dataset.course}&re=${b.dataset.rgo}`)));
    };
    drawRt().catch(() => {});
    window.__wordRefreshRt = drawRt;
    $('#wdate').onchange = (e) => go(courseId, e.target.value);
    $$('[data-wc]', el).forEach((b) => (b.onclick = () => go(b.dataset.wc)));
    if (courseId) await renderWordClass($('#wbox'), courseId, date, Number(query.re) || null);
  }

  async function renderWordClass(box, courseId, date, openRe) {
    const d = await api('GET', `/api/word/class?course_id=${courseId}&date=${date}`);
    const refresh = () => { renderWordClass(box, courseId, date); window.__wordRefreshRt && window.__wordRefreshRt().catch(() => {}); };
    const lastOk = d.last && d.last.book && !/^\s*초등\s*\)/.test(d.last.book);
    const st = { book: lastOk ? d.last.book : '', range: lastOk ? d.last.range || '' : '', total: (d.last && d.last.total) || 20, kind: (d.last && d.last.kind) || '' };
    // 오늘 수업 일지에 Voca 교재·UNIT·시험 유형을 적었으면 그걸 먼저 써요
    if (d.from_log) { if (d.from_log.book) { st.book = d.from_log.book; st.range = d.from_log.range || ''; } else if (d.from_log.range) st.range = d.from_log.range; if (d.from_log.kind) st.kind = d.from_log.kind; }
    // 예전에 쓰던 "초등) …" 교재는 목록에 안 보여요
    const books = [...new Set([...(d.voca_books || []), ...d.units.map((u) => u.book).filter(Boolean), ...d.word_books.map((b) => b.name)])].filter((b) => !/^\s*초등\s*\)/.test(b));
    const byStu = new Map();
    for (const t of d.tests) { if (!byStu.has(t.student_id)) byStu.set(t.student_id, []); byStu.get(t.student_id).push(t); }
    const pendingBy = new Map(d.pending.map((t) => [t.student_id, t]));
    const chip = (t) => `<span class="wchip ${t.passed ? 'ok' : 'no'}" data-wt="${t.id}">${t.attempt > 1 ? '재 ' : ''}${t.score}/${t.total} ${t.passed ? '✓' : '✗'}${t.tag ? ` · ${h(t.tag)}` : ''}${t.photo_v ? ' 📷' : ''}</span>`;
    // 0점이면 옆에 결석·지각·조퇴를 남겨요
    const zeroTag = (t) => (t && t.score === 0 ? `<div class="seg sm ztag" data-zt="${t.id}">${['결석', '지각', '조퇴'].map((k) => `<button type="button" data-v="${k}" class="${t.tag === k ? 'on' : ''}">${k}</button>`).join('')}</div>` : '');
    const rangeOpts = () => {
      const fromUnits = d.units.filter((u) => u.book === st.book).map((u) => u.title);
      const wb = d.word_books.find((b) => b.name === st.book) || ((d.voca_books || []).includes(st.book) ? { days: 16, unit: 'UNIT' } : null);
      const days = wb ? Array.from({ length: wb.days }, (_, i) => wb.unit === 'UNIT' ? `UNIT ${String(i + 1).padStart(2, '0')}` : `Day ${i + 1}`) : [];
      return fromUnits.length ? fromUnits : days;
    };
    const draw = () => {
      const ro = rangeOpts();
      box.innerHTML = `
        <div class="card mt">
          <div class="row"><h2 style="margin:0">${h(d.course.name)}</h2><span class="small muted">${prettyDate(date)}</span></div>
          <div class="grid g3f mt">
            <label class="field"><span>교재</span><select id="wbook"><option value="">— 고르기 —</option>${(() => {
              const opt = (b) => `<option ${st.book === b ? 'selected' : ''}>${h(b)}</option>`;
              const vb = new Set(d.voca_books || []);
              const unitB = new Set(d.word_books.filter((b) => b.unit === 'UNIT').map((b) => b.name));
              const other = books.filter((b) => !unitB.has(b) && !vb.has(b)), uni = books.filter((b) => unitB.has(b) && !vb.has(b));
              const g = (label, list) => list.length ? `<optgroup label="${label}">${list.map(opt).join('')}</optgroup>` : '';
              const elem = /초등/.test(d.course.name || '');
              const vg = g('초등 보카 교재 (UNIT 01~16)', [...vb]);
              return elem ? vg + g('초등 영어 (UNIT 01~16)', uni) + g('Day 교재', other) : g('Day 교재', other) + g('초등 영어 (UNIT 01~16)', uni);
            })()}${st.book && !books.includes(st.book) ? `<option selected>${h(st.book)}</option>` : ''}<option value="__">직접 적기…</option></select></label>
            <label class="field"><span>시험 범위</span>${ro.length ? `<div class="row" style="flex-wrap:nowrap"><select id="wfrom">${ro.map((x) => `<option>${h(x)}</option>`).join('')}</select><span class="muted">~</span><select id="wto"><option value="">(한 단원)</option>${ro.map((x) => `<option>${h(x)}</option>`).join('')}</select></div>` : `<input type="text" id="wrange" value="${h(st.range)}" placeholder="예: Day 1~2">`}</label>
            <label class="field"><span>문항 수 · 통과 기준 ${d.pass_pct >= 100 ? '만점' : `${d.pass_pct}%`}</span><input type="number" id="wtotal" value="${st.total}" min="1" max="500" inputmode="numeric"></label>
          </div>
          <div class="row mt-s"><span class="small muted">시험 유형</span><div class="seg sm" id="wkind">${(d.kinds || VOCA_KINDS_C).map((k) => `<button type="button" data-k="${k}" class="${st.kind === k ? 'on' : ''}">${k}</button>`).join('')}</div><span class="small muted">(안 골라도 돼요)</span></div>
          <div class="small muted">학생 이름을 누르면 채점 화면이 열려요. ✗는 불통이에요. 결과 칸을 누르면 시험지를 볼 수 있어요.</div>
        </div>
        ${(d.word_hw || []).length ? `<div class="card mt"><h2>✏️ 단어 숙제 확인 <span class="small muted">초등부 · 만점이 아니었던 학생 · 틀린 단어 10번 쓰기</span></h2>${d.word_hw.map((t) => `<div class="row wrow"><b>${h((d.students.find((x) => x.id === t.student_id) || {}).name || '')}</b><span class="small muted">${prettyDate(t.date)} · ${h(t.book || '')} ${h(t.range || '')} · 틀린 ${t.total - t.score}개</span>${t.hw_status === '×' ? '<span class="chip red">안 해 옴</span>' : ''}<span class="space"></span><button class="btn sm primary" data-whw="${t.id}" data-v="○">○ 해 옴</button>${t.hw_status === '×' ? '' : `<button class="btn sm" data-whw="${t.id}" data-v="×">× 안 해 옴</button>`}</div>`).join('')}</div>` : ''}
        ${d.pending.length ? `<div class="card mt missbox"><h2>🔁 재시험 대기 (지난 수업)</h2>${d.pending.map((t) => `<div class="row wrow"><b>${h((d.students.find((x) => x.id === t.student_id) || {}).name || '')}</b><span class="small muted">${prettyDate(t.date)} · ${h(t.book || '')} ${h(t.range || '')}</span>${chip(t)}${retestChip(t)}<span class="space"></span>${canBookRetest() ? `<button class="btn sm" data-rt="${t.id}">${t.retest_at ? '📅 바꾸기' : '📅 예약'}</button>` : ''}<button class="btn sm primary" data-re="${t.id}" data-sid="${t.student_id}">재시험</button></div>`).join('')}</div>` : ''}
        <div class="card mt"><div class="wlist">${d.students.map((s) => {
          const ts = byStu.get(s.id) || [];
          const last = ts[ts.length - 1];
          const need = last && !last.passed && hasRetest(last.book, s.grade);
          return `<div class="wrow">
            <button class="wname" data-stu="${s.id}">${sAvatar(s, 34)}<span><b>${h(s.name)}</b><span class="small muted"> ${h(s.grade || '')}</span>${s.has_phone ? '' : '<span class="small red-t"> · 학생 번호 없음</span>'}</span></button>
            <div class="chips">${ts.map(chip).join('')}</div>${zeroTag(last)}
            <span class="space"></span>
            ${!ts.length ? `<button class="btn sm primary" data-stu="${s.id}">채점</button>` : need ? `${retestChip(last)}${canBookRetest() ? `<button class="btn sm" data-rt="${last.id}">${last.retest_at ? '📅' : '📅 예약'}</button>` : ''}<button class="btn sm" style="border-color:var(--red);color:var(--red)" data-re="${last.id}" data-sid="${s.id}">재시험</button>` : last.passed ? '<span class="chip green">통과</span>' : '<span class="chip">불통 · 재시험 없음</span>'}
          </div>`;
        }).join('') || '<div class="empty">이 반에 학생이 없어요</div>'}</div></div>`;
      const sync = () => {
        const bk = $('#wbook', box).value;
        if (bk && bk !== '__') st.book = bk;
        if ($('#wfrom', box)) { const f = $('#wfrom', box).value, t = $('#wto', box).value; st.range = t && t !== f ? `${f}~${t.replace(/^(Day|UNIT) /, '')}` : f; }
        if ($('#wrange', box)) st.range = $('#wrange', box).value.trim();
        st.total = Number($('#wtotal', box).value) || st.total;
      };
      $$('[data-zt]', box).forEach((seg) => $$('button', seg).forEach((b) => (b.onclick = async () => {
        const tag = b.classList.contains('on') ? '' : b.dataset.v;
        try { await api('PUT', `/api/word/tests/${seg.dataset.zt}/tag`, { tag }); const t = d.tests.find((x) => x.id === Number(seg.dataset.zt)); if (t) t.tag = tag || null; draw(); toast(tag ? `0점 사유: ${tag}` : '사유를 지웠어요'); } catch (e) { toast(e.message); }
      })));
      $$('#wkind button', box).forEach((b) => (b.onclick = () => { st.kind = st.kind === b.dataset.k ? '' : b.dataset.k; $$('#wkind button', box).forEach((x) => x.classList.toggle('on', x.dataset.k === st.kind)); }));
      $('#wbook', box).onchange = (e) => {
        if (e.target.value === '__') { const v = prompt('교재 이름을 적어 주세요'); if (v) { st.book = v.trim(); books.push(st.book); } draw(); return; }
        st.book = e.target.value; st.range = ''; draw();
      };
      if ($('#wfrom', box)) {
        const m = st.range.match(/^(.*?)(?:~(\d+))?$/);
        if (m && ro.includes(m[1])) { $('#wfrom', box).value = m[1]; if (m[2]) $('#wto', box).value = `${/^UNIT /.test(m[1]) ? 'UNIT' : 'Day'} ${m[2]}`; }
      }
      $$('[data-stu]', box).forEach((b) => (b.onclick = () => { sync(); gradeModal(d, Number(b.dataset.stu), st, null, refresh); }));
      $$('[data-re]', box).forEach((b) => (b.onclick = () => {
        sync();
        const prev = [...d.tests, ...d.pending].find((t) => t.id === Number(b.dataset.re));
        gradeModal(d, Number(b.dataset.sid), { book: prev.book, range: prev.range, total: prev.total }, prev, refresh);
      }));
      $$('[data-whw]', box).forEach((b) => (b.onclick = async () => { b.disabled = true; try { await api('PUT', `/api/word/tests/${b.dataset.whw}/hw`, { status: b.dataset.v }); toast(b.dataset.v === '○' ? '해 왔어요 ✓' : '안 해 옴 · 학생 앱 밀린 숙제로 갔어요'); refresh(); } catch (e) { toast(e.message); b.disabled = false; } }));
      $$('[data-rt]', box).forEach((b) => (b.onclick = () => {
        const t = [...d.tests, ...d.pending].find((x) => x.id === Number(b.dataset.rt));
        retestModal(t, (d.students.find((x) => x.id === t.student_id) || {}).name || '', refresh);
      }));
      $$('[data-wt]', box).forEach((c) => (c.onclick = () => { const t = [...d.tests, ...d.pending].find((x) => x.id === Number(c.dataset.wt)); wordViewModal(t, refresh); }));
    };
    draw();
    if (openRe) {
      const prev = [...d.tests, ...d.pending].find((t) => t.id === openRe);
      if (prev) gradeModal(d, prev.student_id, { book: prev.book, range: prev.range, total: prev.total }, prev, refresh);
      history.replaceState(null, '', location.hash.replace(/&re=\d+/, ''));
    }
  }

  // ── 재시험 예약 (워드마스터 시리즈만 재시험이 있어요)
  // 초등(유치 포함)은 재시험이 아예 없어요
  const hasRetest = (book, grade) => /워드\s*마스터|word\s*master/i.test(String(book || '')) && !/^\s*(초|유)/.test(String(grade || ''));
  const retestLabel = (at) => { if (!at) return ''; const [d, t] = at.split(' '); if (!t) return `${prettyDate(d)} 기타`; const [hh, mm] = t.split(':').map(Number); return `${prettyDate(d)} ${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}시${mm ? ` ${mm}분` : ''}`; };
  const retestChip = (t) => (t.retest_at ? `<span class="chip ${t.retest_at.slice(0, 10) < todayStr() ? 'red' : t.retest_at.slice(0, 10) === todayStr() ? 'orange' : 'blue'}">📅 ${h(retestLabel(t.retest_at))}${t.retest_at.slice(0, 10) < todayStr() ? ' · 지남' : ''}</span>` : '');
  // 재시험 일정은 선생님만 정해요 (원장·감독은 보기만)
  const canBookRetest = () => state.me && state.me.role === 'teacher' && !isManager();
  const RETEST_SLOTS = [['16:30', '4시 30분'], ['17:30', '5시 30분'], ['19:30', '7시 30분'], ['etc', '기타']];
  function retestModal(t, name, done) {
    if (!canBookRetest()) return;
    const ymd = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    const addD = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return ymd(x); };
    // 1차(본시험 불통) → 다음 날 네 칸 / 금요일 시험 → 날짜 고르기 + 네 칸 / 2차 재시험부터 → 날짜·시간 자유
    const mode = t.attempt >= 2 ? 'free' : new Date(t.date + 'T00:00:00').getDay() === 5 ? 'pickday' : 'fixed';
    const next = addD(t.date, 1);
    const [cd, ct] = t.retest_at ? t.retest_at.split(' ') : ['', ''];
    const cur = t.retest_at ? (ct || 'etc') : '';
    const defDay = cd || (mode === 'pickday' ? addD(t.date, 3) : next); // 금요일이면 기본은 다음 주 월요일
    const slots = `<div class="slot-pick mt">${RETEST_SLOTS.map(([v, l]) => `<label class="${cur === v ? 'on' : ''}"><input type="radio" name="slot" value="${v}" ${cur === v ? 'checked' : ''}>${v === 'etc' ? '' : '오후 '}${l}</label>`).join('')}</div>
        <label class="field mt" id="rtMemo" style="${cur === 'etc' ? '' : 'display:none'}"><span>기타 메모 <span class="muted small">(시간·장소 등)</span></span><input type="text" name="memo" value="${h(cur === 'etc' ? t.retest_memo || '' : '')}" placeholder="예: 오전 11시, 2층 자습실"></label>`;
    const when = mode === 'fixed' ? `<div class="mt"><b>${prettyDate(next)}</b> <span class="small muted">· 시험 본 다음 날</span></div>${slots}`
      : mode === 'pickday' ? `<div class="small mt" style="color:var(--orange)">금요일 시험이라 날짜를 골라 주세요 (다음 날이 토요일이에요)</div>
          <label class="field mt"><span>날짜</span><input type="date" name="date" value="${defDay}" min="${next}" required></label>${slots}`
      : `<div class="small mt muted">다음은 ${t.attempt}차 재시험이에요 · 날짜와 시간을 자유롭게 정해 주세요</div>
          <div class="grid g2 mt"><label class="field"><span>날짜</span><input type="date" name="date" value="${defDay}" min="${t.date}" required></label>
          <label class="field"><span>시간</span><input type="time" name="time" value="${ct || '16:30'}" step="600" required></label></div>
          <label class="field"><span>메모 <span class="muted small">(없어도 돼요)</span></span><input type="text" name="memo" value="${h(t.retest_memo || '')}" placeholder="예: 원장실에서 1:1로"></label>`;
    modal({
      title: `${name} 재시험 예약`, submitText: t.retest_at ? '예약 바꾸기' : '예약하기',
      body: `<div class="small muted">${h(t.book || '')} ${h(t.range || '')} · ${t.attempt > 1 ? `${t.attempt - 1}차 재시험` : '본시험'} 결과 ${t.score}/${t.total} ✗ (${prettyDate(t.date)})</div>
        ${when}
        <label class="inline-check mt"><input type="checkbox" name="notify" checked> 학생에게 재시험 안내 문자 보내기</label>`,
      foot: t.retest_at ? '<button type="button" class="btn sm danger" id="rtDel">예약 취소</button>' : '',
      onOpen: (f, close) => {
        $$('input[name=slot]', f).forEach((r) => (r.onchange = () => {
          $$('.slot-pick label', f).forEach((l) => l.classList.toggle('on', $('input', l).checked));
          $('#rtMemo', f).style.display = r.value === 'etc' ? '' : 'none';
          if (r.value === 'etc') $('input[name=memo]', f).focus();
        }));
        if ($('#rtDel', f.parentElement)) $('#rtDel', f.parentElement).onclick = async () => { if (!confirm('재시험 예약을 취소할까요?')) return; await api('DELETE', `/api/word/tests/${t.id}/retest`); close(); toast('예약을 취소했어요'); done && done(); };
      },
      onSubmit: async (d) => {
        if (mode !== 'free') {
          if (!d.slot) throw new Error('재시험 시간을 골라 주세요');
          if (d.slot === 'etc' && !String(d.memo || '').trim()) throw new Error('기타를 골랐으면 메모를 적어 주세요');
        }
        const r = await api('PUT', `/api/word/tests/${t.id}/retest`, { date: d.date, time: d.time, slot: d.slot, memo: mode === 'free' || d.slot === 'etc' ? d.memo : '', notify: !!d.notify });
        toast(`${name} 재시험: ${retestLabel(r.retest_at)}${r.sent ? ` · 문자 ${r.sent}` : ''}`);
        done && done();
      },
    });
  }
  // 재시험 일정 카드 (채점 화면 위·대시보드)
  function retestBoard(list, compact) {
    const td = todayStr();
    const groups = [
      ['🔔 오늘', list.filter((t) => t.retest_at && t.retest_at.slice(0, 10) === td)],
      ['⚠ 날짜가 지났는데 아직 안 침', list.filter((t) => t.retest_at && t.retest_at.slice(0, 10) < td)],
      ['📅 앞으로', list.filter((t) => t.retest_at && t.retest_at.slice(0, 10) > td)],
      ['❔ 아직 예약 안 함', list.filter((t) => !t.retest_at)],
    ].filter(([, l]) => l.length && (!compact || true));
    const row = (t) => `<div class="rt-row"><div><div style="word-break:keep-all"><b style="white-space:nowrap">${h(t.student_name || '')}</b> <span style="white-space:nowrap">${t.retest_at ? `📅 ${h(t.retest_at.slice(0, 10) === td ? retestLabel(t.retest_at).replace(/^.*\) /, '') : retestLabel(t.retest_at))}` : ''}</span></div>
      <div class="small muted">${h(t.course_name || '')} · ${h(t.book || '')} ${h(t.range || '')} · ${t.score}/${t.total} ✗${t.retest_memo ? ` · ${h(t.retest_memo)}` : ''}</div></div>
      <div class="rt-btns">${compact || !canBookRetest() ? '' : `<button class="btn sm" data-rbook="${t.id}">${t.retest_at ? '바꾸기' : '📅 예약'}</button>`}<button class="btn sm primary" data-rgo="${t.id}" data-course="${t.course_id || ''}">채점</button></div></div>`;
    return groups.map(([g, l]) => `<div class="small muted mt"><b>${g}</b> ${l.length}명</div>${(compact && g.startsWith('📅') ? l.slice(0, 5) : l).map(row).join('')}`).join('');
  }

  function gradeModal(d, sid, st, retestOf, done) {
    const s = d.students.find((x) => x.id === sid) || { name: '' };
    let score = retestOf ? retestOf.score : st.total;
    let photo = null;
    // 초등(유치 포함)은 만점이어야 통과
    const passOf = (total) => (/^\s*(초|유)/.test(String(s.grade || '')) ? total : Math.ceil((total * d.pass_pct) / 100));
    modal({
      title: `${s.name} ${retestOf ? '재시험' : '단어시험'} 채점`, wide: true, submitText: '저장하고 보내기',
      body: `
        <div class="small muted">${h(st.book || '교재 미선택')} · ${h(st.range || '범위 미선택')}${st.kind ? ` · ${h(st.kind)}` : ''}${retestOf ? ` · 지난 결과 ${retestOf.score}/${retestOf.total} ✗` : ''}</div>
        <label class="photo-btn mt"><input type="file" accept="image/*" capture="environment" id="wph" hidden><span id="wphTxt">📷 채점한 시험지 찍기</span><img id="wprev" hidden></label>
        <div class="grid g2 mt">
          <label class="field"><span>문항 수</span><input type="number" name="total" value="${st.total}" min="1" inputmode="numeric"></label>
          <label class="field"><span>통과 기준 (맞은 개수)</span><input type="number" name="pass_score" value="${passOf(st.total)}" min="0" inputmode="numeric"></label>
        </div>
        <div class="scorebox">
          <button type="button" class="btn" data-d="-1">−</button>
          <div><div class="big" id="wscore"></div><div id="wres"></div></div>
          <button type="button" class="btn" data-d="1">＋</button>
        </div>
        <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '지움', 0, '만점'].map((k) => `<button type="button" class="btn" data-k="${k}">${k}</button>`).join('')}</div>
        <div class="row mt-s" id="wtagRow" hidden><span class="small muted">0점 사유</span><div class="seg sm" id="wtag">${['결석', '지각', '조퇴'].map((k) => `<button type="button" data-t="${k}">${k}</button>`).join('')}</div><span class="small muted">(해당될 때만)</span></div>
        <label class="field mt"><span>메모 (선택)</span><input type="text" name="memo" placeholder="예: 철자 실수 많음"></label>
        <div class="small muted">결과와 시험지는 학생 새솔 노트에서 볼 수 있어요 (문자는 안 가요)</div>`,
      onOpen: (f) => {
        let typed = '';
        const total = () => Number($('input[name=total]', f).value) || 0;
        const show = () => {
          if (score > total()) score = total();
          if (score < 0) score = 0;
          const pass = Number($('input[name=pass_score]', f).value);
          $('#wscore', f).innerHTML = `${score}<small> / ${total()}</small>`;
          $('#wres', f).innerHTML = score >= pass ? '<span class="chip green">통과</span>' : `<span class="chip red">불통 · ${pass - score}개 부족</span>`;
          $('#wtagRow', f).hidden = score !== 0;
        };
        $$('#wtag button', f).forEach((b) => (b.onclick = () => { const on = !b.classList.contains('on'); $$('#wtag button', f).forEach((x) => x.classList.remove('on')); if (on) b.classList.add('on'); }));
        show();
        $('input[name=total]', f).oninput = () => { $('input[name=pass_score]', f).value = passOf(total()); show(); };
        $('input[name=pass_score]', f).oninput = show;
        $$('[data-d]', f).forEach((b) => (b.onclick = () => { score += Number(b.dataset.d); typed = ''; show(); }));
        $$('[data-k]', f).forEach((b) => (b.onclick = () => {
          const k = b.dataset.k;
          if (k === '만점') { score = total(); typed = ''; }
          else if (k === '지움') { typed = typed.slice(0, -1); score = Number(typed) || 0; }
          else { typed = (typed + k).slice(-3); score = Number(typed); }
          show();
        }));
        $('#wph', f).onchange = async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          $('#wphTxt', f).textContent = '사진 줄이는 중…';
          try { photo = await shrinkPhoto(file); $('#wprev', f).src = photo; $('#wprev', f).hidden = false; $('#wphTxt', f).textContent = '📷 다시 찍기'; }
          catch (err) { toast(err.message); $('#wphTxt', f).textContent = '📷 채점한 시험지 찍기'; }
        };
      },
      onSubmit: async (fd) => {
        const tagB = $('#wtag button.on');
        const r = await api('POST', '/api/word/tests', {
          tag: score === 0 && tagB ? tagB.dataset.t : null,
          student_id: sid, course_id: d.course.id, date: d.date, book: st.book, range: st.range, kind: st.kind || null,
          total: fd.total, score, pass_score: fd.pass_score, memo: fd.memo, photo, send: false, retest_of: retestOf ? retestOf.id : null,
        });
        const sent = r.sent.length ? ` · 보냄: ${r.sent.map((x) => `${x.to} ${x.status}`).join(', ')}` : '';
        toast(`${s.name} ${r.passed ? '통과 ✓' : hasRetest(st.book, s.grade) ? '불통 ✗ (재시험 필요)' : '불통 ✗'}${sent}`);
        done && done();
        if (!r.passed && hasRetest(st.book, s.grade) && canBookRetest()) setTimeout(() => retestModal({ id: r.id, book: st.book, range: st.range, score, total: Number(fd.total), date: d.date, attempt: r.attempt }, s.name, done), 300);
      },
    });
  }

  function wordViewModal(t, done) {
    modal({
      title: `단어시험 ${t.attempt > 1 ? '재시험' : '본시험'} · ${prettyDate(t.date)}`,
      body: `<div class="row"><b style="font-size:24px">${t.score} / ${t.total}</b>${t.passed ? '<span class="chip green">통과</span>' : `<span class="chip red">불통 (기준 ${t.pass_score})</span>`}</div>
        <div class="small muted">${h(t.book || '')} ${h(t.range || '')} · ${h(t.teacher_name || '')}${t.sent_at ? ' · 보냄 ' + prettyTime(t.sent_at) : ''}</div>
        ${t.memo ? `<p>${h(t.memo)}</p>` : ''}
        ${t.photo_v ? `<img src="/api/word/photos/${t.id}?v=${t.photo_v}" style="width:100%;border-radius:10px;margin-top:10px">` : '<p class="muted small">시험지 사진이 없어요</p>'}`,
      foot: `<button type="button" class="btn sm danger" id="wdel">기록 지우기</button>`,
      onOpen: (f, close) => { $('#wdel', f.parentElement).onclick = async () => { if (!confirm('이 시험 기록을 지울까요?')) return; try { await api('DELETE', `/api/word/tests/${t.id}`); close(); toast('지웠어요'); done && done(); } catch (e) { toast(e.message); } }; },
    });
  }

  // ───────── 진도표 ─────────
  async function pageProgress(el, parts) {
    if (parts[0]) return pageProgressCourse(el, Number(parts[0]));
    const { courses } = await api('GET', '/api/progress');
    el.innerHTML = `
      <div class="page-head"><div><h1>진도표</h1><p>반마다 단원 계획을 넣어 두면, 수업 일지에서 체크한 단원으로 진도율이 자동 계산돼요.${isOwner() || isManager() ? '' : ' 내 반만 보여요.'}</p></div>
        <button class="btn primary" id="uImport">📂 엑셀로 한꺼번에 올리기</button></div>
      <div class="card"><div class="table-wrap"><table class="list">
        <thead><tr><th>반</th><th>담당</th><th style="width:34%">진도</th><th>다음 단원</th><th>최근 일지</th><th></th></tr></thead>
        <tbody>${courses.map((c) => {
          const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
          return `<tr><td><span class="chip">${h(c.subject)}</span> <b>${h(c.name)}</b></td><td>${withAvatar(c.teacher_id, c.teacher_photo_v, c.teacher_name, 20)}</td>
            <td>${c.total ? `<div class="bar"><div style="width:${pct}%"></div></div><div class="small muted">${pct}% · ${c.done}/${c.total}단원${c.late ? ` · <span class="red-t">예정보다 늦은 단원 ${c.late}개</span>` : ''}</div>` : '<span class="small muted">진도표 없음</span>'}</td>
            <td class="small">${h(c.next_unit || (c.total ? '모두 완료 🎉' : '-'))}</td><td class="small">${c.last_log ? prettyDate(c.last_log) : '-'}</td>
            <td style="text-align:right"><a class="btn sm" href="#/progress/${c.id}">${c.total ? '보기' : '만들기'}</a></td></tr>`;
        }).join('') || '<tr><td colspan="6" class="empty">반이 없어요</td></tr>'}</tbody></table></div></div>`;
    $('#uImport').onclick = () => unitsImportModal(null, reload);
  }
  // 진도표 엑셀 → [{course, book, title, planned_date}]
  function unitRowsFromGrid(grid, hasDefault) {
    const norm = (c) => String(c ?? '').replace(/\s/g, '');
    const hi = grid.findIndex((r) => r.some((c) => /^(단원|단원명|차시|진도|진도내용|수업내용|내용)$/.test(norm(c))));
    let col;
    if (hi >= 0) {
      const head = grid[hi].map(norm);
      const find = (re) => head.findIndex((x) => re.test(x));
      col = { course: find(/^(반|반이름|반명|수업|수업명|클래스)$/), book: find(/교재|책/), title: find(/^(단원|단원명|차시|진도|진도내용|수업내용|내용)$/), date: find(/예정|날짜|일자|수업일|계획/) };
    } else {
      col = hasDefault ? { course: -1, book: 0, title: 1, date: 2 } : { course: 0, book: 1, title: 2, date: 3 };
    }
    const out = [];
    let lastCourse = '', lastBook = '';
    for (const r of grid.slice(hi + 1)) {
      const get = (k) => (col[k] >= 0 ? String(r[col[k]] ?? '').replace(/[\t\r\n]+/g, ' ').trim() : '');
      const course = get('course') || lastCourse; // 엑셀에서 칸을 합쳐 둔 경우 위 칸을 이어 써요
      const book = get('book') || (get('course') && get('course') !== lastCourse ? '' : lastBook);
      const title = get('title');
      if (!title && !get('course') && !get('book')) continue;
      lastCourse = course; lastBook = book;
      const dv = get('date');
      out.push({ course, book, title, planned_date: /^\d+(\.\d+)?$/.test(dv) ? excelDate(dv).slice(0, 10) : dv });
    }
    return { rows: out, hasHeader: hi >= 0, hasCourseCol: col.course >= 0 };
  }
  function unitsImportModal(defaultCourse, done) {
    let parsed = null, checkedKey = null;
    modal({
      title: defaultCourse ? `${defaultCourse.name} 진도표 엑셀로 올리기` : '진도표 엑셀로 한꺼번에 올리기',
      wide: true,
      submitText: '미리 보기',
      body: `
        <div class="howto">
          <b>엑셀 첫 줄에 제목</b>을 넣어 주세요: <b>반 · 교재 · 단원 · 예정일</b> (예정일은 없어도 돼요)
          <div class="small muted" style="margin-top:6px">
            ${defaultCourse ? '이 반 것만 올릴 땐 <b>반</b> 칸은 비워 두거나 빼도 돼요.<br>' : '여러 반을 한 파일에 같이 넣어도 돼요. <b>반 이름은 [반 관리]에 적힌 이름과 똑같이</b> 써 주세요(띄어쓰기는 달라도 괜찮아요).<br>'}
            반·교재 칸이 비어 있으면 <b>바로 위 줄과 같은 것</b>으로 알아들어요. 예정일은 2026-12-01, 2026.12.1 모두 돼요.
          </div>
          <div class="row" style="margin-top:8px"><label class="btn sm primary" style="cursor:pointer">📂 엑셀 파일 고르기<input type="file" id="uFile" accept=".xlsx,.csv" hidden></label>
            <a class="btn sm" href="/units-template.csv" download="진도표양식.csv">⬇ 진도표 양식 내려받기</a><span class="small muted" id="uFileName"></span></div>
          <details style="margin-top:8px"><summary class="small">파일 대신 엑셀에서 복사해 붙여 넣기</summary>
            <textarea id="uPaste" style="min-height:120px;margin-top:6px" placeholder="반	교재	단원	예정일&#10;중2A	개념원리 중2-1	1단원 유리수와 순환소수	2026-12-01"></textarea></details>
        </div>
        <div class="field mt"><span class="small muted">이미 단원이 들어 있는 반은</span>
          <div class="seg" style="margin-top:4px">
            <label><input type="radio" name="mode" value="add" checked> 뒤에 이어 붙이기</label>
            <label><input type="radio" name="mode" value="replace"> 안 나간 단원은 지우고 새로 넣기</label>
          </div>
          <div class="small muted">이미 수업 일지에서 나간 단원 기록은 어느 쪽이든 그대로 남아요. 똑같은 단원은 두 번 들어가지 않아요.</div></div>
        <div id="uPreview"></div>`,
      onOpen: (f) => {
        const reset = () => { checkedKey = null; $('button[type=submit]', f).textContent = '미리 보기'; $('#uPreview', f).innerHTML = ''; };
        const take = (grid, name) => { parsed = unitRowsFromGrid(grid, !!defaultCourse); $('#uFileName', f).textContent = name || ''; reset(); f.requestSubmit(); };
        $('#uFile', f).onchange = async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          try {
            const grid = /\.csv$/i.test(file.name) ? (await file.text()).replace(/^﻿/, '').split(/\r?\n/).map((l) => l.split(',')) : await readXlsx(file);
            take(grid, file.name);
          } catch (err) { $('.err', f).textContent = err.message; }
          e.target.value = '';
        };
        $('#uPaste', f).oninput = (e) => { const t = e.target.value; parsed = t.trim() ? unitRowsFromGrid(t.split(/\r?\n/).map((l) => l.split('\t')), !!defaultCourse) : null; $('#uFileName', f).textContent = ''; reset(); };
        $$('input[name=mode]', f).forEach((r) => (r.onchange = () => { if (parsed) { reset(); f.requestSubmit(); } }));
      },
      onSubmit: async (d, f) => {
        if (!parsed || !parsed.rows.length) throw new Error('먼저 엑셀 파일을 골라 주세요. (단원이 한 줄도 없어요)');
        const payload = { rows: parsed.rows, mode: d.mode, default_course_id: defaultCourse ? defaultCourse.id : null };
        const key = JSON.stringify(payload);
        if (checkedKey !== key) {
          const p = await api('POST', '/api/units/import', { ...payload, preview: true });
          $('#uPreview', f).innerHTML = `
            <div class="mt"><b>미리 보기</b> — 새로 들어갈 단원 <b>${p.total}개</b>${parsed.hasHeader ? '' : ` · <span style="color:var(--orange)">제목 줄이 없어서 "${defaultCourse ? '교재, 단원, 예정일' : '반, 교재, 단원, 예정일'}" 순서로 읽었어요</span>`}</div>
            ${p.courses.length ? `<div class="table-wrap" style="margin-top:6px"><table class="list"><thead><tr><th>반</th><th>지금</th><th>새로 넣기</th><th>건너뜀(같은 단원)</th>${p.mode === 'replace' ? '<th>지울 단원</th>' : ''}<th>앞부분 보기</th></tr></thead><tbody>
              ${p.courses.map((c) => `<tr><td><span class="chip">${h(c.subject)}</span> <b>${h(c.name)}</b></td><td>${c.before}개</td><td><b>${c.add}개</b></td><td>${c.dup || '-'}</td>${p.mode === 'replace' ? `<td>${c.removed ? `<span class="red-t">${c.removed}개</span>` : '-'}</td>` : ''}
                <td class="small">${c.sample.map((u) => `${u.book ? `<span class="muted">${h(u.book)} ·</span> ` : ''}${h(u.title)}${u.planned_date ? ` <span class="muted">(${h(u.planned_date)})</span>` : ''}`).join('<br>')}${c.add > c.sample.length ? '<br><span class="muted">…</span>' : ''}</td></tr>`).join('')}
            </tbody></table></div>` : ''}
            ${p.unknown.length ? `<div class="small" style="color:var(--orange);margin-top:6px">⚠ 못 찾은 반 (이 줄들은 빠져요): ${p.unknown.map((u) => `<b>${h(u.name)}</b> ${u.count}줄`).join(', ')}<br>
              <span class="muted">[반 관리]의 반 이름: ${p.my_courses.map(h).join(', ') || '없음'}</span></div>` : ''}
            ${p.no_title ? `<div class="small" style="color:var(--orange)">단원 칸이 비어 있는 줄 ${p.no_title}개는 빠져요.</div>` : ''}
            ${p.bad_date ? `<div class="small" style="color:var(--orange)">예정일을 알아보지 못한 줄 ${p.bad_date}개는 예정일 없이 들어가요.</div>` : ''}
            <div class="small muted" style="margin-top:6px">맞으면 아래 <b>이대로 넣기</b>를 눌러 주세요.</div>`;
          checkedKey = key;
          const btn = $('button[type=submit]', f);
          btn.textContent = `이대로 ${p.total}개 넣기`;
          btn.disabled = false;
          if (!p.total && !(p.mode === 'replace' && p.courses.some((c) => c.removed))) { setTimeout(() => (btn.disabled = true)); }
          return true;
        }
        const r = await api('POST', '/api/units/import', payload);
        toast(`${r.courses.length}개 반에 단원 ${r.total}개를 넣었어요`);
        done && done();
      },
    });
  }
  async function pageProgressCourse(el, id) {
    const { course, units } = await api('GET', `/api/courses/${id}/units`);
    const done = units.filter((u) => u.done_date).length, now = todayStr();
    el.innerHTML = `
      <div><a href="#/progress" class="small muted">← 진도표</a></div>
      <div class="page-head mt"><div><h1>${h(course.name)} 진도표</h1><p>${units.length ? `진도율 ${Math.round((done / units.length) * 100)}% · ${done}/${units.length}단원` : '아직 단원이 없어요. [진도표 고치기]로 넣어 주세요.'}</p></div>
        <div class="row"><button class="btn" id="uImport">📂 엑셀로 올리기</button><button class="btn primary" id="eu">교재·단원 고치기</button></div></div>
      ${units.length ? `<div class="card"><table class="list"><thead><tr><th>#</th><th>교재</th><th>단원</th><th>예정일</th><th>나간 날</th><th></th></tr></thead><tbody>${units.map((u, i) => `
        <tr><td class="muted">${i + 1}</td><td class="small">${h(u.book || '-')}</td><td><b>${h(u.title)}</b></td>
        <td class="${u.planned_date && !u.done_date && u.planned_date < now ? 'red-t' : ''}">${h(u.planned_date || '-')}</td>
        <td>${u.done_date ? `<span class="chip green">✓ ${h(u.done_date)}</span>` : '<span class="muted small">아직</span>'}</td>
        <td style="text-align:right"><button class="btn sm" data-tg="${u.id}" data-done="${u.done_date ? 0 : 1}">${u.done_date ? '완료 취소' : '완료로 표시'}</button></td></tr>`).join('')}</tbody></table></div>` : ''}`;
    $('#eu').onclick = () => unitsModal(id, reload);
    $('#uImport').onclick = () => unitsImportModal(course, reload);
    $$('[data-tg]', el).forEach((b) => (b.onclick = async () => { await api('PATCH', `/api/units/${b.dataset.tg}`, { done: b.dataset.done === '1' }); reload(); }));
  }

  // ───────── 수업 일지 모아 보기 ─────────
  async function pageLogs(el, _p, query) {
    const qs = new URLSearchParams(Object.entries({ from: query.from, to: query.to, course_id: query.course, teacher_id: query.teacher }).filter(([, v]) => v)).toString();
    const [d, { courses }] = await Promise.all([api('GET', '/api/logs' + (qs ? '?' + qs : '')), api('GET', '/api/courses')]);
    const all = isOwner() || isManager();
    const days = [...new Set([...d.logs.map((l) => l.date), ...d.missing.map((m) => m.date)])].sort().reverse();
    const chips = (l) => [
      l.student_count ? `<span class="chip">출석 ${l.present}/${l.student_count}${l.absent ? ` · 결석 ${l.absent}` : ''}</span>` : '',
      l.hw_o + l.hw_p + l.hw_x ? `<span class="chip ${l.hw_x ? 'orange' : 'green'}">숙제 ○${l.hw_o} △${l.hw_p} ×${l.hw_x}</span>` : '',
      l.word_n ? `<span class="chip ${l.word_pass < l.word_n ? 'orange' : 'green'}">단어 통과 ${l.word_pass}/${l.word_n}</span>` : '',
      l.ach_h + l.ach_m + l.ach_l ? `<span class="chip blue">성취 상${l.ach_h} 중${l.ach_m} 하${l.ach_l}</span>` : '',
    ].join(' ');
    el.innerHTML = `
      <div class="page-head"><div><h1>수업 일지 모아 보기</h1><p>${all ? '모든 반의 일지를 날짜별로 모아 봐요. 수업이 있었는데 일지가 없는 반은 빨간색으로 보여요.' : '내 반 일지를 모아 봐요.'}</p></div></div>
      <form class="card row" id="lf">
        <input type="date" name="from" value="${h(d.from)}" style="width:auto"> ~ <input type="date" name="to" value="${h(d.to)}" style="width:auto">
        <select name="course" style="width:auto"><option value="">모든 반</option>${courses.map((c) => `<option value="${c.id}" ${String(c.id) === query.course ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select>
        ${all ? `<select name="teacher" style="width:auto"><option value="">모든 선생님</option>${d.teachers.map((t) => `<option value="${t.id}" ${String(t.id) === query.teacher ? 'selected' : ''}>${h(t.name)}</option>`).join('')}</select>` : ''}
        <button class="btn">보기</button><span class="space"></span>
        <span class="small muted">일지 ${d.logs.length}개 · <b class="${d.missing.length ? 'red-t' : ''}">안 쓴 일지 ${d.missing.length}개</b></span>
      </form>
      ${d.missing.length ? `<div class="card mt missbox"><h2>⚠️ 아직 안 쓴 수업 일지 ${d.missing.length}개</h2>
        <table class="list"><tbody>${d.missing.map((m) => `<tr><td>${prettyDate(m.date)}</td><td><b>${h(m.course_name)}</b> <span class="small muted">${h([m.start, m.end].filter(Boolean).join('~'))}</span></td><td>${withAvatar(m.teacher_id, m.teacher_photo_v, m.teacher_name, 20)}</td>
          <td style="text-align:right"><a class="btn sm primary" href="#/attendance?date=${m.date}&course=${m.course_id}">일지 쓰기</a></td></tr>`).join('')}</tbody></table></div>` : ''}
      ${days.map((day) => {
        const ls = d.logs.filter((l) => l.date === day);
        const ms = d.missing.filter((m) => m.date === day);
        return `<div class="mt"><div class="tl-month">${prettyDate(day)}</div>${ls.map((l) => `
          <div class="card logcard">
            <div class="row"><span class="chip">${h(l.subject)}</span><b>${h(l.course_name)}</b>${withAvatar(l.teacher_id, l.teacher_photo_v, l.teacher_name, 20)}<span class="space"></span>${chips(l)}
              <a class="btn sm" href="#/attendance?date=${l.date}&course=${l.course_id}">열기</a></div>
            ${l.draft ? '<div class="small" style="margin-top:4px"><span class="chip orange">✏️ 숙제만 저장됨 · 일지는 아직 안 씀</span></div>' : ''}
            ${l.lessons ? `<div style="margin-top:6px">${lessonText(l.lessons, true)}</div>` : ''}
            ${l.toc_lessons ? `<div style="margin-top:6px">${tocText(l.toc_lessons)}</div>` : ''}
            ${l.indiv_prog || l.indiv_hw ? `<div class="small" style="margin-top:4px">👤 학생별 진도 ${l.indiv_prog}명 · 숙제 ${l.indiv_hw}명 <span class="muted">(열기에서 자세히)</span></div>` : ''}
            ${l.books ? `<div class="small" style="margin-top:4px">📘 ${h(l.books)}</div>` : ''}
            ${l.content ? `<div class="content">📖 ${h(l.content)}</div>` : ''}
            ${l.class_mood || l.class_achieve || l.class_note ? `<div class="small" style="margin-top:4px">👥 반 전체: ${[l.class_mood, l.class_achieve ? `성취도 ${l.class_achieve}` : '', l.class_note].filter(Boolean).map(h).join(' · ')}</div>` : ''}
            ${(() => { try { const e = JSON.parse(l.extras || '{}'); const k = Object.keys(e); return k.length ? `<div class="chips" style="margin-top:6px">${k.map((x) => `<span class="chip">${h(x)}: ${h(e[x])}</span>`).join('')}</div>` : ''; } catch { return ''; } })()}
            ${l.units ? `<div class="small" style="margin-top:4px">📈 진도: ${h(l.units)}</div>` : ''}
            ${l.homework ? `<div class="small" style="margin-top:4px">✏️ 숙제: ${h(l.homework)}</div>` : ''}
          </div>`).join('')}${ms.map((m) => `<div class="card logcard miss"><div class="row"><span class="chip red">일지 없음</span><b>${h(m.course_name)}</b>${withAvatar(m.teacher_id, m.teacher_photo_v, m.teacher_name, 20)}<span class="small muted">${h([m.start, m.end].filter(Boolean).join('~'))}</span><span class="space"></span><a class="btn sm" href="#/attendance?date=${m.date}&course=${m.course_id}">일지 쓰기</a></div></div>`).join('')}</div>`;
      }).join('') || '<div class="card empty mt">이 기간에는 수업이 없어요</div>'}`;
    $('#lf').onsubmit = (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      location.hash = '#/logs?' + new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    };
  }

  async function renderSheet(box, courseId, date) {
    const d = await api('GET', `/api/attendance?course_id=${courseId}&date=${date}`);
    const marks = new Map(d.rows.map((r) => [r.student_id, { status: r.status, memo: r.memo || '' }]));
    box.innerHTML = `
      <div class="card mt">
        <div class="row"><h2 style="margin:0">${h(d.course.name)}</h2><span class="muted small">${h(d.course.subject)} · ${h(d.course.teacher_name || '')}</span><span class="space"></span>
          <button class="btn sm" id="allPresent">모두 출석</button></div>
        ${d.rows.length ? d.rows.map((r) => `
          <div class="att-row" data-sid="${r.student_id}">
            <div class="row" style="flex-wrap:nowrap">${sAvatar({ id: r.student_id, name: r.name, photo_v: r.photo_v }, 34)}<div><b>${h(r.name)}</b><div class="small muted">${h(r.school || '')} ${h(r.grade || '')}${r.has_phone ? '' : ' · <span style="color:var(--red)">학부모 번호 없음</span>'}</div></div></div>
            <div class="seg">${['출석', '지각', '결석', '조퇴'].map((s) => `<button type="button" data-v="${s}" class="${r.status === s ? 'on' : ''}">${s}</button>`).join('')}</div>
            <div class="row"><input type="text" placeholder="메모 (예: 병원)" value="${h(r.memo || '')}" data-memo>${r.auto_from ? `<span class="chip green" title="앞 수업에서 출석해서 자동으로 들어갔어요. 알림은 보내지 않아요">🔗 ${h(r.auto_from_start || '')} ${h(r.auto_from_name || '')} 출석 연동</span>` : r.notified_status ? `<span class="chip gold" title="알림 보낸 상태">알림 ${h(r.notified_status)}</span>` : ''}</div>
          </div>`).join('') : '<div class="empty">이 반에 학생이 없어요. 원장님이 [반 관리]에서 학생을 넣어 주세요.</div>'}
        ${d.rows.length ? `
        <div class="row mt">
          <label class="inline-check"><input type="checkbox" id="send" checked> 학부모님께 알림 보내기 (지각·결석·조퇴)</label>
          <label class="inline-check"><input type="checkbox" id="present"> 출석도 알림 보내기</label>
          <span class="space"></span>
          <button class="btn primary" id="save">저장하기</button>
        </div>
        <div class="small muted" style="margin-top:6px">이미 같은 내용으로 알림이 간 학생에게는 다시 보내지 않아요. 🔗 표시는 같은 날 앞 수업에 출석해서 자동으로 들어간 출석이에요. 이 학생들에게는 알림이 가지 않아요.</div>` : ''}
        <div id="result"></div>
      </div>`;
    $$('.att-row', box).forEach((row) => {
      const sid = Number(row.dataset.sid);
      $$('.seg button', row).forEach((b) => (b.onclick = () => {
        $$('.seg button', row).forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        marks.get(sid).status = b.dataset.v;
      }));
      $('[data-memo]', row).oninput = (e) => (marks.get(sid).memo = e.target.value);
    });
    const all = $('#allPresent', box);
    if (all) all.onclick = () => $$('.att-row', box).forEach((row) => {
      const m = marks.get(Number(row.dataset.sid));
      if (!m.status) { m.status = '출석'; $$('.seg button', row).forEach((x) => x.classList.toggle('on', x.dataset.v === '출석')); }
    });
    const save = $('#save', box);
    if (!save) return;
    save.onclick = async () => {
      const records = [...marks].filter(([, m]) => m.status).map(([student_id, m]) => ({ student_id, status: m.status, memo: m.memo }));
      if (!records.length) return toast('출결을 하나 이상 골라 주세요');
      save.disabled = true;
      try {
        const body = { course_id: courseId, date, records, send: $('#send').checked, include_present: $('#present').checked };
        if (body.send) {
          const pv = await api('POST', '/api/attendance', { ...body, dry_run: true });
          if (pv.messages.length && !(await smsConfirm(pv, { title: '📨 출결 알림 미리 보기', okText: '저장하고 보내기', note: '확인을 누르면 출결이 저장되고 아래 문자가 학부모님께 가요. 닫으면 저장도 하지 않아요.' }))) return;
        }
        const r = await api('POST', '/api/attendance', body);
        toast(`${r.saved}명 저장했어요${r.linked && r.linked.length ? ` · 뒤 수업 ${r.linked.length}개에 출석 연동` : ''}`);
        const names = new Map(d.rows.map((x) => [x.student_id, x.name]));
        $('#result', box).innerHTML = r.messages.length ? `<div class="mt"><b>보낸 알림</b>${r.messages.map((m) => `
          <div class="item"><div class="row"><b>${h(names.get(m.student_id))}</b>${statusChip(m.status)}${m.error ? `<span class="small" style="color:var(--red)">${h(m.error)}</span>` : ''}</div>
          <div class="preview">${h(m.text)}</div></div>`).join('')}</div>` : '<div class="muted small mt">새로 보낼 알림은 없었어요.</div>';
        setTimeout(() => $('#result', box).scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
      } catch (e) { toast(e.message); } finally { save.disabled = false; }
    };
  }

  // ───────── 피드백 작성 ─────────
  async function pageFeedback(el, _p, query) {
    const { periods } = await api('GET', '/api/periods');
    if (!periods.length) {
      el.innerHTML = `<div class="page-head"><div><h1>피드백 작성</h1></div></div><div class="card empty">아직 피드백 기간이 없어요.${isOwner() ? ' <a href="#/periods">피드백 기간 만들기</a>' : ' 원장님이 기간을 만들면 여기에 나와요.'}</div>`;
      return;
    }
    const pick = periods.find((p) => String(p.id) === query.period) || periods.find((p) => p.phase === 'overdue' && p.total) || periods.find((p) => p.phase === 'open') || periods[0];
    const d = await api('GET', `/api/feedbacks?period_id=${pick.id}`);
    const filter = query.f || 'all';
    const courses = [...new Map(d.rows.map((r) => [r.course_id, r.course_name])).entries()];
    const course = query.c || '';
    const rows = d.rows.filter((r) => (filter === 'all' || r.status === filter) && (!course || String(r.course_id) === course));
    const count = (s) => d.rows.filter((r) => r.status === s).length;
    const p = d.period;

    el.innerHTML = `
      <div class="page-head"><div><h1>피드백 작성</h1><p>쓰고 나서 칸 밖을 누르면 자동으로 저장돼요. 다 쓰면 골라서 한 번에 보내세요.</p></div>
        ${isOwner() ? '<a class="btn" href="#/periods">🗓️ 기간 관리</a>' : ''}</div>
      <div class="card">
        <div class="row">
          <select id="period" style="width:auto;max-width:100%">${periods.map((x) => `<option value="${x.id}" ${x.id === pick.id ? 'selected' : ''}>${h(x.title)} (${h(x.badge)} ${h(x.dday)})</option>`).join('')}</select>
          <span class="chip ${p.phase === 'overdue' ? 'red' : p.phase === 'open' ? 'green' : ''}">${prettyDate(p.start_date)} ~ ${prettyDate(p.end_date)}</span>
        </div>
        <div class="row mt">
          ${[['all', `전체 ${d.rows.length}`], ['미작성', `미작성 ${count('미작성')}`], ['작성중', `작성함·완료 전 ${count('작성중')}`], ['발송완료', `완료 ${count('발송완료')}`]].map(([k, l]) => `<button class="btn sm ${filter === k ? 'primary' : ''}" data-f="${k}">${h(l)}</button>`).join('')}
          <span class="space"></span>
          ${courses.length > 1 ? `<select id="course" style="width:auto"><option value="">모든 반</option>${courses.map(([id, n]) => `<option value="${id}" ${String(id) === course ? 'selected' : ''}>${h(n)}</option>`).join('')}</select>` : ''}
        </div>
      </div>
      <div class="mt" id="list">
        ${rows.length ? rows.map((r) => `
          <div class="fb" data-key="${r.course_id}-${r.student_id}">
            <div class="fb-head">
              <input type="checkbox" data-pick ${r.feedback_id && r.content && r.status !== '발송완료' ? '' : 'disabled'} style="width:auto">
              <b>${h(r.student_name)}</b><span class="small muted">${h(r.school || '')} ${h(r.grade || '')} · ${h(r.course_name)}${isOwner() ? ' · ' + h(r.teacher_name || '') : ''}</span>
              <span class="space"></span><span data-status>${r.status === '발송완료' ? '<span class="chip green">완료</span>' : statusChip(r.status)}</span>
              ${r.has_phone ? '' : '<span class="chip red">학부모 번호 없음</span>'}
            </div>
            <textarea placeholder="이번 기간 수업 태도, 성취, 다음 목표 등을 적어 주세요">${h(r.content)}</textarea>
            <div class="row" style="margin-top:6px"><button class="btn sm" data-preview>문자 미리보기</button><span class="small muted" data-saved>${r.sent_at ? '보낸 시각 ' + prettyTime(r.sent_at) : ''}</span></div>
            <div class="preview" hidden>${h(r.preview)}</div>
          </div>`).join('') : '<div class="card empty">해당하는 학생이 없어요</div>'}
      </div>
      <div class="sticky-bar row">
        <button class="btn" id="pickAll">작성된 것 모두 선택</button>
        <span class="small muted" id="pickCount">0건 선택</span>
        <span class="space"></span>
        <button class="btn primary" id="send">선택한 피드백 완료</button>
      </div>`;

    const go = (patch) => {
      const q = { period: pick.id, f: filter, c: course, ...patch };
      location.hash = '#/feedback?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString();
    };
    $('#period').onchange = (e) => go({ period: e.target.value, f: 'all', c: '' });
    $$('[data-f]', el).forEach((b) => (b.onclick = () => go({ f: b.dataset.f })));
    if ($('#course')) $('#course').onchange = (e) => go({ c: e.target.value });

    const byKey = new Map(d.rows.map((r) => [`${r.course_id}-${r.student_id}`, r]));
    const updateCount = () => ($('#pickCount').textContent = `${$$('[data-pick]:checked', el).length}건 선택`);
    $$('.fb', el).forEach((card) => {
      const r = byKey.get(card.dataset.key);
      const ta = $('textarea', card);
      const pickBox = $('[data-pick]', card);
      pickBox.onchange = updateCount;
      $('[data-preview]', card).onclick = () => { const pv = $('.preview', card); pv.hidden = !pv.hidden; };
      ta.onblur = async () => {
        const content = ta.value.trim();
        if (content === (r.content || '').trim()) return;
        try {
          const res = await api('PUT', '/api/feedbacks', { period_id: pick.id, course_id: r.course_id, student_id: r.student_id, content });
          r.content = content;
          r.feedback_id = res.feedback.id;
          if (r.status !== '발송완료') {
            r.status = content ? '작성중' : '미작성';
            $('[data-status]', card).innerHTML = statusChip(r.status);
            pickBox.disabled = !content;
            if (!content) pickBox.checked = false;
          } else {
            $('[data-status]', card).innerHTML = '<span class="chip green">완료</span> <span class="chip orange">완료 뒤 수정됨</span>';
          }
          r.preview = res.preview;
          $('.preview', card).textContent = res.preview;
          $('[data-saved]', card).textContent = '저장됨 ✓';
          updateCount();
        } catch (e) { toast(e.message); }
      };
    });
    $('#pickAll').onclick = () => { $$('[data-pick]:not(:disabled)', el).forEach((c) => (c.checked = true)); updateCount(); };
    $('#send').onclick = async () => {
      const ids = $$('.fb', el).filter((c) => $('[data-pick]', c).checked).map((c) => byKey.get(c.dataset.key).feedback_id).filter(Boolean);
      if (!ids.length) return toast('보낼 피드백을 골라 주세요');
      $('#send').disabled = true;
      try {
        if (!confirm(`피드백 ${ids.length}건을 완료로 표시할까요?\n(문자는 가지 않고, 학습 보고서에 들어가요)`)) { $('#send').disabled = false; return; }
        const r = await api('POST', '/api/feedbacks/send', { feedback_ids: ids });
        toast(`${r.sent}건 완료`);
        reload();
      } catch (e) { toast(e.message); $('#send').disabled = false; }
    };
  }

  // ───────── 이탈 신호 ─────────
  async function pageRisks(el) {
    const { risks } = await api('GET', '/api/risks');
    el.innerHTML = `
      <div class="page-head"><div><h1>이탈 신호 관리</h1><p>최근 30일 결석·지각이 잦거나, 선생님이 직접 "걱정돼요"라고 표시한 학생이에요.</p></div>
        <button class="btn primary" id="add">＋ 직접 표시하기</button></div>
      <div class="card">
        ${risks.length ? risks.map((r) => `
          <div class="item">
            <div class="row">${sAvatar(r, 30)}<a class="title" href="#/students/${r.id}">${h(r.name)}</a><span class="small muted">${h(r.school || '')} ${h(r.grade || '')}</span>${statusChip(r.level)}<span class="space"></span>
              <button class="btn sm" data-consult="${r.id}">💬 상담 기록</button></div>
            <ul class="reasons">${r.reasons.map((x) => `<li>${h(x)}</li>`).join('')}</ul>
            <div class="row small muted" style="margin-top:6px">마지막 상담: ${r.last_consult ? prettyDate(r.last_consult) : '없음'}
              ${r.flags.map((f) => `<button class="btn sm danger-ghost" data-resolve="${f.id}">🔓 "${h(f.reason.slice(0, 14))}" 해지</button>`).join('')}</div>
          </div>`).join('') : '<div class="empty">지금은 이탈 신호가 있는 학생이 없어요 🙂</div>'}
      </div>
      <div class="small muted mt">자동 기준: 최근 2번 연속 결석 / 30일 결석 2번 이상 / 30일 지각·조퇴 3번 이상. "높음"은 연속 결석, 결석 3번 이상, 또는 직접 표시한 경우예요.</div>`;
    $('#add').onclick = () => flagModal();
    $$('[data-consult]', el).forEach((b) => (b.onclick = () => consultModal({ student_id: Number(b.dataset.consult) })));
    $$('[data-resolve]', el).forEach((b) => (b.onclick = () => modal({
      title: '이탈 신호 해지',
      body: `<label class="field"><span>어떻게 해결됐나요? (선택)</span><textarea name="resolution" placeholder="예: 상담 후 계속 다니기로 함"></textarea></label>`,
      submitText: '해지',
      onSubmit: async (d) => { await api('PATCH', `/api/risks/${b.dataset.resolve}`, d); toast('이탈 신호를 해지했어요'); reload(); },
    })));
  }

  async function studentOptions(selected) {
    const { students } = await api('GET', '/api/students?status=재원');
    return students.map((s) => `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${h(s.name)} (${h(s.school || '')} ${h(s.grade || '')})</option>`).join('');
  }

  async function flagModal(studentId) {
    const { students } = await api('GET', '/api/students?status=재원');
    // 수강 과목: "영어 초등영어A, 수학 초등수학A" → [{subject, course}]
    const coursesOf = (st) => String(st.courses || '').split(', ').filter(Boolean).map((x) => { const i = x.indexOf(' '); return { subject: x.slice(0, i), course: x.slice(i + 1) }; });
    let picked = students.find((x) => x.id === studentId) || null;
    modal({
      title: '🚨 이탈 신호 직접 표시',
      body: `<div class="field"><span>학생 이름</span>
          <input type="search" id="fq" placeholder="이름을 입력하세요 (예: 김민)" autocomplete="off" value="${h(picked ? picked.name : '')}">
          <div id="fsug" class="suggest"></div></div>
        <div id="fpick"></div>
        <label class="field"><span>걱정되는 이유</span><textarea name="reason" required placeholder="예: 학부모님이 다른 학원 알아보는 중"></textarea></label>
        <div class="small muted">표시하면 이 학생이 듣는 <b>모든 반 선생님</b>과 원장님 대시보드에 알림이 떠요. 원장님이나 선생님이 <b>해지</b>할 때까지 계속 떠 있어요.</div>`,
      onOpen: (f) => {
        const drawPick = () => {
          if (!picked) { $('#fpick', f).innerHTML = ''; return; }
          const cs = coursesOf(picked);
          const subs = [...new Set(cs.map((c) => c.subject))];
          $('#fpick', f).innerHTML = `<div class="lesson-card"><div class="row">${sAvatar(picked, 30)}<b>${h(picked.name)}</b><span class="small muted">${h(picked.school || '')} ${h(picked.grade || '')}</span><span class="space"></span><button type="button" class="btn sm" id="funpick">다른 학생</button></div>
            ${subs.length ? `<div class="small muted mt-s">어떤 과목 때문인가요? (여러 개 골라도 돼요 · 안 고르면 전체)</div>
            <div class="chips mt-s">${subs.map((sb) => `<label class="pick"><input type="checkbox" class="fsub" value="${h(sb)}" hidden>${h(sb)} <span class="small muted">${h(cs.filter((c) => c.subject === sb).map((c) => c.course).join(', '))}</span></label>`).join('')}</div>` : '<div class="small muted mt-s">아직 반에 들어가 있지 않은 학생이에요</div>'}</div>`;
          $$('.fsub', f).forEach((c) => (c.onchange = () => c.parentElement.classList.toggle('on', c.checked)));
          $('#funpick', f).onclick = () => { picked = null; $('#fq', f).value = ''; drawPick(); $('#fq', f).focus(); };
        };
        const sug = () => {
          const qv = $('#fq', f).value.trim();
          if (!qv || (picked && picked.name === qv)) { $('#fsug', f).innerHTML = ''; return; }
          const hits = students.filter((x) => x.name.includes(qv) || (x.school || '').includes(qv)).slice(0, 8);
          $('#fsug', f).innerHTML = hits.map((x) => `<button type="button" class="sug" data-fs="${x.id}">${sAvatar(x, 24)}<b>${h(x.name)}</b><span class="small muted">${h(x.school || '')} ${h(x.grade || '')} · ${h(x.courses || '반 없음')}</span></button>`).join('') || '<div class="small muted" style="padding:6px">맞는 학생이 없어요</div>';
          $$('[data-fs]', f).forEach((b) => (b.onclick = () => { picked = students.find((x) => x.id === Number(b.dataset.fs)); $('#fq', f).value = picked.name; $('#fsug', f).innerHTML = ''; drawPick(); $('textarea[name=reason]', f).focus(); }));
        };
        $('#fq', f).oninput = () => { if (picked && picked.name !== $('#fq', f).value.trim()) { picked = null; drawPick(); } sug(); };
        $('#fq', f).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); const b = $('[data-fs]', f); if (b) b.click(); } };
        drawPick();
        if (!picked) setTimeout(() => $('#fq', f).focus(), 50);
      },
      onSubmit: async (d, f) => {
        if (!picked) throw new Error('학생 이름을 입력하고 목록에서 골라 주세요');
        await api('POST', '/api/risks', { student_id: picked.id, reason: d.reason, subjects: $$('.fsub:checked', f).map((c) => c.value) });
        toast(`${picked.name} 학생 이탈 신호를 표시했어요 · 수강하는 반 선생님들께 알림이 떠요`);
        reload();
      },
    });
  }

  // ───────── 발송 기록 ─────────
  async function pageMessages(el, _p, query) {
    const qs = new URLSearchParams(Object.entries({ kind: query.kind, status: query.status, q: query.q }).filter(([, v]) => v)).toString();
    const { messages } = await api('GET', '/api/messages' + (qs ? '?' + qs : ''));
    el.innerHTML = `
      <div class="page-head"><div><h1>피드백·문자 발송 기록</h1><p>${isOwner() ? '모든 선생님이 보낸 문자예요.' : '내가 보낸 문자예요.'} 최근 100건까지 보여요.</p></div></div>
      <div class="card">
        <form class="row" id="filter">
          <select name="kind" style="width:auto"><option value="">모든 종류</option>${['출결', '피드백', '청구서'].map((k) => `<option ${query.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <select name="status" style="width:auto"><option value="">모든 상태</option>${['발송', '알림톡', '미리보기', '실패'].map((k) => `<option ${query.status === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <input type="search" name="q" placeholder="학생 이름" value="${h(query.q || '')}" style="width:160px">
          <button class="btn">찾기</button>
        </form>
        <div class="table-wrap mt"><table class="list">
          <thead><tr><th>시각</th><th>종류</th><th>학생</th><th>받는 번호</th><th>상태</th><th>내용</th>${isOwner() ? '<th>보낸 사람</th>' : ''}</tr></thead>
          <tbody>${messages.map((m) => `
            <tr><td style="white-space:nowrap">${prettyTime(m.created_at)}</td><td>${h(m.kind)}</td>
              <td>${m.student_id ? `<a href="#/students/${m.student_id}">${h(m.student_name || '')}</a>` : ''}</td>
              <td style="white-space:nowrap">${h(fmtPhone(m.to_phone))}</td>
              <td>${statusChip(m.status)}${m.kakao_state === '받음' ? ' <span class="small muted">✓ 받음</span>' : m.kakao_state === '대기' ? ' <span class="small muted">결과 확인 중</span>' : ''}${m.error ? `<div class="small" style="color:var(--red)">${h(m.error)}</div>` : ''}</td>
              <td><details><summary class="small">${h(m.body.slice(0, 26))}…</summary><div class="preview">${h(m.body)}</div></details></td>
              ${isOwner() ? `<td>${h(m.sent_by_name || '')}</td>` : ''}</tr>`).join('')}</tbody>
        </table></div>
        ${messages.length ? '' : '<div class="empty">발송 기록이 없어요</div>'}
      </div>
      <div class="small muted mt">"미리보기"는 연습 모드라 실제로 나가지 않은 문자예요.</div>`;
    $('#filter').onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      location.hash = '#/messages?' + new URLSearchParams(Object.entries(d).filter(([, v]) => v)).toString();
    };
  }

  // ───────── 상담 정리 ─────────
  // 통화 원문(접어 두기) · 확인 날짜 표시
  function transcriptBox(k) {
    if (k.transcript) return `<details class="small" style="margin-top:6px"><summary style="cursor:pointer">📞 통화 원문 보기</summary><div style="white-space:pre-wrap;margin-top:6px;padding:8px;background:#f7f7f7;border-radius:8px;max-height:320px;overflow:auto">${h(k.transcript)}</div></details>`;
    if (k.has_transcript) return '<div class="small muted" style="margin-top:4px">📞 통화 원문 있음 (원장님만 볼 수 있어요)</div>';
    return '';
  }
  function followDate(k) {
    if (!k.follow_up_date) return '';
    const late = !k.follow_up_done && k.follow_up_date <= todayStr();
    return ` <span class="chip ${late ? 'red' : ''}" style="margin-left:4px">${late ? '⏰ ' : ''}${prettyDate(k.follow_up_date)}까지</span>`;
  }
  async function consultModal(preset = {}) {
    const opts = await studentOptions(preset.student_id);
    const kinds = ['학부모 상담', '학생 상담', '전화 상담', '등록 상담', '기타'];
    const editing = !!preset.id;
    modal({
      title: editing ? '상담 기록 고치기' : '새 상담 기록',
      wide: true,
      body: `
        <div class="grid g2">
          <label class="field"><span>학생</span><select name="student_id" required ${editing ? 'disabled' : ''}><option value="">고르세요</option>${opts}</select></label>
          <div class="grid g2" style="gap:8px">
            <label class="field"><span>날짜</span><input type="date" name="date" value="${h(preset.date || todayStr())}" required></label>
            <label class="field"><span>종류</span><select name="kind">${kinds.map((k) => `<option ${preset.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
          </div>
        </div>
        <label class="field"><span>과목</span><select name="subject">${editing ? '' : '<option value="">내 담당 과목 (자동)</option>'}${['공통', ...SUBJECTS].map((x) => `<option ${preset.subject === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <div class="card" style="background:#f3fbe9;border:1px solid #cfe9b0;padding:12px;margin:4px 0 12px">
          <label class="field" style="margin:0"><span>📞 통화 녹취 붙여넣기 (선택)</span><textarea name="transcript" style="min-height:110px" placeholder="통화 녹음을 텍스트로 바꾼 내용을 그대로 붙여넣어 주세요. 원문은 원장님과 쓴 선생님만 볼 수 있어요.">${h(preset.transcript || '')}</textarea></label>
          <div class="row" style="margin-top:8px"><button type="button" class="btn" id="aiSum">✨ AI로 정리하기</button><span class="small muted" id="aiMsg">붙여넣고 누르면 아래 상담 내용·해야 할 일이 자동으로 채워져요</span></div>
        </div>
        <label class="field"><span>상담 내용</span><textarea name="content" required style="min-height:160px" placeholder="누구와, 어떤 이야기를 나눴는지 적어 주세요">${h(preset.content || '')}</textarea></label>
        <div class="grid g2">
          <label class="field"><span>해야 할 일 (후속 조치, 선택)</span><input type="text" name="follow_up" value="${h(preset.follow_up || '')}" placeholder="예: 다음 주 보충 수업 일정 잡기"></label>
          <label class="field"><span>언제 확인할까요? (선택)</span><input type="date" name="follow_up_date" value="${h(preset.follow_up_date || '')}"></label>
        </div>`,
      onOpen: (form) => {
        const btn = $('#aiSum', form);
        const msg = $('#aiMsg', form);
        btn.onclick = async () => {
          const transcript = form.transcript.value.trim();
          if (!transcript) { msg.textContent = '먼저 통화 녹취를 붙여넣어 주세요'; return; }
          if (form.content.value.trim() && !confirm('지금 적힌 상담 내용을 AI 정리 결과로 바꿀까요?')) return;
          btn.disabled = true;
          msg.textContent = '정리하는 중이에요… (10~30초)';
          try {
            const sid = form.student_id.value || preset.student_id || '';
            const r = await api('POST', '/api/consultations/ai', { transcript, student_id: sid });
            form.content.value = r.content || '';
            if (r.follow_up) form.follow_up.value = r.follow_up;
            if (r.follow_up_date) form.follow_up_date.value = r.follow_up_date;
            if (r.kind) form.kind.value = r.kind;
            if (r.subject && [...form.subject.options].some((o) => o.value === r.subject)) form.subject.value = r.subject;
            msg.textContent = '✅ 정리했어요. 내용을 확인하고 고칠 곳은 고친 뒤 저장해 주세요';
          } catch (e) {
            msg.textContent = '⚠️ ' + e.message;
          } finally {
            btn.disabled = false;
          }
        };
      },
      onSubmit: async (d) => {
        if (editing) await api('PATCH', `/api/consultations/${preset.id}`, d);
        else await api('POST', '/api/consultations', d);
        toast('저장했어요');
        reload();
      },
    });
  }

  async function pageConsultations(el, _p, query) {
    const qs = new URLSearchParams(Object.entries({ pending: query.pending, q: query.q, subject: query.subject }).filter(([, v]) => v)).toString();
    const { consultations, subjects } = await api('GET', '/api/consultations' + (qs ? '?' + qs : ''));
    el.innerHTML = `
      <div class="page-head"><div><h1>상담 정리</h1><p>상담 내용과 해야 할 일을 기록해 두면 다른 선생님과도 함께 볼 수 있어요.</p></div>
        <button class="btn primary" id="add">＋ 새 상담 기록</button></div>
      <div class="card">
        <form class="row" id="filter">
          <select name="subject" style="width:auto"><option value="">모든 과목</option>${subjects.map((x) => `<option ${query.subject === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
          <label class="inline-check"><input type="checkbox" name="pending" value="1" ${query.pending ? 'checked' : ''}> 할 일이 남은 것만</label>
          <input type="search" name="q" placeholder="학생 이름·내용 검색" value="${h(query.q || '')}" style="width:200px">
          <button class="btn">찾기</button>
        </form>
        <div class="mt">${consultations.length ? consultations.map((k) => `
          <div class="item">
            <div class="row"><a class="title" href="#/students/${k.student_id}">${h(k.student_name)}</a><span class="small muted">${h(k.school || '')} ${h(k.grade || '')}</span>
              <span class="chip green">${h(k.subject || '공통')}</span><span class="chip">${h(k.kind)}</span><span class="small muted row" style="gap:6px">${prettyDate(k.date)} ${withAvatar(k.teacher_id, k.teacher_photo_v, k.teacher_name, 18)}</span><span class="space"></span>
              ${isOwner() || k.teacher_id === state.me.id ? `<button class="btn sm" data-edit="${k.id}">고치기</button><button class="btn sm danger" data-del="${k.id}">삭제</button>` : ''}</div>
            <div class="content" style="white-space:pre-wrap">${h(k.content)}</div>
            ${transcriptBox(k)}
            ${k.follow_up ? `<div class="follow ${k.follow_up_done ? 'done' : ''} row"><span>📌 ${h(k.follow_up)}${followDate(k)}</span><span class="space"></span>
              ${isOwner() || k.teacher_id === state.me.id ? `<button class="btn sm" data-done="${k.id}" data-v="${k.follow_up_done ? 0 : 1}">${k.follow_up_done ? '다시 열기' : '완료'}</button>` : ''}</div>` : ''}
          </div>`).join('') : '<div class="empty">상담 기록이 없어요</div>'}</div>
      </div>`;
    const byId = new Map(consultations.map((k) => [k.id, k]));
    $('#add').onclick = () => consultModal();
    $('#filter').onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      location.hash = '#/consultations?' + new URLSearchParams(Object.entries(d).filter(([, v]) => v)).toString();
    };
    $$('[data-edit]', el).forEach((b) => (b.onclick = () => consultModal(byId.get(Number(b.dataset.edit)))));
    $$('[data-del]', el).forEach((b) => (b.onclick = async () => {
      if (!confirm('이 상담 기록을 지울까요?')) return;
      try { await api('DELETE', `/api/consultations/${b.dataset.del}`); toast('지웠어요'); reload(); } catch (e) { toast(e.message); }
    }));
    $$('[data-done]', el).forEach((b) => (b.onclick = async () => {
      try { await api('PATCH', `/api/consultations/${b.dataset.done}`, { follow_up_done: b.dataset.v === '1' }); reload(); } catch (e) { toast(e.message); }
    }));
  }

  // ───────── 학생 명단 / 학생 카드 ─────────
  const won = (n) => (n == null || n === '' ? '-' : `${Number(n).toLocaleString('ko-KR')}원`);
  const thisMonth = () => todayStr().slice(0, 7);
  function ageOf(b) {
    if (!b) return '';
    const [y, m, d] = b.split('-').map(Number);
    const t = new Date();
    let a = t.getFullYear() - y;
    if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d)) a--;
    return `만 ${a}세`;
  }
  const sAvatar = (s, size = 32) => s.photo_v
    ? `<img class="avatar" src="/api/student-photos/${s.id}?v=${s.photo_v}" alt="" style="width:${size}px;height:${size}px">`
    : `<span class="avatar ini student" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px">${h(String(s.name || '?').slice(0, 1))}</span>`;

  const bookImg = (id, v, size = 44) => v
    ? `<img class="bookimg" src="/api/book-images/${id}?v=${v}" alt="" style="width:${size}px;height:${Math.round(size * 1.3)}px">`
    : `<span class="bookimg none" style="width:${size}px;height:${Math.round(size * 1.3)}px">📘</span>`;
  // 사진을 골라 정사각형이 아닌 세로 비율(교재 표지)로 줄여서 올리기
  function pickImage(url, done, ratio = 1) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const u = URL.createObjectURL(file);
        const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('사진을 열 수 없어요')); i.src = u; });
        const W = 300, H = Math.round(300 * ratio);
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
        const sc = Math.min(W / img.width, H / img.height);
        g.drawImage(img, (W - img.width * sc) / 2, (H - img.height * sc) / 2, img.width * sc, img.height * sc);
        URL.revokeObjectURL(u);
        await api('PUT', url, { data: c.toDataURL('image/jpeg', 0.85) });
        toast('사진을 올렸어요');
        done && done();
      } catch (e) { toast(e.message); }
    };
    input.click();
  }

  function pickStudentPhoto(id, done) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const url = URL.createObjectURL(file);
        const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('사진을 열 수 없어요')); i.src = url; });
        const S = 320, side = Math.min(img.width, img.height);
        const c = document.createElement('canvas');
        c.width = c.height = S;
        c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, S, S);
        URL.revokeObjectURL(url);
        await api('PUT', `/api/students/${id}/photo`, { data: c.toDataURL('image/jpeg', 0.85) });
        toast('사진을 바꿨어요');
        done && done();
      } catch (e) { toast(e.message); }
    };
    input.click();
  }

  function studentForm(s = {}) {
    return `
      <div class="form-sec">기본 정보</div>
      <div class="grid g3f">
        <label class="field"><span>이름 *</span><input type="text" name="name" value="${h(s.name)}" required></label>
        <label class="field"><span>생년월일</span><input type="date" name="birth_date" value="${h(s.birth_date)}"></label>
        <label class="field"><span>학생 연락처</span><input type="tel" name="student_phone" value="${h(fmtPhone(s.student_phone))}"></label>
        <label class="field"><span>학교</span><input type="text" name="school" value="${h(s.school)}"></label>
        <label class="field"><span>학년</span><input type="text" name="grade" value="${h(s.grade)}" placeholder="예: 중2"></label>
        <label class="field"><span>등록일</span><input type="date" name="enrolled_date" value="${h(s.enrolled_date || todayStr())}"></label>
      </div>
      <label class="field"><span>주소</span><input type="text" name="address" value="${h(s.address)}"></label>
      <div class="form-sec">부모님</div>
      <div class="grid g2">
        <label class="field"><span>아버지 성함</span><input type="text" name="father_name" value="${h(s.father_name)}"></label>
        <label class="field"><span>아버지 연락처</span><input type="tel" name="father_phone" value="${h(fmtPhone(s.father_phone))}"></label>
        <label class="field"><span>어머니 성함</span><input type="text" name="mother_name" value="${h(s.mother_name)}"></label>
        <label class="field"><span>어머니 연락처</span><input type="tel" name="mother_phone" value="${h(fmtPhone(s.mother_phone))}"></label>
      </div>
      ${isOwner() ? `<label class="field"><span>현금영수증 발급번호 <span class="small muted">(발급할 때 넣는 번호 · 부모님 핸드폰이나 현금영수증 카드 번호)</span></span><input type="text" name="cr_no" value="${h(s.cr_no || '')}" placeholder="예: 010-1234-5678"></label>` : ''}
      <label class="field"><span>학원 문자 받으실 분</span><select name="sms_target">${['어머니', '아버지', '둘 다'].map((x) => `<option ${(s.sms_target || '어머니') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <div class="form-sec">재원 상태</div>
      <div class="grid g3f">
        <label class="field"><span>상태</span><select name="status">${['재원', '휴원', '퇴원'].map((x) => `<option ${(s.status || '재원') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="field"><span>휴원·퇴원 날짜</span><input type="date" name="status_date" value="${h(s.status_date)}"></label>
        <label class="field"><span>휴원·퇴원 사유</span><input type="text" name="status_reason" value="${h(s.status_reason)}"></label>
      </div>
      <div class="form-sec">기타</div>
      <label class="field"><span>형제·자매 메모 (우리 학원에 안 다니는 형제 등)</span><input type="text" name="sibling_note" value="${h(s.sibling_note)}" placeholder="예: 누나 고3 (다른 학원)"></label>
      <label class="field"><span>특이사항 메모</span><textarea name="memo">${h(s.memo)}</textarea></label>`;
  }

  // ───────── 엑셀(.xlsx) 내려받기: 따로 프로그램 없이 브라우저에서 바로 만들어요 ─────────
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zipStore(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let off = 0;
    for (const [name, text] of files) {
      const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nb.length, true);
      parts.push(new Uint8Array(lh.buffer), nb, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nb.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), nb);
      off += 30 + nb.length + data.length;
    }
    const csize = central.reduce((a, x) => a + x.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function downloadXlsx(filename, sheets) {
    const x = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    const col = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
    const sheetXml = (rows) => {
      const widths = [];
      rows.forEach((r) => r.forEach((v, i) => { const w = String(v ?? '').split('').reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0); widths[i] = Math.min(60, Math.max(widths[i] || 6, w + 2)); }));
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
        + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>`
        + rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
          const ref = `${col(ci)}${ri + 1}`, st = ri === 0 ? ' s="1"' : '';
          if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${ri === 0 ? st : ' s="2"'}><v>${v}</v></c>`;
          if (v == null || v === '') return '';
          return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${x(v)}</t></is></c>`;
        }).join('')}</row>`).join('') + '</sheetData></worksheet>';
    };
    const names = sheets.map((sh, i) => x(String(sh.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)));
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F4D6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ...sheets.map((sh, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh.rows)]),
    ];
    const blob = zipStore(files);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('엑셀 파일을 내려받았어요');
  }
  // 표(table.list)를 그대로 엑셀로
  function tableToRows(table) {
    return $$('tr', table).filter((tr) => tr.style.display !== 'none').map((tr) => $$('th,td', tr).filter((c) => !c.classList.contains('nosel') && !c.classList.contains('no-xls')).map((c) => {
      const t = c.innerText.replace(/\s*\n\s*/g, ' / ').replace(/\s+수납$/, '').trim();
      const n = t.replace(/[,원\s]/g, '');
      return /^-?\d+(\.\d+)?$/.test(n) && n.length < 15 && !/^0\d/.test(n) ? Number(n) : t;
    }));
  }

  // ───────── 원장 전용: 매출·수익 (보안) ─────────
  // 겹겹이: 원장 로그인 → 등록한 기기 → 매출 비밀번호(6자리) → 15분 뒤 자동 잠금. 화면을 떠나면 바로 잠겨요.
  const FIN = { token: null, timer: null, until: 0 };
  function deviceToken() {
    let t = null;
    try { t = localStorage.getItem('saesol_device'); } catch {}
    if (!/^[a-f0-9]{64}$/.test(t || '')) {
      t = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
      try { localStorage.setItem('saesol_device', t); } catch {}
    }
    return t;
  }
  function finLock(redraw) {
    if (FIN.token) fetch('/api/finance/lock', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', credentials: 'same-origin' }).catch(() => {});
    FIN.token = null; FIN.until = 0;
    clearInterval(FIN.timer); FIN.timer = null;
    if (redraw && location.hash.startsWith('#/finance')) router();
  }
  async function finApi(method, path, body) {
    const headers = { 'x-device': deviceToken() };
    if (FIN.token) headers['x-finance'] = FIN.token;
    if (body) headers['content-type'] = 'application/json';
    const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.status === 428) { FIN.token = null; setTimeout(() => router()); throw new Error(data.error); }
    if (res.status === 401) { state.me = null; showLogin(); throw new Error(data.error || '로그인이 필요해요'); }
    if (!res.ok) throw new Error(data.error || '오류가 났어요');
    return data;
  }
  async function pageFinance(el, parts, query) {
    const stt = await finApi('GET', '/api/finance/status');
    if (!stt.device_ok) {
      const first = !stt.pin_set;
      el.innerHTML = `<div class="card lockbox">
        <div style="font-size:40px">🔒</div><h1 style="margin:6px 0">매출·수익은 등록한 기기에서만 볼 수 있어요</h1>
        <p class="small muted">${stt.devices ? `<b class="red-t">이 기기는 등록되어 있지 않아요.</b> 방금 접근한 기록이 남았고, 원장님께 알림이 갔어요.<br>원장님 본인이라면 아래에서 이 기기를 등록하세요.` : '처음 한 번만 이 기기를 등록하면 돼요. 앞으로 등록한 기기가 아닌 곳에서 열면 원장님께 알림이 가요.'}</p>
        <form id="regF" style="text-align:left">
          <label class="field"><span>이 기기 이름</span><input type="text" name="name" value="${h(stt.suggest_name || '')}" placeholder="예: 원장실 노트북"></label>
          <label class="field"><span>원장 로그인 비밀번호</span><input type="password" name="password" autocomplete="current-password" required></label>
          <label class="field"><span>${first ? '매출 비밀번호 새로 정하기 (숫자 6자리) — 로그인 비밀번호와 다르게' : '매출 비밀번호 (숫자 6자리)'}</span><input type="password" name="pin" inputmode="numeric" maxlength="6" pattern="\\d{6}" class="pin-in" required autocomplete="off"></label>
          ${first ? '<label class="field"><span>매출 비밀번호 한 번 더</span><input type="password" name="pin2" inputmode="numeric" maxlength="6" class="pin-in" required autocomplete="off"></label>' : ''}
          ${!stt.alert_phone_set ? '<label class="field"><span>보안 알림 받을 원장님 휴대폰 번호</span><input type="tel" name="alert_phone" placeholder="010-0000-0000"></label>' : ''}
          <div class="err"></div>
          <button class="btn primary" style="width:100%">이 기기 등록하기</button>
        </form>
        <div class="small muted mt">💡 비밀번호는 원장님이 직접 넣어 주세요. 이 기기 브라우저의 기록을 지우면 다시 등록해야 해요.</div></div>`;
      $('#regF').onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        try {
          if (first && d.pin !== d.pin2) throw new Error('매출 비밀번호 두 개가 서로 달라요');
          await finApi('POST', '/api/finance/devices', d);
          toast('이 기기를 등록했어요'); router();
        } catch (err) { $('.err', e.target).textContent = err.message; }
      };
      return;
    }
    if (!FIN.token) {
      el.innerHTML = `<div class="card lockbox">
        <div style="font-size:40px">🔐</div><h1 style="margin:6px 0">매출·수익</h1>
        <p class="small muted">등록된 기기예요 (${h(stt.device_name || '')}). 매출 비밀번호 6자리를 넣어 주세요.<br>열고 15분이 지나거나 다른 화면으로 가면 자동으로 잠겨요.</p>
        ${stt.locked ? '<div class="banner warn">비밀번호를 여러 번 틀려서 잠겨 있어요. 30분 뒤에 다시 해 주세요.</div>' : ''}
        <form id="pinF"><input type="password" name="pin" inputmode="numeric" maxlength="6" class="pin-in" autocomplete="off" autofocus required>
          <div class="err"></div><button class="btn primary mt" style="width:100%">열기</button></form></div>`;
      $('#pinF input').focus();
      $('#pinF').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await finApi('POST', '/api/finance/unlock', { pin: new FormData(e.target).get('pin') });
          FIN.token = r.token; FIN.until = Date.now() + r.minutes * 60e3;
          clearInterval(FIN.timer);
          FIN.timer = setInterval(() => {
            const left = FIN.until - Date.now();
            const t = $('#finLeft'); if (t) t.textContent = `${Math.max(0, Math.ceil(left / 60e3))}분 뒤 잠김`;
            if (left <= 0) { toast('15분이 지나서 매출 화면을 잠갔어요'); finLock(true); }
          }, 15e3);
          router();
        } catch (err) { $('.err', e.target).textContent = err.message; e.target.reset(); }
      };
      return;
    }
    const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : thisMonth();
    const d = await finApi('GET', `/api/finance/summary?month=${month}`);
    const T = d.totals;
    const mLabel = `${Number(month.slice(5))}월`;
    const pct = (v) => (v == null ? '-' : `${v}%`);
    const maxRecv = Math.max(1, ...d.by_teacher.map((r) => r.received));
    const maxTrend = Math.max(1, ...d.trend.map((t) => Math.max(t.revenue, t.cost)));
    el.innerHTML = `
      <div class="page-head"><div><h1>💰 매출·수익 <span class="chip green" style="vertical-align:middle">🔓 열림 · <span id="finLeft">${FIN_LEFT()}분 뒤 잠김</span></span></h1>
        <p>원장님만 보는 화면이에요. 교육비는 <b>수납된 돈</b> 기준이고, 선생님별 매출은 학생이 듣는 반의 수강료 비율로 나눠 계산해요.</p></div>
        <div class="row"><input type="month" id="finMonth" value="${month}" style="width:auto"><button class="btn" id="finXls">⬇ 엑셀</button><button class="btn" id="finSec">🛡 보안</button><button class="btn danger" id="finLockBtn">🔒 잠그기</button></div></div>

      <div class="grid g4">
        <div class="fin-tile"><div class="small">${mLabel} 총매출 (받은 돈)</div><div class="fin-big">${won(T.revenue)}</div><div class="small">교육비 ${won(T.tuition_received)} + 교재비 ${won(T.book_received)}</div></div>
        <div class="fin-tile"><div class="small">${mLabel} 교육비</div><div class="fin-big">${won(T.tuition_received)}</div><div class="small">청구 ${won(T.tuition_billed)} · <span class="${T.tuition_unpaid ? 'red-t' : ''}">미수 ${won(T.tuition_unpaid)}</span></div></div>
        <div class="fin-tile"><div class="small">${mLabel} 교재 배부 금액</div><div class="fin-big">${won(T.book_given)}</div><div class="small">${T.book_qty}권 배부 · 교재비 받은 돈 ${won(T.book_received)}</div></div>
        <div class="fin-tile"><div class="small">${mLabel} 순이익</div><div class="fin-big ${T.profit < 0 ? 'red-t' : ''}">${won(T.profit)}</div><div class="small">비용 ${won(T.cost)} · 이익률 <b>${pct(T.margin)}</b></div></div>
      </div>

      <div class="card mt">
        <div class="row"><h2 style="margin:0">👩‍🏫 선생님별 수익</h2><span class="small muted">받은 교육비 − 그 선생님 비용(급여·수당 등) = 순이익</span></div>
        <div class="table-wrap mt"><table class="list" id="tblTeacher"><thead><tr><th>선생님</th><th>반</th><th>학생</th><th>청구 매출</th><th>받은 매출</th><th>매출 비중</th><th>선생님 비용</th><th>순이익</th><th>이익률</th><th class="no-xls"></th></tr></thead><tbody>
          ${d.by_teacher.map((r) => `<tr><td style="white-space:nowrap">${r.teacher_id ? withAvatar(r.teacher_id, r.photo_v, r.name, 22) : h(r.name)}</td><td>${r.courses}</td><td>${r.students}</td>
            <td style="white-space:nowrap">${won(r.billed)}</td><td style="white-space:nowrap"><b>${won(r.received)}</b>${r.unpaid ? `<div class="small red-t">미수 ${won(r.unpaid)}</div>` : ''}</td><td>${pct(r.share)}</td>
            <td style="white-space:nowrap">${won(r.cost)}</td><td style="white-space:nowrap" class="${r.profit < 0 ? 'red-t' : ''}"><b>${won(r.profit)}</b></td><td><b class="${r.margin != null && r.margin < 0 ? 'red-t' : 'green-t'}">${pct(r.margin)}</b></td>
            <td class="no-xls" style="width:140px"><div class="bar ${r.profit < 0 ? 'neg' : ''}"><i style="width:${Math.min(100, Math.abs(r.profit) / maxRecv * 100)}%"></i></div></td></tr>`).join('') || '<tr><td colspan="10" class="empty">반에 학생이 없어요</td></tr>'}
          ${d.by_teacher.length ? `<tr style="background:#f7faf2"><td><b>공통 비용</b></td><td></td><td></td><td></td><td></td><td></td><td>${won(T.common_cost)}</td><td colspan="3" class="small muted">임대료·관리비처럼 선생님을 정하지 않은 비용</td></tr>
          <tr style="background:#eef6e3"><td><b>합계</b></td><td></td><td></td><td>${won(T.tuition_billed)}</td><td><b>${won(T.tuition_received)}</b></td><td>100%</td><td>${won(T.cost)}</td><td><b>${won(T.tuition_received + T.book_received - T.cost)}</b></td><td><b>${pct(T.margin)}</b></td><td class="no-xls"></td></tr>` : ''}
        </tbody></table></div>
        <div class="small muted mt">💡 선생님 급여·수당은 아래 비용에서 <b>선생님을 골라</b> 넣어야 선생님별 순이익에 들어가요. 교재비는 선생님별로 나누지 않고 합계에만 들어가요.</div>
      </div>

      ${countCardHtml(d.course_count, 'ccFin')}

      <div class="grid g2 mt">
        <div class="card">
          <div class="row"><h2 style="margin:0">🧾 ${mLabel} 비용 ${won(T.cost)}</h2><span class="space"></span><button class="btn sm" id="expCopy">지난달 비용 가져오기</button><button class="btn sm primary" id="expAdd">＋ 비용</button></div>
          <div class="table-wrap mt"><table class="list" id="tblExp"><thead><tr><th>항목</th><th>선생님</th><th>금액</th><th>메모</th><th class="no-xls"></th></tr></thead><tbody>
            ${d.expenses.map((x) => `<tr><td>${h(x.category)}</td><td>${h(x.teacher_name || '공통')}</td><td style="white-space:nowrap">${won(x.amount)}</td><td class="small">${h(x.memo || '')}</td><td class="no-xls"><button class="btn sm danger" data-expdel="${x.id}">지우기</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">비용을 넣어 주세요 (급여, 임대료, 관리비 …)</td></tr>'}
          </tbody></table></div>
        </div>
        <div class="card">
          <h2 style="margin:0">📈 최근 6개월</h2>
          <table class="list mt" id="tblTrend"><thead><tr><th>달</th><th>매출</th><th>비용</th><th>순이익</th><th class="no-xls" style="width:40%"></th></tr></thead><tbody>
            ${d.trend.map((t) => `<tr><td>${Number(t.month.slice(5))}월</td><td style="white-space:nowrap">${won(t.revenue)}</td><td style="white-space:nowrap">${won(t.cost)}</td><td style="white-space:nowrap" class="${t.profit < 0 ? 'red-t' : ''}"><b>${won(t.profit)}</b></td>
              <td class="no-xls"><div class="bar"><i style="width:${t.revenue / maxTrend * 100}%"></i></div><div class="bar neg" style="margin-top:3px"><i style="width:${t.cost / maxTrend * 100}%"></i></div></td></tr>`).join('')}
          </tbody></table>
          <div class="small muted mt">연두 막대 = 매출, 빨간 막대 = 비용</div>
        </div>
      </div>`;
    $('#finMonth').onchange = (e) => (location.hash = `#/finance?month=${e.target.value}`);
    wireCountCard($('#ccFin', el), d.course_count, (ids) => finApi('PUT', '/api/course-count/exclude', { ids }), () => router());
    $('#finLockBtn').onclick = () => { finLock(true); toast('잠갔어요'); };
    $('#finXls').onclick = () => downloadXlsx(`매출수익_${month}.xlsx`, [
      { name: '요약', rows: [['항목', '금액'], ['총매출(받은 돈)', T.revenue], ['교육비 청구', T.tuition_billed], ['교육비 받은 돈', T.tuition_received], ['교육비 미수', T.tuition_unpaid], ['교재 배부 금액', T.book_given], ['교재 배부 권수', T.book_qty], ['교재비 받은 돈', T.book_received], ['비용 합계', T.cost], ['선생님 비용', T.teacher_cost], ['공통 비용', T.common_cost], ['순이익', T.profit], ['이익률(%)', T.margin ?? '']] },
      { name: '선생님별', rows: [['선생님', '반 수', '학생 수', '청구 매출', '받은 매출', '미수', '매출 비중(%)', '선생님 비용', '순이익', '이익률(%)'], ...d.by_teacher.map((r) => [r.name, r.courses, r.students, r.billed, r.received, r.unpaid, r.share, r.cost, r.profit, r.margin ?? ''])] },
      { name: '비용', rows: [['항목', '선생님', '금액', '메모'], ...d.expenses.map((x) => [x.category, x.teacher_name || '공통', x.amount, x.memo || ''])] },
      { name: '6개월', rows: [['달', '매출', '비용', '순이익'], ...d.trend.map((t) => [t.month, t.revenue, t.cost, t.profit])] },
      { name: '강좌 수', rows: [['구분', ...d.course_count.subjects, '합계', '학생 수'], ...d.course_count.table.map((r) => [r.level, ...d.course_count.subjects.map((x) => r[x] || 0), r.합계, r.students]), ['합계', ...d.course_count.subjects.map((x) => d.course_count.col[x] || 0), d.course_count.total, d.course_count.students], [], ['세지 않는 반', d.course_count.excluded.map((c) => c.name).join(', ')]] },
      { name: '선생님별 강좌 수', rows: [['선생님', ...d.course_count.levels, ...d.course_count.subjects, '합계', '반 수', '학생 수'], ...d.course_count.by_teacher.map((t) => [t.name, ...d.course_count.levels.map((x) => t.levels[x] || 0), ...d.course_count.subjects.map((x) => t.subjects[x] || 0), t.total, t.courses, t.students])] },
    ]);
    $('#expAdd').onclick = () => modal({
      title: `${mLabel} 비용 넣기`,
      body: `<label class="field"><span>항목</span><select name="category">${d.categories.map((c) => `<option>${c}</option>`).join('')}</select></label>
        <label class="field"><span>어느 선생님 비용인가요? <span class="muted small">(급여·수당이면 꼭 골라 주세요)</span></span><select name="teacher_id"><option value="">공통 (선생님 없음)</option>${d.teachers.map((t) => `<option value="${t.id}">${h(t.name)}</option>`).join('')}</select></label>
        <label class="field"><span>금액</span><input type="text" name="amount" inputmode="numeric" required></label>
        <label class="field"><span>메모</span><input type="text" name="memo"></label>`,
      onSubmit: async (f) => { await finApi('POST', '/api/finance/expenses', { ...f, month }); toast('넣었어요'); router(); },
    });
    $('#expCopy').onclick = async () => { if (!confirm('지난달 비용을 이번 달로 그대로 복사할까요?')) return; try { const r = await finApi('POST', '/api/finance/expenses/copy', { month }); toast(`${r.count}개 가져왔어요`); router(); } catch (e) { toast(e.message); } };
    $$('[data-expdel]', el).forEach((b) => (b.onclick = async () => { if (!confirm('이 비용을 지울까요?')) return; await finApi('DELETE', `/api/finance/expenses/${b.dataset.expdel}`); router(); }));
    $('#finSec').onclick = async () => {
      const sx = await finApi('GET', '/api/finance/security');
      modal({
        title: '🛡 매출 화면 보안', wide: true, submitText: '저장',
        body: `<h3 style="margin:0">등록된 기기</h3>
          <table class="list mt"><tbody>${sx.devices.map((v) => `<tr><td><b>${h(v.name)}</b></td><td class="small muted">등록 ${prettyDate(v.created_at.slice(0, 10))} · 마지막 사용 ${v.last_used ? prettyDate(v.last_used.slice(0, 10)) : '-'}</td><td><button type="button" class="btn sm danger" data-devdel="${v.id}">등록 해제</button></td></tr>`).join('')}</tbody></table>
          <label class="field mt"><span>보안 알림 받을 휴대폰</span><input type="tel" name="alert_phone" value="${h(fmtPhone(sx.alert_phone || ''))}"></label>
          <div class="grid g2"><label class="field"><span>매출 비밀번호 바꾸기 — 지금 번호</span><input type="password" name="old_pin" inputmode="numeric" maxlength="6" autocomplete="off"></label>
          <label class="field"><span>새 번호 (6자리)</span><input type="password" name="new_pin" inputmode="numeric" maxlength="6" autocomplete="off"></label></div>
          <h3 style="margin:14px 0 0">접근 기록 (최근 100건)</h3>
          <div class="table-wrap" style="max-height:260px;overflow:auto"><table class="list mt"><thead><tr><th>언제</th><th>무슨 일</th><th>기기</th><th>IP</th></tr></thead><tbody>${sx.events.map((v) => `<tr><td class="small" style="white-space:nowrap">${prettyTime(v.created_at)}</td><td class="small">${h(v.kind)}</td><td class="small">${h(v.device)}</td><td class="small">${h(v.ip || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">기록이 없어요</td></tr>'}</tbody></table></div>`,
        onOpen: (f, close) => $$('[data-devdel]', f).forEach((b) => (b.onclick = async () => { if (!confirm('이 기기 등록을 해제할까요? 그 기기에서는 다시 등록해야 매출을 볼 수 있어요.')) return; try { await finApi('DELETE', `/api/finance/devices/${b.dataset.devdel}`); close(); toast('해제했어요'); } catch (e) { toast(e.message); } })),
        onSubmit: async (f) => { await finApi('PUT', '/api/finance/security', f); toast('저장했어요'); },
      });
    };
  }
  const FIN_LEFT = () => Math.max(0, Math.ceil((FIN.until - Date.now()) / 60e3));



  const wbRowHtml = (b) => `<div class="row wb-row" style="margin-bottom:6px;flex-wrap:nowrap"><input type="text" class="wb-name" value="${h(b.name)}" placeholder="예: 워드마스터 중등 실력" style="flex:2;min-width:0"><input type="number" class="wb-days" value="${b.days}" min="1" max="200" style="width:72px"><select class="wb-unit" style="width:auto"><option ${b.unit !== 'UNIT' ? 'selected' : ''}>Day</option><option ${b.unit === 'UNIT' ? 'selected' : ''}>UNIT</option></select><button type="button" class="btn sm danger" data-wbdel>✕</button></div>`;

  // ───────── 문자 미리 보기 (보내기 전에 확인) ─────────
  // 서버에 dry_run으로 물어서 실제로 나갈 문자를 보여 주고, [보내기]를 눌러야 저장·발송해요.
  function smsConfirm(pv, { title = '📨 보낼 문자 미리 보기', okText = '이대로 보내기', note = '' } = {}) {
    return new Promise((resolve) => {
      const msgs = pv.messages || [];
      if (!msgs.length) return resolve(true);
      const groups = new Map();
      for (const m of msgs) { const k = `${m.student_id || 'x'}|${m.text}`; if (!groups.has(k)) groups.set(k, { ...m, tos: [] }); groups.get(k).tos.push(m.to); }
      const list = [...groups.values()];
      const noPhone = msgs.filter((m) => !m.to).length;
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      modal({
        title, submitText: okText, wide: true,
        body: `<div class="row small"><b>${msgs.filter((m) => m.to).length}건</b>&nbsp;보낼 예정 · ${list.length}명${noPhone ? ` · <span class="red-t">번호 없음 ${noPhone}명 (안 가요)</span>` : ''}<span class="space"></span>${pv.send_mode === 'real' ? '<span class="chip green">실제 발송</span>' : '<span class="chip orange">미리보기 모드 · 실제로는 안 나가요</span>'}</div>
          ${note ? `<div class="small muted mt-s">${note}</div>` : ''}
          <div class="sms-list mt">${list.map((m) => `<div class="sms-item"><div class="row small" style="gap:6px"><b>${h(m.student_name || '원장님')}</b><span class="chip">${h(m.kind || '')}</span><span class="muted">→ ${m.tos.map((t) => t ? h(fmtPhone(t)) : '<span class="red-t">번호 없음</span>').join(', ')}</span></div><div class="sms-bubble">${h(m.text)}</div></div>`).join('')}</div>`,
        onOpen: (form) => { $('[data-close]', form).addEventListener('click', () => finish(false)); form.closest('.modal-back').addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) finish(false); }); },
        onSubmit: async () => { finish(true); },
      });
    });
  }

  // ───────── 푸시 알림 ("띵") ─────────
  const PUSH_WHAT = () => isOwner()
    ? ['🏫 선생님이 학원 인터넷으로 올인원에 처음 들어왔을 때 (하루 한 번)', '📮 선생님 요청사항·회신', '🔁 선생님이 보강 등록', '🎙 LEDDI 리딩 녹음 도착', '🚨 보안 알림 (등록 안 된 기기 접속 등)']
    : ['📮 원장님 요청사항·회신', '📒 수업 일지 안 쓴 반 알림', '🎙 내 반 학생 리딩 녹음 도착'];
  async function pushModal() {
    if (!window.SaesolPush) return toast('알림 기능을 불러오지 못했어요. 새로고침해 주세요');
    const P = window.SaesolPush;
    const st = await P.state();
    const how = {
      'need-install': `<div class="banner warn">📱 <b>아이폰·아이패드</b>는 <b>홈 화면에 추가한 앱</b>에서만 알림을 받을 수 있어요.</div>
        <ol class="small" style="line-height:1.9;padding-left:20px;margin:8px 0 0"><li>사파리로 이 주소를 열어요</li><li>아래 <b>공유 버튼(□↑)</b> → <b>홈 화면에 추가</b></li><li>홈 화면에 생긴 앱 아이콘으로 열고 로그인</li><li>다시 여기 <b>🔔 알림 설정</b>에서 [알림 켜기]</li></ol>`,
      unsupported: '<div class="banner warn">이 브라우저는 알림을 지원하지 않아요. <b>크롬</b>(안드로이드·PC)이나 <b>사파리</b>(아이폰, 홈 화면 앱)에서 열어 주세요.</div>',
      denied: `<div class="banner warn">이 기기에서 알림이 <b>차단</b>돼 있어요. 아래처럼 허용으로 바꾼 뒤 새로고침해 주세요.</div>
        <ul class="small" style="line-height:1.9;padding-left:20px;margin:8px 0 0"><li><b>PC 크롬</b>: 주소창 왼쪽 자물쇠(🔒) → 알림 → 허용</li><li><b>안드로이드</b>: 휴대폰 설정 → 애플리케이션 → 크롬(또는 이 앱) → 알림 → 허용</li><li><b>아이폰</b>: 설정 → 알림 → 이 앱 이름 → 알림 허용</li></ul>`,
      off: '<div class="small muted">이 기기(휴대폰·태블릿·PC)마다 한 번씩 켜 주세요. 켜 둔 모든 기기에 알림이 함께 와요.</div>',
      on: '<div class="banner" style="background:#eef6e3">✅ 이 기기로 알림을 받고 있어요</div>',
    }[st];
    modal({
      title: '🔔 알림 설정 (휴대폰 "띵" 알림)', submitText: st === 'on' ? '시험 알림 보내기' : '알림 켜기',
      body: `${how}<div class="mt"><b class="small">이런 알림이 와요</b><ul class="small" style="line-height:1.8;padding-left:20px;margin:4px 0 0">${PUSH_WHAT().map((x) => `<li>${x}</li>`).join('')}</ul></div>
        <div class="small muted mt">문자는 나가지 않아요 · 로그아웃하면 이 기기 알림도 꺼져요</div>`,
      foot: st === 'on' ? '<button type="button" class="btn danger-ghost" id="pushOff">이 기기 알림 끄기</button>' : '',
      onOpen: (form, close) => { const off = $('#pushOff', form.closest('.modal')); if (off) off.onclick = async () => { await P.disable(); toast('이 기기 알림을 껐어요'); close(); renderPushBanner($('#pushBanner')); }; },
      onSubmit: async () => {
        if (st === 'need-install' || st === 'unsupported' || st === 'denied') return true;
        if (st !== 'on') { await P.enable(); toast('알림을 켰어요! 시험 알림을 보낼게요'); }
        await P.test(); toast('시험 알림을 보냈어요. 잠시 뒤 "띵" 하고 와요');
        renderPushBanner($('#pushBanner'));
      },
    });
  }
  async function renderPushBanner(box) {
    if (!box || !window.SaesolPush) return;
    let st; try { st = await SaesolPush.state(); } catch { return; }
    const skip = (() => { try { return localStorage.getItem('pushAskLater') > String(Date.now()); } catch { return false; } })();
    if (st === 'on' || st === 'unsupported' || st === 'denied' || skip) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="card mt push-ask"><span style="font-size:24px">🔔</span><div style="flex:1"><b>휴대폰 알림을 켜 주세요</b><div class="small muted">${isOwner() ? '선생님 학원 접속, 요청사항, 녹음 도착 등을' : '원장님 요청, 일지 안 쓴 반 등을'} 앱을 안 열어도 바로 "띵" 하고 받아요${st === 'need-install' ? ' · 아이폰은 홈 화면 앱에서 켜요' : ''}</div></div>
      <button class="btn primary" id="pushOn">${st === 'need-install' ? '켜는 방법' : '알림 켜기'}</button><button class="btn sm" id="pushLater">나중에</button></div>`;
    $('#pushOn', box).onclick = () => pushModal();
    $('#pushLater', box).onclick = () => { try { localStorage.setItem('pushAskLater', String(Date.now() + 7 * 864e5)); } catch {} box.innerHTML = ''; };
  }
  // ───────── 근태 (출근·퇴근) ─────────
  const hm = (t) => (t ? t.slice(0, 5) : '');
  async function renderWorkCard(box, d) {
    if (!box) return;
    if (isOwner()) {
      const st = d.staff_today || [];
      if (!st.length) { box.innerHTML = ''; return; }
      box.innerHTML = `<div class="card mt work-card"><div class="row"><h2 style="margin:0">🏫 오늘 학원 접속</h2><span class="small muted">학원 인터넷으로 올인원을 처음 연 시각 · 원장님만 보여요</span><span class="space"></span><a class="btn sm" href="#/work">기록 보기 →</a></div>
        <div class="work-list mt-s">${st.map((x) => `<div class="work-item ${x.first_seen ? 'ok' : ''}">
          ${withAvatar(x.id, x.photo_v, x.name, 26)}
          <span class="small muted">첫 수업 ${h(x.std || '-')}</span>
          ${x.first_seen ? `<b>${hm(x.first_seen)} 접속</b>` : '<span class="chip">아직 접속 전</span>'}</div>`).join('')}</div></div>`;
      return;
    }
    let w;
    try { w = await api('GET', '/api/work/me'); } catch { box.innerHTML = ''; return; }
    if (!w.ips_set || !w.button) { box.innerHTML = ''; return; } // 지금은 선생님 화면에 출근 버튼을 안 보여요
    const r = w.record || {};
    box.innerHTML = `<div class="card mt work-card me"><div class="row" style="gap:10px">
        <div><h2 style="margin:0">🕘 출근 체크</h2><div class="small muted">오늘 기준 ${h(w.std.time || '-')} (${h(w.std.from)}) · 이번 달 출근 ${w.month.days || 0}일${w.month.late ? ` · 지각 ${w.month.late}번` : ''}</div></div><span class="space"></span>
        ${r.in_at ? `<span class="chip ${r.late_min > 0 ? 'red' : 'green'}">${hm(r.in_at)} 출근${r.late_min > 0 ? ` · ${r.late_min}분 늦음` : ''}</span>${r.out_at ? `<span class="chip">${hm(r.out_at)} 퇴근</span>` : ''}` : ''}
        ${!r.in_at ? `<button class="btn primary big" id="wIn" ${w.at_academy ? '' : 'disabled'}>출근하기</button>` : `<button class="btn" id="wOut" ${w.at_academy ? '' : 'disabled'}>${r.out_at ? '퇴근 다시 찍기' : '퇴근하기'}</button>`}
      </div>${w.at_academy ? `<div class="small green-t mt-s">✓ ${h(w.place)} 인터넷에 연결돼 있어요</div>` : '<div class="small red-t mt-s">학원 와이파이(인터넷)에 연결된 PC·휴대폰에서만 누를 수 있어요</div>'}</div>`;
    const punch = async (kind) => { try { const x = await api('POST', `/api/work/${kind}`); toast(kind === 'in' ? `${hm(x.in_at)} 출근했어요${x.late_min > 0 ? ` (${x.late_min}분 늦음)` : ''}` : `${hm(x.out_at)} 퇴근했어요`); renderWorkCard(box, d); } catch (e) { toast(e.message); } };
    if ($('#wIn', box)) $('#wIn', box).onclick = () => punch('in');
    if ($('#wOut', box)) $('#wOut', box).onclick = () => punch('out');
  }
  async function pageWork(el, _p, query) {
    const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : todayStr().slice(0, 7);
    const [d, ipd] = await Promise.all([api('GET', `/api/work?month=${month}`), api('GET', '/api/work/ips')]);
    const reload = () => router();
    const byU = new Map(d.staff.map((u) => [u.id, d.records.filter((r) => r.user_id === u.id)]));
    const sum = (list) => ({ days: list.filter((r) => r.in_at).length, late: list.filter((r) => r.late_min > 0).length, lateMin: list.reduce((a, r) => a + (r.late_min > 0 ? r.late_min : 0), 0), miss: list.filter((r) => !r.in_at && r.first_seen).length });
    const registered = ipd.ips.some((x) => x.ip === ipd.my_ip);
    el.innerHTML = `
      <div class="page-head"><div><h1>🏫 학원 접속 기록</h1><p>선생님이 <b>학원 인터넷으로 올인원을 처음 연 시각</b>이 날마다 남아요. 원장님만 볼 수 있어요. (출근 버튼은 지금 선생님 화면에 보이지 않아요)</p></div>
        <div class="row"><input type="month" id="wmon" value="${h(month)}" style="width:auto"></div></div>
      <div class="card ${ipd.ips.length ? '' : 'mk-sec todo'}">
        <h2>🌐 학원 인터넷 등록 ${ipd.ips.length ? '' : '<span class="chip red">먼저 해 주세요</span>'}</h2>
        <div class="small muted">학원에 있는 PC에서 이 화면을 열고 <b>[지금 이 인터넷 등록]</b>을 누르세요. 교실마다 인터넷(공유기)이 다르면 교실마다 한 번씩 등록해요.</div>
        <div class="row mt-s" style="gap:8px"><span>지금 이 기기의 인터넷 주소: <b>${h(ipd.my_ip || '알 수 없음')}</b></span>${registered ? '<span class="chip green">등록됨 ✓</span>' : `<input type="text" id="ipLabel" placeholder="이름 (예: 1관 교실)" style="width:160px"><button class="btn primary" id="ipAdd">지금 이 인터넷 등록</button>`}</div>
        ${ipd.ips.length ? `<div class="chips mt-s">${ipd.ips.map((x, i) => `<span class="chip">${h(x.label || '학원')} · ${h(x.ip)} <button class="btn sm danger-ghost" data-ipdel="${i}" style="padding:0 6px">✕</button></span>`).join('')}</div>` : ''}
      </div>
      ${d.staff.map((u) => { const list = byU.get(u.id); const S = sum(list); return `<div class="card mt">
        <div class="row"><h2 style="margin:0">${withAvatar(u.id, u.photo_v, u.name, 26)}</h2><span class="space"></span><span class="chip">학원 접속 ${list.filter((r) => r.first_seen).length}일</span></div>
        ${list.length ? `<div class="table-wrap mt-s"><table class="list"><thead><tr><th>날짜</th><th>학원 첫 접속</th><th>참고 메모</th></tr></thead><tbody>${list.map((r) => `<tr>
          <td style="white-space:nowrap">${prettyDate(r.date)}</td><td><b>${hm(r.first_seen) || '-'}</b></td>
          <td><input type="text" value="${h(r.memo || '')}" data-wmemo="${r.id}" placeholder="예: 병원 들렀다 옴 (원장 확인)" style="min-width:180px"></td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted mt-s">이 달 기록이 없어요</div>'}
      </div>`; }).join('')}`;
    $('#wmon').onchange = (e) => (location.hash = `#/work?month=${e.target.value}`);
    const saveIps = async (ips) => { await api('PUT', '/api/work/ips', { ips }); toast('저장했어요'); reload(); };
    if ($('#ipAdd')) $('#ipAdd').onclick = () => saveIps([...ipd.ips, { ip: ipd.my_ip, label: $('#ipLabel').value.trim() || `교실 ${ipd.ips.length + 1}` }]);
    $$('[data-ipdel]', el).forEach((b) => (b.onclick = () => { if (confirm('이 인터넷 등록을 지울까요?')) saveIps(ipd.ips.filter((_, i) => i !== Number(b.dataset.ipdel))); }));
    $$('[data-wstd]', el).forEach((inp) => (inp.onchange = async () => { await api('PUT', `/api/users/${inp.dataset.wstd}/work-start`, { work_start: inp.value }); toast('기준 시각을 저장했어요'); }));
    $$('[data-wmemo]', el).forEach((inp) => (inp.onchange = async () => { await api('PATCH', `/api/work/${inp.dataset.wmemo}`, { memo: inp.value }); toast('메모를 저장했어요'); }));
  }

  // ───────── 보강 수업 ─────────
  const mkSeg = (name, opts, val) => `<div class="seg sm" data-mseg="${name}">${opts.map((v) => `<button type="button" data-v="${v}" class="${val === v ? 'on' : ''}">${v}</button>`).join('')}</div>`;
  function wireSeg(root) {
    $$('[data-mseg]', root).forEach((g) => $$('button', g).forEach((b) => (b.onclick = () => { const on = b.classList.contains('on'); $$('button', g).forEach((x) => x.classList.remove('on')); if (!on) b.classList.add('on'); })));
  }
  const segVal = (g) => { const b = g && $('button.on', g); return b ? b.dataset.v : ''; };
  const slotTimes = (from = '08:00', to = '21:00') => { const out = []; for (let m = +from.slice(0, 2) * 60 + +from.slice(3); m <= +to.slice(0, 2) * 60 + +to.slice(3); m += 30) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); return out; };
  const addDay = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

  // 문자 보내기 부분 (등록할 때·나중에 보낼 때 같이 써요)
  function mkSmsHtml(o, title = '📨 안내 문자') {
    const quiet = o.now.time >= o.quiet.start || o.now.time < o.quiet.end;
    const rDate = o.now.time >= o.quiet.start ? addDay(o.now.date, 1) : o.now.date;
    return `<div class="mk-sms mt">
      <div class="row"><b>${title}</b><span class="space"></span>${o.send_mode === 'real' ? '' : '<span class="chip orange">미리보기 모드 · 실제로는 안 나가요</span>'}</div>
      <div class="row mt-s" style="gap:14px">
        <label class="inline-check"><input type="checkbox" name="n_owner" ${o.owner_phone ? 'checked' : 'disabled'}> 원장님${o.owner_phone ? '' : ' <span class="small muted">(번호 없음)</span>'}</label>
        <label class="inline-check"><input type="checkbox" name="n_student" checked> 학생</label>
        <label class="inline-check"><input type="checkbox" name="n_parent" checked> 학부모</label></div>
      ${quiet ? `<div class="banner warn mt-s">🌙 지금은 늦은 시간(${o.quiet.start}~${o.quiet.end})이에요. 문자는 <b>예약</b>해서 보내는 걸 권해요.</div>` : ''}
      <div class="row mt-s" style="gap:14px">
        <label class="inline-check"><input type="radio" name="send" value="now" ${quiet ? '' : 'checked'}> 지금 보내기</label>
        <label class="inline-check"><input type="radio" name="send" value="later" ${quiet ? 'checked' : ''}> 예약해서 보내기</label>
        <label class="inline-check"><input type="radio" name="send" value="none"> 문자 안 보내기</label></div>
      <div class="row mt-s mk-later" style="gap:6px;${quiet ? '' : 'display:none'}"><input type="date" name="s_date" value="${rDate}" min="${o.now.date}" style="width:auto"><select name="s_time" style="width:auto">${slotTimes().map((t) => `<option ${t === '09:00' ? 'selected' : ''}>${t}</option>`).join('')}</select><span class="small muted">에 보내요</span></div>
    </div>`;
  }
  // previewFn(formData) → { path, body } : 바뀔 때마다 실제로 나갈 문자를 아래에 보여 줘요
  function mkSmsWire(form, previewFn) {
    const upd = () => { const v = (form.querySelector('[name=send]:checked') || {}).value; $('.mk-later', form).style.display = v === 'later' ? '' : 'none'; };
    $$('[name=send]', form).forEach((x) => x.addEventListener('change', upd));
    if (!previewFn) return;
    const box = document.createElement('div');
    box.className = 'mk-pv';
    $('.mk-sms', form).appendChild(box);
    let tm = null, seq = 0;
    const draw = async () => {
      const d = Object.fromEntries(new FormData(form));
      if (d.send === 'none' || (!d.n_owner && !d.n_student && !d.n_parent)) { box.innerHTML = '<div class="small muted">보낼 문자가 없어요</div>'; return; }
      const req = previewFn(d);
      if (!req) { box.innerHTML = '<div class="small muted">👀 날짜·시간·학생·사유를 넣으면 여기서 문자 내용을 미리 볼 수 있어요</div>'; return; }
      const my = ++seq;
      box.innerHTML = '<div class="small muted">문자 미리 보는 중…</div>';
      try {
        const pv = await api('POST', req.path, { ...req.body, ...mkSmsBody(d), dry_run: true });
        if (my !== seq) return;
        const msgs = pv.messages || [];
        if (!msgs.length) { box.innerHTML = '<div class="small muted">보낼 수 있는 번호가 없어요</div>'; return; }
        const groups = new Map();
        for (const m of msgs) { const k = m.student_name ? 'stu' : 'owner'; if (!groups.has(k)) groups.set(k, { m, names: new Set(), n: 0 }); const g = groups.get(k); if (m.student_name) g.names.add(m.student_name); g.n++; }
        const when = d.send === 'later' ? `⏰ ${d.s_date.slice(5).replace('-', '/')} ${d.s_time}에 예약` : '지금 바로';
        box.innerHTML = `<div class="row small mt-s"><b>👀 이렇게 가요</b><span class="muted">· 모두 ${msgs.filter((m) => m.to).length}건 · ${when}</span></div>${[...groups.entries()].map(([k, g]) => `<div class="mk-pv-item"><div class="small muted">${k === 'owner' ? '원장님께' : `학생·학부모님께 (${[...g.names].slice(0, 3).join(', ')}${g.names.size > 3 ? ` 외 ${g.names.size - 3}명` : ''} · ${g.n}건)`}${k === 'stu' && g.names.size > 1 ? ' — 이름만 바뀌어요' : ''}</div><div class="sms-bubble">${h(g.m.text)}</div></div>`).join('')}`;
      } catch (e) { if (my === seq) box.innerHTML = `<div class="small muted">👀 ${h(e.message)}</div>`; }
    };
    const later = () => { clearTimeout(tm); tm = setTimeout(draw, 350); };
    form.addEventListener('change', later);
    form.addEventListener('input', later);
    form.addEventListener('mk-students', later);
    draw();
  }
  function mkSmsBody(d) {
    if (d.send === 'none') return { notify: {} };
    return { notify: { owner: !!d.n_owner, student: !!d.n_student, parent: !!d.n_parent }, send: d.send, send_at: d.send === 'later' ? `${d.s_date} ${d.s_time}` : null };
  }
  const mkSmsToast = (sm) => !sm || sm.mode === 'none' ? (sm && sm.no_phone ? '문자 보낼 번호가 없어요' : '') : sm.mode === 'later' ? ` · 문자 ${sm.count}건 ${sm.send_at.slice(5).replace('-', '/')} 예약` : ` · 문자 ${sm.sent}건 ${sm.send_mode === 'real' ? '보냄' : '(미리보기)'}${sm.failed ? `, ${sm.failed}건 실패` : ''}`;

  async function makeupModal(m, done) {
    const o = await api('GET', '/api/makeups/options');
    const own = isOwner();
    const sById = new Map(o.students.map((x) => [x.id, x]));
    let picked = new Set(m ? m.students.map((x) => x.student_id) : []);
    const extraNames = new Map(m ? m.students.map((x) => [x.student_id, x]) : []);
    modal({
      title: m ? '보강 수업 고치기' : '🔁 보강 수업 등록', submitText: m ? '저장' : '등록하기', wide: true,
      body: `
        <div class="grid g3">
          <label class="field"><span>보강 날짜</span><input type="date" name="date" value="${h(m ? m.date : o.now.date)}" required></label>
          <label class="field"><span>시작 시간</span><input type="time" name="start_time" step="600" value="${h(m ? m.start_time || '' : '')}" required></label>
          <label class="field"><span>끝 시간</span><input type="time" name="end_time" step="600" value="${h(m ? m.end_time || '' : '')}"></label>
        </div>
        <div class="grid g2 mt-s">
          <label class="field"><span>반</span><select name="course_id" ${m ? 'disabled' : ''}><option value="">반 고르기 (없으면 비워 두기)</option>${o.courses.map((c) => `<option value="${c.id}" ${m && m.course_id === c.id ? 'selected' : ''}>${h(c.name)}${own && c.teacher_name ? ` · ${h(c.teacher_name)}` : ''}</option>`).join('')}</select></label>
          ${own && !m ? `<label class="field"><span>보강하는 선생님</span><select name="teacher_id"><option value="">반 담당 선생님</option>${o.teachers.map((t) => `<option value="${t.id}">${h(t.name)}</option>`).join('')}</select></label>` : '<div></div>'}
        </div>
        <div class="field mt-s"><span>보강 들을 학생 <b id="mkCnt"></b></span>
          <div id="mkRoster" class="mk-roster"></div>
          <div class="suggest-wrap mt-s"><input type="text" id="mkFind" placeholder="🔍 다른 반 학생 이름으로 찾아 넣기"><div class="suggest" id="mkSug" hidden></div></div></div>
        <label class="field mt-s"><span>보강 사유 (선생님이 직접 적어요)</span><textarea name="reason" required placeholder="예: 11/28(금) 학교 행사로 결석해서 보충" style="min-height:70px">${h(m ? m.reason || '' : '')}</textarea></label>
        ${m ? '' : mkSmsHtml(o)}`,
      onOpen: (form) => {
        if (!m) mkSmsWire(form, (d) => {
          if (!d.date || !d.start_time || !picked.size || !String(d.reason || '').trim()) return null;
          return { path: '/api/makeups', body: { date: d.date, start_time: d.start_time, end_time: d.end_time, reason: d.reason, student_ids: [...picked], course_id: d.course_id || null, teacher_id: d.teacher_id || null } };
        });
        const sel = $('[name=course_id]', form);
        const draw = () => {
          const c = o.courses.find((x) => x.id === Number(sel.value));
          const ids = [...new Set([...(c ? c.student_ids : []), ...picked])];
          $('#mkRoster', form).innerHTML = ids.length ? ids.map((id) => { const x = sById.get(id) || extraNames.get(id) || { name: '?' }; return `<label class="mk-stu ${picked.has(id) ? 'on' : ''}"><input type="checkbox" value="${id}" ${picked.has(id) ? 'checked' : ''}> <b>${h(x.name)}</b> <span class="small muted">${h(x.grade || '')}</span></label>`; }).join('') : '<div class="small muted">반을 고르면 반 학생이 나와요. 다른 반 학생은 아래에서 찾아 넣어요.</div>';
          $$('#mkRoster input', form).forEach((x) => (x.onchange = () => { const id = Number(x.value); x.checked ? picked.add(id) : picked.delete(id); x.closest('.mk-stu').classList.toggle('on', x.checked); cnt(); form.dispatchEvent(new Event('mk-students')); }));
          cnt();
        };
        const cnt = () => ($('#mkCnt', form).textContent = picked.size ? `${picked.size}명` : '');
        sel.onchange = draw;
        const find = $('#mkFind', form), sug = $('#mkSug', form);
        find.oninput = () => {
          const k = find.value.trim();
          const list = k ? o.students.filter((x) => x.name.includes(k)).slice(0, 8) : [];
          sug.hidden = !list.length;
          sug.innerHTML = list.map((x) => `<button type="button" class="sug" data-id="${x.id}"><b>${h(x.name)}</b> <span class="small muted">${h(x.school || '')} ${h(x.grade || '')}</span></button>`).join('');
          $$('[data-id]', sug).forEach((b) => (b.onclick = () => { picked.add(Number(b.dataset.id)); find.value = ''; sug.hidden = true; draw(); form.dispatchEvent(new Event('mk-students')); }));
        };
        draw();
      },
      onSubmit: async (d) => {
        if (!picked.size) throw new Error('보강 들을 학생을 골라 주세요');
        const body = { date: d.date, start_time: d.start_time, end_time: d.end_time, reason: d.reason, student_ids: [...picked] };
        if (m) { await api('PUT', `/api/makeups/${m.id}`, body); toast('고쳤어요'); return done(); }
        const full = { ...body, course_id: d.course_id || null, teacher_id: d.teacher_id || null, ...mkSmsBody(d) };
        const r = await api('POST', '/api/makeups', full);
        toast(`보강을 등록했어요${mkSmsToast(r.sms)}`);
        done();
      },
    });
  }

  function makeupLogModal(m, done) {
    modal({
      title: `✍️ 보강 일지 · ${m.when}`, submitText: '일지 저장', wide: true,
      body: `<div class="small muted">${h(m.course_name || '반 없음')} · ${h(m.teacher_name || '')} · 사유: ${h(m.reason || '')}</div>
        <label class="field mt"><span>📘 보강 수업 내용</span><textarea name="content" required placeholder="오늘 보강에서 한 내용 (교재·단원·쪽수 등)" style="min-height:90px">${h(m.content || '')}</textarea></label>
        <div class="field mt"><span>👥 학생별 출석 · 성취도 · 메모</span>
          ${m.students.map((x) => `<div class="mk-row" data-sid="${x.student_id}"><b class="mk-name">${h(x.name)}</b>${mkSeg('attend', ['출석', '지각', '결석'], x.attend || (m.status === '완료' ? '' : '출석'))}${mkSeg('achieve', ['상', '중', '하'], x.achieve || '')}<input type="text" class="mk-note" placeholder="이 학생 메모 (학생 명부에 쌓여요)" value="${h(x.note || '')}"></div>`).join('')}</div>
        <label class="field mt"><span>반 전체 메모 (선택)</span><input type="text" name="class_note" value="${h(m.class_note || '')}" placeholder="예: 집중 잘함"></label>`,
      onOpen: (form) => wireSeg(form),
      onSubmit: async (d, form) => {
        const notes = $$('.mk-row', form).map((r) => ({ student_id: Number(r.dataset.sid), attend: segVal($('[data-mseg=attend]', r)), achieve: segVal($('[data-mseg=achieve]', r)), note: $('.mk-note', r).value }));
        await api('PUT', `/api/makeups/${m.id}/log`, { content: d.content, class_note: d.class_note, notes });
        toast('보강 일지를 저장했어요. 학생 명부에도 쌓였어요'); done();
      },
    });
  }

  async function pageMakeup(el) {
    const d = await api('GET', '/api/makeups');
    const reload = () => router();
    const qLabel = (x) => x.status === '대기' ? `⏰ ${x.send_at.slice(5).replace('-', '/')} 예약 (${x.count}건)` : x.status === '발송' ? `📨 예약 문자 보냄 (${x.count}건)` : x.status === '취소' ? '예약 취소함' : x.status;
    const item = (m, kind) => `<div class="mk-item ${kind}">
        <div class="mk-when"><b>${h(m.date.slice(5).replace('-', '/'))}</b><span>(${'일월화수목금토'[new Date(`${m.date}T00:00:00Z`).getUTCDay()]})</span><small>${h(m.start_time || '')}${m.end_time ? `~${h(m.end_time)}` : ''}</small></div>
        <div style="flex:1;min-width:0">
          <div class="row" style="gap:6px"><b>${h(m.course_name || '반 없음')}</b>${m.subject ? `<span class="chip">${h(m.subject)}</span>` : ''}${withAvatar(m.teacher_id, m.teacher_photo_v, m.teacher_name || '-', 20)}</div>
          <div class="mk-stus">${m.students.map((x) => `<a href="#/students/${x.student_id}" class="chip ${x.attend === '결석' ? 'red' : ''}">${h(x.name)}${x.achieve ? ` <span class="ach-dot ach-${h(x.achieve)}">${h(x.achieve)}</span>` : ''}${x.attend && x.attend !== '출석' ? ` ${h(x.attend)}` : ''}</a>`).join('')}</div>
          <div class="small mt-s"><span class="muted">사유</span> ${h(m.reason || '')}</div>
          ${m.content ? `<div class="small mt-s"><span class="muted">📘 수업</span> ${h(m.content)}</div>` : ''}
          <div class="small muted mt-s">${m.sms_sent ? `📨 문자 ${m.sms_sent}건 보냄` : ''} ${m.queue.map((x) => `<span>${qLabel(x)}${x.status === '대기' ? ` <button class="btn sm danger-ghost" data-qcancel="${x.id}">예약 취소</button>` : ''}</span>`).join(' ')}</div>
        </div>
        <div class="mk-acts">
          ${kind === 'todo' ? `<button class="btn sm primary" data-mlog="${m.id}">✍️ 일지 쓰기</button>` : kind === 'done' ? `<button class="btn sm" data-mlog="${m.id}">일지 고치기</button>` : `<button class="btn sm primary" data-mlog="${m.id}">✍️ 일지 쓰기</button>`}
          ${kind !== 'done' ? `<button class="btn sm" data-medit="${m.id}">고치기</button><button class="btn sm" data-msms="${m.id}">📨 문자</button>` : ''}
          <button class="btn sm danger-ghost" data-mdel="${m.id}">삭제</button>
        </div></div>`;
    el.innerHTML = `
      <div class="page-head"><div><h1>🔁 보강 수업</h1><p>보강을 등록하면 원장님·학생·학부모에게 안내 문자가 가요. 보강이 끝나면 일지를 쓰세요. 학생별 기록은 학생 명부에 쌓여요.</p></div>
        <div class="row"><button class="btn primary" id="mkAdd">＋ 보강 등록</button></div></div>
      ${d.todo.length ? `<div class="card mk-sec todo"><h2>✍️ 일지 쓸 보강 <span class="chip red">${d.todo.length}</span></h2><div class="small muted">보강 시간이 지났는데 아직 일지를 안 썼어요.</div>${d.todo.map((m) => item(m, 'todo')).join('')}</div>` : ''}
      <div class="card mk-sec mt"><h2>📅 다가오는 보강 <span class="chip">${d.upcoming.length}</span></h2>${d.upcoming.map((m) => item(m, 'up')).join('') || '<div class="empty">예정된 보강이 없어요</div>'}</div>
      <div class="card mk-sec mt"><h2>✅ 끝난 보강 <span class="small muted">최근 60일</span></h2>${d.done.map((m) => item(m, 'done')).join('') || '<div class="empty">아직 끝난 보강이 없어요</div>'}</div>`;
    const all = [...d.todo, ...d.upcoming, ...d.done];
    const find = (id) => all.find((x) => x.id === Number(id));
    $('#mkAdd').onclick = () => makeupModal(null, reload);
    $$('[data-mlog]', el).forEach((b) => (b.onclick = () => makeupLogModal(find(b.dataset.mlog), reload)));
    $$('[data-medit]', el).forEach((b) => (b.onclick = () => makeupModal(find(b.dataset.medit), reload)));
    $$('[data-qcancel]', el).forEach((b) => (b.onclick = async () => { if (!confirm('예약한 문자를 취소할까요?')) return; await api('DELETE', `/api/sms-queue/${b.dataset.qcancel}`); toast('예약을 취소했어요'); reload(); }));
    $$('[data-msms]', el).forEach((b) => (b.onclick = async () => {
      const m = find(b.dataset.msms);
      const o = await api('GET', '/api/makeups/options');
      modal({ title: `📨 보강 안내 문자 · ${m.when}`, submitText: '보내기', body: `<div class="small muted">${h(m.course_name || '')} · ${m.students.map((x) => h(x.name)).join(', ')}</div>${mkSmsHtml(o, '받는 사람')}`,
        onOpen: (form) => mkSmsWire(form, () => ({ path: `/api/makeups/${m.id}/notify`, body: {} })),
        onSubmit: async (dd) => { const r = await api('POST', `/api/makeups/${m.id}/notify`, mkSmsBody(dd)); toast(mkSmsToast(r.sms).replace(/^ · /, '') || '보낼 문자가 없어요'); reload(); } });
    }));
    $$('[data-mdel]', el).forEach((b) => (b.onclick = () => {
      const m = find(b.dataset.mdel);
      modal({ title: '보강 수업 삭제', submitText: '삭제', body: `<p><b>${h(m.when)} ${h(m.course_name || '')}</b> 보강을 지울까요? 쓴 일지와 학생 명부 기록도 함께 지워져요.${m.queue.some((x) => x.status === '대기') ? '<br>예약해 둔 문자는 자동으로 취소돼요.' : ''}</p>
        ${m.sms_sent && m.status !== '완료' ? '<label class="inline-check"><input type="checkbox" name="notice" checked> 이미 안내 문자를 받은 학생·학부모에게 <b>취소 문자</b> 보내기</label>' : ''}`,
        onSubmit: async (dd) => { const r = await api('DELETE', `/api/makeups/${m.id}`, { notice: !!dd.notice }); toast(`지웠어요${r.cancel_sent ? ` · 취소 문자 ${r.cancel_sent}건` : ''}`); reload(); } });
    }));
  }

  // ───────── LEDDI 과제 (온라인 과제 체크) ─────────
  const OMARK = (v, extra = '') => `<span class="om om-${v === '○' ? 'o' : v === '△' ? 'p' : v === '×' ? 'x' : 'n'}" ${extra}>${v || '·'}</span>`;
  const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');
  async function onlineTaskModal(d, t, done, riyMode = false) {
    const assigned = new Set(t && t.student_ids ? t.student_ids : d.students.map((x) => x.id));
    const riy = riyMode || !!(t && t.riy_book_id);
    const books = riy ? (await api('GET', '/api/riy/books')).books : [];
    const cur = t && t.riy_book_id ? books.find((b) => b.id === t.riy_book_id) : null;
    modal({
      title: t ? (riy ? 'Read It Yourself 숙제 고치기' : 'LEDDI 과제 고치기') : riy ? '📚 Read It Yourself 주간 숙제 내기' : '💻 LEDDI 과제 내기', submitText: t ? '저장' : '숙제 내기',
      body: `${riy ? `<div class="field"><span>레벨</span><div class="seg" id="rLv">${[1, 2, 3, 4].map((n) => `<button type="button" data-v="${n}" class="${(cur ? cur.level : 1) === n ? 'on' : ''}">Level ${n}</button>`).join('')}</div></div>
          <label class="field mt-s"><span>교재 ${isOwner() ? '<a class="small" href="#/riy" target="_blank">교재·링크 관리 ↗</a>' : ''}</span><select name="riy_book_id" id="rBook" required></select></label>
          <div class="row mt-s small" id="rLinks"></div>
          <input type="hidden" name="title" value="${h(t ? t.title : '')}">`
        : `<label class="field"><span>과제 이름</span><input type="text" name="title" required value="${h(t ? t.title : '')}" placeholder="예: Unit 3 Reading + Quiz"></label>`}
        <div class="grid g2 mt-s"><label class="field"><span>낸 날</span><input type="date" name="assigned_date" value="${h(t ? t.assigned_date : d.today)}" required></label>
          <label class="field"><span>마감일</span><input type="date" name="due_date" value="${h(t ? t.due_date || '' : addDay(d.today, 6))}"></label></div>
        <label class="field mt-s"><span>메모 (선택)</span><input type="text" name="memo" value="${h(t ? t.memo || '' : '')}" placeholder="예: 녹음 과제 포함"></label>
        <div class="field mt-s"><span>대상 학생 <button type="button" class="btn sm" id="otAll">모두</button></span><div class="mk-roster">${d.students.map((x) => `<label class="mk-stu ${assigned.has(x.id) ? 'on' : ''}"><input type="checkbox" name="sid" value="${x.id}" ${assigned.has(x.id) ? 'checked' : ''}> <b>${h(x.name)}</b></label>`).join('')}</div></div>`,
      foot: t ? '<button type="button" class="btn danger-ghost" id="otDel">과제 지우기</button>' : '',
      onOpen: (form, close) => {
        if (riy) {
          let lv = cur ? cur.level : 1;
          const fill = () => {
            const list = books.filter((b) => b.level === lv);
            $('#rBook', form).innerHTML = list.length ? list.map((b) => `<option value="${b.id}" ${cur && cur.id === b.id ? 'selected' : ''}>${h(b.title)}</option>`).join('') : '<option value="">이 레벨에 교재가 없어요 — 교재 관리에서 넣어 주세요</option>';
            links();
          };
          const links = () => { const b = books.find((x) => x.id === Number($('#rBook', form).value)); $('#rLinks', form).innerHTML = b ? `${riyCover(b, 64, 'big')} ${linkBtn(b.anim_url, '🎬 애니메이션')} ${linkBtn(b.audio_url, '🎧 음원')} ${linkBtn(b.vocab_url, '📖 어휘')} <span class="muted">${!b.anim_url || !b.audio_url ? '링크가 비어 있는 버튼은 학생에게 안 보여요' : '학생 새솔 노트에 이 버튼과 🎙 녹음하기가 나와요'}</span>` : ''; if (b && !t) $('[name=title]', form).value = ''; };
          $$('#rLv button', form).forEach((bt) => (bt.onclick = () => { $$('#rLv button', form).forEach((x) => x.classList.toggle('on', x === bt)); lv = Number(bt.dataset.v); fill(); }));
          $('#rBook', form).onchange = links;
          fill();
        }
        $$('[name=sid]', form).forEach((x) => (x.onchange = () => x.closest('.mk-stu').classList.toggle('on', x.checked)));
        $('#otAll', form).onclick = () => $$('[name=sid]', form).forEach((x) => { x.checked = true; x.closest('.mk-stu').classList.add('on'); });
        if (t) $('#otDel', form).onclick = async () => { if (!confirm(`"${t.title}" 과제와 체크 기록을 지울까요?`)) return; await api('DELETE', `/api/online/tasks/${t.id}`); toast('지웠어요'); close(); done(); };
      },
      onSubmit: async (v, form) => {
        const ids = $$('[name=sid]:checked', form).map((x) => Number(x.value));
        if (!ids.length) throw new Error('대상 학생을 골라 주세요');
        const body = { title: v.title, assigned_date: v.assigned_date, due_date: v.due_date, memo: v.memo, student_ids: ids.length === d.students.length ? [] : ids };
        if (riy) {
          if (!Number(v.riy_book_id)) throw new Error('교재를 골라 주세요');
          body.riy_book_id = Number(v.riy_book_id);
          if (t && t.riy_book_id !== body.riy_book_id) body.title = '';
          if (t && !body.title) { const b = books.find((x) => x.id === body.riy_book_id); body.title = `Read It Yourself L${b.level} · ${b.title}`; }
        }
        if (t) await api('PUT', `/api/online/tasks/${t.id}`, body); else await api('POST', '/api/online/tasks', { ...body, course_id: d.course.id });
        toast(t ? '고쳤어요' : '과제를 냈어요'); done();
      },
    });
  }
  function onlineCheckModal(d, t, done, focusSid) {
    const who = d.students.filter((x) => !t.student_ids || t.student_ids.includes(x.id));
    const ck = new Map(d.checks.filter((c) => c.task_id === t.id).map((c) => [c.student_id, c]));
    const rec = new Map((d.recordings || []).filter((r) => r.task_id === t.id).map((r) => [r.student_id, r]));
    const player = (x) => { const r = rec.get(x.id); return t.riy_book_id ? (r ? `<div class="oc-rec"><audio controls preload="none" src="/api/recordings/${r.id}/audio"></audio><span class="small muted">${prettyTime(r.created_at)}${r.seconds ? ` · ${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, '0')}` : ''}</span><button type="button" class="btn sm" data-spd>1.5배</button></div>` : '<div class="oc-rec small muted">🎙 아직 녹음을 안 냈어요</div>') : ''; };
    modal({
      title: `✅ ${t.title}`, submitText: '체크 저장', wide: true,
      body: `<div class="row small muted">${md(t.assigned_date)} 냄${t.due_date ? ` · 마감 ${md(t.due_date)}` : ''}${t.memo ? ` · ${h(t.memo)}` : ''}<span class="space"></span><button type="button" class="btn sm" id="ocAll">모두 ○</button></div>
        <div class="mt">${who.map((x) => { const c = ck.get(x.id) || {}; return `<div class="mk-row oc-row ${focusSid === x.id ? 'focus' : ''}" data-sid="${x.id}"><b class="mk-name">${h(x.name)}</b>${mkSeg('st', ['○', '△', '×'], c.status || '')}<input type="number" class="oc-score" placeholder="점수" value="${c.score ?? ''}" min="0" max="1000"><input type="text" class="mk-note" placeholder="메모" value="${h(c.memo || '')}">${player(x)}</div>`; }).join('') || '<div class="empty">대상 학생이 없어요</div>'}</div>
        <div class="small muted mt">○ 다 함 · △ 일부만 · × 안 함 · 점수는 LEDDI에 나온 점수가 있으면 적어요 (선택)${t.riy_book_id ? ' · 녹음은 30일 뒤 자동으로 지워져요' : ''}</div>`,
      onOpen: (form) => {
        wireSeg(form);
        $('#ocAll', form).onclick = () => $$('[data-mseg=st]', form).forEach((g) => $$('button', g).forEach((b) => b.classList.toggle('on', b.dataset.v === '○')));
        const f = $('.oc-row.focus', form); if (f) f.scrollIntoView({ block: 'center' });
        $$('[data-spd]', form).forEach((b) => (b.onclick = () => { const a = $('audio', b.parentNode); const fast = a.playbackRate === 1; a.playbackRate = fast ? 1.5 : 1; b.textContent = fast ? '1배' : '1.5배'; b.classList.toggle('primary', fast); }));
        $$('audio', form).forEach((a) => a.addEventListener('play', () => $$('audio', form).forEach((o) => { if (o !== a) o.pause(); })));
      },
      onSubmit: async (v, form) => {
        const checks = $$('.oc-row', form).map((r) => ({ student_id: Number(r.dataset.sid), status: segVal($('[data-mseg=st]', r)), score: $('.oc-score', r).value, memo: $('.mk-note', r).value }));
        await api('PUT', `/api/online/tasks/${t.id}/checks`, { checks });
        toast('체크했어요'); done();
      },
    });
  }
  // 📅 일주일 숙제 한 번에: 날마다 그날 새솔 노트에 올라가요
  // ⏰ LEDDI 매일 자동 과제 설정
  async function leddiAutoModal(onDone) {
    const d = await api('GET', '/api/online/auto');
    const WD = ['일', '월', '화', '수', '목', '금', '토'];
    modal({
      title: '⏰ LEDDI 매일 자동 과제', wide: true, submitText: '저장',
      body: `<label class="inline-check"><input type="checkbox" name="on" ${d.on ? 'checked' : ''}> <b>매일 자동으로 과제 올리기</b></label>
        <div class="small muted">올라가는 반: ${d.courses.length ? d.courses.map((c) => `<b>${h(c.name)}</b>`).join(', ') : '(반 이름에 LEDDI·레디가 들어간 반이 아직 없어요)'}</div>
        <label class="field mt"><span>매일 올릴 과제 <span class="small muted">(한 줄에 하나 · 앞에 날짜·요일이 저절로 붙어요 예: 12/21 (월) LEDDI 오늘의 학습)</span></span><textarea name="titles" rows="3">${h(d.titles.join('\n'))}</textarea></label>
        <div class="grid2"><label class="field"><span>올라가는 시간</span><input type="time" name="time" value="${h(d.time)}"></label>
          <div class="field"><span>요일</span><div class="row" style="gap:4px">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<label class="inline-check"><input type="checkbox" data-wd="${i}" ${d.days.includes(i) ? 'checked' : ''}> ${WD[i]}</label>`).join('')}</div></div></div>
        <div class="small muted">마감은 <b>그날</b>이에요</div>
        <label class="inline-check mt-s"><input type="checkbox" name="skip_manual" ${d.skip_manual ? 'checked' : ''}> 선생님이 그날 과제를 직접 냈으면 자동 과제는 올리지 않기</label>
        <label class="field mt"><span>쉬는 날 <span class="small muted">(설·추석 연휴가 미리 들어 있어요 · 학원 방학도 한 줄에 하나씩 넣으면 돼요 · 다른 공휴일에는 올라가요)</span></span><textarea name="skip" rows="5" placeholder="2027-02-08">${h(d.skip.join('\n'))}</textarea></label>
        <div class="small muted">💡 LEDDI반 과제는 <b>직접 낸 과제도</b> 그날 올라가는 시간이 되어야 학생에게 보이고 알림이 가요.</div>`,
      onSubmit: async (v, f) => {
        await api('PUT', '/api/online/auto', { on: !!v.on, titles: String(v.titles || '').split('\n'), time: v.time, days: $$('[data-wd]', f).filter((x) => x.checked).map((x) => Number(x.dataset.wd)), due: v.due, skip_manual: !!v.skip_manual, skip: String(v.skip || '').split(/[\n,]/).map((x) => x.trim().replace(/[./]/g, '-')).filter(Boolean) });
        toast('저장했어요');
        onDone && onDone();
      },
    });
  }
  // 📅 숙제 미리 내기: 1주·2주·4주(한 달)치를 한 번에. 날마다 그날 오후 2시에 새솔 노트에 올라가요
  function onlineWeekModal(course, todayS, onDone) {
    const mon = (d0) => { const x = new Date(d0 + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
    const add = (d0, n) => { const x = new Date(d0 + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const md = (d0) => `${Number(d0.slice(5, 7))}/${Number(d0.slice(8))}`;
    // 토·일에 열면 다음 주를 미리 보여 줘요
    let start = ((new Date(todayS + 'T00:00:00Z').getUTCDay() + 6) % 7) >= 5 ? mon(add(todayS, 7)) : mon(todayS);
    let weeks = 1, weekend = false;
    const keep = new Map(); // 날짜 → 적은 숙제 (주를 넘겨도 남아요)
    const akFiles = new Map(); // 날짜 → 답지 파일
    const isAiDefault = /연산/.test(course.name || '');
    const WD = ['월', '화', '수', '목', '금', '토', '일'];
    const dates = () => { const out = []; for (let w = 0; w < weeks; w++) for (let i = 0; i < 7; i++) if (weekend || i < 5) out.push({ dt: add(start, w * 7 + i), i, w }); return out; };
    const rows = () => dates().map(({ dt, i, w }) => `${i === 0 && weeks > 1 ? `<div class="small muted mt-s"><b>${w + 1}주차</b></div>` : ''}<div class="ow-row ${i >= 5 ? 'we' : ''} ${dt < todayS ? 'past' : ''}"><div class="ow-day"><b>${WD[i]}</b><span class="small muted">${md(dt)}</span></div><textarea data-owd="${dt}" rows="${weeks > 1 ? 1 : 2}" placeholder="${i >= 5 ? '주말 숙제가 없으면 비워 두세요' : '한 줄에 숙제 하나 (예: 기적의 계산법 3권 1일차)'}">${h(keep.get(dt) || '')}</textarea>
      <label class="btn sm ow-ak" title="이 날 숙제 답지 (사진·PDF)">📎${akFiles.get(dt) ? ` ${akFiles.get(dt).length}` : ''}<input type="file" accept="image/*,application/pdf" multiple hidden data-owak="${dt}"></label></div>`).join('');
    modal({
      title: `📅 ${course.name} 숙제 미리 내기`, wide: true, submitText: '숙제 내기',
      body: `<div class="row"><div class="seg sm" id="owWeeks">${[[1, '1주'], [2, '2주'], [4, '4주 (한 달)']].map(([n, t]) => `<button type="button" data-w="${n}" class="${n === 1 ? 'on' : ''}">${t}</button>`).join('')}</div>
          <button type="button" class="btn sm" id="owPrev">◀</button><b id="owRange"></b><button type="button" class="btn sm" id="owNext">▶</button>
          <label class="inline-check small"><input type="checkbox" id="owWe"> 토·일도</label></div>
        <details class="mt-s ow-fill"><summary class="small"><b>🔢 차례로 채우기</b> <span class="muted">(예: 기적의 계산법 3권 1일차, 2일차, 3일차… 평일마다 자동으로)</span></summary>
          <div class="row mt-s" style="flex-wrap:wrap;gap:6px"><input type="text" id="owFp" placeholder="앞 글자 (예: 기적의 계산법 3권)" style="max-width:220px">
            <input type="number" id="owFs" value="1" min="0" style="width:70px" title="시작 번호"><span class="small">부터 하루</span><input type="number" id="owFn" value="1" min="1" style="width:56px" title="하루 분량"><span class="small">개씩</span>
            <input type="text" id="owFu" value="일차" style="width:70px" title="단위 (일차·쪽·회)"><button type="button" class="btn sm" id="owFill">채우기</button></div>
          <div class="small muted mt-s">하루 2쪽씩이면: 앞 글자 "기탄 C단계", 시작 1, 하루 2, 단위 "쪽" → 1~2쪽, 3~4쪽… · 빈 칸에만 채워요</div></details>
        <div class="small muted mt-s">미리 내 두어도 <b>그날 오후 2시</b>에 새솔 노트에 올라가고 알림이 가요 · 한 줄 = 숙제 한 건 · 📎 = 그날 답지 (AI 채점용)</div>
        <div id="owRows" class="mt-s ow-rows"></div>
        <div class="row mt-s"><span class="small muted">마감</span><div class="seg sm" id="owDue"><button type="button" data-v="same" class="on">그날까지</button><button type="button" data-v="next">다음 날까지</button></div>
          <span class="space"></span><label class="inline-check"><input type="checkbox" id="owAi" ${isAiDefault ? 'checked' : ''}> 🤖 학생 사진 AI 채점</label></div>`,
      onOpen: (f) => {
        const save = () => $$('[data-owd]', f).forEach((t) => keep.set(t.dataset.owd, t.value));
        const draw = () => {
          $('#owRows', f).innerHTML = rows();
          $('#owRange', f).textContent = `${md(start)} ~ ${md(add(start, weeks * 7 - 1))}`;
          $$('[data-owak]', f).forEach((inp) => (inp.onchange = (e) => { save(); const a = akFiles.get(inp.dataset.owak) || []; a.push(...e.target.files); akFiles.set(inp.dataset.owak, a); draw(); }));
        };
        draw();
        $$('#owWeeks button', f).forEach((b) => (b.onclick = () => { save(); $$('#owWeeks button', f).forEach((x) => x.classList.remove('on')); b.classList.add('on'); weeks = Number(b.dataset.w); draw(); }));
        $('#owPrev', f).onclick = () => { save(); start = add(start, -7 * weeks); draw(); };
        $('#owNext', f).onclick = () => { save(); start = add(start, 7 * weeks); draw(); };
        $('#owWe', f).onchange = (e) => { save(); weekend = e.target.checked; draw(); };
        $('#owFill', f).onclick = () => {
          const pre = $('#owFp', f).value.trim(), unit = $('#owFu', f).value.trim(), per = Math.max(1, Number($('#owFn', f).value) || 1);
          let n = Number($('#owFs', f).value) || 0, cnt = 0;
          if (!pre && !unit) return toast('앞 글자나 단위를 적어 주세요');
          $$('[data-owd]', f).forEach((t) => {
            const i = (new Date(t.dataset.owd + 'T00:00:00Z').getUTCDay() + 6) % 7;
            if (i >= 5 || t.value.trim() || t.dataset.owd < todayS) return;
            t.value = `${pre}${pre ? ' ' : ''}${per > 1 ? `${n}~${n + per - 1}` : n}${unit}`; n += per; cnt++;
          });
          save(); toast(cnt ? `${cnt}일을 채웠어요` : '채울 빈 칸이 없어요');
        };
        $$('#owDue button', f).forEach((b) => (b.onclick = () => { $$('#owDue button', f).forEach((x) => x.classList.remove('on')); b.classList.add('on'); }));
      },
      onSubmit: async (v, f) => {
        $$('[data-owd]', f).forEach((t) => keep.set(t.dataset.owd, t.value));
        const days = [...keep.entries()].map(([date, txt]) => ({ date, titles: String(txt || '').split('\n').map((x) => x.trim()).filter(Boolean) })).filter((d2) => d2.titles.length).sort((a, b) => a.date.localeCompare(b.date));
        if (!days.length) throw new Error('숙제를 하나 이상 적어 주세요');
        const ai = $('#owAi', f).checked;
        const r = await api('POST', '/api/online/tasks/week', { course_id: course.id, days, due: ($('#owDue button.on', f) || {}).dataset?.v || 'same', ai });
        // 답지는 그날 낸 숙제 모두에 붙여요
        let akN = 0;
        for (const [dt, files] of akFiles.entries()) {
          const ids = (r.ids || []).filter((x) => x.date === dt).map((x) => x.id);
          if (!ids.length || !files.length) continue;
          const data = []; for (const x of files) data.push({ data: await fileToData(x) });
          for (const id of ids) { await api('POST', `/api/online/tasks/${id}/answer-key`, { files: data }); akN++; }
        }
        toast(`숙제 ${r.count}건을 냈어요${akN ? ` · 답지 ${akN}건` : ''} · 날마다 그날 오후 2시에 새솔 노트에 올라가요`);
        onDone && onDone();
      },
    });
  }
  // 📎 과제 답지: 사진·PDF를 올려 두면 학생 숙제 사진을 AI가 이 답지로 채점해요
  async function answerKeyModal(t, onDone) {
    const d = await api('GET', `/api/online/tasks/${t.id}/answer-key`);
    let files = [];
    modal({
      title: `📎 답지 · ${t.title}`, wide: true, submitText: '답지 저장',
      body: `<div class="small muted">교재 답지 쪽을 찍어 올려 주세요 (사진·PDF, ${10}장까지). 답지가 없으면 AI가 문제를 직접 풀어서 채점해요.</div>
        ${d.items.length ? `<div class="ak-thumbs mt-s">${d.items.map((x) => x.mime === 'application/pdf' ? `<a class="btn sm" href="/api/online/tasks/${t.id}/answer-key/${x.n}" target="_blank">📄 PDF ${x.n + 1}</a>` : `<a href="/api/online/tasks/${t.id}/answer-key/${x.n}" target="_blank"><img src="/api/online/tasks/${t.id}/answer-key/${x.n}?t=${Date.now()}" alt="답지" style="height:90px;border-radius:6px;border:1px solid var(--line)"></a>`).join(' ')}</div>
          <div class="row mt-s"><label class="inline-check"><input type="checkbox" name="replace"> 있던 답지를 지우고 새로 올리기</label><span class="space"></span><button type="button" class="btn sm" id="akDel">🗑 답지 지우기</button></div>` : ''}
        <label class="btn mt-s" style="cursor:pointer">📷 답지 사진·PDF 고르기<input type="file" id="akFiles" accept="image/*,application/pdf" multiple hidden></label>
        <div id="akList" class="small mt-s"></div>
        <label class="inline-check mt"><input type="checkbox" name="ai" ${d.ai_on ? 'checked' : ''}> 🤖 이 과제는 학생이 사진을 내면 AI가 채점해요</label>`,
      onOpen: (f, close) => {
        $('#akFiles', f).onchange = (e) => { files.push(...e.target.files); e.target.value = ''; $('#akList', f).textContent = files.map((x) => x.name).join(', '); };
        if ($('#akDel', f)) $('#akDel', f).onclick = async () => { if (!confirm('답지를 지울까요?')) return; await api('DELETE', `/api/online/tasks/${t.id}/answer-key`); toast('답지를 지웠어요'); close(); onDone && onDone(); };
      },
      onSubmit: async (v) => {
        const data = []; for (const x of files) data.push({ data: await fileToData(x) });
        if (data.length) await api('POST', `/api/online/tasks/${t.id}/answer-key`, { files: data, replace: !!v.replace, ai: !!v.ai });
        else await api('PUT', `/api/online/tasks/${t.id}/ai`, { on: !!v.ai });
        toast(data.length ? `답지 ${data.length}장을 올렸어요` : '저장했어요'); onDone && onDone();
      },
    });
  }
  // 🤖 AI 채점 결과 (선생님용: 학생 답·정답까지)
  function aiResultModal(x, s0, t, onMark, onRegrade) {
    const r = x.ai || {};
    const items = r.items || [];
    modal({
      title: `🤖 ${s0 ? s0.name : ''} · ${t.title}`, wide: true, submitText: '닫기',
      body: `<div class="row"><b style="font-size:20px">${r.unreadable ? '채점 불가' : `${r.correct} / ${r.total}`}</b><span class="small muted">${r.with_key ? '답지로 채점' : 'AI가 직접 풀어서 채점'} · 사진 ${r.photos || 0}장 · ${h(r.at || '')}</span><span class="space"></span>
          <button type="button" class="btn sm" data-mk="○">○ 다 함</button><button type="button" class="btn sm" data-mk="△">△ 일부</button><button type="button" class="btn sm" data-mk="×">× 안 함</button></div>
        ${r.note_teacher ? `<div class="box mt-s">👩‍🏫 ${h(r.note_teacher)}</div>` : ''}${r.note_student ? `<div class="small muted mt-s">학생에게 보인 말: ${h(r.note_student)}</div>` : ''}
        ${items.length ? `<div class="table-wrap mt-s"><table class="list"><thead><tr><th>번호</th><th>학생 답</th><th>정답</th><th>결과</th></tr></thead><tbody>${items.map((i) => `<tr style="${i.ok === false ? 'background:var(--red-bg)' : ''}"><td><b>${h(i.no)}</b></td><td>${h(i.student)}</td><td>${h(i.answer)}</td><td>${i.ok === true ? '<b class="green-t">○</b>' : i.ok === false ? '<b class="red-t">✕</b>' : '<span class="orange-t">?</span>'}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <div class="row mt-s small muted">AI 채점은 가끔 글씨를 잘못 읽어요. 사진을 눌러 한 번 확인해 주세요.<span class="space"></span><button type="button" class="btn sm" id="aiRe">🤖 다시 채점</button></div>`,
      onOpen: (f, close) => {
        $$('[data-mk]', f).forEach((b) => (b.onclick = async () => { try { await onMark(b.dataset.mk); toast(`${b.dataset.mk} 체크했어요`); close(); } catch (e) { toast(e.message); } }));
        $('#aiRe', f).onclick = async (e) => { e.target.disabled = true; e.target.textContent = '🤖 채점 중…'; try { await api('POST', `/api/hwi/${x.id}/ai`); toast('다시 채점했어요'); close(); onRegrade && onRegrade(); } catch (er) { toast(er.message); e.target.disabled = false; e.target.textContent = '🤖 다시 채점'; } };
      },
      onSubmit: () => {},
    });
  }
  // LEDDI 반 '수업 일지': 출결 없이 그날 과제만 체크해요 (학생이 낸 사진도 여기서 봐요)
  async function renderOnlineDay(box, courseId, date) {
    const d = await api('GET', `/api/online/day?course_id=${courseId}&date=${date}`);
    const ck = new Map(d.checks.map((c) => [`${c.task_id}|${c.student_id}`, c]));
    const sb = new Map(d.subs.map((x) => [`${x.task_id}|${x.student_id}`, x]));
    const isFor = (t, sid) => !t.student_ids || t.student_ids.includes(sid);
    const wk = new Map(d.week.map((w) => [w.assigned_date, w.n]));
    const mon = (() => { const x = new Date(date + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x; })();
    const days = [...Array(7)].map((_, i) => { const x = new Date(mon); x.setUTCDate(x.getUTCDate() + i); return x.toISOString().slice(0, 10); });
    box.innerHTML = `<div class="card">
      <div class="row"><h2 style="margin:0">💻 ${h(d.course.name)} · 과제 체크</h2><span class="small muted">출결 없이 과제만 체크해요</span><span class="space"></span>
        ${d.course.leddi ? '<button class="btn sm" id="odAuto">⏰ 매일 자동 과제</button>' : ''}<button class="btn sm" id="odWeek">📅 숙제 미리 내기 (1주·한 달)</button>${isOwner() ? `<a class="btn sm" href="#/online?course=${courseId}">💻 과제 전체 →</a>` : ''}</div>
      ${d.tasks.some((t) => t.ai_on) && !d.ai_ready ? '<div class="small orange-t mt-s">🤖 AI 채점을 쓰려면 원장님이 Cloudflare에 ANTHROPIC_API_KEY 를 넣어야 해요</div>' : ''}
      <div class="od-week mt-s">${days.map((dt, i) => `<a class="od-day ${dt === date ? 'on' : ''} ${dt === d.today ? 'today' : ''}" href="#/attendance?date=${dt}&course=${courseId}"><b>${'월화수목금토일'[i]}</b><span>${Number(dt.slice(5, 7))}/${Number(dt.slice(8))}</span><span class="small">${wk.get(dt) ? `숙제 ${wk.get(dt)}` : '—'}</span></a>`).join('')}</div>
      ${d.tasks.length ? `<div class="table-wrap mt"><table class="list od-tbl"><thead><tr><th>학생</th>${d.tasks.map((t) => `<th><div class="small">${h(t.title)}</div><button class="linkbtn small" data-allo="${t.id}">모두 ○</button> <button class="linkbtn small red-t" data-odel="${t.id}" title="이 과제 지우기">✕ 삭제</button>${t.ai_on ? `<div class="small"><button class="linkbtn small" data-oak="${t.id}">📎 답지${t.ak_n ? ` ${t.ak_n}장` : ' 올리기'}</button> · <button class="linkbtn small" data-oaiall="${t.id}">🤖 모두 채점</button></div>` : ''}</th>`).join('')}</tr></thead>
        <tbody>${d.students.map((s) => `<tr><td><b>${h(s.name)}</b></td>${d.tasks.map((t) => {
          if (!isFor(t, s.id)) return '<td class="oc-na"></td>';
          const c = ck.get(`${t.id}|${s.id}`), x = sb.get(`${t.id}|${s.id}`);
          return `<td><div class="seg sm od-seg" data-ot="${t.id}" data-os="${s.id}">${['○', '△', '×'].map((m) => `<button type="button" data-m="${m}" class="${c && c.status === m ? 'on' : ''}">${m}</button>`).join('')}</div>
            ${x && x.photos.length ? `<div class="od-ph">${x.photos.slice(0, 3).map((pid) => `<img src="/api/hw-photos/${pid}?t=${Date.now()}" data-odp="${pid}" data-sub="${x.id}" data-sname="${h(s.name)}" alt="숙제 사진" loading="lazy">`).join('')}${x.status ? '' : '<span class="chip orange">사진 확인</span>'}</div>${t.ai_on ? (x.ai ? `<button type="button" class="chip ${x.ai.unreadable ? 'orange' : x.ai.correct === x.ai.total ? 'green' : 'red'} od-ai" data-oai="${x.id}" title="AI 채점 결과 보기">🤖 ${x.ai.unreadable ? '채점 불가' : `${x.ai.correct}/${x.ai.total}`}</button>` : `<button type="button" class="linkbtn small od-ai" data-oaigo="${x.id}">🤖 AI 채점</button>`) : ''}` : ''}</td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div>`
        : `<div class="empty mt">${prettyDate(date)}에 낸 과제가 없어요. <b>📅 일주일 숙제 내기</b>로 미리 내 둘 수 있어요.</div>`}
    </div>`;
    const save = async (tid, list) => { await api('PUT', `/api/online/tasks/${tid}/checks`, { checks: list }); };
    $$('.od-seg', box).forEach((seg) => $$('button', seg).forEach((b) => (b.onclick = async () => {
      const on = b.classList.contains('on');
      try { await save(seg.dataset.ot, [{ student_id: Number(seg.dataset.os), status: on ? '' : b.dataset.m }]); $$('button', seg).forEach((x) => x.classList.remove('on')); if (!on) b.classList.add('on'); } catch (e) { toast(e.message); }
    })));
    $$('[data-allo]', box).forEach((b) => (b.onclick = async () => {
      const t = d.tasks.find((x) => x.id === Number(b.dataset.allo));
      const ids = d.students.filter((s) => isFor(t, s.id)).map((s) => s.id);
      try { await save(t.id, ids.map((sid) => ({ student_id: sid, status: '○' }))); toast(`${ids.length}명 ○`); renderOnlineDay(box, courseId, date); } catch (e) { toast(e.message); }
    }));
    $$('[data-odp]', box).forEach((im) => (im.onclick = () => { const x = d.subs.find((y) => y.id === Number(im.dataset.sub)); penMarkModal(Number(im.dataset.odp), { ...x, student_name: im.dataset.sname }, () => renderOnlineDay(box, courseId, date)); }));
    $('#odWeek', box).onclick = () => onlineWeekModal(d.course, d.today, () => renderOnlineDay(box, courseId, date));
    const re = () => renderOnlineDay(box, courseId, date);
    $$('[data-oak]', box).forEach((b) => (b.onclick = () => answerKeyModal(d.tasks.find((x) => x.id === Number(b.dataset.oak)), re)));
    $$('[data-oaigo]', box).forEach((b) => (b.onclick = async () => {
      b.disabled = true; b.textContent = '🤖 채점 중… (30초~1분)';
      try { await api('POST', `/api/hwi/${b.dataset.oaigo}/ai`); toast('AI 채점을 마쳤어요'); re(); } catch (e) { toast(e.message); b.disabled = false; b.textContent = '🤖 AI 채점'; }
    }));
    $$('[data-oaiall]', box).forEach((b) => (b.onclick = async () => {
      const tid = Number(b.dataset.oaiall), list = d.subs.filter((x) => x.task_id === tid && x.photos.length && !x.ai);
      if (!list.length) return toast('새로 채점할 사진이 없어요 (이미 채점했거나 아직 안 냈어요)');
      b.disabled = true; let n = 0;
      for (const x of list) { b.textContent = `🤖 채점 중 ${n + 1}/${list.length}…`; try { await api('POST', `/api/hwi/${x.id}/ai`); n++; } catch (e) { toast(e.message); break; } }
      toast(`${n}명 AI 채점을 마쳤어요`); re();
    }));
    $$('[data-oai]', box).forEach((b) => (b.onclick = () => {
      const x = d.subs.find((y) => y.id === Number(b.dataset.oai)), s0 = d.students.find((y) => y.id === x.student_id), t = d.tasks.find((y) => y.id === x.task_id);
      aiResultModal(x, s0, t, async (status) => { await save(t.id, [{ student_id: x.student_id, status, score: x.ai && x.ai.total ? Math.round((x.ai.correct / x.ai.total) * 100) : undefined }]); re(); }, re);
    }));
    $$('[data-odel]', box).forEach((b) => (b.onclick = async () => {
      const t = d.tasks.find((x) => x.id === Number(b.dataset.odel));
      if (!confirm(`"${t.title}" 과제를 지울까요?\n학생 체크와 낸 사진도 같이 지워지고, 새솔 노트에서도 사라져요.`)) return;
      try { await api('DELETE', `/api/online/tasks/${t.id}`); toast('지웠어요'); renderOnlineDay(box, courseId, date); } catch (e) { toast(e.message); }
    }));
    if ($('#odAuto', box)) $('#odAuto', box).onclick = () => leddiAutoModal(() => renderOnlineDay(box, courseId, date));
  }
  async function pageOnline(el, _p, query) {
    const d = await api('GET', `/api/online?${new URLSearchParams({ course_id: query.course || '', month: query.month || '' })}`);
    const link = (o) => `#/online?${new URLSearchParams({ course: d.course ? d.course.id : '', month: d.month, ...o })}`;
    const reload = () => router();
    if (!d.course) {
      el.innerHTML = `<div class="page-head"><div><h1>💻 LEDDI·과제반</h1><p>LEDDI·초등연산반처럼 수업 일지 없이 과제만 내는 반의 과제를 건별로 체크해요.</p></div></div><div class="card empty">과제만 내는 반이 없어요. <a href="#/courses">반 관리</a>에서 이름에 <b>LEDDI</b>·<b>연산반</b>·<b>과제반</b>이 들어간 반을 만들면 여기에 나와요.</div>`;
      return;
    }
    const ck = new Map(d.checks.map((c) => [`${c.task_id}|${c.student_id}`, c]));
    const isFor = (t, sid) => !t.student_ids || t.student_ids.includes(sid);
    const rate = (sid) => { const my = d.tasks.filter((t) => isFor(t, sid) && (ck.has(`${t.id}|${sid}`) || (t.due_date || t.assigned_date) < d.today)); const ok = my.filter((t) => (ck.get(`${t.id}|${sid}`) || {}).status === '○').length; return my.length ? Math.round((ok / my.length) * 100) : null; };
    const cell = (t, sid) => {
      if (!isFor(t, sid)) return '<td class="oc-na"></td>';
      const c = ck.get(`${t.id}|${sid}`);
      const late = !c && (t.due_date || t.assigned_date) < d.today;
      const rc = t.riy_book_id && (d.recordings || []).some((r) => r.task_id === t.id && r.student_id === sid);
      return `<td class="oc-cell" data-ot="${t.id}" data-os="${sid}" title="${h(c && c.memo ? c.memo : '')}">${c ? OMARK(c.status) : rc ? '<span class="om om-rec">🎙</span>' : late ? '<span class="om om-q">?</span>' : OMARK('')}${c && c.score != null ? `<small>${c.score}</small>` : ''}${c && c.done_late_at ? '<small class="green-t">늦게✓</small>' : ''}</td>`;
    };
    const openBy = new Map();
    for (const o of d.open) { if (!openBy.has(o.student_id)) openBy.set(o.student_id, []); openBy.get(o.student_id).push(o); }
    el.innerHTML = `
      <div class="page-head"><div><h1>💻 LEDDI 과제</h1><p>LEDDI로 낸 과제를 건별로 ○ 다 함 · △ 일부 · × 안 함으로 체크해요. 학생 명부·새솔 노트·월간 보고서에 그대로 나와요.</p></div>
        <div class="row"><input type="month" id="omon" value="${h(d.month)}" style="width:auto">${isOwner() ? '<a class="btn" href="#/riy">📚 RIY 교재·링크</a>' : ''}<button class="btn" id="otRiy">📚 Read It Yourself 숙제</button><button class="btn" id="otAuto">⏰ 매일 자동 과제</button><button class="btn" id="otWeek">📅 일주일 숙제 내기</button><button class="btn primary" id="otAdd">＋ 과제 내기</button></div></div>
      ${d.rec_ready ? '' : '<div class="banner warn">🎙 녹음 저장소(R2)가 아직 연결되지 않아서 학생이 녹음을 낼 수 없어요. 설치 안내대로 R2 버킷을 만들어 주세요.</div>'}
      ${(() => { const todo = (d.recordings || []).filter((r) => !(d.checks.find((c) => c.task_id === r.task_id && c.student_id === r.student_id))); return todo.length ? `<div class="card mk-sec"><h2>🎧 들어야 할 녹음 <span class="chip blue">${todo.length}</span></h2><div class="small muted">학생이 새솔 노트로 낸 리딩 녹음이에요. 누르면 듣고 바로 체크해요.</div><div class="row mt-s" style="gap:6px">${todo.map((r) => { const st = d.students.find((x) => x.id === r.student_id); const tk = d.tasks.find((x) => x.id === r.task_id) || d.open.find((x) => x.task_id === r.task_id); return `<button class="btn sm" data-ocheck="${r.task_id}" data-os="${r.student_id}">🎙 <b>${h(st ? st.name : '')}</b> <span class="muted">${h(tk ? (tk.riy ? tk.riy.title : tk.title) : '')}</span></button>`; }).join('')}</div></div>` : ''; })()}
      ${d.courses.length > 1 ? `<div class="tabs" style="margin-bottom:12px">${d.courses.map((c) => `<a class="btn ${c.id === d.course.id ? 'primary' : ''}" href="${link({ course: c.id })}">${h(c.name)}</a>`).join('')}</div>` : ''}
      ${d.open.length ? `<div class="card mk-sec todo"><h2>📕 밀린 과제 <span class="chip red">${d.open.length}</span></h2><div class="small muted">마감이 지났는데 체크를 안 했거나 △·×인 과제예요. 나중에 해 오면 [✓ 해 옴]을 누르세요.</div>
        ${[...openBy.entries()].map(([sid, list]) => `<div class="oc-open"><b>${h(list[0].student_name)}</b><div>${list.map((o) => `<span class="oc-o">${o.status ? OMARK(o.status) : '<span class="om om-q">?</span>'} ${h(o.title)} <span class="small muted">마감 ${md(o.due_date || o.assigned_date)}</span>${o.status ? `<button class="btn sm" data-olate="${o.task_id}" data-os="${sid}">✓ 해 옴</button>` : `<button class="btn sm" data-ocheck="${o.task_id}" data-os="${sid}">체크하기</button>`}</span>`).join('')}</div></div>`).join('')}</div>` : ''}
      <div class="card mt">
        <div class="row"><h2 style="margin:0">${h(d.course.name)} · ${Number(d.month.slice(5))}월 과제 ${d.tasks.length}개</h2><span class="space"></span><span class="small muted">칸을 누르면 그 과제를 체크해요 · ? = 마감 지났는데 체크 안 함</span></div>
        ${d.tasks.length ? `<div class="table-wrap mt"><table class="list oc-grid"><thead><tr><th>학생</th>${d.tasks.map((t) => `<th class="oc-th" data-oedit="${t.id}" title="${h(t.title)}"><div>${md(t.assigned_date)}${t.due_date ? `<span class="muted">→${md(t.due_date)}</span>` : ''}</div>${t.riy && t.riy.cover_v ? `<div>${riyCover(t.riy, 34)}</div>` : ''}<div class="oc-title">${t.riy ? `📚 L${t.riy.level} ${h(t.riy.title)}` : h(t.title)}</div><button class="btn sm" data-ocheck="${t.id}">체크</button></th>`).join('')}<th>이행률</th></tr></thead>
          <tbody>${d.students.map((x) => { const r = rate(x.id); return `<tr><td style="white-space:nowrap"><a href="#/students/${x.id}"><b>${h(x.name)}</b></a></td>${d.tasks.map((t) => cell(t, x.id)).join('')}<td>${r == null ? '-' : `<b class="${r >= 80 ? 'green-t' : r < 50 ? 'red-t' : ''}">${r}%</b>`}</td></tr>`; }).join('')}</tbody></table></div>`
        : `<div class="empty">${Number(d.month.slice(5))}월에 낸 과제가 없어요. [＋ 과제 내기]로 시작하세요.</div>`}
      </div>`;
    $('#omon').onchange = (e) => (location.hash = link({ month: e.target.value }));
    $('#otAdd').onclick = () => onlineTaskModal(d, null, reload);
    $('#otWeek').onclick = () => onlineWeekModal(d.course, d.today, reload);
    $('#otAuto').onclick = () => leddiAutoModal(reload);
    $('#otRiy').onclick = () => onlineTaskModal(d, null, reload, true);
    const taskOf = async (id) => d.tasks.find((t) => t.id === Number(id)) || (await (async () => { const o = d.open.find((x) => x.task_id === Number(id)); const dd = await api('GET', `/api/online?${new URLSearchParams({ course_id: d.course.id, month: o.assigned_date.slice(0, 7) })}`); Object.assign(d, { checks: [...d.checks, ...dd.checks], recordings: [...(d.recordings || []), ...(dd.recordings || [])] }); return dd.tasks.find((t) => t.id === Number(id)); })());
    $$('[data-oedit]', el).forEach((th) => (th.onclick = (e) => { if (e.target.closest('[data-ocheck]')) return; onlineTaskModal(d, d.tasks.find((t) => t.id === Number(th.dataset.oedit)), reload); }));
    $$('[data-ocheck]', el).forEach((b) => (b.onclick = async (e) => { e.stopPropagation(); onlineCheckModal(d, await taskOf(b.dataset.ocheck), reload, Number(b.dataset.os) || null); }));
    $$('.oc-cell', el).forEach((c) => (c.onclick = async () => onlineCheckModal(d, await taskOf(c.dataset.ot), reload, Number(c.dataset.os))));
    $$('[data-olate]', el).forEach((b) => (b.onclick = async () => { await api('POST', '/api/online/late', { task_id: Number(b.dataset.olate), student_id: Number(b.dataset.os) }); toast('해 온 걸로 체크했어요'); reload(); }));
  }


  // ───────── Read It Yourself 교재 (원장 전용) ─────────
  const linkBtn = (u, label) => u ? `<a class="btn sm" href="${h(u)}" target="_blank" rel="noopener">${label}</a>` : `<span class="btn sm" style="opacity:.35;pointer-events:none">${label}</span>`;
  async function pageRiy(el, _p, query) {
    const d = await api('GET', '/api/riy/books');
    const lv = [1, 2, 3, 4].includes(Number(query.level)) ? Number(query.level) : 1;
    const list = d.books.filter((b) => b.level === lv);
    const reload = () => router();
    const linkIn = (name, v, ph) => `<input type="url" class="rb-${name}" value="${h(v || '')}" placeholder="${ph}">`;
    el.innerHTML = `
      <div class="no-print"><a href="#/online" class="small muted">← LEDDI 과제</a></div>
      <div class="page-head"><div><h1>📚 ${h(d.series)} 교재</h1><p>교재마다 구글 드라이브 공유 링크를 넣으면, 학생 새솔 노트에 <b>🎬 애니메이션 보기 · 🎧 음원 듣기 · 📖 어휘 보기</b> 버튼으로 나와요. 녹음은 새솔 노트에서 바로 해요.</p></div>
        <div class="row"><button class="btn" id="rbTpl">⬇ 엑셀 양식</button><label class="btn">⬆ 엑셀로 한꺼번에 올리기<input type="file" id="rbFile" accept=".xlsx,.csv" hidden></label><label class="btn">🖼 표지 그림 여러 장<input type="file" id="rbImgs" accept="image/*" multiple hidden></label></div></div>
      ${d.rec_ready ? '' : '<div class="banner warn">🎙 녹음 저장소(R2)가 아직 연결되지 않았어요. 교재·링크는 지금 넣어도 되고, 학생 녹음은 R2를 연결한 뒤부터 낼 수 있어요.</div>'}
      <div class="tabs" style="margin-bottom:12px">${[1, 2, 3, 4].map((n) => `<a class="btn ${n === lv ? 'primary' : ''}" href="#/riy?level=${n}">Level ${n} <span class="small">${d.books.filter((b) => b.level === n).length}</span></a>`).join('')}</div>
      <div class="card">
        <div class="rb-head small muted"><span>표지</span><span>교재 이름</span><span>🎬 애니메이션 링크</span><span>🎧 음원 링크</span><span>📖 어휘 링크 (선택)</span><span></span></div>
        ${list.map((b) => `<div class="rb-row" data-rb="${b.id}"><button type="button" class="rb-cov" data-rbcov title="표지 그림 넣기·바꾸기">${riyCover(b, 44)}</button><input type="text" class="rb-title" value="${h(b.title)}">${linkIn('anim', b.anim_url, 'https://drive.google.com/…')}${linkIn('audio', b.audio_url, 'https://drive.google.com/…')}${linkIn('vocab', b.vocab_url, '(선택)')}
          <div class="row" style="gap:4px;flex-wrap:nowrap"><button class="btn sm primary" data-rbsave>저장</button><button class="btn sm danger-ghost" data-rbdel>✕</button></div></div>`).join('') || '<div class="empty">아직 교재가 없어요. 아래에 넣거나 엑셀로 올려 주세요.</div>'}
        <div class="rb-row rb-new"><span></span><input type="text" class="rb-title" placeholder="새 교재 이름 (예: The Gingerbread Man)">${linkIn('anim', '', '🎬 애니메이션 링크')}${linkIn('audio', '', '🎧 음원 링크')}${linkIn('vocab', '', '📖 어휘 링크')}<button class="btn sm primary" id="rbAdd">＋ 넣기</button></div>
      </div>
      <div class="card mt small">
        <b>구글 드라이브 링크 만드는 법</b>
        <ol style="margin:6px 0 0;padding-left:20px;line-height:1.8">
          <li>구글 드라이브에서 파일을 오른쪽 클릭 → <b>공유</b> → <b>링크 복사</b></li>
          <li>일반 액세스가 <b>"제한됨"</b>이면 학생이 열 수 없어요. <b>"링크가 있는 모든 사용자 · 뷰어"</b>로 바꿔 주세요</li>
          <li>복사한 주소를 위 칸에 붙여 넣고 [저장]</li>
        </ol>
        <b class="mt" style="display:block">책 표지 넣는 법 (셋 중 편한 것)</b>
        <ol style="margin:6px 0 0;padding-left:20px;line-height:1.8">
          <li>교재 줄 맨 앞의 <b>📕 칸</b>을 눌러 그림 한 장 고르기</li>
          <li><b>🖼 표지 그림 여러 장</b>: 그림 파일 이름을 교재 이름과 똑같이 저장해서 한꺼번에 고르기 (예: The Gingerbread Man.jpg)</li>
          <li><b>엑셀</b>: 양식의 F칸(표지)에 그림을 넣고 올리기 — 엑셀에서 <b>삽입 → 그림 → 셀에 배치</b>로 넣으면 가장 정확해요</li>
        </ol>
        <div class="muted mt-s">교재 DVD 자료는 그 교재를 산 학생에게만 링크가 가도록, 링크를 다른 곳(밴드·단톡 등)에 올리지 말아 달라고 안내해 주세요.</div>
      </div>`;
    const val = (row, k) => $(`.rb-${k}`, row).value.trim();
    const body = (row) => ({ level: lv, title: val(row, 'title'), anim_url: val(row, 'anim'), audio_url: val(row, 'audio'), vocab_url: val(row, 'vocab') });
    $$('[data-rb]', el).forEach((row) => {
      $('[data-rbsave]', row).onclick = async () => { try { await api('PUT', `/api/riy/books/${row.dataset.rb}`, body(row)); toast('저장했어요'); } catch (e) { toast(e.message); } };
      $('[data-rbdel]', row).onclick = async () => { if (!confirm(`"${val(row, 'title')}" 교재를 지울까요?\n이미 낸 숙제 기록은 남아요.`)) return; await api('DELETE', `/api/riy/books/${row.dataset.rb}`); toast('지웠어요'); reload(); };
    });
    const putCover = async (id, blob) => api('PUT', `/api/riy/books/${id}/cover`, { data: await shrinkCover(blob) });
    $$('[data-rbcov]', el).forEach((b) => (b.onclick = () => {
      const row = b.closest('[data-rb]');
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = async () => { if (!inp.files[0]) return; try { await putCover(row.dataset.rb, inp.files[0]); toast('표지를 넣었어요'); reload(); } catch (e) { toast(e.message); } };
      inp.click();
    }));
    const norm = (t) => String(t).toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9가-힣]/g, '');
    $('#rbImgs').onchange = async (e) => {
      const fs = [...e.target.files]; if (!fs.length) return;
      const byName = new Map(d.books.map((b) => [norm(b.title), b]));
      let okN = 0; const miss = [];
      for (const f of fs) { const b = byName.get(norm(f.name)); if (!b) { miss.push(f.name); continue; } try { await putCover(b.id, f); okN++; } catch { miss.push(f.name); } }
      toast(`표지 ${okN}장 넣었어요`);
      if (miss.length) alert(`교재 이름과 맞는 걸 못 찾은 그림이에요 (파일 이름을 교재 이름과 똑같이 해 주세요):\n${miss.join('\n')}`);
      e.target.value = ''; reload();
    };
    $('#rbAdd').onclick = async () => { try { await api('POST', '/api/riy/books', body($('.rb-new', el))); toast('넣었어요'); reload(); } catch (e) { toast(e.message); } };
    $('#rbTpl').onclick = () => downloadXlsx('ReadItYourself_교재_양식.xlsx', [{ name: '교재', rows: [['레벨(1~4)', '교재 이름', '애니메이션 링크', '음원 링크', '어휘 링크(선택)', '표지 그림 (삽입→그림→셀에 배치)'], ...d.books.map((b) => [b.level, b.title, b.anim_url || '', b.audio_url || '', b.vocab_url || '']), ...(d.books.length ? [] : [[1, '(예) 교재 이름', 'https://drive.google.com/file/d/…/view', 'https://drive.google.com/file/d/…/view', '']])] }]);
    $('#rbFile').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const grid = /\.csv$/i.test(f.name) ? (await f.text()).replace(/^﻿/, '').split(/\r?\n/).map((l) => l.split(',')) : await readXlsx(f);
        const src = grid.slice(1).filter((r) => r && String(r[1] || '').trim() && !/^\(예\)/.test(String(r[1])));
        const rows = src.map((r) => ({ level: String(r[0] || '').replace(/\D/g, ''), title: String(r[1]).trim(), anim_url: String(r[2] || '').trim(), audio_url: String(r[3] || '').trim(), vocab_url: String(r[4] || '').trim() }));
        if (!rows.length) return toast('올릴 교재가 없어요. 양식 2번째 줄부터 적어 주세요');
        const r = await api('POST', '/api/riy/books/import', { rows });
        let covers = 0;
        if (!/\.csv$/i.test(f.name)) {
          toast('표지 그림을 찾는 중…');
          const imgs = await readXlsxImages(f);
          for (let i = 0; i < src.length; i++) { const blob = imgs.get(src[i].rowNum); if (blob && r.ids[i]) { try { await putCover(r.ids[i], blob); covers++; } catch {} } }
        }
        toast(`새로 ${r.added}권 · 링크 바꿈 ${r.updated}권${covers ? ` · 표지 ${covers}장` : ''}`);
        if (r.errors.length) alert(`못 올린 줄이 있어요:\n${r.errors.join('\n')}`);
        reload();
      } catch (err) { toast(err.message); }
      e.target.value = '';
    };
  }
  // ───────── 월간 학습 보고서 (원장 전용) ─────────
  function reportDraft(d) {
    const p = [];
    const nm = d.student.name;
    const when = d.period.kind === 'month' ? '이번 달' : d.period.kind === 'sem' ? '이번 학기' : '이번 학년도';
    if (d.subjects.length > 1) p.push(`${when} ${d.subjects.map((x) => x.subject).join('·')} ${d.subjects.length}과목을 공부했어요.`);
    if (d.att.total) p.push(`${when} ${d.att.total}번 수업 중 ${d.att.출석 + d.att.지각}번 출석했어요${d.att.결석 ? ` (결석 ${d.att.결석}번)` : ''}.`);
    const ach = d.classes.reduce((a, c) => ({ 상: a.상 + c.ach.상, 중: a.중 + c.ach.중, 하: a.하 + c.ach.하 }), { 상: 0, 중: 0, 하: 0 });
    if (ach.상 + ach.중 + ach.하) p.push(`수업 성취도는 상 ${ach.상}번 · 중 ${ach.중}번 · 하 ${ach.하}번이었어요.`);
    if (d.hw.total) p.push(`숙제는 ${d.hw.total}건 중 ${d.hw.ok}건을 다 해 왔어요 (${d.hw.rate}%).`);
    if (d.word.tests) p.push(`영단어 시험은 ${d.word.tests}번 중 ${d.word.first_pass}번 한 번에 통과했어요 (평균 ${d.word.avg}점).`);
    if (d.online.total) p.push(`LEDDI 과제는 ${d.online.total}개 중 ${d.online.ok}개를 다 했어요.`);
    p.push(`\n${nm} 학생은 ${when} `);
    return p.join(' ');
  }
  function reportModal(sid, month, done) {
    api('GET', `/api/reports/${sid}/${month}`).then((r) => {
      const d = r.data, on = new Set(r.report.sections);
      const ach = d.classes.reduce((a, c) => ({ 상: a.상 + c.ach.상, 중: a.중 + c.ach.중, 하: a.하 + c.ach.하 }), { 상: 0, 중: 0, 하: 0 });
      modal({
        title: `📊 ${d.student.name} · ${d.period.label} 학습 보고서`, submitText: '저장', wide: true,
        body: `<div class="rp-sum">
            <div><b>${d.att.출석 + d.att.지각}/${d.att.total}</b><span>출석</span></div>
            <div><b>${ach.상}·${ach.중}·${ach.하}</b><span>성취도 상·중·하</span></div>
            <div><b>${d.hw.rate == null ? '-' : d.hw.rate + '%'}</b><span>숙제 ${d.hw.total}건</span></div>
            <div><b>${d.word.first_rate == null ? '-' : d.word.first_rate + '%'}</b><span>단어 ${d.word.tests}번</span></div>
            <div><b>${d.online.rate == null ? '-' : d.online.rate + '%'}</b><span>LEDDI ${d.online.total}개</span></div>
            <div><b>${d.makeups.length}</b><span>보강</span></div></div>
          ${d.subjects.length ? `<div class="small mt-s">📚 ${d.subjects.map((x) => `<b>${h(x.subject)}</b> ${h(x.courses)}`).join(' · ')}</div>` : ''}
          <div class="field mt"><span>보고서에 넣을 내용</span><div class="row" style="gap:10px">${Object.entries(r.sections).map(([k, l]) => `<label class="inline-check"><input type="checkbox" name="sec" value="${k}" ${on.has(k) ? 'checked' : ''}> ${h(l)}${k === 'notes' ? ' <span class="small muted">(선생님이 쓴 메모 그대로)</span>' : ''}</label>`).join('')}</div></div>
          <label class="field mt"><span>💌 원장 코멘트 <button type="button" class="btn sm" id="rpDraft">📋 기록으로 초안 만들기</button></span><textarea name="comment" style="min-height:170px" placeholder="이번 달 아이의 모습, 잘한 점, 다음 달 목표 등을 적어 주세요">${h(r.report.comment || '')}</textarea></label>
          <div class="row mt"><a class="btn sm" href="${h(r.link)}" target="_blank" rel="noopener">👀 학부모님 화면 미리 보기</a><span class="small muted">저장한 뒤에 미리 보기를 누르면 바뀐 내용이 보여요</span><span class="space"></span>${r.report.status === '보냄' ? `<span class="chip green">보냄 ${h((r.report.sent_at || '').slice(5, 16))}</span>` : ''}</div>`,
        onOpen: (form) => { $('#rpDraft', form).onclick = () => { const ta = $('[name=comment]', form); if (ta.value.trim() && !confirm('지금 쓴 코멘트 뒤에 초안을 덧붙일까요?')) return; ta.value = (ta.value.trim() ? ta.value.trim() + '\n\n' : '') + reportDraft(d); ta.focus(); }; },
        onSubmit: async (v, form) => { await api('PUT', `/api/reports/${sid}/${month}`, { comment: v.comment, sections: $$('[name=sec]:checked', form).map((x) => x.value) }); toast('저장했어요'); done(); },
      });
    }).catch((e) => toast(e.message));
  }
  async function pageReports(el, _p, query) {
    const now = new Date(Date.now() + 9 * 3600e3);
    const Y = now.getUTCFullYear(), M = now.getUTCMonth() + 1;
    const prev = new Date(Date.UTC(Y, M - 2, 1)).toISOString().slice(0, 7);
    const kind = ['month', 'sem', 'year'].includes(query.kind) ? query.kind : 'month';
    const schoolY = M >= 3 ? Y : Y - 1;
    const curSem = M >= 3 && M <= 8 ? `${Y}-S1` : M >= 9 ? `${Y}-S2` : `${Y - 1}-S2`;
    const def = kind === 'month' ? (now.getUTCDate() <= 15 ? prev : now.toISOString().slice(0, 7)) : kind === 'sem' ? curSem : `${schoolY}-Y`;
    const ok = { month: /^\d{4}-\d{2}$/, sem: /^\d{4}-S[12]$/, year: /^\d{4}-Y$/ }[kind];
    const month = ok.test(query.period || query.month || '') ? (query.period || query.month) : def;
    const d = await api('GET', `/api/reports?period=${month}`);
    const kw = query.q || '';
    const go = (o) => (location.hash = `#/reports?${new URLSearchParams({ kind, period: month, q: kw, ...o })}`);
    const semOpts = []; for (let y = schoolY + 1; y >= schoolY - 2; y--) for (const n of [2, 1]) { const k = `${y}-S${n}`; if (k <= `${schoolY + 1}-S1`) semOpts.push([k, `${y}년 ${n}학기 (${n === 1 ? '3~8월' : `9월~${y + 1}년 2월`})`]); }
    const yearOpts = []; for (let y = schoolY; y >= schoolY - 3; y--) yearOpts.push([`${y}-Y`, `${y}학년도 (${y}.3~${y + 1}.2)`]);
    const picker = kind === 'month' ? `<input type="month" id="rmon" value="${h(month)}" style="width:auto">`
      : `<select id="rmon" style="width:auto">${(kind === 'sem' ? semOpts : yearOpts).map(([k, l]) => `<option value="${k}" ${k === month ? 'selected' : ''}>${h(l)}</option>`).join('')}</select>`;
    const rows = d.rows.filter((r) => !kw || r.name.includes(kw) || (r.courses || '').includes(kw));
    const reload = () => router();
    const pc = (v, n) => v == null ? '<span class="muted">-</span>' : `<b class="${v >= 80 ? 'green-t' : v < 50 ? 'red-t' : ''}">${v}%</b><div class="small muted">${n}건</div>`;
    const stt = (r) => !r.report ? '<span class="chip">작성 전</span>' : r.report.status === '보냄' ? `<span class="chip green">보냄 ${h((r.report.sent_at || '').slice(5, 10).replace('-', '/'))}</span>` : r.report.status === '예약' ? `<span class="chip orange">⏰ ${h((r.report.sent_at || '').slice(5, 16).replace('-', '/'))} 예약</span>` : r.report.has_comment ? '<span class="chip blue">코멘트 씀</span>' : '<span class="chip">작성 중</span>';
    el.innerHTML = `
      <div class="page-head"><div><h1>📊 학습 보고서</h1><p>학원에서 듣는 <b>모든 과목</b>의 출결·수업 성취도·숙제·단어시험·LEDDI·보강·피드백을 모아 학부모님께 링크로 보내요. 원장 코멘트를 더해 보내세요.</p></div>
        <div class="row">${picker}<input type="search" id="rq" placeholder="이름·반 찾기" value="${h(kw)}" style="width:150px"></div></div>
      <div class="tabs" style="margin-bottom:12px">${[['month', '📅 월간'], ['sem', '📘 학기별'], ['year', '🎓 학년별']].map(([k, l]) => `<a class="btn ${kind === k ? 'primary' : ''}" href="#/reports?kind=${k}">${l}</a>`).join('')}<span class="small muted" style="align-self:center;margin-left:6px">${h(d.period.long)}</span></div>
      <div class="card">
        <div class="table-wrap"><table class="list"><thead><tr><th><input type="checkbox" id="rAll"></th><th>학생</th><th>출결 (출·지·결)</th><th>성취도 (상·중·하)</th><th>숙제</th><th>단어 통과</th><th>LEDDI</th><th>보고서</th><th></th></tr></thead>
          <tbody>${rows.map((r) => `<tr>
            <td><input type="checkbox" data-rp="${r.id}" ${r.has_parent ? '' : 'disabled'}></td>
            <td><a href="#/students/${r.id}"><b>${h(r.name)}</b></a> <span class="small muted">${h(r.grade || '')}</span><div class="small muted">${h(r.courses || '')}</div>${r.has_parent ? '' : '<span class="chip red">학부모 번호 없음</span>'}</td>
            <td style="white-space:nowrap">${r.att.출석} · ${r.att.지각} · <span class="${r.att.결석 ? 'red-t' : ''}">${r.att.결석}</span></td>
            <td style="white-space:nowrap">${r.ach.상 + r.ach.중 + r.ach.하 ? `<span class="ach-dot ach-상">${r.ach.상}</span><span class="ach-dot ach-중">${r.ach.중}</span><span class="ach-dot ach-하">${r.ach.하}</span>` : '<span class="muted">-</span>'}</td>
            <td>${pc(r.hw_rate, r.hw_total)}</td><td>${pc(r.word_rate, r.word_total)}</td><td>${pc(r.online_rate, r.online_total)}</td>
            <td>${stt(r)}</td><td><button class="btn sm primary" data-ropen="${r.id}">✍️ 작성·보기</button></td></tr>`).join('') || '<tr><td colspan="9" class="empty">학생이 없어요</td></tr>'}</tbody></table></div>
        <div class="sticky-bar row" style="gap:8px;flex-wrap:wrap"><span id="rpc">0명 선택</span><span class="space"></span>
          <select id="rto" style="width:auto"><option value="parent">학부모님께</option><option value="both">학부모님 + 학생</option></select>
          <select id="rsend" style="width:auto"><option value="now">지금 보내기</option><option value="later">예약해서 보내기</option></select>
          <span id="rlater" class="row" style="gap:4px;display:none"><input type="date" id="rdate" value="${h(d.now.time >= '21:00' ? addDay(d.now.date, 1) : d.now.date)}" min="${h(d.now.date)}" style="width:auto"><select id="rtime" style="width:auto">${slotTimes().map((t) => `<option ${t === '10:00' ? 'selected' : ''}>${t}</option>`).join('')}</select></span>
          <button class="btn primary" id="rgo" disabled>보고서 보내기</button></div>
      </div>
      <div class="small muted mt">${d.send_mode === 'real' ? '' : '⚠️ 지금은 미리보기 모드라 실제 문자는 안 나가요. · '}문자 문구는 [설정 → 📊 학습 보고서 문자]에서 바꿔요. 보고서 링크는 학부모님만 열 수 있는 긴 주소예요.</div>`;
    const picked = () => $$('[data-rp]:checked', el).map((x) => Number(x.dataset.rp));
    const upd = () => { const n = picked().length; $('#rpc').textContent = `${n}명 선택`; $('#rgo').disabled = !n; };
    $$('[data-rp]', el).forEach((x) => (x.onchange = upd));
    $('#rAll').onchange = (e) => { $$('[data-rp]:not(:disabled)', el).forEach((x) => (x.checked = e.target.checked)); upd(); };
    $('#rmon').onchange = (e) => go({ period: e.target.value });
    $('#rq').onchange = (e) => go({ q: e.target.value.trim() });
    $('#rsend').onchange = (e) => ($('#rlater').style.display = e.target.value === 'later' ? '' : 'none');
    $$('[data-ropen]', el).forEach((b) => (b.onclick = () => reportModal(Number(b.dataset.ropen), month, reload)));
    $('#rgo').onclick = async () => {
      const ids = picked();
      const noCmt = d.rows.filter((r) => ids.includes(r.id) && !(r.report && r.report.has_comment)).length;
      const later = $('#rsend').value === 'later';
      $('#rgo').disabled = true;
      try {
        const body = { period: month, student_ids: ids, to: $('#rto').value, send: later ? 'later' : 'now', send_at: later ? `${$('#rdate').value} ${$('#rtime').value}` : null };
        const pv = await api('POST', '/api/reports/send', { ...body, dry_run: true });
        if (!(await smsConfirm(pv, { title: `📨 ${d.period.label} 보고서 문자 미리 보기`, okText: later ? `${$('#rdate').value.slice(5).replace('-', '/')} ${$('#rtime').value}에 예약` : '지금 보내기', note: `${noCmt ? `원장 코멘트가 없는 학생 ${noCmt}명은 기록만 들어가요. · ` : ''}링크를 누르면 학부모님이 보는 보고서가 열려요.` }))) { $('#rgo').disabled = false; return; }
        const r = await api('POST', '/api/reports/send', body);
        toast(r.mode === 'later' ? `${r.students}명 · 문자 ${r.count}건 예약했어요` : `${r.students}명에게 보냈어요${r.send_mode === 'real' ? '' : ' (미리보기)'}${r.failed ? ` · ${r.failed}건 실패` : ''}`);
        reload();
      } catch (e) { toast(e.message); $('#rgo').disabled = false; }
    };
  }
  // ───────── 선생님 시간표 (원장 전용) ─────────
  // ✏️ 전자펜 채점: 사진 위에 펜으로 동그라미·체크를 그리고 저장해요 (원본은 그대로 남아요)
  // 사진을 90도 돌린 jpeg(dataURL)로 만들어요 (긴 쪽 2400px까지)
  function rotateImgUrl(url, deg) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight));
        const w = Math.round(im.naturalWidth * k), hh = Math.round(im.naturalHeight * k);
        const cv = document.createElement('canvas'); cv.width = hh; cv.height = w;
        const c = cv.getContext('2d'); c.translate(hh / 2, w / 2); c.rotate((deg * Math.PI) / 180); c.drawImage(im, -w / 2, -hh / 2, w, hh);
        res(cv.toDataURL('image/jpeg', 0.88));
      };
      im.onerror = () => rej(new Error('사진을 불러오지 못했어요'));
      im.src = url;
    });
  }
  function penMarkModal(photoId, sub, onDone) {
    const COLORS = [['#e02424', '빨강'], ['#1d4ed8', '파랑'], ['#15803d', '초록'], ['#111827', '검정']];
    const SIZES = [[3, '가늘게'], [6, '보통'], [12, '굵게']];
    const st = { color: COLORS[0][0], size: 6, stamp: '', strokes: [], fromOrig: false };
    modal({
      title: `✏️ 펜으로 채점${sub ? ` · ${sub.student_name}` : ''}`, wide: true, submitText: sub ? '저장하고 피드백 보내기' : '채점 그림 저장',
      body: `<div class="pen-bar">
          <div class="seg sm" id="penColor">${COLORS.map(([c, n]) => `<button type="button" data-c="${c}" title="${n}" class="${c === st.color ? 'on' : ''}"><span class="pen-dot" style="background:${c}"></span></button>`).join('')}</div>
          <div class="seg sm" id="penSize">${SIZES.map(([z, n]) => `<button type="button" data-z="${z}" class="${z === st.size ? 'on' : ''}">${n}</button>`).join('')}</div>
          <div class="seg sm" id="penStamp">${['○', '✓', '✗', '★'].map((k) => `<button type="button" data-k="${k}" title="누른 자리에 찍어요">${k}</button>`).join('')}</div>
          <button type="button" class="btn sm" id="penUndo">↶ 되돌리기</button><button type="button" class="btn sm" id="penClear">🧽 다 지우기</button>
          <button type="button" class="btn sm" id="penOrig" title="전에 그린 채점을 지우고 원본에서 다시 시작">원본에서 다시</button>
          <button type="button" class="btn sm" id="penRotL" title="왼쪽으로 90도 돌려서 저장">↺</button><button type="button" class="btn sm" id="penRotR" title="오른쪽으로 90도 돌려서 저장">↻ 돌리기</button>
        </div>
        <div class="pen-wrap"><canvas id="penCv"></canvas><div class="pen-loading">사진 불러오는 중…</div></div>
        <div class="small muted">펜·손가락으로 그려요 · 펜을 쓰면 손바닥 닿는 건 무시해요 · 도장을 고르고 누르면 그 자리에 찍혀요</div>
        ${sub ? `<div class="pen-fb mt-s"><div class="seg" id="penMark">${['○', '△', '×'].map((m) => `<button type="button" data-m="${m}" class="${sub.status === m ? 'on' : ''}">${{ '○': '○ 다 함', '△': '△ 덜 함', '×': '× 안 함' }[m]}</button>`).join('')}</div>
          <input type="text" id="penScore" placeholder="점수 (예: 8/10)" value="${h(sub.score || '')}" style="width:120px"><input type="text" id="penCmt" placeholder="학생에게 한마디 (예: 3번 다시 풀어 보자!)" value="${h(sub.comment || '')}" style="flex:1;min-width:180px"></div>` : ''}`,
      onOpen: (f) => {
        const cv = $('#penCv', f), ctx = cv.getContext('2d');
        let img = null, penSeen = false, cur = null;
        const load = (orig) => new Promise((res) => {
          const im = new Image();
          im.onload = () => { img = im; const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k); const ld = $('.pen-loading', f); if (ld) ld.style.display = 'none'; redraw(); res(); };
          im.onerror = () => { $('.pen-loading', f).textContent = '사진을 불러오지 못했어요'; res(); };
          im.src = `/api/hw-photos/${photoId}?${orig ? 'orig=1&' : ''}t=${Date.now()}`;
        });
        const scale = () => cv.width / cv.getBoundingClientRect().width;
        const drawStroke = (s2) => {
          if (s2.stamp) { ctx.fillStyle = s2.color; ctx.font = `bold ${Math.round(cv.width / 9)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s2.stamp, s2.pts[0][0], s2.pts[0][1]); return; }
          ctx.strokeStyle = s2.color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          for (let i = 1; i < s2.pts.length; i++) { const [x0, y0, p0] = s2.pts[i - 1], [x1, y1, p1] = s2.pts[i]; ctx.lineWidth = s2.size * (cv.width / 800) * (0.5 + ((p0 + p1) / 2)); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
          if (s2.pts.length === 1) { const [x, y] = s2.pts[0]; ctx.fillStyle = s2.color; ctx.beginPath(); ctx.arc(x, y, s2.size * (cv.width / 800) / 2, 0, Math.PI * 2); ctx.fill(); }
        };
        const redraw = () => { if (!img) return; ctx.drawImage(img, 0, 0, cv.width, cv.height); st.strokes.forEach(drawStroke); };
        const pt = (e) => { const r = cv.getBoundingClientRect(), k = scale(); return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, e.pressure && e.pointerType === 'pen' ? e.pressure : 0.5]; };
        cv.addEventListener('pointerdown', (e) => {
          if (e.pointerType === 'pen') penSeen = true;
          if (penSeen && e.pointerType === 'touch') return; // 펜을 쓰면 손바닥은 무시
          e.preventDefault();
          if (st.stamp) { st.strokes.push({ stamp: st.stamp, color: st.color, pts: [pt(e)] }); redraw(); return; }
          cur = { color: st.color, size: st.size, pts: [pt(e)] }; st.strokes.push(cur); cv.setPointerCapture(e.pointerId); redraw();
        });
        cv.addEventListener('pointermove', (e) => { if (!cur) return; if (penSeen && e.pointerType === 'touch') return; e.preventDefault(); const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; for (const ev of evs) cur.pts.push(pt(ev)); const n = cur.pts.length; drawStroke({ ...cur, pts: cur.pts.slice(Math.max(0, n - evs.length - 1)) }); });
        const end = () => { cur = null; };
        cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('pointerleave', end);
        const segPick = (id, key, fn) => $$(`#${id} button`, f).forEach((b) => (b.onclick = () => { const was = b.classList.contains('on'); $$(`#${id} button`, f).forEach((x) => x.classList.remove('on')); if (!(id === 'penStamp' && was)) b.classList.add('on'); fn(b, was); }));
        segPick('penColor', 'c', (b) => (st.color = b.dataset.c));
        segPick('penSize', 'z', (b) => { st.size = Number(b.dataset.z); st.stamp = ''; $$('#penStamp button', f).forEach((x) => x.classList.remove('on')); });
        segPick('penStamp', 'k', (b, was) => (st.stamp = was ? '' : b.dataset.k));
        if ($('#penMark', f)) segPick('penMark', 'm', () => {});
        $('#penUndo', f).onclick = () => { st.strokes.pop(); redraw(); };
        $('#penClear', f).onclick = () => { if (st.strokes.length && !confirm('지금 그린 걸 모두 지울까요?')) return; st.strokes = []; redraw(); };
        $('#penOrig', f).onclick = async () => { if (!confirm('전에 저장한 채점 그림을 빼고 원본 사진에서 다시 그릴까요?')) return; st.fromOrig = true; st.strokes = []; await load(true); };
        const rot = async (deg) => {
          if (st.strokes.length && !confirm('사진을 돌리면 지금 그린 건 지워져요. 돌릴까요?')) return;
          const ld = $('.pen-loading', f); if (ld) { ld.style.display = ''; ld.textContent = '돌리는 중…'; }
          try {
            const [o, m] = await Promise.all([rotateImgUrl(`/api/hw-photos/${photoId}?orig=1&t=${Date.now()}`, deg), rotateImgUrl(`/api/hw-photos/${photoId}?t=${Date.now()}`, deg)]);
            await api('PUT', `/api/hw-photos/${photoId}/rotate`, { orig: o, marked: m });
            st.strokes = []; await load(st.fromOrig); onDone && onDone();
          } catch (e) { toast(e.message); if (ld) ld.style.display = 'none'; }
        };
        $('#penRotL', f).onclick = () => rot(-90);
        $('#penRotR', f).onclick = () => rot(90);
        st.canvas = cv;
        load(false);
      },
      onSubmit: async () => {
        const cv = st.canvas;
        if (st.strokes.length || st.fromOrig) {
          if (st.fromOrig && !st.strokes.length) await api('PUT', `/api/hw-photos/${photoId}/marked`, { clear: true });
          else await api('PUT', `/api/hw-photos/${photoId}/marked`, { data: cv.toDataURL('image/jpeg', 0.85) });
        }
        if (sub) {
          const on = $('#penMark button.on');
          if (on) await api('PUT', `/api/hw-subs/${sub.id}`, { status: on.dataset.m, score: $('#penScore').value, comment: $('#penCmt').value });
          toast(on ? '채점했어요 · 학생 앱에 그림과 피드백이 가요' : '채점 그림을 저장했어요 · ○△×를 고르면 학생에게 알림이 가요');
        } else toast('채점 그림을 저장했어요');
        onDone && onDone();
      },
    });
  }
  // ───────── 📸 숙제 사진 채점 ─────────
  const kstTs = (t) => (t ? new Date(String(t).replace(' ', 'T') + 'Z').toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const HWP_LBL = { '○': '○ 다 함', '△': '△ 덜 함', '×': '× 안 함' };
  async function pageHwPhotos(el, _p, query) {
    const state = ['todo', 'done', 'all'].includes(query.state) ? query.state : 'todo';
    const cid = query.course || '';
    const d = await api('GET', `/api/hw-subs?state=${state}${cid ? `&course_id=${cid}` : ''}`);
    const go = (o) => { const p = new URLSearchParams({ state, ...(cid ? { course: cid } : {}), ...o }); [...p.keys()].forEach((k) => !p.get(k) && p.delete(k)); location.hash = `#/hwphotos?${p}`; };
    el.innerHTML = `
      <div class="page-head"><div><h1>📸 숙제 사진</h1><p>학생이 새솔 노트에서 <b>숙제 한 건마다</b> 찍어 올린 사진을 보고 채점해요. 채점하면 학생 앱에 결과가 가고, 그 건의 <b>숙제 검사 기록(○△×)</b>에도 들어가요. 밀린 숙제를 ○로 채점하면 "늦게 해 옴"으로 빠져요.</p></div></div>
      <div class="row">
        <div class="seg">${[['todo', `채점 전 ${d.todo}`], ['done', '채점함'], ['all', '전체']].map(([v, t]) => `<button type="button" data-st="${v}" class="${v === state ? 'on' : ''}">${t}</button>`).join('')}</div>
        <select id="hwpCourse" style="width:auto"><option value="">모든 반</option>${d.courses.map((c) => `<option value="${c.id}" ${String(c.id) === String(cid) ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select>
        <span class="space"></span><span class="small muted">사진은 ${d.keep_days}일 뒤 저절로 지워져요 (채점 결과는 남아요)</span>
      </div>
      <div class="hwp-list mt">${d.subs.map((s) => `
        <div class="card hwp-card ${s.status ? 'done' : ''}" id="hwp-${s.id}">
          <div class="row"><b>${h(s.student_name)}</b><span class="small muted">${h(s.grade || '')}</span><span class="chip">${h(s.course_name)}</span><span class="chip ${s.kind === 'chk' ? 'red' : s.kind === 'word' ? 'blue' : ''}">${h(s.kind_label || '숙제')}</span><span class="small muted">${s.log_date ? prettyDate(s.log_date) : ''} · 낸 때 ${h(kstTs(s.submitted_at))}</span><span class="space"></span>
            ${s.status ? `<span class="chip ${s.status === '○' ? 'green' : s.status === '△' ? 'orange' : 'red'}">${HWP_LBL[s.status]}${s.score ? ` · ${h(s.score)}` : ''}</span>` : '<span class="chip orange">채점 전</span>'}</div>
          <ol class="small hwp-items">${s.items.map((t) => `<li>${h(t)}</li>`).join('')}</ol>
          <div class="hwp-photos">${s.photos.length ? s.photos.map((id) => `<span class="hwp-pw">${(s.marked || []).includes(id) ? '<span class="pen-badge">✏️ 채점함</span>' : ''}<img src="/api/hw-photos/${id}?t=${Date.now()}" data-big="${id}" loading="lazy" alt="숙제 사진" title="눌러서 펜으로 채점"></span>`).join('') : '<div class="muted small">사진이 지워졌어요</div>'}</div>
          <div class="hwp-grade">
            <div class="seg" data-mark>${['○', '△', '×'].map((m) => `<button type="button" data-m="${m}" class="${s.status === m ? 'on' : ''}">${HWP_LBL[m]}</button>`).join('')}</div>
            <input type="text" data-score placeholder="점수 (예: 18/20)" value="${h(s.score || '')}" style="width:130px">
            <input type="text" data-cmt placeholder="학생에게 한마디 (없어도 돼요)" value="${h(s.comment || '')}" style="flex:1;min-width:160px">
            <button class="btn primary sm" data-save="${s.id}">${s.status ? '다시 저장' : '채점 저장'}</button>
          </div>
          ${s.status ? `<div class="small muted">${h(s.checker_name || '')} · ${h(kstTs(s.checked_at))}${s.comment ? ` · 💬 ${h(s.comment)}` : ''}</div>` : ''}
        </div>`).join('') || `<div class="card empty">${state === 'todo' ? '채점할 숙제 사진이 없어요 👍' : '아직 없어요'}</div>`}</div>`;
    $$('[data-st]', el).forEach((b) => (b.onclick = () => go({ state: b.dataset.st })));
    $('#hwpCourse', el).onchange = (e) => go({ course: e.target.value });
    $$('[data-mark]', el).forEach((seg) => $$('button', seg).forEach((b) => (b.onclick = () => { $$('button', seg).forEach((x) => x.classList.remove('on')); b.classList.add('on'); })));
    $$('[data-big]', el).forEach((im) => (im.onclick = () => { const sb = d.subs.find((x) => x.photos.includes(Number(im.dataset.big))); penMarkModal(Number(im.dataset.big), sb, () => router()); }));
    $$('[data-save]', el).forEach((b) => (b.onclick = async () => {
      const card = $(`#hwp-${b.dataset.save}`, el);
      const on = $('[data-mark] button.on', card);
      if (!on) return toast('○ / △ / × 중에서 골라 주세요');
      b.disabled = true;
      try {
        await api('PUT', `/api/hw-subs/${b.dataset.save}`, { status: on.dataset.m, score: $('[data-score]', card).value, comment: $('[data-cmt]', card).value });
        toast('채점했어요 · 학생 앱에 알렸어요');
        router();
      } catch (e) { toast(e.message); b.disabled = false; }
    }));
    if (query.sub) { const c = $(`#hwp-${query.sub}`, el); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); } }
  }
  // ───────── 🏫 영주 학교 정보 ─────────
  const SC_KIND_ICON = { 시험: '📝', 방학: '🏖️', 개학: '🎒', 휴업: '💤', 졸업: '🎓', 입학: '🌱', 수행: '📋', 공휴일: '🇰🇷', 기타: '•' };
  const scMD = (d) => { const [, m, dd] = d.split('-'); return `${Number(m)}/${Number(dd)}`; };
  const scWd = (d) => ['일', '월', '화', '수', '목', '금', '토'][new Date(d + 'T00:00:00Z').getUTCDay()];
  const scSpan = (g) => (g.start === g.end ? `${scMD(g.start)}(${scWd(g.start)})` : `${scMD(g.start)}(${scWd(g.start)}) ~ ${scMD(g.end)}(${scWd(g.end)})`);
  const scDD = (g, now) => { const n = Math.round((new Date(g.start + 'T00:00:00Z') - new Date(now + 'T00:00:00Z')) / 864e5); return n > 0 ? `D-${n}` : g.end >= now ? '진행 중' : ''; };
  const scGrades = (g, lv) => (g.grades && g.grades.split(',').length < (lv === '초' ? 6 : 3) ? ` <span class="muted small">${h(g.grades.split(',').join('·'))}학년</span>` : '');
  const SC_GUIDE = `<div class="howto small"><b>📋 수행평가·평가계획 찾는 법</b> (학교알리미)<br>
    ① <b>학교알리미</b> 버튼 → 학교 이름 검색 → ② <b>공시정보</b> → ③ <b>학업성취사항</b> → ④ 중·고: <b>교과별(학년별) 평가계획에 관한 사항</b> / 초: <b>학교교육과정 편성·운영 및 평가에 관한 사항</b><br>
    ⑤ 첨부 파일(PDF·한글)에 과목별 <b>지필·수행 비율, 수행평가 영역·시기</b>가 있어요 → 학원에 필요한 부분만 위 <b>＋ 메모</b>에 적어 두면 선생님들이 같이 봐요.<br>
    학교 홈페이지 <b>공지사항·가정통신문</b>에도 시험 범위·수행평가 안내가 올라와요.</div>`;

  async function pageSchools(el, parts, query) {
    if (parts[0]) return pageSchoolDetail(el, parts[0]);
    const d = await api('GET', '/api/schools');
    const lv = ['초', '중', '고'].includes(query.lv) ? query.lv : '';
    const list = d.schools.filter((s) => !lv || s.level === lv);
    const up = d.schools.flatMap((s) => s.upcoming.filter((g) => ['시험', '방학', '개학'].includes(g.kind)).map((g) => ({ ...g, s })))
      .filter((g) => g.start <= addDaysJs(d.today, 30)).sort((a, b) => (a.start < b.start ? -1 : 1));
    const noData = d.schools.every((s) => !s.synced_at);
    el.innerHTML = `
      <div class="page-head"><div><h1>🏫 영주 학교 정보</h1><p>영주시 초·중·고 17곳의 주소·연락처와 <b>학사일정(개학·방학·시험)</b>을 나이스에서 자동으로 받아 와요. 수행평가 지침은 학교마다 메모로 정리해요.</p></div>
        <div class="row">${isOwner() ? `<button class="btn" id="scSync">🔄 일정 새로 받기</button><button class="btn" id="scKey">🔑 나이스 인증키 ${d.has_key ? '✓' : ''}</button>` : ''}</div></div>
      ${!d.has_key ? `<div class="howto small">ℹ️ 지금은 <b>인증키 없이</b> 30분마다 조금씩 일정을 받아 와요 (전부 채우는 데 하루쯤 걸려요). ${isOwner() ? '나이스 인증키(무료)를 넣으면 <b>한 번에</b> 다 받아 와요 → 위의 <b>🔑 나이스 인증키</b> 버튼' : ''}</div>` : ''}
      ${noData ? `<div class="card empty">아직 받아 온 학사일정이 없어요. ${isOwner() ? '<b>🔄 일정 새로 받기</b>를 눌러 보세요.' : '조금 뒤에 다시 들어와 보세요.'}</div>` : ''}
      ${up.length ? `<div class="card sc-up"><div class="row"><h2 style="margin:0">📅 앞으로 30일 · 시험·방학·개학</h2><span class="small muted">우리 학생 수는 학생 명부의 학교 이름으로 세요</span></div>
        <div class="sc-up-list">${up.map((g) => `<a class="sc-up-item k-${h(g.kind)}" href="#/schools/${g.s.code}"><span class="sc-dd">${h(scDD(g, d.today))}</span><b>${SC_KIND_ICON[g.kind] || ''} ${h(g.s.short)}</b><span>${h(g.name)}${scGrades(g, g.s.level)}</span><span class="small muted">${h(scSpan(g))}${g.s.students ? ` · 우리 학생 ${g.s.students}명` : ''}</span></a>`).join('')}</div></div>` : ''}
      <div class="row mt"><div class="seg" id="scLv">${[['', '전체'], ['초', '초등학교'], ['중', '중학교'], ['고', '고등학교']].map(([v, t]) => `<button type="button" data-v="${v}" class="${v === lv ? 'on' : ''}">${t} ${d.schools.filter((s) => !v || s.level === v).length}</button>`).join('')}</div></div>
      <div class="sc-grid mt">${list.map((s) => `
        <div class="card sc-card lv-${h(s.level)}">
          <div class="row"><a class="title" href="#/schools/${s.code}"><b>${h(s.short)}</b></a><span class="small muted">${h(s.name)}</span><span class="space"></span>${s.students ? `<span class="chip green">우리 학생 ${s.students}명</span>` : ''}</div>
          <div class="small muted">📍 ${h(s.address)}${s.phone ? ` · 📞 ${h(s.phone)}` : ''}</div>
          <div class="sc-ev">${s.upcoming.length ? s.upcoming.slice(0, 3).map((g) => `<div><span class="sc-dd sm">${h(scDD(g, d.today))}</span> ${SC_KIND_ICON[g.kind] || ''} ${h(g.name)}${scGrades(g, s.level)} <span class="muted small">${h(scSpan(g))}</span></div>`).join('') : `<div class="muted small">${s.synced_at ? '다가오는 주요 일정이 없어요' : '일정 받아 오는 중…'}</div>`}</div>
          <div class="row mt" style="gap:6px"><a class="btn sm primary" href="#/schools/${s.code}">자세히${s.notes ? ` · 메모 ${s.notes}` : ''}</a>
            <a class="btn sm" href="${h(s.homepage)}" target="_blank" rel="noopener">🏠 홈페이지</a>
            <a class="btn sm" href="${h(s.alimi || 'https://www.schoolinfo.go.kr/Main.do')}" target="_blank" rel="noopener">📊 학교알리미</a></div>
        </div>`).join('')}</div>
      ${d.other_schools.length ? `<div class="card mt"><b>🔍 목록에 없는 학교 이름</b> <span class="small muted">학생 명부에 이렇게 적힌 학생은 위 학교에 안 세어졌어요. 같은 학교인데 이름만 다르면 그 학교 <b>자세히 → ✏️ 고치기 → 다른 이름</b>에 넣어 주세요.</span>
        <div class="row mt" style="gap:6px">${d.other_schools.map((o) => `<span class="chip">${h(o.name)} ${o.n}명</span>`).join('')}</div></div>` : ''}
      <div class="small muted mt">학교 정보 출처: 나이스 교육정보 개방 포털(학교기본정보·학사일정) · 주소가 <b>경상북도 영주시</b>인 학교만 골랐어요 (경산시 남산초 같은 이름 같은 학교는 뺐어요).</div>`;
    $$('#scLv button', el).forEach((b) => (b.onclick = () => (location.hash = `#/schools${b.dataset.v ? `?lv=${encodeURIComponent(b.dataset.v)}` : ''}`)));
    if (isOwner()) {
      $('#scSync', el).onclick = async (e) => {
        const b = e.target; b.disabled = true; b.textContent = '받는 중…';
        // 한 번에 20초씩 받고, 남은 게 있으면 이어서 받아요 (최대 6번)
        try {
          let r, round = 0;
          do {
            round++;
            r = await api('POST', '/api/schools/sync');
            if (r.more && r.total) b.textContent = `받는 중… ${r.total - (r.left || 0)}/${r.total}개 학교`;
            if (r.errors.length) break;
          } while (r.more && round < 6);
          toast(r.errors.length ? `일부 오류: ${r.errors[0]}` : r.more ? '일부 받았어요. 나머지는 30분마다 자동으로 받아요' : '학사일정을 다 받았어요');
          router();
        } catch (err) { toast(err.message); b.disabled = false; b.textContent = '🔄 일정 새로 받기'; }
      };
      $('#scKey', el).onclick = () => neisKeyModal(d.has_key);
    }
  }
  function addDaysJs(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function neisKeyModal(has) {
    modal({
      title: '🔑 나이스 인증키', submitText: '저장',
      body: `<div class="howto small">인증키가 있으면 17개 학교 학사일정을 <b>한 번에</b> 받아 와요. 없어도 조금씩 자동으로 받아 오니 급하지 않아요.<br><br>
        <b>받는 법 (무료)</b><br>① <a href="https://open.neis.go.kr" target="_blank" rel="noopener">open.neis.go.kr</a> 접속 → 오른쪽 위 <b>회원가입</b>·로그인<br>
        ② 위 메뉴 <b>마이페이지 → 인증키 발급</b> → 활용 용도: "학원 학사일정 확인" 정도로 적고 신청<br>
        ③ 바로 나오는 <b>영문·숫자 인증키</b>를 복사해서 아래 칸에 붙여 넣기<br>
        <span class="red-t">※ 인증키는 채팅으로 보내지 말고, 원장님이 이 칸에만 직접 넣어 주세요.</span></div>
        <label class="field"><span>인증키 ${has ? '<span class="chip green">저장되어 있음</span>' : ''}</span><input name="key" type="password" autocomplete="off" placeholder="${has ? '바꿀 때만 새로 넣어요' : '여기에 붙여 넣기'}"></label>
        ${has ? '<label class="row small"><input type="checkbox" name="remove"> 저장된 인증키 지우기</label>' : ''}`,
      onSubmit: async (f) => {
        const key = f.remove ? '' : String(f.key || '').trim();
        if (!f.remove && !key) throw new Error('인증키를 붙여 넣어 주세요');
        await api('PUT', '/api/schools/neis-key', { key });
        toast(key ? '저장했어요. 🔄 일정 새로 받기를 눌러 보세요' : '인증키를 지웠어요');
        router();
      },
    });
  }

  async function pageSchoolDetail(el, code) {
    const d = await api('GET', `/api/schools/${encodeURIComponent(code)}`);
    const s = d.school;
    const st = { all: false };
    const draw = () => {
      const evs = d.events.filter((g) => st.all || !['기타', '공휴일'].includes(g.kind));
      const byMonth = new Map();
      for (const g of evs) { const m = g.start.slice(0, 7); if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(g); }
      $('#scEv', el).innerHTML = evs.length ? [...byMonth.entries()].map(([m, gs]) => `<div class="sc-month"><div class="sc-mh">${Number(m.slice(5))}월 <span class="muted small">${m.slice(0, 4)}</span></div>
        ${gs.map((g) => `<div class="sc-row k-${h(g.kind)} ${g.end < d.today ? 'past' : ''}"><span class="sc-date">${h(scSpan(g))}</span><span class="sc-k">${SC_KIND_ICON[g.kind] || '•'} ${h(g.kind)}</span><b>${h(g.name)}</b>${scGrades(g, s.level)}<span class="space"></span>${g.end >= d.today && ['시험', '방학', '개학'].includes(g.kind) ? `<span class="sc-dd sm">${h(scDD(g, d.today))}</span>` : ''}</div>`).join('')}</div>`).join('')
        : `<div class="empty">${d.sync.n ? '이 기간에 주요 일정이 없어요' : '아직 받아 온 일정이 없어요 → <b>🔄 이 학교 새로 받기</b>'}</div>`;
    };
    const grades = Object.entries(d.students.by_grade).sort();
    el.innerHTML = `
      <div class="page-head"><div><a href="#/schools" class="small">← 학교 목록</a><h1>🏫 ${h(s.name)} <span class="muted" style="font-size:16px">${h(s.short || '')}</span></h1>
        <p>📍 ${h(s.address)}${s.phone ? ` · 📞 <a href="tel:${h(s.phone)}">${h(s.phone)}</a>` : ''} · 나이스 학교코드 ${h(s.code)}</p></div>
        <div class="row"><a class="btn" href="${h(s.homepage)}" target="_blank" rel="noopener">🏠 학교 홈페이지</a><a class="btn" href="${h(s.alimi || 'https://www.schoolinfo.go.kr/Main.do')}" target="_blank" rel="noopener">📊 학교알리미</a>${isOwner() ? '<button class="btn" id="scEdit">✏️ 고치기</button>' : ''}</div></div>
      ${s.memo ? `<div class="howto small">📌 ${h(s.memo)}</div>` : ''}
      <div class="grid g2">
        <div class="card"><div class="row"><h2 style="margin:0">📅 학사일정</h2><span class="space"></span>
            <label class="row small" style="gap:4px"><input type="checkbox" id="scAll"> 모든 행사 보기</label><button class="btn sm" id="scSync1">🔄 이 학교 새로 받기</button></div>
          <div class="small muted">나이스 학사일정 · ${d.sync.last ? `마지막으로 받은 때 ${h(new Date(String(d.sync.last).replace(' ', 'T') + 'Z').toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}` : '아직 안 받음'} · 학교가 일정을 바꾸면 며칠 안에 따라 바뀌어요</div>
          <div id="scEv" class="mt"></div></div>
        <div>
          <div class="card"><h2 style="margin-top:0">🎒 우리 학원 학생 <span class="chip green">${d.students.total}명</span></h2>
            ${grades.length ? `<div class="row" style="gap:6px">${grades.map(([g, n]) => `<span class="chip">${h(g)} ${n}명</span>`).join('')}</div>
            <div class="tt-stu mt">${d.students.list.map((x) => `<a class="chip" href="#/students/${x.id}">${h(x.name)} <span class="muted">${h(x.grade || '')}</span></a>`).join('')}</div>` : '<div class="empty small">학생 명부에 이 학교 학생이 없어요</div>'}</div>
          <div class="card mt"><div class="row"><h2 style="margin:0">📋 수행평가·평가 메모</h2><span class="space"></span><button class="btn sm primary" id="scAdd">＋ 메모</button></div>
            <div id="scNotes" class="mt">${d.notes.length ? d.notes.map((n) => `<div class="item sc-note"><div class="row"><b>${h(n.year || '')} ${h(n.term || '')}${n.grade ? ` · ${h(n.grade)}학년` : ''}${n.subject ? ` · ${h(n.subject)}` : ''}</b><span class="space"></span>
                ${n.mine || isOwner() ? `<button class="btn sm" data-ne="${n.id}">고치기</button><button class="btn sm" data-nd="${n.id}">삭제</button>` : ''}</div>
              <div class="sc-note-body">${h(n.content)}</div>
              <div class="small muted">${n.source ? (/^https?:\/\//.test(n.source) ? `출처 <a href="${h(n.source)}" target="_blank" rel="noopener">링크</a>` : `출처 ${h(n.source)}`) + ' · ' : ''}${h(n.author || '')} · ${h(String(n.updated_at || '').slice(0, 10))}</div></div>`).join('') : '<div class="empty small">아직 메모가 없어요</div>'}</div>
            ${SC_GUIDE}</div>
        </div>
      </div>`;
    draw();
    if (isManager()) { $('#scAdd', el).remove(); $('#scSync1', el).remove(); }
    $('#scAll', el).onchange = (e) => { st.all = e.target.checked; draw(); };
    if ($('#scSync1', el)) $('#scSync1', el).onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = '받는 중…';
      try { const r = await api('POST', `/api/schools/${s.code}/sync`); toast(r.more ? '가까운 일정부터 받았어요. 나머지는 자동으로 받아요' : '새로 받았어요'); router(); }
      catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = '🔄 이 학교 새로 받기'; }
    };
    const noteModal = (n) => modal({
      title: n ? '메모 고치기' : `📋 ${s.short} 수행평가·평가 메모`, wide: true,
      body: `<div class="grid g3"><label class="field"><span>학년도</span><input name="year" value="${h(n ? n.year || '' : d.today.slice(0, 4))}"></label>
          <label class="field"><span>학기</span><select name="term">${['1학기', '2학기', '연간'].map((t) => `<option ${(n ? n.term : '') === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="field"><span>학년 <span class="muted small">(비우면 전체)</span></span><input name="grade" value="${h(n ? n.grade || '' : '')}" placeholder="예: 1"></label></div>
        <label class="field"><span>과목</span><input name="subject" value="${h(n ? n.subject || '' : '')}" placeholder="예: 영어 / 수학 / 전 과목"></label>
        <label class="field"><span>내용</span><textarea name="content" style="min-height:160px" placeholder="예) 지필 60% (1회 30·2회 30) / 수행 40%&#10;- 말하기 20%: 10월 셋째 주, 자기소개 2분&#10;- 서술형 쓰기 20%: 11월, 수업 중 작성">${h(n ? n.content : '')}</textarea></label>
        <label class="field"><span>출처 <span class="muted small">(학교알리미·가정통신문 링크나 "학생 안내문")</span></span><input name="source" value="${h(n ? n.source || '' : '')}"></label>`,
      onSubmit: async (f) => { if (n) await api('PUT', `/api/school-notes/${n.id}`, f); else await api('POST', `/api/schools/${s.code}/notes`, f); toast('저장했어요'); router(); },
    });
    if ($('#scAdd', el)) $('#scAdd', el).onclick = () => noteModal(null);
    $$('[data-ne]', el).forEach((b) => (b.onclick = () => noteModal(d.notes.find((x) => x.id === Number(b.dataset.ne)))));
    $$('[data-nd]', el).forEach((b) => (b.onclick = async () => { if (!confirm('이 메모를 지울까요?')) return; await api('DELETE', `/api/school-notes/${b.dataset.nd}`); toast('지웠어요'); router(); }));
    if (isOwner()) $('#scEdit', el).onclick = () => modal({
      title: `✏️ ${s.short} 정보 고치기`,
      body: `<label class="field"><span>줄임 이름</span><input name="short" value="${h(s.short || '')}"></label>
        <label class="field"><span>다른 이름 <span class="muted small">(학생 명부에 다르게 적힌 이름, 쉼표로)</span></span><input name="aliases" value="${h(s.aliases || '')}" placeholder="예: 가흥초, 가흥초등"></label>
        <label class="field"><span>전화</span><input name="phone" value="${h(s.phone || '')}"></label>
        <label class="field"><span>홈페이지</span><input name="homepage" value="${h(s.homepage || '')}"></label>
        <label class="field"><span>학교알리미 주소 <span class="muted small">(학교알리미에서 이 학교 화면을 열고 주소창 주소 복사)</span></span><input name="alimi" value="${h(s.alimi || '')}" placeholder="https://www.schoolinfo.go.kr/ei/ss/Pneiss_b01_s0.do?HG_CD=..."></label>
        <label class="field"><span>학교 메모 <span class="muted small">(맨 위에 보여요)</span></span><textarea name="memo">${h(s.memo || '')}</textarea></label>`,
      onSubmit: async (f) => { await api('PUT', `/api/schools/${s.code}`, f); toast('저장했어요'); router(); },
    });
  }
  // 대시보드: 올라온 숙제 사진 바로 검사하기
  async function renderHwpDash(box) {
    if (!box) return;
    let d;
    try { d = await api('GET', '/api/hw-subs?state=todo'); } catch { return; }
    const list = d.subs.filter((x) => x.photos.length);
    if (!list.length) { box.innerHTML = ''; return; }
    const show = list.slice(0, 6);
    box.innerHTML = `<div class="card mt hwp-dash"><div class="row"><h2 style="margin:0">📸 숙제 사진 검사 <span class="chip orange">${d.todo}건</span></h2><span class="small muted">학생이 새솔 노트로 낸 숙제예요 · 사진을 누르면 ✏️ 펜으로 채점해요</span><span class="space"></span><a class="btn sm" href="#/hwphotos">전체 보기 · 점수·한마디 →</a></div>
      <div class="hwpd-list mt-s">${show.map((s) => `<div class="hwpd-item" id="hwpd-${s.id}">
        <div class="hwpd-ph">${s.photos.slice(0, 3).map((pid) => `<img src="/api/hw-photos/${pid}?t=${Date.now()}" data-hbig="${pid}" loading="lazy" alt="숙제 사진" title="눌러서 펜으로 채점">`).join('')}${s.photos.length > 3 ? `<span class="chip">+${s.photos.length - 3}</span>` : ''}</div>
        <div class="hwpd-txt"><b>${h(s.student_name)}</b> <span class="chip ${s.kind === 'chk' ? 'red' : s.kind === 'word' ? 'blue' : ''}">${h(s.kind_label || '숙제')}</span><div class="small">${h(s.item_text || '')}</div><div class="small muted">${h(s.course_name || '')}</div></div>
        <div class="seg sm">${['○', '△', '×'].map((m) => `<button type="button" data-hq="${s.id}" data-m="${m}">${m}</button>`).join('')}</div>
      </div>`).join('')}</div>
      ${list.length > show.length ? `<div class="small muted mt-s">나머지 ${list.length - show.length}건은 <a href="#/hwphotos">숙제 사진</a>에서 볼 수 있어요</div>` : ''}</div>`;
    $$('[data-hbig]', box).forEach((im) => (im.onclick = () => { const sb = list.find((x) => x.photos.includes(Number(im.dataset.hbig))); penMarkModal(Number(im.dataset.hbig), sb, () => renderHwpDash(box)); }));
    $$('[data-hq]', box).forEach((b) => (b.onclick = async () => {
      $$(`[data-hq="${b.dataset.hq}"]`, box).forEach((x) => (x.disabled = true));
      try {
        await api('PUT', `/api/hw-subs/${b.dataset.hq}`, { status: b.dataset.m });
        toast(`채점했어요 (${b.dataset.m}) · 학생 앱에 알렸어요`);
        renderHwpDash(box);
      } catch (e) { toast(e.message); $$(`[data-hq="${b.dataset.hq}"]`, box).forEach((x) => (x.disabled = false)); }
    }));
  }
  async function renderSchoolUpcoming(box) {
    if (!box) return;
    try {
      const d = await api('GET', '/api/schools/upcoming');
      const items = d.items.filter((i) => i.students > 0 && i.d <= 21).slice(0, 8);
      if (!items.length) return;
      box.innerHTML = `<div class="card mt mk-banner sc-dash"><b>🏫 학교 일정</b>${items.map((i) => `<a class="chip ${i.kind === '시험' ? 'red' : ''}" href="#/schools/${i.school_code}">${h(scDD(i, d.today))} ${h(i.short)} ${h(i.name)} · ${i.students}명</a>`).join('')}<span class="space"></span><a class="btn sm" href="#/schools">학교 정보 →</a></div>`;
    } catch { /* 일정이 없어도 대시보드는 그대로 */ }
  }
  async function pageTimetable(el, _p, query) {
    const d = await api('GET', '/api/timetable');
    const subjOpts = [...new Set(d.rows.flatMap((r) => d.week.flatMap((w) => r.days[w].map((c) => c.subject))))];
    const fT = query.t || '', fS = query.s || '';
    const rows = d.rows.filter((r) => !fT || String(r.teacher_id || 0) === fT);
    const show = (c) => !fS || c.subject === fS;
    const link = (o) => `#/timetable?${new URLSearchParams({ t: fT, s: fS, ...o })}`;
    const card = (c) => `<button class="tt-card subj-${h(c.subject)}" data-tc="${c.id}"><b>${h(c.name)}</b>
      <span>🕒 ${h(c.start || '?')}${c.end ? ` ~ ${h(c.end)}` : ''}</span><span>👥 ${c.n}명${c.room ? ` · ${h(c.room)}` : ''}</span></button>`;
    el.innerHTML = `
      <div class="page-head"><div><h1>📅 선생님 시간표</h1><p>선생님마다 요일별 수업을 한눈에 봐요. 반을 누르면 학생 명단이 나와요. 시간·요일은 <a href="#/courses">반 관리</a>에서 바꿔요.</p></div>
        <div class="row"><select id="ttT" style="width:auto"><option value="">선생님 전체</option>${d.rows.map((r) => `<option value="${r.teacher_id || 0}" ${String(r.teacher_id || 0) === fT ? 'selected' : ''}>${h(r.name)}</option>`).join('')}</select>
          <select id="ttS" style="width:auto"><option value="">과목 전체</option>${subjOpts.map((x) => `<option ${x === fS ? 'selected' : ''}>${h(x)}</option>`).join('')}</select>
          <button class="btn" id="ttXls">⬇ 엑셀</button></div></div>
      <div class="card tt-wrap"><table class="tt no-autoxls"><thead><tr><th class="tt-who">선생님</th>${d.week.map((w) => `<th class="${w === d.today ? 'tt-today' : ''}">${w}${w === d.today ? ' <small>오늘</small>' : ''}</th>`).join('')}</tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="tt-who"><div class="row" style="gap:8px;flex-wrap:nowrap">${r.teacher_id ? avatar(r.teacher_id, r.photo_v, r.name, 40) : ''}<div><b>${h(r.name)}${r.role === 'owner' ? ' <span class="small muted">원장</span>' : r.manager ? ' <span class="small muted">감독</span>' : ''}</b>
            ${r.phone ? `<div class="small muted">📞 ${h(fmtPhone(r.phone))}</div>` : ''}</div></div>
            <div class="row mt" style="gap:4px"><span class="chip">담당 ${r.students}명</span><span class="chip">수업 ${r.seats}명</span><span class="chip">반 ${r.courses}</span></div></td>
          ${d.week.map((w) => { const cs = r.days[w].filter(show); return `<td class="${w === d.today ? 'tt-today' : ''}">${cs.length ? cs.map(card).join('') : '<div class="tt-none">수업 없음</div>'}</td>`; }).join('')}</tr>`).join('') || `<tr><td colspan="8" class="empty">선생님이 없어요</td></tr>`}
      </tbody></table></div>
      <div class="small muted mt">담당 = 그 선생님 반을 듣는 학생 수(한 명은 한 번) · 수업 = 반마다 센 학생 수 합계</div>`;
    $('#ttT').onchange = (e) => (location.hash = link({ t: e.target.value }));
    $('#ttS').onchange = (e) => (location.hash = link({ s: e.target.value }));
    const all = new Map(d.rows.flatMap((r) => d.week.flatMap((w) => r.days[w].map((c) => [c.id, { ...c, teacher: r.name }]))));
    $$('[data-tc]', el).forEach((b) => (b.onclick = () => {
      const c = all.get(Number(b.dataset.tc));
      const days = d.week.map((w) => { const x = rows.flatMap((r) => r.days[w]).find((y) => y.id === c.id); return x ? `${w} ${x.start || ''}${x.end ? `~${x.end}` : ''}` : null; }).filter(Boolean);
      modal({ title: `${c.name} · ${c.n}명`, body: `<div class="small muted">${h(c.subject)} · ${h(c.teacher)}${c.room ? ` · ${h(c.room)}` : ''}<br>${h(days.join(' / '))}</div>
        <div class="tt-stu mt">${c.students.map((s) => `<a href="#/students/${s.id}" class="chip">${h(s.name)}${s.grade ? ` <span class="muted">${h(s.grade)}</span>` : ''}</a>`).join('') || '<div class="empty">학생이 없어요</div>'}</div>
        <div class="row mt"><a class="btn sm" href="#/attendance?course=${c.id}">출결·일지 보기</a></div>` });
    }));
    $('#ttXls').onclick = () => downloadXlsx(`선생님시간표.xlsx`, [{ name: '시간표', rows: [['선생님', '담당 학생', '수업 학생', ...d.week], ...rows.map((r) => [r.name, r.students, r.seats, ...d.week.map((w) => r.days[w].filter(show).map((c) => `${c.name} ${c.start || ''}${c.end ? `~${c.end}` : ''} (${c.n}명)`).join('\n'))])] }]);
  }
  // ───────── 문자 보내기 (학생·학부모·단체) ─────────
  function bulkMsgModal({ ids = [], schools = [], courses = [], school, grade, course }) {
    let checkedKey = null;
    const tgtDefault = ids.length ? 'selected' : course ? 'course' : school ? 'school' : 'all';
    modal({
      title: '✉ 문자 보내기', wide: true, submitText: '미리 보기',
      body: `
        <div class="field"><span>누구에게?</span>
          <div class="seg wrap">
            <label><input type="radio" name="target" value="selected" ${tgtDefault === 'selected' ? 'checked' : ''} ${ids.length ? '' : 'disabled'}> 고른 학생 ${ids.length}명</label>
            <label><input type="radio" name="target" value="course" ${tgtDefault === 'course' ? 'checked' : ''}> 반별</label>
            <label><input type="radio" name="target" value="school" ${tgtDefault === 'school' ? 'checked' : ''}> 학교별</label>
            <label><input type="radio" name="target" value="all" ${tgtDefault === 'all' ? 'checked' : ''}> 재원생 전체</label>
          </div></div>
        <label class="field" data-t="course"><span>반</span><select name="course_id">${courses.map((c) => `<option value="${c.id}" ${String(course) === String(c.id) ? 'selected' : ''}>${h(c.subject)} · ${h(c.name)}</option>`).join('')}</select></label>
        <div class="grid g2" data-t="school"><label class="field"><span>학교</span><select name="school">${schools.map((x) => `<option ${school === x ? 'selected' : ''}>${h(x)}</option>`).join('')}</select></label>
          <label class="field"><span>학년 <span class="muted small">(비우면 전 학년)</span></span><input type="text" name="grade" value="${h(grade || '')}" placeholder="예: 중2"></label></div>
        <div class="field"><span>받는 사람</span>
          <div class="seg"><label><input type="radio" name="to" value="parent" checked> 학부모</label><label><input type="radio" name="to" value="student"> 학생</label><label><input type="radio" name="to" value="both"> 학생 + 학부모</label></div>
          <div class="small muted">학부모는 학생 카드의 "문자 받을 분"(어머니/아버지/둘 다)에게 가요.</div></div>
        <label class="field"><span>내용 <span class="muted small">— {학생} 이라고 쓰면 학생 이름으로 바뀌어요 · <span id="mlen">0</span>자</span></span>
          <textarea name="text" style="min-height:150px" placeholder="[새솔학원] 안녕하세요, {학생} 학부모님.&#10;12월 휴강 안내드립니다…"></textarea></label>
        <div id="mPrev"></div>`,
      onOpen: (f) => {
        const sync = () => { const t = $('input[name=target]:checked', f).value; $$('[data-t]', f).forEach((x) => (x.style.display = x.dataset.t === t ? '' : 'none')); reset(); };
        const reset = () => { checkedKey = null; $('button[type=submit]', f).textContent = '미리 보기'; $('#mPrev', f).innerHTML = ''; };
        $$('input[name=target]', f).forEach((r) => (r.onchange = sync));
        $$('input[name=to]', f).forEach((r) => (r.onchange = reset));
        $$('select, input[name=grade]', f).forEach((x) => (x.oninput = reset));
        $('textarea', f).oninput = (e) => { $('#mlen', f).textContent = e.target.value.length; reset(); };
        sync();
      },
      onSubmit: async (d) => {
        if (!String(d.text || '').trim()) throw new Error('보낼 내용을 적어 주세요');
        const body = { target: d.target, to: d.to, text: d.text, ids, course_id: d.course_id, school: d.school, grade: d.grade };
        const key = JSON.stringify(body);
        const f = $('.modal form') || document;
        if (checkedKey !== key) {
          const p = await api('POST', '/api/messages/bulk', { ...body, preview: true });
          $('#mPrev').innerHTML = `<div class="howto mt"><b>${p.students}명</b>에게 문자 <b>${p.messages}통</b>이 가요${p.no_phone ? ` · <span class="red-t">번호가 없는 학생 ${p.no_phone}명은 빠져요</span>` : ''}
            <div class="small muted" style="margin-top:4px">${p.names.map(h).join(', ')}${p.students > p.names.length ? ' …' : ''}</div>
            <div class="small" style="margin-top:6px;white-space:pre-wrap;background:#fff;border-radius:8px;padding:8px">${h(p.sample || '')}</div>
            ${p.send_mode !== 'real' ? '<div class="small" style="color:var(--orange);margin-top:6px">지금은 <b>미리보기 모드</b>라서 실제로 가지 않고 발송 기록에만 남아요.</div>' : ''}</div>`;
          checkedKey = key;
          const btn = $('.modal button[type=submit]');
          btn.textContent = `${p.messages}통 보내기`;
          setTimeout(() => (btn.disabled = !p.messages));
          return true;
        }
        if (!confirm('정말 보낼까요? 보낸 문자는 취소할 수 없어요.')) return true;
        const r = await api('POST', '/api/messages/bulk', body);
        toast(`문자 ${r.sent}통 보냈어요${r.failed ? ` · 실패 ${r.failed}` : ''}`);
      },
    });
  }

  // 수납 기록 창 (학생 명부·학생 카드에서 함께 써요). 결제 방법은 여러 개 고를 수 있어요(나눠 낸 경우).
  const PAY_METHODS = { 교육비: ['계좌', '영주사랑 모바일', '영주사랑 상품권', '신용카드', '현금'], 교재비: ['계좌', '현금'] };
  function payModal({ sid, name, kind, amount, month, sub, done }) {
    modal({
      title: `${name ? name + ' · ' : ''}${kind} 수납`,
      submitText: '수납 기록하기',
      body: `${sub ? `<div class="small muted" style="margin-bottom:8px">${sub}</div>` : ''}
        ${kind === '교육비' ? `<label class="field"><span>몇 월 교육비인가요?</span><input type="month" name="month" value="${month || thisMonth()}" required></label>` : ''}
        <div class="grid g2"><label class="field"><span>받은 금액</span><input type="text" name="amount" inputmode="numeric" required value="${amount || ''}"></label>
        <label class="field"><span>받은 날</span><input type="date" name="paid_date" value="${todayStr()}" required></label></div>
        <div class="field"><span>결제 방법 <span class="muted small">(나눠 냈으면 여러 개 눌러 주세요)</span></span>
          <div class="days paym">${PAY_METHODS[kind].map((m, i) => `<label class="${i ? '' : 'on'}"><input type="checkbox" name="pm" value="${m}" ${i ? '' : 'checked'}> ${m}</label>`).join('')}</div></div>
        <label class="field"><span>메모 <span class="muted small">${kind === '교재비' ? '(어떤 교재인지, 입금자 이름 등)' : '(입금자 이름, 나눠 낸 금액 등)'}</span></span><input type="text" name="memo" placeholder="${kind === '교재비' ? '예: 쎈 중2-1, 엄마 이름으로 입금' : '예: 영주사랑 20만 + 카드 10만'}"></label>`,
      onOpen: (f) => {
        $$('.paym input', f).forEach((c) => (c.onchange = () => c.parentElement.classList.toggle('on', c.checked)));
      },
      onSubmit: async (d, f) => {
        const methods = $$('.paym input:checked', f).map((c) => c.value);
        if (!methods.length) throw new Error('결제 방법을 하나 이상 눌러 주세요');
        await api('POST', `/api/students/${sid}/payments`, { kind, month: d.month, amount: d.amount, paid_date: d.paid_date, memo: d.memo, methods });
        toast(`${name || ''} ${kind} ${won(Number(String(d.amount).replace(/[^\d]/g, '')))} 기록했어요`);
        done && done();
      },
    });
  }

  async function pageStudents(el, parts, query) {
    if (parts[0]) return pageStudent(el, Number(parts[0]));
    const st = query.status ?? '재원';
    const qs = new URLSearchParams(Object.entries({ status: st, q: query.q }).filter(([, v]) => v)).toString();
    const [{ students, view, month }, { courses }] = await Promise.all([api('GET', '/api/students' + (qs ? '?' + qs : '')), api('GET', '/api/courses').catch(() => ({ courses: [] }))]);
    const showT = students.some((x) => x.tuition || x.old_due), showB = view.bookpay;
    // 교육비 미납 = 이번 달 미납 + 밀린 교육비(퇴원생 등 직접 적어 둔 달)
    const tUnpaid = (x) => (x.tuition && (x.tuition.state === '미납' || x.tuition.state === '부분')) || !!x.old_due;
    const bUnpaid = (x) => x.book_due > 0;
    const pay = query.pay || (query.unpaid ? 'any' : '');
    const ko = (a, b) => String(a).localeCompare(String(b), 'ko', { numeric: true });
    // 학교급(초등·중등·고등) → 학년(초1~초6·중1~중3·고1~고3) → 학교
    const LV = { 초: '초등', 중: '중등', 고: '고등', 유: '유치' };
    const gk = (x) => {
      const g = String(x.grade || '').replace(/\s/g, ''), sc = String(x.school || '').replace(/\s/g, '');
      let m = g.match(/(유|초|중|고)(\d)/);
      if (m) return { lv: LV[m[1]], g: m[1] + m[2] };
      const n = (g.match(/(\d)/) || [])[1];
      const l = /초(등학교)?$|초등/.test(sc) ? '초' : /중(학교)?$/.test(sc) ? '중' : /고(등학교)?$|여고|고교/.test(sc) ? '고' : /유치|어린이집/.test(sc + g) ? '유' : /^초/.test(g) ? '초' : /^중/.test(g) ? '중' : /^고/.test(g) ? '고' : '';
      return { lv: l ? LV[l] : '', g: l && n ? l + n : '' };
    };
    for (const x of students) { const k = gk(x); x._lv = k.lv; x._g = k.g; }
    const LV_ORDER = ['유치', '초등', '중등', '고등'];
    const levels = LV_ORDER.filter((l) => students.some((x) => x._lv === l));
    const GR_ALL = { 유치: ['유5', '유6', '유7'], 초등: ['초1', '초2', '초3', '초4', '초5', '초6'], 중등: ['중1', '중2', '중3'], 고등: ['고1', '고2', '고3'] };
    const lvSel = query.level || '';
    const inLv = (x) => !lvSel || x._lv === lvSel;
    const grades = (lvSel ? GR_ALL[lvSel] || [] : LV_ORDER.flatMap((l) => GR_ALL[l])).filter((g) => students.some((x) => x._g === g));
    const schools = [...new Set(students.filter((x) => inLv(x) && (!query.grade || x._g === query.grade)).map((x) => x.school).filter(Boolean))].sort(ko);
    const nOf = (f) => students.filter(f).length;
    const myCourses = courses.filter((c) => c.active !== 0).sort((a, b) => ko(a.subject + a.name, b.subject + b.name));
    const list = students.filter((x) =>
      inLv(x) &&
      (!query.school || x.school === query.school) &&
      (!query.grade || x._g === query.grade) &&
      (!query.course || String(x.course_ids || '').split(',').includes(String(query.course))) &&
      (pay === 'tuition' ? tUnpaid(x) : pay === 'book' ? bUnpaid(x) : pay === 'any' ? tUnpaid(x) || bUnpaid(x) : true));
    const tChip = (t) => !t ? '' : t.state === '완납' ? '<span class="chip green">완납</span>' : t.state === '부분' ? `<span class="chip orange">${won(t.due)} 남음</span>` : t.state === '미납' ? '<span class="chip red">미납</span>' : '<span class="muted small">-</span>';
    const count = (k) => students.filter((s) => s.status === k).length;
    const canMsg = isOwner() || isManager();
    const nT = students.filter(tUnpaid).length, nB = students.filter(bUnpaid).length;
    el.innerHTML = `
      <div class="page-head"><div><h1>학생 명부</h1><p>${isOwner() ? '학생을 누르면 인적사항·상담·교재·수납이 한 화면에 나와요.' : isManager() ? '학원 전체 학생이에요. 학생을 누르면 학생 카드가 열려요.' : '내 반 학생만 보여요. 학생을 누르면 학생 카드가 열려요.'}</p></div>
        <div class="row">${canMsg ? '<button class="btn" id="msgBtn">✉ 문자 보내기</button>' : ''}<button class="btn" id="xlsBtn">⬇ 엑셀</button>${canEditStudents() ? '<button class="btn" id="bulk">여러 명 한꺼번에 추가</button><button class="btn primary" id="add">＋ 학생 등록</button>' : ''}</div></div>
      <div class="card">
        <form class="row" id="filter">
          <div class="tabs">${[['재원', '재원생'], ['휴원', '휴원생'], ['퇴원', '퇴원생'], ['', '전체']].map(([v, l]) => `<button type="button" class="btn sm ${st === v ? 'primary' : ''}" data-st="${v}">${l}</button>`).join('')}</div>
          <span class="space"></span>
          <input type="search" name="q" placeholder="${view.parents ? '학생·부모님 이름, 학교, 번호 뒷자리' : '이름·학교 검색'}" value="${h(query.q || '')}" style="width:${view.parents ? 250 : 180}px">
          <button class="btn">찾기</button>
        </form>
        <div class="row mt filters" style="gap:8px">
          <div class="tabs">${[['', '전체'], ...levels.map((l) => [l, l])].map(([v, l]) => `<button type="button" class="btn sm ${lvSel === v ? 'primary' : ''}" data-lv="${v}">${l} <span class="small">${v ? nOf((x) => x._lv === v) : students.length}</span></button>`).join('')}</div>
          <select id="fGrade"><option value="">학년 전체</option>${grades.map((x) => `<option value="${x}" ${query.grade === x ? 'selected' : ''}>${x} (${nOf((s2) => s2._g === x)}명)</option>`).join('')}</select>
          <select id="fSchool"><option value="">학교 전체</option>${schools.map((x) => `<option ${query.school === x ? 'selected' : ''}>${h(x)}</option>`).join('')}</select>
          <select id="fCourse"><option value="">반 전체</option>${myCourses.map((c) => `<option value="${c.id}" ${String(query.course) === String(c.id) ? 'selected' : ''}>${h(c.subject)} · ${h(c.name)}</option>`).join('')}</select>
          ${showT || showB || isOwner() ? `<div class="tabs">${[['', '전체'], ...(showT ? [['tuition', `교육비 미납 ${nT}`]] : []), ...(showB ? [['book', `교재비 미납 ${nB}`]] : [])].map(([v, l]) => `<button type="button" class="btn sm ${pay === v || (pay === 'any' && !v && false) ? 'primary' : ''} ${v ? 'warn-tab' : ''}" data-pay="${v}">${l}</button>`).join('')}${isOwner() ? `<button type="button" class="btn sm warn-tab ${st === '퇴원' && pay === 'any' ? 'primary' : ''}" id="leftUnpaid" title="퇴원한 학생 중 교재비·교육비가 남은 학생">🚪 퇴원생 미납</button>` : ''}</div>` : ''}
          ${lvSel || query.school || query.grade || query.course || pay ? '<button type="button" class="btn sm" id="fReset">조건 지우기</button>' : ''}
        </div>
        <div class="table-wrap mt"><table class="list">
          <thead><tr>${canMsg ? '<th style="width:30px"><input type="checkbox" id="selAll" title="모두 고르기"></th>' : ''}<th></th><th>이름</th><th>학교</th><th>학년</th>${view.birth ? '<th>생년월일</th>' : ''}<th>수강</th>${view.parents ? '<th>어머니 / 아버지</th>' : ''}${showT ? `<th>${Number(month.slice(5))}월 교육비</th>` : ''}${showB ? '<th>교재비</th>' : ''}<th>상태</th></tr></thead>
          <tbody>${list.map((s) => `<tr class="click" data-id="${s.id}">
            ${canMsg ? `<td class="nosel"><input type="checkbox" class="sel" value="${s.id}"></td>` : ''}
            <td style="width:44px">${sAvatar(s, 34)}</td>
            <td style="white-space:nowrap"><b>${h(s.name)}</b>${s.sibling_count ? ` <span class="chip gold" title="형제·자매가 함께 다녀요">형제 ${s.sibling_count}</span>` : ''}</td>
            <td style="white-space:nowrap">${h(s.school || '')}</td>
            <td style="white-space:nowrap">${h(s.grade || '')}</td>
            ${view.birth ? `<td class="small" style="white-space:nowrap">${h(s.birth_date || '')}</td>` : ''}
            <td class="small" style="min-width:180px">${h(s.courses || '-')}${s.extras ? s.extras.map((x) => ` <span class="chip">🧮 ${h(x)}</span>`).join('') : ''}</td>
            ${view.parents ? `<td class="small" style="white-space:nowrap">${s.mother_name ? `<b>${h(s.mother_name)}</b> ` : ''}${h(fmtPhone(s.mother_phone)) || '-'}<br>${s.father_name ? `<b>${h(s.father_name)}</b> ` : ''}${h(fmtPhone(s.father_phone)) || '-'}</td>` : ''}
            ${showT ? `<td style="white-space:nowrap">${tChip(s.tuition)}${s.old_due ? ` <a class="chip red" href="#/students/${s.id}" title="밀린 교육비: ${s.old_due.months.map((m) => Number(m.slice(5)) + '월').join(', ')}">밀린 ${won(s.old_due.total)}</a>` : ''}${isOwner() && s.tuition ? ` <button class="btn sm paybtn" data-payt="${s.id}">수납</button>` : ''}</td>` : ''}
            ${showB ? `<td style="white-space:nowrap">${s.book_due ? `<span class="chip red">${won(s.book_due)} 미납</span>` : s.book_total ? '<span class="chip green">정산</span>' : '<span class="muted small">-</span>'}${isOwner() ? ` <button class="btn sm paybtn" data-payb="${s.id}">수납</button>` : ''}</td>` : ''}
            <td>${statusChip(s.status)}${s.has_phone ? '' : ' <span class="chip red">번호 없음</span>'}</td></tr>`).join('')}</tbody>
        </table></div>
        ${list.length ? `<div class="small muted mt">${list.length}명${pay === 'tuition' ? ' (교육비 미납)' : pay === 'book' ? ' (교재비 미납)' : ''}${st === '' ? ` (재원 ${count('재원')} · 휴원 ${count('휴원')} · 퇴원 ${count('퇴원')})` : ''}${canMsg ? ' · <span id="selCount"></span>' : ''}</div>` : '<div class="empty">조건에 맞는 학생이 없어요</div>'}
      </div>`;
    const go = (patch) => {
      const q = { status: st, q: query.q, level: lvSel, school: query.school, grade: query.grade, course: query.course, pay, ...patch };
      location.hash = '#/students?' + new URLSearchParams(Object.entries(q).filter(([k, v]) => v || k === 'status').map(([k, v]) => [k, v ?? ''])).toString();
    };
    $$('[data-st]', el).forEach((b) => (b.onclick = () => go({ status: b.dataset.st })));
    $$('[data-pay]', el).forEach((b) => (b.onclick = () => go({ pay: b.dataset.pay })));
    $$('[data-lv]', el).forEach((b) => (b.onclick = () => go({ level: b.dataset.lv, grade: '', school: '' })));
    $('#fGrade').onchange = (e) => go({ grade: e.target.value, school: '' });
    $('#fSchool').onchange = (e) => go({ school: e.target.value });
    $('#fCourse').onchange = (e) => go({ course: e.target.value });
    if ($('#leftUnpaid')) $('#leftUnpaid').onclick = () => go({ status: '퇴원', pay: 'any' });
    if ($('#fReset')) $('#fReset').onclick = () => go({ level: '', school: '', grade: '', course: '', pay: '' });
    $('#filter').onsubmit = (e) => { e.preventDefault(); go({ q: new FormData(e.target).get('q') }); };
    $$('tr[data-id]', el).forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('.nosel')) return; location.hash = `#/students/${tr.dataset.id}`; }));
    const selected = () => $$('.sel:checked', el).map((c) => Number(c.value));
    const updSel = () => { if ($('#selCount')) $('#selCount').textContent = selected().length ? `${selected().length}명 골랐어요` : '문자를 보낼 학생은 왼쪽 칸을 눌러 고르세요'; };
    if (canMsg) {
      $$('.sel', el).forEach((c) => (c.onchange = updSel));
      $('#selAll').onchange = (e) => { $$('.sel', el).forEach((c) => (c.checked = e.target.checked)); updSel(); };
      updSel();
      $('#msgBtn').onclick = () => bulkMsgModal({ ids: selected(), schools, courses: myCourses, school: query.school, grade: query.grade, course: query.course });
    }
    $('#xlsBtn').onclick = () => {
      const head = ['이름', '학교', '학년', ...(view.birth ? ['생년월일'] : []), '수강', ...(view.parents ? ['학생 연락처', '어머니', '어머니 연락처', '아버지', '아버지 연락처'] : []), ...(showT ? [`${Number(month.slice(5))}월 교육비`, '받은 교육비', '남은 교육비'] : []), ...(showB ? ['교재비 합계', '받은 교재비', '교재비 미납'] : []), '상태'];
      const rows = list.map((s) => [s.name, s.school || '', s.grade || '', ...(view.birth ? [s.birth_date || ''] : []), [s.courses || '', ...(s.extras || [])].filter(Boolean).join(', '), ...(view.parents ? [fmtPhone(s.student_phone) || '', s.mother_name || '', fmtPhone(s.mother_phone) || '', s.father_name || '', fmtPhone(s.father_phone) || ''] : []),
        ...(showT ? (s.tuition ? [s.tuition.fee || 0, s.tuition.paid || 0, s.tuition.due || 0] : ['', '', '']) : []), ...(showB ? [s.book_total || 0, s.book_paid || 0, s.book_due || 0] : []), s.status]);
      const tag = [query.school, query.grade, pay === 'tuition' ? '교육비미납' : pay === 'book' ? '교재비미납' : '', st || '전체'].filter(Boolean).join('_');
      downloadXlsx(`학생명부_${tag}_${todayStr()}.xlsx`, [{ name: '학생 명부', rows: [head, ...rows] }]);
    };
    const byS = new Map(students.map((x) => [x.id, x]));
    const refresh = () => router();
    $$('[data-payt]', el).forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const x = byS.get(Number(b.dataset.payt));
      payModal({ sid: x.id, name: x.name, kind: '교육비', month, amount: x.tuition.due || '', sub: x.tuition.fee ? `${Number(month.slice(5))}월 수강료 ${won(x.tuition.fee)} 중 ${won(x.tuition.paid)} 받음${x.tuition.due ? ` · <b class="red-t">${won(x.tuition.due)} 남음</b>` : ''}` : '', done: refresh });
    }));
    $$('[data-payb]', el).forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const x = byS.get(Number(b.dataset.payb));
      payModal({ sid: x.id, name: x.name, kind: '교재비', amount: x.book_due || '', sub: x.book_due ? `교재비 <b class="red-t">${won(x.book_due)} 미납</b>${x.recent_books ? ` · ${h(x.recent_books)}` : ''}` : '', done: refresh });
    }));
    if (!canEditStudents()) return;
    $('#add').onclick = () => modal({ title: '학생 등록', wide: true, body: studentForm({ status: '재원' }), onSubmit: async (d) => { const r = await api('POST', '/api/students', d); toast('등록했어요'); location.hash = `#/students/${r.id}`; } });
    $('#bulk').onclick = () => {
      let checked = null; // 미리 보기를 마친 글
      modal({
        title: '여러 명 한꺼번에 추가', wide: true, submitText: '미리 보기',
        body: `
          <div class="howto">
            <b>엑셀에서 제목 줄까지 같이</b> 복사해서(Ctrl+C) 아래 칸에 붙여 넣어 주세요(Ctrl+V). 칸 순서는 상관없어요. 제목을 보고 알아서 맞춰요.
            <div class="small muted" style="margin-top:6px">알아듣는 제목: 이름 · 학교 · 학년 · 생년월일 · <b>학생 연락처</b> · 주소 · 아버지 성함 · 아버지 연락처 · 어머니 성함 · 어머니 연락처 · 문자 받을 분(어머니/아버지/둘 다) · 등록일 · 형제 · 특이사항</div>
            <div class="row" style="margin-top:8px"><label class="btn sm primary" style="cursor:pointer">📂 엑셀 파일로 올리기<input type="file" id="stuFile" accept=".xlsx,.csv" hidden></label>
            <a class="btn sm" href="/student-template.csv" download="학생등록양식.csv">⬇ 엑셀 양식 내려받기</a><span class="small muted" id="stuFileName"></span></div>
          </div>
          <textarea name="text" style="min-height:200px;font-family:inherit" placeholder="이름	학교	학년	생년월일	주소	어머니 성함	어머니 연락처	아버지 성함	아버지 연락처&#10;홍길동	대치중	중2	2012-05-14	서울 강남구 …	김영희	010-1234-5678	홍판서	010-2345-6789"></textarea>
          <div id="bulkPreview"></div>`,
        onOpen: (f) => {
          const ta = $('textarea', f);
          ta.oninput = () => { checked = null; $('button[type=submit]', f).textContent = '미리 보기'; $('#bulkPreview', f).innerHTML = ''; };
          // 엑셀 파일을 읽어서 칸에 채우고 바로 미리 보기
          $('#stuFile', f).onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try {
              const grid = /\.csv$/i.test(file.name) ? (await file.text()).split(/\r?\n/).map((l) => l.split(',')) : await readXlsx(file);
              const hi = grid.findIndex((r) => r.some((c) => /이름|성명|학생명/.test(String(c))));
              const head = hi >= 0 ? grid[hi].map((c) => String(c).replace(/\s/g, '')) : [];
              const dateCols = head.map((h) => /생년월일|생일|등록일|입학일/.test(h));
              const lines = grid.slice(Math.max(0, hi))
                .map((r, i) => r.map((c, k) => (i > 0 && dateCols[k] ? excelDate(c) : String(c ?? '')).replace(/[\t\r\n]+/g, ' ').trim()).join('\t'))
                .filter((l) => l.replace(/\t/g, '').trim());
              ta.value = lines.join('\n');
              $('#stuFileName', f).textContent = file.name;
              ta.oninput();
              f.requestSubmit();
            } catch (err) { $('.err', f).textContent = err.message; }
            e.target.value = '';
          };
        },
        onSubmit: async (d, f) => {
          if (checked !== d.text) {
            const p = await api('POST', '/api/students/bulk', { text: d.text, preview: true });
            const cols = ['name', 'school', 'grade', 'birth_date', 'student_phone', 'address', 'mother_name', 'mother_phone', 'father_name', 'father_phone', 'sms_target', 'enrolled_date', 'sibling_note', 'memo'];
            const label = { name: '이름', school: '학교', grade: '학년', birth_date: '생년월일', student_phone: '학생 연락처', address: '주소', mother_name: '어머니', mother_phone: '어머니 연락처', father_name: '아버지', father_phone: '아버지 연락처', sms_target: '문자', enrolled_date: '등록일', sibling_note: '형제', memo: '특이사항' };
            const used = cols.filter((c) => p.rows.some((r) => r[c]));
            const ignored = p.columns.filter((c) => !c.label).map((c) => c.header).filter(Boolean);
            $('#bulkPreview', f).innerHTML = `
              <div class="mt"><b>미리 보기</b> — 모두 <b>${p.total}명</b>${p.total > p.rows.length ? ` (앞의 ${p.rows.length}명만 보여요)` : ''}${p.hasHeader ? '' : ' · <span style="color:var(--orange)">제목 줄이 없어서 "이름, 학교, 학년, 어머니 연락처, 아버지 연락처" 순서로 읽었어요</span>'}</div>
              ${p.hasHeader ? `<div class="small muted">칸 맞춤: ${p.columns.filter((c) => c.label).map((c) => `${h(c.header)} → <b>${h(c.label)}</b>`).join(' · ')}</div>` : ''}
              ${ignored.length ? `<div class="small" style="color:var(--orange)">읽지 않은 칸: ${ignored.map(h).join(', ')}</div>` : ''}
              <div class="table-wrap" style="margin-top:6px"><table class="list"><thead><tr>${used.map((c) => `<th>${label[c]}</th>`).join('')}</tr></thead>
              <tbody>${p.rows.map((r) => `<tr>${used.map((c) => `<td class="small">${h(c.endsWith('phone') ? fmtPhone(r[c]) : r[c] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
              ${p.warnings.length ? `<div class="small" style="color:var(--orange);margin-top:6px">${p.warnings.map(h).join('<br>')}</div>` : ''}
              <div class="small muted" style="margin-top:6px">칸이 잘 맞았으면 <b>이대로 등록하기</b>를 눌러 주세요. 틀렸으면 엑셀 제목을 고쳐서 다시 붙여 넣어 주세요.</div>`;
            checked = d.text;
            $('button[type=submit]', f).textContent = `이대로 ${p.total}명 등록하기`;
            return true; // 창을 닫지 않아요
          }
          const r = await api('POST', '/api/students/bulk', { text: d.text });
          toast(`${r.added}명 등록했어요`);
          reload();
        },
      });
    };
  }

  async function pageStudent(el, id) {
    const d = await api('GET', `/api/students/${id}`);
    const s = d.student, v = d.view, own = isOwner(), edit = canEditStudents();
    libStudentCard(el, id); // 📖 읽은 책 카드 (화면이 그려지면 채워요)
    examStudentCard(el, s); // 🏆 시험 점수 카드
    const LIM = !!d.limited; // 감독: 인적사항·연락처·출결·영단어·재시험만
    const tz = todayStr();
    const since30 = (() => { const t = new Date(); t.setDate(t.getDate() - 30); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; })();
    const att30 = d.attendance.filter((a) => a.date >= since30);
    const absent30 = att30.filter((a) => a.status === '결석').length;
    const late30 = att30.filter((a) => a.status === '지각' || a.status === '조퇴').length;
    const rate = att30.length ? Math.round(((att30.length - absent30) / att30.length) * 100) : null;
    const pendingFollow = d.consultations.filter((k) => k.follow_up && !k.follow_up_done);
    const openFlags = d.flags.filter((f) => !f.resolved);
    const lastLog = d.logs[0];
    const mm = Number(d.month.slice(5));
    const ts = d.tuition_status, bs = d.book_status;

    const info = [
      v.birth && ['생년월일', s.birth_date ? `${h(s.birth_date)} <span class="muted small">(${ageOf(s.birth_date)})</span>` : '-'],
      ['학교·학년', `${h(s.school || '-')} ${h(s.grade || '')}`],
      v.parents && ['학생 연락처', h(fmtPhone(s.student_phone)) || '-'],
      v.address && ['주소', h(s.address || '-')],
      v.parents && ['아버지', `${h(s.father_name || '')} ${h(fmtPhone(s.father_phone)) || (s.father_name ? '' : '-')}${s.sms_target === '아버지' || s.sms_target === '둘 다' ? ' <span class="chip green">문자 받음</span>' : ''}`],
      v.parents && ['어머니', `${h(s.mother_name || '')} ${h(fmtPhone(s.mother_phone)) || (s.mother_name ? '' : '-')}${(s.sms_target || '어머니') === '어머니' || s.sms_target === '둘 다' ? ' <span class="chip green">문자 받음</span>' : ''}`],
      isOwner() && s.cr_no && ['현금영수증', `발급번호 ${h(s.cr_no)}`],
      ['등록일', h(s.enrolled_date || '-')],
      s.status !== '재원' && [`${s.status}`, `${h(s.status_date || '')} ${v.memo ? h(s.status_reason || '') : ''}`],
      v.memo && ['특이사항', `<span style="white-space:pre-wrap">${h(s.memo || '-')}</span>`],
    ].filter(Boolean);

    // ── 타임라인: 모든 기록을 날짜순으로
    const tl = [];
    for (const k of d.consultations) tl.push({ type: '상담', date: k.date, subject: k.subject || '공통', html: `
      <div class="row"><span class="chip">${h(k.kind)}</span>${withAvatar(k.teacher_id, k.teacher_photo_v, k.teacher_name, 20)}</div>
      <div class="content" style="white-space:pre-wrap">${h(k.content)}</div>${transcriptBox(k)}${k.follow_up ? `<div class="follow ${k.follow_up_done ? 'done' : ''}">📌 ${h(k.follow_up)}${followDate(k)}</div>` : ''}` });
    for (const l of d.logs) tl.push({ type: '수업 일지', date: l.date, subject: l.subject, html: `
      <div class="row"><b>${h(l.course_name)}</b>${l.att_status ? statusChip(l.att_status) : ''}${withAvatar(l.teacher_id, l.teacher_photo_v, l.teacher_name, 20)}</div>
      ${l.books ? `<div class="small">📘 ${h(l.books)}</div>` : ''}${l.content ? `<div class="content">📖 ${h(l.content)}</div>` : ''}${(() => { try { const e = JSON.parse(l.extras || '{}'); const k = Object.keys(e); return k.length ? `<div class="chips" style="margin-top:4px">${k.map((x) => `<span class="chip">${h(x)}: ${h(e[x])}</span>`).join('')}</div>` : ''; } catch { return ''; } })()}${l.homework ? `<div class="content small">✏️ 숙제: ${h(l.homework)}</div>` : ''}${l.hw || l.achieve ? `<div class="row" style="margin-top:4px">${l.hw ? `<span class="chip ${l.hw === '×' ? 'red' : l.hw === '△' ? 'orange' : 'green'}">숙제 ${h(l.hw)}</span>` : ''}${l.achieve ? `<span class="chip blue">성취도 ${h(l.achieve)}</span>` : ''}</div>` : ''}${l.note ? `<div class="follow">🗒️ ${h(l.note)}</div>` : ''}` });
    const logged = new Set(d.logs.map((l) => `${l.date}|${l.course_name}`));
    for (const a of d.attendance) if (a.status !== '출석' && !logged.has(`${a.date}|${a.course_name}`)) tl.push({ type: '출결', date: a.date, subject: a.subject, html: `<div class="row">${statusChip(a.status)}<span>${h(a.course_name)}</span><span class="small muted">${h(a.memo || '')}</span></div>` });
    for (const f of d.feedbacks) tl.push({ type: '피드백', date: (f.sent_at || f.updated_at || '').slice(0, 10), subject: f.subject, html: `<div class="row"><b>${h(f.period_title)}</b>${statusChip(f.status)}</div><div class="content small">${h(f.content)}</div>` });
    for (const b of d.books || []) tl.push({ type: '교재', date: b.date, subject: b.subject || '공통', html: `<div class="row">${b.book_id ? bookImg(b.book_id, b.book_image_v, 26) : ''}<b>${h(b.title)}</b><span class="small muted">${b.qty}권 · ${won(b.price)} · ${h(b.given_by_name || '')}</span></div>` });
    for (const p of [...(d.tuition || []), ...(d.bookpay || [])]) tl.push({ type: '수납', date: p.paid_date, subject: '공통', html: `<div class="row"><b>${h(p.kind)}</b>${p.month ? `<span class="small muted">${h(p.month)}분</span>` : ''}<b>${won(p.amount)}</b><span class="small muted">${h(p.method || '')} ${h(p.memo || '')}</span></div>` });
    for (const w of d.words || []) tl.push({ type: '단어시험', date: w.date, subject: '영어', html: `<div class="row"><span class="wchip ${w.passed ? 'ok' : 'no'}">${w.attempt > 1 ? '재시험 ' : ''}${w.score}/${w.total} ${w.passed ? '✓ 통과' : '✗ 불통'}</span><span class="small muted">${h(w.book || '')} ${h(w.range || '')} · ${h(w.teacher_name || '')}</span>${w.photo_v ? `<a href="/api/word/photos/${w.id}?v=${w.photo_v}" target="_blank" class="small">📷 시험지</a>` : ''}</div>${w.memo ? `<div class="small">${h(w.memo)}</div>` : ''}` });
    for (const b of d.bills || []) tl.push({ type: '청구서', date: (b.sent_at || '').slice(0, 10), subject: '공통', html: `<div class="row"><b>${Number(b.month.slice(5))}월 ${b.kind === 'book' ? '교재비' : b.kind === 'tuition' ? '교육비' : ''} 청구서 ${won(b.total)}</b>${statusChip(b.status)}<span class="small muted">${h(b.sent_by_name || '')}</span></div>` });
    for (const x of d.subjects || []) {
      if (x.start_date) tl.push({ type: '등록·퇴원', date: x.start_date, subject: x.subject, html: `<div class="row"><b>${h(x.subject)} 등록</b></div>` });
      if (x.end_date) tl.push({ type: '등록·퇴원', date: x.end_date, subject: x.subject, html: `<div class="row"><b>${h(x.subject)} 퇴원</b></div>` });
    }
    for (const f of d.flags) tl.push({ type: '걱정 표시', date: (f.created_at || '').slice(0, 10), subject: '공통', html: `<div class="row">${f.resolved ? '<span class="chip">해결됨</span>' : '<span class="chip red">진행 중</span>'}<b>${h(f.reason)}</b><span class="small muted">${h(f.created_by_name || '')}</span></div>${f.resolution ? `<div class="small muted">→ ${h(f.resolution)}</div>` : ''}` });
    tl.sort((x, y) => (y.date || '').localeCompare(x.date || ''));
    const ICON = { 상담: '💬', '수업 일지': '📘', 단어시험: '🔤', 출결: '⏰', 피드백: '📝', 교재: '📚', 수납: '💳', 청구서: '🧾', '등록·퇴원': '🚪', '걱정 표시': '🚨' };
    const types = Object.keys(ICON).filter((t) => tl.some((x) => x.type === t));
    const tlSubjects = [...new Set(tl.map((x) => x.subject).filter((x) => x && x !== '공통'))];
    let lastMonth = '';
    const tlHtml = tl.map((x) => {
      const m = (x.date || '').slice(0, 7);
      const head = m !== lastMonth ? ((lastMonth = m), `<div class="tl-month" data-month>${m ? `${m.slice(0, 4)}년 ${Number(m.slice(5))}월` : '날짜 없음'}</div>`) : '';
      return `${head}<div class="tl-item" data-type="${h(x.type)}" data-subject="${h(x.subject || '공통')}">
        <div class="tl-date">${x.date ? prettyDate(x.date) : ''}</div>
        <div class="tl-dot">${ICON[x.type]}</div>
        <div class="tl-body"><div class="small muted">${h(x.type)}${x.subject && x.subject !== '공통' ? ' · ' + h(x.subject) : ''}</div>${x.html}</div></div>`;
    }).join('');

    const tile = (label, big, sub, tone = '') => `<div class="card stat ${tone}"><div class="label">${label}</div><div class="num" style="font-size:22px">${big}</div><div class="sub">${sub}</div></div>`;
    const tiles = [
      tile('✅ 최근 30일 출석', rate == null ? '-' : `${rate}<small>%</small>`, `결석 ${absent30} · 지각/조퇴 ${late30}`, absent30 >= 2 ? 'warn' : ''),
      ts && tile(`💳 ${mm}월 교육비`, ts.state === '완납' ? '완납' : ts.state === '부분' ? `${won(ts.due)} 남음` : ts.state === '미납' ? '미납' : '-', ts.fee ? `${won(ts.fee)} 중 ${won(ts.paid)} 납부` : '수강료 미정', ts.state === '미납' || ts.state === '부분' ? 'warn' : ''),
      bs && tile('📚 교재비', bs.due ? `${won(bs.due)} 미납` : '정산 완료', `배부 ${won(bs.total)} · 납부 ${won(bs.paid)}`, bs.due ? 'warn' : ''),
      tile('💬 상담', d.consultations[0] ? prettyDate(d.consultations[0].date) : '없음', pendingFollow.length ? `📌 할 일 ${pendingFollow.length}건 남음` : `모두 ${d.consultations.length}건`),
      (() => { const l30 = d.logs.filter((l) => l.date >= since30); const x = l30.filter((l) => l.hw === '×').length, p = l30.filter((l) => l.hw === '△').length, chk = l30.filter((l) => l.hw).length;
        const ach = l30.filter((l) => l.achieve); const last = ach[0];
        return tile('✏️ 숙제·성취도 (30일)', chk ? `×${x}<small> / ${chk}번</small>` : '-', `${p ? `일부 ${p}번 · ` : ''}${last ? `최근 성취도 ${h(last.achieve)}` : lastLog ? '최근 수업 ' + prettyDate(lastLog.date) : '수업 일지가 아직 없어요'}`, x >= 3 ? 'warn' : ''); })(),
      (d.words || []).length && (() => { const w30 = d.words.filter((w) => w.date >= since30 && w.attempt === 1); const p = w30.filter((w) => w.passed).length; const re = d.words.filter((w) => w.date >= since30 && w.attempt > 1).length;
        return tile('🔤 단어시험 (30일)', w30.length ? `${Math.round((p / w30.length) * 100)}<small>% 통과</small>` : '-', `본시험 ${w30.length}번 · 재시험 ${re}번`, w30.length && p / w30.length < 0.7 ? 'warn' : ''); })(),
      tile('🚨 이탈 신호', openFlags.length ? `${openFlags.length}건` : '없음', openFlags.length ? h(openFlags[0].reason) : '걱정 표시 없음', openFlags.length ? 'warn' : ''),
    ].filter(Boolean).filter((t) => !LIM || /최근 30일 출석|단어시험/.test(t));

    // 감독용: 출결 기록 · 영단어 결과 · 재시험 일정
    const openRe = (d.words || []).filter((w) => !w.passed && hasRetest(w.book, s.grade) && !(d.words || []).some((x) => (x.parent_id || x.id) === (w.parent_id || w.id) && x.attempt > w.attempt));
    const reLabel = (at) => { if (!at) return '날짜 정하는 중'; const [dd, t] = at.split(' '); if (!t) return `${prettyDate(dd)} 기타`; const [hh, mn] = t.split(':').map(Number); return `${prettyDate(dd)} ${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}시${mn ? ` ${mn}분` : ''}`; };
    const limHtml = !LIM ? '' : `
      <div class="grid g2 mt">
        <div class="card"><h2>✅ 출결 기록 <span class="small muted">최근 180일</span></h2>
          ${d.attendance.length ? `<div class="table-wrap"><table class="list"><thead><tr><th>날짜</th><th>반</th><th>출결</th><th>메모</th></tr></thead><tbody>${d.attendance.slice(0, 120).map((a) => `<tr><td style="white-space:nowrap">${prettyDate(a.date)}</td><td>${h(a.course_name || '')}</td><td>${statusChip(a.status)}</td><td class="small">${h(a.memo || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">출결 기록이 없어요</div>'}</div>
        <div class="card"><h2>🔤 재시험 일정</h2>
          ${openRe.length ? openRe.map((w) => `<div class="s-item ${w.retest_at && w.retest_at.slice(0, 10) < tz ? 'bad' : ''}"><div class="s-main"><b>${h(w.book || '영단어')} ${h(w.range || '')}</b><div class="small muted">${h(w.course_name || '')} · ${w.score}/${w.total} ✗ · ${prettyDate(w.date)}${w.retest_memo ? ` · ${h(w.retest_memo)}` : ''}</div></div><div class="s-when">${h(reLabel(w.retest_at))}</div></div>`).join('') : '<div class="empty">재시험이 없어요</div>'}
          <h2 class="mt">📝 영단어 결과</h2>
          ${(d.words || []).length ? `<div class="table-wrap"><table class="list"><thead><tr><th>날짜</th><th>교재·범위</th><th>점수</th><th>결과</th></tr></thead><tbody>${d.words.slice(0, 60).map((w) => `<tr><td style="white-space:nowrap">${prettyDate(w.date)}</td><td>${h(w.book || '')} ${h(w.range || '')}</td><td>${w.score}/${w.total}</td><td>${w.passed ? '<span class="chip green">통과</span>' : '<span class="chip red">불통</span>'}${w.attempt > 1 ? ` <span class="small muted">${w.attempt - 1}차 재시험</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">단어시험 기록이 없어요</div>'}</div>
      </div>`;

    // ── 학습 기록: 성취도 누적(강사·날짜) / 숙제 30일 / 상담 누적
    const achList = (d.achieves || []).filter((x) => x.achieve || x.note || x.progress);
    const hw30 = (d.achieves || []).filter((x) => x.hw && x.date >= since30);
    const hwc = d.hw_checks || [];
    const hwcOpen = hwc.filter((x) => x.status !== '○' && !x.done_at);
    const achTeachers = [...new Map(achList.map((x) => [x.teacher_id, x.teacher_name])).entries()];
    const achCount = (list) => ['상', '중', '하'].map((k) => `<span class="ach-dot ach-${k}">${k}</span>${list.filter((x) => x.achieve === k).length}번`).join(' &nbsp; ');
    const achRows = (list) => list.map((x) => `<tr data-ateacher="${x.teacher_id || ''}"><td style="white-space:nowrap">${prettyDate(x.date)}</td><td>${x.achieve ? `<span class="ach-dot ach-${h(x.achieve)}">${h(x.achieve)}</span>` : '<span class="muted small">-</span>'}</td>
        <td style="white-space:nowrap"><span class="chip">${h(x.subject)}</span> ${h(x.course_name)}${x.lessons ? `<div style="margin-top:3px">${lessonText(x.lessons)}</div>` : ''}${x.toc_lessons ? `<div style="margin-top:3px">${tocText(x.toc_lessons)}</div>` : ''}${x.progress ? `<div class="small" style="margin-top:3px">📘 ${(() => { try { return JSON.parse(x.progress).map((p) => h([p.book, p.memo].filter(Boolean).join(' '))).join(' / '); } catch { return ''; } })()}</div>` : ''}${x.hw_items ? `<div class="small muted">✏️ ${(() => { try { return JSON.parse(x.hw_items).map((p) => h([p.book, p.memo].filter(Boolean).join(' '))).join(' / '); } catch { return ''; } })()}</div>` : ''}</td><td style="white-space:nowrap">${withAvatar(x.teacher_id, x.teacher_photo_v, x.teacher_name || '-', 20)}</td><td class="small">${h(x.note || '')}</td></tr>`).join('');
    const achHtml = achList.length ? `
        <div class="row small"><span>모두 ${achList.length}번 · ${achCount(achList)}</span><span class="space"></span>
          <span class="muted">최근 흐름</span> ${achList.filter((x) => x.achieve).slice(0, 12).reverse().map((x) => `<span class="ach-dot ach-${h(x.achieve)}" title="${h(x.date)} ${h(x.teacher_name || '')}">${h(x.achieve)}</span>`).join('')}</div>
        ${achTeachers.length > 1 ? `<div class="rtabs no-print mt"><button class="btn sm primary" data-ateach="">모든 선생님</button>${achTeachers.map(([tid, tn]) => `<button class="btn sm" data-ateach="${tid || ''}">${h(tn || '-')} ${achList.filter((x) => x.teacher_id === tid).length}</button>`).join('')}</div>` : ''}
        <div class="table-wrap mt"><table class="list"><thead><tr><th>날짜</th><th>성취도</th><th>반 · 수업</th><th>선생님</th><th>선생님 메모</th></tr></thead><tbody id="achBody">${achRows(achList)}</tbody></table></div>`
      : '<div class="empty">아직 성취도 기록이 없어요. 선생님이 수업 일지에서 상·중·하를 누르면 여기에 쌓여요.</div>';
    const hwcHtml = hwc.length ? `
        <div class="row small"><b>숙제 건별 기록 (최근 60일)</b><span class="space"></span>${hwcOpen.length ? `<span class="chip red">지금 밀린 숙제 ${hwcOpen.length}건</span>` : '<span class="chip green">밀린 숙제 없음</span>'}
          <span class="muted">○ ${hwc.filter((x) => x.status === '○').length} · 늦게 해 옴 ${hwc.filter((x) => x.done_at).length} · △× ${hwc.filter((x) => x.status !== '○').length}</span></div>
        <div class="table-wrap mt-s"><table class="list"><thead><tr><th>검사한 날</th><th>숙제</th><th>결과</th><th>반</th><th>검사한 선생님</th></tr></thead><tbody>${hwc.map((x) => `<tr>
          <td style="white-space:nowrap">${prettyDate(x.check_date)}</td><td>${h(x.item_text || '')}<div class="small muted">${prettyDate(x.src_date)} 숙제</div></td>
          <td style="white-space:nowrap"><span class="chip ${x.status === '○' ? 'green' : x.status === '△' ? 'orange' : 'red'}">${x.status}</span>${x.done_at ? ` <span class="small green-t">✓ ${prettyDate(x.done_at.slice(0, 10))} 해 옴</span>` : x.status !== '○' ? ' <span class="small red-t">밀림</span>' : ''}</td>
          <td style="white-space:nowrap">${h(x.course_name)}</td><td style="white-space:nowrap">${h(x.teacher_name || '')}</td></tr>`).join('')}</tbody></table></div>` : '';
    const hwHtml = hwcHtml + (hw30.length ? `
        <div class="small mt">${hwcHtml ? "<b>수업별 요약</b> · " : ""}최근 30일 숙제 검사 ${hw30.length}번 · ${['○', '△', '×'].map((k) => `${k} ${hw30.filter((x) => x.hw === k).length}번`).join(' · ')}</div>
        <div class="table-wrap mt"><table class="list"><thead><tr><th>날짜</th><th>숙제</th><th>반</th><th>선생님</th><th>메모</th></tr></thead><tbody>${hw30.map((x) => `<tr><td style="white-space:nowrap">${prettyDate(x.date)}</td>
          <td><span class="chip ${x.hw === '×' ? 'red' : x.hw === '△' ? 'orange' : 'green'}">${h(x.hw)}</span></td><td style="white-space:nowrap"><span class="chip">${h(x.subject)}</span> ${h(x.course_name)}</td>
          <td style="white-space:nowrap">${withAvatar(x.teacher_id, x.teacher_photo_v, x.teacher_name || '-', 20)}</td><td class="small">${h(x.note || '')}</td></tr>`).join('')}</tbody></table></div>`
      : hwcHtml ? '' : '<div class="empty">최근 30일 동안 숙제 검사 기록이 없어요</div>');
    const conHtml = d.consultations.length ? d.consultations.map((k) => `
        <div class="todo-item"><div style="min-width:96px" class="small"><b>${prettyDate(k.date)}</b></div><div style="flex:1">
          <div class="row" style="gap:6px"><span class="chip">${h(k.kind)}</span>${k.subject ? `<span class="chip">${h(k.subject)}</span>` : ''}${withAvatar(k.teacher_id, k.teacher_photo_v, k.teacher_name, 20)}</div>
          <div style="white-space:pre-wrap;margin-top:4px">${h(k.content)}</div>${transcriptBox(k)}${k.follow_up ? `<div class="follow ${k.follow_up_done ? 'done' : ''}">📌 ${h(k.follow_up)}${followDate(k)}</div>` : ''}</div></div>`).join('')
      : '<div class="empty">상담 기록이 없어요. 위의 [💬 상담 기록]으로 남겨 주세요.</div>';

    const olList = d.online || [];
    const olOpen = olList.filter((t) => t.overdue && t.status !== '○' && !t.done_late_at).length;
    const olDue = olList.filter((t) => t.status || t.overdue);
    const olRate = olDue.length ? Math.round((olList.filter((t) => t.status === '○').length / olDue.length) * 100) : null;
    const olHtml = olList.length ? `<div class="row small"><span>LEDDI 과제 ${olList.length}개 · ○ ${olList.filter((t) => t.status === '○').length} · △ ${olList.filter((t) => t.status === '△').length} · × ${olList.filter((t) => t.status === '×').length}${olRate != null ? ` · 이행률 <b>${olRate}%</b>` : ''}</span><span class="space"></span>${olOpen ? `<span class="chip red">지금 밀린 과제 ${olOpen}개</span>` : '<span class="chip green">밀린 과제 없음</span>'}${isOwner() ? ' <a class="btn sm no-print" href="#/online">LEDDI 과제 →</a>' : ''}</div>
        <div class="table-wrap mt"><table class="list"><thead><tr><th>낸 날</th><th>과제</th><th>마감</th><th>결과</th><th>메모</th></tr></thead><tbody>${olList.map((t) => `<tr>
          <td style="white-space:nowrap">${prettyDate(t.assigned_date)}</td><td><b>${h(t.title)}</b><div class="small muted">${h(t.course_name)}</div></td><td style="white-space:nowrap" class="small">${t.due_date ? prettyDate(t.due_date) : '-'}</td>
          <td style="white-space:nowrap">${t.status ? OMARK(t.status) : t.overdue ? '<span class="om om-q">?</span> <span class="small muted">체크 전</span>' : '<span class="small muted">진행 중</span>'}${t.score != null ? ` <span class="small">${t.score}점</span>` : ''}${t.done_late_at ? ' <span class="small green-t">✓ 늦게 함</span>' : t.overdue && t.status && t.status !== '○' ? ' <span class="small red-t">밀림</span>' : ''}</td>
          <td class="small">${h(t.check_memo || '')}${t.recording ? `<div><audio controls preload="none" src="/api/recordings/${t.recording.id}/audio" style="height:32px;max-width:220px"></audio></div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
    const mkList = d.makeups || [];
    const mkHtml = mkList.length ? `<div class="small">보강 ${mkList.length}번 · 끝남 ${mkList.filter((x) => x.status === '완료').length} · 예정 ${mkList.filter((x) => x.status === '예정').length}</div>
        <div class="table-wrap mt"><table class="list"><thead><tr><th>날짜</th><th>출석·성취도</th><th>반 · 보강 내용</th><th>선생님</th><th>사유 · 메모</th></tr></thead><tbody>${mkList.map((x) => `<tr>
          <td style="white-space:nowrap">${prettyDate(x.date)}<div class="small muted">${h(x.start_time || '')}${x.end_time ? `~${h(x.end_time)}` : ''}</div></td>
          <td style="white-space:nowrap">${x.status === '예정' ? '<span class="chip">예정</span>' : `${x.attend ? `<span class="chip ${x.attend === '결석' ? 'red' : x.attend === '지각' ? 'orange' : 'green'}">${h(x.attend)}</span>` : ''} ${x.achieve ? `<span class="ach-dot ach-${h(x.achieve)}">${h(x.achieve)}</span>` : ''}`}</td>
          <td>${x.subject ? `<span class="chip">${h(x.subject)}</span> ` : ''}${h(x.course_name || '')}${x.content ? `<div class="small" style="margin-top:3px">📘 ${h(x.content)}</div>` : ''}</td>
          <td style="white-space:nowrap">${withAvatar(x.teacher_id, x.teacher_photo_v, x.teacher_name || '-', 20)}</td>
          <td class="small"><span class="muted">사유</span> ${h(x.reason || '')}${x.note ? `<div>✏️ ${h(x.note)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">보강 기록이 없어요. [🔁 보강 수업]에서 등록하면 여기에 쌓여요.</div>';
    const payTable = (list, kind) => list.length ? `<table class="list"><thead><tr>${kind === '교육비' ? '<th>해당 월</th>' : '<th>내용</th>'}<th>납부일</th><th>금액</th><th>방법</th>${own ? '<th></th>' : ''}</tr></thead><tbody>${list.map((p) => `
        <tr><td>${kind === '교육비' ? h(p.month) : h(p.memo || '-')}</td><td>${h(p.paid_date)}</td><td><b>${won(p.amount)}</b></td><td>${h(p.method || '')}${kind === '교육비' && p.memo ? `<div class="small muted">${h(p.memo)}</div>` : ''}</td>
        ${own ? `<td style="text-align:right"><button class="btn sm danger no-print" data-delpay="${p.id}">삭제</button></td>` : ''}</tr>`).join('')}</tbody></table>` : '<div class="empty">수납 기록이 없어요</div>';
    const monthTable = (d.tuition_months || []).length ? `<table class="list" style="margin-bottom:10px"><thead><tr><th>달</th><th>납부 합계</th><th>상태</th></tr></thead><tbody>${d.tuition_months.map((m) => {
        const fee = d.monthly_fee || 0;
        const st = !fee ? '' : m.paid >= fee ? '<span class="chip green">완납</span>' : `<span class="chip orange">${won(fee - m.paid)} 남음</span>`;
        return `<tr><td>${h(m.month)}</td><td><b>${won(m.paid)}</b>${m.count > 1 ? ` <span class="small muted">(${m.count}번 나눠 냄)</span>` : ''}</td><td>${st}</td></tr>`;
      }).join('')}</tbody></table>` : '';

    el.innerHTML = `
      <div class="no-print"><a href="#/students" class="small muted">← 학생 명부</a></div>
      <div class="card profile mt">
        <div class="profile-photo" id="photoBtn" title="사진 바꾸기">${sAvatar(s, 104)}<span class="no-print">📷</span></div>
        <div class="profile-main">
          <div class="row"><h1>${h(s.name)}</h1>${statusChip(s.status)}${d.siblings && d.siblings.length ? `<span class="chip gold">형제·자매 ${d.siblings.length}명</span>` : ''}</div>
          <div class="muted">${h(s.school || '')} ${h(s.grade || '')}${v.birth && s.birth_date ? ` · ${ageOf(s.birth_date)}` : ''}${d.courses.length ? ` · ${d.courses.filter((c) => c.active).map((c) => h(c.subject)).join(', ')}` : ''}</div>
        </div>
        <div class="profile-actions no-print">
          ${LIM ? '' : '<button class="btn" id="consult">💬 상담 기록</button><button class="btn" id="flag">🚨 걱정 표시</button>'}
          <button class="btn" onclick="window.print()">🖨️ 인쇄</button>
          ${isOwner() || isManager() ? '<button class="btn" id="appBtn">📱 새솔 노트</button>' : ''}
          ${edit ? '<button class="btn primary" id="edit">인적사항 고치기</button>' : ''}
        </div>
      </div>

      <div class="glance mt">${tiles.join('')}</div>

      ${limHtml}
      <div id="examCard"></div>
      <div id="libCard"></div>
      <div class="card mt" id="recCard" ${LIM ? 'hidden' : ''}>
        <div class="row"><h2 style="margin:0">학습 기록</h2><span class="space"></span>
          <div class="rtabs no-print">
            <button class="btn sm primary" data-rtab="ach">📈 성취도·메모 누적 ${achList.length}</button>
            <button class="btn sm" data-rtab="hw">✏️ 숙제${hwcOpen.length ? ` <span class="chip red" style="padding:0 6px">밀림 ${hwcOpen.length}</span>` : ''}</button>
            <button class="btn sm" data-rtab="con">💬 상담 누적 ${d.consultations.length}</button>
            <button class="btn sm" data-rtab="mk">🔁 보강 ${(d.makeups || []).length}</button>
            ${(d.online || []).length ? `<button class="btn sm" data-rtab="ol">💻 LEDDI ${olOpen ? `<span class="chip red" style="padding:0 6px">밀림 ${olOpen}</span>` : d.online.length}</button>` : ''}
          </div></div>
        <div class="mt" data-rpane="ach">${achHtml}</div>
        <div class="mt" data-rpane="hw" style="display:none">${hwHtml}</div>
        <div class="mt" data-rpane="con" style="display:none">${conHtml}</div>
        <div class="mt" data-rpane="mk" style="display:none">${mkHtml}</div>
        <div class="mt" data-rpane="ol" style="display:none">${olHtml}</div>
      </div>

      <div class="grid g2 mt">
        <div class="card"><h2>인적사항</h2>
          <table class="list kv"><tbody>${info.map(([k, val]) => `<tr><td class="muted">${k}</td><td>${val}</td></tr>`).join('')}</tbody></table>
          <h2 class="mt">과목별 등록 · 퇴원</h2>
          ${d.subjects.length ? `<table class="list"><thead><tr><th>과목</th><th>등록일</th><th>퇴원일</th><th></th><th></th></tr></thead><tbody>${d.subjects.map((x) => `
            <tr><td><span class="chip">${h(x.subject)}</span></td><td>${h(x.start_date || '-')}</td><td>${h(x.end_date || '-')}</td>
            <td>${x.end_date ? '<span class="chip">퇴원</span>' : '<span class="chip green">수강 중</span>'}</td>
            <td style="text-align:right">${edit ? `<button class="btn sm no-print" data-subjedit="${h(x.subject)}">고치기</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="muted small">아직 과목 기록이 없어요. 반에 넣으면 등록일이 자동으로 들어가요.</div>'}
          ${edit ? '<button class="btn sm mt no-print" id="subjAdd">＋ 과목 날짜 넣기</button>' : ''}
        </div>
        <div class="card"><h2>수강 과목${v.fees ? ' · 수강료' : ''}</h2>
          ${d.courses.length ? `<table class="list"><tbody>${d.courses.map((c) => `
            <tr style="${c.active ? '' : 'opacity:.5'}"><td><span class="chip">${h(c.subject)}</span></td>
              <td><b>${h(c.name)}</b><div class="small muted row" style="gap:6px">${withAvatar(c.teacher_id, c.teacher_photo_v, c.teacher_name, 18)} ${h(scheduleText(c))}</div></td>
              ${v.fees ? `<td style="text-align:right;white-space:nowrap">${won(c.fee)}${c.fee_custom ? '<div class="small muted">개별 금액</div>' : ''}${own ? ` <button class="btn sm no-print" data-fee="${c.id}">수정</button>` : ''}</td>` : ''}</tr>`).join('')}
              ${(d.extra_items || []).filter((i) => i.on).map((i) => `<tr><td><span class="chip">수학</span></td><td><b>🧮 ${h(i.name)}</b><div class="small muted">추가 수강</div></td>${v.fees ? `<td style="text-align:right;white-space:nowrap">${won(i.amount)}</td>` : ''}</tr>`).join('')}</tbody></table>
            ${v.fees ? `
            ${d.discount_items && d.discount_items.length ? `<div class="discounts mt"><div class="small muted">할인${own ? ' (체크하면 바로 저장돼요)' : ''}</div>
              <div class="days">${d.discount_items.map((i) => `<label class="${i.on ? 'on' : ''}"><input type="checkbox" data-disc="${h(i.id)}" ${i.on ? 'checked' : ''} ${own ? '' : 'disabled'}> ${h(i.name)} <b>-${won(i.amount)}</b></label>`).join('')}</div></div>` : ''}
            ${d.extra_items && d.extra_items.length && (d.extra_eligible || d.extra_total) ? `<div class="discounts mt"><div class="small muted">🧮 초등부 수학 추가 수강${own ? ' (누르면 수강과목에 바로 추가돼요)' : ''}</div>
              <div class="days">${d.extra_items.map((i) => `<label class="${i.on ? 'on' : ''}"><input type="checkbox" data-extra="${h(i.id)}" ${i.on ? 'checked' : ''} ${own ? '' : 'disabled'}> ${i.on ? '' : '＋ '}${h(i.name)} 추가 <b>+${won(i.amount)}</b></label>`).join('')}</div></div>` : ''}
            <div class="row mt"><span class="muted">수강료 ${won(d.gross_fee)}${d.extra_total ? ` + 추가 ${won(d.extra_total)}` : ''}${d.discount_total ? ` − 할인 ${won(d.discount_total)}` : ''}</span><span class="space"></span><span class="muted small">월 수강료</span><b style="font-size:18px">${won(d.monthly_fee)}</b></div>` : ''}`
            : `<div class="empty">아직 반에 들어가 있지 않아요${edit ? ' — [반 관리]에서 넣어 주세요' : ''}</div>`}
          ${v.siblings ? `
          <h2 class="mt">형제·자매</h2>
          <div class="row">${(d.siblings || []).map((x) => `<a class="sib" href="#/students/${x.id}">${sAvatar(x, 26)}<span><b>${h(x.name)}</b> <span class="small muted">${h(x.school || '')} ${h(x.grade || '')}</span></span>${statusChip(x.status)}${edit ? `<button class="btn sm no-print" data-unsib="${x.id}" title="연결 끊기">✕</button>` : ''}</a>`).join('') || '<span class="muted small">우리 학원에 다니는 형제·자매가 없어요</span>'}</div>
          ${s.sibling_note ? `<div class="small mt">📝 ${h(s.sibling_note)}</div>` : ''}
          ${edit ? '<button class="btn sm mt no-print" id="sib">＋ 형제·자매 연결</button>' : ''}` : ''}
        </div>
      </div>

      <div class="card mt" ${LIM ? 'hidden' : ''}>
        <div class="row"><h2 style="margin:0">기록 타임라인 <span class="small muted">모든 선생님 기록 · 최근 것부터</span></h2></div>
        ${tl.length ? `
        <div class="tabs no-print mt">${['전체', ...types].map((t, i) => `<button class="btn sm ${i ? '' : 'primary'}" data-tltype="${i ? h(t) : ''}">${i ? ICON[t] + ' ' : ''}${h(t)} ${i ? tl.filter((x) => x.type === t).length : tl.length}</button>`).join('')}</div>
        ${tlSubjects.length > 1 ? `<div class="tabs no-print" style="margin-top:6px"><button class="btn sm primary" data-tlsub="">모든 과목</button>${tlSubjects.map((x) => `<button class="btn sm" data-tlsub="${h(x)}">${h(x)}</button>`).join('')}</div>` : ''}
        <div class="timeline mt" id="timeline">${tlHtml}</div>` : '<div class="empty">아직 기록이 없어요</div>'}
      </div>

      ${v.tuition || v.bookpay ? `<div class="grid g2 mt">
        ${v.tuition ? `<div class="card"><div class="row"><h2 style="margin:0">교육비</h2><span class="space"></span>${own ? '<button class="btn sm no-print" data-addpay="교육비">＋ 수납 기록</button>' : ''}</div>
          ${ts && ts.fee ? `<div class="small mt">${mm}월: 수강료 ${won(ts.fee)} 중 <b>${won(ts.paid)}</b> 납부${ts.due ? ` · <b style="color:var(--red)">${won(ts.due)} 남음</b>` : ' · ✅ 완납'}</div>` : ''}
          ${(d.old_dues || []).length || own ? `<div class="mt"><div class="row"><b class="small">💸 밀린 교육비</b><span class="small muted">(퇴원생·지난 달 미납을 적어 두면 그달 수납만큼 줄어요)</span><span class="space"></span>${own ? '<button class="btn sm no-print" id="addDue">＋ 밀린 교육비 적기</button>' : ''}</div>
            ${(d.old_dues || []).length ? `<table class="list mt-s"><thead><tr><th>달</th><th>받을 돈</th><th>받은 돈</th><th>남은 돈</th><th>메모</th>${own ? '<th></th>' : ''}</tr></thead><tbody>${d.old_dues.map((x) => `<tr><td>${Number(x.month.slice(0, 4)) % 100}년 ${Number(x.month.slice(5))}월</td><td>${won(x.amount)}</td><td>${won(x.paid)}</td><td>${x.left ? `<b class="red-t">${won(x.left)}</b>` : '✅ 다 받음'}</td><td class="small">${h(x.memo || '')}</td>${own ? `<td><button class="btn sm no-print" data-due="${x.month}">고치기</button></td>` : ''}</tr>`).join('')}</tbody></table>` : ''}</div>` : ''}
          <div class="mt">${monthTable}${payTable(d.tuition, '교육비')}</div></div>` : '<div></div>'}
        ${v.bookpay ? `<div class="card"><div class="row"><h2 style="margin:0">교재비</h2><span class="space"></span>${own ? '<button class="btn sm no-print" data-addpay="교재비">＋ 수납 기록</button>' : ''}</div>
          <div class="small mt">배부한 교재 ${won(bs.total)} · 납부 ${won(bs.paid)}${bs.due ? ` · <b style="color:var(--red)">${won(bs.due)} 미납</b>` : ' · ✅ 정산 완료'}${bs.over ? ` · <span class="chip blue">${won(bs.over)} 더 냄</span>` : ''}</div>
          <div class="mt">${payTable(d.bookpay, '교재비')}</div></div>` : ''}
      </div>` : ''}

      ${v.books ? `
      <div class="card mt">
        <div class="row"><h2 style="margin:0">교재 배부 내역</h2><span class="space"></span><button class="btn sm no-print" id="addBook">＋ 교재 배부</button></div>
        ${d.books.length ? `<div class="table-wrap mt"><table class="list"><thead><tr><th></th><th>날짜</th><th>과목</th><th>교재</th><th>수량</th><th>가격</th><th>준 사람</th><th>메모</th><th></th></tr></thead><tbody>${d.books.map((b) => `
          <tr><td style="width:40px">${b.book_id ? `<a href="#/books/${b.book_id}">${bookImg(b.book_id, b.book_image_v, 32)}</a>` : bookImg(0, null, 32)}</td><td>${h(b.date)}</td><td>${h(b.subject || '')}</td><td><b>${h(b.title)}</b></td><td>${b.qty}</td><td>${won(b.price)}</td><td>${h(b.given_by_name || '')}</td><td class="small">${h(b.memo || '')}</td>
          <td style="text-align:right">${own || b.given_by === state.me.id ? `<button class="btn sm danger no-print" data-delbook="${b.id}">삭제</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">교재 배부 기록이 없어요</div>'}
      </div>` : ''}

      <div class="card mt no-print" ${LIM ? 'hidden' : ''}><h2>최근 보낸 문자</h2>${d.messages.length ? `<table class="list"><tbody>${d.messages.map((m) => `<tr><td style="white-space:nowrap">${prettyTime(m.created_at)}</td><td>${h(m.kind)}</td><td class="small">${h(fmtPhone(m.to_phone) || '')}</td><td>${statusChip(m.status)}</td><td><details><summary class="small">${h(m.body.slice(0, 30))}…</summary><div class="preview">${h(m.body)}</div></details></td></tr>`).join('')}</tbody></table>` : '<div class="empty">보낸 문자가 없어요</div>'}</div>
      ${own ? '' : '<div class="small muted mt">🔒 원장님이 정한 범위의 정보만 보여요.</div>'}`;

    // 타임라인 고르기
    const tlFilter = { type: '', sub: '' };
    const applyTl = () => {
      const items = $$('#timeline .tl-item', el);
      items.forEach((it) => (it.style.display = (!tlFilter.type || it.dataset.type === tlFilter.type) && (!tlFilter.sub || it.dataset.subject === tlFilter.sub || it.dataset.subject === '공통') ? '' : 'none'));
      // 보이는 항목이 없는 달 제목은 숨기기
      $$('#timeline [data-month]', el).forEach((mh) => {
        let n = mh.nextElementSibling, any = false;
        while (n && !n.hasAttribute('data-month')) { if (n.style.display !== 'none') any = true; n = n.nextElementSibling; }
        mh.style.display = any ? '' : 'none';
      });
    };
    $$('[data-tltype]', el).forEach((b) => (b.onclick = () => { $$('[data-tltype]', el).forEach((x) => x.classList.toggle('primary', x === b)); tlFilter.type = b.dataset.tltype; applyTl(); }));
    $$('[data-tlsub]', el).forEach((b) => (b.onclick = () => { $$('[data-tlsub]', el).forEach((x) => x.classList.toggle('primary', x === b)); tlFilter.sub = b.dataset.tlsub; applyTl(); }));

    $$('[data-rtab]', el).forEach((b) => (b.onclick = () => {
      $$('[data-rtab]', el).forEach((x) => x.classList.toggle('primary', x === b));
      $$('[data-rpane]', el).forEach((p) => (p.style.display = p.dataset.rpane === b.dataset.rtab ? '' : 'none'));
    }));
    $$('[data-ateach]', el).forEach((b) => (b.onclick = () => {
      $$('[data-ateach]', el).forEach((x) => x.classList.toggle('primary', x === b));
      $$('#achBody tr', el).forEach((tr) => (tr.style.display = !b.dataset.ateach || tr.dataset.ateacher === b.dataset.ateach ? '' : 'none'));
    }));
    $('#photoBtn').onclick = () => pickStudentPhoto(id, reload);
    if ($('#consult')) $('#consult').onclick = () => consultModal({ student_id: id });
    if ($('#flag')) $('#flag').onclick = () => flagModal(id);

    if ($('#addBook')) $('#addBook').onclick = async () => {
      const { books } = await api('GET', '/api/catalog');
      modal({
      title: `${s.name} 교재 배부`,
      body: `${books.length ? `<label class="field"><span>교재 관리에서 고르기</span><select name="book_id" id="bkSel"><option value="">— 직접 적기 —</option>${books.map((b) => `<option value="${b.id}">${h(b.name)} (${h(b.level || '')} ${h(b.subject || '')} · ${won(b.sale_price ?? b.list_price)} · 재고 ${b.stock})</option>`).join('')}</select></label>
        <div id="bkPrev" class="row" style="margin-bottom:10px"></div>` : '<p class="small muted">💡 [교재 관리]에 교재를 등록해 두면 목록에서 골라 사진·가격이 자동으로 들어가요.</p>'}
        <div class="grid g2"><label class="field"><span>날짜</span><input type="date" name="date" value="${todayStr()}"></label>
        <label class="field"><span>과목</span><select name="subject"><option value="">선택 안 함</option>${SUBJECTS.map((x) => `<option>${x}</option>`).join('')}</select></label></div>
        <label class="field"><span>교재 이름</span><input type="text" name="title" required placeholder="예: 쎈 수학 중2-1"></label>
        <div class="grid g2"><label class="field"><span>수량</span><input type="text" name="qty" value="1" inputmode="numeric"></label>
        <label class="field"><span>가격 (선택)</span><input type="text" name="price" inputmode="numeric" placeholder="예: 15000"></label></div>
        <label class="field"><span>메모</span><input type="text" name="memo"></label>`,
      onOpen: (f) => {
        const sel = $('#bkSel', f);
        if (!sel) return;
        sel.onchange = () => {
          const b = books.find((x) => x.id === Number(sel.value));
          $('#bkPrev', f).innerHTML = b ? `${bookImg(b.id, b.image_v, 48)}<div><b>${h(b.name)}</b><div class="small muted">정가 ${won(b.list_price)} · 판매가 ${won(b.sale_price)} · 재고 ${b.stock}</div></div>` : '';
          $('input[name=title]', f).required = !b;
          $('input[name=title]', f).closest('label').style.display = b ? 'none' : '';
          if (b) { $('select[name=subject]', f).value = b.subject || ''; $('input[name=price]', f).value = b.sale_price ?? b.list_price ?? ''; }
        };
      },
      onSubmit: async (f) => { await api('POST', `/api/students/${id}/books`, f); toast('기록했어요'); reload(); },
    });
    };
    $$('[data-disc]', el).forEach((cb) => (cb.onchange = async () => {
      const ids = $$('[data-disc]', el).filter((x) => x.checked).map((x) => x.dataset.disc);
      try { await api('PUT', `/api/students/${id}/discounts`, { item_ids: ids }); toast('할인을 저장했어요'); reload(); } catch (e) { toast(e.message); }
    }));
    $$('[data-extra]', el).forEach((cb) => (cb.onchange = async () => {
      const ids = $$('[data-extra]', el).filter((x) => x.checked).map((x) => x.dataset.extra);
      try { await api('PUT', `/api/students/${id}/extras`, { item_ids: ids }); toast('추가 수업료를 저장했어요'); reload(); } catch (e) { toast(e.message); }
    }));
    const subjModal = (x = {}) => modal({
      title: x.subject ? `${x.subject} 등록 · 퇴원` : '과목 날짜 넣기',
      body: `<label class="field"><span>과목</span><select name="subject" ${x.subject ? 'disabled' : ''}>${SUBJECTS.map((sj) => `<option ${x.subject === sj ? 'selected' : ''}>${sj}</option>`).join('')}</select></label>
        <div class="grid g2"><label class="field"><span>등록일</span><input type="date" name="start_date" value="${h(x.start_date || '')}"></label>
        <label class="field"><span>퇴원일 (그만둘 때만)</span><input type="date" name="end_date" value="${h(x.end_date || '')}"></label></div>
        <label class="inline-check"><input type="checkbox" name="remove" checked> 퇴원일을 넣으면 그 과목 반에서도 빼기</label>
        <p class="small muted">학생 전체가 그만두는 경우는 [인적사항 고치기]에서 상태를 "퇴원"으로 바꿔 주세요.</p>`,
      onSubmit: async (f) => { await api('PUT', `/api/students/${id}/subjects`, { subject: x.subject || f.subject, start_date: f.start_date, end_date: f.end_date, remove_from_courses: !!f.remove }); toast('저장했어요'); reload(); },
    });
    $$('[data-subjedit]', el).forEach((b) => (b.onclick = () => subjModal(d.subjects.find((x) => x.subject === b.dataset.subjedit))));
    if ($('#subjAdd')) $('#subjAdd').onclick = () => subjModal();
    $$('[data-delbook]', el).forEach((b) => (b.onclick = async () => { if (!confirm('이 교재 배부 기록을 지울까요?')) return; try { await api('DELETE', `/api/deliveries/${b.dataset.delbook}`); reload(); } catch (e) { toast(e.message); } }));
    if (!edit) return;

    if ($('#appBtn')) $('#appBtn').onclick = async () => {
      const st = await api('GET', `/api/students/${id}/app`);
      const suggest = st.login_id || '';
      modal({
        title: `📱 ${s.name} 학생 앱 · 새솔 노트`, submitText: st.on ? '저장' : '앱 열어 주기',
        body: `<div class="howto">학생 앱 「새솔 노트」 주소: <b>${location.origin}/study</b><div class="small muted" style="margin-top:4px">학생은 이 아이디·비밀번호로 한 번만 로그인하면, 다음부터는 앱을 열자마자 바로 들어가요. 비밀번호는 학생이 앱에서 직접 바꿀 수 있어요.</div></div>
          <div class="mt">${st.on ? `<span class="chip green">사용 중</span> ${st.logged_in ? '<span class="small muted">학생이 로그인해 있어요</span>' : '<span class="small muted">아직 로그인 안 함</span>'}` : '<span class="chip">아직 안 열었어요</span>'}</div>
          <label class="field mt"><span>아이디 (영어·숫자 3자 이상)</span><input type="text" name="login_id" value="${h(suggest)}" required autocapitalize="off" autocomplete="off" placeholder="예: saesol_minji"></label>
          <label class="field"><span>비밀번호 ${st.on ? '(바꿀 때만 적으세요)' : '(4자 이상)'}</span><input type="text" name="password" autocomplete="off" ${st.on ? '' : 'required'} placeholder="${st.on ? '비워 두면 그대로예요' : '예: 0815'}"></label>
          <label class="inline-check"><input type="checkbox" name="send" checked> 학생 휴대폰으로 주소·아이디·비밀번호 문자 보내기 (비밀번호를 새로 정할 때만)</label>
          <div class="small muted">학생이 비밀번호를 잊어버렸으면 여기서 새 비밀번호를 적고 저장하면 돼요.</div>`,
        foot: st.on ? '<button type="button" class="btn danger" id="appOff">앱 끄기</button>' : '',
        onOpen: (f, close) => { const off = $('#appOff', f.parentElement); if (off) off.onclick = async () => { if (!confirm('이 학생은 더 이상 앱에 들어갈 수 없어요. 끌까요?')) return; await api('POST', `/api/students/${id}/app`, { action: 'off' }); close(); toast('학생 앱을 껐어요'); }; },
        onSubmit: async (d) => {
          const r = await api('POST', `/api/students/${id}/app`, { action: 'save', login_id: d.login_id, password: d.password, send: !!d.send });
          toast(`저장했어요 · 아이디 ${r.login_id}${r.sent ? ` · 문자 ${r.sent}` : ''}`);
        },
      });
    };
    $('#edit').onclick = () => modal({
      title: '인적사항 고치기', wide: true, body: studentForm(s),
      foot: isOwner() ? '<button type="button" class="btn danger" id="stuDel">🗑 학생 기록 삭제</button>' : '',
      onOpen: (f, closeEdit) => {
        if (!isOwner()) return;
        $('#stuDel', f).onclick = () => { closeEdit(); deleteStudentModal(s); };
      },
      onSubmit: async (f) => { await api('PATCH', `/api/students/${id}`, f); toast('저장했어요'); reload(); },
    });
    $$('[data-fee]', el).forEach((b) => (b.onclick = () => {
      const c = d.courses.find((x) => x.id === Number(b.dataset.fee));
      modal({
        title: `${c.name} 수강료`,
        body: `<p class="small muted" style="margin-top:0">반 기본 수강료는 ${won(c.course_fee)}예요. 형제 할인 등으로 이 학생만 다르게 받으면 금액을 적고, 비워 두면 반 기본 금액을 써요.</p>
          <label class="field"><span>이 학생 월 수강료</span><input type="text" name="fee" inputmode="numeric" value="${c.fee_custom ? c.fee : ''}" placeholder="${c.course_fee ?? ''}"></label>`,
        onSubmit: async (f) => { await api('PATCH', '/api/enrollments', { course_id: c.id, student_id: id, fee: f.fee }); toast('저장했어요'); reload(); },
      });
    }));
    if ($('#sib')) $('#sib').onclick = async () => {
      const { students } = await api('GET', '/api/students');
      const ids = new Set((d.siblings || []).map((x) => x.id).concat(id));
      modal({
        title: `${s.name} 형제·자매 연결`,
        body: `<label class="field"><span>함께 다니는 형제·자매</span><select name="sibling_id" required><option value="">고르세요</option>${students.filter((x) => !ids.has(x.id)).map((x) => `<option value="${x.id}">${h(x.name)} (${h(x.school || '')} ${h(x.grade || '')}, ${h(x.status)})</option>`).join('')}</select></label>
          <p class="small muted">연결하면 두 학생 카드에 서로 표시돼요.</p>`,
        submitText: '연결하기',
        onSubmit: async (f) => { await api('POST', `/api/students/${id}/siblings`, f); toast('연결했어요'); reload(); },
      });
    };
    $$('[data-unsib]', el).forEach((b) => (b.onclick = async (e) => { e.preventDefault(); if (!confirm('형제·자매 연결을 끊을까요?')) return; await api('DELETE', `/api/students/${id}/siblings/${b.dataset.unsib}`); reload(); }));
    const dueModal = (x) => modal({
      title: x ? `💸 밀린 교육비 고치기 · ${Number(x.month.slice(5))}월` : '💸 밀린 교육비 적기', submitText: '저장',
      body: `<div class="small muted">받지 못한 달과 받을 금액을 적어 주세요. 나중에 그달 교육비로 수납을 기록하면 남은 돈이 저절로 줄어요. 금액을 비우면 지워져요.</div>
        <label class="field mt"><span>몇 월 교육비</span><input type="month" name="month" value="${x ? x.month : thisMonth()}" ${x ? 'readonly' : ''} required></label>
        <label class="field"><span>받을 금액</span><input type="text" inputmode="numeric" name="amount" value="${x ? x.amount : ''}" placeholder="예: 250000"></label>
        <label class="field"><span>메모</span><input type="text" name="memo" value="${h((x && x.memo) || '')}" placeholder="예: 12/20 퇴원, 12월분 미납"></label>`,
      onSubmit: async (v) => { await api('PUT', `/api/students/${id}/dues`, v); toast(v.amount ? '저장했어요' : '지웠어요'); pageStudent(el, id); },
    });
    if ($('#addDue', el)) $('#addDue', el).onclick = () => dueModal(null);
    $$('[data-due]', el).forEach((b) => (b.onclick = () => dueModal((d.old_dues || []).find((x) => x.month === b.dataset.due))));
    $$('[data-addpay]', el).forEach((b) => (b.onclick = () => {
      const kind = b.dataset.addpay;
      payModal({ sid: id, name: s.name, kind, amount: kind === '교육비' ? (ts && ts.due) || d.monthly_fee || '' : (bs && bs.due) || '', done: reload });
    }));
    $$('[data-delpay]', el).forEach((b) => (b.onclick = async () => { if (!confirm('이 수납 기록을 지울까요?')) return; await api('DELETE', `/api/payments/${b.dataset.delpay}`); reload(); }));
  }

  // ───────── 반 관리 (원장) ─────────
  // 반 분류: 반 이름으로 유치·초등·중등·고등을 알아봐요
  const COURSE_LEVELS = ['유치', '초등', '중등', '고등', '기타'];
  function courseLevel(c) {
    const n = String(c.name || '');
    if (/유치|키즈|kids|[567]\s*세/i.test(n)) return '유치';
    if (/초등|(^|[^가-힣])초\s?[1-6]/.test(n)) return '초등';
    if (/중등|(^|[^가-힣])중\s?[1-3]|MM|몬스터/i.test(n)) return '중등';
    if (/고등|(^|[^가-힣])고\s?[1-3]|HM|수능/i.test(n)) return '고등';
    return '기타';
  }
  const dayIdx = (c) => { const t = courseTimes(c); const i = DAYS.findIndex((d) => t[d]); const f = DAYS.find((d) => t[d]); return [i < 0 ? 9 : i, f && t[f].start ? t[f].start : '99:99']; };
  async function pageCourses(el, _p, query = {}) {
    const own = isOwner();
    let pref = {};
    try { pref = JSON.parse(localStorage.getItem('saesol_course_sort') || '{}'); } catch {}
    const G = ['level', 'subject', 'teacher', 'day', 'none'].includes(query.g) ? query.g : pref.g || 'level';
    const S = ['name', 'time', 'count'].includes(query.s) ? query.s : pref.s || 'name';
    const SHOW = ['on', 'all', 'off'].includes(query.show) ? query.show : pref.show || 'on';
    const Q = String(query.q || '');
    try { localStorage.setItem('saesol_course_sort', JSON.stringify({ g: G, s: S, show: SHOW })); } catch {}
    const [{ courses: allCourses }, { teachers }] = await Promise.all([api('GET', '/api/courses?active=all'), own ? api('GET', '/api/teachers') : Promise.resolve({ teachers: [] })]);
    const ql = Q.toLowerCase();
    const courses = allCourses.filter((c) => (SHOW === 'all' || (SHOW === 'on' ? c.active : !c.active)) && (!ql || `${c.name} ${c.teacher_name || ''} ${c.subject || ''}`.toLowerCase().includes(ql)));
    const cmp = (a, b) => {
      if (S === 'count') return (b.student_count || 0) - (a.student_count || 0) || a.name.localeCompare(b.name, 'ko', { numeric: true });
      if (S === 'time') { const [ai, at] = dayIdx(a), [bi, bt] = dayIdx(b); return ai - bi || at.localeCompare(bt) || a.name.localeCompare(b.name, 'ko', { numeric: true }); }
      return a.name.localeCompare(b.name, 'ko', { numeric: true });
    };
    const keyOf = (c) => G === 'level' ? courseLevel(c) : G === 'subject' ? c.subject || '과목 없음' : G === 'teacher' ? c.teacher_name || '담당 없음' : G === 'day' ? (DAYS.find((d) => courseTimes(c)[d]) ? `${DAYS.find((d) => courseTimes(c)[d])}요일 시작` : '요일 없음') : '';
    const order = G === 'level' ? COURSE_LEVELS : G === 'day' ? [...DAYS.map((d) => `${d}요일 시작`), '요일 없음'] : null;
    const gm = new Map();
    for (const c of [...courses].sort(cmp)) { const k = keyOf(c); if (!gm.has(k)) gm.set(k, []); gm.get(k).push(c); }
    const groups = [...gm.entries()].sort((a, b) => (order ? order.indexOf(a[0]) - order.indexOf(b[0]) : a[0].localeCompare(b[0], 'ko')));
    el.innerHTML = `
      <div class="page-head"><div><h1>${own ? '반 관리' : '반 학생 넣기'}</h1><p>${own ? '반을 만들고 담당 선생님과 학생을 넣어 주세요. 선생님은 자기 반 학생만 볼 수 있어요.' : '반마다 [학생 넣기]를 눌러 학생을 배정해 주세요. 반 만들기·수강료는 원장님이 정해요.'}</p></div>
        ${own ? '<button class="btn primary" id="add">＋ 반 만들기</button>' : ''}</div>
      <div class="card csort">
        <div class="row"><span class="small muted">묶어 보기</span><div class="seg sm">${[['level', '학년별'], ['subject', '과목별'], ['teacher', '선생님별'], ['day', '요일별'], ['none', '묶지 않기']].map(([v, t]) => `<button type="button" data-cg="${v}" class="${G === v ? 'on' : ''}">${t}</button>`).join('')}</div>
          <span class="small muted">정렬</span><div class="seg sm">${[['name', '이름순'], ['time', '요일·시간순'], ['count', '학생 많은 순']].map(([v, t]) => `<button type="button" data-cs="${v}" class="${S === v ? 'on' : ''}">${t}</button>`).join('')}</div>
          <div class="seg sm">${[['on', `운영 중 ${allCourses.filter((c) => c.active).length}`], ['off', `종료 ${allCourses.filter((c) => !c.active).length}`], ['all', '전체']].map(([v, t]) => `<button type="button" data-cshow="${v}" class="${SHOW === v ? 'on' : ''}">${t}</button>`).join('')}</div>
          <span class="space"></span><input type="search" id="cq" value="${h(Q)}" placeholder="🔍 반 이름·선생님 찾기" style="width:200px"></div>
      </div>
      <div class="card mt"><div class="table-wrap"><table class="list">
        <thead><tr><th>반 이름</th><th>과목</th><th>담당</th><th>요일·시간</th>${own ? '<th>월 수강료</th>' : ''}<th>학생</th><th></th></tr></thead>
        <tbody>${groups.map(([gname, list]) => `${G === 'none' ? '' : `<tr class="cgrp"><td colspan="${own ? 7 : 6}"><b>${h(gname)}</b> <span class="small muted">${list.length}반 · 학생 ${list.reduce((a, c) => a + (c.student_count || 0), 0)}명</span></td></tr>`}${list.map((c) => `<tr style="${c.active ? '' : 'opacity:.5'}">
          <td><b>${h(c.name)}</b>${c.active ? '' : ' <span class="chip">종료</span>'}${c.period_start || c.period_end ? (() => { const t = todayStr(), md = (x) => (x ? `${Number(x.slice(5, 7))}/${Number(x.slice(8))}` : ''); const st = c.period_end && t > c.period_end ? ['기간 끝남', ''] : c.period_start && t < c.period_start ? ['시작 전', 'gold'] : ['기간 중', 'green']; return ` <span class="chip ${st[1]}" title="운영 기간">📅 ${md(c.period_start)}~${md(c.period_end)} · ${st[0]}</span>`; })() : ''}${c.room ? `<div class="small muted">${h(c.room)}</div>` : ''}</td>
          <td>${h(c.subject)}</td><td>${c.teacher_name ? withAvatar(c.teacher_id, c.teacher_photo_v, c.teacher_name) : '-'}</td>
          <td class="small">${h(scheduleText(c))}</td>
          ${own ? `<td>${c.fee != null ? Number(c.fee).toLocaleString('ko-KR') + '원' : '-'}</td>` : ''}
          <td>${c.student_count}명</td>
          <td style="text-align:right;white-space:nowrap">${isManager() ? '' : `<button class="btn sm" data-setup="${c.id}">📚 교재·일지</button> `}<button class="btn sm" data-stu="${c.id}">학생 넣기·빼기</button>${own ? ` <button class="btn sm" data-edit="${c.id}">고치기</button>` : ''}${own && !c.active ? ` <button class="btn sm danger" data-cdel="${c.id}">🗑 삭제</button>` : ''}</td></tr>`).join('')}`).join('')}</tbody>
      </table></div>${courses.length ? '' : `<div class="empty">${allCourses.length ? '조건에 맞는 반이 없어요' : '아직 반이 없어요'}</div>`}</div>`;
    const go = (o) => { const p2 = new URLSearchParams({ g: G, s: S, show: SHOW, ...(Q ? { q: Q } : {}), ...o }); if (!p2.get('q')) p2.delete('q'); location.hash = `#/courses?${p2}`; };
    $$('[data-cg]', el).forEach((b) => (b.onclick = () => go({ g: b.dataset.cg })));
    $$('[data-cs]', el).forEach((b) => (b.onclick = () => go({ s: b.dataset.cs })));
    $$('[data-cshow]', el).forEach((b) => (b.onclick = () => go({ show: b.dataset.cshow })));
    const qi = $('#cq', el);
    let qt;
    qi.oninput = () => { clearTimeout(qt); qt = setTimeout(() => go({ q: qi.value.trim() }), 400); };
    if (Q) { qi.focus(); qi.setSelectionRange(Q.length, Q.length); }
    const byId = new Map(courses.map((c) => [c.id, c]));
    const form = (c = {}) => {
      const times = courseTimes(c);
      return `
        <div class="grid g2">
          <label class="field"><span>반 이름</span><input type="text" name="name" value="${h(c.name)}" required placeholder="예: 중2 수학 A"></label>
          <label class="field"><span>과목</span><select name="subject" required>${SUBJECTS.map((s) => `<option ${c.subject === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          <label class="field"><span>담당 선생님</span><select name="teacher_id"><option value="">없음</option>${teachers.map((t) => `<option value="${t.id}" ${c.teacher_id === t.id ? 'selected' : ''}>${h(t.name)}${t.role === 'owner' ? ' (원장)' : t.staff_role === 'manager' ? ' (감독)' : ''}</option>`).join('')}</select></label>
          <label class="field"><span>강의실</span><input type="text" name="room" value="${h(c.room)}" placeholder="예: 1관 201호"></label>
          <label class="field"><span>월 수강료 (기본)</span><input type="text" name="fee" inputmode="numeric" value="${h(c.fee ?? '')}" placeholder="예: 320000"></label>
        </div>
        <div class="field"><span class="small muted">수업 요일과 시간 — 요일에 체크하고 그 요일의 시간을 적어 주세요</span>
          <table class="timetable">${DAYS.map((d) => `<tr data-day="${d}" class="${times[d] ? 'on' : ''}">
            <td><label class="inline-check"><input type="checkbox" name="day_${d}" ${times[d] ? 'checked' : ''}> <b>${d}</b></label></td>
            <td><input type="time" name="start_${d}" value="${h(times[d] ? times[d].start : '')}"></td><td class="muted">~</td>
            <td><input type="time" name="end_${d}" value="${h(times[d] ? times[d].end : '')}"></td></tr>`).join('')}</table>
          <button type="button" class="btn sm" data-copytime style="margin-top:6px">⤵ 첫 번째 요일 시간을 체크한 요일에 모두 똑같이 넣기</button>
        </div>
        <div class="field"><span class="small muted">운영 기간 (선택) — 내신분반처럼 정해진 기간에만 하는 반은 시작일·종료일을 적어 주세요. 이 기간에만 출결·수업 일지에 나오고 일지 알림이 가요. 비워 두면 늘 운영해요.</span>
          <div class="row" style="gap:6px"><input type="date" name="period_start" value="${h(c.period_start || '')}" style="width:170px"><span class="muted">~</span><input type="date" name="period_end" value="${h(c.period_end || '')}" style="width:170px"><button type="button" class="btn sm" data-clrperiod>기간 지우기</button></div></div>
        ${c.id ? `<label class="inline-check"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> 운영 중인 반 (끄면 종료된 반 · 종료된 반은 반 목록에서 삭제할 수 있어요)</label>` : ''}`;
    };
    const toBody = (d, editing) => ({
      name: d.name, subject: d.subject, teacher_id: d.teacher_id || null, room: d.room, fee: d.fee, period_start: d.period_start || null, period_end: d.period_end || null,
      times: Object.fromEntries(DAYS.filter((x) => d['day_' + x]).map((x) => [x, { start: d['start_' + x] || null, end: d['end_' + x] || null }])),
      ...(editing ? { active: !!d.active } : {}),
    });
    // 시간표 칸 동작: 시간을 적으면 그 요일 자동 체크, "똑같이 넣기" 버튼
    const wireTimes = (f) => {
      const cp = $('[data-clrperiod]', f); if (cp) cp.onclick = () => { $('[name=period_start]', f).value = ''; $('[name=period_end]', f).value = ''; };
      $$('.timetable tr', f).forEach((tr) => {
        const box = $('input[type=checkbox]', tr);
        const sync = () => tr.classList.toggle('on', box.checked);
        box.onchange = sync;
        $$('input[type=time]', tr).forEach((i) => (i.oninput = () => { if (i.value) { box.checked = true; sync(); } }));
      });
      $('[data-copytime]', f).onclick = () => {
        const rows = $$('.timetable tr', f).filter((tr) => $('input[type=checkbox]', tr).checked);
        if (!rows.length) return toast('먼저 요일에 체크하고 첫 요일 시간을 적어 주세요');
        const [st, en] = $$('input[type=time]', rows[0]).map((i) => i.value);
        rows.slice(1).forEach((tr) => { const [a, b] = $$('input[type=time]', tr); a.value = st; b.value = en; });
      };
    };
    if (own) $('#add').onclick = () => modal({ title: '반 만들기', wide: true, body: form(), onOpen: wireTimes, onSubmit: async (d) => { await api('POST', '/api/courses', toBody(d)); toast('반을 만들었어요'); reload(); } });
    $$('[data-edit]', el).forEach((b) => (b.onclick = () => {
      const c = byId.get(Number(b.dataset.edit));
      modal({ title: '반 고치기', wide: true, body: form(c), onOpen: wireTimes, onSubmit: async (d) => { await api('PATCH', `/api/courses/${c.id}`, toBody(d, true)); toast('저장했어요'); reload(); } });
    }));
    $$('[data-setup]', el).forEach((b) => (b.onclick = () => setupModal(Number(b.dataset.setup), reload)));
    $$('[data-cdel]', el).forEach((b) => (b.onclick = () => {
      const c = byId.get(Number(b.dataset.cdel));
      modal({
        title: `${c.name} 반 삭제`, submitText: '완전히 삭제하기',
        body: `<div class="howto" style="border-color:var(--red);background:#fff5f5"><b class="red-t">⚠ 삭제하면 되돌릴 수 없어요.</b><br>이 반의 <b>학생 배정, 출결, 수업 일지, 진도표, 숙제 검사, 피드백</b>이 모두 지워져요.<div class="small muted" style="margin-top:6px">학생 명부와 학생의 단어시험·수납 기록은 그대로 남아요.</div></div>
          <label class="field mt"><span>정말 지우려면 반 이름 <b>${h(c.name)}</b>을(를) 똑같이 적어 주세요</span><input type="text" name="confirm_name" autocomplete="off" placeholder="${h(c.name)}"></label>`,
        onOpen: (f) => { const btn = $('button[type=submit]', f); btn.classList.remove('primary'); btn.classList.add('danger'); btn.disabled = true; $('input[name=confirm_name]', f).oninput = (e) => (btn.disabled = e.target.value.replace(/\s/g, '') !== c.name.replace(/\s/g, '')); },
        onSubmit: async (d) => { await api('DELETE', `/api/courses/${c.id}`, { confirm_name: d.confirm_name }); toast(`${c.name} 반을 삭제했어요`); reload(); },
      });
    }));
    $$('[data-stu]', el).forEach((b) => (b.onclick = async () => {
      const c = byId.get(Number(b.dataset.stu));
      if (!c) return toast('반 정보를 찾지 못했어요. 새로고침해 주세요');
      let students, cur;
      b.disabled = true;
      try {
        const r = await api('GET', `/api/courses/${c.id}/pick`);
        students = (r.all || []).map((s) => ({ ...s, name: s.name || '(이름 없음)' }));
        cur = { students: (r.students || []).map((s) => ({ ...s, name: s.name || '(이름 없음)' })) };
      } catch (e) { b.disabled = false; return toast('학생 목록을 못 불러왔어요: ' + e.message); }
      b.disabled = false;
      const info = new Map(students.map((s) => [s.id, s]));
      cur.students.forEach((s) => { if (!info.has(s.id)) info.set(s.id, s); }); // 휴원·퇴원생도 이 반에 있으면 빼기에 보여요
      const orig = new Set(cur.students.map((s) => s.id));
      const sel = new Set(orig);
      const line = (s) => `<b>${h(s.name)}</b> <span class="muted small">${h(s.school || '')} ${h(s.grade || '')}${s.status && s.status !== '재원' ? ` · ${h(s.status)}` : ''}</span>`;
      modal({
        title: `${c.name} 학생 넣기·빼기`, wide: true, submitText: '저장',
        body: `
          <div class="row"><b>이 반 학생</b> <span class="small muted" id="cnt"></span></div>
          <div class="small muted">잘못 넣은 학생은 오른쪽 <b>빼기</b>를 누르세요. 저장을 눌러야 반영돼요.</div>
          <div class="checklist" id="inList" style="margin-top:6px;max-height:260px"></div>
          <div class="row mt"><b>학생 넣기</b><span class="small muted">재원생 중에서 찾아서 <b>넣기</b>를 누르세요</span></div>
          <input type="search" id="find" placeholder="이름·학교로 찾기" style="margin:6px 0">
          <div class="checklist" id="outList" style="max-height:260px"></div>
          <div class="small" style="margin-top:8px" id="chg"></div>`,
        onOpen: (f) => {
          let q = '';
          const draw = () => {
            const inS = [...sel].map((id) => info.get(id)).filter(Boolean).sort((a, b2) => a.name.localeCompare(b2.name, 'ko'));
            $('#inList', f).innerHTML = inS.map((s) => `<div class="row" style="padding:6px 2px;border-bottom:1px solid #f3f1ec"><span>${line(s)}${orig.has(s.id) ? '' : ' <span class="chip green">새로 넣음</span>'}</span><span class="space"></span><button type="button" class="btn sm danger" data-out="${s.id}">빼기</button></div>`).join('') || '<div class="empty">아직 학생이 없어요</div>';
            const outS = students.filter((s) => !sel.has(s.id) && (!q || (s.name + ' ' + (s.school || '') + ' ' + (s.grade || '')).toLowerCase().includes(q)));
            $('#outList', f).innerHTML = outS.map((s) => `<div class="row" style="padding:6px 2px;border-bottom:1px solid #f3f1ec"><span>${line(s)}${orig.has(s.id) ? ' <span class="chip red">뺄 예정</span>' : ''}</span><span class="space"></span><button type="button" class="btn sm primary" data-in="${s.id}">넣기</button></div>`).join('') || `<div class="empty">${q ? '찾는 학생이 없어요' : '넣을 수 있는 재원생이 없어요'}</div>`;
            $('#cnt', f).textContent = `${sel.size}명`;
            const added = [...sel].filter((id) => !orig.has(id)).length, removed = [...orig].filter((id) => !sel.has(id));
            $('#chg', f).innerHTML = added || removed.length ? `바뀐 내용: ${added ? `<b class="green-t">${added}명 넣기</b>` : ''}${added && removed.length ? ' · ' : ''}${removed.length ? `<b class="red-t">${removed.map((id) => h(info.get(id).name)).join(', ')} 빼기</b>` : ''} — <b>저장</b>을 눌러 주세요` : '<span class="muted">아직 바뀐 게 없어요</span>';
            $$('[data-out]', f).forEach((x) => (x.onclick = () => { sel.delete(Number(x.dataset.out)); draw(); }));
            $$('[data-in]', f).forEach((x) => (x.onclick = () => { sel.add(Number(x.dataset.in)); draw(); }));
          };
          $('#find', f).oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
          draw();
        },
        onSubmit: async () => {
          const removed = [...orig].filter((id) => !sel.has(id));
          if (removed.length && !confirm(`${removed.map((id) => info.get(id).name).join(', ')} 학생을 ${c.name}에서 뺄까요?\n(출결·수업 일지 기록은 지워지지 않아요)`)) return true;
          const r = await api('PUT', `/api/courses/${c.id}/students`, { student_ids: [...sel] });
          toast(`저장했어요 · ${r.added}명 넣고 ${removed.length}명 뺐어요 (모두 ${r.count}명)`);
          reload();
        },
      });
    }));
  }

  // 학생 기록 완전히 삭제 (원장만)
  function deleteStudentModal(s) {
    modal({
      title: `${s.name} 학생 기록 삭제`,
      submitText: '완전히 삭제하기',
      body: `
        <div class="howto" style="border-color:var(--red);background:#fff5f5">
          <b class="red-t">⚠ 삭제하면 되돌릴 수 없어요.</b><br>
          인적사항·사진, 반 배정, 출결, 수업 일지의 이 학생 기록, 상담, 피드백, 문자 기록, 단어시험, 할인, 청구서, 수납 기록이 <b>모두 지워져요.</b>
          <div class="small muted" style="margin-top:6px">교재 재고 숫자가 틀어지지 않도록, 교재를 나눠 준 수량만 이름 없이 남아요.</div>
        </div>
        <div class="small" style="margin-top:10px">💡 그만둔 학생은 삭제 대신 <b>[인적사항 고치기]에서 상태를 "퇴원"</b>으로 바꾸면 기록이 남아서, 다시 올 때 이어서 쓸 수 있어요.<br>삭제는 <b>잘못 등록했거나 두 번 등록된 학생</b>에게만 써 주세요.</div>
        <label class="field mt"><span>정말 지우려면 학생 이름 <b>${h(s.name)}</b>을(를) 똑같이 적어 주세요</span><input type="text" name="confirm_name" autocomplete="off" placeholder="${h(s.name)}"></label>`,
      onOpen: (f) => {
        const btn = $('button[type=submit]', f);
        btn.classList.remove('primary'); btn.classList.add('danger'); btn.disabled = true;
        $('input[name=confirm_name]', f).oninput = (e) => { btn.disabled = e.target.value.replace(/\s/g, '') !== String(s.name).replace(/\s/g, ''); };
      },
      onSubmit: async (d) => {
        await api('DELETE', `/api/students/${s.id}`, { confirm_name: d.confirm_name });
        toast(`${s.name} 학생 기록을 삭제했어요`);
        location.hash = '#/students';
      },
    });
  }

  // ───────── 피드백 기간 (원장) ─────────
  async function pagePeriods(el) {
    const { periods } = await api('GET', '/api/periods');
    el.innerHTML = `
      <div class="page-head"><div><h1>피드백 기간</h1><p>과목별로 언제까지 피드백을 보내야 하는지 정해 주세요. 대시보드에 D-day로 나와요.</p></div>
        <button class="btn primary" id="add">＋ 기간 만들기</button></div>
      <div class="card"><div class="table-wrap"><table class="list">
        <thead><tr><th>이름</th><th>과목</th><th>기간</th><th>상태</th><th>남은 피드백</th><th></th></tr></thead>
        <tbody>${periods.map((p) => `<tr><td><b>${h(p.title)}</b></td><td>${p.subjects.map(h).join(', ')}</td><td>${prettyDate(p.start_date)} ~ ${prettyDate(p.end_date)}</td>
          <td><span class="chip ${p.phase === 'overdue' ? 'red' : p.phase === 'open' ? 'green' : ''}">${h(p.badge)} ${h(p.dday)}</span></td><td>${p.unsent} / ${p.total}</td>
          <td style="text-align:right;white-space:nowrap"><a class="btn sm" href="#/feedback?period=${p.id}">보기</a> <button class="btn sm" data-edit="${p.id}">고치기</button> <button class="btn sm danger" data-del="${p.id}">삭제</button></td></tr>`).join('')}</tbody>
      </table></div>${periods.length ? '' : '<div class="empty">아직 기간이 없어요</div>'}</div>`;
    const byId = new Map(periods.map((p) => [p.id, p]));
    const form = (p = {}) => `
      <label class="field"><span>이름</span><input type="text" name="title" value="${h(p.title)}" required placeholder="예: 11월 수학 피드백"></label>
      <label class="field"><span>과목 (여러 개 고를 수 있어요)</span><div class="days">${SUBJECTS.map((s) => `<label><input type="checkbox" name="sub_${s}" ${(p.subjects || []).includes(s) ? 'checked' : ''}>${s}</label>`).join('')}</div></label>
      <div class="grid g2"><label class="field"><span>시작일</span><input type="date" name="start_date" value="${h(p.start_date)}" required></label><label class="field"><span>마감일</span><input type="date" name="end_date" value="${h(p.end_date)}" required></label></div>`;
    const toBody = (d) => ({ title: d.title, start_date: d.start_date, end_date: d.end_date, subjects: SUBJECTS.filter((s) => d['sub_' + s]) });
    $('#add').onclick = () => modal({ title: '피드백 기간 만들기', body: form(), onSubmit: async (d) => { await api('POST', '/api/periods', toBody(d)); toast('만들었어요'); reload(); } });
    $$('[data-edit]', el).forEach((b) => (b.onclick = () => { const p = byId.get(Number(b.dataset.edit)); modal({ title: '기간 고치기', body: form(p), onSubmit: async (d) => { await api('PATCH', `/api/periods/${p.id}`, toBody(d)); toast('저장했어요'); reload(); } }); }));
    $$('[data-del]', el).forEach((b) => (b.onclick = async () => {
      if (!confirm('이 기간을 지울까요?')) return;
      try { await api('DELETE', `/api/periods/${b.dataset.del}`); toast('지웠어요'); reload(); } catch (e) { toast(e.message); }
    }));
  }

  // ───────── 선생님 계정 (원장) ─────────
  async function pageTeachers(el) {
    const { users } = await api('GET', '/api/users');
    el.innerHTML = `
      <div class="page-head"><div><h1>선생님 계정</h1><p>선생님마다 아이디를 만들어 드리세요. 강사는 자기 반 학생만 보고, 감독은 전체 학생을 보며 학생 등록·반 배정을 할 수 있어요. 원장 전용 메뉴와 수납은 원장님만 봐요.</p></div>
        <button class="btn primary" id="add">＋ 선생님 추가</button></div>
      <div class="card"><div class="table-wrap"><table class="list">
        <thead><tr><th></th><th>이름</th><th>아이디</th><th>역할</th><th>고용 형태</th><th>재원생 수</th><th>연락처</th><th>담당 반</th><th>상태</th><th></th></tr></thead>
        <tbody>${users.map((u) => `<tr style="${u.active ? '' : 'opacity:.5'}"><td style="width:52px">${avatar(u.id, u.photo_v, u.name, 38)}</td><td><b>${h(u.name)}</b></td><td>${h(u.login_id)}</td><td>${roleChip(u)}</td>
          <td>${u.role === 'owner' ? '-' : u.employ_type ? `<span class="chip ${u.employ_type === '프리랜서' ? 'blue' : ''}">${h(u.employ_type)}</span>` : '<span class="small muted">미정</span>'}</td>
          <td>${u.role === 'owner' ? '<span class="small muted">항상 보임</span>' : `<button class="btn sm ${u.show_count ? 'primary' : ''}" data-cnt="${u.id}" title="선생님 대시보드에 재원생 수 보이기">${u.show_count ? 'ON 보임' : 'OFF 숨김'}</button>`}</td>
          <td>${h(fmtPhone(u.phone))}</td><td>${u.course_count}개</td><td>${u.active ? '<span class="chip green">사용 중</span>' : '<span class="chip">중지</span>'}</td>
          <td style="text-align:right"><button class="btn sm" data-edit="${u.id}">관리</button></td></tr>`).join('')}</tbody>
      </table></div></div>
      <div class="small muted mt">선생님이 그만두시면 [관리] → "사용 중지"를 눌러 주세요. 기록은 그대로 남고 로그인만 막혀요.</div>`;
    const byId = new Map(users.map((u) => [u.id, u]));
    $$('[data-cnt]', el).forEach((b) => (b.onclick = async () => { const u = byId.get(Number(b.dataset.cnt)); await api('PATCH', `/api/users/${u.id}`, { show_count: !u.show_count }); toast(`${u.name} 선생님 대시보드 재원생 수 ${u.show_count ? '숨김' : '보임'}`); reload(); }));
    $('#add').onclick = () => modal({
      title: '선생님 추가',
      body: `<label class="field"><span>이름</span><input type="text" name="name" required placeholder="예: Dee"></label>
        <label class="field"><span>아이디 (영어·숫자 3자 이상)</span><input type="text" name="login_id" required autocapitalize="off"></label>
        <label class="field"><span>처음 비밀번호 (8자 이상, 선생님께 알려 드리세요)</span><input type="text" name="password" required minlength="8"></label>
        <label class="field"><span>연락처 (선택)</span><input type="tel" name="phone"></label>
        <label class="field"><span>역할</span><select name="role"><option value="teacher">강사 (자기 반 학생만)</option><option value="manager">감독 (전체 학생 열람·학생 등록·반 배정)</option><option value="owner">원장 (모든 권한)</option></select></label>
        <label class="field"><span>고용 형태</span><select name="employ_type"><option value="">정하지 않음</option><option value="근로자" ${'' === '근로자' ? 'selected' : ''}>근로자</option><option value="프리랜서" ${'' === '프리랜서' ? 'selected' : ''}>프리랜서</option></select></label>
          <label class="inline-check"><input type="checkbox" name="show_count" > 선생님 대시보드에 <b>재원생 수</b> 보이기 <span class="small muted">(보통 근로자 OFF · 프리랜서 ON)</span></label>`,
      onOpen: (f) => { $('select[name=employ_type]', f).onchange = (e) => ($('input[name=show_count]', f).checked = e.target.value === '프리랜서'); },
      onSubmit: async (d) => { await api('POST', '/api/users', { ...d, show_count: !!d.show_count }); toast('계정을 만들었어요'); reload(); },
    });
    $$('[data-edit]', el).forEach((b) => (b.onclick = () => {
      const u = byId.get(Number(b.dataset.edit));
      modal({
        title: `${u.name} 계정 관리`,
        body: `<div class="photo-edit">${avatar(u.id, u.photo_v, u.name, 72)}<div><button type="button" class="btn sm" data-photo>사진 올리기·바꾸기</button>${u.photo_v ? ' <button type="button" class="btn sm danger" data-nophoto>사진 지우기</button>' : ''}<div class="small muted" style="margin-top:4px">얼굴이 잘 보이는 사진이 좋아요. 자동으로 정사각형으로 잘려요.</div></div></div>
          <label class="field"><span>이름</span><input type="text" name="name" value="${h(u.name)}" required></label>
          <label class="field"><span>연락처</span><input type="tel" name="phone" value="${h(fmtPhone(u.phone))}"></label>
          <label class="field"><span>새 비밀번호 (바꿀 때만 적어 주세요)</span><input type="text" name="password" minlength="8"></label>
          ${u.role === 'teacher' ? `<label class="field"><span>역할</span><select name="role"><option value="teacher" ${u.staff_role !== 'manager' ? 'selected' : ''}>강사 (자기 반 학생만)</option><option value="manager" ${u.staff_role === 'manager' ? 'selected' : ''}>감독 (전체 학생 열람·학생 등록·반 배정)</option></select></label>` : ''}
          ${u.role === 'teacher' ? `<label class="field"><span>고용 형태</span><select name="employ_type"><option value="">정하지 않음</option><option value="근로자" ${u.employ_type === '근로자' ? 'selected' : ''}>근로자</option><option value="프리랜서" ${u.employ_type === '프리랜서' ? 'selected' : ''}>프리랜서</option></select></label>
          <label class="inline-check"><input type="checkbox" name="show_count" ${u.show_count ? 'checked' : ''}> 선생님 대시보드에 <b>재원생 수</b> 보이기 <span class="small muted">(보통 근로자 OFF · 프리랜서 ON)</span></label>` : ''}
          ${u.id === state.me.id ? '' : `<label class="inline-check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> 사용 중 (끄면 로그인할 수 없어요)</label>`}`,
        onOpen: (f, close) => {
          const et = $('select[name=employ_type]', f); if (et) et.onchange = (e) => ($('input[name=show_count]', f).checked = e.target.value === '프리랜서');
          $('[data-photo]', f).onclick = () => pickPhoto(u.id, () => { close(); if (u.id === state.me.id) renderShell(); reload(); });
          const del = $('[data-nophoto]', f);
          if (del) del.onclick = async () => { await api('DELETE', `/api/users/${u.id}/photo`); if (u.id === state.me.id) { state.me.photo_v = null; renderShell(); } close(); toast('사진을 지웠어요'); reload(); };
        },
        onSubmit: async (d) => {
          const body = { name: d.name, phone: d.phone };
          if (d.role) body.role = d.role;
          if (u.role === 'teacher') { body.employ_type = d.employ_type || ''; body.show_count = !!d.show_count; }
          if (d.password) body.password = d.password;
          if (u.id !== state.me.id) body.active = !!d.active;
          await api('PATCH', `/api/users/${u.id}`, body);
          toast('저장했어요');
          reload();
        },
      });
    }));
  }

  // ───────── 설정 (원장) ─────────
  async function pageSettings(el) {
    const s = await api('GET', '/api/settings');
    const m = [...s.mottos, '', '', ''].slice(0, 3);
    el.innerHTML = `
      <div class="page-head"><div><h1>설정</h1></div></div>
      <form class="card" id="f">
        <h2>학원 정보</h2>
        <label class="field"><span>학원 이름</span><input type="text" name="academy_name" value="${h(s.academy_name)}" required></label>
        <label class="field"><span>대시보드 문구 3개 (운영 철학, 공지 등)</span>
          ${m.map((x, i) => `<input type="text" name="motto${i}" value="${h(x)}" style="margin-bottom:6px">`).join('')}</label>
        <h2 class="mt">문자 문구</h2>
        <p class="small muted" style="margin-top:-6px">{ } 안의 글자는 자동으로 바뀌어요.</p>
        <label class="field"><span>출결 알림 — 쓸 수 있는 칸: {학원} {학생} {날짜} {반} {상태} {메모}</span><textarea name="tpl_attendance">${h(s.tpl_attendance)}</textarea></label>

        <h2 class="mt">할인 항목</h2>
        <p class="small muted" style="margin-top:-6px">학생 카드에서 체크하면 월 수강료에서 빠져요. 이름이나 금액을 바꾸면 체크된 학생 모두에게 바로 반영돼요.</p>
        <div id="discs">${s.discount_items.map((i) => `<div class="row disc-row" style="margin-bottom:6px"><input type="hidden" value="${h(i.id)}" data-did><input type="text" value="${h(i.name)}" data-dname style="flex:2"><input type="text" value="${i.amount}" data-damt inputmode="numeric" style="flex:1"><span class="small muted">원</span><button type="button" class="btn sm danger" data-ddel>✕</button></div>`).join('')}</div>
        <button type="button" class="btn sm" id="discAdd">＋ 할인 항목 추가</button>
        <h2 class="mt">추가 수업료 항목</h2>
        <p class="small muted" style="margin-top:-6px">학생 카드에서 체크하면 월 수강료에 <b>더해져요</b>. 예: 사고력수학 1회, 2회</p>
        <div id="extras">${(s.extra_items || []).map((i) => `<div class="row extra-row" style="margin-bottom:6px"><input type="hidden" value="${h(i.id)}" data-did><input type="text" value="${h(i.name)}" data-dname style="flex:2"><input type="text" value="${i.amount}" data-damt inputmode="numeric" style="flex:1"><span class="small muted">원</span><button type="button" class="btn sm danger" data-ddel>✕</button></div>`).join('')}</div>
        <button type="button" class="btn sm" id="extraAdd">＋ 추가 수업료 항목 추가</button>
        <h2 class="mt">교재 거래처</h2>
        <label class="field"><span>한 줄에 하나씩</span><textarea name="suppliers" style="min-height:110px">${h(s.book_suppliers.join('\n'))}</textarea></label>
        <h2 class="mt">청구서</h2>
        <label class="field"><span>교육비 입금 계좌</span><input type="text" name="bank_account" value="${h(s.bank_account || '')}" placeholder="예: 농협 123-4567-8901 (예금주 새솔학원)"></label>
        <label class="field"><span>교재비 입금 계좌 (교육비와 같으면 비워 두세요)</span><input type="text" name="bank_account_book" value="${h(s.bank_account_book || '')}" placeholder="예: 국민 987-65-43210 (예금주 이은희)"></label>
        <p class="small muted" style="margin-top:-6px">청구서에는 청구하는 항목에 맞는 계좌만 들어가요. 교육비·교재비를 같이 청구하면 두 계좌가 따로 적혀요.</p>
        <p class="small muted">청구서 문구 — 쓸 수 있는 칸: {학원} {학생} {월} {내역} {합계} {계좌}</p>
        <label class="field"><span>💳 교육비 청구서 문구</span><textarea name="tpl_bill_tuition" style="min-height:130px">${h(s.tpl_bill_tuition)}</textarea></label>
        <label class="field"><span>📚 교재비 청구서 문구</span><textarea name="tpl_bill_book" style="min-height:130px">${h(s.tpl_bill_book)}</textarea></label>
        <label class="field"><span>🧾 함께 청구할 때 문구</span><textarea name="tpl_bill" style="min-height:130px">${h(s.tpl_bill)}</textarea></label>
        <h2 class="mt">영단어 시험</h2>
        <div class="row"><label class="inline-check">통과 기준 <input type="number" name="word_pass_pct" value="${h(s.word_pass_pct || 90)}" min="1" max="100" style="width:80px"> % 이상 맞히면 통과</label></div>
        <p class="small muted mt">단어 교재 (교재 이름 · 개수 · 단위 — 채점 화면에서 Day 1~N 또는 UNIT 01~N으로 범위를 골라요. 리드잇·그래머스테이지·리스닝스테이지는 UNIT 16개예요)</p>
        <div id="wbooks">${s.word_books.map((b) => wbRowHtml(b)).join('')}</div>
        <button type="button" class="btn sm" id="wbAdd">＋ 단어 교재 추가</button>

        <div class="small muted mt">단어시험에서 떨어지면 — 초등부: 틀린단어 10번 쓰기(한글뜻+스펠링)가 새솔 노트에 자동으로 나가요 · 중고등부: 재시험이에요</div>
        <label class="field mt"><span>재시험 안내 문자 — 쓸 수 있는 칸: {학원} {학생} {일시} {교재} {범위} {메모}</span><textarea name="tpl_word_retest" style="min-height:100px">${h(s.tpl_word_retest || '')}</textarea></label>
        <label class="field mt"><span>🔁 보강 안내 문자 — 쓸 수 있는 칸: {학원} {학생} {일시} {반} {선생님} {사유}</span><textarea name="tpl_makeup" style="min-height:110px">${h(s.tpl_makeup || '')}</textarea></label>
        <label class="field mt"><span>📊 학습 보고서 문자 — 쓸 수 있는 칸: {학원} {학생} {기간} {링크} ({기간}은 '11월', '2026년 1학기', '2026학년도'처럼 들어가요)</span><textarea name="tpl_report" style="min-height:110px">${h(s.tpl_report || '')}</textarea></label>
        <h2 class="mt">수업 일지 알림</h2>
        <p class="small muted" style="margin-top:-6px">수업이 끝나고 정한 시간이 지나도 일지가 없으면 그 선생님 대시보드에 알림이 뜨고, 문자도 보낼 수 있어요. 문자는 30분마다 확인해서 한 수업에 한 번만 보내요. (선생님 연락처가 [선생님 계정]에 있어야 해요)</p>
        <div class="row" style="gap:14px">
          <label class="inline-check"><input type="checkbox" name="lr_on" ${s.log_remind.on ? 'checked' : ''}> 알림 켜기</label>
          <label class="inline-check">수업 다음 날 <input type="time" name="lr_at" value="${h(s.log_remind.at || '13:00')}" style="width:auto"> 에 (전날 일지가 없을 때)</label>
          <span class="small muted">선생님 앱으로 알림이 가요 (문자는 안 가요)</span>
        </div>
        <label class="inline-check mt" style="display:flex">이 날짜부터 일지 확인 <input type="date" name="lr_start" value="${h(s.log_remind.start_date || '')}" style="width:auto"> <span class="small muted">(이 날짜 전 수업은 "안 쓴 일지"로 세지 않아요. 앱을 처음 쓰기 시작하는 날로 정해 주세요)</span></label>

        <h2 class="mt">강사에게 보여 줄 학생 정보</h2>
        <p class="small muted" style="margin-top:-6px">원장님은 항상 전부 볼 수 있어요. 강사는 체크한 항목만, 그리고 자기 반 학생만 볼 수 있어요. 감독은 전체 학생의 인적사항·연락처를 보고, 수강료·수납은 볼 수 없어요(주소는 이 체크를 따라요). 수납 기록은 원장님만 쓸 수 있어요.</p>
        <div class="view-grid">${Object.entries(s.teacher_view_labels).map(([k, l]) => `<label class="inline-check"><input type="checkbox" name="tv_${k}" ${s.teacher_view[k] ? 'checked' : ''}> ${h(l)}</label>`).join('')}</div>
        <h2 class="mt">문자 발송 방식</h2>
        <label class="inline-check" style="display:flex;margin-bottom:6px"><input type="radio" name="send_mode" value="preview" ${s.send_mode !== 'real' ? 'checked' : ''}> 미리보기 (연습용 — 실제로 나가지 않고 기록만 남아요)</label>
        <label class="inline-check" style="display:flex"><input type="radio" name="send_mode" value="real" ${s.send_mode === 'real' ? 'checked' : ''} ${s.solapi_ready ? '' : 'disabled'}> 실제 발송 (솔라피로 학부모님께 문자가 나가요)</label>
        <p class="small ${s.solapi_ready ? 'muted' : ''}" style="${s.solapi_ready ? '' : 'color:var(--orange)'}">${s.solapi_ready ? '✅ 솔라피 연결 준비가 끝났어요.' : '⚠️ 솔라피 키가 아직 등록되지 않았어요. Cloudflare에 키를 넣으면 "실제 발송"을 고를 수 있어요.'}</p>
        <h2 class="mt">💬 카카오 알림톡</h2>
        <p class="small muted" style="margin-top:-6px">켜 두면 아래에 템플릿 ID를 넣은 종류는 <b>알림톡</b>으로 보내요. 알림톡이 안 가면(카톡이 없거나 차단) <b>30분 안에 문자로 다시</b> 보내요. 템플릿 ID를 비워 둔 종류와 직접 쓰는 문자는 지금처럼 문자로 가요. "실제 발송"일 때만 나가요.</p>
        <label class="inline-check" style="display:flex;margin-bottom:6px"><input type="checkbox" name="ka_on" ${s.kakao.on ? 'checked' : ''}> 알림톡으로 보내기</label>
        <label style="display:block;margin-top:8px">카카오 채널 ID <span class="small muted">(pfId · 솔라피 → 카카오 채널 목록에 있어요, KA01PF로 시작)</span><input name="ka_pfid" style="display:block;width:100%;max-width:420px" value="${h(s.kakao.pfid)}" placeholder="KA01PF..." autocomplete="off"></label>
        <label style="display:block;margin-top:8px">수납 안내에 넣을 학원 전화번호 <span class="small muted">(비우면 문자 발신번호)</span><input name="ka_tel" style="display:block;width:100%;max-width:420px" value="${h(s.kakao.tel)}" placeholder="054-000-0000"></label>
        <div class="mt"><b>템플릿 ID</b> <span class="small muted">(솔라피 → 알림톡 템플릿 목록, <b>승인</b>된 것만 넣어 주세요)</span></div>
        ${s.kakao_kinds.map((k) => `<label style="display:block;margin-top:8px">${h(k.label)}${k.key === 'word' ? ' <span class="small muted">(지금은 단어시험 결과를 보내지 않아서 안 써요)</span>' : ''}<div class="small muted">변수: ${k.vars.map((v) => `#{${v}}`).join(' ')}</div><input name="ka_t_${k.key}" style="display:block;width:100%;max-width:420px" value="${h(s.kakao.tpl[k.key] || '')}" placeholder="템플릿 ID" autocomplete="off"></label>`).join('')}
        <div class="err"></div>
        <div class="row mt"><span class="space"></span><button class="btn primary">저장하기</button></div>
      </form>`;
    const wireWb = (row) => ($('[data-wbdel]', row).onclick = () => row.remove());
    $$('.wb-row', el).forEach(wireWb);
    $('#wbAdd').onclick = () => { const t = document.createElement('div'); t.innerHTML = wbRowHtml({ name: '', days: 40, unit: 'Day' }); const dv = t.firstElementChild; $('#wbooks').appendChild(dv); wireWb(dv); $('.wb-name', dv).focus(); };
    const wireDisc = (row) => ($('[data-ddel]', row).onclick = () => row.remove());
    $$('.disc-row', el).forEach(wireDisc);
    $('#discAdd').onclick = () => {
      const div = document.createElement('div');
      div.className = 'row disc-row';
      div.style.marginBottom = '6px';
      div.innerHTML = '<input type="hidden" value="" data-did><input type="text" data-dname placeholder="할인 이름" style="flex:2"><input type="text" data-damt inputmode="numeric" placeholder="금액" style="flex:1"><span class="small muted">원</span><button type="button" class="btn sm danger" data-ddel>✕</button>';
      $('#discs').appendChild(div);
      wireDisc(div);
    };
    $$('.extra-row', el).forEach(wireDisc);
    $('#extraAdd').onclick = () => {
      const div = document.createElement('div');
      div.className = 'row extra-row';
      div.style.marginBottom = '6px';
      div.innerHTML = '<input type="hidden" value="" data-did><input type="text" data-dname placeholder="예: 사고력수학 3회" style="flex:2"><input type="text" data-damt inputmode="numeric" placeholder="금액" style="flex:1"><span class="small muted">원</span><button type="button" class="btn sm danger" data-ddel>✕</button>';
      $('#extras').appendChild(div);
      wireDisc(div);
    };
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      try {
        const teacher_view = Object.fromEntries(Object.keys(s.teacher_view_labels).map((k) => [k, !!d['tv_' + k]]));
        const discount_items = $$('.disc-row', e.target).map((r) => ({ id: $('[data-did]', r).value, name: $('[data-dname]', r).value, amount: $('[data-damt]', r).value })).filter((x) => x.name.trim());
        const extra_items = $$('.extra-row', e.target).map((r) => ({ id: $('[data-did]', r).value, name: $('[data-dname]', r).value, amount: $('[data-damt]', r).value })).filter((x) => x.name.trim());
        const book_suppliers = String(d.suppliers || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        await api('PUT', '/api/settings', { academy_name: d.academy_name, mottos: [d.motto0, d.motto1, d.motto2], tpl_attendance: d.tpl_attendance, send_mode: d.send_mode, teacher_view, discount_items, extra_items, book_suppliers, bank_account: d.bank_account, bank_account_book: d.bank_account_book, tpl_bill: d.tpl_bill, tpl_bill_tuition: d.tpl_bill_tuition, tpl_bill_book: d.tpl_bill_book, word_pass_pct: d.word_pass_pct, tpl_word_retest: d.tpl_word_retest, word_hw_text: d.word_hw_text, tpl_makeup: d.tpl_makeup, tpl_report: d.tpl_report, kakao: { on: !!d.ka_on, pfid: d.ka_pfid || '', tel: d.ka_tel || '', tpl: Object.fromEntries(s.kakao_kinds.map((k) => [k.key, d[`ka_t_${k.key}`] || ''])) }, word_books: $$('.wb-row', e.target).map((r) => ({ name: $('.wb-name', r).value, days: $('.wb-days', r).value, unit: $('.wb-unit', r).value })), log_remind: { on: !!d.lr_on, after_min: 60, at: d.lr_at, sms: false, start_date: d.lr_start } });
        state.academy = d.academy_name;
        toast('저장했어요');
        renderShell();
        router();
      } catch (err) { $('.err', e.target).textContent = err.message; }
    };
  }

  // ───────── 내 정보 ─────────
  async function pageMe(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>내 정보</h1><p>${h(state.me.name)} · ${roleLabel(state.me)} · 아이디 ${h(state.me.login_id)}</p></div></div>
      <div class="card" style="max-width:440px">
        <h2>내 사진</h2>
        <div class="photo-edit">${avatar(state.me.id, state.me.photo_v, state.me.name, 72)}<div><button class="btn primary sm" id="photo">사진 올리기·바꾸기</button>${state.me.photo_v ? ' <button class="btn sm danger" id="nophoto">지우기</button>' : ''}<div class="small muted" style="margin-top:4px">다른 선생님과 원장님 화면에서 내 이름 옆에 나와요.</div></div></div>
      </div>
      <form class="card" id="f" style="max-width:440px">
        <h2>비밀번호 바꾸기</h2>
        <label class="field"><span>지금 비밀번호</span><input type="password" name="current" required autocomplete="current-password"></label>
        <label class="field"><span>새 비밀번호 (8자 이상)</span><input type="password" name="next" required minlength="8" autocomplete="new-password"></label>
        <label class="field"><span>새 비밀번호 한 번 더</span><input type="password" name="next2" required autocomplete="new-password"></label>
        <div class="err"></div>
        <button class="btn primary">바꾸기</button>
      </form>`;
    $('#photo').onclick = () => pickPhoto(state.me.id, () => { renderShell(); router(); });
    if ($('#nophoto')) $('#nophoto').onclick = async () => { await api('DELETE', `/api/users/${state.me.id}/photo`); state.me.photo_v = null; toast('사진을 지웠어요'); renderShell(); router(); };
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      if (d.next !== d.next2) return ($('.err', e.target).textContent = '새 비밀번호 두 개가 서로 달라요');
      try { await api('POST', '/api/me/password', d); toast('비밀번호를 바꿨어요'); e.target.reset(); } catch (err) { $('.err', e.target).textContent = err.message; }
    };
  }



  // ───────── 교재 관리 ─────────
  // 📥 예전 프로그램(아이키즈 등) 배부 내역 옮기기: 엑셀 → 미리보기 → 가져오기
  function importDeliveriesModal() {
    let rows = [];
    const HEAD = ['날짜', '학생', '교재', '권수', '금액(1권)', '메모'];
    modal({
      title: '📥 배부 내역 가져오기', wide: true, submitText: '가져오기',
      body: `<p class="small">예전 프로그램에서 배부했지만 <b>아직 돈을 안 받은 교재</b>를 옮겨요. 줄마다 <b>그날 입고 → 같은 날 배부</b>로 기록해서 재고 숫자는 그대로이고, 금액은 <b>청구서 교재비</b>에 들어가요.</p>
        <div class="row mt-s"><button type="button" class="btn sm" id="idTpl">⬇ 엑셀 양식</button><label class="btn sm primary" style="cursor:pointer">📂 엑셀 파일 고르기<input type="file" id="idFile" accept=".xlsx,.csv" hidden></label><span class="small muted">첫 줄: ${HEAD.join(' · ')}</span></div>
        <div id="idPrev" class="mt"></div>`,
      onOpen: (f) => {
        $('#idTpl', f).onclick = () => downloadXlsx('배부내역_가져오기_양식.xlsx', [{ name: '배부', rows: [HEAD, ['2026-11-07', '(예) 홍길동', '(예) 교재 이름', 1, 20000, '아이키즈']] }]);
        $('#idFile', f).onchange = async (e) => {
          const file = e.target.files[0]; if (!file) return;
          const box = $('#idPrev', f); box.innerHTML = '<div class="small muted">읽는 중…</div>';
          try {
            const grid = /\.csv$/i.test(file.name) ? (await file.text()).replace(/^﻿/, '').split(/\r?\n/).map((l) => l.split(',')) : await readXlsx(file);
            const body = grid.slice(1).filter((r) => r && r.some((c) => String(c ?? '').trim()));
            const dateOf = (v) => (/^\d{5}(\.\d+)?$/.test(String(v ?? '').trim()) && Number(v) > 30000 ? new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10) : String(v ?? '').trim());
            rows = body.filter((r) => !/^\(예\)/.test(String(r[1] || ''))).map((r) => ({ date: dateOf(r[0]), student: r[1], book: r[2], qty: r[3], price: String(r[4] ?? '').replace(/[^\d]/g, ''), memo: r[5] }));
            const d = await api('POST', '/api/catalog/import-deliveries', { rows, dry: true });
            box.innerHTML = `<div class="row small"><span class="chip green">가져올 줄 ${d.ok_n}</span>${d.err_n ? `<span class="chip red">못 가져오는 줄 ${d.err_n}</span>` : ''}${d.new_books.length ? `<span class="chip orange">새로 만들 교재 ${d.new_books.length}종</span>` : ''}</div>
              <div class="table-wrap mt-s" style="max-height:340px;overflow:auto"><table class="list"><thead><tr><th>날짜</th><th>학생</th><th>교재</th><th>권수</th><th>금액</th><th>확인</th></tr></thead><tbody>
              ${d.rows.map((o) => `<tr><td>${h(o.date)}</td><td>${h(o.student)}</td><td>${h(o.book)}${o.new_book && !o.error ? ' <span class="chip orange">새 교재</span>' : ''}</td><td>${o.qty}</td><td>${o.price != null ? won(o.price * o.qty) : '-'}</td><td>${o.error ? `<span class="red-t small">${h(o.error)}</span>` : '✅'}</td></tr>`).join('')}</tbody></table></div>
              ${d.err_n ? '<div class="small muted mt-s">빨간 줄은 빼고 가져와요. 엑셀을 고쳐서 다시 고르면 돼요.</div>' : ''}`;
          } catch (err) { box.innerHTML = `<div class="red-t small">${h(err.message)}</div>`; rows = []; }
        };
      },
      onSubmit: async () => {
        if (!rows.length) throw new Error('먼저 엑셀 파일을 골라 주세요');
        const r = await api('POST', '/api/catalog/import-deliveries', { rows });
        toast(`${r.count}건을 가져왔어요${r.skipped ? ` · ${r.skipped}건은 건너뛰었어요` : ''}`);
        router();
      },
    });
  }
  async function pageBooks(el, parts, query) {
    if (parts[0]) return pageBook(el, Number(parts[0]));
    const manage = canEditStudents();
    const OFF = query.status === 'off', HID = query.status === 'hidden';
    const qs = new URLSearchParams(Object.entries({ level: query.level, subject: query.subject, supplier: query.supplier, q: query.q, status: OFF ? 'off' : HID ? 'hidden' : '' }).filter(([, v]) => v)).toString();
    const d = await api('GET', '/api/catalog' + (qs ? '?' + qs : ''));
    let books = d.books;
    if (query.low) books = books.filter((b) => b.stock <= 3);
    const go = (patch) => {
      const q2 = { level: query.level, subject: query.subject, supplier: query.supplier, q: query.q, low: query.low, status: query.status, ...patch };
      location.hash = '#/books?' + new URLSearchParams(Object.entries(q2).filter(([, v]) => v)).toString();
    };
    const tabs = (key, list, label) => `<div class="tabs"><button class="btn sm ${!query[key] ? 'primary' : ''}" data-tab="${key}" data-v="">${label}</button>${list.map((x) => `<button class="btn sm ${query[key] === x ? 'primary' : ''}" data-tab="${key}" data-v="${h(x)}">${h(x)}</button>`).join('')}</div>`;
    el.innerHTML = `
      <div class="page-head"><div><h1>교재 관리</h1><p>교재를 등록하고 입고를 기록하면 재고가 자동으로 계산돼요. 학생에게 배부하면 재고에서 빠지고 학생 카드에 기록돼요.</p></div>
        ${manage ? `<div class="row">${isOwner() || isManager() ? '<button class="btn" id="impDel">📥 배부 내역 가져오기</button>' : ''}<button class="btn primary" id="addBk">＋ 교재 등록</button></div>` : ''}</div>
      <div class="row"><div class="seg bk-status"><button type="button" data-bst="" class="${OFF || HID ? '' : 'on'}">📗 사용 ${d.on_n}</button><button type="button" data-bst="off" class="${OFF ? 'on' : ''}">📕 종료 ${d.off_n}</button><button type="button" data-bst="hidden" class="${HID ? 'on' : ''}">🙈 숨김 ${d.hid_n || 0}</button></div>
        <span class="small muted">${HID ? '숨긴 교재예요 · 교재 목록과 배부할 때 고르는 칸에 안 보여요 · [보이기]로 되돌릴 수 있어요' : OFF ? `종료된 교재예요 · 입고·배부는 할 수 없고 기록은 그대로 남아요${isOwner() ? ' · [🗑 삭제]로 지울 수 있어요' : ''}` : '교재 카드 [내역] → [종료하기]로 더 쓰지 않는 교재를 종료할 수 있어요 · 안 보이게 하려면 [숨기기]'}</span></div>
      <div class="card mt-s">
        ${tabs('level', d.levels, '전체 학년')}
        <div style="margin-top:6px">${tabs('subject', ['국어', '영어', '수학', '과학', '사회', '기타'], '전체 과목')}</div>
        <form class="row mt" id="bf">
          <select name="supplier" style="width:auto"><option value="">모든 거래처</option>${d.suppliers.map((x) => `<option ${query.supplier === x ? 'selected' : ''}>${h(x)}</option>`).join('')}</select>
          <input type="search" name="q" placeholder="교재명 검색" value="${h(query.q || '')}" style="width:180px">
          <label class="inline-check small"><input type="checkbox" name="low" ${query.low ? 'checked' : ''}> 재고 3권 이하만</label>
          <button class="btn">찾기</button><span class="space"></span><span class="small muted">${books.length}종 · 재고 합계 ${books.reduce((a, b) => a + b.stock, 0)}권</span>
        </form>
      </div>
      <div class="bookgrid mt">${books.map((b) => `
        <div class="card bookcard ${b.active ? '' : 'off'}">
          <a href="#/books/${b.id}" class="bk-img">${bookImg(b.id, b.image_v, 92)}</a>
          <div class="bk-info">
            <a href="#/books/${b.id}" class="bk-name">${h(b.name)}</a>
            <div class="small muted">${[b.level, b.subject, b.supplier].filter(Boolean).map(h).join(' · ')}</div>
            <div class="small" style="margin-top:4px">정가 <s class="muted">${won(b.list_price)}</s> · 판매 <b>${won(b.sale_price ?? b.list_price)}</b></div>
            <div class="row" style="margin-top:6px"><span class="chip ${b.stock <= 0 ? 'red' : b.stock <= 3 ? 'orange' : 'green'}">재고 ${b.stock}권</span><span class="small muted">입고 ${b.stock_in} · 배부 ${b.delivered}</span></div>
            ${b.active ? '' : `<div class="row" style="margin-top:6px"><span class="chip red">종료 · ${h(b.end_reason || '판매 중지')}</span>${b.ended_at ? `<span class="small muted">${h(String(b.ended_at).slice(0, 10))}</span>` : ''}</div>`}
            <div class="row" style="margin-top:8px">${b.active ? `${manage ? `<button class="btn sm" data-in="${b.id}">＋ 입고</button>` : ''}<button class="btn sm" data-give="${b.id}">배부</button>` : ''}<a class="btn sm" href="#/books/${b.id}">내역</a>${manage ? `<button class="btn sm" data-hide="${b.id}" data-hv="${b.hidden ? 0 : 1}">${b.hidden ? '👁 보이기' : '🙈 숨기기'}</button>` : ''}${isOwner() && !b.active ? `<button class="btn sm danger" data-bdel="${b.id}">🗑 삭제</button>` : ''}</div>
          </div>
        </div>`).join('') || '<div class="card empty">교재가 없어요</div>'}</div>`;
    $$('[data-tab]', el).forEach((b) => (b.onclick = () => go({ [b.dataset.tab]: b.dataset.v })));
    $('#bf').onsubmit = (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); go({ supplier: f.supplier, q: f.q, low: f.low ? '1' : '' }); };
    $$('[data-bst]', el).forEach((b) => (b.onclick = () => go({ status: b.dataset.bst })));
    if ($('#addBk')) $('#addBk').onclick = () => bookModal(d);
    if ($('#impDel')) $('#impDel').onclick = () => importDeliveriesModal();
    $$('[data-in]', el).forEach((b) => (b.onclick = () => stockModal(books.find((x) => x.id === Number(b.dataset.in)), d.suppliers)));
    $$('[data-give]', el).forEach((b) => (b.onclick = () => deliverModal(books.find((x) => x.id === Number(b.dataset.give)))));
    $$('[data-hide]', el).forEach((b) => (b.onclick = () => bookHide(books.find((x) => x.id === Number(b.dataset.hide)), b.dataset.hv === '1')));
    $$('[data-bdel]', el).forEach((b) => (b.onclick = () => bookDelete(books.find((x) => x.id === Number(b.dataset.bdel)))));
  }
  // 🙈 교재 숨기기 / 다시 보이기
  async function bookHide(b, hide) {
    try { await api('POST', `/api/catalog/${b.id}/hide`, { hidden: hide ? 1 : 0 }); toast(hide ? `숨겼어요 · [🙈 숨김]에서 볼 수 있어요` : '다시 보이게 했어요'); reload(); } catch (e) { toast(e.message); }
  }
  // 🗑 종료된 교재 삭제 (원장)
  async function bookDelete(b, after) {
    const used = b.stock_in || b.delivered;
    if (!confirm(`'${b.name}'을(를) 삭제할까요?\n\n${used ? `• 교재와 입고 기록(${b.stock_in}권)은 지워져요\n• 학생에게 배부한 기록(${b.delivered}권)과 교재비는 학생 명부·청구서에 그대로 남아요\n\n` : ''}되돌릴 수 없어요.`)) return;
    try { await api('DELETE', `/api/catalog/${b.id}`); toast('삭제했어요'); if (after) location.hash = after; else reload(); } catch (e) { toast(e.message); }
  }

  // 📕 교재 종료: 조건 확인 → 이유 고르기
  async function bookEndModal(b) {
    const c = await api('GET', `/api/catalog/${b.id}/end-check`);
    const ok = (yes, text) => `<div class="end-cond ${yes ? 'ok' : 'no'}">${yes ? '✅' : '⛔'} ${text}</div>`;
    modal({
      title: `📕 ${b.name} 종료하기`, submitText: c.can ? '종료하기' : '닫기',
      body: `<div class="small muted">아래 둘 중 하나면 종료할 수 있어요.</div>
        <div class="end-box mt-s"><b>① 한 번도 안 쓴 교재</b>${ok(c.stock_in === 0, `입고 ${c.stock_in}권`)}${ok(c.delivered === 0, `배부 ${c.delivered}권`)}</div>
        <div class="end-box mt-s"><b>② 다 나눠 주고 돈도 다 받은 교재</b>${ok(c.stock <= 0, `재고 ${c.stock}권`)}${ok(!c.unpaid.length, c.unpaid.length ? `교재비 덜 낸 학생 ${c.unpaid.length}명 (${c.unpaid_amount.toLocaleString('ko-KR')}원)` : '배부된 교재 모두 완납')}
          ${c.unpaid.length ? `<div class="small muted">${c.unpaid.slice(0, 10).map((x) => `${h(x.student_name || '')} ${x.unpaid.toLocaleString('ko-KR')}원`).join(' · ')}${c.unpaid.length > 10 ? ' …' : ''}</div>` : ''}</div>
        ${c.can ? `<div class="field mt"><span>종료 이유</span><div class="seg" id="endWhy">${['사용안함', '교재리뉴얼'].map((r) => `<button type="button" data-r="${r}">${r}</button>`).join('')}</div></div>
          <div class="small muted">종료하면 [종료] 목록으로 옮겨지고, 입고·배부를 더 할 수 없어요. 지난 기록은 그대로 남고 [다시 사용]으로 되돌릴 수 있어요.</div>`
          : `<div class="banner mt">아직 종료할 수 없어요 · ${h(c.why)}</div>`}`,
      onOpen: (f) => $$('#endWhy button', f).forEach((x) => (x.onclick = () => { $$('#endWhy button', f).forEach((y) => y.classList.remove('on')); x.classList.add('on'); })),
      onSubmit: async () => {
        if (!c.can) return;
        const r = $('#endWhy button.on');
        if (!r) throw new Error('종료 이유를 골라 주세요');
        await api('POST', `/api/catalog/${b.id}/end`, { reason: r.dataset.r });
        toast(`종료했어요 · ${r.dataset.r}`);
        location.hash = '#/books?status=off';
      },
    });
  }
  function bookModal(meta, b = null) {
    modal({
      title: b ? '교재 고치기' : '교재 등록', wide: true,
      body: `
        <div class="grid g2">
          <label class="field"><span>교재명 *</span><input type="text" name="name" value="${h(b ? b.name : '')}" required placeholder="예: 쎈 수학 중2-1"></label>
          <label class="field"><span>거래처</span><select name="supplier"><option value="">선택 안 함</option>${meta.suppliers.map((x) => `<option ${b && b.supplier === x ? 'selected' : ''}>${h(x)}</option>`).join('')}</select></label>
          <label class="field"><span>학년 구분</span><select name="level"><option value="">선택 안 함</option>${meta.levels.map((x) => `<option ${b && b.level === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>과목</span><select name="subject"><option value="">선택 안 함</option>${meta.subjects.map((x) => `<option ${b && b.subject === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>정가</span><input type="text" name="list_price" inputmode="numeric" value="${h(b ? b.list_price ?? '' : '')}" placeholder="예: 17000"></label>
          <label class="field"><span>판매가 (할인가)</span><input type="text" name="sale_price" inputmode="numeric" value="${h(b ? b.sale_price ?? '' : '')}" placeholder="예: 15000"></label>
        </div>
        ${b ? '' : `<div class="grid g2"><label class="field"><span>처음 입고 수량 (선택)</span><input type="text" name="first_qty" inputmode="numeric" placeholder="예: 20"></label>
          <label class="field"><span>입고일</span><input type="date" name="first_date" value="${todayStr()}"></label></div>`}
        <label class="field"><span>메모</span><input type="text" name="memo" value="${h(b ? b.memo || '' : '')}"></label>
        ${b ? '' : '<p class="small muted">교재 사진은 저장한 다음 교재 화면에서 올릴 수 있어요.</p>'}`,
      onSubmit: async (f) => {
        const body = { ...f };
        if (b) { await api('PATCH', `/api/catalog/${b.id}`, body); toast('저장했어요'); reload(); }
        else { const r = await api('POST', '/api/catalog', body); toast('교재를 등록했어요. 사진을 올려 주세요'); location.hash = `#/books/${r.id}`; }
      },
    });
  }
  function stockModal(b, suppliers) {
    modal({
      title: `${b.name} 입고`,
      body: `<div class="grid g2"><label class="field"><span>입고일</span><input type="date" name="date" value="${todayStr()}"></label>
        <label class="field"><span>수량 (반품·조정은 -2처럼)</span><input type="text" name="qty" inputmode="numeric" required></label></div>
        <label class="field"><span>거래처</span><select name="supplier">${suppliers.map((x) => `<option ${b.supplier === x ? 'selected' : ''}>${h(x)}</option>`).join('')}</select></label>
        <label class="field"><span>메모</span><input type="text" name="memo" placeholder="예: 거래명세서 번호"></label>`,
      onSubmit: async (f) => { await api('POST', `/api/catalog/${b.id}/stock`, f); toast('입고를 기록했어요'); reload(); },
    });
  }
  async function deliverModal(b) {
    const [{ courses }, { students }] = await Promise.all([api('GET', '/api/courses'), api('GET', '/api/students?status=재원')]);
    const members = new Map();
    modal({
      title: `${b.name} 배부`, wide: true,
      body: `<div class="row" style="margin-bottom:10px">${bookImg(b.id, b.image_v, 48)}<div><b>${h(b.name)}</b><div class="small muted">판매가 ${won(b.sale_price ?? b.list_price)} · 재고 ${b.stock}권</div></div></div>
        <div class="grid g2"><label class="field"><span>배부일</span><input type="date" name="date" value="${todayStr()}"></label>
        <label class="field"><span>한 권 가격 (교재비로 청구돼요)</span><input type="text" name="price" inputmode="numeric" value="${h(b.sale_price ?? b.list_price ?? '')}"></label></div>
        <label class="field"><span>반 전체 고르기</span><select id="crs"><option value="">— 반 고르기 —</option>${courses.map((c) => `<option value="${c.id}">${h(c.name)} (${c.student_count}명)</option>`).join('')}</select></label>
        <input type="search" id="find" placeholder="이름·학교로 찾기" style="margin-bottom:8px">
        <div class="checklist">${students.map((x) => `<label data-txt="${h((x.name + ' ' + (x.school || '') + ' ' + (x.grade || '')).toLowerCase())}"><input type="checkbox" name="s_${x.id}"> <b>${h(x.name)}</b> <span class="muted small">${h(x.school || '')} ${h(x.grade || '')}</span></label>`).join('')}</div>
        <div class="small muted" style="margin-top:6px" id="cnt"></div>
        <label class="field mt"><span>메모</span><input type="text" name="memo"></label>`,
      submitText: '배부 기록하기',
      onOpen: (f) => {
        const upd = () => ($('#cnt', f).textContent = `${$$('.checklist input:checked', f).length}명 선택 · 배부 후 재고 ${b.stock - $$('.checklist input:checked', f).length}권`);
        upd();
        $$('.checklist input', f).forEach((i) => (i.onchange = upd));
        $('#find', f).oninput = (e) => { const t = e.target.value.trim().toLowerCase(); $$('.checklist label', f).forEach((l) => (l.style.display = !t || l.dataset.txt.includes(t) ? '' : 'none')); };
        $('#crs', f).onchange = async (e) => {
          if (!e.target.value) return;
          const cid = Number(e.target.value);
          if (!members.has(cid)) members.set(cid, (await api('GET', `/api/courses/${cid}`)).students.map((x) => x.id));
          for (const sid of members.get(cid)) { const cb = $(`input[name=s_${sid}]`, f); if (cb) cb.checked = true; }
          upd();
        };
      },
      onSubmit: async (f) => {
        const ids = Object.keys(f).filter((k) => k.startsWith('s_')).map((k) => Number(k.slice(2)));
        const r = await api('POST', `/api/catalog/${b.id}/deliver`, { student_ids: ids, date: f.date, price: f.price, memo: f.memo });
        toast(`${r.count}명에게 배부했어요`);
        reload();
      },
    });
  }

  async function pageBook(el, id) {
    const d = await api('GET', `/api/catalog/${id}`);
    const b = d.book, manage = canEditStudents();
    const meta = manage ? await api('GET', '/api/catalog?active=all') : null;
    el.innerHTML = `
      <div><a href="#/books" class="small muted">← 교재 관리</a></div>
      <div class="card mt bookhead">
        <div class="bk-big" ${manage ? 'id="bkPhoto" title="사진 바꾸기"' : ''}>${bookImg(b.id, b.image_v, 150)}${manage ? '<span class="cam">📷</span>' : ''}</div>
        <div style="flex:1;min-width:220px">
          <div class="row"><h1 style="margin:0">${h(b.name)}</h1>${b.active ? '' : `<span class="chip red">종료 · ${h(b.end_reason || '판매 중지')}</span>`}${b.hidden ? '<span class="chip">🙈 숨김</span>' : ''}</div>
          <div class="muted">${[b.level, b.subject, b.supplier].filter(Boolean).map(h).join(' · ')}</div>
          <div class="mt">정가 <s class="muted">${won(b.list_price)}</s> · 판매가 <b style="font-size:18px">${won(b.sale_price ?? b.list_price)}</b></div>
          <div class="row mt"><span class="chip ${b.stock <= 0 ? 'red' : b.stock <= 3 ? 'orange' : 'green'}" style="font-size:15px">재고 ${b.stock}권</span><span class="muted small">입고 ${b.stock_in}권 · 배부 ${b.delivered}권</span></div>
          ${b.memo ? `<div class="small mt">📝 ${h(b.memo)}</div>` : ''}
        </div>
        <div class="profile-actions">${b.active ? `${manage ? '<button class="btn" id="bkIn">＋ 입고</button>' : ''}<button class="btn primary" id="bkGive">학생에게 배부</button>` : ''}${manage ? '<button class="btn" id="bkEdit">고치기</button>' : ''}${manage ? (b.active ? '<button class="btn danger-ghost" id="bkEnd">📕 종료하기</button>' : `<button class="btn" id="bkReopen">📗 다시 사용</button>${isOwner() ? '<button class="btn danger" id="bkDel">🗑 삭제</button>' : ''}`) : ''}${manage ? `<button class="btn" id="bkHide">${b.hidden ? '👁 보이기' : '🙈 숨기기'}</button>` : ''}</div>
      </div>
      <div class="grid g2 mt">
        <div class="card"><h2>입고 내역</h2>${d.stock.length ? `<table class="list"><thead><tr><th>입고일</th><th>수량</th><th>거래처</th><th>메모</th><th></th></tr></thead><tbody>${d.stock.map((x) => `<tr><td>${h(x.date)}</td><td><b>${x.qty > 0 ? '+' : ''}${x.qty}</b></td><td>${h(x.supplier || '')}</td><td class="small">${h(x.memo || '')} <span class="muted">${h(x.created_by_name || '')}</span></td><td>${manage ? `<button class="btn sm danger" data-delst="${x.id}">삭제</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">입고 기록이 없어요</div>'}</div>
        <div class="card"><h2>배부 내역 <span class="small muted">${d.deliveries.length}건</span></h2>${d.deliveries.length ? `<div style="max-height:420px;overflow-y:auto"><table class="list"><tbody>${d.deliveries.map((x) => `<tr><td>${h(x.date)}</td><td><a href="#/students/${x.student_id}"><b>${h(x.student_name)}</b></a> <span class="small muted">${h(x.school || '')} ${h(x.grade || '')}</span></td><td>${x.qty}권</td><td>${won(x.price)}</td><td class="small muted">${h(x.given_by_name || '')}</td><td style="text-align:right">${isOwner() || x.given_by === state.me.id ? `<button class="btn sm danger" data-cdeliv="${x.id}">삭제</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">아직 배부하지 않았어요</div>'}</div>
      </div>`;
    if ($('#bkPhoto')) $('#bkPhoto').onclick = () => pickImage(`/api/catalog/${b.id}/image`, reload, 1.3);
    if ($('#bkIn')) $('#bkIn').onclick = () => stockModal(b, meta.suppliers);
    if ($('#bkEdit')) $('#bkEdit').onclick = () => bookModal(meta, b);
    if ($('#bkGive')) $('#bkGive').onclick = () => deliverModal(b);
    if ($('#bkEnd')) $('#bkEnd').onclick = () => bookEndModal(b);
    if ($('#bkReopen')) $('#bkReopen').onclick = async () => { if (!confirm(`'${b.name}'을(를) 다시 사용할까요?`)) return; await api('POST', `/api/catalog/${b.id}/reopen`); toast('다시 사용 교재로 옮겼어요'); reload(); };
    if ($('#bkDel')) $('#bkDel').onclick = () => bookDelete(b, b.hidden ? '#/books?status=hidden' : '#/books?status=off');
    if ($('#bkHide')) $('#bkHide').onclick = () => bookHide(b, !b.hidden);
    $$('[data-delst]', el).forEach((x) => (x.onclick = async () => { if (!confirm('이 입고 기록을 지울까요?')) return; await api('DELETE', `/api/book-stock/${x.dataset.delst}`); reload(); }));
    $$('[data-cdeliv]', el).forEach((x) => (x.onclick = async () => { if (!confirm('이 배부 기록을 지울까요?\n학생 명부·청구서의 교재비에서도 빠지고, 재고가 다시 늘어나요.')) return; try { await api('DELETE', `/api/deliveries/${x.dataset.cdeliv}`); toast('지웠어요'); reload(); } catch (e) { toast(e.message); } }));
  }

  // ───────── 청구서 보내기 (원장) ─────────
  async function pageBills(el, _p, query) {
    const showAll = !!query.all;
    const month = query.month || todayStr().slice(0, 7);
    const kind = ['tuition', 'book', 'all'].includes(query.kind) ? query.kind : 'tuition';
    const d = await api('GET', `/api/bills?month=${month}&kind=${kind}`);
    const KL = { tuition: '교육비', book: '교재비', all: '교육비+교재비' };
    const showT = kind !== 'book', showB = kind !== 'tuition';
    const link = (patch) => '#/bills?' + new URLSearchParams(Object.entries({ month, kind, all: showAll ? '1' : '', ...patch }).filter(([, v]) => v)).toString();
    const mm = Number(month.slice(5));

    const rows = showAll ? d.rows : d.rows.filter((r) => r.total > 0 || r.last_bill);
    const state = (r) => r.total === 0 ? (r.last_bill ? '<span class="chip green">청구 후 완납</span>' : '<span class="chip green">완납</span>')
      : r.last_bill ? `<span class="chip orange">청구함 · 미수납</span>` : '<span class="chip">청구 전</span>';
    el.innerHTML = `
      <div class="page-head"><div><h1>청구서 보내기</h1><p>교육비 청구서와 교재비 청구서를 따로 보낼 수 있어요. 교재비는 <b>지금까지 배부한 교재 중 아직 수납 안 된 것만</b> 들어가요. 잘못 넣은 배부는 ✕로 지우세요.</p></div>
        <div class="row"><input type="month" id="mon" value="${h(month)}" style="width:auto"></div></div>
      ${d.bank_account || d.bank_account_book ? '' : '<div class="banner info">🏦 입금 계좌가 아직 없어요. <a href="#/settings">설정</a>에서 교육비·교재비 입금 계좌를 넣어 주세요.</div>'}
      <div class="tabs" style="margin-bottom:12px">${['tuition', 'book', 'all'].map((k) => `<a class="btn ${kind === k ? 'primary' : ''}" href="${link({ kind: k })}">${k === 'tuition' ? '💳 교육비 청구' : k === 'book' ? '📚 교재비 청구' : '🧾 함께 청구'}</a>`).join('')}</div>
      <div class="card">
        <div class="row"><span class="small muted"><b>${KL[kind]}</b> 청구서 · 보낼 금액 합계 <b>${won(rows.reduce((a, r) => a + r.total, 0))}</b> · ${rows.filter((r) => r.total > 0).length}명</span><span class="space"></span>
          <label class="inline-check small"><input type="checkbox" id="all" ${showAll ? 'checked' : ''}> 보낼 금액 없는 학생도 보기</label></div>
        <div class="table-wrap mt"><table class="list">
          <thead><tr><th><input type="checkbox" id="pickAll"></th><th>학생</th>${showT ? `<th style="text-align:right">월 수강료</th><th style="text-align:right">${mm}월 교육비 남음</th>` : ''}${showB ? '<th style="text-align:right">교재비 미납</th>' : ''}<th style="text-align:right">청구 금액</th><th>청구서 보낸 때</th><th>상태</th></tr></thead>
          <tbody>${rows.map((r) => `<tr>
            <td><input type="checkbox" data-pick="${r.id}" ${r.total > 0 && r.has_phone ? '' : 'disabled'}></td>
            <td><a href="#/students/${r.id}"><b>${h(r.name)}</b></a> <span class="small muted">${h(r.school || '')} ${h(r.grade || '')}</span>${r.has_phone ? '' : ' <span class="chip red">번호 없음</span>'}</td>
            ${showT ? `<td style="text-align:right">${won(r.fee)}${r.discount ? `<div class="small muted">할인 -${won(r.discount)}</div>` : ''}${r.extra ? `<div class="small muted">추가 +${won(r.extra)}</div>` : ''}</td>
            <td style="text-align:right">${r.tuition_due ? `<b>${won(r.tuition_due)}</b>` : '-'}${r.paid ? `<div class="small muted">낸 금액 ${won(r.paid)}</div>` : ''}</td>` : ''}
            ${showB ? `<td style="text-align:right">${r.book_due ? `<b>${won(r.book_due)}</b>` : '-'}${(r.book_items || []).map((x) => `<div class="small bitem"><span class="muted">${h(x.date.slice(5).replace('-', '/'))}</span> ${h(x.title)}${x.qty > 1 ? ` x${x.qty}` : ''} <b>${won(x.unpaid)}</b>${x.unpaid < x.amount ? '<span class="muted"> (일부 냄)</span>' : ''}<button class="btn sm danger-ghost" data-bdel="${x.id}" title="배부 기록 삭제">✕</button></div>`).join('')}</td>` : ''}
            <td style="text-align:right"><b style="font-size:15px">${won(r.total)}</b></td>
            <td class="small">${r.last_bill ? `${prettyTime(r.last_bill.sent_at)}<div class="muted">${won(r.last_bill.total)}${r.bill_count > 1 ? ` · ${r.bill_count}번째` : ''} ${r.last_bill.status === '미리보기' ? '(미리보기)' : ''}</div>` : '<span class="muted">-</span>'}</td>
            <td>${state(r)}</td></tr>`).join('') || `<tr><td colspan="8" class="empty">보낼 ${KL[kind]} 청구서가 없어요</td></tr>`}</tbody></table></div>
        <div class="sticky-bar row"><span id="pc">0명 선택</span><span class="space"></span><button class="btn" id="prev">문자 미리 보기</button><button class="btn primary" id="send" disabled>${KL[kind]} 청구서 보내기</button></div>
      </div>
      <div class="small muted mt">상태는 수납이 기록되는 대로 바뀌어요. 결제·입금 대조로 기록하면 "청구 후 완납"으로 바뀌어요.</div>`;
    $$('[data-bdel]', el).forEach((b) => (b.onclick = async () => {
      const r = rows.find((x) => (x.book_items || []).some((i) => i.id === Number(b.dataset.bdel)));
      const it = r && r.book_items.find((i) => i.id === Number(b.dataset.bdel));
      if (!it || !confirm(`${r.name} 학생의 "${it.title}" 배부 기록을 지울까요?\n지우면 청구서와 학생 명부에서도 빠지고, 재고도 다시 늘어나요.`)) return;
      try { await api('DELETE', `/api/deliveries/${it.id}`); toast('지웠어요'); reload(); } catch (e) { toast(e.message); }
    }));
    const picked = () => $$('[data-pick]:checked', el).map((x) => Number(x.dataset.pick));
    const upd = () => { const n = picked().length; $('#pc').textContent = `${n}명 선택 · ${won(rows.filter((r) => picked().includes(r.id)).reduce((a, r) => a + r.total, 0))}`; $('#send').disabled = !n; };
    $$('[data-pick]', el).forEach((x) => (x.onchange = upd));
    $('#pickAll').onchange = (e) => { $$('[data-pick]:not(:disabled)', el).forEach((x) => (x.checked = e.target.checked)); upd(); };
    $('#mon').onchange = (e) => (location.hash = link({ month: e.target.value }));
    $('#all').onchange = (e) => (location.hash = link({ all: e.target.checked ? '1' : '' }));
    $('#prev').onclick = async () => {
      const r = rows.find((x) => picked().includes(x.id)) || rows.find((x) => x.total > 0);
      if (!r) return toast('미리 볼 학생이 없어요');
      const st = await api('GET', '/api/settings');
      const lines = [];
      const useT = showT && r.tuition_due > 0, useB = showB && r.book_due > 0;
      if (useT) lines.push(`· ${mm}월 교육비 ${r.tuition_due.toLocaleString('ko-KR')}원${r.discount ? ` (할인 ${r.discount.toLocaleString('ko-KR')}원 적용)` : ''}${r.extra ? ` (추가 수업 ${r.extra.toLocaleString('ko-KR')}원 포함)` : ''}${r.paid ? ` (이미 ${r.paid.toLocaleString('ko-KR')}원 납부)` : ''}`);
      if (useB) lines.push(`· 교재비 ${r.book_due.toLocaleString('ko-KR')}원${r.recent_books ? ` (${r.recent_books})` : ''}`);
      const text = (kind === 'tuition' ? st.tpl_bill_tuition : kind === 'book' ? st.tpl_bill_book : st.tpl_bill).replace(/\{([^{}]+)\}/g, (all, k) => ({ 학원: st.academy_name, 학생: r.name, 월: mm, 내역: lines.join('\n'), 합계: `${r.total.toLocaleString('ko-KR')}원`, 계좌: (() => { const t = st.bank_account || '', b = st.bank_account_book || ''; if (!t && !b) return '(학원으로 문의해 주세요)'; if (useT && useB && t && b && t !== b) return `\n· 교육비: ${t}\n· 교재비: ${b}`; if (useB && !useT) return b || t; return t || b; })() })[k] ?? all);
      modal({ title: `${r.name} ${KL[kind]} 청구서 미리 보기`, body: `<div class="preview">${h(text)}</div><p class="small muted">${KL[kind]} 청구서 문구는 [설정 → 청구서]에서 따로 바꿀 수 있어요.</p>` });
    };
    $('#send').onclick = async () => {
      const ids = picked();
      if (!confirm(`${ids.length}명에게 ${KL[kind]} 청구서를 보낼까요?`)) return;
      $('#send').disabled = true;
      try {
        const r = await api('POST', '/api/bills/send', { month, kind, student_ids: ids });
        toast(`${r.sent}명에게 보냈어요${r.failed ? `, ${r.failed}명 실패` : ''}`);
        reload();
      } catch (e) { toast(e.message); $('#send').disabled = false; }
    };
  }

  // ───────── 엑셀(.xlsx) 읽기 — 따로 프로그램 없이 브라우저에서 바로 ─────────
  async function readXlsx(file, pick) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const dv = new DataView(buf.buffer);
    if (dv.getUint32(0, true) !== 0x04034b50) throw new Error('엑셀(.xlsx) 파일이 아니에요. 엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)"로 저장해서 올리거나, 내용을 복사해 붙여 넣어 주세요.');
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('파일을 읽지 못했어요');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    const dec = new TextDecoder();
    for (let k = 0; k < count; k++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      files[dec.decode(buf.slice(p + 46, p + 46 + nlen))] = { method, csize, off };
      p += 46 + nlen + elen + clen;
    }
    const read = async (name) => {
      const f = files[name];
      if (!f) return null;
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
      const raw = buf.slice(start, start + f.csize);
      if (f.method === 0) return dec.decode(raw);
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    };
    const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
    const shared = [];
    const ss = await read('xl/sharedStrings.xml');
    if (ss) for (const si of xml(ss).getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
    let sheetName = files['xl/worksheets/sheet1.xml'] ? 'xl/worksheets/sheet1.xml' : Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
    // pick(정규식): 이름이 맞는 시트를 골라 읽어요 (없으면 첫 시트)
    if (pick) {
      try {
        const wb = xml(await read('xl/workbook.xml')), rl = xml((await read('xl/_rels/workbook.xml.rels')) || '<r/>');
        const relMap = new Map([...rl.getElementsByTagName('Relationship')].map((r) => [r.getAttribute('Id'), r.getAttribute('Target') || '']));
        const sh = [...wb.getElementsByTagName('sheet')].find((x) => pick.test(String(x.getAttribute('name') || '').replace(/\s/g, '')));
        const rid = sh && [...sh.attributes].find((a) => a.localName === 'id')?.value;
        const tg = rid && relMap.get(rid);
        if (tg) { const path = tg.startsWith('/') ? tg.slice(1) : 'xl/' + tg.replace(/^\.\//, ''); if (files[path]) sheetName = path; }
      } catch (e) { /* 못 찾으면 첫 시트 */ }
    }
    const doc = xml(await read(sheetName));
    const rows = [];
    for (const row of doc.getElementsByTagName('row')) {
      const out = [];
      for (const c of row.getElementsByTagName('c')) {
        const ref = c.getAttribute('r') || '';
        const letters = ref.replace(/\d+/g, '');
        let col = 0;
        for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0];
        let val = '';
        if (t === 's' && v) val = shared[Number(v.textContent)] ?? '';
        else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        else if (v) val = v.textContent;
        out[(col || out.length + 1) - 1] = val;
      }
      const arr = [...out].map((x) => x ?? '');
      arr.rowNum = Number(row.getAttribute('r')) || rows.length + 1;
      rows.push(arr);
    }
    return rows;
  }
  // 엑셀 안의 그림 꺼내기 → Map(줄 번호 → 그림 Blob). '셀에 배치'한 그림과 위에 띄운 그림 둘 다 읽어요.
  async function readXlsxImages(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const dv = new DataView(buf.buffer);
    const out = new Map();
    if (dv.getUint32(0, true) !== 0x04034b50) return out;
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return out;
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    const dec = new TextDecoder();
    for (let k = 0; k < count; k++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      files[dec.decode(buf.slice(p + 46, p + 46 + nlen))] = { method, csize, off };
      p += 46 + nlen + elen + clen;
    }
    const bin = async (name) => {
      const f = files[name]; if (!f) return null;
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
      const raw = buf.slice(start, start + f.csize);
      if (f.method === 0) return raw;
      return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    };
    const text = async (n) => { const b = await bin(n); return b ? dec.decode(b) : null; };
    const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
    const els = (node, local) => [...node.getElementsByTagName('*')].filter((e) => e.localName === local);
    const rels = async (relPath, baseDir) => {
      const t = await text(relPath); const m = new Map();
      if (!t) return m;
      for (const r of els(xml(t), 'Relationship')) { const tg = r.getAttribute('Target') || ''; m.set(r.getAttribute('Id'), tg.startsWith('/') ? tg.slice(1) : new URL(tg, 'http://x/' + baseDir).pathname.slice(1)); }
      return m;
    };
    const blobOf = async (path) => { const b = await bin(path); if (!b) return null; const ext = path.split('.').pop().toLowerCase(); return new Blob([b], { type: ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/jpeg' }); };
    const sheet = files['xl/worksheets/sheet1.xml'] ? 'xl/worksheets/sheet1.xml' : Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
    if (!sheet) return out;
    const sdoc = xml(await text(sheet));
    // ① 셀에 배치한 그림 (vm 속성 → metadata → richValue → 그림 파일)
    try {
      const rvRel = await rels('xl/richData/_rels/richValueRel.xml.rels', 'xl/richData/');
      const relList = (await text('xl/richData/richValueRel.xml')) ? els(xml(await text('xl/richData/richValueRel.xml')), 'rel').map((r) => r.getAttribute('r:id') || [...r.attributes].find((a) => a.localName === 'id')?.value) : [];
      const rvDoc = await text('xl/richData/rdrichvalue.xml');
      const rvs = rvDoc ? els(xml(rvDoc), 'rv').map((rv) => Number((els(rv, 'v')[0] || {}).textContent)) : [];
      const meta = await text('xl/metadata.xml');
      let vmToRv = (i) => i - 1;
      if (meta) {
        const md = xml(meta);
        const fut = els(md, 'futureMetadata').find((f) => f.getAttribute('name') === 'XLRICHVALUE');
        const futI = fut ? els(fut, 'bk').map((bk) => Number((els(bk, 'rvb')[0] || { getAttribute: () => null }).getAttribute('i'))) : [];
        const vms = els(els(md, 'valueMetadata')[0] || md, 'bk').map((bk) => Number((els(bk, 'rc')[0] || { getAttribute: () => 0 }).getAttribute('v')));
        if (vms.length) vmToRv = (i) => { const v = vms[i - 1]; return futI.length && v != null && !Number.isNaN(futI[v]) ? futI[v] : v; };
      }
      for (const c of els(sdoc, 'c')) {
        const vm = Number(c.getAttribute('vm')); if (!vm) continue;
        const row = Number((c.getAttribute('r') || '').replace(/\D/g, ''));
        const rvI = vmToRv(vm); const relI = rvs[rvI];
        const target = rvRel.get(relList[relI]);
        if (row && target && !out.has(row)) { const b = await blobOf(target); if (b) out.set(row, b); }
      }
    } catch {}
    // ② 위에 띄운 그림 (drawing 의 시작 칸 줄)
    try {
      const sRels = await rels(sheet.replace('worksheets/', 'worksheets/_rels/') + '.rels', 'xl/worksheets/');
      for (const d of els(sdoc, 'drawing')) {
        const rid = [...d.attributes].find((a) => a.localName === 'id')?.value;
        const dpath = sRels.get(rid); if (!dpath) continue;
        const dRels = await rels(dpath.replace('drawings/', 'drawings/_rels/') + '.rels', 'xl/drawings/');
        const ddoc = xml(await text(dpath));
        for (const anc of [...els(ddoc, 'twoCellAnchor'), ...els(ddoc, 'oneCellAnchor')]) {
          const from = els(anc, 'from')[0]; const blip = els(anc, 'blip')[0];
          if (!from || !blip) continue;
          const row = Number((els(from, 'row')[0] || {}).textContent) + 1;
          const emb = [...blip.attributes].find((a) => a.localName === 'embed')?.value;
          const target = dRels.get(emb);
          if (row && target && !out.has(row)) { const b = await blobOf(target); if (b) out.set(row, b); }
        }
      }
    } catch {}
    return out;
  }
  // 그림을 표지 크기(가로 최대 320)로 줄여 jpg 로
  async function shrinkCover(blob) {
    const u = URL.createObjectURL(blob);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('그림을 열 수 없어요')); i.src = u; });
      const sc = Math.min(1, 320 / img.width, 440 / img.height);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85);
    } finally { URL.revokeObjectURL(u); }
  }
  const riyCover = (b, w = 54, cls = '') => b && b.cover_v ? `<img class="riy-cover ${cls}" src="/api/riy-covers/${b.id}?v=${b.cover_v}" alt="" style="width:${w}px" loading="lazy">` : `<span class="riy-cover none ${cls}" style="width:${w}px;height:${Math.round(w * 1.33)}px">📕</span>`;
  const excelDate = (v) => {
    // 엑셀 날짜 숫자(1954~2119년 범위)만 날짜로 바꿔요. 130319 같은 생년월일 6자리는 그대로 둬요.
    if (!/^\d+(\.\d+)?$/.test(String(v)) || Number(v) < 20000 || Number(v) >= 80000) return String(v);
    const d = new Date(Math.round((Number(v) - 25569) * 864e5));
    const z = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}:${z(d.getUTCSeconds())}`;
  };
  // 제목 줄을 찾아 칸을 맞춰요
  function payRowsFromGrid(grid) {
    // 영주사랑: 거래일시·결제자·결제금액 / 통장: 거래일시·입금자(적요·내용)·입금액(맡기신 금액)
    const hi = grid.findIndex((r) => r.some((c) => /결제자|결제금액|입금자|입금액|맡기신|적요|기재내용|보낸분|사용자|구매자|휴대폰|핸드폰|전화번호|연락처|사용금액|거래금액/.test(String(c).replace(/\s/g, ''))));
    if (hi < 0) throw new Error('제목 줄을 찾지 못했어요. 영주사랑 결제 내역이나 은행 입출금 내역 엑셀인지 확인해 주세요.');
    const head = grid[hi].map((c) => String(c).replace(/\s/g, ''));
    const find = (re, not) => head.findIndex((c) => re.test(c) && !(not && not.test(c)));
    const bank = head.some((c) => /입금자|입금액|맡기신|적요|기재내용|보낸분|의뢰인/.test(c));
    const col = bank
      ? { date: find(/일시|일자|날짜/), method: -1, payer: find(/입금자|보낸분|의뢰인|기재내용|적요|내용/), amount: find(/입금액|맡기신|입금금액|입금(?!자)/, /출금/), status: -1, memo: find(/메모|비고/) }
      : { date: find(/일시|일자|날짜/), method: find(/구분|수단|방법|상품권종류/), payer: find(/결제자|이름|성명|고객|사용자|구매자|회원/), amount: find(/결제금액|사용금액|거래금액|금액/, /할인|수수료|잔액/), status: find(/상태/), memo: find(/메모|비고/) };
    // 영주사랑 상품권: 이름은 가려져 있어도 휴대폰 번호(010-****-1234) 칸이 따로 있으면 뒷자리 4개로 찾아요
    col.phone = find(/휴대폰|핸드폰|전화|연락처|폰번호/);
    col.time = col.date >= 0 && !/일시/.test(head[col.date]) ? find(/시간|시각/) : -1; // 결제날짜·결제시간이 따로 있으면 합쳐요
    if ((col.payer < 0 && col.phone < 0) || col.amount < 0) throw new Error(bank ? '입금자 또는 입금액 칸을 찾지 못했어요' : '결제자(또는 휴대폰 번호)·결제금액 칸을 찾지 못했어요');
    const get = (r, k) => (col[k] >= 0 ? String(r[col[k]] ?? '').trim() : '');
    const out = [];
    grid.slice(hi + 1).forEach((r, k) => {
      let payer = get(r, 'payer');
      let ph = get(r, 'phone').replace(/[^0-9*]/g, '');
      if (/^\d{1,3}$/.test(ph)) ph = ph.padStart(4, '0'); // 엑셀이 앞자리 0을 지운 경우 (0923 → 923)
      const last4 = /\d{4}$/.test(ph) ? ph.slice(-4) : '';
      if (last4 && !/\(\d{4}\)\s*$/.test(payer)) payer = `${payer.replace(/\s+/g, '') || '***'}(${last4})`;
      let dv = get(r, 'date'); const tv = get(r, 'time');
      if (/^\d{5}$/.test(dv) && /^0?\.\d+$/.test(tv)) dv = String(Number(dv) + Number(tv));
      else if (/^\d{4}\D\d{1,2}\D\d{1,2}$/.test(dv) && /^\d{1,2}:\d{2}/.test(tv)) dv = `${dv} ${tv}`;
      const row = { date: excelDate(dv), method: bank ? '계좌이체' : get(r, 'method'), payer, amount: get(r, 'amount'), status: get(r, 'status'), memo: get(r, 'memo') };
      if (row.payer && row.amount && Number(String(row.amount).replace(/[^0-9]/g, '')) > 0) { Object.defineProperty(row, '_line', { value: hi + 1 + k }); out.push(row); }
    });
    Object.defineProperty(out, '_grid', { value: grid }); Object.defineProperty(out, '_head', { value: hi });
    return out;
  }

  // ───────── 영주사랑 결제 대조 (원장) ─────────
  // 📒 교습비등 영수증 원부 (학원 보관용) — 교육비 수납 기록으로 원할 때 A4 가로 8장씩 출력
  const SEAL_SVG = (name) => {
    const t = (String(name || '새솔학원').replace(/\s/g, '') + '학원인').slice(0, 4).split('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="5" y="5" width="90" height="90" rx="8" fill="none" stroke="#d42020" stroke-width="6"/><g fill="#d42020" font-family="'Batang','Nanum Myeongjo',serif" font-weight="700" font-size="36" text-anchor="middle"><text x="70" y="46">${t[0] || ''}</text><text x="70" y="84">${t[1] || ''}</text><text x="30" y="46">${t[2] || ''}</text><text x="30" y="84">${t[3] || ''}</text></g></svg>`;
  };
  // 도장 사진: 흰 바탕은 투명하게, 크기는 작게
  const stampFromFile = (file) => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 320 / Math.max(im.naturalWidth, im.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k);
      const c = cv.getContext('2d'); c.drawImage(im, 0, 0, cv.width, cv.height);
      const d = c.getImageData(0, 0, cv.width, cv.height);
      for (let i = 0; i < d.data.length; i += 4) { const [r, g, b] = [d.data[i], d.data[i + 1], d.data[i + 2]]; if (r > 200 && g > 190 && b > 190) d.data[i + 3] = 0; else if (r - Math.max(g, b) < 40) d.data[i + 3] = Math.min(d.data[i + 3], 60); }
      c.putImageData(d, 0, 0); URL.revokeObjectURL(im.src); res(cv.toDataURL('image/png'));
    };
    im.onerror = () => rej(new Error('사진을 읽지 못했어요'));
    im.src = URL.createObjectURL(file);
  });
  async function pageReceipts(el, parts, query) {
    const t = todayStr();
    const from = query.from || t.slice(0, 7) + '-01', to = query.to || t;
    const d = await api('GET', `/api/receipts?from=${from}&to=${to}`);
    const fmt = (n) => (n ? Number(n).toLocaleString() : '');
    const seal = d.stamp ? `<img src="${d.stamp}" alt="도장">` : SEAL_SVG(d.academy);
    el.innerHTML = `
      <div class="page-head"><div><h1>📒 영수증 원부</h1><p>교육비를 받으면 원부가 저절로 쌓여요. 교육청 점검 때처럼 필요할 때 기간을 골라 <b>A4 가로에 8장씩</b> 출력해요 (학원 보관용).</p></div>
        <button class="btn primary" id="rcPrint" ${d.rows.length ? '' : 'disabled'}>🖨️ 인쇄 (${d.rows.length}장)</button></div>
      <div class="card"><div class="row">
        <span class="small">받은 날</span><input type="date" id="rcFrom" value="${from}" style="width:auto"> ~ <input type="date" id="rcTo" value="${to}" style="width:auto">
        <button class="btn" id="rcGo">보기</button>
        <span class="seg sm">${[['이번 달', t.slice(0, 7) + '-01', t], ['올해', t.slice(0, 4) + '-01-01', t], ['작년', (+t.slice(0, 4) - 1) + '-01-01', (+t.slice(0, 4) - 1) + '-12-31']].map(([n, a, b]) => `<button type="button" data-rq="${a}|${b}">${n}</button>`).join('')}</span>
      </div>
      <div class="row mt">
        <span class="small">학원 등록번호</span><input type="text" id="rcReg" value="${h(d.regno)}" style="width:110px"><button class="btn sm" id="rcRegSave">저장</button>
        <span class="rc-seal-prev">${seal}</span>
        <label class="btn sm" style="cursor:pointer">📷 도장 사진 올리기<input type="file" id="rcStamp" accept="image/*" hidden></label>
        ${d.stamp ? '<button class="btn sm" id="rcStampDel">기본 도장으로</button>' : '<span class="small muted">지금은 자동 도장이에요. 흰 종이에 찍은 실제 도장 사진을 올리면 그걸로 찍혀요</span>'}
      </div></div>
      <div class="card"><div class="table-wrap"><table class="list"><thead><tr><th>일련번호</th><th>연월</th><th>성명</th><th>생년월일</th><th>교습과목</th><th>교습비</th><th>기타경비</th><th>받은 날</th></tr></thead><tbody>
        ${d.rows.map((r) => `<tr><td>${r.serial}</td><td>${r.ym.replace('-', '년 ')}월</td><td>${h(r.name)}</td><td>${h(r.birth.replace(/-/g, '.')) || '<span class="red-t small">없음</span>'}</td><td>${h(r.subject)}</td><td>${fmt(r.tuition)}</td><td>${fmt(r.other)}</td><td>${r.paid_date}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">이 기간에 받은 교육비가 없어요</td></tr>'}
      </tbody></table></div>
      ${d.rows.some((r) => !r.birth) ? '<div class="small muted mt-s">생년월일이 "없음"인 학생은 학생 명부에서 생일을 넣으면 원부에 같이 나와요.</div>' : ''}</div>`;
    const go = (a, b) => (location.hash = `#/receipts?from=${a}&to=${b}`);
    $('#rcGo').onclick = () => go($('#rcFrom').value, $('#rcTo').value);
    $$('[data-rq]').forEach((b) => (b.onclick = () => go(...b.dataset.rq.split('|'))));
    $('#rcRegSave').onclick = async () => { await api('PUT', '/api/settings', { receipt_regno: $('#rcReg').value }); toast('저장했어요'); router(); };
    $('#rcStamp').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { await api('PUT', '/api/settings', { receipt_stamp: await stampFromFile(f) }); toast('도장을 바꿨어요'); router(); } catch (err) { toast(err.message); } };
    if ($('#rcStampDel')) $('#rcStampDel').onclick = async () => { await api('PUT', '/api/settings', { receipt_stamp: '' }); router(); };
    $('#rcPrint').onclick = () => {
      const PER = 8, pages = [];
      for (let i = 0; i < d.rows.length; i += PER) pages.push(d.rows.slice(i, i + PER));
      const ymd = (x) => { const [y, m, dd] = x.split('-'); return `${y} 년 &nbsp;${+m} 월 &nbsp;${+dd} 일`; };
      const card = (r) => `<div class="rc"><div class="rc-t">교습비등 영수증 원부</div>
        <table><colgroup><col style="width:13%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:12%"><col style="width:13%"><col style="width:11%"><col style="width:10%"><col style="width:11%"></colgroup>
        <tr><th rowspan="2">일련번호</th><th rowspan="2">연월<br>(분기)</th><th colspan="4">납 부 자</th><th colspan="3">납 부 명 세</th></tr>
        <tr><th>등록(신고)<br>번호</th><th>성명</th><th>생년월일</th><th>교습과목</th><th>교습비</th><th>기타경비</th><th>합계</th></tr>
        <tr class="v"><td>${r.serial}</td><td>${r.ym.slice(0, 4)}년<br>${+r.ym.slice(5)}월</td><td>${h(d.regno)}</td><td>${h(r.name)}</td><td>${h(r.birth.replace(/-/g, '.'))}</td><td>${h(r.subject)}</td><td>${fmt(r.tuition)}</td><td>${fmt(r.other)}</td><td>${fmt(r.tuition + r.other)}</td></tr></table>
        <div class="rc-f"><div>위와 같이 영수하였음을 증명합니다.</div><div class="rc-d">${ymd(r.paid_date)}</div>
        <div class="rc-s">학원설립·운영자 또는 교습자 &nbsp;<b>${h(d.academy)}</b> &nbsp;(서명 또는 날인)<span class="rc-seal">${seal}</span></div></div>
        <div class="rc-n">※ 학원 보관용</div></div>`;
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>교습비등 영수증 원부 ${from} ~ ${to}</title><style>
        @page { size: A4 landscape; margin: 0; }
        * { box-sizing: border-box; } body { margin: 0; font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; color: #111; }
        .page { width: 297mm; height: 210mm; padding: 6mm 7mm; display: grid; grid-template-columns: repeat(2, 1fr); grid-template-rows: repeat(4, 1fr); gap: 3mm 5mm; page-break-after: always; break-after: page; }
        .page:last-child { page-break-after: auto; break-after: auto; }
        .rc { border: 0.4mm solid #222; padding: 1.6mm 2.2mm 1.2mm; display: flex; flex-direction: column; position: relative; overflow: hidden; }
        .rc-t { text-align: center; font-weight: 800; font-size: 10.5pt; letter-spacing: 0.5mm; margin-bottom: 1mm; }
        table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 6.6pt; }
        th, td { border: 0.25mm solid #333; text-align: center; padding: 0.5mm 0.4mm; line-height: 1.2; word-break: keep-all; overflow-wrap: anywhere; }
        th { font-weight: 600; background: #f4f4f4; } tr.v td { font-size: 7.4pt; height: 7.5mm; }
        .rc-f { text-align: center; font-size: 7.6pt; margin-top: 1.2mm; line-height: 1.55; }
        .rc-d { font-weight: 600; }
        .rc-s { position: relative; display: inline-block; padding-right: 9mm; }
        .rc-seal { position: absolute; right: -1mm; top: 50%; transform: translateY(-50%); width: 11mm; height: 11mm; opacity: 0.9; }
        .rc-seal svg, .rc-seal img { width: 100%; height: 100%; object-fit: contain; }
        .rc-n { position: absolute; right: 2mm; bottom: 1mm; font-size: 5.8pt; color: #666; }
        @media print { .tip { display: none; } }
        .tip { position: fixed; top: 6px; right: 6px; background: #eaf5d6; padding: 8px 12px; border-radius: 8px; font-size: 13px; }
      </style></head><body><div class="tip">인쇄 설정에서 용지 방향 "가로", 배율 "100%"(기본)로 해 주세요 · 인쇄 창이 안 뜨면 Ctrl+P</div>${pages.map((p) => `<div class="page">${p.map(card).join('')}</div>`).join('')}
      <script>setTimeout(function(){ window.print(); }, 500);<\/script></body></html>`;
      const w = window.open('', '_blank');
      if (!w) return toast('팝업이 막혀 있어요. 주소창 옆에서 팝업을 허용해 주세요');
      w.document.open(); w.document.write(html); w.document.close();
    };
  }
  // ───────── 📋 교육비 납부 현황 (원장 전용) — 원장님 엑셀 항목 그대로 ─────────
  async function pageTuition(el, parts, query) {
    const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : thisMonth();
    const d = await api('GET', `/api/tuition-board?month=${month}`);
    const yy = month.slice(2, 4), mm = Number(month.slice(5));
    let flt = query.f || '';
    const n0 = (v) => (v ? won(v).replace('원', '') : '');
    const dt = (x) => x.slice(5).replace('-', '/');
    const stChip = (r) => r.state === '완납' ? '<span class="chip green">완납</span>' : r.state === '부분' ? `<span class="chip orange">${n0(r.due)} 남음</span>` : r.state === '미납' ? '<span class="chip red">미납</span>' : '';
    const T = d.teachers;
    const ratioT = T.filter((t) => t.ratio);
    const head = ['번호', '학년', '이름', '과목', '국', '영', '수', '교육비', '납입날짜', '결제방법', '현금영수증', '발급', '과목 할인', '형제 할인', ...T.map((t) => t.name), '총교육비', ...ratioT.map((t) => `${t.name} 비율제`)];
    const cells = (r, i) => [i + 1, r.grade || '', r.name, r.subjects, r.subj.국 || '', r.subj.영 || '', r.subj.수 || '', r.fee || '', r.pay_dates.join(', '), r.methods.join(', '),
      r.cr_no || '', r.receipt_total || '', r.sub_disc || '', r.sib_disc || '', ...T.map((t) => r.by_teacher[t.id] || ''), r.net || '', ...ratioT.map((t) => r.ratio_amt[t.id] || '')];
    const draw = () => {
      const list = d.rows.filter((r) => !flt || (flt === 'unpaid' ? r.state === '미납' || r.state === '부분' : flt === 'noreceipt' ? r.cr_need > r.receipt_total : true));
      const sum = (f) => list.reduce((a, r) => a + (Number(f(r)) || 0), 0);
      const cnt = (f) => d.rows.filter(f).length;
      el.innerHTML = `
        <div class="page-head"><div><h1>📋 교육비 납부 현황 (${yy}년 ${mm}월)</h1><p>학생 명부에 들어가지 않아도 이번 달 납부·현금영수증을 한눈에 봐요. 수강료·할인은 반 관리·학생 할인 설정에서, 납입은 수납 기록·결제 대조에서 자동으로 채워져요.</p></div>
          <div class="row"><input type="month" id="tbM" value="${month}" style="width:170px"><button class="btn" id="tbCr">🧾 발급 대상 결제</button><button class="btn" id="tbRatio">⚙ 비율제</button><button class="btn primary" id="tbXls">⬇ 백업 엑셀</button></div></div>
        ${d.calc_on ? '' : `<div class="card" style="background:#fff8e6"><b>📅 ${yy}년 ${mm}월은 교육비를 계산하지 않아요.</b> <span class="small">교육비·미납 계산은 <b>${Number(d.tuition_start.slice(0, 4))}년 ${Number(d.tuition_start.slice(5))}월</b>부터예요. 이 달은 받은 돈·현금영수증 기록만 보여요.</span> <button class="btn sm" id="tbStart">시작 달 바꾸기</button></div>`}
        <div class="card ${d.calc_on ? '' : 'mt'}">
          <div class="row" style="gap:6px">${[['', `전체 ${d.rows.length}`], ['unpaid', `미납·부분 ${cnt((r) => r.state === '미납' || r.state === '부분')}`], ['noreceipt', `현금영수증 덜 발급 ${cnt((r) => r.cr_need > r.receipt_total)}`]].map(([k, l]) => `<button class="btn sm ${flt === k ? 'primary' : ''}" data-f="${k}">${l}</button>`).join('')}
            <span class="space"></span><span class="small muted">교육비 합계 <b>${won(sum((r) => r.fee))}</b> · 받은 돈 <b>${won(sum((r) => r.paid))}</b> · 현금영수증 <b>${won(sum((r) => r.receipt_total))}</b> / 발급 대상 ${won(sum((r) => r.cr_need))}</span></div>
          <div class="table-wrap mt tb-wrap"><table class="list tb-table"><thead><tr>${head.map((x) => `<th>${h(x)}</th>`).join('')}</tr></thead>
            <tbody>${list.map((r, i) => `<tr class="${r.state === '미납' ? 'tb-unpaid' : ''}">
              <td>${i + 1}</td><td>${h(r.grade || '')}</td><td><a href="#/students/${r.id}"><b>${h(r.name)}</b></a>${r.status !== '재원' ? ` <span class="chip">${h(r.status)}</span>` : ''}</td><td>${h(r.subjects)}</td>
              <td class="num">${n0(r.subj.국)}</td><td class="num">${n0(r.subj.영)}</td><td class="num">${n0(r.subj.수)}</td>
              <td class="num tb-fee" data-fee="${r.id}" title="${d.calc_on ? '눌러서 이달 교육비 직접 정하기 (첫 달 등)' : ''}">${d.calc_on ? `<b>${n0(r.fee)}</b>${r.override ? '<div><span class="chip gold" title="직접 정한 교육비">✏ 직접</span></div>' : ''}<div>${stChip(r)}</div>` : '<span class="muted small">-</span>'}</td>
              <td class="small">${r.pay_dates.map(dt).join('<br>')}<div><button class="linkbtn small" data-pay="${r.id}">＋ 수납</button></div></td>
              <td class="small">${h(r.methods.join(', '))}</td>
              <td class="small tb-rc" data-rc="${r.id}" title="눌러서 발급번호·발급 금액 적기">${r.cr_no ? h(r.cr_no) : '<span class="muted">＋ 번호</span>'}</td>
              <td class="num tb-rc" data-rc="${r.id}" title="눌러서 발급 금액 적기">${r.receipt_total ? n0(r.receipt_total) : '<span class="muted small">＋ 금액</span>'}${r.receipts.length > 1 ? `<div class="small muted">${r.receipts.length}번 발급</div>` : ''}${r.cr_need > r.receipt_total ? `<div class="small orange-t">${n0(r.cr_need - r.receipt_total)} 덜 발급</div>` : ''}</td>
              <td class="num">${n0(r.sub_disc)}</td><td class="num">${n0(r.sib_disc)}</td>
              ${T.map((t) => `<td class="num">${n0(r.by_teacher[t.id])}</td>`).join('')}
              <td class="num">${n0(r.net)}</td>${ratioT.map((t) => `<td class="num" title="${r.high ? '고등' : '초중등'} ${r.high ? t.ratio.h : t.ratio.e}%">${n0(r.ratio_amt[t.id])}</td>`).join('')}</tr>`).join('')}</tbody>
            <tfoot><tr><td colspan="4"><b>합계</b></td><td class="num">${n0(sum((r) => r.subj.국))}</td><td class="num">${n0(sum((r) => r.subj.영))}</td><td class="num">${n0(sum((r) => r.subj.수))}</td><td class="num"><b>${n0(sum((r) => r.fee))}</b></td><td></td><td></td><td></td><td class="num">${n0(sum((r) => r.receipt_total))}</td><td class="num">${n0(sum((r) => r.sub_disc))}</td><td class="num">${n0(sum((r) => r.sib_disc))}</td>${T.map((t) => `<td class="num">${n0(sum((r) => r.by_teacher[t.id]))}</td>`).join('')}<td class="num">${n0(sum((r) => r.net))}</td>${ratioT.map((t) => `<td class="num">${n0(sum((r) => r.ratio_amt[t.id]))}</td>`).join('')}</tr></tfoot></table></div>
          ${list.length ? '' : '<div class="empty">해당하는 학생이 없어요</div>'}
          <div class="small muted mt">현금영수증 칸을 누르면 발급번호(학생마다 한 번)와 이달 발급 금액을 적을 수 있어요 (여러 번 나눠 발급해도 돼요). 선생님별 칸은 그 선생님 반 수강료에서 할인을 나눠 뺀 매출이에요 (과목 할인은 과목 수대로, 3과목이면 국어 2만·나머지 똑같이 · 가족 할인은 과목 수대로 똑같이).</div>
        </div>`;
      $('#tbM').onchange = (e) => { if (e.target.value) location.hash = `#/tuition?month=${e.target.value}`; };
      $$('[data-f]', el).forEach((b) => (b.onclick = () => { flt = b.dataset.f; draw(); }));
      $$('[data-rc]', el).forEach((c) => (c.onclick = () => receiptModal(d.rows.find((r) => r.id === Number(c.dataset.rc)))));
      if (d.calc_on) $$('[data-fee]', el).forEach((c) => (c.onclick = () => feeModal(d.rows.find((r) => r.id === Number(c.dataset.fee)))));
      if ($('#tbStart')) $('#tbStart').onclick = () => modal({
        title: '📅 교육비 계산 시작 달', submitText: '저장',
        body: `<div class="small muted">이 달부터 교육비·미납을 계산해요. 그 전 달은 청구서·학생 명부·납부 현황에서 교육비를 계산하지 않아요.</div><label class="field mt"><span>시작 달</span><input type="month" name="m" value="${d.tuition_start}" required></label>`,
        onSubmit: async (v) => { await api('PUT', '/api/tuition-board/start', { month: v.m }); toast('저장했어요'); pageTuition(el, parts, { ...query, f: flt }); },
      });
      $$('[data-pay]', el).forEach((b) => (b.onclick = () => { const r = d.rows.find((x) => x.id === Number(b.dataset.pay)); payModal({ sid: r.id, name: r.name, kind: '교육비', month, amount: r.due || '', sub: `${mm}월 교육비 ${won(r.fee)} 중 ${won(r.paid)} 받음`, done: () => pageTuition(el, parts, { ...query, f: flt }) }); }));
      $('#tbXls').onclick = () => {
        const rows = d.rows;
        const main = [[`교육비 납부 현황(${yy}년 ${mm}월)`], head, ...rows.map(cells)];
        main.push(['합계', '', '', '', ...[4, 5, 6, 7].map((k) => rows.reduce((a, r, i) => a + (Number(cells(r, i)[k]) || 0), 0)), '', '', '', rows.reduce((a, r) => a + r.receipt_total, 0), rows.reduce((a, r) => a + r.sub_disc, 0), rows.reduce((a, r) => a + r.sib_disc, 0), ...T.map((t) => rows.reduce((a, r) => a + (r.by_teacher[t.id] || 0), 0)), rows.reduce((a, r) => a + r.net, 0), ...ratioT.map((t) => rows.reduce((a, r) => a + (r.ratio_amt[t.id] || 0), 0))]);
        const rc = [['이름', '학년', '현금영수증 발급번호', '발급일', '발급 금액', '메모', '그달 발급 대상 금액']];
        rows.forEach((r) => r.receipts.forEach((c) => rc.push([r.name, r.grade || '', r.cr_no || '', c.issued_date || '', c.amount || 0, c.memo || '', r.cr_need])));
        const py = [['이름', '학년', '납입날짜', '금액', '결제방법', '현금영수증 발급 대상']];
        rows.forEach((r) => r.payments.forEach((p) => py.push([r.name, r.grade || '', p.date, p.amount, p.method || '', p.cr ? 'O' : ''])));
        downloadXlsx(`교육비납부현황_${month}.xlsx`, [{ name: `${mm}월 납부 현황`, rows: main }, { name: '현금영수증', rows: rc }, { name: '납입 내역', rows: py }]);
        toast('백업 엑셀을 내려받았어요');
      };
      $('#tbCr').onclick = () => modal({
        title: '🧾 현금영수증 발급이 필요한 결제 방법', submitText: '저장',
        body: `<div class="small muted">체크한 결제 방법으로 받은 돈만 현금영수증 발급 대상으로 세요. "○원 덜 발급"과 [현금영수증 덜 발급] 버튼이 이 기준으로 계산돼요.</div>
          <div class="mt" style="display:flex;flex-wrap:wrap;gap:6px 16px">${d.all_methods.map((m) => `<label class="inline-check"><input type="checkbox" name="m" value="${h(m)}" ${d.cr_methods.includes(m) ? 'checked' : ''}> ${h(m)}</label>`).join('')}</div>
          <div class="small muted mt">영주사랑 결제 대조로 넣은 결제는 엑셀의 결제구분에 따라 "영주사랑 상품권"·"영주사랑 모바일"로, 구분이 없으면 "지역화폐"로 기록돼요.</div>`,
        onSubmit: async (v, f) => { await api('PUT', '/api/tuition-board/cr-methods', { methods: $$('[name=m]:checked', f).map((c) => c.value) }); toast('저장했어요'); pageTuition(el, parts, { ...query, f: flt }); },
      });
      $('#tbRatio').onclick = () => modal({
        title: '⚙ 비율제 선생님', submitText: '저장',
        body: `<div class="small muted">비율제로 정산하는 선생님만 % 를 적어 주세요. 학생이 고등학생이면 고등 %, 유·초·중이면 초중등 % 로 그 선생님 매출(할인 나눠 뺀 금액)에 곱해서 "○○ 비율제" 칸에 나와요.</div>
          ${T.filter((t) => !t.owner).map((t) => `<div class="mt-s"><b>${h(t.name)}</b><div class="grid g2"><label class="field"><span>초중등 (유·초·중) %</span><input type="number" name="e${t.id}" min="0" max="100" step="0.1" value="${t.ratio ? t.ratio.e || '' : ''}" placeholder="비율제가 아니면 비워 두세요"></label><label class="field"><span>고등 %</span><input type="number" name="h${t.id}" min="0" max="100" step="0.1" value="${t.ratio ? t.ratio.h || '' : ''}"></label></div></div>`).join('') || '<div class="muted mt">선생님 반이 없어요</div>'}`,
        onSubmit: async (v) => {
          const ratio = {}; for (const t of T) { const e = Number(v['e' + t.id]) || 0, hh = Number(v['h' + t.id]) || 0; if (e || hh) ratio[t.id] = { e, h: hh }; }
          await api('PUT', '/api/tuition-board/ratio', { ratio }); toast('저장했어요'); pageTuition(el, parts, { ...query, f: flt });
        },
      });
    };
    // ✏ 이달 교육비 직접 정하기 (달 중간에 들어온 첫 달 등)
    const feeModal = async (r) => {
      const sg = await api('GET', `/api/tuition-override/suggest?student_id=${r.id}&month=${month}`).catch(() => null);
      modal({
        title: `✏ ${r.name} · ${mm}월 교육비`, submitText: '저장',
        body: `<div class="small muted">원래 계산된 교육비 <b>${won(r.auto_fee)}</b> (수강료 ${won(r.gross)} − 할인 ${won(r.sub_disc + r.sib_disc)}${r.extra ? ` + 추가 ${won(r.extra)}` : ''})</div>
          <div class="box mt-s small" id="sgBox">${sg ? sgHtml(sg) : '추천 금액을 불러오지 못했어요'}</div>
          <div class="row mt-s small"><span>들어온 날</span><input type="date" id="sgFrom" value="${sg ? sg.start : `${month}-01`}" style="width:160px"><button type="button" class="btn sm" id="sgRe">다시 계산</button><button type="button" class="btn sm" id="sgUse">추천 금액 쓰기</button></div>
          <label class="field mt"><span>${mm}월 교육비 (직접 정한 금액)</span><input type="text" name="amount" inputmode="numeric" value="${r.override ? r.override.amount : ''}" placeholder="비워 두면 원래 계산대로"></label>
          <label class="field"><span>메모</span><input type="text" name="memo" value="${h((r.override && r.override.memo) || '')}" placeholder="예: 12/15 입학 첫 달"></label>
          <div class="small muted">이 달에만 적용돼요. 다음 달부터는 원래 교육비로 돌아가요. 선생님 매출도 같은 비율로 맞춰져요.</div>`,
        onOpen: (f) => {
          let cur = sg;
          $('#sgRe', f).onclick = async () => { try { cur = await api('GET', `/api/tuition-override/suggest?student_id=${r.id}&month=${month}&from=${$('#sgFrom', f).value}`); $('#sgBox', f).innerHTML = sgHtml(cur); } catch (e) { toast(e.message); } };
          $('#sgUse', f).onclick = () => { if (cur) { $('[name=amount]', f).value = cur.amount; if (!$('[name=memo]', f).value) $('[name=memo]', f).value = `${dt(cur.start)} 입학 첫 달`; } };
        },
        onSubmit: async (v) => { await api('PUT', '/api/tuition-override', { student_id: r.id, month, amount: v.amount === '' ? null : v.amount, memo: v.memo }); toast(v.amount === '' ? '원래 계산대로 돌렸어요' : '이달 교육비를 정했어요'); pageTuition(el, parts, { ...query, f: flt }); },
      });
    };
    const sgHtml = (sg) => `<b>📅 남은 수업으로 계산한 추천: ${won(sg.amount)}</b> <span class="muted">(${dt(sg.start)}부터)</span><br>${sg.items.map((i) => `${h(i.course)}: ${won(i.fee)} × ${i.left}/${i.total}회 = ${won(i.amount)}`).join('<br>')}${sg.discount ? `<br>할인 ${won(sg.discount)} × 같은 비율 = −${won(sg.discount_pro)}` : ''}<br><span class="muted">천 원 단위로 맞췄어요</span>`;
    const receiptModal = (r) => {
      const items = r.receipts.length ? r.receipts.map((c) => ({ ...c })) : [{ no: '', amount: r.cr_need || '', issued_date: todayStr(), memo: '' }];
      const line = (c, i) => `<div class="row rc-line" style="gap:6px;margin-top:6px"><input type="date" name="d${i}" value="${h(c.issued_date || '')}" style="width:160px"><input type="text" name="a${i}" inputmode="numeric" value="${c.amount || ''}" placeholder="발급 금액" style="width:140px"><input type="text" name="m${i}" value="${h(c.memo || '')}" placeholder="메모" style="flex:1"><input type="hidden" name="n${i}" value="${h(c.no || '')}"><button type="button" class="btn sm" data-rm="${i}">✕</button></div>`;
      modal({
        title: `🧾 ${r.name} · ${mm}월 현금영수증`, wide: true, submitText: '저장',
        body: `<div class="small muted">${mm}월 교육비 ${won(r.fee)} · 받은 돈 <b>${won(r.paid)}</b> · 현금영수증 발급 대상 <b>${won(r.cr_need)}</b>${r.payments.length ? `<br>${r.payments.map((p) => `${dt(p.date)} ${won(p.amount)} ${h(p.method || '')}${p.cr ? ' 🧾' : ''}`).join(' · ')}` : ''}</div>
          <label class="field mt-s"><span>현금영수증 발급번호 <span class="small muted">(학생 명부에 저장돼서 다음 달에도 그대로 나와요)</span></span><input type="text" name="cr_no" value="${h(r.cr_no || '')}" placeholder="예: 010-1234-5678 (부모님 핸드폰·현금영수증 카드 번호)"></label>
          <div class="small muted mt-s">이달 발급한 금액 (여러 번 나눠 발급했으면 줄을 더해요)</div>
          <div id="rcLines">${items.map(line).join('')}</div>
          <div class="row mt-s"><button type="button" class="btn sm" id="rcAdd">＋ 한 줄 더</button><span class="space"></span><span class="small" id="rcSum"></span></div>`,
        onOpen: (f) => {
          const sync = () => { items.forEach((c, i) => { if (!$(`[name=n${i}]`, f)) return; c.issued_date = $(`[name=d${i}]`, f).value; c.no = $(`[name=n${i}]`, f).value; c.amount = $(`[name=a${i}]`, f).value; c.memo = $(`[name=m${i}]`, f).value; }); };
          const total = () => { const t = items.reduce((a, c) => a + (Number(String(c.amount).replace(/[^0-9]/g, '')) || 0), 0); $('#rcSum', f).innerHTML = `발급 합계 <b>${won(t)}</b>${r.cr_need > t ? ` · <span class="orange-t">${won(r.cr_need - t)} 덜 발급</span>` : r.cr_need < t ? ` · <span class="red-t">발급 대상보다 ${won(t - r.cr_need)} 많아요</span>` : ' · ✅ 발급 대상과 같아요'}`; };
          const redraw = () => { $('#rcLines', f).innerHTML = items.map(line).join(''); bind(); total(); };
          const bind = () => { $$('#rcLines input', f).forEach((x) => (x.oninput = () => { sync(); total(); })); $$('[data-rm]', f).forEach((b) => (b.onclick = () => { sync(); items.splice(Number(b.dataset.rm), 1); redraw(); })); };
          $('#rcAdd', f).onclick = () => { sync(); items.push({ no: '', amount: '', issued_date: todayStr(), memo: '' }); redraw(); };
          bind(); total();
        },
        onSubmit: async (v, f) => {
          const out = items.map((c, i) => ({ issued_date: v['d' + i], no: v['n' + i], amount: v['a' + i], memo: v['m' + i] })).filter((c) => c.no || c.amount);
          await api('PUT', '/api/cash-receipts', { student_id: r.id, month, items: out, cr_no: v.cr_no || '' });
          toast('현금영수증을 저장했어요'); pageTuition(el, parts, { ...query, f: flt });
        },
      });
    };
    draw();
  }
  async function pagePayImport(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>결제·입금 대조</h1><p>영주사랑 결제 엑셀이나 은행 입출금 내역 엑셀을 올리면, 학부모 이름·핸드폰 뒷자리·입금자명·메모로 학생을 찾아 수납 기록을 넣어 드려요.</p></div></div>
      <div class="card">
        <div class="howto">
          <b>1.</b> 영주사랑 관리 화면의 결제 내역, 또는 은행 앱·인터넷뱅킹의 <b>입출금 거래내역</b>을 엑셀로 내려받아 주세요. (통장은 입금만 골라서 대조해요)<br>
          <b>2.</b> 아래 <b>파일 고르기</b>를 눌러 그 파일을 골라 주세요. (같은 파일을 또 올려도 이미 기록한 결제는 다시 기록하지 않아요)<br>
          <b>3.</b> 영주사랑 <b>상품권</b> 내역처럼 부모님 이름이 <b>***</b>로 가려져 있어도 <b>핸드폰 뒷자리 4개</b>로 학생을 찾아요. <b>⬇ 학생 이름 넣은 엑셀</b>을 누르면 올린 엑셀 오른쪽에 찾은 학생을 적어서 내려받을 수 있어요.
        </div>
        <div class="row"><label class="btn primary" style="cursor:pointer">📂 파일 고르기<input type="file" id="xfile" accept=".xlsx,.csv" hidden></label>
          <span class="small muted">또는</span><button class="btn sm" id="pasteBtn">엑셀 내용 붙여 넣기</button><span class="small muted" id="fname"></span></div>
        <div id="pasteBox" hidden class="mt"><textarea id="pasteText" style="min-height:140px" placeholder="엑셀에서 제목 줄(거래일시·결제구분·결제자·결제금액…)부터 Ctrl+A, Ctrl+C 한 다음 여기에 Ctrl+V"></textarea>
          <button class="btn sm mt" id="pasteGo">대조하기</button></div>
      </div>
      <div id="result"></div>`;
    const run = async (rows) => {
      if (!rows.length) return toast('결제 줄이 없어요');
      $('#result').innerHTML = '<div class="card mt muted">대조하는 중…</div>';
      try {
        const [pv, all] = await Promise.all([api('POST', '/api/payments/import/preview', { rows }), api('GET', '/api/students?status=')]);
        renderMatch($('#result'), pv.rows, all.students, rows);
      } catch (e) { $('#result').innerHTML = errBox(e); }
    };
    $('#xfile').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      $('#fname').textContent = f.name;
      try {
        const grid = /\.csv$/i.test(f.name) ? (await f.text()).split(/\r?\n/).map((l) => l.split(',')) : await readXlsx(f);
        await run(payRowsFromGrid(grid));
      } catch (err) { $('#result').innerHTML = errBox(err); }
      e.target.value = '';
    };
    $('#pasteBtn').onclick = () => { $('#pasteBox').hidden = false; $('#pasteText').focus(); };
    $('#pasteGo').onclick = async () => {
      try { await run(payRowsFromGrid($('#pasteText').value.split(/\r?\n/).map((l) => l.split('\t')))); } catch (err) { $('#result').innerHTML = errBox(err); }
    };
  }

  function renderMatch(box, rows, students, original) {
    const byId = new Map(students.map((x) => [x.id, x]));
    const STATE = { sure: ['✅ 확실', 'green'], check: ['🟡 확인 필요', 'gold'], none: ['🔴 못 찾음', 'red'], done: ['⏭ 이미 기록됨', ''], cancelled: ['✖ 취소된 결제', ''] };
    // 줄마다 기록할 몫(parts)
    for (const r of rows) {
      r.on = r.state === 'sure' || r.state === 'check';
      r.parts = [{ student_id: r.student_id, kind: r.kind, month: r.month, amount: r.amount }];
      r.cinfo = new Map(r.candidates.map((c) => [c.student_id, c]));
    }
    const groups = new Map();
    rows.forEach((r) => groups.set(r.payer, [...(groups.get(r.payer) || []), r]));
    let filter = '';
    const studentOptions = (r, sel) => {
      const cands = r.candidates.map((c) => `<option value="${c.student_id}" ${c.student_id === sel ? 'selected' : ''}>★ ${h(c.name)} (${h(c.school || '')} ${h(c.grade || '')}) — ${h(c.why)}</option>`).join('');
      const rest = students.filter((x) => !r.cinfo.has(x.id)).map((x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${h(x.name)} (${h(x.school || '')} ${h(x.grade || '')}${x.status !== '재원' ? ', ' + h(x.status) : ''})</option>`).join('');
      return `<option value="">— 학생 고르기 —</option>${cands}${cands ? '<option disabled>──────────</option>' : ''}${rest}`;
    };
    // 이번에 넣을 금액까지 합쳐서 학생별 상태 계산
    const hintFor = (r, part) => {
      if (!part.student_id) return '';
      const c = r.cinfo.get(part.student_id);
      const sameAlloc = (kind, month) => rows.reduce((a, x) => a + (x.on && x.state !== 'done' && x.state !== 'cancelled' ? x.parts.filter((pp) => pp.student_id === part.student_id && pp.kind === kind && (kind === '교재비' || pp.month === month)).reduce((s2, pp) => s2 + (Number(pp.amount) || 0), 0) : 0), 0);
      if (part.kind === '교재비') {
        const due = c ? c.book_due : (byId.get(part.student_id) || {}).book_due;
        if (due == null) return '';
        const after = due - sameAlloc('교재비');
        return `교재비 미납 ${won(due)} → ${after <= 0 ? (after < 0 ? `<b style="color:var(--blue)">${won(-after)} 더 냄</b>` : '<b style="color:var(--brand)">정산 완료</b>') : `<b style="color:var(--orange)">${won(after)} 남음</b>`}`;
      }
      if (!c || !c.fee) return c ? '수강료가 정해지지 않았어요' : '';
      const total = c.paid + sameAlloc('교육비', part.month);
      const left = c.fee - total;
      return `${Number(part.month.slice(5))}월 수강료 ${won(c.fee)} · 기존 ${won(c.paid)} + 이번 ${won(total - c.paid)} → ${left <= 0 ? (left < 0 ? `<b style="color:var(--blue)">${won(-left)} 더 냄</b>` : '<b style="color:var(--brand)">완납</b>') : `<b style="color:var(--orange)">${won(left)} 남음</b>`}`;
    };
    const draw = () => {
      const cnt = (k) => rows.filter((r) => r.state === k).length;
      const chosen = rows.filter((r) => r.on && r.state !== 'done' && r.state !== 'cancelled');
      const readyN = chosen.filter((r) => r.parts.every((pp) => pp.student_id && pp.amount > 0 && (pp.kind === '교재비' || pp.month))).length;
      const sum = chosen.reduce((a, r) => a + r.amount, 0);
      let gi = 0;
      const shade = new Map([...groups.keys()].map((k) => [k, groups.get(k).length > 1 ? (gi++ % 2 ? 'g2' : 'g1') : '']));
      box.innerHTML = `
        <div class="card mt">
          <div class="row">
            <h2 style="margin:0">대조 결과 ${rows.length}건</h2>${original && original._grid ? '<button class="btn sm" id="pmXls" title="올린 엑셀 오른쪽에 찾은 학생을 적어서 내려받아요">⬇ 학생 이름 넣은 엑셀</button>' : ''}<span class="space"></span>
            ${[['', `전체 ${rows.length}`], ['sure', `✅ 확실 ${cnt('sure')}`], ['check', `🟡 확인 필요 ${cnt('check')}`], ['none', `🔴 못 찾음 ${cnt('none')}`], ['done', `⏭ 기록됨 ${cnt('done')}`], ['cancelled', `✖ 취소 ${cnt('cancelled')}`]]
              .filter(([k], i) => !i || cnt(k)).map(([k, l]) => `<button class="btn sm ${filter === k ? 'primary' : ''}" data-flt="${k}">${l}</button>`).join('')}
          </div>
          <div class="small muted" style="margin-top:6px">★ 표시는 앱이 찾은 학생이에요. 🟡·🔴 줄은 학생을 골라 주세요. 같은 분이 여러 번 결제한 줄은 같은 색 묶음으로 보여요. 형제 몫을 한 번에 낸 경우 <b>나눠 기록</b>을 눌러 주세요.</div>
          <div class="table-wrap mt"><table class="list match">
            <thead><tr><th></th><th>결제</th><th style="text-align:right">금액</th><th>학생 · 종류 · 해당 월</th><th>상태</th></tr></thead>
            <tbody>${rows.filter((r) => !filter || r.state === filter).map((r) => {
              const g = groups.get(r.payer);
              const lock = r.state === 'done' || r.state === 'cancelled';
              return `<tr class="${shade.get(r.payer)} ${lock ? 'locked' : ''}" data-i="${r.i}">
                <td><input type="checkbox" data-on ${r.on && !lock ? 'checked' : ''} ${lock ? 'disabled' : ''}></td>
                <td style="min-width:170px"><b>${h(r.payer)}</b><div class="small muted">${h(r.date || '')} ${h(r.time || '')} · ${h(r.method_raw)}</div>${r.memo ? `<div class="small">📝 ${h(r.memo)}</div>` : ''}
                  ${g.length > 1 && g[0] === r ? `<div class="small" style="color:var(--brand)">같은 분 ${g.length}건 · 합계 ${won(g.reduce((a, x) => a + x.amount, 0))}</div>` : ''}</td>
                <td style="text-align:right;white-space:nowrap"><b>${won(r.amount)}</b></td>
                <td style="min-width:380px">${lock ? `<span class="muted small">${r.state === 'done' ? '이미 앱에 기록된 결제예요' : '취소된 결제라 기록하지 않아요'}</span>` : r.parts.map((pp, k) => `
                  <div class="part" data-k="${k}">
                    <select data-f="student_id" style="max-width:260px">${studentOptions(r, pp.student_id)}</select>
                    <select data-f="kind" style="width:auto"><option ${pp.kind === '교육비' ? 'selected' : ''}>교육비</option><option ${pp.kind === '교재비' ? 'selected' : ''}>교재비</option></select>
                    ${pp.kind === '교육비' ? `<input type="month" data-f="month" value="${h(pp.month)}" style="width:auto">` : ''}
                    ${r.parts.length > 1 ? `<input type="text" inputmode="numeric" data-f="amount" value="${pp.amount}" style="width:110px" title="금액">${k ? `<button class="btn sm" data-del title="이 몫 지우기">✕</button>` : ''}` : ''}
                    <div class="small muted hint">${hintFor(r, pp)}</div>
                  </div>`).join('') + `<button class="btn sm" data-split>＋ 나눠 기록</button>${r.parts.length > 1 ? ` <span class="small ${r.parts.reduce((a, pp) => a + (Number(pp.amount) || 0), 0) === r.amount ? 'muted' : ''}" style="${r.parts.reduce((a, pp) => a + (Number(pp.amount) || 0), 0) === r.amount ? '' : 'color:var(--red)'}">나눈 합계 ${won(r.parts.reduce((a, pp) => a + (Number(pp.amount) || 0), 0))} / ${won(r.amount)}</span>` : ''}`}</td>
                <td><span class="chip ${STATE[r.state][1]}">${STATE[r.state][0]}</span>${r.siblings ? '<div class="small" style="color:var(--orange)">형제가 같은 번호예요</div>' : ''}</td></tr>`;
            }).join('')}</tbody></table></div>
          <div class="sticky-bar row"><span>체크한 <b>${chosen.length}건</b> · ${won(sum)}${readyN < chosen.length ? ` <span style="color:var(--red)">(${chosen.length - readyN}건은 학생·월을 골라 주세요)</span>` : ''}</span><span class="space"></span>
            <button class="btn primary" id="commit" ${chosen.length && readyN === chosen.length ? '' : 'disabled'}>체크한 ${chosen.length}건 수납 기록하기</button></div>
        </div>`;
      $$('[data-flt]', box).forEach((b) => (b.onclick = () => { filter = b.dataset.flt; draw(); }));
      if ($('#pmXls', box)) $('#pmXls', box).onclick = () => {
        // 올린 엑셀 그대로 + 오른쪽에 학생·학교학년·대조 결과·찾은 근거 (화면에서 고친 학생이 들어가요)
        const g = original._grid, hi = original._head;
        const lab = { sure: '확실', check: '확인 필요', none: '못 찾음', done: '이미 기록됨', cancelled: '취소' };
        const byLine = new Map();
        rows.forEach((r, k) => { const o = original[r.i != null ? r.i : k]; if (o) byLine.set(o._line, r); });
        const width = Math.max(...g.slice(hi).map((x) => x.length));
        // 엑셀 날짜 숫자(46327)는 2026-10-31처럼, 시간 숫자(0.4)는 09:36처럼 바꿔서 적어요
        const hd = g[hi].map((c) => String(c).replace(/\s/g, ''));
        const fix = (c, i) => {
          const t = String(c ?? '').trim(), hn = hd[i] || '';
          if (/^\d+(\.\d+)?$/.test(t)) {
            const v = Number(t);
            if (/날짜|일자|일시|date/i.test(hn) && v >= 20000 && v < 80000) { const d0 = excelDate(t); return /일시/.test(hn) && v % 1 ? d0.slice(0, 16) : d0.slice(0, 10); }
            if (/시간|시각|time/i.test(hn) && v >= 0 && v < 1) { const m = Math.round(v * 1440); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
            if (/핸드폰|휴대폰|전화|연락처|뒷자리/.test(hn) && t.length < 4 && !t.includes('.')) return t.padStart(4, '0');
          }
          return /^-?[1-9]\d{0,11}$/.test(t) && !/핸드폰|휴대폰|전화|연락처|뒷자리/.test(hn) ? Number(t) : c;
        };
        const pad = (x) => { const a = x.map(fix); while (a.length < width) a.push(''); return a; };
        const out = [[...pad(g[hi]), '학생', '학교·학년', '대조 결과', '찾은 근거']];
        g.slice(hi + 1).forEach((x, k) => {
          const r = byLine.get(hi + 1 + k);
          if (!r) { if (x.some((c) => String(c).trim())) out.push(pad(x)); return; }
          const sids = [...new Set(r.parts.map((pp) => pp.student_id).filter(Boolean))].map(Number);
          const st = sids.map((id) => r.cinfo.get(id) || byId.get(id)).filter(Boolean);
          const tied = r.siblings ? r.candidates.filter((c) => c.score === r.candidates[0].score).map((c) => c.name) : [];
          const why = [st.map((c) => (r.cinfo.get(c.student_id || c.id) || {}).why).filter(Boolean).join(' / '), tied.length > 1 ? `형제: ${tied.join(', ')} 중 확인` : ''].filter(Boolean).join(' · ');
          out.push([...pad(x), st.map((c) => c.name).join(', '), st.map((c) => `${c.school || ''} ${c.grade || ''}`.trim()).join(', '), st.length ? (r.siblings && st.length === 1 ? '확인 필요(형제)' : lab[r.state] === '못 찾음' ? '직접 고름' : lab[r.state]) : lab[r.state] || '', why || (st.length ? '직접 고름' : '')]);
        });
        downloadXlsx(`결제대조_학생이름_${todayStr()}.xlsx`, [{ name: '결제대조', rows: out }]);
        toast('학생 이름을 넣은 엑셀을 내려받았어요');
      };
      $$('tr[data-i]', box).forEach((tr) => {
        const r = rows.find((x) => x.i === Number(tr.dataset.i));
        const on = $('[data-on]', tr);
        if (on) on.onchange = () => { r.on = on.checked; draw(); };
        $$('.part', tr).forEach((pd) => {
          const pp = r.parts[Number(pd.dataset.k)];
          $$('[data-f]', pd).forEach((inp) => (inp.onchange = () => {
            const f = inp.dataset.f;
            pp[f] = f === 'student_id' ? Number(inp.value) || null : f === 'amount' ? Number(String(inp.value).replace(/[^0-9]/g, '')) || 0 : inp.value;
            if (f === 'student_id' && pp.student_id) r.on = true;
            if (f === 'amount' && r.parts.length === 2 && Number(pd.dataset.k) === 1) r.parts[0].amount = Math.max(0, r.amount - pp.amount);
            draw();
          }));
          const del = $('[data-del]', pd);
          if (del) del.onclick = () => { r.parts.splice(Number(pd.dataset.k), 1); if (r.parts.length === 1) r.parts[0].amount = r.amount; draw(); };
        });
        const sp = $('[data-split]', tr);
        if (sp) sp.onclick = () => {
          // 형제가 있으면 형제를, 수강료 비율대로 나눠 미리 채워요
          const used = new Set(r.parts.map((pp) => pp.student_id));
          const next = r.candidates.find((c) => !used.has(c.student_id));
          r.parts.push({ student_id: next ? next.student_id : null, kind: '교육비', month: r.month, amount: 0 });
          const fees = r.parts.map((pp) => (r.cinfo.get(pp.student_id) || {}).fee || 0);
          const tot = fees.reduce((a, b) => a + b, 0);
          if (tot > 0) {
            let left = r.amount;
            r.parts.forEach((pp, k) => { pp.amount = k === r.parts.length - 1 ? left : Math.round((r.amount * fees[k]) / tot / 1000) * 1000; left -= pp.amount; });
          } else {
            const each = Math.floor(r.amount / r.parts.length / 1000) * 1000;
            r.parts.forEach((pp, k) => (pp.amount = k === r.parts.length - 1 ? r.amount - each * (r.parts.length - 1) : each));
          }
          r.on = true;
          draw();
        };
      });
      $('#commit', box).onclick = async () => {
        const items = [];
        for (const r of chosen) {
          const total = r.parts.reduce((a, pp) => a + (Number(pp.amount) || 0), 0);
          if (r.parts.length > 1 && total !== r.amount) return toast(`${r.payer} ${won(r.amount)}: 나눈 금액 합계가 맞지 않아요`);
          r.parts.forEach((pp, k) => items.push({ ref: k ? `${r.ref}#${k}` : r.ref, student_id: pp.student_id, kind: pp.kind, month: pp.month, amount: r.parts.length > 1 ? pp.amount : r.amount, paid_date: r.date, method: r.method, memo: `${r.method === '계좌이체' ? '통장 입금' : '영주사랑'} ${r.payer}${r.memo ? ' · ' + r.memo : ''}` }));
        }
        if (!confirm(`${chosen.length}건(${won(sum)})을 수납 기록할까요?`)) return;
        $('#commit', box).disabled = true;
        try {
          const res = await api('POST', '/api/payments/import', { items });
          toast(`${res.added}건 기록했어요${res.skipped ? ` (${res.skipped}건은 이미 기록돼 있어 건너뜀)` : ''}`);
          const [pv, all] = await Promise.all([api('POST', '/api/payments/import/preview', { rows: original }), api('GET', '/api/students?status=')]);
          renderMatch(box, pv.rows, all.students, original);
        } catch (e) { toast(e.message); $('#commit', box).disabled = false; }
      };
    };
    draw();
  }

  // ───────── 📖 도서 대여 (바코드) ─────────
  // 책마다 6자리 바코드 스티커를 붙이고, USB 스캐너(또는 카메라)로 찍어서 빌려주고 돌려받아요.
  const BC = () => window.SaesolBarcode;
  const libDue = (l, today) => (l.in_at ? '' : l.due_date && l.due_date < today ? `<span class="chip red">연체 ${Math.round((new Date(today) - new Date(l.due_date)) / 864e5)}일</span>` : l.due_date === today ? '<span class="chip orange">오늘까지</span>' : '');
  const libBookName = (x) => `${x.level ? `<span class="chip">${h(x.level)}</span> ` : ''}<b>${h(x.title)}</b>${x.series ? ` <span class="small muted">${h(x.series)}</span>` : ''}`;
  const libVia = (v) => (v === 'student' ? ' <span class="small muted" title="학생이 새솔 노트에서 직접">📱</span>' : '');
  // 라벨지: 칸 크기(mm)와 첫 칸까지 여백(mm). 원마크 GS 시리즈는 판매처 표기 크기
  const LIB_LAYOUTS = {
    gs1040: { cols: 4, rows: 10, w: 52.5, h: 29.7, label: '원마크 GS-1040 · 40칸 (52.5×29.7mm)' },
    gs1124: { cols: 3, rows: 8, w: 70, h: 33.8, label: '원마크 GS-1124 · 24칸 (70×33.8mm)' },
    gs1008: { cols: 2, rows: 4, w: 97, h: 67.7, label: '원마크 GS-1008 · 8칸 (97×67.7mm)' },
    gs1004: { cols: 2, rows: 2, w: 105, h: 148, label: '원마크 GS-1004 · 4칸 (105×148mm)' },
    '2x7': { cols: 2, rows: 7, w: 97, h: 38.1, label: 'A4 2칸 × 7줄 (14칸)' },
    '2x5': { cols: 2, rows: 5, w: 97, h: 54.6, label: 'A4 2칸 × 5줄 (10칸 · 학생 카드 크기)' },
    custom: { label: '✏️ 직접 입력 (라벨지 상자에 적힌 크기)' },
  };
  const libLayoutOf = (key, v) => {
    if (key !== 'custom') {
      const L = { ...(LIB_LAYOUTS[key] || LIB_LAYOUTS.gs1040) };
      L.top = (297 - L.h * L.rows) / 2; L.left = (210 - L.w * L.cols) / 2; L.gx = 0; L.gy = 0;
      return L;
    }
    const n = (x, d) => (Number.isFinite(Number(x)) && String(x).trim() !== '' ? Number(x) : d);
    return { cols: Math.max(1, Math.min(8, n(v.c_cols, 4))), rows: Math.max(1, Math.min(20, n(v.c_rows, 10))), w: n(v.c_w, 52.5), h: n(v.c_h, 29.7), top: n(v.c_top, 0), left: n(v.c_left, 0), gx: n(v.c_gx, 0), gy: n(v.c_gy, 0) };
  };
  // 스티커 인쇄: items = [{ code, top, title }]
  const libUsedGet = (layout) => { try { return JSON.parse(localStorage.getItem('libUsed_' + layout) || '[]').map(Number); } catch { return []; } };
  const libUsedSet = (layout, a) => { try { localStorage.setItem('libUsed_' + layout, JSON.stringify([...new Set(a)].sort((x, y) => x - y))); } catch {} };
  function libPrintModal(items, { kind = 'book' } = {}) {
    if (!items.length) return toast('인쇄할 것을 골라 주세요');
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('libLabel_' + kind) || '{}'); } catch {}
    const def = LIB_LAYOUTS[saved.layout] ? saved.layout : kind === 'student' ? '2x5' : 'gs1040';
    const sv = (k, d) => h(saved[k] ?? d);
    modal({
      title: kind === 'student' ? `🪪 학생 도서 카드 인쇄 (${items.length}장)` : `🏷 바코드 스티커 인쇄 (${items.length}장)`,
      submitText: '🖨️ 인쇄 화면 열기',
      body: `<label class="field"><span>라벨지</span><select name="layout">${Object.entries(LIB_LAYOUTS).map(([k, v]) => `<option value="${k}" ${k === def ? 'selected' : ''}>${h(v.label)}</option>`).join('')}</select></label>
        <div id="lbCustom" class="lb-custom" ${def === 'custom' ? '' : 'hidden'}>
          <div class="small muted">라벨지 상자나 판매 페이지에 적힌 숫자를 넣어요 (단위 mm)</div>
          <div class="grid4"><label class="field"><span>가로 칸 수</span><input type="number" name="c_cols" value="${sv('c_cols', 4)}" min="1" max="8"></label><label class="field"><span>세로 줄 수</span><input type="number" name="c_rows" value="${sv('c_rows', 10)}" min="1" max="20"></label><label class="field"><span>칸 가로(mm)</span><input type="number" step="0.1" name="c_w" value="${sv('c_w', 52.5)}"></label><label class="field"><span>칸 세로(mm)</span><input type="number" step="0.1" name="c_h" value="${sv('c_h', 29.7)}"></label>
          <label class="field"><span>위 여백(mm)</span><input type="number" step="0.1" name="c_top" value="${sv('c_top', 0)}"></label><label class="field"><span>왼쪽 여백(mm)</span><input type="number" step="0.1" name="c_left" value="${sv('c_left', 0)}"></label><label class="field"><span>칸 사이 가로(mm)</span><input type="number" step="0.1" name="c_gx" value="${sv('c_gx', 0)}"></label><label class="field"><span>칸 사이 세로(mm)</span><input type="number" step="0.1" name="c_gy" value="${sv('c_gy', 0)}"></label></div>
        </div>
        <div class="grid2"><label class="field"><span>전체를 아래로 (mm) <span class="small muted">위로는 -</span></span><input type="number" step="0.5" name="dy" value="${sv('dy', 0)}"></label><label class="field"><span>전체를 오른쪽으로 (mm) <span class="small muted">왼쪽은 -</span></span><input type="number" step="0.5" name="dx" value="${sv('dx', 0)}"></label></div>
        <div class="field"><span>라벨지 첫 장에서 <b>이미 쓴 칸</b>을 눌러 주세요 <span class="small muted">(✕ 칸은 비우고, 나머지 칸에 뽑아요)</span></span>
          <div id="lbGrid" class="lb-grid"></div>
          <div class="row small mt-s" style="gap:6px"><button type="button" class="btn sm" id="lbNew">📄 새 라벨지 (모두 비우기)</button><span id="lbInfo" class="muted"></span></div></div>
        <div class="small muted">💡 인쇄하면 쓴 칸을 기억해서 <b>다음에는 남은 칸부터</b> 뽑아요. 인쇄를 취소했으면 칸을 눌러 고치거나 "새 라벨지"를 눌러요.<br>💡 처음에는 <b>보통 종이에 한 번 뽑아서</b> 라벨지 위에 겹쳐 보고 칸이 맞는지 확인해 주세요. 조금씩 밀리면 위의 "아래로·오른쪽으로"에 mm를 넣어 맞춰요(다음에도 기억해요). 인쇄 창에서는 <b>배율 100% · 여백 없음</b>으로 해 주세요.</div>`,
      onOpen: (f) => {
        const sel = $('select[name=layout]', f);
        // 라벨지 모양 칸: 눌러서 이미 쓴 칸 표시 · 라벨지 종류마다 남은 칸을 기억해요
        const formV = () => Object.fromEntries(new FormData(f).entries());
        const draw = () => {
          const L = libLayoutOf(sel.value, formV()), n = L.cols * L.rows;
          const used = libUsedGet(sel.value).filter((i) => i < n);
          const g = $('#lbGrid', f);
          g.style.gridTemplateColumns = `repeat(${L.cols}, 1fr)`;
          g.innerHTML = Array.from({ length: n }, (_, i) => `<button type="button" data-lbc="${i}" class="${used.includes(i) ? 'used' : ''}">${used.includes(i) ? '✕' : i + 1}</button>`).join('');
          const free = n - used.length;
          $('#lbInfo', f).innerHTML = `첫 장 남은 칸 <b>${free}</b>개 · 뽑을 ${items.length}장${items.length > free ? ` → 새 라벨지 ${Math.ceil((items.length - free) / n)}장 더` : ''}`;
          $$('[data-lbc]', g).forEach((b) => (b.onclick = () => { const i = Number(b.dataset.lbc); const u = libUsedGet(sel.value); libUsedSet(sel.value, u.includes(i) ? u.filter((x) => x !== i) : [...u, i]); draw(); }));
        };
        sel.onchange = () => { $('#lbCustom', f).hidden = sel.value !== 'custom'; draw(); };
        $$('#lbCustom input', f).forEach((x) => (x.onchange = draw));
        $('#lbNew', f).onclick = () => { libUsedSet(sel.value, []); draw(); };
        draw();
      },
      onSubmit: async (v) => {
        try { localStorage.setItem('libLabel_' + kind, JSON.stringify(v)); } catch {}
        const L = libLayoutOf(v.layout, v);
        const dx = Number(v.dx) || 0, dy = Number(v.dy) || 0;
        const per = L.cols * L.rows;
        const used = new Set(libUsedGet(v.layout).filter((i) => i < per));
        const pages = [];
        let page = Array(per).fill(null), pos = 0, first = true;
        for (const it of items) {
          while (pos < per && first && used.has(pos)) pos++;
          if (pos >= per) { pages.push(page); page = Array(per).fill(null); pos = 0; first = false; }
          page[pos++] = it;
        }
        pages.push(page);
        // 마지막 장에서 쓴 칸을 기억해서, 다음 인쇄 때 남은 칸부터 써요
        const lastUsed = page.map((x, i) => (x || (pages.length === 1 && used.has(i)) ? i : -1)).filter((i) => i >= 0);
        libUsedSet(v.layout, lastUsed.length >= per ? [] : lastUsed);
        const big = L.w >= 90;
        const cell = (it) => !it ? '<div class="lb"></div>' : `<div class="lb"><div class="lb-top">${h(it.top || '')}</div><div class="lb-title">${h(it.title || '')}</div><div class="lb-bc">${BC().svg(it.code, { height: 40 })}</div></div>`;
        const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>바코드 인쇄</title><style>
          @page { size: A4; margin: 0; }
          * { box-sizing: border-box; } body { margin: 0; font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; }
          .page { width: 210mm; height: 297mm; padding: ${(L.top + dy).toFixed(2)}mm 0 0 ${(L.left + dx).toFixed(2)}mm; display: grid; grid-template-columns: repeat(${L.cols}, ${L.w}mm); grid-template-rows: repeat(${L.rows}, ${L.h}mm); column-gap: ${L.gx}mm; row-gap: ${L.gy}mm; overflow: hidden; page-break-after: always; break-after: page; }
          .page:last-child { page-break-after: auto; break-after: auto; }
          .lb { padding: ${big ? '4mm 6mm' : L.w < 60 ? '3mm 4mm' : '3mm 4.5mm'}; display: flex; flex-direction: column; overflow: hidden; outline: 0.2mm dashed #ddd; }
          .lb-top { font-size: ${big ? 9 : 6.5}pt; color: #555; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .lb-title { font-size: ${big ? 12 : 7.5}pt; font-weight: 700; line-height: 1.15; max-height: 2.3em; overflow: hidden; margin: 0.3mm 0 0.8mm; }
          .lb-bc { flex: 1; min-height: 0; display: flex; } .lb-bc svg { width: 100%; height: 100%; }
          @media print { .lb { outline: none; } .tip { display: none; } }
          .tip { position: fixed; top: 6px; right: 6px; background: #eaf5d6; padding: 8px 12px; border-radius: 8px; font-size: 13px; }
        </style></head><body><div class="tip">인쇄 창이 안 뜨면 Ctrl+P (휴대폰은 메뉴 → 인쇄)</div>${pages.map((p) => `<div class="page">${p.map(cell).join('')}</div>`).join('')}
        <script>setTimeout(function(){ window.print(); }, 400);<\/script></body></html>`;
        const w = window.open('', '_blank');
        if (!w) throw new Error('팝업이 막혀 있어요. 브라우저 주소창 옆에서 팝업을 허용해 주세요');
        w.document.open(); w.document.write(html); w.document.close();
      },
    });
  }
  const libStudentItem = (s) => ({ code: String(900000 + s.id), top: `${state.academy} 도서 대여 카드`, title: `${s.name} ${s.grade || ''}`.trim() });
  const libCopyItem = (b, c) => ({ code: c.code, top: `${state.academy}${b.level ? ' · ' + b.level : ''}${b.series ? ' · ' + b.series : ''}`, title: b.title });

  // 학생 한 명 독서 기록 (창)
  async function libStudentModal(sid) {
    const d = await api('GET', `/api/library/students/${sid}`);
    const done = d.loans.filter((l) => l.in_at), now = d.loans.filter((l) => !l.in_at);
    const kinds = new Set(done.map((l) => l.book_id)).size;
    modal({
      title: `📖 ${d.student.name} 독서(대여) 기록`, wide: true,
      body: `<div class="rp-sum"><div><b>${kinds}</b><span>읽은 책 (종)</span></div><div><b>${done.length}</b><span>반납한 횟수</span></div><div><b>${now.length}</b><span>지금 빌린 책</span></div><div><b>${done.filter((l) => l.due_date && l.in_at.slice(0, 10) > l.due_date).length}</b><span>늦게 반납</span></div></div>
        ${d.loans.length ? `<div class="table-wrap mt"><table class="list" id="libHist"><thead><tr><th>책</th><th>빌린 날</th><th>반납</th><th>바코드</th></tr></thead><tbody>${d.loans.map((l) => `<tr><td>${libBookName(l)}</td><td style="white-space:nowrap">${prettyTime(l.out_at)}${libVia(l.out_via)}</td><td style="white-space:nowrap">${l.in_at ? prettyTime(l.in_at) + libVia(l.in_via) : `<span class="chip blue">읽는 중</span> ${libDue(l, d.today)}<div class="small muted">${prettyDate(l.due_date)}까지</div>`}</td><td class="small muted">${h(l.code)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">아직 빌린 책이 없어요</div>'}`,
      foot: `<button type="button" class="btn" id="lhCard">🪪 도서 카드 인쇄</button>${d.loans.length ? '<button type="button" class="btn" id="lhXls">⬇ 엑셀</button>' : ''}`,
      onOpen: (form) => {
        $('#lhCard', form).onclick = () => libPrintModal([libStudentItem(d.student)], { kind: 'student' });
        const x = $('#lhXls', form);
        if (x) x.onclick = () => downloadXlsx(`${d.student.name}_독서기록_${todayStr()}.xlsx`, [{ name: '독서기록', rows: [['레벨', '책 이름', '시리즈', '빌린 날', '반납 예정', '반납한 날', '바코드'], ...d.loans.map((l) => [l.level || '', l.title, l.series || '', prettyTime(l.out_at), l.due_date || '', l.in_at ? prettyTime(l.in_at) : '읽는 중', l.code])] }]);
      },
    });
  }
  // 학생 명부 화면 안의 '📖 읽은 책' 카드
  async function libStudentCard(el, sid) {
    let d;
    try { d = await api('GET', `/api/library/students/${sid}`); } catch { return; }
    let box = null;
    for (let i = 0; i < 30 && !(box = $('#libCard', el)); i++) await new Promise((r) => setTimeout(r, 100));
    if (!box || !d.loans.length) return;
    const now = d.loans.filter((l) => !l.in_at), kinds = new Set(d.loans.filter((l) => l.in_at).map((l) => l.book_id)).size;
    box.innerHTML = `<div class="card mt"><div class="row"><h2 style="margin:0">📖 읽은 책 <span class="small muted">빌려 읽고 반납한 책 ${kinds}권${now.length ? ` · 지금 ${now.length}권 읽는 중` : ''}</span></h2><span class="space"></span><button class="btn sm no-print" id="libAll">전체 기록</button></div>
      <div class="lib-shelf mt-s">${d.loans.slice(0, 12).map((l) => `<span class="lib-spine ${l.in_at ? '' : 'reading'}" title="${h(prettyTime(l.out_at))}">${l.level ? `<small>${h(l.level)}</small>` : ''}${h(l.title)}${l.in_at ? '' : ' 📖'}</span>`).join('')}${d.loans.length > 12 ? `<span class="small muted">외 ${d.loans.length - 12}건</span>` : ''}</div></div>`;
    $('#libAll', box).onclick = () => libStudentModal(sid);
  }

  async function pageLibrary(el, _parts, query) {
    const tab = ['desk', 'out', 'books', 'students'].includes(query.tab) ? query.tab : 'desk';
    const d = await api('GET', '/api/library');
    const today = d.today;
    const late = d.out.filter((l) => l.due_date && l.due_date < today);
    const canEdit = isOwner() || isManager();
    el.innerHTML = `
      <div class="page-head"><div><h1>📖 도서 대여</h1><p>책 ${d.totals.books}종 · ${d.totals.copies}권 · 지금 빌려 간 책 <b id="libOutN">${d.out.length}</b>권${late.length ? ` · <b class="red-t">연체 ${late.length}권</b>` : ''} · 빌려 가는 기간 ${d.settings.days}일</p></div>
        <div class="row">${canEdit ? '<button class="btn" id="libSet">⚙️ 대여 규칙</button>' : ''}</div></div>
      <div class="tabs" style="margin-bottom:12px">
        <a class="btn ${tab === 'desk' ? 'primary' : ''}" href="#/library">🔖 빌려주기·반납</a>
        <a class="btn ${tab === 'out' ? 'primary' : ''}" href="#/library?tab=out">📤 빌려 간 책 <span class="small" id="libOutTab">${d.out.length}</span>${late.length ? ` <span class="chip red" style="padding:0 6px">연체 ${late.length}</span>` : ''}</a>
        <a class="btn ${tab === 'books' ? 'primary' : ''}" href="#/library?tab=books">📚 책 목록·스티커</a>
        <a class="btn ${tab === 'students' ? 'primary' : ''}" href="#/library?tab=students">🎒 학생별 독서 기록</a>
      </div>
      <div id="libBody"></div>`;
    const body = $('#libBody', el);
    const sb = $('#libSet', el);
    if (sb) sb.onclick = () => modal({
      title: '⚙️ 대여 규칙',
      body: `<label class="field"><span>빌려 가는 기간 (일)</span><input type="number" name="days" min="1" max="90" value="${d.settings.days}"></label>
        <label class="field"><span>한 학생이 한 번에 빌릴 수 있는 책 (권)</span><input type="number" name="max" min="1" max="20" value="${d.settings.max}"></label>
        <div class="small muted">학생이 새솔 노트로 직접 빌릴 때는 이 권수를 넘으면 막아요. 선생님이 빌려줄 때는 알려 주기만 해요.</div>`,
      onSubmit: async (v) => { await api('PUT', '/api/library/settings', v); toast('저장했어요'); router(); },
    });
    if (tab === 'desk') return libDesk(body, d);
    if (tab === 'out') return libOut(body, d);
    if (tab === 'books') return libBooks(body, canEdit);
    return libStudents(body, d);
  }

  // 🔖 데스크: 바코드 찍기
  function libDesk(el, d) {
    const st = (state.libDesk = state.libDesk || { sid: null, mode: 'auto', pending: null });
    if (st.sid && !d.students.some((s) => s.id === st.sid)) st.sid = null;
    const MODES = { auto: ['🔄 자동', '빌려 간 책이면 반납, 아니면 고른 학생에게 대여'], out: ['📕 빌려주기만', ''], in: ['📗 반납만', '학생을 안 골라도 돼요'] };
    el.innerHTML = `
      <div class="grid g2 lib-desk">
        <div>
          <div class="card">
            <div class="row" style="gap:6px">${Object.entries(MODES).map(([k, [l]]) => `<button type="button" class="btn sm ${st.mode === k ? 'primary' : ''}" data-lmode="${k}">${l}</button>`).join('')}<span class="small muted">${h(MODES[st.mode][1])}</span></div>
            <form id="lbF" class="row mt" style="gap:6px;flex-wrap:nowrap"><input type="text" id="lbScan" class="lib-scan" inputmode="numeric" autocomplete="off" placeholder="🔖 여기를 누르고 바코드를 찍어 주세요"><button class="btn primary">확인</button><button type="button" class="btn" id="lbCam" title="휴대폰·태블릿 카메라로 찍기">📷</button></form>
            <div id="lbRes" class="lib-res"><div class="small muted">USB 스캐너로 <b>학생 카드</b>나 <b>책 바코드</b>를 찍으면 바로 처리돼요. 스캐너가 없으면 📷 카메라나 숫자 입력도 돼요.</div></div>
          </div>
          <div class="card mt">
            <div class="row lib-bar"><h2 style="margin:0">🎒 학생</h2><span class="space"></span><input type="text" id="lbStuQ" placeholder="이름으로 찾기" autocomplete="off" style="max-width:180px"></div>
            <div id="lbStuList" class="lib-stu-list"></div>
            <div id="lbSel" class="mt-s"></div>
          </div>
        </div>
        <div class="card"><h2>🕘 최근 기록 <span class="small muted">오늘·어제</span></h2><div id="lbRecent"></div></div>
      </div>
      <details class="card mt small"><summary><b>처음 시작하는 순서</b></summary>
        <ol style="margin:8px 0 0;padding-left:20px;line-height:1.9">
          <li><a href="#/library?tab=books">📚 책 목록</a>에서 책을 넣어요 (엑셀 양식으로 한꺼번에 넣을 수 있어요). 같은 책이 여러 권이면 권수를 적으면 권마다 번호가 따로 생겨요.</li>
          <li>책을 고르고 <b>🏷 스티커 인쇄</b> → 라벨지에 뽑아서 책 뒤표지에 붙여요.</li>
          <li><a href="#/library?tab=students">🎒 학생별 독서 기록</a>에서 <b>🪪 학생 카드</b>를 뽑아 두면, 학생 카드 찍기 → 책 찍기 두 번으로 끝나요. (카드 없이 이름으로 골라도 돼요)</li>
          <li>USB 바코드 스캐너를 컴퓨터에 꽂고, 위 칸을 한 번 누른 다음 찍으면 돼요. 반납은 책만 찍으면 저절로 돼요.</li>
          <li>학생은 새솔 노트에서 <b>📚 도서 대여</b> → 카메라로 책 바코드를 찍어 직접 빌리고 반납할 수 있어요.</li>
        </ol></details>`;
    const scan = $('#lbScan', el), res = $('#lbRes', el);
    const show = (cls, html) => { res.className = `lib-res ${cls}`; res.innerHTML = html; };
    const stuOf = (id) => d.students.find((s) => s.id === id);
    const refresh = async () => {
      try { const nd = await api('GET', '/api/library'); Object.assign(d, nd); for (const n of [$('#libOutN'), $('#libOutTab')]) if (n) n.textContent = d.out.length; } catch {}
      drawSel(); drawRecent();
    };
    function drawSel() {
      const box = $('#lbSel', el);
      const s = st.sid && stuOf(st.sid);
      if (!s) { box.innerHTML = '<div class="small muted">학생 카드를 찍거나, 위에서 이름을 찾아 골라 주세요.</div>'; return; }
      const mine = d.out.filter((l) => l.student_id === s.id);
      box.innerHTML = `<div class="lib-sel"><div class="row"><b style="font-size:18px">${h(s.name)}</b><span class="small muted">${h(s.school || '')} ${h(s.grade || '')}</span><span class="space"></span><button type="button" class="btn sm" id="lbHist">📖 읽은 책 ${s.read_n}권</button><button type="button" class="btn sm" id="lbClr">✕ 선택 해제</button></div>
        ${mine.length ? mine.map((l) => `<div class="s-item"><div class="s-main">${libBookName(l)}<div class="small muted">${prettyTime(l.out_at)} 빌림 · ${prettyDate(l.due_date)}까지 ${libDue(l, d.today)}</div></div><button type="button" class="btn sm" data-lret="${l.id}">반납</button></div>`).join('') : '<div class="small muted mt-s">지금 빌린 책이 없어요. 책 바코드를 찍으면 빌려줘요.</div>'}</div>`;
      $('#lbClr', box).onclick = () => { st.sid = null; st.pending = null; drawSel(); scan.focus(); };
      $('#lbHist', box).onclick = () => libStudentModal(s.id);
      $$('[data-lret]', box).forEach((b) => (b.onclick = async () => { try { const r = await api('POST', `/api/library/loans/${b.dataset.lret}/return`); BC().beep(true); show('in', `📗 <b>반납</b> 「${h(r.book ? r.book.title : '')}」`); refresh(); } catch (e) { toast(e.message); } scan.focus(); }));
    }
    function drawRecent() {
      const box = $('#lbRecent', el);
      const ev = [];
      for (const l of d.recent) {
        if (l.in_at) ev.push({ t: l.in_at, kind: 'in', l });
        ev.push({ t: l.out_at, kind: 'out', l });
      }
      ev.sort((a, b) => (a.t < b.t ? 1 : -1));
      const since = new Date(Date.now() - 2 * 864e5).toISOString().replace('T', ' ').slice(0, 19);
      const list = ev.filter((e) => e.t >= since).slice(0, 60);
      box.innerHTML = list.length ? list.map((e) => `<div class="s-item"><span class="chip ${e.kind === 'out' ? 'orange' : 'green'}">${e.kind === 'out' ? '대여' : '반납'}</span><div class="s-main"><b>${h(e.l.student_name || '')}</b> · ${h(e.l.title)}<div class="small muted">${prettyTime(e.t)}${libVia(e.kind === 'out' ? e.l.out_via : e.l.in_via)} · ${h((e.kind === 'out' ? e.l.out_by_name : e.l.in_by_name) || '')}</div></div>
        <button type="button" class="btn sm" data-lundo="${e.kind}:${e.l.id}" title="잘못 찍었으면 취소">취소</button></div>`).join('') : '<div class="empty">아직 기록이 없어요</div>';
      $$('[data-lundo]', box).forEach((b) => (b.onclick = async () => {
        const [k, id] = b.dataset.lundo.split(':');
        if (!confirm(k === 'out' ? '이 대여 기록을 지울까요? (잘못 찍었을 때)' : '반납을 취소할까요? (다시 빌려 간 상태가 돼요)')) return;
        try { await api(k === 'out' ? 'DELETE' : 'POST', k === 'out' ? `/api/library/loans/${id}` : `/api/library/loans/${id}/undo-return`); toast('취소했어요'); refresh(); } catch (e) { toast(e.message); }
      }));
    }
    const pick = async (id) => {
      st.sid = id; $('#lbStuQ', el).value = ''; $('#lbStuList', el).innerHTML = '';
      drawSel();
      if (st.pending) { const c = st.pending; st.pending = null; await doScan(c); }
      scan.focus();
    };
    async function doScan(code) {
      code = String(code || '').trim();
      if (!code) return;
      try {
        const r = await api('POST', '/api/library/scan', { code, student_id: st.sid, mode: st.mode });
        if (r.action === 'student') {
          BC().beep(true);
          const s = stuOf(r.student.id);
          if (!s) return show('err', `🎒 ${h(r.student.name)} 학생은 재원생이 아니에요 (${h(r.student.status)})`);
          show('ok', `🎒 <b>${h(r.student.name)}</b> 학생을 골랐어요. 이제 책 바코드를 찍어 주세요`);
          return pick(s.id);
        }
        if (r.action === 'need_student') {
          BC().beep(false); st.pending = code;
          show('warn', `📕 「<b>${h(r.book.title)}</b>」 — 누가 빌려 가나요? <b>학생 카드를 찍거나 이름을 골라 주세요.</b> 고르면 바로 빌려줘요`);
          $('#lbStuQ', el).focus(); return;
        }
        if (r.action === 'same') { BC().beep(false); return show('warn', `「${h(r.book.title)}」은(는) 방금 ${h(r.student.name)} 학생에게 빌려줬어요 (두 번 찍혔어요). 반납하려면 위에서 <b>📗 반납만</b>을 누르고 찍어 주세요`); }
        BC().beep(true);
        if (r.action === 'lent') show('out', `📕 <b>대여</b> 「<b>${h(r.book.title)}</b>」 → ${h(r.student.name)} <span class="small">· ${prettyDate(r.due_date)}까지</span>${r.read_before ? `<div class="small">🔁 전에도 ${r.read_before}번 빌려 읽은 책이에요</div>` : ''}${r.over_max ? `<div class="small">⚠️ 지금 ${r.holding}권 빌렸어요 (규칙 ${r.max}권)</div>` : ''}`);
        if (r.action === 'returned') show('in', `📗 <b>반납</b> 「<b>${h(r.book.title)}</b>」 ← ${h(r.student.name)}${r.late_days ? ` <span class="chip red">${r.late_days}일 늦음</span>` : ''}`);
        refresh();
      } catch (e) { BC().beep(false); show('err', `😥 ${h(e.message)}`); }
    }
    $('#lbF', el).onsubmit = (e) => { e.preventDefault(); const v = scan.value; scan.value = ''; doScan(v); scan.focus(); };
    $('#lbCam', el).onclick = () => BC().camera({ title: '📷 학생 카드·책 바코드 찍기', hint: '찍을 때마다 바로 처리돼요. 다 하면 [닫기]', continuous: true, onCode: (c) => doScan(c) });
    $$('[data-lmode]', el).forEach((b) => (b.onclick = () => { st.mode = b.dataset.lmode; libDesk(el, d); }));
    const q = $('#lbStuQ', el);
    q.oninput = () => {
      const t = q.value.trim();
      const list = t ? d.students.filter((s) => s.name.includes(t)).slice(0, 8) : [];
      $('#lbStuList', el).innerHTML = list.map((s) => `<button type="button" class="btn sm" data-lpick="${s.id}">${h(s.name)} <span class="small muted">${h(s.grade || '')}</span>${s.holding ? ` <span class="chip orange" style="padding:0 6px">${s.holding}권</span>` : ''}</button>`).join('') || (t ? '<span class="small muted">찾는 학생이 없어요</span>' : '');
      $$('[data-lpick]', el).forEach((b) => (b.onclick = () => pick(Number(b.dataset.lpick))));
    };
    q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); const b = $('[data-lpick]', el); if (b) b.click(); else if (/^\d{6,}$/.test(q.value.trim())) { const v = q.value; q.value = ''; doScan(v); } } };
    // 다른 곳을 누른 상태에서 스캐너로 찍어도 바코드 칸으로 들어가게
    const onKey = (e) => {
      if (!document.body.contains(scan)) return document.removeEventListener('keydown', onKey);
      const a = document.activeElement;
      if (/^\d$/.test(e.key) && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !$('.modal-back')) scan.focus();
    };
    document.addEventListener('keydown', onKey);
    drawSel(); drawRecent();
    setTimeout(() => scan.focus(), 50);
  }

  // 📤 빌려 간 책
  function libOut(el, d) {
    const only = state.libLateOnly;
    const list = d.out.filter((l) => !only || (l.due_date && l.due_date < d.today)).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
    el.innerHTML = `<div class="card"><div class="row"><label class="inline-check"><input type="checkbox" id="loLate" ${only ? 'checked' : ''}> 연체만 보기</label><span class="space"></span><span class="small muted">${list.length}권</span></div>
      ${list.length ? `<div class="table-wrap mt-s"><table class="list"><thead><tr><th>학생</th><th>책</th><th>바코드</th><th>빌린 날</th><th>반납 예정</th><th></th></tr></thead><tbody>${list.map((l) => `<tr>
        <td style="white-space:nowrap"><a href="#" data-lhist="${l.student_id}"><b>${h(l.student_name || '')}</b></a> <span class="small muted">${h(l.grade || '')}</span></td><td>${libBookName(l)}</td><td class="small muted">${h(l.code)}</td>
        <td style="white-space:nowrap">${prettyTime(l.out_at)}${libVia(l.out_via)}</td><td style="white-space:nowrap">${prettyDate(l.due_date)} ${libDue(l, d.today)}</td>
        <td style="white-space:nowrap;text-align:right"><button class="btn sm" data-lext="${l.id}" data-due="${h(l.due_date || '')}">연장</button> <button class="btn sm primary" data-lret="${l.id}">반납</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">빌려 간 책이 없어요 👏</div>'}</div>`;
    $('#loLate', el).onchange = (e) => { state.libLateOnly = e.target.checked; libOut(el, d); };
    $$('[data-lhist]', el).forEach((a) => (a.onclick = (e) => { e.preventDefault(); libStudentModal(Number(a.dataset.lhist)); }));
    $$('[data-lret]', el).forEach((b) => (b.onclick = async () => { try { await api('POST', `/api/library/loans/${b.dataset.lret}/return`); toast('반납했어요'); router(); } catch (e) { toast(e.message); } }));
    $$('[data-lext]', el).forEach((b) => (b.onclick = () => {
      const base = b.dataset.due && b.dataset.due > d.today ? b.dataset.due : d.today;
      const nd = new Date(base + 'T00:00:00'); nd.setDate(nd.getDate() + 7);
      const def = `${nd.getFullYear()}-${String(nd.getMonth() + 1).padStart(2, '0')}-${String(nd.getDate()).padStart(2, '0')}`;
      modal({ title: '반납 날짜 바꾸기', body: `<label class="field"><span>언제까지</span><input type="date" name="due_date" value="${def}"></label>`, onSubmit: async (v) => { await api('PATCH', `/api/library/loans/${b.dataset.lext}`, v); toast('바꿨어요'); router(); } });
    }));
  }

  // 📚 책 목록 · 스티커
  async function libBooks(el, canEdit) {
    const d = await api('GET', '/api/library/books');
    const f = (state.libBookF = state.libBookF || { q: '', level: '' });
    if (!f.sort) try { f.sort = localStorage.getItem('libSort') || 'num'; } catch { f.sort = 'num'; }
    const levels = [...new Set(d.books.map((b) => b.level).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'ko', { numeric: true }));
    const picked = (state.libPicked = state.libPicked || new Set());
    const draw = () => {
      const t = f.q.trim().toLowerCase();
      const list = d.books.filter((b) => (!f.level || b.level === f.level) && (!t || `${b.title} ${b.series || ''} ${b.copies.map((c) => c.code).join(' ')}`.toLowerCase().includes(t)));
      // 정렬: 번호순 = 책 이름 옆 (00001) 번호, 없으면 첫 바코드 번호
      const numOf = (b) => { const m = String(b.title || '').match(/\((\d{1,7})\)/) || String(b.title || '').match(/^\s*(\d{1,7})\b/); return m ? Number(m[1]) : 1e9 + Number((b.copies[0] || {}).code || 0); };
      const ko = (a, b) => String(a || '').localeCompare(String(b || ''), 'ko', { numeric: true });
      const SORTS = { num: (a, b) => numOf(a) - numOf(b) || ko(a.title, b.title), series: (a, b) => (!a.series - !b.series) || ko(a.series, b.series) || numOf(a) - numOf(b) || ko(a.title, b.title), level: (a, b) => ko(a.level, b.level) || ko(a.series, b.series) || ko(a.title, b.title), title: (a, b) => ko(a.title, b.title) };
      list.sort(SORTS[f.sort] || SORTS.num);
      d.books.sort(SORTS[f.sort] || SORTS.num); // 스티커도 이 순서로 뽑혀요
      const COPY_CLS = { 분실: 'red', 파손: 'orange', 폐기: '' };
      $('#lbList', el).innerHTML = list.length ? `<div class="table-wrap"><table class="list"><thead><tr><th><input type="checkbox" id="lbAllChk" title="모두 고르기" ${list.every((b) => picked.has(b.id)) ? 'checked' : ''}></th><th>레벨</th><th>책 이름</th><th>권 (바코드)</th><th>빌려 감</th><th>누적</th>${canEdit ? '<th></th>' : ''}</tr></thead><tbody>${list.map((b, bi) => {
        const grp = f.sort === 'series' && (bi === 0 || (list[bi - 1].series || '') !== (b.series || '')) ? `<tr class="lib-grp"><td colspan="9">📚 ${h(b.series || '시리즈 없음')} <span class="small muted">${list.filter((x) => (x.series || '') === (b.series || '')).length}종</span></td></tr>` : '';
        
        const live = b.copies.filter((c) => c.status !== '폐기'), outN = b.copies.filter((c) => c.loan_id).length;
        return grp + `<tr><td><input type="checkbox" data-lbpick="${b.id}" ${picked.has(b.id) ? 'checked' : ''}></td><td>${h(b.level || '')}</td>
          <td><b>${h(b.title)}</b>${b.series ? `<div class="small muted">${h(b.series)}</div>` : ''}${b.isbn ? `<div class="small muted">ISBN ${h(b.isbn)}</div>` : ''}</td>
          <td><div class="lib-copies">${b.copies.filter((c) => c.status !== '폐기').map((c) => `<button type="button" class="chip ${c.loan_id ? 'orange' : COPY_CLS[c.status] ?? 'green'}" data-lbcopy="${c.id}" title="${c.loan_id ? h(c.student_name + ' · ' + c.due_date + '까지') : h(c.status)}">${h(c.code)}${c.loan_id ? ` · ${h(c.student_name || '')}` : c.status !== '정상' ? ` · ${h(c.status)}` : ''}</button>`).join('')}</div></td>
          <td>${outN}/${live.length}</td><td>${b.loans_n}</td>
          ${canEdit ? `<td style="white-space:nowrap;text-align:right"><button class="btn sm" data-lbadd="${b.id}">＋권</button> <button class="btn sm" data-lbedit="${b.id}">고치기</button> <button class="btn sm danger-ghost" data-lbdel="${b.id}">✕</button></td>` : ''}</tr>`;
      }).join('')}</tbody></table></div>` : `<div class="empty">${d.books.length ? '찾는 책이 없어요' : '아직 책이 없어요. [＋ 책 넣기]나 엑셀로 넣어 주세요'}</div>`;
      $('#lbPickN', el).textContent = picked.size ? `${picked.size}종 고름` : '';
      $$('[data-lbpick]', el).forEach((c) => (c.onchange = () => { c.checked ? picked.add(Number(c.dataset.lbpick)) : picked.delete(Number(c.dataset.lbpick)); $('#lbPickN', el).textContent = picked.size ? `${picked.size}종 고름` : ''; }));
      const all = $('#lbAllChk', el);
      if (all) all.onchange = () => { list.forEach((b) => (all.checked ? picked.add(b.id) : picked.delete(b.id))); draw(); };
      $$('[data-lbcopy]', el).forEach((b) => (b.onclick = () => copyModal(Number(b.dataset.lbcopy))));
      $$('[data-lbadd]', el).forEach((b) => (b.onclick = () => modal({ title: '＋ 권 추가', body: '<label class="field"><span>몇 권 더?</span><input type="number" name="n" value="1" min="1" max="50"></label><label class="inline-check"><input type="checkbox" name="print" checked> 새 권 스티커 바로 인쇄</label>', onSubmit: async (v) => { const r = await api('POST', `/api/library/books/${b.dataset.lbadd}/copies`, { n: v.n }); toast(`${r.added.length}권 추가했어요`); const bk = d.books.find((x) => x.id === Number(b.dataset.lbadd)); if (v.print) libPrintModal(r.added.map((c) => libCopyItem(bk, c))); reload(); } })));
      $$('[data-lbedit]', el).forEach((b) => (b.onclick = () => bookModal(d.books.find((x) => x.id === Number(b.dataset.lbedit)))));
      $$('[data-lbdel]', el).forEach((b) => (b.onclick = async () => { const bk = d.books.find((x) => x.id === Number(b.dataset.lbdel)); if (!confirm(`「${bk.title}」을(를) 목록에서 지울까요?\n학생들이 빌렸던 기록은 남아요.`)) return; try { await api('DELETE', `/api/library/books/${bk.id}`); picked.delete(bk.id); toast('지웠어요'); reload(); } catch (e) { toast(e.message); } }));
    };
    const reload = () => libBooks(el, canEdit);
    function bookModal(b) {
      modal({
        title: b ? '책 고치기' : '＋ 책 넣기',
        body: `<label class="field"><span>책 이름 *</span><input type="text" name="title" value="${h(b ? b.title : '')}" required placeholder="예: The Gingerbread Man"></label>
          <div class="grid g2"><label class="field"><span>레벨</span><input type="text" name="level" value="${h(b ? b.level || '' : '')}" placeholder="예: 1, 2, AR 1.5" list="lbLv"><datalist id="lbLv">${levels.map((l) => `<option value="${h(l)}">`).join('')}</datalist></label>
          <label class="field"><span>시리즈</span><input type="text" name="series" value="${h(b ? b.series || '' : '')}" placeholder="예: Read It Yourself"></label></div>
          <div class="grid g2">${b ? '' : '<label class="field"><span>몇 권 있나요?</span><input type="number" name="copies" value="1" min="1" max="50"></label>'}
          <label class="field"><span>ISBN <span class="small muted">(선택 · 책 뒤 바코드 13자리)</span></span><input type="text" name="isbn" inputmode="numeric" value="${h(b ? b.isbn || '' : '')}"></label></div>
          <label class="field"><span>메모</span><input type="text" name="memo" value="${h(b ? b.memo || '' : '')}"></label>
          ${b ? '' : '<label class="inline-check"><input type="checkbox" name="print" checked> 넣고 나서 스티커 바로 인쇄</label>'}`,
        onSubmit: async (v) => {
          if (b) { await api('PUT', `/api/library/books/${b.id}`, v); toast('저장했어요'); return reload(); }
          const r = await api('POST', '/api/library/books', v);
          toast('넣었어요');
          if (v.print) { const nd = await api('GET', '/api/library/books'); const bk = nd.books.find((x) => x.id === r.id); if (bk) libPrintModal(bk.copies.map((c) => libCopyItem(bk, c))); }
          reload();
        },
      });
    }
    async function copyModal(cid) {
      const b = d.books.find((x) => x.copies.some((c) => c.id === cid)), c = b.copies.find((x) => x.id === cid);
      modal({
        title: `${b.title} · ${c.code}`,
        body: `<div class="lib-bc-view">${BC().svg(c.code, { height: 36 })}</div>
          ${c.loan_id ? `<div class="banner info">📖 <b>${h(c.student_name)}</b> 학생이 빌려 갔어요 · ${prettyDate(c.due_date)}까지</div>` : ''}
          ${canEdit ? `<label class="field"><span>상태</span><select name="status">${['정상', '분실', '파손', '폐기'].map((s) => `<option ${s === c.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          <label class="field"><span>메모</span><input type="text" name="memo" value="${h(c.memo || '')}" placeholder="예: 표지 찢어짐"></label>` : ''}`,
        foot: `<button type="button" class="btn" id="cpPrint">🏷 이 권 스티커 다시 인쇄</button>${canEdit ? '<button type="button" class="btn danger-ghost" id="cpDel">이 권 지우기</button>' : ''}`,
        onSubmit: canEdit ? async (v) => { await api('PATCH', `/api/library/copies/${cid}`, v); toast('저장했어요'); reload(); } : null,
        onOpen: (form, close) => {
          $('#cpPrint', form).onclick = () => { close(); libPrintModal([libCopyItem(b, c)]); };
          const del = $('#cpDel', form);
          if (del) del.onclick = async () => { if (!confirm(`${c.code} 한 권을 지울까요?`)) return; try { const r = await api('DELETE', `/api/library/copies/${cid}`); toast(r.kept ? '빌린 기록이 있어서 "폐기"로 바꿨어요' : '지웠어요'); close(); reload(); } catch (e) { toast(e.message); } };
        },
      });
    }
    el.innerHTML = `<div class="card">
        <div class="row lib-bar" style="gap:6px"><input type="text" id="lbQ" placeholder="🔍 책 이름·바코드 찾기" value="${h(f.q)}" style="max-width:220px"><select id="lbLvF"><option value="">레벨 전체</option>${levels.map((l) => `<option ${l === f.level ? 'selected' : ''}>${h(l)}</option>`).join('')}</select><select id="lbSort" title="정렬">${[['num', '번호순'], ['series', '시리즈별'], ['level', '레벨순'], ['title', '제목 가나다순']].map(([k, n]) => `<option value="${k}" ${(f.sort || 'num') === k ? 'selected' : ''}>↕ ${n}</option>`).join('')}</select><span class="space"></span>
          <span class="small muted" id="lbPickN"></span><button class="btn" id="lbPrint">🏷 고른 책 스티커 인쇄</button>
          ${canEdit ? '<button class="btn" id="lbTpl">⬇ 엑셀 양식</button><label class="btn">⬆ 엑셀로 넣기<input type="file" id="lbFile" accept=".xlsx,.csv" hidden></label><button class="btn primary" id="lbNew">＋ 책 넣기</button>' : ''}</div>
        <div id="lbList" class="mt"></div></div>
      <div class="small muted mt-s">초록 = 빌려줄 수 있음 · 주황 = 빌려 감 · 빨강 = 분실. 바코드 번호를 누르면 상태를 바꾸거나 스티커를 다시 뽑을 수 있어요.</div>`;
    $('#lbQ', el).oninput = (e) => { f.q = e.target.value; draw(); };
    $('#lbLvF', el).onchange = (e) => { f.level = e.target.value; draw(); };
    $('#lbSort', el).onchange = (e) => { f.sort = e.target.value; try { localStorage.setItem('libSort', f.sort); } catch {} draw(); };
    $('#lbPrint', el).onclick = () => {
      const items = [];
      for (const b of d.books) if (picked.has(b.id)) for (const c of b.copies) if (c.status === '정상') items.push(libCopyItem(b, c));
      if (!items.length) return toast('왼쪽 칸에서 인쇄할 책을 골라 주세요');
      libPrintModal(items);
    };
    if (canEdit) {
      $('#lbNew', el).onclick = () => bookModal(null);
      $('#lbTpl', el).onclick = () => downloadXlsx('도서대여_책목록_양식.xlsx', [{ name: '책 목록', rows: [['책 이름', '레벨', '시리즈', '권수', 'ISBN(선택)'], ...(d.books.length ? d.books.map((b) => [b.title, b.level || '', b.series || '', b.copies.filter((c) => c.status !== '폐기').length, b.isbn || '']) : [['(예) The Gingerbread Man', '1', 'Read It Yourself', 2, '']])] }]);
      $('#lbFile', el).onchange = async (e) => {
        const file = e.target.files[0]; if (!file) return;
        try {
          const grid = /\.csv$/i.test(file.name) ? (await file.text()).replace(/^﻿/, '').split(/\r?\n/).map((l) => l.split(',')) : await readXlsx(file);
          const rows = grid.slice(1).filter((r) => r && String(r[0] || '').trim() && !/^\(예\)/.test(String(r[0]))).map((r) => ({ title: String(r[0]).trim(), level: String(r[1] ?? '').trim(), series: String(r[2] ?? '').trim(), copies: Number(String(r[3] ?? '').replace(/\D/g, '')) || 1, isbn: String(r[4] ?? '').trim() }));
          if (!rows.length) return toast('넣을 책이 없어요. 양식 2번째 줄부터 적어 주세요');
          let added = 0, copies = 0, same = 0; const errors = [];
          for (let i = 0; i < rows.length; i += 100) {
            toast(`올리는 중… ${Math.min(i + 100, rows.length)}/${rows.length}`);
            const r = await api('POST', '/api/library/books/import', { rows: rows.slice(i, i + 100) });
            added += r.added; copies += r.copies; same += r.same; errors.push(...r.errors.map((x) => x.replace(/^(\d+)번째/, (_, n) => `${Number(n) + i}번째`)));
          }
          toast(`새 책 ${added}종 · 새 바코드 ${copies}권${same ? ` · 이미 있음 ${same}종` : ''}`);
          if (errors.length) alert(`못 넣은 줄이 있어요:\n${errors.slice(0, 20).join('\n')}`);
          reload();
        } catch (err) { toast(err.message); }
        e.target.value = '';
      };
    }
    draw();
  }

  // 🎒 학생별 독서 기록 · 학생 카드
  function libStudents(el, d) {
    const picked = new Set();
    const f = (state.libStuF = state.libStuF || { q: '', sort: 'name' });
    const draw = () => {
      const t = f.q.trim();
      let list = d.students.filter((s) => !t || s.name.includes(t) || String(s.grade || '').includes(t) || String(s.school || '').includes(t));
      if (f.sort === 'read') list = [...list].sort((a, b) => b.read_n - a.read_n || a.name.localeCompare(b.name, 'ko'));
      if (f.sort === 'recent') list = [...list].sort((a, b) => String(b.last_out || '').localeCompare(String(a.last_out || '')));
      $('#lsList', el).innerHTML = list.length ? `<div class="table-wrap"><table class="list"><thead><tr><th><input type="checkbox" id="lsAll" ${list.every((x) => picked.has(x.id)) ? 'checked' : ''}></th><th>이름</th><th>학교·학년</th><th>지금 빌림</th><th>읽은 책</th><th>최근 대여</th><th></th></tr></thead><tbody>${list.map((s) => `<tr>
        <td><input type="checkbox" data-lspick="${s.id}" ${picked.has(s.id) ? 'checked' : ''}></td><td><b>${h(s.name)}</b></td><td class="small">${h(s.school || '')} ${h(s.grade || '')}</td>
        <td>${s.holding ? `<span class="chip orange">${s.holding}권</span>` : '<span class="muted">-</span>'}</td><td><b>${s.read_n}</b>권</td><td class="small">${s.last_out ? prettyTime(s.last_out) : '-'}</td>
        <td style="white-space:nowrap;text-align:right"><button class="btn sm" data-lshist="${s.id}">📖 기록</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">학생이 없어요</div>';
      $$('[data-lspick]', el).forEach((c) => (c.onchange = () => (c.checked ? picked.add(Number(c.dataset.lspick)) : picked.delete(Number(c.dataset.lspick)))));
      $('#lsAll', el) && ($('#lsAll', el).onchange = (e) => { list.forEach((s) => (e.target.checked ? picked.add(s.id) : picked.delete(s.id))); draw(); });
      $$('[data-lshist]', el).forEach((b) => (b.onclick = () => libStudentModal(Number(b.dataset.lshist))));
    };
    el.innerHTML = `<div class="card"><div class="row lib-bar" style="gap:6px"><input type="text" id="lsQ" placeholder="🔍 이름·학교·학년" value="${h(f.q)}" style="max-width:200px">
        <select id="lsSort"><option value="name">이름순</option><option value="read" ${f.sort === 'read' ? 'selected' : ''}>많이 읽은 순</option><option value="recent" ${f.sort === 'recent' ? 'selected' : ''}>최근 빌린 순</option></select>
        <span class="space"></span><button class="btn" id="lsCard">🪪 고른 학생 도서 카드 인쇄</button></div>
      <div id="lsList" class="mt"></div></div>
      <div class="small muted mt-s">🪪 도서 카드: 학생마다 바코드 카드를 뽑아 두면, 카드 찍기 → 책 찍기로 바로 빌려줄 수 있어요. 읽은 책 = 빌려 가서 반납까지 한 책(같은 책은 1권으로 셈).</div>`;
    $('#lsQ', el).oninput = (e) => { f.q = e.target.value; draw(); };
    $('#lsSort', el).onchange = (e) => { f.sort = e.target.value; draw(); };
    $('#lsCard', el).onclick = () => libPrintModal(d.students.filter((s) => picked.has(s.id)).map(libStudentItem), { kind: 'student' });
    draw();
  }

  const PAGES = {
    '': { render: pageDashboard },
    attendance: { render: pageAttendance },
    feedback: { render: pageFeedback },
    risks: { render: pageRisks },
    messages: { render: pageMessages },
    consultations: { render: pageConsultations },
    students: { render: pageStudents },
    courses: { render: pageCourses, allow: () => isOwner() || isManager() },
    periods: { render: pagePeriods, owner: true },
    teachers: { render: pageTeachers, owner: true },
    settings: { render: pageSettings, owner: true },
    tuition: { render: pageTuition, owner: true },
    payimport: { render: pagePayImport, owner: true },
    receipts: { render: pageReceipts, owner: true },
    bills: { render: pageBills, owner: true },
    finance: { render: pageFinance, owner: true },
    timetable: { render: pageTimetable, owner: true },
    schools: { render: pageSchools },
    makeup: { render: pageMakeup, allow: () => !isManager() },
    online: { render: pageOnline, allow: () => !isManager() },
    hwphotos: { render: pageHwPhotos, allow: () => !isManager() },
    riy: { render: pageRiy, owner: true },
    reports: { render: pageReports, owner: true },
    work: { render: pageWork, owner: true },
    books: { render: pageBooks },
    logs: { render: pageLogs },
    word: { render: pageWord },
    wordrank: { render: pageWordRank },
    exams: { render: pageExams },
    analysis: { render: pageAnalysis },
    progress: { render: pageProgress },
    library: { render: pageLibrary },
    me: { render: pageMe },
  };

  // ───────── 시작 ─────────
  async function start() {
    try {
      const me = await api('GET', '/api/me');
      if (me.user.role === 'student') { location.replace('/study'); return; }
      const st = await api('GET', '/api/settings');
      state.me = me.user;
      state.academy = st.academy_name || '학원';
      document.title = SCORE ? `${state.academy} 채점` : '새솔 ALL IN ONE';
      renderShell();
      router();
    } catch {
      if (!state.me) showLogin();
    }
  }
  window.addEventListener('hashchange', router);
  start();
})();
