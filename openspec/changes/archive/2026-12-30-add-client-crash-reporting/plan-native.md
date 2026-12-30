# 原生崩溃采集 Implementation Plan（第二个 PR）

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development 和 superpowers:test-driven-development。

**Goal:** Android、iOS 上一次的原生崩溃和无响应，下次打开时带堆栈补报。

**Spec:** `specs/ops/client-crash-reporting/spec.md`；决策见 `design.md` D6。`plan.md` 的 Global Constraints 全部适用。

**决定：** 原生代码只负责取出系统给的原始记录交给 Dart，解析放在 Dart（可单元测试，不加 protobuf 依赖）。原始记录不离开设备：Dart 只取调用帧，存进上报队列后删除原始记录。

## 接口契约扩展（在 plan.md 的契约上增加）

帧 `{ fn?, file, line, col, id? }`，`file` 新增三种：

| file | 用途 | line | col | id |
|---|---|---|---|---|
| `java:<类全名>`（`^java:[A-Za-z0-9_.$]{1,180}$`） | Java 帧 | 源码行号（未知 0） | 0 | 无 |
| `so:<库名>`（`^so:[A-Za-z0-9_.+-]{1,80}$`） | Android 原生帧 | 0 | 库内偏移（0 到 2^40） | build id |
| `macho:<二进制名>`（`^macho:[A-Za-z0-9_.+-]{1,80}$`） | iOS 帧 | 0 | 二进制内偏移（0 到 2^40） | 二进制 UUID |

- `id`：可省略，`^[0-9A-Fa-f-]{8,64}$`，只用于 `so:` 和 `macho:`。
- `fn`：有函数名用函数名（偏移在 col 里）；没有时用 `+0x<十六进制偏移>`（fn 字符集要允许开头的 `+`）。
- 类型名：Java 异常用异常类全名；原生崩溃 `AndroidNativeCrash.SIG<号>`；无响应 `AndroidANR`；iOS 崩溃 `iOSCrash.SIG<号>`（无信号号时 `iOSCrash`）；iOS 卡死 `iOSHang`；系统没给堆栈的退出 `AndroidCrash`。

后端改写（stack 行仍是 `    at <fn> (<路径>:<line>:<col>)`）：
- 应用代码：`java:com.curryxu.*` 写成 `类全名.class`；`so:libapp.so`、`so:libflutter.so`、`macho:Runner`、`macho:App`、`macho:Flutter` 写成二进制名。
- 其余写成 `node_modules/java/<类>.class`、`node_modules/so/<库>`、`node_modules/macho/<二进制>`，让分诊跳过。
- 有 id 的二进制在 message 追加一行 `二进制 <名> <id>`，每个二进制一次，最多 8 个。id 转小写、去掉原有 `-` 后按 10 位用 `-` 分段（否则被分诊脱敏抹掉）；查符号时去掉 `-` 再比。超过 8 个时应用的二进制优先。
- Java 类名后面固定加 `.class`：直接接行号时，以 Token、Session、Signature、User 等结尾的类名会被分诊脱敏当成键值对，行号被抹掉、指纹跳过该帧。
- `fn` 以 `_kDart` 开头（代表整块 Dart 代码的占位符号）时换成 `+0x<col 的十六进制>`。
- 消息首行里的 `AndroidNativeCrash.SIG<号>`、`iOSCrash.SIG<号>` 把常见信号号换成信号名（如 `SIG11` 写成 `SIGSEGV`，按各自系统的编号），否则分诊把数字归一后不同信号指纹相同；不认识的号保留原样。客户端仍发信号号。

## Task 1: 后端接受原生帧
Files: `backend/src/client-errors/report.ts`、`stack.ts`、`client-errors.service.ts` 及测试。
按上面的契约扩展；原有限制不变（30 帧、16KB、其他字段）。测试：三种帧的校验通过和拒绝（含非法字符、超范围、`so:` 以外带 id）、改写结果、`二进制` 行、经分诊 `parse`/`redact`/`withhold`/`fingerprint` 后内容原样且指纹按应用帧区分。

## Task 2: App 采集
Files: `frontend/lib/services/crash/native_crash.dart`（解析和收集）、`tombstone.dart`、测试；`android/app/src/main/kotlin/.../`（新文件放崩溃处理器和通道，`MainActivity` 只调一行）、`proguard-rules.pro`；`ios/Runner/CrashDiagnostics.swift`（新，要加进 Xcode 工程）、`AppDelegate.swift`；`crash_reporter.dart` 增加接收已组好记录的入口。

Android：
- `onCreate` 里装 `Thread.setDefaultUncaughtExceptionHandler`：把异常类全名、每个栈帧的类、方法、行号（**不写消息，不写 cause 的消息**）、版本号、时间写进 `filesDir` 下一个文件，再交还原来的处理器。有 cause 时取最内层 cause 的类名和栈。
- API 30+：`setProcessStateSummary(版本号字节)`；通道方法返回上次之后的退出记录：reason、status（信号号）、timestamp、版本（来自 processStateSummary，没有为空）、trace（原生崩溃 API 31+ 为字节，ANR 为字节；合计超过 8MB 的不给）。
- 通道方法 `clear`：删 Java 崩溃文件，Dart 存进队列后才调。
- `proguard-rules.pro`：`-dontobfuscate`、`-dontoptimize`（否则函数被内联、行号变成指令位置）、`-keepattributes SourceFile,LineNumberTable`。

iOS（部署版本 15.0）：订阅 `MXMetricManager`，`didReceive(_: [MXDiagnosticPayload])` 把 `jsonRepresentation()` 写进 Application Support 下的文件；通道方法 `collect` 返回这些文件，`clear` 按文件名删除，Dart 存进队列后才调。旧接口在新 SDK 标了废弃，接受告警。

Dart：
- 启动时先收一次、存进队列，再统一补发；入队时按时间升序，超过 10 条丢最旧的；iOS 另外在回到前台时不用再收。只在发布版、Android 和 iOS。
- 超过 7 天的记录丢弃并删除。同一条退出记录只报一次（记下已处理到的时间点，比当前时间还晚时当作 0；首次运行也要处理最近 7 天的）。
- 只处理 reason = 崩溃(4)、原生崩溃(5)、ANR(6)；划掉、内存回收、更新安装等一律忽略。有 Java 文件时忽略同一时刻附近（60 秒内）的 reason=4 记录。
- tombstone：手写最小 protobuf 读取，只取崩溃线程（`Tombstone.tid`=字段 6，`threads`=字段 16 的 map，`Thread.current_backtrace`=字段 4，`BacktraceFrame`：rel_pc=1、function_name=4、function_offset=5、file_name=6、build_id=8），字段号以 AOSP `tombstone.proto` 为准，实现时用 WebFetch 再核对一遍。内存、日志缓冲、命令行、abort_message 等字段跳过不读。测试自己编码样例，含内存和日志字段，断言它们不出现在结果里。
- ANR 文本：只取 `"main"` 线程的帧行（`at 类.方法(文件:行)` 和 `native: #NN pc <hex> <路径> (<符号>+<偏移>)`）。
- MetricKit JSON：只读 `crashDiagnostics`、`hangDiagnostics` 里的 `callStackTree`（`threadAttributed` 的那条，没有则第一条；沿 `subFrames` 展开）和 `diagnosticMetaData` 的 `signal`、`appVersion`。帧取 `binaryName`、`binaryUUID`、`offsetIntoBinaryTextSegment`。异常原因、终止原因、内存区域信息一律不读。帧顺序：栈顶（出错处）在前。
- 版本号不合契约时用当前版本。

验证：`flutter test`、`dart analyze lib test`、`flutter build apk --release --no-pub` 能构建、`flutter build ios --simulator --no-codesign` 能构建。能在 iOS 模拟器上启动且不崩。MetricKit 模拟器不投递，Android 没有系统镜像：真机验证项写进 tasks.md，不勾。

## Task 3: 符号文件和换算脚本
实际做法以 design.md D6 为准（发版流水线存成 Actions 构建产物，不附到 release）。

Files: `deploy/symbolicate.sh`、`deploy/save-ios-symbols.sh`、`deploy/ci/android-release.sh`、`.github/workflows/release-android.yml`、`deploy/tests/` 下对应测试、`deploy/README.md`、`frontend/SETUP.md`。
- 发版流水线把未剥离的 `libapp.so`、`libflutter.so`（arm64 及其他打进包的架构，实现时在本机构建里找到实际路径）打成 `symbols.zip` 作为同一个 release 的第二个资产；`mysecretary.apk` 资产名和 Latest 行为不变；找不到符号文件时让发版失败。
- `save-ios-symbols.sh`：本机 Release 构建后把 dSYM 按 UUID 存到 `~/.mysecretary-symbols/ios/`。
- `symbolicate.sh <Issue 正文文件> <符号目录>`：按「二进制 名 id」行（id 去掉 `-`）找符号，iOS 用 `atos`，Android 用 NDK 的 `llvm-symbolizer`；找不到的帧原样输出。用本机构建的真实产物核对至少一个地址。
