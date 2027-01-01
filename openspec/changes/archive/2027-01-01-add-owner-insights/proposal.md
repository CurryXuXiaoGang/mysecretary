## Why

curryxu.com/admin 总后台的「用户和概况」要向秘书要统计。隐私政策 V3.12 已上线，写明了管理页面能看什么（`ops/owner-console` 现在只有「要我做的」一个接口）。按三个项目共用的数据约定第二部分 2.2、2.3、2.4、2.7 做秘书这一侧。

## What Changes

- 新增三个后台取数接口，认证和 `GET /api/internal/owner/todo` 相同：
  - `GET /api/internal/owner/overview?days=7|30|90`：全体的活跃、留存、常做的事、使用时段。
  - `POST /api/internal/owner/users`：一批账号（最多 50 个）近 30 天的天数和消息数。
  - `POST /api/internal/owner/user`：一个账号近 30 天的汇总和近 7 天每一步操作（拼好的中文句子，最多 200 条）。
- 只读现有的使用记录、每日汇总和插件安装记录。关掉「使用数据统计」的账号只回 `{"usage":"off"}`。
- 认证的检查挪成一个守卫，四个接口共用。

不做：页面和权限判断（在登录服务）；新表、新事件、新配置；两端 App 和网页没有任何改动（这是服务器之间的接口，用户看不到）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `ops/owner-console`：加统计接口的要求。

## Impact

- 代码：`backend/src/owner/`（新）、`analytics.service.ts`、`owner-todo.controller.ts`、`app.module.ts`。
- 数据库：只读，无迁移。每个请求一个只读事务，单条语句最多 3 秒。
- 部署：只发后端。
- 文档：更新 `openspec/arch.md`、`openspec/prd.md`（「没有查看的页面和接口」不再成立）、`docs/architecture.md`、`docs/configuration.md`。`design.md` 不变。
