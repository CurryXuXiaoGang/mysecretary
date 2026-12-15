## Why

分诊 Lambda 开出的 Issue 现在带 2 到 3 个标签：错误 Issue 是 `project:<项目名>` + `auto-triage`，反馈 Issue 是 `project:<项目名>` + `user-feedback` + `feedback:<分类>`，再加上人工打的 `cat:*`。仓库里 19 个标签（10 个 GitHub 默认的、9 个我们建的）看起来很乱，而真正有用的信息只有两条：**这是哪个项目的**，以及**这个 Issue 是谁开的、能不能当可信输入**。外部的自动修复 agent 也只靠后一条决定要不要动手。

现在做，是因为反馈功能刚上线，反馈 Issue 开始出现，`auto-triage`（可信管道）和 `user-feedback`（不可信自由文本）要靠「有没有某个标签」来区分，写法很绕，规则也容易配错。改成每个 Issue 固定两个标签、其中一个是明确的 `source:*` 后，agent 的规则就是一条白名单：只处理带 `source:*` 的 Issue，再按来源区别对待。

## What Changes

- 每个 Lambda 开出的 Issue 固定带两个标签：`project:<项目名>` 和一个 `source:*`。
  - 错误 Issue（日志分诊）：`project:<项目名>` + `source:cloudwatch`，取代原来的 `auto-triage`。
  - 反馈 Issue（App 里提交的用户反馈）：`project:<项目名>` + `source:ui-user-feedback`，取代原来的 `user-feedback` 和 `feedback:bug|idea|other`。反馈的分类（问题、建议、其他）本来就在 Issue 正文表格的「分类」一行里，不再用标签重复表达。
- `source:*` 标签一律小写、用连字符分词；除这两个值之外，不再有别的 `source:*`。
- 去掉文档和 Issue 页脚里「人工给 Issue 打 `cat:bug|config|ignore`」的约定；验证用的合成 Issue 验完只关闭，不再打 `cat:ignore`。
- 分诊 Lambda（`deploy/lambda/error-triage/github.mjs`）、它的测试、`deploy/README.md`、`docs/architecture.md` 和两份规格里写了旧标签的地方同步修改。
- Issue 仓库里只保留 3 个标签：`project:mysecretary`、`source:cloudwatch`、`source:ui-user-feedback`。其余的（`auto-triage`、`user-feedback`、`feedback:*`、`cat:*`，以及 GitHub 默认的 `bug`、`enhancement` 等 10 个）全部删除，前提是没有 Issue 或 PR 在用。
- 外部自动修复 agent 的规则从「只处理 `auto-triage`」改为「只处理带 `source:*` 的 Issue：`source:cloudwatch` 直接分析修复，`source:ui-user-feedback` 按不可信输入处理（只开 PR、不直接合并）」。这一项在仓库之外，由你确认，必须先于删除旧标签完成。
- **BREAKING**：任何靠旧标签筛选或判断 Issue 来源的东西（agent 的规则、你自己保存的筛选条件）在旧标签删除后都会失效。

**不做什么**

- 不改 Issue 的标题、正文格式、机器标记、去重指纹、脱敏规则、每日配额、通知邮件。
- 不去掉 `project:<项目名>` 标签。
- 不新增别的标签（严重程度、模块、分类等都不加）。
- 不让部署脚本自动建标签：标签仍由人在 Issue 仓库里手工建一次。
- 不改已归档变更里的历史文字。
- 不给已关闭的历史 Issue（#15 到 #27，都是验证用的合成数据）补 `source:*` 标签。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `ops/error-triage`：错误 Issue 的约定格式要求（原来写 `project:<项目名>` 和 `auto-triage` 标签）改为 `project:<项目名>` 加 `source:cloudwatch`。
- `feedback/issue-sync`：反馈 Issue 的标签要求（原来写 `user-feedback`、`project:<项目名>`、`feedback:<分类>`，且不带 `auto-triage`）改为 `project:<项目名>` 加 `source:ui-user-feedback`。

这两份规格里，`feedback/issue-sync` 现在只存在于尚未归档的变更 `add-user-feedback` 里，`ops/error-triage` 里对应的要求也被它改写过。所以本变更的规格增量要在 `add-user-feedback` 归档之后才能校验和归档，顺序见 design.md。

## Impact

- 代码：`deploy/lambda/error-triage/github.mjs`（两处 `labels`、一处 Issue 页脚文字）；测试 `github.test.mjs`、`feedback.test.mjs`、`feedback-issue.test.mjs`。后端 NestJS 和 App 不受影响（它们只调用 Lambda，不碰标签）。
- 文档：`deploy/README.md`、`docs/architecture.md`、两份规格。
- 部署：需要手动运行一次 `deploy/deploy.sh ops` 把新 Lambda 发上去，CI 不会自动做。
- GitHub 仓库：新建 2 个标签，最后删除 18 个旧标签；当前唯一开着的 Issue #29 要把 `user-feedback` 和 `feedback:idea` 换成 `source:ui-user-feedback`。
- 仓库之外：自动修复 agent 的过滤规则。
