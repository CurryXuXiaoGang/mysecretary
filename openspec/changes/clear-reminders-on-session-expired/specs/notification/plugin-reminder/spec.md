## Purpose

规定自建插件的到点提醒在手机上怎么表现。本变更只补充登录失效时的清除，其余行为见变更 `add-plugin-reminders`。

## ADDED Requirements

### Requirement: 登录失效时清除插件提醒

客户端发现登录已失效（续期被登录服务以 401 拒绝）回到登录页时，App SHALL 和主动退出一样，清掉已经安排的和还留在通知栏里的全部插件提醒，包括每天和每周重复的。「在这台手机上关掉」的设置 SHALL 保留。

#### Scenario: 在别处注销以后重复提醒不再响

- **WHEN** 手机上排着每天和每周重复的插件提醒，用户在 curryxu.com 注销账号，之后打开 App、续期被拒
- **THEN** 这些提醒 SHALL 全部取消，之后 SHALL NOT 再响，通知栏里的也 SHALL 清掉

#### Scenario: 重新登录后重新安排

- **WHEN** 登录失效清掉提醒后，同一个账号重新登录并取回插件列表
- **THEN** 插件提醒 SHALL 按列表重新安排
