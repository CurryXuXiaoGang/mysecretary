## Why

产品一直只在 Android 上开发和验证，iOS 工程留在仓库里但没有跑过。现在要在自己的 iPhone 上用，目标是 iPhone 和 Android 在主功能上一致。对照代码和官方文档核实后，iOS 有四处挡路：

- 用 Xcode 27 构建的 Flutter 应用必须迁移到 UIScene 生命周期，否则在 iOS 27 系统上启动即崩（迁移前的构建在 iOS 26.5 模拟器上能启动，已验证，见 notes.md）；现在的 `AppDelegate` 用 `window?.rootViewController` 注册通道，正是官方点名会崩的写法，`Info.plist` 也没有场景清单。
- 日历授权两条路径对不上：原生同步用的是 iOS 17 起已弃用的旧授权接口（苹果文档写「iOS 17 及以后不弹窗，直接回调错误」，但实测 iOS 26.5 模拟器上它会弹出完整访问请求，各系统版本表现不一，见 notes.md），引导页却单独申请「仅添加」权限，而同步需要读取并删除本 App 写过的旧事件；专属日历创建失败时同步还会假装成功。
- 任务到点提醒整块没做，规格还明文规定 iOS 上不提供。
- 仓库没有任何 iOS 构建检查，iOS 工程坏了没人知道，这也是现状走到这一步的原因。

先让 iOS 跑起来并把这两条主流程（日历同步、任务提醒）做成与 Android 一致，分发方式先用 Xcode 直接装自己的 iPhone。

## What Changes

- **第 0 期：让 iOS 跑起来。** 迁移到 UIScene 生命周期（日历和时区两个原生通道改在引擎初始化回调里注册）；在本机装好 CI 固定的 Flutter 版本，在模拟器和真机上跑通；PR 检查新增一组「iOS 构建」（不签名，只确认能编译）；`frontend/SETUP.md` 补全 iOS 本机运行、真机安装和免费账号签名 7 天过期的说明。
- **第 1 期：日历同步在 iOS 上可用。** iOS 17 及以上改用完整访问的授权接口，iOS 16 及以下保留旧接口；授权状态是「仅添加」时升级申请完整访问；创建专属日历失败时同步如实返回失败，不再假装成功；引导页的日历授权在 iOS 上申请完整访问，不再申请「仅添加」。
- **第 1 期：任务提醒在 iOS 上可用。** 去掉「只在 Android 上提供」的限制，iOS 复用「我的」页的开关和引导页的授权卡片；本地通知补上 iOS 初始化、前台显示横幅、点击打开任务详情；iOS 没有精确闹钟的概念，不显示精确提醒的提示；iOS 系统最多保留 64 条待发本地通知，客户端只为开始最早的 64 条安排。
- **验收中发现的一处布局问题：** 日历页选中的日期没有任务时，空状态在屏幕偏矮时底部溢出（iPhone 17 Pro 模拟器上溢出 16 像素），改成内容放不下时可以滚动，不再溢出；Android 上屏幕矮的手机也会遇到。
- **文档同步：** `prd.md` 的平台范围表和能力地图、`arch.md` 的流水线描述、`task-reminder`、`calendar/sync`、`branch-protection` 三份规格、`frontend/SETUP.md`。

## 不做什么

- **iOS 充值保持现状**（入口提示「暂未开放」）。苹果内购、`billing/topup` 规格与现状的矛盾，留到上架时单独开变更处理。
- **不签名、不发布 iOS 包**：不做 TestFlight、App Store 上架、iOS 发布流水线，也不动 `release-android.yml`。
- **不做体验打磨**（第 3 期）：启动屏深色闪白、系统弹窗和控制中心打断录音、Material 控件在 iOS 上的观感、飞书授权回来后页面不自动刷新。
- **不做服务端推送**，产品立场不变。
- **不删除未使用的 `device_calendar` 依赖**，除非它阻塞 iOS 构建。
- **后端不改。**

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `notification/task-reminder`：任务通知从「只在 Android 提供」改为 Android 和 iOS 都提供；通知渠道、精确闹钟两条要求限定在 Android，iOS 在系统设置里管理横幅和声音，且没有精确提醒提示；新增 iOS 待发通知数量上限、iOS 前台显示横幅两条要求。
- `calendar/sync`：「iOS 日历写入机制」补上授权方式（完整访问、从「仅添加」升级）、专属日历创建失败的处理；新增一条要求，规定引导页的日历授权在 iOS 上申请完整访问。
- `deploy/branch-protection`：PR 检查新增「iOS 构建」一组，按改动路径触发，只确认能编译，不签名、不发布。

## Impact

- **前端 Dart**：`frontend/lib/services/task_reminder/`（支持平台、iOS 初始化与通知详情、精确闹钟、64 条上限）、`frontend/lib/pages/onboarding/onboarding_page.dart`（日历授权类型）；界面不新增控件，iOS 上多出现已有的「任务提醒」行和引导页卡片；`frontend/lib/pages/calendar/calendar_page.dart`（空状态溢出）。
- **iOS 原生**：`frontend/ios/Runner/AppDelegate.swift`、`SceneDelegate.swift`、`Info.plist`（UIScene 迁移、日历授权与专属日历、通知中心代理）。
- **流水线**：`.github/workflows/ci.yml`、`deploy/ci/changes.sh` 及对应的 `deploy/tests/`（`ci-ok.sh` 接受任意个结果，不用改）。
- **后端、数据库、接口**：无改动。
- **基线文档**：改变 `openspec/prd.md`（第 1 节平台、第 3 节能力地图 `notification` 行、第 5 节平台范围表、第 6 节「明确不做」里的 iOS 条目）和 `openspec/arch.md`（第 1 节总览里的平台说明不变，第 6 节工作流清单新增 iOS 构建检查）；`openspec/design.md` 不变，界面设计规范和令牌没有变化。对应的更新任务写在 `tasks.md` 里。
- **发布**：改动 `frontend/lib` 会触发一次 Android APK 自动发布，改动只在 `frontend/ios` 时不会（`deploy/android-pipeline`）。
