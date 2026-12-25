# web/calendar Specification

## Purpose

规定网页主页上的月历、当天任务和任务详情，以及在网页上可以直接对日级任务做的两件事：勾选完成和删除。

## Requirements

### Requirement: 主页布局
窗口宽度不小于 900 像素时主页 SHALL 左侧显示月历和当天任务、右侧显示聊天；更窄时 SHALL 分「聊天」「日历」两个标签，默认聊天。任务内容的创建和修改 SHALL 只能通过聊天。

#### Scenario: 宽屏
- **WHEN** 在 1280 像素宽的窗口打开主页
- **THEN** 日历和聊天 SHALL 同时可见

#### Scenario: 窄屏
- **WHEN** 在手机浏览器打开主页
- **THEN** SHALL 只显示聊天，可切到日历，页面 SHALL NOT 出现横向滚动

### Requirement: 月历与当天任务
月历 SHALL 在有任务的日期打点，默认选中今天，可切换月份。下方 SHALL 列出选中日期的日级任务（标题、时间、预计耗时、状态）和「x / y 项已完成」。取回失败 SHALL 显示原因和重试，SHALL NOT 显示成没有任务。

#### Scenario: 选另一天
- **WHEN** 用户点月历上的某一天
- **THEN** 下方 SHALL 显示那一天的任务

#### Scenario: 断网
- **WHEN** 取任务时网络失败
- **THEN** SHALL 显示失败原因和重试按钮

### Requirement: 聊天带页面上下文并刷新日历
宽屏下发送的消息 SHALL 带日历上下文（选中日期），在任务详情页发送的 SHALL 带任务上下文（见 `chat/page-context`）；窄屏聊天标签发送的 SHALL NOT 带。每次回复结束（含出错）后 SHALL 刷新当天任务、月历打点和打开着的任务详情。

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
`/task/<编号>` SHALL 显示该任务的层级链、日期、时间、状态和描述，并带聊天框。任务不存在 SHALL 显示「任务不存在」；取回失败 SHALL 显示原因和重试。

#### Scenario: 别人的任务
- **WHEN** 打开不属于自己的任务编号
- **THEN** SHALL 显示「任务不存在」
