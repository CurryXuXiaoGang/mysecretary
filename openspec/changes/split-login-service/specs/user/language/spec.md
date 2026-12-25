## MODIFIED Requirements

### Requirement: 支持中文和英文两种语言

App SHALL 支持简体中文（`zh`）和英文（`en`）两种语言，SHALL NOT 提供其他语言。界面文案、助手回复、服务端返回的面向用户的提示和报错、语音播报 SHALL 全部跟随当前语言；验证码邮件、用户协议和隐私政策由登录服务提供，客户端 SHALL 带当前语言向它请求。语音识别同时识别中文和英文，不取决于当前语言（见 `voice/input`）。用户自己写下的内容（任务标题、聊天记录、助手记住的习惯文字）MUST 保持原文，SHALL NOT 因切换语言而被翻译或改写。

#### Scenario: 切换到英文后界面为英文

- **WHEN** 用户把语言切换为 English
- **THEN** 底部标签、各页面标题、按钮和提示 SHALL 以英文显示，已有的任务标题和聊天记录 SHALL 保持原文不变

#### Scenario: 不提供其他语言

- **WHEN** 用户打开语言入口
- **THEN** 列表里 SHALL 只有"简体中文"和"English"两项

### Requirement: 语言随请求到达服务端

客户端 SHALL 在发往服务端的每个请求上带 `Accept-Language` 头，值为当前语言（`zh` 或 `en`），登录前的请求也一样。服务端 SHALL 按下列顺序确定一次请求使用的语言：请求头里的有效语言；已登录用户的记录里的语言；中文。请求头只取第一项的主语言（`en-US` 按 `en`、`zh-CN` 按 `zh`），既不是 `zh` 也不是 `en` 或缺失时 SHALL 视为没有，按下一项处理。没有请求的服务端任务（如夜间批量排期）SHALL 使用用户记录里的语言。

#### Scenario: 登录前的接口按请求头返回对应语言

- **WHEN** 未登录的客户端以 `Accept-Language: en` 调用 `GET /users/me`
- **THEN** 系统 SHALL 返回 401，提示为英文

#### Scenario: 请求头缺失时用用户记录

- **WHEN** 已登录用户的记录语言为 `en`，请求没有带 `Accept-Language`
- **THEN** 该请求 SHALL 按英文处理

#### Scenario: 请求头和用户记录都没有时用中文

- **WHEN** 未登录的请求没有带 `Accept-Language`
- **THEN** 该请求 SHALL 按中文处理

#### Scenario: 请求头不是支持的语言

- **WHEN** 请求带 `Accept-Language: fr-FR`，而用户记录的语言为 `en`
- **THEN** 该请求 SHALL 按英文（用户记录）处理，SHALL NOT 返回错误

### Requirement: 面向用户文案的总原则

其他规格里引用的界面文字、提示和报错（例如"验证码错误或已过期""暂未开放""加载失败，请检查网络连接"）是中文语言下的显示；英文语言下 SHALL 显示含义相同的英文，何时出现、何时不出现的行为 MUST 保持不变。日期、时间的显示 SHALL 按当前语言的习惯（中文如"12月19日"，英文如"Dec 19"）。今后新增的面向用户的文案 SHALL 同时提供中文和英文。后端日志、错误分诊和反馈同步到 GitHub 的内容属于内部信息，不受本条约束。

#### Scenario: 验证码错误的提示按语言显示

- **WHEN** 请求带 `Accept-Language: en`，名单外用户调用 `POST /test-account/switch`
- **THEN** 系统 SHALL 返回 HTTP 403，提示 SHALL 为英文

#### Scenario: 日期显示按语言习惯

- **WHEN** 当前语言为英文，用户在日历页查看 12 月 19 日
- **THEN** 日期文字 SHALL 以英文习惯显示，SHALL NOT 出现"月""日"字样

## ADDED Requirements

### Requirement: 语言写入秘书资料
秘书第一次为某人建资料时 SHALL 把该次请求的语言记为资料语言。`GET /users/me` 返回的资料 SHALL 包含 `language`，客户端据此决定没有本机选择时的显示语言。用户在「我的」页切换语言时，客户端 SHALL 立即调用 `PATCH /users/me/settings`。客户端在登录成功或恢复会话后，本机有明确选择且与服务端记录不同时 SHALL 同步；没有明确选择时 SHALL 采用服务端记录，SHALL NOT 用系统语言覆盖它。

#### Scenario: 英文界面第一次进入
- **WHEN** 新账号在英文界面第一次进入秘书
- **THEN** 资料语言 SHALL 为 `en`

#### Scenario: 切换语言同步
- **WHEN** 用户把语言从中文改为 English
- **THEN** 服务端记录 SHALL 变为 `en`

#### Scenario: 本机没有选择时不覆盖服务端
- **WHEN** 系统为英文的新设备登录一个记录为 `zh` 的账号
- **THEN** 界面 SHALL 为中文，服务端记录不变

#### Scenario: 切换语言同步到服务端
- **WHEN** 已登录用户把语言改为 English
- **THEN** 客户端 SHALL 调用 `PATCH /users/me/settings`

## REMOVED Requirements

### Requirement: 语言写入用户记录
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「语言写入秘书资料」取代。

