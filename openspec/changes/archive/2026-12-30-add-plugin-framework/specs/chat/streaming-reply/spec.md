## MODIFIED Requirements

### Requirement: 消息持久化

用户消息和助手消息 SHALL 分别持久化到 `chat_messages` 表，字段如下：

| 字段 | 用户消息 | 助手消息 |
|------|---------|---------|
| role | 1 | 2 |
| content | 请求中的 content | 完整 AI 回复文本 |
| inputType | 请求中的 inputType（1 或 2） | 固定为 1 |
| countedInQuota | true | false |
| isProactiveGreeting | false | false |
| relatedTaskIds | 无（null） | 本次对话中被创建/修改任务的 ID 列表（JSONB），无任务时为 null |
| pluginCards | 无（null） | 本次对话中插件能力返回并通过检查的卡片列表（JSONB，最多 3 张，每张带插件编号、插件名字和卡片内容），没有卡片时为 null |

用户消息 MUST 在调用 LLM 之前保存；助手消息 MUST 在 `type: "done"` 帧发送之前保存，确保客户端收到 `done` 后刷新历史时消息已入库。`GET /chat/messages` 返回的每条消息 SHALL 带 `pluginCards` 字段。

#### Scenario: 助手消息包含任务 ID

- **WHEN** 本轮 `create_task`、`update_task` 或 `decompose_task` 成功
- **THEN** 助手消息的 `relatedTaskIds` SHALL 包含这些任务的 ID

#### Scenario: 主动问候消息的持久化

- **WHEN** 服务端通过 `saveProactiveGreeting` 保存主动问候消息
- **THEN** 该消息的 `isProactiveGreeting` SHALL 为 true，`countedInQuota` SHALL 为 false

---

#### Scenario: 助手消息带插件卡片

- **WHEN** 本轮对话中秘书调用了「每日AI新闻」的能力，返回了一张合格的卡片
- **THEN** 助手消息的 `pluginCards` SHALL 包含这张卡片及其插件编号和名字，`GET /chat/messages` SHALL 随这条消息返回它

#### Scenario: 没有插件卡片

- **WHEN** 本轮对话没有调用任何插件能力
- **THEN** 助手消息的 `pluginCards` SHALL 为 null
