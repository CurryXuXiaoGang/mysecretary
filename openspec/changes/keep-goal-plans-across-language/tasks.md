开工前提：按本次约定等开着的 PR #143、#144、#150 合并后再动手。实际核对过，这三个 PR 没有改这个变更要动的产品文件，主人想提前做也可以。本变更不等登录服务，排在 `share-language-with-account` 前面单独合并、单独上线。只改后端，不用发新版 App。

## 1. 后端（每项先写失败的测试）

- [x] 1.1 `GoalPlanCatalog.usableFor` 不再比较语言。验证：语言为 `en`、装着中文方案时，聊天按方案拆解（子任务没指明练习会失败、任务标题和备注是方案原文）；夜间排期照方案补任务；没装时仍返回不可用。
- [x] 1.2 `PluginAudience` 带 `usedPluginIds`，`PluginDirectory` 查出装过和任务记过的编号（按 `user_id`），`GoalPlanProvider.isAvailableTo` 改为语言相同或用过。验证：走 HTTP 测试覆盖增量规格的每个场景；另测别的用户装过不算、测试账户按自己装过的算、飞书笔记和自建插件的可见性测试不改且通过。

## 2. 文档和收尾

- [x] 2.1 更新 `openspec/prd.md` 两处"只对界面语言相同的用户可见"，并全文搜一遍 `docs/`、`README.md` 里的同类说法。验证：搜"语言相同""界面语言"逐条核对。
- [x] 2.2 整体检查。验证：后端全部测试、`tsc --noEmit -p tsconfig.build.json`、lint 通过；`web/`、`frontend/` 没有改动。
- [x] 2.3 上线后主人确认：装着《表达力 12 周》时把语言切成 English，方案还在、内容仍是中文；第二天看夜间排期照常按方案补任务；切回中文。（主人 2026-12-29 真机确认：切成 English 后方案还在、内容仍是中文、聊天照常按方案拆。夜间排期补任务这一项主人没有单独确认，和 add-goal-plans 的 9.3 一起看）
- [ ] 2.4 归档：必须在 `add-goal-plans` 归档之后。验证：归档后 `openspec validate --all` 通过。
