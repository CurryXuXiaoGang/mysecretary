## ADDED Requirements

### Requirement: 助手回复语言跟随语言设置

助手的回复语言 SHALL 由该次请求的语言（见 `user/language`）决定：英文时用英文回复，其余用中文回复。回复的语言 SHALL NOT 取决于用户这一句话用什么语言写，也 SHALL NOT 取决于聊天历史里之前的回复用什么语言。语气和格式要求不因语言而变：简短、口语化、像发短信一样，不使用正式客服用语，不使用 Markdown 标题、加粗、斜体或表格。任务标题 SHALL 使用用户自己的原话，不被翻译。

#### Scenario: 英文设置下用英文回复

- **WHEN** 请求语言为英文，用户说 "Schedule a meeting tomorrow at 3pm"
- **THEN** 助手 SHALL 调用工具创建任务，并用英文简短回复，回复里的任务清单行为 `· Meeting · 15:00-16:00` 这样的格式

#### Scenario: 英文设置下用户写英文，标题是英文

- **WHEN** 请求语言为英文，用户说 "I have play with Miller for four hours"
- **THEN** 助手 SHALL 调用工具创建任务，任务标题 SHALL 是英文（如 "Play with Miller"），SHALL NOT 被翻译成中文

#### Scenario: 英文设置下用户写中文

- **WHEN** 请求语言为英文，用户说"明天下午三点开会"
- **THEN** 助手 SHALL 用英文回复，任务标题 SHALL 为用户的原话"开会"，回复里的清单行类似 `· 开会 · 15:00-16:00`

#### Scenario: 历史记录是中文但当前为英文

- **WHEN** 聊天历史里的回复都是中文，用户把语言切换为英文后发送新消息
- **THEN** 助手 SHALL 用英文回复这条新消息，SHALL NOT 因为历史是中文而继续用中文

### Requirement: 防编造守卫在中英文下同样生效

助手这一轮没有成功调用任何写入类工具（建、改、删、撤销），而回复里却声称任务已经办好（包括固定汇报格式 `· 任务名 · 时间` 的清单行）时，系统 SHALL 拦下这条回复，不展示给用户、不存入聊天记录，先要求模型真的去做；只纠正一次，纠正之后模型仍不动手，SHALL 如实告诉用户这次没有操作成功、任务没有变化。上述判断 SHALL 对中文回复和英文回复都生效；判断 MUST NOT 把"只查询、列出已有日程"的回复误判为声称办好。如实告知的文案 SHALL 使用该次请求的语言。

#### Scenario: 英文回复声称办好却没有调用工具

- **WHEN** 请求语言为英文，模型没有调用任何工具就回复 "All set, I've scheduled your meeting"
- **THEN** 系统 SHALL 不展示这条回复，要求模型先真正调用工具

#### Scenario: 纠正后仍不动手（英文）

- **WHEN** 请求语言为英文，模型被纠正一次之后仍没有调用工具就声称办好
- **THEN** 系统 SHALL 向用户发出英文的如实告知，说明这次没有操作成功、任务没有变化，且不创建任何任务

#### Scenario: 英文查询回复不被误拦

- **WHEN** 请求语言为英文，模型只调用了 `query_tasks`，然后回复 "You have 3 tasks scheduled today"
- **THEN** 系统 SHALL 原样展示这条回复，不触发纠正

#### Scenario: 汇报格式的清单行与语言无关

- **WHEN** 模型没有调用任何工具，直接回复含有 `· Standup · 09:30` 清单行的英文文本
- **THEN** 系统 SHALL 按声称办好处理并拦下

#### Scenario: 英文的简短回复也算声称办好

- **WHEN** 请求语言为英文，用户要求删除任务或撤销上一次修改，本轮没有成功调用任何工具，助手只回复 "Deleted ✓"、"Done" 或 "Undone" 这样一两个词
- **THEN** 守卫 SHALL 视为声称办好：这条回复不发给用户，先让助手真的去调用工具；纠正之后仍不动手，SHALL 如实告知没有成功。说了"我这就去办"（如 "Okay, deleting it now."）却没有调用工具，同样处理

#### Scenario: 带条件的许诺和追问不被拦

- **WHEN** 请求语言为英文，助手回复 "I'll add it once you confirm the time." 或 "Which task should I remove?" 这样等用户补信息的话
- **THEN** 守卫 SHALL NOT 拦截

#### Scenario: 中文行为不变

- **WHEN** 请求语言为中文，模型没有调用任何工具就回复"排好了"
- **THEN** 系统 SHALL 与引入语言功能之前一样拦下，并在纠正失败时以中文如实告知
