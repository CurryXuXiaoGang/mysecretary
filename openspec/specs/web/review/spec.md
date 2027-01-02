# web/review Specification

## Purpose
规定网页上的按月复盘：从哪里进、一页里有什么、怎么翻月。哪些任务计入、数字怎么算由服务端定，见 `task/monthly-review`。

## Requirements

### Requirement: 网页的复盘页
第二行导航的「目标与复盘」SHALL 打开 `/review`。这一页 SHALL 和手机的复盘页内容相同（见 `task/monthly-review`「App 的复盘页」）：所选周期的总数、各时段、延期最多的任务、目标（见 `task/goal-levels`、`task/monthly-review`「复盘里的目标」和「看当前这一期时列出别的时间到期的目标」）、秘书的建议（见 `task/review-advice`）和它们的说明；数字 SHALL 用服务端给的，SHALL NOT 另算。上面的内容滚动，底部固定一个聊天框（宽度跟着内容）（见 `chat/inline-chat`「复盘页的聊天框」），发出的消息带上正在看的周期，回复结束后 SHALL 重新取这一期的数据。打开时 SHALL 显示当月；SHALL 能切换周、月、季、年并翻页（见 `task/monthly-review`「App 的复盘页」）。刷新页面、从任务详情返回，SHALL 还是原来那种切换和那一期，数字 SHALL 是最新的。视口宽度不小于 900 像素时 SHALL 分两栏：左边进度、时间花在哪、各时段、延期最多和秘书的建议，右边目标；右边没有东西时左边一栏居中；不小于 1024 像素时目标卡片 SHALL 排两列。更窄时单栏，顺序是进度、目标、其余。从上级目标点进下级那一期以后，页面 SHALL 有返回按钮回到上级那一期。页面 SHALL 支持中文和英文、跟随深浅色，直接操作只有记目标结果（见 `task/goal-outcome`「在页面上记结果」），SHALL NOT 能改任务和目标的其他内容。

#### Scenario: 打开复盘
- **WHEN** 用户点第二行的「目标与复盘」
- **THEN** SHALL 显示当月的总数、各时段的横条和延期最多的任务，每根横条旁 SHALL 写出打勾数、安排数和百分比

#### Scenario: 翻到上个月再刷新
- **WHEN** 用户翻到 2026 年 11 月，刷新页面
- **THEN** SHALL 仍显示 2026 年 11 月

#### Scenario: 补上打勾再返回
- **WHEN** 用户点开一条延期的任务，打了勾，再返回
- **THEN** SHALL 回到刚才那个月，打勾数 SHALL 加 1

#### Scenario: 点进下级再返回
- **WHEN** 用户在年的目标卡片里点一个季度目标，再点返回
- **THEN** SHALL 回到年那一期

#### Scenario: 没有可以复盘的任务
- **WHEN** 选中的月份没有计入的任务，三组目标也都是空的
- **THEN** SHALL 显示空状态说明，翻月 SHALL 照常可用

#### Scenario: 没有延期过的任务
- **WHEN** 这个月没有延期过的任务
- **THEN** SHALL NOT 显示「延期最多的」这一块

#### Scenario: 按周看再刷新
- **WHEN** 用户切到周、翻到上一周，刷新页面
- **THEN** SHALL 仍是周视图的那一周

#### Scenario: 取不到
- **WHEN** 取数据失败
- **THEN** SHALL 显示原因和「重试」，SHALL NOT 显示成没有任务

#### Scenario: 只有目标没有任务
- **WHEN** 选中的月份没有计入的任务，但有一个到期的月目标
- **THEN** SHALL 显示目标这一块，SHALL NOT 显示空状态、总数和各时段

#### Scenario: 说完看到变化
- **WHEN** 用户在底部说「跑步没做到，加班太多」，秘书回复结束
- **THEN** 目标那一块 SHALL 变成没做到并写出原因，SHALL 还停在这个月

#### Scenario: 窄屏和横屏
- **WHEN** 用户在 320 像素宽的手机上，或者把手机横过来看
- **THEN** SHALL 没有横向滚动，聊天输入框 SHALL 看得见
