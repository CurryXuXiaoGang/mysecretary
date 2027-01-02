# web/chat Specification

## Purpose

规定网页版主页上用户怎样和秘书对话：同一份历史记录、发送与流式回复、消息里的任务卡片和插件卡片、主动问候，以及点数不足时的提示。

## Requirements

### Requirement: 同一段对话
网页 SHALL 显示与 App 相同的聊天记录，最新消息在底部，向上滚动 SHALL 加载更早的消息。打开主页时 SHALL 停在最新消息处；正在翻旧消息时去了别的页面，返回后 SHALL 仍停在原来那条，在那边又说过话的 SHALL 到最新消息处；窄屏再点一次「聊天」标签 SHALL 回到最新消息。第一次加载和加载更早的消息时 SHALL 有提示；最近的消息撑不满窗口时 SHALL 接着加载更早的。消息时间 SHALL 和 App 一样写：今天的只写钟点，昨天的写「昨天」和钟点，再早的写月日和钟点，不是今年的带年份。

#### Scenario: 手机说过的话
- **WHEN** 用户在手机上聊过之后打开网页主页
- **THEN** SHALL 看到这些消息

#### Scenario: 加载更早
- **WHEN** 历史超过 20 条，用户滚到顶部
- **THEN** SHALL 加载更早的消息，当前阅读位置不跳动

#### Scenario: 昨天的消息
- **WHEN** 一条消息是昨天 14:05 发的
- **THEN** 时间 SHALL 写「昨天 14:05」

#### Scenario: 从卡片点进插件再返回
- **WHEN** 用户翻到昨天的 AI 新闻卡片，点「打开插件」，再按浏览器后退
- **THEN** 聊天 SHALL 仍停在原来那条

### Requirement: 发送与流式回复
输入框 SHALL 随内容变高，最多 4 行，再多在框里滚动。用键盘的设备上按 Enter SHALL 发送，Shift+Enter SHALL 换行；只有触屏的设备上按 Enter SHALL 换行，点「发送」才发出。输入法正在组字时按 Enter SHALL NOT 发送。回复 SHALL 逐段显示并带光标，联网搜索时状态行显示服务端给出的进度。内容超过 500 字 SHALL 提示并不发送；回复进行中 SHALL NOT 能再发。出错时 SHALL 显示原因，已输入的问题仍留在对话里可见。

#### Scenario: 中文输入法选词
- **WHEN** 拼音组字中按 Enter 选词
- **THEN** SHALL NOT 发送消息

#### Scenario: 逐字出现
- **WHEN** 发送一条消息
- **THEN** 回复 SHALL 边生成边显示，不等全部完成

#### Scenario: 超长
- **WHEN** 输入超过 500 字后发送
- **THEN** SHALL 提示内容太长，SHALL NOT 发请求

#### Scenario: 手机浏览器里分行写
- **WHEN** 用户在手机浏览器里写了一行，按键盘上的回车
- **THEN** SHALL 换到第二行，两行 SHALL 都看得到，SHALL NOT 发送

### Requirement: 消息呈现
秘书回复里以 `·` 开头的行 SHALL 显示为任务卡片，第二个 `·` 之后为时间。消息内容 SHALL 按纯文本显示，其中的 HTML SHALL NOT 被解释。带插件卡片的消息 SHALL 按 `web/plugins` 的「聊天里的插件卡片」显示。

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
点数余额为零时输入框 SHALL 禁用并显示点数不足的横幅。横幅 SHALL 写「点数不足，点击充值继续使用」，点一下 SHALL 进充值页（见 `web/billing`）；窄屏「日历」标签底部的聊天框上那条横幅也 SHALL 一样。充好以后回到网页，输入框 SHALL 恢复可用，SHALL NOT 需要刷新。

#### Scenario: 余额为零
- **WHEN** 余额为零的用户打开主页
- **THEN** 输入框 SHALL 禁用，横幅 SHALL 写「点数不足，点击充值继续使用」

#### Scenario: 从横幅去充值
- **WHEN** 余额为零的用户点横幅，在充值页充了 1200 点，再回到主页
- **THEN** 横幅 SHALL 消失，SHALL 能直接输入

#### Scenario: 在手机上充好了
- **WHEN** 用户在手机上充值成功，回来动一下电脑的鼠标
- **THEN** 横幅 SHALL 消失，SHALL 能直接输入

### Requirement: 换回来就是最新的
用户离开再回来时，网页 SHALL 重取当前看得到的内容：聊天记录、月历和当天任务、任务详情、插件详情、点数、复盘。切走标签页或程序、锁屏后再回来算回来；15 秒没碰过这个页面，又动了鼠标、键盘或触屏，也算。重取 SHALL NOT 闪成加载中，SHALL NOT 丢掉没发出的字，SHALL NOT 挪动正在看的位置（离开期间新消息超过 20 条、接不上的除外）；重取失败 SHALL 保留原来的内容；取到了的，在别处清掉的记录（测试账户在手机上清空，或者每天自动清空）SHALL 跟着没有。正在回复时 SHALL 等回复结束。

在主页上回来，主动问候和每日卡片 SHALL 和重新打开主页一样按时机出现，当天出过的不再出；日期变了的，原来选中「今天」的 SHALL 跟到新的今天。用户没有在这个浏览器里选过语言的，SHALL 跟着账号现在的语言变。

#### Scenario: 手机上刚加了任务
- **WHEN** 电脑上一直开着主页，用户拿起手机加了今天 16:00 的任务，再回来动一下电脑的鼠标
- **THEN** 今天的列表里 SHALL 出现这条任务，聊天里 SHALL 出现手机上说的话，SHALL NOT 需要刷新

#### Scenario: 开着过夜
- **WHEN** 主页从昨天一直开着，今天早上用户换回这个标签页
- **THEN** 日历 SHALL 选中今天，SHALL 出现晨间问候和今天的每日卡片

#### Scenario: 正在往上翻旧消息
- **WHEN** 用户翻到上周的消息，离开再回来
- **THEN** SHALL 仍停在刚才看的地方
