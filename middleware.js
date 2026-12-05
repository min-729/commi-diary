/* 커미다이어리 — 버셀 로그인 문지기 (Vercel Routing Middleware)
   - 아이디·비밀번호는 코드에 없고 버셀 환경 변수에만 있어요 (저장소가 공개라서).
     SITE_AUTH_USERNAME / SITE_AUTH_PASSWORD / SITE_AUTH_SECRET
   - 한 번 로그인하면 180일 동안 로그인이 유지돼요.
   - 비밀번호나 SECRET을 바꾸면 모든 기기가 로그아웃돼요.
   - 환경 변수가 없으면 아무도 못 들어오게 닫아 둬요.
   - claude.ai 링크(아티팩트)에는 이 파일이 올라가지 않아요. 버셀 사이트에서만 동작해요. */
import { next } from '@vercel/functions';

export const config = { matcher: '/(.*)', runtime: 'nodejs' };

const COOKIE = 'commi_site_auth';
const FLAG = 'commi_logged_in'; // 화면에 로그아웃 버튼을 보여 주기 위한 표시(비밀 아님)
const MAX_AGE = 60 * 60 * 24 * 180;
const NOINDEX = { 'X-Robots-Tag': 'noindex, nofollow' };

const creds = () => ({
  user: (process.env.SITE_AUTH_USERNAME || '').trim(),
  pass: process.env.SITE_AUTH_PASSWORD || '',
  secret: process.env.SITE_AUTH_SECRET || '',
});

const sha256 = async (text) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
};
const tokenOf = (c) => sha256(['commi-diary', c.user, c.pass, c.secret].join('\n'));

/** 길이가 달라도 시간이 같게 걸리는 비교 */
const same = (a, b) => {
  a = String(a);
  b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
};

const readCookie = (req, name) => {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
};

/** 로그인 뒤 돌아갈 곳: 이 사이트 안의 경로만 */
const safeNext = (v) => {
  v = String(v || '/');
  return v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') && !v.startsWith('/login') && !v.startsWith('/logout') ? v : '/';
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const page = (body, status = 200, extra = {}) =>
  new Response(
    `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#FFEEF4">
<meta name="robots" content="noindex, nofollow">
<title>커미다이어리 로그인</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Jua&family=Noto+Sans+KR:wght@400;700&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px 16px;background:#ffeef4 radial-gradient(#ffd6e5 1.5px,transparent 1.6px) 0 0/18px 18px;color:#3a1e2c;font:14px/1.55 'Noto Sans KR',system-ui,sans-serif;word-break:keep-all}
.box{width:min(100%,360px);background:#fff;border:2px solid #3a1e2c;border-radius:22px;box-shadow:5px 5px 0 #3a1e2c;padding:22px 20px;position:relative}
.box::before{content:'';position:absolute;inset:0 0 auto;height:7px;border-radius:20px 20px 0 0;background:repeating-conic-gradient(#ff6fa8 0 25%,#fff 0 50%) 0 0/14px 14px;border-bottom:1.5px solid #3a1e2c}
h1{font:400 22px/1.15 Jua,'Noto Sans KR',sans-serif;margin:10px 0 4px;display:flex;align-items:center;gap:8px}
p{margin:0 0 16px;color:#6e4a5c;font-size:12.5px}
label{display:block;font-weight:700;font-size:12.5px;margin:0 0 12px}
input{display:block;width:100%;margin-top:5px;font:inherit;font-size:16px;min-height:42px;padding:8px 12px;border:2px solid #f3cfdf;border-radius:14px;background:#fff;color:inherit}
input:focus{outline:none;border-color:#3a1e2c;box-shadow:0 0 0 4px #ffc4da}
button{width:100%;min-height:42px;margin-top:4px;border:2px solid #3a1e2c;border-radius:999px;background:#ff6fa8;font:inherit;font-weight:700;color:#3a1e2c;box-shadow:3px 3px 0 #3a1e2c;cursor:pointer}
button:active{transform:translate(2px,2px);box-shadow:none}
.err{background:#fff0f1;border:1.5px solid #d93a48;color:#b3202e;border-radius:12px;padding:8px 10px;margin:0 0 12px;font-size:12.5px}
small{display:block;margin-top:14px;color:#6e4a5c;font-size:11.5px}
code{background:#fff6f9;border:1px solid #f3cfdf;border-radius:6px;padding:0 4px}
</style>
</head>
<body><main class="box">${body}</main></body>
</html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...NOINDEX, ...extra } }
  );

const HEART = '<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path d="M16 27S4 19.6 4 11a6.6 6.6 0 0 1 12-3.8A6.6 6.6 0 0 1 28 11c0 8.6-12 16-12 16z" fill="#FF6FA8" stroke="#3A1E2C" stroke-width="2.4"/></svg>';

const loginPage = (nextPath, error = '', user = '', status = 200) =>
  page(
    `<h1>${HEART}커미다이어리</h1>
    <p>작가님만 들어올 수 있어요. 한 번 로그인하면 이 기기에서 180일 동안 유지돼요.</p>
    ${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
    <form method="post" action="/login">
      <input type="hidden" name="next" value="${esc(nextPath)}">
      <label>아이디<input name="username" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(user)}" required maxlength="100"></label>
      <label>비밀번호<input name="password" type="password" autocomplete="current-password" required maxlength="200"></label>
      <button>들어가기</button>
    </form>`,
    status
  );

const setupPage = () =>
  page(
    `<h1>${HEART}설정이 필요해요</h1>
    <p>버셀 프로젝트의 <b>Settings → Environment Variables</b>에 아래 두 개를 넣고 다시 배포해 주세요.</p>
    <label>아이디<input readonly value="SITE_AUTH_USERNAME"></label>
    <label>비밀번호<input readonly value="SITE_AUTH_PASSWORD"></label>
    <small>넣기 전까지는 아무도 들어올 수 없게 닫혀 있어요. <code>SITE_AUTH_SECRET</code>(아무 긴 글자)도 넣으면 더 안전해요.</small>`,
    503
  );

const cookieLine = (name, value, maxAge, httpOnly) =>
  `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax; Secure${httpOnly ? '; HttpOnly' : ''}`;

const redirect = (to, cookies = []) => {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store', ...NOINDEX });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 303, headers });
};

export default async function middleware(req) {
  const url = new URL(req.url);
  const path = url.pathname;
  const c = creds();
  if (!c.user || !c.pass) return setupPage();

  const expected = await tokenOf(c);
  const loggedIn = same(readCookie(req, COOKIE), expected);

  if (path === '/logout') {
    return redirect('/login', [cookieLine(COOKIE, '', 0, true), cookieLine(FLAG, '', 0, false)]);
  }

  if (path === '/login') {
    if (req.method === 'POST') {
      let form;
      try {
        form = await req.formData();
      } catch (e) {
        return loginPage('/', '다시 시도해 주세요.', '', 400);
      }
      const user = String(form.get('username') || '').trim();
      const pass = String(form.get('password') || '');
      const to = safeNext(form.get('next'));
      if (same(user, c.user) && same(pass, c.pass)) {
        return redirect(to, [cookieLine(COOKIE, expected, MAX_AGE, true), cookieLine(FLAG, '1', MAX_AGE, false)]);
      }
      await new Promise((r) => setTimeout(r, 700)); // 마구 대입해 보는 걸 느리게
      return loginPage(to, '아이디나 비밀번호가 맞지 않아요.', user, 401);
    }
    if (loggedIn) return redirect(safeNext(url.searchParams.get('next')));
    return loginPage(safeNext(url.searchParams.get('next')));
  }

  if (loggedIn) return next({ headers: NOINDEX });

  // 로그인 안 됨: 화면은 로그인 페이지로, 파일 요청은 401
  const accept = req.headers.get('accept') || '';
  if (req.method === 'GET' && (accept.includes('text/html') || path === '/')) {
    return redirect('/login?next=' + encodeURIComponent(safeNext(path + url.search)));
  }
  return new Response('로그인이 필요해요.', { status: 401, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...NOINDEX } });
}
