## Why

现在只有后端的 ERROR 日志会被分诊成 GitHub Issue。App 和网页版出错时后端什么都收不到，主人只能靠自己撞见。
目前只有主人一个用户，正是先把上报链路接上的时候：不用兼容旧版 App，量也小。

## What Changes

- 后端新增一个**免登录**的上报接口 `POST /api/client-errors`，校验后记成 ERROR 日志，走现成的错误分诊（脱敏、去重、每日上限、开 Issue）。分诊 Lambda 不改。
- 上报内容只有：错误类型名、代码位置（堆栈帧）、平台、App 版本、页面模板、发生时间。**不含错误消息原文**、任何用户内容和用户标识。
- App（Flutter）抓框架错误和未捕获的异步错误；网页版抓未捕获错误、Promise 拒绝和 React 渲染错误。只在发布版里上报。
- 原生层尽量带堆栈，下次打开时补报：Android 用系统的进程退出记录（原生崩溃、无响应的 trace）加一个 Java 未捕获异常处理器；iOS 用系统的 MetricKit 崩溃和卡死诊断。
- Android 发布包关掉代码混淆（保留压缩），让 Java 堆栈直接可读；原生地址堆栈在本机用符号文件换算，发版流水线把 Android 符号存成保留 90 天的构建产物，本机构建的包自己存。
- 报不出去时存在本机，下次打开再发；同一错误一次运行只发一次；后端按 IP、总量、每天不同错误数三层限流。
- 网页版构建生成 source map，后端收到上报时换算回源文件和行号。
- 隐私政策补一句「设备上的崩溃信息」（政策在 curryxu 仓库，单独开变更，先于本功能上线）。

## 不做什么

- 不接 Sentry、Firebase Crashlytics 或其他第三方 SDK。
- 不做使用统计、性能监控、操作路径记录、截图。
- 原生地址堆栈不做服务端自动符号化，用本机脚本换算。
- 不上传内存内容、系统日志。
- 不抓「没抛错但结果不对」的问题，也不上报网络和接口错误（接口的 5xx 后端自己有日志）。
- 不加出错后的兜底页面，界面不变。
- 不抓登录服务（curryxu.com）网页上的错误，它在另一个仓库。
- App 的 Dart 代码不开混淆，不做 split-debug-info。

## Capabilities

### New Capabilities

- `ops/client-crash-reporting`：App 和网页版的错误上报：抓什么、报什么、怎么限流、离线怎么办。

### Modified Capabilities

- `auth/session-guard`：公开路由清单增加 `POST /client-errors`。

## Impact

- 后端：新模块 `client-errors`（接口、限流、堆栈转换、source map 换算）；不加表、不加依赖（source map 用 Node 自带能力）。
- App：新增上报服务，`main.dart` 装全局钩子；Android（Kotlin）和 iOS（Swift）各加一段原生代码和通道。
- 符号：本机构建后用 `deploy/save-symbols.sh` 存 iOS dSYM 和 Android 未剥离的库；`release-android.yml` 把 Android 未剥离的库存成构建产物（保留 90 天，不进 release）。
- 网页：`main.tsx` 装钩子，新增上报模块；`vite.config.ts` 开 source map。
- 分诊（`deploy/lambda/error-triage`）和 CloudFormation：不改。
- 基线文档：`openspec/prd.md`（能力地图 `ops` 一行）和 `openspec/arch.md`（模块表、公开路由红线）要改，任务里包含；`openspec/design.md` 不改。
- 业务使用数据不在本变更里，见 `add-usage-analytics`（排在本变更之后，复用离线队列和页面模板）。
- 仓库外：curryxu 仓库的隐私政策中英文和版本号（改版本号会让三个站要求重新确认协议）。
