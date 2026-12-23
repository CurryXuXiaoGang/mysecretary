# 实施记录

## 1. 环境与基线

**环境**（2026-12-22）：Flutter 3.47.2（`~/development/flutter`，从官方仓库按标签浅克隆，PATH 已指向它）、Xcode 27.3（SDK 27.3）、模拟器运行时只有 iOS 26.5、CocoaPods 1.17.0。没有连接 iPhone。

`flutter doctor`：Xcode 一项只剩一条提示「iOS 27.3 Simulator not installed」，不影响构建和运行；Android 工具链缺 cmdline-tools，与本变更无关。

**迁移前基线**（`/tmp/ios-parity`，HEAD 的检出，ASCII 路径）：

- `flutter pub get --enforce-lockfile` 通过。
- `flutter build ios --simulator --debug` 通过，耗时约 112 秒。构建输出两条提示：
  - 「UIScene lifecycle support will soon be required」，指向 https://flutter.dev/to/uiscene-migration。
  - 四个插件不支持 Swift Package Manager，走 CocoaPods：`device_calendar`、`flutter_local_notifications`、`flutter_secure_storage`、`flutter_tts`。
- 在 iPhone 17 Pro（iOS 26.5）模拟器上安装并启动：**没有崩溃**，进程保持运行，显示登录页（英文，因为模拟器系统语言是英文）。

**结论**：迁移前的构建在 iOS 26.5 上能启动，Flutter 官方文档说的「用 Xcode 27 构建且未迁移 UIScene 的应用启动即崩」，在 iOS 26.5 运行时上没有复现，应是 iOS 27 系统才会触发。本机没有 iOS 27 运行时，无法在模拟器上复现；自己的 iPhone 如果已经是 iOS 27，装迁移前的构建应该会崩。迁移仍然要做：Flutter 工具已明确警告，且 iOS 27 起是硬要求。

## 2. UIScene 迁移

- `UIMainStoryboardFile` 保留。依据：Flutter 3.47.2 自带的 iOS 模板（`packages/flutter_tools/templates/app/ios.tmpl/Runner/Info.plist.tmpl`）里 `UIMainStoryboardFile` 和 `UIApplicationSceneManifest` 并存，场景配置里 `UISceneStoryboardFile` 也是 `Main`，场景代理类是 `$(PRODUCT_MODULE_NAME).SceneDelegate`。

## 4. 日历授权：旧接口的实测（先于改动）

苹果文档页（`EKEventStore.requestAccess(to:completion:)`）写：iOS 17 及以后「不弹窗，直接回调错误」。用迁移后的构建在 iPhone 17 Pro（iOS 26.5）模拟器上实测，**与文档不一致**：

- 用 `xcrun simctl privacy ... reset all` 重置权限后，通过集成测试调一次原生日历通道的 `syncEvents`（走旧接口）：调用被挂起，模拟器屏幕上出现系统弹窗「“mysecretary” would like full access to your Calendar.」（文案来自 `NSCalendarsFullAccessUsageDescription`），按钮是「Allow Full Access / Don't Allow」，没有立刻报错。
- 更早的一次探针（当时权限状态未重置）调用立刻返回成功、0 条事件，原因没有查明。
- 没法在模拟器上点按钮（Xcode 27 把 Simulator.app 换成了 DeviceHub.app（更正见文末），当时没找到它，所以以为只能无界面运行），`simctl privacy grant` 会杀掉应用进程，所以没有观察到「点允许之后旧接口返回什么」。

**结论**：「iOS 17+ 同步一直失败」这个说法不成立，提案和设计里已改成「新旧接口表现不一致、授权两条路径对不上」。改用新接口的理由改为：行为有文档保证、能区分「仅添加」与完整访问，且引导页和同步要申请同一种权限。

## 2（续）迁移后的验证

- 构建：`flutter build ios --simulator --debug` 通过，构建输出里「UIScene lifecycle support will soon be required」的提示消失，工具不再警告。
- 启动：iPhone 17 Pro（iOS 26.5）模拟器上启动正常，进程保持运行。
- 通道：临时集成测试（`/tmp/ios-parity/frontend/integration_test/`，不进仓库）里，时区通道 `getTimezone` 返回 `Asia/Shanghai`，日历通道 `syncEvents` 有响应，说明两个通道在新的注册位置上都生效。
- 明文 HTTP：同一个临时测试里用 dio 和 `HttpClient` 请求本机 `http://localhost:8765/`、`http://127.0.0.1:8765/`，都返回 200。Dart 的网络请求不走系统的传输安全策略，所以模拟器连本地后端不需要额外配置。
- 环境限制：本机 Xcode 27.3 里没有 `Simulator.app`，模拟器只能无界面运行（`xcrun simctl` 可以装包、启动、截图、授予或重置权限），点不了系统弹窗，也没法手动注册登录。需要点弹窗或走界面的验收放到真机验收（任务 7.1），能在 Dart 里驱动的用临时集成测试。
- 构建副产物：构建会更新 `ios/Podfile.lock`（补上 `flutter_local_notifications`，说明这个插件加入后 iOS 从没构建过）和两份 `Package.resolved`，收尾时要把这三个文件带回工作区一起提交。

## 4. 日历同步（实现后的验证）

在 iPhone 17 Pro（iOS 26.5）模拟器上用临时集成测试（`/tmp/ios-parity/frontend/integration_test/`，不进仓库）验证原生日历同步：

- **已授权完整访问**（`simctl privacy grant calendar`）：同步 2 条返回 2；再同步同样 2 条仍是 2 条（不重复）；改成 1 条后事件剩 1；传空列表后剩 0；全程只有一个名叫「我的秘书」的日历（通过 `device_calendar` 读回）。
- **已拒绝**（`simctl privacy revoke calendar`）：返回 `PERMISSION_DENIED`。
- **未验证**：「未决定」时弹出完整访问请求并点允许、「仅添加」升级为完整访问、iOS 16 及以下的旧接口分支、没有任何日历账户。前两个要点系统弹窗，本机模拟器没有界面点不了；后两个本机没有对应环境。留到真机验收（任务 4.5、7.1）。
- 小插曲：`simctl privacy` 改完权限后，紧接着跑的第一次 `flutter test` 有时没有任何输出，原因没有查，直接再跑一次即可。
- 引导页授权类型：`flutter analyze` 在 `/tmp` 路径下对改动文件只报两条原有的 `groupValue`、`onChanged` 弃用提示，不是本次引入的。

## 5. 任务提醒（实现后的验证）

- 单元测试：`flutter test` 全部 710 条通过，其中新增 3 条覆盖 64 条上限的三个场景（70 条只排最早 64、前面发出后补上后面的、无上限平台全排）。`flutter analyze` 在仓库文件上没有 error，只有原有的 info、warning。
- 模拟器（iPhone 17 Pro，iOS 26.5）上的临时集成测试：提醒平台层初始化不抛异常（此前缺 iOS 设置会抛 `ArgumentError`）、`canScheduleExact` 为 true、`pendingLimit` 为 64、安排通知不抛异常。
- 观察到：通知权限未授权时（没法在模拟器上点允许），安排通知后 `pendingNotificationRequests` 是空的，也就是 iOS 在未授权时不保留待发请求。这与应用流程一致（只有开关打开且已授权才会安排通知），但意味着 64 条上限、前台横幅、点击打开详情都没法在模拟器上验证，留到真机验收（5.5、7.1）。

## 6. 更正：Xcode 27 用 DeviceHub 代替了 Simulator.app

前面几节写「本机 Xcode 27.3 里没有 Simulator.app，模拟器没有界面、点不了弹窗」，这个结论不对。Xcode 27 把它换成了 `/Applications/Xcode.app/Contents/Applications/DeviceHub.app`（`com.apple.dt.Devices`，里面有「停止由本应用启动的模拟器」「允许向设备或模拟器发送按键」等设置），可以显示和操作模拟器。命令行（`xcrun simctl`）本来就一直可用。

**影响**：弹窗类验收（日历完整访问、通知权限）、到点横幅、点击通知、注册登录这些，不需要真机，用 DeviceHub 里的模拟器就能做。任务 4.5、5.5、7.1、7.2 已改成在模拟器上验收；系统自动化（`osascript` 点按）没有辅助功能权限，没法由命令行替人点，所以界面操作由人在 DeviceHub 里做，数据和后端那一侧我来准备。

## 7. 验收中发现的问题

- **日历页空状态溢出**（用户在 DeviceHub 里发现）：iPhone 17 Pro 模拟器上选中没有任务的日期，空状态底部溢出 16 像素。原因是 `SliverFillRemaining` 默认配置要求内容放得进剩余高度。已修（任务 8.1），回归测试在矮屏上复现过 75 像素溢出。不是 iOS 专属：屏幕矮的 Android 手机也会遇到。
- **「今日 AI 新闻」页显示「新闻来源未配置」**：不是 iOS 问题，也不是 Bug。本地后端的 `config.yaml` 没有 `ai_news` 一节，插件按设计返回这句提示（`config.example.yaml` 里写明「留空或不填整节：取不到新闻时返回新闻来源未配置」）；云端 Secrets Manager 里配了，所以 Android 连云端时正常。页面本身的显示（返回键、提示条）在 iOS 上正常。
- **同步到最新 main**：把工作区从 7980d75 更新到 origin/main（224c742，多了 8 个提交：拆解方案、测试账户等），只有 `openspec/prd.md` 一处文本冲突，两边都保留；合并后 `openspec validate --strict` 通过，`flutter test` 765 条全部通过。

## 8. PR #99 上 `ios-build` 的运行结果：取消这一项

- 第一次（`runs-on: xcode-27`）：`ci-ok` 失败，原因是 `ios-build` 被取消。任务排队 15 分钟（09:51 到 10:06），没有任何步骤执行，注释是「The job was not acquired by Runner of type hosted even after multiple attempts」。
- 第二次（改用 `macos-26`）：同样排了 15 分钟（10:39 到 10:54），被取消。
- 探针（临时工作流，已删）：`macos-15`、`macos-latest`、`macos-15-intel`、`macos-26-intel` 四个任务排了 5 分钟以上没有任何一个被接走。GitHub 状态页当时显示 Actions 正常。
- 结论：这个仓库现在拿不到 GitHub 托管的 macOS 运行器，原因没有查明（容量、账号设置都有可能）。一个永远排不上队的必选检查会拦住以后所有改前端的 PR，所以把 iOS 构建检查从本变更里撤掉：`ci.yml`、`changes.sh`、对应测试、`branch-protection` 规格增量、`arch.md` 的修改都已还原。自托管运行器不建议用：公开仓库的 PR 会在你的 Mac 上执行代码。
