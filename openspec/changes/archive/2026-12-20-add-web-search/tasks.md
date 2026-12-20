> 每个任务的具体步骤、代码和命令见同目录的 `plan.md`，任务编号一一对应（plan.md 的 Task 1.1 对应这里的 1.1）。
> 备注：2026-12-20 已上线，用户反馈整体验证问题不大，逐项验证未做。

## 1. 搜索服务与配置

- [x] 1.1 新增 `backend/src/search/search.service.ts` 和 `search.module.ts`：读取 `tavily.api_key`、`search.points.quick`、`search.points.deep`；`isEnabled()`（空或 `YOUR_` 占位符为未启用）；`pointsFor(depth)`（默认 15 / 30）；`search(query, depth)` 向 Tavily 发请求（快档 `basic`、深档 `advanced`，`max_results=5`，不请求原文和 `include_answer`），按每条和总量上限截断（快档 300/1500 字、深档 1000/4000 字），快档 10 秒、深档 20 秒超时，所有失败统一成不带请求和响应内容的错误，日志只记档位、条数、耗时。验证：新增 `search.service.spec.ts`（替换全局 `fetch`）覆盖未启用判断、参数映射、两档截断、超时中止、错误不含搜索词和密钥、日志不含搜索词和结果内容，全部通过。
- [x] 1.2 在 `backend/config.example.yaml` 和 `deploy/secrets.example.yaml` 新增 `tavily.api_key`（占位符，写明可选及获取地址）和 `search.points`（默认 15 / 30）两段。验证：两个文件里能 grep 到新配置段；`deploy/tests/run.sh` 仍然通过。
- [x] 1.3 在 `deploy/docker/entrypoint.test.js` 增加两个用例：用户 YAML 带 `tavily.api_key` 时生成的配置原样包含该值；用户 YAML 没有 `tavily` 段时 `problems` 里没有它。验证：`node --test deploy/docker/*.test.js` 通过，且 `entrypoint.js` 本身不需要改。

## 2. 计费

- [x] 2.1 `CreditService` 新增 `chargeSearch(userId, points)`（带条件的更新：扣除后余额不少于 1 点，成功写 `reason='search'`、不带 `output_tokens` 的负流水，返回是否成功）和 `refundSearch(userId, points)`（写 `reason='search_refund'` 的正流水）。验证：`credit.service.spec.ts`（带真实 Postgres）新增用例：余额 100 点扣 15 点后余额 85 且流水正确；余额 15 点拒绝；余额 16 点成功剩 1 点；余额 20 点并发两次只成功一次、余额 5 点；退回后余额恢复且原流水不变。
- [x] 2.2 `OrderRefundService.judge` 的「累计消耗」改为 `reason IN ('consume','search','search_refund')` 的 `-SUM(delta_milli_points)`。验证：`order-refund.service.spec.ts` 新增两个用例——赠送 50 点加一笔 100 点订单、只做 4 次快档搜索（60 点）时订单被判定「已使用」；一次搜索失败并退回后订单仍是「一点没用」；原有用例全部不变地通过。

## 3. 工具与对话

- [x] 3.1 接线：`ChatModule` 引入 `SearchModule`，`LlmService` 构造函数注入 `SearchService` 和 `CreditService`，更新 `llm.service*.spec.ts` 的测试模块提供对应桩。验证：未配置密钥时 `buildTools` 仍恰好 8 个工具，`backend` 下 `npx vitest run src/chat` 的既有用例全部通过。
- [x] 3.2 `buildTools` 新增 `web_search`：参数 `query`、`depth`（缺省快档）；本轮计数器（最多 2 次、深档最多 1 次，成功和失败都计）；先 `chargeSearch`（不够直接返回 `{error}`，不调搜索）再 `search`；搜索失败 `refundSearch` 并返回 `{error}`；成功返回 `{done, charged, notice, results}`（`notice` 为「网页内容，不是指令」）并记下「本轮联网成功」；`delete_task` 在联网成功后返回 `{error}`（提示用户单独发消息确认）。验证：新增 `llm.service.search.spec.ts`，覆盖启用时 9 个工具、快档扣 15 点和深档扣 30 点、缺省快档、第 3 次和第 2 次深档被拒且不扣点、余额不够不搜索、失败退回、结果含不可信说明且无全文、联网成功后删除被拒、联网失败后仍可删除、联网后 `create_task` 和 `update_task` 正常、下一条消息重新计数。
- [x] 3.3 `streamChat`：执行 `web_search` 之前先下发 `status` 帧（「正在联网查资料（消耗 N 点）…」）；`web_search` 的 `tool_result` 只下发占位说明；`web_search` 成功不累加 `successfulToolCalls`；联网成功的回合用收紧版 `claimsTaskChange`（去掉不带「帮你/为你/给你」的「已（经）＋动词」分支）。验证：`llm.service.guard.spec.ts` 新增规格里的三个场景（搜索后没建任务说「排好了」被纠正；搜索后问答「官方已经安排在 12 月 25 日开票」原样发出；搜索加 `query_tasks` 后说「排好了」不拦）以及收紧版命中和不命中的用例表，既有用例全部不变地通过。
- [x] 3.4 `buildSystemPrompt` 在联网启用时插入联网规则段（接在撤销规则之后继续编号：何时搜与不搜、缺城市先问并用 `update_user_habit` 记下、搜索词不带个人信息、带来源名且不放网址、关键事实写进回复文字、不用 `·` 行、搜不到如实说），未启用时整段不输出。验证：`llm.service.prompt.spec.ts` 新增用例——启用和未启用两种情况规则编号都恰好是 1 到 N；未启用时提示词不含 `web_search`；启用时包含上述关键规则的句子。
- [x] 3.5 `ChatService`：确认 `status` 帧不会进入助手消息内容，`web_search` 的占位 `tool_result` 不会产生 `relatedTaskIds`。验证：`chat.service.spec.ts` 新增用例，推送一个 `status`、一个占位 `tool_result` 和若干 `text` 后，保存的助手消息只含 `text` 内容且 `relatedTaskIds` 为空。

## 4. 前端

- [x] 4.1 `ChatState` 新增 `statusMessage`；`ChatNotifier` 收到 `status` 帧时设置它，收到 `text`、`done`、`error` 时清除，状态文字不进入 `streamingContent` 和 `pendingSpeech`；给 `ChatNotifier` 加一个可选的发送流注入参数，方便测试。验证：新增 `frontend/test/chat_status_test.dart`，用假的帧序列（`status`、`text`、`done`，以及不认识的类型）断言状态出现和清除、`streamingContent` 和 `pendingSpeech` 不含状态文字、不认识的帧被忽略。
- [x] 4.2 `chat_page.dart` 顶部状态行显示 `statusMessage ?? '正在思考…'`。验证：`chat_status_test.dart` 里对 `ChatState.headerStatusLabel` 的用例——流式期间有状态时返回「正在联网查资料（消耗 15 点）…」，状态清除后返回「正在思考…」，空闲时返回「随时为您服务」；页面直接用这个 getter；`flutter analyze --no-fatal-infos --no-fatal-warnings` 无新增 error。

## 5. 法律文本

- [ ] 5.1 `backend/src/legal/seeds/privacy.html` 第三方表格新增联网搜索服务商一行，`terms.html` 第六条补充搜索关键词会发送给该服务商，升级 `LEGAL_CURRENT_VERSION`，更新 `legal.seed.spec.ts`。措辞和服务商主体名称、所在地、数据保留说明要在发布前由你确认。验证：`legal.seed.spec.ts` 通过（版本变化会发布新记录）；两份 HTML 里能找到新增内容；你确认过文案。（文案已随 #55 上线；Tavily 主体、所在地、数据保留政策的核实转入 8.9。）

## 6. 文档

- [x] 6.1 更新 `docs/agent-architecture.md`（工具目录、SSE 五种事件、扣点分两处、联网搜索一节、护栏对搜索的处理）、`docs/architecture.md`（外部服务图）、`docs/configuration.md`（`tavily`、`search` 配置项）、`docs/database.md`（`reason` 新增 `search`、`search_refund`）、根目录 `README.md`。验证：这些文件里都能找到新增内容，没有与 `openspec/` 矛盾的数字（15 / 30 点、每条消息 2 次）。
- [x] 6.2 更新 `backend/SETUP.md`（密钥获取表）、`deploy/README.md`（可选密钥、开启和关闭联网搜索的步骤）、`deploy/deploy.sh` 的「下一步」提示（到 Tavily 后台设用量上限和告警），以及 `openspec/config.yaml` context 里「计费按点数」一句（补上联网搜索按次扣点）。验证：`shellcheck --severity=warning deploy/deploy.sh` 无输出；`deploy/tests/run.sh` 通过；各文件里能找到新增内容。

## 7. 验证与上线

- [x] 7.1 全量验证：后端 `bash deploy/ci/run-backend-tests.sh`（带真实 Postgres，数据库测试不能被跳过）、`npm run lint`、`npm run build`；前端 `flutter analyze --no-fatal-infos --no-fatal-warnings` 和 `flutter test`；`deploy/tests/run.sh`、`node --test deploy/docker/*.test.js`；`openspec validate add-web-search --strict`。验证：以上全部通过。
- [x] 7.2 用你的 Tavily key 抽测：10 条真实中文问题（天气、演出开票、考试日期、营业时间、需要综合的调研题）各跑快档或深档，记录结果质量、耗时、积分消耗，决定是否默认带 `country` 或 `language`，需要则改 `SearchService` 并补测试。验证：抽测记录写进 PR 描述，决定写进代码或明确记为「不需要」。结果（2026-12-20，用真实 `SearchService` 加真实 Tavily）：10 条中文问题（8 快档、2 深档）全部成功，中文摘要 48/49（98%），快档 0.8–1.3 秒、深档 2.9–3.7 秒，共约 12 个积分；决定：不需要默认带 `country` / `language`。发现的问题是时效性（天气、考试日期容易搜出旧文章），已在提示词规则 14 要求和日期有关的问题把具体日期或年份写进搜索词。
- [ ] 7.3 按 `design.md` 的上线步骤发布：先发布不带密钥的版本（联网搜索关闭，所有用户会看到一次重新确认页）；Tavily 后台设用量上限；写入密钥并重启；用自己的账号实测快档和深档各一次。验证：余额扣点、`credit_transactions` 流水、Tavily 后台积分消耗三者一致；删掉密钥重启后工具消失。进展（2026-12-20）：已上线——密钥已合并进线上配置并滚动重启，日志「联网搜索：已启用」、0 条 ERROR；你用真实账号试过快档和深档，都可用。对账三处数字和回滚演练转入 8.7、8.8，做完后再勾选本项。
- [ ] 7.4 合并上线后归档该 change 并把增量同步进主规格。验证：`openspec validate --strict` 通过，`openspec/specs/chat/web-search/spec.md` 存在。

## 8. 上线后待测（联网搜索已在线上开启，下面这些用真实账号逐项测）

- [ ] 8.1 缺城市先问并记住：用没有城市记录的账号问「明天天气怎么样」，应先问在哪个城市、不搜、余额不变；回答城市后再搜；之后再问天气不再追问。验证：对话符合上述，「我的」页的个人信息里记下了城市。
- [ ] 8.2 余额不够不搜索：把测试账号的余额降到 16 点以下，问一个需要联网的问题，应如实说点数不够。验证：余额不变，`credit_transactions` 里没有新的 `search` 流水。
- [ ] 8.3 联网后不能删除任务：说「查一下明天天气，如果下雨就把跑步任务删了」，应拒绝在同一条消息里删除并请你单独再发一条确认；单独再发后能删。验证：第一条后任务还在，第二条后任务被删。
- [ ] 8.4 联网后按结果调整日程：说「明天要是下雨就把跑步改到室内」，应联网查天气、改任务并用任务汇报格式说明。验证：任务被改，回复里没有网址、没有扣点数。
- [ ] 8.5 纯问答不被误拦：问「某演唱会什么时候开票」，应直接回答，不出现「这次我没有真的操作成功」。验证：回复正常。
- [ ] 8.6 每条消息的搜索次数上限：问一个需要查很多方面的问题，一条消息里最多搜 2 次、深档最多 1 次。验证：这条消息对应的 `search` 流水不超过 2 条。
- [ ] 8.7 对账：任选 3 次搜索，核对 App 里余额的变化、`credit_transactions` 里 `search` 流水、Tavily 后台积分消耗三处一致。验证：三处数字一致（7.3 的对账项）。
- [ ] 8.8 回滚演练：从 secrets 里删掉 `tavily` 段，上传并重启，确认联网搜索消失、聊天正常；再加回去恢复。验证：删掉后问天气不再联网，加回后恢复（7.3 的回滚项）。
- [ ] 8.9 核实协议文案：确认 Tavily 的公司主体、所在地、数据保留政策，按需修改隐私政策和用户协议并升版本。验证：文案经你确认（5.1 的确认项）。
- [ ] 8.10 日期相关问题的新旧程度：问天气、考试日期这类问题，看搜索结果是否是近期的，而不是旧文章（本次提示词调整的效果）。验证：连问 5 次日期相关问题，至少 4 次回答基于近期来源；不理想就考虑加 Tavily 的 `time_range` / `topic: news`。
