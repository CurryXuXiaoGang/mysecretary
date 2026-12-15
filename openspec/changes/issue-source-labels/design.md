## Context

动机和范围见 proposal.md。这里只写和做法有关的现状：

- 标签只在 `deploy/lambda/error-triage/github.mjs` 里出现两次：`buildIssue` 的 `labels: [project:<项目>, auto-triage]`，`buildFeedbackIssue` 的 `labels: [project:<项目>, user-feedback, feedback:<分类>]`。`createIssue` 只是把 `labels` 原样交给 GitHub，没有任何代码按标签读回、搜索或判断（去重靠 DynamoDB 里的指纹，反馈的幂等靠记录和正文里的机器标记）。后端和 App 完全不知道标签的存在。
- 标签不由任何脚本创建，靠人在仓库里手工建一次（`deploy/README.md` 里有这一步）。现在仓库有 19 个标签：GitHub 默认的 10 个、我们建的 9 个（`auto-triage`、`project:mysecretary`、`cat:bug|config|ignore`、`user-feedback`、`feedback:bug|idea|other`）。没有任何工作流引用标签，没有带标签的 PR，8 个 Issue 里只用到我们建的那几个。
- 错误 Issue 和反馈 Issue 由同一个 GitHub 令牌开出，作者相同。归档提案 `triage-issues-in-own-repo` 里写的「agent 只信作者是你账号且带 `auto-triage` 标签的 Issue」意味着：能区分可信输入和不可信输入的只有标签。公开仓库里别人手工开的 Issue 没有这些标签，所以白名单规则会自然把它们排除。
- `add-user-feedback` 还没归档：主规格里没有 `feedback/issue-sync`，`ops/error-triage` 里的对应要求也还是旧写法。它的 10.7 条（通知 agent 忽略 `user-feedback`、只信 `auto-triage`）和本变更的 agent 一步是同一件事的新旧两版。

## Goals / Non-Goals

**Goals:**

- 每个 Lambda 开出的 Issue 只有 `project:<项目名>` 和一个 `source:*`，来源一眼可见。
- agent 的规则能写成一条白名单（带 `source:*` 才处理），并按来源区别对待：`source:cloudwatch` 直接分析修复，`source:ui-user-feedback` 按不可信输入处理。
- 切换过程中任何中间状态都不会让不可信的反馈 Issue 被当成可信输入。

**Non-Goals:**

- 不改分诊本身的任何行为（只改标签和页脚里一句话）。
- 不做标签的自动创建和自动检查。
- 不动 agent 本身：那在仓库之外，这里只规定它的规则要变成什么、什么时候变。

## Decisions

**1. 每个 Issue 固定两个标签：项目 + 来源。**
`project:<项目名>` 保留，因为你明确要留它，而且多个项目共用一个收件箱时它仍是最直接的筛选条件。来源标签取代 `auto-triage`、`user-feedback`。反馈的分类不再有标签：它已经在正文表格的「分类」一行，标签里重复一份只会增加标签数量。
放弃的方案：只留一个来源标签、去掉 `project:`（第一版提案这么写，被你否决）；保留 `feedback:*` 分类标签（和正文重复）；让 `auto-triage` 与 `source:cloudwatch` 并存一段时间（Issue 上出现两个含义相同的标签，正是要消除的混乱，过渡期放在 agent 的规则里做，不放在 Issue 上）。

**2. 来源标签的取值：`source:cloudwatch` 和 `source:ui-user-feedback`。**
取值描述内容从哪来，不描述谁来处理，所以将来换 agent 也不用改名。全小写、连字符分词。

按你说的 `cloudwatch` 和 `uiuserfeedback`，我把后者写成了带连字符的 `ui-user-feedback`，因为你之前要求小写加杠或下划线。如果想要不带连字符的写法，只需要改这一个名字，改动范围见 tasks.md。

**3. 标签仍然手工建，且要先于新 Lambda 上线。**
GitHub 对「开 Issue 时带上不存在的标签」的处理取决于令牌权限：可能自动建出一个没有描述的标签，也可能静默丢掉这个标签。丢掉的话 Issue 就没有来源标签，agent 的白名单会直接忽略它（安全，但不会被修复）。所以先建好两个标签，上线后再用一条验证 Issue 确认标签真的带上了，而不是假设。

**4. 上线顺序（每一步的中间状态都是「失败时关闭」）。**

```
0  归档 add-user-feedback（规格依赖，见 Migration Plan）
1  建 source:cloudwatch、source:ui-user-feedback 两个标签
2  agent 规则过渡：白名单接受两个 source:* 和旧的 auto-triage、user-feedback，其余一律跳过   ← 你确认
3  合并代码 PR → 手动 deploy/deploy.sh ops → 用合成日志和合成反馈各验证一次标签
4  给 #29 加 source:ui-user-feedback，去掉 user-feedback 和 feedback:idea
5  agent 规则收尾：去掉旧标签，只剩两个 source:*                                         ← 你确认
6  检查没有开着的 Issue/PR 在用旧标签（默认标签则完全没人用），再删 18 个旧标签
```

为什么这个顺序：
- 第 2 步先于第 3 步：新 Lambda 一上线，错误 Issue 就带 `source:cloudwatch`，agent 要在这之前就认得它。反过来的话，这段时间的新错误 Issue 会没人修（不危险，但白白耽误）。
- 第 5、6 步在最后：**旧标签删除后，带旧标签的 Issue 就变成没有标签。** 如果 agent 当前的规则是黑名单（排除某个标签），旧标签删掉后原来带它的 Issue 就落进「没被排除」的那一类，公开仓库里外人手工开的、本来就没有标签的 Issue 也一样。所以必须确认 agent 的规则是白名单（只处理带来源标签的）、并且已经认新标签，才能删旧标签。这一点 agent 的配置我看不到，由你确认。
- 第 4 步在第 3 步之后：#29 是当前唯一开着的 Issue，来源标签要在旧标签消失之前补上，否则它会没有任何来源标识。

**5. 仓库的标签最终只有 3 个，包括删掉 GitHub 默认的 10 个。**
你说「其他标签都去掉」，我按字面把默认标签也算进去，前提是第 6 步检查确认没有 Issue 或 PR 在用（现状：没有）。这是我的假设：默认标签不是我们建的，如果你想保留 `bug`、`enhancement` 之类给手工使用，这一步删除的范围缩到我们建的那 8 个即可，不影响其他步骤。

**6. 历史 Issue 不补标签。**
#15 到 #27 全是验证用的合成数据，且都已关闭。旧标签删除后它们没有标签，不影响任何功能。只有开着的 #29 补。

**7. Issue 页脚里「类别请用 `cat:*` 标签标注」一句删掉，`cat:*` 约定整体去掉。**
你不再手工分类，保留这句会指向一个已经删除的标签。已存在的 Issue 页脚不改（它们已经写进 GitHub，没有必要为一句话逐个编辑）。

**与旧文档、旧设计不一致的地方（本变更同步处理，归档内容不改）：**

| 位置 | 旧写法 | 处理 |
|---|---|---|
| `openspec/specs/ops/error-triage`（归档 `add-user-feedback` 之后的版本） | 错误 Issue 带 `project:` 和 `auto-triage` | 本变更的 MODIFIED 增量 |
| `feedback/issue-sync`（同上） | 反馈 Issue 带 `user-feedback`、`project:`、`feedback:*`，不带 `auto-triage` | 本变更的 RENAMED + MODIFIED 增量 |
| `deploy/README.md` | 建标签清单、「按 `project:` 筛选并打 `cat:*`」、验证后打 `cat:ignore`、上线顺序第 4、6 步、日志分诊和反馈两处的标签说明 | 改成新标签和新流程 |
| `docs/architecture.md` | 两张图里的标签、两段说明里的 `project:`、`user-feedback`、「不带 `auto-triage`」 | 改成新标签 |
| `add-user-feedback` 的 tasks 10.4 和 10.7 | 验证和通知用的是旧标签 | 10.4 已按旧标签验证过；10.7 被本变更的 agent 步骤取代，归档时在 10.7 后注明 |
| 已归档的 `triage-issues-in-own-repo` 等 | 「只信带 `auto-triage` 的」 | 不改，历史记录 |

## Risks / Trade-offs

- **agent 的规则是黑名单，或还留着旧标签的判断** → 第 5、6 步前由你确认规则是白名单且只认两个 `source:*`；这一点在 tasks.md 里是阻塞项。
- **标签没建好或令牌无权设置，导致新 Issue 没有来源标签** → 第 1 步先建；第 3 步用合成数据验证标签集合恰好是两个；缺失时 Issue 对 agent 是不可见的（白名单），不会误处理。
- **删除标签后筛选和链接失效**：你保存的 GitHub 筛选条件或旧链接里的标签名会失效。 → 这是你要求的结果，已在 proposal 里标为 BREAKING。
- **旧标签一删，已关闭的历史 Issue 变成无标签**：不可恢复（标签历史不留）。 → 都是合成数据，接受。
- **本变更依赖 `add-user-feedback` 先归档** → 见下。
- **Lambda 只能手动发布**（CI 不覆盖 `deploy/lambda/`）：合并代码 PR 之后新标签并不会自动生效，忘了跑 `deploy/deploy.sh ops` 的话线上仍是旧标签，agent 处在过渡规则里仍然正常，不会出事。

## Migration Plan

**规格的归档顺序（硬性）：** 本变更的两份增量建立在 `add-user-feedback` 的规格之上：`feedback/issue-sync` 要等它归档后才存在于主规格里，`ops/error-triage` 里同一条要求被它改写过，先归档本变更的话，之后归档 `add-user-feedback` 会把旧标签写回去。所以顺序是：先归档 `add-user-feedback`（它的 10.5、10.6 是你手工验证项；10.7 被本变更取代，不必等），再对本变更的增量跑 `openspec validate`，最后归档本变更。在 `add-user-feedback` 归档之前，`openspec validate issue-source-labels` 报 `feedback/issue-sync` 找不到是预期的。

**代码和发布：** 一个 PR 改 Lambda、测试、文档、规格；合并后按上面的上线顺序做第 3 到 6 步。

**回滚：** 回退 PR 并再运行一次 `deploy/deploy.sh ops`，Lambda 回到旧标签；两个新标签留着无害。已删除的旧标签可以用原来的名字和描述重建，但已关闭 Issue 上的标签关联不会恢复。
