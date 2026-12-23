## 1. 环境与基线（第 0 期）

- [x] 1.1 在本机装好与 CI 一致的 Flutter 3.47.2（见 `.github/workflows/ci.yml`），把 `bin` 目录加进 PATH；验证：新开终端运行 `flutter --version` 显示 3.47.2，`flutter doctor` 里 Xcode 一项只剩「未安装 iOS 27.3 模拟器运行时」的提示、不影响构建
- [x] 1.2 在一个路径不含中文的临时 worktree（例如 `/tmp/ios-parity`，检出本分支）里，改动之前先跑 `flutter pub get` 和 `flutter build ios --simulator --debug`，再在 iOS 模拟器里启动；验证：把构建是否通过、启动是否崩溃、崩溃信息记在本变更的 `notes.md` 里，作为迁移前基线（中文路径下 `flutter analyze` 已知会崩，构建也可能受影响，所以不在当前工作区里跑）

## 2. 启动迁移到 UIScene（第 0 期）

- [x] 2.1 `frontend/ios/Runner/AppDelegate.swift` 按设计 D1 迁移：实现 `FlutterImplicitEngineDelegate`，插件注册和日历、时区两个通道改在 `didInitializeImplicitFlutterEngine` 里完成（用引擎的 messenger），去掉 `window?.rootViewController` 的写法；验证：对照设计里「iOS 启动与原生通道」时序图，`grep -n rootViewController frontend/ios/Runner/AppDelegate.swift` 无结果
- [x] 2.2 `frontend/ios/Runner/Info.plist` 加官方文档给出的 `UIApplicationSceneManifest`，场景代理指向 `SceneDelegate`；`UIMainStoryboardFile` 保留（Flutter 自带模板就是两者并存，取舍记进 `notes.md`）；验证：`plutil -lint frontend/ios/Runner/Info.plist` 通过
- [x] 2.3 在 iOS 模拟器上启动迁移后的构建，并用临时集成测试（放在 `/tmp` 的临时目录里，不进仓库）调用两个原生通道、请求本机明文 HTTP；验证：应用启动不崩溃，时区通道返回系统时区，日历通道有响应，Dart 明文 HTTP 访问本机地址返回 200（记录见 `notes.md` 第 2 节）；登录后进入聊天页放到验收 7.1，注册登录要人在 DeviceHub 里点

## 3. PR 检查新增 iOS 构建（第 0 期）

- [x] 3.1 `deploy/ci/changes.sh` 增加 `frontend_ios` 输出：改动涉及 `frontend/` 下除 `frontend/android/`、`frontend/android_backup/`、`frontend/test/` 和 `*.md` 之外的路径，或涉及 `.github/` 时为 true；`deploy/tests/test_ci_changes.sh` 补用例，覆盖「只改 `frontend/lib`」「只改 `frontend/ios`」「只改 `frontend/test`」「只改 `frontend/SETUP.md`」「改 `.github/`」「只改文档」；验证：`deploy/tests/run.sh` 通过，对应用例对照 `branch-protection` 规格里的场景
- [x] 3.2 `.github/workflows/ci.yml` 新增 `ios-build` 任务（macOS 运行器，Flutter 3.47.2，`flutter pub get --enforce-lockfile`，`flutter build ios --release --no-codesign`），条件是 `changes` 的 `frontend_ios` 为 true，并加入 `ci-ok` 的 `needs` 和参数；运行器用 `macos-26`（GitHub 托管的 macOS 26 标准运行器，默认 Xcode 26.6；一开始选的 `xcode-27` 在这个仓库上 15 分钟都没分到运行器，见 `notes.md` 第 8 节）；验证：`shellcheck --severity=warning` 和 `deploy/tests/run.sh` 全部通过（`test_ci_ok.sh` 里补了 iOS 构建失败、被取消两条用例），`ci.yml` 能被 YAML 解析；真正在 GitHub 上跑起来见 3.3（本机没有 actionlint）
- [ ] 3.3 打开 PR 试跑 `ios-build`，记下 macOS 镜像和 Xcode 版本并固定在 workflow 里（设计「未决问题」）；验证：PR 上 `ios-build` 通过，`ci-ok` 通过；再用一次故意破坏 iOS 工程的提交确认 `ios-build` 会失败、`ci-ok` 随之失败，然后撤掉那个提交

## 4. 日历同步在 iOS 上可用（第 1 期）

- [x] 4.1 `frontend/ios/Runner/AppDelegate.swift` 的 `syncEvents` 按设计 D2 加授权判断：已完整访问就继续，未决定或仅添加就申请完整访问（iOS 17 及以上用完整访问接口，更低版本用旧接口），拒绝或受限返回 `PERMISSION_DENIED`；验证：模拟器上用临时集成测试覆盖「已授权完整访问」和「已拒绝」两条路径（`simctl privacy grant/revoke calendar`），拒绝时返回 `PERMISSION_DENIED`（`calendar/sync` 规格「iOS 权限被拒绝时同步终止」）；系统弹窗要人点按钮，「首次同步弹出完整访问请求」「仅添加升级为完整访问」两个场景留到模拟器验收 4.5、7.1
- [x] 4.2 同一个文件里改专属日历：依次尝试在默认日历所在账户、本地账户下创建，创建不出来返回 -1，写入失败的事件不计数，提交失败也返回 -1；验证：临时集成测试里连续同步两次同一组事件，系统日历里「我的秘书」日历的事件数不增加，缩小事件集后事件被删除，清空后剩 0 条，且只有一个叫「我的秘书」的日历（对照场景「连续同步两次不产生重复事件」「任务删除后同步清理日历」）；「没有可用的日历账户」这个分支在模拟器上触发不了，在 `notes.md` 里写明并用代码走读核对返回 -1
- [x] 4.3 `frontend/lib/pages/onboarding/onboarding_page.dart`：授权类型改由 `calendarPermissionFor(defaultTargetPlatform)` 决定，iOS 申请 `Permission.calendarFullAccess`，Android 仍是 `calendarWriteOnly`；验证：`flutter test test/onboarding_reminder_test.dart` 全部通过，授权弹窗实际是不是完整访问请求、允许后按钮是否显示已授权留到模拟器验收 4.5、7.1（对照 `calendar/sync` 规格「引导页的日历授权在 iOS 上申请完整访问」两个场景，设计线框里的 [2]）
- [x] 4.4 前端测试：新增 `frontend/test/calendar_permission_test.dart`，断言 iOS 平台申请的是完整访问、Android 平台是写入权限（授权类型的选择抽成纯函数，不用注入假实现）；验证：`flutter test test/calendar_permission_test.dart test/onboarding_reminder_test.dart` 通过
- [ ] 4.5 模拟器验收日历同步（用 Xcode 27 的 DeviceHub 打开 iPhone 17 Pro 模拟器，连本机后端）：重置权限后在引导页点「授权日历权限」；验证：弹出「完整访问日历」的系统请求，点允许后按钮显示已授权；之后触发同步（打开日历页），模拟器自带「日历」App 里「我的秘书」日历出现任务事件，删掉任务后事件消失，同步成功后 `calendar_sync_acks` 表新增一条记录（对照 `calendar/sync` 规格「首次同步弹出完整访问请求」「幂等性」「确认回调端点」）

## 5. 任务提醒在 iOS 上可用（第 1 期）

- [x] 5.1 `frontend/lib/services/task_reminder/`：`_supported` 默认改为 Android 或 iOS；`ReminderPlatform` 增加「待发上限」属性（Android 无上限，iOS 64），`_apply` 按开始时刻排序后只取前 N 条；验证：新增 3 条测试覆盖 `task-reminder` 规格里「7 天内任务超过 64 条」「前面的通知发出后补上后面的任务」「Android 不受上限影响」三个场景，`flutter test test/task_reminder_scheduler_test.dart` 通过
- [x] 5.2 `frontend/lib/services/task_reminder/local_notifications_platform.dart`：初始化补 iOS 设置且三项「初始化时申请权限」全关；通知详情补 iOS 的横幅、列表、声音；`canScheduleExact` 在 iOS 上返回 true；验证：`flutter test` 全部通过（`FakeReminderPlatform` 同步更新），临时集成测试在 iOS 模拟器上确认初始化和安排通知都不抛异常、`canScheduleExact` 为 true、`pendingLimit` 为 64
- [x] 5.3 `frontend/ios/Runner/AppDelegate.swift` 在 `didFinishLaunching` 里设置通知中心代理；验证：`grep -n UNUserNotificationCenter frontend/ios/Runner/AppDelegate.swift` 有设置代理的一行，应用在模拟器上能构建并启动；前台时到点弹出横幅留到模拟器验收 5.5
- [x] 5.4 把现有测试里「不支持的平台（iOS）」的描述改成「不支持的平台」（`task_reminder_scheduler_test.dart`、`onboarding_reminder_test.dart`、`settings_reminder_test.dart`），因为它们是用 `supported: false` 模拟不支持的平台；验证：`grep -rn "不支持的平台（iOS）" frontend/test` 无结果，`flutter test` 全部通过（710 条）
- [ ] 5.5 模拟器验收任务提醒（同上环境）：登录后在「我的」页打开「任务提醒」，对照设计线框的 [1]；验证：弹出系统通知权限窗，允许后开关为开；准备一条 2 分钟后开始的任务，到点弹出该任务标题的横幅（App 在前台和后台各试一次），点击后打开该任务的详情页；关掉开关后再准备一条，到点不弹；「我的」页和引导页都不出现「精确提醒未开启」；在模拟器的设置里把本 App 的通知关掉再回来，该行显示「通知权限已关闭」和跳转入口（对照 `task-reminder` 规格各场景）

## 6. 文档同步

- [x] 6.1 `openspec/prd.md`：第 1 节平台、第 3 节 `notification` 行、第 5 节平台范围表、第 6 节「iOS 上的支付宝充值、苹果内购、任务到点通知」按新现状改（任务通知两个平台都有，充值和内购仍是未开放）；验证：逐条对照设计「与旧文档不一致的地方」，`grep -n "任务到点通知" openspec/prd.md` 不再出现「iOS ... 没做」
- [x] 6.2 `openspec/arch.md` 第 6 节：工作流清单加上 iOS 构建检查，并写明它只证明能编译；验证：该节与 `ci.yml` 的任务名一致
- [x] 6.3 `openspec/specs/notification/task-reminder/spec.md` 的 Purpose 里「目前只覆盖 Android」改成覆盖 Android 和 iOS；`openspec/config.yaml` 的 context 里「在 Android 上为这些任务安排…本地通知」改成 Android 和 iOS；验证：`grep -n "目前只覆盖 Android" openspec/specs/notification/task-reminder/spec.md` 无结果
- [x] 6.4 `frontend/SETUP.md`：第 5 节 iOS 小节补上本机运行（Flutter 版本、模拟器、本地后端）、真机用 Xcode 安装的步骤（选 Team、开发者模式、信任开发者）、免费账号签名 7 天过期要重装、新增的 iOS 构建检查；`README.md` 第 55 行和 `docs/local-development.md` 第 124 行按验收结果更新；验证：照着改好的步骤在 ASCII 路径的 worktree 里能重新跑出模拟器上的应用
- [x] 6.5 运行 `openspec validate add-ios-parity --strict`；验证：无错误

## 7. 模拟器验收

- [ ] 7.1 在模拟器上逐项走一遍（连本机后端，必要时有真机再补一遍）并在 `notes.md` 里记结果：注册或登录、聊天流式回复、按住说话（首次授权麦克风、边说边出字、松开后文字留在输入框，模拟器用 Mac 的麦克风）、AI 回复朗读、日历同步、任务提醒（到点通知、点击进详情、App 前台时也弹出）、协议页、语言切换、深浅色；验证：每项在 `notes.md` 里有「通过」或「不通过 + 现象」，不通过的开新任务或在提案里记为后续
- [ ] 7.2 重启模拟器（`xcrun simctl shutdown` 再 `boot`）且不打开 App，等一条已安排的任务到点；验证：通知仍然弹出（对照 `task-reminder` 规格「设备重启后已安排的通知仍然有效」）；模拟器重启不等同真机重启，结果在 `notes.md` 里注明

## 8. 验收中发现的修复

- [x] 8.1 日历页选中日期没有任务时空状态溢出：`SliverFillRemaining` 加上 `hasScrollBody: false`；验证：新增 `frontend/test/calendar_empty_state_test.dart`，矮屏（402×640）上修复前复现「RenderFlex overflowed by 75 pixels」、修复后通过，高屏仍然居中显示；`flutter test` 全部通过（765 条）；对照设计里「日历页空状态」线框的 [4]，在模拟器里选中一个没有任务的日期，不再出现溢出的黄黑条
