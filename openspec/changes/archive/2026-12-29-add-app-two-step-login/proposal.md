## Why

curryxu.com 登录服务的两步验证已上线，账号开启后登录要多带一个验证码。现在的 App 没有输入框，只能靠「把验证码接在密码后面」的过渡写法；约定（curryxu 仓库 `docs/contracts/login.md` 3.1）建议新版 App 收到 `mfaRequired` 时显示验证码输入框。

## What Changes

- App 登录返回 401 且 `mfaRequired` 为 `true` 时，登录页多出一个 6 位验证码输入框；带 `code` 重新提交。按这个字段判断，不比对提示文字。
- 验证码错、限流时显示服务端的提示；429 带 `retryAfterSeconds` 时在提示后写明还要等多久。
- 没开两步验证的账号登录流程不变。

不做：不在 App 里开启或关闭两步验证（在 curryxu.com 账号页做）；不支持在 App 里输入恢复码（主人要的是 6 位验证码框）；不改后端、网页版和 curryxu 仓库。

## Capabilities

### New Capabilities

无

### Modified Capabilities

- `auth/app-sign-in`：新增两步验证登录的要求。

## Impact

- 代码：`frontend/lib/` 的登录页、登录状态、接口调用和两份 ARB。
- 接口、数据库、依赖、后端部署：不变。合并后流水线发布新 APK。
- 基线：`openspec/design.md` 页面表里登录页的说明要改；`prd.md`、`arch.md` 不变。
