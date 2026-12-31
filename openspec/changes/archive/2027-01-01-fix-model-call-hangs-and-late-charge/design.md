## 改动范围

```mermaid
flowchart LR
  chat["chat（LlmService）"] --> factory["chat-model.factory"]
  batch["batch-compute"] --> factory
  news["plugins / ai-news"] --> factory
  recipes["plugins / recipes 单独调用模型"] --> factory
  factory --> ds["DeepSeek"]
  factory -.-> tok["tiktoken.pages.dev"]
  recipes --> credit["billing"]
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef del fill:#FECACA,stroke:#DC2626,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class factory,recipes chg
  class tok del
  class chat,batch,news,credit same
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| chat-model.factory（黄） | DeepSeek 设 `streaming: false` | 1.1 |
| plugins / recipes（黄） | 拿到结果后再查一次超时信号 | 1.2 |
| 到 tiktoken.pages.dev 的访问（红） | 不再发生 | 1.1 |

## 决策

- **在工厂里关掉，不逐处改。** 所有调用方都用 `invoke()` 等整段回复：聊天每一轮拿到完整回复才发一帧 SSE，没有地方读逐字输出。放弃的方案：给 `invoke()` 单独传参、预置分词表、换掉算分词的方法，都比一行配置绕。
- **用量口径不变。** 流式时扣点用的是接口在最后一帧给的用量，非流式时是响应体里的用量，是同一个数；分词表算出来的估计值本来就没人用。
- **超时判断放在 `runAuthorPrompt`。** 试写、聊天里的插件能力、每日卡片都经过它，扣点都在它成功返回之后。只靠模型库抛错不够（Claude 流式读到一半被取消时不抛错）。

## 影响与风险

- 非流式时整段写完前收不到内容，特别长的回复要靠接口端保持连接。DeepSeek 官方说明在这台机器上读不到，没有核对；现有调用的回复都远短于 Node 默认的 5 分钟上限。客户端那一侧本来就靠每 2 秒的 SSE 心跳保活，不受影响。
- 模型给出的工具参数如果不是合法 JSON，非流式时整个调用记为无效、不执行；流式时模型库会尽量补全后执行。
