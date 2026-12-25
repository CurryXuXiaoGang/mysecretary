## Why

网页版还用不了插件：聊天里的插件卡片只能看，飞书笔记、每日AI新闻和自己建的插件都得回手机打开。这是分批计划的第 3 批前半（3A），先把「用插件」搬到网页；新建和修改自建插件是 3B，等新建流程（`redesign-plugin-builder`）稳定后再做。

## What Changes

- 主页顶栏和设置页增加「插件」入口。
- `/plugins`：插件列表，分「已安装」和「还没安装」。
- `/plugins/<编号>`：插件详情，安装、卸载、连接和断开第三方账号、删除自建插件。
- `/plugin/<编号>`：插件自己的页面，能点按钮、提交输入、搜索。
- 聊天里的插件卡片显示插件名、链接和「打开插件」；当天第一次打开主页显示每日卡片。
- 后端：从网页发起的授权，结束后回到网页，不再停在「返回 App」的页面。手机 App 发起的不变。

- 手机 App 修三个毛病：插件页提交后输入框不清空、空着也能提交；点下面的记录，删除确认出现在屏幕外；测试账户清空后，飞书笔记详情页没有「安装」。

不做：新建和修改自建插件（3B）、语音和充值（第 4 批）、浏览器提醒（第 5 批）、插件市场。

## Capabilities

### New Capabilities
- `web/plugins`：网页上的插件列表、详情、装卸、账号连接、插件页、聊天卡片和每日卡片。

### Modified Capabilities
- `web/chat`：带插件卡片的消息不再是只读，改按 `web/plugins` 显示。
- `web/account`：设置页增加「插件」入口。
- `plugin/page`：动作返回新页面后清空输入、回到顶部，空内容不能提交。
- `plugin/account-link`：连接还在但没安装时显示「安装」。

## Impact

- 代码：`web/` 为主；`backend/src/plugins` 的授权发起、授权回调和飞书笔记三处小改；`frontend/` 的插件页和插件详情页。
- 接口：`POST /api/plugins/:id/connection/start` 多接受一个可选字段；回调对网页发起的授权返回跳转。旧版 App 不受影响。
- 数据库：不变。合并后自动部署后端和网页，并构建 Android 安装包；手机上的修复要装新版才有。
- 规格：插件的服务端规则还在 `add-plugin-framework`、`add-feishu-notes-plugin` 等未归档的变更里，本变更对 `plugin/*` 只新增要求，不修改它们；归档要等 `add-plugin-framework` 和 `add-feishu-notes-plugin` 先归档，或者由本变更先建这两份主规格。
- 基线：`openspec/prd.md`（网页平台范围、能力地图）、`design.md`（网页布局）、`arch.md`（网页模块、授权返回）要更新，任务里包含。
