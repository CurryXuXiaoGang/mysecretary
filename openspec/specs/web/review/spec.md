# web/review Specification

## Purpose
规定网页上的按月复盘：从哪里进、一页里有什么、怎么翻月。哪些任务计入、数字怎么算由服务端定，见 `task/monthly-review`。

## Requirements

### Requirement: 网页的复盘页
设置页 SHALL 在点数下面有一行「复盘」，打开 `/review`。这一页 SHALL 和手机的复盘页内容相同（见 `task/monthly-review`「App 的复盘页」）：当月或选中月份的总数、各时段、延期最多的任务和它们的说明；数字 SHALL 用服务端给的，SHALL NOT 另算。打开时 SHALL 显示当月，可以翻到上一个月和下一个月，没有可翻的 SHALL 不可点。刷新页面、从任务详情返回，SHALL 还是原来那个月，数字 SHALL 是最新的。页面 SHALL 支持中文和英文、跟随深浅色，SHALL NOT 提供直接修改任务的操作。

#### Scenario: 打开复盘
- **WHEN** 用户在设置页点「复盘」
- **THEN** SHALL 显示当月的总数、各时段的横条和延期最多的任务，每根横条旁 SHALL 写出打勾数、安排数和百分比

#### Scenario: 翻到上个月再刷新
- **WHEN** 用户翻到 2026 年 11 月，刷新页面
- **THEN** SHALL 仍显示 2026 年 11 月

#### Scenario: 补上打勾再返回
- **WHEN** 用户点开一条延期的任务，打了勾，再返回
- **THEN** SHALL 回到刚才那个月，打勾数 SHALL 加 1

#### Scenario: 没有可以复盘的任务
- **WHEN** 选中的月份没有计入的任务
- **THEN** SHALL 显示空状态说明，翻月 SHALL 照常可用

#### Scenario: 没有延期过的任务
- **WHEN** 这个月没有延期过的任务
- **THEN** SHALL NOT 显示「延期最多的」这一块

#### Scenario: 取不到
- **WHEN** 取数据失败
- **THEN** SHALL 显示原因和「重试」，SHALL NOT 显示成没有任务
