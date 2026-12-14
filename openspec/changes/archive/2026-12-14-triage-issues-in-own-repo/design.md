## Context

分诊的链路和约定见已归档的 `add-error-triage`，本次只动"Issue 开到哪个仓库"这一环：

- 目标仓库是部署参数 `ISSUE_REPO`，经 `deploy/ops.sh` → 栈参数 `IssueRepo` → Lambda 环境变量 `ISSUE_REPO` 传到 `deploy/lambda/error-triage/index.mjs`。
- `deploy/lambda/error-triage/github.mjs` 里的 `ensurePrivate` 在开 Issue 和追加评论之前先调 `GET /repos/{repo}`，`private` 不是 `true` 就抛错，结果在同一个冷启动里缓存。抛错会让 Lambda 的 `Errors` 指标加一，触发 `triage-errors` 告警邮件。
- `CurryXuXiaoGang/mysecretary` 现在是公开仓库，所以只改 `ISSUE_REPO` 会被这道检查拦下。
- `mysecretary-triage` 表里每条记录存了 `issue_number`（`triage.mjs` 里复发时按它追加评论），不存仓库名。表里现在有 5 条记录。
- 令牌是细粒度 PAT，原先只授权 `curry-issue`，放在 Secrets Manager 的 `mysecretary/github-issue-token`。`curry-issue` 现在已被你删除，分诊的配置还指着它，所以在本变更部署之前，分诊开不出 Issue。

动机见 proposal.md 的 Why。

## Goals / Non-Goals

**Goals:**

- Issue 开进 `mysecretary`，PR 可以用 `Fixes #n` 关联它。
- 切换不留下"旧记录指到错误编号"的窗口。
- 默认行为仍然保守：不显式确认就不往公开仓库写。

**Non-Goals:**

- 不设计 agent 怎么读 Issue、怎么处理评论，见 proposal.md 的"不做什么"。
- 不为"以后再换一次目标仓库"做通用迁移（比如把仓库名加进去重键）。

## Decisions

### 1. 公开仓库用一个部署开关显式放行，默认关

新增部署参数 `ALLOW_PUBLIC_ISSUE_REPO`（默认 `false`），经栈参数 `AllowPublicIssueRepo`（只允许 `true`/`false`）传成 Lambda 环境变量。可见性确认改成：`private === true` 放行；`private === false` 且开关为 `true` 放行；其他情况（包括查不到、无权访问、字段缺失）一律抛错。结果仍按冷启动缓存。你自己的 `deploy.local.env` 里设 `ALLOW_PUBLIC_ISSUE_REPO=true`。

`ISSUE_REPO` 的默认值在 `common.sh`、`ops.yaml`、`deploy.example.env` 三处同步改成 `CurryXuXiaoGang/mysecretary`。因为开关默认关，不设开关直接部署，第一次出错时会被拒绝并发告警邮件，文档要写清这一点。

放弃的方案：
- 整个去掉可见性检查：别人 fork 后把 `ISSUE_REPO` 配成自己的公开仓库就没有任何拦截了，而这道检查的代码和测试早已存在，保留的代价几乎为零。
- 开关默认 `true`：和去掉检查等价。
- 在代码里写死允许的仓库白名单：每换一个仓库就要改代码，不如部署参数。
- 部署时用不带令牌的 `GET /repos/{repo}` 提前检查并拒绝：多一段 shell 和网络依赖，而运行时检查已经兜底，配错的后果只是第一次出错时被拒绝并发一封告警。

### 2. Issue 正文保持不变

公开仓库里的 Issue 仍是脱敏后的错误消息加堆栈，不收缩。

理由：代码本身公开，堆栈里的文件路径不是秘密；堆栈是自动修复 agent 的主要输入，收缩了就失去"Issue 靠近代码"的意义；真正会泄露的是消息里夹带的运行时数据，那是脱敏要处理的对象。

放弃的方案：
- 公开仓库里只放标题、指纹、次数：agent 拿不到堆栈，等于没做。
- 现在就加更严的脱敏：没有数据说明现有规则不够，先试跑一周抽检，有漏网再补规则。

### 3. 切换顺序：先停、清表，最后一次部署才启用新配置

```
 1. 用现在的代码 TRIAGE_ENABLED=false deploy.sh ops     (订阅过滤器被删，不再有新事件)
 2. 等 5 分钟                                             (已排队的异步事件在重试窗口内处理完)
 3. 清空 mysecretary-triage 表，确认 0 条
 4. 改代码、测试、合并
 5. deploy.sh ops (默认启用)                              (新仓库 + 新令牌 + 新开关 + 空表)
```

这样不存在"新仓库配置遇到旧记录"的瞬间。清表会连带清掉当天的配额计数，一次性的，无所谓。

放弃的方案：
- 把仓库名加进记录的主键，让旧记录自动失效：要改代码和测试，只为一次性迁移，之后不会再换仓库。
- 不清表，靠旧记录 90 天后过期：这期间旧错误复发会往 `mysecretary` 里同编号的 PR 上追加评论（`mysecretary` 的 #1 到 #13 都是 PR）。
- 一次部署同时换配置并清表：部署和清表之间有窗口。

### 4. 令牌新建，只给 Issues 读写，只授权 `mysecretary`

不扩权，不给 Contents 或 Pull requests。agent 将来自己的令牌另当别论。新令牌写进 `deploy/github-issue-token.local`，`deploy.sh ops` 的现有逻辑会发现内容变了并更新 Secrets Manager。旧令牌授权的 `curry-issue` 已被删除，留着没有用，新令牌生效后直接撤销。

放弃的方案：在原令牌上追加仓库：令牌范围会同时覆盖两个仓库，最小授权就被破坏了。

### 5. 标签在 `mysecretary` 里预建，格式约定不变

`gh label create` 建 `auto-triage`、`project:mysecretary`、`cat:bug`、`cat:config`、`cat:ignore`。`project:<名>` 标签、`[<名>]` 标题前缀和正文第一行的机器标记全部保留：它们现在是 agent 识别"这是分诊开出来的 Issue"的依据，而且 `auto-triage` 标签只有有写权限的人能打，别人伪造不了。

## 与现有文档和设计不一致的地方

- `add-error-triage/design.md` 决定 1 的放弃方案"开在公开仓库加重脱敏"现在被采纳了；决定 10"开 Issue 前确认私有"改成"默认确认私有，公开需显式放行"；决定 11 令牌从只授权 `curry-issue` 改为只授权 `mysecretary`。已归档的文档不改，以本变更为准。
- 已归档 `add-error-triage` 任务 8.1 里的验证"令牌对 `mysecretary` 创建 Issue 返回 403"不再适用：新令牌本来就要能在 `mysecretary` 创建 Issue，写权限由端到端验证确认。
- 主规格 `ops/error-triage` 的 Purpose 写着"专门的私有收件箱仓库"，本变更的规格只能改要求，Purpose 要在任务里直接改主规格。
- `docs/architecture.md` 第 214、220、224、226 行（含 mermaid 图里的 `curry-issue` 节点，以及"Issue 在另一个私有仓库里，因为本仓库是公开的"）；`docs/aws-deployment.md` 第 126、128 行；`docs/configuration.md` 第 87、88 行（"必须是私有仓库"）；`deploy/README.md` 第 127、129、133、134、148、151、161、162、166 行（第 166 行"Issue 在私有仓库里是第二道防线"不再成立，要改成"现在没有这道防线，更要定期抽检"）、第 177 行；根 `README.md` 第 109 行。
- `deploy/cfn/ops.yaml` 第 2、15、140、145 行的描述和告警说明写着"私有收件箱仓库""必须是私有仓库"；`deploy/ops.sh`、`deploy/teardown.sh` 里的"收件箱仓库"措辞跟着调整。
- `deploy/lambda/error-triage/github.test.mjs` 里断言"不是私有"的用例要改成覆盖四种组合：私有、公开未放行、公开已放行、查不到。`deploy/tests/test_ops.sh` 第 93 行的栈参数断言要改。
- 主规格里的"收件箱仓库"一词保留不改，它现在指的就是 `ISSUE_REPO` 配置的那个仓库。

## Risks / Trade-offs

- [脱敏漏网会公开泄露] → 保留现有脱敏、每日新 Issue 上限、开关默认关；试跑一周后抽检。发现漏网先在网页上删除 Issue，但要当作已经泄露：邮件通知、缓存、搜索引擎可能已经收录，涉及的密钥要轮换。
- [日志里攻击者可控的文字公开出现] → 正文在代码围栏里并把正文里的三反引号替换掉，不触发 @ 通知、不渲染链接；标题不渲染链接。仍然难看，但不危险。
- [公开仓库里任何人都能评论、开 Issue] → 这是 agent 那边的信任边界：只处理作者是你的账号且带 `auto-triage` 标签的 Issue，只响应你的账号的评论。本变更保证这两个信号不变。
- [配错目标成公开仓库] → 开关默认关，运行时拒绝并告警。
- [停分诊到启用之间出现的错误没有 Issue] → 日志保留 14 天，启用后复发的错误会当作新错误开 Issue；这段窗口主要是开发和合并的时间。
- [新令牌写错仓库或权限不对] → 端到端验证用合成日志实际开一个 Issue；令牌的仓库范围只能由你在创建页面确认只选了 `mysecretary`，API 反查不出来。

## Migration Plan

1. **现在，代码还没改：** `TRIAGE_ENABLED=false deploy/deploy.sh ops`；等 5 分钟；清空 `mysecretary-triage` 表并确认 0 条。
2. **你手工做：** 在 GitHub 上新建只授权 `mysecretary`、Issues 读写的细粒度 PAT，写进 `deploy/github-issue-token.local`；`deploy.local.env` 里加 `ALLOW_PUBLIC_ISSUE_REPO=true`。标签我用 `gh label create` 建，建之前先和你确认。
3. **PR：** 代码、模板、脚本、测试、文档、主规格 Purpose。合并后运行 `deploy/deploy.sh ops`（默认启用）。
4. **端到端验证：** 往日志组写一条合成 ERROR，`mysecretary` 里应出现 `[mysecretary]` 开头的 Issue，带两个标签，正文没有假邮箱和订单号；验证完打 `cat:ignore` 并关闭。
5. **新令牌生效后：** 撤销旧令牌。**试跑一周：** 抽检脱敏。

回滚：不能回到 `curry-issue`，它已被删除。出问题就 `TRIAGE_ENABLED=false` 重新运行 `deploy/deploy.sh ops` 停分诊，代码 `git revert` 这个 PR。已开在 `mysecretary` 里的 Issue 不会被删。

## Open Questions

- 试跑一周后是否要对公开仓库加更严的脱敏：看抽检结果，不影响规格和任务拆分。
