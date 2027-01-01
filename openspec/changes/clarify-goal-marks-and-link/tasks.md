## 1. 后端

- [x] 1.1 可选目标带结果、含标过的、两个日期任一对得上；拆出来的归别处时错误带目标名；`goal_id` 参数说明。验证：先写失败的测试，再跑通 `tasks.goal-page.http.spec.ts` 和相关聊天测试；`tsc --noEmit -p tsconfig.build.json`。

## 2. 手机

- [x] 2.1 三选一（对照 design.md 编号 1、2）。验证：组件测试先红后绿。
- [x] 2.2 目标一行的原因、提示和后缀（编号 3、4、5）。验证：`task_detail_goal_test.dart`。

## 3. 网页

- [x] 3.1 三选一（编号 1、2）。验证：`review.test.tsx`。
- [x] 3.2 目标一行（编号 3、4、5）。验证：同上。

## 4. 收尾

- [x] 4.1 改 `openspec/prd.md`、`openspec/design.md`。验证：搜不到「再点一次」的旧说法。
- [ ] 4.2 实际走一遍并截图（仓库外）。验证：五个编号逐一对上。
