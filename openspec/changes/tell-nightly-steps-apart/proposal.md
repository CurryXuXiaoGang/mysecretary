## Why

站长后台的「每一步操作」里，夜间自动排的任务和用户自己建的写成一样的句子，自动挪过期任务也像是用户做的；一晚排很多条还会占掉 200 条的名额。curryxu主页 核对 a1d811fd 后要求改。

## What Changes

- 夜间排的任务写「秘书在夜里排了 n 个任务」，同一个北京日期的合成一条，在截 200 条之前合并。
- 挪过期任务写「秘书把 n 个过期任务挪后了」。

不做：别的句子、别的接口、事件本身都不变；两端 App 和网页没有改动。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `ops/owner-console`：一个账号详情里的句子。

## Impact

只改后端的读取和拼句子，无迁移。`openspec/prd.md`、`design.md`、`arch.md` 不变。
