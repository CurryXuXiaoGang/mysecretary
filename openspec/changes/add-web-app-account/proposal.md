## Why

网页版第 1 批只能聊天和看日历，改昵称、作息、注销账号都得回手机。这是分批计划的第 2 批：账号相关的事在网页上做完。作者还需要在网页上用测试账户试秘书。

## What Changes

- `/settings`：顶栏点昵称进入。昵称、秘书名字、两种头像、习惯文字、时间偏好、语言、点数余额、意见反馈、关于、协议、退出、注销账号。
- 网页注册后先走两步引导：问候时间、睡眠和工作时段。
- `/feedback`、`/about` 两页。
- 消息、插件卡片、任务备注可以点按钮复制。
- 测试账户：切换、切回、清空、顶部横条，行为照手机端。

- 头像选择存到账号上，手机和网页一致；手机 App 跟着改。
- 手机关于页去掉两个没有的 `mysecretary.app` 邮箱，改为 `support@curryxu.com`。

不做：语音回复开关（第 4 批）、充值（第 4 批）、插件管理（第 3 批）、到点提醒（第 5 批）、日历权限、上传自己的图片。

## Capabilities

### New Capabilities
- `web/account`：设置页、引导、反馈、关于、注销、复制。
- `web/test-account`：网页上的测试模式。

### Modified Capabilities
- `web/access`：注册成功后先进引导页。
- `user/profile-settings`：头像选择跨设备同步；关于页邮箱。

## Impact

- 代码：`web/`、`backend/`（两个字段、一个迁移）、`frontend/`（头像同步、关于页）。头像图片从 `frontend/assets/images/avatars/` 复制一份到网页里（连同来源声明）。
- 数据库：`users` 增加两个可空列；接口只增字段，旧版 App 不受影响。
- 发布：后端和网页合并后自动部署；Android 安装包自动构建，需自己下载安装；iPhone 需用 Xcode 重装。装新版之前手机和网页的头像不同步。
- 安全：测试模式下浏览器里同时存两套登录令牌。
- 基线：`openspec/prd.md`（网页功能范围）、`design.md`（网页页面）要更新；`arch.md` 补一句令牌另存。
