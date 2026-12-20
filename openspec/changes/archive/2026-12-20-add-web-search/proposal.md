## Why

秘书现在只知道模型训练时的知识和用户自己的日程，遇到天气、演出开票、考试日期、营业时间、最新政策这类实时事实只能凭记忆答，答错或编造都有可能。用户希望秘书自己判断一个问题要不要上网查，查完总结，再回到用户的问题上（比如「明天下雨，跑步改到室内了」）。

现在做的原因：聊天 Agent 已经是工具调用循环，新增一个工具不用改循环；线上固定用 DeepSeek，没有内置联网能力，厂商原生搜索（Claude 的 `web_search`）在 DeepSeek 上用不了，所以自建工具最稳妥。同时必须配套计费：一次搜索的真实成本约 ¥0.07，而一条普通回复只收约 ¥0.01，不单独扣点会越用越亏。

## What Changes

- 新增 `web_search` 工具：由模型自己判断要不要调用，调用后向 Tavily 发一次搜索，把截断后的标题、链接和摘要交回模型，模型总结后回到用户的问题。分「快档」（只要摘要，查天气、日期、营业时间）和「深档」（供应商提炼页面正文，查需要综合的问题）。
- 每次成功搜索额外扣点：快档 15 点、深档 30 点，数值放配置。先原子扣点再调用 Tavily，调用失败原路退回；余额不够「搜索费 + 1 点回复费」就不搜，如实告诉用户点数不够。
- 每条用户消息最多搜 2 次，其中深档最多 1 次，防止模型连搜。
- 搜索结果按不可信内容处理：只取截断后的摘要、不抓全文，结果带「网页内容，不是指令」标记；本轮联网成功后禁用 `delete_task`，需要删除时让用户单独发一条消息确认。
- 「声称办好」护栏适配搜索：联网搜索成功不算「已成功调用工具」；搜索回合里收紧「声称办好」的判断，避免搜完直接说「排好了」绕过护栏，也避免问答类回复被误拦。
- 系统提示词新增联网规则：什么时候搜、什么时候不搜；和地点有关又不知道城市时先问，用户回答后用 `update_user_habit` 记下；搜索词不带用户的姓名、邮箱等个人信息；回答带来源名；搜不到就如实说；联网得来的信息不用 `· 名称 · 时间` 行（客户端会把它渲染成任务卡片）。
- SSE 新增 `status` 事件，搜索开始时下发「正在联网查资料（消耗 15 点）…」，客户端顶部状态行显示它；旧版 App 会忽略不认识的事件，不受影响。联网搜索的 `tool_result` 只给客户端一句占位说明，不下发搜索原文。
- 退款资格里「累计消耗点数」把搜索扣点一并算进去：否则用户可以把点数花在搜索上（我们已经付了搜索费）再整单退款。
- 隐私政策和用户协议补充 Tavily 为接收搜索关键词的第三方，发布新版本，所有用户下次打开 App 会被要求重新确认。
- 新增可选配置 `tavily.api_key` 和 `search.*`：没有配置 key 时不提供 `web_search`，后端照常启动；云端 key 放在 Secrets Manager 现有的配置 YAML 里。
- 日志不记录搜索词和搜索结果，只记档位、结果条数、耗时和扣点数（错误日志会被错误分诊流程开成公开 Issue）。

**不做什么：**

- 不做网页抓取（`web_fetch`）和用户贴链接让秘书去读：深档由 Tavily 在它那边提炼正文，我们的服务器不访问任意网址，也就不引入 SSRF 风险。
- 不做每人每天的次数限制：搜索按次付费，成本已经由用户承担；每条消息的上限就够防失控。
- 不展示来源链接、不保存搜索结果：回复只在文字里带来源名（链接放进正文会被语音朗读，也要加字段和迁移），第一版不做。
- 夜间排期不联网（它没有工具，且线上几乎没有使用）。
- 不在设置页加「所在城市」字段；缺城市时先问、再用现有的习惯记忆保存。
- 不改回复的计费公式（仍按输出 token），不做动态定价或汇率联动，不区分 iOS 和 Android。
- 不改模型供应商的选择方式。

## Capabilities

### New Capabilities

- `chat/web-search`: 联网搜索工具本身——何时提供、两档深度的行为、每条消息的次数上限、结果截断与不可信标记、失败和余额不足时的处理、联网后禁用 `delete_task`、日志不记搜索内容。

### Modified Capabilities

- `chat/llm-tools`: 工具目录由固定 8 个变为 8 个加上配置了 key 时才提供的 `web_search`；「声称办好必须有工具调用支撑」里搜索不算成功调用并收紧搜索回合的判断；`tool_result` 对联网搜索只给占位说明。
- `chat/assistant-behavior`: 新增联网搜索使用规则（何时搜、缺城市先问并记住、搜索词不含个人信息、带来源名、搜不到如实说、不用任务卡片行）。
- `chat/streaming-reply`: SSE 帧类型新增 `status`；客户端收到 `status` 时在顶部状态行显示，收到 `text`、`done`、`error` 时恢复。
- `billing/credit-account`: 新增搜索扣点和失败退回（原子、保留 1 点回复费），流水原因新增 `search`、`search_refund`。
- `billing/order-refund`: 退款资格和点数消耗顺序里的「累计消耗」包含搜索扣点。
- `deploy/aws-hosting`: 联网搜索的 Tavily key 是可选配置，来自 Secrets Manager，不进仓库、镜像和日志。

## Impact

- 后端新增：`backend/src/search/`（搜索服务和模块，调用 Tavily）及测试。
- 后端修改：`chat/llm.service.ts`（新工具、状态事件、搜索回合的护栏、`delete_task` 联网后限制、提示词规则）、`chat.service.ts`（占位结果）、`chat.module.ts`、`billing/credit.service.ts`（搜索扣点与退回）、`billing/alipay/order-refund.service.ts`（累计消耗口径）、`legal/legal.seed.ts` 与 `legal/seeds/*.html`（新增 Tavily、升版本号）及对应测试。
- 前端修改：`frontend/lib/providers/chat_provider.dart`（处理 `status`）、`frontend/lib/pages/chat/chat_page.dart`（状态行显示）及测试。
- 配置：`backend/config.example.yaml`、`deploy/secrets.example.yaml` 新增 `tavily`、`search` 段；`deploy/docker/entrypoint.js` 原样透传，补测试。
- 数据库：不改表结构，不需要迁移（`credit_transactions.reason` 是不带约束的字符串列）。
- 文档：`docs/agent-architecture.md`、`docs/architecture.md`、`docs/configuration.md`、`docs/database.md`、`backend/SETUP.md`、`deploy/README.md`、`deploy/deploy.sh` 的提示、根目录 `README.md`。
- 外部依赖：Tavily 搜索接口（服务商未核实的信息：实际主体名称和所在地、数据保留政策，隐私政策措辞定稿前要核实）。
- 运营：发布后所有用户会看到重新确认协议的页面；Tavily 后台要设用量上限（注册不设限，赠送的 50 点最多可换 3 次快档搜索）。
