## Purpose

规定 main 分支只能通过 PR 修改，并且 PR 必须通过统一的检查才能合并，保证每一次会触发发布的改动都经过检查，不能被直接推送绕过。

## Requirements

### Requirement: main 只能通过 PR 修改

main 分支 SHALL 拒绝任何直接推送、强制推送和删除，对仓库管理员同样生效。进入 main 的改动 SHALL 通过 PR 合并。PR 合并 SHALL NOT 要求任何人审批，因为仓库只有一位开发者，作者无法批准自己的 PR。

#### Scenario: 管理员直接推送被拒

- **WHEN** 仓库管理员向 main 直接推送一个提交
- **THEN** 推送 SHALL 被拒绝，main 上的内容不变。

#### Scenario: 强制推送和删除被拒

- **WHEN** 任何人对 main 强制推送或尝试删除 main
- **THEN** 操作 SHALL 被拒绝。

#### Scenario: 没有审批的 PR 可以合并

- **WHEN** 作者本人的 PR 所有必选检查都通过，且没有任何人审批
- **THEN** 作者 SHALL 能够合并这个 PR。

### Requirement: 只允许 squash 合并并自动清理分支

PR SHALL 只能以 squash 方式合并，每个 PR 在 main 上只留下一个提交，提交标题为 PR 标题。PR 合并后其源分支 SHALL 被自动删除。

#### Scenario: 合并方式只有 squash

- **WHEN** 作者合并一个 PR
- **THEN** 可选的合并方式 SHALL 只有 squash，合并后 main 上 SHALL 只多出一个提交，标题为 PR 标题。

#### Scenario: 合并后分支被删除

- **WHEN** 一个 PR 被合并
- **THEN** 它的源分支 SHALL 被自动删除。

### Requirement: PR 上始终运行检查并按改动路径选择检查内容

每个指向 main 的 PR SHALL 运行检查流程，不论改了哪些文件。流程 SHALL 根据改动的路径决定运行哪几组检查：后端（代码检查、单元测试、构建）、前端（静态分析、测试）、部署脚本（部署脚本自带的测试和 shell 脚本静态检查）。没有改到相关路径的那一组 SHALL 被跳过，且 SHALL NOT 让整体检查停在等待状态。

后端的单元测试 SHALL 在有真实 PostgreSQL 的环境里运行；依赖数据库的测试 SHALL NOT 因为连不上数据库而被当作通过。

#### Scenario: 只改前端

- **WHEN** 一个 PR 只修改了前端相关文件
- **THEN** 前端那一组检查 SHALL 运行，后端和部署脚本两组 SHALL 被跳过，聚合检查 SHALL 在前端检查通过后通过。

#### Scenario: 只改文档

- **WHEN** 一个 PR 只修改了文档，没有涉及任何后端、前端或部署脚本的文件
- **THEN** 三组检查 SHALL 都被跳过，聚合检查 SHALL 仍然通过，PR SHALL 可以合并。

#### Scenario: 后端测试连不上数据库

- **WHEN** 后端检查运行时测试数据库不可用，导致依赖数据库的测试无法执行
- **THEN** 后端检查 SHALL 失败，而不是把这些测试当作通过。

### Requirement: 聚合检查是唯一的必选检查

main 的必选检查 SHALL 只有一个，名为 `ci-ok` 的聚合检查。被触发的任何一组检查失败、被取消或异常终止时，聚合检查 SHALL 失败；所有被触发的检查都通过、其余被跳过时，聚合检查 SHALL 通过。

#### Scenario: 某一组检查失败

- **WHEN** PR 触发的某一组检查失败
- **THEN** 聚合检查 SHALL 失败，PR SHALL 不能合并。

#### Scenario: 某一组检查被取消

- **WHEN** PR 触发的某一组检查被取消或异常终止
- **THEN** 聚合检查 SHALL 失败，且 SHALL NOT 把它当作"被跳过"。

#### Scenario: 全部通过

- **WHEN** PR 触发的所有检查都通过，其余检查被跳过
- **THEN** 聚合检查 SHALL 通过，PR SHALL 可以合并。

### Requirement: PR 检查网页改动
指向 main 的 PR 改到网页目录 `web/`，或者改到网页测试要比对的手机文案和样例时，检查流程 SHALL 运行网页一组（静态检查、测试、构建），其结果 SHALL 计入聚合检查；都没改到时 SHALL 跳过。

#### Scenario: 网页测试失败
- **WHEN** PR 的网页测试失败
- **THEN** 聚合检查 SHALL 失败

#### Scenario: 只改后端
- **WHEN** PR 只改后端
- **THEN** 网页一组 SHALL 被跳过

#### Scenario: 只改了手机上新建插件的一句话
- **WHEN** PR 只改了手机文案里新建插件的一句话，网页没有跟着改
- **THEN** 网页一组 SHALL 运行并失败，指出是哪一句不一样

### Requirement: 测试数据库不依赖镜像仓库
后端检查用的 PostgreSQL SHALL 使用运行环境自带的安装，SHALL NOT 在检查时从镜像仓库拉取镜像。它的大版本 SHALL 和线上一样（16）；大版本不一致时检查 SHALL 失败。

#### Scenario: 镜像仓库限流
- **WHEN** 公共镜像仓库拒绝拉取时运行后端检查
- **THEN** 依赖数据库的测试 SHALL 照常运行

#### Scenario: 运行环境换了大版本
- **WHEN** 运行环境自带的 PostgreSQL 不是 16
- **THEN** 检查 SHALL 在跑测试之前失败，并说明实际版本
