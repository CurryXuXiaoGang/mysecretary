# 前端配置说明

需求和设计以仓库根目录的 `openspec/` 为准，这里只写怎么配置、怎么运行和打包。

## 1. 后端地址

`lib/config/app_config.dart` 里的 `apiBaseUrl` 默认指向云端 `https://mysecretary.curryxu.com/api`（所有接口都在 `/api` 下）。本地联调不用改代码，构建时覆盖：

```bash
# 手机用 USB 连电脑，先 adb reverse tcp:3000 tcp:3000
flutter run --dart-define=API_BASE_URL=http://localhost:3000/api
```

## 2. 登录

只有邮箱 + 密码一种方式（注册和找回密码都用邮箱验证码），没有任何第三方登录，也不需要在前端配置 AppID。后端发信方式见 `backend/SETUP.md`。

## 3. 支付

- **Android**：支付宝 App 支付（Flutter 插件 `tobias`）。下单、验签、入账都在后端，App 只负责拉起支付宝和等结果；后端配置见 `backend/SETUP.md` 的「支付」一节。
- **iOS**：代码里保留了苹果内购的接口，但目前没有开放；充值页在 iOS 上点支付宝会提示「暂未开放」。
- **沙箱联调**：构建时加 `--dart-define=ALIPAY_SANDBOX=true`，支付 SDK 才会连支付宝沙箱；**正式包绝不能加**。沙箱支付要装沙箱版支付宝，并且后端的 `alipay` 配置也要是沙箱的。

## 4. 打包 Android 正式包

1. 包名是 `com.curryxu.mysecretary`（`android/app/build.gradle.kts` 里的 `applicationId`）。
2. 正式签名读 `android/key.properties`（已被 `.gitignore` 忽略，不要提交），内容：

   ```properties
   storeFile=/绝对路径/你的密钥库.jks
   storePassword=……
   keyAlias=……
   keyPassword=……
   ```

   没有这个文件时不会签名，打出来的 APK 装不上（这是故意的，避免悄悄退回调试签名）。
3. 构建：`flutter build apk --release`。
4. 支付宝开放平台里登记的是这把密钥库的签名 MD5，**换密钥库就要重新登记**，否则正式包拉不起支付。密钥库要妥善备份，丢了就没法给已安装的用户更新。

### CI 自动打包

合并到 main 且改动了前端相关路径时，`.github/workflows/release-android.yml` 会自动构建并发布 APK，不需要在本机打包上传（触发条件和回滚见 [`deploy/README.md`](../deploy/README.md)「日常发版」）。

- **签名用的是同一把密钥库**：它的 base64 和三个值存在 GitHub 的 `production` Environment 里（只允许 `main` 使用），构建时还原到临时文件、写出 `key.properties`，构建后立即删除。发布前会校验 APK 的证书指纹等于变量 `ANDROID_CERT_SHA256`，用错密钥库会直接失败，不会发出装不上的包。
- **版本号**：versionName 取自 `pubspec.yaml` 里 `version:` 的 `x.y.z`，要发新的大版本、小版本时手动改它；versionCode 由构建时间推导（自 2026-01-01 起的分钟数），所以 CI 的包总是比旧包大，能覆盖安装。`+N` 在 CI 里不再起作用（本机 `flutter build apk` 仍然用它）。
- **正式环境**：构建不带 `--dart-define=ALIPAY_SANDBOX`，也不覆盖后端地址，连云端正式后端、走真实支付。
- **依赖和工具链**：按提交进仓库的 `pubspec.lock` 安装（`flutter pub get --enforce-lockfile`），Flutter 版本固定为 3.47.2（写在 `.github/workflows/ci.yml` 和 `release-android.yml` 里）。升级 Flutter 或依赖时，同时改这两个 workflow 并提交新的 `pubspec.lock`。
- 本机打包流程不变，上面的 1 到 4 仍然适用。

## 5. 权限

### Android（`android/app/src/main/AndroidManifest.xml`）

`INTERNET`、`RECORD_AUDIO`、`READ_CALENDAR`、`WRITE_CALENDAR`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`VIBRATE`、`SCHEDULE_EXACT_ALARM`（只在 Android 12 / 12L 生效）、`USE_EXACT_ALARM`（Android 13 起）。日历权限在第一次同步时动态申请；麦克风权限 `RECORD_AUDIO` 在第一次按住说话时动态申请，语音输入由应用自己录音（行为见 `openspec/specs/voice/input`）。

### 任务通知（Android）

- 构建：本地通知插件需要核心库脱糖（`isCoreLibraryDesugaringEnabled`）和 `multiDexEnabled`，发布包用 `android/app/proguard-rules.pro` 保留 Gson 相关类，都已经在 `android/app/build.gradle.kts` 里配好；清单里除上面的权限外，还有插件的两个接收器（到点发出、开机恢复）。**发布包默认开着资源收缩**，通知小图标 `ic_stat_task` 只在 Dart 里按名字引用，会被当成没用的资源删掉，通知就静默不显示（调试包不收缩，所以看不出来）；所以要保留 `android/app/src/main/res/raw/keep.xml`。改了图标名或加了别的按名字引用的资源，要同步改它；可以用 `aapt2 dump resources app-release.apk | grep ic_stat_task` 检查发布包里图标还在不在。
- 授权：Android 13 起要用户允许通知权限。`USE_EXACT_ALARM` 在 Android 13 及以上装上就授予，不用用户去系统设置里开（官方文档如此；在荣耀 MagicOS 10 / Android 16 上用 `dumpsys package` 实测 `granted=true`）。拿不到精确闹钟时通知改用非精确方式，可能晚几分钟，「我的」页会提示并给跳转入口。
- 开关：「任务提醒」只存在本设备，默认关闭；新用户在引导页授权后自动开，老用户升级后要自己在「我的」页打开，App 不会主动弹权限窗口。
- 已验证：在荣耀 VKI-AN00（MagicOS 10 / Android 16）上，打开开关并授权后通知按时弹出；开关没打开时不弹，也不请求权限。发布包（GitHub 上的正式包，开着代码混淆和资源收缩）也验证过：补上 `keep.xml` 之前通知不弹，补上之后的正式包通知正常弹出。
- **未验证**（没有逐项记录结果）：重启手机后通知是否仍在（Android 12 及以上如果不弹，先试把 `AndroidManifest.xml` 里 `ScheduledNotificationBootReceiver` 的 `android:exported` 改成 `true`）；划掉 App 后是否仍弹出；各国产 ROM 需要用户手动做哪些设置（自启动、电池优化）；会话已失效时点通知，登录后落在哪一页；Android 12 / 13；200 条以上任务时系统的闹钟数量上限；聊天里改任务后通知的变化。验证清单和命令见 `openspec/changes/archive/2026-12-16-add-task-notifications/plan.md` 的 Task 5。

### iOS（`ios/Runner/Info.plist`）

已经写好三条用途说明：`NSMicrophoneUsageDescription`（麦克风，语音输入用）、`NSCalendarsUsageDescription` 和 `NSCalendarsFullAccessUsageDescription`（日历读写）。语音和日历的行为见 `openspec/specs/voice/input`、`openspec/specs/calendar/sync`。

## 6. 最低版本

- Android：API 26（Android 8.0），在 `android/app/build.gradle.kts` 的 `minSdk`。
- iOS：15.0，在 `ios/Runner.xcodeproj` 的 `IPHONEOS_DEPLOYMENT_TARGET`。

## 7. 本地化

界面文案在 `lib/l10n/app_zh.arb`（中文）和 `lib/l10n/app_en.arb`（英文）。新增或修改面向用户的界面文案时，两个文件都要改，改完运行：

```bash
flutter gen-l10n
```

这会在 `lib/l10n/` 下重新生成 `app_localizations.dart`、`app_localizations_zh.dart`、`app_localizations_en.dart`，不要手动编辑这三个生成文件。

**闸门测试**：`test/no_hardcoded_cjk_test.dart` 会扫描 `lib/` 下的 Dart 文件，确保没有硬编码的中文字符（所有文案都要走 `l10n`）；`test/l10n_parity_test.dart` 检查 `app_zh.arb` 和 `app_en.arb` 的 key 一致。这两个测试已纳入 `flutter test`，改文案时留意不要让它们失败。

## 8. 测试

```bash
flutter test
```
