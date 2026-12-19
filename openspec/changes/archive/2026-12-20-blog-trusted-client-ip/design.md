## Context

动机和范围见 `proposal.md`，要满足的行为见 `specs/auth/trusted-client-ip/spec.md`。这里只写做法，以及为什么这样做。

已核实的现状：

- 线上链路是 Route 53 → ALB → Fargate 任务，没有 CloudFront、nginx 或 WAF。任务的安全组只放行 ALB 的安全组，任务不可能绕过 ALB 被直连。ALB 没有设置 `routing.http.xff_header_processing.mode`，用的是默认的「追加」：它把连接它的那一方的 IP 追加在 `X-Forwarded-For` 最右边，其他请求头原样透传。
- `app.setup.ts` 设了 `trust proxy 1`：Express 把最右边那个（ALB 追加的）当作 `req.ip`，客户端自己写在 `X-Forwarded-For` 里的内容只会出现在左边，改不了它。所以今天的限流不能被伪造，但博客服务器的所有访客都是同一个 `req.ip`。
- 限流只挂在 `AuthController` 上（`@UseGuards(ThrottlerGuard)`），模块级配置是 `AUTH_THROTTLE_OPTIONS`：一个限流器，每分钟 10 次，计数键是 `auth:<限流器名>:<tracker>`，不含路由，所以四个接口共用额度。`refresh` 和 `logout` 带 `@SkipThrottle()`，`/users/me`、`/legal/*` 根本没有这个守卫。
- `@nestjs/throttler` 装的是 6.8.0：每个限流器可以有自己的 `getTracker` 和 `skipIf`；默认 tracker 是 `normalizeIp(req.ip)`，IPv6 默认按 /64 归并；`normalizeIp` 从包里导出，不会校验输入（`garbage` 原样返回）；`@SkipThrottle()` 不带参数时只跳过名为 `default` 的限流器；限流器按数组顺序逐个检查，前一个超额就直接 429，后面的不会被计数。
- 个人配置是 Secrets Manager 里 `mysecretary/app-config` 这一份 YAML（来自 `deploy/secrets.local.yaml`），容器启动时注入为 `APP_CONFIG_YAML`，`entrypoint.js` 把它展开进 `config.yaml`，不认识的键原样保留；后端用 `ConfigService` 读 `config.yaml`。改完用 `deploy/deploy.sh secrets && deploy/restart.sh` 生效；`restart.sh` 在新任务起不来时自动回滚，旧任务继续服务。
- 应用里除了限流，没有任何地方读客户端 IP；应用日志不记请求头；ALB 访问日志不含请求头。

## Goals / Non-Goals

**Goals:**

- 带有效密钥时按访客 IP 限流；没带有效密钥时，每一个请求的处理结果都和今天一样。
- 只改限流这一处，不引入第二套「客户端 IP」的概念。
- 密钥泄露时的损失有明确上限，轮换不需要停机。

**Non-Goals:**

- 不改限流的存储方式，不引入 Redis。
- 不解决博客侧怎么取访客 IP：博客代码不在本仓库，只在运维文档里写清要求。
- 不为其他将来的受信调用方设计通用的服务鉴权，现在只有一个调用方。

## Decisions

### D1：用两个专用请求头，不动 `trust proxy`

博客服务器带 `X-Service-Key`（共享密钥）和 `X-Trusted-Client-IP`（访客 IP）。只有限流用它们；`req.ip`、`trust proxy 1`、其他所有逻辑都不变。

放弃的方案：

- **把 `trust proxy` 改成 2，让博客多追加一跳 `X-Forwarded-For`**：`trust proxy` 对所有请求生效，普通客户端在 `X-Forwarded-For` 前面塞一个假 IP，`req.ip` 就变成假 IP，任何人都能伪造；还依赖代理层数，将来前面加一层 CloudFront 就会悄悄取错位置。
- **只信任博客服务器的出口 IP（白名单），再取 `X-Forwarded-For` 的倒数第二个**：不需要密钥，但博客托管在哪里、出口 IP 是否固定都不确定（Serverless 平台的出口 IP 经常变），一旦变了就静默退化；而且依赖代理层数。
- **博客用 HMAC 对「访客 IP + 时间戳」签名**：能防请求头被截获后重放，但链路是 HTTPS，截获不成立；密钥泄露时它和共享密钥一样失守。多出的签名、时钟校准都没有对应的风险收益。

### D2：配置键放在现有的 Secrets Manager YAML 里，不新建密钥、不加环境变量

配置键 `auth.trusted_client_ip_keys`，字符串列表，写进 `deploy/secrets.local.yaml`。`entrypoint.js` 对不认识的键原样保留，所以不需要改 CloudFormation、IAM 或入口脚本；`config.example.yaml` 和本地开发用同一个键。

放弃的方案：单独建一个 Secrets Manager 密钥再用 ECS 的 `Secrets` 注入成环境变量（像 `JWT_SECRET` 那样），或放进 SSM Parameter Store。要改 `app.yaml`、执行角色的权限，还要发一次基础设施变更，换来的只是「独立轮换」，而轮换在 YAML 列表里同样做得到。SSM 在这个项目里一处都没用过，不引入第二套密钥存储。

列表而不是单个字符串：轮换时新旧两个密钥要同时有效，博客换完再删旧的，不会出现博客登录中断的空窗。密钥不起名字：只有一个调用方，总上限也是所有密钥共享一个，起名字只增加配置面。

### D3：两个命名限流器，而不是写一个自定义守卫

`default`（10 次/分钟）的 tracker：密钥有效且访客 IP 合法时是 `visitor:<归并后的访客 IP>`，否则是 `normalizeIp(req.ip)`，即和包的默认实现完全一样。`service`（60 次/分钟）的 tracker 固定为 `service`，用 `skipIf` 让它只在密钥有效时生效。`default` 排在前面：某个访客自己超额时直接 429，不消耗共享的总上限，一个吵闹的访客吃不掉别人的额度。

`@SkipThrottle()` 只跳过 `default`，所以 `refresh` 和 `logout` 要改成 `@SkipThrottle({ default: true, service: true })`，否则带密钥的刷新会被计入总上限，违反规格。`AUTH_THROTTLE_OPTIONS` 是静态常量，不能读配置，改成函数 `buildAuthThrottleOptions(resolver)`，由 `ThrottlerModule.forRootAsync` 用 `ConfigService` 里的密钥构造；现有集成测试同步改成用它。

放弃的方案：写一个继承 `ThrottlerGuard` 的守卫自己判断。要重写计数、响应头和 429 的逻辑，等于把库里已有的东西再写一遍，而库已经支持按限流器指定 tracker 和跳过条件。

### D4：密钥校验和访客 IP 校验

- 密钥：配置里的每个密钥先算 SHA-256 摘要；请求头里的值也算 SHA-256，与每一个摘要用 `crypto.timingSafeEqual` 比较，不提前退出。两边都是固定 32 字节，长度不同也不会抛错，也不会因为长度或前缀匹配的长短泄露信息。请求头不是单个字符串（缺失、数组）一律当作无效。`X-Service-Key` 出现多次时，Node 会把值用 `, ` 拼成一个字符串，自然匹配不上任何密钥，也就是规格要求的「按没带有效密钥处理」；`X-Trusted-Client-IP` 出现多次时同样被拼成 `a, b`，`net.isIP` 判为不合法，走 D5 的回退。
- 访客 IP：先用 `net.isIP` 判断是不是合法的单个 IP（`unknown`、`a, b`、空串都是 0），再用包导出的 `normalizeIp` 归并（IPv6 → /64，IPv4 映射地址 → IPv4）。合法性必须自己先判：`normalizeIp` 对垃圾输入原样返回。
- 不做私网地址过滤：博客前面的代理可能给出任何地址，过滤了也分不出对错；传错的后果只是那个桶更挤，见风险一。

### D5：访客 IP 不合法时回退，不返回 400

密钥有效但 IP 头缺失或不合法，回退成按连接来源 IP（博客服务器自己的 IP）计数，仍计入总上限。回退最差也只是退化成今天的行为；返回 400 会让博客侧一个取 IP 的 bug 直接把所有访客的登录打挂。代价是这个 bug 不会自己暴露，靠运维文档里的上线后验证步骤发现（见风险一）。

### D6：访客 IP 的计数键加 `visitor:` 前缀

带密钥通道的访客桶和直连桶（包括 App）分开记账。密钥一旦泄露，攻击者能声称任意 IP；有前缀时，他最多烧掉 `visitor:*` 这些桶，烧不到同一个 IP 上 App 用户的额度。IP 地址的文本里不会出现 `visitor:`（含 v、i、s、t、o、r，不是十六进制），两类键不会撞。

### D7：总上限固定为 60 次/分钟，写在代码里，所有密钥共享一个桶

博客目前的流量远低于这个数（生产只有 1 个活跃用户）；泄露后攻击者最多每分钟 60 次，不是无限。共享一个桶，所以轮换期间新旧两个密钥同时有效也不会让上限翻倍。不做成配置项：多一个要写文档的开关，改它的频率很低；真需要调，发版是一条命令。

### D8：配置写错时后端启动失败，不静默关闭

沿用支付宝配置的做法。静默关闭的后果是博客的限流悄悄退化回「全站每分钟 10 次」，没人会发现；而启动失败配合 `restart.sh` 的自动回滚，旧任务继续服务，错误会在运维当场暴露。报错只写第几项、什么原因，不含值（错误日志会被分诊 Lambda 开成公开仓库的 Issue）。「不写」和「空列表」是正常的关闭状态，不报错。

校验在构造限流选项的地方做，也就是后端启动时就会执行；同时启动时记一行日志，只写「已开启，N 个密钥」或「未开启」，不含任何密钥内容，方便运维重启后确认配置是否生效（键名写错时它会显示「未开启」）。

### D9：访客 IP 只用于限流

不写日志，不进错误信息，不传给任何其他逻辑。需要时再单独提需求。

## 与已有文档的不一致

- `app.setup.ts` 里 `trust proxy` 的注释写的是「经过 ngrok / Nginx 一跳」，线上其实是 ALB 一跳；`2026-12-01-email-password-login` 的 design D6 也这么写。结论（`trust proxy 1`）不变，本次顺手把代码注释改成 ALB 的说法；归档的旧设计不改。
- `docs/architecture.md` 认证接口那一行只写了「每 IP 每分钟 10 次」，要补上博客服务器的访客 IP 通道。
- `auth/password-login` 规格里「每个客户端 IP」不改：带有效密钥时访客的 IP 就是客户端 IP。

## Risks / Trade-offs

- **博客侧传错 IP（传了内网地址、代理的地址，或根本没传）** → 所有访客落进同一个桶，最坏退化成今天的样子（每分钟 10 次），不会更糟，但不会有报错。缓解：`deploy/README.md` 的上线后验证步骤，用不同的访客 IP 头连发请求，确认互不影响；总上限仍在，防止它变成放大器。
- **密钥泄露** → 攻击者能在博客通道里声称任意访客 IP、绕过按 IP 的 10 次限制，但每分钟总共只有 60 次；他还能挤占博客访客的额度，使博客登录暂时不可用，但碰不到 App 的额度（D6）；账号锁定（连续 5 次失败锁 15 分钟）不受影响。缓解：`deploy/README.md` 写明泄露后的处理：生成新密钥、加进列表、博客换上、删掉旧的、`secrets` 加 `restart`。
- **总上限 60 次/分钟对博客偶发的高峰太低** → 返回 429，博客访客看到「请求过于频繁」。缓解：生产流量远低于它；真需要调就改常量发版。
- **限流计数在进程内存里，每个任务各算各的** → 滚动发布时短暂有两个任务，额度最多翻倍。这是已有的限制（见 `2026-12-01-email-password-login` 的 design），本次不新增。
- **将来前面加了 CloudFront 之类的代理** → 要确认它放行这两个自定义头，否则会静默回退。`deploy/README.md` 里记一句。
- **同一个 /64 里的多个真实用户共用额度** → 和今天对 App 用户的处理一致（库的默认行为），接受。
- **配置写错导致启动失败** → `restart.sh` 会自动回滚，旧任务继续服务；之后任何一次发版都会因为同一个错误起不来，要先修好 `secrets.local.yaml`。

## Migration Plan

1. 合并后 GitHub Actions 自动发布后端；没有配置密钥，功能关闭，所有行为不变。旧版本后端会忽略 `auth.trusted_client_ip_keys`，所以先写配置还是先发版都可以。
2. 主人生成密钥、写进 `deploy/secrets.local.yaml`，运行 `deploy/deploy.sh secrets && deploy/restart.sh`；同一个密钥放进博客服务器的运行时环境变量；博客侧开始带两个头。
3. 按 `deploy/README.md` 里的验证步骤确认。
4. 回滚：从 `secrets.local.yaml` 删掉这个键（或整行清空），上传并重启，功能就关闭；或者回退这次合并。不涉及数据库和基础设施，没有数据需要回滚。

## Open Questions

- 博客托管在哪里（决定它怎么拿到可信的访客 IP：Vercel、Cloudflare、nginx 写法各不同）。这是博客仓库里的事，不影响本仓库的规格、做法和任务；`deploy/README.md` 只写要求，不写具体平台的写法。
