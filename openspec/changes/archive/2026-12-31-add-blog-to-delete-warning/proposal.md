## Why

博客改用秘书账号服务后，注销账号会同时删掉这个人在博客上的内容，但秘书手机和网页的注销确认框只说聊天、任务和日历数据。注销不可逆，确认前必须让人知道博客内容也会删。

## What Changes

- 手机 App（iOS 和 Android 同一套代码）：注销确认框换成主人批准的新文字（中英文），提到博客的点赞、收藏、评论，以及作者的文章和图片；文字变长后弹窗内容可以滚动。
- 网页版：设置页注销确认框换成同一段文字（中英文）；弹窗本来就限高可滚动，样式不改。
- 不做什么：不改删除逻辑（博客内容的删除在登录服务和博客一侧），不按是否博客作者区分文字，不改注销流程和按钮。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `web/account`: 注销确认框要写明博客内容的处理。
- `user/profile-settings`: 两端注销确认框要写明博客内容的处理；手机上长文字要能看全。

## Impact

- `frontend/lib/l10n/` 的两份 ARB 和生成的 l10n 代码、`frontend/lib/pages/settings/delete_account_dialog.dart` 及其测试。
- `web/src/i18n.ts`。
- 合并后网页随后端发版上线，Android 发新 APK；iOS 需要主人自己用 Xcode 重装。
- 不改变 openspec/prd.md、design.md、arch.md。
