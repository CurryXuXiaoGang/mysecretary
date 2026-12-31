## ADDED Requirements

### Requirement: 复盘里的目标

`GET /tasks/review` SHALL 另外返回 `goals`：这个用户在这个月**到期**（`period_end` 在这个月内）的年、月、周目标，已取消的 SHALL NOT 列出。年目标在前，其次月目标、周目标；同一层级到期早的在前。最多列出 20 个。`goalCounts` SHALL 给出一共几个、达成了几个、还没确认几个，都包括没列出的。每个 SHALL 给出编号、标题、层级、起止日期、结果（达成、没做到、还没确认、进行中）和原因。未完成的目标，到期日早于今天（用户时区）的是「还没确认」，今天或以后的是「进行中」。目标 SHALL NOT 计入总数和各时段。

页面 SHALL 把这些目标列成一块，写出达成了几个、共几个；没做到的 SHALL 写出原因；有还没确认的 SHALL 提示跟秘书说一声；有没列出的 SHALL 写还有几个。点一个目标 SHALL 打开它的详情。看当月、一个目标都没有时，这一块 SHALL 只写一句怎么定目标；以前的月份没有目标时 SHALL NOT 显示这一块。

#### Scenario: 列出这个月到期的目标

- **WHEN** 用户有一个 12 月的月目标、一个 2026 年的年目标、一个跨到 2027 年 1 月的周目标，看 12 月的复盘
- **THEN** SHALL 列出年目标和月目标，SHALL NOT 列出那个周目标

#### Scenario: 四种结果

- **WHEN** 12 月 27 日看 12 月的复盘，用户有一个已达成的、一个没做到的、一个 12 月 20 日到期没说结果的、一个 12 月 31 日到期没说结果的目标
- **THEN** SHALL 依次写成达成、没做到、还没确认、进行中

#### Scenario: 还没确认的不算没做到

- **WHEN** 一个目标到期了，用户没有说过结果
- **THEN** SHALL 写还没确认，SHALL NOT 写没做到，也 SHALL NOT 按打勾数推算

#### Scenario: 目标超过 20 个

- **WHEN** 这个月到期的目标有 25 个，达成了 9 个，其中 2 个没列出来
- **THEN** SHALL 列出 20 个，写达成 9 个、共 25 个，并写还有 5 个没列出

#### Scenario: 当月还没有目标

- **WHEN** 用户看当月，有日级任务，没有这个月到期的目标
- **THEN** SHALL 写一句怎么跟秘书定目标，SHALL NOT 写「达成 0 个」

## MODIFIED Requirements

### Requirement: 按月返回总数和各时段的打勾情况

系统 SHALL 通过 `GET /tasks/review?month=YYYY-MM` 返回一个月的复盘数据，不带 `month` 时 SHALL 返回用户时区当月的数据；`month` 不是有效的年月时 SHALL 返回 HTTP 400 和原因，原因使用用户的语言。该接口 SHALL 只读，不修改任何任务，不扣点数。返回内容 SHALL 包含：

- `month`：这份数据是哪个月。
- `previousMonth`：更早的月份还有未取消的日级任务或到期的目标时为上一个月，否则为 null。`nextMonth`：这个月早于当月时为下一个月，否则为 null。
- `planned`、`done`、`percent`：计入的任务数、其中打勾的任务数，以及打勾数占计入数的百分比。百分比 SHALL 向下取整，没有计入的任务时 SHALL 为 null。
- `periods`：按任务的开始时间分成早上 `morning`（12:00 之前）、下午 `afternoon`（12:00 起、18:00 之前）、晚上 `evening`（18:00 起）、没定时间 `untimed` 四组，每组给出同样的三个数。SHALL 按这个顺序排列，没有计入任务的组 SHALL NOT 出现。
- `postponed`：见「列出延期最多的任务」。
- `goals`、`goalCounts`：见「复盘里的目标」。

#### Scenario: 时段的分界

- **WHEN** 计入的任务开始时间分别是 11:59、12:00、17:59、18:00 和没有开始时间
- **THEN** 它们 SHALL 依次算在早上、下午、下午、晚上、没定时间

#### Scenario: 没有全部打勾就不会显示 100%

- **WHEN** 这个月计入 200 条任务，打勾 199 条
- **THEN** `percent` SHALL 为 99

#### Scenario: 能翻到哪个月

- **WHEN** 用户最早的日级任务在 2026-11，当月是 2026-12
- **THEN** 12 月的 `previousMonth` SHALL 为 `2026-11`、`nextMonth` SHALL 为 null；11 月的 `previousMonth` SHALL 为 null、`nextMonth` SHALL 为 `2026-12`

#### Scenario: 月份写错

- **WHEN** 请求的 `month` 是 `2026-13`、`2026-1` 或 `abc`
- **THEN** 系统 SHALL 返回 HTTP 400 和原因

#### Scenario: 这个月没有计入的任务

- **WHEN** 用户请求一个没有计入任务的月份
- **THEN** `planned` 和 `done` SHALL 为 0，`percent` SHALL 为 null，`periods` 和 `postponed` SHALL 为空

### Requirement: App 的复盘页

App 的「我的」页 SHALL 有一行「复盘」，点击进入复盘页。复盘页打开时 SHALL 显示当月，并可以翻到上一个月和下一个月；没有可翻的月份时，对应的按钮 SHALL 不可点。页面 SHALL 显示总数、各时段、延期最多的任务、这个月的目标（见「复盘里的目标」）和秘书的建议（见 `task/review-advice`），数字 SHALL 用服务端给的，不在手机上另算；SHALL 说明做了但没打勾的任务补上打勾后数字会变。页面 SHALL 支持中文和英文、跟随深浅色，SHALL NOT 提供直接修改任务和目标的按钮；底部 SHALL 有和任务详情页一样的常驻聊天框（见 `chat/inline-chat`），发出的消息带上正在看的月份。秘书回复结束后 SHALL 重新取当前这个月的数据。

#### Scenario: 打开复盘页

- **WHEN** 用户在「我的」页点「复盘」
- **THEN** SHALL 显示当月的总数、各时段的横条和延期最多的任务，每根横条旁 SHALL 写出打勾数、安排数和百分比

#### Scenario: 从延期的任务进详情再返回

- **WHEN** 用户点开一条延期的任务，在详情页打了勾，再返回
- **THEN** 复盘页 SHALL 重新取当前这个月的数据，打勾数 SHALL 反映刚才的勾选

#### Scenario: 没有延期过的任务

- **WHEN** 这个月的 `postponed` 为空
- **THEN** 页面 SHALL NOT 显示「延期最多的」这一块，也 SHALL NOT 写「没有拖延」（2026-12-25 之前的延期没有记录）

#### Scenario: 这个月没有可以复盘的任务

- **WHEN** 这个月的 `planned` 为 0，也没有目标
- **THEN** 页面 SHALL 显示空状态说明，翻月按钮 SHALL 照常可用

#### Scenario: 加载失败

- **WHEN** 取数据失败
- **THEN** 页面 SHALL 显示失败原因和「重试」，SHALL NOT 显示成没有任务

#### Scenario: 读屏

- **WHEN** 用户用读屏软件浏览各时段
- **THEN** 每个时段 SHALL 作为一项整体念出时段名、安排数、打勾数和百分比

#### Scenario: 只有目标没有任务

- **WHEN** 这个月的 `planned` 为 0，但有一个到期的月目标
- **THEN** 页面 SHALL 显示目标这一块，SHALL NOT 显示空状态，也 SHALL NOT 显示总数和各时段

#### Scenario: 在复盘页说目标的结果

- **WHEN** 用户在复盘页底部说「跑步没做到，加班太多」，秘书回复结束
- **THEN** 目标那一块 SHALL 变成没做到并写出原因，不用离开页面

#### Scenario: 余额不足时写建议

- **WHEN** 点数为 0 的用户点「让秘书写几句」
- **THEN** SHALL 提示点数不足并能去充值，其余内容 SHALL 照常显示
