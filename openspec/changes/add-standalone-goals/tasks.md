## 0. 开工前

- [x] 0.1 主人 2026-12-31 拍板：八条建议都通过，复盘页改为按周、月、季、年切换。验证：已写回 design.md 和规格。
- [ ] 0.2 照 superpowers 流程写 `plan.md`，和 PR #174 撞的聊天部分排在最后；#174 合并后变基。验证：`openspec validate add-standalone-goals --strict` 通过。
- [ ] 0.3 隐私政策那两处由 curryxu 仓库对接。验证：那一版已上线；在那之前不合并。

## 1. 后端（每项先写失败的测试）

- [ ] 1.1 迁移和实体加 `auto_split`、`goal_id`，撤销字段清单加上。验证：迁移测试连真库、可重复执行；旧快照能撤销。
- [ ] 1.2 季：层级 5、design.md D2 表里每一处。验证：复盘、祖先链、层级查询、建议里季排在年和月之间。
- [ ] 1.3 拆不拆：建和改、改成不拆删未来任务、`decompose_task` 拒绝、当上级改记归属。验证：覆盖 `task/goal-split` 每个场景和 `chat/llm-tools` 两个场景。
- [ ] 1.4 删除修正。验证：覆盖 `task/hierarchy`「级联删除」三个场景和撤销。
- [ ] 1.5 归属与结果：两个页面接口、详情和复盘多返回的几项。验证：覆盖 `task/goal-link`、`task/goal-outcome`、`task/monthly-review` 场景，含别人的数据、日级任务记结果被拒、练习目标记没做到再撤销。
- [ ] 1.6 夜间排期。验证：不拆、过期的不进模型输入；编造的 `parent_id` 被去掉；照计划排的不受归属影响。
- [ ] 1.7 聊天：提示词中英文、工具参数、拦截、黄金文件。验证：`chat/assistant-behavior` 场景用替身模型跑通。

- [ ] 1.8 按周、月、季、年复盘：周期编号和起止、目标的列法、两组目标、`/tasks/review`、`/review-advice`、复盘上下文改用周期。验证：覆盖 `task/monthly-review`、`task/review-advice` 场景；旧的月建议读得到且没变成过时；跨年周、翻页。

## 2. 手机（Android、iPhone）

- [ ] 2.0 按 `openspec/config.yaml` 做 `mockups/review-app.html`、`review-web.html`，以仓库外原型为底。验证：编号和 design.md 一致。
- [ ] 2.1 复盘页 [F1] 编号 0–4、9、入口改名、中英文文字。验证：组件测试覆盖规格场景、320 宽大字号不溢出；两种模拟器对照 `mockups/review-app.html`。
- [ ] 2.2 详情页 [F2] 编号 5、[F3] 编号 6–8、季的层级名。验证：组件测试；对照 design.md。

## 3. 网页（电脑、手机浏览器）

- [ ] 3.1 复盘页。验证：同 2.1，电脑 1280、手机 390 和 320 宽对照 `mockups/review-web.html`。
- [ ] 3.2 详情页。验证：同 2.2。

## 4. 收尾

- [ ] 4.1 改 `openspec/prd.md`、`design.md`、`arch.md`、`docs/`、`README.md`。验证：逐条对照代码。
- [ ] 4.2 后端（含 `tsc --noEmit`）、手机、网页、部署脚本四组检查。验证：记录通过数。
- [ ] 4.3 真模型试中英文定目标、归属、改主意的话（主人同意用哪个模型后）。验证：逐句记录。
- [ ] 4.4 上线后主人验收。验证：逐项记录。
