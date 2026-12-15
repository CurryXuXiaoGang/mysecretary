## 1. 数据与迁移

- [x] 1.1 新增迁移 `backend/migrations/2026-12-15-task-undo.sql`：建 `task_undo_batches` 和 `task_undo_operations`（索引、级联外键），可重复执行且小于 5 KB。验证：`task-undo.migration.spec.ts` 连续执行两次成功、唯一索引生效、删除批次级联删除操作记录。
- [x] 1.2 新增两个实体并在 `AppModule` / `TasksModule` 注册；账号注销的 `PERSONAL_TABLES` 加入 `task_undo_batches`，测试实体清单加入两张表。验证：`account-purge.service.spec.ts` 注销后批次和操作记录都清空，其他用户不受影响；`npm run build` 通过。

## 2. 撤销记录与回退

- [x] 2.1 新增 `TaskUndoService`：同事务记录任务操作快照、按用户取最近未撤销批次、事务内倒序回退、恢复删除子树、标记已撤销。验证：`task-undo.service.spec.ts` 覆盖多任务整批撤销、修改/删除及已完成子任务解挂恢复、逐批撤销、同批先建后删/先建子再删父、按用户隔离、排除当前批次、无改动不建批次。
- [x] 2.2 `TasksService` 的创建/修改/删除支持可选的批次上下文，写入与记录同一事务；暴露 `undoLastChange`。验证：上述数据库测试通过，原有任务读写接口行为不变。

## 3. 工具和对话

- [x] 3.1 `LlmService` 新增 `undo_last_change` 工具和系统提示撤销规则；每轮 `streamChat` 生成批次标识并接收用户消息编号，所有任务工具共用批次；防编造护栏补充撤销声明和纠正提示。验证：`llm.service*.spec.ts` 通过（8 个工具、撤销工具调用、同一轮一批次、跨轮不同批次、撤销声明护栏、规则编号连续）。
- [x] 3.2 `ChatService` 把保存后的用户消息编号传给 `streamChat`。验证：`chat.service.spec.ts` 断言第 4 个参数是用户消息编号。

## 4. 文档与验证

- [x] 4.1 更新主规格 `chat/llm-tools`、`chat/assistant-behavior`、`task/hierarchy`、`user/profile-settings`，同步 `docs/database.md`、`docs/agent-architecture.md`、`docs/architecture.md`、`README.md` 和归档变更记录。
- [x] 4.2 全量后端测试（带真实 Postgres）、lint、build 通过。
