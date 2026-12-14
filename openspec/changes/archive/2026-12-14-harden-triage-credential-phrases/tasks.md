## 1. 先写测试（红灯）

- [x] 1.1 在 `deploy/lambda/error-triage/redact.test.mjs` 追加规则表的用例。**该被抹的**（假值用 `Zq8Xw3Er5Ty7Ui9`，15 位，不像任何厂商的密钥格式）：`Invalid API key: 值`、`Invalid API key 值 rejected`、`access key: 值`、`secret key: 值`、`Invalid token 值 expired`、`login failed password 值 wrong`、`Bad credentials 值`、`api key provided is 值`、`Authorization failed, secret = "值"`、`session id 值 not found`、`Incorrect API key provided: 值. You can find it`，断言值的任何连续 8 个字符都不残留，并且周围的文字原样保留。**不该动的**：`password authentication failed for user "postgres"`、`token expired`、`Invalid token`、`invalid API key`、`secret key length must be 32 bytes`、`access key not found`、`Cookie parsing failed`、`credentials are required`、`session 12345678 expired`、`token 1234567890 issued at 2026-12-14T02:39:19Z`、`session 2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f expired`、`token for user 2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f revoked`、`通知入账失败 notify_id=notify-1 out_trade_no=apm4x1k2z9a1b2c3d4e5 order=1：database is down`、`token endpoint https://api.example.com/oauth2/token returned 500` 等共 22 条，断言输出与输入完全相同。再加两条：新规则脱敏两次与一次结果相同；新规则的长输入耗时（重复 `password `、重复 `token a `、重复 `api key `、很长的字母数字串紧跟在凭证词后面），预算 1500 ms。验证：运行 `node --test deploy/lambda/error-triage/redact.test.mjs`，"该被抹的"用例按预期失败，"不该动的"用例和所有旧用例仍通过。
- [x] 1.2 在 `deploy/lambda/error-triage/gate.test.mjs` 追加闸门的用例：凭证词后面（带冒号、等号、空格、最多隔两个小写英文单词）仍有像凭证的串时触发新的检查类别 `credential-phrase-residue`；同样措辞但没有这样的串（`password authentication failed`、`token expired`）不触发；凭证词后面是 UUID 不触发；已被替换成 `<redacted>` 的不触发。**遍历测试**：词表里每一个键名（规则表现有的 33 个：`password`、`passwd`、`passcode`、`secret`、`token`、`api_key`、`apikey`、`access_key`、`secret_key`、`private_key`、`credential`、`credentials`、`signature`、`authorization`、`pass`、`pwd`、`pin`、`otp`、`sid`、`sign`、`session`、`session_id`、`aws_access_key_id`、`aws_secret_access_key`、`aws_session_token`、`app_private_key`、`alipay_public_key`、`app_auth_token`、`seller_id`、`buyer_id`、`buyer_logon_id`、`trade_no`、`app_id`），后面跟 `: Abcd1234Efgh`，都必须触发 `sensitive-key-residue`。再加：`out_trade_no=apm4x1k2z9a1b2c3d4e5` 不触发（`trade_no` 只在整串相等时才算）。验证：运行 `node --test deploy/lambda/error-triage/gate.test.mjs`，新用例按预期失败（遍历测试里恰好那 9 个键失败），旧的 10 个用例仍通过。
- [x] 1.3 在 `deploy/lambda/error-triage/canary.test.mjs` 追加金丝雀：1.1 里"该被抹的"11 种写法，每种在错误消息、堆栈第一行、`cause` 行里各跑一遍，断言假值的任何连续 8 个字符都不出现在标题、正文、评论、通知邮件、分诊记录和分诊自己的日志里；负样本补齐到覆盖后端全部 18 处 `logger.error` 的写法（带真实形状的值），并把注释里的数量改成实际条数。假值只用 `Zq8Xw3Er5Ty7Ui9` 这类不像厂商格式的串；如果要加带厂商前缀的假值，必须像上一次那样用运行时拼接，否则会被 GitHub 推送保护拦下。验证：运行该文件，新增的泄漏类用例按预期失败，负样本用例通过。

## 2. 实现

- [x] 2.1 `deploy/lambda/error-triage/redact.mjs`：把规则表用的结尾匹配键、精确匹配键和新增的自然语言凭证词合并到同一处定义，规则表和闸门都从它构造，闸门里原来那张独立的键名词表去掉。**这一步不改任何行为**，闸门对精确匹配的键名做整串相等比较（规范成小写、去掉 `_` 和 `-` 之后），不做子串比较。验证：运行整套 Lambda 测试，失败的只有 1.x 里新写的那批红灯用例，原有的 35 个脱敏用例、10 个闸门用例、27 个金丝雀用例全部仍通过。
- [x] 2.2 `redact.mjs` 规则表：在精确匹配键名规则之后加自然语言规则，凭证词后面最多隔 2 个小写英文单词，紧跟着的"像凭证的串"（8 位以上、同时含字母和数字、不是 UUID、前后不连着同类字符）被替换为占位符，其余文字保留；起点用后行断言限定，保证线性耗时。验证：1.1 的用例全部通过，旧用例仍通过，耗时用例在预算内。
- [x] 2.3 `redact.mjs` 闸门：新增 `credential-phrase-residue` 检查（独立实现，不复用规则表的正则，只共用词表）；`键=值` 残留检查改用合并后的词表，值条件保持"至少 6 位且含数字，或 16 位以上"。验证：1.2 的用例全部通过（含遍历测试），1.3 的金丝雀全部通过，整套 Lambda 测试全部通过，`deploy/tests/test_ops_lambda.sh` 通过。

## 3. 回放真实日志（只统计）

- [x] 3.1 **读生产日志，动手前先和你确认一次（上一次的授权只限那一次）：** 在临时目录写一次性脚本（不提交），取 `/ecs/mysecretary` 最近 14 天里 `level` 为 `error` 的事件，在内存里跑一遍新的解析、脱敏和闸门，**只打印**总条数、被规则改写的条数、被扣留的条数和触发的检查类别，不打印任何日志原文。验证：拿到统计；如果有被扣留的，按触发的检查类别判断是不是误扣，必要时回到 2.x 调整定义或例外，再重新回放。把最终统计写在本任务括号里。（最终统计，2026-12-14 回放最近 14 天：共 14 条 ERROR；新规则表比旧规则表多改写了 0 条；被扣留 1 条，旧闸门同样扣留这 1 条，新闸门没有多扣，触发的检查类别是 `long-random-string`；本次没有触发 `credential-phrase-residue`。回放期间没有打印或保存任何日志原文，临时脚本已删除。）

## 4. 文档和校验

- [x] 4.1 更新 `deploy/README.md`「错误分诊」里"要知道的"一节关于脱敏范围的描述，补上自然语言写法的凭证（`Invalid API key …`、`token …`、`password …`），并让"用普通单词组成的密码没有键名也不像密钥，仍会通过"那句和新的边界一致。验证：`grep -n "自然语言" deploy/README.md` 有命中；描述和规格一致，没有写成"零风险"。
- [x] 4.2 校验本变更。验证：`openspec validate harden-triage-credential-phrases --strict` 通过。

## 5. 提交、部署和端到端验证

- [x] 5.1 跑完整的部署脚本测试。验证：`deploy/tests/run.sh` 全部通过。
- [x] 5.2 **推送和开 PR，动手前和你确认：** 新分支，只提交这次改动的文件和 `openspec/changes/harden-triage-credential-phrases/`，开 PR，等 CI 全绿。验证：`gh pr checks` 全部通过，PR 可合并。（PR #21，2026-12-14 合并为 `713c29f`，`ci-ok`、`deploy-scripts`、`changes` 通过，`backend`、`frontend` 因没改到而跳过。）
- [x] 5.3 **需要你做：** 合并 PR 后在本机运行 `deploy/deploy.sh ops`。验证：输出里是"更新分诊程序代码"，栈没有变化；`deploy/status.sh` 显示分诊在运行。（2026-12-14 部署输出："更新分诊程序代码"，`mysecretary-ops` 栈 "No changes to deploy"，`status.sh` 显示错误分诊运行中。）
- [x] 5.4 端到端合成测试：往日志组 `/ecs/mysecretary` 的日志流 `triage-smoke` 写两条单行 JSON 的合成 ERROR——一条是普通格式（带假邮箱和 `out_trade_no=ap…`），一条夹带自然语言写法的假凭证（如 `Invalid API key Zq8Xw3Er5Ty7Ui9`、`token Zq8Xw3Er5Ty7Ui9 expired`）。Issue 是公开的，只放明显的假值。验证：普通那条开出正常 Issue，`out_trade_no` 原样保留、假邮箱被抹掉；夹带那条的标题和正文里，假值的任何连续 8 个字符都不出现，周围的文字还在；告警邮箱只收到标题和链接。验证完给两个 Issue 打 `cat:ignore` 并关闭。（2026-12-14 往 `triage-smoke` 写了两条合成 ERROR，开出 Issue #22（普通）和 #23（夹带假凭证）：#22 假邮箱变成 `<email>`、`out_trade_no` 原样保留；#23 假值的任何连续 8 个字符都不在标题、正文、评论里，`Invalid API key … rejected, then token … expired` 周围文字保留；告警邮箱已由你确认：收到了邮件，没有问题；两个 Issue 已打 `cat:ignore` 并关闭。）

> 提醒（不计入进度，不阻塞实施）：`deploy/docker/entrypoint.js` 里 YAML 报错会带出附近几行源码的问题单独处理；后端日志器按值精确抹除密钥是之后可选的一层。
