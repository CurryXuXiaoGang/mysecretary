## Context

动机和范围见 [proposal.md](proposal.md)。这里只写现状和约束。

**iOS 工程现状（已读文件核实）**

- `frontend/ios/Runner/AppDelegate.swift`：在 `didFinishLaunchingWithOptions` 里用 `window?.rootViewController as! FlutterViewController` 注册两个原生通道——日历（`syncEvents`）和时区（`getTimezone`）。Flutter 官方的 UIScene 迁移文档把这个写法列为会崩溃的反例。
- `frontend/ios/Runner/Info.plist`：没有 `UIApplicationSceneManifest`，仍用 `UIMainStoryboardFile`；`SceneDelegate.swift` 在工程里，但没有被任何配置引用。
- Flutter 官方文档（https://docs.flutter.dev/release/breaking-changes/uiscenedelegate）：Apple 要求 UIKit 应用采用 UIScene 生命周期，用 Xcode 27（iOS 27 SDK）构建的未迁移应用启动即崩；Flutter 工具只自动迁移没改过的 `AppDelegate`。本机 Xcode 是 27.3，所以必须手工迁移。实测迁移前的构建在 iOS 26.5 模拟器上能正常启动（notes.md），崩溃应只出现在 iOS 27 系统上，本机没有 iOS 27 运行时，无法在模拟器上复现。
- 日历：`AppDelegate.swift:65` 用 `store.requestAccess(to: .event)`，这个接口从 iOS 17 起已弃用；苹果文档（`EKEventStore.requestAccess(to:completion:)`）写「On iOS 17 and later, this method doesn't prompt for access and immediately calls the completion block with an error」，但实测在 iOS 26.5 模拟器上它会弹出「完整访问日历」的系统请求（notes.md），文档和实测不一致，旧版 iOS 17 上的表现本机无法验证。引导页（`onboarding_page.dart:247`）用 permission_handler 申请 `calendarWriteOnly`，只能拿到「仅添加」。同步要先读专属日历里的旧事件再删掉，「仅添加」读不到，会留下重复事件。
- 日历专属日历创建：`newCal.source = store.defaultCalendarForNewEvents?.source`，来源为空或保存失败时，`try?` 吞掉错误，随后仍按成功计数返回。
- 任务提醒：`task_reminder_scheduler.dart:48` 的 `_supported` 默认只有 Android；`local_notifications_platform.dart` 的初始化只传了 Android 设置，在 iOS 上 `flutter_local_notifications` 会抛 `ArgumentError`（插件源码 `flutter_local_notifications_plugin.dart:120`）；`AppDelegate` 没有设置通知中心代理，前台不显示通知（插件 README 的 iOS setup）。
- iOS 待发通知上限：插件 README「iOS pending notifications limit」写明 iOS 只保留最近设置的 64 条。
- 插件：iOS 工程用 Swift Package 管理大部分插件（`project.pbxproj` 里有 `FlutterGeneratedPluginSwiftPackage`），`Podfile.lock` 只列没有 SPM 支持的插件，不是过期。`permission_handler_apple` 9.7.0 在 SPM 下按 `Info.plist` 里的用途说明键决定启用哪些权限（`Package.swift`）：`NSCalendarsFullAccessUsageDescription` 启用完整访问，`NSMicrophoneUsageDescription` 启用麦克风，通知默认启用；所以现有 `Info.plist` 够用，不需要在 Podfile 里加权限宏。
- 流水线：`.github/workflows/ci.yml` 的 `changes` 任务调用 `deploy/ci/changes.sh` 输出各组 true/false，`ci-ok.sh` 接受任意个结果参数；没有任何 iOS 构建。
- 环境（实施前）：本机 Xcode 27.3，模拟器只有 iOS 26.5 运行时，没有 Flutter SDK（`~/.zshrc` 的 PATH 指向的 `~/development/flutter` 不存在，任务 1.1 已装好）；已知这台 Mac 连不上线上域名（TLS 被重置），模拟器和 Mac 共用网络。

## Goals / Non-Goals

**Goals：**
- 在 Xcode 27 下构建的 iOS 版本能启动，并在模拟器和自己的 iPhone 上跑通聊天、语音、日历同步、任务提醒。
- 任何以后只改 Android 而弄坏 iOS 编译的 PR，会在 PR 上被拦住。

**Non-Goals：**
- 不改后端，不改界面设计规范和令牌，不新增页面和控件。
- 不处理充值、上架、签名发布、启动屏闪白、录音被系统弹窗打断（见 proposal「不做什么」）。
- CI 的 iOS 构建只证明「能编译」，不证明「能启动」；启动是否正常靠模拟器验收（有真机再补一遍）。

## Decisions

### D1：手工按官方文档迁移 UIScene，两个通道改在引擎初始化回调里注册

`AppDelegate` 实现 `FlutterImplicitEngineDelegate`，在 `didInitializeImplicitFlutterEngine` 里注册插件，并用 `engineBridge.applicationRegistrar.messenger()` 创建日历和时区两个通道；`Info.plist` 加官方文档给出的 `UIApplicationSceneManifest`，场景代理指向工程里已有的 `SceneDelegate`；通知中心代理在 `didFinishLaunching` 里设置（见 D4）。

放弃的方案：
- 让 Flutter 工具自动迁移：工具只处理没改过的 `AppDelegate`，这里改过，会只给警告。
- 先用 Xcode 26 构建回避：本机只有 Xcode 27.3，且只是推迟。
- 把两个通道搬进一个自己的 Flutter 插件：迁移本身不需要，改动面更大。

### D2：日历授权和专属日历的处理全部放在原生通道里

`syncEvents` 先读 `EKEventStore.authorizationStatus(for: .event)`：已完整访问就继续；未决定或「仅添加」就申请完整访问（iOS 17 及以上用 `requestFullAccessToEvents`，更低版本用 `requestAccess(to: .event)`）；拒绝或受限返回 `PERMISSION_DENIED`。事件存储每次同步新建，不复用，因为官方文档要求授权前读过数据的存储必须 `reset()`。专属日历依次尝试在默认日历所在账户、设备本地账户下创建，第一个成功的为准，都失败就返回 -1（Dart 侧 `(count ?? 0) >= 0` 已把 -1 当失败，与 Android 一致）；写入失败的事件不计数。

改用明确的新接口，是因为旧接口在不同系统版本上的表现并不确定（文档说不弹窗，实测会弹），新接口的行为有文档保证，且能区分「仅添加」和完整访问。

放弃的方案：改用未被使用的 `device_calendar` 插件：同步的删旧写新、按备注标记匹配的逻辑已经是原生实现，换插件要重写并重新验证 Android 一致性，收益不大。

### D3：引导页只在 iOS 上把日历授权换成完整访问，Android 不动

`onboarding_page.dart` 里 iOS 申请 `Permission.calendarFullAccess`，Android 仍然是 `calendarWriteOnly`（映射到 Android 的写日历权限，行为不变）。不新增 `NSCalendarsWriteOnlyAccessUsageDescription`，因为 iOS 不再申请「仅添加」；同时现有的完整访问用途说明键会让 permission_handler 启用对应权限。

### D4：任务提醒在 iOS 上复用同一套调度，平台差异放进平台层

- `_supported` 默认改为 Android 或 iOS。
- `ReminderPlatform` 增加一个「待发上限」属性：Android 为无上限，iOS 为 64；`_apply` 在筛出符合条件的任务后按开始时刻排序，只取前 N 条。上限放在平台层而不是调度器里判断平台，是为了用假平台就能测。
- `LocalNotificationsPlatform`：初始化补 iOS 设置，三项「初始化时申请权限」都关掉，权限只由现有的 `permission_handler` 流程（开关、引导页）申请，符合规格「不在启动时弹窗」；通知详情补 iOS 的横幅、列表、声音，保证前台也显示；`canScheduleExact` 在 iOS 上返回 true，「精确提醒未开启」的提示就不会出现；`updateChannelName` 在 iOS 上本来就是空操作。
- `AppDelegate` 在 `didFinishLaunching` 里设置通知中心代理，前台通知和点击回调才能到达插件。

放弃的方案：iOS 上缩短提醒窗口（比如只排 3 天）来避开 64 条：窗口与规格的 7 天不一致，也不能保证低于上限；直接按开始时刻取最早的 64 条更精确。

### D5：新增一组「iOS 构建」PR 检查，不签名

- `deploy/ci/changes.sh` 增加输出 `frontend_ios`：改动涉及 `frontend/` 下除 `frontend/android/`、`frontend/android_backup/`、`frontend/test/` 和 `*.md` 之外的路径，或涉及 `.github/` 时为 true。
- `ci.yml` 新增 `ios-build` 任务：macOS 运行器，Flutter 固定 3.47.2（与现有前端任务一致），`flutter pub get --enforce-lockfile`，`flutter build ios --release --no-codesign`；并入 `ci-ok` 的 `needs` 和参数列表。`ci-ok.sh` 接受任意个结果，不用改。
- 运行器用 `macos-26`（标准运行器，Xcode 26.6，SDK 是 iOS 26.5）。放弃 `xcode-27` 标签：它在 GitHub 的镜像清单里有，但这个仓库上 PR #99 的任务 15 分钟没分到运行器（「The job was not acquired by Runner of type hosted」）。代价是 CI 用的不是 Xcode 27，只能证明用 26.6 能编译；Xcode 27 下的编译和 iOS 27 上的启动靠本机和手机验证。
- 仓库是公开仓库，macOS 运行器不额外计费。

放弃的方案：只在本机写个脚本检查：问题的根源就是没有人会去跑它。

### D6：验收在 DeviceHub 里的模拟器上做，连本地后端

这台 Mac 连不上线上域名，模拟器和 Mac 共用网络，所以模拟器验收用本地后端（`--dart-define=API_BASE_URL=http://localhost:3000/api`；Dart 的网络请求不走系统的传输安全策略，已在模拟器上实测明文访问本机地址返回 200，见 notes.md）。Xcode 27 用 `DeviceHub.app` 代替了 Simulator.app，系统弹窗、通知横幅都能在里面点。作者目前没有真机，所以验收以模拟器为准，有真机时再按同样的清单补一遍。验收项清单见 tasks.md 第 7 组。

### 前端界面：无新增控件，iOS 多出已有的任务提醒入口

读过 `settings_page.dart` 的「系统」分组和 `onboarding_page.dart` 的日历步骤：两处的任务提醒入口都按 `status.supported` 决定显不显示，iOS 放开支持后自然出现，不改布局和令牌。线框：

<table>
<tr><th>改前（iOS）</th><th>改后（iOS）</th></tr>
<tr>
<td><pre>
「我的」页 · 系统
+ 语言              简体中文 >
+ 系统日历权限   允许写入任务到系统日历 >
+
</pre></td>
<td><pre>
「我的」页 · 系统
+ 语言              简体中文 >
+ 系统日历权限   允许写入任务到系统日历 >
+ [1 任务提醒   任务开始时发一条通知   开关]
+
</pre></td>
</tr>
<tr>
<td><pre>
引导页 · 日历权限一步
+ 标题、说明
+ 日历卡片
+   授权日历权限 (按钮)
+
</pre></td>
<td><pre>
引导页 · 日历权限一步
+ 标题、说明
+ 日历卡片
+   [2 授权日历权限 (按钮，iOS 申请完整访问)]
+ [3 任务提醒卡片
+     开启任务提醒 (按钮)]
+
</pre></td>
</tr>
</table>

- [1 任务提醒行]：新增（iOS 上）。Android 上原本就有，不变。
- [2 授权日历权限按钮]：修改。外观不变，iOS 上申请的权限从「仅添加」改为完整访问，系统弹窗的文案随之变化。
- [3 任务提醒卡片]：新增（iOS 上）。Android 上原本就有，不变。

### 日历页空状态：放不下时可以滚动，不再溢出

读过 `calendar_page.dart` 的任务列表部分：选中日期没有任务时，用 `SliverFillRemaining` 默认配置放空状态（72 像素的圆圈、一行标题、一行提示，加起来约 140 像素），剩余高度比这小就溢出。给它加上「内容按自身高度排版」的配置：剩余高度够时仍然居中，不够时整页可以向上滚动。

<table>
<tr><th>改前（屏幕偏矮）</th><th>改后（屏幕偏矮）</th></tr>
<tr>
<td><pre>
日历页 · 当天没有任务
+ 月历
+ 今天
+   (圆圈)
+   暂无安排
+   ~~~~ 溢出条 ~~~~
+ 输入条
</pre></td>
<td><pre>
日历页 · 当天没有任务
+ 月历
+ 今天
+   [4 (圆圈)
+   暂无安排
+   通过聊天添加任务，可滚动看全]
+ 输入条
</pre></td>
</tr>
</table>

- [4 空状态]：修改。外观和文字不变，放不下时可以滚动，不再被截断。

### 后端：无需画图

本变更不触碰后端模块、接口、数据表和处理流程。

### iOS 启动与原生通道（迁移前后）

```mermaid
sequenceDiagram
  participant OS as iOS 系统
  participant AD as AppDelegate
  participant SD as SceneDelegate
  participant E as Flutter 引擎
  participant D as Dart
  OS->>AD: didFinishLaunching
  rect rgba(250, 204, 21, 0.3)
  Note over AD: 改前：在这里取 window.rootViewController 注册通道，Xcode 27 下取不到会崩
  AD->>AD: 改后：设置通知中心代理
  end
  rect rgba(250, 204, 21, 0.3)
  OS->>SD: 改后：按场景清单创建场景
  end
  AD->>E: 隐式引擎初始化完成
  rect rgba(250, 204, 21, 0.3)
  AD->>E: 改后：注册插件，用引擎的 messenger 创建日历和时区通道
  end
  D->>E: getTimezone / syncEvents
```

### iOS 日历同步的授权与写入流程

```mermaid
sequenceDiagram
  participant D as Dart
  participant N as 原生通道
  participant EK as EventKit
  D->>N: syncEvents(事件, 时间窗口)
  rect rgba(250, 204, 21, 0.3)
  N->>EK: 读取授权状态
  alt 已完整访问
    N->>N: 继续
  else 未决定或仅添加
    N->>EK: iOS 17+ 申请完整访问 / 更低版本申请日历访问
  else 拒绝或受限
    N-->>D: PERMISSION_DENIED
  end
  N->>EK: 找或建「我的秘书」日历（来源：默认账户，其次本地）
  alt 建不出来
    N-->>D: -1（失败）
  end
  end
  N->>EK: 删除专属日历里带标记的旧事件
  N->>EK: 写入新事件
  N-->>D: 成功写入的条数
```

### 改动点清单

| 位置 | 改什么 | 任务 |
|---|---|---|
| `frontend/ios/Runner/AppDelegate.swift` | UIScene 迁移，通道改在引擎初始化回调里注册 | 2.1 |
| `frontend/ios/Runner/Info.plist`、`SceneDelegate.swift` | 加场景清单并接入场景代理 | 2.2 |
| `frontend/ios/Runner/AppDelegate.swift`（日历） | 授权状态判断与完整访问申请 | 4.1 |
| `frontend/ios/Runner/AppDelegate.swift`（日历） | 专属日历依次尝试默认账户、本地账户，创建失败返回 -1，失败事件不计数 | 4.2 |
| `frontend/lib/pages/onboarding/onboarding_page.dart` | iOS 申请完整访问 | 4.3 |
| `frontend/lib/services/task_reminder/task_reminder_scheduler.dart` | 支持 iOS，按平台上限截取 | 5.1 |
| `frontend/lib/services/task_reminder/reminder_platform.dart`、`local_notifications_platform.dart` | 待发上限属性；iOS 初始化、通知详情、精确闹钟恒为可用 | 5.1、5.2 |
| `frontend/ios/Runner/AppDelegate.swift`（通知） | 设置通知中心代理 | 5.3 |
| `frontend/lib/pages/calendar/calendar_page.dart` | 空状态按内容高度排版，放不下时可滚动 | 8.1 |
| `deploy/ci/changes.sh`、`deploy/tests/test_ci_changes.sh` | 新增 `frontend_ios` 输出 | 3.1 |
| `.github/workflows/ci.yml` | 新增 `ios-build` 任务并入 `ci-ok` | 3.2 |

## Risks / Trade-offs

- **UIScene 迁移的细节在本机未验证**：本机还没有 Flutter，官方文档读自网页。→ 任务 1.2 先在迁移前跑一次基线构建，2.3 在模拟器验证启动；`UIMainStoryboardFile` 是否保留以构建和启动结果为准。
- **权限开关依赖 Info.plist 键**：SPM 下 permission_handler 靠 Info.plist 键启用权限，若解析失败，申请会直接返回「永久拒绝」。→ 验收时第一次申请日历、通知就能看出；失败时设置环境变量 `PERMISSION_HANDLER_VERBOSE=1` 看启用了哪些。
- **iOS 16 及以下的日历分支本机无法验证**：本机模拟器只有 iOS 26.5。→ 该分支只是保留原来就在用的旧接口调用；自己的 iPhone 版本较高，不影响验收；如果以后要支持旧系统再补验证。
- **CI 只能证明能编译，证明不了能启动**：Actions 运行器上的 Xcode 版本未必是 27。→ 启动验收靠任务 2.3 和第 7 组；这一点在 `branch-protection` 规格里只要求「能编译通过」，不夸大。
- **提醒数量上限**：App 超过 7 天没打开、期间任务又超过 64 条时，较晚的任务要等下次打开 App 才有通知。→ 与 Android 过期通知的处理一致，规格的第 3 个场景写明了补上的时机。
- **当前工作区路径含中文**：`flutter analyze` 在中文路径下已知会崩，iOS 构建也可能受影响。→ 构建、运行和 analyze 都在路径不含中文的临时 worktree 里做（任务 1.2、6.4）。
- **免费开发者账号签名 7 天过期**（如果用的是免费账号）：到期后要重新用 Xcode 安装。→ 写进 SETUP。
- **未使用的 `device_calendar` 依赖仍留在 iOS 构建里**：→ 首次构建若被它阻塞，只在那时删除。

## 与旧文档不一致的地方

- `openspec/prd.md` 第 1 节「平台」、第 3 节 `notification` 行、第 5 节平台范围表「任务到点通知 / 没做」、第 6 节「iOS 上的支付宝充值、苹果内购、任务到点通知」：任务通知改为两个平台都有，其余不变。
- `openspec/arch.md` 第 6 节工作流清单：新增 iOS 构建检查，并注明它只证明能编译。
- `openspec/specs/notification/task-reminder/spec.md` 的 Purpose 写着「目前只覆盖 Android」：delta 不改 Purpose，要在同步规格时手工改。
- `openspec/config.yaml` 的 context 里「并在 Android 上为这些任务安排到点的本地通知」：改成 Android 和 iOS。
- `README.md` 第 55 行「任务到点通知也只做了 Android」、`docs/local-development.md` 第 124 行「iOS 这一行没有实际验证过」、`frontend/SETUP.md` 第 5 节的 iOS 小节：按验收结果更新。
- `billing/topup` 规格与现状矛盾（写了同时支持苹果内购）：本变更不处理，保持 `prd.md` 里已有的记录。

## Open Questions

- GitHub Actions 的 macOS 运行器镜像和 Xcode 版本选哪一个：任务 3.3 试跑后固定，不影响规格。
