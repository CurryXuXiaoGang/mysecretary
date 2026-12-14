## 1. 先写测试（红灯）

- [x] 1.1 （已完成：redact.test.mjs 新增 10 个用例，先红 7 个再全绿，35/35。）在 `deploy/lambda/error-triage/redact.test.mjs` 里为每条新规则补用例：AWS 访问密钥 ID、40 位秘密密钥和会话令牌（有键名如 `AWS_SECRET_ACCESS_KEY=…`、没有键名都要测，断言密钥的任何连续 8 个字符都不残留）；`x-api-key`、`access_key` 键值和 `sk-ant-`、`sk_live_`、`AIza`、`xox` 前缀；连接串 `postgres://app:密码@db:5432/x` 和 `redis://:密码@cache.internal:6379`（断言账号密码消失、协议主机端口库名保留）；`Cookie:`、`Set-Cookie:` 头；`pin`、`otp`、`pwd`、`pass`、`sid`、`session` 键，以及 `bypass=1`、`sign_type=RSA2`、`out_trade_no=ap1abc` 原样保留；支付宝 `sign`、`biz_content`、`app_auth_token`、`buyer_logon_id`、`trade_no`、`seller_id`、`app_id` 键值和 `2088` 开头的 16 位 ID。把新规则的长输入也加进现有那张"正则耗时不随输入长度平方增长"的表里（重复 `://`、重复 `Cookie: `、40 位以上的字母 `/` 混合串等）。验证：运行 `node --test deploy/lambda/error-triage/redact.test.mjs`，新用例按预期失败，所有旧用例（含"回归样例：本仓库真实的 ERROR 日志样式"）仍通过。
- [x] 1.2 （已完成：新建 gate.test.mjs 10 个用例，先因找不到导出而红，再 10/10。）在同一个测试文件里为兜底闸门补用例：URL 账号密码、`-----BEGIN` 私钥头、24 位以上同时含大小写字母和数字的 base64 长串、仍带敏感键名的键值对，这四种残留各一条触发扣留；代码帧不受长 base64 串检查影响，但仍要过 URL 账号密码和私钥头两项；全小写路径、UUID、`out_trade_no=ap…`、`AlipayOrdersServiceHandlerFactory` 这样的类名不触发；触发后的形态是错误消息为占位"已扣留：疑似含敏感信息"、堆栈只剩代码帧、上下文被去掉；已被规则替换成占位（`<redacted>`、`<secret>` 等）的内容不触发；规则表认识的敏感键名闸门都认识。验证：新用例按预期失败。
- [x] 1.3 （已完成：canary.test.mjs 27 个用例；拿 main 上的原始代码跑 15 个红，只关闸门时恰好 1 个红，当前全绿。）新建 `deploy/lambda/error-triage/canary.test.mjs`：仿照 `triage.test.mjs` 里"脱敏先于存储和发送"那条，用内存版记录存储和假 GitHub 把日志事件送进完整流程。**泄漏语料**覆盖 design 第 6 条列出的形态（用公开的文档示例或明显的假值，如 `AKIAIOSFODNN7EXAMPLE`），每种形态分别放在错误消息、堆栈第一行和 `cause` 行里；断言假密钥里任何连续 8 个字符都不出现在标题、正文、通知邮件和分诊记录标题里。**负样本语料**用本仓库 16 处 `logger.error` 的真实写法（带真实形状的值），断言它们不被扣留也不被改写。另加三条：被扣留的错误再次出现只累加次数、不开新 Issue；被扣留的原文不进复发评论；同一错误被扣留与否的指纹不变。验证：运行该文件，泄漏类和被扣留类用例按预期失败，负样本用例通过。

## 2. 补脱敏规则

- [x] 2.1 （已完成：规则表补全，redact.test.mjs 35/35，整套 103/103。）改 `deploy/lambda/error-triage/redact.mjs` 的规则表，按 design 第 1、2 条：新增 AWS、API key、URL 账号密码（排在邮箱规则之前）、Cookie 和 Set-Cookie、长词键名（结尾匹配）、短词键名和支付宝字段（精确匹配）；AWS 40 位密钥排在"24 位以上长串"规则之前。验证：1.1 的用例全部通过，旧用例全部仍通过，"脱敏两次与一次结果相同"的幂等用例加入新样本后仍通过，耗时表里的新增行都在预算内。

## 3. 实现兜底闸门并接入流程

- [x] 3.1 （已完成：闸门实现在 redact.mjs 末尾，整套 113/113。）在 `redact.mjs` 里实现闸门：四种残留检查、闸门自己的键名表（和规则表的键名表放在相邻位置）、代码帧对长 base64 串检查的豁免、命中后的整份扣留，并返回触发的检查类别（只含类别，不含原文，供回放统计用）。验证：1.2 的用例全部通过。
- [x] 3.2 （已完成：triage.test.mjs 新增 3 个用例，先红 1 个，接入后全绿。）改 `deploy/lambda/error-triage/triage.mjs`：在算完指纹之后、把记录放进分组之前应用闸门，使指纹不变。验证：`triage.test.mjs` 新增用例并通过——被扣留的错误再次出现时 `count` 加一、没有新 Issue；被扣留的错误开出的 Issue 标题、正文、通知邮件、分诊记录标题里没有原文；既有用例全部仍通过。
- [x] 3.3 （已完成：github.test.mjs 新增 1 个用例，triage 加 github 共 37/37。）改 `deploy/lambda/error-triage/github.mjs` 的建 Issue：被扣留时标题为 `[项目] 已扣留：疑似含敏感信息`，正文加一行说明"部分内容已扣留，原文在上面表格里的日志组和日志流"，上下文去掉时表格显示 `-`。验证：`github.test.mjs` 新增用例并通过。
- [x] 3.4 （已完成：整套 144/144，test_ops_lambda.sh 通过。）跑完整的 Lambda 测试。验证：`node --test deploy/lambda/error-triage/*.test.mjs` 全部通过（含 1.3 的金丝雀测试）；`deploy/tests/test_ops_lambda.sh` 通过。

## 4. 回放真实日志（只统计）

- [x] 4.1 （已完成：用户授权后回放最近 14 天 12 条真实 ERROR，只统计：12 条全部解析，11 条被规则改写（多半是此前演练留下的合成记录），0 条被扣留，byCheck 为空，没有误扣。）**读生产日志，动手前先和你确认一次：** 在临时目录写一次性脚本（不提交），取 `/ecs/mysecretary` 最近 14 天里 `level` 为 `error` 的事件，在内存里跑一遍新的解析、脱敏和闸门，**只打印**总条数、被规则改写的条数、被扣留的条数和触发的检查类别，不打印任何日志原文。验证：拿到统计；如果有被扣留的，按触发的检查类别判断是不是误扣，必要时回到 3.1 调整闸门的阈值或例外，再重新回放。把最终统计写在本任务括号里。

## 5. 文档和规格

- [x] 5.1 （已完成：deploy/README.md 和 docs/architecture.md 已更新。）更新 `deploy/README.md`「错误分诊」里"要知道的"一节关于脱敏范围的描述，补上 AWS 密钥、API key、连接串账号密码、Cookie、短键名和支付宝字段，并说明"拿不准就整段扣留，被扣留的 Issue 标题是'已扣留：疑似含敏感信息'，原文要到日志组里看"；在 `docs/architecture.md` 的 7.5 一节补一句。验证：`grep -n "已扣留" deploy/README.md docs/architecture.md` 各有命中；描述和规格一致。
- [x] 5.2 （已完成：openspec validate harden-triage-redaction --strict 通过。）校验本变更。验证：`openspec validate harden-triage-redaction --strict` 通过。

## 6. 提交、部署和端到端验证

- [x] 6.1 （已完成：`deploy/tests/run.sh` 全部通过。）跑完整的部署脚本测试。验证：`deploy/tests/run.sh` 全部通过。
- [x] 6.2 （已完成：用户授权后推送，PR #16，CI 全绿，已合并。过程中 GitHub 推送保护把测试里编的 Stripe/Slack/GitLab 风格假值当成真密钥拦下，改为运行时拼接并重建分支后推送成功。）**推送和开 PR，动手前和你确认：** 新分支，只提交这次改动的文件和 `openspec/changes/harden-triage-redaction/`，开 PR，等 CI 全绿。验证：`gh pr checks` 全部通过，PR 可合并。
- [x] 6.3 （已完成：用户在本机运行，输出"更新分诊程序代码"、栈没有变化、分诊在运行；线上 Lambda 代码哈希已变化，状态 Successful。第一次运行遇到 Secrets Manager 的瞬时 SSL 错误，在读取令牌那一步就退出，没有改动任何东西，重跑成功。）**需要你做：** 合并 PR 后在本机运行 `deploy/deploy.sh ops`。验证：输出里是"更新分诊程序代码"，栈没有变化；`deploy/status.sh` 显示分诊在运行。
- [x] 6.4 （已完成：#17 普通那条 `out_trade_no` 保留、假邮箱抹掉、没有误扣；#18 夹带那条标题是「已扣留：疑似含敏感信息」，七个假密钥片段都不在标题和正文里，代码帧保留、上下文显示 `-`、有说明行；两个 Issue 已打 `cat:ignore` 并关闭。告警邮箱是否只收到两封标题加链接的通知，需要你确认。）端到端合成测试：往日志组 `/ecs/mysecretary` 的日志流 `triage-smoke` 用 `aws logs put-log-events` 写两条单行 JSON 的合成 ERROR——一条是普通格式（带假邮箱和我们自己的 `out_trade_no=ap…`），一条夹带几种假密钥形态（连接串、AWS 密钥、Cookie、认不出的 base64 串）。Issue 是公开的，只放明显的假值。验证：普通那条开出正常 Issue，`out_trade_no` 原样保留、假邮箱被抹掉；夹带那条要么被改写、要么被扣留，用脚本断言假密钥里任何连续 8 个字符都不在这个 Issue 的标题和正文里；告警邮箱只收到标题和链接。验证完给两个 Issue 打 `cat:ignore` 并关闭。

> 提醒（不计入进度，不阻塞实施）：`deploy/docker/entrypoint.js` 里 YAML 报错会带出附近几行源码的问题单独处理；后端日志器按值精确抹除密钥是之后可选的一层。
