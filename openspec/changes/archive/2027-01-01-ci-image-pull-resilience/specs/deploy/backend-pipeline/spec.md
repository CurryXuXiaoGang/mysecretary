## ADDED Requirements

### Requirement: 发布前测试不依赖镜像仓库
部署流水线里的后端测试 SHALL 使用和 PR 检查相同的数据库来源和大版本，SHALL NOT 从镜像仓库拉取数据库镜像。

#### Scenario: 镜像仓库限流时部署
- **WHEN** 公共镜像仓库拒绝拉取时运行部署流水线
- **THEN** 发布前的测试 SHALL 照常运行

### Requirement: 基础镜像有备用来源
发布需要构建镜像时，系统 SHALL 先用默认来源（ECR Public）的基础镜像；拉不到时 SHALL 自动换用 Docker Hub 上同名同标签的官方镜像并给出提示。两个来源都拉不到时发布 SHALL 失败，且 SHALL NOT 推送镜像或部署。直接在本机构建镜像时 SHALL 仍使用默认来源，不需要额外参数。

#### Scenario: 默认来源可用
- **WHEN** 默认来源能拉到基础镜像
- **THEN** 构建 SHALL 使用默认来源

#### Scenario: 默认来源被限流
- **WHEN** 默认来源拉取失败、备用来源可用
- **THEN** 构建 SHALL 使用备用来源，发布继续

#### Scenario: 两个来源都不可用
- **WHEN** 两个来源都拉取失败
- **THEN** 发布 SHALL 以失败结束，线上保持旧版本
