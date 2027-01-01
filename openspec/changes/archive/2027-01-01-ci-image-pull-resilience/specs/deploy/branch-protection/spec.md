## ADDED Requirements

### Requirement: 测试数据库不依赖镜像仓库
后端检查用的 PostgreSQL SHALL 使用运行环境自带的安装，SHALL NOT 在检查时从镜像仓库拉取镜像。它的大版本 SHALL 和线上一样（16）；大版本不一致时检查 SHALL 失败。

#### Scenario: 镜像仓库限流
- **WHEN** 公共镜像仓库拒绝拉取时运行后端检查
- **THEN** 依赖数据库的测试 SHALL 照常运行

#### Scenario: 运行环境换了大版本
- **WHEN** 运行环境自带的 PostgreSQL 不是 16
- **THEN** 检查 SHALL 在跑测试之前失败，并说明实际版本
