## REMOVED Requirements

### Requirement: 只对名单里的账户可见

**Reason**: 官方插件默认开放，名单换成一个总开关。
**Migration**: 删掉配置里的 `youdao_notes.allowed_user_ids`（留着也不再读）；要关掉写 `youdao_notes.enabled: false`。

## ADDED Requirements

### Requirement: 默认对所有账户开放

配了加密主密钥时，「有道云笔记」（编号 `youdao-notes`）SHALL 对所有账户可见，SHALL NOT 看账户名单；没配主密钥时 SHALL 对所有人不可见。各账户连自己的密钥，密钥、选的文件夹、笔记 SHALL NOT 被别的账户看到或用到。

#### Scenario: 什么开关都没写
- **WHEN** 任一账户打开插件列表
- **THEN** 它 SHALL 看得到、能安装、能连自己的密钥

#### Scenario: 配置里还留着旧名单
- **WHEN** 旧名单只写了别人的编号
- **THEN** 这个账户 SHALL 照样看得到

#### Scenario: 两个账户
- **WHEN** 两个账户各连各的密钥，其中一个选了文件夹、记了一条
- **THEN** 另一个 SHALL 看不到那个文件夹和那条笔记

### Requirement: 总开关

`youdao_notes.enabled` 不写 SHALL 视为开；写了 `true` 以外的任何值 SHALL 视为关。关掉时 SHALL 对所有人不可见、不能安装、不能连接、秘书不调用；已经存着密钥的账户 SHALL 仍能断开连接和卸载。

#### Scenario: 关掉
- **WHEN** 写了 `enabled: false`
- **THEN** 安装和连接 SHALL 返回 404，已连接的账户 SHALL 能断开

#### Scenario: 写错了值
- **WHEN** 写了 `enabled: "yes"`
- **THEN** SHALL 视为关
