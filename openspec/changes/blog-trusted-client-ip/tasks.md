## 1. 受信客户端的解析与校验（纯逻辑）

- [x] 1.1 新增 `backend/src/auth/trusted-client-ip.ts` 里的配置解析：`auth.trusted_client_ip_keys` 不写、为 `null` 或空列表时返回空列表（功能关闭）；不是字符串列表、某项不是字符串或短于 32 个字符时抛错，错误信息只含第几项和原因、不含密钥内容。验证：`cd backend && npx vitest run src/auth/trusted-client-ip.spec.ts` 通过——用例先写、先看到失败；覆盖「不写 / null / 空列表」「单个字符串、数字、键值对」「第 N 项太短 / 不是字符串」，并断言每条报错信息都不含传入的密钥内容
- [x] 1.2 同一个文件里加解析器：`hasValidKey(req)`（请求头 `x-service-key` 与每个配置的密钥分别取 SHA-256 后用 `timingSafeEqual` 比较，不提前退出；缺失、数组、多次出现拼成的值都无效）和 `visitorTracker(req)`（密钥有效且 `x-trusted-client-ip` 是单个合法 IP 时返回 `visitor:<归并后的 IP>`，IPv6 按 /64、IPv4 映射地址按 IPv4；否则返回 `null`）。验证：同一个 spec 文件通过——用例覆盖有效 / 缺失 / 错误 / 重复头、多个密钥任一有效、只配新密钥时旧密钥无效（轮换）、`unknown` / `203.0.113.7, 10.0.0.1` / 空串 / 缺失都返回 `null`、同 /64 的两个 IPv6 得到同一个结果、`::ffff:203.0.113.7` 与 `203.0.113.7` 得到同一个结果；另有一个用例用 spy 断言配置了两个密钥、请求匹配第一个时 `timingSafeEqual` 仍被调用两次

## 2. 接入限流

- [x] 2.1 把 `auth.throttle.ts` 的静态常量 `AUTH_THROTTLE_OPTIONS` 改成函数 `buildAuthThrottleOptions()`，`AuthModule` 改用 `ThrottlerModule.forRootAsync`；此步不改变任何行为（还是一个 10 次/分钟的限流器，tracker 与库的默认一致）。验证：`cd backend && npx vitest run src/auth/auth.controller.spec.ts` 里原有的全部用例（含限流、`X-Forwarded-For`、`refresh` / `logout` 不限流、其他控制器不限流）改成用新函数后原样通过；`grep -rn AUTH_THROTTLE_OPTIONS backend/` 没有结果
- [x] 2.2 `buildAuthThrottleOptions(resolver)`：`default` 限流器的 tracker 在 `visitorTracker` 非空时用它，否则用 `normalizeIp(req.ip)`；`AuthModule` 的工厂用 `ConfigService` 里的密钥构造解析器。验证：在 `auth.controller.spec.ts` 新增用例（先写、先看到失败）通过——有效密钥下访客 A 超过 10 次后 429、访客 B 不受影响；四个接口共用一份额度；同 /64 的两个 IPv6 合并计数；`::ffff:` 映射地址与 IPv4 合并计数；没带密钥只带 `X-Trusted-Client-IP`、密钥错误、自己写 `X-Forwarded-For`、服务密钥头重复（用 `http.request` 发两行同名头）都按连接来源计数、换访客 IP 重置不了额度、响应与不带头时一样；密钥有效但访客 IP 缺失 / 不合法 / 访客 IP 头重复时回退到博客服务器自己的 IP、不是 400；访客用满额度不影响同一 IP 的直连请求，反过来也一样
- [x] 2.3 加第二个限流器 `service`（60 次/分钟，tracker 固定为 `service`，`skipIf` 在密钥无效时跳过），排在 `default` 之后；`AuthController` 里 `refresh` 和 `logout` 的 `@SkipThrottle()` 改成 `@SkipThrottle({ default: true, service: true })`。验证：新增用例（先写、先看到失败；用新建的应用实例，避免和别的用例共用计数）通过——带有效密钥、100 个不同访客各发 1 个登录，前 60 个成功、之后 429；总上限用满后没带密钥的登录仍按各自 IP 的额度正常处理；一分钟内 70 次带密钥的 `refresh` 和 `logout` 都不是 429，总上限用满后带密钥的 `refresh` 仍成功；某个访客自己超额的请求不消耗总上限；另新建 `backend/src/auth/auth.throttle.spec.ts`，断言两个限流器的名字是 `default` 和 `service`、`ttl` 都是 60000、`limit` 分别是 10 和 60（一分钟后恢复靠库的同一套机制，不在 HTTP 层等真实的一分钟）
- [x] 2.4 启动检查和不外泄：`AuthModule` 的限流工厂改为调用 `createAuthThrottleOptions(configService)`，解析配置（写错就抛错，让后端启动失败）并记一行日志「已开启，N 个密钥」或「未开启」，不含任何密钥内容。验证：在 `backend/src/auth/auth.throttle.spec.ts` 里新增用例（先写、先看到失败）通过——配置写错时工厂抛错且信息不含密钥；日志只出现开启状态和个数；另在 `auth.controller.spec.ts` 里用记录日志的 logger 跑一遍带有效密钥的成功、失败、被限流三种请求，断言所有日志都不含服务密钥和访客 IP，429 响应体也不含服务密钥

## 3. 配置模板和文档

- [ ] 3.1 `backend/config.example.yaml` 和 `deploy/secrets.example.yaml` 各加一段注释掉的 `auth.trusted_client_ip_keys` 示例，注释写明用途、至少 32 字符、`openssl rand -hex 32` 生成、不写即关闭、可以放多个用于轮换；示例值用 `YOUR_KEY` 这种短于 32 个字符的占位符（不改就取消注释会因为太短而启动失败，不会变成一个人人都知道的密钥），不放任何真实密钥。验证：`cd backend && node -e "require('js-yaml').load(require('fs').readFileSync('config.example.yaml','utf8'))"` 能解析；`grep -n trusted_client_ip_keys backend/config.example.yaml deploy/secrets.example.yaml` 两个文件都有
- [ ] 3.2 `docs/configuration.md`（第 2 节配置项表和第 5 节 `secrets.local.yaml` 表各加一行）、`docs/architecture.md` 认证接口那一行（补上受信访客 IP 通道）、`app.setup.ts` 里 `trust proxy` 的注释（「ngrok / Nginx 一跳」改成「线上是 ALB 一跳」，代码不动）、`openspec/config.yaml` 的约定里补一句「限流按客户端 IP；博客服务器带服务密钥时按访客 IP，见 auth/trusted-client-ip」。验证：`grep -n trusted_client_ip_keys docs/configuration.md` 有两处；`python3 -c "import yaml; yaml.safe_load(open('openspec/config.yaml'))"` 能解析；`git diff backend/src/app.setup.ts` 只有注释变化
- [ ] 3.3 `deploy/README.md` 新增一节「博客服务器的访客 IP 通道」：为什么需要；怎么生成密钥（不要贴进聊天或仓库）、写进哪里、`deploy/deploy.sh secrets && deploy/restart.sh`；博客侧的要求（密钥只放服务端环境变量、不用 `NEXT_PUBLIC_` 前缀；访客 IP 必须取自博客自己最外层可信代理或托管平台写入的值、不能直接转发访客自己发来的 `X-Forwarded-For`；一次只传一个 IP）；轮换（加新、博客换、删旧）和泄露后的处理；上线后验证（对一个不存在的邮箱，用同一个访客 IP 头连发 11 次登录，第 11 次是 429，换一个访客 IP 头不受影响，不带密钥仍是 10 次）；将来前面加 CloudFront 之类的代理要放行这两个头。验证：照着这一节从头读一遍，每一步的命令和键名与 3.1、3.2 以及规格一致；`grep -n "访客 IP 通道" deploy/README.md` 能看到
- [ ] 3.4 `deploy/docker/entrypoint.test.js` 新增用例：用户 YAML 里的 `auth.trusted_client_ip_keys` 经 `buildConfig` 原样进到 `config.auth` 里，且不产生任何 problems。验证：`node --test deploy/docker/` 全部通过；这个用例是对现有行为的确认，预期一次通过，如果失败，说明入口脚本会丢掉这个键，就在这一步改入口脚本，再回头修正 `design.md` D2

## 4. 整体验证

- [ ] 4.1 后端全量检查。验证：`cd backend && npm run lint` 退出码为 0 且没有新增提示；`npm test` 全部通过；`npx tsc -p tsconfig.build.json --noEmit` 退出码为 0
- [ ] 4.2 仓库里没有真实密钥。验证：`git diff main --stat` 里没有 `secrets.local.yaml` 等被忽略的文件；`git diff main | grep -nE '[0-9a-f]{64}'` 没有匹配（测试里的假密钥用有含义的字符串，不用 64 位十六进制）；`deploy/tests/run.sh` 全部通过
- [ ] 4.3 `openspec validate blog-trusted-client-ip --strict` 通过
