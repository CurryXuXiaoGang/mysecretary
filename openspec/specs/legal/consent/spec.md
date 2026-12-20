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
