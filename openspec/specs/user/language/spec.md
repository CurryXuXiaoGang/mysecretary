# user/language Specification

## Purpose
规定「我的秘书」支持中文和英文两种语言：用户在哪里选择语言、没选过时默认用哪种、选择怎样随请求到达服务端并影响助手、邮件、协议等所有面向用户的文案，以及 App 名称和系统权限说明怎样跟随手机系统语言。本规范只描述用户和接口看得到的行为，实现方式见设计文档。

## Requirements

### Requirement: 支持中文和英文两种语言

App SHALL 支持简体中文（`zh`）和英文（`en`）两种语言，SHALL NOT 提供其他语言。界面文案、助手回复、服务端返回的面向用户的提示和报错、验证码邮件、用户协议和隐私政策、语音播报 SHALL 全部跟随当前语言。语音识别同时识别中文和英文，不取决于当前语言（见 `voice/input`）。用户自己写下的内容（任务标题、聊天记录、助手记住的习惯文字）MUST 保持原文，SHALL NOT 因切换语言而被翻译或改写。

#### Scenario: 切换到英文后界面为英文

- **WHEN** 用户把语言切换为 English
- **THEN** 底部标签、各页面标题、按钮和提示 SHALL 以英文显示，已有的任务标题和聊天记录 SHALL 保持原文不变

#### Scenario: 不提供其他语言

- **WHEN** 用户打开语言入口
- **THEN** 列表里 SHALL 只有"简体中文"和"English"两项

### Requirement: 语言选择入口与即时生效

"我的"页 SHALL 提供语言入口；登录页 SHALL 也提供语言入口，让未登录的用户先选好语言再注册或登录。入口 SHALL 列出"简体中文"和"English"两项，每一项 SHALL 用它自己的语言书写（不随当前语言变化），并标出当前选中的一项。用户选择之后，所有页面 SHALL 立即以新语言显示，不重启 App；用户所在的页面和已输入的内容（如登录页已填的邮箱、聊天输入框里的草稿）MUST 保持不变。

#### Scenario: 在登录页切换语言

- **WHEN** 用户在登录页已填写邮箱后点击语言入口并选择 English
- **THEN** 登录页 SHALL 立即以英文显示，已填写的邮箱 SHALL 保持不变

#### Scenario: 在"我的"页切换语言

- **WHEN** 已登录用户在"我的"页选择 English
- **THEN** 底部三个标签和"我的"页上的全部文字 SHALL 立即变为英文，用户仍停留在"我的"页

#### Scenario: 语言选项的书写不随当前语言变化

- **WHEN** 当前语言为英文，用户打开语言入口
- **THEN** 两个选项 SHALL 仍显示为"简体中文"和"English"

### Requirement: 默认语言与记住选择

用户没有明确选择过语言时，当前语言 SHALL 按下列顺序确定：本机上记着的用户选择；已登录时该账号在服务端记录的语言；手机系统语言。系统语言为中文（含简体、繁体和各地区变体）时用 `zh`，其余一律用 `en`。用户明确选择之后，本机 SHALL 记住这个选择，之后 MUST NOT 再随手机系统语言变化。在这项功能上线之前就已存在的账号，服务端记录的语言 SHALL 为中文，因此在没有明确选择的情况下它们的界面 SHALL 保持中文。

#### Scenario: 全新安装且系统为英文

- **WHEN** 手机系统语言为英文，用户全新安装后首次打开 App，尚未登录
- **THEN** 登录页 SHALL 以英文显示

#### Scenario: 全新安装且系统为繁体中文

- **WHEN** 手机系统语言为繁体中文，用户全新安装后首次打开 App
- **THEN** 登录页 SHALL 以中文显示

#### Scenario: 老账号升级后保持中文

- **WHEN** 手机系统语言为英文，一个在本功能上线之前就已登录的账号升级 App 后启动，本机没有记过语言选择
- **THEN** 界面 SHALL 以中文显示，SHALL NOT 因为系统语言是英文而改成英文

#### Scenario: 明确选择之后不再随系统变化

- **WHEN** 用户明确选择了中文，之后把手机系统语言改为英文并重新打开 App
- **THEN** 界面 SHALL 仍以中文显示

### Requirement: 语言随请求到达服务端

客户端 SHALL 在发往服务端的每个请求上带 `Accept-Language` 头，值为当前语言（`zh` 或 `en`），登录前的请求也一样。服务端 SHALL 按下列顺序确定一次请求使用的语言：请求头里的有效语言；已登录用户的记录里的语言；中文。请求头只取第一项的主语言（`en-US` 按 `en`、`zh-CN` 按 `zh`），既不是 `zh` 也不是 `en` 或缺失时 SHALL 视为没有，按下一项处理。没有请求的服务端任务（如夜间批量排期）SHALL 使用用户记录里的语言。

#### Scenario: 登录前的接口按请求头返回对应语言

- **WHEN** 未登录的客户端以 `Accept-Language: en` 调用 `POST /auth/email/send-code`，对同一邮箱和用途在 60 秒冷却期内再次请求
- **THEN** 系统 SHALL 返回 HTTP 429，响应里的提示文字 SHALL 为英文，`retryAfterSeconds` 数值不受语言影响

#### Scenario: 请求头缺失时用用户记录

- **WHEN** 已登录用户的记录语言为 `en`，请求没有带 `Accept-Language`
- **THEN** 该请求 SHALL 按英文处理

#### Scenario: 请求头和用户记录都没有时用中文

- **WHEN** 未登录的请求没有带 `Accept-Language`
- **THEN** 该请求 SHALL 按中文处理

#### Scenario: 请求头不是支持的语言

- **WHEN** 请求带 `Accept-Language: fr-FR`，而用户记录的语言为 `en`
- **THEN** 该请求 SHALL 按英文（用户记录）处理，SHALL NOT 返回错误

### Requirement: 语言写入用户记录

注册成功时，服务端 SHALL 把该次注册请求所用的语言记为新账号的语言。登录和注册接口返回的用户资料 SHALL 包含 `language`，客户端据此决定没有本机选择时的显示语言。已登录用户在"我的"页切换语言时，客户端 SHALL 立即调用 `PATCH /users/me/settings` 传入 `language`。客户端在每次登录成功或启动并恢复会话之后，若本机有用户的明确选择且与服务端记录不同，SHALL 同样调用该接口同步；若本机没有明确选择，SHALL 采用服务端记录的语言显示，SHALL NOT 用系统语言覆盖服务端记录。

#### Scenario: 英文注册

- **WHEN** 用户在英文界面下注册成功
- **THEN** 新账号的语言记录 SHALL 为 `en`，注册响应里的用户资料 `language` SHALL 为 `en`

#### Scenario: 英文手机上注册后界面保持英文

- **WHEN** 手机系统为英文，本机没有语言选择，用户注册成功
- **THEN** 界面 SHALL 保持英文，SHALL NOT 因为注册响应里的用户资料而变成中文

#### Scenario: 切换语言同步到服务端

- **WHEN** 已登录用户在"我的"页把语言从中文改为 English
- **THEN** 客户端 SHALL 调用 `PATCH /users/me/settings` 传入 `{ language: "en" }`，服务端记录 SHALL 变为 `en`

#### Scenario: 本机没有选择时不覆盖服务端

- **WHEN** 手机系统为英文，用户在新设备上登录一个服务端语言为 `zh` 的账号，本机没有语言选择
- **THEN** 登录成功后界面 SHALL 以中文显示，客户端 SHALL NOT 把服务端记录改成 `en`

### Requirement: 面向用户文案的总原则

其他规格里引用的界面文字、提示和报错（例如"验证码错误或已过期""暂未开放""加载失败，请检查网络连接"）是中文语言下的显示；英文语言下 SHALL 显示含义相同的英文，何时出现、何时不出现的行为 MUST 保持不变。日期、时间的显示 SHALL 按当前语言的习惯（中文如"12月19日"，英文如"Dec 19"）。今后新增的面向用户的文案 SHALL 同时提供中文和英文。后端日志、错误分诊和反馈同步到 GitHub 的内容属于内部信息，不受本条约束。

#### Scenario: 验证码错误的提示按语言显示

- **WHEN** 请求带 `Accept-Language: en`，用户提交一个错误的验证码
- **THEN** 系统 SHALL 返回 HTTP 400，提示 SHALL 为含义等同于"验证码错误或已过期"的英文

#### Scenario: 日期显示按语言习惯

- **WHEN** 当前语言为英文，用户在日历页查看 12 月 19 日
- **THEN** 日期文字 SHALL 以英文习惯显示，SHALL NOT 出现"月""日"字样

### Requirement: App 名称和系统权限说明跟随手机系统语言

App 在手机桌面上的名称，以及 iOS 的麦克风、日历权限说明，SHALL 按手机系统语言显示：系统语言为中文时显示中文（名称"我的秘书"），其余显示英文（名称 `mysecretary`）。这些内容由系统在 App 之外展示，SHALL NOT 受 App 内所选语言影响。App 内部显示的 App 名称 SHALL 跟随 App 内所选语言：中文"我的秘书"，英文 `mysecretary`。

#### Scenario: 系统为英文

- **WHEN** 手机系统语言为英文
- **THEN** 桌面上的 App 名称 SHALL 为 `mysecretary`，iOS 弹出的麦克风权限说明 SHALL 为英文

#### Scenario: App 内选择不改变桌面名称

- **WHEN** 手机系统语言为中文，用户在 App 内选择 English
- **THEN** 桌面上的 App 名称 SHALL 仍为"我的秘书"，App 内页面上显示的名称 SHALL 为 `mysecretary`
