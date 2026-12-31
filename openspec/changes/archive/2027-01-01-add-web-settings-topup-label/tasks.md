## 1. 网页设置页

- [x] 1.1 `web/src/settings.test.tsx` 先加测试：中英文下点数行的链接都带「充值 / Top up」且指向 `/billing`。验证：改代码前这条失败。
- [x] 1.2 改 `Settings.tsx`、`i18n.ts`、`theme.css`。验证：`settings.test.tsx`、`sharedtexts.test.ts`、`i18n.test.ts` 通过，类型检查通过。

## 2. 核对

- [x] 2.1 本地打开设置页，对照 design.md 的线框核对编号 1：电脑宽度和 375 宽、浅色和深色、中文和英文，点胶囊能进充值页。验证：截图存 `/tmp/pm-topup-entry/`。
- [x] 2.2 开 PR，GitHub 检查全绿、状态 CLEAN。验证：`gh pr checks`。 2027-01-01 归档时核对：#181 的检查全过，已合并。
