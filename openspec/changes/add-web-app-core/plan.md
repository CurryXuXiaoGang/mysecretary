# 网页版第 1 批 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `https://mysecretary.curryxu.com` 提供网页版：登录、注册、找回密码、协议确认、聊天、日历、任务详情。

**Architecture:** `web/` 下的 React 单页应用，打包产物放进后端镜像，由现有 NestJS 提供。只调用现有 `/api` 接口，不改接口和数据库。

**Tech Stack:** Vite、React、TypeScript、react-router-dom、Vitest（jsdom）；后端 NestJS。

**Spec:** 同目录的 `proposal.md`、`design.md`、`specs/`、`mockups/`。任务完成后同步勾选 `tasks.md`。

## Global Constraints

- 网页运行依赖只有 `react`、`react-dom`、`react-router-dom`；后端不加 npm 依赖。
- 接口地址一律相对路径 `/api`；每个请求带 `Accept-Language`（`zh` 或 `en`）。
- 不使用 `dangerouslySetInnerHTML`。
- 颜色、字号、圆角只用 `openspec/design.md` 令牌；组件里不写裸色值。
- 新增文案中英文一起写。
- Node 24（`node -v` 应为 v24.x）。
- 提交信息结尾：`Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。

## 文件结构

```
backend/src/web-static.ts        静态托管、回退、安全响应头
web/src/
  i18n.ts        文案和当前语言
  types.ts       接口返回类型
  api.ts         请求、令牌、刷新
  session.ts     登录后的初始化、协议版本判断
  chat/sse.ts  chat/greeting.ts  chat/store.tsx  chat/Chat.tsx
  calendar/model.ts  calendar/useLoad.ts  calendar/Calendar.tsx
  pages/Auth.tsx  pages/Legal.tsx  pages/Home.tsx  pages/TaskPage.tsx
  App.tsx  main.tsx  theme.css
```

---

### Task 1: 后端托管网页（tasks 1.1、1.2）

**Files:** Create `backend/src/web-static.ts`、`backend/src/web-static.spec.ts`；Modify `backend/src/app.setup.ts`

**Interfaces:** Produces `serveWeb(app: NestExpressApplication, dir?: string): void`；目录默认 `WEB_DIR` 或 `<cwd>/web-dist`。

- [ ] **Step 1: 写失败的测试** `backend/src/web-static.spec.ts`

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { setupApp } from './app.setup';
import { HealthController } from './health/health.controller';

async function start(webDir: string) {
  process.env.WEB_DIR = webDir;
  const ref = await Test.createTestingModule({ controllers: [HealthController] }).compile();
  const app = ref.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  delete process.env.WEB_DIR;
  return { app, url: await app.getUrl() };
}

describe('网页静态托管', () => {
  let dir: string;
  let app: NestExpressApplication;
  let url: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<div id="root"></div>');
    writeFileSync(join(dir, 'assets', 'a.js'), '1');
    ({ app, url } = await start(dir));
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it.each(['/', '/login', '/task/1'])('%s 返回网页，不缓存，带 CSP', async (path) => {
    const res = await request(url).get(path);
    expect(res.status).toBe(200);
    expect(res.text).toContain('id="root"');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
  });
  it('脚本文件长期缓存', async () => {
    const res = await request(url).get('/assets/a.js');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('immutable');
  });
  it.each(['/api', '/api/no-such', '/assets/missing.js'])('%s 是 404', async (path) => {
    expect((await request(url).get(path)).status).toBe(404);
  });
  it('/health 不受影响', async () => {
    expect((await request(url).get('/health')).text).not.toContain('id="root"');
  });
  it('目录不存在时照常启动，/ 是 404', async () => {
    const other = await start(join(dir, 'nope'));
    expect((await request(other.url).get('/')).status).toBe(404);
    await other.app.close();
  });
});
```

- [ ] **Step 2:** `cd backend && ./node_modules/.bin/vitest run src/web-static.spec.ts`，预期 `/` 等用例 FAIL（404）。

- [ ] **Step 3: 实现** `backend/src/web-static.ts`

```ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NextFunction, Request, Response } from 'express';

// 网页响应的安全头：脚本只允许同源（令牌存在 localStorage 里），禁止被别的站点嵌入。
// style 允许内联：协议页的 HTML 自带 <style>
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export function serveWeb(app: NestExpressApplication, dir = process.env.WEB_DIR ?? join(process.cwd(), 'web-dist')): void {
  const index = join(dir, 'index.html');
  if (!existsSync(index)) return; // 本地只跑后端时没有网页产物

  app.useStaticAssets(join(dir, 'assets'), { prefix: '/assets/', immutable: true, maxAge: '1y' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const path = req.path;
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (path === '/api' || path.startsWith('/api/') || path === '/health') return next();
    if (path.startsWith('/assets/')) return void res.status(404).end();
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(index);
  });
}
```

`app.setup.ts`：`import { serveWeb } from './web-static';`，在 `app.enableCors(...)` 之后加 `serveWeb(app);`。

- [ ] **Step 4:** `./node_modules/.bin/vitest run src/web-static.spec.ts src/app.setup.spec.ts && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`，预期全过。
- [ ] **Step 5:** `git add backend/src && git commit -m "后端提供网页静态文件"`

---

### Task 2: 网页骨架、文案、样式（tasks 2.1）

**Files:** Create `web/`、`web/src/i18n.ts`、`web/src/types.ts`、`web/src/theme.css`、`web/src/i18n.test.ts`

**Interfaces:** Produces `t(key: Key, vars?): string`、`getLang(): Lang`、`setLang(l, explicit)`、`hasExplicitLang(): boolean`、`useLang(): Lang`；类型 `User`、`Task`、`Message`、`Context`。

- [ ] **Step 1: 建工程**

```bash
npm create vite@latest web -- --template react-ts
cd web && npm install && npm install react-router-dom && npm install -D vitest jsdom @testing-library/react
rm -rf src/assets src/App.css src/index.css public
npm pkg set scripts.test="vitest run"
```
删掉 `index.html` 里引用 favicon 的那一行，`<title>` 改为「我的秘书」。把 `tsconfig.app.json` 里的 `verbatimModuleSyntax` 和 `erasableSyntaxOnly` 两项删掉（本计划的代码把类型和值写在同一条 import 里，并用了构造函数参数属性）。

- [ ] **Step 2:** `web/vite.config.ts`

```ts
/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3000' } },
  test: { environment: 'jsdom' },
});
```

- [ ] **Step 3: 测试** `web/src/i18n.test.ts`

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { t, setLang, getLang, hasExplicitLang } from './i18n';

describe('文案', () => {
  beforeEach(() => localStorage.clear());
  it('按语言取并代入参数', () => {
    setLang('en', true);
    expect(t('progress', { done: 1, total: 2 })).toBe('1 / 2 done');
    setLang('zh', true);
    expect(t('progress', { done: 1, total: 2 })).toBe('1 / 2 项已完成');
    expect(getLang()).toBe('zh');
  });
  it('只有用户明确选择才记住', () => {
    setLang('en', false);
    expect(hasExplicitLang()).toBe(false);
  });
});
```

- [ ] **Step 4: 实现** `web/src/i18n.ts`。`zh` 与手机端 `app_zh.arb` 同义文案逐字一致，`en` 取 `app_en.arb`。

```ts
import { useSyncExternalStore } from 'react';

const zh = {
  appName: '我的秘书', tagline: '用自然语言管理你的任务与日程', email: '邮箱', password: '密码', newPassword: '新密码',
  nickname: '昵称', code: '邮箱验证码', getCode: '获取验证码', resendIn: '{seconds}s 后重发',
  codeSent: '验证码已发送，请查收邮件（可能在垃圾邮件里）', login: '登录', logout: '退出', goRegister: '注册新账号',
  forgot: '忘记密码？', registerTitle: '注册账号', registerSubmit: '注册并登录', forgotTitle: '重置密码',
  forgotDone: '密码已重置，请用新密码登录', agreePrefix: '我已阅读并同意', terms: '《用户协议》', privacy: '《隐私政策》',
  agreeFirst: '请先勾选同意《用户协议》和《隐私政策》', badEmail: '请输入正确的邮箱地址', needPassword: '请输入密码',
  needCode: '请输入邮箱收到的 6 位验证码', needNickname: '请输入昵称', longNickname: '昵称最多 20 个字符',
  shortPassword: '密码至少需要 8 位', longPassword: '密码最多 64 位', weakPassword: '密码需要同时包含字母和数字',
  errorGeneric: '操作失败，请稍后重试', errorNetwork: '网络连接失败，请检查网络后重试', errorThrottled: '操作太频繁，请稍后再试',
  errorValidation: '请检查输入内容是否完整、格式是否正确', retry: '重试', loading: '加载中…',
  reconfirmTitle: '协议更新', reconfirmBody: '我们更新了用户协议和隐私政策，请重新阅读并确认。', reconfirmSubmit: '确认并继续',
  idle: '随时为您服务', thinking: '正在思考…', inputHint: '有什么想安排的…', hintDay: '跟秘书说说这一天…',
  hintTask: '跟秘书说说这条任务…', send: '发送', tooLong: '内容太长，请精简或分成几条说', noCreditsHint: '点数不足，请先充值',
  noCreditsBanner: '点数不足，请在手机 App 里充值', smartGreeting: '智能问候',
  greetEvening: '好的，今天的安排都完成得怎么样了？我来帮你总结一下，也可以看看明天有什么需要提前准备的。',
  greetEmpty: '早上好！今天暂时还没有安排，想做点什么？告诉我，我来帮你规划。',
  greetProgress: '现在进行到哪里了？有需要调整今天安排的吗？',
  greetMorning: '早上好！今天有以下安排：\n{titles}{more}\n\n有什么需要调整的吗？', greetAt: '（{time}）', greetTotal: '…共{count}项',
  tabChat: '聊天', tabCalendar: '日历', today: '今天', progress: '{done} / {total} 项已完成', empty: '暂无安排',
  emptyHint: '通过聊天添加任务', about: '约{minutes}分钟', remove: '删除', checkDone: '「{title}」已完成，点击取消',
  checkUndo: '标记「{title}」为已完成', detailTitle: '任务详情', notFound: '任务不存在', ancestors: '来源链路',
  done: '已完成', cancelled: '已取消', notStarted: '未开始', inProgress: '进行中', unconfirmed: '未确认',
  back: '返回',
};
export type Key = keyof typeof zh;
export type Lang = 'zh' | 'en';

const en: Record<Key, string> = {
  appName: 'mysecretary', tagline: 'Manage your tasks and schedule in plain language', email: 'Email', password: 'Password',
  newPassword: 'New password', nickname: 'Nickname', code: 'Email code', getCode: 'Get code', resendIn: 'Resend in {seconds}s',
  codeSent: 'Code sent. Check your email (and spam).', login: 'Log in', logout: 'Log out', goRegister: 'Create account',
  forgot: 'Forgot password?', registerTitle: 'Create account', registerSubmit: 'Sign up and log in', forgotTitle: 'Reset password',
  forgotDone: 'Password reset. Log in with the new one.', agreePrefix: 'I have read and agree to the', terms: 'Terms of Service',
  privacy: 'Privacy Policy', agreeFirst: 'Please agree to the Terms of Service and Privacy Policy first',
  badEmail: 'Enter a valid email address', needPassword: 'Enter your password', needCode: 'Enter the 6-digit code from your email',
  needNickname: 'Enter a nickname', longNickname: 'Nickname can be at most 20 characters',
  shortPassword: 'Password needs at least 8 characters', longPassword: 'Password can be at most 64 characters',
  weakPassword: 'Password needs both letters and numbers', errorGeneric: 'Something went wrong. Please try again.',
  errorNetwork: 'Network error. Check your connection and try again.', errorThrottled: 'Too many attempts. Try again later.',
  errorValidation: 'Please check that everything is filled in correctly.', retry: 'Retry', loading: 'Loading…',
  reconfirmTitle: 'Terms updated', reconfirmBody: 'We updated our terms and privacy policy. Please read and confirm.',
  reconfirmSubmit: 'Agree and continue', idle: 'At your service', thinking: 'Thinking…', inputHint: 'What would you like to plan?',
  hintDay: 'Tell your secretary about this day…', hintTask: 'Tell your secretary about this task…', send: 'Send',
  tooLong: 'Too long. Shorten it or split it up.', noCreditsHint: 'Out of credits. Please top up.',
  noCreditsBanner: 'Out of credits. Top up in the mobile app.', smartGreeting: 'Greeting',
  greetEvening: 'How did today go? I can sum it up for you, and we can check what to prepare for tomorrow.',
  greetEmpty: "Good morning! Nothing planned for today yet. Tell me what you'd like to do and I'll plan it.",
  greetProgress: "How's it going? Anything to adjust in today's plan?",
  greetMorning: "Good morning! Here's your plan for today:\n{titles}{more}\n\nAnything to adjust?", greetAt: ' ({time})',
  greetTotal: '…{count} in total', tabChat: 'Chat', tabCalendar: 'Calendar', today: 'Today', progress: '{done} / {total} done',
  empty: 'Nothing scheduled', emptyHint: 'Add tasks by chatting', about: 'About {minutes} min', remove: 'Delete',
  checkDone: '"{title}" done, tap to undo', checkUndo: 'Mark "{title}" as done', detailTitle: 'Task', notFound: 'Task not found',
  ancestors: 'Part of', done: 'Done', cancelled: 'Cancelled', notStarted: 'Not started', inProgress: 'In progress',
  unconfirmed: 'Unconfirmed', back: 'Back',
};

const dict = { zh, en };
const listeners = new Set<() => void>();
const stored = () => localStorage.getItem('lang') as Lang | null;
let current: Lang = stored() ?? (navigator.language.startsWith('zh') ? 'zh' : 'en');

export const getLang = () => current;
export const hasExplicitLang = () => stored() !== null;
export function setLang(lang: Lang, explicit: boolean) {
  current = lang;
  if (explicit) localStorage.setItem('lang', lang);
  document.documentElement.lang = lang;
  listeners.forEach((f) => f());
}
export const useLang = () =>
  useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, getLang);
export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return dict[current][key].replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''));
}
```

- [ ] **Step 5:** `web/src/types.ts`

```ts
export type User = {
  id: string; nickname: string | null; assistantName: string; timezone: string; language: 'zh' | 'en';
  morningGreetingTime: string; nightSummaryTime: string;
};
export type Task = {
  id: string; level: number; title: string; description: string | null; periodStart: string; periodEnd: string;
  startTime: string | null; endTime: string | null; estimatedDurationMin: number | null; status: number;
};
export type CardBlock = { type: string; title?: string; text?: string; items?: { title?: string; body?: string; meta?: string }[] };
export type Message = {
  id: string; role: 1 | 2; content: string; createdAt: string; isProactiveGreeting?: boolean;
  pluginCards?: { pluginId: string; pluginName: string; card: { title?: string; blocks: CardBlock[] } }[] | null;
};
export type Context = { type: 'calendar'; date: string } | { type: 'task'; taskId: string };
```

- [ ] **Step 6:** `web/src/theme.css`

```css
:root{--background:#F7F8F8;--card:#FFF;--subtle:#F3F4F5;--border:#E6E6E6;--text:#0F1011;--text2:#5B6068;--weak:#6B7078;
  --primary:#4F6AF0;--on-primary:#FFF;--danger:#EF4444;--warning-soft:#F59E0B1A;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--background:#0F1011;--card:#191A1B;--subtle:#232427;--border:#23252A;--text:#F7F8F8;
  --text2:#D0D6E0;--weak:#8A8F98;--primary:#8296F7;--on-primary:#0F1011;--danger:#F87171;--warning-soft:#FBBF2429}}
*{box-sizing:border-box}
body{margin:0;background:var(--background);color:var(--text);font:400 15px/1.5 system-ui,"PingFang SC",sans-serif}
h1{font-size:32px;line-height:1.2;text-align:center;margin:0}h2{font-size:17px;margin:0}
a{color:var(--primary);text-decoration:none}
input,textarea{font:inherit;color:var(--text);background:var(--card);border:1px solid var(--border);border-radius:12px;padding:12px;width:100%}
button{font:inherit;cursor:pointer;background:none;border:0;color:var(--text2);padding:4px 8px}
button.primary{background:var(--primary);color:var(--on-primary);border-radius:12px;font-weight:600;padding:12px 20px}
button:disabled{opacity:.5;cursor:default}
.auth{max-width:420px;margin:0 auto;padding:48px 32px;display:flex;flex-direction:column;gap:14px}
.row{display:flex;gap:8px;align-items:center}.between{justify-content:space-between}.grow{flex:1;min-width:0}
.weak{color:var(--weak);font-size:13px}.error{color:var(--danger)}
.app{height:100dvh;display:flex;flex-direction:column}.bar{padding:12px 16px;border-bottom:1px solid var(--border)}
.cols{flex:1;display:flex;min-height:0}.side{width:380px;border-right:1px solid var(--border);overflow:auto;padding:16px}
.main{flex:1;display:flex;flex-direction:column;min-height:0;min-width:0}
.msgs{flex:1;overflow:auto;padding:12px}
.msg{display:flex;margin:6px 0}.msg.me{justify-content:flex-end}
.bubble{max-width:76%;padding:10px 14px;border-radius:20px;background:var(--card);border:1px solid var(--border);white-space:pre-wrap;overflow-wrap:anywhere}
.me .bubble{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
.taskline{display:flex;gap:8px;background:var(--subtle);border-left:3px solid var(--primary);border-radius:8px;padding:6px 10px;margin:2px 0}
.composer{display:flex;gap:8px;padding:12px;border-top:1px solid var(--border)}.composer textarea{resize:none;border-radius:20px}
.banner{background:var(--warning-soft);padding:8px 16px;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;margin:8px 0 16px}
.grid button{border-radius:999px;color:var(--text)}.grid button.on{background:var(--primary);color:var(--on-primary)}
.grid button.marked::after{content:"•";display:block;line-height:6px}.grid button:not(.marked)::after{content:"";display:block;height:6px}
.card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:12px;margin:8px 0}
.struck{text-decoration:line-through;color:var(--weak)}
iframe.legal{width:100%;height:75dvh;border:1px solid var(--border);border-radius:12px}
```

- [ ] **Step 7:** `npm test`（PASS），`git add web && git commit -m "网页工程骨架、文案和样式"`。`npm run build` 到 Task 4 才有入口组件。

---

### Task 3: 接口客户端（tasks 2.2）

**Files:** Create `web/src/api.ts`、`web/src/api.test.ts`

**Interfaces:** Produces `ApiError{status,code?,retryAfter?}`、`tokens.{has,save,clear}`、`onSignedOut(fn)`、`authFetch(path, init): Promise<Response>`、`api<T>(path, method?, body?): Promise<T>`。`path` 不含 `/api`。

- [ ] **Step 1: 测试** `web/src/api.test.ts`

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { api, tokens, onSignedOut } from './api';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe('api', () => {
  const fetchMock = vi.fn();
  const signedOut = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    signedOut.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    onSignedOut(signedOut);
    tokens.save('a1', 'r1');
  });

  it('401 时刷新一次并用新令牌重试', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, {}))
      .mockResolvedValueOnce(json(201, { accessToken: 'a2', refreshToken: 'r2' }))
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(api('/users/me')).resolves.toEqual({ ok: 1 });
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer a2');
  });
  it('刷新被拒：清令牌并通知退出', async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(401, {}));
    await expect(api('/users/me')).rejects.toMatchObject({ status: 401 });
    expect(tokens.has()).toBe(false);
    expect(signedOut).toHaveBeenCalled();
  });
  it('刷新时断网：保留令牌', async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockRejectedValueOnce(new TypeError('offline'));
    await expect(api('/users/me')).rejects.toMatchObject({ status: 0 });
    expect(tokens.has()).toBe(true);
    expect(signedOut).not.toHaveBeenCalled();
  });
  it('/auth/ 的 401 不刷新，原样给出服务端原因', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { message: '邮箱或密码错误' }));
    await expect(api('/auth/login', 'POST', {})).rejects.toThrow('邮箱或密码错误');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2:** `npm test`，预期 FAIL（找不到 `./api`）。
- [ ] **Step 3: 实现** `web/src/api.ts`

```ts
import { getLang, t } from './i18n';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public retryAfter?: number) {
    super(message);
  }
}

export const tokens = {
  has: () => localStorage.getItem('access') !== null,
  save(access: string, refresh: string) {
    localStorage.setItem('access', access);
    localStorage.setItem('refresh', refresh);
  },
  clear() {
    localStorage.removeItem('access');
    localStorage.removeItem('refresh');
  },
};

let signedOut = () => {};
export const onSignedOut = (fn: () => void) => { signedOut = fn; };

async function send(path: string, init: RequestInit): Promise<Response> {
  const headers: Record<string, string> = { 'Accept-Language': getLang() };
  if (init.body) headers['Content-Type'] = 'application/json';
  const access = localStorage.getItem('access');
  if (access) headers.Authorization = `Bearer ${access}`;
  try {
    return await fetch(`/api${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, t('errorNetwork'));
  }
}

// 并发的 401 共用一次刷新
let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const refreshToken = localStorage.getItem('refresh');
    if (!refreshToken) return false;
    const res = await send('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) });
    if (res.status === 401) return false;
    if (!res.ok) throw await toError(res);
    const body = await res.json();
    tokens.save(body.accessToken, body.refreshToken);
    return true;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

async function toError(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => ({}));
  let message = t('errorGeneric');
  if (Array.isArray(data.message)) message = t('errorValidation');
  else if (typeof data.message === 'string') {
    message = data.message.includes('ThrottlerException') ? t('errorThrottled') : data.message;
  }
  return new ApiError(res.status, message, data.code, data.retryAfterSeconds);
}

export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  let res = await send(path, init);
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await refresh()) res = await send(path, init);
    else {
      tokens.clear();
      signedOut();
    }
  }
  if (!res.ok) throw await toError(res);
  return res;
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await authFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return res.json() as Promise<T>;
}
```

- [ ] **Step 4:** `npm test` PASS；`git add web/src && git commit -m "网页接口客户端和令牌刷新"`

---

### Task 4: 账号页面、协议、路由守卫（tasks 2.3 到 2.6）

**Files:** Create `web/src/session.ts`、`session.test.ts`、`pages/Auth.tsx`、`pages/Legal.tsx`、`App.tsx`、`main.tsx`

**Interfaces:** Produces `passwordError(v): Key | null`、`afterSignIn(user)`、`needsTerms(userId): Promise<string | null>`、`agreeTerms(userId, version)`；`App` 渲染 `<Home user onLogout/>`、`<TaskPage/>`（Task 6、7 提供，本任务先放返回 `null` 的占位组件文件）。

- [ ] **Step 1: 测试** `web/src/session.test.ts`

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { needsTerms, passwordError } from './session';
import * as client from './api';

describe('session', () => {
  beforeEach(() => localStorage.clear());
  it('密码规则', () => {
    expect(passwordError('abc1234')).toBe('shortPassword');
    expect(passwordError('abcdefgh')).toBe('weakPassword');
    expect(passwordError('a1'.repeat(33))).toBe('longPassword');
    expect(passwordError('abcd1234')).toBeNull();
  });
  it('本浏览器没确认过当前版本就要确认，按用户分开记', async () => {
    vi.spyOn(client, 'api').mockResolvedValue({ termsVersion: 'v2' });
    localStorage.setItem('terms:1', 'v2');
    expect(await needsTerms('1')).toBeNull();
    expect(await needsTerms('2')).toBe('v2');
  });
  it('版本取不到时放行', async () => {
    vi.spyOn(client, 'api').mockRejectedValue(new Error('x'));
    expect(await needsTerms('1')).toBeNull();
  });
});
```

- [ ] **Step 2: 实现** `web/src/session.ts`

```ts
import { api } from './api';
import { Key, getLang, hasExplicitLang, setLang } from './i18n';
import { User } from './types';

export function passwordError(v: string): Key | null {
  if (v.length < 8) return 'shortPassword';
  if (v.length > 64) return 'longPassword';
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return 'weakPassword';
  return null;
}

// 登录或恢复会话后：语言和时区与账号同步（失败不影响使用）
export async function afterSignIn(user: User): Promise<void> {
  if (!hasExplicitLang()) setLang(user.language, false);
  const settings: Record<string, string> = {};
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (timezone && timezone !== user.timezone) settings.timezone = timezone;
  if (hasExplicitLang() && getLang() !== user.language) settings.language = getLang();
  if (Object.keys(settings).length) await api('/users/me/settings', 'PATCH', settings).catch(() => {});
}

export async function needsTerms(userId: string): Promise<string | null> {
  try {
    const { termsVersion } = await api<{ termsVersion: string }>('/legal/version');
    return localStorage.getItem(`terms:${userId}`) === termsVersion ? null : termsVersion;
  } catch {
    return null;
  }
}

export async function agreeTerms(userId: string, version: string): Promise<void> {
  await api('/legal/agree', 'POST', { version });
  localStorage.setItem(`terms:${userId}`, version);
}
```

- [ ] **Step 3:** `web/src/pages/Auth.tsx`（对照 `mockups/login.html`、`register.html`、`forgot-password.html`）

```tsx
import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, tokens } from '../api';
import { Key, getLang, setLang, t } from '../i18n';
import { passwordError } from '../session';
import { User } from '../types';

type AuthResult = { accessToken: string; refreshToken: string; user: User };
type Done = (user: User) => void;

const emailError = (v: string): Key | null => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'badEmail');

function Shell({ title, onSubmit, children }: { title: string; onSubmit: (e: FormEvent) => void; children: ReactNode }) {
  return (
    <form className="auth" onSubmit={onSubmit} noValidate>
      <div style={{ textAlign: 'right' }}>
        <button type="button" onClick={() => setLang(getLang() === 'zh' ? 'en' : 'zh', true)}>
          {getLang() === 'zh' ? 'English' : '简体中文'}
        </button>
      </div>
      <h1>{title}</h1>
      {children}
    </form>
  );
}

const Field = (p: { label: string; value: string; set: (v: string) => void; type?: string; auto?: string }) => (
  <input aria-label={p.label} placeholder={p.label} type={p.type ?? 'text'} autoComplete={p.auto}
    value={p.value} onChange={(e) => p.set(e.target.value)} />
);

function useSubmit() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (problem: Key | null, action: () => Promise<void>) => {
    if (busy) return;
    if (problem) return setMessage(t(problem));
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { message, setMessage, busy, run };
}

export function Login({ onDone, notice }: { onDone: Done; notice?: boolean }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const s = useSubmit();
  return (
    <Shell title={t('appName')} onSubmit={(e) => {
      e.preventDefault();
      void s.run(emailError(email) ?? (password ? null : 'needPassword'), async () => {
        const r = await api<AuthResult>('/auth/login', 'POST', { email: email.trim(), password });
        tokens.save(r.accessToken, r.refreshToken);
        onDone(r.user);
      });
    }}>
      <p className="weak" style={{ textAlign: 'center' }}>{t('tagline')}</p>
      {notice && <p>{t('forgotDone')}</p>}
      <Field label={t('email')} value={email} set={setEmail} type="email" auto="username" />
      <Field label={t('password')} value={password} set={setPassword} type="password" auto="current-password" />
      <button className="primary" disabled={s.busy}>{t('login')}</button>
      <p className="error" role="alert">{s.message}</p>
      <div className="row between"><Link to="/register">{t('goRegister')}</Link><Link to="/forgot-password">{t('forgot')}</Link></div>
      <div className="row weak"><Link to="/legal/terms">{t('terms')}</Link><Link to="/legal/privacy">{t('privacy')}</Link></div>
    </Shell>
  );
}

function CodeField(p: { email: string; purpose: string; value: string; set: (v: string) => void;
  blocked: () => Key | null; say: (m: string) => void }) {
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  const send = async () => {
    const problem = p.blocked();
    if (problem) return p.say(t(problem));
    try {
      const r = await api<{ resendAfterSeconds: number }>('/auth/email/send-code', 'POST', { email: p.email.trim(), purpose: p.purpose });
      setWait(r.resendAfterSeconds);
      p.say(t('codeSent'));
    } catch (e) {
      if (e instanceof ApiError && e.retryAfter) setWait(e.retryAfter);
      p.say((e as Error).message);
    }
  };
  return (
    <div className="row">
      <Field label={t('code')} value={p.value} set={p.set} auto="one-time-code" />
      <button type="button" disabled={wait > 0} onClick={() => void send()} style={{ whiteSpace: 'nowrap' }}>
        {wait > 0 ? t('resendIn', { seconds: wait }) : t('getCode')}
      </button>
    </div>
  );
}

export function Register({ onDone }: { onDone: Done }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const s = useSubmit();
  const nicknameError = (): Key | null => {
    const n = nickname.trim();
    return !n ? 'needNickname' : [...n].length > 20 ? 'longNickname' : null;
  };
  return (
    <Shell title={t('registerTitle')} onSubmit={(e) => {
      e.preventDefault();
      const problem = (agreed ? null : 'agreeFirst') ?? emailError(email) ?? (/^\d{6}$/.test(code) ? null : 'needCode')
        ?? nicknameError() ?? passwordError(password);
      void s.run(problem, async () => {
        const r = await api<AuthResult>('/auth/register', 'POST', { email: email.trim(), code, password, nickname: nickname.trim() });
        tokens.save(r.accessToken, r.refreshToken);
        // 注册时已经勾选过协议：记下版本，不再弹确认页
        try {
          const { termsVersion } = await api<{ termsVersion: string }>('/legal/version');
          await api('/legal/agree', 'POST', { version: termsVersion });
          localStorage.setItem(`terms:${r.user.id}`, termsVersion);
        } catch { /* 记不上就在确认页补 */ }
        onDone(r.user);
      });
    }}>
      <Field label={t('email')} value={email} set={setEmail} type="email" />
      <CodeField email={email} purpose="register" value={code} set={setCode} say={s.setMessage}
        blocked={() => (agreed ? emailError(email) : 'agreeFirst')} />
      <Field label={t('nickname')} value={nickname} set={setNickname} />
      <Field label={t('password')} value={password} set={setPassword} type="password" auto="new-password" />
      <label className="weak">
        <input type="checkbox" style={{ width: 'auto' }} checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        {' '}{t('agreePrefix')} <Link to="/legal/terms" target="_blank">{t('terms')}</Link>
        <Link to="/legal/privacy" target="_blank">{t('privacy')}</Link>
      </label>
      <button className="primary" disabled={s.busy}>{t('registerSubmit')}</button>
      <p role="alert">{s.message}</p>
      <Link to="/login">{t('back')}</Link>
    </Shell>
  );
}

export function Forgot() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const s = useSubmit();
  const navigate = useNavigate();
  return (
    <Shell title={t('forgotTitle')} onSubmit={(e) => {
      e.preventDefault();
      void s.run(emailError(email) ?? (/^\d{6}$/.test(code) ? null : 'needCode') ?? passwordError(password), async () => {
        await api('/auth/password/reset', 'POST', { email: email.trim(), code, newPassword: password });
        navigate('/login', { state: { reset: true } });
      });
    }}>
      <Field label={t('email')} value={email} set={setEmail} type="email" />
      <CodeField email={email} purpose="reset_password" value={code} set={setCode} say={s.setMessage} blocked={() => emailError(email)} />
      <Field label={t('newPassword')} value={password} set={setPassword} type="password" auto="new-password" />
      <button className="primary" disabled={s.busy}>{t('forgotTitle')}</button>
      <p role="alert">{s.message}</p>
      <Link to="/login">{t('back')}</Link>
    </Shell>
  );
}
```

- [ ] **Step 4:** `web/src/pages/Legal.tsx`

```tsx
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { t, useLang } from '../i18n';
import { agreeTerms } from '../session';

// 深色下覆盖协议自带的浅色样式，对照 App 协议页的行为
const DARK = '<style>@media (prefers-color-scheme:dark){body{background:#0F1011;color:#F7F8F8}h2,td,th{border-color:#34343A}}</style>';

export function Legal({ type }: { type: 'terms' | 'privacy' }) {
  const lang = useLang();
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setError('');
    api<{ html: string }>(`/legal/${type}`).then((d) => setHtml(d.html), (e: Error) => setError(e.message));
  }, [type, lang, attempt]);
  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: 16 }}>
      <Link to="/">‹ {t('back')}</Link>
      <h2>{t(type)}</h2>
      {error && <p className="error">{error} <button onClick={() => setAttempt(attempt + 1)}>{t('retry')}</button></p>}
      {/* sandbox 不给任何权限：协议里的脚本不会执行 */}
      {html !== null && <iframe className="legal" title={t(type)} sandbox="" srcDoc={html + DARK} />}
    </div>
  );
}

export function Reconfirm({ userId, version, onDone }: { userId: string; version: string; onDone: () => void }) {
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="auth">
      <h2>{t('reconfirmTitle')}</h2>
      <p>{t('reconfirmBody')}</p>
      <p><Link to="/legal/terms" target="_blank">{t('terms')}</Link> <Link to="/legal/privacy" target="_blank">{t('privacy')}</Link></p>
      <label><input type="checkbox" style={{ width: 'auto' }} checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> {t('agreePrefix')}</label>
      <button className="primary" disabled={!agreed}
        onClick={() => agreeTerms(userId, version).then(onDone, (e: Error) => setError(e.message))}>{t('reconfirmSubmit')}</button>
      <p className="error">{error}</p>
    </div>
  );
}
```

- [ ] **Step 5:** `web/src/App.tsx` 和 `main.tsx`。同时建占位 `pages/Home.tsx`（`export function Home(_: { user: User; onLogout: () => void }) { return null; }`）和 `pages/TaskPage.tsx`（`export function TaskPage(_: { user: User }) { return null; }`）。

```tsx
// App.tsx
import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, onSignedOut, tokens } from './api';
import { t, useLang } from './i18n';
import { afterSignIn, needsTerms } from './session';
import { User } from './types';
import { Forgot, Login, Register } from './pages/Auth';
import { Legal, Reconfirm } from './pages/Legal';
import { Home } from './pages/Home';
import { TaskPage } from './pages/TaskPage';

export function App() {
  useLang(); // 语言变化时整棵树重新渲染，输入框内容保留
  const [user, setUser] = useState<User | null | undefined>(tokens.has() ? undefined : null);
  const [terms, setTerms] = useState<string | null>(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  const signedIn = useCallback(async (u: User) => {
    await afterSignIn(u);
    setTerms(await needsTerms(u.id));
    setUser(u);
  }, []);
  const restore = useCallback(() => {
    setError('');
    api<User>('/users/me').then(signedIn, (e: Error) => (tokens.has() ? setError(e.message) : setUser(null)));
  }, [signedIn]);

  useEffect(() => {
    onSignedOut(() => setUser(null));
    if (tokens.has()) restore();
  }, [restore]);

  const logout = () => {
    void api('/auth/logout', 'POST').catch(() => {});
    tokens.clear();
    setUser(null);
  };
  const done = (u: User) => void signedIn(u).then(() => navigate('/'));

  if (location.pathname === '/legal/terms') return <Legal type="terms" />;
  if (location.pathname === '/legal/privacy') return <Legal type="privacy" />;
  if (user === undefined) {
    return <div className="auth">{error ? <>{error}<button onClick={restore}>{t('retry')}</button></> : t('loading')}</div>;
  }
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onDone={done} notice={location.state?.reset} />} />
        <Route path="/register" element={<Register onDone={done} />} />
        <Route path="/forgot-password" element={<Forgot />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  if (terms) return <Reconfirm userId={user.id} version={terms} onDone={() => { setTerms(null); navigate('/'); }} />;
  return (
    <Routes>
      <Route path="/" element={<Home user={user} onLogout={logout} />} />
      <Route path="/task/:id" element={<TaskPage user={user} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
```

```tsx
// main.tsx
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import './theme.css';

createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>);
```

- [ ] **Step 6:** `npm test && npm run build && npm run lint`，预期全过。启动后端和 `npm run dev`，对照三个原型的编号走一遍登录、注册、找回密码、协议。
- [ ] **Step 7:** 读 `backend/src/legal/seeds/{privacy,terms}.zh.html`，把只针对手机 App 的表述列进 `openspec/changes/add-web-app-core/legal-review.md`（原文、网页上的实际行为、建议），**不改协议**，交给用户决定。
- [ ] **Step 8:** `git add web openspec && git commit -m "网页登录注册、找回密码和协议确认"`

---

### Task 5: 聊天的数据层（tasks 3.1）

**Files:** Create `web/src/chat/sse.ts`、`greeting.ts`、`chat.test.ts`、`store.tsx`

**Interfaces:** Produces `readSse(stream, onEvent)`、`pickGreeting(now, user): 'evening'|'morning'|'progress'|null`、`<ChatProvider>`、`useChat(): { messages, streaming, partial, status, error, noCredits, replies, hasMore, loadOlder(), send(text, context?), open(user) }`。`replies` 每次回复结束加一。

- [ ] **Step 1: 测试** `web/src/chat/chat.test.ts`

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { readSse } from './sse';
import { pickGreeting } from './greeting';

const streamOf = (...parts: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } });

describe('readSse', () => {
  it('跨包切分（含半个汉字），忽略心跳', async () => {
    const bytes = new TextEncoder().encode(': \n\ndata: {"type":"text","content":"好"}\n\ndata: {"type":"done"}\n\n');
    const events: unknown[] = [];
    await readSse(streamOf(bytes.slice(0, 37), bytes.slice(37)), (e) => events.push(e));
    expect(events).toEqual([{ type: 'text', content: '好' }, { type: 'done' }]);
  });
});

describe('pickGreeting', () => {
  const user = { morningGreetingTime: '07:00:00', nightSummaryTime: '21:00:00' };
  const at = (h: number) => new Date(2026, 11, 24, h);
  beforeEach(() => localStorage.clear());
  it('时间不到不问候', () => expect(pickGreeting(at(6), user)).toBeNull());
  it('晨间一次，之后每两小时一次进展', () => {
    expect(pickGreeting(at(8), user)).toBe('morning');
    expect(pickGreeting(at(10), user)).toBe('progress');
    expect(pickGreeting(at(11), user)).toBeNull();
  });
  it('晚间总结一次', () => {
    expect(pickGreeting(at(22), user)).toBe('evening');
    expect(pickGreeting(at(22), user)).toBe('morning');
  });
});
```
最后一例与手机端一致：当天只做过晚间总结时，还会补一次晨间问候（`chat_page.dart` 的分支顺序）。

- [ ] **Step 2: 实现** `sse.ts`、`greeting.ts`

```ts
// sse.ts
export async function readSse(stream: ReadableStream<Uint8Array>, onEvent: (e: any) => void): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop()!;
    for (const frame of frames) {
      if (frame.startsWith('data: ')) onEvent(JSON.parse(frame.slice(6)));
    }
  }
}
```

```ts
// greeting.ts：时机与手机端 chat_page.dart 一致
export type Greeting = 'evening' | 'morning' | 'progress';
export function pickGreeting(now: Date, user: { morningGreetingTime: string; nightSummaryTime: string }): Greeting | null {
  const [mh, mm] = user.morningGreetingTime.split(':').map(Number);
  const nightH = Number(user.nightSummaryTime.split(':')[0]);
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < mh * 60 + mm) return null;
  const day = now.toDateString();
  const once = (key: string) => {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, '1');
    return true;
  };
  if (minutes >= nightH * 60 && once(`night:${day}`)) return 'evening';
  if (once(`day:${day}`)) return 'morning';
  if (localStorage.getItem(`night:${day}`)) return null;
  return once(`progress:${day}:${Math.floor(now.getHours() / 2)}`) ? 'progress' : null;
}
```

- [ ] **Step 3: 实现** `web/src/chat/store.tsx`

```tsx
import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { api, authFetch } from '../api';
import { t } from '../i18n';
import { Context, Message, Task, User } from '../types';
import { pickGreeting } from './greeting';
import { readSse } from './sse';

const local = (role: 1 | 2, content: string, extra: Partial<Message> = {}): Message =>
  ({ id: `local_${Date.now()}_${role}`, role, content, createdAt: new Date().toISOString(), ...extra });

function useChatState() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [partial, setPartial] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [noCredits, setNoCredits] = useState(false);
  const [replies, setReplies] = useState(0);
  const busy = useRef(false);
  const loading = useRef(false);

  const loadLatest = useCallback(async () => {
    const page = await api<Message[]>('/chat/messages?limit=20');
    setMessages(page);
    setHasMore(page.length >= 20);
  }, []);
  const loadQuota = useCallback(
    () => api<{ balance: number }>('/billing/quota').then((q) => setNoCredits(q.balance <= 0), () => {}), []);

  const open = useCallback(async (user: User) => {
    void loadQuota();
    try {
      await loadLatest();
    } catch (e) {
      return setError((e as Error).message);
    }
    const kind = pickGreeting(new Date(), user);
    if (!kind) return;
    let text = t(kind === 'evening' ? 'greetEvening' : 'greetProgress');
    if (kind === 'morning') {
      const tasks = await api<{ tasks: Task[] }>('/tasks/today').then((r) => r.tasks, () => null);
      if (!tasks) return;
      const titles = tasks.slice(0, 3).map((x) => `• ${x.title}${x.startTime ? t('greetAt', { time: x.startTime }) : ''}`).join('\n');
      const more = tasks.length > 3 ? `\n${t('greetTotal', { count: tasks.length })}` : '';
      text = tasks.length ? t('greetMorning', { titles, more }) : t('greetEmpty');
    }
    setMessages((m) => [...m, local(2, text, { isProactiveGreeting: true })]);
  }, [loadLatest, loadQuota]);

  const loadOlder = useCallback(async () => {
    const first = messages.find((m) => !m.id.startsWith('local_'));
    if (!hasMore || !first || loading.current) return;
    loading.current = true;
    try {
      const page = await api<Message[]>(`/chat/messages?limit=20&before_id=${first.id}`);
      setMessages((m) => [...page, ...m]);
      setHasMore(page.length >= 20);
    } finally {
      loading.current = false;
    }
  }, [messages, hasMore]);

  const send = useCallback(async (content: string, context?: Context) => {
    if (busy.current) return;
    busy.current = true;
    setMessages((m) => [...m, local(1, content)]);
    setStreaming(true);
    setPartial('');
    setError('');
    let text = '';
    let finished = false;
    try {
      const res = await authFetch('/chat/messages', { method: 'POST', body: JSON.stringify({ content, inputType: 1, context }) });
      await readSse(res.body!, (e) => {
        if (e.type === 'text') { text += e.content; setPartial(text); setStatus(''); }
        else if (e.type === 'status') setStatus(e.message);
        else if (e.type === 'done') finished = true;
        else if (e.type === 'error') {
          if (e.code === 'insufficient_credits') setNoCredits(true);
          else setError(e.message ?? t('errorGeneric'));
        }
      });
      if (finished) await loadLatest();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
      setStreaming(false);
      setPartial('');
      setStatus('');
      setReplies((n) => n + 1);
      void loadQuota();
    }
  }, [loadLatest, loadQuota]);

  return { messages, hasMore, streaming, partial, status, error, noCredits, replies, open, loadOlder, send };
}

const ChatContext = createContext<ReturnType<typeof useChatState> | null>(null);
export function ChatProvider({ children }: { children: ReactNode }) {
  return <ChatContext.Provider value={useChatState()}>{children}</ChatContext.Provider>;
}
export const useChat = () => useContext(ChatContext)!;
```
`App.tsx` 里把登录后的 `<Routes>` 包进 `<ChatProvider key={user.id}>`。

- [ ] **Step 4:** `npm test && npm run build`；`git add web/src && git commit -m "网页聊天数据层：流式读取和问候"`

---

### Task 6: 聊天界面（tasks 3.2、3.3）

**Files:** Create `web/src/chat/Chat.tsx`、`Chat.test.tsx`

**Interfaces:** Consumes `useChat()`。Produces `<Chat context?={Context} hint={string} />`、`<MessageText text={string} />`。

- [ ] **Step 1: 测试** `web/src/chat/Chat.test.tsx`

```tsx
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MessageText, shouldSend } from './Chat';

describe('聊天呈现', () => {
  it('· 开头的行是任务卡片，HTML 按文字显示', () => {
    const { container } = render(<MessageText text={'安排：\n· 部门周会 · 10:00\n<img src=x>'} />);
    expect(container.querySelector('.taskline')?.textContent).toBe('部门周会10:00');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x>');
  });
  it('组字中和 Shift+Enter 不发送', () => {
    expect(shouldSend({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 })).toBe(true);
    expect(shouldSend({ key: 'Enter', shiftKey: true, isComposing: false, keyCode: 13 })).toBe(false);
    expect(shouldSend({ key: 'Enter', shiftKey: false, isComposing: true, keyCode: 13 })).toBe(false);
    expect(shouldSend({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 229 })).toBe(false); // Safari
  });
});
```

- [ ] **Step 2: 实现** `web/src/chat/Chat.tsx`

```tsx
import { useLayoutEffect, useRef, useState } from 'react';
import { getLang, t } from '../i18n';
import { Context, Message } from '../types';
import { useChat } from './store';

export const shouldSend = (e: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }) =>
  e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;

export function MessageText({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => {
        if (!line.trimStart().startsWith('·')) return <div key={i}>{line || '\u00a0'}</div>;
        const [title, time] = line.trimStart().slice(1).split('·').map((s) => s.trim());
        return <div key={i} className="taskline"><span className="grow">{title}</span>{time && <b>{time}</b>}</div>;
      })}
    </>
  );
}

function Bubble({ message }: { message: Message }) {
  const when = new Date(message.createdAt).toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-US',
    { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <div className={message.role === 1 ? 'msg me' : 'msg'}>
      <div className="bubble">
        {message.isProactiveGreeting && <div className="weak">{t('smartGreeting')}</div>}
        {message.role === 1 ? message.content : <MessageText text={message.content} />}
        {/* 插件卡片本批只读 */}
        {message.pluginCards?.map(({ pluginId, pluginName, card }) => (
          <div key={pluginId} className="card">
            <b>{card.title ?? pluginName}</b>
            {card.blocks.map((b, i) => b.type === 'card_list'
              ? b.items?.map((item, j) => <div key={`${i}-${j}`}>{item.title} <span className="weak">{item.body ?? item.meta}</span></div>)
              : <div key={i}>{b.text}</div>)}
          </div>
        ))}
        <div style={{ fontSize: 11, opacity: 0.6 }}>{when}</div>
      </div>
    </div>
  );
}

export function Chat({ context, hint }: { context?: Context; hint: string }) {
  const chat = useChat();
  const [draft, setDraft] = useState('');
  const [warning, setWarning] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(0); // 加载更早消息前的高度
  const lastId = chat.messages[chat.messages.length - 1]?.id;

  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastId, chat.partial]);
  useLayoutEffect(() => {
    if (box.current && before.current) box.current.scrollTop = box.current.scrollHeight - before.current;
    before.current = 0;
  }, [chat.messages[0]?.id]);

  const submit = () => {
    const text = draft.trim();
    if (!text || chat.streaming || chat.noCredits) return;
    if (text.length > 500) return setWarning(t('tooLong'));
    setDraft('');
    setWarning('');
    void chat.send(text, context);
  };

  return (
    <div className="main">
      <div className="weak" style={{ padding: '4px 12px' }}>{chat.streaming ? chat.status || t('thinking') : t('idle')}</div>
      {chat.noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
      <div className="msgs" ref={box} onScroll={(e) => {
        if (e.currentTarget.scrollTop > 40 || !chat.hasMore) return;
        before.current = e.currentTarget.scrollHeight;
        void chat.loadOlder();
      }}>
        {chat.messages.map((m) => <Bubble key={m.id} message={m} />)}
        {chat.streaming && <div className="msg"><div className="bubble"><MessageText text={`${chat.partial}▌`} /></div></div>}
        {chat.error && <p className="error">{chat.error}</p>}
      </div>
      {warning && <div className="banner">{warning}</div>}
      <div className="composer">
        <textarea rows={1} aria-label={hint} value={draft} disabled={chat.noCredits}
          placeholder={chat.noCredits ? t('noCreditsHint') : hint}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (!shouldSend({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return;
            e.preventDefault();
            submit();
          }} />
        <button className="primary" disabled={chat.streaming || chat.noCredits} onClick={submit}>{t('send')}</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 3:** `npm test && npm run build`；`git add web/src && git commit -m "网页聊天界面"`

---

### Task 7: 日历、任务详情、主页布局（tasks 4.1 到 4.3）

**Files:** Create `web/src/calendar/model.ts`、`model.test.ts`、`useLoad.ts`、`Calendar.tsx`；Replace `pages/Home.tsx`、`pages/TaskPage.tsx`

**Interfaces:** Produces `dateKey(d)`、`monthCells(year, month)`、`statusKind(task, now)`、`normalize(raw)`、`useLoad<T>(path)`、`<Calendar date setDate/>`、`<TaskRow task onChange/>`。

- [ ] **Step 1: 测试** `web/src/calendar/model.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { dateKey, monthCells, normalize, statusKind } from './model';

describe('日历', () => {
  it('日期按本地时间', () => expect(dateKey(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05'));
  it('月历从周日开始，前面补空', () => {
    const cells = monthCells(2026, 11); // 2026-12-01 是周二
    expect(cells.slice(0, 3)).toEqual([null, null, 1]);
    expect(cells.filter(Boolean)).toHaveLength(31);
  });
  it('上级任务的下划线字段也认', () => {
    expect(normalize({ id: '1', period_start: '2026-12-01', start_time: '09:00' })).toMatchObject({ periodStart: '2026-12-01', startTime: '09:00' });
  });
  it('状态', () => {
    const task = { status: 1, periodStart: '2026-12-24', periodEnd: '2026-12-24', startTime: '10:00', endTime: '11:00' };
    expect(statusKind(task, new Date(2026, 11, 24, 9))).toBe('notStarted');
    expect(statusKind(task, new Date(2026, 11, 24, 10, 30))).toBe('inProgress');
    expect(statusKind(task, new Date(2026, 11, 24, 12))).toBe('unconfirmed');
    expect(statusKind({ ...task, status: 2 }, new Date())).toBe('done');
  });
});
```

- [ ] **Step 2: 实现** `model.ts`、`useLoad.ts`

```ts
// model.ts
import { Task } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function monthCells(year: number, month: number): (number | null)[] {
  const lead = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
}

// 详情接口的 ancestors 来自原生 SQL，字段是下划线名
export function normalize(raw: Record<string, any>): Task {
  const camel = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]));
  return camel as Task;
}

export function statusKind(task: Pick<Task, 'status' | 'periodStart' | 'periodEnd' | 'startTime' | 'endTime'>, now: Date) {
  if (task.status === 2) return 'done' as const;
  if (task.status === 3) return 'cancelled' as const;
  if (task.startTime && task.endTime) {
    const at = (time: string) => new Date(`${task.periodStart}T${time.slice(0, 5)}:00`);
    if (now < at(task.startTime)) return 'notStarted' as const;
    return now < at(task.endTime) ? ('inProgress' as const) : ('unconfirmed' as const);
  }
  const today = dateKey(now);
  if (task.periodStart > today) return 'notStarted' as const;
  return task.periodEnd < today ? ('unconfirmed' as const) : ('inProgress' as const);
}
```

```ts
// useLoad.ts：换地址清空；同一地址重取失败时保留旧内容
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';

export function useLoad<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  const wanted = useRef(path);
  wanted.current = path;
  const reload = useCallback(async () => {
    try {
      const data = await api<T>(path);
      if (wanted.current === path) setState({ path, data });
    } catch (e) {
      if (wanted.current === path) {
        setState((s) => (s.path === path && s.data !== undefined ? s : { path, error: (e as Error).message }));
      }
    }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);
  return state.path === path ? { ...state, reload } : { path, data: undefined, error: undefined, reload };
}
```

- [ ] **Step 3: 实现** `Calendar.tsx`

```tsx
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useChat } from '../chat/store';
import { getLang, t } from '../i18n';
import { Task } from '../types';
import { dateKey, monthCells } from './model';
import { useLoad } from './useLoad';

export function TaskRow({ task, onChange, onDeleted }: { task: Task; onChange: () => unknown; onDeleted?: () => void }) {
  const [pending, setPending] = useState<'done' | 'open' | 'deleted' | null>(null);
  const [error, setError] = useState('');
  const done = pending ? pending === 'done' : task.status === 2;

  const run = async (next: 'done' | 'open' | 'deleted', call: () => Promise<unknown>) => {
    if (pending) return;
    setPending(next);
    setError('');
    try {
      await call();
    } catch (e) {
      if (!(next === 'deleted' && e instanceof ApiError && e.code === 'task_not_found')) {
        setError((e as Error).message);
        return setPending(null);
      }
    }
    if (next === 'deleted' && onDeleted) return onDeleted();
    await onChange();
    if (next !== 'deleted') setPending(null);
  };

  if (pending === 'deleted') return null;
  return (
    <div className="card row">
      {task.status !== 3 && (
        <input type="checkbox" style={{ width: 22, height: 22 }} checked={done}
          aria-label={t(done ? 'checkDone' : 'checkUndo', { title: task.title })}
          onChange={() => run(done ? 'open' : 'done', () => api(`/tasks/${task.id}/completion`, 'PATCH', { completed: !done }))} />
      )}
      <Link className="grow" to={`/task/${task.id}`} style={{ color: 'inherit' }}>
        <div className={done || task.status === 3 ? 'struck' : ''}>{task.title}</div>
        <div className="weak">
          {[task.startTime, task.estimatedDurationMin && t('about', { minutes: task.estimatedDurationMin }),
            task.status === 3 && t('cancelled')].filter(Boolean).join(' · ')}
        </div>
        {error && <div className="error">{error}</div>}
      </Link>
      <button onClick={() => run('deleted', () => api(`/tasks/${task.id}`, 'DELETE'))}>{t('remove')}</button>
    </div>
  );
}

export function Calendar({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const [month, setMonth] = useState(() => new Date(`${date}T00:00:00`));
  const key = dateKey(month).slice(0, 7);
  const marks = useLoad<{ marks: Record<string, number> }>(`/tasks/calendar-marks?month=${key}`);
  const day = useLoad<{ tasks: Task[] }>(`/tasks?date=${date}`);
  const { replies } = useChat();
  const refresh = () => Promise.all([day.reload(), marks.reload()]);
  useEffect(() => { if (replies) void refresh(); }, [replies]); // eslint-disable-line react-hooks/exhaustive-deps

  const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const tasks = day.data?.tasks ?? [];
  return (
    <>
      <div className="row between">
        <button aria-label="previous month" onClick={() => move(-1)}>‹</button>
        <h2>{month.toLocaleDateString(locale, { year: 'numeric', month: 'long' })}</h2>
        <button aria-label="next month" onClick={() => move(1)}>›</button>
      </div>
      <div className="grid">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="weak">{new Date(2023, 0, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' })}</span>
        ))}
        {monthCells(month.getFullYear(), month.getMonth()).map((n, i) => {
          if (!n) return <span key={`e${i}`} />;
          const d = `${key}-${String(n).padStart(2, '0')}`;
          const cls = [d === date && 'on', marks.data?.marks[d] && 'marked'].filter(Boolean).join(' ');
          return <button key={d} className={cls} onClick={() => setDate(d)}>{n}</button>;
        })}
      </div>
      <div className="row between">
        <h2>{date === dateKey(new Date()) ? t('today') : new Date(`${date}T00:00:00`).toLocaleDateString(locale, { month: 'short', day: 'numeric' })}</h2>
        {tasks.length > 0 && <span className="weak">{t('progress', { done: tasks.filter((x) => x.status === 2).length, total: tasks.length })}</span>}
      </div>
      {day.error && <p className="error">{day.error} <button onClick={() => day.reload()}>{t('retry')}</button></p>}
      {day.data && !tasks.length && <p className="weak">{t('empty')} · {t('emptyHint')}</p>}
      {!day.data && !day.error && <p className="weak">{t('loading')}</p>}
      {tasks.map((task) => <TaskRow key={task.id} task={task} onChange={refresh} />)}
    </>
  );
}
```

- [ ] **Step 4: 实现** `pages/Home.tsx`、`pages/TaskPage.tsx`

```tsx
// Home.tsx
import { useEffect, useState } from 'react';
import { Calendar } from '../calendar/Calendar';
import { dateKey } from '../calendar/model';
import { Chat } from '../chat/Chat';
import { useChat } from '../chat/store';
import { t } from '../i18n';
import { User } from '../types';

function useWide() {
  const query = '(min-width: 900px)';
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setWide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return wide;
}

export function Home({ user, onLogout }: { user: User; onLogout: () => void }) {
  const wide = useWide();
  const [tab, setTab] = useState<'chat' | 'calendar'>('chat');
  const [date, setDate] = useState(() => dateKey(new Date()));
  const { open } = useChat();
  useEffect(() => { void open(user); }, [open, user]);

  const calendar = <div className={wide ? 'side' : 'side grow'} style={wide ? undefined : { width: '100%' }}><Calendar date={date} setDate={setDate} /></div>;
  const chat = <Chat context={wide ? { type: 'calendar', date } : undefined} hint={t(wide ? 'hintDay' : 'inputHint')} />;
  return (
    <div className="app">
      <header className="bar row between">
        <h2>{user.assistantName}</h2>
        <span className="weak">{user.nickname} · <button onClick={onLogout}>{t('logout')}</button></span>
      </header>
      {!wide && (
        <nav className="row bar">
          {(['chat', 'calendar'] as const).map((x) => (
            <button key={x} aria-pressed={tab === x} style={tab === x ? { color: 'var(--primary)' } : undefined}
              onClick={() => setTab(x)}>{t(x === 'chat' ? 'tabChat' : 'tabCalendar')}</button>
          ))}
        </nav>
      )}
      <div className="cols">{wide ? <>{calendar}{chat}</> : tab === 'chat' ? chat : calendar}</div>
    </div>
  );
}
```

```tsx
// TaskPage.tsx
import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { TaskRow } from '../calendar/Calendar';
import { normalize, statusKind } from '../calendar/model';
import { useLoad } from '../calendar/useLoad';
import { Chat } from '../chat/Chat';
import { useChat } from '../chat/store';
import { t } from '../i18n';
import { Task, User } from '../types';

export function TaskPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const detail = useLoad<Task & { ancestors?: Record<string, any>[]; error?: string }>(`/tasks/${encodeURIComponent(id)}`);
  const { replies, open, messages } = useChat();
  useEffect(() => { if (!messages.length) void open(user); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (replies) void detail.reload(); }, [replies]); // eslint-disable-line react-hooks/exhaustive-deps

  const task = detail.data && !detail.data.error ? detail.data : null;
  const ancestors = (task?.ancestors ?? []).map(normalize).filter((a) => a.id !== task?.id);
  return (
    <div className="app">
      <header className="bar row"><Link to="/">‹ {t('back')}</Link><h2>{t('detailTitle')}</h2></header>
      <div style={{ padding: 16, overflow: 'auto', maxHeight: '45dvh' }}>
        {detail.error && <p className="error">{detail.error} <button onClick={() => detail.reload()}>{t('retry')}</button></p>}
        {detail.data?.error && <p>{t('notFound')}</p>}
        {task && (
          <>
            {ancestors.length > 0 && <p className="weak">{t('ancestors')}：{ancestors.map((a) => a.title).join(' › ')}</p>}
            {task.level === 4
              ? <TaskRow key={`${task.id}-${task.status}`} task={task} onChange={detail.reload} onDeleted={() => navigate(-1)} />
              : <h2>{task.title}</h2>}
            <p>{task.periodStart === task.periodEnd ? task.periodStart : `${task.periodStart} – ${task.periodEnd}`}
              {task.startTime && ` ${task.startTime}${task.endTime ? `-${task.endTime}` : ''}`}
              {' · '}{t(statusKind(task, new Date()))}</p>
            {task.description && <p style={{ whiteSpace: 'pre-wrap' }}>{task.description}</p>}
          </>
        )}
        {!detail.data && !detail.error && <p className="weak">{t('loading')}</p>}
      </div>
      <Chat context={{ type: 'task', taskId: id }} hint={t('hintTask')} />
    </div>
  );
}
```
- [ ] **Step 5:** `npm test && npm run build && npm run lint`。
- [ ] **Step 6:** 起后端和 `npm run dev`，在 390 和 1280 像素、浅色和深色下对照 `mockups/home.html`、`task.html`；验证勾选、删除后撤销、「加一个 19 点的健身」建在选中日期。
- [ ] **Step 7:** `git add web/src && git commit -m "网页日历、任务详情和主页布局"`

---

### Task 8: 镜像与流水线（tasks 5.1 到 5.3）

**Files:** Modify `backend/Dockerfile`、`.dockerignore`、`deploy/ci/changes.sh`、`deploy/ci/backend-release.sh`、`deploy/tests/test_ci_changes.sh`、`.github/workflows/ci.yml`、`.github/workflows/deploy-backend.yml`

- [ ] **Step 1: 测试** 在 `deploy/tests/test_ci_changes.sh` 的 `run_tests` 前加：

```bash
test_only_web_changed() {
  changes_for web/src/App.tsx
  assert_out_contains "网页组要跑" "web=true"
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "前端组跳过" "frontend=false"
}
```
并在 `test_workflow_change_runs_everything` 里加 `assert_out_contains "网页组要跑" "web=true"`。运行 `deploy/tests/run.sh`，预期这两例 FAIL。

- [ ] **Step 2:** `changes.sh`：加 `web=false`；`.github/*)` 分支加 `web=true`；加分支 `web/*) web=true ;;`；末尾改为
`printf 'backend=%s\nfrontend=%s\ndeploy_scripts=%s\nweb=%s\n' "$backend" "$frontend" "$deploy_scripts" "$web"`。

- [ ] **Step 3:** `ci.yml`：`changes.outputs` 加 `web: ${{ steps.detect.outputs.web }}`；加作业（action 的固定提交号照抄本文件 `backend` 作业）：

```yaml
  web:
    name: web
    needs: changes
    if: needs.changes.outputs.web == 'true'
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    defaults:
      run:
        working-directory: web
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: web/package-lock.json
      - run: npm ci
      - run: npm run lint
      - run: npm test
      - run: npm run build
```
`ci-ok` 的 `needs` 加 `web`，`env` 加 `WEB: ${{ needs.web.result }}`，命令末尾加 `"$WEB"`。

- [ ] **Step 4:** `deploy-backend.yml` 的 `paths` 在 `'!**/*.spec.ts'` 之前加 `- 'web/**'`，之后加 `- '!web/**/*.test.ts'`、`- '!web/**/*.test.tsx'`。`backend-release.sh` 的 `backend_paths` 加 `web` 和 `':(exclude,glob)web/**/*.test.ts' ':(exclude,glob)web/**/*.test.tsx'`。

- [ ] **Step 5:** `backend/Dockerfile` 在运行阶段之前加：

```dockerfile
# ---- 网页 ----
FROM public.ecr.aws/docker/library/node:24-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build
```
运行阶段加 `COPY --from=web --chown=node:node /web/dist ./web-dist`。

`.dockerignore`：放行区加 `!web/package.json`、`!web/package-lock.json`、`!web/index.html`、`!web/vite.config.ts`、`!web/tsconfig*.json`、`!web/src/`；排除区加 `**/*.test.ts`、`**/*.test.tsx`。

- [ ] **Step 6:** `deploy/tests/run.sh && shellcheck --severity=warning deploy/ci/*.sh`，预期全过。
- [ ] **Step 7:**
```bash
docker build --platform linux/arm64 -f backend/Dockerfile -t mysecretary-backend:web .
docker run --rm --entrypoint sh mysecretary-backend:web -c 'ls /app/web-dist /app/web-dist/assets'
```
预期列出 `index.html` 和脚本、样式文件。
- [ ] **Step 8:** `git add backend/Dockerfile .dockerignore deploy .github && git commit -m "构建和流水线带上网页"`

---

### Task 9: 文档、PR、上线验收（tasks 6.1 到 6.3）

- [ ] **Step 1:** `openspec/prd.md` 第 5 节平台表加「网页」列和第 1 批范围；`design.md` 加「网页布局」小节（900 像素分界、左日历右聊天）；`arch.md` 总览图加浏览器、模块表加 `web/`、红线加「网页令牌存 localStorage，因此 CSP 只允许同源脚本、不用 `dangerouslySetInnerHTML`」。
- [ ] **Step 2:** `README.md`、`docs/architecture.md`、`docs/local-development.md`（加 `cd web && npm ci && npm run dev`）、`deploy/README.md`（网页随后端发布）。
- [ ] **Step 3:** `openspec validate add-web-app-core --strict`，勾选 `tasks.md`。
- [ ] **Step 4:** 开 PR，等 `ci-ok` 通过后停下，由用户合并。
- [ ] **Step 5:** 部署成功后用 `curl -sI https://mysecretary.curryxu.com/login` 看 200 和 CSP（本机到线上域名可能被公司网络重置，改用 AWS 侧证据），请用户在浏览器走一遍：注册、登录、聊天、勾选、删除撤销、退出。
