## Why

两处老问题，年终复盘走查时发现：

1. DeepSeek 调用开着流式时，模型库收完回复还要去 tiktoken.pages.dev 下载分词表估用量。这个网站连不上时一直重试，回复写好了也发不出去（本机量过一次调用三分钟以上）。下载成功一次后进程里一直存着，所以平时看不出来；线上近 14 天日志里没出现过。发布或重启时正好连不上，聊天就会一直转圈。
2. 插件里单独调用模型有 25 秒超时，但超时后仍可能扣点（已用测试复现）：分词表下载把收完的回复拖过超时，结果照样算成功；模型供应商为 Claude 时，读到一半超时，模型库不报错、把半截回复当成功返回。

## What Changes

- DeepSeek 不再用流式调用。聊天、夜间排期、插件、AI 新闻本来就是等整段回复，客户端收到的 SSE 不变，用量仍取接口返回的数。
- 插件单独调用模型超时以后，不管模型库有没有抛错，一律按没写出来处理，不扣点。
- 手机 App 和网页版都不用改，行为一致。

不做：不改 Claude 的流式设置（它不下分词表）；不给聊天和夜间排期加超时；不改超时时长。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `chat/llm-tools`：DeepSeek 不开流式；模型调用不依赖分词表下载。
- `billing/credit-account`：超时放弃的插件模型调用不扣点。

## Impact

- 代码：`backend/src/chat/chat-model.factory.ts`、`backend/src/plugins/recipes/recipe-model.ts`；`docs/agent-architecture.md` 一句描述。
- 部署：随合并自动发布，不改配置、表结构和权限。
- openspec/prd.md、design.md、arch.md 都不改。
