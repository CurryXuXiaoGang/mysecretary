## 1. 表和读取（后端）

- [x] 1.1 迁移 `2027-01-03-review-categories.sql`、实体、注销清除清单、deploy/README 表格一行。验证：迁移测试（和实体一致、可重复执行）、注销测试通过。
- [x] 1.2 `GET /review-categories`：按目标、按大类分组，合计件数和时长。验证：http 测试覆盖 specs 里「周和月对得上」「拆出来的事」「没打勾的不算」。

## 2. 归类和纠正（后端）

- [x] 2.1 模型提示词和回复解析（假模型）。验证：单测覆盖编造目标、未知大类、小类超限、代码块包着的 JSON。
- [x] 2.2 `POST classify`：分批、占位、扣点。验证：http 测试覆盖不扣点的失败、402、409、同名只问一次、新目标重问、改过不覆盖。
- [x] 2.3 `PUT label`、`POST goal`。验证：http 测试覆盖认可写归属且一批可撤销、否掉后不再猜、别人的任务和目标拒绝。
- [x] 2.4 真模型评测脚本（假模型能跑通）。

## 3. 网页

- [x] 3.1 复盘页「时间花在哪」：对照 `mockups/review-web.html` 编号 1–6（手机浏览器对照 `review-phone.html`）。验证：组件测试 + 浏览器走一遍。

## 4. 手机

- [x] 4.1 同上，对照 `mockups/review-phone.html` 编号 1–6。验证：widget 测试 + 模拟器走一遍。

## 5. 收尾

- [ ] 5.1 rebase 到主线后改 prd.md、arch.md、design.md 复盘说明、docs/database.md。
- [ ] 5.2 PR 检查全绿。
