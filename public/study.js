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
// 새솔 학생 숙제 앱 — 안 끝난 숙제와 재시험 일정을 한 화면에서 봐요.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = $('#app');
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const pd = (d) => { if (!d) return ''; const x = new Date(d.slice(0, 10) + 'T00:00:00'); return `${x.getMonth() + 1}월 ${x.getDate()}일(${WD[x.getDay()]})`; };
  const rt = (at) => { if (!at) return ''; const [d, t] = at.split(' '); if (!t) return `${pd(d)} · 시간은 메모를 봐요`; const [hh, mm] = t.split(':').map(Number); return `${pd(d)} ${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}시${mm ? ` ${mm}분` : ''}`; };
  const toast = (m) => { const d = document.createElement('div'); d.textContent = m; $('#toast').appendChild(d); setTimeout(() => d.remove(), 2400); };
  async function api(method, path, body) {
    const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    let d = {}; try { d = await res.json(); } catch {}
    if (res.status === 401 && path !== '/api/student/login' && path !== '/api/student/password') { login(); throw new Error(d.error || '로그인이 필요해요'); }
    if (!res.ok) throw new Error(d.error || '오류가 났어요');
    return d;
  }
  function login(msg) {
    app.innerHTML = `<div class="study-wrap"><div class="card study-login">
      <img src="/icons/study-192.png?v=2" alt="" width="72" height="72" style="border-radius:18px">
      <h1>새솔 노트</h1><p class="small muted">선생님께 받은 아이디와 비밀번호를 넣어 주세요.<br>한 번만 들어오면 다음부터는 바로 열려요.</p>
      <form id="lf"><label class="field"><span>아이디</span><input type="text" name="login_id" autocapitalize="off" autocomplete="username" required></label>
        <label class="field"><span>비밀번호</span><input name="password" type="password" autocomplete="current-password" required></label>
        <div class="err">${h(msg || '')}</div><button class="btn primary big">들어가기</button></form></div></div>`;
    $('#lf').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('POST', '/api/student/login', Object.fromEntries(new FormData(e.target))); home(); }
      catch (err) { $('.err').textContent = err.message; }
    };
  }
  // LEDDI 숙제 한 줄 (Read It Yourself면 버튼 + 녹음하기)
  const mmss = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  // 피드백 속 링크는 눌러서 바로 열려요
  const lk = (t) => h(t).replace(/https?:\/\/[^\s<>"']+/g, (u) => `<a href="${u}" target="_blank" rel="noopener" class="fb-link">${u}</a>`);
  function onlineItem(t, d) {
    const r = t.riy;
    const state = t.status === '△' ? ' · 조금 덜 했어요' : t.status === '×' ? ' · 아직 안 했어요' : '';
    const when = t.due_date ? `${t.overdue ? '마감 지남 ' : '마감 '}${pd(t.due_date)}` : '';
    const fb = t.check_memo ? `<div class="hwmemo-s">💬 ${lk(t.check_memo)}</div>` : '';
    if (!r) return `<div class="s-item ${t.overdue ? 'bad' : ''}"><div class="s-main"><b>${h(t.title)}</b><div class="small muted">${pd(t.assigned_date)} 과제${state}${when ? ` · ${when}` : ''}</div>${fb}${hwPhotoBox(t.sub)}${aiBox(t, d)}</div>${hwPhotoBtn(t.ref)}</div>`;
    const btn = (u, label) => (u ? `<a class="riy-btn" href="${h(u)}" target="_blank" rel="noopener">${label}</a>` : '');
    const cover = r.cover_v ? `<img class="riy-cover" src="/api/riy-covers/${r.id}?v=${r.cover_v}" alt="" style="width:76px">` : '';
    return `<div class="riy ${t.overdue && !t.recording ? 'bad' : ''}" data-task="${t.id}">
      <div class="riy-body">${cover}<div>
      <div class="riy-top"><span class="riy-lv">Level ${r.level}</span><span class="s-when">${when}</span></div>
      <b class="riy-title">${h(r.title)}</b>
      <div class="small muted">Read It Yourself 주간 숙제${state}${t.memo ? ` · ${h(t.memo)}` : ''}</div>${fb}</div></div>
      <div class="riy-btns">${btn(r.anim_url, '🎬 애니메이션 보기')}${btn(r.audio_url, '🎧 음원 듣기')}${btn(r.vocab_url, '📖 어휘 보기')}
        <button class="riy-btn rec" data-rec="${t.id}" ${d.rec_ready ? '' : 'disabled'}>🎙 ${t.recording ? '다시 녹음하기' : '녹음하기'}</button></div>
      ${t.recording ? `<div class="riy-done">✅ 제출했어요 · ${h(new Date(Date.parse(t.recording.created_at.replace(' ', 'T') + 'Z') + 9 * 3600e3).toISOString().slice(5, 16).replace('-', '/').replace('T', ' '))}${t.recording.seconds ? ` · ${mmss(t.recording.seconds)}` : ''} <audio controls preload="none" src="/api/student/recordings/${t.recording.id}/audio"></audio></div>` : d.rec_ready ? '' : '<div class="small muted">녹음은 곧 열려요</div>'}
    </div>`;
  }
  // 🤖 AI 채점: 사진을 내고 '채점 받기'를 누르면 틀린 번호를 알려 줘요 (정답은 안 알려 줘요)
  const AI_TRIES = 3;
  function aiBox(t, d) {
    if (!t.ai_on || !d.ai_ready) return '';
    const sub = t.sub, left = AI_TRIES - ((sub && sub.ai_tries) || 0);
    if (!sub || !sub.photos.length) return '<div class="ai-box muted small">🤖 숙제 사진을 내면 바로 채점 받을 수 있어요</div>';
    const btn = (label) => (left > 0 ? `<button type="button" class="btn sm primary" data-aigo="${h(t.ref)}">${label} <span class="small">(${left}번 남음)</span></button>` : '<span class="small muted">채점 받기를 다 썼어요 · 선생님이 확인해 주실 거예요</span>');
    const a = sub.ai;
    if (!a) return `<div class="ai-box">${btn('🤖 채점 받기')}</div>`;
    if (a.unreadable) return `<div class="ai-box warn">😥 사진을 알아보기 어려워요. 밝은 곳에서 숙제가 다 보이게 다시 찍어 올려 주세요.<div class="mt-s">${btn('🤖 다시 채점 받기')}</div></div>`;
    const all = a.correct === a.total;
    return `<div class="ai-box ${all ? 'good' : 'warn'}"><div><b>🤖 ${all ? '다 맞았어요! 🎉' : `${a.total}문제 중 ${a.correct}개 맞았어요`}</b></div>
      ${a.wrong.length ? `<div>❌ 틀린 문제: <b>${a.wrong.map(h).join(', ')}</b>번</div>` : ''}${a.unclear.length ? `<div class="small">❔ 글씨를 못 읽은 문제: ${a.unclear.map(h).join(', ')}번</div>` : ''}
      ${a.note ? `<div class="small mt-s">${h(a.note)}</div>` : ''}
      ${all ? '<div class="small muted mt-s">선생님이 확인하면 숙제가 끝나요</div>' : `<div class="small muted mt-s">틀린 문제를 다시 풀고, 고친 사진을 새로 올린 다음 다시 채점 받아요</div><div class="mt-s">${btn('🤖 다시 채점 받기')}</div>`}</div>`;
  }
  // 녹음기: 녹음 → 들어 보기 → 제출
  function recorder(task) {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal rec-modal"><div class="modal-head"><h3>🎙 리딩 녹음</h3><button class="btn sm" data-x>닫기</button></div>
      <div class="small muted">${h(task.riy.title)} · 책을 펴고 또박또박 읽어 주세요</div>
      <div class="rec-time" id="rt">0:00</div>
      <div class="rec-ctl"><button class="btn primary big" id="rgo">● 녹음 시작</button></div>
      <div id="rprev"></div><div class="err" id="rerr"></div></div>`;
    document.body.appendChild(back);
    let mr = null, chunks = [], timer = null, secs = 0, blob = null, stream = null;
    const stop = () => { clearInterval(timer); if (mr && mr.state !== 'inactive') mr.stop(); if (stream) stream.getTracks().forEach((t) => t.stop()); };
    const close = () => { stop(); back.remove(); };
    $('[data-x]', back).onclick = close;
    const go = $('#rgo', back);
    const pick = () => ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
    go.onclick = async () => {
      if (mr && mr.state === 'recording') { stop(); return; }
      $('#rerr', back).textContent = ''; $('#rprev', back).innerHTML = ''; blob = null;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
      catch { $('#rerr', back).textContent = '마이크를 쓸 수 없어요. 휴대폰 설정에서 이 앱(브라우저)의 마이크를 허용해 주세요.'; return; }
      const type = pick();
      mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48000 } : undefined);
      chunks = []; secs = 0;
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = () => {
        blob = new Blob(chunks, { type: (mr.mimeType || type || 'audio/webm').split(';')[0] });
        go.textContent = '● 다시 녹음'; go.classList.remove('stop');
        $('#rprev', back).innerHTML = `<audio controls src="${URL.createObjectURL(blob)}"></audio><button class="btn primary big" id="rsend">📤 제출하기</button>`;
        $('#rsend', back).onclick = async () => {
          const b = $('#rsend', back); b.disabled = true; b.textContent = '보내는 중…';
          try {
            const res = await fetch(`/api/student/recordings?task_id=${task.id}&seconds=${secs}`, { method: 'POST', headers: { 'content-type': blob.type || 'audio/webm' }, body: blob, credentials: 'same-origin' });
            const j = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(j.error || '보내지 못했어요');
            toast('제출했어요! 선생님이 들어 볼게요 👏'); close(); home();
          } catch (e) { $('#rerr', back).textContent = e.message; b.disabled = false; b.textContent = '📤 다시 제출하기'; }
        };
      };
      mr.start(1000);
      go.textContent = '■ 녹음 멈추기'; go.classList.add('stop');
      timer = setInterval(() => { secs++; $('#rt', back).textContent = mmss(secs); if (secs >= 900) stop(); }, 1000);
    };
  }
  // 📸 숙제 사진: 폰 사진을 1600px 정도로 줄여서 보내요 (데이터 아끼기)
  function shrinkPhoto(file) {
    return new Promise((res, rej) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? res(b) : rej(new Error('사진을 읽지 못했어요'))), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진 파일이 아니에요')); };
      img.src = url;
    });
  }
  async function sendPhotos(ref, files, btn) {
    const list = [...files].slice(0, 8);
    if (!list.length) return;
    btn.disabled = true;
    let ok = 0;
    try {
      for (const f of list) {
        btn.textContent = `보내는 중 ${ok + 1}/${list.length}…`;
        const blob = await shrinkPhoto(f);
        const res = await fetch(`/api/student/hw-photos?ref=${encodeURIComponent(ref)}`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob, credentials: 'same-origin' });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || '보내지 못했어요');
        ok++;
      }
      toast(`사진 ${ok}장을 냈어요! 선생님이 확인해 줄 거예요 👏`);
    } catch (e) { toast(ok ? `${ok}장 보냈어요 · ${e.message}` : e.message); }
    home();
  }
  const HW_MARK = { '○': ['다 했어요', 'ok'], '△': ['조금 덜 했어요', 'warn'], '×': ['안 했어요', 'bad'] };
  // 숙제 한 건마다: 📸 버튼 + 낸 사진
  // 📷 찍기 = 카메라가 바로 켜져요 · 🖼️ 첨부 = 앨범에서 골라요 (여러 장)
  const hwPhotoBtn = (ref) => (ref ? `<div class="hwp-btns"><label class="btn sm hwp-btn hwp-mini">📷 찍기<input type="file" accept="image/*" capture="environment" hidden data-hwpref="${h(ref)}"></label><label class="btn sm hwp-btn hwp-mini">🖼️ 첨부<input type="file" accept="image/*" multiple hidden data-hwpref="${h(ref)}"></label></div>` : '');
  let rotT = Date.now();
  // 옆으로 찍힌 사진을 오른쪽으로 90도 돌려요
  const rotateImgUrl = (url) => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight));
      const w = Math.round(im.naturalWidth * k), hh = Math.round(im.naturalHeight * k);
      const cv = document.createElement('canvas'); cv.width = hh; cv.height = w;
      const c = cv.getContext('2d'); c.translate(hh / 2, w / 2); c.rotate(Math.PI / 2); c.drawImage(im, -w / 2, -hh / 2, w, hh);
      res(cv.toDataURL('image/jpeg', 0.88));
    };
    im.onerror = () => rej(new Error('사진을 불러오지 못했어요'));
    im.src = url;
  });
  const hwPhotoBox = (sub) => {
    const ph = sub ? sub.photos : [];
    if (!ph.length) return '';
    return `<div class="hwp-box"><div class="hwp-thumbs">${ph.map((id) => `<span class="hwp-th"><img src="/api/student/hw-photos/${id}?t=${rotT}" data-zoom="${id}" alt="숙제 사진" loading="lazy"><button type="button" data-hwpdel="${id}" aria-label="사진 지우기">✕</button><button type="button" class="hwp-rot" data-hwprot="${id}" aria-label="사진 돌리기">↻</button></span>`).join('')}</div>
      <div class="small muted">📮 ${ph.length}장 냈어요 · 선생님 확인을 기다리는 중 · 옆으로 누웠으면 ↻를 눌러요</div></div>`;
  };

  // 📚 도서 대여: 내가 빌린 책 · 읽은 책 · 카메라로 빌리기/반납하기
  async function libBox(msg) {
    const box = $('#libBox');
    if (!box) return;
    let d;
    try { d = await api('GET', '/api/student/library'); } catch { return; }
    // 도서 대여는 LEDDI반 학생만 (빌린 책이 남아 있으면 반납할 수 있게 보여요)
    if (!d.member && !d.loans.some((l) => !l.in_at)) { box.innerHTML = ''; return; }
    const now = d.loans.filter((l) => !l.in_at), done = d.loans.filter((l) => l.in_at);
    const seen = new Set(), read = done.filter((l) => !seen.has(l.title + '|' + (l.level || '')) && seen.add(l.title + '|' + (l.level || '')));
    const kd = (t) => new Date(Date.parse(String(t).replace(' ', 'T') + 'Z') + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
    const lv = (l) => (l.level ? `<span class="chip">${h(l.level)}</span> ` : '');
    box.innerHTML = `<div class="card"><h2>📚 도서 대여 <span class="small muted">읽은 책 ${read.length}권</span></h2>
      ${msg ? `<div class="lib-res ${msg.cls}">${msg.html}</div>` : ''}
      ${now.map((l) => { const late = l.due_date < d.today; return `<div class="s-item ${late ? 'bad' : l.due_date === d.today ? 'warn' : ''}"><div class="s-main">${lv(l)}<b>${h(l.title)}</b><div class="small muted">${pd(kd(l.out_at))} 빌림</div></div><div class="s-when">${late ? '반납 날짜 지났어요!' : l.due_date === d.today ? '오늘 반납' : pd(l.due_date) + '까지'}</div></div>`; }).join('') || '<div class="s-empty">지금 빌린 책이 없어요</div>'}
      <div class="small muted mt-s">📚 책은 학원에서 <b>선생님께</b> 빌리고 반납해요 · 한 번에 ${d.settings.max}권까지 · ${d.settings.days}일 동안 빌릴 수 있어요</div>
      ${read.length ? `<details class="mt-s"><summary class="small"><b>📖 지금까지 읽은 책 ${read.length}권 보기</b></summary>${read.map((l) => `<div class="s-item"><div class="s-main">${lv(l)}${h(l.title)}</div><div class="s-when small">${pd(kd(l.in_at))}</div></div>`).join('')}</details>` : ''}</div>`;
    if ($('#libScan')) $('#libScan').onclick = () => {
      if (!window.SaesolBarcode) return toast('잠시 뒤에 다시 눌러 주세요');
      window.SaesolBarcode.camera({
        title: '📷 책 바코드 찍기', hint: '책 뒤에 붙은 새솔 바코드를 네모 안에 맞춰 주세요',
        onCode: async (code) => {
          try {
            const r = await api('POST', '/api/student/library/scan', { code });
            window.SaesolBarcode.beep(true);
            if (r.action === 'lent') libBox({ cls: 'out', html: `📕 <b>빌렸어요!</b> 「${h(r.book.title)}」<br><span class="small">${pd(r.due_date)}까지 읽고 반납해요</span>` });
            else if (r.action === 'returned') libBox({ cls: 'in', html: `📗 <b>반납했어요!</b> 「${h(r.book.title)}」${r.late_days ? `<br><span class="small">${r.late_days}일 늦었어요</span>` : ' 👏'}<br><span class="small">책은 학원 책꽂이에 꽂아 주세요</span>` });
            else libBox({ cls: 'warn', html: `「${h(r.book.title)}」은(는) 이미 내가 빌린 책이에요` });
          } catch (e) { window.SaesolBarcode.beep(false); libBox({ cls: 'err', html: `😥 ${h(e.message)}` }); }
        },
      });
    };
  }
  async function home() {
    let d;
    try {
      const me = await api('GET', '/api/me');
      if (me.user.role !== 'student') return login('선생님 계정으로 들어와 있어요. 학생 아이디로 들어와 주세요.');
      d = await api('GET', '/api/student/home');
    } catch (e) { return; }
    const today = d.today;
    const rToday = d.retests.filter((r) => r.retest_at && r.retest_at.slice(0, 10) === today);
    const rPast = d.retests.filter((r) => r.retest_at && r.retest_at.slice(0, 10) < today);
    const rNext = d.retests.filter((r) => r.retest_at && r.retest_at.slice(0, 10) > today);
    const rNone = d.retests.filter((r) => !r.retest_at);
    const whNow = (d.word_hw || []).filter((w) => !w.status), whLate = (d.word_hw || []).filter((w) => w.status === '×');
    const lateN = d.late.length + whLate.length;
    const todo = lateN + d.current.reduce((a, c) => a + c.items.length, 0) + (d.online || []).length + whNow.length;
    const whRow = (w, cls) => `<div class="s-item ${cls}"><div class="s-main"><b>🔤 ${h(w.text)}</b><div class="small muted">${h(w.course_name || '')} · ${pd(w.date)} 단어시험</div>${hwPhotoBox(w.sub)}</div>${cls === 'bad' ? '<span class="chip red">안 해 옴</span>' : ''}${hwPhotoBtn(w.ref)}</div>`;
    const retestRow = (r, cls) => `<div class="s-item ${cls || ''}"><div class="s-main"><b>${h(r.book || '영단어')} ${h(r.range || '')}</b><div class="small muted">${h(r.course_name || '')} · 지난 점수 ${r.score}/${r.total}${r.retest_memo ? ` · ${h(r.retest_memo)}` : ''}</div></div>
      <div class="s-when">${r.retest_at ? h(rt(r.retest_at)) : '날짜 정하는 중'}</div></div>`;
    app.innerHTML = `<div class="study-wrap">
      <div class="study-top"><div><div class="small">${h(d.academy)}</div><h1>${h(d.student.name)} 학생</h1></div><button class="btn sm" id="menu">⚙️</button></div>
      <div class="study-sum">
        <div class="sum-box ${todo ? 'warn' : 'ok'}"><div class="sum-n">${todo}</div><div>할 숙제</div></div>
        <div class="sum-box ${lateN ? 'bad' : 'ok'}"><div class="sum-n">${lateN}</div><div>밀린 숙제</div></div>
        ${d.retests.length ? `<div class="sum-box warn"><div class="sum-n">${d.retests.length}</div><div>재시험</div></div>` : ''}
        ${(d.makeups || []).length ? `<div class="sum-box warn"><div class="sum-n">${d.makeups.length}</div><div>보강</div></div>` : ''}
      </div>

      ${rToday.length ? `<div class="card s-alert">🔔 <b>오늘 재시험 ${rToday.length}개</b>${rToday.map((r) => `<div class="small">${h(rt(r.retest_at).replace(/^.*\) /, ''))} · ${h(r.book || '')} ${h(r.range || '')}</div>`).join('')}</div>` : ''}

      ${(d.makeups || []).length ? `<div class="card"><h2>🔁 보강 수업</h2>${d.makeups.map((m) => `<div class="s-item ${m.date === today ? 'warn' : ''}"><div class="s-main"><b>${h(m.course_name || '보강')}</b><div class="small muted">${h(m.teacher_name || '')} 선생님</div></div><div class="s-when">${m.date === today ? '오늘' : pd(m.date)} ${h(m.start_time || '')}${m.end_time ? `~${h(m.end_time)}` : ''}</div></div>`).join('')}</div>` : ''}

      ${(d.hw_memos || []).length ? `<div class="card"><h2>💬 선생님 숙제 피드백</h2>${d.hw_memos.map((x) => `<div class="s-item ${x.status === '○' ? 'ok' : x.status === '△' ? 'warn' : 'bad'}"><div class="s-main"><b>${h(x.item_text || '숙제')}</b><div class="small muted">${x.leddi ? '💻 ' : ''}${h(x.course_name || '')} · ${pd(x.check_date)} ${x.leddi ? '과제' : '검사'}</div><div class="hwmemo-s">💬 ${lk(x.memo)}</div></div><span class="chip ${x.status === '○' ? 'green' : x.status === '△' ? 'orange' : 'red'}">${x.status === '○' ? '해 옴' : x.status === '△' ? '덜 함' : '안 함'}</span></div>`).join('')}</div>` : ''}
      ${(d.online || []).length ? `<div class="card"><h2>💻 ${d.online.every((t) => /le+d+i|레디/i.test(t.course_name || '')) ? 'LEDDI 숙제' : '온라인 숙제'} <span class="${d.online.some((t) => t.overdue) ? 'red-t' : ''}">${d.online.length}</span></h2>${d.online.map((t) => onlineItem(t, d)).join('')}</div>` : ''}

      <div id="libBox"></div>

      <div class="card"><h2>📕 밀린 숙제 <span class="${lateN ? 'red-t' : ''}">${lateN}</span></h2>${whLate.map((w) => whRow(w, 'bad')).join('')}
        ${d.late.map((x) => `<div class="s-item bad"><div class="s-main"><b>${h(x.item_text || '숙제')}</b><div class="small muted">${h(x.course_name)} · ${pd(x.src_date)} 숙제</div>${x.memo ? `<div class="hwmemo-s">💬 ${lk(x.memo)}</div>` : ''}${hwPhotoBox(x.sub)}</div><span class="chip ${x.status === '×' ? 'red' : 'orange'}">${x.status === '×' ? '안 함' : '덜 함'}</span>${hwPhotoBtn(x.ref)}</div>`).join('') || (whLate.length ? '' : '<div class="s-empty">밀린 숙제가 없어요 👏</div>')}
        ${d.late.length ? '<div class="small muted mt-s">다 해서 선생님께 보여 드리면 선생님이 지워 주세요.</div>' : ''}</div>

      <div class="card"><h2>✏️ 이번 숙제</h2>
        ${whNow.map((w) => whRow(w, 'warn')).join('')}
        ${d.current.map((c) => `<div class="s-grp"><div class="small muted"><b>${h(c.course_name)}</b> · ${pd(c.date)} 수업</div>${c.items.map((t, i) => `<div class="s-item"><div class="s-main">${i + 1}. ${h(t)}${hwPhotoBox((c.subs || [])[i])}</div>${hwPhotoBtn((c.refs || [])[i])}</div>`).join('')}</div>`).join('') || (whNow.length ? '' : '<div class="s-empty">지금 받은 숙제가 없어요</div>')}</div>

      ${(d.analyses || []).map((a) => `<div class="card"><h2>📑 ${h(a.title)} 분석</h2><div class="small muted">${[a.kind, a.subject, a.exam_date && pd(a.exam_date)].filter(Boolean).map(h).join(' · ')}${a.scope ? `<br>범위: ${h(a.scope)}` : ''}</div>
        ${a.absent ? '<div class="small mt-s">이 시험은 결시했어요</div>' : `<div class="row mt-s" style="gap:16px"><div><span class="small muted">내 점수</span><br><b style="font-size:22px">${a.my_score ?? '-'}</b><span class="small muted"> / ${a.total_points}</span></div>${a.avg != null ? `<div><span class="small muted">학원 평균</span><br><b style="font-size:18px">${a.avg}</b></div>` : ''}</div>`}
        ${a.comment ? `<div class="small mt-s" style="background:#f3f9ec;border-radius:8px;padding:8px 10px;line-height:1.6">💬 <b>선생님 한마디</b><br>${h(a.comment).replace(/\n/g, '<br>')}</div>` : ''}
        ${a.summary ? `<details class="mt-s"><summary class="small"><b>📝 총평 보기</b></summary><div class="small" style="line-height:1.7;margin-top:6px">${h(a.summary).replace(/\n/g, '<br>')}</div></details>` : ''}
        <details class="mt-s"><summary class="small"><b>🔎 문항별 보기</b></summary><div style="overflow-x:auto"><table class="an-s"><thead><tr><th>번호</th><th>내 답</th><th>단원·유형</th><th>난이도</th><th>학원</th><th>전국</th></tr></thead><tbody>
          ${a.items.map((it) => `<tr class="${it.mine === 'x' ? 'bad' : ''}"><td><b>${it.no}</b><div class="small muted">${it.points ?? ''}점</div></td><td>${it.mine === 'o' ? '⭕' : it.mine === 'x' ? '❌' : ''}</td><td class="small">${h(it.unit || '')}<div class="muted">${h(it.qtype || '')}</div></td><td class="small">${h(it.difficulty || '')}</td><td class="small">${it.acad_rate == null ? '-' : it.acad_rate + '%'}</td><td class="small">${it.nat_rate == null ? '-' : it.nat_rate + '%'}</td></tr>`).join('')}
        </tbody></table></div></details></div>`).join('')}
      ${(d.exams || []).length ? `<div class="card"><h2>🏆 내 시험 점수</h2>${d.exams.map((x) => `<div class="s-item"><div class="s-main"><b>${h(x.kind)}${x.title ? ` · ${h(x.title)}` : ''}</b>${x.subject ? ` <span class="chip">${h(x.subject)}</span>` : ''}<div class="small muted">${pd(x.exam_date)}${x.avg_score != null ? ` · 평균 ${+x.avg_score}` : ''}${x.rank_text ? ` · 석차 ${h(x.rank_text)}` : ''}</div></div><div style="text-align:right"><b style="font-size:20px">${x.score == null ? '-' : +x.score}</b><span class="small muted"> / ${+x.max_score}</span>${x.grade_text ? `<div><span class="chip green">${h(x.grade_text)}</span></div>` : ''}</div></div>`).join('')}</div>` : ''}
      ${(d.hw_results || []).length ? `<div class="card"><h2>📸 숙제 채점 결과</h2>${d.hw_results.map((x) => `<div class="s-item ${HW_MARK[x.status][1]}"><div class="s-main"><b>${h(x.item_text || '숙제')}</b><div class="small muted">${h(x.course_name || '')}</div>${x.score ? ` · <b>${h(x.score)}</b>` : ''}${x.comment ? `<div class="small">💬 ${lk(x.comment)}</div>` : ''}${(x.photos || []).length ? `<div class="hwp-thumbs mt-s">${x.photos.map((id) => `<span class="hwp-th">${(x.marked || []).includes(id) ? '<span class="pen-badge">✏️</span>' : ''}<img src="/api/student/hw-photos/${id}?t=${encodeURIComponent(x.checked_at || '')}" data-zoom="${id}" alt="채점된 숙제" loading="lazy"></span>`).join('')}</div>${(x.marked || []).length ? '<div class="small muted">✏️ 선생님이 사진에 채점해 주셨어요 · 눌러서 크게 보기</div>' : ''}` : ''}</div><span class="chip">${HW_MARK[x.status][0]}</span></div>`).join('')}</div>` : ''}

      ${(d.word_tests || []).length ? `<div class="card"><h2>🔤 내 단어시험 <span class="small muted">최근 2주 · 시험지는 2주 동안 볼 수 있어요</span></h2>
        ${d.word_tests.map((w) => `<div class="s-item ${w.passed ? 'ok' : 'bad'}"><div class="s-main"><b>${h([w.book, w.range].filter(Boolean).join(' ') || '단어시험')}</b>${w.kind ? ` <span class="chip">${h(w.kind)}</span>` : ''}
          <div class="small muted">${pd(w.date)}${w.course_name ? ` · ${h(w.course_name)}` : ''}${w.attempt > 1 ? ` · ${w.attempt - 1}차 재시험` : ''}</div></div>
          <div class="wt-right"><b>${w.score}</b><span class="muted">/${w.total}</span> <span class="chip ${w.passed ? 'green' : 'red'}">${w.passed ? '통과' : '불통'}</span>${w.tag ? ` <span class="chip orange">${h(w.tag)}</span>` : ''}
          ${w.has_photo ? `<button type="button" class="btn sm" data-wph="${w.id}">📄 시험지</button>` : ''}</div></div>`).join('')}</div>` : ''}

      ${d.retests.length ? `<div class="card"><h2>🔤 재시험 일정</h2>
        ${rPast.length ? `<div class="small red-t mt-s"><b>날짜가 지났어요 — 선생님께 꼭 말씀드리세요</b></div>${rPast.map((r) => retestRow(r, 'bad')).join('')}` : ''}
        ${rToday.length ? `<div class="small mt-s"><b>오늘</b></div>${rToday.map((r) => retestRow(r, 'warn')).join('')}` : ''}
        ${rNext.length ? `<div class="small mt-s"><b>앞으로</b></div>${rNext.map((r) => retestRow(r)).join('')}` : ''}
        ${rNone.length ? `<div class="small mt-s muted"><b>날짜 정하는 중</b></div>${rNone.map((r) => retestRow(r)).join('')}` : ''}
        </div>` : ''}
      <div class="small muted" style="text-align:center;margin:10px 0 30px">아래로 당기거나 다시 열면 새로 불러와요</div>
    </div>`;
    $('#menu').onclick = menu;
    libBox();
    document.querySelectorAll('[data-hwpref]').forEach((inp) => (inp.onchange = () => sendPhotos(inp.dataset.hwpref, inp.files, inp.parentElement)));
    document.querySelectorAll('[data-hwprot]').forEach((b) => (b.onclick = async () => {
      b.disabled = true; b.textContent = '…';
      try { const id = b.dataset.hwprot; await api('PUT', `/api/student/hw-photos/${id}/rotate`, { orig: await rotateImgUrl(`/api/student/hw-photos/${id}?t=${Date.now()}`) }); rotT = Date.now(); home(); } catch (e) { toast(e.message); b.disabled = false; b.textContent = '↻'; }
    }));
    document.querySelectorAll('[data-hwpdel]').forEach((b) => (b.onclick = async () => { if (!confirm('이 사진을 지울까요?')) return; try { await api('DELETE', `/api/student/hw-photos/${b.dataset.hwpdel}`); toast('지웠어요'); home(); } catch (e) { toast(e.message); } }));
    document.querySelectorAll('[data-wph]').forEach((b) => (b.onclick = () => window.open(`/api/student/word-photos/${b.dataset.wph}`, '_blank')));
    document.querySelectorAll('[data-zoom]').forEach((im) => (im.onclick = () => window.open(im.src, '_blank')));
    document.querySelectorAll('[data-rec]').forEach((b) => (b.onclick = () => recorder(d.online.find((t) => t.id === Number(b.dataset.rec)))));
    document.querySelectorAll('[data-aigo]').forEach((b) => (b.onclick = async () => {
      b.disabled = true; b.textContent = '🤖 채점하는 중… 잠깐만 기다려요 (30초쯤)';
      try { await api('POST', `/api/student/hw-ai?ref=${encodeURIComponent(b.dataset.aigo)}`); home(); } catch (e) { toast(e.message); b.disabled = false; b.textContent = '🤖 채점 받기'; }
    }));
    if (window.SaesolPush) SaesolPush.state().then((st) => {
      // [켜기]를 누른 폰에는 다시 안 보여요 · [나중에]를 누르면 다음 날 다시 물어봐요
      let later = false, done = false; try { later = Number(localStorage.getItem('pushAskLater') || 0) > Date.now(); done = localStorage.getItem('pushAskDone') === '1'; } catch {}
      if (!['off', 'need-install'].includes(st) || later || done || !$('.study-sum')) return;
      const c = document.createElement('div'); c.className = 'card push-ask';
      c.innerHTML = `<span style="font-size:22px">🔔</span><div style="flex:1"><b>알림 켜기</b><div class="small muted">새 숙제·재시험·보강을 "띵" 하고 알려 줘요</div></div><button class="btn primary sm" id="pa">켜기</button><button class="btn sm" id="pl">나중에</button>`;
      $('.study-sum').after(c);
      c.querySelector('#pa').onclick = async () => {
        try { localStorage.setItem('pushAskDone', '1'); } catch {}
        c.remove();
        if (st === 'need-install') return menu();
        try { await SaesolPush.enable(); toast('알림을 켰어요 🔔'); } catch (e) { toast(e.message || '알림을 켜지 못했어요'); menu(); }
      };
      c.querySelector('#pl').onclick = () => { try { localStorage.setItem('pushAskLater', String(Date.now() + 864e5)); } catch {} c.remove(); };
    }).catch(() => {});
  }
  // 🔔 숙제·재시험·보강이 생기면 휴대폰으로 "띵"
  async function pushBox(box) {
    if (!box || !window.SaesolPush) return;
    const P = window.SaesolPush;
    const st = await P.state().catch(() => 'unsupported');
    const msg = {
      on: '✅ 이 휴대폰으로 알림을 받고 있어요',
      off: '새 숙제·재시험·보강이 생기면 "띵" 하고 알려 줘요',
      'need-install': '아이폰은 <b>홈 화면에 추가한 앱</b>에서만 알림을 켤 수 있어요. 사파리 아래 <b>공유(□↑) → 홈 화면에 추가</b> 후, 그 앱에서 다시 켜 주세요',
      denied: '알림이 꺼져 있어요. 휴대폰 <b>설정 → 알림</b>에서 이 앱의 알림을 허용해 주세요',
      unsupported: '이 브라우저는 알림이 안 돼요. 크롬이나 사파리(홈 화면 앱)로 열어 주세요',
    }[st];
    box.innerHTML = `<div class="push-line">${msg}</div>${st === 'off' ? '<button class="btn primary big mt-s" id="pOn">🔔 알림 켜기</button>' : st === 'on' ? '<button class="btn big mt-s" id="pTest">시험 알림 보내기</button>' : ''}`;
    const on = box.querySelector('#pOn'), t = box.querySelector('#pTest');
    if (on) on.onclick = async () => { try { await P.enable(); await P.test(); toast('알림을 켰어요! 곧 "띵" 하고 와요'); pushBox(box); } catch (e) { toast(e.message); } };
    if (t) t.onclick = async () => { await P.test(); toast('시험 알림을 보냈어요'); };
  }
  function menu() {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal"><div class="modal-head"><h3>⚙️ 설정</h3><button class="btn sm" data-x>닫기</button></div>
      <div class="modal-body"><form id="pf"><div class="form-sec">비밀번호 바꾸기</div>
        <label class="field"><span>지금 비밀번호</span><input type="password" name="old_password" required autocomplete="current-password"></label>
        <label class="field"><span>새 비밀번호 (4자 이상)</span><input type="password" name="new_password" required autocomplete="new-password"></label>
        <label class="field"><span>새 비밀번호 한 번 더</span><input type="password" name="new2" required autocomplete="new-password"></label>
        <div class="err"></div><button class="btn primary big">비밀번호 바꾸기</button></form>
      <div class="form-sec mt">🔔 알림</div><div id="pushBox" class="small muted">확인 중…</div>
      <button class="btn big mt" id="lo" style="margin-bottom:16px">로그아웃</button></div></div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    $('[data-x]', back).onclick = close;
    back.onclick = (e) => { if (e.target === back) close(); };
    $('#pf', back).onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try {
        if (f.new_password !== f.new2) throw new Error('새 비밀번호 두 개가 달라요');
        await api('POST', '/api/student/password', { old_password: f.old_password, new_password: f.new_password });
        close(); toast('비밀번호를 바꿨어요');
      } catch (err) { $('.err', back).textContent = err.message; }
    };
    $('#lo', back).onclick = async () => { if (window.SaesolPush) await SaesolPush.disable().catch(() => {}); await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {}); close(); login(); };
    pushBox($('#pushBox', back));
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && $('.study-top')) home(); });
  home().catch(() => login());
  // 처음: 로그인 안 되어 있으면 /api/me 가 401 → login() 이 그려져요
})();
