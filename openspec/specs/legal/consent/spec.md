## Purpose

向用户提供用户协议与隐私政策的查阅入口，并记录用户对当前版本的同意行为。当后端发布新版本时，客户端在下次导航时自动检测到版本变化并跳转至重新确认页面，用户必须勾选并确认后才能继续使用应用。注册时的首次条款确认已在 `openspec/specs/auth/email-registration`（"Terms acknowledgement at registration"）中定义，本规范不重复描述。

## Requirements

### Requirement: 公开文档读取接口

后端 SHALL 提供三个无需认证的公开端点：`GET /legal/terms` 返回当前有效的用户协议版本号和 HTML 内容；`GET /legal/privacy` 返回当前有效的隐私政策版本号和 HTML 内容；`GET /legal/version` 返回 `{ termsVersion, privacyVersion }` 两个版本号字符串。任何客户端（含未登录状态）均 SHALL 能访问这三个端点。用户协议和隐私政策各有中文和英文两个版本，`GET /legal/terms` 和 `GET /legal/privacy` SHALL 按该次请求的语言（见 `user/language`）返回对应语言的文档，响应体除 `version` 和 `html` 外还 SHALL 包含实际返回的语言 `language`；请求的语言还没有有效文档时 SHALL 返回中文版本，SHALL NOT 返回 404。中文和英文文档的版本号 MUST 相同，`GET /legal/version` 与语言无关。

#### Scenario: 获取当前文档

- **WHEN** 任意客户端调用 `GET /legal/terms` 或 `GET /legal/privacy`
- **THEN** 系统 SHALL 返回 HTTP 200，响应体包含 `version`（版本字符串）、`html`（HTML 格式全文）和 `language`

#### Scenario: 按请求语言获取英文版

- **WHEN** 请求带 `Accept-Language: en` 调用 `GET /legal/terms`
- **THEN** 系统 SHALL 返回英文版用户协议，`language` 为 `en`，`version` 与中文版相同

#### Scenario: 没有语言信息时返回中文版

- **WHEN** 请求没有带 `Accept-Language` 调用 `GET /legal/privacy`
- **THEN** 系统 SHALL 返回中文版隐私政策，`language` 为 `zh`

#### Scenario: 请求的语言还没有文档时回退到中文

- **WHEN** 数据库中没有英文的有效用户协议，请求带 `Accept-Language: en` 调用 `GET /legal/terms`
- **THEN** 系统 SHALL 返回 HTTP 200 和中文版用户协议，`language` 为 `zh`

#### Scenario: 未部署文档时

- **WHEN** 数据库中不存在 `isActive=true` 的对应类型文档（任何语言都没有）
- **THEN** 系统 SHALL 返回 HTTP 404

### Requirement: 版本号由后端统一管理并在启动时自动发布

版本号为字符串（格式如 `'2026-12-02'`），由常量 `LEGAL_CURRENT_VERSION` 定义在 `backend/src/legal/legal.seed.ts` 中。每次服务启动时，`LegalSeed.onModuleInit` SHALL 对用户协议和隐私政策的每一种语言（`zh`、`en`）分别检查数据库中当前有效文档的版本号是否与 `LEGAL_CURRENT_VERSION` 一致；若不一致（包括该类型、该语言还没有有效文档），SHALL 在事务中将该类型、该语言的旧记录 `isActive` 置为 `false`，并插入以 `LEGAL_CURRENT_VERSION` 为版本的新记录（`isActive=true`）。用户协议和隐私政策的中文版和英文版（共四份）SHALL 共用同一个 `LEGAL_CURRENT_VERSION` 字符串，四份文档版本号始终相同。

#### Scenario: 版本号已是最新

- **WHEN** 服务启动时数据库中已存在与 `LEGAL_CURRENT_VERSION` 相同版本的有效记录（两种类型、两种语言都有）
- **THEN** `LegalSeed` SHALL 跳过写入，不修改任何数据

#### Scenario: 发布新版本

- **WHEN** `LEGAL_CURRENT_VERSION` 被修改为新值后服务重启
- **THEN** `LegalSeed` SHALL 将四份旧有效记录的 `isActive` 置为 `false`，并插入四份新版本记录，客户端下次启动后将检测到版本变更

#### Scenario: 只补发缺少的英文版

- **WHEN** 服务启动时中文版两份文档已是 `LEGAL_CURRENT_VERSION`，而数据库中还没有任何英文版
- **THEN** `LegalSeed` SHALL 只插入英文版两份文档，版本号为 `LEGAL_CURRENT_VERSION`，SHALL NOT 修改中文版记录，已经确认过协议的用户 SHALL NOT 被要求重新确认

### Requirement: 同意接口记录用户确认

已登录用户调用 `POST /legal/agree`（请求体 `{ version: "..." }`）时，系统 SHALL 验证该版本与当前有效用户协议版本一致，然后将 `users.terms_version` 更新为该版本字符串，并将 `users.terms_agreed_at` 更新为当前时间戳。版本不匹配时 SHALL 返回 HTTP 400 "Invalid or outdated version"。

#### Scenario: 用户同意当前版本

- **WHEN** 已登录用户以当前有效版本号调用 `POST /legal/agree`
- **THEN** 系统 SHALL 返回 `{ success: true }`，`users.terms_version` 和 `users.terms_agreed_at` SHALL 被更新

#### Scenario: 版本号过期或无效

- **WHEN** 已登录用户以非当前有效版本号调用 `POST /legal/agree`
- **THEN** 系统 SHALL 返回 HTTP 400

### Requirement: 客户端在每次导航时检测版本变化并强制重新确认

应用启动后（用户已登录时），客户端 SHALL 在后台调用 `GET /legal/version` 并将 `termsVersion` 写入本地 SharedPreferences（键 `lastKnownTermsVersion`）。GoRouter 的 `redirect` 回调 SHALL 在每次路由跳转时从 SharedPreferences 读取 `lastKnownTermsVersion`（已知最新版本）和 `lastAgreedTermsVersion`（本地已确认版本）；若两者不相等且 `lastKnownTermsVersion` 不为空，SHALL 强制跳转至 `/legal/reconfirm`。`/legal/terms`、`/legal/privacy` 和 `/onboarding` 路径不受此跳转限制。

#### Scenario: 版本未变化

- **WHEN** 用户打开应用，本地 `lastKnownTermsVersion` 与 `lastAgreedTermsVersion` 相同
- **THEN** GoRouter 重定向回调 SHALL 不跳转，用户正常进入目标页面

#### Scenario: 检测到新版本

- **WHEN** 后端发布了新版本，`lastKnownTermsVersion` 刷新后与 `lastAgreedTermsVersion` 不同
- **THEN** GoRouter 重定向回调 SHALL 将用户强制导航至 `/legal/reconfirm`

### Requirement: 重新确认页面不可跳过

`/legal/reconfirm` 页面（`LegalReconfirmPage`）SHALL 通过 `PopScope(canPop: false)` 禁止返回手势；用户 MUST 勾选"我已阅读并同意"复选框后点击"确认并继续"，系统才能调用 `POST /legal/agree` 并将 `lastAgreedTermsVersion` 写入 SharedPreferences，然后跳转至 `/chat`。按钮在未勾选时 SHALL 置灰（`opacity: 0.5`）且不可点击。

#### Scenario: 未勾选直接点击确认

- **WHEN** 用户未勾选复选框点击"确认并继续"
- **THEN** 系统 SHALL 不发送任何请求，按钮保持置灰状态

#### Scenario: 勾选后确认成功

- **WHEN** 用户勾选复选框并点击"确认并继续"，请求成功
- **THEN** 系统 SHALL 跳转至 `/chat`，后续导航不再触发重新确认跳转

### Requirement: 文档在客户端以 WebView 渲染

`/legal/terms` 和 `/legal/privacy` 页面 SHALL 通过 `WebView`（`JavaScriptMode.disabled`）加载后端返回的 HTML 字符串进行渲染，请求 SHALL 带上当前语言，使页面显示与界面语言一致的文档。加载失败时 SHALL 以当前语言显示错误提示（中文为"加载失败，请检查网络连接"）和重试按钮（中文为"重试"）。这两个路由在未登录状态下也 SHALL 可正常访问。

#### Scenario: 加载成功

- **WHEN** 用户打开用户协议或隐私政策页面，网络正常
- **THEN** 页面 SHALL 显示后端返回的 HTML 全文内容（JavaScript 被禁用），语言与当前界面语言一致

#### Scenario: 英文界面打开协议

- **WHEN** 当前语言为英文，用户在登录页点击用户协议
- **THEN** 页面 SHALL 显示英文版用户协议

#### Scenario: 加载失败

- **WHEN** 加载文档时发生网络错误
- **THEN** 页面 SHALL 显示"加载失败，请检查网络连接"（英文界面下为对应英文）和"重试"按钮（英文界面下为对应英文）

### Requirement: 切换语言不触发重新确认

用户切换界面语言 SHALL NOT 触发"重新确认协议"：用户同意的是协议的版本，中文版和英文版共用同一个版本号，`POST /legal/agree` 校验的版本号与文档语言无关。在英文界面下确认过的版本，在切换为中文之后 MUST 仍被视为已确认，反之亦然。

#### Scenario: 同意之后切换语言

- **WHEN** 用户在英文界面下确认了当前版本的协议，然后切换为中文并继续使用
- **THEN** 客户端 SHALL NOT 跳转到 `/legal/reconfirm`

#### Scenario: 英文界面下同意

- **WHEN** 已登录用户在英文界面下以当前有效版本号调用 `POST /legal/agree`
- **THEN** 系统 SHALL 返回 `{ success: true }`，与中文界面下的结果一致

### Requirement: 协议载明运营者主体和联系方式

用户协议和隐私政策（中文版和英文版共四份）SHALL 载明运营者是个人开发者徐小刚（英文版写 Xiaogang Xu），并 SHALL 载明一个联系邮箱，用于用户提问、投诉和行使数据权利。四份文档 SHALL NOT 含统一社会信用代码、工作室名称、占位电话号码。产品名 SHALL 与 App 内显示一致：中文版为「我的秘书」，英文版为 mysecretary。英文版 SHALL NOT 含汉字。

#### Scenario: 中文版载明主体和邮箱

- **WHEN** 任意客户端调用 `GET /legal/terms` 或 `GET /legal/privacy`，不带语言信息
- **THEN** 返回的 HTML SHALL 含「徐小刚」和联系邮箱，SHALL NOT 含「统一社会信用代码」「工作室」或 `400-000-0000`

#### Scenario: 英文版载明主体和邮箱

- **WHEN** 请求带 `Accept-Language: en` 调用 `GET /legal/terms` 或 `GET /legal/privacy`
- **THEN** 返回的 HTML SHALL 含 `Xiaogang Xu` 和与中文版相同的联系邮箱，SHALL NOT 含 `social credit code` 和 `Studio`，SHALL NOT 含任何汉字

#### Scenario: 产品名与 App 一致

- **WHEN** 读取中文版和英文版的用户协议、隐私政策
- **THEN** 中文版 SHALL 称产品为「我的秘书」，英文版 SHALL 称 mysecretary，SHALL NOT 出现「智能日程助手」或 `Smart Schedule Assistant`

### Requirement: 协议只承诺系统实际具备的功能

协议 SHALL NOT 声称系统具备实际没有的功能或流程。在系统实现之前，协议 SHALL NOT 含下列表述：首次使用时选择年龄档位；对未成年人提供使用时长提醒或连续使用限制；对 AI 生成内容做标识；对用户输入和 AI 输出做内容审查或过滤；开具电子发票。

#### Scenario: 不含未实现的合规流程

- **WHEN** 读取中文版和英文版的用户协议、隐私政策
- **THEN** 四份文档 SHALL NOT 含「年龄档位」「使用时长提醒」「连续使用限制」「内容审查」「电子发票」，英文版 SHALL NOT 含 `age bracket`、`usage time reminders`、`invoice`

#### Scenario: 描述的数据收集与系统一致

- **WHEN** 对照系统实际收集的账号数据（邮箱、密码摘要、昵称）
- **THEN** 隐私政策 SHALL 只声称收集这些以及聊天内容、任务、点数和订单记录、日历写入、反馈、登录限流用的 IP 地址，SHALL NOT 声称收集年龄、证件号码或出生日期

#### Scenario: 日历说明与实现一致

- **WHEN** 读取隐私政策中关于日历的部分
- **THEN** 文档 SHALL 说明 App 只写入、修改、删除带有本 App 标记的日历事件，为找到这些事件会在设备本地按时间范围查询日历，但 SHALL NOT 上传日历内容，服务器只收到同步日期、任务条数和成功与否的回执，SHALL NOT 声称完全不读取日历

#### Scenario: 日志说明与实现一致

- **WHEN** 读取隐私政策中关于日志的部分
- **THEN** 文档 SHALL 说明服务日志里带用户编号，以及每次语音识别的时长、音频大小、识别字数等用量信息，SHALL 说明日志不含音频和识别出的文字

### Requirement: 最低使用年龄

用户协议和隐私政策 SHALL 载明用户须年满 16 周岁才可使用 App，不满 16 周岁 SHALL NOT 使用。协议 SHALL NOT 含按 14 周岁划分的监护人同意流程；MAY 要求未达到所在地成年年龄的用户在使用付费功能前取得监护人许可；SHALL 载明发现不满 16 周岁的用户使用时，开发者会停止服务并删除其数据。

#### Scenario: 载明最低年龄

- **WHEN** 读取用户协议和隐私政策的中文版和英文版
- **THEN** 四份文档 SHALL 都含「16周岁」或 `16 years`，并说明不满该年龄不得使用

#### Scenario: 不含按 14 岁分档的流程

- **WHEN** 读取中文版和英文版的用户协议、隐私政策
- **THEN** 四份文档 SHALL NOT 含「十四周岁」或 `under 14`

### Requirement: 披露个人数据的接收方、用途和所在地

隐私政策 SHALL 用一张表列出每个接收用户个人数据的第三方，每一行 SHALL 含：名称、处理目的、涉及的数据、处理所在的国家或地区。表中 SHALL 覆盖：Amazon Web Services（托管、数据库、验证码邮件、语音转写）、DeepSeek（聊天内容及必要上下文，在中国境内处理）、Tavily（运营方 AlphaAI Technologies Inc.，联网搜索关键词，不含账号信息，对方可能保存并用于改进其服务）、支付宝（订单号、交易号、支付状态、金额）、Apple（应用内购买凭据，如适用）、GitHub（意见反馈，见下一条）。隐私政策 SHALL 载明数据存储在新加坡的 AWS 数据中心，并 SHALL 载明聊天内容会被发往位于中国境内的 DeepSeek。隐私政策 SHALL 载明不出售个人信息、App 不含广告和第三方统计 SDK、不做跨应用跟踪。

#### Scenario: 接收方表格完整

- **WHEN** 读取隐私政策的中文版和英文版
- **THEN** 接收方表格 SHALL 含 Amazon Web Services、DeepSeek、Tavily、支付宝（Alipay）、Apple、GitHub 各一行，每一行 SHALL 含处理目的、涉及的数据和所在地

#### Scenario: 披露聊天内容出境到中国境内

- **WHEN** 读取隐私政策
- **THEN** 文档 SHALL 说明聊天内容和必要上下文会发往 DeepSeek，且由其在中国境内处理

#### Scenario: 联网搜索不带账号信息

- **WHEN** 读取隐私政策中 Tavily 一行
- **THEN** 文档 SHALL 说明发送的只有由提问生成的搜索关键词，SHALL NOT 发送账号信息

#### Scenario: Tavily 的披露完整

- **WHEN** 读取隐私政策中 Tavily 一行及表后的说明
- **THEN** 文档 SHALL 写明运营方公司名 AlphaAI Technologies Inc.、位于美国、搜索关键词可能被对方保存并用于改进其服务、保存期限以对方隐私政策为准，并 SHALL 附其官方隐私政策链接和隐私咨询的联系方式；用户协议 SHALL 说明该服务商可能保存关键词并用于改进其服务

#### Scenario: 不出售、不跟踪

- **WHEN** 读取隐私政策
- **THEN** 文档 SHALL 声明不出售个人信息、不含广告和第三方统计 SDK、不做跨应用跟踪

### Requirement: 披露意见反馈会匿名公开

隐私政策 SHALL 说明：用户在「我的」页提交的意见反馈，经脱敏后会以匿名形式公开成 GitHub 公开仓库里的 Issue；Issue 不含邮箱、昵称、用户编号；已公开的 Issue 不会因用户注销账号而撤回；用户应避免在反馈里写个人信息。用户协议 SHALL 载明提交反馈即视为对内容匿名公开的同意。

#### Scenario: 说明公开范围

- **WHEN** 读取隐私政策中文版和英文版
- **THEN** 文档 SHALL 说明反馈内容会匿名公开到 GitHub，不含用户标识，已公开的内容不因注销而撤回

#### Scenario: 与反馈页提示一致

- **WHEN** 对照反馈页的常驻提示「内容会匿名公开在 GitHub，请勿填写个人信息」
- **THEN** 隐私政策 SHALL 含同样含义的说明，不得与该提示相矛盾

### Requirement: 披露语音输入的音频由谁处理

隐私政策 SHALL 说明按住说话输入时音频的去向：App 在用户按住期间采集麦克风音频，经加密连接实时发送到我们的服务器，并转交 Amazon Transcribe 转为文字；音频只在内存中实时转发，开发者不保存录音，也不记录识别出的文字；识别出的文字先显示在输入框里，用户点击发送后才作为聊天内容保存。隐私政策 SHALL 说明用户用键盘自带的听写输入文字时，由键盘或系统厂商按其政策处理，不经过我们，并 SHALL 说明用户可以随时在系统设置里关闭麦克风权限且不影响文字聊天。用户协议 SHALL 含相应的简短说明。

#### Scenario: 说明按住说话的去向

- **WHEN** 读取隐私政策中文版和英文版中关于语音的部分
- **THEN** 文档 SHALL 说明音频经我们的服务器实时转发给 Amazon Transcribe，不保存录音，不记录识别出的文字，并说明键盘听写由系统厂商处理

#### Scenario: 用途和接收方表格一致

- **WHEN** 读取隐私政策的用途说明和接收方表格
- **THEN** 用途说明 SHALL 写明按住说话时转写声音，接收方表格里亚马逊云科技一行 SHALL 写明 Amazon Transcribe 和「不保存」音频

#### Scenario: 麦克风权限可关闭

- **WHEN** 读取隐私政策中关于语音的部分
- **THEN** 文档 SHALL 说明用户可随时在系统设置里关闭麦克风权限，关闭后不影响文字聊天

### Requirement: 披露保存期限和注销后保留的数据

隐私政策 SHALL 载明各类数据的保存期限，数字 SHALL 与系统实际一致：聊天消息、任务、助手记住的习惯文字、反馈记录保存到用户注销账号，注销时一并清除；注册和重置密码的验证码以摘要形式保存，24 小时后删除；服务日志保留 14 天；负载均衡器的访问日志（含客户端 IP 地址）保留 30 天；数据库备份保留 7 天，注销后已删除的数据最长可能在备份里再保留 7 天。隐私政策和用户协议 SHALL 载明注销后保留的数据：充值订单、点数流水和点数余额，保留用于退款和法定的交易记录保存，注销时已清除其与邮箱的关联。

#### Scenario: 载明保存期限

- **WHEN** 读取隐私政策中文版和英文版
- **THEN** 文档 SHALL 含验证码 24 小时、服务日志 14 天、访问日志 30 天、备份 7 天这四个期限

#### Scenario: 载明注销后保留的数据

- **WHEN** 读取隐私政策和用户协议
- **THEN** 文档 SHALL 说明注销后聊天、任务、习惯、反馈、邮箱、密码摘要、昵称被清除，充值订单、点数流水和余额保留且无法关联到邮箱

#### Scenario: 与注销行为一致

- **WHEN** 用户注销账号
- **THEN** 系统实际清除的数据范围 SHALL 不小于协议里承诺清除的范围

### Requirement: 载明用户的权利和响应时限

隐私政策 SHALL 载明用户有权查询和复制、更正、删除、导出自己的个人信息，有权撤回同意，有权反对特定处理，以及向所在地的数据保护机构投诉。隐私政策 SHALL 载明用户可以：在 App 内自助注销账号（注销时即清除个人数据）；在 App 内查看并清除助手记住的习惯文字；通过联系邮箱提出其他请求。开发者 SHALL 在 30 天内答复请求。协议 SHALL NOT 含「15 个工作日」。

#### Scenario: 载明权利和答复时限

- **WHEN** 读取隐私政策中文版和英文版
- **THEN** 文档 SHALL 列出查询、更正、删除、导出、撤回同意、反对和投诉的权利，并 SHALL 载明 30 天内答复

#### Scenario: 载明自助途径

- **WHEN** 读取隐私政策
- **THEN** 文档 SHALL 说明注销账号和清除习惯文字可在 App 内自助完成，其余请求发邮件到联系邮箱

### Requirement: 法律适用与争议解决

用户协议 SHALL 载明：协议适用中华人民共和国法律；该约定不剥夺用户所在地法律赋予且不可放弃的消费者权利；争议先协商，协商不成向开发者住所地有管辖权的法院提起诉讼。协议 SHALL NOT 约定向「被告住所地」法院起诉。

#### Scenario: 载明法律适用和消费者权利保留

- **WHEN** 读取用户协议中文版和英文版
- **THEN** 文档 SHALL 含适用中华人民共和国法律的约定，并含不影响用户所在地不可放弃的消费者权利的约定

#### Scenario: 管辖法院为开发者住所地

- **WHEN** 读取用户协议争议解决条款
- **THEN** 文档 SHALL 约定向开发者住所地有管辖权的法院起诉，SHALL NOT 含「被告住所地」

### Requirement: 应用商店条款

用户协议 SHALL 含一条应用商店条款，载明：协议只在用户和开发者之间成立，Apple 和 Google 不是协议一方，不对 App 的维护和支持负责；Apple 是协议的第三方受益人，可以向用户主张协议；通过 Apple 或 Google 商店完成的购买，其退款适用对应商店的规则；用户应遵守所用商店的服务条款。

#### Scenario: 载明商店不是协议一方

- **WHEN** 读取用户协议中文版和英文版
- **THEN** 文档 SHALL 说明协议只在用户和开发者之间，Apple 和 Google 不是一方，并说明 Apple 是第三方受益人

#### Scenario: 商店内购退款

- **WHEN** 读取用户协议的计费条款
- **THEN** 文档 SHALL 说明通过商店完成的购买适用商店的退款规则

### Requirement: 支付渠道按实际渠道描述，退款规则与实际一致

用户协议 SHALL 按渠道描述点数充值，SHALL NOT 把支付方式写死为唯一一种，SHALL 说明可用渠道以 App 内充值页展示为准；目前 Android 上为支付宝。退款规则 SHALL 与 `billing/order-refund` 的实际规则一致：已消耗的点数不退；付款后两个月内且该笔充值的点数一点都没有消耗的订单可以申请退款，退回原支付渠道；赠送的点数（目前仅有新用户注册赠送）不可退款，也不计入可退款金额，与充值页公示的退款规则一致；联网搜索扣掉的点数算已消耗。协议 SHALL NOT 承诺固定的退款到账天数，到账时间写成取决于支付渠道。

#### Scenario: 不写死支付方式

- **WHEN** 读取用户协议的计费条款
- **THEN** 文档 SHALL 说明可用支付渠道以 App 内充值页为准，并 SHALL NOT 声称只能用某一种支付方式

#### Scenario: 退款规则与实际一致

- **WHEN** 对照 `billing/order-refund` 的退款资格规则
- **THEN** 用户协议里的退款条款 SHALL 在期限（两个月）、条件（该笔点数未被消耗）、赠送点数的处理上与之一致
