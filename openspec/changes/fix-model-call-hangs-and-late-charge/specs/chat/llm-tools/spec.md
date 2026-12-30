## MODIFIED Requirements

### Requirement: 模型供应商选择

系统 SHALL 在启动时读取 `llm.provider` 配置（默认为 `deepseek`）。若配置为 `claude`，则使用 Claude API（默认模型 `claude-sonnet-4-6`，temperature=0.3，maxTokens=4096，开启 streaming 模式）；否则使用 DeepSeek（OpenAI 兼容接口，默认模型 `deepseek-chat`，temperature=0.3，不开 streaming 模式）。DeepSeek 调用 SHALL NOT 为估算用量去下载分词表，用量取接口返回的数。若对应的 API Key 为占位符值（`YOUR_DEEPSEEK_API_KEY` 或 `YOUR_CLAUDE_API_KEY`）或为空，系统 MUST 在启动阶段抛出错误，拒绝启动。

#### Scenario: 使用 DeepSeek（默认）

- **WHEN** `llm.provider` 未配置或值为 `deepseek`，且 deepseek.api_key 已填写
- **THEN** 系统 SHALL 使用 DeepSeek Chat 模型处理所有对话请求

#### Scenario: 使用 Claude

- **WHEN** `llm.provider` 配置为 `claude`，且 claude.api_key 已填写
- **THEN** 系统 SHALL 使用 Claude 模型（默认 claude-sonnet-4-6）处理所有对话请求，maxTokens 上限为 4096

#### Scenario: API Key 为占位符时启动失败

- **WHEN** API Key 配置为占位符字符串
- **THEN** 系统 SHALL 在启动时立即抛出错误，导致应用启动失败

#### Scenario: 分词表网站连不上

- **WHEN** 使用 DeepSeek，分词表网站连不上，模型已经回完
- **THEN** 这次调用 SHALL 照常返回回复和接口给的用量，SHALL NOT 等待分词表下载
