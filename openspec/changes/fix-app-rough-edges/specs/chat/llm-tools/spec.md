## MODIFIED Requirements

### Requirement: 说清楚系统日历由手机 App 写
普通账户问能不能同步到系统日历时，`sync_calendar` 的返回和系统提示词 SHALL 说明：写系统日历的是手机 App，在手机上说的，这次对话结束后就写；在网页上说的，打开手机 App、切到「日历」看一眼就会写。SHALL NOT 让用户以为网页会写系统日历，也 SHALL NOT 说「打开手机 App 就会写」：还没更新的旧版 App 从后台切回来时不写，切到「日历」看一眼新旧版都会写（见 `calendar/sync`「同步触发时机」）。

#### Scenario: 在网页上问
- **WHEN** 用户在网页上问「能同步到我的日历吗」
- **THEN** 秘书 SHALL 说明打开手机 App、切到「日历」看一眼就会写进系统日历，SHALL NOT 说网页会同步
