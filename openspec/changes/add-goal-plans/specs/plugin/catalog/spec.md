## MODIFIED Requirements

### Requirement: 插件登记表与插件列表

系统 SHALL 维护一份官方插件目录，每个插件有一张登记表，包含：插件编号（只含小写字母、数字和连字符）、名字、图标（一个颜色，加上图标上显示的字：中文一个汉字，英文一到两个大写拉丁字母）、一句话简介（中文不超过 30 个字，英文不超过 80 个字符）、详细说明、"数据存在哪"的说明、"它会"列表、"它碰不到"列表、是否需要连接账号、类别（"插件"或"方案"，方案的规则见 `plugin/goal-plans`），以及给秘书用的能力列表。`GET /api/plugins` SHALL 返回目录中当前用户可用的全部插件，每项带上类别和该用户是否已安装；`GET /api/plugins/:id` SHALL 同样带上类别；接口 MUST 需要登录。

#### Scenario: 新用户查看插件列表

- **WHEN** 一个从没安装过插件的用户请求 `GET /api/plugins`
- **THEN** 系统 SHALL 返回包含「每日AI新闻」的列表，其中「每日AI新闻」的已安装标记为否，需要连接账号为否，类别为"插件"

#### Scenario: 未登录不能查看

- **WHEN** 没有携带有效令牌请求 `GET /api/plugins`
- **THEN** 系统 SHALL 返回 HTTP 401

### Requirement: 插件文字的语言

登记表里给用户看的文字（名字、图标上的字、简介、详细说明、"数据存在哪"、"它会"、"它碰不到"）和能力说明 SHALL 同时提供中文和英文；缺任何一种语言的登记表，登记处 SHALL 拒绝注册，并报出缺少的字段。例外是拆解方案类插件（见 `plugin/goal-plans`）：它们 SHALL 只提供方案自己那一种语言的文字，SHALL 只对界面语言（用户记录里的语言，见 `user/language`）和方案语言相同的用户可用，对其他用户 SHALL 按"插件不存在"处理。插件接口（目录、详情、页面、动作、每日卡片）和秘书调用插件能力时，系统 SHALL 按这一次请求的语言（规则见 `user/language`）返回登记表文字，并把这一语言交给插件方；插件方在页面、动作提示、聊天卡片和每日卡片里生成的文字 SHALL 使用这一语言。插件接口的报错提示（例如"插件不存在""请先安装这个插件"）SHALL 按同一语言显示。用户自己的内容和第三方的原文（例如用户记下的笔记、新闻的来源名字和链接）SHALL 原样显示，SHALL NOT 翻译。

#### Scenario: 英文界面查看插件列表

- **WHEN** 用户以 `Accept-Language: en` 请求 `GET /api/plugins`
- **THEN** 「每日AI新闻」的名字 SHALL 为 `Daily AI News`，简介 SHALL 为英文，图标上的字 SHALL 为 `AI`

#### Scenario: 英文界面下的报错

- **WHEN** 请求语言为英文，用户请求 `GET /api/plugins/no-such-plugin`
- **THEN** 系统 SHALL 返回 HTTP 404，提示 SHALL 为含义等同于"插件不存在"的英文

#### Scenario: 登记表缺英文

- **WHEN** 一个插件的登记表缺少英文简介
- **THEN** 登记处 SHALL 拒绝注册这个插件，并在错误里写明缺少的是英文简介

#### Scenario: 中文方案只有中文

- **WHEN** 一份中文拆解方案只写了中文的名字、简介和说明
- **THEN** 登记处 SHALL 接受它，语言记录为 `zh` 的用户 SHALL 能看到它，语言记录为 `en` 的用户 SHALL NOT 看到它
