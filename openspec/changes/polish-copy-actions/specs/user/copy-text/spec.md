## ADDED Requirements

### Requirement: 关于页的联系邮箱可以复制

「关于」页「联系我们」里的每个联系邮箱（产品反馈、商务合作）那一行，右边 SHALL 有一个复制图标。点这一行的任何位置，App SHALL 把这个邮箱地址放进系统剪贴板，并弹出「已复制」提示（见「复制后的提示和菜单文案」）。点邮箱 SHALL NOT 打开邮件应用。图标的提示文字 SHALL 是「复制」（英文界面为「Copy」）。复制 SHALL NOT 向服务端发请求。

#### Scenario: 复制产品反馈邮箱

- **WHEN** 用户在「关于」页点「产品反馈」那一行
- **THEN** 剪贴板里 SHALL 是 `feedback@mysecretary.app`，App SHALL 弹出「已复制」，SHALL NOT 打开邮件应用

#### Scenario: 复制商务合作邮箱

- **WHEN** 用户在「关于」页点「商务合作」那一行的邮箱文字
- **THEN** 剪贴板里 SHALL 是 `business@mysecretary.app`，App SHALL 弹出「已复制」

#### Scenario: 英文界面

- **WHEN** 界面语言为 English，用户打开「关于」页
- **THEN** 两行的复制图标提示文字 SHALL 是「Copy」，点击后的提示 SHALL 是「Copied」

### Requirement: 记一条之后的确认卡片带笔记全文

秘书用「记一条」把笔记存进飞书之后给出的确认卡片，正文只显示笔记的前 100 个字。笔记比 100 个字更长时，这张卡片 SHALL 带上专供复制的全文（见「插件卡片可以带专供复制的全文」），内容是笔记正文的全部，MUST NOT 包含标题和标签；笔记不比 100 个字长时，卡片 SHALL NOT 带全文。全文 SHALL 不超过 2000 个字（「记一条」本身收的笔记最长就是 2000 个字）。

#### Scenario: 记了一条长笔记

- **WHEN** 用户说「记一下……」后面跟一段 300 个字的内容，秘书存好笔记并给出确认卡片，用户长按这张卡片并点「复制」
- **THEN** 卡片上 SHALL 仍只显示前 100 个字，剪贴板里 SHALL 是这条笔记的 300 个字，不含标题

#### Scenario: 记了一条短笔记

- **WHEN** 用户记了一条 60 个字的笔记
- **THEN** 确认卡片 SHALL NOT 带专供复制的全文，复制到的是卡片显示的标题和正文

### Requirement: 第一次看到回复时提示可以长按复制

用户在聊天页第一次看到秘书正常答完一条回复时，App SHALL 在屏幕下方弹出一条约 3 秒的提示，告诉用户长按消息或卡片可以复制（中文「长按消息或卡片可以复制」，英文「Long-press a message or card to copy」，随当前界面语言）。这条提示每台设备 SHALL 只出现一次，退出再打开 App 后 SHALL NOT 再出现。已经弹出过复制菜单的设备（用户自己发现了长按复制），SHALL NOT 再出现这条提示。回复以出错结束时 SHALL NOT 提示，也 SHALL NOT 用掉这唯一的一次机会。用户在日历页或任务详情页底部的内嵌聊天框里收到的回复 SHALL NOT 触发这条提示，也 SHALL NOT 用掉这唯一的一次机会。

#### Scenario: 第一次回复结束

- **WHEN** 一台从没提示过的设备上，用户在聊天页发了一条消息，秘书正常答完
- **THEN** 屏幕下方 SHALL 弹出「长按消息或卡片可以复制」，约 3 秒后消失

#### Scenario: 之后不再提示

- **WHEN** 提示过一次之后，用户又收到回复，或者退出 App 再重新打开后收到回复
- **THEN** App SHALL NOT 再弹这条提示

#### Scenario: 已经用过长按复制

- **WHEN** 用户在这台设备上已经长按过气泡并弹出了复制菜单，之后第一次在聊天页收到回复
- **THEN** App SHALL NOT 弹这条提示

#### Scenario: 回复出错

- **WHEN** 一台没提示过的设备上，秘书的回复以出错结束
- **THEN** App SHALL NOT 弹提示；下一次正常答完的回复 SHALL 仍然弹出这条提示

#### Scenario: 在日历页的内嵌聊天框里收到回复

- **WHEN** 一台没提示过的设备上，用户在日历页展开内嵌聊天框发消息，秘书正常答完
- **THEN** App SHALL NOT 弹提示；用户之后在聊天页收到第一条正常回复时 SHALL 弹出

#### Scenario: 英文界面

- **WHEN** 界面语言为 English，一台没提示过的设备上，用户在聊天页收到第一条正常回复
- **THEN** 提示 SHALL 是「Long-press a message or card to copy」
