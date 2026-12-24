## ADDED Requirements

### Requirement: 插件给的建议任务要先问再建

插件能力的结果里带建议任务时（见 `plugin/recipes`「秘书的本事」的"建议任务"），助手 SHALL 先把建议逐条列给用户，问要不要建、什么时候做；用户同意之前 SHALL NOT 建任何任务。用户同意哪几条就只建哪几条，用 `create_task` 建，日期和时间按用户说的，用户没说时用建议里的。助手 SHALL NOT 在没有成功调用 `create_task` 的情况下说已经建好。用户用英文表达同样的意思时同样适用。

#### Scenario: 整理收集箱

- **WHEN** 用户说"把收集箱整理一下"，收集箱插件给出 3 条建议任务
- **THEN** 助手 SHALL 列出这 3 条并问用户要建哪几条、什么时候做，这一轮 SHALL NOT 调用 `create_task`

#### Scenario: 只建用户同意的

- **WHEN** 上一轮助手列出 3 条建议，用户回答"第一条和第三条，明天下午"
- **THEN** 助手 SHALL 只为这两条调用 `create_task`，日期为明天、时间在下午
