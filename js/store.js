/* 커미다이어리 — 저장소
   claude.ai 아티팩트로 열면: 내 계정의 비공개 칸(data/users/<내 id>/)에 저장 → 폰·패드 어디서 열어도 같은 데이터
   그냥 파일/일반 사이트로 열면: 이 기기의 브라우저(localStorage)에 저장 */
{
  const CD = window.CD;
  const { U, norm } = CD;
  const KINDS = { commissions: norm.commission, ledger: norm.ledger, todos: norm.todo };
  const LS = 'commi-diary.v1.';

  const S = {
    mode: 'loading', // 'cloud' | 'local'
    cloudNote: '',
    readOnly: false,
    data: { commissions: new Map(), ledger: new Map(), todos: new Map() },
    settings: norm.settings({}),
    chat: [],
    avatar: '',
    pending: 0,
    lastError: '',
    listeners: new Set(),
  };
  CD.Store = S;

  S.ver = 0;
  const notify = (what) => {
    S.ver++;
    for (const fn of S.listeners) {
      try {
        fn(what);
      } catch (e) {
        console.error(e);
      }
    }
  };
  S.on = (fn) => S.listeners.add(fn);

  /* ---------- localStorage ---------- */
  const lsGet = (k) => {
    try {
      const s = localStorage.getItem(LS + k);
      return s ? JSON.parse(s) : null;
    } catch (e) {
      return null;
    }
  };
  const lsSet = (k, v) => {
    try {
      localStorage.setItem(LS + k, JSON.stringify(v));
      return true;
    } catch (e) {
      S.lastError = '이 기기에 저장 공간이 부족해요. 백업을 받고 오래된 기록을 정리해 주세요.';
      notify('error');
      return false;
    }
  };
  S.lsGet = lsGet;
  S.lsSet = lsSet;

  const fill = (kind, arr) => {
    const m = new Map();
    if (Array.isArray(arr))
      for (const raw of arr) {
        try {
          const v = KINDS[kind](raw);
          if (v) m.set(v.id, v);
        } catch (e) {
          /* 망가진 한 줄은 건너뜀 */
        }
      }
    return m;
  };
  const cleanChat = (arr) => (Array.isArray(arr) ? arr.map(norm.msg).filter(Boolean).slice(-200) : []);

  function initLocal(note) {
    S.mode = 'local';
    S.cloudNote = note || '';
    for (const k of Object.keys(KINDS)) S.data[k] = fill(k, lsGet(k));
    S.settings = norm.settings(lsGet('settings'));
    S.chat = cleanChat(lsGet('chat'));
    S.avatar = U.safeAvatar(lsGet('avatar'));
  }
  const saveLocal = {};
  for (const k of Object.keys(KINDS)) saveLocal[k] = U.debounce(() => lsSet(k, [...S.data[k].values()]), 120);
  saveLocal.settings = U.debounce(() => lsSet('settings', S.settings), 120);
  saveLocal.chat = U.debounce(() => lsSet('chat', S.chat), 200);
  saveLocal.avatar = () => lsSet('avatar', S.avatar);

  /* ---------- 클라우드 (아티팩트 db) ---------- */
  const queues = new Map();
  function errText(e) {
    const c = e && e.code;
    if (c === 'quota_exceeded') return '저장 공간이 가득 찼어요. 오래된 기록이나 채팅을 지워 주세요.';
    if (c === 'resource_exhausted') return '저장 요청이 너무 많아요. 잠깐 뒤에 다시 해 주세요.';
    if (c === 'revoked' || c === 'not_granted') return '저장 권한이 사라졌어요. 페이지를 다시 열어 주세요.';
    if (c === 'invalid_argument') return '저장하지 못했어요. (이 계정은 읽기만 가능하거나 내용이 너무 커요)';
    return '저장 중 문제가 생겼어요. 인터넷 연결을 확인해 주세요.';
  }
  async function runQueue(key, ref, q) {
    q.running = true;
    while (q.next) {
      const op = q.next;
      q.next = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (op.type === 'set') await ref.set(op.data);
          else await ref.delete();
          break;
        } catch (e) {
          if (e && e.code === 'unavailable' && attempt === 0) {
            await U.sleep(600 + Math.random() * 900);
            continue;
          }
          if (e && (e.code === 'revoked' || e.code === 'invalid_argument')) S.readOnly = e.code === 'revoked' || S.readOnly;
          S.lastError = errText(e);
          notify('error');
          break;
        }
      }
    }
    q.running = false;
    queues.delete(key);
    S.pending = queues.size;
    notify('sync');
  }
  function queueWrite(ref, op) {
    const key = ref.path;
    let q = queues.get(key);
    if (!q) {
      q = { running: false, next: null };
      queues.set(key, q);
    }
    q.next = op; // 같은 문서에 쌓인 쓰기는 마지막 것만 보냄
    S.pending = queues.size;
    notify('sync');
    if (!q.running) runQueue(key, ref, q);
  }

  async function initCloud(db, uid) {
    const base = 'data/users/' + uid;
    const refs = {
      settings: db.doc(base + '/settings'),
      chat: db.doc(base + '/chat'),
      avatar: db.doc(base + '/avatar'),
    };
    const app = db.doc(base + '/app');
    const cols = {};
    for (const k of Object.keys(KINDS)) cols[k] = app.collection(k);
    S.refs = refs;
    S.cols = cols;
    S.mode = 'cloud';

    const firstLoads = [];
    const once = () => {
      let done;
      const p = new Promise((r) => (done = r));
      firstLoads.push(p);
      return done;
    };
    const onErr = (done) => (e) => {
      S.lastError = errText(e);
      notify('error');
      done();
    };
    for (const k of Object.keys(KINDS)) {
      const done = once();
      cols[k].onSnapshot((snap) => {
        const m = new Map();
        for (const d of snap.docs) {
          try {
            const v = KINDS[k]({ ...(d.data() || {}), id: d.id });
            if (v) m.set(d.id, v);
          } catch (e) {
            /* 건너뜀 */
          }
        }
        S.data[k] = m;
        if (!snap.metadata.fromCache) done();
        notify(k);
      }, onErr(done));
    }
    const docSub = (name, apply) => {
      const done = once();
      refs[name].onSnapshot((snap) => {
        try {
          apply(snap.exists ? snap.data() || {} : null);
        } catch (e) {
          /* 무시 */
        }
        if (!snap.metadata.fromCache) done();
        notify(name);
      }, onErr(done));
    };
    docSub('settings', (d) => (S.settings = norm.settings(d)));
    docSub('chat', (d) => (S.chat = cleanChat(d && d.msgs)));
    docSub('avatar', (d) => (S.avatar = U.safeAvatar(d && d.data)));

    // 10초 안에 다 못 받으면 우선 화면을 열고, 받는 대로 채움
    let slow = false;
    await Promise.race([Promise.all(firstLoads), U.sleep(10000).then(() => (slow = true))]);
    if (slow) {
      S.lastError = '서버에서 데이터를 받는 중이에요. 잠시 뒤 자동으로 채워져요.';
      notify('error');
    }
  }

  S.init = async () => {
    const hasClaude = typeof window.claude === 'object' && window.claude && typeof window.claude.use === 'function';
    if (hasClaude) {
      try {
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        const uid = db && user ? await user.id() : null;
        if (db && uid) {
          await initCloud(db, uid);
          return;
        }
        initLocal('이 화면에서는 계정 저장을 쓸 수 없어서 이 기기에만 저장해요.');
        return;
      } catch (e) {
        initLocal('계정 저장 연결에 실패해서 이 기기에만 저장해요.');
        return;
      }
    }
    initLocal();
  };

  /* ---------- 읽기 ---------- */
  S.all = (kind) => [...S.data[kind].values()];
  S.get = (kind, id) => S.data[kind].get(id) || null;

  /* ---------- 쓰기 (항상 정규화 후 저장) ---------- */
  S.put = (kind, item) => {
    const v = KINDS[kind](item);
    if (!v) return null;
    S.data[kind].set(v.id, v);
    if (S.mode === 'cloud') queueWrite(S.cols[kind].doc(v.id), { type: 'set', data: v });
    else saveLocal[kind]();
    notify(kind);
    return v;
  };
  S.remove = (kind, id) => {
    if (!S.data[kind].has(id)) return;
    S.data[kind].delete(id);
    if (S.mode === 'cloud') queueWrite(S.cols[kind].doc(id), { type: 'delete' });
    else saveLocal[kind]();
    notify(kind);
  };
  S.setSettings = (next) => {
    S.settings = norm.settings(next);
    if (S.mode === 'cloud') queueWrite(S.refs.settings, { type: 'set', data: S.settings });
    else saveLocal.settings();
    notify('settings');
  };
  S.patchSettings = (fn) => {
    const copy = JSON.parse(JSON.stringify(S.settings));
    fn(copy);
    S.setSettings(copy);
  };
  S.setChat = (msgs) => {
    let arr = cleanChat(msgs);
    // 한 문서 256KB 제한: 넉넉히 180KB 안으로 오래된 것부터 줄임
    while (arr.length > 10 && JSON.stringify(arr).length > 180000) arr = arr.slice(10);
    S.chat = arr;
    if (S.mode === 'cloud') queueWrite(S.refs.chat, { type: 'set', data: { msgs: arr } });
    else saveLocal.chat();
    notify('chat');
  };
  S.setAvatar = (dataUrl) => {
    S.avatar = U.safeAvatar(dataUrl);
    if (S.mode === 'cloud') queueWrite(S.refs.avatar, { type: 'set', data: { data: S.avatar } });
    else saveLocal.avatar();
    notify('avatar');
  };

  /* 여러 개 한꺼번에 (가져오기·예시·지우기) — 동시에 3개씩 */
  S.bulk = async (ops, onStep) => {
    let i = 0;
    const next = async () => {
      while (i < ops.length) {
        const op = ops[i++];
        if (op.del) S.remove(op.kind, op.id);
        else S.put(op.kind, op.item);
        if (S.mode === 'cloud') await U.sleep(60);
        if (onStep) onStep(i, ops.length);
      }
    };
    await Promise.all([next(), next(), next()]);
  };

  /* ---------- 백업 · 복구 ---------- */
  S.exportAll = () => ({
    app: 'commi-diary',
    version: 1,
    exportedAt: new Date().toISOString(),
    commissions: S.all('commissions'),
    ledger: S.all('ledger'),
    todos: S.all('todos'),
    settings: S.settings,
    chat: S.chat,
    avatar: S.avatar,
  });

  /** 백업 파일 내용 검사: 몇 개가 살아남는지 */
  S.inspectBackup = (obj) => {
    if (!U.isObj(obj)) return null;
    const out = {};
    for (const k of Object.keys(KINDS)) out[k] = Array.isArray(obj[k]) ? obj[k].map((r) => { try { return KINDS[k](r); } catch (e) { return null; } }).filter(Boolean) : [];
    out.settings = U.isObj(obj.settings) ? norm.settings(obj.settings) : null;
    out.chat = cleanChat(obj.chat);
    out.avatar = U.safeAvatar(obj.avatar);
    return out;
  };

  S.importAll = async (clean, replace, onStep) => {
    const ops = [];
    if (replace) for (const k of Object.keys(KINDS)) for (const id of S.data[k].keys()) if (!clean[k].some((x) => x.id === id)) ops.push({ kind: k, id, del: true });
    for (const k of Object.keys(KINDS)) for (const item of clean[k]) ops.push({ kind: k, item });
    await S.bulk(ops, onStep);
    if (clean.settings) S.setSettings(clean.settings);
    if (clean.chat.length && (replace || !S.chat.length)) S.setChat(clean.chat);
    if (clean.avatar) S.setAvatar(clean.avatar);
  };

  /** 데이터 점검: 모든 기록을 다시 정리해서, 바뀐 것만 다시 저장 */
  S.repair = async () => {
    let fixed = 0;
    const ops = [];
    for (const k of Object.keys(KINDS)) {
      for (const item of S.data[k].values()) {
        const before = JSON.stringify(item);
        const v = KINDS[k](JSON.parse(before));
        if (!v) {
          ops.push({ kind: k, id: item.id, del: true });
          fixed++;
        } else if (JSON.stringify(v) !== before) {
          ops.push({ kind: k, item: v });
          fixed++;
        }
      }
    }
    // 가계부에 연결된 커미션이 지워졌으면 연결만 풂
    for (const l of S.data.ledger.values()) {
      if (l.cid && !S.data.commissions.has(l.cid)) {
        ops.push({ kind: 'ledger', item: { ...l, memo: l.memo || '(지운 커미션)', cid: '' } });
        fixed++;
      }
    }
    await S.bulk(ops);
    S.setSettings(S.settings);
    S.setChat(S.chat);
    return fixed;
  };

  S.wipe = async (onlySample) => {
    const ops = [];
    for (const k of Object.keys(KINDS)) for (const v of S.data[k].values()) if (!onlySample || v.sample) ops.push({ kind: k, id: v.id, del: true });
    await S.bulk(ops);
    if (onlySample) {
      S.patchSettings((s) => {
        const ids = new Set(s.types.filter((t) => t.sample).map((t) => t.id));
        s.types = s.types.filter((t) => !t.sample);
        for (const p of Object.values(s.plans)) for (const id of Object.keys(p)) if (ids.has(id)) delete p[id];
      });
    } else {
      S.setSettings({ welcomed: true });
      S.setChat([]);
      S.setAvatar('');
    }
  };
  S.hasSample = () => Object.keys(KINDS).some((k) => S.all(k).some((v) => v.sample)) || S.settings.types.some((t) => t.sample);
}
