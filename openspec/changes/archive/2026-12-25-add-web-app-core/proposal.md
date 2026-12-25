## Why

「我的秘书」现在只有手机 App，在电脑上用不了。要做网页版，地址 `https://mysecretary.curryxu.com`，登录页 `/login`，登录后进主页 `/`。

目标是和手机端功能对齐，分五批上线，每批一个变更：

| 批次 | 内容 | 变更 |
|---|---|---|
| 1 | 登录、注册、找回密码、协议确认、聊天、日历、任务详情 | 本变更 |
| 2 | 设置、语言与深浅色、新手引导、反馈、关于、注销账号、测试账户 | `add-web-app-account` |
| 3 | 插件列表、授权、插件页和卡片、自建插件表单 | `add-web-app-plugins` |
| 4 | 语音输入与朗读、支付宝网页充值 | `add-web-app-voice-billing` |
| 5 | 浏览器到点提醒 | `add-web-app-reminders` |

第 1 批先解决「能在电脑上看日程、跟秘书说话」。插件放到第 3 批，是因为插件的几个变更还没归档，现在照着做会返工。

## What Changes

- 仓库新增 `web/`：React 单页应用。
- 现有后端除了 `/api` 和 `/health`，还提供网页文件；域名、证书、负载均衡器和数据库都不动。
- 网页支持邮箱登录、注册、找回密码、协议查阅与重新确认，和 App 用同一套账号。
- 主页是聊天和日历；宽屏左右并排，窄屏分两个标签。
- 支持任务详情、勾选完成、删除日级任务。
- 中英文跟随账号或浏览器语言，登录页可切换；深浅色跟随系统。
- CI 增加网页检查组；网页改动合并后走现有的后端部署流水线。

不做（本批）：设置页、引导页、插件、语音输入和朗读、充值、到点提醒、写入系统日历、测试账户、离线使用。服务端接口不增不改。

## Capabilities

### New Capabilities
- `web/access`：网页的地址、登录、注册、找回密码、登录状态、协议确认、语言和外观。
- `web/chat`：网页主页的聊天。
- `web/calendar`：网页主页的日历、当天任务和任务详情。

### Modified Capabilities
- `deploy/backend-pipeline`：网页相关改动合并后同样触发部署。
- `deploy/branch-protection`：PR 检查增加网页一组。

## Impact

- 代码：新增 `web/`；`backend/src` 增加静态文件托管；`backend/Dockerfile`、根 `.dockerignore`、`deploy/ci/`、`.github/workflows/`。
- 依赖：网页用 React、React Router、Vite、TypeScript、Vitest；后端不加运行时依赖。
- 风险：网页和后端一起发布，改一处网页样式也要替换一次后端任务。
- 长期成本：之后的界面功能要在 Flutter 和 React 各写一遍。
- 基线：`openspec/prd.md`（新增网页平台）、`openspec/design.md`（网页布局）、`openspec/arch.md`（新增 `web/`、静态托管）都要改，任务清单里包含。
- 协议文本不改；实现时要核对隐私政策里只针对手机 App 的表述，有不符的另行告知。
