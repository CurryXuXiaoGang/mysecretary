## MODIFIED Requirements

### Requirement: 一个账号的详情
`user` 的请求体 SHALL 是 `{"id": "…"}`，否则返回 400。有记录时响应 SHALL 只有 `usage`、`actions`（`label`、`count`，近 30 天次数，最多 8 条）、`commonHours`（最多 3 个钟点）、`platforms`（`android`、`ios`、`web` 各多少个会话）、`inputs`（`text`、`voice` 各多少条消息）、`daysPerWeek`（近 30 天有使用的天数 × 7 ÷ 30 四舍五入）、`plugins`（`builtin` 是装着的官方插件名，`others` 是其余插件的个数）、`steps`、`stepsTruncated`。

`steps` SHALL 是近 7 天（含今天）的使用记录，新的在前，最多 200 条，超过时 `stepsTruncated` 为 `true`；每条只有 `at` 和 `text`。`text` SHALL 是按事件拼好的中文句子，只含固定词和数量；SHALL NOT 含事件名、原始字段、用户写的内容、自建或市场插件的名字。字段缺失或不认识时省掉那一部分；不认识的事件写「做了一个新的操作」；`app_background`、`credits_charged` 不列。夜间排期建的任务 SHALL 写「秘书在夜里排了 n 个任务」，同一个北京日期的合成一条（时刻取最后一条），合并在截到 200 条之前；系统自动挪过期任务 SHALL 写「秘书把 n 个过期任务挪后了」。

#### Scenario: 一步操作
- **WHEN** 近 7 天有一条「语音发了一条 30 字消息」的记录
- **THEN** 对应的 `text` SHALL 为「发了一条消息（语音，21 到 100 个字）」

#### Scenario: 自建插件
- **WHEN** 账号装了一个官方插件和两个自建插件
- **THEN** `builtin` SHALL 只有官方插件的名字，`others` SHALL 为 2

#### Scenario: 超过 200 条
- **WHEN** 近 7 天有 201 条要列的记录
- **THEN** `steps` SHALL 有 200 条，`stepsTruncated` SHALL 为 `true`

#### Scenario: 一晚排了好几个
- **WHEN** 某天夜间排期建了 3 个任务
- **THEN** `steps` 里 SHALL 只有一条「秘书在夜里排了 3 个任务」
