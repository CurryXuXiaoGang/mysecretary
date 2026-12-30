## 背景

TypeORM 的 `QueryFailedError` 带着 `parameters`、`driverError`，还把驱动错误的 `detail`、`where` 等字段抄到自己身上；Nest 打印未接住的错误时把整个对象打出来。另外很多地方写 `logger.error(err.message, err.stack)` 或 `${err}`，而类型转换失败一类的报错原话本身就引用了值。

## 决策

1. **在抛出处清理错误对象，不在日志器里过滤。** 包一层 `PostgresQueryRunner.prototype.query`，所有语句（仓库方法、查询构造器、原生 SQL、事务）都经过它。放弃的方案：覆盖日志器的序列化（管不到手工拼的消息和堆栈、`console`、进程崩溃时的打印）；逐处改 `logger.error`（以后新增的地方会漏）。
2. **数据库服务端的报错原话整句换掉。** 哪些原话会引用值没法可靠枚举。服务端错误带 `severity` 字段，只换这类；连接中断、超时等客户端错误的原话保留，便于排查。
3. **语句保留，引号内的值换成 `'…'`。** `tasks/task-history.ts` 会把转义后的值拼进语句。
4. **错误代码留在原处**，`isUniqueViolation` 不受影响。
5. **分诊从参数开头删到末尾**，不尝试配对括号：值里可以有任意括号。删多了只影响排查，删少了会公开用户内容。

## 影响范围

```mermaid
flowchart LR
  APP["后端各模块"] --> ORM["TypeORM 查询"] --> DB[("PostgreSQL")]
  ORM --> SCRUB["common/db-error：清理报错"] --> LOG["ERROR 日志"] --> TRI["错误分诊 redact"] --> GH["公开 Issue"]
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class SCRUB add
  class TRI chg
  class APP,ORM,DB,LOG,GH same
```

| 位置 | 改什么 | 任务 |
|------|--------|------|
| `common/db-error`（绿） | 新增：清理数据库报错；`app.setup.ts` 引入，`app.module.ts` 收窄开发环境的 TypeORM 日志 | 1 |
| 错误分诊 `redact.mjs`（黄） | 参数转储删除和扣留 | 2 |

## 风险

- 日志里看不到数据库原话：靠错误代码、约束名、语句定位，必要时在本机复现。
- TypeORM 升级后查询入口改名：测试走真实数据库，会先失败。
- 分诊规则同时用于用户反馈：反馈里写了 `parameters: [` 的，之后的内容会被删掉，原文仍在数据库。
