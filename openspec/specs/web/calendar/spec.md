# web/calendar Specification

## Purpose

规定网页主页上的月历、当天任务和任务详情，以及在网页上可以直接对日级任务做的两件事：勾选完成和删除。

## Requirements

### Requirement: 主页布局
窗口宽度不小于 900 像素时主页 SHALL 左侧显示月历和当天任务、右侧显示聊天；更窄时 SHALL 分「聊天」「日历」两个标签（第二行导航里的两项，见 `web/access`），默认聊天，「日历」标签底部 SHALL 有一个聊天输入框。任务内容的创建和修改 SHALL 只能通过聊天。

#### Scenario: 宽屏
- **WHEN** 在 1280 像素宽的窗口打开主页
- **THEN** 日历和聊天 SHALL 同时可见

#### Scenario: 窄屏
- **WHEN** 在手机浏览器打开主页
- **THEN** SHALL 只显示聊天，可切到日历，页面 SHALL NOT 出现横向滚动

#### Scenario: 在日历标签里说话
- **WHEN** 用户在手机浏览器的「日历」标签选中 12 月 30 日，在底部输入「加一个 19 点的健身」并发送
- **THEN** 对话 SHALL 在输入框上方展开，占内容区的一半，可以收起；任务 SHALL 建在 12 月 30 日

### Requirement: 月历与当天任务
月历 SHALL 在有任务的日期打点，一条 1 个、两条 2 个、三条及以上 3 个；SHALL 标出今天，选中别的日期时也看得出；默认选中今天，可切换月份；翻到别的月 SHALL 自动选中同一个号数并换成那一天的任务，那个月没有这个号数的选最后一天。下方 SHALL 列出选中日期的日级任务（标题、开始和结束时间、预计耗时、状态）和「x / y 项已完成」。状态 SHALL 看得出：没打勾的勾选圈，过了时间的是警告色并写「未确认」，进行中的是主色，还没开始的是灰色；打了勾的是成功色。取回失败 SHALL 显示原因和重试，SHALL NOT 显示成没有任务。

#### Scenario: 选另一天
- **WHEN** 用户点月历上的某一天
- **THEN** 下方 SHALL 显示那一天的任务

#### Scenario: 过了点没打勾
- **WHEN** 现在是 10:00，今天 08:00 到 08:30 的任务还没打勾
- **THEN** 这一条 SHALL 写「未确认」，勾选圈 SHALL 是警告色

#### Scenario: 断网
- **WHEN** 取任务时网络失败
- **THEN** SHALL 显示失败原因和重试按钮

### Requirement: 聊天带页面上下文并刷新日历
宽屏下发送的消息、窄屏在「日历」标签里发送的消息 SHALL 带日历上下文（选中日期），在任务详情页发送的 SHALL 带任务上下文（见 `chat/page-context`）；窄屏「聊天」标签发送的 SHALL NOT 带。每次回复结束（含出错）后 SHALL 刷新当天任务、月历打点和打开着的任务详情。

#### Scenario: 这一天
- **WHEN** 宽屏下选中 12 月 30 日后说「加一个 19 点的健身」
- **THEN** 任务 SHALL 建在 12 月 30 日，回复结束后左侧 SHALL 出现它

### Requirement: 勾选与删除
日级任务 SHALL 可勾选完成和取消；点击后立即显示新状态，失败 SHALL 回退并提示。日级任务 SHALL 可通过删除按钮删除，删除前 SHALL NOT 弹确认（可在对话里撤销），删除后 SHALL 立即从列表消失，失败 SHALL 恢复并提示。已取消的任务和年、月、周任务 SHALL NOT 显示勾选框。

#### Scenario: 勾选同步到手机
- **WHEN** 用户在网页勾选一条任务
- **THEN** 手机 App 刷新后 SHALL 显示已完成

#### Scenario: 删除后撤销
- **WHEN** 用户删除一条任务后说「撤销上一次修改」
- **THEN** 任务 SHALL 回到列表

### Requirement: 任务详情
`/task/<编号>` SHALL 显示该任务的层级链、日期、时间、状态和描述，并带聊天框；日期不是今年的 SHALL 带年份。打开这一页 SHALL NOT 往对话里加主动问候或每日卡片。任务不存在 SHALL 显示「任务不存在」；取回失败 SHALL 显示原因和重试。

#### Scenario: 别人的任务
- **WHEN** 打开不属于自己的任务编号
- **THEN** SHALL 显示「任务不存在」

#### Scenario: 早上直接打开一条任务
- **WHEN** 当天还没打开过主页，用户直接打开一条任务的地址
- **THEN** 下面的聊天框里 SHALL NOT 出现晨间问候；之后打开主页 SHALL 照常出现

### Requirement: 双击删除只删一条
在日历里点任务的「删除」后，这一条立刻消失，下一条会顶到同一个位置。用户双击时 SHALL 只删除第一条，SHALL NOT 连带删除顶上来的那条；过一会儿再点 SHALL 照常删除。

#### Scenario: 双击第一条的删除
- **WHEN** 当天有三条任务，用户双击第一条的「删除」
- **THEN** SHALL 只删掉第一条，另外两条 SHALL 还在

### Requirement: 任务备注里的链接能点
任务详情页显示备注时，以 `https://` 开头的地址 SHALL 显示为链接，在新标签页打开；链接 SHALL 在空白或中文标点前结束。其他文字，包括 `http://` 开头的地址，SHALL 原样显示、不能点。「复制」的内容 SHALL 仍是整段原文。

#### Scenario: 方案任务的参考链接
- **WHEN** 任务备注是「先听一遍 https://example.com/a，再跟读」
- **THEN** 只有 `https://example.com/a` SHALL 能点，点了 SHALL 在新标签页打开

#### Scenario: 不安全的地址
- **WHEN** 备注里有 `javascript:alert(1)` 或 `http://` 开头的地址
- **THEN** SHALL 显示成普通文字，SHALL NOT 能点

### Requirement: 任务详情页宽屏分两栏
视口宽度不小于 900 像素时，任务详情页 SHALL 左边显示任务信息、右边显示聊天，两边各自滚动，输入框在右边底部。更窄时 SHALL 上下排，和原来一样。

#### Scenario: 电脑上看任务
- **WHEN** 用户在 1440 像素宽的浏览器里打开一条任务
- **THEN** 任务信息 SHALL 在左边，聊天和输入框 SHALL 在右边
