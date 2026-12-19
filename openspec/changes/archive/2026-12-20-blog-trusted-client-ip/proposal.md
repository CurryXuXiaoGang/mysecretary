## Why

curryxu 博客不再自建账号，改用「我的秘书」的账号服务：博客的站点服务器（Next.js，只在服务端调用）会代每个访客调用 `https://mysecretary.curryxu.com/api` 的登录、注册、发验证码、重置密码接口。

这些接口按客户端 IP 限流，每个 IP 每分钟 10 次，四个接口共用。后端只信任前面一跳（ALB）写下的 `X-Forwarded-For`，所以博客的所有访客在限流器眼里都是博客服务器的同一个 IP：整个博客每分钟一共只能登录、注册、发码 10 次，第 11 个访客就会收到 429。

现在做，是因为博客改用秘书账号服务的决定已经定下（2026-12-19），不解决这一点博客就用不起来。

## What Changes

- 给受信的博客服务器一条专用通道：请求带上服务密钥（`X-Service-Key`）和访客 IP（`X-Trusted-Client-IP`）两个头，且密钥有效时，登录、注册、发码、重置密码接口的限流按访客 IP 计数，而不是按博客服务器的 IP。
- 没带头、密钥缺失或不对的请求，行为和今天完全一样：两个头被忽略，不返回 401，也不透露有这个功能。普通客户端无法借此伪造 IP。
- 密钥通过配置项 `auth.trusted_client_ip_keys`（字符串列表）提供，写在 `deploy/secrets.local.yaml`，经 Secrets Manager 的 `mysecretary/app-config` 注入，和 DeepSeek key 同一种方式；不配置或为空时功能关闭。支持同时配置多个密钥，用于轮换。
- 每个访客 IP 沿用每分钟 10 次，四个接口共用一份；IPv6 按 /64 归并。另给这条通道加一个总上限：所有带有效密钥的请求合计每分钟 60 次，防止密钥泄露后被拿来无限刷接口（尤其是刷验证码邮件消耗 SES 额度）。
- 访客 IP 只用于限流：不写入任何日志，不用于其他逻辑；服务密钥不出现在日志、响应和错误信息里。
- 配置写错（不是字符串列表，或密钥太短）时后端启动失败，只报第几项和原因，不带密钥值。
- 同步更新配置模板和文档。

不做的事：

- 不改 `trust proxy`，也不用「多加一跳 `X-Forwarded-For`」：那会对所有客户端生效，普通客户端往前面塞一个假 IP 就能伪造。
- 不做按 IP 白名单或 HMAC 签名；也不给密钥加过期时间。
- 不改限流的存储方式：仍是进程内存，每个任务各算各的。
- 不给 `refresh`、`logout`、`/users/me`、`/legal/*` 加限流：它们今天就不限流，这次也不加。
- 不改 CloudFormation、IAM、容器入口脚本和 ALB 配置：新配置项随 `APP_CONFIG_YAML` 原样带进 `config.yaml`。
- 不改 App 端；博客自己的代码不在本仓库，博客侧带头、取访客 IP 的做法只写在运维文档里。
- 不在本次创建或修改任何 AWS 资源，也不写入任何真实密钥。

## Capabilities

### New Capabilities

- `auth/trusted-client-ip`: 受信的服务端调用方（博客服务器）如何用服务密钥传递访客真实 IP，限流如何按它计数、总上限、密钥缺失或错误时的行为，以及配置和轮换。

### Modified Capabilities

（无。`auth/password-login` 里「每个客户端 IP 每分钟最多 10 个请求」的条款不变：带有效密钥时，访客的 IP 就是这个「客户端 IP」。）

## Impact

- 后端 `backend/src/auth/`：`auth.throttle.ts` 由静态常量改成读配置的工厂并增加第二个限流器；新增受信客户端 IP 的解析与校验；`auth.module.ts`、`auth.controller.ts`（`refresh`、`logout` 继续免限流）；对应单元测试和 `auth.controller.spec.ts` 里的集成测试。
- 配置与文档：`backend/config.example.yaml`、`deploy/secrets.example.yaml`、`docs/configuration.md`、`docs/architecture.md`（认证接口一行）、`deploy/README.md`（密钥生成、轮换、验证）。
- 数据库、前端、CloudFormation、容器入口脚本都不动。
- 合并后后端会自动发布，但功能保持关闭，直到主人生成密钥、写进 `deploy/secrets.local.yaml` 并运行 `deploy/deploy.sh secrets && deploy/restart.sh`，博客服务器带上同一个密钥后才生效。
