## 1. 前置：先归档 add-user-feedback（规格依赖，见 design.md「Migration Plan」）

- [x] 1.1 （你来决定）`add-user-feedback` 里 10.5、10.6 做完或决定不做，10.7 在原文后注明「已被 `issue-source-labels` 取代」，然后归档它（`/opsx:archive`）。验证：`openspec/specs/feedback/issue-sync/spec.md` 存在，`openspec/specs/ops/error-triage/spec.md` 里错误 Issue 的格式要求已经是 add-user-feedback 的版本（含「反馈 Issue 不带 auto-triage」场景）。
- [x] 1.2 验证本变更的规格增量能通过校验。验证：`openspec validate issue-source-labels --strict` 通过（归档 1.1 之前它会因为找不到 `feedback/issue-sync` 而失败，这是预期的）。

## 2. 分诊 Lambda 的标签和页脚（`deploy/lambda/error-triage/`）

- [x] 2.1 `github.mjs` 的 `buildIssue`：标签改为 `project:<项目名>` 和 `source:cloudwatch`；页脚删掉「类别请用 `cat:*` 标签标注」一句，保留「由错误分诊自动创建。」。验证：先改 `github.test.mjs:130` 的期望为 `['project:mysecretary', 'source:cloudwatch']`，看它在改代码前失败、改后通过；页脚断言不含 `cat:`。
- [x] 2.2 `github.mjs` 的 `buildFeedbackIssue`：标签改为 `project:<项目名>` 和 `source:ui-user-feedback`，不再有分类标签；同一处的注释里「不带 auto-triage」改成「不带 source:cloudwatch」。验证：先改 `feedback-issue.test.mjs:27-28` 和 `feedback.test.mjs:126` 的期望，改为标签恰好是 `['project:mysecretary', 'source:ui-user-feedback']`，并断言不含 `source:cloudwatch`、`user-feedback`、任何 `feedback:` 开头的标签；再断言正文表格里仍有「分类」一行。三类分类（问题、建议、其他）各有一条用例。
- [x] 2.3 跑全部 Lambda 测试和部署脚本测试。验证：`cd deploy/lambda/error-triage && node --test ./*.test.mjs` 和 `deploy/tests/run.sh` 全部通过；`triage.test.mjs:198` 按 `labels[0]` 区分两个项目的用例不需要改（`project:` 仍排第一）也通过。
- [x] 2.4 查有没有残留的旧标签。验证：`grep -rnE "auto-triage|user-feedback|feedback:|cat:" deploy/lambda --include='*.mjs'` 的结果只剩测试里「不应带这些标签」的反向断言。

## 3. 文档同步

- [x] 3.1 `deploy/README.md`：建标签那一步（第 135 行）改成只建 `project:mysecretary`、`source:cloudwatch`、`source:ui-user-feedback` 三个，去掉 `cat:*`；「看和分类」一行（第 150 行）改成按 `source:` 或 `project:` 筛选、不再打 `cat:*`；合成日志验证（第 153 行）改成「验完把这个 Issue 关闭」；反馈上线顺序里的补建标签（第 182 行）和 agent 规则（第 184 行）改成新标签、白名单写法。验证：`grep -nE "auto-triage|user-feedback|feedback:|cat:" deploy/README.md` 没有结果，或只剩说明「旧标签已去掉」的迁移文字。
- [x] 3.2 `docs/architecture.md`：两张图里的标签（第 222、241 行）和两段说明（第 226、248 行）改成新标签，「agent 只信 `auto-triage`」改成「agent 只信 `source:cloudwatch`」。验证：同上的 `grep` 在这个文件里没有旧标签。
- [x] 3.3 `openspec/changes/add-user-feedback/tasks.md` 的 10.7 在原文后加一句「已被 `issue-source-labels` 取代」（如果 1.1 已经做了就跳过）。验证：该文件 10.7 行末能看到这句。

## 4. 上线（需要管理员凭证，必须按顺序，design.md 说明了每一步为什么在这个位置）

- [x] 4.1 在 Issue 仓库建两个新标签：`gh label create source:cloudwatch --description "由 CloudWatch 日志分诊自动开出（可信管道）" --repo CurryXuXiaoGang/mysecretary`，`gh label create source:ui-user-feedback --description "用户在 App 里提交的反馈（自由文本，不可信输入）" --repo CurryXuXiaoGang/mysecretary`。验证：`gh label list --repo CurryXuXiaoGang/mysecretary` 里能看到这两个。（实际做法：你在 GitHub 上把 `auto-triage`、`user-feedback` 改名成了这两个标签，Issue 上的关联随改名带了过来，所以不需要新建。）
- [x] 4.2 （你来确认，阻塞项）agent 的过渡规则：只处理 open 且带 `source:cloudwatch`、`source:ui-user-feedback`、`auto-triage` 或 `user-feedback` 之一的 Issue，写成白名单（没有这些标签的一律跳过，不要写成「排除某个标签」）；两种来源区别对待，规则见 `deploy/README.md` 反馈一节第 6 步。验证：你在 agent 的配置里能看到这条规则，并告诉我（我看不到它）。
- [x] 4.3 合并代码 PR 后手动运行 `deploy/deploy.sh ops`（CI 不会发布 `deploy/lambda/`）。验证：运维栈 `UPDATE_COMPLETE` 或「没有变化」，`aws lambda get-function --function-name mysecretary-error-triage --query 'Configuration.LastModified'` 是刚才的时间。
- [x] 4.4 用合成日志验证错误 Issue：按 `deploy/README.md` 里的合成日志命令写一条。验证：几分钟内开出新 Issue，`gh issue view <编号> --json labels` 里的标签恰好是 `project:mysecretary` 和 `source:cloudwatch`；验完把它关闭。
- [x] 4.5 用合成反馈验证反馈 Issue：沿用上线时的做法，用 `deploy/admin-run-sql.sh` 往 `user_feedback` 插一条假数据行（内容只放假数据，别含真实邮箱）。验证：一分钟内开出 Issue，标签恰好是 `project:mysecretary` 和 `source:ui-user-feedback`，正文表格里有「分类」一行，库里该行是 `created` 且 `issue_number` 对得上；验完关闭 Issue、删掉这行。
- [x] 4.6 给 #29 换标签：`gh issue edit 29 --repo CurryXuXiaoGang/mysecretary --add-label source:ui-user-feedback --remove-label user-feedback --remove-label feedback:idea`。验证：`gh issue view 29 --json labels` 里恰好是 `project:mysecretary` 和 `source:ui-user-feedback`。
- [x] 4.7 （你来确认，阻塞项）agent 规则收尾：去掉 `auto-triage` 和 `user-feedback`，只处理 open 且带 `source:cloudwatch` 或 `source:ui-user-feedback` 的 Issue。验证：你在 agent 的配置里能看到，并告诉我；规则里没有任何按旧标签排除或放行的写法。
- [x] 4.8 删除旧标签之前的检查。验证：对 GitHub 默认的 10 个标签，`gh issue list --state all --label "<名字>"` 和 `gh pr list --state all --label "<名字>"` 全部为空；对我们建的 8 个旧标签，开着的 Issue 和 PR 里没有任何一个在用（已关闭的历史合成 Issue #15 到 #27 会因此失去标签，接受）。检查没通过就停下，不删。
- [x] 4.9 删除 18 个旧标签：`auto-triage`、`user-feedback`、`feedback:bug`、`feedback:idea`、`feedback:other`、`cat:bug`、`cat:config`、`cat:ignore`，以及 GitHub 默认的 `accessibility`、`bug`、`documentation`、`duplicate`、`enhancement`、`good first issue`、`help wanted`、`invalid`、`question`、`wontfix`（你要保留默认标签的话，这一项只删前 8 个）。用 `gh label delete "<名字>" --yes --repo CurryXuXiaoGang/mysecretary`。（实际删了 16 个：`auto-triage` 和 `user-feedback` 在此之前已被你改名成两个 `source:*` 标签，不用删。）验证：`gh label list` 只剩 `project:mysecretary`、`source:cloudwatch`、`source:ui-user-feedback`（保留默认标签时则多出那 10 个），`gh issue view 29 --json labels` 仍是两个标签。

## 5. 收尾

- [x] 5.1 全量校验。验证：Lambda 测试、`deploy/tests/run.sh`、`openspec validate issue-source-labels --strict` 全部通过。
- [ ] 5.2 归档本变更（`/opsx:archive`），把两份增量同步进主规格。验证：`openspec/specs/ops/error-triage/spec.md` 和 `openspec/specs/feedback/issue-sync/spec.md` 里错误 Issue 与反馈 Issue 的标签要求都是新写法，主规格里搜不到「`auto-triage` 标签」作为现行要求的文字。
