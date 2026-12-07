## Purpose

向用户提供用户协议与隐私政策的查阅入口，并记录用户对当前版本的同意行为。当后端发布新版本时，客户端在下次导航时自动检测到版本变化并跳转至重新确认页面，用户必须勾选并确认后才能继续使用应用。注册时的首次条款确认已在 `openspec/specs/auth/email-registration`（"Terms acknowledgement at registration"）中定义，本规范不重复描述。

## ADDED Requirements

### Requirement: 公开文档读取接口

后端 SHALL 提供三个无需认证的公开端点：`GET /legal/terms` 返回当前有效的用户协议版本号和 HTML 内容；`GET /legal/privacy` 返回当前有效的隐私政策版本号和 HTML 内容；`GET /legal/version` 返回 `{ termsVersion, privacyVersion }` 两个版本号字符串。任何客户端（含未登录状态）均 SHALL 能访问这三个端点。

#### Scenario: 获取当前文档

- **WHEN** 任意客户端调用 `GET /legal/terms` 或 `GET /legal/privacy`
- **THEN** 系统 SHALL 返回 HTTP 200，响应体包含 `version`（版本字符串）和 `html`（HTML 格式全文）

#### Scenario: 未部署文档时

- **WHEN** 数据库中不存在 `isActive=true` 的对应文档
- **THEN** 系统 SHALL 返回 HTTP 404

### Requirement: 版本号由后端统一管理并在启动时自动发布

版本号为字符串（格式如 `'2026-12-02'`），由常量 `LEGAL_CURRENT_VERSION` 定义在 `backend/src/legal/legal.seed.ts` 中。每次服务启动时，`LegalSeed.onModuleInit` SHALL 检查数据库中当前有效文档的版本号是否与 `LEGAL_CURRENT_VERSION` 一致；若不一致，SHALL 在事务中将旧记录 `isActive` 置为 `false`，并插入以 `LEGAL_CURRENT_VERSION` 为版本的新记录（`isActive=true`）。用户协议和隐私政策 SHALL 共用同一个 `LEGAL_CURRENT_VERSION` 字符串，两份文档版本号始终相同。

#### Scenario: 版本号已是最新

- **WHEN** 服务启动时数据库中已存在与 `LEGAL_CURRENT_VERSION` 相同版本的有效记录
- **THEN** `LegalSeed` SHALL 跳过写入，不修改任何数据

#### Scenario: 发布新版本

- **WHEN** `LEGAL_CURRENT_VERSION` 被修改为新值后服务重启
- **THEN** `LegalSeed` SHALL 将旧有效记录的 `isActive` 置为 `false`，并插入新版本记录，客户端下次启动后将检测到版本变更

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

`/legal/terms` 和 `/legal/privacy` 页面 SHALL 通过 `WebView`（`JavaScriptMode.disabled`）加载后端返回的 HTML 字符串进行渲染。加载失败时 SHALL 显示"加载失败，请检查网络连接"错误提示和"重试"按钮。这两个路由在未登录状态下也 SHALL 可正常访问。

#### Scenario: 加载成功

- **WHEN** 用户打开用户协议或隐私政策页面，网络正常
- **THEN** 页面 SHALL 显示后端返回的 HTML 全文内容（JavaScript 被禁用）

#### Scenario: 加载失败

- **WHEN** 加载文档时发生网络错误
- **THEN** 页面 SHALL 显示"加载失败，请检查网络连接"和"重试"按钮
