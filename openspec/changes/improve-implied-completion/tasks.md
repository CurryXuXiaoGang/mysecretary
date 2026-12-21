## 1. 评估脚本与改前基线（plan.md Task 1）

- [x] 1.1 写评估脚本 `backend/eval/implied-completion.eval.ts` 和配置 `backend/eval/vitest.eval.config.ts`，用 `backend/eval/.gitignore`（内容 `*`）让整个目录对 git 不可见、不提交：stub 任务服务（"今天"2026-12-19 有陪娃、送小孩上学、周例会、写周报四条未完成任务，前后三天各有同名任务作干扰），接真实 Claude（本机连不上 DeepSeek；连接信息只通过环境变量 `EVAL_BASE_URL`、`EVAL_HEADERS`、`EVAL_MODEL`、`EVAL_API_KEY` 传入，只在内存里用，不写文件、不打印、脚本里不出现网址或令牌），当前时间冻结在上海 14:20。验证：`git status --short` 看不到这两个文件；`cd backend && EVAL_RUNS=1 EVAL_ONLY="P1 " EVAL_LABEL=smoke npx vitest run --config eval/vitest.eval.config.ts` 能打印出该说法这一轮标记了哪个任务编号、新建了几条，并生成 `/tmp/implied-completion-eval-smoke.json`。
- [x] 1.2 在脚本里写好 15 条说法和各自的期望。应标记的 9 条（中文 6 条：「我上午陪娃半小时了」「这个任务我做完了」（带上一条助手回复）「刚送完娃回来」「会开完了」「娃那边搞定了」（两条都说得通，期望只标其中一条）「周报写完了」；英文 3 条）。不该标记的 6 条：「待会陪娃半小时」「周报写了一半」「准备去开会」「我上午跑步了」（没有跑步任务，期望也不新建）「你觉得我今天还有时间看书吗」（只有时间过了、没提那些任务）和一条英文的将来说法。验证：每条都有期望，应标记的写明该标哪条任务编号；冒烟跑一遍不报语法或类型错误。
- [x] 1.3 提示词没动时，每条说法跑 5 次，记录基线。验证：`EVAL_RUNS=5 EVAL_LABEL=baseline` 跑完，生成 `/tmp/implied-completion-eval-baseline.json`，用 plan.md 里的 `node -e` 命令打印出每条说法"5 次里对了几次"的表，并发给用户看；跑之前 `git diff --stat -- backend/src` 为空。

## 2. 提示词与测试（plan.md Task 2）

- [x] 2.1 先写测试：在 `backend/src/chat/prompts/system-prompt.spec.ts` 新增中文、英文各一条，断言新规则的关键句子（看话的意思、早于当前时间、「这个」「那个」「它」、选最像的一条标记、不对就告诉我、将来或打算做的事、没做完的事、不要替用户新建任务及其英文对应句）。验证：`cd backend && npx vitest run src/chat/prompts/system-prompt.spec.ts` 里新增的两条失败，其余全部通过。
- [x] 2.2 改 `system-prompt.zh.ts` 的规则 10、11：写入三类线索（过去式或已完成的动作、早于现在的时间点、指向刚聊过任务的"这个/那个/它"）、没说日期按今天、四条不标记的边界；规则 11 写入几条都说得通时选最像的并说明、加"不对就告诉我"；原有的说法和三个示例保留；规则条数不变，细节放子条目。验证：中文新测试通过，"规则编号都是 1 到 N，条数相同"通过，联网开启时仍恰好是 1 到 18；中文黄金文件的两条测试此时失败，属于预期。
- [x] 2.3 同步改 `system-prompt.en.ts` 的规则 10、11，意思与中文一致、条数相同、不含汉字。验证：英文新测试通过，"英文提示词里没有汉字"和规则编号两条测试通过。
- [x] 2.4 用 `UPDATE_GOLDEN=1 npx vitest run src/chat/prompts/system-prompt.spec.ts` 重新生成两个中文黄金文件。验证：不带 `UPDATE_GOLDEN` 再跑全部通过；把"主动推断任务完成"这一节去掉后，新旧黄金文件逐字相同（plan.md Task 2 Step 7 有命令）；`cd backend && npx vitest run src/chat` 全部通过。完成后停下来问用户是否提交。

## 3. 改后评估与全量检查（plan.md Task 3）

- [x] 3.1 用同一个脚本、同一份清单再跑一遍（`EVAL_LABEL=after-1`）。验证：达到设计里的通过线——应标记的每条 5 次至少标对 4 次，不该标记的每条 5 次 0 次误标，"我上午跑步了"那条没有新建任务；与基线并排对照；人工看"娃那边搞定了"每次的回复，确认点出了标的是哪一条，并抽看 P1、P2 的回复是一句话、没有追问。
- [x] 3.2 没达到通过线就只调规则 10、11 的措辞后重跑（`after-2`），同步更新测试断言和黄金文件；最多调整两轮，两轮后仍不达标就停下来回到 explore 讨论方案 B，不要自行加码。验证：最终的对照表存档，PR 描述里写明一共跑了几轮。
- [x] 3.3 跑后端 CI 会查的三项。验证：`cd backend && npm run lint && npm test && npm run build` 全部通过（没有 `TEST_DATABASE_URL` 时数据库相关测试显示 skipped 属正常）。

## 4. 文档与规格（plan.md Task 4）

- [x] 4.1 更新 `docs/agent-architecture.md` 第 92 行「主动推断完成」，与新规格一致（三类线索、选最像并说明、四条不标记的边界）。验证：`grep -n "主动推断完成" docs/agent-architecture.md` 只有这一行，内容与规格逐点对得上；`README.md:26` 的说法仍然成立，不用改。
- [x] 4.2 校验并确认任务全部勾完。验证：`openspec validate improve-implied-completion --strict` 通过；`openspec list --json` 里 `completedTasks` 等于 `totalTasks`（都是 14）。完成后停下来问用户是否提交。

## 5. 评审后补充（plan.md Task 5）

- [x] 5.1 补齐规格缺口：整体评审发现提示词规则 11 里有"用户明说「都」「两件事」「全部」时才标多条"，规格和文档里没有。在规格增量文件的「主动推断任务完成」里加一句"用户明确说几件事都做完了时，助手 SHALL 把明确指的几条都标记完成"和对应场景，`docs/agent-architecture.md` 第 92 行补一个分句。验证：`openspec validate improve-implied-completion --strict` 通过；规格里有"用户明确说几件事都做完了"这个场景；`grep -n "主动推断完成" docs/agent-architecture.md` 的那一行含"明说「都」「全部」时才同时标多条"。
- [x] 5.2 在 `system-prompt.spec.ts` 的中文、英文新测试里各加一条断言，锁住"没说日期就是今天"和 "today if no day is mentioned"。验证：这两句提示词里本来就有，断言不会先红，所以用变异检查证明它们能失败——临时把提示词里这句改成"昨天"，对应测试必须在这条断言上失败；恢复后相对已批准快照的 `git diff` 为空；`cd backend && ./node_modules/.bin/vitest run src/chat` 全部通过。
