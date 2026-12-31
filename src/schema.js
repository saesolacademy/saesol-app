// 데이터베이스 표(테이블) 설계
// 앱이 처음 켜질 때 자동으로 만들어집니다. (이미 있으면 그대로 둡니다)
//
// 역할(role)
//   owner   = 원장
//   teacher = 강사
//   student = 학생 (나중에 학생 앱을 붙일 때 사용. users.student_id 로 학생과 연결)

export const SCHEMA = [
  // 밀린 교육비 (퇴원생 등 · 앱이 계산하지 않는 달도 직접 적어 둬요) — 그달 교육비 수납만큼 줄어요
  `CREATE TABLE IF NOT EXISTS tuition_dues (
    student_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    amount INTEGER NOT NULL,
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (student_id, month)
  )`,
  // 이달 교육비를 직접 정한 경우 (예: 달 중간에 들어온 첫 달)
  `CREATE TABLE IF NOT EXISTS tuition_overrides (
    student_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    amount INTEGER NOT NULL,
    memo TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (student_id, month)
  )`,
  // 🧾 현금영수증 (학생 × 월, 한 달치 모아서 발급 · 여러 줄 가능)
  `CREATE TABLE IF NOT EXISTS cash_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    no TEXT,
    amount INTEGER NOT NULL DEFAULT 0,
    issued_date TEXT,
    memo TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    login_id TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner','teacher','student')),
    staff_role TEXT,
    student_id INTEGER,
    phone TEXT,
    photo TEXT,
    photo_v INTEGER,
    employ_type TEXT,
    show_count INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    photo TEXT,
    photo_v INTEGER,
    birth_date TEXT,
    school TEXT,
    grade TEXT,
    address TEXT,
    student_phone TEXT,
    father_name TEXT,
    father_phone TEXT,
    mother_name TEXT,
    mother_phone TEXT,
    sms_target TEXT NOT NULL DEFAULT '어머니',
    family_id INTEGER,
    sibling_note TEXT,
    status TEXT NOT NULL DEFAULT '재원' CHECK (status IN ('재원','휴원','퇴원')),
    enrolled_date TEXT,
    status_date TEXT,
    status_reason TEXT,
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    teacher_id INTEGER,
    days TEXT,
    times TEXT,
    start_time TEXT,
    end_time TEXT,
    room TEXT,
    fee INTEGER,
    log_fields TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS enrollments (
    course_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    fee INTEGER,
    PRIMARY KEY (course_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('출석','지각','결석','조퇴')),
    memo TEXT,
    checked_by INTEGER,
    notified_status TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (course_id, student_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS feedback_periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    subjects TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS feedbacks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    period_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    teacher_id INTEGER,
    content TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '작성중',
    sent_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (period_id, course_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    student_id INTEGER,
    to_phone TEXT,
    body TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    sent_by INTEGER,
    ref_type TEXT,
    ref_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS consultations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    teacher_id INTEGER,
    subject TEXT,
    date TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT '학부모 상담',
    content TEXT NOT NULL,
    follow_up TEXT,
    follow_up_done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS risk_flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    subjects TEXT,
    created_by INTEGER,
    resolved INTEGER NOT NULL DEFAULT 0,
    resolution TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  )`,
  // 수업 일지 (반·날짜마다 한 장)
  `CREATE TABLE IF NOT EXISTS class_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    teacher_id INTEGER,
    content TEXT,
    homework TEXT,
    books TEXT,
    extras TEXT,
    lessons TEXT,
    homework_items TEXT,
    toc_lessons TEXT,
    draft INTEGER NOT NULL DEFAULT 0,
    class_mood TEXT,
    class_achieve TEXT,
    class_note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (course_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS class_log_notes (
    log_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    note TEXT,
    hw TEXT,
    achieve TEXT,
    progress TEXT,
    hw_items TEXT,
    PRIMARY KEY (log_id, student_id)
  )`,
  // 학생별 할인 (항목과 금액은 설정의 discount_items)
  `CREATE TABLE IF NOT EXISTS student_discounts (
    student_id INTEGER NOT NULL,
    item_id TEXT NOT NULL,
    PRIMARY KEY (student_id, item_id)
  )`,
  // 과목별 등록일·퇴원일
  `CREATE TABLE IF NOT EXISTS student_subjects (
    student_id INTEGER NOT NULL,
    subject TEXT NOT NULL,
    start_date TEXT,
    end_date TEXT,
    PRIMARY KEY (student_id, subject)
  )`,
  // 교재 목록
  `CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT,
    subject TEXT,
    supplier TEXT,
    name TEXT NOT NULL,
    list_price INTEGER,
    sale_price INTEGER,
    image TEXT,
    image_v INTEGER,
    memo TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // 교재 입고 (수량이 음수면 반품·조정)
  `CREATE TABLE IF NOT EXISTS book_stock (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    qty INTEGER NOT NULL,
    supplier TEXT,
    memo TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // 청구서 보낸 기록
  `CREATE TABLE IF NOT EXISTS bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    kind TEXT,
    items TEXT,
    total INTEGER NOT NULL,
    status TEXT,
    sent_by INTEGER,
    sent_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // 진도표: 반마다 단원 계획
  `CREATE TABLE IF NOT EXISTS course_units (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    seq INTEGER NOT NULL DEFAULT 0,
    book TEXT,
    title TEXT NOT NULL,
    planned_date TEXT,
    done_date TEXT,
    done_log_id INTEGER
  )`,
  // 일지 알림 보낸 기록 (같은 수업에 두 번 보내지 않게)
  `CREATE TABLE IF NOT EXISTS log_reminders (
    course_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    sent_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (course_id, date)
  )`,
  // 영단어 시험 (본시험 attempt=1, 재시험 2, 3 …)
  // 📑 시험지 분석기: 내신·모의고사·형성평가 문항 분석 + 학원 학생 정답률
  `CREATE TABLE IF NOT EXISTS analyses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    school TEXT,
    grade TEXT,
    subject TEXT,
    exam_date TEXT,
    scope TEXT,
    summary TEXT,
    source TEXT,
    published INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS analysis_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    analysis_id INTEGER NOT NULL,
    no INTEGER NOT NULL,
    points REAL,
    answer TEXT,
    unit TEXT,
    qtype TEXT,
    difficulty TEXT,
    nat_rate REAL,
    memo TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS idx_analysis_items ON analysis_items (analysis_id, no)',
  `CREATE TABLE IF NOT EXISTS analysis_answers (
    analysis_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    wrong TEXT,
    absent INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    PRIMARY KEY (analysis_id, student_id)
  )`,
  // 🏆 시험 점수 게시판: 학교 중간·기말, 모의고사, 학원 시험 등 모든 점수
  `CREATE TABLE IF NOT EXISTS exam_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    exam_date TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT,
    subject TEXT,
    score REAL,
    max_score REAL NOT NULL DEFAULT 100,
    grade_text TEXT,
    rank_text TEXT,
    avg_score REAL,
    memo TEXT,
    school TEXT,
    grade TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS idx_exam_scores_student ON exam_scores (student_id, exam_date)',
  'CREATE INDEX IF NOT EXISTS idx_exam_scores_date ON exam_scores (exam_date)',
  `CREATE TABLE IF NOT EXISTS word_tests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    course_id INTEGER,
    teacher_id INTEGER,
    date TEXT NOT NULL,
    book TEXT,
    range TEXT,
    total INTEGER NOT NULL,
    score INTEGER NOT NULL,
    pass_score INTEGER NOT NULL,
    passed INTEGER NOT NULL,
    attempt INTEGER NOT NULL DEFAULT 1,
    parent_id INTEGER,
    memo TEXT,
    photo TEXT,
    photo_v INTEGER,
    token TEXT,
    sent_at TEXT,
    retest_at TEXT,
    retest_memo TEXT,
    retest_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // 교재 배부 내역
  `CREATE TABLE IF NOT EXISTS book_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    title TEXT NOT NULL,
    book_id INTEGER,
    subject TEXT,
    qty INTEGER NOT NULL DEFAULT 1,
    price INTEGER,
    memo TEXT,
    given_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // 수납 내역 (교육비 / 교재비)
  `CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('교육비','교재비')),
    month TEXT,
    amount INTEGER NOT NULL,
    paid_date TEXT NOT NULL,
    method TEXT,
    memo TEXT,
    created_by INTEGER,
    ref TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // 할 일: scope academy(원장이 정한 학원 업무) / personal(내 할 일)
  // repeat once(그날 하루, 못 하면 다음 날로 넘어감) / daily(매일) / weekly(고른 요일)
  `CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL DEFAULT 'personal',
    title TEXT NOT NULL,
    memo TEXT,
    assignee_id INTEGER,
    repeat TEXT NOT NULL DEFAULT 'once',
    days TEXT,
    date TEXT,
    needs_report INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS task_done (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    done_at TEXT NOT NULL DEFAULT (datetime('now')),
    report TEXT,
    report_status TEXT,
    checked_at TEXT,
    UNIQUE (task_id, user_id, date)
  )`,
  // ── 원장 전용 매출·비용 (보안 영역)
  `CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,
    category TEXT NOT NULL,
    amount INTEGER NOT NULL,
    teacher_id INTEGER,
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS trusted_devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS finance_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    device_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS finance_secure (
    k TEXT PRIMARY KEY,
    v TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS security_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    detail TEXT,
    ip TEXT,
    user_agent TEXT,
    device_hint TEXT,
    user_id INTEGER,
    seen INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // 숙제 건별 검사: 숙제를 낸 일지(src_log_id)의 몇 번째 숙제(item_idx)를 학생별로 ○△×
  // △·×이고 done_at 이 비어 있으면 "미이행" → 대시보드에 떠요. 나중에 해 오면 done_at 을 채워요.
  `CREATE TABLE IF NOT EXISTS hw_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    src_log_id INTEGER NOT NULL,
    item_idx INTEGER NOT NULL,
    item_text TEXT,
    course_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    check_date TEXT NOT NULL,
    status TEXT NOT NULL,
    checked_by INTEGER,
    checked_at TEXT NOT NULL DEFAULT (datetime('now')),
    done_at TEXT,
    done_by INTEGER,
    done_memo TEXT,
    UNIQUE (src_log_id, item_idx, student_id)
  )`,
  // 교재 목차 (엑셀로 올린 것). 앱에 미리 들어 있는 목차는 src/toc.js
  `CREATE TABLE IF NOT EXISTS book_toc (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book TEXT NOT NULL,
    subject TEXT NOT NULL,
    big TEXT NOT NULL,
    mid TEXT,
    small TEXT,
    page INTEGER,
    seq INTEGER NOT NULL
  )`,
  // 요청사항: 원장 ↔ 선생님. to_id 가 비어 있으면 모든 선생님에게.
  `CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_id INTEGER NOT NULL,
    to_id INTEGER,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '미완료',
    reply TEXT,
    reply_by INTEGER,
    replied_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // 학생 앱 로그인 실패 잠금
  `CREATE TABLE IF NOT EXISTS student_app_fails (
    student_id INTEGER PRIMARY KEY,
    fails INTEGER NOT NULL DEFAULT 0,
    lock_until TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS makeups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER,
    teacher_id INTEGER,
    date TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    reason TEXT,
    content TEXT,
    class_note TEXT,
    status TEXT NOT NULL DEFAULT '예정',
    logged_at TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS makeup_students (
    makeup_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    attend TEXT,
    achieve TEXT,
    note TEXT,
    PRIMARY KEY (makeup_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS sms_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    send_at TEXT NOT NULL,
    msgs TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '대기',
    ref_type TEXT,
    ref_id INTEGER,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    sent_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS online_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    assigned_date TEXT NOT NULL,
    due_date TEXT,
    memo TEXT,
    student_ids TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS online_checks (
    task_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    score INTEGER,
    memo TEXT,
    checked_at TEXT NOT NULL DEFAULT (datetime('now')),
    checked_by INTEGER,
    done_late_at TEXT,
    PRIMARY KEY (task_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS monthly_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    comment TEXT,
    sections TEXT,
    token TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '작성중',
    sent_at TEXT,
    updated_by INTEGER,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (student_id, month)
  )`,
  `CREATE TABLE IF NOT EXISTS riy_books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    series TEXT NOT NULL DEFAULT 'Read It Yourself',
    level INTEGER NOT NULL,
    title TEXT NOT NULL,
    anim_url TEXT,
    audio_url TEXT,
    vocab_url TEXT,
    seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS recordings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    r2_key TEXT NOT NULL,
    mime TEXT,
    size INTEGER,
    seconds INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS staff_attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    in_at TEXT,
    in_ip TEXT,
    out_at TEXT,
    out_ip TEXT,
    first_seen TEXT,
    first_seen_ip TEXT,
    std_time TEXT,
    late_min INTEGER,
    memo TEXT,
    UNIQUE (user_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS course_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    orig_date TEXT NOT NULL,
    new_date TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    reason TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (course_id, orig_date)
  )`,
  `CREATE TABLE IF NOT EXISTS push_subs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    device TEXT,
    last_id INTEGER NOT NULL DEFAULT 0,
    fails INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT,
    url TEXT,
    dedupe TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    read_at TEXT,
    UNIQUE (user_id, dedupe)
  )`,
  `CREATE TABLE IF NOT EXISTS schools (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    short TEXT,
    level TEXT,
    address TEXT,
    phone TEXT,
    homepage TEXT,
    aliases TEXT,
    alimi TEXT,
    memo TEXT,
    seq INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS school_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    school_code TEXT NOT NULL,
    date TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT,
    grades TEXT,
    holiday INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'neis'
  )`,
  `CREATE TABLE IF NOT EXISTS school_sync (
    school_code TEXT NOT NULL,
    win_from TEXT NOT NULL,
    win_to TEXT NOT NULL,
    fetched_at TEXT,
    PRIMARY KEY (school_code, win_from)
  )`,
  `CREATE TABLE IF NOT EXISTS school_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    school_code TEXT NOT NULL,
    year TEXT,
    term TEXT,
    grade TEXT,
    subject TEXT,
    content TEXT NOT NULL,
    source TEXT,
    created_by INTEGER,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS hw_subs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT,
    score TEXT,
    comment TEXT,
    checked_by INTEGER,
    checked_at TEXT,
    seen_at TEXT,
    UNIQUE (log_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS hwi_subs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL,
    kind TEXT NOT NULL,
    course_id INTEGER,
    student_id INTEGER NOT NULL,
    log_id INTEGER,
    item_idx INTEGER,
    check_id INTEGER,
    word_test_id INTEGER,
    item_text TEXT,
    submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT,
    score TEXT,
    comment TEXT,
    checked_by INTEGER,
    checked_at TEXT,
    UNIQUE (ref, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS hw_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sub_id INTEGER NOT NULL,
    r2_key TEXT NOT NULL,
    mime TEXT,
    size INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
  )`,
  // 📖 도서 대여: 책(제목) · 한 권 한 권(바코드 번호) · 대여 기록
  `CREATE TABLE IF NOT EXISTS lib_books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    level TEXT,
    series TEXT,
    isbn TEXT,
    memo TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS lib_copies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL,
    code TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT '정상',
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS lib_loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    copy_id INTEGER NOT NULL,
    book_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    out_at TEXT NOT NULL DEFAULT (datetime('now')),
    due_date TEXT,
    in_at TEXT,
    out_by INTEGER,
    in_by INTEGER,
    out_via TEXT,
    in_via TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_att_student_date ON attendance (student_id, date)`,
  `CREATE INDEX IF NOT EXISTS idx_att_course_date ON attendance (course_id, date)`,
  `CREATE INDEX IF NOT EXISTS idx_msg_created ON messages (created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_consult_student ON consultations (student_id)`,
  `CREATE INDEX IF NOT EXISTS idx_books_student ON book_deliveries (student_id)`,
  `CREATE INDEX IF NOT EXISTS idx_deliv_book ON book_deliveries (book_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_book ON book_stock (book_id)`,
  `CREATE INDEX IF NOT EXISTS idx_bills_student ON bills (student_id, month)`,
  `CREATE INDEX IF NOT EXISTS idx_units_course ON course_units (course_id, seq)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_date ON class_logs (date)`,
  `CREATE INDEX IF NOT EXISTS idx_wt_student ON word_tests (student_id, date)`,
  `CREATE INDEX IF NOT EXISTS idx_wt_course ON word_tests (course_id, date)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wt_token ON word_tests (token)`,
  `CREATE INDEX IF NOT EXISTS idx_pay_student ON payments (student_id, kind)`,
  `CREATE INDEX IF NOT EXISTS idx_students_family ON students (family_id)`,
  `CREATE INDEX IF NOT EXISTS idx_task_done ON task_done (user_id, date)`,
  `CREATE INDEX IF NOT EXISTS idx_hwc_open ON hw_checks (done_at, status)`,
  `CREATE INDEX IF NOT EXISTS idx_hwc_student ON hw_checks (student_id, check_date)`,
  `CREATE INDEX IF NOT EXISTS idx_hwc_course ON hw_checks (course_id, check_date)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_month ON expenses (month)`,
  `CREATE INDEX IF NOT EXISTS idx_sec_events ON security_events (seen, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_task_report ON task_done (report_status)`,
  `CREATE INDEX IF NOT EXISTS idx_makeup_date ON makeups (date)`,
  `CREATE INDEX IF NOT EXISTS idx_makeup_stu ON makeup_students (student_id)`,
  `CREATE INDEX IF NOT EXISTS idx_smsq ON sms_queue (status, send_at)`,
  `CREATE INDEX IF NOT EXISTS idx_otask ON online_tasks (course_id, assigned_date)`,
  `CREATE INDEX IF NOT EXISTS idx_ocheck_stu ON online_checks (student_id)`,
  `CREATE INDEX IF NOT EXISTS idx_report_tok ON monthly_reports (token)`,
  `CREATE INDEX IF NOT EXISTS idx_rec_task ON recordings (task_id, student_id)`,
  `CREATE INDEX IF NOT EXISTS idx_riy_level ON riy_books (level, seq)`,
  `CREATE INDEX IF NOT EXISTS idx_cchg_new ON course_changes (new_date)`,
  `CREATE INDEX IF NOT EXISTS idx_staff_att ON staff_attendance (date)`,
  `CREATE INDEX IF NOT EXISTS idx_noti_user ON notifications (user_id, id)`,
  `CREATE INDEX IF NOT EXISTS idx_sev_date ON school_events (school_code, date)`,
  `CREATE INDEX IF NOT EXISTS idx_snote ON school_notes (school_code)`,
  `CREATE INDEX IF NOT EXISTS idx_hwsub_course ON hw_subs (course_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_hwi_course ON hwi_subs (course_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_hwi_student ON hwi_subs (student_id, submitted_at)`,
  `CREATE INDEX IF NOT EXISTS idx_hwphoto_sub ON hw_photos (sub_id)`,
  `CREATE INDEX IF NOT EXISTS idx_push_user ON push_subs (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_libcopy_book ON lib_copies (book_id)`,
  `CREATE INDEX IF NOT EXISTS idx_libloan_stu ON lib_loans (student_id, out_at)`,
  `CREATE INDEX IF NOT EXISTS idx_libloan_copy ON lib_loans (copy_id, in_at)`,
  `CREATE INDEX IF NOT EXISTS idx_libloan_open ON lib_loans (in_at, due_date)`,
  // D1 무료 한도(하루 읽기 500만 줄)를 넘지 않게: 자주 찾는 칸에 색인 (2026-12-29)
  `CREATE INDEX IF NOT EXISTS idx_enr_student ON enrollments (student_id, course_id)`,
  `CREATE INDEX IF NOT EXISTS idx_att_date ON attendance (date, status)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_course_date ON class_logs (course_id, date)`,
  `CREATE INDEX IF NOT EXISTS idx_pay_month ON payments (month, kind)`,
  `CREATE INDEX IF NOT EXISTS idx_otask_date ON online_tasks (assigned_date)`,
  `CREATE INDEX IF NOT EXISTS idx_students_status ON students (status)`,
  `CREATE INDEX IF NOT EXISTS idx_hwc_date_status ON hw_checks (check_date, status)`,
  `CREATE INDEX IF NOT EXISTS idx_wt_photo ON word_tests (date) WHERE photo IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_wt_parent ON word_tests (parent_id)`,
  `CREATE INDEX IF NOT EXISTS idx_msg_student ON messages (student_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_msg_kakao ON messages (id) WHERE kakao_state = '대기'`,
  `CREATE INDEX IF NOT EXISTS idx_hwi_check ON hwi_subs (check_id, kind)`,
  `CREATE INDEX IF NOT EXISTS idx_hwi_status ON hwi_subs (status, course_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sec_kind ON security_events (kind, created_at)`,
];

export const DEFAULT_SETTINGS = {
  academy_name: '새솔학원',
  mottos: JSON.stringify([
    '학생 한 명 한 명을 끝까지 챙깁니다.',
    '기록이 쌓이면 신뢰가 쌓입니다.',
    '오늘도 좋은 수업을 부탁드립니다.',
  ]),
  tpl_attendance: '[{학원}] {학생} 학생이 {날짜} {반} 수업에 {상태}하였습니다.{메모}',
  tpl_feedback: '[{학원}] {학생} 학생 {과목} 수업 피드백\n\n{내용}\n\n- {선생님} 드림',
  send_mode: 'preview',
  kakao_on: '0',
  kakao_pfid: '',
  kakao_tpl: '{}',
  kakao_tel: '',
  // 할인 항목 (설정에서 바꿀 수 있어요)
  discount_items: JSON.stringify([
    { id: 'd1', name: '2과목수강할인', amount: 20000 },
    { id: 'd2', name: '3과목수강할인', amount: 40000 },
    { id: 'd3', name: '3과목수강할인', amount: 50000 },
    { id: 'd4', name: '가족할인', amount: 10000 },
    { id: 'd5', name: '가족할인', amount: 30000 },
  ]),
  // 추가 수업료 항목 (교육비에 더해져요 · 설정에서 바꿀 수 있어요)
  extra_items: JSON.stringify([
    { id: 'x1', name: '사고력수학 1회', amount: 40000 },
    { id: 'x2', name: '사고력수학 2회', amount: 80000 },
  ]),
  book_suppliers: JSON.stringify(['샘터서점', '대한서정', '러닝북스', '조이매스', '인터넷 총판']),
  // 수업 일지 알림: 수업이 끝나고 after_min 분이 지나도 일지가 없으면 알림
  log_remind: JSON.stringify({ on: true, after_min: 60, sms: true, start_date: '2026-12-01' }),
  tpl_log_remind: '[{학원}] {선생님}쌤, 오늘 {반} ({시간}) 수업 일지가 아직 없어요. 시간 되실 때 작성 부탁드려요 🙏',
  // 영단어 시험
  word_pass_pct: '90',
  word_hw_text: '틀린 단어 스펠링·뜻(한글) 10번씩 쓰기',
  word_books: JSON.stringify([
    { name: '워드마스터 고등 Complete', days: 40 },
    { name: '워드마스터 하이스트', days: 50 },
    { name: '워드마스터 고등 숙어 1000', days: 50 },
  ]),
  tpl_word: '[{학원}] {학생} 단어시험 {차수}\n{교재} {범위}\n점수 {점수} ({결과})\n\n시험지 보기: {링크}',
  tpl_makeup: '[{학원}] {학생} 학생 보강 수업 안내\n📅 {일시}\n📚 {반} ({선생님} 선생님)\n사유: {사유}\n늦지 않게 와 주세요!',
  tpl_report: '[{학원}] {학생} 학생 {기간} 학습 보고서를 보내 드려요.\n그동안의 출결·수업·숙제·단어시험 기록과 원장 코멘트를 담았어요.\n\n{링크}',
  tpl_word_retest: '[{학원}] {학생} 영어 단어 재시험 안내\n{일시}\n범위: {교재} {범위}{메모}\n꼭 준비해서 와 주세요!',
  // 도서 대여: 빌려 가는 날수 · 한 학생이 한 번에 빌릴 수 있는 권수
  lib_days: '14',
  lib_max: '3',
  bank_account: '',
  bank_account_book: '',
  tpl_bill_tuition: '[{학원}] {학생} 학생 {월}월 교육비 안내\n\n{내역}\n합계 {합계}\n\n입금 계좌: {계좌}\n이미 납부하셨다면 이 문자는 넘겨 주세요. 감사합니다.',
  tpl_bill_book: '[{학원}] {학생} 학생 교재비 안내\n\n{내역}\n합계 {합계}\n\n입금 계좌: {계좌}\n이미 납부하셨다면 이 문자는 넘겨 주세요. 감사합니다.',
  tpl_bill: '[{학원}] {학생} 학생 {월}월 수납 안내\n\n{내역}\n합계 {합계}\n\n입금 계좌: {계좌}\n이미 납부하셨다면 이 문자는 넘겨 주세요. 감사합니다.',
  // 강사에게 보여 줄 학생 정보 (원장은 항상 전부 봅니다)
  teacher_view: JSON.stringify({
    birth: true,
    address: false,
    parents: true,
    siblings: true,
    memo: true,
    fees: false,
    books: true,
    tuition: false,
    bookpay: false,
  }),
};

export const TEACHER_VIEW_LABELS = {
  birth: '생년월일',
  address: '주소',
  parents: '부모님 성함·연락처',
  siblings: '형제·자매',
  memo: '특이사항 메모',
  fees: '수강료',
  books: '교재 배부 내역 (보기·기록)',
  tuition: '교육비 수납 내역',
  bookpay: '교재비 수납 내역',
};

export const MIGRATIONS = [
  'ALTER TABLE risk_flags ADD COLUMN subjects TEXT',
  'ALTER TABLE users ADD COLUMN employ_type TEXT',
  'ALTER TABLE users ADD COLUMN show_count INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE courses ADD COLUMN log_tracks TEXT',
  'ALTER TABLE courses ADD COLUMN log_indiv TEXT',
  'ALTER TABLE courses ADD COLUMN log_toc TEXT',
  'ALTER TABLE class_logs ADD COLUMN toc_lessons TEXT',
  'ALTER TABLE class_logs ADD COLUMN draft INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE class_log_notes ADD COLUMN progress TEXT',
  'ALTER TABLE class_log_notes ADD COLUMN hw_items TEXT',
  'ALTER TABLE class_logs ADD COLUMN lessons TEXT',
  'ALTER TABLE class_logs ADD COLUMN homework_items TEXT',
  'ALTER TABLE class_logs ADD COLUMN class_mood TEXT',
  'ALTER TABLE class_logs ADD COLUMN class_achieve TEXT',
  'ALTER TABLE class_logs ADD COLUMN class_note TEXT',
  'ALTER TABLE word_tests ADD COLUMN retest_at TEXT',
  'ALTER TABLE word_tests ADD COLUMN retest_memo TEXT',
  'ALTER TABLE word_tests ADD COLUMN retest_by INTEGER',
  'ALTER TABLE word_tests ADD COLUMN hw_status TEXT',
  'ALTER TABLE word_tests ADD COLUMN hw_at TEXT',
  'ALTER TABLE word_tests ADD COLUMN hw_by INTEGER',
  'ALTER TABLE word_tests ADD COLUMN kind TEXT',
  'ALTER TABLE courses ADD COLUMN track_extras TEXT',
  'ALTER TABLE word_tests ADD COLUMN tag TEXT',
  'ALTER TABLE books ADD COLUMN end_reason TEXT',
  'ALTER TABLE hw_photos ADD COLUMN marked_key TEXT',
  // 숙제 검사 메모 (학생 새솔 노트에 보여요)
  'ALTER TABLE hw_checks ADD COLUMN memo TEXT',
  'ALTER TABLE hw_checks ADD COLUMN memo_at TEXT',
  'ALTER TABLE hw_photos ADD COLUMN marked_at TEXT',
  'ALTER TABLE hw_photos ADD COLUMN marked_by INTEGER',
  'ALTER TABLE books ADD COLUMN ended_at TEXT',
  // 초등 영단어는 만점이어야 통과: 예전에 90% 기준으로 '통과'가 된 초등 시험도 바로잡아요
  `UPDATE word_tests SET pass_score = total, passed = CASE WHEN score >= total THEN 1 ELSE 0 END
    WHERE (passed != CASE WHEN score >= total THEN 1 ELSE 0 END OR pass_score != total)
      AND (student_id IN (SELECT id FROM students WHERE TRIM(IFNULL(grade, '')) LIKE '초%' OR TRIM(IFNULL(grade, '')) LIKE '유%')
        OR course_id IN (SELECT id FROM courses WHERE name LIKE '%초등%' OR name GLOB '초[0-9]*' OR name GLOB '* 초[0-9]*' OR name GLOB '*초 [0-9]*'))`,
  // 교재 없이 채점한 단어시험: 그날 일지 Voca의 교재·UNIT·시험 유형으로 빈칸을 채워요
  `UPDATE word_tests SET
     book = CASE WHEN IFNULL(book, '') = '' THEN (SELECT json_extract(x.value, '$.book') FROM (SELECT j.value FROM class_logs l, json_each(l.lessons) j WHERE l.course_id = word_tests.course_id AND l.date = word_tests.date AND (LOWER(json_extract(j.value, '$.area')) LIKE '%voca%' OR json_extract(j.value, '$.area') LIKE '%보카%' OR json_extract(j.value, '$.area') LIKE '%단어%')) x WHERE IFNULL(json_extract(x.value, '$.book'), '') != '' LIMIT 1) ELSE book END,
     range = CASE WHEN IFNULL(range, '') = '' THEN (SELECT 'UNIT ' || printf('%02d', json_extract(x.value, '$.unit')) FROM (SELECT j.value FROM class_logs l, json_each(l.lessons) j WHERE l.course_id = word_tests.course_id AND l.date = word_tests.date AND (LOWER(json_extract(j.value, '$.area')) LIKE '%voca%' OR json_extract(j.value, '$.area') LIKE '%보카%' OR json_extract(j.value, '$.area') LIKE '%단어%')) x WHERE json_extract(x.value, '$.unit') IS NOT NULL LIMIT 1) ELSE range END,
     kind = IFNULL(kind, (SELECT json_extract(x.value, '$.kind') FROM (SELECT j.value FROM class_logs l, json_each(l.lessons) j WHERE l.course_id = word_tests.course_id AND l.date = word_tests.date AND (LOWER(json_extract(j.value, '$.area')) LIKE '%voca%' OR json_extract(j.value, '$.area') LIKE '%보카%' OR json_extract(j.value, '$.area') LIKE '%단어%')) x WHERE json_extract(x.value, '$.kind') IS NOT NULL LIMIT 1))
   WHERE (IFNULL(book, '') = '' OR IFNULL(range, '') = '' OR kind IS NULL) AND course_id IS NOT NULL AND EXISTS (SELECT j.value FROM class_logs l, json_each(l.lessons) j WHERE l.course_id = word_tests.course_id AND l.date = word_tests.date AND (LOWER(json_extract(j.value, '$.area')) LIKE '%voca%' OR json_extract(j.value, '$.area') LIKE '%보카%' OR json_extract(j.value, '$.area') LIKE '%단어%'))`,
  // 초등 단어시험 교재 이름을 시리즈 이름으로 맞춰요 (예: '초등) READ IT_ Words' → 'Read It_Word', '초등) Listening Stage Starter_03' → 'Listening Stage')
  `UPDATE word_tests SET book = 'Read It_Key Word' WHERE book != 'Read It_Key Word' AND (book LIKE '%read%it%' OR book LIKE '%리드%잇%') AND (book LIKE '%key%word%' OR book LIKE '%키%워드%') AND (book LIKE '초등)%' OR course_id IN (SELECT id FROM courses WHERE name LIKE '%초등%' OR name GLOB '초[0-9]*' OR name GLOB '* 초[0-9]*') OR student_id IN (SELECT id FROM students WHERE TRIM(IFNULL(grade, '')) LIKE '초%' OR TRIM(IFNULL(grade, '')) LIKE '유%'))`,
  `UPDATE word_tests SET book = 'Read It_Word' WHERE book NOT IN ('Read It_Word', 'Read It_Key Word') AND (book LIKE '%read%it%' OR book LIKE '%리드%잇%') AND (book LIKE '%word%' OR book LIKE '%워드%' OR book LIKE '%단어%') AND (book LIKE '초등)%' OR course_id IN (SELECT id FROM courses WHERE name LIKE '%초등%' OR name GLOB '초[0-9]*' OR name GLOB '* 초[0-9]*') OR student_id IN (SELECT id FROM students WHERE TRIM(IFNULL(grade, '')) LIKE '초%' OR TRIM(IFNULL(grade, '')) LIKE '유%'))`,
  `UPDATE word_tests SET book = 'Listening Stage' WHERE book != 'Listening Stage' AND (book LIKE '%listening%stage%' OR book LIKE '%리스닝%') AND (book LIKE '초등)%' OR course_id IN (SELECT id FROM courses WHERE name LIKE '%초등%' OR name GLOB '초[0-9]*' OR name GLOB '* 초[0-9]*') OR student_id IN (SELECT id FROM students WHERE TRIM(IFNULL(grade, '')) LIKE '초%' OR TRIM(IFNULL(grade, '')) LIKE '유%'))`,
  `UPDATE word_tests SET book = 'SubjectLink' WHERE book != 'SubjectLink' AND (book LIKE '%subject%link%' OR book LIKE '%서브젝%') AND (book LIKE '초등)%' OR course_id IN (SELECT id FROM courses WHERE name LIKE '%초등%' OR name GLOB '초[0-9]*' OR name GLOB '* 초[0-9]*') OR student_id IN (SELECT id FROM students WHERE TRIM(IFNULL(grade, '')) LIKE '초%' OR TRIM(IFNULL(grade, '')) LIKE '유%'))`,
  // 숙제 사진을 건별로: 예전(숙제 전체) 기록을 새 표로 옮겨요 (번호 그대로라 사진도 그대로 이어져요)
  `INSERT OR IGNORE INTO hwi_subs (id, ref, kind, course_id, student_id, log_id, item_idx, item_text, submitted_at, status, score, comment, checked_by, checked_at)
    SELECT id, 'hw:' || log_id || ':all', 'hw', course_id, student_id, log_id, -1, '숙제 전체', submitted_at, status, score, comment, checked_by, checked_at FROM hw_subs`,
  'ALTER TABLE attendance ADD COLUMN auto_from INTEGER',
  'ALTER TABLE online_tasks ADD COLUMN riy_book_id INTEGER',
  'ALTER TABLE riy_books ADD COLUMN cover TEXT',
  'ALTER TABLE riy_books ADD COLUMN cover_v INTEGER',
  'ALTER TABLE users ADD COLUMN work_start TEXT',
  'ALTER TABLE users ADD COLUMN photo TEXT',
  'ALTER TABLE users ADD COLUMN photo_v INTEGER',
  'ALTER TABLE users ADD COLUMN staff_role TEXT',
  'ALTER TABLE courses ADD COLUMN fee INTEGER',
  'ALTER TABLE courses ADD COLUMN times TEXT',
  'ALTER TABLE payments ADD COLUMN ref TEXT',
  'ALTER TABLE book_deliveries ADD COLUMN book_id INTEGER',
  'ALTER TABLE bills ADD COLUMN kind TEXT',
  'ALTER TABLE class_log_notes ADD COLUMN hw TEXT',
  'ALTER TABLE class_log_notes ADD COLUMN achieve TEXT',
  'ALTER TABLE course_units ADD COLUMN book TEXT',
  'ALTER TABLE courses ADD COLUMN log_fields TEXT',
  'ALTER TABLE class_logs ADD COLUMN books TEXT',
  'ALTER TABLE class_logs ADD COLUMN extras TEXT',
  'ALTER TABLE enrollments ADD COLUMN fee INTEGER',
  'ALTER TABLE enrollments ADD COLUMN joined_at TEXT', // 반에 들어온 날 (그 전 과제는 안 보여요)
  'ALTER TABLE exam_scores ADD COLUMN published INTEGER NOT NULL DEFAULT 0', // 학생 새솔 노트에 공개
  'ALTER TABLE consultations ADD COLUMN subject TEXT',
  // 전화 상담 녹취 원문 + 다음 확인 날짜
  'ALTER TABLE consultations ADD COLUMN transcript TEXT',
  'ALTER TABLE consultations ADD COLUMN follow_up_date TEXT',
  // LEDDI 자동 과제 시간을 오후 5시 → 2시로 (한 번만: 나중에 원장님이 다시 바꾼 시간은 그대로)
  `UPDATE settings SET value = replace(value, '"time":"17:00"', '"time":"14:00"') WHERE key = 'leddi_auto' AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'leddi_time_fix1')`,
  `INSERT OR IGNORE INTO settings (key, value) VALUES ('leddi_time_fix1', '1')`,
  // 교재 숨기기 (목록·고르기 칸에서 안 보이게, 기록은 그대로)
  'ALTER TABLE books ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0',
  // 📑 시험지 분석: 학생 한 명 한 명에게 남기는 선생님 한마디 (개인별 분석)
  'ALTER TABLE analysis_answers ADD COLUMN comment TEXT',
  // 🧮 과제반(초등연산반 등): 답지 사진 + 학생 사진 AI 채점
  // 현금영수증 발급할 때 넣는 번호 (부모님 핸드폰·현금영수증 카드 번호 등, 매달 같은 번호)
  'ALTER TABLE students ADD COLUMN cr_no TEXT',
  // 반 운영 기간 (예: 내신분반은 내신대비 기간에만 출결·일지)
  'ALTER TABLE courses ADD COLUMN period_start TEXT',
  'ALTER TABLE courses ADD COLUMN period_end TEXT',
  'ALTER TABLE online_tasks ADD COLUMN ai_grade INTEGER',
  'ALTER TABLE online_tasks ADD COLUMN ak_keys TEXT',
  'ALTER TABLE hwi_subs ADD COLUMN ai_result TEXT',
  'ALTER TABLE hwi_subs ADD COLUMN ai_at TEXT',
  'ALTER TABLE hwi_subs ADD COLUMN ai_tries INTEGER',
  'ALTER TABLE messages ADD COLUMN kakao_state TEXT',
  'ALTER TABLE messages ADD COLUMN kakao_mid TEXT',
];

let initialized = false;

// 표·칸 설계가 바뀌었는지 알아보는 번호 (설계 글자에서 계산해요)
function schemaVersion() {
  const txt = SCHEMA.join('\n') + '\n--\n' + MIGRATIONS.join('\n');
  let h1 = 5381;
  for (let i = 0; i < txt.length; i++) h1 = ((h1 * 33) ^ txt.charCodeAt(i)) >>> 0;
  return `${txt.length}-${h1.toString(36)}`;
}
export async function ensureSchema(db) {
  if (initialized) return;
  // 설계가 지난번과 같으면 표 만들기·칸 추가를 건너뛰어요 (앱이 처음 켜질 때 1~3초 빨라져요)
  const ver = schemaVersion();
  try {
    const row = await db.prepare(`SELECT value FROM _meta WHERE key = 'schema'`).first();
    if (row && row.value === ver) { initialized = true; return; }
  } catch (e) { /* 처음이라 _meta 표가 없어요 */ }
  // 1) 표 만들기 (이미 있으면 그대로)
  await db.batch(SCHEMA.filter((sql) => !/CREATE INDEX/.test(sql)).map((sql) => db.prepare(sql)));
  // 2) 예전에 만든 데이터베이스에 새 칸이 없으면 추가 (이미 있으면 넘어감)
  for (const sql of MIGRATIONS) {
    try { await db.prepare(sql).run(); } catch (e) { /* 이미 있으면 그냥 넘어갑니다 */ }
  }
  // 3) 색인은 새 칸이 생긴 다음에 만들어요. 하나가 실패해도 앱은 멈추지 않아요.
  for (const sql of SCHEMA.filter((x) => /CREATE INDEX/.test(x))) {
    try { await db.prepare(sql).run(); } catch (e) { console.error('index', e && e.message); }
  }
  await db.prepare(`CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT)`).run();
  await db.prepare(`INSERT OR REPLACE INTO _meta (key, value) VALUES ('schema', ?)`).bind(ver).run();
  initialized = true;
}
