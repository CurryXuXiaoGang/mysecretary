## Context

- 后端云端日志是单行 JSON；`$.level = "error"` 的记录由订阅送进分诊 Lambda（`deploy/lambda/error-triage/`），脱敏、按「context + 消息首行 + 第一个应用代码帧」算指纹、去重、开 Issue，每天最多 10 个新 Issue。
- 分诊只认 `    at 函数 (文件:行:列)` 这种帧。Dart 是 `#0  函数 (package:…:行:列)`，Firefox 和 Safari 是 `函数@网址:行:列`，原样送过去会算不出代码位置，被扣留时整段堆栈还会丢掉。
- 目标仓库是**公开**的。脱敏按密钥、邮箱、数字的形状识别，认不出普通中文内容。
- 客户端现状：`frontend/lib/main.dart` 只有 `runApp`；`web/src/main.tsx` 只有 `createRoot().render()`。App 发布构建不带 `--obfuscate`、`--split-debug-info`。网页由后端容器提供，CSP `connect-src 'self'` 已允许同源上报。
- 隐私政策在 curryxu 仓库（`apps/auth/src/legal/content/`），需要配合补充设备端错误信息的说明。

## Goals / Non-Goals

**Goals:** 程序出错时（含 Android 和 iOS 原生层）主人能在 Issue 里看到是哪个平台、哪个版本、出错的堆栈；复用现有分诊，不新增运维面。

**Non-Goals:** 见 proposal「不做什么」。另外不追求准确的发生次数：客户端每次运行只报一次，限流超出的直接丢。

## Decisions

### D1 自建接口接现成分诊，第三方作为备选

| | 自建 | Sentry 云端 |
|---|---|---|
| Dart、网页 | 有 | 有 |
| 原生堆栈 | 用系统自带能力拿到；地址堆栈要本机换算 | 自动符号化 |
| 要写的原生代码 | Kotlin 和 Swift 各一段 | 基本不用 |
| 费用 | 无 | 免费档每月 5000 个错误、1 人 |
| 隐私政策 | 补一句 | 新增第三方和出境接收方（美国或德国） |
| 进现有 Issue 流程 | 直接进 | 另接集成 |

选自建：不新增第三方，直接进现有分诊。换方案的条件：原生崩溃多到手工换算嫌烦，或要给外部用户用。
**这一条要主人拍板**；若选 Sentry，本变更的接口、堆栈处理、原生部分都不做，任务要重写。

### D2 不发错误消息原文

异常消息经常带着出错时的数据（解析失败会引用原文，聊天和任务内容就在里面），而 Issue 是公开的。只发类型名和代码位置。
放弃：发消息后靠脱敏（认不出中文内容）；按类型白名单放行消息（要维护清单，第一版不值得）。代价见 Risks。

### D3 一个免登录接口，不分两套

内容里本来就没有用户数据，登录换不来什么，还会让登录页、启动阶段、令牌过期时的错误报不上来。不记用户编号。客户端也不带身份：网页 `fetch` 设 `credentials: 'omit'`（同站请求默认带登录 Cookie），App 用独立的 `Dio`，不挂令牌拦截器。
放弃：登录和未登录两个接口。

### D4 后端重新拼出记录，不转发客户端的文本

本接口只收 `platform`、`type`、`frames[]`、`page`、`appVersion`、`occurredAt`，每项按字符集和长度校验（函数名和路径不许空格，帧最多 30 个；路径只认 `package:`、`dart:`、本站 `/assets/*.js`，原生帧只认由字母数字和 `._+-` 组成的二进制名或 Java 类名；二进制 UUID、build id 只认十六进制和连字符）。这样匿名请求没法把一段话塞进公开 Issue。第一个 PR 只接受 `package:`、`dart:`、`/assets/*.js` 三种路径，原生帧和二进制标识的校验随原生层在第二个 PR 加。

实现上：
- 用 zod 校验（`client-errors/report.ts`），不走全局 `ValidationPipe`：后者会逐层递归多余字段，匿名请求用深嵌套能让它爆栈。
- 本接口请求体上限 16KB。
- 请求体解析失败（4xx）换成 `HttpException`，不记 ERROR：解析在登录守卫之前，错误消息里会带请求原文。这一处在 `app.setup.ts`，对所有接口生效。
- 页面里漏换的纯数字段，后端再换成 `:id`。

记录写法：`logger.error(消息, 堆栈, 'ClientCrash')`
- 消息首行 `客户端崩溃 <平台> <类型>`（参与指纹），次行 `版本 / 页面 / 发生时间`（不参与指纹）。
- 帧统一成 `    at 函数 (路径:行:列)`。非应用代码的帧路径改成 `node_modules/<包>/…`，这样分诊现有的「跳过 node_modules」规则直接生效，Lambda 不用改、`ops` 栈不用重新部署。

放弃：改 `fingerprint.mjs` 认 Dart 格式（要手动部署 ops 栈，规则分两处）。

### D5 网页用 source map，在后端换算

Vite 设 `build.sourcemap: 'hidden'`，map 随 `web-dist` 进镜像；后端用 Node 自带的 `module.SourceMap` 换算，文件名按 `^[A-Za-z0-9_-]+\.js$` 校验后才读。map 只给后端读，静态托管对 `/assets/*.map` 返回 404（`web-static.ts`）。
函数名只用换算出来的原名，没有就不写（压缩名每次构建都变，会打乱指纹）。换算不了时去掉文件名里的哈希。
放弃：不上传 map、只看压缩堆栈（看不懂）；Issue 里留压缩位置事后人工换算（下次发版后旧 map 就没了）。

App 的 Dart 堆栈不用处理：没开混淆的发布版应当自带函数名、文件和行号（推断，实现时实测，任务 3.5）。

### D6 原生层：用系统自带能力，下次启动时补报

| 层 | 来源 | 堆栈 |
|---|---|---|
| Flutter 框架错误 | `FlutterError.onError` | Dart |
| Dart 未捕获异步错误 | `PlatformDispatcher.instance.onError` | Dart |
| Android Java 异常 | 默认未捕获异常处理器写本机文件，再交还系统 | Java，各版本都有 |
| Android 原生崩溃 | `ApplicationExitInfo`，API 31 起带 tombstone（protobuf） | 模块名、偏移、build id，系统库带函数名 |
| Android 无响应 | `ApplicationExitInfo`，API 30 起带 trace 文本 | 只取主线程的帧行 |
| iOS 崩溃、卡死 | MetricKit 的崩溃和卡死诊断 | 二进制名、二进制 UUID、偏移 |

- Java 崩溃在退出记录里没有 trace，所以要自己挂处理器；同一次崩溃以处理器的记录为准，退出记录里的 `REASON_CRASH` 不再报。
- tombstone 里还带内存转储和日志缓冲区（可能含用户内容），**只解析线程的调用帧字段**，用很小的手写解析读这几个字段号，不引入 protobuf 依赖。
- `libapp.so` 没有 SONAME 又直接从安装包加载，系统给的文件名只有 `…/base.apk`：本应用安装包里带构建编号的帧认作 `libapp.so`（包里其他库都有 SONAME）。
- 启动时先把原生记录存进上报队列，再统一补发：断网时补发要等超时，期间再崩会盖掉还没收的 Java 文件。存好之后才删原始文件，中途退出最多重报一次，不会丢。
- 补报的记录不知道当时停在哪一页，页面写 `/unknown`。
- R8 在 Flutter 发布构建里默认开启，Java 名字会被改掉，函数会被内联，行号会变成指令位置。在 `proguard-rules.pro` 加 `-dontobfuscate`、`-dontoptimize` 并保留行号（仓库公开，混淆没有保密价值），用不到的代码照样删；代价是 APK 从 63.5MB 变成 64.0MB。放弃：保存 mapping 再事后还原。
- iOS 用 `MXMetricManager`（iOS 14 起；iOS 15 起诊断报告下次启动即送达）。它在 iOS 27.3 SDK 标了废弃，替代品只支持 iOS 27 起；本工程最低 iOS 15，先用旧接口，接受编译告警。
- 原生帧统一写成 `at 函数或+偏移 (二进制:0:0)`，让分诊照常认；二进制 UUID / build id 放在消息次行。没有函数名时指纹随版本变化，一个版本开一个 Issue，接受。
- 换算：`deploy/symbolicate.sh` 在本机读 Issue 里的帧，iOS 用 `atos` 加 dSYM，Android 用 `llvm-symbolizer` 加符号库。本机构建后用 `deploy/save-symbols.sh` 把 iOS 的 dSYM（按 UUID）和 Android 未剥离的库（按 build id，取自 `merged_native_libs`）存到本机固定目录。CI 发版的 Android 符号目前没有保存，所以 CI 包里 `libapp.so` 等本次编译出的库换算不了；保存方式待主人决定。实测 `libflutter.so` 在 CI 包和本机同版本构建里 build id 相同，本机存过就能换算。

### D7 限流和去噪

限额见规格，计数放内存（单任务服务，不依赖 Redis）。每天 5 种的上限是给分诊的 10 个名额留一半给后端错误。
客户端过滤网络类异常和接口错误响应（`DioException`、`SocketException`、超时、App 的 `RecipeInvalidException`、网页的 `ApiError` 和 `AbortError`）、框架标了 `silent` 的错误、堆栈里没有本站脚本的网页错误。

### D8 离线

先写本机（App 用 `shared_preferences`，网页用 `localStorage`）再发；启动时补发。App 的发送用独立的网络客户端，不经过带令牌刷新的那个，避免在出错路径上再触发登录逻辑。网页用 `fetch` 的 `keepalive`，并设 `credentials: 'omit'`。
- 同一次运行里的去重键是类型加第一帧的文件、行和列（压缩后的网页代码很多处在同一行）。打包后的网页分不出应用帧和依赖帧，同一位置抛出的不同错误一次运行里只报一个。
- App 的页面模板取 `router.routerDelegate.state.fullPath`：`currentConfiguration.fullPath` 不含 `push` 打开的页面。
- App 装钩子时先读一次版本号，出错时「先存」不用再等平台调用；补发轮到某条时先确认它还在队列里，避免重复发。

## 图

```mermaid
flowchart LR
  App["Flutter App"]:::chg --> EP["client-errors 接口"]:::add
  Web["网页版"]:::chg --> EP
  EP -- "ERROR 日志" --> CW["CloudWatch"]:::same
  CW --> Triage["错误分诊 Lambda"]:::same
  Triage --> GH["GitHub Issues"]:::same
  Guard["全局鉴权守卫"]:::same -. "@Public" .- EP
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

```mermaid
sequenceDiagram
  participant C as 客户端
  participant B as client-errors
  participant L as 日志与分诊
  rect rgba(250, 204, 21, 0.3)
  C->>C: 抓到错误，过滤，本机存一份
  C->>B: POST /api/client-errors
  B->>B: 校验、限流、换算和改写堆栈
  B->>L: ERROR ClientCrash
  B-->>C: 204（删本机那份）
  end
  L->>L: 脱敏、指纹、开 Issue（现有）
```

| 改动点（位置） | 改什么 | 任务 |
|---|---|---|
| Flutter App | 全局钩子、上报服务、Android 和 iOS 原生采集、符号脚本 | 3 |
| 网页版 | 全局钩子、上报模块、source map | 4 |
| `client-errors` 接口（新增） | 校验、限流、堆栈改写和换算 | 1、2 |

界面不变，无需线框和原型。

## Risks / Trade-offs

- [MetricKit 在模拟器上不投递，系统分析开关是否影响投递未核实] → 只能真机验收；拿不到时记录实际情况，改用 Xcode 里的崩溃日志。
- [自写 Java 处理器和系统记录重复] → 见 D6 的取舍规则。
- [没有错误消息，有些问题只看行号定位不了] → 类型加行号先用着；真遇到定位不了的，再按类型放行消息，单独开变更。
- [匿名接口被刷] → 限流和每天 5 种；内容只能是代码标识符形状。最坏情况是当天客户端上报名额被占完，公开仓库多几个垃圾 Issue。App 的帧后端核对不了真伪。
- [分诊改写堆栈时的脱敏规则误伤路径] → 任务 2.3 用分诊的脱敏函数跑样例确认原样通过。
- [启动极早期的错误（钩子装上之前）和原生插件内部错误抓不到] → 钩子放在 `main` 最前面；接受剩余部分。
- [白屏时网页没有提示] → 本次只管上报，兜底页面另说。
- [分诊栈没开或被停用] → 上报只落日志，不开 Issue；现状如此。

## Migration Plan

1. curryxu 仓库先改隐私政策并上线。
2. 合并本变更：后端和网页随流水线部署；App 随发布流水线出新包。无数据库改动，无 IAM 改动。
3. 回滚：回退提交即可；已开的 Issue 保留。
