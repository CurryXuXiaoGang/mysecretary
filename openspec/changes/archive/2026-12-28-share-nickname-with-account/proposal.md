## Why

主人 2026-12-27 决定：curryxu.com 的账号页要能改昵称，账号和秘书用同一个昵称，改一处另一处跟着变。现在秘书只在建资料时抄一次令牌里的昵称，之后两边各改各的。原则是昵称以登录服务为准，秘书存一份副本。

为什么现在做：上线顺序是秘书 → curryxu 网页 → curryxu 登录服务，秘书要第一个发。登录服务上线前，这次的新行为全部不会触发，先发是安全的。

## What Changes

- 秘书记下昵称的修改次数（`users.nickname_rev`），建资料时取令牌里的值。
- 访问令牌带来更高的修改次数时（接口和语音握手都算），秘书把昵称换成令牌里的。旧令牌一律忽略。
- 在秘书里改昵称时，先让登录服务改，成功了才存本地；失败则这次请求什么都不改。
- 上线前两边昵称不一样的用户，在登录服务上线后第一次访问秘书时对齐，以秘书的为准。
- 测试账户改昵称只改本地，不向登录服务发任何请求。

不做：

- 网页和 App 的界面、接口的请求和响应形状都不改，旧版 App 不用更新。
- 不做批量对齐任务（秘书没有用户的令牌，做不了）。
- 不同步秘书名字、头像等别的资料。
- 不加推送或登录服务到秘书的昵称通知；手机 App 最多晚约 15 分钟、并在切回前台或重开后看到账号页改的昵称。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `auth/local-profile`：已经存在的资料，昵称在令牌带来更高的修改次数时更新；新增首次对齐。
- `user/profile-settings`：保存昵称要先经过登录服务。

## Impact

- 代码：`backend/src/session/`（会话解析、调登录服务）、`backend/src/common/guards/`、`backend/src/users/`、`backend/src/i18n/messages.ts`。`web/`、`frontend/` 不改。
- 数据库：迁移 `backend/migrations/2026-12-29-nickname-rev.sql`，只加一列，由流水线执行。
- 外部依赖：秘书服务端新增一个对登录服务的出站调用 `POST /api/auth/nickname/sync`（该接口尚未上线）。不需要新密钥、新配置项，也不改 `deploy/cfn/`。
- 基线：`openspec/prd.md`（「怎么开始」里昵称的说法）和 `openspec/arch.md`（系统总览、`session` 模块职责、外部依赖）要改，`openspec/design.md` 不改。
- 上线和退回：秘书第一个上线；退回时先退登录服务，登录服务没退时不单独退秘书。
