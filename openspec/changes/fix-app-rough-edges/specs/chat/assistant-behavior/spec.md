## MODIFIED Requirements

### Requirement: 三段式主动问候

客户端 SHALL 在每次打开聊天页面时、以及 App 从后台切回来而聊天页正显示着时检测当前时间，并按以下三种类型触发主动问候，每种类型每天最多触发一次（通过 SharedPreferences 记录，key 包含当日日期字符串）：

1. **晨间问候**：当前时间在用户配置的 `morningGreetingTime`（默认 07:00）到 `nightSummaryTime`（默认 21:00）之间且当日晨间问候和晚间总结都未触发时，获取今日任务列表——无任务时提示"今天暂时还没有安排"，有任务时展示最多 3 条及总数，任务有时间的写到分（如 `09:00`）。过了 `nightSummaryTime` SHALL NOT 再补当天的晨间问候。没取到今日任务的 SHALL NOT 算说过，下次打开再说
2. **日间进展问候**：晨间问候已完成、晚间总结未完成、当前时间仍在 morningGreetingTime 到 nightSummaryTime 之间，且当前 2 小时窗口（`hour ~/ 2`）内未触发过、也没说过晨间问候，提示询问进展
3. **晚间总结问候**：当前时间 ≥ 用户配置的 `nightSummaryTime`（默认 21:00）且当日晚间总结未触发时，提示回顾当天完成情况。`nightSummaryTime` 不晚于 `morningGreetingTime` 的（例如 00:30），当天到不了：没有晚间总结，另外两种照常

网页的时机和文案相同（见 `web/chat`），当天说过没有记在浏览器里，刷新网页、另开标签页都算同一天。问候消息 SHALL 只添加到客户端本地状态，标记 `isProactiveGreeting=true`，气泡中显示"智能问候"标签。问候 SHALL NOT 调用 LLM，SHALL NOT 扣除配额，客户端收到 `done` 后不触发 TTS 朗读（因为没有 `done` 事件）。

#### Scenario: 晨间问候一天只触发一次

- **WHEN** 用户当天第一次在 07:00 后打开聊天页面
- **THEN** 客户端 SHALL 展示晨间问候，并记录 `day_greeting_<today>=true`；当天再次打开页面时 SHALL NOT 再次显示晨间问候

#### Scenario: 晚上才第一次打开

- **WHEN** 用户当天 21:30 才第一次打开聊天页面，看到晚间总结问候，切到日历再切回来
- **THEN** SHALL NOT 再出现「早上好」的问候

#### Scenario: 刚说过早上好

- **WHEN** 用户 08:05 打开聊天页面看到晨间问候，切到日历，08:10 再切回来
- **THEN** SHALL NOT 接着问「现在进行到哪里了」；10:00 以后再打开 SHALL 照常问

#### Scenario: 问候里的时间

- **WHEN** 今天 9 点有一条「开会」，用户早上 8 点打开聊天页面
- **THEN** 晨间问候 SHALL 写「开会（09:00）」，SHALL NOT 带秒

#### Scenario: 配额豁免

- **WHEN** 触发任意类型主动问候
- **THEN** SHALL NOT 调用后端 LLM 接口，SHALL NOT 扣除用户点数

#### Scenario: 在晨间时间前打开应用不触发问候

- **WHEN** 当前时间早于用户配置的 morningGreetingTime
- **THEN** 三种问候均 SHALL NOT 触发
