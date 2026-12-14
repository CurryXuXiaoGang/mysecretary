## Why

`/opsx:verify` 验证 `harden-triage-redaction` 时留下了两条 WARNING：

- 闸门（脱敏之后的兜底检查）的键名词表比规则表窄：规则表里 33 个敏感键名，闸门只认识 24 个，漏了 `api_key`、`access_key`、`aws_access_key_id`、`alipay_public_key`、`seller_id`、`buyer_id`、`buyer_logon_id`、`trade_no`、`app_id`。上一个变更的 design 和 tasks 写过"规则表认识的键名，闸门也都认识"，并要求加一条测试，实际没有。
- 闸门对"敏感键名残留"多加了一个条件（值至少 6 位且含数字，或 16 位以上），规格和 design 都没写。

往下挖一层，这两条是同一个问题的影子：**规则表和闸门都只认识 `键=值`、`键: 值` 这一种形状**。用真实的规则表加闸门试了 12 种写法（假值，15 位，低于"24 位长串"规则的门槛）：

- `api_key=值`、`x-api-key: 值`、`buyer_logon_id=值`、`app_id: 值`：安全。
- `Invalid API key: 值`、`access key: 值`、`secret key: 值`，以及无分隔符的 `Invalid API key 值`、`token 值`、`password 值`、`Bad credentials 值`：**共 7 种全部漏掉，并且原样发出，闸门没有扣留。**

风险要定量地看：后端所有 error 日志模板里，没有一处把凭证词和插值拼在一起（grep 过，0 处），所以这类写法只可能来自第三方库的报错文本；最近 14 天 12 条真实 ERROR 里一条都没有被扣留。这不是应急，但公开仓库里的 Issue 一旦发出就收不回来，而这个缺口修起来不大，也正好能把两条 WARNING 一起解决。

## What Changes

以下"默认"的决定都可以在审阅时改。

- **规则表（默认）：** 凭证词后面，最多隔 2 个小写英文单词，紧跟着一个"像凭证的串"，就把这个串抹掉，其余文字原样保留，不要求有 `:` 或 `=`。
  - 凭证词：`api key`、`access key`、`secret key`、`private key`、`auth key`（带空格、下划线、连字符或连写都算）、`password`、`passwd`、`passcode`、`pwd`、`secret`、`token`、`credential(s)`、`cookie`、`signature`、`session id`。
  - 像凭证的串：8 位以上、同时含字母和数字、不是 UUID。纯数字的长串已经有现成的规则管。
  - 刻意不收的词：`key`（单独出现太常见）、`pin`、`sid`、`sign`、`pass`（`sign check failed` 这类普通措辞太多），它们只在 `键=值` 的写法里生效，和现在一样。
- **闸门（默认）：** 加一条独立的、同形状的检查：规则抹完之后，凭证词附近仍有"像凭证的串"，整段扣留。原有的 `键=值` 残留检查保留，并把它的值条件（至少 6 位且含数字，或 16 位以上）正式写进规格。
- **一份词表，两个使用者（默认）：** 规则表用的结尾匹配键、精确匹配键和新增的凭证词，和闸门用的词表合并成同一处定义，闸门认识规则表认识的每一个键。补上上一个变更承诺过的测试：遍历全部键名，每一个都能触发闸门。
- **金丝雀测试：** 把 tasks.md 1.1 里的 11 种自然语言写法加进去，每种在错误消息、堆栈首行、`cause` 行里各跑一遍；负样本扩到覆盖后端全部 18 处 `logger.error` 的写法。另外在 `redact.test.mjs` 里加 22 条普通措辞（`password authentication failed`、`token expired`、UUID、时间戳等）的用例，断言输出与输入完全相同。这也顺手修掉上次金丝雀里"注释写 16 处、实际 11 条"对不上的问题。
- **真实日志回放（默认）：** 部署前再回放一次最近 14 天的真实 ERROR，只统计、不输出原文，看会不会误扣。这一步要你重新授权，上一次的授权只限那一次。
- 文档：`deploy/README.md`「错误分诊」里"要知道的"一节补一句脱敏范围。

**不做什么：**

- 不收缩公开 Issue 里的原文：agent 要靠它修问题。
- 不承诺零风险：没有凭证词、也不像密钥的纯单词密码（例如一句话里的 `correct horse battery staple`）仍会通过，这一点和上一个变更一样。
- 不做后端日志器按值精确抹除，那是对已知密钥做到确定性零的唯一办法，之后可以单独做。
- 不改指纹算法、限流、复发评论、通知邮件和 Issue 的整体格式。
- 不碰 `deploy/docker/entrypoint.js` 里 YAML 报错会带出源码片段的问题，单独处理。
- 不把单独的 `key`、`pin`、`sign` 当成自然语言里的凭证词，原因见上。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ops/error-triage`: 修改「脱敏先于任何存储和发送」，补上自然语言写法的凭证和普通措辞不被误抹两个场景；修改「脱敏后仍可疑的内容整段扣留」，把残留检查的定义写清楚（`键=值` 的值条件、凭证词附近的像凭证的串、规则认识的键闸门都认识），并补场景。其余要求不变。

## Impact

- 修改文件：`deploy/lambda/error-triage/redact.mjs`（词表合并、规则表新规则、闸门新检查）、`redact.test.mjs`、`gate.test.mjs`、`canary.test.mjs`，以及 `deploy/README.md`。
- 部署影响：只更新 Lambda 代码，栈参数不变，不触发后端部署。合并后由你在本机运行 `deploy/deploy.sh ops`。
- 风险：
  - 误抹或误扣：普通措辞里恰好出现凭证词加一个 8 位以上含字母数字的词，例如 `token refresh task2026x failed`。缓解：负样本测试、真实日志回放，以及"像凭证的串"的定义故意收得很严。
  - 正则耗时：新规则含可选的填充词，要有长输入耗时用例，沿用 1500 ms 预算。
  - 词表合并改动了现有规则的构造方式：缓解：现有 35 个脱敏用例和 27 个金丝雀用例必须保持全绿，合并这一步不产生任何行为变化。
- 需要你参与的事：审阅"默认"项；回放真实日志前授权一次；推送和开 PR 前确认；合并后运行 `deploy/deploy.sh ops`。
