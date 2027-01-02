## MODIFIED Requirements

### Requirement: 登记表与可见范围

「飞书笔记」的插件编号 SHALL 为 `feishu-notes`，需要连接账号，`serviceName` SHALL 为 `{ zh: '飞书', en: 'Feishu' }`，名字 SHALL 为 `{ zh: '飞书笔记', en: 'Feishu Notes' }`，不声明每日卡片。登记表的内容 SHALL 是（中英文都须提供，以下为精确文本）：

| 字段 | 中文 | 英文 |
|------|------|------|
| 简介 | 说一句就记下，存进你的飞书 | Say it once and it is saved to your Feishu |
| 说明 | 对秘书说"记一下……"，笔记就存进你自己飞书里的多维表格，在 App 里也能翻看。 | Tell your assistant "note this…" and it is saved to a Base in your own Feishu, which you can also browse in the app. |
| 数据存在哪 | 笔记存在你自己飞书里的「我的秘书笔记」多维表格 | Notes are stored in the "My Secretary Notes" Base in your own Feishu |
| 它会（1） | 把你让它记的内容写进这张表 | Write what you ask it to note into that Base |
| 它会（2） | 读这张表里的笔记，用来列出和搜索 | Read notes from that Base to list and search them |
| 它会（3） | 在你的飞书里建一个只给你用的应用 | Create an app in your Feishu that is just for you |
| 它碰不到（1） | 你的日程、聊天记录和其他插件的数据 | Your schedule, chat history, or other plugins' data |
| 它碰不到（2） | 你飞书里多维表格以外的文档、消息和日历 | Documents other than Bases, messages and calendars in your Feishu |

只有用户编号在配置的白名单里（或白名单含 `*`）时，这个插件才对该用户可用：白名单之外的用户，插件列表里 SHALL NOT 出现它，请求它的任何接口 SHALL 返回 HTTP 404。

#### Scenario: 白名单里的用户

- **WHEN** 白名单里的用户请求 `GET /api/plugins`
- **THEN** 列表 SHALL 包含「飞书笔记」，需要连接账号为是

#### Scenario: 白名单外的用户

- **WHEN** 不在白名单里的用户请求 `GET /api/plugins/feishu-notes`
- **THEN** 系统 SHALL 返回 HTTP 404，`message` 为 `插件不存在`

#### Scenario: 对所有人开放

- **WHEN** 白名单是 `*`
- **THEN** 任何用户的插件列表 SHALL 包含「飞书笔记」
