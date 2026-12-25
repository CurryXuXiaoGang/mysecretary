## Why

线上隐私政策写着公开的错误 Issue 不含用户编号，但错误日志里直接写了 `user=123`、`用户 123`，脱敏规则不去掉它（已经公开过带编号的 Issue）。顺带收掉另一处多记内容的日志：助手声称办好但没办时，日志里带了回复开头 40 个字。不等登录切换，现在就改，让实际行为和政策一致。

## What Changes

- 错误分诊（和用户反馈，两者共用脱敏）把用户编号换成 `<n>`。
- 「声称办好但没办」的纠正日志只留问题说明，不再带回复内容。

不做：不改后端其他日志的写法（CloudWatch 里仍带用户编号，和政策的说法一致）；不改协议文本；不处理已经公开的旧 Issue。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `ops/error-triage`：脱敏范围增加用户编号。
- `chat/llm-tools`：纠正日志不含回复内容。

## Impact

- 代码：`deploy/lambda/error-triage/redact.mjs`、`backend/src/chat/llm.service.ts`。
- 部署：后端随合并自动发布；错误分诊不经 CI，合并后要用管理员凭证跑 `deploy/deploy.sh ops` 才生效。
- openspec/prd.md、design.md、arch.md 都不改。
