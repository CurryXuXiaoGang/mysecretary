## Purpose

规定已存进数据库的用户反馈如何变成 GitHub Issue：定时同步、失败重试和放弃、同一条反馈只开一个 Issue、Issue 的匿名格式和标签、脱敏、每日上限，以及日志里不出现反馈正文。同步由错误分诊的处理程序完成，沿用它的脱敏、公开仓库确认和通知机制。反馈怎么提交和存库见 `feedback/submit`。

## Requirements

### Requirement: 已存库的反馈会被同步成 GitHub Issue

系统 SHALL 把状态为待同步的反馈开成分诊所配置的 Issue 仓库里的 Issue。正常情况下 SHALL 在提交后 5 分钟内开出。开出后 SHALL 在数据库里记录这条反馈对应的 Issue 编号，并把状态改为已同步。同步 SHALL NOT 依赖错误分诊的日志订阅：暂停错误分诊（移除日志订阅）时，反馈同步 SHALL 照常工作。

#### Scenario: 正常同步

- **WHEN** 用户提交一条反馈，GitHub 和分诊处理程序都正常
- **THEN** 5 分钟内 Issue 仓库 SHALL 出现一个对应的新 Issue，数据库里该反馈的状态 SHALL 为已同步并记录了 Issue 编号

#### Scenario: GitHub 暂时不可用

- **WHEN** 用户提交反馈时 GitHub 不可用，几分钟后恢复
- **THEN** 反馈 SHALL 在 GitHub 恢复后被自动开成 Issue，用户 SHALL NOT 需要重新提交

#### Scenario: 暂停错误分诊

- **WHEN** 运维人员暂停了错误分诊（日志订阅被移除），用户随后提交一条反馈
- **THEN** 这条反馈 SHALL 仍被开成 Issue

### Requirement: 失败按逐次拉长的间隔重试，满 24 小时放弃并告警

同步失败的反馈 SHALL 保持待同步，并按逐次拉长的间隔重试，最长间隔为 1 小时。从提交起超过 24 小时仍未同步成功的反馈，系统 SHALL 把状态标为失败，不再自动重试，并 SHALL 写一条 ERROR 级别的日志，使错误分诊能据此开出 Issue 提醒运维人员。这条日志 SHALL 只含反馈编号和失败原因，SHALL NOT 含反馈正文。状态为失败的反馈 SHALL 仍留在数据库里，供运维人员人工处理。

#### Scenario: 重试后成功

- **WHEN** 一条反馈第一次同步失败，之后某次重试成功
- **THEN** 它 SHALL 被标为已同步，对应的 Issue SHALL 只有一个

#### Scenario: 满 24 小时仍失败

- **WHEN** 一条反馈从提交起 24 小时内每次同步都失败
- **THEN** 它的状态 SHALL 被标为失败，之后 SHALL NOT 再被自动重试，日志里 SHALL 出现一条 ERROR 记录

#### Scenario: 放弃时的日志不含正文

- **WHEN** 一条反馈被放弃
- **THEN** 那条 ERROR 日志 SHALL 含反馈编号，SHALL NOT 含反馈内容的任何片段

### Requirement: 同一条反馈只开一个 Issue

系统 SHALL 以反馈编号作为唯一标识：同一条反馈被重复送去同步时，包括失败后的重试、多个后端实例同时处理、开 Issue 成功后在记录结果之前后端中断，SHALL 最多开出一个 Issue，再次同步 SHALL 返回已有的 Issue 编号。开 Issue 失败的反馈 SHALL NOT 被记为已开，下一次同步时 SHALL 能重试。

#### Scenario: 重复送达

- **WHEN** 同一条反馈被连续两次送去同步
- **THEN** Issue 仓库 SHALL 只出现一个对应的 Issue，第二次同步 SHALL 返回第一次开出的 Issue 编号

#### Scenario: 记录结果前中断

- **WHEN** 一条反馈已被开成 Issue，但后端在把 Issue 编号写回数据库之前中断，之后该反馈被再次同步
- **THEN** SHALL NOT 出现第二个 Issue，数据库 SHALL 被补记为已同步并记录同一个 Issue 编号

#### Scenario: 开 Issue 失败后重试

- **WHEN** 一条反馈开 Issue 失败，之后同一条反馈再次被同步
- **THEN** SHALL 再次尝试开 Issue，最终只有一个 Issue

### Requirement: 反馈 Issue 匿名且格式固定

反馈 Issue 的标题 SHALL 以 `[<项目名>]` 开头，并含「反馈」字样，后接脱敏后反馈内容的首行；过长时 SHALL 截断。正文第一行 SHALL 是一条不可见的机器标记，写明项目名和反馈编号；之后 SHALL 含分类、平台、App 版本、提交时间和脱敏后的反馈内容；平台或版本为空时 SHALL 显示为「-」。Issue 的标题、正文、标签和评论里 SHALL NOT 出现用户编号、邮箱和昵称。反馈内容 SHALL 放在代码块里，使其中的 `@用户名`、链接和图片语法既不触发通知，也不被渲染；反馈内容里的代码块围栏 SHALL NOT 能破坏这一点。

#### Scenario: 新 Issue 的格式

- **WHEN** 一条分类为「建议」、平台为 `android`、版本为 `1.0.0` 的反馈被开成 Issue
- **THEN** 标题 SHALL 以 `[mysecretary]` 开头并含「反馈」，正文第一行 SHALL 含项目名和反馈编号，正文 SHALL 含分类、平台、版本和反馈内容

#### Scenario: 不含用户标识

- **WHEN** 任何一条反馈被开成 Issue
- **THEN** Issue 的标题、正文和标签里 SHALL NOT 出现提交者的用户编号、邮箱或昵称

#### Scenario: 反馈内容里的 @ 和图片

- **WHEN** 反馈内容里含 `@某人` 和 `![](https://example.com/x.png)`
- **THEN** Issue 里 SHALL NOT 产生对被提及者的通知，图片 SHALL NOT 被渲染

#### Scenario: 反馈内容里含代码块围栏

- **WHEN** 反馈内容里含三个连续的反引号
- **THEN** Issue 正文的代码块 SHALL 保持完整，围栏之后的内容 SHALL NOT 逃出代码块

#### Scenario: 平台和版本为空

- **WHEN** 一条没有平台和版本的反馈被开成 Issue
- **THEN** 正文里这两项 SHALL 显示为「-」

### Requirement: 反馈内容先脱敏，仍可疑时整段扣留

反馈内容 SHALL 在写入 Issue、通知邮件和分诊记录之前，经过与错误分诊同一套的脱敏和兜底闸门，即 `ops/error-triage` 里「脱敏先于任何存储和发送」和「脱敏后仍可疑的内容整段扣留」两条要求。被扣留时，Issue 正文里的反馈内容和标题里的反馈首行 SHALL 换成「已扣留：疑似含敏感信息」，反馈编号、分类、平台和版本 SHALL 仍保留，被扣留的原文 SHALL 只存在于数据库里，运维人员按反馈编号查看。被扣留的原文 SHALL NOT 出现在 Issue 标题、正文、通知邮件和分诊记录里。被扣留的反馈 SHALL 仍被开成 Issue，且仍只开一个。

#### Scenario: 邮箱被抹掉

- **WHEN** 反馈内容里含 `alice@example.com`
- **THEN** Issue 和通知邮件里 SHALL NOT 出现这个邮箱，周围的文字 SHALL 保留

#### Scenario: 无法识别的长串被整段扣留

- **WHEN** 反馈内容里含一种脱敏规则没有认出来的 base64 长串（24 位以上，同时有大小写字母和数字）
- **THEN** Issue 里的反馈内容 SHALL 是「已扣留：疑似含敏感信息」，标题 SHALL NOT 含这个长串，反馈编号、分类、平台和版本 SHALL 仍在

#### Scenario: 被扣留的反馈原文仍在数据库

- **WHEN** 一条反馈被扣留
- **THEN** 数据库里这条反馈的内容 SHALL 保持用户提交时的原样

#### Scenario: 普通反馈不被误扣

- **WHEN** 反馈内容是「日历页点今天没反应，助手回复也变慢了」
- **THEN** 内容 SHALL 原样出现在 Issue 里

### Requirement: 反馈 Issue 只带项目标签和来源标签

反馈 Issue SHALL 恰好带两个标签：`project:<项目名>` 和 `source:ui-user-feedback`，SHALL NOT 带别的标签，尤其 SHALL NOT 带 `source:cloudwatch`。反馈的分类（问题、建议、其他）SHALL 只出现在 Issue 正文的表格里，不用标签表达。`source:cloudwatch` 只表示 Issue 由日志分诊自动开出；反馈是用户写的自由文本，不属于这一类，自动修复 agent 靠来源标签区分可信输入。

#### Scenario: 标签

- **WHEN** 一条分类为「问题」的反馈被开成 Issue
- **THEN** 该 Issue 的标签 SHALL 恰好是 `project:mysecretary` 和 `source:ui-user-feedback`，正文表格的「分类」一行写「问题」。

#### Scenario: 不带 auto-triage

- **WHEN** 任何一条反馈被开成 Issue
- **THEN** 该 Issue SHALL NOT 带 `auto-triage` 标签，也 SHALL NOT 带 `source:cloudwatch` 标签

#### Scenario: 不带其他旧标签

- **WHEN** 任何一条反馈被开成 Issue
- **THEN** 该 Issue SHALL NOT 带 `user-feedback`、`feedback:*` 或 `cat:*` 标签

### Requirement: 反馈每日新 Issue 数量有上限

每个项目每天（按北京时间的日界）新开的反馈 Issue 数量 SHALL 有上限，默认 30 个，可由运维人员配置。这个上限 SHALL 与错误 Issue 的每日上限分开计数，互不占用。达到上限后 SHALL NOT 再开新的反馈 Issue；超出的反馈 SHALL 保持待同步，进入下一天后自动补开。首次达到上限时 SHALL 触发告警邮件。

#### Scenario: 达到上限

- **WHEN** 一天之内有 40 条反馈等待同步，上限为 30
- **THEN** 当天 SHALL 只开出 30 个反馈 Issue，其余 10 条 SHALL 保持待同步，告警邮箱 SHALL 收到一封配额用尽的告警

#### Scenario: 次日补开

- **WHEN** 北京时间进入下一天后，之前因上限没有开出的反馈仍在等待
- **THEN** 它们 SHALL 被开成 Issue

#### Scenario: 与错误的上限互不影响

- **WHEN** 当天错误 Issue 已达上限，此时有一条新反馈
- **THEN** 这条反馈 SHALL 能被开成 Issue

#### Scenario: 反馈用完不影响错误

- **WHEN** 当天反馈 Issue 已达上限，此时出现一个新的错误
- **THEN** 这个错误 SHALL 能被开成 Issue

### Requirement: 反馈沿用 GitHub 写入的公开仓库确认

反馈 SHALL 与错误 Issue 共用同一道写入闸门，即 `ops/error-triage` 里「公开仓库需显式确认才写 Issue」一条：目标仓库是公开仓库且部署时没有显式确认，或无法确认仓库的可见性时，系统 SHALL NOT 开反馈 Issue，反馈 SHALL 保持待同步，告警邮箱 SHALL 收到告警。

#### Scenario: 公开仓库没有确认

- **WHEN** 目标仓库是公开仓库，部署时没有显式确认允许写入，此时有一条新反馈
- **THEN** 仓库里 SHALL NOT 出现 Issue，该反馈 SHALL 保持待同步，告警邮箱 SHALL 收到告警

#### Scenario: 确认后补开

- **WHEN** 运维人员补上确认，之前被拦住的反馈仍在 24 小时内
- **THEN** 这些反馈 SHALL 被开成 Issue

### Requirement: 开出新反馈 Issue 时发通知邮件

每开出一个新的反馈 Issue，系统 SHALL 向告警邮箱发一封邮件，内容只含脱敏后的标题和 Issue 链接，SHALL NOT 含正文。对已经开过 Issue 的反馈再次同步 SHALL NOT 发邮件。

#### Scenario: 新反馈 Issue 通知

- **WHEN** 系统开出一个新的反馈 Issue
- **THEN** 告警邮箱 SHALL 收到一封邮件，含该 Issue 的标题和链接，不含反馈内容

#### Scenario: 重复同步不再发邮件

- **WHEN** 一条已经开过 Issue 的反馈被再次同步
- **THEN** 告警邮箱 SHALL NOT 因此收到邮件

### Requirement: 不合法的同步请求不开 Issue

同步入口 SHALL 只接受应用后端的调用，其他身份的调用 SHALL 被拒绝。请求缺少反馈编号、分类不是 `bug`、`idea`、`other` 之一、平台不是 `android` 或 `ios`、版本号含字母数字和 `.+_-` 以外的字符或超过 32 个字符，或内容为空、超过 2000 个字符时，系统 SHALL 拒绝，SHALL NOT 开 Issue，SHALL NOT 占用每日上限。

#### Scenario: 分类不合法

- **WHEN** 同步请求里的分类是 `urgent`
- **THEN** 系统 SHALL 拒绝这次请求，Issue 仓库 SHALL NOT 出现新 Issue，当天的反馈名额 SHALL 不变

#### Scenario: 内容为空

- **WHEN** 同步请求里的内容为空
- **THEN** 系统 SHALL 拒绝这次请求，SHALL NOT 开 Issue

#### Scenario: 缺少反馈编号

- **WHEN** 同步请求里没有反馈编号
- **THEN** 系统 SHALL 拒绝这次请求，SHALL NOT 开 Issue

#### Scenario: 版本号含格式字符

- **WHEN** 同步请求里的版本号是 `1.0 | [x](http://e.com)`
- **THEN** 系统 SHALL 拒绝这次请求，SHALL NOT 开 Issue

### Requirement: 没有配置同步目标时只存库

后端没有配置分诊处理程序的名称时（例如本地开发和开发模式），反馈 SHALL 只存入数据库，状态保持待同步，系统 SHALL NOT 尝试同步，SHALL NOT 因此报错或写失败日志，也 SHALL NOT 影响反馈的提交。

#### Scenario: 本地开发

- **WHEN** 后端没有配置分诊处理程序的名称，用户提交一条反馈
- **THEN** 提交 SHALL 成功，数据库里 SHALL 有这条待同步的反馈，日志里 SHALL NOT 出现同步失败的记录

#### Scenario: 超过 24 小时也不被标为失败

- **WHEN** 同样的环境下，一条反馈放了超过 24 小时
- **THEN** 它的状态 SHALL 仍是待同步，SHALL NOT 被标为失败，日志里 SHALL NOT 出现 ERROR 记录

### Requirement: 反馈正文不进任何日志和告警

后端日志、分诊处理程序自己的日志和告警邮件 SHALL NOT 含反馈正文的任何片段，不论同步成功还是失败。这些地方 SHALL 只出现反馈编号、状态和 GitHub 返回的状态码。

#### Scenario: 同步失败

- **WHEN** 一条反馈同步失败
- **THEN** 后端和分诊处理程序的日志里 SHALL 只有反馈编号和失败原因，SHALL NOT 出现反馈内容

#### Scenario: 同步成功

- **WHEN** 一条反馈同步成功
- **THEN** 日志里 SHALL 只有反馈编号和 Issue 编号，SHALL NOT 出现反馈内容

### Requirement: 同步故障不影响线上服务

同步任务、分诊处理程序或 GitHub 任何一环出故障或被停止，SHALL NOT 影响后端处理请求，包括提交反馈和聊天。

#### Scenario: 同步环节全部不可用

- **WHEN** 分诊处理程序和 GitHub 都不可用
- **THEN** 后端 SHALL 仍能正常处理聊天和反馈提交，`/health` SHALL 仍返回 200
