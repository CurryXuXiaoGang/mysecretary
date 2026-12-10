## Purpose

规定合并到 main 之后，前端相关的改动如何自动构建带发布签名的 Android APK 并发布到 GitHub Release，让用户随时能从固定链接下载最新版本，且新版本能覆盖安装旧版本。

## ADDED Requirements

### Requirement: 前端相关改动合并后自动构建 APK

当合并到 main 的改动涉及前端相关路径时，系统 SHALL 自动构建 release APK。前端相关路径是：`frontend/lib`、`frontend/android`、`frontend/assets`、`frontend/pubspec.yaml` 和 `frontend/pubspec.lock`。改动只涉及其他路径（如 `frontend/ios`、`frontend/test`、文档）时，系统 SHALL NOT 构建 APK。

#### Scenario: 改了前端业务代码

- **WHEN** 一个修改了 `frontend/lib` 的 PR 被合并到 main
- **THEN** 系统 SHALL 构建并发布一个新的 APK。

#### Scenario: 只改 iOS 或测试

- **WHEN** 合并到 main 的改动只涉及 `frontend/ios`、`frontend/test` 或文档
- **THEN** 系统 SHALL NOT 构建 APK。

### Requirement: APK 必须使用既有发布签名

发布的 APK SHALL 用与 v1.0.0 相同的发布签名密钥签名，这样用户可以覆盖安装，支付宝开放平台登记的签名指纹也保持有效。系统 SHALL 在发布前校验 APK 的签名证书指纹等于预期指纹（由仓库配置提供）；签名材料缺失或指纹不一致时，流水线 SHALL 失败，SHALL NOT 发布未签名、调试签名或指纹不符的 APK。

#### Scenario: 签名材料缺失

- **WHEN** 构建时拿不到发布签名密钥库或其密码
- **THEN** 流水线 SHALL 失败，且 SHALL NOT 创建 release。

#### Scenario: 签名指纹不一致

- **WHEN** 构建出的 APK 的签名证书指纹不等于预期指纹
- **THEN** 流水线 SHALL 失败，且 SHALL NOT 创建 release。

### Requirement: 发布的 APK 是正式环境的包

发布的 APK SHALL 连接云端后端 `https://mysecretary.curryxu.com/api`，且 SHALL NOT 带支付宝沙箱标记。

#### Scenario: 构建参数不含沙箱标记

- **WHEN** 流水线构建 APK
- **THEN** 构建 SHALL NOT 传入支付宝沙箱标记，也 SHALL NOT 覆盖后端地址。

### Requirement: 版本号规则

APK 的 versionName SHALL 取自 `frontend/pubspec.yaml` 中的 `x.y.z`，由开发者手动修改。APK 的 versionCode SHALL 由构建时间推导，随时间严格递增，且 SHALL 大于任何已发布的 APK（v1.0.0 的 versionCode 是 2），使新版本总能覆盖安装旧版本。

#### Scenario: 连续两次发布

- **WHEN** 先后发布两个 APK
- **THEN** 后一个的 versionCode SHALL 大于前一个。

#### Scenario: 第一个由流水线发布的 APK

- **WHEN** 流水线发布第一个 APK
- **THEN** 它的 versionCode SHALL 大于 v1.0.0 的 versionCode 2。

### Requirement: 依赖按锁文件安装且工具链版本固定

构建 SHALL 按 `frontend/pubspec.lock` 安装依赖，并使用固定版本的 Flutter。锁文件与 `frontend/pubspec.yaml` 不一致时，构建 SHALL 失败，SHALL NOT 悄悄解析出新版本的依赖。

#### Scenario: 锁文件与依赖声明不一致

- **WHEN** `pubspec.yaml` 声明的依赖与 `pubspec.lock` 不一致
- **THEN** 构建 SHALL 失败。

### Requirement: 发布 APK release

构建成功且签名校验通过后，系统 SHALL 创建一条 GitHub Release，标签为 `app-v<versionName>-<提交SHA前8位>`，并 SHALL 将它标记为 Latest。release 的资产 SHALL 只有一个，文件名永远是 `mysecretary.apk`，使 `releases/latest/download/mysecretary.apk` 这个链接始终指向最新的 APK。

release 说明 SHALL 包含：versionName 和 versionCode、最低支持的 Android 版本（Android 8.0，API 26）、该资产的 SHA-256、以及自上一条 APK release 以来改动过前端相关路径的提交标题。没有上一条 APK release 时，说明 SHALL 只包含本次提交。

同一标签的 release 已经存在时，系统 SHALL NOT 覆盖已发布的 APK，并 SHALL 让流水线失败。

#### Scenario: 发布成功

- **WHEN** 前端相关的改动合并后，APK 构建并通过签名校验
- **THEN** 仓库 SHALL 出现一条标签为 `app-v<versionName>-<SHA前8位>` 的 Latest release，只含 `mysecretary.apk` 一个资产，且 `releases/latest/download/mysecretary.apk` SHALL 下载到这个新 APK。

#### Scenario: 说明里的 SHA-256 与资产一致

- **WHEN** 用户下载 release 里的 `mysecretary.apk` 并计算 SHA-256
- **THEN** 结果 SHALL 与 release 说明里写的 SHA-256 相同。

#### Scenario: 构建失败

- **WHEN** APK 构建或签名校验失败
- **THEN** SHALL NOT 创建 release，Latest release SHALL 保持不变。

#### Scenario: 同一标签重复发布

- **WHEN** 对已经发布过的同一提交再次触发 APK 发布
- **THEN** 已发布的 APK SHALL 保持不变，流水线 SHALL 失败。

### Requirement: 最后一次合并的 APK 是最终的 Latest

同一时间 SHALL 只有一个 APK 发布在进行，后到的 SHALL 排队等待，SHALL NOT 取消正在进行的发布。最后一次合并的提交所对应的 APK SHALL 是最终的 Latest release。

#### Scenario: 连续两次前端合并

- **WHEN** 第一个 APK 还在构建时又合并了一个前端改动
- **THEN** 两个 APK SHALL 依次发布，最终的 Latest release SHALL 是最后一次合并的提交所对应的 APK。
