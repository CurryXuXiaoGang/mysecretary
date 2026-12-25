# web/chat Specification

## Purpose

规定网页版主页上用户怎样和秘书对话：同一份历史记录、发送与流式回复、消息里的任务卡片和插件卡片、主动问候，以及点数不足时的提示。

## Requirements

### Requirement: 同一段对话
网页 SHALL 显示与 App 相同的聊天记录，最新消息在底部，向上滚动 SHALL 加载更早的消息。打开主页时 SHALL 停在最新消息处。

#### Scenario: 手机说过的话
- **WHEN** 用户在手机上聊过之后打开网页主页
- **THEN** SHALL 看到这些消息

#### Scenario: 加载更早
- **WHEN** 历史超过 20 条，用户滚到顶部
- **THEN** SHALL 加载更早的消息，当前阅读位置不跳动

### Requirement: 发送与流式回复
按 Enter SHALL 发送，Shift+Enter SHALL 换行；输入法正在组字时按 Enter SHALL NOT 发送。回复 SHALL 逐段显示并带光标，联网搜索时状态行显示服务端给出的进度。内容超过 500 字 SHALL 提示并不发送；回复进行中 SHALL NOT 能再发。出错时 SHALL 显示原因，已输入的问题仍留在对话里可见。

#### Scenario: 中文输入法选词
- **WHEN** 拼音组字中按 Enter 选词
- **THEN** SHALL NOT 发送消息

#### Scenario: 逐字出现
- **WHEN** 发送一条消息
- **THEN** 回复 SHALL 边生成边显示，不等全部完成

#### Scenario: 超长
- **WHEN** 输入超过 500 字后发送
- **THEN** SHALL 提示内容太长，SHALL NOT 发请求

### Requirement: 消息呈现
秘书回复里以 `·` 开头的行 SHALL 显示为任务卡片，第二个 `·` 之后为时间。消息内容 SHALL 按纯文本显示，其中的 HTML SHALL NOT 被解释。带插件卡片的消息 SHALL 显示卡片的标题和内容，本批 SHALL NOT 提供插件页入口和卡片按钮。

#### Scenario: 任务卡片
- **WHEN** 回复含「· 部门周会 · 10:00」
- **THEN** SHALL 显示为一张卡片，标题「部门周会」，时间「10:00」

#### Scenario: 消息里有标签
- **WHEN** 消息内容是 `<img src=x onerror=alert(1)>`
- **THEN** SHALL 原样显示这串文字，SHALL NOT 执行

### Requirement: 主动问候
网页 SHALL 按与 App 相同的三种时机和文案在打开主页时显示问候（见 `chat/assistant-behavior`），每个浏览器各自记录当天是否已显示。问候 SHALL NOT 调用模型，SHALL NOT 扣点。

#### Scenario: 当天第一次打开
- **WHEN** 晨间时间之后当天第一次在本浏览器打开主页
- **THEN** SHALL 显示晨间问候和今天的任务摘要

### Requirement: 点数不足
点数余额为零时输入框 SHALL 禁用并显示点数不足的横幅。本批网页没有充值，横幅 SHALL 说明请在手机 App 里充值。

#### Scenario: 余额为零
- **WHEN** 余额为零的用户打开主页
- **THEN** 输入框 SHALL 禁用，横幅 SHALL 提示到手机 App 充值
