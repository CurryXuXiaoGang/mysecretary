## MODIFIED Requirements

### Requirement: 密钥不出现在镜像、模板和代码仓库中

API 密钥（包括模型服务和联网搜索服务的密钥）、JWT 签名密钥、数据库密码以及支付应用私钥 SHALL 仅存储在平台的 Secrets Manager 中。它们 SHALL NOT 出现在容器镜像、基础设施模板、模板参数、命令行参数，或任何被 git 跟踪的文件中。

#### Scenario: 镜像内容

WHEN 检查已构建的容器镜像
THEN 其 SHALL NOT 包含 `config.yaml` 或任何含有密钥值的文件。

#### Scenario: 代码仓库内容

WHEN 在代码仓库和基础设施模板中搜索 DeepSeek API 密钥、联网搜索服务的 API 密钥、JWT 密钥、数据库密码以及 Alipay 应用私钥
THEN SHALL 找不到任何匹配。

## ADDED Requirements

### Requirement: 联网搜索密钥是可选配置

联网搜索服务的密钥（配置项 `tavily.api_key`）SHALL 是云端配置里的可选项，与其他个人配置一起放在 Secrets Manager 的同一份配置 YAML 中。容器启动时，该密钥 SHALL 原样进入生成的 `config.yaml`，SHALL NOT 被强制覆盖；它缺失或还是占位符时，容器 SHALL 正常启动，SHALL NOT 把它报告为缺失的必要配置项，只是不提供联网搜索（见 `chat/web-search`）。

#### Scenario: 配置了联网搜索密钥

- **WHEN** 云端配置 YAML 里填写了 `tavily.api_key`，新任务启动
- **THEN** 生成的 `config.yaml` SHALL 包含该密钥，任务 SHALL 正常启动，聊天 SHALL 提供联网搜索工具

#### Scenario: 没有配置联网搜索密钥

- **WHEN** 云端配置 YAML 里没有 `tavily` 配置段，新任务启动
- **THEN** 任务 SHALL 正常启动并通过健康检查，SHALL NOT 报缺少配置项，聊天 SHALL 不提供联网搜索工具
