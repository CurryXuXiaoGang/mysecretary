## Why

「我的秘书」现在只有中文：界面、助手回复、验证码邮件、用户协议全部写死中文，英文用户即使装上也无法完整使用。目标是让英文用户能完整使用产品，所以不能只翻译界面文案——语言必须让服务端知道，助手、邮件、协议才能跟着变。

现在做的原因：

- 时区已经由客户端在登录后自动同步到服务端（见 `user/profile-settings` 的"时区自动同步"），海外设备在位置上已经能用，语言是剩下的主要缺口。
- 界面里写死的中文只增不减：目前 39 个 Dart 文件约 476 行带中文，每新增一个页面都会让后补的成本更高。
- 防编造守卫（`chat/assistant-behavior` 背后的实现）依赖中文词匹配，越晚面对英文回复，越难发现它在英文下会失效。

## What Changes

- 新增"语言偏好"，取值中文（`zh`）和英文（`en`）：
  - "我的"页和登录页都有语言入口；首次启动跟随手机系统语言（中文系统用中文，其余一律用英文），已有用户保持中文。
  - 客户端在每个请求上带 `Accept-Language`，登录后把选择写到服务端用户记录；服务端取值优先级为本次请求 > 用户记录 > 中文。
- Flutter 界面全部文案本地化，含账单页文案、日期与时间格式、任务层级名和状态词。切换语言后立即生效；Android 通知渠道名称随语言更新（通知内容是任务标题，不翻译）。
- 后端面向用户的报错文案、验证码邮件（主题和正文）按语言返回。
- 用户协议和隐私政策增加语言维度，新增英文版；中英共用同一个版本号，切换语言不会触发"重新确认协议"。
- 助手：回复语言跟语言设置走（任务标题仍用用户原话）；系统提示词按语言组织；防编造守卫为英文补一组窄匹配并保留与语言无关的汇报格式匹配；守卫兜底文案按语言；夜间批量排期生成的任务标题与用户语言一致。
- 语音识别语言和语音播报语言跟语言设置走。
- 原生层：英文下 App 名称显示 mysecretary，iOS 权限说明、Android 应用名按手机系统语言显示（不受 App 内选择影响）。
- 不是 **BREAKING**：新增的请求头可选，缺省按中文；新增的两列都有默认值 `zh`，老版本客户端不受影响。

### 不做什么

- 不做支付：支付宝、退款、订单的后端文案和流程不动；Stripe 以后单独做。账单页上的界面文案会翻译，但不改任何支付行为。
- 不翻译已有数据：任务标题、聊天历史、助手记住的习惯文本保持用户和助手当时写下的语言。
- 只支持中文和英文，不做其他语言，不做从右到左的排版。
- 不改内部文案：后端日志、错误分诊、反馈同步到 GitHub 的内容保持中文。
- 英文协议只负责起草忠实译本，不构成法律意见；管辖法律、跨境传输等条款是否适用海外用户，需要用户或律师定稿。
- 不改 OpenSpec 文档本身的语言（仍然全部中文）。

## Capabilities

### New Capabilities

- `user/language`: 语言偏好——可选语言、默认值、"我的"页和登录页入口、切换即时生效、语言怎样随请求到达服务端、登录后写入用户记录、各处用户可见文案按语言显示的总原则、原生层跟随系统语言。

### Modified Capabilities

- `user/profile-settings`: 更新用户设置接口多一个语言字段，获取用户信息多返回语言；设置页多一个语言入口。
- `auth/verification-code`: 验证码邮件的主题和正文、验证码相关的报错文案按请求语言返回（登录前没有用户记录，只能看请求）。
- `legal/consent`: 公开协议接口按语言返回文档；中英共用版本号；切换语言不触发重新确认。
- `chat/assistant-behavior`: 助手回复语言跟语言设置走；防编造守卫在英文回复下同样生效；兜底文案按语言。
- `voice/input`: 语音识别和语音播报的语言跟语言设置走，不再写死 `zh-CN`。
- `planning/nightly-batch`: 夜间批量生成的日级任务标题使用用户记录里的语言（批量没有请求，只能读用户记录）。

## Impact

- **前端 `frontend/`**：`lib/` 下 39 个文件的界面文案迁移到本地化资源；新增 `l10n.yaml`、两份 ARB、语言状态提供者、语言选择面板；`pubspec.yaml` 增加 `flutter_localizations`；`lib/services/api_service.dart` 的请求拦截器加请求头；`lib/main.dart` 注册本地化代理；原生层 `ios/Runner/Info.plist` 与 `InfoPlist.strings`、`AppDelegate.swift`、`android/.../AndroidManifest.xml` 与 `res/values*`、`MainActivity.kt`。
- **后端 `backend/`**：`users` 表加 `language` 列；`legal_documents` 表加 `language` 列；两份新的可重复执行迁移放在 `backend/migrations/` 并登记到 `docs/database.md` 的迁移表；新增后端消息目录与请求语言解析；`auth`、`tasks`、`chat`、`users`、`legal`、`batch-compute` 以及 `common/guards` 里面向用户的文案改为按语言取；`chat/llm.service.ts` 的提示词、守卫、兜底文案按语言；`legal/seeds/` 新增英文版 HTML 并改写发布逻辑。
- **接口**：公开接口（`email/send-code`、`register`、`login`、`password/reset`、协议三个接口）通过 `Accept-Language` 取语言；`PATCH /users/me/settings` 增加 `language`；`GET /users/me` 返回 `language`。
- **文档**：`docs/database.md` 的迁移表和 `users`、`legal_documents` 表描述；根目录 `README.md` 和 `docs/`（architecture、local-development 等）里涉及界面语言的描述；`openspec/config.yaml` 里"界面"和"语言"两段背景需要在归档后同步（本次不改）。
- **风险**：`flutter_localizations` 要求 `intl ^0.20.3`（已用 `flutter pub add --dry-run` 验证），而 `pubspec.yaml` 现在是 `intl: ^0.19.0`，必须一并升级并回归全部测试；默认模型（DeepSeek）在中文提示词下是否稳定用英文回复、汇报格式是否走样，需要用英文输入实测，见 design.md。
