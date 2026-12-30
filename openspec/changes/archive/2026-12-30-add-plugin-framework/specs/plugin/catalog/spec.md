## Purpose

规定插件目录：每个插件的登记表包含哪些信息，用户怎么查看、安装、卸载插件，卸载时数据怎么处理，以及 App 里插件的入口（聊天页抽屉、插件列表页、详情页、"我的"页插件分区）。这一版目录里只有我们自己写的官方插件。

## ADDED Requirements

### Requirement: 插件登记表与插件列表

系统 SHALL 维护一份官方插件目录，每个插件有一张登记表，包含：插件编号（只含小写字母、数字和连字符）、名字、图标（一个颜色，加上图标上显示的字：中文一个汉字，英文一到两个大写拉丁字母）、一句话简介（中文不超过 30 个字，英文不超过 80 个字符）、详细说明、"数据存在哪"的说明、"它会"列表、"它碰不到"列表、是否需要连接账号，以及给秘书用的能力列表。`GET /api/plugins` SHALL 返回目录中当前用户可用的全部插件，每项带上该用户是否已安装；接口 MUST 需要登录。

#### Scenario: 新用户查看插件列表

- **WHEN** 一个从没安装过插件的用户请求 `GET /api/plugins`
- **THEN** 系统 SHALL 返回包含「每日AI新闻」的列表，其中「每日AI新闻」的已安装标记为否，需要连接账号为否

#### Scenario: 未登录不能查看

- **WHEN** 没有携带有效令牌请求 `GET /api/plugins`
- **THEN** 系统 SHALL 返回 HTTP 401

### Requirement: 插件文字的语言

登记表里给用户看的文字（名字、图标上的字、简介、详细说明、"数据存在哪"、"它会"、"它碰不到"）和能力说明 SHALL 同时提供中文和英文；缺任何一种语言的登记表，登记处 SHALL 拒绝注册，并报出缺少的字段。插件接口（目录、详情、页面、动作、每日卡片）和秘书调用插件能力时，系统 SHALL 按这一次请求的语言（规则见 `user/language`）返回登记表文字，并把这一语言交给插件方；插件方在页面、动作提示、聊天卡片和每日卡片里生成的文字 SHALL 使用这一语言。插件接口的报错提示（例如"插件不存在""请先安装这个插件"）SHALL 按同一语言显示。用户自己的内容和第三方的原文（例如用户记下的笔记、新闻的来源名字和链接）SHALL 原样显示，SHALL NOT 翻译。

#### Scenario: 英文界面查看插件列表

- **WHEN** 用户以 `Accept-Language: en` 请求 `GET /api/plugins`
- **THEN** 「每日AI新闻」的名字 SHALL 为 `Daily AI News`，简介 SHALL 为英文，图标上的字 SHALL 为 `AI`

#### Scenario: 英文界面下的报错

- **WHEN** 请求语言为英文，用户请求 `GET /api/plugins/no-such-plugin`
- **THEN** 系统 SHALL 返回 HTTP 404，提示 SHALL 为含义等同于"插件不存在"的英文

#### Scenario: 登记表缺英文

- **WHEN** 一个插件的登记表缺少英文简介
- **THEN** 登记处 SHALL 拒绝注册这个插件，并在错误里写明缺少的是英文简介

### Requirement: 插件详情

`GET /api/plugins/:id` SHALL 返回该插件的完整登记表和当前用户的安装状态。插件编号不存在，或者该插件对当前用户不可用时，系统 SHALL 返回 HTTP 404，`message` 为 `插件不存在`。

#### Scenario: 查看每日AI新闻详情

- **WHEN** 用户请求 `GET /api/plugins/ai-news`
- **THEN** 系统 SHALL 返回名字「每日AI新闻」、"数据存在哪"、"它会"和"它碰不到"的内容，以及该用户是否已安装

#### Scenario: 不存在的插件

- **WHEN** 用户请求 `GET /api/plugins/not-a-plugin`
- **THEN** 系统 SHALL 返回 HTTP 404，`message` 为 `插件不存在`

### Requirement: 安装与卸载插件

`POST /api/plugins/:id/installation` SHALL 为当前用户安装该插件，`DELETE /api/plugins/:id/installation` SHALL 为当前用户卸载该插件。两个接口都 SHALL 幂等：重复安装 SHALL 成功且不产生第二条安装记录，卸载一个没装的插件 SHALL 成功且没有副作用。两个接口 SHALL 只作用于当前用户自己的安装记录。插件不存在或对当前用户不可用时 SHALL 返回 HTTP 404。

#### Scenario: 安装插件

- **WHEN** 用户调用 `POST /api/plugins/ai-news/installation`
- **THEN** 系统 SHALL 返回成功，随后 `GET /api/plugins` 中「每日AI新闻」的已安装标记 SHALL 为是

#### Scenario: 重复安装

- **WHEN** 用户已经安装了「每日AI新闻」，又调用一次安装接口
- **THEN** 系统 SHALL 返回成功，该用户的安装记录 SHALL 仍然只有一条

#### Scenario: 只影响自己

- **WHEN** 用户 A 卸载「每日AI新闻」，用户 B 也安装了它
- **THEN** 用户 B 的安装状态 SHALL 保持不变

### Requirement: 卸载时删除插件为该用户保存的数据

卸载插件时，系统 SHALL 在同一次操作里删除该插件为当前用户保存的全部数据（例如每日AI新闻的生成记录）。卸载成功后再安装 SHALL 从零开始，SHALL NOT 看到卸载前的数据。卸载 SHALL NOT 删除聊天记录里已经保存的插件卡片。

#### Scenario: 卸载后重新安装

- **WHEN** 用户今天已经生成过一份每日AI新闻，然后卸载再重新安装「每日AI新闻」
- **THEN** 今天的那份生成记录 SHALL 已不存在，再次打开时 SHALL 重新生成

### Requirement: 聊天页的插件抽屉

聊天页标题栏左侧 SHALL 显示一个打开插件抽屉的按钮。抽屉 SHALL 从左侧滑出，列出当前用户已安装的插件（图标、名字、一句话简介），点击某个插件 SHALL 打开它的插件页。抽屉底部 SHALL 有"全部插件"和"管理插件"两个入口，分别打开插件列表页和"我的"页里的已安装插件管理页。没有安装任何插件时，抽屉 SHALL 显示"还没有安装插件"，并保留"全部插件"入口。日历页和"我的"页的标题栏 SHALL NOT 增加这个按钮。

#### Scenario: 从抽屉打开插件

- **WHEN** 用户已安装「每日AI新闻」，在聊天页点击左上角按钮，再点击抽屉里的「每日AI新闻」
- **THEN** 抽屉 SHALL 关闭，App SHALL 打开「每日AI新闻」的插件页

#### Scenario: 没有安装插件

- **WHEN** 用户没有安装任何插件，打开抽屉
- **THEN** 抽屉 SHALL 显示"还没有安装插件"和"全部插件"入口

### Requirement: 插件列表页和详情页

插件列表页 SHALL 列出当前用户可用的全部插件，每行显示图标、名字、一句话简介、是否需要连接账号，以及"安装"或"已安装"。点击一行 SHALL 打开详情页。详情页 SHALL 显示图标、名字、详细说明，以及"数据存在哪""它会""它碰不到"三块内容；未安装时底部按钮为"安装"，已安装时为"打开"和"卸载"。安装成功后，抽屉里 SHALL 立即出现这个插件；安装或卸载失败时 SHALL 提示失败原因，按钮状态 SHALL 保持操作前的样子。

#### Scenario: 在详情页安装

- **WHEN** 用户在「每日AI新闻」详情页点击"安装"并成功
- **THEN** 底部按钮 SHALL 变为"打开"和"卸载"，打开抽屉 SHALL 能看到「每日AI新闻」

#### Scenario: 安装失败

- **WHEN** 用户点击"安装"，请求失败
- **THEN** App SHALL 提示失败原因，按钮 SHALL 仍是"安装"

### Requirement: "我的"页的插件分区

"我的"页 SHALL 在"助手设置"分区之后显示"插件"分区，其中"已安装的插件"一项显示已安装数量，点击打开已安装插件管理页。管理页 SHALL 列出已安装的插件，每个都可以卸载；卸载前 SHALL 弹出确认对话框，说明"卸载后，这个插件为你保存的数据会被删除"，用户确认后才发出卸载请求。

#### Scenario: 在管理页卸载

- **WHEN** 用户在管理页点击「每日AI新闻」的"卸载"，并在确认对话框里点击确认
- **THEN** App SHALL 调用卸载接口，成功后该插件 SHALL 从管理页和抽屉里消失

#### Scenario: 取消卸载

- **WHEN** 用户在确认对话框里点击取消
- **THEN** App SHALL NOT 发出任何请求，插件 SHALL 保持已安装
