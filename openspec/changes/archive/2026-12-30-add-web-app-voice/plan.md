# 网页版的语音输入和朗读（add-web-app-voice）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 网页的聊天框能说话（点一下开始、再点一下结束，边说边出字），秘书的回复能读出来，任务备注里的链接能点。

**架构：** 后端的语音接口多认一种登录方式：网页的 Cookie，条件是来源是秘书自己；取令牌的规则从守卫里提出来，两处共用。网页的三个新模块互不依赖界面：`recorder.ts` 只管麦克风，`speech.ts` 管一次说话的全过程（连接、补发、续期、时限、各种失败），`aloud.ts` 管朗读；`useSpeech.ts` 把一次说话接到输入框上。

**技术栈：** NestJS、`ws`；React 19、TypeScript、Vite、Vitest、Testing Library；浏览器的 `AudioWorklet`、`WebSocket`、`speechSynthesis`。不加依赖。

**规格：** `openspec/changes/add-web-app-voice/` 下的 `proposal.md`、`design.md`、`tasks.md`、`mockups/chat-voice.html` 和 `specs/`；手机的规格是 `openspec/specs/voice/input/spec.md`。执行者要一起读。

## 全局约束

- **手机的接法一个字不动：** 带 `Authorization` 头的只看这个头、不看来源；协议不变。
- **来源：** 用 Cookie 的语音握手和写请求一样，`Origin` 必须是秘书自己，否则 403。
- **音频和文字：** 音频只经后端转发；识别出的文字、令牌不进日志。朗读只用标明在本机合成的声音，回复的文字不给第三方。
- **文字：** 和手机同名的键逐字一样（`sharedtexts.test.ts` 会比）；网页自己的几句写在「只有网页才有的说明」下面。中英文都要有。
- **颜色、字号、圆角**只用 `web/src/theme.css` 里已有的变量和取值，深浅色都要看；录音中的样子照 `mockups/chat-voice.html` 编号 1 到 5。
- **不做：** 不改手机 App、识别服务和协议、数据库、部署配置；不改隐私政策；不加依赖。
- **安全头：** 网页的 CSP 不许内联和 `data:` 脚本，所以声音线程的脚本是单独一个文件（`?url&no-inline`）。
- **测试：** 先放测试，看着它因为缺功能而失败，再放实现。测试名里带 Scenario 的对应规格场景，不要改名。
- **命令：** 从仓库根目录开始。网页：`cd web`，`./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`（一条提示都不要有）。后端：`cd backend`，`./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`、`npm run lint`。不用 `npx`。
- **diff 代码块：** 基于本分支开工时的提交，按任务顺序应用。每个任务的简报文件里用下面的命令取出第几个 diff，再在仓库根目录应用；对不上时照内容手改：

```bash
# pick.sh 简报文件 第几个
awk -v n="$2" '/^```diff$/{c++; on=(c==n); next} /^```$/{on=0} on' "$1" | git apply --index -
```

- **提交：** 每个任务提交一次，只加自己改的文件，提交信息结尾带 `Co-Authored-By` 一行。不推送、不开 PR，由主会话做。

## 要改的文件

| 文件 | 内容 | 任务 |
|---|---|---|
| `backend/src/common/request-token.ts`（新）、`common/guards/jwt-auth.guard.ts`、`voice/voice-auth.ts`、`voice/voice.gateway.ts` | 取令牌和看来源的规则提出来共用；握手认 Cookie、认 `?test=1` | 1 |
| `backend/src/web-static.ts`、`chat/chat.controller.ts` | 响应头加秘书自己的 `wss://` 地址；`inputType` 真的收下来 | 1 |
| `web/src/voice/recorder.ts`、`pcm.worklet.js`、`speech.ts`（新）、`vite.config.ts` | 麦克风；一次说话的全过程；本机开发时也转发 WebSocket | 2 |
| `web/src/voice/useSpeech.ts`、`chat/draft.ts`（新）、`chat/Composer.tsx`、`Chat.tsx`、`InlineChat.tsx`、`store.tsx` | 聊天框的麦克风；草稿记着是不是说出来的 | 3 |
| `web/src/voice/aloud.ts`、`ReadAloud.tsx`（新）、`chat/Chat.tsx`、`store.tsx`、`Composer.tsx`、`voice/useSpeech.ts` | 朗读和开关 | 4 |
| `web/src/calendar/NotesText.tsx`（新）、`pages/TaskPage.tsx`、`About.tsx` | 备注里的链接能点；关于页写上语音 | 5 |
| `openspec/`、`README.md`、`docs/` | 文档 | 6 |

`web/src/i18n.ts`、`theme.css`、`voice.test.tsx`、`chat/Composer.tsx` 几个任务都会加，按顺序做就不会冲突。

## 和 tasks.md 的对应

| 计划 | 做完勾 tasks.md | 计划 | 做完勾 tasks.md |
|---|---|---|---|
| Task 1 | 1.1、1.2 | Task 5 | 4.1 |
| Task 2 | 2.1、2.2 | Task 6 | 5.1 |
| Task 3 | 2.3 | Task 7 | 5.2 |
| Task 4 | 3.1 | | |

5.3 是上线后由主人做的，不在这份计划里。

## 写代码时定下的（和规格、手机不完全一样的地方）

- **连不上时先发一个普通请求，不直接续期。** 浏览器看不出握手为什么失败。向 `/users/me` 发一个普通请求：登录过期就由现成的那段代码续期，续不了去登录页，不用再写一遍。
- **拿到麦克风以后才连服务端。** 设计里写的是两件事同时做；第一次要等用户点「允许」，先连上的话服务端 10 秒听不到声音就断了。连上之前录到的照样补发，不会丢话。
- **录着音 10 秒还没连上就停下来说用不了。** 规格只说了说完以后等多久；一直录下去的话，用户会白说。
- **正在问能不能用麦克风时切走看一眼，不算取消。** 回来点了「允许」直接开始录；允许的时候人还没回来，就不录。
- **后端一直没收下 `inputType`。** 这个字段没有校验标记，被统一的校验去掉了：手机发 2，存下来是 1。这次一起修好，只有 1 和 2 有效。
- **朗读用哪个声音：** 先用浏览器默认的，没有就用这种语言平时用的（苹果设备上的 Tingting、Samantha）。苹果设备一种语言有一二十个声音，排在最前面的是搞怪的。

## 这份计划验证过什么

下面的代码在仓库外的副本里按任务顺序跑过，仓库里的代码没有动。文中的失败和通过数量都是实际输出。最后网页全部测试 888 条通过，后端 2802 条通过、1 条跳过（要连真实 AWS 的语音测试），类型检查、lint、构建通过；网页文件压缩后从 151 KB 到 154 KB。

**连本机真实的后端走过一遍（真的登录、握手和 Cookie；假的识别服务；真 Chrome 加假麦克风），全过：** 边说边出字，改几个字再发，存下来是语音，下一条打字的不是；说完麦克风真的关了；双击只算一次；说到一半去设置页再回来，字还在；同一账号在手机上正在说时网页提示繁忙，手机不受影响；令牌过期自动续期一次再连，从头说的都识别到；登录彻底失效去登录页；说到一半断网，已识别的留下；测试账户里说的算在测试账户上；别的网站拿着用户的 Cookie 来连是 403；朗读只用本机的声音，开始录音就停；日志里没有识别出的文字和令牌。1280、390、320 宽，浅色和深色，没有横向滚动。

**iPhone 17e 模拟器的 Safari：** 点一下开始、出字、再点一下结束都对，48 kHz 的声音换算成 16 kHz，每秒约 30000 字节；打开朗读再发一句，回复用 Tingting 读出来；说完不弹键盘。模拟器里用的是合成的声音，真的麦克风留给上线后的验收。

**故意改坏 35 处，都抓得到**，比如：停了不关麦克风、连上之前说的丢了、一直重连、没连上说成没听清、用了联网的声音、录音时也读、别的来源也让连、双击算两下、清空了还算语音。

---

### Task 1：后端：语音接口认网页的登录（tasks.md 1.1、1.2）

**文件：**
- 新建：`backend/src/common/request-token.ts`
- 修改：`backend/src/chat/chat.context.http.spec.ts`
- 修改：`backend/src/chat/chat.controller.ts`
- 修改：`backend/src/common/guards/jwt-auth.guard.spec.ts`
- 修改：`backend/src/common/guards/jwt-auth.guard.ts`
- 修改：`backend/src/session/session.nickname.spec.ts`
- 修改：`backend/src/voice/voice-auth.spec.ts`
- 修改：`backend/src/voice/voice-auth.ts`
- 修改：`backend/src/voice/voice.gateway.spec.ts`
- 修改：`backend/src/voice/voice.gateway.ts`
- 修改：`backend/src/web-static.spec.ts`
- 修改：`backend/src/web-static.ts`

**接口：**
- 产出：`requestToken(headers, ownOrigin?)`（取令牌；给了 `ownOrigin` 就要求来源是它）；`VoiceAuth.authenticate(headers, test?)`；`/api/voice/transcribe?test=1`；`POST /chat/messages` 的 `inputType` 只收 1 和 2。

- [ ] **步骤 1：放测试**

```diff
diff --git a/backend/src/chat/chat.context.http.spec.ts b/backend/src/chat/chat.context.http.spec.ts
index 6b930220..1c761053 100644
--- a/backend/src/chat/chat.context.http.spec.ts
+++ b/backend/src/chat/chat.context.http.spec.ts
@@ -77,6 +77,13 @@ describe('POST /chat/messages 的页面上下文（线上同款校验管道）',
     expect(context).not.toHaveProperty('text');
   });
 
+  it('说出来的消息带 inputType 2，聊天服务要收到；不带的算打字；别的数 400', async () => {
+    await send({ content: '明天开会', inputType: 2 });
+    await send({ content: '明天开会' });
+    expect(handleMessage.mock.calls.map((c) => c[2])).toEqual([2, 1]);
+    expect((await send({ content: '明天开会', inputType: 3 })).status).toBe(400);
+  });
+
   it('没有上下文（聊天页）：聊天服务收到的上下文是 undefined', async () => {
     const res = await send({ content: '明天下午三点开会' });
 
diff --git a/backend/src/common/guards/jwt-auth.guard.spec.ts b/backend/src/common/guards/jwt-auth.guard.spec.ts
index e930978f..0e7facfd 100644
--- a/backend/src/common/guards/jwt-auth.guard.spec.ts
+++ b/backend/src/common/guards/jwt-auth.guard.spec.ts
@@ -22,10 +22,10 @@ describe.skipIf(!ds)('JwtAuthGuard', () => {
   const guard = (opts: TestSessionOptions = {}) =>
     new JwtAuthGuard(new Reflector(), testSession(ds!, { credits: credits(), ...opts }), sessionConfig());
 
-  function contextWith(headers: Record<string, string>, { method = 'GET', isPublic = false } = {}) {
+  function contextWith(headers: Record<string, string>, { method = 'GET', isPublic = false, url = '/api/users/me' } = {}) {
     const handler = () => undefined;
     if (isPublic) Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
-    const request: { method: string; headers: Record<string, string>; user?: User } = { method, headers };
+    const request: { method: string; url: string; headers: Record<string, string>; user?: User } = { method, url, headers };
     const context = {
       getHandler: () => handler,
       getClass: () => class {},
@@ -117,4 +117,11 @@ describe.skipIf(!ds)('JwtAuthGuard', () => {
     expect(c.request.user?.id).toBe('0');
     expect(await status(guard({ owners: ['1'] }), contextWith(headers))).toBe(403);
   });
+
+  it('地址参数 test=1 只有语音握手认，普通接口仍是本人', async () => {
+    await users().save(users().create({ id: '0', isTest: true }));
+    const c = contextWith(cookie(tokenFor('7')), { url: '/api/users/me?test=1' });
+    await guard({ owners: ['7'] }).canActivate(c.context);
+    expect(c.request.user?.id).toBe('7');
+  });
 });
diff --git a/backend/src/session/session.nickname.spec.ts b/backend/src/session/session.nickname.spec.ts
index 2651e300..8138c027 100644
--- a/backend/src/session/session.nickname.spec.ts
+++ b/backend/src/session/session.nickname.spec.ts
@@ -146,7 +146,7 @@ describe.skipIf(!ds)('会话解析：昵称跟着账号', () => {
   it('语音握手同样更新', async () => {
     await seed('7');
     const { session } = setup();
-    expect(await new VoiceAuth(session).authenticate(`Bearer ${token('7', '小红', 2)}`)).toEqual({ userId: '7' });
+    expect(await new VoiceAuth(session, sessionConfig()).authenticate({ authorization: `Bearer ${token('7', '小红', 2)}` })).toEqual({ userId: '7' });
     expect(await row('7')).toEqual({ nickname: '小红', nicknameRev: 2 });
   });
 
diff --git a/backend/src/voice/voice-auth.spec.ts b/backend/src/voice/voice-auth.spec.ts
index cbddb60c..8b367e1f 100644
--- a/backend/src/voice/voice-auth.spec.ts
+++ b/backend/src/voice/voice-auth.spec.ts
@@ -1,20 +1,39 @@
 import { describe, it, expect, vi } from 'vitest';
 import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
+import { PUBLIC_URL, sessionConfig } from '../testing/session';
 import { VoiceAuth } from './voice-auth';
 
-const authWith = (resolve: (token: string, testHeader?: string) => Promise<{ user: { id: string } }>) => new VoiceAuth({ resolve } as never);
+const authWith = (resolve: (token: string, testHeader?: string) => Promise<{ user: { id: string } }>) => new VoiceAuth({ resolve } as never, sessionConfig());
+const seven = () => vi.fn(async (_token: string, _testHeader?: string) => ({ user: { id: '7' } }));
 
 describe('VoiceAuth.authenticate', () => {
-  it('Bearer 令牌交给会话解析，带上测试账户头', async () => {
-    const resolve = vi.fn(async () => ({ user: { id: '7' } }));
-    expect(await authWith(resolve).authenticate('Bearer tok', '1')).toEqual({ userId: '7' });
+  it('App：Bearer 令牌交给会话解析，带上测试账户头，不看来源', async () => {
+    const resolve = seven();
+    expect(await authWith(resolve).authenticate({ authorization: 'Bearer tok', 'x-test-account': '1', origin: 'http://blog.test' })).toEqual({ userId: '7' });
     expect(resolve).toHaveBeenCalledWith('tok', '1');
   });
 
-  it('缺少请求头或前缀不对：401，不解析（Cookie 不算数）', async () => {
-    const resolve = vi.fn(async () => ({ user: { id: '7' } }));
-    for (const header of [undefined, 'Basic abc']) {
-      expect(await authWith(resolve).authenticate(header)).toEqual({ status: 401 });
+  it('网页：登录 Cookie 加自己的来源能连上，地址参数 test=1 进测试账户', async () => {
+    const resolve = seven();
+    const headers = { cookie: 'other=1; cx_access=tok', origin: PUBLIC_URL };
+    expect(await authWith(resolve).authenticate(headers)).toEqual({ userId: '7' });
+    expect(await authWith(resolve).authenticate(headers, '1')).toEqual({ userId: '7' });
+    expect(resolve.mock.calls).toEqual([['tok', undefined], ['tok', '1']]);
+  });
+
+  it('网页：来源是兄弟子域、没有来源，403，不解析', async () => {
+    const resolve = seven();
+    for (const origin of ['http://blog.test', undefined]) {
+      expect(await authWith(resolve).authenticate({ cookie: 'cx_access=tok', origin })).toEqual({ status: 403 });
+    }
+    expect(resolve).not.toHaveBeenCalled();
+  });
+
+  it('什么都没带、头的前缀不对、坏的头配好的 Cookie：401，不解析', async () => {
+    const resolve = seven();
+    const good = { cookie: 'cx_access=tok', origin: PUBLIC_URL };
+    for (const headers of [{}, { origin: PUBLIC_URL }, { authorization: 'Basic abc' }, { ...good, authorization: 'Basic abc' }]) {
+      expect(await authWith(resolve).authenticate(headers)).toEqual({ status: 401 });
     }
     expect(resolve).not.toHaveBeenCalled();
   });
@@ -26,7 +45,7 @@ describe('VoiceAuth.authenticate', () => {
       [new ServiceUnavailableException(), 503],
       [new Error('db down'), 503],
     ] as const) {
-      expect(await authWith(async () => Promise.reject(error)).authenticate('Bearer x')).toEqual({ status });
+      expect(await authWith(async () => Promise.reject(error)).authenticate({ authorization: 'Bearer x' })).toEqual({ status });
     }
   });
 });
diff --git a/backend/src/voice/voice.gateway.spec.ts b/backend/src/voice/voice.gateway.spec.ts
index e4d30086..de628603 100644
--- a/backend/src/voice/voice.gateway.spec.ts
+++ b/backend/src/voice/voice.gateway.spec.ts
@@ -15,8 +15,8 @@ class TestClient {
 
   private constructor(private readonly ws: WebSocket) {}
 
-  static async connect(url: string, token?: string): Promise<TestClient> {
-    const ws = new WebSocket(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
+  static async connect(url: string, token?: string, headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}): Promise<TestClient> {
+    const ws = new WebSocket(url, { headers });
     const client = new TestClient(ws);
     ws.on('message', (data, isBinary) => {
       if (!isBinary) client.messages.push(JSON.parse(data.toString()));
@@ -53,7 +53,7 @@ describe('VoiceGateway', () => {
   let url: string;
   const engine = new FakeEngine();
   const auth = {
-    authenticate: vi.fn(async (header: string | undefined) =>
+    authenticate: vi.fn(async ({ authorization: header }: { authorization?: string }, _test?: string) =>
       header === 'Bearer good-a' ? { userId: 'user-a' } : header === 'Bearer good-b' ? { userId: 'user-b' } : { status: 401 as const },
     ),
   };
@@ -90,6 +90,14 @@ describe('VoiceGateway', () => {
     await expect(TestClient.connect(url, 'bad')).rejects.toMatchObject({ statusCode: 401 });
   });
 
+  it('Cookie、来源、测试账户头和地址参数 test 都交给鉴权；被拒时返回它给的状态', async () => {
+    auth.authenticate.mockResolvedValueOnce({ userId: 'web' }).mockResolvedValueOnce({ status: 403 as never });
+    (await TestClient.connect(`${url}?test=1`, undefined, { Cookie: 'cx_access=tok', Origin: 'http://secretary.test' })).close();
+    expect(auth.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ cookie: 'cx_access=tok', origin: 'http://secretary.test' }), '1');
+    await expect(TestClient.connect(url, undefined, { 'X-Test-Account': '1' })).rejects.toMatchObject({ statusCode: 403 });
+    expect(auth.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ 'x-test-account': '1' }), undefined);
+  });
+
   it('其他路径的升级请求被直接断开', async () => {
     await expect(TestClient.connect(url.replace(VOICE_PATH, '/api/other'), 'good-a')).rejects.toBeDefined();
   });
diff --git a/backend/src/web-static.spec.ts b/backend/src/web-static.spec.ts
index 85e7b3fb..dfb46531 100644
--- a/backend/src/web-static.spec.ts
+++ b/backend/src/web-static.spec.ts
@@ -13,7 +13,7 @@ async function start(webDir: string) {
   process.env.WEB_DIR = webDir;
   const ref = await Test.createTestingModule({
     controllers: [HealthController],
-    providers: [{ provide: ConfigService, useValue: new ConfigService({ auth: { login_url: 'http://login.test' } }) }],
+    providers: [{ provide: ConfigService, useValue: new ConfigService({ auth: { login_url: 'http://login.test' }, app: { public_url: 'https://secretary.test' } }) }],
   }).compile();
   const app = ref.createNestApplication<NestExpressApplication>();
   setupApp(app);
@@ -44,7 +44,7 @@ describe('网页静态托管', () => {
     expect(res.text).toContain('id="root"');
     expect(res.headers['cache-control']).toBe('no-cache');
     expect(res.headers['content-security-policy']).toContain("script-src 'self'");
-    expect(res.headers['content-security-policy']).toContain("connect-src 'self' http://login.test");
+    expect(res.headers['content-security-policy']).toContain("connect-src 'self' wss://secretary.test http://login.test;");
   });
   it('脚本文件长期缓存', async () => {
     const res = await request(url).get('/assets/a.js');
```

- [ ] **步骤 2：看着它失败**

运行：`cd backend && ./node_modules/.bin/vitest run src/voice src/web-static.spec.ts src/common/guards src/session src/chat/chat.context.http.spec.ts`

预期：20 条失败，都因为还没有这个功能：

- / 返回网页，不缓存，带 CSP
- /login 返回网页，不缓存，带 CSP
- /task/1 返回网页，不缓存，带 CSP
- 401、403 原样返回；取不到公钥和意外错误返回 503
- App：Bearer 令牌交给会话解析，带上测试账户头，不看来源
- Cookie、来源、测试账户头和地址参数 test 都交给鉴权；被拒时返回它给的状态
- cancel：终止引擎，连接关闭，没有收到 partial、final、done
- 一次完整识别：ready、音频、partial、final、stop、done，然后连接关闭
- 不同用户可以同时识别
- 什么都没带、头的前缀不对、坏的头配好的 Cookie：401，不解析
- 同一用户上一条连接还没发 start：新连接取代它，不返回 busy
- 同一用户同时发起第二路：新连接收到 busy 并被关闭，原有的那一路不受影响
- 同一用户被取代的旧连接断开，不会误释放新连接的名额
- 客户端断开后释放名额：同一用户可以再开一路
- 开引擎失败：客户端收到 unavailable
- 没带令牌：HTTP 401，连接不建立
- 网页：来源是兄弟子域、没有来源，403，不解析
- 网页：登录 Cookie 加自己的来源能连上，地址参数 test=1 进测试账户
- 语音握手同样更新
- 说出来的消息带 inputType 2，聊天服务要收到；不带的算打字；别的数 400

- [ ] **步骤 3：放实现**

```diff
diff --git a/backend/src/chat/chat.controller.ts b/backend/src/chat/chat.controller.ts
index 933df22f..bc0848a9 100644
--- a/backend/src/chat/chat.controller.ts
+++ b/backend/src/chat/chat.controller.ts
@@ -16,7 +16,7 @@ import { CurrentUser } from '../common/decorators/current-user.decorator';
 import { ChatService } from './chat.service';
 import { errorParts } from '../common/error.util';
 import { User } from '../users/entities/user.entity';
-import { IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
+import { IsIn, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
 import { Type } from 'class-transformer';
 import { ChatContextDto } from './chat-context';
 import { t } from '../i18n/messages';
@@ -26,7 +26,9 @@ class SendMessageDto {
   @MaxLength(500, { message: () => t('chat.tooLong') })
   content: string;
 
-  // 1=文字, 2=语音转文字
+  // 1=文字, 2=语音转文字。没有校验标记的字段会被校验管道去掉
+  @IsOptional()
+  @IsIn([1, 2])
   inputType?: number;
 
   // 用户此刻正在看的日期或任务，或者正在回答哪个插件到点的提问；聊天页发的消息没有这个字段
diff --git a/backend/src/common/guards/jwt-auth.guard.ts b/backend/src/common/guards/jwt-auth.guard.ts
index 21bfa22e..b4758b59 100644
--- a/backend/src/common/guards/jwt-auth.guard.ts
+++ b/backend/src/common/guards/jwt-auth.guard.ts
@@ -1,20 +1,14 @@
-import { Injectable, CanActivate, ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
+import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
 import { Reflector } from '@nestjs/core';
 import { ConfigService } from '@nestjs/config';
 import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
 import { setUserLanguage } from '../../i18n/language-context';
-import { t } from '../../i18n/messages';
 import { publicUrl } from '../../session/auth-urls';
 import { SessionService, TEST_ACCOUNT_HEADER } from '../../session/session.service';
+import { requestToken } from '../request-token';
 
-export const ACCESS_COOKIE = 'cx_access';
 const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
 
-function cookie(header: string | undefined, name: string): string | undefined {
-  const pair = header?.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
-  return pair?.slice(name.length + 1) || undefined;
-}
-
 @Injectable()
 export class JwtAuthGuard implements CanActivate {
   private readonly ownOrigin: string;
@@ -35,25 +29,12 @@ export class JwtAuthGuard implements CanActivate {
     if (isPublic) return true;
 
     const request = context.switchToHttp().getRequest();
-    const { user, account } = await this.session.resolve(this.tokenOf(request), request.headers[TEST_ACCOUNT_HEADER]);
+    // 写请求要求来源是自己
+    const token = requestToken(request.headers, SAFE_METHODS.has(request.method) ? undefined : this.ownOrigin);
+    const { user, account } = await this.session.resolve(token, request.headers[TEST_ACCOUNT_HEADER]);
     request.user = user;
     request.account = account;
     setUserLanguage(user.language);
     return true;
   }
-
-  // 带了 Authorization 头就只看它（App）；否则用登录 Cookie（网页），写请求要求 Origin 是自己
-  private tokenOf(request: { method: string; headers: Record<string, string | undefined> }): string {
-    const authorization = request.headers['authorization'];
-    if (authorization !== undefined) {
-      if (!authorization.startsWith('Bearer ')) throw new UnauthorizedException(t('auth.missingAuthHeader'));
-      return authorization.slice(7);
-    }
-    const token = cookie(request.headers['cookie'], ACCESS_COOKIE);
-    if (!token) throw new UnauthorizedException(t('auth.missingAuthHeader'));
-    if (!SAFE_METHODS.has(request.method) && request.headers['origin'] !== this.ownOrigin) {
-      throw new ForbiddenException(t('auth.badOrigin'));
-    }
-    return token;
-  }
 }
diff --git a/backend/src/common/request-token.ts b/backend/src/common/request-token.ts
new file mode 100644
index 00000000..57ac6c96
--- /dev/null
+++ b/backend/src/common/request-token.ts
@@ -0,0 +1,23 @@
+import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
+import { t } from '../i18n/messages';
+
+export const ACCESS_COOKIE = 'cx_access';
+
+function cookie(header: string | undefined, name: string): string | undefined {
+  const pair = header?.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
+  return pair?.slice(name.length + 1) || undefined;
+}
+
+// 普通请求和语音握手共用。带了 Authorization 头就只看它（App）；否则用登录 Cookie（网页）。
+// ownOrigin 只在要求来源时给：Cookie 对所有子域有效，不看来源的话，兄弟子域的脚本能用用户的身份发请求
+export function requestToken(headers: Record<string, string | string[] | undefined>, ownOrigin?: string): string {
+  const authorization = headers['authorization'] as string | undefined;
+  if (authorization !== undefined) {
+    if (!authorization.startsWith('Bearer ')) throw new UnauthorizedException(t('auth.missingAuthHeader'));
+    return authorization.slice(7);
+  }
+  const token = cookie(headers['cookie'] as string | undefined, ACCESS_COOKIE);
+  if (!token) throw new UnauthorizedException(t('auth.missingAuthHeader'));
+  if (ownOrigin !== undefined && headers['origin'] !== ownOrigin) throw new ForbiddenException(t('auth.badOrigin'));
+  return token;
+}
diff --git a/backend/src/voice/voice-auth.ts b/backend/src/voice/voice-auth.ts
index 78f1b3dd..f0e93bed 100644
--- a/backend/src/voice/voice-auth.ts
+++ b/backend/src/voice/voice-auth.ts
@@ -1,18 +1,28 @@
+import { IncomingHttpHeaders } from 'http';
 import { HttpException, Injectable } from '@nestjs/common';
-import { SessionService } from '../session/session.service';
+import { ConfigService } from '@nestjs/config';
+import { requestToken } from '../common/request-token';
+import { publicUrl } from '../session/auth-urls';
+import { SessionService, TEST_ACCOUNT_HEADER } from '../session/session.service';
 
 // 握手通过返回用户编号；拒绝时返回要回给客户端的 HTTP 状态
 export type VoiceAuthResult = { userId: string } | { status: 401 | 403 | 503 };
 
-// WebSocket 握手不经过 Nest 的守卫，所以在这里单独走一遍同一套会话解析。只认 Authorization 头，不认 Cookie。
+// WebSocket 握手不经过 Nest 的守卫，所以在这里单独走一遍同一套取令牌和会话解析。
+// 握手虽然是 GET，用 Cookie 时也要看来源：浏览器不限制别的网站发起 WebSocket
 @Injectable()
 export class VoiceAuth {
-  constructor(private readonly session: SessionService) {}
+  private readonly ownOrigin: string;
 
-  async authenticate(authorization: string | undefined, testHeader?: string): Promise<VoiceAuthResult> {
-    if (!authorization?.startsWith('Bearer ')) return { status: 401 };
+  constructor(private readonly session: SessionService, config: ConfigService) {
+    this.ownOrigin = publicUrl(config);
+  }
+
+  // test 是地址参数 test 的值：浏览器不能给握手加请求头，网页用它进测试账户
+  async authenticate(headers: IncomingHttpHeaders, test?: string): Promise<VoiceAuthResult> {
     try {
-      return { userId: (await this.session.resolve(authorization.slice(7), testHeader)).user.id };
+      const testHeader = (headers[TEST_ACCOUNT_HEADER] as string | undefined) ?? test;
+      return { userId: (await this.session.resolve(requestToken(headers, this.ownOrigin), testHeader)).user.id };
     } catch (err) {
       const status = err instanceof HttpException ? err.getStatus() : 0;
       return { status: status === 401 || status === 403 ? status : 503 };
diff --git a/backend/src/voice/voice.gateway.ts b/backend/src/voice/voice.gateway.ts
index 9b7725b3..59e36821 100644
--- a/backend/src/voice/voice.gateway.ts
+++ b/backend/src/voice/voice.gateway.ts
@@ -49,19 +49,18 @@ export class VoiceGateway implements OnApplicationBootstrap, OnApplicationShutdo
 
   private async onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
     socket.on('error', () => undefined);
-    let pathname: string;
+    let url: URL;
     try {
-      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
+      url = new URL(req.url ?? '/', 'http://localhost');
     } catch {
       socket.destroy();
       return;
     }
-    if (pathname !== VOICE_PATH) {
+    if (url.pathname !== VOICE_PATH) {
       socket.destroy();
       return;
     }
-    const testHeader = req.headers['x-test-account'];
-    const result = await this.auth.authenticate(req.headers.authorization, typeof testHeader === 'string' ? testHeader : undefined);
+    const result = await this.auth.authenticate(req.headers, url.searchParams.get('test') ?? undefined);
     if (!('userId' in result)) {
       socket.end(`HTTP/1.1 ${result.status} ${STATUS_CODES[result.status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
       return;
diff --git a/backend/src/web-static.ts b/backend/src/web-static.ts
index 63e9fb96..dd4328ab 100644
--- a/backend/src/web-static.ts
+++ b/backend/src/web-static.ts
@@ -3,16 +3,17 @@ import { join } from 'node:path';
 import { ConfigService } from '@nestjs/config';
 import { NestExpressApplication } from '@nestjs/platform-express';
 import { NextFunction, Request, Response } from 'express';
-import { loginUrl } from './session/auth-urls';
+import { loginUrl, publicUrl } from './session/auth-urls';
 
-// 网页响应的安全头：脚本只允许同源，只能连自己和登录服务，禁止被别的站点嵌入
-const csp = (login: string) =>
+// 网页响应的安全头：脚本只允许同源，只能连自己和登录服务，禁止被别的站点嵌入。
+// 语音用的 WebSocket 地址要单独写：'self' 包不包括它，各浏览器做法不一样
+const csp = (login: string, socket: string) =>
   [
     "default-src 'self'",
     "script-src 'self'",
     "style-src 'self' 'unsafe-inline'",
     "img-src 'self' data:",
-    `connect-src 'self' ${login}`,
+    `connect-src 'self' ${socket} ${login}`,
     "frame-ancestors 'none'",
     "base-uri 'self'",
     "form-action 'self'",
@@ -21,7 +22,8 @@ const csp = (login: string) =>
 export function serveWeb(app: NestExpressApplication, dir = process.env.WEB_DIR ?? join(process.cwd(), 'web-dist')): void {
   if (!existsSync(join(dir, 'index.html'))) return; // 本地只跑后端时没有网页产物
 
-  const policy = csp(loginUrl(app.get(ConfigService, { strict: false })));
+  const config = app.get(ConfigService, { strict: false });
+  const policy = csp(loginUrl(config), publicUrl(config).replace(/^http/, 'ws'));
   app.use('/assets', (_req: Request, res: Response, next: NextFunction) => {
     res.setHeader('X-Content-Type-Options', 'nosniff');
     next();
```

- [ ] **步骤 4：全部通过**

运行：`cd backend && ./node_modules/.bin/vitest run src/voice src/web-static.spec.ts src/common/guards src/session src/chat/chat.context.http.spec.ts`，再跑 `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`、`npm run lint`

预期：159 条通过；类型检查没有输出；lint 退出码 0（有 11 条以前就有的提示）。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "语音接口也认网页的登录：用 Cookie 时要求来源是秘书自己"
```

### Task 2：网页：麦克风和一次说话的全过程（tasks.md 2.1、2.2）

**文件：**
- 新建：`web/src/voice/pcm.worklet.js`
- 新建：`web/src/voice/recorder.test.ts`
- 新建：`web/src/voice/recorder.ts`
- 新建：`web/src/voice/speech.test.ts`
- 新建：`web/src/voice/speech.ts`
- 新建：`web/src/voice/testVoice.ts`
- 修改：`web/vite.config.ts`

**接口：**
- 用到：Task 1 的接口。
- 产出：`recorder.ts` 的 `canRecord()`、`record(emit)`（返回 `{ started, stop() }`）、`chunker(emit)`；`speech.ts` 的 `Phase`、`Trouble`、`Speech`、`speak({ phase, text, end })`（返回 `{ finish, cancel, hidden, leave }`）。
- `testVoice.ts` 只有测试用。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/voice/recorder.test.ts b/web/src/voice/recorder.test.ts
new file mode 100644
index 00000000..726c3fad
--- /dev/null
+++ b/web/src/voice/recorder.test.ts
@@ -0,0 +1,53 @@
+import { afterEach, beforeEach, expect, it, vi } from 'vitest';
+import { canRecord, chunker, record } from './recorder';
+import { fakeVoice, io, noVoice, settle } from './testVoice';
+
+beforeEach(fakeVoice);
+afterEach(() => { vi.unstubAllGlobals(); noVoice(); });
+
+it('不管每次来多少，都凑成 100 毫秒一块（3200 字节），一个字节不多不少；最后的零头也交出来', () => {
+  const chunks: Uint8Array[] = [], { add, rest } = chunker((c) => chunks.push(c));
+  const all = Uint8Array.from({ length: 9000 }, (_, i) => i % 251);
+  for (let from = 0, n = 2; from < all.length; from += n, n = (n * 3) % 1000 + 2) add(all.slice(from, from + n).buffer);
+  expect(chunks.map((c) => c.length)).toEqual([3200, 3200]);
+  rest();
+  rest();
+  expect(chunks.map((c) => c.length)).toEqual([3200, 3200, 2600]);
+  expect(chunks.flatMap((c) => [...c])).toEqual([...all]);
+});
+
+it('麦克风的声音一块块交出来；停了以后关掉麦克风，不再交', async () => {
+  const got: number[] = [];
+  const mic = record((c) => got.push(c.length));
+  io.allow();
+  await settle();
+  io.hear(1600);
+  io.hear(800);
+  expect(got).toEqual([3200]);
+  mic.stop();
+  await settle();
+  expect([got, io.mics[0].on]).toEqual([[3200, 1600], false]);
+  io.hear(1600);
+  mic.stop();
+  expect(got).toEqual([3200, 1600]);
+});
+
+it('还在问能不能用麦克风就停了：之后点了「允许」也马上关掉', async () => {
+  const mic = record(() => {});
+  mic.stop();
+  io.allow();
+  await settle();
+  expect(io.mics.map((m) => m.on)).toEqual([false]);
+});
+
+it('不让用、没有麦克风：started 失败，带着浏览器给的原因', async () => {
+  const mic = record(() => {});
+  io.deny('NotAllowedError');
+  await expect(mic.started).rejects.toMatchObject({ name: 'NotAllowedError' });
+});
+
+it('浏览器不能录音时说不能', () => {
+  expect(canRecord()).toBe(true);
+  noVoice();
+  expect(canRecord()).toBe(false);
+});
diff --git a/web/src/voice/speech.test.ts b/web/src/voice/speech.test.ts
new file mode 100644
index 00000000..cbe97457
--- /dev/null
+++ b/web/src/voice/speech.test.ts
@@ -0,0 +1,253 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { act } from '@testing-library/react';
+import { setLang } from '../i18n';
+import { inTest, resetSession, signIn } from '../testSession';
+import { Speech, speak } from './speech';
+import { fakeVoice, io, noVoice, settle, socket } from './testVoice';
+
+let ends: [string, string | undefined][], phases: string[], texts: string[], speech: Speech;
+const fetchMock = vi.fn();
+const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
+const start = () => { speech = speak({ phase: (p) => phases.push(p), text: (x) => texts.push(x), end: (...x) => ends.push([x[0], x[1]]) }); };
+// 点了麦克风、允许了、连上了
+const recording = async () => { start(); io.allow(); await settle(); };
+const ready = async () => { await recording(); socket().open(); socket().say({ type: 'ready' }); };
+const partial = (text: string, segment = 0) => socket().say({ type: 'partial', segment, text });
+const final = (text: string, segment = 0) => socket().say({ type: 'final', segment, text });
+const mic = () => io.mics.at(-1)!;
+
+beforeEach(() => {
+  vi.useFakeTimers();
+  setLang('zh', false);
+  localStorage.clear();
+  resetSession();
+  signIn();
+  fakeVoice();
+  [ends, phases, texts] = [[], [], []];
+  fetchMock.mockReset().mockImplementation(async () => new Response('{}'));
+  vi.stubGlobal('fetch', fetchMock);
+});
+afterEach(() => { speech.leave(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); noVoice(); });
+
+describe('一次说话', () => {
+  it('先拿到麦克风再连；连上之前录到的补发，之后边录边送；说完了先送零头再说停；收到全文就结束，麦克风和连接都关掉', async () => {
+    start();
+    expect([phases, io.sockets.length]).toEqual([[], 0]);
+    io.allow();
+    await settle();
+    expect(phases).toEqual(['recording']);
+    expect(socket().url).toBe('ws://localhost:3000/api/voice/transcribe');
+    io.hear(1600);
+    socket().open();
+    expect(socket().sent).toEqual(['start']);
+    socket().say({ type: 'ready' });
+    io.hear(1600);
+    io.hear(100);
+    expect(socket().sent).toEqual(['start', 3200, 3200]);
+    partial('明天');
+    partial('明天下午');
+    final('明天下午三点。');
+    partial('开会', 1);
+    expect(texts).toEqual(['明天', '明天下午', '明天下午三点。', '明天下午三点。开会']);
+    speech.finish();
+    expect([socket().sent, mic().on, phases]).toEqual([['start', 3200, 3200, 200, 'stop'], false, ['recording', 'finishing']]);
+    socket().say({ type: 'done', text: '明天下午三点，开会。', reason: 'stop' });
+    expect([ends, socket().readyState]).toEqual([[['明天下午三点，开会。', undefined]], 3]);
+  });
+  it('一段定稿以后，晚到的中间结果不再改它', async () => {
+    await ready();
+    final('三点。');
+    partial('三');
+    expect(texts.at(-1)).toBe('三点。');
+  });
+  it('测试账户里：地址带上 test=1', async () => {
+    inTest();
+    await recording();
+    expect(socket().url).toBe('ws://localhost:3000/api/voice/transcribe?test=1');
+  });
+  it('结束以后迟到的消息、再点的结束和取消都不算；一次说话只报一次结果', async () => {
+    await ready();
+    speech.finish();
+    socket().say({ type: 'done', text: '好', reason: 'stop' });
+    const old = socket();
+    old.say({ type: 'done', text: '迟到', reason: 'stop' });
+    old.say({ type: 'error', code: 'busy' });
+    old.drop();
+    speech.finish();
+    speech.cancel();
+    await later(70_000);
+    expect(ends).toEqual([['好', undefined]]);
+  });
+});
+
+describe('等多久', () => {
+  it('Scenario 网络慢：说完时还没连上，4 秒后才连上，录下的话补发，文字照样出来', async () => {
+    await recording();
+    io.hear(1600);
+    speech.finish();
+    await later(4000);
+    expect(ends).toEqual([]);
+    socket().open();
+    socket().say({ type: 'ready' });
+    expect(socket().sent).toEqual(['start', 3200, 'stop']);
+    await later(2900);
+    final('明天开会。');
+    await later(200);
+    expect(ends).toEqual([['明天开会。', undefined]]); // 从连上算起再等 3 秒，到时以已经收到的为准
+  });
+  it('说完了 10 秒还没连上：语音用不了，不说成没听清', async () => {
+    await recording();
+    speech.finish();
+    await later(9900);
+    expect(ends).toEqual([]);
+    await later(200);
+    expect(ends).toEqual([['', 'unavailable']]);
+  });
+  it('录着音 10 秒还没连上：不让人一直白说', async () => {
+    await recording();
+    await later(10_100);
+    expect([ends, mic().on]).toEqual([[['', 'unavailable']], false]);
+  });
+  it('Scenario 说满 60 秒：自动结束，文字留下，提示到了上限；服务端先到上限也一样', async () => {
+    await ready();
+    partial('说了很久');
+    await later(59_900);
+    expect(phases).toEqual(['recording']);
+    await later(200);
+    expect([phases, socket().sent.at(-1)]).toEqual([['recording', 'finishing'], 'stop']);
+    socket().say({ type: 'done', text: '说了很久。', reason: 'stop' });
+    await ready();
+    socket().say({ type: 'done', text: '服务端先到。', reason: 'max_duration' });
+    expect(ends).toEqual([['说了很久。', 'limit'], ['服务端先到。', 'limit']]);
+  });
+  it('60 秒从真的开始录算：等用户点「允许」的时间不算', async () => {
+    start();
+    await later(50_000);
+    io.allow();
+    await settle();
+    socket().open();
+    socket().say({ type: 'ready' });
+    await later(59_000);
+    expect(ends).toEqual([]);
+    expect(phases).toEqual(['recording']);
+  });
+});
+
+describe('用不了', () => {
+  it.each([
+    ['Scenario 不允许使用麦克风', 'NotAllowedError', 'permission'], ['没有麦克风', 'NotFoundError', 'noMic'], ['麦克风打不开', 'NotReadableError', 'unavailable'],
+    ['旧版 Firefox 换算不了', 'NotSupportedError', 'unavailable'],
+  ])('%s：说明原因，不去连', async (_, name, trouble) => {
+    start();
+    io.deny(name);
+    await settle();
+    expect([ends, io.sockets.length]).toEqual([[['', trouble]], 0]);
+  });
+  it.each([['busy', 'busy'], ['idle_timeout', 'noSound'], ['unavailable', 'unavailable'], ['别的', 'unavailable']])('服务端说 %s', async (code, trouble) => {
+    await ready();
+    socket().say({ type: 'error', code });
+    expect([ends, mic().on]).toEqual([[['', trouble]], false]);
+  });
+  it('没听清：全文是空的，或者说完一直没有结果', async () => {
+    await ready();
+    speech.finish();
+    socket().say({ type: 'done', text: '', reason: 'stop' });
+    await ready();
+    speech.finish();
+    await later(3100);
+    expect(ends).toEqual([['', 'empty'], ['', 'empty']]);
+  });
+  it.each([['连接断开', () => socket().drop()], ['系统说断网了', () => window.dispatchEvent(new Event('offline'))]])('Scenario 说到一半断网（%s）：已经识别出的留下', async (_, cut) => {
+    await ready();
+    partial('明天下午');
+    cut();
+    expect([ends, mic().on]).toEqual([[['明天下午', 'unavailable']], false]);
+  });
+  it('说完等结果时连接断了：有多少算多少', async () => {
+    await ready();
+    partial('明天下午');
+    speech.finish();
+    socket().drop();
+    expect(ends).toEqual([['明天下午', undefined]]);
+  });
+});
+
+describe('连不上', () => {
+  const paths = () => fetchMock.mock.calls.map((c) => c[0]);
+  it('Scenario 放了半小时再说话：先续期，再自动连一次，从头说的话都补发，看不到错误', async () => {
+    await recording();
+    io.hear(1600);
+    socket().drop();
+    await settle();
+    expect([paths(), io.sockets.length]).toEqual([['/api/users/me'], 2]);
+    io.hear(1600);
+    socket().open();
+    socket().say({ type: 'ready' });
+    expect([socket().sent, ends]).toEqual([['start', 3200, 3200], []]);
+  });
+  it('再连还是连不上：提示用不了，不再试第三次', async () => {
+    await recording();
+    socket().drop();
+    await settle();
+    socket().drop();
+    await settle();
+    expect([ends, io.sockets.length]).toEqual([[['', 'unavailable']], 2]);
+  });
+  it('网断了，普通请求也发不出去：提示用不了，不再连', async () => {
+    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
+    await recording();
+    socket().drop();
+    await settle();
+    expect([ends, io.sockets.length]).toEqual([[['', 'unavailable']], 1]);
+  });
+  it('续期的时候点了取消：不再连', async () => {
+    let answer!: (r: Response) => void;
+    fetchMock.mockReturnValue(new Promise((r) => { answer = r; }));
+    await recording();
+    socket().drop();
+    await settle();
+    speech.cancel();
+    answer(new Response('{}'));
+    await settle();
+    expect([ends, io.sockets.length]).toEqual([[['', undefined]], 1]);
+  });
+});
+
+describe('不要了、离开', () => {
+  it('取消：告诉服务端，一个字都不留', async () => {
+    await ready();
+    partial('明天');
+    speech.cancel();
+    expect([ends, socket().sent.at(-1), mic().on]).toEqual([[['', undefined]], 'cancel', false]);
+  });
+  it('还在问能不能用麦克风，就点了结束或取消：不录了，之后允许也不连', async () => {
+    start();
+    speech.finish();
+    io.allow();
+    await settle();
+    expect([ends, phases, mic().on, io.sockets.length]).toEqual([[['', undefined]], [], false, 0]);
+  });
+  it('正在问能不能用麦克风时切走看一眼：不取消，回来点了允许就开始录；拿到麦克风时人还没回来，就不录了', async () => {
+    const see = (state: string) => Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
+    see('hidden');
+    start();
+    speech.hidden();
+    see('visible');
+    io.allow();
+    await settle();
+    expect([phases, ends]).toEqual([['recording'], []]);
+    speech.leave();
+    see('hidden');
+    start();
+    io.allow();
+    await settle();
+    expect([phases, mic().on, io.sockets.length]).toEqual([['recording'], false, 1]);
+    see('visible');
+  });
+  it('离开这一页：马上停，识别出来的留下', async () => {
+    await ready();
+    partial('明天下午');
+    speech.leave();
+    expect([ends, mic().on, socket().readyState]).toEqual([[['明天下午', undefined]], false, 3]);
+  });
+});
diff --git a/web/src/voice/testVoice.ts b/web/src/voice/testVoice.ts
new file mode 100644
index 00000000..54941161
--- /dev/null
+++ b/web/src/voice/testVoice.ts
@@ -0,0 +1,65 @@
+import { act } from '@testing-library/react';
+import { vi } from 'vitest';
+
+// 测试里的假麦克风、假连接：jsdom 两样都没有。只有测试用
+export const io = {
+  sockets: [] as FakeSocket[],
+  mics: [] as { stop: () => void; on: boolean }[],
+  allow: () => {}, // 用户点了「允许」
+  deny: (_name: string) => {}, // 用户点了「不允许」，或者没有麦克风
+  hear: (_samples: number) => {}, // 麦克风收到这么多个采样
+  asked: 0, // 要过几次麦克风
+};
+
+export class FakeSocket {
+  static OPEN = 1;
+  readyState = 0;
+  binaryType = '';
+  sent: (string | number)[] = []; // 文本帧原样，音频帧记字节数
+  onopen?: () => void;
+  onmessage?: (e: { data: string }) => void;
+  onclose?: () => void;
+  constructor(public url: string) { io.sockets.push(this); }
+  send(data: string | ArrayBuffer | ArrayBufferView) {
+    if (this.readyState !== 1) throw new Error('还没连上');
+    this.sent.push(typeof data === 'string' ? (JSON.parse(data) as { type: string }).type : data.byteLength);
+  }
+  close() { this.readyState = 3; }
+  // 下面是服务端做的事
+  open() { this.readyState = 1; this.onopen?.(); }
+  say(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
+  drop() { this.readyState = 3; this.onclose?.(); }
+}
+export const socket = () => io.sockets[io.sockets.length - 1];
+
+export function fakeVoice() {
+  Object.assign(io, { sockets: [], mics: [], asked: 0 });
+  class FakeContext {
+    audioWorklet = { addModule: async () => {} };
+    createMediaStreamSource = () => ({ connect: () => {} });
+    resume = async () => {};
+    close = async () => {};
+  }
+  class FakeNode {
+    port = { onmessage: null as ((e: { data: ArrayBuffer }) => void) | null };
+    constructor() { io.hear = (samples) => this.port.onmessage?.({ data: new Int16Array(samples).buffer }); }
+  }
+  vi.stubGlobal('AudioContext', FakeContext);
+  vi.stubGlobal('AudioWorkletNode', FakeNode);
+  vi.stubGlobal('WebSocket', FakeSocket);
+  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
+    getUserMedia: () => new Promise((resolve, reject) => {
+      io.asked++;
+      io.allow = () => {
+        const mic = { on: true, stop() { this.on = false; } };
+        io.mics.push(mic);
+        resolve({ getTracks: () => [mic] });
+      };
+      io.deny = (name) => reject(new DOMException('', name));
+    }),
+  } });
+}
+export const noVoice = () => { delete (navigator as { mediaDevices?: unknown }).mediaDevices; };
+
+// 等一轮异步的事做完
+export const settle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/voice`

预期：这几个文件整个跑不起来，因为要测的模块还不存在：`src/voice/recorder.test.ts`、`src/voice/speech.test.ts`。

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/voice/pcm.worklet.js b/web/src/voice/pcm.worklet.js
new file mode 100644
index 00000000..9a93ce11
--- /dev/null
+++ b/web/src/voice/pcm.worklet.js
@@ -0,0 +1,11 @@
+// 在声音线程里跑：每段采样（-1 到 1 的小数）转成 16 位整数交给页面。单独一个文件：网页的安全头不许内联脚本
+registerProcessor('pcm', class extends AudioWorkletProcessor {
+  process([[samples]]) {
+    if (samples) {
+      const out = new Int16Array(samples.length);
+      for (let i = 0; i < samples.length; i++) out[i] = Math.max(-1, Math.min(1, samples[i])) * 0x7fff;
+      this.port.postMessage(out.buffer, [out.buffer]);
+    }
+    return true;
+  }
+});
diff --git a/web/src/voice/recorder.ts b/web/src/voice/recorder.ts
new file mode 100644
index 00000000..6592c0b0
--- /dev/null
+++ b/web/src/voice/recorder.ts
@@ -0,0 +1,55 @@
+import worklet from './pcm.worklet.js?url&no-inline'; // 不能并进脚本里：网页的安全头不许 data: 脚本
+
+// 麦克风：给出 16 kHz、16 位、单声道的声音，每 100 毫秒一块，和手机一样
+const RATE = 16_000;
+const CHUNK = RATE / 10 * 2;
+type Chunk = Uint8Array<ArrayBuffer>;
+
+// 攒成一样大的块；rest 交出最后的零头
+export function chunker(emit: (chunk: Chunk) => void) {
+  let pending: Chunk = new Uint8Array(0);
+  return {
+    add(data: ArrayBuffer) {
+      const all = new Uint8Array(pending.length + data.byteLength);
+      all.set(pending);
+      all.set(new Uint8Array(data), pending.length);
+      let from = 0;
+      for (; all.length - from >= CHUNK; from += CHUNK) emit(all.slice(from, from + CHUNK));
+      pending = all.slice(from);
+    },
+    rest() {
+      if (pending.length) emit(pending);
+      pending = new Uint8Array(0);
+    },
+  };
+}
+
+export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined';
+
+// 要在点击里同步调用：Safari 只在点击里允许启动声音。started 在真的开始录时完成，录不了就失败。
+// stop 什么时候都能调；还在问能不能用麦克风时就停的，之后点了「允许」也马上关掉
+export function record(emit: (chunk: Chunk) => void) {
+  let on = true, context: AudioContext | undefined, stream: MediaStream | undefined;
+  const chunks = chunker(emit);
+  const release = () => stream?.getTracks().forEach((track) => track.stop());
+  const start = async () => {
+    context = new AudioContext({ sampleRate: RATE }); // 麦克风多半是 48 kHz，浏览器自己换算
+    void context.resume();
+    const asked = navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { stream = s; if (!on) release(); return s; });
+    const [source] = await Promise.all([asked, context.audioWorklet.addModule(worklet)]);
+    if (!on) return;
+    const node = new AudioWorkletNode(context, 'pcm', { channelCount: 1, channelCountMode: 'explicit' });
+    node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => { if (on) chunks.add(e.data); };
+    context.createMediaStreamSource(source).connect(node);
+  };
+  return {
+    started: start(),
+    stop() {
+      if (!on) return;
+      on = false;
+      chunks.rest();
+      release();
+      void context?.close().catch(() => {});
+    },
+  };
+}
diff --git a/web/src/voice/speech.ts b/web/src/voice/speech.ts
new file mode 100644
index 00000000..eb110f0f
--- /dev/null
+++ b/web/src/voice/speech.ts
@@ -0,0 +1,125 @@
+import { api, testMode } from '../api';
+import { record } from './recorder';
+
+// 一次说话的全过程，不管界面。规则和手机 voice_input_controller.dart 一样，多两条：
+// 说到一半出错，已经识别的文字留下；浏览器不说为什么连不上，所以连不上就先发一个普通请求（登录过期会续期，续不了去登录页）再连一次
+export type Phase = 'asking' | 'recording' | 'finishing'; // 在等麦克风；在录；说完了，等最后的文字
+export type Trouble = 'permission' | 'noMic' | 'busy' | 'noSound' | 'unavailable' | 'empty' | 'limit';
+type Events = {
+  phase: (phase: Phase) => void;
+  text: (text: string) => void; // 到现在为止识别出来的
+  end: (text: string, trouble?: Trouble) => void; // 一次说话恰好一次。text 是要留下的文字
+};
+type FromServer = { type: 'ready' } | { type: 'partial' | 'final'; segment: number; text: string }
+  | { type: 'done'; text: string; reason: string } | { type: 'error'; code: string };
+
+const LIMIT = 60_000, WAIT_RESULT = 3_000, WAIT_CONNECT = 10_000;
+const TROUBLES: Record<string, Trouble> = { busy: 'busy', idle_timeout: 'noSound', NotAllowedError: 'permission', NotFoundError: 'noMic' };
+
+export type Speech = ReturnType<typeof speak>;
+export function speak(on: Events) {
+  let phase: Phase = 'asking', over = false, ready = false, renewed = false, hitLimit = false;
+  let socket: WebSocket | undefined;
+  let limit: ReturnType<typeof setTimeout>, wait: ReturnType<typeof setTimeout>;
+  const early: Uint8Array<ArrayBuffer>[] = []; // 还没连上时录到的，连上再补发
+  const segments: string[] = []; // 每一段最新的文字
+  const settled = new Set<number>(); // 定稿的段不再变
+  const text = () => segments.join('');
+
+  const end = (keep: string, trouble?: Trouble) => {
+    if (over) return;
+    over = true;
+    clearTimeout(limit);
+    clearTimeout(wait);
+    window.removeEventListener('offline', lost);
+    mic.stop();
+    socket?.close();
+    on.end(keep, trouble);
+  };
+  const lost = () => end(text(), 'unavailable');
+  const settle = () => { // 以已经收到的为准
+    if (!ready) lost(); // 一直没连上，不能说成没听清
+    else end(text(), !text() ? 'empty' : hitLimit ? 'limit' : undefined);
+  };
+  const giveUp = (after: number) => {
+    clearTimeout(wait);
+    wait = setTimeout(settle, after);
+  };
+  const askResult = () => {
+    socket!.send('{"type":"stop"}');
+    giveUp(WAIT_RESULT);
+  };
+  const receive = (m: FromServer) => {
+    if (m.type === 'ready') {
+      ready = true;
+      clearTimeout(wait);
+      early.splice(0).forEach((chunk) => socket!.send(chunk));
+      if (phase === 'finishing') askResult();
+    } else if (m.type === 'partial' || m.type === 'final') {
+      if (settled.has(m.segment)) return;
+      if (m.type === 'final') settled.add(m.segment);
+      segments[m.segment] = m.text;
+      on.text(text());
+    } else if (m.type === 'done') {
+      segments.splice(0, Infinity, m.text);
+      hitLimit ||= m.reason === 'max_duration';
+      settle();
+    } else if (m.type === 'error') end(text(), TROUBLES[m.code] ?? 'unavailable');
+  };
+  const connect = () => {
+    const ws = socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/voice/transcribe${testMode.on() ? '?test=1' : ''}`);
+    let opened = false;
+    ws.onopen = () => {
+      opened = true;
+      ws.send('{"type":"start"}');
+    };
+    ws.onmessage = (e: MessageEvent<string>) => { if (!over) receive(JSON.parse(e.data) as FromServer); };
+    ws.onclose = async () => {
+      if (over) return;
+      if (opened && phase === 'finishing') return settle();
+      if (opened || renewed) return lost();
+      renewed = true;
+      const ok = await api('/users/me').then(() => true, () => false);
+      if (over) return;
+      if (ok) connect();
+      else lost();
+    };
+  };
+  const finish = () => {
+    if (phase === 'asking') return end(''); // 还没开始录
+    if (over || phase === 'finishing') return;
+    phase = 'finishing';
+    clearTimeout(limit);
+    mic.stop(); // 最后的零头在这里交出来
+    on.phase(phase);
+    if (ready) askResult();
+    else giveUp(WAIT_CONNECT);
+  };
+
+  // 断网时浏览器要很久才发现连接没了，听系统的通知
+  window.addEventListener('offline', lost);
+  const mic = record((chunk) => {
+    if (over) return;
+    if (ready) socket!.send(chunk);
+    else early.push(chunk);
+  });
+  mic.started.then(() => {
+    if (over) return;
+    if (document.visibilityState !== 'visible') return end(''); // 人已经切走了
+    phase = 'recording';
+    on.phase(phase);
+    limit = setTimeout(() => { hitLimit = true; finish(); }, LIMIT);
+    giveUp(WAIT_CONNECT);
+    connect(); // 拿到麦克风才连：第一次要等用户点「允许」，先连的话服务端等不到声音就断了
+  }, (e: Error) => end('', TROUBLES[e.name] ?? 'unavailable'));
+
+  return {
+    finish,
+    cancel() {
+      if (ready && !over) socket!.send('{"type":"cancel"}');
+      end('');
+    },
+    hidden: () => { if (phase !== 'asking') finish(); }, // 切到别的标签页就是说完了；还在问能不能用麦克风的，回来接着
+    leave: () => end(text()), // 离开这一页：马上停，识别出来的留下
+  };
+}
diff --git a/web/vite.config.ts b/web/vite.config.ts
index 76fa0330..36a4c92c 100644
--- a/web/vite.config.ts
+++ b/web/vite.config.ts
@@ -4,6 +4,6 @@ import react from '@vitejs/plugin-react';
 
 export default defineConfig({
   plugins: [react()],
-  server: { proxy: { '/api': 'http://localhost:3000' } },
+  server: { proxy: { '/api': { target: 'http://localhost:3000', ws: true } } },
   test: { environment: 'jsdom' },
 });
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：846 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页说话的底层：录音、连接、补发、续期和各种失败"
```

### Task 3：网页：聊天框的麦克风（tasks.md 2.3）

**文件：**
- 新建：`web/src/chat/draft.ts`
- 新建：`web/src/voice.test.tsx`
- 新建：`web/src/voice/useSpeech.ts`
- 修改：`web/src/chat/Chat.tsx`
- 修改：`web/src/chat/Composer.tsx`
- 修改：`web/src/chat/InlineChat.tsx`
- 修改：`web/src/chat/store.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/theme.css`

**接口：**
- 用到：Task 2 的 `speak`、`canRecord`。
- 产出：`chat/draft.ts` 的 `Draft`、`DraftState`、`NOTHING`；`useSpeech(draftState, warn)`（返回 `{ phase, seconds, toggle, cancel }`）；`send(content, context?, spoken?)`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/voice.test.tsx b/web/src/voice.test.tsx
new file mode 100644
index 00000000..b865150c
--- /dev/null
+++ b/web/src/voice.test.tsx
@@ -0,0 +1,262 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
+import { useEffect } from 'react';
+import { NavigateFunction, Route, Routes, useNavigate } from 'react-router-dom';
+import { ChatProvider } from './chat/store';
+import { setLang } from './i18n';
+import { Home } from './pages/Home';
+import { TaskPage } from './pages/TaskPage';
+import { MemoryRouter } from './testRouter';
+import { resetSession, signIn } from './testSession';
+import { User } from './types';
+import { fakeVoice, io, noVoice, settle, socket } from './voice/testVoice';
+
+// 聊天框里说话。麦克风和连接都是假的
+const json = (body: unknown) => new Response(JSON.stringify(body));
+const task = { id: '5', level: 4, title: '牙医', description: '洗牙', periodStart: '2026-12-24', periodEnd: '2026-12-24', startTime: '15:00:00', endTime: null, status: 1, ancestors: [] };
+const fetchMock = vi.fn();
+let balance: number, wide: boolean, touch: boolean, account = 0, go: NavigateFunction;
+let answer: (reply?: string) => Promise<void>; // 秘书回了什么；不给就是出错
+const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST').map((c) => JSON.parse(c[1].body));
+
+beforeEach(() => {
+  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
+  vi.setSystemTime(new Date(2026, 11, 24, 9));
+  [balance, wide, touch] = [10, true, false];
+  localStorage.clear();
+  setLang('zh', false);
+  resetSession();
+  signIn();
+  fakeVoice();
+  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('hover') ? touch : wide, addEventListener() {}, removeEventListener() {} }));
+  fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
+    if (init.method === 'POST') return new Response(new ReadableStream({ start(c) {
+      const push = (e: object) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`));
+      answer = async (reply) => {
+        await act(async () => { if (reply) { push({ type: 'text', content: reply }); push({ type: 'done' }); } else push({ type: 'error', message: '回复失败了' }); c.close(); });
+        await settle();
+      };
+    } }));
+    if (url.startsWith('/api/billing')) return json({ balance });
+    if (url.startsWith('/api/tasks/5')) return json(task);
+    return json(url.includes('/tasks') ? { tasks: [], marks: {} } : []);
+  });
+  vi.stubGlobal('fetch', fetchMock);
+});
+afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); noVoice(); });
+
+const Probe = () => { const navigate = useNavigate(); useEffect(() => { go = navigate; }, [navigate]); return null; };
+const show = async (at = '/') => {
+  const me = { id: `v${++account}`, assistantName: '小白', morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00' } as User;
+  render(
+    <MemoryRouter initialEntries={[at]}>
+      <ChatProvider>
+        <Routes><Route path="/" element={<Home user={me} />} /><Route path="/task/:id" element={<TaskPage user={me} />} /><Route path="*" element={<p>别处</p>} /></Routes>
+        <Probe />
+      </ChatProvider>
+    </MemoryRouter>,
+  );
+  await settle();
+};
+const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
+const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
+const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
+const query = (name: string) => screen.queryByRole('button', { name });
+const tap = async (name: string) => { await later(600); await act(async () => { fireEvent.click(button(name)); }); await settle(); };
+const type = (value: string) => fireEvent.change(input(), { target: { value } });
+const text = () => document.body.textContent!;
+const allow = async () => { io.allow(); await settle(); };
+const server = (message: object) => act(async () => socket().say(message));
+// 点麦克风、允许、连上，开始说
+const speak = async () => {
+  await tap('语音输入');
+  await allow();
+  await act(async () => socket().open());
+  await server({ type: 'ready' });
+};
+const heard = (said: string) => server({ type: 'partial', segment: 0, text: said });
+const done = (said: string) => server({ type: 'done', text: said, reason: 'stop' });
+const tab = (state: string) => act(async () => {
+  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
+  document.dispatchEvent(new Event('visibilitychange'));
+});
+
+describe('点一下开始说，再点一下结束', () => {
+  it('Scenario 边说边出字：接在原有的字后面；这时输入框只读、不能发；说完放进最终的文字，不自动发', async () => {
+    await show();
+    type('帮我');
+    await speak();
+    expect(text()).toContain('正在录音 0 秒');
+    await heard('明天下午');
+    expect([input().value, input().readOnly, button('发送').disabled]).toEqual(['帮我明天下午', true, true]);
+    fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13 });
+    await later(2000);
+    expect(text()).toContain('正在录音 2 秒');
+    await tap('说完了');
+    expect([text().includes('正在整理…'), button('说完了').disabled, io.mics[0].on]).toEqual([true, true, false]);
+    await done('明天下午三点开会。');
+    expect([input().value, input().readOnly, posts(), query('取消')]).toEqual(['帮我明天下午三点开会。', false, [], null]);
+    expect(document.activeElement).toBe(input()); // 接着改，或者直接按回车发
+  });
+  it('Scenario 第一次使用：点了允许直接开始录，秒数从开始录算起', async () => {
+    await show();
+    await tap('语音输入');
+    expect(text()).toContain('正在打开麦克风…');
+    await later(8000);
+    await allow();
+    expect(text()).toContain('正在录音 0 秒');
+    expect(io.asked).toBe(1);
+  });
+  it('双击只算一次：开始时双击不会马上又结束，结束时双击不会又开始', async () => {
+    await show();
+    const twice = async (name: string) => { await later(600); for (let i = 0; i < 2; i++) await act(async () => { fireEvent.click(document.querySelector('.mic')!); }); expect(query(name)).toBeNull(); await settle(); };
+    await twice('语音输入');
+    await allow();
+    await act(async () => socket().open());
+    await server({ type: 'ready' });
+    await twice('正在录音');
+    await done('好的。');
+    await settle();
+    expect([input().value, io.asked]).toEqual(['好的。', 1]);
+  });
+  it('点数是 0：麦克风点不了；浏览器不能录音：不显示麦克风', async () => {
+    balance = 0;
+    await show();
+    expect(button('语音输入').disabled).toBe(true);
+    cleanup();
+    noVoice();
+    balance = 10;
+    await show();
+    expect(query('语音输入')).toBeNull();
+  });
+  it('Scenario 任务详情页：说的是这条任务，和打字发一样', async () => {
+    await show('/task/5');
+    await speak();
+    await tap('说完了');
+    await done('推迟一小时。');
+    await tap('发送');
+    expect(posts()).toEqual([{ content: '推迟一小时。', inputType: 2, context: { type: 'task', taskId: '5' } }]);
+  });
+  it('触屏上说完了不弹键盘', async () => {
+    touch = true;
+    await show();
+    await speak();
+    await tap('说完了');
+    await done('好。');
+    expect(document.activeElement).not.toBe(input());
+  });
+});
+
+describe('标成语音输入', () => {
+  const kinds = () => posts().map((p) => [p.content, p.inputType]);
+  const say = async (said: string) => { await speak(); await tap('说完了'); await done(said); };
+  it('Scenario 改几个字再发：标成语音；下一条打字的不是', async () => {
+    await show();
+    await say('明天三点开会');
+    type('明天四点开会');
+    await tap('发送');
+    await answer('好的');
+    type('谢谢');
+    await tap('发送');
+    expect(kinds()).toEqual([['明天四点开会', 2], ['谢谢', 1]]);
+  });
+  it('清空了重新打字：不算；说了又取消：不算；原来有说过的、再说一次取消：还算', async () => {
+    await show();
+    await say('说错了');
+    type('');
+    type('打字的');
+    await tap('发送');
+    await answer('好的');
+    type('也是打字的');
+    await speak();
+    await heard('没用的');
+    await tap('取消');
+    await tap('发送');
+    await answer('好的');
+    await say('说过的');
+    await speak();
+    await tap('取消');
+    await tap('发送');
+    expect(kinds()).toEqual([['打字的', 1], ['也是打字的', 1], ['说过的', 2]]);
+  });
+});
+
+describe('取消、切走和离开', () => {
+  it('Scenario 取消：回到说之前的样子，不发', async () => {
+    await show();
+    type('帮我');
+    await speak();
+    await heard('明天');
+    await tap('取消');
+    expect([input().value, posts(), io.mics[0].on, text().includes('正在录音')]).toEqual(['帮我', [], false, false]);
+  });
+  it('Scenario 切到别的标签页：麦克风关掉，识别出来的在输入框里', async () => {
+    await show();
+    await speak();
+    await heard('明天下午');
+    await tab('hidden');
+    expect(io.mics[0].on).toBe(false);
+    await done('明天下午三点。');
+    await tab('visible');
+    expect(input().value).toBe('明天下午三点。');
+  });
+  it('Scenario 说到一半去了设置页：离开时就关掉麦克风，回来识别出来的还在，也还算语音', async () => {
+    await show();
+    await speak();
+    await heard('明天下午');
+    await act(async () => { await go('/settings'); });
+    expect([text(), io.mics[0].on]).toEqual(['别处', false]);
+    await act(async () => { await go(-1); });
+    await settle();
+    expect(input().value).toBe('明天下午');
+    await tap('发送');
+    expect(posts()[0].inputType).toBe(2);
+  });
+  it('手机宽度：在「聊天」里说到一半点「日历」，文字还在那边的输入框里', async () => {
+    wide = false;
+    await show();
+    await speak();
+    await heard('明天下午');
+    await tap('日历');
+    expect([input().value, io.mics[0].on, text().includes('正在录音')]).toEqual(['明天下午', false, false]);
+  });
+});
+
+describe('语音用不了时说明原因', () => {
+  it.each([
+    ['Scenario 不允许使用麦克风', async () => io.deny('NotAllowedError'), '需要麦克风权限才能语音输入，请在浏览器里允许'],
+    ['没有麦克风', async () => io.deny('NotFoundError'), '没有找到麦克风，接上后再试'],
+  ])('%s：说清楚，输入框不变', async (_, refuse, reason) => {
+    await show();
+    type('帮我');
+    await tap('语音输入');
+    await refuse();
+    await settle();
+    expect([text().includes(reason), input().value, posts()]).toEqual([true, '帮我', []]);
+    type('帮我记');
+    expect(text()).not.toContain(reason); // 接着打字就收起来
+  });
+  it.each([
+    ['Scenario 手机正在说话', { type: 'error', code: 'busy' }, '语音服务繁忙，请稍后再试或改用键盘输入'], ['没送出声音', { type: 'error', code: 'idle_timeout' }, '没听到声音，请再说一次'],
+    ['识别出错', { type: 'error', code: 'unavailable' }, '语音识别暂时不可用，请改用键盘输入'], ['没听清', { type: 'done', text: '', reason: 'stop' }, '没听清，请再说一次'],
+    ['到 60 秒', { type: 'done', text: '说了很久', reason: 'max_duration' }, '已达到 60 秒上限'],
+  ])('%s', async (_, message, reason) => {
+    await show();
+    await speak();
+    await server(message);
+    expect(text()).toContain(reason);
+    await tap('语音输入');
+    expect(text()).not.toContain(reason); // 再点一次就收起来
+  });
+  it('Scenario 说到一半断网：识别出的留在输入框里，说明用不了；界面是英文就用英文说', async () => {
+    setLang('en', false);
+    await show();
+    await tap('Voice input');
+    await allow();
+    await act(async () => socket().open());
+    await server({ type: 'ready' });
+    await heard('明天下午');
+    await act(async () => { window.dispatchEvent(new Event('offline')); });
+    expect([input().value, text().includes('Voice recognition is temporarily unavailable. Use the keyboard instead.')]).toEqual(['明天下午', true]);
+  });
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/voice.test.tsx`

预期：20 条失败，都因为还没有这个功能：

- Scenario 不允许使用麦克风：说清楚，输入框不变
- Scenario 任务详情页：说的是这条任务，和打字发一样
- Scenario 切到别的标签页：麦克风关掉，识别出来的在输入框里
- Scenario 取消：回到说之前的样子，不发
- Scenario 手机正在说话
- Scenario 改几个字再发：标成语音；下一条打字的不是
- Scenario 第一次使用：点了允许直接开始录，秒数从开始录算起
- Scenario 说到一半去了设置页：离开时就关掉麦克风，回来识别出来的还在，也还算语音
- Scenario 说到一半断网：识别出的留在输入框里，说明用不了；界面是英文就用英文说
- Scenario 边说边出字：接在原有的字后面；这时输入框只读、不能发；说完放进最终的文字，不自动发
- 到 60 秒
- 双击只算一次：开始时双击不会马上又结束，结束时双击不会又开始
- 手机宽度：在「聊天」里说到一半点「日历」，文字还在那边的输入框里
- 没听清
- 没有麦克风：说清楚，输入框不变
- 没送出声音
- 清空了重新打字：不算；说了又取消：不算；原来有说过的、再说一次取消：还算
- 点数是 0：麦克风点不了；浏览器不能录音：不显示麦克风
- 触屏上说完了不弹键盘
- 识别出错

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/chat/Chat.tsx b/web/src/chat/Chat.tsx
index 78369a95..ebfd80ce 100644
--- a/web/src/chat/Chat.tsx
+++ b/web/src/chat/Chat.tsx
@@ -5,7 +5,8 @@ import { CopyButton } from '../copy';
 import { t } from '../i18n';
 import { PluginCard } from '../plugins/PluginCard';
 import { Context, Message, User } from '../types';
-import { Composer, Draft } from './Composer';
+import { Composer } from './Composer';
+import { DraftState, NOTHING } from './draft';
 import { useChat } from './store';
 import { messageTime } from './time';
 
@@ -45,9 +46,9 @@ const HEAD = 80; // 每日卡片至少露出这么高，看得到插件名和标
 const newest = (el: HTMLElement, card: HTMLElement | null, above: HTMLElement | null) =>
   card ? Math.max(above?.offsetTop ?? 0, card.offsetTop + HEAD - el.clientHeight) : el.scrollHeight;
 
-type Props = { context?: Context; hint: string; draft?: Draft; user?: User; home?: boolean; taps?: number };
+type Props = { context?: Context; hint: string; draft?: DraftState; user?: User; home?: boolean; taps?: number };
 export function Chat({ context, hint, draft, ...rest }: Props) {
-  const own = useState('');
+  const own = useState(NOTHING);
   return (
     <div className="main">
       <Messages {...rest} />
diff --git a/web/src/chat/Composer.tsx b/web/src/chat/Composer.tsx
index e8c391c2..dca3640e 100644
--- a/web/src/chat/Composer.tsx
+++ b/web/src/chat/Composer.tsx
@@ -1,11 +1,12 @@
-import { MouseEvent, useState } from 'react';
-import { t } from '../i18n';
+import { MouseEvent, useLayoutEffect, useRef, useState } from 'react';
+import { Key, t } from '../i18n';
 import { shouldSend } from '../shouldSend';
 import { Context } from '../types';
+import { canRecord } from '../voice/recorder';
+import { useSpeech } from '../voice/useSpeech';
+import { DraftState, NOTHING } from './draft';
 import { useChat } from './store';
 
-export type Draft = [string, (value: string) => void];
-
 // 按下按钮时不让它抢走光标：手机键盘不收起来，发完接着打
 // oxlint-disable-next-line react/only-export-components
 export const keepFocus = (e: MouseEvent) => e.preventDefault();
@@ -13,25 +14,52 @@ export const keepFocus = (e: MouseEvent) => e.preventDefault();
 // 只有触屏的设备，键盘按不出 Shift 加回车：回车就是换行，点「发送」才发
 const touchOnly = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
 
-export function Composer({ context, hint, draft: [draft, setDraft] }: { context?: Context; hint: string; draft: Draft }) {
+export function Composer({ context, hint, draft: state }: { context?: Context; hint: string; draft: DraftState }) {
   const { send, streaming, noCredits } = useChat();
-  const [warning, setWarning] = useState('');
+  const [draft, setDraft] = state;
+  const [warning, setWarning] = useState<Key>();
+  const { phase, seconds, toggle, cancel } = useSpeech(state, setWarning);
+  const box = useRef<HTMLTextAreaElement>(null);
+  // 识别出来的字是程序写进去的，框不会自己滚：一直看得到最后一行，说完的那次也算
+  const speaking = useRef(false);
+  useLayoutEffect(() => {
+    if (phase || speaking.current) box.current!.scrollTop = box.current!.scrollHeight;
+    speaking.current = phase !== null;
+  }, [phase, draft.text]);
   const submit = () => {
-    const text = draft.trim();
-    if (!text || streaming || noCredits) return;
-    if (text.length > 500) return setWarning(t('tooLong'));
-    setDraft('');
-    setWarning('');
-    void send(text, context);
+    const text = draft.text.trim();
+    if (!text || streaming || noCredits || phase) return;
+    if (text.length > 500) return setWarning('tooLong');
+    setDraft(NOTHING);
+    setWarning(undefined);
+    void send(text, context, draft.spoken);
   };
+  const mic = t(phase ? 'voiceFinish' : 'voiceStart');
   return (
     <>
-      {warning && <div className="banner">{warning}</div>}
+      {warning && <div className="banner" role="status">{t(warning)}</div>}
+      {phase && (
+        <div className="row between recording">
+          <span>{phase === 'asking' ? t('voiceAsking') : phase === 'finishing' ? t('voiceStatusProcessing') : <><i />{t('voiceRecording', { seconds })}</>}</span>
+          <button type="button" className="link" onMouseDown={keepFocus} onClick={cancel}>{t('cancel')}</button>
+        </div>
+      )}
       <div className="composer">
+        {canRecord() && (
+          <button type="button" className={phase ? 'mic on' : 'mic'} aria-label={mic} title={mic} disabled={phase === 'finishing' || (noCredits && !phase)}
+            onMouseDown={keepFocus} onClick={() => {
+              toggle();
+              if (phase && !touchOnly()) box.current!.focus(); // 说完了，用键盘的接着改，或者直接按回车发
+            }}>
+            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
+              {phase ? <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" /> : <path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />}
+            </svg>
+          </button>
+        )}
         {/* data-text 垫在输入框下面，把它撑到和内容一样高 */}
-        <div className="grower" data-text={draft}>
-          <textarea rows={1} aria-label={hint} value={draft} disabled={noCredits} placeholder={noCredits ? t('noCreditsHint') : hint}
-            onChange={(e) => { setDraft(e.target.value); setWarning(''); }}
+        <div className="grower" data-text={draft.text}>
+          <textarea ref={box} rows={1} aria-label={hint} value={draft.text} disabled={noCredits} readOnly={phase !== null} placeholder={noCredits ? t('noCreditsHint') : hint}
+            onChange={(e) => { setDraft({ text: e.target.value, spoken: draft.spoken && e.target.value !== '' }); setWarning(undefined); }}
             onKeyDown={(e) => {
               const enter = { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode };
               if (!shouldSend(enter) || touchOnly()) return;
@@ -39,7 +67,7 @@ export function Composer({ context, hint, draft: [draft, setDraft] }: { context?
               submit();
             }} />
         </div>
-        <button className="primary" disabled={streaming || noCredits} onMouseDown={keepFocus} onClick={submit}>{t('send')}</button>
+        <button className="primary" disabled={streaming || noCredits || phase !== null} onMouseDown={keepFocus} onClick={submit}>{t('send')}</button>
       </div>
     </>
   );
diff --git a/web/src/chat/InlineChat.tsx b/web/src/chat/InlineChat.tsx
index 1156b7dc..7b832ec6 100644
--- a/web/src/chat/InlineChat.tsx
+++ b/web/src/chat/InlineChat.tsx
@@ -2,12 +2,13 @@ import { useEffect, useRef, useState } from 'react';
 import { t } from '../i18n';
 import { Context, User } from '../types';
 import { Messages } from './Chat';
-import { Composer, Draft, keepFocus } from './Composer';
+import { Composer, keepFocus } from './Composer';
+import { DraftState } from './draft';
 import { useChat } from './store';
 
 // 手机宽度「日历」标签底部的聊天框：平时只有输入框，发出一句就在上面展开，占内容区的一半，可以收起。
 // 展开后是和「聊天」标签同一段对话、同一份草稿。收着时算看不到聊天，每日卡片等展开或者切过去再放出来
-export function InlineChat({ context, hint, draft, user }: { context: Context; hint: string; draft: Draft; user: User }) {
+export function InlineChat({ context, hint, draft, user }: { context: Context; hint: string; draft: DraftState; user: User }) {
   const { streaming, noCredits } = useChat();
   const [open, setOpen] = useState(false);
   const was = useRef(streaming);
diff --git a/web/src/chat/draft.ts b/web/src/chat/draft.ts
new file mode 100644
index 00000000..325e46c6
--- /dev/null
+++ b/web/src/chat/draft.ts
@@ -0,0 +1,4 @@
+// 输入框里的内容。spoken：里面有说出来的，发出去时标成语音输入；改过几个字也算，清空就不算了
+export type Draft = { text: string; spoken: boolean };
+export type DraftState = [Draft, (draft: Draft) => void];
+export const NOTHING: Draft = { text: '', spoken: false };
diff --git a/web/src/chat/store.tsx b/web/src/chat/store.tsx
index f0206019..549eba53 100644
--- a/web/src/chat/store.tsx
+++ b/web/src/chat/store.tsx
@@ -6,6 +6,7 @@ import { markShown, shownToday } from '../plugins/daily';
 import { PluginCardRecord } from '../plugins/types';
 import { Context, Message, Task, User } from '../types';
 import { useMounted } from '../useMounted';
+import { Draft, NOTHING } from './draft';
 import { pickGreeting } from './greeting';
 import { isLocal, mergeLatest } from './merge';
 import { readSse } from './sse';
@@ -27,7 +28,7 @@ function useChatState(reset: () => void) {
   const [loadError, setLoadError] = useState(''); // 记录为什么没取到，取到就清掉
   const [noCredits, setNoCredits] = useState(false);
   const [replies, setReplies] = useState(0); // 回复结束、人回来都加一：任务可能变了
-  const draft = useState(''); // 主页输入框：去别的页面再回来还在
+  const draft = useState<Draft>(NOTHING); // 主页输入框：去别的页面再回来还在
   const list = useRef<Message[]>([]); // 与 messages 同步更新，异步回调里读到的总是最新的
   const loaded = useRef(false);
   const asked = useRef(0); // 第几次取最新记录
@@ -188,7 +189,7 @@ function useChatState(reset: () => void) {
     }
   }, [hasMore, update]);
 
-  const send = useCallback(async (content: string, context?: Context) => {
+  const send = useCallback(async (content: string, context?: Context, spoken = false) => {
     if (busy.current) return;
     busy.current = true;
     const turn = ++sent.current;
@@ -203,7 +204,7 @@ function useChatState(reset: () => void) {
     let failed = false;
     let reset = false; // 秘书执行了清空测试数据
     try {
-      const res = await authFetch('/chat/messages', { method: 'POST', body: JSON.stringify({ content, inputType: 1, context }) });
+      const res = await authFetch('/chat/messages', { method: 'POST', body: JSON.stringify({ content, inputType: spoken ? 2 : 1, context }) });
       await readSse(res.body!, (e) => {
         if (e.type === 'text') { text += e.content; setPartial(text); setStatus(''); }
         else if (e.type === 'status') setStatus(e.message);
@@ -229,7 +230,7 @@ function useChatState(reset: () => void) {
       loaded.current = false;
       update([]);
       setHasMore(false);
-      draft[1]('');
+      draft[1](NOTHING);
       onReset();
     }
     if (!mounted.current) return; // 账户换掉了：别再替原来的聊天去取新账户的
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 88f381a9..23080dba 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -74,8 +74,12 @@ const zh = {
   reviewPostponedTitle: '延期最多的', reviewPostponedLine: '原定 {date} · 延期 {count} 次',
   reviewPostponedLineDone: '原定 {date} · 延期 {count} 次 · 已打勾', reviewEmpty: '这个月没有可以复盘的任务',
   reviewEmptyHint: '过了原定日子的任务，或者打了勾的任务，才会算进来',
+  voiceStatusProcessing: '正在整理…', voiceErrorBusy: '语音服务繁忙，请稍后再试或改用键盘输入', voiceErrorNoSound: '没听到声音，请再说一次',
+  voiceErrorUnavailable: '语音识别暂时不可用，请改用键盘输入', voiceErrorEmpty: '没听清，请再说一次', voiceErrorLimit: '已达到 60 秒上限',
   ...builderZh,
   // 只有网页才有的说明
+  voiceStart: '语音输入', voiceFinish: '说完了', voiceAsking: '正在打开麦克风…', voiceRecording: '正在录音 {seconds} 秒',
+  voiceNotAllowed: '需要麦克风权限才能语音输入，请在浏览器里允许', voiceNoMic: '没有找到麦克风，接上后再试',
   pluginBuilderRemindOnPhone: '到点是手机上的 App 响，网页不响。保存以后，手机下次打开 App 就排上',
   pluginBuilderOpenOnWeb: '点主页右上角的"插件"，再点"{name}"', leaveTitle: '还没保存，要离开吗？', leaveBody: '离开以后，填过的内容不会留着。', leaveStay: '留下', leaveGo: '离开',
   pluginStopsLater: '手机下次打开 App 以后才不再响', deleteExpired: '登录已失效，账户还没有注销。重新登录后再注销一次。', goToLogin: '去登录',
@@ -171,7 +175,12 @@ const en: Record<Key, string> = {
   reviewPostponedLine: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}}',
   reviewPostponedLineDone: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}} · checked off',
   reviewEmpty: 'Nothing to review this month', reviewEmptyHint: 'Tasks count once their day has passed or once you check them off',
+  voiceStatusProcessing: 'Processing…', voiceErrorBusy: 'Voice service is busy. Try again later or use the keyboard.',
+  voiceErrorNoSound: 'Nothing heard. Please try again.', voiceErrorUnavailable: 'Voice recognition is temporarily unavailable. Use the keyboard instead.',
+  voiceErrorEmpty: "Couldn't catch that. Please try again.", voiceErrorLimit: '60-second limit reached',
   ...builderEn,
+  voiceStart: 'Voice input', voiceFinish: 'Finish speaking', voiceAsking: 'Turning on the microphone…', voiceRecording: 'Recording {seconds}s',
+  voiceNotAllowed: 'Microphone access is required for voice input. Please allow it in your browser.', voiceNoMic: 'No microphone found. Connect one and try again.',
   pluginBuilderRemindOnPhone: "The app on your phone rings at that time; the web doesn't. After you save, it's set the next time you open the app",
   pluginBuilderOpenOnWeb: 'Tap "Plugins" at the top right of the home page, then "{name}"', leaveTitle: 'Leave without saving?', leaveBody: "What you've filled in won't be kept.", leaveStay: 'Stay', leaveGo: 'Leave',
   pluginStopsLater: 'Your phone stops reminding you the next time you open the app',
diff --git a/web/src/theme.css b/web/src/theme.css
index 865246d2..57198965 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -30,6 +30,10 @@ select{font:inherit;color:var(--text2);background:var(--background);border:0;cur
 .me .bubble{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
 .taskline{display:flex;gap:8px;background:var(--subtle);border-left:3px solid var(--primary);border-radius:8px;padding:6px 10px;margin:2px 0}
 .composer{display:flex;align-items:flex-end;gap:8px;padding:12px;border-top:1px solid var(--border)}.composer button{flex:none}
+/* 说话：麦克风、录音中的一行 */
+.mic{display:grid;place-items:center;width:44px;height:44px;margin:2px 0;padding:0;border-radius:50%}.mic.on{background:var(--primary);color:var(--on-primary)}
+.recording{padding:8px 16px 0;color:var(--text2);font-size:13px}.recording i{display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:50%;background:var(--danger)}
+.composer textarea[readonly]{opacity:1} /* 边说边出的字要看得清 */
 /* 输入框和垫着的那一份放在同一格里，一样的字、一样的内边距和边框、一样的折行：内容多高就多高，最多 4 行，再多在框里滚 */
 .grower{flex:1;min-width:0;display:grid;max-height:116px}.grower>*,.grower::after{grid-area:1/1;min-width:0}
 .grower textarea{resize:none;border-radius:20px;max-height:116px;scrollbar-width:none} /* 滚动条占了宽度，折行就和垫着的那一份对不上 */
diff --git a/web/src/voice/useSpeech.ts b/web/src/voice/useSpeech.ts
new file mode 100644
index 00000000..6475b731
--- /dev/null
+++ b/web/src/voice/useSpeech.ts
@@ -0,0 +1,58 @@
+import { useEffect, useRef, useState } from 'react';
+import { DraftState } from '../chat/draft';
+import { Key } from '../i18n';
+import { Phase, speak, Speech, Trouble } from './speech';
+
+const TROUBLES: Record<Trouble, Key> = {
+  permission: 'voiceNotAllowed', noMic: 'voiceNoMic', busy: 'voiceErrorBusy', noSound: 'voiceErrorNoSound',
+  unavailable: 'voiceErrorUnavailable', empty: 'voiceErrorEmpty', limit: 'voiceErrorLimit',
+};
+const DOUBLE = 500; // 隔这么近的两下是双击，算一下
+
+// 说话：识别出的文字接在输入框原来的内容后面。phase 为空就是没在说；seconds 从真的开始录算起
+export function useSpeech([draft, setDraft]: DraftState, warn: (key?: Key) => void) {
+  const [phase, setPhase] = useState<Phase | null>(null);
+  const [seconds, setSeconds] = useState(0);
+  const speech = useRef<Speech | null>(null);
+  const clicked = useRef(0);
+  const start = () => {
+    const show = (said: string) => setDraft({ text: draft.text + said, spoken: draft.spoken || said !== '' });
+    warn();
+    setPhase('asking');
+    setSeconds(0);
+    speech.current = speak({
+      phase: setPhase,
+      text: show,
+      end(said, trouble) {
+        speech.current = null;
+        setPhase(null);
+        show(said);
+        if (trouble) warn(TROUBLES[trouble]);
+      },
+    });
+  };
+  useEffect(() => {
+    if (phase !== 'recording') return;
+    const tick = setInterval(() => setSeconds((n) => n + 1), 1000);
+    return () => clearInterval(tick);
+  }, [phase]);
+  useEffect(() => {
+    const hide = () => { if (document.visibilityState !== 'visible') speech.current?.hidden(); };
+    document.addEventListener('visibilitychange', hide);
+    return () => {
+      document.removeEventListener('visibilitychange', hide);
+      speech.current?.leave();
+    };
+  }, []);
+  return {
+    phase, seconds,
+    toggle() {
+      const again = Date.now() - clicked.current < DOUBLE;
+      clicked.current = Date.now();
+      if (again) return;
+      if (speech.current) speech.current.finish();
+      else start();
+    },
+    cancel: () => speech.current?.cancel(),
+  };
+}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：866 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页聊天框能说话：点一下开始，再点一下结束"
```

### Task 4：网页：朗读和开关（tasks.md 3.1）

**文件：**
- 新建：`web/src/voice/ReadAloud.tsx`
- 新建：`web/src/voice/aloud.test.ts`
- 新建：`web/src/voice/aloud.ts`
- 修改：`web/src/chat/Chat.tsx`
- 修改：`web/src/chat/Composer.tsx`
- 修改：`web/src/chat/store.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/theme.css`
- 修改：`web/src/voice.test.tsx`
- 修改：`web/src/voice/testVoice.ts`
- 修改：`web/src/voice/useSpeech.ts`

**接口：**
- 用到：Task 3 的 `useSpeech`。
- 产出：`aloud.ts` 的 `canRead`、`isOn`、`turnOn`、`turnOff`、`read`、`stop`、`hush`、`warmUp`；`<ReadAloud />`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/voice.test.tsx b/web/src/voice.test.tsx
index b865150c..3be080f2 100644
--- a/web/src/voice.test.tsx
+++ b/web/src/voice.test.tsx
@@ -9,9 +9,9 @@ import { TaskPage } from './pages/TaskPage';
 import { MemoryRouter } from './testRouter';
 import { resetSession, signIn } from './testSession';
 import { User } from './types';
-import { fakeVoice, io, noVoice, settle, socket } from './voice/testVoice';
+import { fakeSpeaker, fakeVoice, io, noVoice, settle, socket, speaker } from './voice/testVoice';
 
-// 聊天框里说话。麦克风和连接都是假的
+// 聊天框里说话、聊天上方的朗读。麦克风、连接和朗读都是假的
 const json = (body: unknown) => new Response(JSON.stringify(body));
 const task = { id: '5', level: 4, title: '牙医', description: '洗牙', periodStart: '2026-12-24', periodEnd: '2026-12-24', startTime: '15:00:00', endTime: null, status: 1, ancestors: [] };
 const fetchMock = vi.fn();
@@ -28,6 +28,7 @@ beforeEach(() => {
   resetSession();
   signIn();
   fakeVoice();
+  fakeSpeaker();
   vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('hover') ? touch : wide, addEventListener() {}, removeEventListener() {} }));
   fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
     if (init.method === 'POST') return new Response(new ReadableStream({ start(c) {
@@ -260,3 +261,80 @@ describe('语音用不了时说明原因', () => {
     expect([input().value, text().includes('Voice recognition is temporarily unavailable. Use the keyboard instead.')]).toEqual(['明天下午', true]);
   });
 });
+
+describe('朗读回复', () => {
+  const ask = async (reply?: string) => { type('明天有什么安排'); await tap('发送'); await answer(reply); };
+  const said = () => speaker.said.filter(Boolean);
+  const aloud = () => button('朗读').getAttribute('aria-pressed');
+  it('Scenario 默认不出声；打开后读回复；重新打开页面还是打开的；关掉就不读', async () => {
+    await show();
+    await ask('有两件事');
+    expect([aloud(), said()]).toEqual(['false', []]);
+    await tap('朗读');
+    await ask('明天没有安排');
+    expect([aloud(), said()]).toEqual(['true', ['明天没有安排']]);
+    cleanup();
+    await show();
+    expect(aloud()).toBe('true');
+    await tap('朗读');
+    await ask('又一条');
+    expect(said()).toEqual(['明天没有安排']);
+    expect(posts().every((p) => !('voice' in p))).toBe(true);
+  });
+  it('出错的回复不读；用户看不到聊天时到的不读，回来也不补', async () => {
+    await show();
+    await tap('朗读');
+    await ask();
+    type('再问');
+    await tap('发送');
+    await tab('hidden');
+    await answer('后台到的');
+    await tab('visible');
+    expect(said()).toEqual([]);
+  });
+  it('Scenario 读到一半要说话：马上停，录完不接着读；录音时到的回复不读', async () => {
+    await show();
+    await tap('朗读');
+    type('第一句');
+    await tap('发送');
+    const before = speaker.stopped;
+    await speak();
+    expect(speaker.stopped).toBeGreaterThan(before);
+    await answer('录音时到的');
+    await tap('说完了');
+    await done('第二句');
+    expect(said()).toEqual([]);
+    await tap('发送');
+    await answer('这条要读');
+    expect(said()).toEqual(['这条要读']);
+  });
+  it('在别的标签页关掉了：回来时开关跟着变', async () => {
+    await show();
+    await tap('朗读');
+    await tab('hidden');
+    localStorage.removeItem('readAloud');
+    await tab('visible');
+    expect(aloud()).toBe('false');
+  });
+  it('离开聊天、切到别的标签页：停', async () => {
+    await show();
+    await tap('朗读');
+    let before = speaker.stopped;
+    await tab('hidden');
+    expect(speaker.stopped).toBe(before + 1);
+    await tab('visible');
+    before = speaker.stopped;
+    await act(async () => { await go('/settings'); });
+    expect(speaker.stopped).toBeGreaterThan(before);
+  });
+  it('Scenario 只有联网的声音：开关还是关着，说明原因；不能朗读的浏览器不显示开关', async () => {
+    speaker.voices = [{ name: 'Google 普通话', lang: 'zh-CN', localService: false }];
+    await show();
+    await tap('朗读');
+    expect([aloud(), text().includes('这台设备没有能在本机朗读的声音')]).toEqual(['false', true]);
+    cleanup();
+    Reflect.deleteProperty(window, 'speechSynthesis');
+    await show();
+    expect(query('朗读')).toBeNull();
+  });
+});
diff --git a/web/src/voice/aloud.test.ts b/web/src/voice/aloud.test.ts
new file mode 100644
index 00000000..e8d8b115
--- /dev/null
+++ b/web/src/voice/aloud.test.ts
@@ -0,0 +1,103 @@
+import { afterEach, beforeEach, expect, it, vi } from 'vitest';
+import { setLang } from '../i18n';
+import { canRead, hush, isOn, read, stop, turnOff, turnOn, warmUp } from './aloud';
+import { fakeSpeaker, noSpeaker, speaker } from './testVoice';
+
+beforeEach(() => { localStorage.clear(); setLang('zh', false); fakeSpeaker(); });
+afterEach(() => { hush(false); vi.useRealTimers(); noSpeaker(); });
+const on = async () => { expect(await turnOn()).toBe(true); speaker.said = []; };
+
+it('Scenario 默认不出声；打开以后读出全文；开关只记在这个浏览器里', async () => {
+  await read('明天有两件事。');
+  expect([isOn(), speaker.said]).toEqual([false, []]);
+  await on();
+  await read('明天有两件事。');
+  expect([isOn(), speaker.said, localStorage.getItem('readAloud')]).toEqual([true, ['明天有两件事。'], '1']);
+  turnOff();
+  expect([isOn(), speaker.stopped]).toEqual([false, 2]); // 正在读的也停
+  await read('再来一条');
+  expect(speaker.said).toEqual(['明天有两件事。']);
+});
+it('长的一条一句一句交给浏览器，一个字不少', async () => {
+  await on();
+  await read('明天有两件事：\n· 部门周会 · 10:00\n\n· 牙医 · 15:00\n要不要提醒？好的！Done. Version 2.5 is out');
+  expect(speaker.said.map((x) => x.trim())).toEqual(['明天有两件事：', '· 部门周会 · 10:00', '· 牙医 · 15:00', '要不要提醒？', '好的！', 'Done.', 'Version 2.5 is out']);
+});
+it('新的一条打断还没读完的', async () => {
+  await on();
+  await read('第一条');
+  const before = speaker.stopped;
+  await read('第二条');
+  expect(speaker.stopped).toBe(before + 1);
+});
+it('Scenario 录音时回复到了：不读；开始录音时正在读的停下，录完也不接着读', async () => {
+  await on();
+  const before = speaker.stopped;
+  hush(true);
+  expect(speaker.stopped).toBe(before + 1);
+  await read('刚到的回复');
+  hush(false);
+  expect(speaker.said).toEqual([]);
+  await read('下一条');
+  expect(speaker.said).toEqual(['下一条']);
+});
+
+it('Scenario 只有联网的声音、没有这种语言的声音：打不开，也不记', async () => {
+  for (const voices of [[{ name: 'Google 普通话', lang: 'zh-CN', localService: false }], [{ name: 'Samantha', lang: 'en-US', localService: true }]]) {
+    speaker.voices = voices;
+    expect([await turnOn(), isOn()]).toEqual([false, false]);
+  }
+});
+it('声音列表过一会儿才有：等它；一直没有，一秒后算没有', async () => {
+  vi.useFakeTimers();
+  const { voices } = speaker;
+  speaker.voices = [];
+  let result = turnOn();
+  speaker.voices = voices;
+  speaker.loaded();
+  expect(await result).toBe(true);
+  turnOff();
+  speaker.voices = [];
+  result = turnOn();
+  await vi.advanceTimersByTimeAsync(1100);
+  expect(await result).toBe(false);
+});
+it('等声音列表的时候关掉了、开始录音了：等到了也不读', async () => {
+  await on();
+  const { voices } = speaker;
+  speaker.voices = [];
+  const reading = read('晚了');
+  stop();
+  speaker.voices = voices;
+  speaker.loaded();
+  await reading;
+  expect(speaker.said).toEqual([]);
+});
+it('先用浏览器默认的；没有就用这种语言平时用的那个，不用排在前面搞怪的', async () => {
+  const mac = [['Eddy', 'zh-CN'], ['Meijia', 'zh-TW'], ['Tingting', 'zh-CN'], ['Albert', 'en-US'], ['Daniel', 'en-GB'], ['Samantha', 'en-US']].map(([name, lang]) => ({ name, lang, localService: true }));
+  const used = async (voices: typeof speaker.voices, lang: 'zh' | 'en') => {
+    setLang(lang, false);
+    speaker.voices = voices;
+    await on();
+    await read('一');
+    return speaker.voice;
+  };
+  expect([await used(mac, 'zh'), await used(mac, 'en')]).toEqual(['Tingting', 'Samantha']);
+  expect(await used(mac.map((v) => ({ ...v, default: v.name === 'Meijia' })), 'zh')).toBe('Meijia');
+  expect(await used([{ name: 'Huihui', lang: 'zh_CN', localService: true }], 'zh')).toBe('Huihui'); // 安卓的写法带下划线
+});
+it('点「发送」时先空读一下（iPhone 要在点击里出过声）；没打开就不用', async () => {
+  warmUp();
+  expect(speaker.said).toEqual([]);
+  await on();
+  warmUp();
+  expect(speaker.said).toEqual(['']);
+});
+it('浏览器不能朗读：什么都不做，不出错', async () => {
+  localStorage.setItem('readAloud', '1');
+  noSpeaker();
+  expect([canRead(), isOn()]).toEqual([false, false]);
+  await read('一');
+  warmUp();
+  hush(true);
+});
diff --git a/web/src/voice/testVoice.ts b/web/src/voice/testVoice.ts
index 54941161..6b71818f 100644
--- a/web/src/voice/testVoice.ts
+++ b/web/src/voice/testVoice.ts
@@ -61,5 +61,20 @@ export function fakeVoice() {
 }
 export const noVoice = () => { delete (navigator as { mediaDevices?: unknown }).mediaDevices; };
 
+// 假的朗读
+type FakeVoice = { name: string; lang: string; localService: boolean; default?: boolean };
+export const speaker = { voices: [] as FakeVoice[], said: [] as string[], voice: '', stopped: 0, loaded: () => {} };
+export function fakeSpeaker() {
+  Object.assign(speaker, { voices: [{ name: 'Tingting', lang: 'zh-CN', localService: true }], said: [], voice: '', stopped: 0, loaded: () => {} });
+  vi.stubGlobal('SpeechSynthesisUtterance', class { voice?: FakeVoice; constructor(public text: string) {} });
+  vi.stubGlobal('speechSynthesis', {
+    getVoices: () => speaker.voices,
+    addEventListener: (_: string, done: () => void) => { speaker.loaded = done; },
+    speak: (u: { text: string; voice?: FakeVoice }) => { speaker.said.push(u.text); speaker.voice = u.voice?.name ?? ''; },
+    cancel: () => { speaker.stopped++; },
+  });
+}
+export const noSpeaker = () => { vi.unstubAllGlobals(); };
+
 // 等一轮异步的事做完
 export const settle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/voice src/voice.test.tsx`

预期：这几个文件整个跑不起来，因为要测的模块还不存在：`src/voice/aloud.test.ts`；6 条失败，都因为还没有这个功能：

- Scenario 只有联网的声音：开关还是关着，说明原因；不能朗读的浏览器不显示开关
- Scenario 读到一半要说话：马上停，录完不接着读；录音时到的回复不读
- Scenario 默认不出声；打开后读回复；重新打开页面还是打开的；关掉就不读
- 出错的回复不读；用户看不到聊天时到的不读，回来也不补
- 在别的标签页关掉了：回来时开关跟着变
- 离开聊天、切到别的标签页：停

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/chat/Chat.tsx b/web/src/chat/Chat.tsx
index ebfd80ce..92b5d41c 100644
--- a/web/src/chat/Chat.tsx
+++ b/web/src/chat/Chat.tsx
@@ -5,6 +5,7 @@ import { CopyButton } from '../copy';
 import { t } from '../i18n';
 import { PluginCard } from '../plugins/PluginCard';
 import { Context, Message, User } from '../types';
+import { ReadAloud } from '../voice/ReadAloud';
 import { Composer } from './Composer';
 import { DraftState, NOTHING } from './draft';
 import { useChat } from './store';
@@ -161,7 +162,7 @@ export function Messages({ user, home, taps = 0 }: Pick<Props, 'user' | 'home' |
 
   return (
     <>
-      <div className="weak" style={{ padding: '4px 12px' }}>{chat.streaming ? chat.status || t('thinking') : t('idle')}</div>
+      <div className="row between chatstate"><span className="weak">{chat.streaming ? chat.status || t('thinking') : t('idle')}</span><ReadAloud /></div>
       {chat.noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
       <div className="msgs" ref={box} onScroll={(e) => {
         const el = e.currentTarget;
diff --git a/web/src/chat/Composer.tsx b/web/src/chat/Composer.tsx
index dca3640e..26af06c6 100644
--- a/web/src/chat/Composer.tsx
+++ b/web/src/chat/Composer.tsx
@@ -2,6 +2,7 @@ import { MouseEvent, useLayoutEffect, useRef, useState } from 'react';
 import { Key, t } from '../i18n';
 import { shouldSend } from '../shouldSend';
 import { Context } from '../types';
+import { warmUp } from '../voice/aloud';
 import { canRecord } from '../voice/recorder';
 import { useSpeech } from '../voice/useSpeech';
 import { DraftState, NOTHING } from './draft';
@@ -32,6 +33,7 @@ export function Composer({ context, hint, draft: state }: { context?: Context; h
     if (text.length > 500) return setWarning('tooLong');
     setDraft(NOTHING);
     setWarning(undefined);
+    warmUp();
     void send(text, context, draft.spoken);
   };
   const mic = t(phase ? 'voiceFinish' : 'voiceStart');
diff --git a/web/src/chat/store.tsx b/web/src/chat/store.tsx
index 549eba53..ec5ef7a6 100644
--- a/web/src/chat/store.tsx
+++ b/web/src/chat/store.tsx
@@ -6,6 +6,7 @@ import { markShown, shownToday } from '../plugins/daily';
 import { PluginCardRecord } from '../plugins/types';
 import { Context, Message, Task, User } from '../types';
 import { useMounted } from '../useMounted';
+import { read } from '../voice/aloud';
 import { Draft, NOTHING } from './draft';
 import { pickGreeting } from './greeting';
 import { isLocal, mergeLatest } from './merge';
@@ -222,7 +223,10 @@ function useChatState(reset: () => void) {
       if (!failed) setError(e instanceof ApiError ? e.message : t('errorNetwork'));
     }
     // 先把回复留在列表里，刷新历史失败也看得见
-    if (finished && text) append(local(2, text));
+    if (finished && text) {
+      append(local(2, text));
+      if (mounted.current && visible.current) void read(text);
+    }
     // 工具执行过数据就已经删了，回复没正常结束也一样
     if (reset) {
       // 清空前的记录和草稿整段丢掉，下面按服务端现有的重读
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 23080dba..d4fc0ea9 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -80,6 +80,7 @@ const zh = {
   // 只有网页才有的说明
   voiceStart: '语音输入', voiceFinish: '说完了', voiceAsking: '正在打开麦克风…', voiceRecording: '正在录音 {seconds} 秒',
   voiceNotAllowed: '需要麦克风权限才能语音输入，请在浏览器里允许', voiceNoMic: '没有找到麦克风，接上后再试',
+  readAloud: '朗读', readNoVoice: '这台设备没有能在本机朗读的声音',
   pluginBuilderRemindOnPhone: '到点是手机上的 App 响，网页不响。保存以后，手机下次打开 App 就排上',
   pluginBuilderOpenOnWeb: '点主页右上角的"插件"，再点"{name}"', leaveTitle: '还没保存，要离开吗？', leaveBody: '离开以后，填过的内容不会留着。', leaveStay: '留下', leaveGo: '离开',
   pluginStopsLater: '手机下次打开 App 以后才不再响', deleteExpired: '登录已失效，账户还没有注销。重新登录后再注销一次。', goToLogin: '去登录',
@@ -181,6 +182,7 @@ const en: Record<Key, string> = {
   ...builderEn,
   voiceStart: 'Voice input', voiceFinish: 'Finish speaking', voiceAsking: 'Turning on the microphone…', voiceRecording: 'Recording {seconds}s',
   voiceNotAllowed: 'Microphone access is required for voice input. Please allow it in your browser.', voiceNoMic: 'No microphone found. Connect one and try again.',
+  readAloud: 'Read aloud', readNoVoice: 'This device has no voice that can read aloud offline',
   pluginBuilderRemindOnPhone: "The app on your phone rings at that time; the web doesn't. After you save, it's set the next time you open the app",
   pluginBuilderOpenOnWeb: 'Tap "Plugins" at the top right of the home page, then "{name}"', leaveTitle: 'Leave without saving?', leaveBody: "What you've filled in won't be kept.", leaveStay: 'Stay', leaveGo: 'Leave',
   pluginStopsLater: 'Your phone stops reminding you the next time you open the app',
diff --git a/web/src/theme.css b/web/src/theme.css
index 57198965..41779a36 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -30,10 +30,11 @@ select{font:inherit;color:var(--text2);background:var(--background);border:0;cur
 .me .bubble{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
 .taskline{display:flex;gap:8px;background:var(--subtle);border-left:3px solid var(--primary);border-radius:8px;padding:6px 10px;margin:2px 0}
 .composer{display:flex;align-items:flex-end;gap:8px;padding:12px;border-top:1px solid var(--border)}.composer button{flex:none}
-/* 说话：麦克风、录音中的一行 */
+/* 说话：麦克风、录音中的一行、朗读开关 */
 .mic{display:grid;place-items:center;width:44px;height:44px;margin:2px 0;padding:0;border-radius:50%}.mic.on{background:var(--primary);color:var(--on-primary)}
 .recording{padding:8px 16px 0;color:var(--text2);font-size:13px}.recording i{display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:50%;background:var(--danger)}
 .composer textarea[readonly]{opacity:1} /* 边说边出的字要看得清 */
+.chatstate{padding:4px 12px}.readaloud{display:flex;align-items:center;gap:4px;font-size:13px;white-space:nowrap}.readaloud[aria-pressed=true]{color:var(--primary)}
 /* 输入框和垫着的那一份放在同一格里，一样的字、一样的内边距和边框、一样的折行：内容多高就多高，最多 4 行，再多在框里滚 */
 .grower{flex:1;min-width:0;display:grid;max-height:116px}.grower>*,.grower::after{grid-area:1/1;min-width:0}
 .grower textarea{resize:none;border-radius:20px;max-height:116px;scrollbar-width:none} /* 滚动条占了宽度，折行就和垫着的那一份对不上 */
diff --git a/web/src/voice/ReadAloud.tsx b/web/src/voice/ReadAloud.tsx
new file mode 100644
index 00000000..094e59a8
--- /dev/null
+++ b/web/src/voice/ReadAloud.tsx
@@ -0,0 +1,35 @@
+import { useEffect, useState } from 'react';
+import { t } from '../i18n';
+import { canRead, isOn, stop, turnOff, turnOn } from './aloud';
+
+// 朗读开关。离开聊天、切到别的标签页就不读了
+export function ReadAloud() {
+  const [on, setOn] = useState(isOn);
+  const [none, setNone] = useState(false); // 这台设备没有能在本机读的声音
+  useEffect(() => {
+    const look = () => (document.visibilityState === 'visible' ? setOn(isOn()) : stop()); // 可能在别的标签页开关过
+    document.addEventListener('visibilitychange', look);
+    return () => {
+      document.removeEventListener('visibilitychange', look);
+      stop();
+    };
+  }, []);
+  if (!canRead()) return null;
+  const toggle = async () => {
+    if (on) turnOff();
+    const now = !on && await turnOn();
+    setOn(now);
+    setNone(!on && !now);
+  };
+  return (
+    <span className="row">
+      {none && <span role="status" className="weak">{t('readNoVoice')}</span>}
+      <button type="button" className="readaloud" aria-pressed={on} onClick={() => void toggle()}>
+        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
+          <path d={on ? 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11' : 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6'} />
+        </svg>
+        {t('readAloud')}
+      </button>
+    </span>
+  );
+}
diff --git a/web/src/voice/aloud.ts b/web/src/voice/aloud.ts
new file mode 100644
index 00000000..2b484504
--- /dev/null
+++ b/web/src/voice/aloud.ts
@@ -0,0 +1,63 @@
+import { getLang } from '../i18n';
+
+// 把回复读出来。只用设备自带的声音，回复的文字不给别人；开关只记在这个浏览器里，和手机的「语音播报」无关
+const KEY = 'readAloud';
+export const canRead = () => 'speechSynthesis' in window;
+export const isOn = () => canRead() && localStorage.getItem(KEY) !== null;
+
+let turn = 0; // 换了一条、停了都加一：等声音列表时停掉的，等到了也不读
+let quiet = false; // 正在录音，读出来会被录进去
+
+export function stop() {
+  turn++;
+  if (canRead()) speechSynthesis.cancel();
+}
+export function hush(on: boolean) {
+  quiet = on;
+  if (on) stop();
+}
+
+// 苹果电脑上一种语言有一二十个声音，排在前面的是搞怪的（Eddy、Albert），平时用的是这两个
+const USUAL = /^(ting-?ting|婷婷|samantha)/i;
+async function voice(): Promise<SpeechSynthesisVoice | undefined> {
+  if (!speechSynthesis.getVoices().length) { // 有的浏览器刚打开时列表是空的，过一会儿才有
+    await new Promise((done) => {
+      speechSynthesis.addEventListener('voiceschanged', done, { once: true });
+      setTimeout(done, 1000);
+    });
+  }
+  const lang = getLang(), locale = lang === 'zh' ? 'zh-CN' : 'en-US';
+  const score = (v: SpeechSynthesisVoice) => (v.default ? 4 : 0) + (USUAL.test(v.name) ? 2 : 0) + (v.lang.replace('_', '-') === locale ? 1 : 0);
+  return speechSynthesis.getVoices().filter((v) => v.localService && v.lang.slice(0, 2).toLowerCase() === lang).sort((a, b) => score(b) - score(a))[0];
+}
+
+// iPhone 上第一次出声要在点击里：打开开关、点「发送」时先空读一下，回复到了才读得出来
+const unlock = () => speechSynthesis.speak(new SpeechSynthesisUtterance(''));
+export const warmUp = () => { if (isOn()) unlock(); };
+
+// 返回打开了没有；没有本机的声音就打不开
+export async function turnOn(): Promise<boolean> {
+  unlock();
+  if (!(await voice())) return false;
+  localStorage.setItem(KEY, '1');
+  return true;
+}
+export function turnOff() {
+  localStorage.removeItem(KEY);
+  stop();
+}
+
+export async function read(text: string) {
+  if (!isOn() || quiet) return;
+  stop();
+  const mine = turn, by = await voice();
+  if (!by || mine !== turn) return;
+  // 一句一句交给它：太长的一段，Chrome 会读到一半停住
+  for (const part of text.match(/.+?([。！？!?\n]|\. |$)/gs) ?? []) {
+    if (!part.trim()) continue;
+    const line = new SpeechSynthesisUtterance(part);
+    line.voice = by;
+    line.lang = by.lang;
+    speechSynthesis.speak(line);
+  }
+}
diff --git a/web/src/voice/useSpeech.ts b/web/src/voice/useSpeech.ts
index 6475b731..83ae5f89 100644
--- a/web/src/voice/useSpeech.ts
+++ b/web/src/voice/useSpeech.ts
@@ -1,6 +1,7 @@
 import { useEffect, useRef, useState } from 'react';
 import { DraftState } from '../chat/draft';
 import { Key } from '../i18n';
+import { hush } from './aloud';
 import { Phase, speak, Speech, Trouble } from './speech';
 
 const TROUBLES: Record<Trouble, Key> = {
@@ -17,6 +18,7 @@ export function useSpeech([draft, setDraft]: DraftState, warn: (key?: Key) => vo
   const clicked = useRef(0);
   const start = () => {
     const show = (said: string) => setDraft({ text: draft.text + said, spoken: draft.spoken || said !== '' });
+    hush(true);
     warn();
     setPhase('asking');
     setSeconds(0);
@@ -25,6 +27,7 @@ export function useSpeech([draft, setDraft]: DraftState, warn: (key?: Key) => vo
       text: show,
       end(said, trouble) {
         speech.current = null;
+        hush(false);
         setPhase(null);
         show(said);
         if (trouble) warn(TROUBLES[trouble]);
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：882 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页能把回复读出来，默认关，只用本机的声音"
```

### Task 5：网页：备注里的链接，关于页写上语音（tasks.md 4.1）

**文件：**
- 新建：`web/src/calendar/NotesText.test.tsx`
- 新建：`web/src/calendar/NotesText.tsx`
- 修改：`web/src/account.test.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/pages/About.tsx`
- 修改：`web/src/pages/TaskPage.tsx`
- 修改：`web/src/theme.css`
- 修改：`web/src/voice.test.tsx`

**接口：**
- 产出：`<NotesText text />`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/account.test.tsx b/web/src/account.test.tsx
index 3ce9f375..da5a5469 100644
--- a/web/src/account.test.tsx
+++ b/web/src/account.test.tsx
@@ -128,12 +128,12 @@ describe('关于页', () => {
     await open('/settings');
     await click(link('关于我们'));
     expect(path()).toBe('/about');
-    for (const text of ['私人秘书', '自然语言', 'AI 拆解']) expect(screen.getByText(text)).toBeTruthy();
+    for (const text of ['私人秘书', '自然语言', 'AI 拆解', '语音交互']) expect(screen.getByText(text)).toBeTruthy();
     expect(link('support@curryxu.com').getAttribute('href')).toBe('mailto:support@curryxu.com');
     await click(button('复制'));
     expect(writeText).toHaveBeenLastCalledWith('support@curryxu.com');
     expect(screen.getByText('已复制')).toBeTruthy();
-    expect(document.body.textContent).not.toMatch(/日历同步|语音|系统日历/);
+    expect(document.body.textContent).not.toMatch(/日历同步|系统日历/);
     await click(button('返回'));
     expect(path()).toBe('/settings');
   });
diff --git a/web/src/calendar/NotesText.test.tsx b/web/src/calendar/NotesText.test.tsx
new file mode 100644
index 00000000..ad77889d
--- /dev/null
+++ b/web/src/calendar/NotesText.test.tsx
@@ -0,0 +1,17 @@
+import { afterEach, expect, it } from 'vitest';
+import { cleanup, render, screen } from '@testing-library/react';
+import { NotesText } from './NotesText';
+
+afterEach(cleanup);
+// 和手机 task_detail_notes_link_test.dart 一样的规则
+it.each([
+  ['先做腹式呼吸。https://www.ted.com/talks/example\n来源：表达力 12 周', ['https://www.ted.com/talks/example']],
+  ['两个：https://a.com/x、https://b.com/y?q=1&z=2#t。', ['https://a.com/x', 'https://b.com/y?q=1&z=2#t']],
+  ['（https://a.com/x）', ['https://a.com/x']],
+  ['http://a.com javascript:alert(1) ftp://b', []],
+  ['没有链接', []],
+])('%s', (text, links) => {
+  const { container } = render(<NotesText text={text} />);
+  expect(screen.queryAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(links);
+  expect(container.textContent).toBe(text);
+});
diff --git a/web/src/voice.test.tsx b/web/src/voice.test.tsx
index 3be080f2..77816001 100644
--- a/web/src/voice.test.tsx
+++ b/web/src/voice.test.tsx
@@ -13,7 +13,7 @@ import { fakeSpeaker, fakeVoice, io, noVoice, settle, socket, speaker } from './
 
 // 聊天框里说话、聊天上方的朗读。麦克风、连接和朗读都是假的
 const json = (body: unknown) => new Response(JSON.stringify(body));
-const task = { id: '5', level: 4, title: '牙医', description: '洗牙', periodStart: '2026-12-24', periodEnd: '2026-12-24', startTime: '15:00:00', endTime: null, status: 1, ancestors: [] };
+const task = { id: '5', level: 4, title: '牙医', description: '先听一遍 https://example.com/a，再跟读', periodStart: '2026-12-24', periodEnd: '2026-12-24', startTime: '15:00:00', endTime: null, status: 1, ancestors: [] };
 const fetchMock = vi.fn();
 let balance: number, wide: boolean, touch: boolean, account = 0, go: NavigateFunction;
 let answer: (reply?: string) => Promise<void>; // 秘书回了什么；不给就是出错
@@ -338,3 +338,10 @@ describe('朗读回复', () => {
     expect(query('朗读')).toBeNull();
   });
 });
+
+it('Scenario 方案任务的参考链接：只有 https:// 开头的能点，到中文标点为止，在新标签页打开；别的原样', async () => {
+  await show('/task/5');
+  const link = screen.getByRole('link', { name: 'https://example.com/a' });
+  expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]).toEqual(['https://example.com/a', '_blank', 'noopener noreferrer']);
+  expect(link.closest('p')!.textContent).toBe('先听一遍 https://example.com/a，再跟读');
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/calendar src/account.test.tsx src/voice.test.tsx`

预期：这几个文件整个跑不起来，因为要测的模块还不存在：`src/calendar/NotesText.test.tsx`；2 条失败，都因为还没有这个功能：

- Scenario 方案任务的参考链接：只有 https:// 开头的能点，到中文标点为止，在新标签页打开；别的原样
- 介绍、网页可用的功能和联系邮箱

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/calendar/NotesText.tsx b/web/src/calendar/NotesText.tsx
new file mode 100644
index 00000000..be69e610
--- /dev/null
+++ b/web/src/calendar/NotesText.tsx
@@ -0,0 +1,6 @@
+// 备注里 https:// 开头的能点，在新标签页打开；别的原样。到空白或中文标点为止，和手机 notes_text.dart 一样
+const LINK = /(https:\/\/[^\s，。、；：！？（）《》「」『』【】]+)/;
+
+export const NotesText = ({ text }: { text: string }) => (
+  <p className="notes">{text.split(LINK).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part))}</p>
+);
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index d4fc0ea9..8fb649ad 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -76,6 +76,7 @@ const zh = {
   reviewEmptyHint: '过了原定日子的任务，或者打了勾的任务，才会算进来',
   voiceStatusProcessing: '正在整理…', voiceErrorBusy: '语音服务繁忙，请稍后再试或改用键盘输入', voiceErrorNoSound: '没听到声音，请再说一次',
   voiceErrorUnavailable: '语音识别暂时不可用，请改用键盘输入', voiceErrorEmpty: '没听清，请再说一次', voiceErrorLimit: '已达到 60 秒上限',
+  aboutFeatureVoice: '语音交互', aboutFeatureVoiceHint: '语音输入与播报',
   ...builderZh,
   // 只有网页才有的说明
   voiceStart: '语音输入', voiceFinish: '说完了', voiceAsking: '正在打开麦克风…', voiceRecording: '正在录音 {seconds} 秒',
@@ -179,6 +180,7 @@ const en: Record<Key, string> = {
   voiceStatusProcessing: 'Processing…', voiceErrorBusy: 'Voice service is busy. Try again later or use the keyboard.',
   voiceErrorNoSound: 'Nothing heard. Please try again.', voiceErrorUnavailable: 'Voice recognition is temporarily unavailable. Use the keyboard instead.',
   voiceErrorEmpty: "Couldn't catch that. Please try again.", voiceErrorLimit: '60-second limit reached',
+  aboutFeatureVoice: 'Voice', aboutFeatureVoiceHint: 'Voice input and replies',
   ...builderEn,
   voiceStart: 'Voice input', voiceFinish: 'Finish speaking', voiceAsking: 'Turning on the microphone…', voiceRecording: 'Recording {seconds}s',
   voiceNotAllowed: 'Microphone access is required for voice input. Please allow it in your browser.', voiceNoMic: 'No microphone found. Connect one and try again.',
diff --git a/web/src/pages/About.tsx b/web/src/pages/About.tsx
index 9b9fd54a..8905d030 100644
--- a/web/src/pages/About.tsx
+++ b/web/src/pages/About.tsx
@@ -20,6 +20,7 @@ export function About({ user }: { user: User }) {
       <div className="card group">
         <div className="kv"><span>{t('featureNatural')}</span><span className="weak">{t('featureNaturalHint')}</span></div>
         <div className="kv"><span>{t('featureBreakdown')}</span><span className="weak">{t('featureBreakdownHint')}</span></div>
+        <div className="kv"><span>{t('aboutFeatureVoice')}</span><span className="weak">{t('aboutFeatureVoiceHint')}</span></div>
       </div>
       <div className="card group">
         <div className="kv contact"><span>{t('contactEmail')}</span><span className="row"><a href={`mailto:${EMAIL}`}>{EMAIL}</a><CopyButton text={EMAIL} always /></span></div>
diff --git a/web/src/pages/TaskPage.tsx b/web/src/pages/TaskPage.tsx
index 357e57cf..94fe0371 100644
--- a/web/src/pages/TaskPage.tsx
+++ b/web/src/pages/TaskPage.tsx
@@ -1,6 +1,7 @@
 import { useEffect } from 'react';
 import { useLocation, useNavigate, useParams } from 'react-router-dom';
 import { hm, normalize, statusKind } from '../calendar/model';
+import { NotesText } from '../calendar/NotesText';
 import { TaskCheckbox } from '../calendar/TaskCheckbox';
 import { useLoad } from '../calendar/useLoad';
 import { useTaskActions } from '../calendar/useTaskActions';
@@ -72,7 +73,7 @@ function Detail({ id, user }: { id: string; user: User }) {
             {task.description && (
               <div className="copyable">
                 <div className="row between"><span className="weak">{t('notes')}</span><CopyButton text={task.description} /></div>
-                <p className="notes">{task.description}</p>
+                <NotesText text={task.description} />
               </div>
             )}
           </>
diff --git a/web/src/theme.css b/web/src/theme.css
index 41779a36..75c033b8 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -68,7 +68,7 @@ a.title{display:block;color:inherit;overflow-wrap:anywhere}
 .inlinechat:not(.open)>.composer{padding-top:0;border-top:0}.handle{width:100%;padding:0;line-height:20px;color:var(--weak)}
 .page{max-width:720px;margin:0 auto}.page .bar h2{margin:0}
 .detail{flex:none;max-height:45dvh;overflow:auto;padding:4px 16px;overflow-wrap:anywhere}
-.notes{white-space:pre-wrap}
+.notes{white-space:pre-wrap}.notes a{text-decoration:underline;overflow-wrap:anywhere}
 .card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:12px;margin:8px 0}
 .struck{text-decoration:line-through;color:var(--weak)}
 /* 头像、设置页和对话框 */
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：888 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页任务备注里的 https 链接能点；关于页写上语音"
```

### Task 6：文档（tasks.md 5.1）

**文件：**
- 修改：`README.md`
- 修改：`docs/architecture.md`
- 修改：`openspec/arch.md`
- 修改：`openspec/design.md`
- 修改：`openspec/prd.md`

- [ ] **步骤 1：改文档**

```diff
diff --git a/README.md b/README.md
index 270474e5..ef3ccfb1 100644
--- a/README.md
+++ b/README.md
@@ -6,7 +6,7 @@
 
 ## 网页版
 
-电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片、新建和修改自己的插件）；头像选择和 App 同步。语音、充值和写入系统日历还没有；到点提醒能在网页上设，到点是手机响。
+电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片、新建和修改自己的插件）；头像选择和 App 同步。说话（点一下开始、再点一下结束）和朗读也有。充值和写入系统日历还没有；到点提醒能在网页上设，到点是手机响。
 
 ## 下载安装（Android）
 
diff --git a/docs/architecture.md b/docs/architecture.md
index 23f2e55d..e2773205 100644
--- a/docs/architecture.md
+++ b/docs/architecture.md
@@ -114,7 +114,7 @@ sequenceDiagram
   API-->>App: 保存后返回
 ```
 
-- App 用 `Authorization` 头，网页用登录服务发的 Cookie；Cookie 写请求要求 `Origin` 是秘书自己。
+- App 用 `Authorization` 头，网页用登录服务发的 Cookie；Cookie 写请求和语音握手要求 `Origin` 是秘书自己。
 - 改密码和封禁最长 15 分钟后生效；注销由登录服务通知 `/api/internal/account-events`，立即生效。
 - 昵称和 curryxu.com 账号共用，秘书存一份副本（令牌带 `nickname_rev` 时启用，登录服务 2026-12-28 起带）：
   - 在账号页改的：令牌里的 `nickname_rev` 比库里大时，秘书更新昵称。
@@ -170,7 +170,7 @@ frontend/lib/
 
 日历页和任务详情页的底部各有一个内嵌聊天框（常驻输入条，加一个向上展开的半屏对话面板），和聊天页是同一段对话，同样支持语音输入、朗读和流式回复；聊天页、两个内嵌聊天框和提问页四处共用 `pages/chat/widgets/` 下的消息列表、朗读和输入条部件；插件到点提醒的提问页（`/ask/:id`）整页就是对话，插件在问的那句画在最下面，不用半屏的 `InlineChat`。发送时附带页面上下文（日历页是当时选中的日期，详情页是任务编号），每次回复结束后页面自动刷新：日历页重取选中日期的任务和月历圆点，详情页重取这条任务。日历页的日级任务卡片可以向左滑动删除，详情页右上角有删除按钮。
 
-按住说话：手机把麦克风音频（16kHz、单声道、16 位 PCM）经 WebSocket（`/api/voice/transcribe`，握手带访问令牌）发给后端，后端转给 Amazon Transcribe 流式识别（新加坡区；识别语言不看界面语言，默认中文加英文由 AWS 逐段判断，协议里没有语言字段），中间结果和定稿文字原路推回，输入框边说边出字；松开后全文留在输入框里，用户可以修改，点发送才发出文字（`inputType: 2`）。音频只在内存中转发，不落盘、不进日志；每个用户同一时刻最多一路，单次最长 60 秒。
+按住说话：手机把麦克风音频（16kHz、单声道、16 位 PCM）经 WebSocket（`/api/voice/transcribe`，握手带访问令牌）发给后端，后端转给 Amazon Transcribe 流式识别（新加坡区；识别语言不看界面语言，默认中文加英文由 AWS 逐段判断，协议里没有语言字段），中间结果和定稿文字原路推回，输入框边说边出字；松开后全文留在输入框里，用户可以修改，点发送才发出文字（`inputType: 2`）。音频只在内存中转发，不落盘、不进日志；每个用户同一时刻最多一路，单次最长 60 秒。网页走同一个接口：点一下开始、再点一下结束，浏览器给不了请求头，所以用登录 Cookie，测试账户用地址参数 `?test=1`；连不上时浏览器不说原因，网页先发一个普通请求（登录过期会续期）再连一次（`web/src/voice/`）。
 
 任务到点通知完全在客户端完成：每次同步拿到今天起 30 天的任务后，在写系统日历的同时，把最近 7 天里有具体时间、未完成的任务排成本地定时通知（需要用户在「我的」页或引导页开启），后端不参与。每次同步都会先取消待发的旧任务通知再重排，所以聊天里改了任务（无论在聊天页，还是在日历页、详情页的聊天框里）、或在详情页和日历页勾选了完成、或在页面上删除了日级任务，通知都会跟着变（勾选只重取任务并重排通知，不重写系统日历、不上报同步确认；删除则做一次完整同步，系统日历里对应的事件也一并清掉）；夜间排期只补新日子、只挪已经过期的任务（它们没有待发通知），所以已排的通知不会因它过期；它补上的新任务和挪过去的任务要等用户下次打开 App 才有通知。点通知打开该任务的详情页。
 
diff --git a/openspec/arch.md b/openspec/arch.md
index 141419ba..212199cd 100644
--- a/openspec/arch.md
+++ b/openspec/arch.md
@@ -49,7 +49,7 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 | `plugins` | 官方插件目录、安装和卸载、运行时（调用插件并检查输出）、聊天接入；账号连接服务（AES-256-GCM 加密存储凭证、PKCE OAuth）；`plugins/ai-news/` 是每日AI新闻；`plugins/feishu-notes/` 是飞书笔记；`plugins/goal-plans/` 是拆解方案（方案文件检查、`GoalPlanProvider` 生成、只读方案目录 `GoalPlanCatalog` 和「按方案填任务」纯函数，供聊天模块和夜间排期使用）；测试账户按主人名单派生可见的插件；`plugins/recipes/` 是用户自建插件（插件包检查、通用执行器 `RecipeProvider`、新建时的用途和例子 `recipe-purposes.ts`、到点提醒的写法和最近一次该响是哪天 `recipe-remind.ts`、预览和试写、记录本服务 `RecipeRecordsService`）；`PluginDirectory` 按请求聚合官方插件和当前用户的自建插件 | `/plugins` | `billing`、`test-account`（只读名单） |
 | `test-account` | 作者自用的测试账户：切换、整号清空（每天 04:00、聊天工具、按钮）、主人名单 | `/test-account` | `billing`；清空时用 `users` 的个人数据表清单 |
 | `feedback` | 收用户反馈并写库，定时调分诊 Lambda 同步成 Issue | `/feedback` | - |
-| `voice` | 语音转写的 WebSocket 网关，转发给 Amazon Transcribe | WebSocket `/api/voice/transcribe` | `session` |
+| `voice` | 语音转写的 WebSocket 网关，转发给 Amazon Transcribe；App 带 `Authorization` 头，网页带登录 Cookie | WebSocket `/api/voice/transcribe` | `session` |
 | `search` | 封装 Tavily，没配密钥时关闭 | 无 | - |
 | `health` | `GET /health`，不依赖数据库和外部服务 | `/health`（在全局前缀之外） | - |
 
@@ -69,7 +69,7 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 
 ### 网页（`web/src/`）
 
-单页应用：`pages/`（登录注册、协议、主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件）、`chat/`（流式读取、消息合并、问候）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`api.ts`（请求和令牌刷新）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。
+单页应用：`pages/`（登录注册、协议、主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件）、`chat/`（流式读取、消息合并、问候）、`voice/`（录音、语音连接、朗读）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`api.ts`（请求和令牌刷新）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。
 
 后端的 `web-static.ts`（由 `app.setup.ts` 调用）提供网页文件：`/assets/*` 按文件返回并长期缓存，其余不在 `/api`、不是 `/health` 的 GET 和 HEAD 返回 `index.html`（带 CSP）；没有网页产物时整段跳过。
 
@@ -85,7 +85,7 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 | 应用不在生产环境自动改表结构；改表用 `backend/migrations/` 下可重复执行的 SQL，合并后由流水线执行新增的文件 | `backend/src/app.module.ts` 里 `synchronize` 只在 `app.env` 不是 `production` 时开启；`.github/workflows/deploy-backend.yml` 的 `migrate` 任务 |
 | 密钥、私钥不进仓库和镜像：配置在 `backend/config.yaml`（不提交，只提交 `config.example.yaml`），云端从 Secrets Manager 取；代码里没有打印密钥的日志调用，进入 Issue 的内容先脱敏 | `.gitignore`、`.dockerignore`；`deploy/cfn/app.yaml`；`ops/error-triage` |
 | 机器人相关模块不得被运行中的模块引入，否则启动会依赖原生库 | `backend/src/startup-without-zeromq.spec.ts` |
-| 网页用登录服务发的 HttpOnly Cookie，脚本读不到令牌；Cookie 写请求要求 `Origin` 是秘书自己；不开跨域。CSP 的脚本只允许同源，代码里不用 `dangerouslySetInnerHTML` | `backend/src/common/guards/jwt-auth.guard.ts`、`backend/src/web-static.ts`；`web/src/api.ts` |
+| 网页用登录服务发的 HttpOnly Cookie，脚本读不到令牌；Cookie 写请求和语音握手要求 `Origin` 是秘书自己（握手虽是 GET，但浏览器不限制别的网站发起）；不开跨域。CSP 的脚本只允许同源，代码里不用 `dangerouslySetInnerHTML` | `backend/src/common/request-token.ts`（守卫和语音握手共用）、`backend/src/web-static.ts`；`web/src/api.ts` |
 | 插件的页面和卡片只能用规定的积木，服务端检查通过才下发；插件调用有超时；插件拿不到任务（上下文只有用户编号、时区、语言、当前时间）；秘书调用插件时传什么由秘书决定，作者提示词单独运行、没有工具 | `backend/src/plugins/plugin-output.ts`、`plugin-runtime.ts`、`plugin.types.ts`；规格在变更 `add-plugin-framework` 里 |
 
 ## 4. 关键决策
diff --git a/openspec/design.md b/openspec/design.md
index 3608cf64..b44541d6 100644
--- a/openspec/design.md
+++ b/openspec/design.md
@@ -133,7 +133,8 @@
 - **新建、编辑自己的插件**：`canCreate` 为真时，列表右上角有「新建插件」（`/plugins/new`），自己建的详情里有「编辑」（`/plugins/<编号>/edit`），点「需要修改」的也进编辑，右上角能删。步骤、每一步的检查、代填和文字照手机搬（`web/src/builder/`，见第 5 节）；网页自己的：浏览器的后退等于「上一步」，改过没保存的离开前先问，没保存的留在这个标签页里（`sessionStorage` 的 `pluginDraft:<用户编号>:<插件编号或 new>`），刷新、去登录再回来接着填；提醒写明是手机响、网页不响。
 - **插件卡片**：聊天气泡里显示插件名、内容和「打开插件」，和插件页用同一套积木组件（`web/src/plugins/PluginCard.tsx`、`Blocks.tsx`）。
 - **每日卡片**：打开主页时在问候之后显示，每个浏览器每个账户每天一次，记在 `localStorage` 的 `dailyCards:<用户编号>`（`web/src/plugins/daily.ts`）。
-- **其他页面**：`/login`、`/register`、`/forgot-password`（右上角切换语言）、`/legal/terms`、`/legal/privacy`（沙盒 iframe 展示）、`/legal/reconfirm`。
+- **语音**：输入框左边是麦克风，点一下开始、再点一下结束，不用按住；录音时上方一行是秒数和「取消」，麦克风变成实心的「说完了」，输入框只读、文字实时出现，「发送」不可用；说完留在框里改好再发。用不了时在原来「内容太长」的位置说明原因（`web/src/voice/`、`chat/Composer.tsx`）。聊天上方右侧是「朗读」开关，默认关，记在 `localStorage` 的 `readAloud`，和手机的「语音播报」无关；只用设备自带的声音。
+- **任务备注**：`https://` 开头的地址能点，在新标签页打开，到空白或中文标点为止，和手机一样（`web/src/calendar/NotesText.tsx`）。
 
 ## 4. 聊天界面约定
 
diff --git a/openspec/prd.md b/openspec/prd.md
index e4eb6b8a..ff8b8619 100644
--- a/openspec/prd.md
+++ b/openspec/prd.md
@@ -45,7 +45,7 @@
 | `robot` | 机器人底盘、机械臂、摄像头控制的行为契约；代码保留，暂不接入 | `control` |
 | `task` | 年、月、周、日四级任务，聊天里编辑，日级任务可勾选完成和直接删除；在复盘页按月看安排和打勾了多少、什么时段最容易做完、延期最多的任务 | `hierarchy`；`monthly-review` 在变更 `add-review-page` 里，归档后移进 `openspec/specs/task/` |
 | `user` | 跟随系统的深浅色外观、中英文语言、个人资料和作息设置、账号注销；长按气泡、插件卡片、文字块，点备注旁的按钮和关于页的联系邮箱，一键复制；测试账户的清空和客户端测试模式 | `appearance`、`language`、`profile-settings`、`copy-text`、`test-account-mode`、`test-account-reset` |
-| `voice` | 按住说话（中英文混说也能识别），回复可语音朗读 | `input` |
+| `voice` | 手机上按住说话、网页上点一下说话（中英文混说也能识别），回复可语音朗读 | `input`；网页见 `web/voice` |
 | `web` | 网页版：用 curryxu.com 的登录、聊天、月历和任务详情、按月复盘、设置和新手引导、反馈、关于、注销账号、复制、测试账户、使用插件；和 App 同一套账号 | `access`、`chat`、`calendar`、`account`、`test-account`；`plugins` 在变更 `add-web-app-plugins` 里，`review` 在 `add-web-review-and-parity` 里，归档后移进 `openspec/specs/web/` |
 
 规格路径都是 `openspec/specs/<领域>/<名称>/spec.md`。
@@ -70,7 +70,7 @@
 | 按月复盘 | 有 | 代码相同 | 有 |
 | 设置、新手引导、反馈、关于、注销账号、测试账户 | 有 | 代码相同 | 有（引导只有问候时间、睡眠和工作时段两步，设置里没有日历权限和任务提醒） |
 | 复制消息、插件卡片和任务备注 | 有 | 代码相同 | 有 |
-| 语音输入与朗读 | 有 | 代码相同 | 无 |
+| 语音输入与朗读 | 有 | 代码相同 | 有：点一下开始说、再点一下结束；朗读默认关，只记在这个浏览器里 |
 | 插件 | 有 | 代码相同 | 能用：列表、详情和装卸、账号连接、插件页、聊天卡片和每日卡片、新建和修改自建插件（设好的提醒在手机上响，网页不响） |
 | 同步系统日历 | 有 | 有（iOS 用 EventKit，需要用户授予完整访问，`calendar/sync`） | 无 |
 | 任务到点通知 | 有 | 有（`notification/task-reminder`） | 无 |
```

- [ ] **步骤 2：检查**

运行：`grep -rn "语音、充值\|语音输入与朗读 | 有 | 代码相同 | 无\|/legal/reconfirm\`。" openspec/prd.md openspec/design.md README.md docs`（预期没有输出）

- [ ] **步骤 3：勾上 `tasks.md` 的 5.1，提交**

```bash
git commit -m "文档：网页有语音输入和朗读"
```

### Task 7：收尾检查（tasks.md 5.2，主会话做）

- [ ] **步骤 1：** 后端和网页的测试、类型、lint、构建全跑一遍（后端先跑完再跑网页），把通过数写进 `tasks.md`。
- [ ] **步骤 2：** 连本机真实的后端走一遍「这份计划验证过什么」里的几件事，逐项写进 `tasks.md`。
- [ ] **步骤 3：** 真 Chrome 里对照原型编号 1 到 5，浅色和深色、中文和英文、1280、390、320 宽；iPhone 模拟器的 Safari 里走一遍。
