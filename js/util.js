/* 커미다이어리 — 공용 도구: 숫자·날짜·글자 정리, 아이콘, 데이터 정규화
   모든 데이터는 화면에 그리기 전에 여기 norm.* 를 거쳐요.
   그래서 이상한 숫자(1e308, 음수, 글자)나 깨진 날짜가 저장돼 있어도 화면이 멈추지 않아요. */
window.CD = window.CD || {};
{
  const CD = window.CD;
  const U = (CD.U = {});

  U.esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  U.isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  U.uid = (p = 'x') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  U.validId = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : '');
  U.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- 숫자 ---------- */
  U.MONEY_MAX = 100000000; // 1억 원
  U.clampInt = (v, min, max, def = 0) => {
    let n = typeof v === 'number' ? v : parseInt(String(v ?? '').replace(/[^\d-]/g, ''), 10);
    if (!Number.isFinite(n)) return def;
    n = Math.round(n);
    return Math.min(max, Math.max(min, n));
  };
  U.money = (v) => U.clampInt(v, 0, U.MONEY_MAX, 0);
  /** 입력칸 글자 → 금액. 숫자만 골라내고 1억에서 자름. 비어 있으면 null */
  U.parseMoney = (s) => {
    const digits = String(s ?? '').replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
    if (!digits) return null;
    const n = Number(digits);
    return Number.isFinite(n) ? Math.min(n, U.MONEY_MAX) : null;
  };
  U.moneyOver = (s) => {
    const digits = String(s ?? '').replace(/[^\d]/g, '');
    return digits.length > 0 && (digits.length > 9 || Number(digits) > U.MONEY_MAX);
  };
  U.comma = (n) => U.money(n).toLocaleString('ko-KR');
  U.won = (n) => U.comma(n) + '원';
  U.man = (n) => {
    n = U.money(n);
    if (n >= 10000) {
      const v = Math.round((n / 10000) * 10) / 10;
      return v.toLocaleString('ko-KR') + '만원';
    }
    return n.toLocaleString('ko-KR') + '원';
  };
  U.str = (v, max) => (typeof v === 'string' ? v : v == null ? '' : typeof v === 'number' && Number.isFinite(v) ? String(v) : '').slice(0, max);

  /* ---------- 날짜 (모두 기기 시간 기준, UTC로 읽지 않음) ---------- */
  U.pad = (n) => String(n).padStart(2, '0');
  U.ymd = (d) => `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`;
  U.today = () => U.ymd(new Date());
  U.isYmd = (s) => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    if (y < 2000 || y > 2100) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  };
  U.date = (s) => (U.isYmd(s) ? s : '');
  U.parseYmd = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  U.addDays = (s, n) => {
    const d = U.parseYmd(s);
    d.setDate(d.getDate() + n);
    return U.ymd(d);
  };
  U.diffDays = (a, b) => Math.round((U.parseYmd(b) - U.parseYmd(a)) / 86400000);
  U.dday = (s) => (U.isYmd(s) ? U.diffDays(U.today(), s) : null);
  U.ddayLabel = (n) => (n === 0 ? 'D-DAY' : n > 0 ? `D-${n}` : `D+${-n}`);
  U.WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  U.md = (s) => {
    if (!U.isYmd(s)) return '';
    const d = U.parseYmd(s);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  U.mdw = (s) => {
    if (!U.isYmd(s)) return '';
    const d = U.parseYmd(s);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 (${U.WEEK[d.getDay()]})`;
  };
  U.full = (s) => {
    if (!U.isYmd(s)) return '';
    const d = U.parseYmd(s);
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${U.WEEK[d.getDay()]}요일`;
  };
  U.ymKey = (y, m0) => `${y}-${U.pad(m0 + 1)}`; // m0: 0~11
  U.thisYm = () => U.today().slice(0, 7);
  U.isYm = (s) => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s) && U.isYmd(s + '-01');
  U.ymShift = (ym, n) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return U.ymKey(d.getFullYear(), d.getMonth());
  };
  U.ymLabel = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return `${y}년 ${m}월`;
  };
  U.ymEnd = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return U.ymd(new Date(y, m, 0));
  };
  U.hm = (t) => {
    const d = new Date(t);
    const h = d.getHours();
    return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${U.pad(d.getMinutes())}`;
  };

  U.debounce = (fn, ms) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };

  /* ---------- 아이콘 (SVG) ---------- */
  const P = {
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    board: '<rect x="3" y="4" width="5" height="16" rx="1.6"/><rect x="10" y="4" width="5" height="11" rx="1.6"/><rect x="17" y="4" width="4" height="14" rx="1.6"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18"/><path d="M6 6l9-3 1.5 3"/><circle cx="16.5" cy="15" r="1.3"/>',
    chart: '<path d="M3 20h18"/><rect x="5" y="11" width="3" height="7" rx="1"/><rect x="10.5" y="6" width="3" height="12" rx="1"/><rect x="16" y="13" width="3" height="5" rx="1"/>',
    chat: '<path d="M4 5.5h16v10.5H10l-5 4v-4H4z"/><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01"/>',
    gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
    send: '<path d="M4 12 20 4l-5 16-3.5-6.5z"/><path d="M11.5 13.5 20 4"/>',
    stop: '<rect x="7" y="7" width="10" height="10" rx="2.2"/>',
    down: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
    up: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
    search: '<circle cx="11" cy="11" r="6.2"/><path d="m20 20-4.6-4.6"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/>',
    spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16v4M16.5 18h4"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.7"/><path d="m21 16-5-5-9 8"/>',
    note: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    edit: '<path d="M4 20h4L19.5 8.5l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    wrench: '<path d="M14.5 5.5a4.5 4.5 0 0 0 5 5.6l-8.9 8.9a2.1 2.1 0 0 1-3-3l8.9-8.9a4.5 4.5 0 0 1-2-2.6z"/>',
    undo: '<path d="M9 5 4 10l5 5"/><path d="M4 10h10.5a5 5 0 0 1 0 10H11"/>',
    minus: '<path d="M5 12h14"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    cloud: '<path d="M7 18.5h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18.5z"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
  };
  U.icon = (name, size = 22, cls = '') =>
    `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

  /* 기본 비서 프로필 (토끼) */
  U.DEFAULT_AVATAR =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#FFE58A"/><g stroke="#3A1E2C" stroke-width="3"><path d="M33 40C26 22 28 8 35 8s10 16 8 32" fill="#fff"/><path d="M63 40c7-18 5-32-2-32s-10 16-8 32" fill="#fff"/><ellipse cx="48" cy="60" rx="27" ry="24" fill="#fff"/></g><path d="M34 37c-3-12-2-21 1-21s5 10 4 21M62 37c3-12 2-21-1-21s-5 10-4 21" fill="#FF9EC3"/><circle cx="38" cy="58" r="3.4" fill="#3A1E2C"/><circle cx="58" cy="58" r="3.4" fill="#3A1E2C"/><ellipse cx="31" cy="67" rx="5" ry="3" fill="#FF9EC3"/><ellipse cx="65" cy="67" rx="5" ry="3" fill="#FF9EC3"/><path d="M44 66q4 4 8 0" fill="none" stroke="#3A1E2C" stroke-width="3" stroke-linecap="round"/></svg>`
    );
  U.safeAvatar = (s) => (typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 200000 ? s : '');

  /* ---------- 고정 목록 ---------- */
  CD.STAGES = [
    { key: 'wait', label: '대기', long: '작업 대기' },
    { key: 'rough', label: '러프', long: '러프 작업 중' },
    { key: 'line', label: '선화', long: '선화 작업 중' },
    { key: 'color', label: '채색', long: '채색 작업 중' },
    { key: 'bg', label: '배경', long: '배경 작업 중' },
    { key: 'done', label: '완료', long: '작업 완료' },
  ];
  CD.STAGE_KEYS = CD.STAGES.map((s) => s.key);
  CD.stageOf = (k) => CD.STAGES.find((s) => s.key === k) || CD.STAGES[0];
  CD.OPTIONS = [
    { key: 'private', label: '샘플 비공개', short: '비공개' },
    { key: 'complex', label: '복잡도 추가금', short: '복잡도' },
    { key: 'quality', label: '퀄리티업', short: '퀄업' },
    { key: 'rush', label: '빠른 마감', short: '빠른마감' },
  ];
  CD.IN_CATS = ['커미션', '후원', '굿즈', '외주', '기타 수입'];
  CD.OUT_CATS = ['프로그램·구독', '재료·장비', '수수료', '홍보', '기타 지출'];
  /* provider: anthropic = Anthropic API 키, google = Gemini API 키(Google AI Studio) */
  CD.MODELS = [
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (기본, 제일 똑똑해요)', provider: 'anthropic' },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (빠르고 균형 잡힘)', provider: 'anthropic' },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (가장 빠르고 저렴)', provider: 'anthropic' },
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (깊게 생각해요)', provider: 'google' },
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon (빠르고 똑똑해요)', provider: 'google' },
  ];
  CD.PROVIDERS = {
    anthropic: { name: 'Claude', keyLabel: 'Anthropic API 키', ph: 'sk-ant-...', where: 'Claude Console(platform.claude.com) → API Keys' },
    google: { name: 'Gemini', keyLabel: 'Gemini API 키', ph: 'AIza...', where: 'Google AI Studio(aistudio.google.com) → Get API key' },
  };
  CD.providerOf = (id) => (CD.MODELS.find((m) => m.id === id) || CD.MODELS[0]).provider;
  /** 모델 고르기 <option>들 (Claude / Gemini 묶음) */
  CD.modelOptions = (sel) =>
    Object.keys(CD.PROVIDERS)
      .map((p) => `<optgroup label="${CD.PROVIDERS[p].name}">${CD.MODELS.filter((m) => m.provider === p).map((m) => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${m.label}</option>`).join('')}</optgroup>`)
      .join('');

  /** 배경 없음이면 배경 단계를 건너뛴 작업 단계 목록 */
  CD.workSteps = (c) => CD.STAGES.filter((s) => s.key !== 'wait' && s.key !== 'done' && !(c.noBg && s.key === 'bg'));
  CD.progress = (c) => {
    if (c.stage === 'done') return 1;
    if (c.stage === 'wait') return 0;
    const steps = CD.workSteps(c);
    const i = steps.findIndex((s) => s.key === c.stage);
    return i < 0 ? 0 : i / steps.length;
  };
  CD.nextStage = (c) => {
    const order = ['wait', ...CD.workSteps(c).map((s) => s.key), 'done'];
    const i = order.indexOf(c.stage);
    return order[Math.min(order.length - 1, Math.max(0, i) + 1)];
  };
  CD.prevStage = (c) => {
    const order = ['wait', ...CD.workSteps(c).map((s) => s.key), 'done'];
    const i = order.indexOf(c.stage);
    return order[Math.max(0, i - 1)];
  };
  CD.total = (c) => {
    let t = c.base;
    for (const o of CD.OPTIONS) if (c.opts[o.key].on && c.opts[o.key].amt) t += c.opts[o.key].amt;
    return Math.min(t, U.MONEY_MAX);
  };

  /* ---------- 데이터 정규화: 무엇이 들어와도 안전한 모양으로 ---------- */
  const N = (CD.norm = {});
  const T_MAX = 4102444800000; // 2100년
  const ts = (v) => U.clampInt(v, 0, T_MAX, Date.now());

  N.commission = (raw) => {
    if (!U.isObj(raw)) return null;
    const o = raw;
    const opts = {};
    for (const op of CD.OPTIONS) {
      const v = U.isObj(o.opts) && U.isObj(o.opts[op.key]) ? o.opts[op.key] : {};
      const amt = v.amt == null || v.amt === '' ? null : U.money(v.amt);
      opts[op.key] = { on: v.on === true, amt: amt === 0 ? null : amt };
    }
    const noBg = o.noBg === true;
    let stage = CD.STAGE_KEYS.includes(o.stage) ? o.stage : 'wait';
    if (noBg && stage === 'bg') stage = 'color';
    const checklist = Array.isArray(o.checklist)
      ? o.checklist
          .slice(0, 40)
          .filter(U.isObj)
          .map((t) => ({ id: U.validId(t.id) || U.uid('k'), text: U.str(t.text, 120), done: t.done === true }))
          .filter((t) => t.text.trim())
      : [];
    return {
      id: U.validId(o.id) || U.uid('c'),
      client: U.str(o.client, 40).trim() || '이름 없음',
      typeName: U.str(o.typeName, 30).trim(),
      base: U.money(o.base),
      opts,
      stage,
      noBg,
      received: U.date(o.received),
      deadline: U.date(o.deadline),
      doneDate: U.date(o.doneDate),
      notes: U.str(o.notes, 5000),
      checklist,
      sample: o.sample === true,
      created: ts(o.created),
      updated: ts(o.updated),
    };
  };

  N.ledger = (raw) => {
    if (!U.isObj(raw)) return null;
    const kind = raw.kind === 'out' ? 'out' : 'in';
    return {
      id: U.validId(raw.id) || U.uid('l'),
      date: U.date(raw.date) || U.today(),
      kind,
      amount: U.money(raw.amount),
      cat: U.str(raw.cat, 20).trim() || (kind === 'in' ? '커미션' : '기타 지출'),
      memo: U.str(raw.memo, 200),
      cid: U.validId(raw.cid),
      sample: raw.sample === true,
      created: ts(raw.created),
    };
  };

  N.todo = (raw) => {
    if (!U.isObj(raw)) return null;
    return {
      id: U.validId(raw.id) || U.uid('t'),
      text: U.str(raw.text, 200).trim() || '(내용 없음)',
      date: U.date(raw.date),
      done: raw.done === true,
      cid: U.validId(raw.cid),
      sample: raw.sample === true,
      created: ts(raw.created),
    };
  };

  N.type = (raw) => {
    if (!U.isObj(raw)) return null;
    const name = U.str(raw.name, 30).trim();
    if (!name) return null;
    return { id: U.validId(raw.id) || U.uid('y'), name, price: U.money(raw.price), sample: raw.sample === true };
  };

  N.settings = (raw) => {
    const o = U.isObj(raw) ? raw : {};
    const b = U.isObj(o.bot) ? o.bot : {};
    const od = U.isObj(o.optDefaults) ? o.optDefaults : {};
    const optDefaults = {};
    for (const op of CD.OPTIONS) {
      const v = U.isObj(od[op.key]) ? od[op.key] : {};
      const amt = v.amt == null || v.amt === '' ? null : U.money(v.amt);
      optDefaults[op.key] = { amt: amt === 0 ? null : amt, rate: U.clampInt(v.rate, 0, 100, 0) };
    }
    const types = Array.isArray(o.types) ? o.types.slice(0, 30).map(N.type).filter(Boolean) : [];
    const plans = {};
    if (U.isObj(o.plans)) {
      const keys = Object.keys(o.plans).filter(U.isYm).sort().slice(-24);
      for (const k of keys) {
        const p = U.isObj(o.plans[k]) ? o.plans[k] : {};
        const clean = {};
        for (const [tid, n] of Object.entries(p)) if (U.validId(tid)) clean[tid] = U.clampInt(n, 0, 999, 0);
        plans[k] = clean;
      }
    }
    const v = U.isObj(o.view) ? o.view : {};
    return {
      bot: {
        name: U.str(b.name, 20).trim() || '모모',
        call: U.str(b.call, 20).trim() || '작가님',
        prompt: U.str(b.prompt, 3000),
        length: b.length === 'normal' ? 'normal' : 'short',
        speed: b.speed === 'default' ? 'default' : 'quick',
        model: CD.MODELS.some((m) => m.id === b.model) ? b.model : CD.MODELS[0].id,
      },
      goal: U.money(o.goal),
      optDefaults,
      types,
      plans,
      view: { board: v.board === 'table' ? 'table' : 'board', hideDone: v.hideDone === true, sort: ['deadline', 'recent', 'price', 'name'].includes(v.sort) ? v.sort : 'deadline' },
      welcomed: o.welcomed === true,
    };
  };

  N.msg = (raw) => {
    if (!U.isObj(raw)) return null;
    const role = ['me', 'bot', 'sys'].includes(raw.role) ? raw.role : null;
    if (!role) return null;
    const text = U.str(raw.text, 4000);
    if (!text.trim()) return null;
    return { id: U.validId(raw.id) || U.uid('m'), role, text, t: ts(raw.t), err: raw.err === true };
  };

  /** 받은 돈(가계부에 연결된 수입) */
  CD.paidFor = (cid, ledger) => {
    let s = 0;
    for (const l of ledger) if (l.cid === cid && l.kind === 'in') s += l.amount;
    return Math.min(s, U.MONEY_MAX);
  };
}
