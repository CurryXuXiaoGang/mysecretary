## 1. 后端（每项先写失败的测试）

- [x] 1.1 `hasOverduePrefix`、`withOverduePrefix` 和它们的测试移到 `backend/src/tasks/overdue-title.ts`，加一个拆出前缀日期和原标题的函数，`batch-compute` 改引用。验证：拆中文前缀、英文前缀、没有前缀的标题各一条测试；`src/tasks` 和 `src/batch-compute` 的测试全部通过，原有断言不改。
- [ ] 1.2 新增 `backend/src/tasks/monthly-review.ts`，用任务行和今天算出总数、各时段和延期最多的任务。验证：单元测试覆盖规格里的「今天的任务打了勾才算」「提前做完的任务计入」「时段的分界」「没有全部打勾就不会显示 100%」「这个月没有计入的任务」和「列出延期最多的任务」的三个场景。
- [ ] 1.3 新增 `GET /tasks/review`：查询、可翻的月份、月份校验和中英文原因，路由写在 `:id` 前面。验证：连真库、走真登录守卫的 HTTP 测试覆盖不带月份时取当月（按用户时区）、挪到下个月仍算原来的月、已取消的任务和上级目标和别人的任务不计入、能翻到哪个月、月份写错返回 400、未登录返回 401。

## 2. App（每项先写失败的测试）

- [ ] 2.1 新增数据模型和 `ApiService` 的请求方法。验证：解析测试覆盖有数据、空月份、百分比为空、不认识的时段被跳过。
- [ ] 2.2 新增 `frontend/lib/pages/review/review_page.dart`、`/review` 路由和中英文文案。验证：组件测试覆盖规格「App 的复盘页」的每个场景，以及连着翻月时只显示最后一次的结果、英文界面没有汉字、大字号下不溢出；在模拟器上对照 `mockups/review-page.html` 核对编号 1 到 6，浅色深色各看一遍。
- [ ] 2.3 「我的」页加「日程」分组和「复盘」一行。验证：组件测试点击后进入 `/review`；对照 design.md [F1] 核对编号 1。

## 3. 文档

- [ ] 3.1 更新 `openspec/prd.md`（第 3 节能力表、第 5 节平台表）、`openspec/design.md`（第 3 节页面清单、复盘页横条的画法）、`openspec/arch.md`（第 2 节 `tasks` 模块的职责）、`docs/architecture.md`（模块表、接口清单）和 `README.md` 的功能介绍。验证：逐条对照代码，路由、接口和文件路径都存在。

## 4. 收尾

- [ ] 4.1 整体检查。验证：后端全部测试、`tsc --noEmit -p tsconfig.build.json` 和 lint 通过；前端 `flutter test` 通过，`dart analyze lib test` 没有新增提示；前后端测试不同时跑。
- [ ] 4.2 上线后在手机上确认。验证：更新 App，从「我的」页进入复盘，12 月的数字和日历对得上；点开一条延期的任务打勾再返回，打勾数加 1。
