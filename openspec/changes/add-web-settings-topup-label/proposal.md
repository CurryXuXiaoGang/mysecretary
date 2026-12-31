## Why

主人反馈：网页设置页的点数那一行整行能点进充值页，但只有一个「›」，用户看不出可以充值、在哪里充值。手机「我的」页同一处有「充值」按钮，网页没有。

## What Changes

- 网页版（电脑浏览器、手机浏览器）：设置页点数那一行的行尾把「›」换成「充值」（英文 Top up），样式和用词照手机「我的」页；整行照旧能点进充值页。
- 手机 App（Android、iPhone）：已经有这个按钮，不改。
- 不做什么：不改充值页、其他入口和谁能充值的规则；使用统计不加事件（进充值页照旧记 `billing_viewed`，`from: settings`）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `web/account`: 设置页点数那一行要看得出能充值。

## Impact

- `web/src/pages/Settings.tsx`、`web/src/i18n.ts`、`web/src/theme.css`、`web/src/settings.test.tsx`。
- 合并后随后端发版上线。
- 不改变 openspec/prd.md、design.md、arch.md（design.md 3b 写的「设置页的余额那一行」仍是入口）。
