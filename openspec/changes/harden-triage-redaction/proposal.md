## Why

错误分诊开出的 Issue 现在在公开仓库 `mysecretary` 里（见 `triage-issues-in-own-repo`），而 `CurryXu-Agent`（你 EC2 上 DSH super agent 的 GitHub 账号，只能访问 GitHub）要靠 Issue 里的报错原文来修问题，所以不能把日志原文拿掉，只能把过滤做重。

现有脱敏是一张规则表：认识什么才抹什么。已用真实的脱敏函数复现了这些缺口，没抹掉：
- URL 里的账号密码，当主机名不带点时（`postgres://user:pw@db`）。带点的主机名会被邮箱规则顺带抹掉，那是巧合，不是设计。
- `Cookie` 和 `Set-Cookie` 头。
- `pass`、`pwd`、`pin`、`otp`、`session`、`sid`、`sign` 这类短键名，因为键名表里只有 `password`、`secret`、`token`、`api_key`、`private_key`、`authorization`，而且要求这个词出现在键名末尾。
- AWS 40 位密钥：被 `/`、`+` 切成几段，只有够长的那段被抹，实测尾部漏出 11 个字符。
- 支付宝的 `sign`、`buyer_logon_id`（脱敏过的邮箱或手机号）、`biz_content`、`app_auth_token` 这类字段。

现在做的依据：这是堵缺口，不是应急。最近 14 天线上日志共 15148 条（12 条 ERROR），连接串、AWS 密钥、`sk-` key、Bearer、私钥、Cookie、预签名这些字样全是 0 条，代码里也没有有意打印密钥的地方。但公开仓库里的 Issue 一旦发出就收不回来，而规则表永远追不上所有格式，所以除了补规则，还要加一道**拿不准就整段扣留**的兜底。

这个方案不承诺零风险：用普通单词组成的密码，没有键名也不像密钥，仍然会通过。要对已知的密钥值做到确定性的零，需要在后端日志器里按值精确抹除（见"不做什么"）。

## What Changes

以下"默认"的决定都可以在审阅时改。

- **补脱敏规则（默认）：**
  - AWS：40 位密钥、会话令牌、`X-Amz-Security-Token`、`X-Amz-Credential`、`X-Amz-Signature`，以及 `AWS_ACCESS_KEY_ID`、`AWS_SECRET_ACCESS_KEY`、`AWS_SESSION_TOKEN` 键值。
  - 各家 API key：`access key`、`x-api-key` 键值，以及 `sk-ant-`、`sk_live_`、`AIza`、`xox`、`glpat-` 这类前缀。
  - URL 里的 `scheme://用户:密码@`，不论主机名带不带点。
  - `Cookie` 和 `Set-Cookie` 头整行的值。
  - 短键名：`pass`、`pwd`、`pin`、`otp`、`sid`、`session`、`cookie`、`signature`、`credential` 等，用精确匹配，避免误伤 `bypass`、`sign_type` 这类。
  - 支付宝：`app_private_key`、`alipay_public_key`、`app_auth_token`、`sign`、`biz_content`、`seller_id`、`buyer_id`、`buyer_logon_id`、`trade_no`、`app_id` 字段的值，以及 `2088` 开头的 16 位 ID。
- **我们自己的标识保留（默认）：** `out_trade_no=ap…`、自增订单编号、`notify_id` 的占位值、`sub_code`、`trade_status` 这些调试要用的原样保留，现有回归测试已要求这样。
- **兜底闸门，失败即扣（默认）：** 规则抹完之后再检查一遍，仍有可疑残留（URL 账号密码、`-----BEGIN` 私钥头、24 位以上含大小写和数字的 base64 长串、仍带敏感键名的键值对）就把整段错误消息换成固定占位"已扣留：疑似含敏感信息"，并去掉堆栈里不是代码帧的行（含 `Error:` 首行和 `cause`）和日志上下文，不尝试局部修补。Issue 仍保留应用代码帧、指纹和次数。堆栈里的代码帧（`at … (文件:行:列)`）不受长串检查影响，普通的文件路径和类名不会被误扣。
- 指纹在闸门之前计算，所以被扣留的错误再次出现仍会按原指纹去重、累加次数，不会因为被扣留而重复开 Issue。
- 标题、正文、复发评论、通知邮件、分诊记录里存的标题都来自同一份结果，闸门对这四处同时生效。
- **金丝雀测试：** 往错误消息、`cause`、堆栈第一行里塞各种形态的假密钥，断言标题、正文、评论、通知邮件里都不出现，并断言普通消息和普通堆栈不会被误扣。
- **真实日志回放（只统计，不输出原文）：** 部署前把最近 14 天的 12 条真实 ERROR 在本机离线跑一遍新过滤，只统计被改写和被扣留的条数及触发的规则类别，用来判断误扣比例。

**不做什么：**

- 不改成只放结构化信息：你明确要保留原文给 agent 用。
- 不做后端日志器按值精确抹除（把配置里所有密钥的原值在日志输出前替换掉）。它是唯一能对已知密钥做到确定性零的办法，之后可以单独做。
- 不改指纹算法、限流、每日上限、复发评论节奏和 Issue 的整体格式。
- 不碰 `deploy/docker/entrypoint.js` 里 YAML 报错会带出源码片段的问题：那条路径只进 CloudWatch、不进公开 Issue，单独处理。
- 不把"我们自己的 `out_trade_no`"或用户 UUID 当作敏感信息处理。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ops/error-triage`: 修改「脱敏先于任何存储和发送」，扩大必须抹掉的内容范围；新增「脱敏后仍可疑的内容整段扣留」一条要求。其余要求不变。

## Impact

- 修改文件：`deploy/lambda/error-triage/redact.mjs`、`redact.test.mjs`、`triage.mjs`、`triage.test.mjs`（闸门接入和指纹顺序），`deploy/lambda/error-triage/github.mjs`（被扣留时的标题表现）及对应测试。新增金丝雀测试文件。
- 文档：`deploy/README.md`「错误分诊」里"要知道的"一节关于脱敏范围和扣留行为的描述，`docs/architecture.md` 的 7.5 一节补一句。
- 部署影响：只更新 Lambda 代码，栈参数不变；合并后在本机运行 `deploy/deploy.sh ops`，不触发后端自动部署。
- 与 `triage-issues-in-own-repo` 的关系：两个变更都改 `ops/error-triage`，但改的是不同的要求，互不冲突；那个变更先归档即可。
- 风险：误扣（把无害的消息扣下，agent 看到的信息变少，缓解：回放真实日志看比例，代码帧和我们自己的标识不参与长串检查）；规则仍然追不上所有格式（缓解：闸门兜底，但普通单词形态的密码仍会通过）。
- 需要你参与的事：审阅"默认"项；部署前看一眼回放统计；合并后运行 `deploy/deploy.sh ops`。
