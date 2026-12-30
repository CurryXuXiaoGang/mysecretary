## Why

在 curryxu.com 退出登录、改密码或注销账号后，手机 App 续期被拒、回到登录页，但之前排好的本地提醒（任务提醒、每天和每周重复的插件提醒）没有取消，还会接着响，通知里带着那个账号的任务标题和提问。重复提醒不取消就一直响下去。

## What Changes

- 手机 App：登录失效（续期被登录服务以 401 拒绝）回到登录页时，和主动退出一样，清掉已经排好的和还留在通知栏里的任务通知与插件提醒。
- 网页版：不改。网页在退出和登录过期时已经停掉提醒（`web/reminders`），没有排在系统里的东西。
- 不做：服务端推送。手机要到下一次向服务端发请求（打开 App、从后台切回来）发现登录失效时才清，在那之前已经排好的照样会响。
- 不做：区分被拒的原因。过期、改密、别处退出、封禁、注销返回同样的 401，一律清掉；重新登录后按原来的时机重新排。
- 不变：断网、超时、服务端出错导致续期没完成的，通知保留；两个开关（任务提醒、在这台手机关掉某个插件）的设置保留。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `notification/task-reminder`：清除任务通知的时机加上登录失效。
- `notification/plugin-reminder`：登录失效时也清除插件提醒。这项能力的主规格还没建立（在变更 `add-plugin-reminders` 里，未归档），这里用新增要求表达，和它互不覆盖。

## Impact

- 代码：`frontend/lib/providers/auth_provider.dart` 的 `sessionExpired()`；测试 `frontend/test/auth_logout_reminders_test.dart`。
- 文档：`docs/architecture.md` 里「退出登录时两种一起清掉」那句。
- 不改 `openspec/prd.md`、`design.md`、`arch.md`，不改后端、接口和依赖。
- 合并后发新 APK；iOS 要重新装。
