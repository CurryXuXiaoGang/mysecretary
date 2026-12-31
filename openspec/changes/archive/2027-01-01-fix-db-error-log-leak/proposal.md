## Why

数据库写入报错时（例如内容里有半个表情），没接住的错误会连同写入的整份内容一起打进 ERROR 日志；分诊的脱敏只认大写、单行的 `PARAMETERS`，认不出这种写法，内容会原样写进公开的 GitHub Issue。已在本机复现，公开 Issue 里暂未发现泄露，需要尽快修。

## What Changes

- 后端：数据库语句出错时，错误对象在抛出的那一刻就去掉写入的内容：删掉参数和数据库给的详情字段，语句里引号内的值换成占位，数据库服务端的报错原话换成错误代码和约束名。所有表、所有打印路径一起生效。
- 后端：开发环境的 TypeORM 日志不再打印语句和参数。
- 分诊：补上小写、多行的参数写法（从参数开始删到末尾）；认不出、又像带了参数的整段扣留。合并后要手动 `deploy/deploy.sh ops` 才生效。
- 不做：不改接口返回；不处理与数据库无关的错误原话（例如模型服务的报错）；不回头清理已有日志。
- 手机 App 和网页版都不用改，用户看不到变化。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `ops/error-triage`：新增「后端日志里的数据库报错不带写入内容」「参数转储不进分诊输出」两条要求。

## Impact

- `backend/src/common/db-error.ts`（新增）、`backend/src/app.setup.ts`、`backend/src/app.module.ts`
- `deploy/lambda/error-triage/redact.mjs`（反馈同步用同一套脱敏，一并生效）
- 数据库服务端的报错原话不再出现在日志里，排查时看错误代码、约束名、语句和堆栈；分诊里同类错误的指纹会变一次。
- 不改 `openspec/prd.md`、`design.md`、`arch.md`。
