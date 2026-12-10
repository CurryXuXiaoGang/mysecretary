## Purpose

规定流水线使用的 AWS 凭证和 APK 签名材料在 GitHub 里怎么存放、谁能用，保证它们不会被 PR、其他分支或日志拿到，并且不留下长期有效的 AWS 访问密钥。

## ADDED Requirements

### Requirement: 不保存长期 AWS 访问密钥

流水线访问 AWS 时 SHALL 使用由 GitHub 身份换取的短期凭证。GitHub 里 SHALL NOT 存放任何长期有效的 AWS 访问密钥（Access Key）。GitHub 里与 AWS 相关的配置 SHALL 只有要扮演的角色标识和预期的账号 ID。

#### Scenario: 检查仓库里的 AWS 相关配置

- **WHEN** 检查仓库和 `production` Environment 里的 secrets 与变量
- **THEN** 其中 SHALL NOT 有 AWS Access Key 或 Secret Access Key，只有角色标识和账号 ID。

### Requirement: 只有 main 上的发布任务能取得发布凭证

AWS 角色、APK 签名密钥库和它的密码 SHALL 只存放在名为 `production` 的 Environment 里，且该 Environment SHALL 只允许 `main` 分支上的任务使用。AWS 一侧的角色信任策略 SHALL 同样只接受来自本仓库 `main` 分支发布任务的身份。

#### Scenario: 其他分支上的任务

- **WHEN** 一个非 `main` 分支上的 workflow 尝试读取 `production` 的 secrets 或扮演 AWS 角色
- **THEN** 读取 SHALL 失败，扮演角色 SHALL 被 AWS 拒绝。

#### Scenario: main 上的发布任务

- **WHEN** `main` 上的后端发布任务运行
- **THEN** 它 SHALL 能取得短期 AWS 凭证并完成部署。

### Requirement: PR 上的检查拿不到任何发布凭证

PR 上运行的检查 SHALL NOT 能读取 AWS 角色、签名密钥库或它们的密码，包括来自 fork 的 PR。PR 检查任务的默认令牌权限 SHALL 为只读。

#### Scenario: 来自 fork 的 PR

- **WHEN** 外部用户从自己的 fork 提交一个 PR，PR 里修改了 workflow 或检查脚本
- **THEN** 检查运行时 SHALL 读不到 `production` 里的任何 secret，也 SHALL NOT 能扮演 AWS 角色。

#### Scenario: PR 检查没有写权限

- **WHEN** PR 检查任务运行
- **THEN** 它的令牌 SHALL NOT 具有写仓库内容、创建 release 的权限。

### Requirement: 签名材料不外泄

APK 签名密钥库和密码 SHALL NOT 被写入仓库、构建日志或上传为构建产物。构建结束后，还原到运行环境里的临时密钥库文件 SHALL NOT 被保留为可下载的产物。

#### Scenario: 构建日志

- **WHEN** 查看 APK 构建任务的日志
- **THEN** 日志里 SHALL NOT 出现密钥库内容或任何密码。

#### Scenario: 构建产物

- **WHEN** 检查 APK 构建任务上传的所有产物
- **THEN** 其中 SHALL NOT 包含密钥库文件或 `key.properties`。

### Requirement: 只在预期的 AWS 账号里部署

后端发布任务 SHALL 在取得凭证后核对凭证所属账号等于预期账号；不一致时 SHALL 在修改任何资源之前中止，并让流水线失败。

#### Scenario: 凭证属于其他账号

- **WHEN** 取得的凭证所属账号不是预期账号
- **THEN** 流水线 SHALL 失败，且 SHALL NOT 修改任何 AWS 资源。

### Requirement: 发布任务只拥有所需的最小仓库权限

只有创建 release 的步骤 SHALL 拥有写仓库内容的权限，取得 AWS 短期凭证的任务 SHALL 拥有换取身份所需的权限，其余任务 SHALL 保持只读。

#### Scenario: 构建 APK 的步骤

- **WHEN** 检查 APK 构建步骤的令牌权限
- **THEN** 构建步骤本身 SHALL 只读，创建 release 的步骤 SHALL 是唯一有写权限的部分。
