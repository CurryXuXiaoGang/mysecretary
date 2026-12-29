# 客户端崩溃上报 Implementation Plan（第一个 PR：后端、网页、Dart）

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development 和 superpowers:test-driven-development。

**Goal:** 发布版的 App（Dart 层）和网页版出错时上报到后端，后端记成可分诊的 ERROR 日志。

**Spec:** 本目录 `specs/ops/client-crash-reporting/spec.md`、`specs/auth/session-guard/spec.md`；决策见 `design.md`。
原生层（tasks.md 3.3、3.4、3.6）在第二个 PR，不在本计划里。

## Global Constraints

- 上报里只有错误类型名、堆栈帧、平台、版本号、页面模板、发生时间。不含错误消息原文、任何用户内容和用户标识。仓库和 Issue 都是公开的。
- 测试先行：先写测试、跑出失败，再写实现。报告里贴红和绿的输出。
- 后端：`cd backend && ./node_modules/.bin/vitest run <文件>`（不要用 `npx vitest`）；提交前 `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json` 和 `npm run lint`。编译目标较旧，不用 `Array.prototype.at`、`new Error(msg, { cause })`。数据库测试连本机 PostgreSQL。
- 网页：`cd web && npm test && npm run lint && npm run build`。
- App：`cd frontend && flutter test <文件>`；静态检查用 `dart analyze lib test`（中文路径下 `flutter analyze` 会崩），改过的文件不能新增提示。代码里不写死中文界面文字。
- 前后端整套测试按顺序跑，不并行。
- 提交信息用中文，结尾 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`；只 `git add` 本任务的文件；不推送；不动 `openspec/changes/add-usage-analytics/`。

## 接口契约（三个任务共用）

`POST /api/client-errors`，免登录（`@Public()`），成功返回 204。请求体：

```json
{
  "platform": "android | ios | web",
  "type": "StateError",
  "frames": [{ "fn": "ChatPage.build", "file": "package:mysecretary/pages/chat/chat_page.dart", "line": 12, "col": 5 }],
  "page": "/task/:id",
  "appVersion": "1.0.0",
  "occurredAt": "2026-12-29T01:02:03.000Z"
}
```

| 字段 | 限制（不符合返回 400） |
|---|---|
| `platform` | 三个枚举之一 |
| `type` | `^[A-Za-z0-9_.$<>]{1,80}$` |
| `frames` | 数组，0 到 30 项 |
| `frames[].fn` | 可省略；`^[A-Za-z0-9_.$<>#\[\]-]{0,120}$` |
| `frames[].file` | `^(package:[A-Za-z0-9_./-]+|dart:[A-Za-z0-9_./-]+|/assets/[A-Za-z0-9_-]+\.js)$`，最长 200，不许含 `..` |
| `frames[].line`、`col` | 0 到 10000000 的整数 |
| `page` | `^/[A-Za-z0-9_:/-]{0,60}$` |
| `appVersion` | `^\d{1,4}\.\d{1,4}\.\d{1,4}(\+\d{1,10})?$` |
| `occurredAt` | ISO 8601 |

多出来的字段丢弃。本接口不走全局 ValidationPipe，用 zod 校验（`backend/src/client-errors/report.ts`），嵌套超过 5 层直接 400；请求体上限 16KB。

客户端规则（网页和 App 一样）：
- 函数名里的空格换成 `_`（`<anonymous closure>` → `<anonymous_closure>`），去掉不在上表字符集里的字符；类型名去掉泛型参数里的空格等，清洗后为空用 `Error`。
- 函数名除 `<anonymous closure>` 和开头的 `new ` 外还带空格的（拼进来的文字），整个 `fn` 省略，帧保留（App）。
- 网页上报请求不带凭证（`credentials: 'omit'`）；App 用独立的 `Dio`，不带令牌和 Cookie。
- 本机队列最多 10 条、超过 7 天丢弃；204 和 400 删除，网络失败、429、5xx 保留，下次启动补发。
- 同一次运行里同一处错误只发一次；键是 `类型 + 第一个应用帧的文件、行和列`。
- 上报过程里的任何异常都吞掉，不再产生上报，不给用户任何提示。
- 只在发布版启用。

---

### Task 1: 后端接口、限流、堆栈处理（tasks.md 1.1、1.2、2.1、2.2、2.3）

**Files:**
- Create: `backend/src/client-errors/client-errors.module.ts`、`client-errors.controller.ts`、`client-errors.service.ts`、`rate-limit.ts`、`stack.ts`，以及各自的 `*.spec.ts`
- Modify: `backend/src/app.module.ts`（引入模块）

**Interfaces / 要求：**
- 控制器用 `@Public()`、`@HttpCode(204)`，不读用户、不记 IP 到日志。
- 限流（内存，时钟可注入）：同一 IP（`req.ip`，`app.setup.ts` 已设 `trust proxy`）每小时 20 条，全部每小时 60 条，超出 429；IP 表要能清掉过期项，不能无限长。
- 每个北京时间自然日最多 5 个互不相同的错误记 ERROR（键：平台、类型、第一个应用帧的文件名和函数名）；第 6 种起只记 WARN、仍返回 204。已经在当天名单里的那 5 种照常记 ERROR。
- 记录写法：`logger.error(message, stack, 'ClientCrash')`（Nest `Logger`）。`message` 第一行 `客户端崩溃 <platform> <type>`，第二行 `版本 <appVersion> / 页面 <page> / 发生于 <occurredAt>`。`stack` 每帧一行 `    at <fn> (<路径>:<line>:<col>)`，没有 fn 时 `    at <路径>:<line>:<col>`。
- 路径改写：`package:mysecretary/…` 原样（应用代码）；`package:<别的>/…` → `node_modules/<别的>/…`；`dart:<库>` → `node_modules/dart/<库>`。这样分诊的「跳过 node_modules」规则直接生效。
- 网页帧（`/assets/x.js`）：用 `node:module` 的 `SourceMap`（`findOrigin`，行列从 1 起）读 `<WEB_DIR 或 cwd/web-dist>/assets/x.js.map` 换算，目录取法和 `web-static.ts` 一致。读文件前按契约的字符集校验文件名（防路径穿越）；解析过的 map 缓存起来。换算成功用源文件路径（去掉开头的 `../`，含 `node_modules/` 的从那里截起）和原名（没有原名就不写 fn，不用压缩名）。换算不了：保留行列，文件名去掉构建哈希（`index-AbC123_x.js` → `index.js`，Vite 的哈希是最后一个 `-` 段的 8 个字符，可含 `-` 和 `_`，按末尾 `-[A-Za-z0-9_-]{8}\.js` 处理）。
- 模块不加数据库表、不加依赖。

**测试要覆盖：** 不带令牌 204；缺 `type`、`type` 含空格返回 400 且不记 ERROR；多余的 `message` 字段不出现在任何日志里；第 21 条（同 IP）和第 61 条（全部）429，过一小时恢复；第 6 种只记 WARN，跨北京时间零点恢复；Dart、网页（换算成功和失败）样例的输出文本；路径穿越的文件名 400。
source map 换算用仓库里现造的小样例（测试里写一个 `.js.map` 到临时目录即可），另外做一次真实核对：在 `web/` 跑一次带 `--sourcemap hidden` 的 `vite build` 到临时目录，用产物里某个位置验证换算出的源文件和行号，把过程写进报告（不提交产物）。
**和分诊对齐（tasks 2.3）：** 写一个测试，`import` `deploy/lambda/error-triage/redact.mjs` 的 `redactRecord`、`withholdIfSuspicious` 和 `fingerprint.mjs` 的 `fingerprint`（后端 vitest 能不能直接 import 仓库根下的 `.mjs` 先试；不行就用 `await import()` 绝对路径），对本模块产出的 message 和 stack 断言：内容原样、`withheld` 为 false；换页面和版本指纹不变；换平台、类型、出错位置指纹变。注意 `backend` 的 CI 只在改 `backend/` 时跑，这个测试读 `deploy/lambda/` 下的文件是允许的。

---

### Task 2: 网页版上报（tasks.md 4.1、4.2、4.3）

**Files:**
- Create: `web/src/crash.ts`、`web/src/crash.test.ts`、`web/src/pageTemplate.ts`（和它的测试）
- Modify: `web/src/main.tsx`、`web/vite.config.ts`、`web/src/vite-env.d.ts`

**要求：**
- `pageTemplate(pathname)`：把路径换成 `App.tsx` 里声明的路由模板（`/task/:id`、`/plugins/:id`、`/plugin/:id`、其余原样），不认识的一律 `/`。（下一个变更的使用统计也用它。）
- `installCrashReporting()`：挂 `window` 的 `error` 和 `unhandledrejection`；返回给 `createRoot` 用的 `onUncaughtError`（同样上报，并保留 `console.error`）。启动时补发队列。只在 `import.meta.env.PROD` 时由 `main.tsx` 调用。
- 解析 `error.stack`：Chrome（`    at fn (https://host/assets/x.js:1:2)`、`at https://…`、`at async fn`）、Firefox 和 Safari（`fn@https://…:1:2`）。只保留本站 `/assets/*.js` 的帧，`file` 用路径部分；一个本站帧都没有就丢弃（扩展、跨域脚本）。
- 不上报：`ApiError`（`./api`）、`AbortError`、图片等资源加载失败（`error` 事件没有 `error` 对象的）、非 `Error` 的 Promise 拒绝原因（没有堆栈）。
- 发送：`fetch('/api/client-errors', { method: 'POST', keepalive: true, headers: {'Content-Type':'application/json'}, body })`，不经过 `api.ts`（避免续期逻辑）。队列放 `localStorage` 的 `crashQueue`。
- 版本号：`vite.config.ts` 用 `define` 注入 `__APP_VERSION__`，取构建日期 `YYYY.M.D`（符合契约的版本格式；镜像构建里没有 git）。`build.sourcemap: 'hidden'`。
- 测试覆盖：各浏览器样例解析；过滤 `ApiError`、无本站帧丢弃；离线保留、204 和 400 删除、429 和 500 保留；同一处只发一次；请求体里没有错误消息原文；上报内部抛错不外泄。
- 收尾：`npm test`、`npm run lint`、`npm run build`，确认 `dist/assets/` 里有 `.js.map` 且 `.js` 末尾没有 `sourceMappingURL`。

---

### Task 3: App 的 Dart 层上报（tasks.md 3.1、3.2、3.7）

**Files:**
- Create: `frontend/lib/services/crash/crash_reporter.dart`、`frontend/lib/services/crash/stack_parser.dart`、`frontend/lib/services/page_tracker.dart`，对应测试 `frontend/test/crash_reporter_test.dart`、`crash_stack_parser_test.dart`、`page_tracker_test.dart`
- Modify: `frontend/lib/main.dart`

**要求：**
- `page_tracker.dart`：一个进程内的当前页面模板（默认 `/`），`main.dart` 里监听 `router.routerDelegate`，用 `router.routerDelegate.currentConfiguration.fullPath`（go_router 14 给的是模板，如 `/task/:id`；实现时用测试核实 ShellRoute 内外都对）。`router` 现在在 `build` 里每次新建，监听要挂在实际使用的实例上且不重复挂。下一个变更的使用统计也用它。
- `stack_parser.dart`：解析 Dart 堆栈行 `#3      Foo.bar (package:mysecretary/x.dart:12:5)`，列号可缺（记 0），跳过 `<asynchronous suspension>`，最多 30 帧。
- `CrashReporter`：依赖可注入（发送函数、版本号读取、平台名、时钟），默认发送用独立的 `Dio`（`AppConfig.apiBaseUrl`，不带令牌拦截器，超时 10 秒）。队列放 `shared_preferences` 的 `crash_queue`。先存后发。
- 不上报：`DioException`、`SocketException`、`HttpException`、`TimeoutException`、`WebSocketException`、`HandshakeException` 及 `FlutterErrorDetails.silent == true` 的；`NetworkImageLoadException`。
- 类型名取 `error.runtimeType.toString()` 再清洗。Flutter 框架错误用 `details.exception` 和 `details.stack`（stack 为空时照样报，frames 为空）。
- `main.dart`：在 `WidgetsFlutterBinding.ensureInitialized()` 之后、别的初始化之前装 `FlutterError.onError`（先调原来的处理，保留默认打印）和 `PlatformDispatcher.instance.onError`（返回原处理的返回值，没有原处理返回 false，保持现有打印行为），只在 `kReleaseMode`；装好后补发队列（不 await，不拖慢启动）。安装函数单独写在 `crash_reporter.dart` 里便于测试。
- 只有 Android 和 iOS 上启用。
- 测试覆盖：两类钩子的错误都进队列；过滤网络类；离线保留、204 和 400 删除、429 保留；10 条和 7 天上限；同一处只发一次；请求体里没有 `toString()` 的消息原文；版本号读不到时用 `0.0.0`；发送函数抛错不外泄；页面模板在任务详情页是 `/task/:id`。
- **Dart 发布版堆栈格式核实：** 用 `dart compile exe` 编一个抛异常的小程序（放 `/tmp`），把打印出的堆栈贴进报告，确认 AOT 下仍有函数名、文件和行号，且解析器能解出来。

## Self-review

规格「App 和网页版上报程序错误」→ Task 2、3；「内容不含用户内容」→ 契约加各任务测试；「记成可分诊的错误」「网页堆栈换算」「限流」→ Task 1；「离线和重复」→ 契约的客户端规则；「原生崩溃」→ 第二个 PR。
