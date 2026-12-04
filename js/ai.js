/* 커미다이어리 — AI 비서 연결
   1) claude.ai 아티팩트로 열면: 내 claude.ai 계정의 Claude를 그대로 사용 (API 키 필요 없음)
   2) 일반 사이트/파일로 열면: 내 API 키로 직접 호출
      - Claude: Anthropic 공식 SDK(@anthropic-ai/sdk)
      - Gemini: Google 공식 SDK(@google/genai)
      (claude.ai 아티팩트 안에서는 다른 서버로의 연결이 막혀 있어서 Gemini는 일반 사이트에서만 돼요) */
{
  const CD = window.CD;
  const { U } = CD;
  // API 키는 이 기기에만. 클라우드·백업에 절대 올리지 않음
  const KEY_LS = { anthropic: 'commi-diary.apikey', google: 'commi-diary.apikey.google' };
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.12.0/+esm';
  const GENAI_URL = 'https://cdn.jsdelivr.net/npm/@google/genai@3.7.0/dist/web/index.mjs/+esm';

  const A = (CD.AI = { mode: 'checking', sample: null });

  A.init = async () => {
    const hasClaude = typeof window.claude === 'object' && window.claude && typeof window.claude.use === 'function';
    if (hasClaude) {
      try {
        A.sample = await window.claude.use('sample');
      } catch (e) {
        A.sample = null;
      }
      A.mode = A.sample ? 'claude' : 'none';
    } else {
      A.mode = 'key';
    }
    return A.mode;
  };

  const prov = (p) => (KEY_LS[p] ? p : CD.providerOf(CD.Store.settings.bot.model));
  /** provider를 안 주면 지금 고른 모델의 키 */
  A.getKey = (p) => {
    try {
      return localStorage.getItem(KEY_LS[prov(p)]) || '';
    } catch (e) {
      return '';
    }
  };
  A.setKey = (k, p) => {
    try {
      k = String(k || '').trim();
      if (k) localStorage.setItem(KEY_LS[prov(p)], k);
      else localStorage.removeItem(KEY_LS[prov(p)]);
    } catch (e) {
      /* 저장 불가한 브라우저 */
    }
  };
  A.ready = () => A.mode === 'claude' || (A.mode === 'key' && !!A.getKey());

  let sdkPromise = null;
  const loadSdk = () => {
    if (!sdkPromise)
      sdkPromise = import(SDK_URL).then((m) => m.default || m.Anthropic).catch((e) => {
        sdkPromise = null;
        throw e;
      });
    return sdkPromise;
  };
  let genaiPromise = null;
  const loadGenai = () => {
    if (!genaiPromise)
      genaiPromise = import(GENAI_URL).catch((e) => {
        genaiPromise = null;
        throw e;
      });
    return genaiPromise;
  };

  /* ---------- 비서에게 줄 설명서 (작업 현황 포함) ---------- */
  A.PRESETS = [
    { name: '다정한 매니저', text: '다정하고 똑 부러진 매니저. 마감은 꼼꼼히 챙기지만 잔소리는 귀엽게 해. 잘한 건 꼭 칭찬해 주고, 무리하는 것 같으면 쉬라고 말해 줘.' },
    { name: '츤데레 비서', text: '겉으로는 퉁명스럽지만 속으로는 엄청 챙겨 주는 츤데레 비서. "딱히 걱정돼서 하는 말은 아니거든?" 같은 말투. 그래도 정보는 정확하게.' },
    { name: '냉철한 PM', text: '군더더기 없는 프로젝트 매니저. 우선순위와 일정 위주로 짧고 명확하게 정리해. 위험한 마감은 먼저 경고해.' },
    { name: '수다쟁이 친구', text: '같이 작업하는 동네 친구처럼 반말로 수다 떨듯 말해. 리액션이 크고 응원을 많이 해 줘. 그래도 일정 얘기는 정확하게.' },
  ];

  A.buildContext = () => {
    const S = CD.Store;
    const today = U.today();
    const cs = S.all('commissions');
    const ledger = S.all('ledger');
    const active = cs.filter((c) => c.stage !== 'done').sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
    const done = cs.filter((c) => c.stage === 'done').sort((a, b) => (b.doneDate || '').localeCompare(a.doneDate || '')).slice(0, 5);
    const line = (c) => {
      const d = U.dday(c.deadline);
      const total = CD.total(c);
      const paid = CD.paidFor(c.id, ledger);
      const opts = CD.OPTIONS.filter((o) => c.opts[o.key].on).map((o) => o.label + (c.opts[o.key].amt ? ` ${U.comma(c.opts[o.key].amt)}원` : ''));
      return [
        `id=${c.id}`,
        c.client,
        c.typeName || '타입 없음',
        CD.stageOf(c.stage).long + (c.noBg ? ' (배경 없음)' : ''),
        c.deadline ? `마감 ${c.deadline} (${U.ddayLabel(d)})` : '마감일 없음',
        `금액 ${U.comma(total)}원, ${paid >= total && total > 0 ? '입금 완료' : `받은 돈 ${U.comma(paid)}원`}`,
        opts.length ? '조건: ' + opts.join(', ') : '',
        c.notes ? '참고: ' + c.notes.replace(/\s+/g, ' ').slice(0, 90) : '',
      ]
        .filter(Boolean)
        .join(' | ');
    };
    const todos = S.all('todos')
      .filter((t) => !t.done)
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
      .slice(0, 25);
    const f = CD.calcMonth ? CD.calcMonth(U.thisYm()) : null;
    const out = [];
    out.push(`[오늘] ${U.full(today)} (${today})`);
    out.push(`[진행 중 커미션 ${active.length}건]`);
    out.push(active.length ? active.slice(0, 30).map((c) => '- ' + line(c)).join('\n') : '- 없음');
    if (done.length) out.push('[최근 완료]\n' + done.map((c) => `- ${c.client} ${c.typeName || ''} (완료 ${c.doneDate || '날짜 없음'})`).join('\n'));
    out.push('[할 일(안 끝난 것)]');
    out.push(todos.length ? todos.map((t) => `- ${t.date ? t.date : '날짜 없음'} ${t.text}`).join('\n') : '- 없음');
    if (f) {
      out.push(
        `[이번 달 돈] 들어온 돈 ${U.comma(f.inSum)}원, 쓴 돈 ${U.comma(f.outSum)}원, 받을 돈 ${U.comma(f.due)}원, 오픈 예측 ${U.comma(f.plan)}원, 예상 월매출 ${U.comma(f.low)}~${U.comma(f.high)}원` +
          (f.goal ? `, 목표 ${U.comma(f.goal)}원` : '')
      );
    }
    return out.join('\n');
  };

  A.buildRules = () => {
    const b = CD.Store.settings.bot;
    const persona = b.prompt.trim() || A.PRESETS[0].text;
    return [
      `너는 일러스트 커미션 작가의 개인 비서야. 너의 이름은 "${b.name}"이고, 사용자를 "${b.call}"(이)라고 불러.`,
      `[캐릭터와 말투]\n${persona}`,
      '[답장 규칙]',
      b.length === 'short' ? '- 메신저처럼 짧게. 보통 1~3문장, 정리가 필요할 때만 몇 줄 더.' : '- 메신저처럼 자연스럽게. 필요하면 길게 써도 되지만 12줄을 넘기지 마.',
      '- 마크다운 제목, 표, 굵은 글씨(**) 쓰지 마. 목록이 필요하면 줄마다 "- "로 시작해.',
      '- [작업 현황]은 앱에 저장된 진짜 데이터야. 거기 없는 커미션, 날짜, 금액은 지어내지 마. 모르면 모른다고 해.',
      '- 날짜 계산은 [오늘] 기준으로 해. 커미션 id는 사용자에게 보여 주지 마.',
      '[앱 조작] 사용자가 원하거나 동의했을 때만, 답장 맨 끝에 한 줄에 하나씩 아래 형식을 적으면 앱이 실행해. 이 줄은 사용자에게 안 보이니, 본문에 무엇을 했는지 한마디 해 줘.',
      '<<할일|YYYY-MM-DD|할 일 내용>>  (날짜가 없으면 <<할일||할 일 내용>>)',
      '<<진행|커미션id|단계>>  (단계: 대기, 러프, 선화, 채색, 배경, 완료 중 하나)',
      '[작업 현황]',
      A.buildContext(),
    ].join('\n');
  };

  /* ---------- 앱 조작 줄 읽기 ---------- */
  const ACT_RE = /<<\s*(할일|진행)\s*\|([^|>\n]*)\|([^>\n]*)>>/g;
  A.visible = (text) =>
    String(text)
      .replace(ACT_RE, '')
      .replace(/<<[^>]*>>/g, '')
      .replace(/<<[^>]*$/, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  A.actions = (text) => {
    const out = [];
    for (const m of String(text).matchAll(ACT_RE)) {
      if (m[1] === '할일') {
        const date = U.date(m[2].trim());
        const t = m[3].trim().slice(0, 200);
        if (t) out.push({ type: 'todo', date, text: t });
      } else {
        const id = U.validId(m[2].trim());
        const st = CD.STAGES.find((s) => s.label === m[3].trim());
        if (id && st) out.push({ type: 'stage', id, stage: st.key });
      }
      if (out.length >= 8) break;
    }
    return out;
  };

  /* ---------- 오류 문구 ---------- */
  const sampleErr = (e) => {
    const c = (e && e.code) || 'upstream_error';
    if (c === 'cancelled') return { code: c, text: '' };
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(c))
      return { code: c, text: 'Claude 사용이 허락되지 않았어요. 이 화면에서는 비서를 쓸 수 없어요.', fatal: true };
    if (c === 'rate_limited') return { code: c, text: e.reason === 'usage_limit' ? 'Claude 사용량 한도에 닿았어요. 조금 있다가 다시 말 걸어 주세요.' : '말을 너무 빨리 걸었어요. 잠깐 쉬었다가 다시 보내 주세요.' };
    if (c === 'session_expired') return { code: c, text: '로그인이 풀렸어요. claude.ai에 다시 로그인해 주세요.' };
    if (c === 'refused') return { code: c, text: '이 말에는 답하기 어려워요. 다르게 물어봐 줄래요?' };
    if (c === 'prompt_too_large') return { code: c, text: '대화가 너무 길어졌어요. 채팅 비우기를 하고 다시 해 주세요.' };
    return { code: c, text: '답장을 못 받았어요. 잠시 뒤 다시 보내 주세요.' };
  };
  const sdkErr = (Anthropic, e) => {
    if (e && (e.name === 'AbortError' || (Anthropic.APIUserAbortError && e instanceof Anthropic.APIUserAbortError))) return { code: 'cancelled', text: '' };
    if (Anthropic.AuthenticationError && e instanceof Anthropic.AuthenticationError) return { code: 'auth', text: 'API 키가 맞지 않아요. 비서 설정에서 키를 다시 넣어 주세요.' };
    if (Anthropic.PermissionDeniedError && e instanceof Anthropic.PermissionDeniedError) return { code: 'perm', text: '이 API 키로는 이 모델을 쓸 수 없어요. 비서 설정에서 다른 모델을 골라 보세요.' };
    if (Anthropic.NotFoundError && e instanceof Anthropic.NotFoundError) return { code: 'notfound', text: '모델을 찾지 못했어요. 비서 설정에서 모델을 바꿔 보세요.' };
    if (Anthropic.RateLimitError && e instanceof Anthropic.RateLimitError) return { code: 'rate', text: '요청이 많아서 잠깐 막혔어요. 조금 뒤 다시 보내 주세요.' };
    if (Anthropic.BadRequestError && e instanceof Anthropic.BadRequestError) return { code: 'bad', text: '요청이 거절됐어요: ' + String(e.message || '').slice(0, 120) };
    if (Anthropic.APIConnectionError && e instanceof Anthropic.APIConnectionError) return { code: 'net', text: '인터넷 연결을 확인해 주세요.' };
    if (Anthropic.APIError && e instanceof Anthropic.APIError) return { code: 'api', text: `API 오류(${e.status || '?'})가 났어요. 잠시 뒤 다시 해 주세요.` };
    return { code: 'unknown', text: '답장을 못 받았어요. 잠시 뒤 다시 보내 주세요.' };
  };

  const genaiErr = (G, e, signal) => {
    if ((signal && signal.aborted) || (e && e.name === 'AbortError')) return { code: 'cancelled', text: '' };
    const st = e && (e.status || e.code);
    if (G && G.ApiError && e instanceof G.ApiError) {
      if (st === 400 && /api[ _-]?key/i.test(e.message || '')) return { code: 'auth', text: 'Gemini API 키가 맞지 않아요. 비서 설정에서 키를 다시 넣어 주세요.' };
      if (st === 401 || st === 403) return { code: 'auth', text: '이 Gemini API 키로는 쓸 수 없어요. 키와 모델 사용 권한을 확인해 주세요.' };
      if (st === 404) return { code: 'notfound', text: '이 Gemini 모델을 찾지 못했어요. 비서 설정에서 모델을 바꿔 보세요.' };
      if (st === 429) return { code: 'rate', text: 'Gemini 사용량 한도에 닿았어요. 조금 뒤 다시 보내 주세요.' };
      if (st === 400) return { code: 'bad', text: '요청이 거절됐어요: ' + String(e.message || '').slice(0, 120) };
      return { code: 'api', text: `Gemini 오류(${st || '?'})가 났어요. 잠시 뒤 다시 해 주세요.` };
    }
    if (e instanceof TypeError) return { code: 'net', text: '인터넷 연결을 확인해 주세요.' };
    return { code: 'unknown', text: '답장을 못 받았어요. 잠시 뒤 다시 보내 주세요.' };
  };

  /**
   * 대화 보내기. turns: [{role:'user'|'assistant', content}] (오래된 것부터)
   * onText(보이는 글자 전체) 로 실시간 표시. 끝나면 전체 원문을 돌려줌. 실패하면 {code,text,partial} 를 throw.
   */
  A.chat = async (turns, { onText, signal }) => {
    const bot = CD.Store.settings.bot;
    const rules = A.buildRules();
    // 첫 차례는 user여야 하므로 앞쪽 assistant 차례는 뺌
    while (turns.length && turns[0].role !== 'user') turns.shift();
    if (!turns.length) throw { code: 'invalid', text: '보낼 말이 없어요.' };

    if (A.mode === 'claude') {
      try {
        const res = await A.sample([{ role: 'user', content: rules }, ...turns], {
          cache: false,
          signal,
          modelTier: bot.speed === 'default' ? 'default' : 'quick',
          onText: ({ text }) => onText && onText(text),
        });
        return res.text;
      } catch (e) {
        const m = sampleErr(e);
        m.partial = e && e.text ? e.text : '';
        throw m;
      }
    }

    if (A.mode === 'key' && CD.providerOf(bot.model) === 'google') {
      const key = A.getKey('google');
      if (!key) throw { code: 'nokey', text: '비서 설정에서 Gemini API 키를 먼저 넣어 주세요.' };
      let G;
      try {
        G = await loadGenai();
      } catch (e) {
        throw { code: 'sdk', text: 'Gemini 연결 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.' };
      }
      let acc = '';
      try {
        const ai = new G.GoogleGenAI({ apiKey: key });
        const stream = await ai.models.generateContentStream({
          model: bot.model,
          contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
          config: { systemInstruction: rules, ...(signal ? { abortSignal: signal } : {}) },
        });
        for await (const chunk of stream) {
          if (signal && signal.aborted) throw { name: 'AbortError' };
          const d = chunk && chunk.text;
          if (d) {
            acc += d;
            if (onText) onText(acc);
          }
        }
      } catch (e) {
        const m = genaiErr(G, e, signal);
        m.partial = acc;
        throw m;
      }
      if (!acc) throw { code: 'refused', text: '답장이 비어 있어요. 다르게 물어봐 줄래요?', partial: '' };
      return acc;
    }

    if (A.mode === 'key') {
      const key = A.getKey('anthropic');
      if (!key) throw { code: 'nokey', text: '비서 설정에서 Anthropic API 키를 먼저 넣어 주세요.' };
      let Anthropic;
      try {
        Anthropic = await loadSdk();
      } catch (e) {
        throw { code: 'sdk', text: 'Claude 연결 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.' };
      }
      const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
      const params = {
        model: bot.model,
        max_tokens: 64000,
        system: rules,
        messages: turns.map((t) => ({ role: t.role, content: t.content })),
        output_config: { effort: 'low' }, // 채팅은 빠른 답장이 중요
      };
      // Opus 5.5 / Sonnet 5.5: 안전 필터에 걸리면 서버가 다른 모델로 자동으로 이어서 답함
      if (bot.model === 'claude-opus-5-5' || bot.model === 'claude-sonnet-5-5') {
        params.betas = ['server-side-fallback-2026-07-01'];
        params.fallbacks = 'default';
      }
      let acc = '';
      let stream;
      try {
        stream = client.beta.messages.stream(params);
        if (signal) {
          if (signal.aborted) stream.abort();
          else signal.addEventListener('abort', () => stream.abort(), { once: true });
        }
        stream.on('text', (d) => {
          acc += d;
          if (onText) onText(acc);
        });
        const msg = await stream.finalMessage();
        if (msg.stop_reason === 'refusal') throw { code: 'refused', text: '이 말에는 답하기 어려워요. 다르게 물어봐 줄래요?', partial: '' };
        const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
        return text || acc;
      } catch (e) {
        if (e && e.code === 'refused') throw e;
        const m = sdkErr(Anthropic, e);
        m.partial = acc;
        throw m;
      }
    }
    throw { code: 'none', text: '이 화면에서는 AI 비서를 쓸 수 없어요.', fatal: true };
  };
}
