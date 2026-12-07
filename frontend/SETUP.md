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

## 5. 权限

### Android（`android/app/src/main/AndroidManifest.xml`）

`INTERNET`、`RECORD_AUDIO`、`READ_CALENDAR`、`WRITE_CALENDAR`。日历权限在第一次同步时动态申请；Android 上语音输入走键盘自带的麦克风，应用本身不录音。

### iOS（`ios/Runner/Info.plist`）

已经写好四条用途说明：`NSSpeechRecognitionUsageDescription`（语音识别）、`NSMicrophoneUsageDescription`（麦克风）、`NSCalendarsUsageDescription` 和 `NSCalendarsFullAccessUsageDescription`（日历读写）。语音和日历的行为见 `openspec/specs/voice/input`、`openspec/specs/calendar/sync`。

## 6. 最低版本

- Android：API 26（Android 8.0），在 `android/app/build.gradle.kts` 的 `minSdk`。
- iOS：15.0，在 `ios/Runner.xcodeproj` 的 `IPHONEOS_DEPLOYMENT_TARGET`。

## 7. 测试

```bash
flutter test
```
