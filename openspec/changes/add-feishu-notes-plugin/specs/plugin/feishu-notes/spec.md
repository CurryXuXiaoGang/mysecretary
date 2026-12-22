## Purpose

规定「飞书笔记」插件：谁能看到它，连接后在用户飞书里建的笔记表长什么样，秘书怎么记笔记、搜笔记、看最近的笔记，插件页的内容，以及表被删掉、飞书出错时的处理。笔记只存在用户自己的飞书里，我们只记那张表在哪里。

## ADDED Requirements

### Requirement: 登记表与可见范围

「飞书笔记」的插件编号 SHALL 为 `feishu-notes`，需要连接账号，`serviceName` SHALL 为 `{ zh: '飞书', en: 'Feishu' }`，名字 SHALL 为 `{ zh: '飞书笔记', en: 'Feishu Notes' }`，不声明每日卡片。登记表的内容 SHALL 是（中英文都须提供，以下为精确文本）：

| 字段 | 中文 | 英文 |
|------|------|------|
| 简介 | 说一句就记下，存进你的飞书 | Say it once and it is saved to your Feishu |
| 说明 | 对秘书说"记一下……"，笔记就存进你自己飞书里的多维表格，在 App 里也能翻看。 | Tell your assistant "note this…" and it is saved to a Base in your own Feishu, which you can also browse in the app. |
| 数据存在哪 | 笔记存在你自己飞书里的「我的秘书笔记」多维表格 | Notes are stored in the "My Secretary Notes" Base in your own Feishu |
| 它会（1） | 把你让它记的内容写进这张表 | Write what you ask it to note into that Base |
| 它会（2） | 读这张表里的笔记，用来列出和搜索 | Read notes from that Base to list and search them |
| 它碰不到（1） | 你的日程、聊天记录和其他插件的数据 | Your schedule, chat history, or other plugins' data |
| 它碰不到（2） | 你飞书里的其他文档和表格 | Other documents and Bases in your Feishu |

只有用户编号在配置的白名单里时，这个插件才对该用户可用：白名单之外的用户，插件列表里 SHALL NOT 出现它，请求它的任何接口 SHALL 返回 HTTP 404。

#### Scenario: 白名单里的用户

- **WHEN** 白名单里的用户请求 `GET /api/plugins`
- **THEN** 列表 SHALL 包含「飞书笔记」，需要连接账号为是

#### Scenario: 白名单外的用户

- **WHEN** 不在白名单里的用户请求 `GET /api/plugins/feishu-notes`
- **THEN** 系统 SHALL 返回 HTTP 404，`message` 为 `插件不存在`

### Requirement: 首次连接时建表

第一次连接成功时，系统 SHALL 在用户飞书的云空间里新建一张名为「我的秘书笔记」的多维表格，包含五列：标题（文本）、内容（多行文本）、标签（多选）、记录时间（日期时间）、来源（单选：聊天、插件页）。系统 SHALL 只保存这张表的位置（表的编号和链接），SHALL NOT 保存任何笔记内容。断开后重新连接 SHALL 继续使用原来的表；卸载插件后再连接 SHALL 新建一张，原来的表留在用户的飞书里。

#### Scenario: 第一次连接

- **WHEN** 用户第一次连接飞书成功
- **THEN** 用户飞书里 SHALL 出现「我的秘书笔记」多维表格，包含上述五列

#### Scenario: 断开后重连

- **WHEN** 用户断开飞书后又重新连接
- **THEN** 系统 SHALL 继续写入原来那张表，SHALL NOT 新建第二张

### Requirement: 记一条笔记

「飞书笔记」SHALL 给秘书提供"记一条笔记"（英文名 "Save a note"，`changesData: true`）能力，参数为内容（必填，不超过 2000 字）、标题（可选，不超过 30 字）和标签（可选，最多 5 个，每个不超过 10 字）。没有标题时，系统 SHALL 用内容的前 20 个字作标题。系统 SHALL 在笔记表里新增一行，记录时间为当前时间，来源为"聊天"；成功后交给模型的结果 SHALL 包含已保存、标题和标签，并附一张卡片：标题、内容前 100 字、标签、"在飞书打开"链接。秘书 SHALL 在用户说"记一下""帮我记""记到飞书"之类的话时调用这项能力，SHALL NOT 把笔记建成任务。

#### Scenario: 聊天里记笔记

- **WHEN** 已连接飞书的用户说"记一下，下周三和客户A过合同"
- **THEN** 笔记表里 SHALL 新增一行，内容包含"下周三和客户A过合同"，来源为"聊天"，秘书回复下方 SHALL 附一张带"在飞书打开"的笔记卡片，SHALL NOT 新建任何任务

#### Scenario: 没给标题

- **WHEN** 秘书调用记笔记能力时只给了内容
- **THEN** 这一行的标题 SHALL 是内容的前 20 个字

### Requirement: 搜笔记和看最近的笔记

「飞书笔记」SHALL 给秘书提供"搜笔记"（英文名 "Search notes"，`changesData: false`，参数为关键词）和"看最近的笔记"（英文名 "Recent notes"，`changesData: false`，参数为最近几天，缺省 7、最大 30）两项能力。搜笔记 SHALL 返回标题或内容包含关键词的笔记，按记录时间从新到旧最多 10 条；看最近的笔记 SHALL 返回这几天内的笔记，从新到旧最多 20 条。结果交给模型时，每条只带标题、内容前 200 字、标签和记录时间，并附一张列出这些笔记的卡片。没有结果时 SHALL 如实返回没有找到。

#### Scenario: 搜关键词

- **WHEN** 用户问"我记过跟客户A有关的什么"
- **THEN** 秘书 SHALL 调用搜笔记能力，回复里 SHALL 只提到搜到的笔记，回复下方 SHALL 附一张列出它们的卡片

#### Scenario: 没搜到

- **WHEN** 搜笔记没有任何结果
- **THEN** 秘书 SHALL 回复没有找到相关的笔记，SHALL NOT 编造笔记内容

### Requirement: 插件页

「飞书笔记」的首页 SHALL 依次显示：搜索框；"写一条"输入框（多行，提交按钮为"记下"）；最近 30 条笔记，按记录日期分组，每条显示标题、内容前 100 字、标签、记录时间和"在飞书打开"链接。在搜索框提交关键词后，页面 SHALL 只显示搜索结果，并显示"清除搜索"按钮。在输入框提交内容后，系统 SHALL 在笔记表里新增一行，来源为"插件页"，页面 SHALL 刷新并提示"已记到飞书"。还没有笔记时 SHALL 显示空状态："还没有笔记，对秘书说「记一下……」试试"。未连接或需要重新连接时，首页 SHALL 只显示提示和"连接飞书"按钮，按钮的行为见 openspec/specs/plugin/account-link 的「连接状态的显示」。

#### Scenario: 在插件页写一条

- **WHEN** 已连接的用户在插件页的输入框写下"周末给爸妈打电话"并点击"记下"
- **THEN** 笔记表里 SHALL 新增这一行，来源为"插件页"，页面 SHALL 刷新出这条，并提示"已记到飞书"

#### Scenario: 在插件页搜索

- **WHEN** 用户在搜索框输入"合同"并提交
- **THEN** 页面 SHALL 只显示标题或内容包含"合同"的笔记，并有"清除搜索"按钮

### Requirement: 表被删掉时自动新建

写入笔记时，如果飞书返回这张表已不存在，系统 SHALL 新建一张「我的秘书笔记」，更新保存的位置，再写入这一条，并在结果里说明"原来的笔记表找不到了，已经新建了一张"。列表和搜索时表不存在，SHALL 显示"笔记表找不到了，记下一条新笔记时会自动新建"，SHALL NOT 自动新建。

#### Scenario: 表被删后记笔记

- **WHEN** 用户在飞书里删掉了「我的秘书笔记」，然后对秘书说"记一下买牛奶"
- **THEN** 系统 SHALL 新建一张表并写入这一条，秘书 SHALL 告诉用户原来的表找不到了、已经新建

### Requirement: 飞书出错时的提示

调用飞书接口超时、被限流或返回其他错误时，系统 SHALL NOT 重复写入同一条笔记，交给模型的结果和插件页 SHALL 显示"飞书暂时不可用，请稍后再试"；连接失效时 SHALL 按「钥匙的保存与续期」标记为需要重新连接，并提示"飞书连接已失效，请重新连接"。错误内容 SHALL NOT 包含凭证。

#### Scenario: 飞书限流

- **WHEN** 记笔记时飞书返回限流错误
- **THEN** 秘书 SHALL 回复"飞书暂时不可用，请稍后再试"，SHALL NOT 声称已经记下
