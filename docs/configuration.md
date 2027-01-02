# 配置速查

要建哪些文件、每个文件填什么、哪些命令会用到它们。三种场景互相独立：

| 场景 | 要建的文件 | 步骤文档 |
|---|---|---|
| 只装 APK 试用 | 无 | [README](../README.md) |
| 本机开发 | `backend/config.yaml` | [本地开发](local-development.md) |
| 自己打 APK | `frontend/android/key.properties` + 构建参数 | [本地开发](local-development.md) 第 4 节 |
| 部署到 AWS | `deploy/deploy.local.env`、`deploy/secrets.local.yaml` | [AWS 部署](aws-deployment.md) |

下表里的文件都已被 `.gitignore` 忽略，不会进仓库，仓库里只有它们的模板。

## 1. 文件总表

| 文件 | 怎么来 | 谁读它 | 什么时候需要 |
|---|---|---|---|
| `backend/config.yaml` | `cp backend/config.example.yaml backend/config.yaml` | 后端启动时读（从当前工作目录找，所以要在 `backend/` 下启动） | 本机开发 |
| `frontend/android/key.properties` | 手写，内容见下 | Gradle 打正式包时读 | `flutter build apk --release` |
| 你的密钥库 `.jks` | `keytool -genkey ...` | 由 `key.properties` 指向 | 同上，务必备份 |
| `deploy/deploy.local.env` | `cp deploy/deploy.example.env deploy/deploy.local.env` | 所有 `deploy/*.sh` | 部署到 AWS |
| `deploy/secrets.local.yaml` | `cp deploy/secrets.example.yaml deploy/secrets.local.yaml` | `deploy/secrets.sh`（上传到 Secrets Manager） | 部署到 AWS |
| `deploy/github-issue-token.local` | 手写，里面只有一个 GitHub 细粒度令牌 | `deploy/ops.sh`（上传到 Secrets Manager 的独立密钥） | 可选：错误分诊 |
| 云端的 `/app/config.yaml` | **不用手写**：容器启动时由 `deploy/docker/entrypoint.js` 拼出 | 后端 | 云端自动 |

## 2. `backend/config.yaml`

「本地」指本机开发，「云端」指 AWS。云端不读你本地这份文件，而是由 `secrets.local.yaml` 加部署注入的值拼成，表里标「云端固定」的项写了也会被覆盖。

| 配置项 | 本地 | 云端 | 说明 |
|---|---|---|---|
| `app.port` | 3000 | 3000 | 监听端口 |
| `app.env` | `development` | 固定 `production` | `development` 时自动建表改表并打印 SQL；`production` 时不自动改表 |
| `app.mode` | `dev_test` | 固定 `production` | `dev_test`：充值直接到账、不联系支付宝、`production`：走真实支付宝，必须配 `alipay`，邮件必须是 `ses`。**不写时按 `production` 处理** |
| `app.public_url` | `http://localhost:5173` | 部署注入 | 秘书自己的地址，校验网页写请求和语音握手的 `Origin`，网页安全头里的语音地址也从它得出；没配拒绝启动 |
| `auth.login_url` | `http://localhost:5174` | 部署注入，默认 `https://curryxu.com` | 登录服务地址：令牌签发方、公钥地址、网页能连接的来源都从它得出 |
| `database.url` | `postgresql://用户:密码@localhost:5432/mysecretary` | 部署拼出 | |
| `llm.provider` | `deepseek` 或 `claude` | 固定 `deepseek` | |
| `deepseek.api_key` | **必填**（选 deepseek 时） | 来自 `secrets.local.yaml` | 还是占位符 `YOUR_DEEPSEEK_API_KEY` 时后端启动失败 |
| `deepseek.base_url`、`deepseek.model` | 默认 `https://api.deepseek.com/v1`、`deepseek-chat` | 同左 | 可改成其他 OpenAI 兼容接口或 `deepseek-reasoner` |
| `claude.api_key` | **必填**（选 claude 时） | 不支持 | 占位符时启动失败 |
| `claude.base_url`、`claude.model` | 空（官方地址）、`claude-sonnet-4-6` | | 可走 Anthropic 兼容代理 |
| `tavily.api_key` | 可选，空或占位符 = 不开启联网搜索 | 来自 `secrets.local.yaml`，不写就是关闭 | 获取：https://app.tavily.com ，每月 1000 次免费；没配置时后端照常启动，只是不提供 `web_search` |
| `search.points.quick`、`search.points.deep` | `15`、`30` | 同左 | 每次成功联网搜索额外扣的点数；不是正整数时用默认值；推导见 `openspec/changes/add-web-search/design.md` |
| `aws_transcribe.region`、`aws_transcribe.languages`、`aws_transcribe.preferred_language`、`aws_transcribe.partial_results_stability` | 可不写 | 可不写 | 语音输入的流式识别。区域默认 `ap-southeast-1`；`languages` 默认 `zh-CN,en-US`（逗号分隔或 YAML 列表），两种以上时 AWS 逐段判断说的是哪种、中英混说也能转写，只写一种就固定用它；`preferred_language` 默认 `zh-CN`，要在 `languages` 里；稳定化可选 `low`/`medium`/`high`/`off`，默认 `medium`。凭证走 AWS 默认凭证链，需要 `transcribe:StartStreamTranscription` 权限 |
| `alipay.app_id`、`app_private_key`、`alipay_public_key`、`seller_id`、`notify_url` | `dev_test` 下不用 | **五项必填** | 获取方法见 [AWS 部署](aws-deployment.md) 第 2 步；缺一项后端拒绝启动并点名缺哪项 |
| `alipay.gateway` | 不写 | 不写 | 不写 = 正式环境；沙箱联调写 `https://openapi-sandbox.dl.alipaydev.com/gateway.do` |
| `alipay.web.app_id`、`app_private_key`、`alipay_public_key` | 不写 | 和支付宝签好网页收款以后填 | 网页充值用的另一个支付宝应用，商家号、网关、通知地址和手机共用。整组不写 = 网页充值还没开通；只写一部分后端拒绝启动并点名缺哪项。步骤见 [`deploy/README.md`](../deploy/README.md) 的「开通网页充值」 |
| `batch_compute.window_start_hour`、`window_end_hour` | 默认 2、5 | 默认 2、5 | 聊天暂停的窗口（小时，含起不含止）；两个值相同等于关掉它 |
| `feedback.sync_function` | 空（反馈只存库） | 部署自动注入 `mysecretary-error-triage` | 用户反馈同步调用的分诊 Lambda 名；留空则只存库、不同步。云端不要写进 `secrets.local.yaml`：由 `app.yaml` 的 `FEEDBACK_SYNC_FUNCTION` 注入，权限和名字在同一个栈里一起生效 |
| `ai_news.source` | `local` | `s3` | `s3` 读 ai-daily 桶，`local` 读本机目录（可指向 ai-daily 仓库的 `news-data/` 目录） |
| `ai_news.s3_bucket` | 不填 | **必填**（`source: s3` 时） | ai-daily 桶名；留空时插件报"新闻来源未配置"，后端正常启动，其他功能不受影响 |
| `ai_news.s3_region` | `ap-southeast-1` | `ap-southeast-1` | ai-daily 桶所在区域 |
| `ai_news.s3_prefix` | `news-data/` | `news-data/` | 桶内对象前缀 |
| `ai_news.local_dir` | 不填 | 不填 | `source: local` 时须填写本机目录的绝对路径 |
| `ai_news.min_score` | `70` | `70` | 候选新闻的最低评分（0–100） |
| `ai_news.count` | `5` | `5` | 每人每天生成并返回的新闻条数 |
| `analytics.subject_key` | 可选，不配 = 不记使用统计 | 来自 `secrets.local.yaml`，不写就是不记 | 把用户编号换成摘要用的密钥，至少 32 个字符，用 `openssl rand -hex 32` 生成；配上并重启后就开始记录。不要清空或更换：旧事件要靠它才删得掉，见 `config.example.yaml` |
| `review_categories.enabled` | 不写 = 关 | 同左 | 复盘的「时间花在哪」和 AI 归类；只有布尔 `true` 才开。打开后任务和目标的标题会发给模型，隐私政策写到这一项之前别开 |
| `analytics.enabled` | `true` | `true` | 写成 `false` 就停止记录，密钥留着 |
| `apple_iap.*` | 用不到 | 用不到 | 苹果内购保留了代码，目前未开放 |
| `redis.url` | 用不到 | 用不到 | 历史遗留，代码不读它，可以不装 Redis |
| `batch_compute.cron_start` | 不生效 | 不生效 | 夜间排期的时间目前写死在代码里（每天 02:00），改它没有用 |

## 3. 前端：构建参数与签名

**`--dart-define`**（`flutter run` 和 `flutter build` 都能带）：

| 参数 | 默认 | 说明 |
|---|---|---|
| `LOGIN_URL` | `https://curryxu.com` | 登录服务地址（账号、令牌、协议）；本机联调用 `http://localhost:5174`。网页对应的构建变量是 `VITE_LOGIN_URL` |
| `API_BASE_URL` | `https://mysecretary.curryxu.com/api` | 后端地址，**含 `/api` 前缀**。连本机、连你自己的云端都用它 |
| `ALIPAY_SANDBOX` | `false` | 设为 `true` 时支付 SDK 连支付宝沙箱；正式包绝不能加 |

**`frontend/android/key.properties`**（打正式 APK 必需，没有它构建出的 APK 没有签名，装不上）：

```properties
storeFile=/绝对路径/你的密钥库.jks
storePassword=……
keyAlias=……
keyPassword=……
```

## 4. `deploy/deploy.local.env`

被每个部署脚本 `source`。

| 变量 | 默认 | 说明 |
|---|---|---|
| `BUDGET_EMAIL` | 空 | SES 生产权限申请的联系邮箱 |
| `SES_SANDBOX_RECIPIENTS` | 空 | SES 还在沙盒时能收到验证码的邮箱，逗号分隔；每个都要点 AWS 发来的确认链接 |
| `DOMAIN_NAME` | `mysecretary.curryxu.com`（作者的） | **改成你的**。后端地址 |
| `HOSTED_ZONE_NAME` | `curryxu.com`（作者的） | **改成你的**。Route 53 里的托管区域名；同时是 SES 发信身份 |
| `SES_WEBSITE_URL` | 作者的主页 | **改成你的**。SES 生产权限申请里填的网站 |
| `EXPECTED_ACCOUNT_ID` | 空 | 非空时，凭证不属于这个账号就拒绝运行 |
| `SECRETS_FILE` | `deploy/secrets.local.yaml` | 个人配置文件路径 |
| `DB_SSLMODE` | `verify-full` | 连 RDS 的 TLS 校验强度，真连不上才改成 `no-verify` |
| `ISSUE_REPO` | `CurryXuXiaoGang/mysecretary`（作者的） | 错误分诊开 Issue 的仓库（`owner/repo`）。目标是公开仓库时，必须同时设 `ALLOW_PUBLIC_ISSUE_REPO=true`，否则拒绝开 Issue。可选功能 |
| `ALLOW_PUBLIC_ISSUE_REPO` | `false` | 确认允许把 Issue 写进公开仓库（Issue 公开，谁都看得到）。私有仓库不受影响；查不到仓库可见性时无论如何都拒绝 |
| `GITHUB_TOKEN_FILE` | `deploy/github-issue-token.local` | 只含 GitHub 令牌的本地文件（只授权 Issue 仓库的 Issues 读写），被 git 跟踪时脚本拒绝运行 |
| `TRIAGE_ENABLED` | `true` | `false` 时不创建日志订阅，分诊停止；函数、表和已有记录保留 |
| `TRIAGE_DAILY_LIMIT` | 10 | 每天（北京时间）最多新开多少个 Issue，超过后不再新开并发告警邮件 |
| `FEEDBACK_DAILY_LIMIT` | 30 | 用户反馈每天（北京时间）最多新开多少个 Issue，和 `TRIAGE_DAILY_LIMIT` 分开计数。**0 表示暂停开反馈 Issue**：反馈仍存库、留在待同步，会触发额度告警邮件，改回正数再部署后自动补开。可选功能 |
| `PROJECT_NAME` | `mysecretary` | 所有资源的名字前缀，一般不用改 |
| `AWS_REGION` | `ap-southeast-1` | 固定，设成别的脚本会拒绝 |

## 5. `deploy/secrets.local.yaml`

整个文件原样上传到 Secrets Manager 的 `mysecretary/app-config`，容器启动时读出来和部署注入的值合并。

| 键 | 必填 | 说明 |
|---|---|---|
| `deepseek.api_key` | 是 | 云端固定用 DeepSeek |
| `deepseek.model`、`deepseek.base_url` | 否 | 默认 `deepseek-chat` |
| `tavily.api_key` | 否 | 联网搜索的密钥；不写 = 不开启。开启前先在 Tavily 后台设用量上限和告警 |
| `search.points.quick`、`search.points.deep` | 否 | 每次联网搜索额外扣的点数，默认 15 / 30 |
| `alipay.app_id`、`app_private_key`、`alipay_public_key`、`seller_id`、`notify_url` | 是，五项 | `app_id` 和 `seller_id` 是 16 位数字，要加引号；`notify_url` 固定是 `https://你的域名/api/billing/alipay/notify` |
| `alipay.gateway` | 否 | 沙箱才写 |
| `alipay.web.app_id`、`app_private_key`、`alipay_public_key` | 否 | 网页充值用，要写就三项都写；`app_id` 不能和上面的一样 |
| `feishu.app_id` | 否 | 企业自建应用的 App ID（`cli_` 开头），只给以前连上的老连接续期用 |
| `feishu.app_secret` | 否（和 `app_id` 一起） | 飞书开放平台企业自建应用的 App Secret；**不能出现在日志、接口返回或 Git 历史里** |
| `feishu.base_url` | 否（默认 `https://open.feishu.cn`） | 飞书 API 基础地址；仅在自建私有化部署或测试环境时覆盖 |
| `feishu.accounts_url` | 否（默认 `https://accounts.feishu.cn`） | 飞书账号接口地址；只在对着假飞书走查时改 |
| `feishu.scopes` | 否（默认 `offline_access bitable:app`） | 授权时申请的权限，空格分隔；以飞书控制台「权限管理」里显示的权限名为准 |
| `plugins.oauth_redirect_url` | 老连接重新授权时用 | OAuth 回调地址，固定为 `https://你的域名/api/plugins/oauth/callback`；与飞书控制台「安全设置 → 重定向 URL」保持一致 |
| `plugins.token_keys` | 飞书笔记启用时必填 | YAML map，键为版本号（字符串），值为 Base64 编码的 32 字节对称密钥，用 `openssl rand -base64 32` 生成；示例：`{ "1": "BASE64_32_BYTES" }` |
| `plugins.token_key_current` | 飞书笔记启用时必填 | 当前加密使用的版本号，必须是 `token_keys` 中的某个键；新密钥上线时先加到 `token_keys` 再改这里 |
| `feishu_notes.allowed_user_ids` | 否（空列表 = 对所有人不可用） | 允许使用飞书笔记的用户编号列表（整数或字符串均可）；`"*"` 对所有人开放 |
| `youdao_notes.enabled` | 否（不写 = 开） | 有道云笔记的总开关，开着就对所有账户开放；写 `true` 以外的任何值都算关。要配了 `plugins.token_keys` 才生效。用户的有道 API Key 在插件页自己填，不进配置 |
| `yinxiang_notes.allowed_user_ids` | 否（空列表或不写 = 对所有人不可用） | 允许使用印象笔记（只支持国内版）的用户编号列表，名单里写 `"*"` 就对所有人开放；要配了 `plugins.token_keys` 才生效。用户的 Skill Token 在插件页自己填，不进配置 |
| `test_account.owner_user_ids` | 否（空列表或不写 = 功能关闭） | 能切换到测试账户的用户编号列表（整数或字符串均可）；怎样查自己的编号、怎样上传，见 [`deploy/README.md`](../deploy/README.md)「测试账户」 |
| `review_categories.enabled` | 否（不写 = 关） | 说明见第 2 节和 [`deploy/README.md`](../deploy/README.md) |
| `analytics.subject_key`、`analytics.enabled` | 否（不写密钥 = 不记使用统计） | 说明见第 2 节；第一次配之前先看 [`deploy/README.md`](../deploy/README.md)「使用统计报表」里的先后顺序 |
| `user_plugins.allowed_user_ids` | 否（空列表或不写 = 谁都不能新建） | 能新建、编辑、预览、试写自建插件的用户编号列表（整数或字符串均可），写 `["*"]` 对所有人开放；已经建好的插件不看名单，照常可用、可以删除；测试账户不用写进来，`test_account.owner_user_ids` 里有人在名单里它就能建；怎样上传见 [`deploy/README.md`](../deploy/README.md)「自建插件」 |
| `remote_plugins.allowed_user_ids` | 否（空列表或不写 = 对所有人关闭） | 能接外部服务当插件、使用这类插件的用户编号（或 `["*"]`）；测试账户跟着主人；带密钥的服务要配了 `plugins.token_keys` 才能保存；隐私政策上线前留空 |
| `plugin_market.allowed_user_ids` | 否（空 = 谁都看不到插件市场） | 能浏览、安装、申请上架的用户编号 |
| `plugin_market.reviewer_user_ids` | 否 | 审核账户编号，只认写明的编号；这些账号的后台取数令牌也能调 `/api/internal/owner/` 下的接口（统计的两个按账号查的接口还要配了 `analytics.subject_key`，没配回 503）；隐私政策上线前两项都留空 |

改了这个文件后：

```bash
deploy/deploy.sh secrets   # 上传
deploy/restart.sh          # 容器启动时才读配置，所以要滚动重启
```

## 6. 命令速查

| 目的 | 命令 |
|---|---|
| 启动后端（开发） | `cd backend && npm install --legacy-peer-deps && npm run start:dev` |
| 后端生产模式 | `npm run build && npm run start:prod` |
| 后端测试 | `npm test`（Node 24） |
| 灌入本地套餐 | `psql "<database.url>" -f backend/migrations/2026-12-01-alipay-orders.sql`，再执行 `2026-12-02-alipay-package-pricing.sql` |
| 运行 App 连本机 | `flutter run --dart-define=API_BASE_URL=http://localhost:3000/api` |
| 打正式 APK | `flutter build apk --release --dart-define=API_BASE_URL=https://你的域名/api` |
| 首次部署到 AWS | `deploy/deploy.sh all` |
| 灌入云端套餐 | `deploy/admin-run-sql.sh backend/migrations/2026-12-01-alipay-orders.sql`，再执行 `2026-12-02-alipay-package-pricing.sql` |
| 发版 | `deploy/release.sh` |
| 改了个人配置 | `deploy/deploy.sh secrets && deploy/restart.sh` |
| 看状态 / 日志 | `deploy/status.sh`、`aws logs tail /ecs/mysecretary --since 30m --follow`（云端日志是 JSON，读法见 `deploy/README.md`） |
| 看使用统计 | `deploy/stats.sh active`（不带参数运行会列出全部报表） |
| 部署错误分诊 | `deploy/deploy.sh ops`（可选，要先发布应用） |
| 销毁 | `deploy/teardown.sh` |
