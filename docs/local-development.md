# 本地开发与运行

在自己电脑上把后端、网页和 App 都跑起来，不需要 AWS 和支付宝账号：充值会直接到账，验证码直接打印在后端日志里。需要的只有一个大模型的 API Key。

## 1. 准备

| 工具 | 版本 | 用途 |
|---|---|---|
| Node.js | 24（与线上镜像、测试一致） | 后端、网页 |
| PostgreSQL | 14+（云端用 16） | 数据库 |
| Flutter | stable（作者用 3.47.2；`pubspec.yaml` 要求 Dart ≥ 3.3） | App |
| Android Studio（SDK + 模拟器）、JDK 17+ | | 构建 Android；真机再装 `adb` |
| Xcode 与 CocoaPods | | 只在要跑 iOS 时需要 |
| DeepSeek 或 Claude 的 API Key | | [DeepSeek](https://platform.deepseek.com/api_keys) 更便宜，是默认值 |

## 2. 启动后端

```bash
# 1) 建库（没有 PostgreSQL 的话可以用 Docker：
#    docker run -d --name pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16 ）
createdb mysecretary

# 2) 配置
cd backend
cp config.example.yaml config.yaml

# 3) 装依赖并启动（热重载）
npm install --legacy-peer-deps
npm run start:dev
```

`--legacy-peer-deps` 是因为 `ioredis`、`typeorm` 有已知的 peer 依赖冲突，Docker 构建里也是这样装的。

### 编辑 `backend/config.yaml`

本地只要改下面几项，其余保持模板里的占位符即可（`alipay`、`aws_ses`、`apple_iap`、`redis` 在本地模式下都用不到）：

```yaml
app:
  port: 3000
  env: development      # development 时 TypeORM 自动建表
  mode: dev_test        # 充值直接到账，不联系支付宝；也允许 email.provider: mock

jwt:
  secret: "换成随机串"   # node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

database:
  url: "postgresql://postgres:postgres@localhost:5432/mysecretary"

llm:
  provider: deepseek     # 或 claude（再填下面的 claude 段）
deepseek:
  api_key: "sk-你的key"

email:
  provider: mock         # 验证码只打印在后端日志
```

> 后端不会检查 `jwt.secret` 是不是还是模板里的占位符，照样拿它当密钥，看过模板的人都能伪造登录令牌。哪怕只在本地用，也请改掉。

所有配置项的完整说明见 [docs/configuration.md](configuration.md)。

### 灌入充值套餐

第一次启动后表已经建好，套餐表还是空的（套餐由迁移脚本灌入），执行一次，可以重复执行：

```bash
cd backend
psql "postgresql://postgres:postgres@localhost:5432/mysecretary" -f migrations/2026-12-01-alipay-orders.sql
psql "postgresql://postgres:postgres@localhost:5432/mysecretary" -f migrations/2026-12-02-alipay-package-pricing.sql
```

### 验证后端

```bash
curl http://localhost:3000/health                 # {"status":"ok"}
open http://localhost:3000/api/docs               # Swagger 文档
```

不装 App，用 curl 走一遍完整流程：

```bash
# 发验证码，然后在后端日志里找 [MockEmail] ... 验证码是 123456
curl -X POST localhost:3000/api/auth/email/send-code -H 'Content-Type: application/json' \
  -d '{"email":"me@example.com","purpose":"register"}'

# 注册（密码 8-64 位，需同时含字母和数字；昵称 1-20 个字符，必填），返回里有 accessToken，同时赠送 50 点
curl -X POST localhost:3000/api/auth/register -H 'Content-Type: application/json' \
  -d '{"email":"me@example.com","code":"123456","password":"abc12345","nickname":"小明"}'

# 对话（SSE 流）
curl -N -X POST localhost:3000/api/chat/messages \
  -H "Authorization: Bearer <accessToken>" -H 'Content-Type: application/json' \
  -d '{"content":"明天下午三点开会，一小时"}'

# 看秘书排了什么
curl localhost:3000/api/tasks/upcoming -H "Authorization: Bearer <accessToken>"
```

### 运行测试

```bash
node -v                        # 确认是 v24.x（用 nvm 的话：nvm use 24）
cd backend
createdb mysecretary_test      # 部分用例要连真实 PostgreSQL，连不上会被跳过并给出提示
npm test
```

用例连接信息取自环境变量 `TEST_DATABASE_URL`（默认 `postgresql://localhost:5432/mysecretary_test`，库名必须以 `_test` 结尾），每个测试文件会临时建库、跑完删除。

## 3. 运行 App

```bash
cd frontend
flutter pub get
```

App 默认连云端 `https://mysecretary.curryxu.com/api`，连本机后端要在运行时覆盖地址：

| 设备 | 命令 |
|---|---|
| Android 真机（USB） | `adb reverse tcp:3000 tcp:3000`，然后 `flutter run --dart-define=API_BASE_URL=http://localhost:3000/api` |
| Android 模拟器 | `flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api` |
| iOS 模拟器 | `flutter run -d <模拟器> --dart-define=API_BASE_URL=http://localhost:3000/api`（Flutter 3.47.2、Xcode 27.x；第一次构建会自动 `pod install`）。已在 iOS 26.5 模拟器上验证能构建、能启动，Dart 的明文 HTTP 访问本机不被拦。目录路径含中文时 `flutter analyze` 会崩，构建也可能出问题，请用纯 ASCII 路径 |
| 真机走局域网 | 手机和电脑在同一 Wi-Fi，用 `http://电脑的局域网IP:3000/api`，并把这个 IP 加进 `frontend/android/app/src/main/res/xml/network_security_config.xml` 的明文白名单（目前只放行 `localhost`、`10.0.2.2` 和 `192.168.1.21`） |

进入 App → 注册（验证码看后端日志）→ 对话。要加点数：我的 → 充值 → 任选套餐，`dev_test` 模式下直接到账。

前端测试：`flutter test`。

## 3b. 运行网页版

先按第 2 节启动后端，再另开一个终端（Node 24）：

```bash
cd web && npm ci && npm run dev
```

打开终端里打印的地址；`/api` 请求由 Vite 代理到 `localhost:3000`。从这里连接第三方账号时，授权完会回到 `localhost:3000/plugins/…`，后端没有打包好的网页时这里是 404，但连接已经成功，回开发页面刷新即可。检查：`npm run lint`、`npm test`、`npm run build`。

## 4. 打包自己的 Android 安装包

GitHub Releases 里的 `mysecretary.apk` 连的是作者的云端。要连自己的后端，需要自己打包。

**第一步：生成签名密钥库**（只做一次，务必备份，丢了就没法给已安装的用户更新）：

```bash
keytool -genkey -v -keystore ~/mysecretary-release.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias mysecretary
```

**第二步：建 `frontend/android/key.properties`**（已被 `.gitignore` 忽略，不要提交）：

```properties
storeFile=/绝对路径/mysecretary-release.jks
storePassword=你设的密钥库密码
keyAlias=mysecretary
keyPassword=你设的密钥密码
```

没有这个文件时构建仍会成功，但 APK 没有签名，装不上。这是故意的，避免悄悄退回调试签名。

**第三步：构建并安装**

```bash
cd frontend
flutter build apk --release --dart-define=API_BASE_URL=https://你的域名/api
adb install -r build/app/outputs/flutter-apk/app-release.apk
```

- 包名是 `com.curryxu.mysecretary`，最低 Android 8.0（API 26）。如果你要用自己的支付宝应用，建议同时改掉包名（`frontend/android/app/build.gradle.kts` 的 `applicationId`），并把这把密钥库的签名 MD5 登记到支付宝开放平台，换密钥库就要重新登记，否则拉不起支付。
- 支付宝沙箱联调再加 `--dart-define=ALIPAY_SANDBOX=true`，**正式包绝不能加**；沙箱支付要装沙箱版支付宝，且后端的 `alipay` 配置也要是沙箱的。
- 更多（权限、最低版本、iOS 用途说明）见 [`frontend/SETUP.md`](../frontend/SETUP.md)。

## 5. 常见问题

| 现象 | 原因与处理 |
|---|---|
| `npm install` 报 `ERESOLVE` | 加 `--legacy-peer-deps` |
| 后端启动就退出，提示 `deepseek.api_key 未配置` | `config.yaml` 里的 key 还是占位符 `YOUR_DEEPSEEK_API_KEY` |
| 发了验证码但没有邮件 | 本地是 `mock`，验证码在后端日志里，以 WARN 级别打印 |
| 聊天返回「系统正在为你计算今日安排，请稍后再试」 | 02:00–05:00 是夜间排期窗口，聊天暂停。本地调试可把 `batch_compute.window_start_hour` 和 `window_end_hour` 设成同一个值关掉它 |
| 聊天提示余额不足（402） | 新用户赠 50 点；用完了就在 App 里充值（`dev_test` 直接到账） |
| 充值页没有套餐 | 没执行上面「灌入充值套餐」的两个 SQL |
| App 连不上本机后端 | 真机 USB 要先 `adb reverse`；模拟器用 `10.0.2.2`；局域网 IP 要加进网络安全配置的明文白名单 |
| 聊天一直报「LLM 服务调用失败」 | 看后端日志里的真实错误；有些网络访问不了 DeepSeek，可换 `llm.provider: claude` 或设置 `deepseek.base_url` 指向可用的代理 |
| 想看数据库里发生了什么 | `app.env: development` 时后端会打印所有 SQL |

下一步：[部署到 AWS](aws-deployment.md)。
