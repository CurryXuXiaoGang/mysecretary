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

用户消息 MUST 在调用 LLM 之前保存；助手消息 MUST 在 `type: "done"` 帧发送之前保存，确保客户端收到 `done` 后刷新历史时消息已入库。

#### Scenario: 助手消息包含任务 ID

- **WHEN** 本轮 `create_task`、`update_task` 或 `decompose_task` 成功
- **THEN** 助手消息的 `relatedTaskIds` SHALL 包含这些任务的 ID

#### Scenario: 主动问候消息的持久化

- **WHEN** 服务端通过 `saveProactiveGreeting` 保存主动问候消息
- **THEN** 该消息的 `isProactiveGreeting` SHALL 为 true，`countedInQuota` SHALL 为 false

### Requirement: 上下文窗口

系统 MUST 从数据库中拉取当前用户最近 40 条消息，然后取其中最近 20 条作为发送给模型的历史上下文（不含当前新消息），按时间升序排列。

#### Scenario: 超过 20 条历史时截断

- **WHEN** 用户历史消息超过 20 条
- **THEN** 仅最近 20 条历史消息 SHALL 随本次消息一起发送给模型，更早的消息 SHALL 不出现在上下文中

#### Scenario: 历史带上实际做了什么

- **WHEN** 把历史里的助手回复发给模型
- **THEN** 每条回应用户消息的回复 SHALL 附带那一轮实际新建、修改、删除任务的条数（没有则写明没有），并写明撤销和插件里的操作不计在内；这段说明 SHALL NOT 发给客户端，也 SHALL NOT 入库
