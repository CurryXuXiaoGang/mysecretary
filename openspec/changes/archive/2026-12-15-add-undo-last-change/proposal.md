## Why

一次对话里秘书可能新建、修改、删除多个任务（包括目标拆解批量创建子任务）。用户如果发现理解错了，现在只能一条条手动改回来。用户反馈第 29 条希望说一句「撤销刚才的修改」就能整批回退。

## What Changes

- 模型新增 `undo_last_change` 工具：把同一条用户消息触发的整轮对话里对任务的所有改动记为一个批次，撤销时在单个事务里倒序回退当前用户最近一批尚未撤销的改动。
- 新建 `task_undo_batches`、`task_undo_operations` 两张表保存批次和每次改动前/后的任务快照；删除操作额外保存受影响的整棵子树（未完成子任务、被解挂的已完成子任务）。
- 撤销保留任务原有编号，恢复原字段和父子关系；每次撤销只回退最近一批，撤销本身不产生新的可撤销批次。
- 系统提示词和防编造护栏补充撤销规则：用户说「撤销刚才的修改」时调用 `undo_last_change`，没有工具成功调用不能声称撤销完成。
- 账号注销时一并清除任务撤销历史。
- 不改客户端界面：入口仍然只是聊天里说一句话。

**不做什么：**

- 不做重做（redo）、不做按任务逐条选择撤销、不做跨对话的任意历史回滚。
- 不撤销 `update_user_habit` 记下的习惯文字和 `sync_calendar` 等无数据变更的调用。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `chat/llm-tools`: 工具目录从 7 个增加到 8 个，新增 `undo_last_change`；新增「撤销上一次修改」要求。
- `chat/assistant-behavior`: 用户要求撤销时调用 `undo_last_change` 整批回退，不逐条手动改回。
- `task/hierarchy`: 新增按对话批次撤销任务改动的要求，包括恢复原编号/字段/子树和注销清除。
- `user/profile-settings`: 账户注销清除的个人数据加上任务撤销历史。

## Impact

- 修改文件：`backend/src/chat/llm.service.ts`、`chat.service.ts`、`tasks/tasks.service.ts`、`tasks/tasks.module.ts`、`app.module.ts`、`users/account-purge.service.ts` 及对应测试、`backend/migrations/2026-12-15-task-undo.sql`。
- 新增文件：`backend/src/tasks/task-undo.service.ts`、两个实体文件和测试。
- 文档：`README.md`、`docs/database.md`、`docs/agent-architecture.md`、`docs/architecture.md`。
- 部署：新增可重复执行的迁移，合并后由后端流水线在发布镜像前自动执行；不需要改部署参数或手工操作。
