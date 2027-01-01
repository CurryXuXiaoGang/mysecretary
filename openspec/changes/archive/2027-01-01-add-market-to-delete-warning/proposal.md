## Why

插件市场上线后，作者注销账号会让他上架的插件停用，已经装了的人不能再使用，但注销确认框没有说。注销不可逆，确认前必须让人知道。

## What Changes

- 手机 App（Android 和 iPhone 同一套代码）：注销确认框在博客作者那句之后、「此操作不可逆」之前加一句主人定稿的话（中英文）。
- 网页版（电脑浏览器和手机浏览器同一套代码）：设置页注销确认框加同一句。
- 不做什么：不改注销清除逻辑（插件停用已由插件市场实现），不按是否上架过插件区分文字，不改注销流程、按钮和样式。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `user/profile-settings`: 两端注销确认框要写明插件市场里上架的插件也会停用。

## Impact

- `frontend/lib/l10n/` 的两份 ARB 和生成的 l10n 代码、手机注销确认框的测试。
- `web/src/i18n.ts` 和网页设置页测试。
- 合并后网页随后端发版上线，Android 发新 APK；iOS 需要主人自己用 Xcode 重装。
- 不改变 openspec/prd.md、design.md、arch.md。
