## Purpose

定义测试账户和插件的关系：测试账户能看到哪些按名单放行的插件（目前是飞书笔记），以及它写进飞书的笔记怎样标出来源，免得和真实笔记混在一起。插件目录、页面、聊天接入见 `plugin/catalog`、`plugin/page`、`plugin/chat`，飞书笔记本身见 `plugin/feishu-notes` 和 `plugin/account-link`。

## Requirements

### Requirement: 测试账户能看到主人名单里任何一人能看到的插件

对只对名单里的用户开放的插件（目前是飞书笔记），测试账户 SHALL 能看到它，当且仅当 `test_account.owner_user_ids` 里至少有一个用户能看到它。插件没有名单限制时，测试账户和普通账户 SHALL 看到一样的目录。测试账户的用户编号 SHALL NOT 需要被写进任何插件自己的名单里。插件整体关闭时（如飞书的名单为空），测试账户 SHALL 同样看不到它。

#### Scenario: 主人能看到飞书笔记，测试账户也能

- **WHEN** 飞书笔记的名单里有 `test_account.owner_user_ids` 中的某个用户，测试账户请求插件目录
- **THEN** 目录里 SHALL 有飞书笔记，即使测试账户的编号不在飞书笔记的名单里

#### Scenario: 飞书笔记对所有人关闭

- **WHEN** 飞书笔记的名单为空，测试账户请求插件目录
- **THEN** 目录里 SHALL NOT 有飞书笔记

#### Scenario: 主人都不在飞书名单里

- **WHEN** `test_account.owner_user_ids` 里没有任何人在飞书笔记的名单里
- **THEN** 测试账户 SHALL NOT 能看到飞书笔记

#### Scenario: 没有名单限制的插件

- **WHEN** 测试账户请求插件目录，目录里有不限名单的插件（如每日AI新闻）
- **THEN** 测试账户 SHALL 看到与普通账户相同的这些插件

### Requirement: 测试账户写进飞书的笔记标题带「【测试账户添加】」前缀

测试账户通过聊天（`add_note`）或插件页写进飞书的每一条笔记，飞书表里「标题」列的值 SHALL 以「【测试账户添加】」开头，原标题紧跟其后（没有标题时用内容的前 20 个字作标题，同样加前缀）。内容、标签、来源、记录时间 SHALL NOT 加前缀或改动。前缀 SHALL 与界面语言无关，一律是中文原文。聊天里的笔记卡片和插件页上显示的标题 SHALL 与写入飞书的标题一致。普通账户写的笔记 SHALL NOT 加前缀。

#### Scenario: 聊天里记笔记

- **WHEN** 测试账户的助手调用 `add_note`，标题为「买牛奶」
- **THEN** 飞书「标题」列 SHALL 为「【测试账户添加】买牛奶」，聊天里的笔记卡片标题 SHALL 同样是这个值

#### Scenario: 没有标题时用内容前 20 个字

- **WHEN** 测试账户的助手调用 `add_note` 时没给标题，内容是一段超过 20 个字的话
- **THEN** 标题 SHALL 为「【测试账户添加】」加内容的前 20 个字，「内容」列 SHALL 是完整原文

#### Scenario: 在插件页添加

- **WHEN** 测试账户在飞书笔记的插件页输入文字并添加
- **THEN** 写入飞书的标题 SHALL 带「【测试账户添加】」前缀，内容 SHALL 是输入的原文

#### Scenario: 英文界面前缀不变

- **WHEN** 测试账户的界面语言是英文，记一条笔记
- **THEN** 前缀 SHALL 仍是「【测试账户添加】」

#### Scenario: 普通账户不加前缀

- **WHEN** 普通账户（包括名单内的主人自己的账户）记一条笔记
- **THEN** 标题 SHALL NOT 带该前缀

### Requirement: 清空之后飞书笔记照常写进原来的表

测试账户清空之后，飞书的连接和笔记表位置仍在（见 `user/test-account-reset`）。用户重新安装飞书笔记后 SHALL 不需要重新授权，之后记的笔记 SHALL 写进清空之前使用的那张表，SHALL NOT 新建表。

#### Scenario: 清空后重新安装并记笔记

- **WHEN** 测试账户清空后，用户重新安装飞书笔记并记一条笔记
- **THEN** 插件 SHALL 显示已连接，笔记 SHALL 写进原来的表，飞书里 SHALL NOT 多出新的笔记表
