## ADDED Requirements

### Requirement: 部署运维栈

部署脚本 SHALL 提供一个只部署运维栈（错误分诊）的命令。该命令 SHALL 可重复执行：运维栈和分诊程序都已与仓库一致时，SHALL 不做任何更改并以状态 0 退出。分诊程序的代码只有在内容变化时才 SHALL 被更新。应用栈或其日志组还不存在时，该命令 SHALL 在修改任何资源之前以非零状态退出，并说明要先发布应用。运维人员把分诊开关设为关闭时，该命令 SHALL 停止分诊，但 SHALL NOT 删除分诊程序和已有的分诊记录；设为开启时 SHALL 恢复分诊。该命令 SHALL NOT 被 CI 自动运行。

#### Scenario: 第二次运行无变更

- **WHEN** 运维栈部署命令在未做任何编辑的情况下连续执行两次
- **THEN** 第二次执行 SHALL 报告没有需要更改的内容，并以状态 0 退出。

#### Scenario: 应用栈还不存在

- **WHEN** 应用栈尚未创建就运行运维栈部署命令
- **THEN** 命令 SHALL 以非零状态退出，说明要先发布应用，且 SHALL NOT 在 AWS 中创建或修改任何资源。

#### Scenario: 只改了分诊代码

- **WHEN** 分诊程序的代码有改动，而运维栈模板没有改动
- **THEN** 命令 SHALL 只更新分诊程序的代码，运维栈 SHALL 不发生变更。

#### Scenario: 关闭分诊开关

- **WHEN** 运维人员把分诊开关设为关闭后运行部署命令
- **THEN** 分诊 SHALL 停止，分诊程序和已有的分诊记录 SHALL 仍然存在；开关改回开启并再次运行后，分诊 SHALL 恢复。

#### Scenario: 合并到 main 不触发

- **WHEN** 一个只修改了运维栈模板或分诊代码的 PR 被合并到 main
- **THEN** 后端 SHALL NOT 被自动部署，运维栈 SHALL NOT 被修改。

### Requirement: GitHub 令牌从仓库外部提供

收件箱仓库的 GitHub 令牌 SHALL 从一个被 git 排除的本地文件读取。该文件已被 git 跟踪、不存在或内容仍是占位符时，部署脚本 SHALL 拒绝运行并以非零状态退出，SHALL NOT 上传任何内容。令牌 SHALL 只在与云端已存的值不同时才被上传。令牌 SHALL 存放在独立的密钥里，SHALL NOT 写入应用容器能读取的应用配置密钥。

#### Scenario: 令牌文件已被 git 跟踪

- **WHEN** 令牌文件已被 git 跟踪
- **THEN** 脚本 SHALL 以非零状态退出，且不上传任何内容。

#### Scenario: 令牌文件缺失或仍是占位符

- **WHEN** 令牌文件不存在，或内容以 `YOUR_` 开头
- **THEN** 脚本 SHALL 以非零状态退出，并指出需要填写的文件。

#### Scenario: 令牌没有变化

- **WHEN** 本地令牌与云端已存的值相同
- **THEN** 脚本 SHALL NOT 产生新的密钥版本。

#### Scenario: 应用容器读不到令牌

- **WHEN** 检查应用容器被授权读取的密钥
- **THEN** 其中 SHALL NOT 包含 GitHub 令牌所在的密钥。

### Requirement: 状态命令显示分诊是否在运行

状态命令 SHALL 显示运维栈的状态，并 SHALL 显示分诊当前是否在运行，即日志订阅是否存在。运维栈不存在时 SHALL 明确写出"未部署"，SHALL NOT 报错退出。

#### Scenario: 分诊在运行

- **WHEN** 运维栈已部署且分诊开关为开启时运行状态命令
- **THEN** 输出 SHALL 显示运维栈状态正常且分诊在运行。

#### Scenario: 运维栈未部署

- **WHEN** 运维栈从未创建时运行状态命令
- **THEN** 输出 SHALL 写明运维栈未部署，命令 SHALL 仍以状态 0 退出。

### Requirement: 销毁时先清理运维栈和令牌密钥

销毁脚本 SHALL 在删除基础栈之前先删除运维栈，因为运维栈使用了基础栈提供的告警主题，不先删会让基础栈的删除失败。销毁脚本 SHALL 同时删除 GitHub 令牌所在的密钥。运维栈不存在时 SHALL 跳过这一步，SHALL NOT 报错。收件箱仓库中已有的 Issue SHALL NOT 被删除。

#### Scenario: 运维栈存在时销毁

- **WHEN** 运维人员确认销毁，且运维栈存在
- **THEN** 运维栈 SHALL 先于基础栈被删除，基础栈 SHALL 删除成功，收件箱仓库里的 Issue SHALL 保持不变。

#### Scenario: 运维栈不存在时销毁

- **WHEN** 运维人员确认销毁，而运维栈从未创建
- **THEN** 销毁 SHALL 照常完成，且 SHALL NOT 因为找不到运维栈而失败。
