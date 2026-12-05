/* 커미다이어리 — 화면과 동작 */
{
  const CD = window.CD;
  const { U, STAGES, OPTIONS } = CD;
  const S = CD.Store;
  const AI = CD.AI;
  const esc = U.esc;
  const ic = U.icon;
  const $ = (sel, el = document) => el.querySelector(sel);

  const TABS = [
    { key: 'home', label: '오늘', icon: 'home' },
    { key: 'cal', label: '캘린더', icon: 'cal' },
    { key: 'board', label: '커미션', icon: 'board' },
    { key: 'money', label: '가계부', icon: 'wallet' },
    { key: 'forecast', label: '매출', icon: 'chart' },
    { key: 'chat', label: '비서', icon: 'chat' },
  ];
  const TAB_KEYS = TABS.map((t) => t.key);
  const UI = {
    tab: 'home',
    calYm: U.thisYm(),
    calDay: U.today(),
    moneyYm: U.thisYm(),
    fcYm: U.thisYm(),
    q: '',
    busy: false,
    ctl: null,
    streamText: '',
    undo: new Map(),
    ready: false,
  };
  CD.UI = UI;

  /* ================= 계산 ================= */
  const commissions = () => S.all('commissions');
  const ledgerAll = () => S.all('ledger');
  const active = () => commissions().filter((c) => c.stage !== 'done');
  let paidCache = { v: -1, m: new Map() };
  const paidOf = (cid) => {
    if (paidCache.v !== S.ver) {
      const m = new Map();
      for (const l of S.data.ledger.values()) if (l.cid && l.kind === 'in') m.set(l.cid, Math.min(U.MONEY_MAX, (m.get(l.cid) || 0) + l.amount));
      paidCache = { v: S.ver, m };
    }
    return paidCache.m.get(cid) || 0;
  };
  const byDeadline = (a, b) => (a.deadline || '9999-99').localeCompare(b.deadline || '9999-99') || a.created - b.created;

  /** 한 달 돈 계산 (가계부 + 매출 예측 공용) */
  CD.calcMonth = (ym) => {
    const set = S.settings;
    const cur = U.thisYm();
    const isPast = ym < cur;
    const isCur = ym === cur;
    const end = U.ymEnd(ym);
    const all = ledgerAll();
    const rows = all.filter((l) => l.date.slice(0, 7) === ym);
    let inSum = 0;
    let outSum = 0;
    const inCat = {};
    const outCat = {};
    for (const l of rows) {
      if (l.kind === 'in') {
        inSum += l.amount;
        inCat[l.cat] = (inCat[l.cat] || 0) + l.amount;
      } else {
        outSum += l.amount;
        outCat[l.cat] = (outCat[l.cat] || 0) + l.amount;
      }
    }
    let due = 0;
    const dueList = [];
    if (!isPast) {
      for (const c of commissions()) {
        const total = CD.total(c);
        const bal = total - paidOf(c.id);
        if (bal <= 0) continue;
        const inc = isCur ? !c.deadline || c.deadline <= end : c.deadline && c.deadline.slice(0, 7) === ym;
        if (inc) {
          due += bal;
          dueList.push({ c, bal });
        }
      }
      dueList.sort((a, b) => byDeadline(a.c, b.c));
    }
    let avgAdd = 0;
    for (const o of OPTIONS) {
      const d = set.optDefaults[o.key];
      if (d.amt && d.rate) avgAdd += (d.amt * d.rate) / 100;
    }
    avgAdd = Math.round(avgAdd);
    const plan = set.plans[ym] || {};
    let planSum = 0;
    let slots = 0;
    const typeRows = set.types.map((t) => {
      const n = plan[t.id] || 0;
      const used = commissions().filter((c) => c.typeName === t.name && (c.received || U.ymd(new Date(c.created))).slice(0, 7) === ym).length;
      const left = Math.max(0, n - used);
      const sub = left * (t.price + avgAdd);
      if (!isPast) planSum += sub;
      slots += n;
      return { t, n, used, left, sub };
    });
    planSum = Math.min(planSum, U.MONEY_MAX * 10);
    const low = inSum + due;
    return { ym, isPast, isCur, inSum, outSum, net: inSum - outSum, inCat, outCat, due, dueList, avgAdd, typeRows, plan: planSum, slots, low, high: low + planSum, goal: set.goal, rows };
  };

  /* ================= 공통 조각 ================= */
  const avatarSrc = () => S.avatar || U.DEFAULT_AVATAR;
  const ddayChip = (c) => {
    if (c.stage === 'done') return `<span class="dday done">완료</span>`;
    const d = U.dday(c.deadline);
    if (d == null) return `<span class="dday none">마감 미정</span>`;
    const cls = d < 0 ? 'late' : d === 0 ? 'today' : d <= 3 ? 'soon' : '';
    return `<span class="dday ${cls}">${U.ddayLabel(d)}</span>`;
  };
  const stepBar = (c, big) => {
    const steps = CD.workSteps(c);
    const cur = c.stage;
    const idx = cur === 'done' ? steps.length : cur === 'wait' ? -1 : steps.findIndex((s) => s.key === cur);
    return `<div class="steps ${big ? 'big' : ''}" aria-label="${esc(CD.stageOf(cur).long)}">${steps
      .map((s, i) => `<span class="step st-${s.key} ${i < idx ? 'on' : i === idx ? 'now' : ''}"><i></i><b>${s.label}</b></span>`)
      .join('')}</div>`;
  };
  const optChips = (c) =>
    OPTIONS.filter((o) => c.opts[o.key].on)
      .map((o) => `<span class="chip opt-${o.key}">${o.short}${c.opts[o.key].amt ? ' +' + U.man(c.opts[o.key].amt) : ''}</span>`)
      .join('');
  const payBadge = (c) => {
    const total = CD.total(c);
    if (!total) return '';
    const paid = paidOf(c.id);
    if (paid >= total) return `<span class="chip paid">입금 완료</span>`;
    if (paid > 0) return `<span class="chip part">${U.man(total - paid)} 남음</span>`;
    return `<span class="chip unpaid">미입금</span>`;
  };
  const safeMap = (arr, fn) =>
    arr
      .map((x) => {
        try {
          return fn(x);
        } catch (e) {
          console.error(e);
          return `<div class="broken">표시하지 못한 기록이 하나 있어요. <button class="link" data-act="repair">데이터 점검</button></div>`;
        }
      })
      .join('');

  const cCard = (c, opts = {}) => `
    <article class="cc ${c.stage === 'done' ? 'is-done' : ''}" data-act="open-c" data-id="${c.id}" tabindex="0">
      <div class="cc-top">
        ${ddayChip(c)}
        <h3 class="cc-name">${esc(c.client)}</h3>
        <span class="cc-price">${U.won(CD.total(c))}</span>
      </div>
      <div class="cc-meta">${esc(c.typeName || '타입 없음')} · ${esc(CD.stageOf(c.stage).long)}${c.deadline ? ' · ' + U.md(c.deadline) + ' 마감' : ''}</div>
      ${stepBar(c)}
      <div class="cc-foot">
        <div class="chips">${optChips(c)}${payBadge(c)}${c.notes ? `<span class="chip memo">${ic('note', 14)} 메모</span>` : ''}</div>
        ${opts.noNext || c.stage === 'done' ? '' : `<button class="btn tiny pink" data-act="next-stage" data-id="${c.id}">${esc(CD.stageOf(CD.nextStage(c)).label)}${c.stage === 'wait' ? ' 시작' : CD.nextStage(c) === 'done' ? '' : '로'} ${ic('right', 14)}</button>`}
      </div>
    </article>`;

  const todoRow = (t) => {
    const late = !t.done && t.date && t.date < U.today();
    const c = t.cid ? S.get('commissions', t.cid) : null;
    return `<li class="todo ${t.done ? 'done' : ''}">
      <button class="check ${t.done ? 'on' : ''}" role="checkbox" aria-checked="${t.done}" data-act="todo-toggle" data-id="${t.id}" aria-label="완료 표시">${ic('check', 16)}</button>
      <button class="todo-text" data-act="todo-edit" data-id="${t.id}"><span>${esc(t.text)}</span>${t.date ? `<small class="${late ? 'late' : ''}">${late ? '지남 · ' : ''}${U.mdw(t.date)}</small>` : ''}${c ? `<small>${esc(c.client)}님</small>` : ''}</button>
    </li>`;
  };

  const monthNav = (act, ym) => `
    <div class="month-nav">
      <button class="icon-btn" data-act="${act}" data-d="-1" aria-label="이전 달">${ic('left')}</button>
      <h1 class="month-title">${U.ymLabel(ym)}</h1>
      <button class="icon-btn" data-act="${act}" data-d="1" aria-label="다음 달">${ic('right')}</button>
      ${ym !== U.thisYm() ? `<button class="btn tiny" data-act="${act}" data-d="0">이번 달</button>` : ''}
    </div>`;

  /* ================= 화면: 오늘 ================= */
  const tipText = () => {
    const call = S.settings.bot.call;
    const act = active().filter((c) => c.deadline).sort(byDeadline);
    const late = act.filter((c) => c.deadline < U.today());
    const today = act.filter((c) => c.deadline === U.today());
    const soon = act.filter((c) => {
      const d = U.dday(c.deadline);
      return d > 0 && d <= 3;
    });
    const todos = S.all('todos').filter((t) => !t.done && t.date && t.date <= U.today());
    if (late.length) return `${call}, ${late[0].client}님 마감이 ${-U.dday(late[0].deadline)}일 지났어요. 일정 다시 잡아 볼까요?`;
    if (today.length) return `오늘은 ${today.map((c) => c.client + '님').join(', ')} 마감 날이에요! 조금만 더 힘내요.`;
    if (soon.length) return `${soon[0].client}님 마감이 ${U.ddayLabel(U.dday(soon[0].deadline))}예요. 지금 ${CD.stageOf(soon[0].stage).label} 단계예요.`;
    if (todos.length) return `오늘 할 일이 ${todos.length}개 남았어요. 하나씩 끝내 봐요.`;
    if (!commissions().length) return `${call}, 커미션을 하나 넣어 주면 마감이랑 돈 계산을 제가 챙길게요.`;
    return '급한 마감은 없어요. 오늘은 여유롭게 그려요.';
  };

  const VIEWS = {};
  VIEWS.home = () => {
    const today = U.today();
    const act = active();
    const dueToday = act.filter((c) => c.deadline === today).length;
    const weekEnd = U.addDays(today, 6);
    const dueWeek = act.filter((c) => c.deadline && c.deadline >= today && c.deadline <= weekEnd).length;
    const late = act.filter((c) => c.deadline && c.deadline < today).length;
    const list = act.slice().sort(byDeadline).slice(0, 6);
    const todos = S.all('todos')
      .filter((t) => !t.done || t.date === today)
      .sort((a, b) => (a.done - b.done) || (a.date || '9999').localeCompare(b.date || '9999'))
      .slice(0, 8);
    const f = CD.calcMonth(U.thisYm());
    const counts = STAGES.map((s) => ({ s, n: commissions().filter((c) => c.stage === s.key).length }));
    const empty = !commissions().length && !S.all('ledger').length && !S.all('todos').length;
    return `
    <section class="hero">
      <p class="hero-date">${esc(U.full(today))}</p>
      <h1 class="hero-title"><span class="nowrap">오늘 마감 <em>${dueToday}</em>건</span> · <span class="nowrap">이번 주 <em>${dueWeek}</em>건</span>${late ? ` · <span class="late nowrap">지남 ${late}건</span>` : ''}</h1>
      <button class="bot-tip" data-act="go" data-tab="chat">
        <img src="${esc(avatarSrc())}" alt="" width="52" height="52">
        <span class="bubble"><b>${esc(S.settings.bot.name)}</b>${esc(tipText())}</span>
      </button>
    </section>
    ${S.hasSample() ? `<div class="banner">${ic('spark', 18)}<span>지금 보이는 건 <b>예시 데이터</b>예요.</span><button class="btn tiny" data-act="wipe-sample">예시 지우기</button></div>` : ''}
    ${empty && !S.settings.welcomed ? `
      <section class="card welcome">
        <h2>커미다이어리에 어서 와요</h2>
        <p>커미션 마감, 진행도, 입금, 이번 달 매출까지 한 곳에서 챙겨요. 폰이랑 패드에서 같이 써도 돼요.</p>
        <div class="row-btns"><button class="btn pink" data-act="load-sample">${ic('spark', 18)} 예시로 둘러보기</button><button class="btn" data-act="start-empty">빈 다이어리로 시작</button></div>
      </section>` : ''}
    <div class="home-grid">
      <section class="card">
        <div class="sec-head"><h2>마감 다가오는 순</h2><button class="link" data-act="go" data-tab="board">전체 보기</button></div>
        ${list.length ? `<div class="stack-list">${safeMap(list, (c) => cCard(c))}</div>` : `<div class="empty">진행 중인 커미션이 없어요.<br><button class="btn pink small" data-act="new-c">${ic('plus', 16)} 커미션 추가</button></div>`}
      </section>
      <div class="col">
        <section class="card">
          <div class="sec-head"><h2>할 일</h2><button class="link" data-act="go" data-tab="cal">캘린더</button></div>
          <form class="add-line" data-submit="todo-add"><input id="todo-new" name="t" maxlength="200" placeholder="할 일 적고 엔터 (오늘 날짜로)" autocomplete="off" aria-label="새 할 일"><button class="icon-btn pink" aria-label="할 일 추가">${ic('plus')}</button></form>
          ${todos.length ? `<ul class="todos">${safeMap(todos, todoRow)}</ul>` : '<p class="empty small">남은 할 일이 없어요.</p>'}
        </section>
        <section class="card money-mini" data-act="go" data-tab="forecast" tabindex="0">
          <div class="sec-head"><h2>이번 달 돈</h2><span class="link">매출 보기 ${ic('right', 14)}</span></div>
          <div class="tiles">
            <div><span>들어온 돈</span><b>${U.man(f.inSum)}</b></div>
            <div><span>받을 돈</span><b>${U.man(f.due)}</b></div>
            <div class="hl"><span>예상 매출</span><b>${f.low === f.high ? U.man(f.low) : U.man(f.low) + '~' + U.man(f.high).replace('만원', '만')}</b></div>
          </div>
        </section>
        <section class="card">
          <h2>단계별</h2>
          <div class="stage-count">${counts.map(({ s, n }) => `<button class="sc st-${s.key}" data-act="go" data-tab="board"><b>${n}</b><span>${s.label}</span></button>`).join('')}</div>
        </section>
      </div>
    </div>`;
  };

  /* ================= 화면: 캘린더 ================= */
  VIEWS.cal = () => {
    const ym = UI.calYm;
    const [y, m] = ym.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const start = new Date(y, m - 1, 1 - first.getDay());
    const lastDay = new Date(y, m, 0).getDate();
    const rows = Math.ceil((first.getDay() + lastDay) / 7);
    const byDay = {};
    const push = (d, item) => (byDay[d] = byDay[d] || []).push(item);
    for (const c of commissions()) if (c.deadline) push(c.deadline, { k: 'c', c });
    for (const t of S.all('todos')) if (t.date) push(t.date, { k: 't', t });
    const today = U.today();
    let cells = '';
    for (let i = 0; i < rows * 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = U.ymd(d);
      const items = byDay[key] || [];
      const other = d.getMonth() !== m - 1;
      const cs = items.filter((x) => x.k === 'c');
      const ts = items.filter((x) => x.k === 't');
      cells += `<button class="day ${other ? 'other' : ''} ${key === today ? 'today' : ''} ${key === UI.calDay ? 'sel' : ''} dow${d.getDay()}" data-act="pick-day" data-d="${key}" aria-label="${U.mdw(key)} 마감 ${cs.length}건 할 일 ${ts.length}건">
        <span class="dn">${d.getDate()}</span>
        <span class="pills">${cs.slice(0, 3).map((x) => `<i class="pill st-${x.c.stage}">${esc(x.c.client)}</i>`).join('')}${ts.slice(0, Math.max(0, 3 - cs.length)).map((x) => `<i class="pill todo-pill ${x.t.done ? 'is-done' : ''}">${esc(x.t.text)}</i>`).join('')}${items.length > 3 ? `<i class="more">+${items.length - 3}</i>` : ''}</span>
        <span class="dots">${cs.slice(0, 3).map((x) => `<i class="st-${x.c.stage}"></i>`).join('')}${ts.length ? '<i class="tdot"></i>' : ''}</span>
      </button>`;
    }
    const sel = byDay[UI.calDay] || [];
    const selC = sel.filter((x) => x.k === 'c').map((x) => x.c);
    const selT = sel.filter((x) => x.k === 't').map((x) => x.t);
    const noDl = active().filter((c) => !c.deadline);
    return `
    ${monthNav('cal-month', ym)}
    <div class="cal-wrap">
      <section class="card cal-card">
        <div class="cal-grid">
          ${U.WEEK.map((w, i) => `<span class="wd dow${i}">${w}</span>`).join('')}
          ${cells}
        </div>
        <div class="legend">${STAGES.map((s) => `<span><i class="st-${s.key}"></i>${s.label}</span>`).join('')}<span><i class="tdot"></i>할 일</span></div>
      </section>
      <section class="card agenda">
        <div class="sec-head"><h2>${esc(U.mdw(UI.calDay))}</h2>${UI.calDay === today ? '<span class="chip pinkchip">오늘</span>' : ''}</div>
        ${selC.length ? `<div class="stack-list">${safeMap(selC, (c) => cCard(c))}</div>` : '<p class="empty small">이 날 마감인 커미션이 없어요.</p>'}
        ${selT.length ? `<ul class="todos">${safeMap(selT, todoRow)}</ul>` : ''}
        <form class="add-line" data-submit="todo-add" data-date="${UI.calDay}"><input id="todo-new" name="t" maxlength="200" placeholder="${esc(U.md(UI.calDay))} 할 일·일정 추가" autocomplete="off" aria-label="이 날 할 일 추가"><button class="icon-btn pink" aria-label="추가">${ic('plus')}</button></form>
        <button class="btn block" data-act="new-c" data-deadline="${UI.calDay}">${ic('plus', 18)} 이 날 마감인 커미션 추가</button>
        ${noDl.length ? `<p class="hint">마감일이 없는 커미션 ${noDl.length}건: ${noDl.slice(0, 4).map((c) => `<button class="link" data-act="open-c" data-id="${c.id}">${esc(c.client)}</button>`).join(', ')}</p>` : ''}
      </section>
    </div>`;
  };

  /* ================= 화면: 커미션 (보드 · 표) ================= */
  const filtered = () => {
    const v = S.settings.view;
    const q = UI.q.trim().toLowerCase();
    let list = commissions();
    if (v.hideDone) list = list.filter((c) => c.stage !== 'done');
    if (q) list = list.filter((c) => [c.client, c.typeName, c.notes].join(' ').toLowerCase().includes(q));
    const sorts = {
      deadline: byDeadline,
      recent: (a, b) => b.created - a.created,
      price: (a, b) => CD.total(b) - CD.total(a),
      name: (a, b) => a.client.localeCompare(b.client, 'ko'),
    };
    return list.sort(sorts[v.sort] || byDeadline);
  };
  const boardBody = () => {
    const v = S.settings.view;
    const list = filtered();
    if (!commissions().length) return `<div class="card empty">아직 커미션이 없어요.<br><button class="btn pink small" data-act="new-c">${ic('plus', 16)} 첫 커미션 추가</button></div>`;
    if (!list.length) return `<div class="card empty">찾는 커미션이 없어요.</div>`;
    if (v.board === 'board') {
      const cols = STAGES.filter((s) => !(v.hideDone && s.key === 'done'));
      return `<div class="board" tabindex="0" aria-label="단계별 보드">${cols
        .map((s) => {
          const items = list.filter((c) => c.stage === s.key);
          return `<section class="col st-col st-${s.key}"><h2><i class="st-${s.key}"></i>${s.label}<small>${items.length}</small></h2>${items.length ? safeMap(items, (c) => cCard(c)) : '<p class="col-empty">비어 있어요</p>'}</section>`;
        })
        .join('')}</div>`;
    }
    return `<div class="card table-card"><table class="tbl stack">
      <thead><tr><th>이름</th><th>타입</th><th>단계</th><th>마감</th><th class="num">금액</th><th class="num">받은 돈</th><th>조건</th></tr></thead>
      <tbody>${safeMap(list, (c) => {
        const d = U.dday(c.deadline);
        return `<tr data-act="open-c" data-id="${c.id}" tabindex="0">
          <td data-l="이름"><b>${esc(c.client)}</b></td><td data-l="타입">${esc(c.typeName || '-')}</td>
          <td data-l="단계"><span class="chip st-${c.stage}">${CD.stageOf(c.stage).label}</span></td>
          <td data-l="마감" class="nowrap">${c.deadline ? U.md(c.deadline) + (c.stage !== 'done' ? ` <small class="${d < 0 ? 'late' : ''}">${U.ddayLabel(d)}</small>` : '') : '-'}</td>
          <td data-l="금액" class="num nowrap">${U.won(CD.total(c))}</td><td data-l="받은 돈" class="num nowrap">${U.won(paidOf(c.id))}</td>
          <td data-l="조건">${OPTIONS.filter((o) => c.opts[o.key].on).map((o) => o.short).join(', ')}</td></tr>`;
      })}</tbody></table></div>`;
  };
  VIEWS.board = () => {
    const v = S.settings.view;
    const all = commissions();
    const doneN = all.filter((c) => c.stage === 'done').length;
    return `
    <div class="page-head">
      <h1>커미션 <small>진행 ${all.length - doneN} · 완료 ${doneN}</small></h1>
      <div class="seg" role="tablist">
        <button role="tab" aria-selected="${v.board === 'board'}" data-act="view-mode" data-v="board">${ic('board', 16)} 보드</button>
        <button role="tab" aria-selected="${v.board === 'table'}" data-act="view-mode" data-v="table">${ic('list', 16)} 표</button>
      </div>
    </div>
    <div class="toolbar">
      <label class="search">${ic('search', 18)}<input id="q" type="search" placeholder="이름·타입·메모 검색" value="${esc(UI.q)}" data-input="search" autocomplete="off" aria-label="검색"></label>
      <select data-change="sort" aria-label="정렬">${[
        ['deadline', '마감 빠른 순'],
        ['recent', '최근 등록 순'],
        ['price', '금액 큰 순'],
        ['name', '이름 순'],
      ]
        .map(([k, l]) => `<option value="${k}" ${v.sort === k ? 'selected' : ''}>${l}</option>`)
        .join('')}</select>
      <button class="toggle ${v.hideDone ? 'on' : ''}" role="switch" aria-checked="${v.hideDone}" data-act="hide-done"><i></i>완료 숨기기</button>
    </div>
    <div id="board-body">${boardBody()}</div>`;
  };

  /* ================= 화면: 가계부 ================= */
  const barRows = (obj, total, cls) => {
    const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    if (!entries.length) return '<p class="empty small">기록이 없어요.</p>';
    return `<div class="bars">${entries
      .map(([k, v]) => `<div class="bar-row"><span class="bl">${esc(k)}</span><span class="track"><i class="${cls}" style="width:${total ? Math.max(3, Math.round((v / total) * 100)) : 0}%"></i></span><b class="nowrap">${U.won(v)}</b></div>`)
      .join('')}</div>`;
  };
  VIEWS.money = () => {
    const f = CD.calcMonth(UI.moneyYm);
    const rows = f.rows.slice().sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
    const groups = {};
    for (const r of rows) (groups[r.date] = groups[r.date] || []).push(r);
    return `
    ${monthNav('money-month', UI.moneyYm)}
    <div class="money-grid">
      <section class="card money-hero">
        <p class="label">${U.ymLabel(UI.moneyYm)} 순수익</p>
        <p class="big ${f.net < 0 ? 'minus' : ''}">${f.net < 0 ? '−' : ''}${U.won(Math.abs(f.net))}</p>
        <div class="tiles">
          <div><span>들어온 돈</span><b>${U.won(f.inSum)}</b></div>
          <div><span>쓴 돈</span><b>${U.won(f.outSum)}</b></div>
          ${f.isPast ? '' : `<div><span>받을 돈</span><b>${U.won(f.due)}</b></div>`}
        </div>
        <div class="row-btns"><button class="btn pink" data-act="new-l" data-kind="in">${ic('plus', 18)} 수입</button><button class="btn" data-act="new-l" data-kind="out">${ic('minus', 18)} 지출</button></div>
      </section>
      <section class="card">
        <h2>어디서 벌고 썼나</h2>
        <h3 class="mini">수입</h3>${barRows(f.inCat, f.inSum, 'in')}
        <h3 class="mini">지출</h3>${barRows(f.outCat, f.outSum, 'out')}
      </section>
      ${f.dueList.length ? `
      <section class="card">
        <div class="sec-head"><h2>받을 돈</h2><b class="nowrap">${U.won(f.due)}</b></div>
        <ul class="due-list">${safeMap(f.dueList, ({ c, bal }) => `<li><button class="due-name" data-act="open-c" data-id="${c.id}"><b>${esc(c.client)}</b><small>${esc(c.typeName || '')}${c.deadline ? ' · ' + U.md(c.deadline) + ' 마감' : ''}</small></button><span class="nowrap">${U.won(bal)}</span><button class="btn tiny pink" data-act="pay" data-id="${c.id}">입금 기록</button></li>`)}</ul>
      </section>` : ''}
      <section class="card ledger-card">
        <div class="sec-head"><h2>기록</h2><span class="muted">${rows.length}건</span></div>
        ${rows.length ? Object.entries(groups).map(([d, items]) => `<h3 class="date-h">${esc(U.mdw(d))}</h3><ul class="ledger">${safeMap(items, (l) => {
          const c = l.cid ? S.get('commissions', l.cid) : null;
          return `<li><button data-act="open-l" data-id="${l.id}"><span class="chip ${l.kind}">${esc(l.cat)}</span><span class="lmemo">${esc(c ? c.client + '님 ' + (c.typeName || '커미션') : l.memo || (l.kind === 'in' ? '수입' : '지출'))}${c && l.memo ? `<small>${esc(l.memo)}</small>` : ''}</span><b class="amt ${l.kind} nowrap">${l.kind === 'in' ? '+' : '−'}${U.won(l.amount)}</b></button></li>`;
        })}</ul>`).join('') : `<p class="empty small">${U.ymLabel(UI.moneyYm)} 기록이 없어요.</p>`}
      </section>
    </div>`;
  };

  /* ================= 화면: 매출 예측 ================= */
  VIEWS.forecast = () => {
    const f = CD.calcMonth(UI.fcYm);
    const set = S.settings;
    const scale = Math.max(f.high, f.goal, 1) * 1.08;
    const pct = (v) => Math.max(0, Math.min(100, (v / scale) * 100));
    const reach = f.goal ? Math.round((f.low / f.goal) * 100) : 0;
    const reachHi = f.goal ? Math.round((f.high / f.goal) * 100) : 0;
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const ym = U.ymShift(UI.fcYm, -i);
      const m = CD.calcMonth(ym);
      months.push(m);
    }
    const mMax = Math.max(1, ...months.map((m) => Math.max(m.inSum, m.isPast ? 0 : m.high)));
    return `
    ${monthNav('fc-month', UI.fcYm)}
    <div class="fc-grid">
      <section class="card fc-hero">
        <p class="label">${U.ymLabel(UI.fcYm)} ${f.isPast ? '실제 매출' : '예상 매출'}</p>
        <p class="big">${f.isPast || f.low === f.high ? U.man(f.isPast ? f.inSum : f.low) : `${U.man(f.low).replace('만원', '만')} <span>~</span> ${U.man(f.high)}`}</p>
        ${f.isPast ? '' : `
        <div class="stackbar" role="img" aria-label="들어온 돈 ${U.won(f.inSum)}, 받을 돈 ${U.won(f.due)}, 오픈 예측 ${U.won(f.plan)}">
          <i class="seg-in" style="width:${pct(f.inSum)}%"></i><i class="seg-due" style="width:${pct(f.due)}%"></i><i class="seg-plan" style="width:${pct(f.plan)}%"></i>
          ${f.goal ? `<span class="goal-mark" style="left:${pct(f.goal)}%"><em>목표</em></span>` : ''}
        </div>
        <ul class="legend-rows">
          <li><i class="seg-in"></i>들어온 돈<span>가계부 수입</span><b>${U.won(f.inSum)}</b></li>
          <li><i class="seg-due"></i>받을 돈<span>${f.isCur ? '진행 중 커미션 미입금' : '이 달 마감 미입금'}</span><b>${U.won(f.due)}</b></li>
          <li><i class="seg-plan"></i>오픈 예측<span>남은 슬롯 × (가격 + 평균 추가금)</span><b>${U.won(f.plan)}</b></li>
        </ul>`}
        <form class="goal-line" data-submit="goal">
          <label for="goal">월 목표</label>
          <input id="goal" class="money" inputmode="numeric" autocomplete="off" value="${f.goal ? U.comma(f.goal) : ''}" placeholder="예: 1,500,000" data-money data-change="goal">
          <span>원</span>
          ${f.goal ? `<b class="reach">${f.isPast ? Math.round((f.inSum / f.goal) * 100) + '%' : reach === reachHi ? reach + '%' : `${reach}~${reachHi}%`} 달성</b>` : ''}
        </form>
      </section>

      <section class="card">
        <div class="sec-head"><h2>타입 오픈 계산기</h2><button class="btn tiny pink" data-act="type-add">${ic('plus', 14)} 타입</button></div>
        <p class="hint">${U.ymLabel(UI.fcYm)}에 열 타입과 슬롯 수를 넣으면 예상 매출이 바로 바뀌어요. 이 달에 들어온 같은 타입 신청은 자동으로 빼고 계산해요.</p>
        ${f.typeRows.length ? `<div class="types">${safeMap(f.typeRows, ({ t, n, used, left, sub }) => `
          <div class="type-row">
            <input class="tname" maxlength="30" value="${esc(t.name)}" data-change="type-name" data-id="${t.id}" aria-label="타입 이름">
            <label class="tprice"><input class="money" inputmode="numeric" autocomplete="off" value="${U.comma(t.price)}" data-money data-change="type-price" data-id="${t.id}" aria-label="${esc(t.name)} 가격"><span>원</span></label>
            <div class="stepper" aria-label="${esc(t.name)} 슬롯">
              <button data-act="slot" data-id="${t.id}" data-d="-1" aria-label="슬롯 빼기">${ic('minus', 16)}</button>
              <input inputmode="numeric" value="${n}" data-change="slot-set" data-id="${t.id}" aria-label="슬롯 수">
              <button data-act="slot" data-id="${t.id}" data-d="1" aria-label="슬롯 더하기">${ic('plus', 16)}</button>
            </div>
            <p class="tcalc">${n ? `${n}슬롯 중 ${used}개 들어옴 → 남은 ${left} × ${U.man(t.price + f.avgAdd)}` : '슬롯 0'}<b>${U.won(sub)}</b></p>
            <button class="icon-btn small ghost" data-act="type-del" data-id="${t.id}" aria-label="${esc(t.name)} 타입 지우기">${ic('trash', 18)}</button>
          </div>`)}</div>
          <p class="sum-line">슬롯 ${f.slots}개 · 오픈 예측 <b>${U.won(f.plan)}</b></p>` : `<div class="empty small">타입을 추가해 보세요. 예: 두상 25,000원 · 반신 45,000원<br><button class="btn small" data-act="type-add">${ic('plus', 16)} 타입 추가</button></div>`}
      </section>

      <section class="card">
        <h2>옵션 예상</h2>
        <p class="hint">옵션 기본 금액과, 신청자 중 몇 %가 고를지 넣어요. 금액은 비워 둬도 돼요(협의).</p>
        <div class="opt-rows">${OPTIONS.map((o) => {
          const d = set.optDefaults[o.key];
          return `<div class="opt-row">
            <span class="chip opt-${o.key}">${o.label}</span>
            <label class="tprice"><input class="money" inputmode="numeric" autocomplete="off" value="${d.amt ? U.comma(d.amt) : ''}" placeholder="협의" data-money data-change="opt-amt" data-k="${o.key}" aria-label="${o.label} 기본 금액"><span>원</span></label>
            <div class="stepper"><button data-act="opt-rate" data-k="${o.key}" data-d="-10" aria-label="비율 낮추기">${ic('minus', 16)}</button><output>${d.rate}%</output><button data-act="opt-rate" data-k="${o.key}" data-d="10" aria-label="비율 높이기">${ic('plus', 16)}</button></div>
          </div>`;
        }).join('')}</div>
        <p class="sum-line">커미션 1건당 평균 추가금 <b>${U.won(f.avgAdd)}</b></p>
      </section>

      <section class="card">
        <h2>최근 6개월</h2>
        <div class="bars months">${months
          .map((m) => `<div class="bar-row ${m.ym === UI.fcYm ? 'cur' : ''}"><span class="bl">${Number(m.ym.slice(5))}월</span><span class="track"><i class="in" style="width:${(m.inSum / mMax) * 100}%"></i>${m.isPast ? '' : `<i class="range" style="width:${Math.max(0, ((m.high - m.inSum) / mMax) * 100)}%"></i>`}</span><b class="nowrap">${m.isPast ? U.man(m.inSum) : U.man(m.inSum) + (m.high > m.inSum ? ' → ' + U.man(m.high) : '')}</b></div>`)
          .join('')}</div>
        <p class="hint">진한 칸은 실제로 들어온 돈, 줄무늬 칸은 앞으로 들어올 것으로 보이는 돈이에요. 예측은 참고용이에요.</p>
      </section>
    </div>`;
  };

  /* ================= 화면: 비서 채팅 ================= */
  const chatLogHtml = () => {
    const msgs = S.chat;
    const bot = S.settings.bot;
    let html = '';
    let lastDay = '';
    msgs.forEach((m, i) => {
      const day = U.ymd(new Date(m.t));
      if (day !== lastDay) {
        html += `<div class="day-sep"><span>${esc(U.full(day))}</span></div>`;
        lastDay = day;
      }
      if (m.role === 'sys') {
        html += `<div class="msg sys"><span>${ic('check', 14)} ${esc(m.text)}${UI.undo.has(m.id) ? ` <button class="link" data-act="undo" data-id="${m.id}">되돌리기</button>` : ''}</span></div>`;
        return;
      }
      const prev = msgs[i - 1];
      const next = msgs[i + 1];
      const same = (a) => a && a.role === m.role && Math.abs(a.t - m.t) < 90000 && U.ymd(new Date(a.t)) === day;
      const first = !same(prev);
      const last = !same(next);
      const time = last ? `<time>${U.hm(m.t)}</time>` : '';
      if (m.role === 'me') {
        html += `<div class="msg me ${first ? 'first' : ''}"><div class="mrow">${time}<div class="bubble">${esc(m.text)}</div></div></div>`;
      } else {
        html += `<div class="msg bot ${first ? 'first' : ''} ${m.err ? 'err' : ''}">${first ? `<img class="av" src="${esc(avatarSrc())}" alt="">` : '<span class="av"></span>'}<div class="mcol">${first ? `<div class="mname">${esc(bot.name)}</div>` : ''}<div class="mrow"><div class="bubble">${esc(m.text)}</div>${time}</div></div></div>`;
      }
    });
    if (UI.busy) {
      const prevBot = msgs.length && msgs[msgs.length - 1].role === 'bot';
      html += `<div class="msg bot ${prevBot ? '' : 'first'} live">${prevBot ? '<span class="av"></span>' : `<img class="av" src="${esc(avatarSrc())}" alt="">`}<div class="mcol">${prevBot ? '' : `<div class="mname">${esc(bot.name)}</div>`}<div class="mrow"><div class="bubble" id="live-bubble">${UI.streamText ? esc(UI.streamText) : '<span class="typing"><i></i><i></i><i></i></span>'}</div></div></div></div>`;
    }
    return html;
  };
  const QUICK = ['오늘 뭐부터 하면 돼?', '이번 주 마감 정리해 줘', '이번 달 매출 어때?', '힘내라고 한마디 해 줘'];
  const chatGate = () => {
    if (AI.mode === 'checking') return `<div class="chat-gate"><p>비서를 깨우는 중…</p></div>`;
    if (AI.mode === 'none')
      return `<div class="chat-gate card"><h2>여기서는 비서를 쓸 수 없어요</h2><p>이 화면에서는 Claude 사용이 허락되지 않았어요. claude.ai에 로그인한 상태로 이 다이어리를 열면 비서와 대화할 수 있어요.</p></div>`;
    if (AI.mode === 'key' && !AI.getKey()) {
      const P = CD.PROVIDERS[CD.providerOf(S.settings.bot.model)];
      return `<form class="chat-gate card" data-submit="save-key">
        <h2>비서 연결하기</h2>
        <p>지금은 claude.ai 밖에서 열려 있어서, 내 API 키로 Claude나 Gemini를 연결해요. 키는 <b>이 기기 브라우저에만</b> 저장되고 다른 곳으로 올라가지 않아요.</p>
        <label class="field"><span>모델</span><select name="model" data-change="gate-model">${CD.modelOptions(S.settings.bot.model)}</select></label>
        <label class="field"><span id="gate-key-l">${P.keyLabel}</span><input name="key" type="password" autocomplete="off" placeholder="${P.ph}" required></label>
        <p class="hint">키 만드는 곳: <span id="gate-key-w">${P.where}</span>. claude.ai 아티팩트로 열면 Claude는 키 없이 바로 써요.</p>
        <button class="btn pink block">연결하기</button>
      </form>`;
    }
    return '';
  };
  VIEWS.chat = () => {
    const bot = S.settings.bot;
    const gate = chatGate();
    const mName = AI.mode === 'key' ? ' · ' + ((CD.MODELS.find((m) => m.id === bot.model) || CD.MODELS[0]).label.split(' (')[0]) : '';
    const status = UI.busy ? '입력 중…' : AI.ready() ? '대화 가능' + mName : '연결 안 됨';
    return `
    <div class="chat">
      <header class="chat-head">
        <img src="${esc(avatarSrc())}" alt="" width="44" height="44">
        <div class="who"><b>${esc(bot.name)}</b><span class="${UI.busy ? 'typing-s' : AI.ready() ? 'on' : ''}">${status}</span></div>
        <button class="btn tiny" data-act="bot-settings">${ic('edit', 14)} 프로필·말투</button>
      </header>
      <div class="chat-log" id="chat-log" aria-live="polite">
        ${gate}
        ${!gate && !S.chat.length ? `<div class="chat-intro"><img src="${esc(avatarSrc())}" alt="" width="96" height="96"><h2>${esc(bot.name)}에게 말 걸어 보세요</h2><p>마감, 할 일, 이번 달 돈을 다 알고 있어요. "내일 러프 2장 할 일로 넣어 줘"처럼 부탁하면 할 일도 대신 적어 줘요.</p></div>` : ''}
        ${chatLogHtml()}
      </div>
      ${gate ? '' : `
      <div class="quick" aria-label="빠른 말">${QUICK.map((q) => `<button class="chip" data-act="quick" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <form class="chat-input" data-submit="send">
        <textarea id="chat-text" rows="1" maxlength="2000" placeholder="${esc(bot.name)}에게 메시지" aria-label="메시지" data-input="autosize"></textarea>
        ${UI.busy ? `<button type="button" class="send stop" data-act="stop" aria-label="멈추기">${ic('stop', 22)}</button>` : `<button class="send" aria-label="보내기">${ic('send', 22)}</button>`}
      </form>`}
    </div>`;
  };

  /* ================= 그리기 ================= */
  const main = $('#view');
  const CRASH = 'commi-diary.crash';
  const errorCard = (e) => `
    <section class="card error-card">
      <h1>이 화면을 그리다가 문제가 생겼어요</h1>
      <p>다이어리 데이터는 그대로 있어요. 아래 버튼으로 바로 고칠 수 있어요.</p>
      <div class="row-btns">
        <button class="btn pink" data-act="repair-retry">${ic('wrench', 18)} 데이터 점검하고 다시 열기</button>
        <button class="btn" data-act="retry">다시 그리기</button>
        <button class="btn" data-act="go" data-tab="home">오늘 화면으로</button>
        <button class="btn" data-act="backup">${ic('down', 18)} 백업 받기</button>
      </div>
      <details><summary>자세한 오류</summary><code>${esc(String((e && e.message) || e)).slice(0, 400)}</code></details>
    </section>`;

  function renderTabs() {
    $('#tabs').innerHTML = TABS.map(
      (t) => `<a href="#${t.key}" class="tab ${UI.tab === t.key ? 'on' : ''}" ${UI.tab === t.key ? 'aria-current="page"' : ''}>${ic(t.icon, 21)}<span>${t.label}</span>${t.key === 'chat' && UI.busy ? '<i class="ping"></i>' : ''}</a>`
    ).join('');
  }
  function renderSync() {
    const el = $('#sync');
    if (S.mode === 'cloud') el.innerHTML = S.readOnly ? `${ic('eye', 16)}<span>읽기 전용</span>` : S.pending ? `${ic('cloud', 16)}<span>저장 중…</span>` : `${ic('cloud', 16)}<span>계정에 저장됨</span>`;
    else if (S.mode === 'local') el.innerHTML = `${ic('phone', 16)}<span>이 기기에 저장</span>`;
    else el.innerHTML = '';
    el.className = 'sync ' + (S.pending ? 'busy' : '');
    el.title = el.textContent;
  }
  function renderView() {
    const tab = UI.tab;
    main.className = 'is-' + tab;
    $('#fab').hidden = !['home', 'cal', 'board'].includes(tab);
    $('#fab').dataset.deadline = tab === 'cal' ? UI.calDay : '';
    try {
      try {
        localStorage.setItem(CRASH, tab);
      } catch (e) {}
      main.innerHTML = VIEWS[tab]();
      AFTER[tab] && AFTER[tab]();
      try {
        localStorage.removeItem(CRASH);
        localStorage.setItem('commi-diary.tab', tab);
      } catch (e) {}
    } catch (e) {
      console.error(e);
      main.innerHTML = errorCard(e);
    }
  }
  const AFTER = {
    chat: () => {
      const log = $('#chat-log');
      if (log) log.scrollTop = log.scrollHeight;
    },
  };
  function render() {
    renderTabs();
    renderSync();
    renderView();
  }
  CD.render = render;

  // 다른 기기에서 바뀐 내용이 들어오면 다시 그림. 단, 글자를 쓰고 있을 땐 다 쓰고 나서.
  let pendingRender = false;
  const typing = () => {
    const a = document.activeElement;
    return a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  };
  // 지금 보고 있는 칸(포커스)을 지킨 채로 다시 그리기
  function renderKeepFocus() {
    const a = document.activeElement;
    let sel = null;
    if (a && main.contains(a)) {
      if (a.id) sel = '#' + CSS.escape(a.id);
      else if (a.dataset.change) sel = `[data-change="${a.dataset.change}"]` + (a.dataset.id ? `[data-id="${a.dataset.id}"]` : '') + (a.dataset.k ? `[data-k="${a.dataset.k}"]` : '');
    }
    const y = main.scrollTop;
    render();
    main.scrollTop = y;
    if (sel) {
      const el = main.querySelector(sel);
      if (el) {
        el.focus({ preventScroll: true });
        try {
          el.setSelectionRange(el.value.length, el.value.length);
        } catch (e) {}
      }
    }
  }
  const scheduleRender = () => {
    if (!UI.ready) return;
    if (!UI.local && typing()) {
      pendingRender = true;
      return;
    }
    if (scheduleRender.raf) return;
    scheduleRender.raf = requestAnimationFrame(() => {
      scheduleRender.raf = 0;
      const keep = UI.local;
      UI.local = false;
      if (UI.tab === 'chat' && UI.busy) return renderChatLive();
      if (keep) renderKeepFocus();
      else render();
    });
  };
  main.addEventListener('focusout', () =>
    setTimeout(() => {
      if (pendingRender && !typing()) {
        pendingRender = false;
        scheduleRender();
      }
    }, 50)
  );
  S.on((what) => {
    if (what === 'sync') return renderSync();
    if (what === 'error') {
      if (S.lastError) toast(S.lastError);
      S.lastError = '';
      return renderSync();
    }
    scheduleRender();
  });

  /* ================= 토스트 · 확인창 · 시트 ================= */
  let toastT;
  function toast(text, action) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="link" id="toast-act">${esc(action.label)}</button>` : ''}`;
    el.hidden = false;
    clearTimeout(toastT);
    if (action) $('#toast-act').onclick = () => {
      el.hidden = true;
      action.run();
    };
    toastT = setTimeout(() => (el.hidden = true), action ? 6000 : 3200);
  }
  CD.toast = toast;

  function confirmDlg({ title, body = '', ok = '확인', danger = false, cancel = '취소', extra }) {
    return new Promise((resolve) => {
      const root = $('#dlg-root');
      root.innerHTML = `<div class="dlg-bg"></div><div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t"><h2 id="dlg-t">${esc(title)}</h2>${body ? `<p>${body}</p>` : ''}<div class="row-btns">${extra ? `<button class="btn" data-r="extra">${esc(extra)}</button>` : ''}<button class="btn" data-r="no">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'pink'}" data-r="yes">${esc(ok)}</button></div></div>`;
      root.hidden = false;
      const done = (v) => {
        root.hidden = true;
        root.innerHTML = '';
        resolve(v);
      };
      root.onclick = (e) => {
        const b = e.target.closest('[data-r]');
        if (b) done(b.dataset.r === 'yes' ? true : b.dataset.r === 'extra' ? 'extra' : false);
        else if (e.target.classList.contains('dlg-bg')) done(false);
      };
      setTimeout(() => root.querySelector('[data-r="yes"]').focus(), 30);
    });
  }

  let sheetClose = null;
  function openSheet(html, { onClose, cls = '' } = {}) {
    const root = $('#sheet-root');
    root.innerHTML = `<div class="sheet-bg" data-act="close-sheet"></div><div class="sheet ${cls}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
    root.hidden = false;
    sheetClose = onClose || null;
    const sh = root.querySelector('.sheet');
    sh.focus({ preventScroll: true });
    return sh;
  }
  function closeSheet() {
    const root = $('#sheet-root');
    if (root.hidden) return;
    root.hidden = true;
    root.innerHTML = '';
    const fn = sheetClose;
    sheetClose = null;
    if (fn) fn();
    if (pendingRender) {
      pendingRender = false;
      scheduleRender();
    }
  }
  const sheetHead = (title, extra = '') => `<div class="sheet-head"><h2>${title}</h2>${extra}<button class="icon-btn" type="button" data-act="close-sheet" aria-label="닫기">${ic('x')}</button></div>`;

  /* ================= 돈 입력칸 ================= */
  function moneyInputFix(el) {
    const over = U.moneyOver(el.value);
    const n = U.parseMoney(el.value);
    el.value = n == null ? '' : U.comma(n);
    try {
      el.setSelectionRange(el.value.length, el.value.length);
    } catch (e) {}
    const warn = el.closest('.field, label, .opt-line')?.querySelector('.warn');
    if (warn) warn.hidden = !over;
    if (over) toast('금액은 1억 원까지만 적을 수 있어요. 1억으로 맞췄어요.');
  }

  /* ================= 커미션 편집 시트 ================= */
  function openCommission(id, preset = {}) {
    const exist = id ? S.get('commissions', id) : null;
    if (id && !exist) return toast('이 커미션을 찾지 못했어요. 다른 기기에서 지웠을 수 있어요.');
    const c = exist
      ? JSON.parse(JSON.stringify(exist))
      : CD.norm.commission({ client: ' ', received: U.today(), deadline: U.date(preset.deadline), created: Date.now() });
    if (!exist) c.client = '';
    const draft = { checklist: c.checklist.slice(), stage: c.stage, noBg: c.noBg, opts: JSON.parse(JSON.stringify(c.opts)) };
    const types = S.settings.types;
    const paid = exist ? paidOf(c.id) : 0;

    const stageBtns = () =>
      STAGES.filter((s) => !(draft.noBg && s.key === 'bg'))
        .map((s) => `<button type="button" class="stage-btn st-${s.key} ${draft.stage === s.key ? 'on' : ''}" data-stage="${s.key}" aria-pressed="${draft.stage === s.key}">${s.label}</button>`)
        .join('');
    const checkHtml = () =>
      draft.checklist
        .map((k, i) => `<li class="todo ${k.done ? 'done' : ''}"><button type="button" class="check ${k.done ? 'on' : ''}" data-ck="${i}" role="checkbox" aria-checked="${k.done}" aria-label="완료 표시">${ic('check', 16)}</button><span class="todo-text"><span>${esc(k.text)}</span></span><button type="button" class="icon-btn small ghost" data-ckdel="${i}" aria-label="지우기">${ic('x', 16)}</button></li>`)
        .join('');

    const html = `
      <form id="cform" novalidate>
        ${sheetHead(exist ? '커미션 수정' : '새 커미션', exist ? ddayChip(exist) : '')}
        <div class="sheet-body">
          <label class="field"><span>신청자 이름 <em>*</em></span><input name="client" maxlength="40" value="${esc(c.client)}" placeholder="닉네임" autocomplete="off" required><small class="err" hidden>이름을 적어 주세요.</small></label>
          <div class="field">
            <span>타입</span>
            ${types.length ? `<div class="chips pick">${types.map((t) => `<button type="button" class="chip" data-type="${t.id}">${esc(t.name)} · ${U.man(t.price)}</button>`).join('')}</div>` : ''}
            <div class="two">
              <input name="typeName" maxlength="30" value="${esc(c.typeName)}" placeholder="예: 반신" aria-label="타입 이름" autocomplete="off">
              <label class="money-wrap"><input name="base" class="money" inputmode="numeric" autocomplete="off" value="${c.base ? U.comma(c.base) : ''}" placeholder="기본 가격" data-money aria-label="기본 가격"><span>원</span></label>
            </div>
            <small class="warn" hidden>1억 원까지만 적을 수 있어요.</small>
          </div>
          <div class="field">
            <span>조건 <small>금액은 적어도 되고 안 적어도 돼요</small></span>
            <div class="opts">${OPTIONS.map((o) => `
              <div class="opt-line ${draft.opts[o.key].on ? 'on' : ''}" data-opt="${o.key}">
                <button type="button" class="toggle ${draft.opts[o.key].on ? 'on' : ''}" role="switch" aria-checked="${draft.opts[o.key].on}" data-optt="${o.key}"><i></i>${o.label}</button>
                <label class="money-wrap"><input class="money" inputmode="numeric" autocomplete="off" data-money data-opta="${o.key}" value="${draft.opts[o.key].amt ? U.comma(draft.opts[o.key].amt) : ''}" placeholder="${S.settings.optDefaults[o.key].amt ? U.comma(S.settings.optDefaults[o.key].amt) : '금액(선택)'}" aria-label="${o.label} 금액"><span>원</span></label>
              </div>`).join('')}</div>
            <p class="total-line">합계 <b id="ctotal">${U.won(CD.total(c))}</b>${exist ? ` <small>받은 돈 ${U.won(paid)}</small>` : ''}</p>
          </div>
          <div class="field two">
            <label><span>접수일</span><input type="date" name="received" min="2000-01-01" max="2100-12-31" value="${c.received}"></label>
            <label><span>마감일</span><input type="date" name="deadline" min="2000-01-01" max="2100-12-31" value="${c.deadline}"></label>
          </div>
          <div class="chips quick-days">${[3, 7, 14, 21, 30].map((n) => `<button type="button" class="chip" data-plus="${n}">+${n}일</button>`).join('')}<button type="button" class="chip" data-plus="clear">마감 지우기</button></div>
          <small class="err" id="date-err" hidden></small>
          <div class="field">
            <span>진행도</span>
            <div class="stage-btns" id="stage-btns">${stageBtns()}</div>
            <button type="button" class="toggle ${draft.noBg ? 'on' : ''}" role="switch" aria-checked="${draft.noBg}" id="nobg"><i></i>배경 없는 작업</button>
          </div>
          <label class="field"><span>참고사항</span><textarea name="notes" rows="4" maxlength="5000" placeholder="캐릭터 설정, 참고 자료 위치, 포즈·표정, 꼭 지킬 것, 안 되는 것 등">${esc(c.notes)}</textarea></label>
          <div class="field">
            <span>세부 체크리스트</span>
            <ul class="todos" id="cklist">${checkHtml()}</ul>
            <div class="add-line"><input id="ck-new" maxlength="120" placeholder="예: 러프 컨펌 받기" autocomplete="off" aria-label="체크리스트 추가"><button type="button" class="icon-btn pink" id="ck-add" aria-label="추가">${ic('plus')}</button></div>
          </div>
          ${exist ? `
          <div class="field pay-box">
            <span>입금</span>
            <div class="pay-row">
              <label class="money-wrap"><input id="pay-amt" class="money" inputmode="numeric" data-money autocomplete="off" value="${CD.total(c) - paid > 0 ? U.comma(CD.total(c) - paid) : ''}" placeholder="받은 금액" aria-label="받은 금액"><span>원</span></label>
              <input id="pay-date" type="date" min="2000-01-01" max="2100-12-31" value="${U.today()}" aria-label="입금 날짜">
              <button type="button" class="btn small" id="pay-add">가계부에 기록</button>
            </div>
          </div>` : ''}
        </div>
        <div class="sheet-foot">
          ${exist ? `<button type="button" class="btn ghost danger-text" id="c-del">${ic('trash', 18)} 삭제</button>` : ''}
          <button class="btn pink grow">${ic('check', 18)} 저장</button>
        </div>
      </form>`;
    const sh = openSheet(html);
    const f = $('#cform', sh);

    const readOpts = () => {
      for (const o of OPTIONS) {
        const v = U.parseMoney(f.querySelector(`[data-opta="${o.key}"]`).value);
        draft.opts[o.key].amt = v || null;
      }
    };
    const updTotal = () => {
      readOpts();
      const tmp = { base: U.parseMoney(f.base.value) || 0, opts: draft.opts };
      $('#ctotal', sh).textContent = U.won(CD.total(tmp));
    };
    f.addEventListener('input', (e) => {
      if (e.target.matches('[data-money]')) {
        const w = e.target.closest('.field')?.querySelector('.warn');
        if (w) w.hidden = !U.moneyOver(e.target.value);
        updTotal();
      }
    });
    f.addEventListener('change', (e) => {
      if (e.target.matches('[data-money]')) {
        moneyInputFix(e.target);
        updTotal();
      }
    });
    f.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t || !f.contains(t)) return;
      if (t.dataset.type) {
        const ty = types.find((x) => x.id === t.dataset.type);
        if (ty) {
          f.typeName.value = ty.name;
          f.base.value = U.comma(ty.price);
          updTotal();
        }
      } else if (t.dataset.optt) {
        const k = t.dataset.optt;
        draft.opts[k].on = !draft.opts[k].on;
        t.classList.toggle('on', draft.opts[k].on);
        t.setAttribute('aria-checked', draft.opts[k].on);
        t.closest('.opt-line').classList.toggle('on', draft.opts[k].on);
        const inp = f.querySelector(`[data-opta="${k}"]`);
        if (draft.opts[k].on && !inp.value && S.settings.optDefaults[k].amt) inp.value = U.comma(S.settings.optDefaults[k].amt);
        updTotal();
      } else if (t.dataset.stage) {
        draft.stage = t.dataset.stage;
        $('#stage-btns', sh).innerHTML = stageBtns();
      } else if (t.id === 'nobg') {
        draft.noBg = !draft.noBg;
        if (draft.noBg && draft.stage === 'bg') draft.stage = 'color';
        t.classList.toggle('on', draft.noBg);
        t.setAttribute('aria-checked', draft.noBg);
        $('#stage-btns', sh).innerHTML = stageBtns();
      } else if (t.dataset.plus) {
        if (t.dataset.plus === 'clear') f.deadline.value = '';
        else f.deadline.value = U.addDays(U.isYmd(f.received.value) ? f.received.value : U.today(), Number(t.dataset.plus));
      } else if (t.dataset.ck != null) {
        const k = draft.checklist[Number(t.dataset.ck)];
        if (k) k.done = !k.done;
        $('#cklist', sh).innerHTML = checkHtml();
      } else if (t.dataset.ckdel != null) {
        draft.checklist.splice(Number(t.dataset.ckdel), 1);
        $('#cklist', sh).innerHTML = checkHtml();
      } else if (t.id === 'ck-add') addCk();
      else if (t.id === 'pay-add') payAdd();
      else if (t.id === 'c-del') delC();
    });
    const addCk = () => {
      const inp = $('#ck-new', sh);
      const v = inp.value.trim().slice(0, 120);
      if (!v) return;
      if (draft.checklist.length >= 40) return toast('체크리스트는 40개까지예요.');
      draft.checklist.push({ id: U.uid('k'), text: v, done: false });
      inp.value = '';
      $('#cklist', sh).innerHTML = checkHtml();
    };
    $('#ck-new', sh).addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        addCk();
      }
    });
    const payAdd = () => {
      const amt = U.parseMoney($('#pay-amt', sh).value);
      const d = $('#pay-date', sh).value;
      if (!amt) return toast('받은 금액을 적어 주세요.');
      if (!U.isYmd(d)) return toast('입금 날짜가 이상해요. 다시 골라 주세요.');
      S.put('ledger', { id: U.uid('l'), kind: 'in', cat: '커미션', amount: amt, date: d, cid: c.id, memo: '', created: Date.now() });
      toast(`${U.won(amt)} 입금을 가계부에 적었어요.`);
      const newPaid = paidOf(c.id);
      $('#pay-amt', sh).value = '';
      const tl = sh.querySelector('.total-line small');
      if (tl) tl.textContent = `받은 돈 ${U.won(newPaid)}`;
    };
    const delC = async () => {
      const ok = await confirmDlg({ title: `${exist.client}님 커미션을 지울까요?`, body: '가계부 기록은 남아요. 지운 뒤 잠깐 동안 되돌릴 수 있어요.', ok: '지우기', danger: true });
      if (!ok) return;
      const backup = S.get('commissions', c.id);
      S.remove('commissions', c.id);
      closeSheet();
      toast('커미션을 지웠어요.', { label: '되돌리기', run: () => backup && S.put('commissions', backup) });
    };
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const client = f.client.value.trim();
      const errName = f.querySelector('.field .err');
      errName.hidden = !!client;
      if (!client) return f.client.focus();
      const received = f.received.value;
      const deadline = f.deadline.value;
      const dErr = $('#date-err', sh);
      if ((received && !U.isYmd(received)) || (deadline && !U.isYmd(deadline))) {
        dErr.textContent = '날짜가 이상해요. 2000년~2100년 사이 날짜로 골라 주세요.';
        dErr.hidden = false;
        return;
      }
      dErr.hidden = true;
      readOpts();
      const now = Date.now();
      const next = {
        ...c,
        client,
        typeName: f.typeName.value.trim(),
        base: U.parseMoney(f.base.value) || 0,
        opts: draft.opts,
        received,
        deadline,
        stage: draft.stage,
        noBg: draft.noBg,
        notes: f.notes.value,
        checklist: draft.checklist,
        doneDate: draft.stage === 'done' ? c.doneDate || U.today() : '',
        updated: now,
        created: exist ? c.created : now,
      };
      const saved = S.put('commissions', next);
      closeSheet();
      if (saved) {
        toast(exist ? '저장했어요.' : `${saved.client}님 커미션을 추가했어요.`);
        if (deadline && received && deadline < received) toast('마감일이 접수일보다 빨라요. 한 번 확인해 주세요.');
      }
    });
  }

  function setStage(c, key) {
    return S.put('commissions', { ...c, stage: key, doneDate: key === 'done' ? c.doneDate || U.today() : '', updated: Date.now() });
  }

  /* ================= 가계부 시트 ================= */
  function openLedger(id, preset = {}) {
    const exist = id ? S.get('ledger', id) : null;
    if (id && !exist) return toast('이 기록을 찾지 못했어요.');
    const l = exist || CD.norm.ledger({ kind: preset.kind || 'in', date: U.today(), cid: preset.cid || '', amount: preset.amount || 0, cat: preset.kind === 'out' ? '프로그램·구독' : '커미션' });
    let kind = l.kind;
    const cs = commissions().sort((a, b) => b.created - a.created).slice(0, 60);
    const catChips = () =>
      (kind === 'in' ? CD.IN_CATS : CD.OUT_CATS).map((k) => `<button type="button" class="chip ${l.cat === k ? 'on' : ''}" data-cat="${esc(k)}">${esc(k)}</button>`).join('');
    const html = `
      <form id="lform" novalidate>
        ${sheetHead(exist ? '기록 수정' : kind === 'in' ? '수입 적기' : '지출 적기')}
        <div class="sheet-body">
          <div class="seg wide" role="tablist"><button type="button" role="tab" data-kind="in" aria-selected="${kind === 'in'}">수입</button><button type="button" role="tab" data-kind="out" aria-selected="${kind === 'out'}">지출</button></div>
          <label class="field"><span>금액 <em>*</em></span><span class="money-wrap big"><input name="amount" class="money" inputmode="numeric" autocomplete="off" data-money value="${l.amount ? U.comma(l.amount) : ''}" placeholder="0"><span>원</span></span><small class="warn" hidden>1억 원까지만 적을 수 있어요.</small><small class="err" hidden>금액을 적어 주세요.</small></label>
          <label class="field"><span>날짜</span><input type="date" name="date" min="2000-01-01" max="2100-12-31" value="${l.date}"><small class="err" id="ldate-err" hidden>날짜가 이상해요. 다시 골라 주세요.</small></label>
          <div class="field"><span>분류</span><div class="chips pick" id="cats">${catChips()}</div><input name="cat" maxlength="20" value="${esc(l.cat)}" aria-label="분류 직접 입력"></div>
          <label class="field"><span>연결할 커미션</span><select name="cid"><option value="">없음</option>${cs.map((c) => `<option value="${c.id}" ${l.cid === c.id ? 'selected' : ''}>${esc(c.client)} · ${esc(c.typeName || '커미션')}</option>`).join('')}</select></label>
          <label class="field"><span>메모</span><input name="memo" maxlength="200" value="${esc(l.memo)}" placeholder="예: 선입금 50%" autocomplete="off"></label>
        </div>
        <div class="sheet-foot">
          ${exist ? `<button type="button" class="btn ghost danger-text" id="l-del">${ic('trash', 18)} 삭제</button>` : ''}
          <button class="btn pink grow">${ic('check', 18)} 저장</button>
        </div>
      </form>`;
    const sh = openSheet(html);
    const f = $('#lform', sh);
    f.addEventListener('input', (e) => {
      if (e.target.matches('[data-money]')) f.querySelector('.warn').hidden = !U.moneyOver(e.target.value);
    });
    f.addEventListener('change', (e) => e.target.matches('[data-money]') && moneyInputFix(e.target));
    f.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.kind) {
        kind = t.dataset.kind;
        f.querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-selected', b.dataset.kind === kind));
        l.cat = kind === 'in' ? '커미션' : '프로그램·구독';
        f.cat.value = l.cat;
        $('#cats', sh).innerHTML = catChips();
      } else if (t.dataset.cat) {
        l.cat = t.dataset.cat;
        f.cat.value = l.cat;
        $('#cats', sh).innerHTML = catChips();
      } else if (t.id === 'l-del') {
        if (!(await confirmDlg({ title: '이 기록을 지울까요?', ok: '지우기', danger: true }))) return;
        S.remove('ledger', exist.id);
        closeSheet();
        toast('기록을 지웠어요.', { label: '되돌리기', run: () => S.put('ledger', exist) });
      }
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = U.parseMoney(f.amount.value);
      f.querySelector('.err').hidden = !!amount;
      if (!amount) return f.amount.focus();
      if (!U.isYmd(f.date.value)) {
        $('#ldate-err', sh).hidden = false;
        return;
      }
      S.put('ledger', { ...l, kind, amount, date: f.date.value, cat: f.cat.value.trim() || l.cat, cid: f.cid.value, memo: f.memo.value, created: exist ? l.created : Date.now() });
      closeSheet();
      toast('가계부에 적었어요.');
    });
  }

  /* ================= 할 일 시트 ================= */
  function openTodo(id) {
    const t = S.get('todos', id);
    if (!t) return;
    const sh = openSheet(`
      <form id="tform">
        ${sheetHead('할 일')}
        <div class="sheet-body">
          <label class="field"><span>내용</span><input name="text" maxlength="200" value="${esc(t.text)}" required autocomplete="off"></label>
          <label class="field"><span>날짜</span><input type="date" name="date" min="2000-01-01" max="2100-12-31" value="${t.date}"><small class="err" hidden>날짜가 이상해요. 다시 골라 주세요.</small></label>
          <label class="field"><span>관련 커미션</span><select name="cid"><option value="">없음</option>${active().map((c) => `<option value="${c.id}" ${t.cid === c.id ? 'selected' : ''}>${esc(c.client)}</option>`).join('')}</select></label>
        </div>
        <div class="sheet-foot"><button type="button" class="btn ghost danger-text" id="t-del">${ic('trash', 18)} 삭제</button><button class="btn pink grow">${ic('check', 18)} 저장</button></div>
      </form>`);
    const f = $('#tform', sh);
    $('#t-del', sh).onclick = () => {
      S.remove('todos', t.id);
      closeSheet();
      toast('할 일을 지웠어요.', { label: '되돌리기', run: () => S.put('todos', t) });
    };
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (f.date.value && !U.isYmd(f.date.value)) return (f.querySelector('.err').hidden = false);
      S.put('todos', { ...t, text: f.text.value.trim() || t.text, date: f.date.value, cid: f.cid.value });
      closeSheet();
    });
  }

  /* ================= 비서 프로필 시트 ================= */
  function openBot() {
    const b = { ...S.settings.bot };
    let avatar = S.avatar;
    const sh = openSheet(`
      <form id="bform">
        ${sheetHead('비서 프로필·말투')}
        <div class="sheet-body">
          <div class="bot-pic">
            <img id="bimg" src="${esc(avatar || U.DEFAULT_AVATAR)}" alt="비서 프로필 사진" width="96" height="96">
            <div class="row-btns"><button type="button" class="btn small" id="pic">${ic('image', 16)} 사진 바꾸기</button><button type="button" class="btn small ghost" id="pic-reset">기본 토끼로</button></div>
          </div>
          <div class="two">
            <label class="field"><span>비서 이름</span><input name="name" maxlength="20" value="${esc(b.name)}" autocomplete="off"></label>
            <label class="field"><span>나를 부르는 말</span><input name="call" maxlength="20" value="${esc(b.call)}" autocomplete="off"></label>
          </div>
          <label class="field"><span>말투·역할 (출력 프롬프트)</span>
            <div class="chips pick">${AI.PRESETS.map((p, i) => `<button type="button" class="chip" data-preset="${i}">${esc(p.name)}</button>`).join('')}</div>
            <textarea name="prompt" rows="5" maxlength="3000" placeholder="${esc(AI.PRESETS[0].text)}">${esc(b.prompt)}</textarea>
            <small>성격, 말투, 반말/존댓말, 꼭 챙겨 줬으면 하는 것 등을 자유롭게 적어요. 비워 두면 다정한 매니저예요.</small>
          </label>
          <div class="field"><span>답장 길이</span><div class="seg wide"><button type="button" data-len="short" aria-selected="${b.length === 'short'}">짧게</button><button type="button" data-len="normal" aria-selected="${b.length === 'normal'}">자세히</button></div></div>
          ${AI.mode === 'claude' ? `<div class="field"><span>답장 속도</span><div class="seg wide"><button type="button" data-speed="quick" aria-selected="${b.speed === 'quick'}">빠르게</button><button type="button" data-speed="default" aria-selected="${b.speed === 'default'}">꼼꼼하게</button></div><small>내 claude.ai 계정의 Claude로 답해요. 꼼꼼하게는 조금 느려요. Gemini 4(Carbon·Neon)는 claude.ai 안에서는 연결이 막혀 있어서, 다이어리를 일반 사이트로 열었을 때 Gemini API 키로 고를 수 있어요.</small></div>` : ''}
          ${AI.mode === 'key' ? `
          <label class="field"><span>모델</span><select name="model">${CD.modelOptions(b.model)}</select></label>
          <label class="field"><span>Anthropic API 키 <small>(Claude용)</small></span><input name="key" type="password" autocomplete="off" value="${esc(AI.getKey('anthropic'))}" placeholder="sk-ant-..."></label>
          <label class="field"><span>Gemini API 키 <small>(Gemini용)</small></span><input name="gkey" type="password" autocomplete="off" value="${esc(AI.getKey('google'))}" placeholder="AIza..."><small>두 키 모두 이 기기 브라우저에만 저장돼요. 계정 저장·백업 파일에는 들어가지 않아요. 고른 모델 쪽 키만 있으면 돼요.</small></label>` : ''}
          <div class="field"><span>대화 기록</span><button type="button" class="btn small" id="clear-chat">${ic('trash', 16)} 채팅 비우기</button></div>
        </div>
        <div class="sheet-foot"><button class="btn pink grow">${ic('check', 18)} 저장</button></div>
      </form>`);
    const f = $('#bform', sh);
    f.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.preset) f.prompt.value = AI.PRESETS[Number(t.dataset.preset)].text;
      else if (t.dataset.len) {
        b.length = t.dataset.len;
        f.querySelectorAll('[data-len]').forEach((x) => x.setAttribute('aria-selected', x.dataset.len === b.length));
      } else if (t.dataset.speed) {
        b.speed = t.dataset.speed;
        f.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-selected', x.dataset.speed === b.speed));
      } else if (t.id === 'pic') {
        const inp = $('#file-avatar');
        inp.value = '';
        inp.onchange = async () => {
          const file = inp.files && inp.files[0];
          if (!file) return;
          try {
            avatar = await squareImage(file, 192);
            $('#bimg', sh).src = avatar;
          } catch (err) {
            toast('이 사진은 쓸 수 없어요. JPG나 PNG로 골라 주세요.');
          }
        };
        inp.click();
      } else if (t.id === 'pic-reset') {
        avatar = '';
        $('#bimg', sh).src = U.DEFAULT_AVATAR;
      } else if (t.id === 'clear-chat') {
        if (await confirmDlg({ title: '채팅을 모두 비울까요?', body: '할 일·커미션은 그대로예요.', ok: '비우기', danger: true })) {
          S.setChat([]);
          UI.undo.clear();
          toast('채팅을 비웠어요.');
        }
      }
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      S.patchSettings((s) => {
        s.bot = { ...s.bot, name: f.name.value, call: f.call.value, prompt: f.prompt.value, length: b.length, speed: b.speed, model: f.model ? f.model.value : s.bot.model };
      });
      if (f.key) AI.setKey(f.key.value, 'anthropic');
      if (f.gkey) AI.setKey(f.gkey.value, 'google');
      if (avatar !== S.avatar) S.setAvatar(avatar);
      closeSheet();
      toast('비서 설정을 저장했어요.');
    });
  }

  async function squareImage(file, size) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = rej;
        im.src = url;
      });
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      if (!s) throw new Error('empty');
      const cv = document.createElement('canvas');
      cv.width = cv.height = size;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
      const out = cv.toDataURL('image/jpeg', 0.86);
      if (!U.safeAvatar(out)) throw new Error('bad');
      return out;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /* ================= 채팅 보내기 ================= */
  function renderChatLive() {
    const log = $('#chat-log');
    if (!log || UI.tab !== 'chat') return;
    const live = $('#live-bubble');
    if (live && UI.streamText) {
      live.textContent = UI.streamText;
      const near = log.scrollHeight - log.scrollTop - log.clientHeight < 160;
      if (near) log.scrollTop = log.scrollHeight;
    }
  }
  function runAction(a) {
    if (a.type === 'todo') {
      const t = S.put('todos', { id: U.uid('t'), text: a.text, date: a.date, created: Date.now() });
      if (!t) return null;
      return { text: `할 일에 추가했어요: ${t.text}${t.date ? ` (${U.md(t.date)})` : ''}`, undo: () => S.remove('todos', t.id) };
    }
    if (a.type === 'stage') {
      const c = S.get('commissions', a.id);
      if (!c || c.stage === a.stage) return null;
      const prev = c;
      setStage(c, a.stage);
      return { text: `${c.client}님 커미션을 '${CD.stageOf(a.stage).label}' 단계로 바꿨어요`, undo: () => S.put('commissions', prev) };
    }
    return null;
  }
  async function sendChat(text) {
    text = String(text || '').trim().slice(0, 2000);
    if (!text || UI.busy) return;
    if (!AI.ready()) return toast('비서가 아직 연결되지 않았어요.');
    S.setChat([...S.chat, { id: U.uid('m'), role: 'me', text, t: Date.now() }]);
    UI.busy = true;
    UI.streamText = '';
    UI.ctl = new AbortController();
    render();
    const turns = S.chat
      .filter((m) => m.role !== 'sys' && !m.err)
      .slice(-30)
      .map((m) => ({ role: m.role === 'me' ? 'user' : 'assistant', content: m.text }));
    try {
      const raw = await AI.chat(turns, {
        signal: UI.ctl.signal,
        onText: (t) => {
          UI.streamText = AI.visible(t);
          renderChatLive();
        },
      });
      const msgs = [...S.chat, { id: U.uid('m'), role: 'bot', text: AI.visible(raw) || '(빈 답장)', t: Date.now() }];
      for (const a of AI.actions(raw)) {
        try {
          const r = runAction(a);
          if (r) {
            const id = U.uid('m');
            UI.undo.set(id, r.undo);
            msgs.push({ id, role: 'sys', text: r.text, t: Date.now() });
          }
        } catch (e) {
          console.error(e);
        }
      }
      UI.busy = false;
      S.setChat(msgs);
    } catch (e) {
      UI.busy = false;
      const vis = AI.visible((e && e.partial) || '');
      if (e && e.code === 'cancelled') {
        if (vis) S.setChat([...S.chat, { id: U.uid('m'), role: 'bot', text: vis + ' …(멈춤)', t: Date.now() }]);
      } else {
        const msgs = [...S.chat];
        if (vis) msgs.push({ id: U.uid('m'), role: 'bot', text: vis, t: Date.now() });
        msgs.push({ id: U.uid('m'), role: 'bot', text: (e && e.text) || '답장을 못 받았어요.', t: Date.now(), err: true });
        S.setChat(msgs);
        if (e && e.fatal) AI.mode = 'none';
      }
    } finally {
      UI.busy = false;
      UI.ctl = null;
      UI.streamText = '';
      render();
      setTimeout(() => $('#chat-text')?.focus({ preventScroll: true }), 30);
    }
  }

  /* ================= 내보내기 ================= */
  async function saveFile(filename, data) {
    if (typeof window.claude === 'object' && window.claude?.use) {
      let dl = null;
      try {
        dl = await window.claude.use('downloads');
      } catch (e) {}
      if (dl) {
        try {
          await dl.save({ filename, data });
          toast('파일을 저장했어요.');
          return;
        } catch (e) {
          if (e && e.code === 'declined') return;
        }
      }
      return copySheet(filename, data);
    }
    try {
      const blob = new Blob([data], { type: 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1000);
      toast('파일을 저장했어요.');
    } catch (e) {
      copySheet(filename, data);
    }
  }
  function copySheet(filename, data) {
    const sh = openSheet(`${sheetHead('파일 대신 복사하기')}<div class="sheet-body"><p>이 화면에서는 파일 받기가 안 돼요. 아래 내용을 복사해서 <b>${esc(filename)}</b> 파일로 저장해 주세요.</p><textarea class="copy-box" rows="10" readonly>${esc(String(data).replace(/^\uFEFF/, ''))}</textarea></div><div class="sheet-foot"><button class="btn pink grow" id="copy-btn">복사하기</button></div>`);
    $('#copy-btn', sh).onclick = async () => {
      try {
        await navigator.clipboard.writeText(String(data).replace(/^\uFEFF/, ''));
        toast('복사했어요.');
      } catch (e) {
        const ta = $('.copy-box', sh);
        ta.focus();
        ta.select();
        toast('글자를 길게 눌러 복사해 주세요.');
      }
    };
  }
  const csvCell = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = (rows) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  function exportCommissionsCsv() {
    const led = ledgerAll();
    const rows = [['이름', '타입', '진행도', '접수일', '마감일', '완료일', '기본 가격', ...OPTIONS.map((o) => o.label), '합계', '받은 돈', '참고사항']];
    for (const c of commissions().sort(byDeadline))
      rows.push([c.client, c.typeName, CD.stageOf(c.stage).label, c.received, c.deadline, c.doneDate, c.base, ...OPTIONS.map((o) => (c.opts[o.key].on ? c.opts[o.key].amt || '예(금액 미정)' : '')), CD.total(c), paidOf(c.id), c.notes]);
    saveFile(`커미다이어리-커미션-${U.today()}.csv`, csv(rows));
  }
  function exportLedgerCsv() {
    const rows = [['날짜', '구분', '분류', '금액', '커미션', '메모']];
    for (const l of ledgerAll().sort((a, b) => a.date.localeCompare(b.date))) {
      const c = l.cid ? S.get('commissions', l.cid) : null;
      rows.push([l.date, l.kind === 'in' ? '수입' : '지출', l.cat, l.amount, c ? c.client : '', l.memo]);
    }
    saveFile(`커미다이어리-가계부-${U.today()}.csv`, csv(rows));
  }
  function exportIcs() {
    const escI = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//commi-diary//KO', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:커미션 마감'];
    const ev = (uid, date, title, desc) => {
      const d = date.replace(/-/g, '');
      lines.push('BEGIN:VEVENT', `UID:${uid}@commi-diary`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${U.addDays(date, 1).replace(/-/g, '')}`, `SUMMARY:${escI(title)}`, `DESCRIPTION:${escI(desc)}`, 'END:VEVENT');
    };
    for (const c of commissions()) if (c.deadline && c.stage !== 'done') ev(c.id, c.deadline, `[마감] ${c.client} ${c.typeName}`.trim(), `${CD.stageOf(c.stage).long} · ${U.won(CD.total(c))}\n${c.notes}`.slice(0, 900));
    for (const t of S.all('todos')) if (t.date && !t.done) ev(t.id, t.date, t.text, '커미다이어리 할 일');
    lines.push('END:VCALENDAR');
    saveFile('커미다이어리-마감일.ics', lines.join('\r\n'));
  }

  /* ================= 설정 시트 ================= */
  /** 버셀 사이트의 로그인 문지기를 거쳐 들어왔는지 (middleware.js가 남기는 표시) */
  const siteLogin = () => {
    try {
      return !window.claude && /(?:^|;\s*)commi_logged_in=1/.test(document.cookie);
    } catch (e) {
      return false;
    }
  };
  function openSettings() {
    const counts = { c: commissions().length, l: ledgerAll().length, t: S.all('todos').length };
    const where =
      S.mode === 'cloud'
        ? `<b>내 claude.ai 계정</b>에 저장돼요. 같은 계정으로 폰·패드 어디서 열어도 같은 다이어리가 보여요. 이 저장 칸은 나만 볼 수 있어요.`
        : `<b>이 기기의 브라우저</b>에 저장돼요. ${esc(S.cloudNote)} 다른 기기로 옮길 땐 백업 파일을 써요.`;
    const sh = openSheet(`
      ${sheetHead('설정과 데이터')}
      <div class="sheet-body">
        <div class="info-box">${ic(S.mode === 'cloud' ? 'cloud' : 'phone', 20)}<p>${where}<br><small>커미션 ${counts.c} · 가계부 ${counts.l} · 할 일 ${counts.t}</small></p></div>
        <h3 class="mini">백업</h3>
        <div class="set-list">
          <button class="set-item" data-act="backup">${ic('down')}<span><b>백업 파일 받기</b><small>전부 한 파일(.json)로. 가끔 받아 두면 안심이에요.</small></span></button>
          <button class="set-item" data-act="restore">${ic('up')}<span><b>백업 불러오기</b><small>합치기나 덮어쓰기 중에서 골라요.</small></span></button>
        </div>
        <h3 class="mini">노션 · 다른 앱으로</h3>
        <div class="set-list">
          <button class="set-item" data-act="csv-c">${ic('board')}<span><b>커미션 표(.csv)</b><small>노션에서 가져오기 → CSV를 고르면 보드·표가 있는 데이터베이스가 돼요. 엑셀·구글 시트도 OK.</small></span></button>
          <button class="set-item" data-act="csv-l">${ic('wallet')}<span><b>가계부 표(.csv)</b><small>종합소득세 정리할 때 쓰기 좋아요.</small></span></button>
          <button class="set-item" data-act="ics">${ic('cal')}<span><b>마감일 캘린더(.ics)</b><small>폰 기본 캘린더나 구글 캘린더에 마감일을 넣어요.</small></span></button>
        </div>
        <h3 class="mini">고치기</h3>
        <div class="set-list">
          <button class="set-item" data-act="repair">${ic('wrench')}<span><b>데이터 점검·복구</b><small>이상한 숫자나 날짜가 들어간 기록을 찾아서 바로잡아요. 화면이 안 열릴 때 눌러요.</small></span></button>
          ${S.hasSample() ? `<button class="set-item" data-act="wipe-sample">${ic('spark')}<span><b>예시 데이터 지우기</b><small>내가 넣은 기록은 그대로 둬요.</small></span></button>` : `<button class="set-item" data-act="load-sample">${ic('spark')}<span><b>예시 데이터 넣어 보기</b><small>나중에 예시만 골라서 지울 수 있어요.</small></span></button>`}
          <button class="set-item danger" data-act="wipe-all">${ic('trash')}<span><b>모두 지우기</b><small>되돌릴 수 없어요. 먼저 백업을 받아 두세요.</small></span></button>
        </div>
        ${siteLogin() ? `<h3 class="mini">계정</h3>
        <div class="set-list">
          <button class="set-item" data-act="logout">${ic('logout')}<span><b>로그아웃</b><small>이 기기에서 로그아웃해요. 다이어리 데이터는 이 기기에 그대로 남아 있어요.</small></span></button>
        </div>` : ''}
        <p class="hint center">커미다이어리 · 폰·패드 겸용 · 귀엽게 오래오래</p>
      </div>`);
    return sh;
  }

  async function restoreFlow() {
    const inp = $('#file-json');
    inp.value = '';
    inp.onchange = () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      if (file.size > 20 * 1024 * 1024) return toast('파일이 너무 커요.');
      const r = new FileReader();
      r.onload = async () => {
        let obj = null;
        try {
          obj = JSON.parse(String(r.result));
        } catch (e) {
          return toast('백업 파일을 읽지 못했어요. 커미다이어리 .json 파일인지 확인해 주세요.');
        }
        const clean = S.inspectBackup(obj);
        if (!clean || (!clean.commissions.length && !clean.ledger.length && !clean.todos.length && !clean.settings)) return toast('이 파일에는 불러올 기록이 없어요.');
        const ans = await confirmDlg({
          title: '백업을 불러올까요?',
          body: `커미션 ${clean.commissions.length} · 가계부 ${clean.ledger.length} · 할 일 ${clean.todos.length}<br><b>합치기</b>는 지금 기록을 두고 더해요. <b>덮어쓰기</b>는 지금 기록을 백업 내용으로 바꿔요.`,
          ok: '합치기',
          extra: '덮어쓰기',
        });
        if (!ans) return;
        closeSheet();
        toast('불러오는 중…');
        await S.importAll(clean, ans === 'extra');
        toast('백업을 불러왔어요.');
      };
      r.readAsText(file);
    };
    inp.click();
  }

  /* ================= 예시 데이터 ================= */
  async function loadSample() {
    const T = U.today();
    const d = (n) => U.addDays(T, n);
    const now = Date.now();
    const ty = { a: U.uid('y'), b: U.uid('y'), c: U.uid('y') };
    const mk = (o) => ({ ...o, id: U.uid('c'), sample: true, created: now - 1000 * 60 * 60 * 24 * Math.max(0, -U.diffDays(T, o.received)), updated: now });
    const op = (on = {}) => Object.fromEntries(OPTIONS.map((x) => [x.key, on[x.key] !== undefined ? { on: true, amt: on[x.key] } : { on: false, amt: null }]));
    const cs = [
      mk({ client: '유자청', typeName: '반신', base: 45000, opts: op({ rush: 15000, quality: 20000 }), stage: 'line', received: d(-9), deadline: d(2), notes: '자캐 "레모네이드" 반신. 노란 단발, 귤색 후드티. 웃는 얼굴, 한 손 브이.\n참고 이미지는 오픈채팅에 3장.', checklist: [{ text: '러프 컨펌', done: true }, { text: '선화 컨펌', done: false }] }),
      mk({ client: '모래사장', typeName: '전신', base: 70000, opts: op({ complex: null, private: 10000 }), stage: 'rough', received: d(-4), deadline: d(12), notes: '판타지 기사 전신. 갑옷 장식이 많아서 복잡도 추가금은 러프 보고 정하기로 함.' }),
      mk({ client: '하루', typeName: '두상', base: 25000, opts: op(), stage: 'color', noBg: true, received: d(-12), deadline: d(0), notes: '배경 없이 투명 PNG로 전달.' }),
      mk({ client: '레몬별', typeName: '반신', base: 45000, opts: op({ private: 10000 }), stage: 'wait', received: d(-1), deadline: d(20), notes: '입금 확인 후 작업 시작.' }),
      mk({ client: '구름사탕', typeName: '두상', base: 25000, opts: op({ rush: 15000 }), stage: 'bg', received: d(-6), deadline: d(-1), notes: '빠른 마감. 배경은 단색 + 별 패턴.' }),
      mk({ client: '소금빵', typeName: '전신', base: 70000, opts: op({ quality: 20000 }), stage: 'done', received: d(-25), deadline: d(-3), doneDate: d(-4), notes: '' }),
    ];
    const L = (o) => ({ ...o, id: U.uid('l'), sample: true, created: now });
    const ls = [
      L({ kind: 'in', cat: '커미션', amount: 80000, date: d(-9), cid: cs[0].id }),
      L({ kind: 'in', cat: '커미션', amount: 40000, date: d(-4), cid: cs[1].id, memo: '선입금 50%' }),
      L({ kind: 'in', cat: '커미션', amount: 25000, date: d(-12), cid: cs[2].id }),
      L({ kind: 'in', cat: '커미션', amount: 40000, date: d(-6), cid: cs[4].id }),
      L({ kind: 'in', cat: '커미션', amount: 90000, date: d(-25), cid: cs[5].id }),
      L({ kind: 'out', cat: '프로그램·구독', amount: 9900, date: d(-10), memo: '클립 스튜디오 월 구독' }),
      L({ kind: 'out', cat: '재료·장비', amount: 12000, date: d(-15), memo: '펜심 세트' }),
    ];
    const m0 = U.thisYm();
    [520000, 760000, 470000, 1050000, 640000].forEach((amt, i) => {
      const ym = U.ymShift(m0, -(5 - i));
      ls.push(L({ kind: 'in', cat: '커미션', amount: amt, date: ym + '-25', memo: `${Number(ym.slice(5))}월 커미션 합계` }));
    });
    const tds = [
      { text: '유자청님 선화 컨펌 받기', date: d(0) },
      { text: '모래사장님 복잡도 추가금 안내하기', date: d(1) },
      { text: '다음 달 슬롯 오픈 공지 올리기', date: d(3) },
      { text: '펜심 주문', date: '' },
      { text: '하루님 채색 1차 전달', date: d(-1), done: true },
    ].map((t) => ({ ...t, id: U.uid('t'), sample: true, created: now }));
    const ops = [...cs.map((item) => ({ kind: 'commissions', item })), ...ls.map((item) => ({ kind: 'ledger', item })), ...tds.map((item) => ({ kind: 'todos', item }))];
    toast('예시 데이터를 넣는 중…');
    await S.bulk(ops);
    S.patchSettings((s) => {
      s.welcomed = true;
      if (!s.types.length) {
        s.types = [
          { id: ty.a, name: '두상', price: 25000, sample: true },
          { id: ty.b, name: '반신', price: 45000, sample: true },
          { id: ty.c, name: '전신', price: 70000, sample: true },
        ];
        s.plans[m0] = { [ty.a]: 6, [ty.b]: 5, [ty.c]: 3 };
      }
      const od = s.optDefaults;
      if (!OPTIONS.some((o) => od[o.key].amt || od[o.key].rate)) {
        od.private = { amt: 10000, rate: 20 };
        od.complex = { amt: null, rate: 30 };
        od.quality = { amt: 20000, rate: 10 };
        od.rush = { amt: 15000, rate: 20 };
      }
      if (!s.goal) s.goal = 1200000;
    });
    toast('예시 데이터를 넣었어요. 둘러보고 지워도 돼요.');
  }

  /* ================= 버튼 동작 모음 ================= */
  const ACT = {
    go: (el) => go(el.dataset.tab),
    settings: () => openSettings(),
    'close-sheet': () => closeSheet(),
    'new-c': (el) => openCommission(null, { deadline: el.dataset.deadline }),
    'open-c': (el) => openCommission(el.dataset.id),
    'next-stage': (el) => {
      const c = S.get('commissions', el.dataset.id);
      if (!c) return;
      const next = CD.nextStage(c);
      setStage(c, next);
      toast(`${c.client}님: ${CD.stageOf(next).long}${next === 'done' ? '! 수고했어요' : ''}`, { label: '되돌리기', run: () => S.put('commissions', c) });
    },
    'pick-day': (el) => {
      UI.calDay = el.dataset.d;
      if (UI.calDay.slice(0, 7) !== UI.calYm) UI.calYm = UI.calDay.slice(0, 7);
      renderView();
      const ag = $('.agenda');
      if (ag && ag.getBoundingClientRect().top > window.innerHeight - 120) ag.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    'cal-month': (el) => {
      const d = Number(el.dataset.d);
      UI.calYm = d === 0 ? U.thisYm() : U.ymShift(UI.calYm, d);
      UI.calDay = d === 0 ? U.today() : UI.calYm + '-01';
      renderView();
    },
    'money-month': (el) => {
      const d = Number(el.dataset.d);
      UI.moneyYm = d === 0 ? U.thisYm() : U.ymShift(UI.moneyYm, d);
      renderView();
    },
    'fc-month': (el) => {
      const d = Number(el.dataset.d);
      UI.fcYm = d === 0 ? U.thisYm() : U.ymShift(UI.fcYm, d);
      renderView();
    },
    'todo-toggle': (el) => {
      const t = S.get('todos', el.dataset.id);
      if (t) S.put('todos', { ...t, done: !t.done });
    },
    'todo-edit': (el) => openTodo(el.dataset.id),
    'view-mode': (el) => S.patchSettings((s) => (s.view.board = el.dataset.v)),
    'hide-done': () => S.patchSettings((s) => (s.view.hideDone = !s.view.hideDone)),
    'new-l': (el) => openLedger(null, { kind: el.dataset.kind }),
    'open-l': (el) => openLedger(el.dataset.id),
    pay: (el) => {
      const c = S.get('commissions', el.dataset.id);
      if (c) openLedger(null, { kind: 'in', cid: c.id, amount: Math.max(0, CD.total(c) - paidOf(c.id)) });
    },
    slot: (el) =>
      S.patchSettings((s) => {
        const p = (s.plans[UI.fcYm] = s.plans[UI.fcYm] || {});
        p[el.dataset.id] = U.clampInt((p[el.dataset.id] || 0) + Number(el.dataset.d), 0, 999, 0);
      }),
    'opt-rate': (el) =>
      S.patchSettings((s) => {
        const o = s.optDefaults[el.dataset.k];
        o.rate = U.clampInt(o.rate + Number(el.dataset.d), 0, 100, 0);
      }),
    'type-add': () => {
      if (S.settings.types.length >= 30) return toast('타입은 30개까지예요.');
      S.patchSettings((s) => s.types.push({ id: U.uid('y'), name: `새 타입 ${s.types.length + 1}`, price: 30000 }));
      toast('타입을 추가했어요. 이름과 가격을 바꿔 주세요.');
    },
    'type-del': async (el) => {
      const t = S.settings.types.find((x) => x.id === el.dataset.id);
      if (!t) return;
      if (!(await confirmDlg({ title: `'${t.name}' 타입을 지울까요?`, body: '이미 들어온 커미션은 그대로예요.', ok: '지우기', danger: true }))) return;
      S.patchSettings((s) => {
        s.types = s.types.filter((x) => x.id !== t.id);
        for (const p of Object.values(s.plans)) delete p[t.id];
      });
    },
    'bot-settings': () => openBot(),
    quick: (el) => sendChat(el.dataset.q),
    stop: () => UI.ctl && UI.ctl.abort(),
    undo: (el) => {
      const fn = UI.undo.get(el.dataset.id);
      if (!fn) return;
      fn();
      UI.undo.delete(el.dataset.id);
      S.setChat(S.chat.map((m) => (m.id === el.dataset.id ? { ...m, text: m.text + ' → 되돌렸어요' } : m)));
    },
    backup: () => saveFile(`커미다이어리-백업-${U.today()}.json`, JSON.stringify(S.exportAll(), null, 1)),
    restore: () => restoreFlow(),
    'csv-c': () => exportCommissionsCsv(),
    'csv-l': () => exportLedgerCsv(),
    ics: () => exportIcs(),
    repair: async () => {
      const n = await S.repair();
      closeSheet();
      render();
      toast(n ? `기록 ${n}개를 바로잡았어요.` : '점검했어요. 이상한 기록이 없어요.');
    },
    'repair-retry': async () => {
      await S.repair();
      render();
    },
    retry: () => render(),
    reload: () => location.reload(),
    'load-sample': async () => {
      closeSheet();
      await loadSample();
    },
    'start-empty': () => S.patchSettings((s) => (s.welcomed = true)),
    'wipe-sample': async () => {
      if (!(await confirmDlg({ title: '예시 데이터를 지울까요?', body: '내가 직접 넣은 기록은 남아요.', ok: '예시 지우기', danger: true }))) return;
      closeSheet();
      await S.wipe(true);
      toast('예시 데이터를 지웠어요.');
    },
    logout: async () => {
      if (!(await confirmDlg({ title: '로그아웃할까요?', body: '다시 들어올 땐 아이디와 비밀번호가 필요해요. 이 기기의 다이어리 데이터는 지워지지 않아요.', ok: '로그아웃' }))) return;
      location.href = '/logout';
    },
    'wipe-all': async () => {
      if (!(await confirmDlg({ title: '정말 모두 지울까요?', body: '커미션, 가계부, 할 일, 채팅이 전부 지워져요. <b>되돌릴 수 없어요.</b>', ok: '모두 지우기', danger: true, extra: '백업 먼저 받기' }).then((r) => (r === 'extra' ? (ACT.backup(), false) : r)))) return;
      closeSheet();
      await S.wipe(false);
      toast('모두 지웠어요.');
    },
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = ACT[el.dataset.act];
    if (!fn) return;
    if (el.tagName === 'A') e.preventDefault();
    if (main.contains(el)) UI.local = true;
    try {
      const r = fn(el, e);
      if (r && r.catch) r.catch((err) => (console.error(err), toast('문제가 생겼어요. 다시 해 주세요.')));
    } catch (err) {
      console.error(err);
      toast('문제가 생겼어요. 다시 해 주세요.');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#dlg-root').hidden) return;
      closeSheet();
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('article[data-act], tr[data-act], section[data-act]')) {
      e.preventDefault();
      e.target.click();
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.id === 'chat-text') {
      if (window.matchMedia('(pointer: coarse)').matches) return; // 폰은 엔터 = 줄바꿈
      e.preventDefault();
      const fm = e.target.form;
      if (fm.requestSubmit) fm.requestSubmit();
      else fm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target;
    const kind = f.dataset.submit;
    if (!kind) return;
    e.preventDefault();
    if (kind === 'todo-add') {
      const v = f.t.value.trim();
      if (!v) return;
      UI.local = true;
      S.put('todos', { id: U.uid('t'), text: v, date: U.date(f.dataset.date) || U.today(), created: Date.now() });
    } else if (kind === 'send') {
      const ta = $('#chat-text');
      const v = ta.value;
      ta.value = '';
      sendChat(v);
    } else if (kind === 'save-key') {
      const k = f.key.value.trim();
      if (!k) return;
      const model = f.model.value;
      AI.setKey(k, CD.providerOf(model));
      S.patchSettings((s) => (s.bot.model = model));
      toast('비서를 연결했어요. 말 걸어 보세요!');
      render();
    } else if (kind === 'goal') {
      f.querySelector('input').blur();
    }
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.input === 'search') {
      UI.q = t.value.slice(0, 50);
      const body = $('#board-body');
      if (body) body.innerHTML = boardBody();
    } else if (t.dataset.input === 'autosize') {
      t.style.height = 'auto';
      t.style.height = Math.min(140, t.scrollHeight) + 'px';
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    const k = t.dataset.change;
    if (!k || !main.contains(t)) return;
    if (t.matches('[data-money]')) moneyInputFix(t);
    UI.local = true;
    const id = t.dataset.id;
    if (k === 'sort') S.patchSettings((s) => (s.view.sort = t.value));
    else if (k === 'goal') S.patchSettings((s) => (s.goal = U.parseMoney(t.value) || 0));
    else if (k === 'type-name')
      S.patchSettings((s) => {
        const ty = s.types.find((x) => x.id === id);
        if (ty) ty.name = t.value.trim().slice(0, 30) || ty.name;
      });
    else if (k === 'type-price')
      S.patchSettings((s) => {
        const ty = s.types.find((x) => x.id === id);
        if (ty) ty.price = U.parseMoney(t.value) || 0;
      });
    else if (k === 'slot-set')
      S.patchSettings((s) => {
        const p = (s.plans[UI.fcYm] = s.plans[UI.fcYm] || {});
        p[id] = U.clampInt(t.value, 0, 999, 0);
      });
    else if (k === 'gate-model') {
      const P = CD.PROVIDERS[CD.providerOf(t.value)];
      const f = t.form;
      $('#gate-key-l').textContent = P.keyLabel;
      $('#gate-key-w').textContent = P.where;
      f.key.placeholder = P.ph;
      f.key.value = AI.getKey(CD.providerOf(t.value));
    } else if (k === 'opt-amt')
      S.patchSettings((s) => {
        s.optDefaults[t.dataset.k].amt = U.parseMoney(t.value) || null;
      });
  });

  /* ================= 이동 ================= */
  function go(tab) {
    if (!TAB_KEYS.includes(tab)) tab = 'home';
    if (location.hash !== '#' + tab) {
      location.hash = tab;
      return;
    }
    UI.tab = tab;
    closeSheet();
    render();
    main.scrollTop = 0;
  }
  window.addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    UI.tab = TAB_KEYS.includes(h) ? h : 'home';
    closeSheet();
    render();
    main.scrollTop = 0;
  });

  window.addEventListener('error', (e) => console.error(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => console.error(e.reason));

  /* ================= 시작 ================= */
  async function boot() {
    const h = location.hash.slice(1);
    let start = 'home';
    try {
      const last = localStorage.getItem('commi-diary.tab');
      const crashed = localStorage.getItem(CRASH);
      if (TAB_KEYS.includes(h)) start = h;
      else if (TAB_KEYS.includes(last)) start = last;
      if (crashed && crashed === start) start = 'home'; // 지난번에 그 화면에서 멈췄으면 오늘 화면부터
      localStorage.removeItem(CRASH);
    } catch (e) {
      if (TAB_KEYS.includes(h)) start = h;
    }
    UI.tab = start;
    renderTabs();
    AI.init().then(() => UI.ready && render());
    await S.init();
    UI.ready = true;
    render();
  }
  boot().catch((e) => {
    console.error(e);
    main.innerHTML = `<section class="card error-card"><h1>다이어리를 여는 중에 문제가 생겼어요</h1><p>잠시 뒤 다시 열어 주세요. 계속 안 되면 아래 버튼으로 이 기기의 데이터를 백업 받을 수 있어요.</p><div class="row-btns"><button class="btn pink" data-act="reload">다시 열기</button><button class="btn" data-act="backup">백업 받기</button></div></section>`;
  });
}
