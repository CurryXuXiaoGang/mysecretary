## Why

站长后台（curryxu.com/admin，登录服务那边同名 change）要在一页里看到各站等他处理的事。秘书这边现在只能打开审核页看，登录服务没有办法取到这两份清单。页面接口已经按约定在做，子站接口没上线时那一块显示「还没接上」。

## What Changes

- 新增只读接口 `GET /api/internal/owner/todo`：等审核的插件、有人反映问题还没清掉的插件，各最多 50 条，另给总数。
- 只认登录服务签的短时令牌（受众 `mysecretary-owner`、类型 `owner.query`），主体必须在审核人名单里；不认访问令牌、注销通知令牌和 Cookie。
- 网页和手机：没有界面改动。这只是服务器之间的接口，页面在登录服务仓库。

不做：统计部分（约定第二部分，要等新版隐私政策）；任何写操作；改审核页；新配置项、新表、新依赖。

## Capabilities

### New Capabilities
- `ops/owner-console`: 站长后台向秘书取数的接口：认什么令牌、给什么字段、不给什么。

### Modified Capabilities
- `auth/session-guard`: 公开路由清单多一个 `GET /internal/owner/todo`。

## Impact

- 后端：`plugins/market/`（新控制器、审核页查询多带两项信息）、`session/token-verifier.ts`（多一个受众常量）。
- 配置：复用 `plugin_market.reviewer_user_ids`，不改部署模板。
- 基线：`openspec/arch.md` 的模块表、公开路由红线、外部依赖表要跟着改；`prd.md`、`design.md` 不变。
