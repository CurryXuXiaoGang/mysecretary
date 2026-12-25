## Context

见 proposal.md。现状：后端是 NestJS 单体，接口在 `/api` 下；ALB 把整个域名转给 ECS 容器；客户端只有 Flutter App。账号、聊天（SSE）、任务、协议接口网页都能直接用。

## Goals / Non-Goals

**Goals：** 不改接口、不加 AWS 资源做出网页第 1 批；行为和手机端一致。

**Non-Goals：** 服务端渲染、离线、PWA、插件页、语音、充值、提醒；不和 Flutter 共享代码。

## Decisions

### D1 Vite + React + TypeScript 单页应用，放 `web/`
页面都要登录才能看，用不上服务端渲染，所以不用 Next.js（还要多跑一个 Node 服务）。依赖只加 `react`、`react-dom`、`react-router-dom`；状态用 React 自带能力；月历自己画；样式用原生 CSS 变量（照 `openspec/design.md` 令牌）。中英文两份字典用 TypeScript 类型约束，缺键编译失败。

### D2 网页由现有后端容器提供
`setupApp` 里增加静态托管：`/assets/*` 按文件返回（不存在就 404，长期缓存）；其余不在 `/api`、不是 `/health` 的 GET 返回 `index.html`（不缓存）。目录不存在时整段跳过，本地只跑后端不受影响。不加 npm 依赖。
放弃 S3 + CloudFront：要改 DNS 和证书，登录限流依赖的「只有 ALB 一跳」也得改。以后需要单独发布网页时再迁。

### D3 令牌放 localStorage
接口本来就用 Bearer 令牌和请求体里的刷新令牌，这样后端零改动。放弃 httpOnly Cookie：要改登录、刷新接口并加防跨站请求伪造。
代价是网页一旦被注入脚本，令牌会被拿走。缓解：网页响应带 `Content-Security-Policy`（脚本只允许同源，禁止被别的站点嵌入）；代码里不用 `dangerouslySetInnerHTML`；消息一律按纯文本渲染。
刷新令牌是无状态的，多个标签页同时刷新不会互相作废。

### D4 SSE 用 `fetch` 读流
`EventSource` 不能发 POST，也带不了请求头。用 `fetch` + `ReadableStream` 按空行切帧；返回 401 时先刷新再重发一次（鉴权在写流之前，重发不会产生重复消息）。

### D5 协议 HTML 放进沙盒 iframe
`srcdoc` + `sandbox`（不给脚本权限），对应 App 里禁用 JavaScript 的 WebView。深色时在 HTML 末尾追加一段覆盖样式。协议自带内联样式，所以 CSP 的 `style-src` 要允许内联。

### D6 接口地址用相对路径 `/api`
线上同域；本地开发由 Vite 代理到 `localhost:3000`。

## 影响范围

```mermaid
flowchart LR
  Browser["浏览器"]:::add -- HTTPS --> ALB["AWS ALB"]:::same
  App["Flutter App"]:::same --> ALB
  ALB --> Setup["app.setup 静态托管"]:::add
  ALB --> Api["auth / chat / tasks / legal / users / billing"]:::same
  Setup --> Web["web/ 打包产物"]:::add
  Docker["Dockerfile 与构建白名单"]:::chg --> Web
  CI["CI 与部署流水线"]:::chg --> Docker
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

```mermaid
sequenceDiagram
  participant B as 浏览器
  participant S as 后端
  B->>S: GET /
  rect rgba(250, 204, 21, 0.3)
  S-->>B: index.html 和脚本
  end
  B->>S: GET /api/users/me（带访问令牌）
  S-->>B: 401
  B->>S: POST /api/auth/refresh
  S-->>B: 新令牌
  B->>S: 重发原请求
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| 浏览器 / `web/` | 新增网页 | 2.x 到 4.x |
| `backend/src/app.setup.ts` 与新文件 | 静态托管和安全响应头 | 1.x |
| `backend/Dockerfile`、`.dockerignore` | 构建并带上网页 | 5.1 |
| `.github/workflows`、`deploy/ci` | 网页检查和部署触发 | 5.2、5.3 |

## 页面

都是新页面，没有改前。原型在 `mockups/`，编号见各文件。

<pre>
/login                      /  （宽屏）
+------------------         +------------------+------------------
|        [1 语言]           | [1 顶栏：名称、昵称、退出]
|   [2 标题]                +------------------+------------------
|   [3 邮箱]                | [2 月历]         | [4 消息列表]
|   [4 密码]                |                  |
|   [5 登录]                | [3 当天任务]     | [5 输入框]
|   [6 注册 / 忘记密码]     +------------------+------------------
+------------------
</pre>

| 页面 | 原型 |
|---|---|
| 登录 | `mockups/login.html` |
| 注册 | `mockups/register.html` |
| 找回密码 | `mockups/forgot-password.html` |
| 协议查阅 | `mockups/legal.html` |
| 协议确认 | `mockups/legal-reconfirm.html` |
| 主页 | `mockups/home.html` |
| 任务详情 | `mockups/task.html` |

## Risks / Trade-offs

- 改网页也要重新发布后端 → 现有部署带健康检查和自动回滚；频繁到碍事时再拆。
- 发版后旧标签页引用的旧脚本已不存在 → 本批只打一个脚本包，已打开的页面不会再去取。
- 静态回退写错会吞掉 `/api` 的 404 或健康检查 → 集成测试覆盖。
- 跳过新手引导，网页注册的用户用默认作息 → 第 2 批补上。
- 在时区不同的电脑上登录会改账号时区 → 与手机端现有行为一致。
- 删除、勾选后手机的系统日历和提醒要等 App 下次同步才更新。

## Migration Plan

合并后自动部署，不改数据库。回滚：回滚到上一个镜像即可。
