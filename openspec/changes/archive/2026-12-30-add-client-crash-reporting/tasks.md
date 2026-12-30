## 1. 后端接口

- [x] 1.1 新建 `client-errors` 模块和 `@Public()` 的 `POST /api/client-errors`，按 design D4 校验字段；HTTP 测试覆盖：不带令牌返回 204、格式不对返回 400、多余字段不进日志
- [x] 1.2 三层限流（IP 每小时 20、全部每小时 60、每天 5 种）；测试覆盖第 21 条、第 61 条返回 429，第 6 种只记 WARN，跨天恢复

## 2. 后端堆栈处理

- [x] 2.1 把帧改写成分诊认识的格式，非应用代码归到 `node_modules/<包>/`；测试用 Dart、Chrome、Firefox、Java、Android 原生、iOS 六种样例核对输出（第一个 PR 已做 Dart 和网页帧；Java、Android 原生、iOS 三种随原生层在下一个 PR）
  - 归档时核对：Java、Android 原生、iOS 三种帧的样例测试随 #151 合入（`backend/src/client-errors/stack.spec.ts`）。
- [x] 2.2 用 `module.SourceMap` 换算网页帧，文件名校验防路径穿越，换算不了时去掉哈希；测试用一次真实 `vite build` 的产物核对源文件和行号
- [x] 2.3 用分诊的 `redactRecord`、`withholdIfSuspicious`、`fingerprint` 跑样例记录：内容原样、不扣留；换页面和版本指纹不变，换平台、类型或出错位置指纹变

## 3. App

- [x] 3.1 上报服务：组装字段、页面模板、类型过滤、本机队列（10 条、7 天）、每次运行去重、独立网络客户端；单元测试覆盖离线保留、204 和 400 删除、429 保留、消息原文不在请求体里
- [x] 3.2 `main.dart` 最前面装 `FlutterError.onError`（保留默认打印）和 `PlatformDispatcher.instance.onError`，只在发布版启用，启动时补发；组件测试验证两类错误都进队列
- [x] 3.3 Android：Java 未捕获异常处理器、进程退出记录（tombstone 只取调用帧、ANR 只取主线程）、`-dontobfuscate`、`-dontoptimize`（dexdump 核对行号等于源码行号）；单元测试用样例 tombstone 核对不含内存和日志字段；发布版 APK 能构建
- [ ] 3.3.1 需主人在手机上验收（Android）：发布版分别制造 Java 崩溃、原生崩溃（Android 12 及以上）和无响应（Android 11 及以上），重新打开后各收到一条且只一条，原生崩溃里应用的库显示为 `libapp.so`、`libflutter.so`；从最近任务里划掉后重新打开不上报（本机没有模拟器系统镜像，未实跑）
  - 未做。主人 2026-12-30 决定先通过，真机验收以后再做，步骤见 crash-acceptance.md（不在仓库里）。2026-12-30 只在 Android 14 模拟器上断网预演过一部分（划掉不上报、Dart 错误、Java 崩溃、原生崩溃各一次），无响应没走通，不算真机验收。
- [x] 3.4 iOS：订阅 MetricKit 诊断，取出错线程的帧；单元测试用样例 JSON；模拟器上放一份样例诊断文件，启动后经通道取到、解析正确、文件已删
- [ ] 3.4.1 需主人在手机上验收（iPhone）：发布版触发一次原生崩溃（或用 Xcode 的模拟投递），重新打开后收到一条，出错处在第一帧、偏移能换算出函数名；诊断可能在启动后才送到，那就要再打开一次才上报
  - 未做。主人 2026-12-30 决定先通过，真机验收以后再做，步骤见 crash-acceptance.md（不在仓库里）。
- [ ] 3.5 构建发布版 APK，连本机后端触发一个测试错误，确认帧里有函数名、文件和行号（不满足就回到 design D5 补符号化方案）（2026-12-29：`flutter build apk --release --no-pub` 能构建出未签名的包；本机没有连接设备，也没有模拟器系统镜像，未实跑）
  - 未做。主人 2026-12-30 决定先通过，真机验收以后再做，步骤见 crash-acceptance.md（不在仓库里）。
- [ ] 3.6 `deploy/symbolicate.sh`、本机存 dSYM 和 Android 库的脚本、发版流水线把 Android 符号存成构建产物（90 天）：均已完成。剩下需主人验收：用真机上报的帧换算出函数名
  - 未做。主人 2026-12-30 决定先通过，真机验收以后再做，步骤见 crash-acceptance.md（不在仓库里）。
- [x] 3.7 `flutter test`、`dart analyze` 通过

## 4. 网页版

- [x] 4.1 上报模块（同 3.1 的规则，`localStorage`、`fetch keepalive`）；单元测试覆盖过滤 `ApiError`、无本站帧丢弃、离线保留
- [x] 4.2 `main.tsx` 挂 `error`、`unhandledrejection` 和 `createRoot` 的 `onUncaughtError`，只在生产构建启用；`vite.config.ts` 开 `sourcemap: 'hidden'`
- [x] 4.3 `npm test`、`npm run lint`、`npm run build` 通过；生产构建连本机后端，三类错误各触发一次，日志里是源文件和行号

## 5. 文档和上线

- [x] 5.1 curryxu 仓库单独开变更：隐私政策中英文第（八）项补「App 和网页版出错时发送错误类型、代码位置（含系统记录的崩溃堆栈）、平台、版本号和页面，不含您的内容和账号信息，可能整理成公开 Issue」，升版本号；线上接口返回新版本
  - curryxu.com 的协议版本 2026-12-29 已发布，隐私政策里有客户端错误信息的内容。
- [x] 5.2 更新 `openspec/prd.md` 能力地图、`openspec/arch.md` 模块表和公开路由红线、`openspec/config.yaml` 里的公开接口清单、`docs/architecture.md`；对照代码核对
- [ ] 5.3 上线后用手机和网页各触发一次（临时调试入口不合并进主分支，或用本机发布版连线上），确认 Issue 里有平台、版本、页面、代码位置且没有任何个人内容
  - 未做。主人 2026-12-30 决定先通过，真机验收以后再做，步骤见 crash-acceptance.md（不在仓库里）。
