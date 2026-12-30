# 修测试账户的请求（fix-test-account-requests）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 手机在测试账户里聊天，内容只进测试账户；令牌过期后发消息能自动续期；回复不会因为汉字被切开而中断；在测试账户里打开没安装的插件，不会被送回自己的账户。

**架构：** 手机发聊天消息改用 `ApiService` 里已有的 `_dio`，测试账户记号、界面语言、续期、403 都由同一个拦截器管，只对这一次请求指定流式接收。后端拒绝进入测试账户时，403 响应体多带 `code: "test_account_forbidden"`，网页和手机只认这个代码才退回自己的账户。

**技术栈：** NestJS、vitest；Flutter 3.47.2、dio 5.11.1、flutter_test；React、Vitest、Testing Library。不加依赖。

**规格：** `openspec/changes/fix-test-account-requests/` 下的 `proposal.md`、`design.md`、`tasks.md`，以及 `specs/` 里的 `user/test-account-mode`、`web/test-account`、`auth/test-account`、`auth/session-guard`、`chat/streaming-reply`。执行者要一起读。

**评审后改过的地方**（下文没有逐处改，以 `design.md` 和规格为准）：手机读聊天请求的错误内容最多等 10 秒（D3）；网页等续期时换了账户就不重发（D4，`tasks.md` 1.5）；`ApiService` 去掉多余的 `_adapter` 字段；测试各补了几条，总数比文中多。

## 全局约束

- **代码值**逐字是 `test_account_forbidden`。状态码仍是 403，`statusCode`、`error`、`message` 三个字段和原来一样，只多一个 `code`。
- **请求头**逐字是 `X-Test-Account: 1`，只发给秘书，不发给登录服务。
- **不做：** 不改测试账户的进入方式；不给手机补「发送失败」的提示；不碰网页语音。
- **测试：** 先放测试，看着它因为缺功能而失败，再放实现。后端测试要连本机 PostgreSQL，连不上会被静默跳过，所以每次都确认输出里没有「无法准备测试库」。
- **命令：** 都从仓库根目录执行。用 `./node_modules/.bin/vitest`，不用 `npx`；用 `dart analyze`，不用 `flutter analyze`（中文路径会崩）。后端测试和 Flutter 测试不要同时跑。
- **diff 代码块：** 基于主线 `00f61e4`，按任务顺序存成文件后在仓库根目录用 `git apply` 应用；对不上时照内容手改。
- **提交：** 每个任务提交一次，只加自己改的文件。不推送、不开 PR，由主会话做。

## 要改的文件

| 文件 | 内容 | 任务 |
|---|---|---|
| `backend/src/session/session.service.ts` | 拒绝进测试账户时带代码 | 1 |
| `frontend/lib/services/api_service.dart` | 发聊天消息走普通请求；按字符解码；403 只认专门的代码 | 2、3 |
| `frontend/lib/services/api_error.dart` | 认出这个代码的函数，和 `isTaskNotFound` 放在一起 | 3 |
| `web/src/api.ts` | 403 只认专门的代码 | 4 |

测试：新建 `frontend/test/api_service_chat_test.dart`；修改 `backend/src/test-account/test-account.http.spec.ts`、`backend/src/plugins/plugins.page.http.spec.ts`、`frontend/test/api_language_header_test.dart`、`frontend/test/api_service_test_mode_test.dart`、`web/src/api.test.ts`、`web/src/testaccount.test.tsx`。

## 和 tasks.md 的对应

| 计划 | tasks.md |
|---|---|
| Task 1 | 1.1 |
| Task 2 | 1.2 |
| Task 3 | 1.3 |
| Task 4 | 1.4 |
| Task 5 | 2.1、2.2 |

2.3 是上线后由主人在手机上做的，不在这份计划里。

## 规格场景由哪条测试覆盖

| 规格场景 | 测试 |
|---|---|
| 在测试账户里聊天 | `api_service_chat_test.dart`「测试模式下发消息带 X-Test-Account」；Task 5 连真实后端再走一遍 |
| 消息还没发出去就换了账户 | 同上文件「等续期的时候换了账户…」 |
| 聊天时才发现不在名单里 | 同上文件「发消息时才发现不在名单里…」 |
| 放了一阵再发消息；续期被拒 | 同上文件「令牌过期：续期后重发…」「令牌过期、续期被拒…」 |
| 汉字分在两段里 | 同上文件「字被切在两段里…」 |
| 被移出名单（手机） | `api_service_test_mode_test.dart`「被移出名单（403 带专门的代码）…」 |
| 插件在别处卸载了（手机） | 同上文件「测试模式下打开没安装的插件…」；已有的 `plugin_page_test.dart`「失败时显示错误文字和重试按钮」 |
| 已经不在名单里（接口） | `test-account.http.spec.ts`「名单外的人带 X-Test-Account 头…」 |
| 插件没安装（接口） | `plugins.page.http.spec.ts`「未安装：403…」 |
| 自动退回（网页） | `testaccount.test.tsx`「被移出名单后操作（403）…」 |
| 打开没安装的插件（网页） | 同上文件「打开没安装的插件（别的 403）…」 |

切换、切回、切换失败、重启后仍在测试模式、登录过期这几个场景没有变，由已有测试覆盖。

## 这份计划验证过什么

下面的代码在仓库外的一份主线副本里按任务顺序跑过，仓库里的代码没有动。文中的失败和通过数量都是实际输出。

| | 改完之后 |
|---|---|
| 后端全部测试 | 2633 条通过、1 条跳过（要连真实 AWS 的语音测试） |
| 手机全部测试 | 1195 条通过 |
| 网页全部测试 | 427 条通过，构建和 lint 通过 |

故意改错时，测试都能抓到：

| 改错的写法 | 失败的测试 |
|---|---|
| 不关这次请求的接收超时 | 「回复途中切到后台一分钟再回来：照常收完」 |
| 请求不带 `accountEpoch` | 「等续期的时候换了账户…」 |
| 一段一段单独解码 | 「字被切在两段里…」 |
| 只改 403 的判断，不先读出流式的响应体 | 「发消息时才发现不在名单里…」 |

还用手机的真实请求代码连过本机的真实后端，中间加了一层把响应逐字节转发的代理。在测试账户里说「明天三点开会」：旧代码把消息和任务记进本人账户，新代码都记在测试账户。

---

### Task 1：后端拒绝进入测试账户时带代码（tasks.md 1.1）

**文件：**
- 修改：`backend/src/session/session.service.ts`
- 测试：`backend/src/test-account/test-account.http.spec.ts`、`backend/src/plugins/plugins.page.http.spec.ts`

**接口：**
- 产出：名单外的人、或测试账户还没建过时，带 `X-Test-Account: 1` 的请求得到 403，响应体是 `{ statusCode: 403, message, error: 'Forbidden', code: 'test_account_forbidden' }`。Task 3、4 认这个代码。切换接口、清空接口、插件没安装的 403 不带 `code`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/backend/src/plugins/plugins.page.http.spec.ts b/backend/src/plugins/plugins.page.http.spec.ts
index a5f7e85..1f435f1 100644
--- a/backend/src/plugins/plugins.page.http.spec.ts
+++ b/backend/src/plugins/plugins.page.http.spec.ts
@@ -60,13 +60,14 @@ describe.skipIf(!ds)('GET /plugins/:id/page 和 POST /plugins/:id/actions', () =
     expect(res.body.blocks[0]).toMatchObject({ type: 'text', text: '欢迎' });
   });
 
-  it('未安装：403，message 为「请先安装这个插件」', async () => {
+  it('未安装：403，message 为「请先安装这个插件」，不带测试账户被拒的代码', async () => {
     const res = await request(baseUrl)
       .get('/api/plugins/test-plugin/page')
       .set(auth(userId));
 
     expect(res.status).toBe(403);
     expect(res.body.message).toBe('请先安装这个插件');
+    expect(res.body.code).toBeUndefined();
   });
 
   it('英文请求：未安装时 403，提示为英文', async () => {
diff --git a/backend/src/test-account/test-account.http.spec.ts b/backend/src/test-account/test-account.http.spec.ts
index 37659e7..4b209d5 100644
--- a/backend/src/test-account/test-account.http.spec.ts
+++ b/backend/src/test-account/test-account.http.spec.ts
@@ -116,13 +116,26 @@ describe.skipIf(!ds)('测试账户：切换、资料标记、注销拒绝（真
     expect(res.body).toMatchObject({ id: '0', isTestAccount: true, canUseTestAccount: false, nickname: '测试账户' });
   });
 
-  it('名单外的人带 X-Test-Account 头：403', async () => {
+  it('名单外的人带 X-Test-Account 头：403，带专门的代码，其余字段和原来一样', async () => {
     const owner = await seedUser('owner');
     const stranger = await seedUser('stranger');
     ownerIds = [owner];
     await post('/test-account/switch', tokenFor(owner));
 
-    expect((await asTest(get('/users/me', tokenFor(stranger)))).status).toBe(403);
+    const res = await asTest(get('/users/me', tokenFor(stranger)));
+
+    expect(res.status).toBe(403);
+    expect(res.body).toEqual({ statusCode: 403, error: 'Forbidden', message: expect.any(String), code: 'test_account_forbidden' });
+  });
+
+  it('名单内但测试账户还没建过：带 X-Test-Account 头也是带代码的 403', async () => {
+    const owner = await seedUser('owner');
+    ownerIds = [owner];
+
+    const res = await asTest(get('/users/me', tokenFor(owner)));
+
+    expect(res.status).toBe(403);
+    expect(res.body.code).toBe('test_account_forbidden');
   });
 
   it('再次切换复用同一个账户，里面的数据不动', async () => {
@@ -159,6 +172,7 @@ describe.skipIf(!ds)('测试账户：切换、资料标记、注销拒绝（真
     const res = await post('/test-account/switch', tokenFor(stranger));
 
     expect(res.status).toBe(403);
+    expect(res.body.code).toBeUndefined();
     expect(await testAccounts()).toHaveLength(0);
   });
 
@@ -220,6 +234,7 @@ describe.skipIf(!ds)('测试账户：切换、资料标记、注销拒绝（真
     const res = await post('/test-account/reset', tokenFor(owner));
 
     expect(res.status).toBe(403);
+    expect(res.body.code).toBeUndefined();
     const n = await ds!.query('SELECT user_id, count(*)::int AS n FROM chat_messages GROUP BY user_id ORDER BY user_id');
     expect(n.map((r: { n: number }) => r.n)).toEqual([1, 1]);
   });
```

- [ ] **步骤 2：运行，确认失败**

```bash
(cd backend && ./node_modules/.bin/vitest run src/test-account/test-account.http.spec.ts src/plugins/plugins.page.http.spec.ts)
```

预期：2 条失败、28 条通过。失败的是「名单外的人带 X-Test-Account 头…」（响应体少了 `code`）和「名单内但测试账户还没建过…」（`expected undefined to be 'test_account_forbidden'`）。

- [ ] **步骤 3：放实现**

```diff
diff --git a/backend/src/session/session.service.ts b/backend/src/session/session.service.ts
index 18eae70..454b1d4 100644
--- a/backend/src/session/session.service.ts
+++ b/backend/src/session/session.service.ts
@@ -35,9 +35,9 @@ export class SessionService {
     if (user.status !== 1) throw this.invalid();
 
     if (testHeader !== '1') return user;
-    if (!this.testAccountOwners.includes(user.id)) throw new ForbiddenException(t('testAccount.forbidden'));
+    if (!this.testAccountOwners.includes(user.id)) throw this.testForbidden();
     const test = await users.findOne({ where: { isTest: true } });
-    if (!test) throw new ForbiddenException(t('testAccount.forbidden'));
+    if (!test) throw this.testForbidden();
     return test;
   }
 
@@ -45,6 +45,11 @@ export class SessionService {
     return new UnauthorizedException(t('auth.tokenInvalid'));
   }
 
+  // 客户端看到这个 code 才退回自己的账户；别的 403（例如插件没安装）不带
+  private testForbidden() {
+    return new ForbiddenException({ statusCode: 403, message: t('testAccount.forbidden'), error: 'Forbidden', code: 'test_account_forbidden' });
+  }
+
   // 建资料和赠点在同一个事务里；并发的首次请求只有插入成功的那个赠点
   private async createProfile(id: string, nickname: unknown): Promise<void> {
     await this.dataSource.transaction(async (em) => {
```

- [ ] **步骤 4：运行，确认通过**

```bash
(cd backend && ./node_modules/.bin/vitest run src/test-account/test-account.http.spec.ts src/plugins/plugins.page.http.spec.ts src/common/guards/jwt-auth.guard.spec.ts src/voice/voice-auth.spec.ts)
(cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json)
```

预期：4 个文件、42 条全部通过；类型检查没有输出。

- [ ] **步骤 5：勾上 tasks.md 的 1.1，提交**

```bash
git add backend/src/session/session.service.ts backend/src/test-account/test-account.http.spec.ts backend/src/plugins/plugins.page.http.spec.ts openspec/changes/fix-test-account-requests/tasks.md
git commit -m "后端：拒绝进入测试账户的 403 带专门的代码" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 2：手机发聊天消息走普通请求（tasks.md 1.2）

**文件：**
- 修改：`frontend/lib/services/api_service.dart`（`sendMessage`）
- 测试：新建 `frontend/test/api_service_chat_test.dart`；修改 `frontend/test/api_language_header_test.dart`

**接口：**
- 用到：`_dio` 的拦截器（测试账户头、语言、续期后重发、`extra['accountEpoch']` 对不上就取消）、`_accountEpoch`。
- 产出：`sendMessage(String content, {int inputType = 1, ChatContext? context})` 的签名和产出的事件不变。Task 3 往 `api_service_chat_test.dart` 里加一条测试。

`receiveTimeout` 必须是 `Duration.zero`（不限时）：手机切到后台时程序被暂停，回来时计时器先到点，正在收的回复会断掉。

- [ ] **步骤 1：放测试**

```diff
diff --git a/frontend/test/api_language_header_test.dart b/frontend/test/api_language_header_test.dart
index ea2ff27..1a07367 100644
--- a/frontend/test/api_language_header_test.dart
+++ b/frontend/test/api_language_header_test.dart
@@ -22,6 +22,12 @@ void main() {
     expect(http.requests.single.headers['Accept-Language'], 'en');
   });
 
+  test('发聊天消息也带当前语言', () async {
+    AppLanguage.current = 'en';
+    await ApiService().sendMessage('hi').drain<void>();
+    expect(http.requests.single.headers['Accept-Language'], 'en');
+  });
+
   test('语言切换后的下一个请求立刻用新语言', () async {
     http.body = {'resendAfterSeconds': 60};
     AppLanguage.current = 'en';
diff --git a/frontend/test/api_service_chat_test.dart b/frontend/test/api_service_chat_test.dart
new file mode 100644
index 0000000..58206e3
--- /dev/null
+++ b/frontend/test/api_service_chat_test.dart
@@ -0,0 +1,133 @@
+import 'dart:async';
+import 'dart:convert';
+import 'dart:typed_data';
+import 'package:dio/dio.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/services/api_service.dart';
+
+Uint8List _sse(List<Map<String, dynamic>> events) =>
+    utf8.encode([': \n\n', for (final e in events) 'data: ${jsonEncode(e)}\n\n'].join());
+
+// 假服务端：令牌有效才处理聊天消息，回复由用例给
+class _Server implements HttpClientAdapter {
+  // 重发时 dio 用的是同一个请求对象，所以记下当时的请求头
+  final sent = <({String path, Map<String, dynamic> headers})>[];
+  int handled = 0; // 真正处理了几条聊天消息
+  final expired = <String>{};
+  bool refreshRejected = false;
+  bool noCredits = false;
+  Future<void> Function()? onRefresh;
+  Stream<Uint8List> reply = Stream.value(_sse([{'type': 'done'}]));
+
+  @override
+  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
+    sent.add((path: options.path, headers: {...options.headers}));
+    ResponseBody json(int status, Object body) => ResponseBody.fromString(
+          jsonEncode(body),
+          status,
+          headers: {Headers.contentTypeHeader: ['application/json']},
+        );
+    if (options.path == '/auth/refresh') {
+      await onRefresh?.call();
+      return refreshRejected ? json(401, {'message': '过期'}) : json(200, {'accessToken': 'new-access', 'refreshToken': 'new-refresh'});
+    }
+    if (expired.contains(options.headers['Authorization'])) return json(401, {'message': 'Unauthorized'});
+    if (noCredits) return json(402, {'code': 'INSUFFICIENT_CREDITS'});
+    handled++;
+    return ResponseBody(reply, 200, headers: {Headers.contentTypeHeader: ['text/event-stream']});
+  }
+
+  @override
+  void close({bool force = false}) {}
+}
+
+void main() {
+  TestWidgetsFlutterBinding.ensureInitialized();
+  late _Server server;
+  var sessionExpiredCalls = 0;
+
+  setUp(() {
+    FlutterSecureStorage.setMockInitialValues({'access_token': 'own-access', 'refresh_token': 'own-refresh'});
+    server = _Server();
+    sessionExpiredCalls = 0;
+    ApiService().init(httpClientAdapter: server, onSessionExpired: () => sessionExpiredCalls++);
+  });
+
+  Future<List<Map<String, dynamic>>> send() => ApiService().sendMessage('明天三点开会').toList();
+
+  test('测试模式下发消息带 X-Test-Account', () async {
+    await ApiService().enterTestMode();
+    await send();
+    expect(server.sent.single.headers['X-Test-Account'], '1');
+  });
+
+  test('平时发消息不带 X-Test-Account', () async {
+    await send();
+    expect(server.sent.single.headers.containsKey('X-Test-Account'), isFalse);
+  });
+
+  test('令牌过期：续期后重发，服务端只处理一次，回复照常收到', () async {
+    server.expired.add('Bearer own-access');
+    server.reply = Stream.value(_sse([{'type': 'text', 'content': '好的'}, {'type': 'done'}]));
+
+    expect(await send(), [{'type': 'text', 'content': '好的'}, {'type': 'done'}]);
+
+    expect(server.sent.map((r) => r.path), ['/chat/messages', '/auth/refresh', '/chat/messages']);
+    expect(server.sent.last.headers['Authorization'], 'Bearer new-access');
+    expect(server.handled, 1);
+  });
+
+  test('令牌过期、续期被拒：通知会话过期，消息没有发出去', () async {
+    server.expired.add('Bearer own-access');
+    server.refreshRejected = true;
+
+    await expectLater(send(), throwsA(isA<DioException>()));
+
+    expect(sessionExpiredCalls, 1);
+    expect(server.handled, 0);
+  });
+
+  test('等续期的时候换了账户：不重发，免得写进另一个账户', () async {
+    server.expired.add('Bearer own-access');
+    server.onRefresh = ApiService().enterTestMode;
+
+    await expectLater(send(), throwsA(isA<DioException>()));
+
+    expect(server.sent.last.path, '/auth/refresh');
+    expect(server.handled, 0);
+  });
+
+  test('字被切在两段里：回复完整，没有乱码', () async {
+    const words = '好的，已经安排好了👌';
+    server.reply = Stream.fromIterable([
+      for (final byte in _sse([{'type': 'text', 'content': words}, {'type': 'done'}])) Uint8List.fromList([byte]),
+    ]);
+
+    expect((await send()).first['content'], words);
+  });
+
+  test('余额不足（402）：交给界面显示原来的横幅', () async {
+    server.noCredits = true;
+    expect(await send(), [{'type': 'error', 'code': 'insufficient_credits'}]);
+  });
+
+  // testWidgets 里的时间是假的，推进一分钟等于切到后台一分钟再回来：计时器会一起到点
+  testWidgets('回复途中切到后台一分钟再回来：照常收完', (tester) async {
+    final reply = StreamController<Uint8List>();
+    server.reply = reply.stream;
+    final events = <Map<String, dynamic>>[];
+    Object? error;
+    unawaited(ApiService().sendMessage('你好').forEach(events.add).catchError((Object e) { error = e; }));
+    reply.add(_sse([{'type': 'text', 'content': '好'}]));
+    await tester.pump();
+
+    await tester.pump(const Duration(minutes: 1));
+    reply.add(_sse([{'type': 'text', 'content': '的'}, {'type': 'done'}]));
+    unawaited(reply.close());
+    await tester.pump();
+
+    expect(error, isNull);
+    expect(events, [{'type': 'text', 'content': '好'}, {'type': 'text', 'content': '的'}, {'type': 'done'}]);
+  });
+}
```

- [ ] **步骤 2：运行，确认失败**

```bash
(cd frontend && flutter test test/api_service_chat_test.dart test/api_language_header_test.dart)
```

预期：6 条失败、5 条通过。失败的原因分别是：没有 `X-Test-Account`；401 直接抛出（两条）；换了账户后请求停在 `/chat/messages`；`FormatException: Unfinished UTF-8 octet sequence`；没有 `Accept-Language`。「平时不带」「余额不足」「切到后台一分钟」三条现在就通过，它们防的是改坏。

- [ ] **步骤 3：放实现**

```diff
diff --git a/frontend/lib/services/api_service.dart b/frontend/lib/services/api_service.dart
index 485b1ff..8b29662 100644
--- a/frontend/lib/services/api_service.dart
+++ b/frontend/lib/services/api_service.dart
@@ -486,30 +486,23 @@ class ApiService implements BillingApi {
   }
 
   Stream<Map<String, dynamic>> sendMessage(String content, {int inputType = 1, ChatContext? context}) async* {
-    final token = await _storage.read(key: 'access_token');
-    final client = Dio(BaseOptions(
-      baseUrl: AppConfig.apiBaseUrl,
-      headers: {
-        'Authorization': 'Bearer $token',
-        'Content-Type': 'application/json',
-        'Accept': 'text/event-stream',
-        'ngrok-skip-browser-warning': '1',
-      },
-      responseType: ResponseType.stream,
-      validateStatus: (status) => status != null && status < 400,
-    ));
-    if (_adapter != null) client.httpClientAdapter = _adapter!;
-
     try {
-      final response = await client.post(
+      final response = await _dio.post<ResponseBody>(
         '/chat/messages',
         data: {'content': content, 'inputType': inputType, if (context != null) 'context': context.toJson()},
+        options: Options(
+          headers: {'Accept': 'text/event-stream'},
+          responseType: ResponseType.stream,
+          // 不限时：切到后台超过时限再回来，计时器会先到点，正在收的回复就断了
+          receiveTimeout: Duration.zero,
+          extra: {'accountEpoch': _accountEpoch},
+        ),
       );
 
-      final stream = response.data.stream as Stream<List<int>>;
       String buffer = '';
-      await for (final chunk in stream) {
-        buffer += utf8.decode(chunk);
+      // 一个字可能被切在前后两段里，要连着解码
+      await for (final text in utf8.decoder.bind(response.data!.stream)) {
+        buffer += text;
         while (buffer.contains('\n\n')) {
           final idx = buffer.indexOf('\n\n');
           final line = buffer.substring(0, idx).trim();
```

- [ ] **步骤 4：运行，确认通过**

```bash
(cd frontend && flutter test test/api_service_chat_test.dart test/api_language_header_test.dart test/chat_context_test.dart test/chat_completed_replies_test.dart test/chat_status_test.dart test/chat_test_account_reset_test.dart)
(cd frontend && dart analyze lib/services test/api_service_chat_test.dart test/api_language_header_test.dart)
```

预期：32 条全部通过；分析只有 1 条原来就有的提示（`local_notifications_platform.dart:82`）。

- [ ] **步骤 5：勾上 tasks.md 的 1.2，提交**

```bash
git add frontend/lib/services/api_service.dart frontend/test/api_service_chat_test.dart frontend/test/api_language_header_test.dart openspec/changes/fix-test-account-requests/tasks.md
git commit -m "手机：发聊天消息走普通请求，带测试账户记号和语言，令牌过期自动续期" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 3：手机只在看到专门的代码时退回自己的账户（tasks.md 1.3）

**文件：**
- 修改：`frontend/lib/services/api_error.dart`、`frontend/lib/services/api_service.dart`
- 测试：`frontend/test/api_service_test_mode_test.dart`、`frontend/test/api_service_chat_test.dart`

**接口：**
- 用到：Task 1 的 `code: "test_account_forbidden"`；Task 2 之后聊天消息也经过 `_dio` 的拦截器。
- 产出：`bool isTestAccountForbidden(DioException error)`。

聊天消息按流接收，出错时 `response.data` 是还没读的流。只改判断条件的话，聊天时认不出这个代码，所以拦截器要先把它读成 JSON。

- [ ] **步骤 1：放测试**

```diff
diff --git a/frontend/test/api_service_chat_test.dart b/frontend/test/api_service_chat_test.dart
index 58206e3..bacd7f3 100644
--- a/frontend/test/api_service_chat_test.dart
+++ b/frontend/test/api_service_chat_test.dart
@@ -17,6 +17,7 @@ class _Server implements HttpClientAdapter {
   final expired = <String>{};
   bool refreshRejected = false;
   bool noCredits = false;
+  bool testForbidden = false; // 测试账户名单里已经没有我了
   Future<void> Function()? onRefresh;
   Stream<Uint8List> reply = Stream.value(_sse([{'type': 'done'}]));
 
@@ -34,6 +35,9 @@ class _Server implements HttpClientAdapter {
     }
     if (expired.contains(options.headers['Authorization'])) return json(401, {'message': 'Unauthorized'});
     if (noCredits) return json(402, {'code': 'INSUFFICIENT_CREDITS'});
+    if (testForbidden && options.headers['X-Test-Account'] != null) {
+      return json(403, {'message': '没有权限', 'code': 'test_account_forbidden'});
+    }
     handled++;
     return ResponseBody(reply, 200, headers: {Headers.contentTypeHeader: ['text/event-stream']});
   }
@@ -46,12 +50,18 @@ void main() {
   TestWidgetsFlutterBinding.ensureInitialized();
   late _Server server;
   var sessionExpiredCalls = 0;
+  var testSessionLostCalls = 0;
 
   setUp(() {
     FlutterSecureStorage.setMockInitialValues({'access_token': 'own-access', 'refresh_token': 'own-refresh'});
     server = _Server();
     sessionExpiredCalls = 0;
-    ApiService().init(httpClientAdapter: server, onSessionExpired: () => sessionExpiredCalls++);
+    testSessionLostCalls = 0;
+    ApiService().init(
+      httpClientAdapter: server,
+      onSessionExpired: () => sessionExpiredCalls++,
+      onTestSessionLost: () => testSessionLostCalls++,
+    );
   });
 
   Future<List<Map<String, dynamic>>> send() => ApiService().sendMessage('明天三点开会').toList();
@@ -98,6 +108,18 @@ void main() {
     expect(server.handled, 0);
   });
 
+  test('发消息时才发现不在名单里：回到自己的账户并通知界面，这条消息没有写进任何账户', () async {
+    await ApiService().enterTestMode();
+    server.testForbidden = true;
+
+    await expectLater(send(), throwsA(isA<DioException>()));
+
+    expect(await ApiService().isTestMode(), isFalse);
+    expect(testSessionLostCalls, 1);
+    expect(server.sent, hasLength(1));
+    expect(server.handled, 0);
+  });
+
   test('字被切在两段里：回复完整，没有乱码', () async {
     const words = '好的，已经安排好了👌';
     server.reply = Stream.fromIterable([
diff --git a/frontend/test/api_service_test_mode_test.dart b/frontend/test/api_service_test_mode_test.dart
index f2f3a17..cb23e9b 100644
--- a/frontend/test/api_service_test_mode_test.dart
+++ b/frontend/test/api_service_test_mode_test.dart
@@ -3,6 +3,7 @@ import 'dart:typed_data';
 import 'package:dio/dio.dart';
 import 'package:flutter_secure_storage/flutter_secure_storage.dart';
 import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/services/api_error.dart';
 import 'package:mysecretary/services/api_service.dart';
 
 class _Server implements HttpClientAdapter {
@@ -28,7 +29,10 @@ class _Server implements HttpClientAdapter {
     if (options.path.endsWith('/auth/logout')) return json(200, {'success': true});
     if (options.path.endsWith('/auth/account/delete')) return json(deleteStatus, {'success': true});
     if (options.path.endsWith('/test-account/switch') && switchRejected) return json(403, {'message': '不在名单内'});
-    if (testForbidden && options.headers['X-Test-Account'] != null) return json(403, {'message': '没有权限'});
+    if (testForbidden && options.headers['X-Test-Account'] != null) {
+      return json(403, {'message': '没有权限', 'code': 'test_account_forbidden'});
+    }
+    if (options.path.endsWith('/page')) return json(403, {'message': '请先安装这个插件'});
     final auth = options.headers['Authorization'] as String?;
     if (auth == null || expired.contains(auth.replaceFirst('Bearer ', ''))) return json(401, {'message': 'Unauthorized'});
     return json(200, {'id': '1'});
@@ -76,7 +80,7 @@ void main() {
     expect(server.requests.last.headers.containsKey('X-Test-Account'), isFalse);
   });
 
-  test('被移出名单（403）：回到我的账户并通知界面，令牌保留', () async {
+  test('被移出名单（403 带专门的代码）：回到我的账户并通知界面，令牌保留', () async {
     await ApiService().enterTestMode();
     server.testForbidden = true;
 
@@ -88,6 +92,18 @@ void main() {
     expect(sessionExpiredCalls, 0);
   });
 
+  test('测试模式下打开没安装的插件（别的 403）：照常报错，仍在测试账户', () async {
+    await ApiService().enterTestMode();
+
+    await expectLater(
+      ApiService().getPluginPage('ai-news'),
+      throwsA(predicate((Object e) => errorMessageOf(e) == '请先安装这个插件')),
+    );
+
+    expect(await ApiService().isTestMode(), isTrue);
+    expect(testSessionLostCalls, 0);
+  });
+
   test('切换失败：不记号、令牌不变', () async {
     server.switchRejected = true;
 
```

- [ ] **步骤 2：运行，确认失败**

```bash
(cd frontend && flutter test test/api_service_chat_test.dart test/api_service_test_mode_test.dart)
```

预期：1 条失败、18 条通过。失败的是「测试模式下打开没安装的插件（别的 403）…」（`Expected: true, Actual: <false>`，被退回了自己的账户）。聊天那条现在就通过，因为旧规则遇到任何 403 都退回；它防的是下一步只改判断、不读响应体。

- [ ] **步骤 3：放实现**

```diff
diff --git a/frontend/lib/services/api_error.dart b/frontend/lib/services/api_error.dart
index ab86cd5..540630b 100644
--- a/frontend/lib/services/api_error.dart
+++ b/frontend/lib/services/api_error.dart
@@ -47,3 +47,9 @@ bool isTaskNotFound(Object error) {
   final data = error.response?.data;
   return data is Map && data['code'] == 'task_not_found';
 }
+
+// 服务端拒绝进入测试账户（已经不在名单里）：403 并且带专门的代码。别的 403（例如插件没安装）不算
+bool isTestAccountForbidden(DioException error) {
+  final data = error.response?.data;
+  return error.response?.statusCode == 403 && data is Map && data['code'] == 'test_account_forbidden';
+}
diff --git a/frontend/lib/services/api_service.dart b/frontend/lib/services/api_service.dart
index 8b29662..5853580 100644
--- a/frontend/lib/services/api_service.dart
+++ b/frontend/lib/services/api_service.dart
@@ -44,7 +44,7 @@ class ApiService implements BillingApi {
   void Function()? _onTestSessionLost;
 
   // onSessionExpired：刷新 token 被后端明确拒绝（过期、改密、账号失效）时调用，用来把界面带回登录页
-  // onTestSessionLost：测试账户的刷新令牌被拒绝时，已经把我的令牌换回来了，用来让界面回到我的账户
+  // onTestSessionLost：已经不在测试账户名单里，记号已经去掉了，用来让界面回到我的账户
   // httpClientAdapter 只给测试用：让测试假装服务端
   void init({
     void Function()? on402,
@@ -95,6 +95,7 @@ class ApiService implements BillingApi {
         return handler.next(options);
       },
       onError: (e, handler) async {
+        await _readStreamedError(e.response);
         // 重发过的请求仍然 401 就原样抛出，不能一直续期重试
         if (e.response?.statusCode == 401 && e.requestOptions.extra['retried'] != true) {
           final refreshed = await _refreshToken();
@@ -108,7 +109,7 @@ class ApiService implements BillingApi {
           }
         }
         // 已经不在测试账户名单里：回到自己的账户
-        if (e.response?.statusCode == 403 && await leaveTestMode()) _onTestSessionLost?.call();
+        if (isTestAccountForbidden(e) && await leaveTestMode()) _onTestSessionLost?.call();
         if (e.response?.statusCode == 402) {
           _on402?.call();
         }
@@ -117,6 +118,17 @@ class ApiService implements BillingApi {
     ));
   }
 
+  // 发聊天消息按流接收，出错时响应体还没读出来；读成 JSON，后面的判断才和普通请求一样
+  Future<void> _readStreamedError(Response<dynamic>? response) async {
+    final body = response?.data;
+    if (body is! ResponseBody) return;
+    try {
+      response!.data = jsonDecode(await utf8.decodeStream(body.stream));
+    } catch (_) {
+      response!.data = null;
+    }
+  }
+
   Future<bool> _refreshToken() async {
     final refreshToken = await _storage.read(key: 'refresh_token');
     if (refreshToken == null) return false;
```

- [ ] **步骤 4：运行，确认通过**

```bash
(cd frontend && flutter test test/api_service_chat_test.dart test/api_service_test_mode_test.dart test/api_service_refresh_test.dart test/auth_test_account_test.dart test/plugin_page_test.dart test/plugin_api_test.dart test/plugins_provider_test.dart)
(cd frontend && dart analyze lib/services test/api_service_chat_test.dart test/api_service_test_mode_test.dart)
```

预期：123 条全部通过；分析只有那 1 条原来就有的提示。

- [ ] **步骤 5：勾上 tasks.md 的 1.3，提交**

```bash
git add frontend/lib/services/api_error.dart frontend/lib/services/api_service.dart frontend/test/api_service_chat_test.dart frontend/test/api_service_test_mode_test.dart openspec/changes/fix-test-account-requests/tasks.md
git commit -m "手机：只在服务端明确拒绝进入测试账户时退回自己的账户" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 4：网页只在看到专门的代码时退回自己的账户（tasks.md 1.4）

**文件：**
- 修改：`web/src/api.ts`（`authFetch`）
- 测试：`web/src/api.test.ts`、`web/src/testaccount.test.tsx`

**接口：**
- 用到：Task 1 的 `code: "test_account_forbidden"`；`toError` 已经把响应体的 `code` 放进 `ApiError.code`。
- 产出：无新接口。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/api.test.ts b/web/src/api.test.ts
index 7a92192..6d55f90 100644
--- a/web/src/api.test.ts
+++ b/web/src/api.test.ts
@@ -72,17 +72,24 @@ describe('api', () => {
     await Promise.all([api('/a'), api('/b')]);
     expect(urls().filter((u) => u === `${LOGIN}/auth/refresh`)).toHaveLength(1);
   });
-  it('测试模式下 403：回到自己的账户，原请求不重发；平时的 403 照常抛出', async () => {
+  it('测试模式下 403 带专门的代码：回到自己的账户，原请求不重发', async () => {
     const lost = vi.fn();
     onTestSessionLost(lost);
-    fetchMock.mockImplementation(async () => json(403, {}));
-    await expect(api('/x')).rejects.toMatchObject({ status: 403 });
-    expect(lost).not.toHaveBeenCalled();
     testMode.enter();
+    fetchMock.mockImplementation(async () => json(403, { code: 'test_account_forbidden' }));
     await expect(api('/x')).rejects.toMatchObject({ status: 403 });
     expect(lost).toHaveBeenCalledTimes(1);
     expect(testMode.on()).toBe(false);
-    expect(fetchMock).toHaveBeenCalledTimes(2);
+    expect(fetchMock).toHaveBeenCalledTimes(1);
+  });
+  it.each([['测试模式下', true], ['平时', false]])('%s别的 403（插件没安装）：照常抛出，账户不变', async (_, testing) => {
+    const lost = vi.fn();
+    onTestSessionLost(lost);
+    if (testing) testMode.enter();
+    fetchMock.mockImplementation(async () => json(403, { message: '请先安装这个插件' }));
+    await expect(api('/x')).rejects.toMatchObject({ status: 403, message: '请先安装这个插件' });
+    expect(lost).not.toHaveBeenCalled();
+    expect(testMode.on()).toBe(testing);
   });
   it('退出调登录服务；接口失败也算退出', async () => {
     testMode.enter();
diff --git a/web/src/testaccount.test.tsx b/web/src/testaccount.test.tsx
index 1b6d454..1334efd 100644
--- a/web/src/testaccount.test.tsx
+++ b/web/src/testaccount.test.tsx
@@ -211,13 +211,29 @@ describe('测试模式的界面', () => {
   });
   it('被移出名单后操作（403）：回到自己的账户，不去登录页', async () => {
     inTest();
-    intercept = (url, _, sub) => (url === '/api/billing/quota' && sub() === 't1' ? Promise.resolve(json({}, 403)) : undefined);
+    intercept = (url, _, sub) => (url === '/api/billing/quota' && sub() === 't1' ? Promise.resolve(json({ code: 'test_account_forbidden' }, 403)) : undefined);
     await open('/settings');
     await flush();
     expect(banner()).toBeNull();
     expect(testMode.on()).toBe(false);
     expect(gone).toHaveLength(0);
   });
+  it('打开没安装的插件（别的 403）：转到它的详情页，仍在测试账户，横条还在', async () => {
+    inTest();
+    intercept = (url) => {
+      if (url === '/api/plugins/ai-news/page') return Promise.resolve(json({ message: '请先安装这个插件' }, 403));
+      if (url !== '/api/plugins/ai-news') return undefined;
+      return Promise.resolve(json({
+        id: 'ai-news', name: '每日AI新闻', intro: '', icon: { glyph: '智', color: '#3B82F6' }, needsAccount: false, hasDailyCard: true, installed: false,
+        serviceName: null, connection: null, kind: 'plugin', mine: false, needsFix: false, description: '', dataLocation: '', willDo: [], cannotDo: [],
+      }));
+    };
+    await open('/plugin/ai-news');
+    expect(path()).toBe('/plugins/ai-news');
+    expect(button('安装')).toBeTruthy();
+    expect(banner()).toBeTruthy();
+    expect(testMode.on()).toBe(true);
+  });
 });
 
 describe('清空测试数据', () => {
```

- [ ] **步骤 2：运行，确认失败**

```bash
(cd web && ./node_modules/.bin/vitest run src/api.test.ts src/testaccount.test.tsx)
```

预期：2 条失败、38 条通过。失败的是「测试模式下别的 403（插件没安装）…」和「打开没安装的插件（别的 403）…」（`expected '/' to be '/plugins/ai-news'`）。

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/api.ts b/web/src/api.ts
index 076316f..b1c49b9 100644
--- a/web/src/api.ts
+++ b/web/src/api.ts
@@ -88,13 +88,14 @@ export async function authFetch(path: string, init: RequestInit = {}): Promise<R
       res = await send(path, init);
     }
   }
-  // 已经不在名单里：退回自己的账户，原请求不重发
-  if (res.status === 403 && testMode.on()) {
+  if (res.ok) return res;
+  const error = await toError(res);
+  // 已经不在名单里：退回自己的账户，原请求不重发。别的 403（例如插件没安装）不动账户
+  if (error.code === 'test_account_forbidden' && testMode.on()) {
     testMode.leave();
     testSessionLost();
   }
-  if (!res.ok) throw await toError(res);
-  return res;
+  throw error;
 }
 
 export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
```

- [ ] **步骤 4：运行，确认通过**

```bash
(cd web && ./node_modules/.bin/vitest run src/api.test.ts src/testaccount.test.tsx)
(cd web && ./node_modules/.bin/tsc -b --noEmit)
```

预期：40 条全部通过；类型检查没有输出。

- [ ] **步骤 5：勾上 tasks.md 的 1.4，提交**

```bash
git add web/src/api.ts web/src/api.test.ts web/src/testaccount.test.tsx openspec/changes/fix-test-account-requests/tasks.md
git commit -m "网页：只在服务端明确拒绝进入测试账户时退回自己的账户" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 5：整体检查（tasks.md 2.1、2.2，由主会话做）

**文件：** 不改代码。

- [ ] **步骤 1：全部测试**（后端跑完再跑手机）

```bash
(cd backend && ./node_modules/.bin/vitest run)
(cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json && npm run lint)
(cd web && ./node_modules/.bin/vitest run && npm run lint && npm run build)
(cd frontend && flutter test && dart analyze lib test)
openspec validate fix-test-account-requests --strict
```

预期：后端 2633 条通过、1 条跳过；网页 427 条通过；手机 1195 条通过；其余没有新增的错误或提示。

- [ ] **步骤 2：本机真实后端走一遍**

用仓库外的临时脚本：本机后端加新建的临时数据库，假的登录服务和大模型，手机代码经过逐字节转发的代理，网页用 Chrome 打开。逐项核对：

1. 手机在测试账户里说「明天三点开会」：消息、任务、扣点都在测试账户，本人账户三样都没变。
2. 手机的令牌过期后发消息：能收到回复，消息只有一条。
3. 手机在测试账户里打开没安装的插件：提示要先安装，仍在测试账户。
4. 不在名单里的人带着测试记号发消息：回到自己的账户，两边都没有这条消息。
5. 网页在测试账户里打开没安装的插件：停在插件详情页，横条还在。
6. 网页不在名单里却带着测试记号：回到自己的账户，不去登录页。

- [ ] **步骤 3：勾上 tasks.md 的 2.1、2.2，写上各自的通过数，提交**
