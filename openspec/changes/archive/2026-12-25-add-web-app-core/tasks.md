## 1. 后端托管网页

- [x] 1.1 先写集成测试：`/`、`/login`、`/task/1` 返回网页；`/api/no-such` 404；`/health` 不变；`/assets/x.js` 不存在时 404；网页目录缺失时应用正常启动。验证：测试先失败
- [x] 1.2 实现静态托管、缓存头和 CSP。验证：1.1 全过，`tsc --noEmit -p tsconfig.build.json` 通过

## 2. 网页骨架与账号

- [x] 2.1 建 `web/`（Vite、TypeScript、Vitest、开发代理、令牌 CSS、中英文字典）。验证：`npm run build` 通过
- [x] 2.2 接口客户端：带语言和令牌、401 刷新一次、刷新被拒才登出、网络错误不登出。验证：单元测试
- [x] 2.3 登录页。验证：对照 `mockups/login.html` 编号 1-6
- [x] 2.4 注册页和找回密码页。验证：对照 `mockups/register.html`、`mockups/forgot-password.html` 全部编号
- [x] 2.5 协议查阅、重新确认、路由守卫、时区和语言同步。验证：守卫单元测试；对照两个协议原型
- [x] 2.6 核对隐私政策和协议里只针对手机 App 的表述，列给用户决定。验证：清单写进本变更

## 3. 聊天

- [x] 3.1 SSE 读流和切帧。验证：单元测试覆盖跨包切分、心跳、错误帧、401 重发
- [x] 3.2 消息列表、任务卡片、插件卡片只读、加载更早、问候。验证：单元测试；对照 `mockups/home.html` 编号 4
- [x] 3.3 输入框（组字时 Enter 不发送、500 字、点数为零禁用）。验证：单元测试；对照编号 5

## 4. 日历与详情

- [x] 4.1 月历、当天任务、勾选、删除、页面上下文、回复后刷新。验证：单元测试；对照 `mockups/home.html` 编号 1-3
- [x] 4.2 任务详情页。验证：对照 `mockups/task.html` 全部编号
- [x] 4.3 窄屏两标签和深色。验证：在 390 与 1280 像素、浅色与深色下各看一遍

## 5. 构建与流水线

- [x] 5.1 Dockerfile 增加网页构建阶段，`.dockerignore` 放行 `web/`。验证：本地构建镜像并访问 `/`
- [x] 5.2 `changes.sh`、`ci.yml`、`ci-ok` 增加网页组。验证：先改 `deploy/tests/test_ci_changes.sh`，`deploy/tests/run.sh` 全过
- [x] 5.3 `deploy-backend.yml` 和 `backend-release.sh` 的路径加 `web/`。验证：`deploy/tests/run.sh` 全过

## 6. 文档与验收

- [x] 6.1 更新 `openspec/prd.md`、`design.md`、`arch.md`。验证：新增网页平台、布局、模块都有记录
- [x] 6.2 更新 `README.md`、`docs/architecture.md`、`docs/local-development.md`、`deploy/README.md`。验证：按本地开发步骤能跑起网页
- [x] 6.3 上线后在真实浏览器走一遍：注册、登录、聊天、勾选、删除撤销、退出。验证：逐项记录结果
  - 结果（2026-12-25）：用户用现有账号在线上走了登录、聊天建任务、勾选、详情返回、删除、撤销、退出，均正常。线上未走注册；注册只在本地真实后端验证过。
