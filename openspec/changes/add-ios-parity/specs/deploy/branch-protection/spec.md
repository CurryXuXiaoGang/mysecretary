## MODIFIED Requirements

### Requirement: PR 上始终运行检查并按改动路径选择检查内容

每个指向 main 的 PR SHALL 运行检查流程，不论改了哪些文件。流程 SHALL 根据改动的路径决定运行哪几组检查：后端（代码检查、单元测试、构建）、前端（静态分析、测试）、iOS 构建（不签名，只确认 iOS 版本能编译通过）、部署脚本（部署脚本自带的测试和 shell 脚本静态检查）。没有改到相关路径的那一组 SHALL 被跳过，且 SHALL NOT 让整体检查停在等待状态。

iOS 构建 SHALL 在改动涉及前端目录下除 Android 工程、测试和 Markdown 文档之外的路径，或涉及 `.github/` 时运行。它 SHALL NOT 需要任何签名证书、描述文件或密钥，SHALL NOT 产出可安装的包，SHALL NOT 发布任何东西。

后端的单元测试 SHALL 在有真实 PostgreSQL 的环境里运行；依赖数据库的测试 SHALL NOT 因为连不上数据库而被当作通过。

#### Scenario: 只改前端

- **WHEN** 一个 PR 只修改了前端相关文件，例如 `frontend/lib` 下的文件
- **THEN** 前端和 iOS 构建两组检查 SHALL 运行，后端和部署脚本两组 SHALL 被跳过，聚合检查 SHALL 在两组都通过后通过。

#### Scenario: 只改 iOS 工程

- **WHEN** 一个 PR 只修改了 `frontend/ios` 下的文件
- **THEN** 前端和 iOS 构建两组检查 SHALL 运行，后端和部署脚本两组 SHALL 被跳过。

#### Scenario: 只改前端测试

- **WHEN** 一个 PR 只修改了 `frontend/test` 下的文件
- **THEN** 前端检查 SHALL 运行，iOS 构建 SHALL 被跳过。

#### Scenario: iOS 构建失败

- **WHEN** PR 触发了 iOS 构建，而 iOS 版本编译失败
- **THEN** 聚合检查 SHALL 失败，PR SHALL 不能合并。

#### Scenario: 只改文档

- **WHEN** 一个 PR 只修改了文档，没有涉及任何后端、前端或部署脚本的文件
- **THEN** 四组检查 SHALL 都被跳过，聚合检查 SHALL 仍然通过，PR SHALL 可以合并。

#### Scenario: 后端测试连不上数据库

- **WHEN** 后端检查运行时测试数据库不可用，导致依赖数据库的测试无法执行
- **THEN** 后端检查 SHALL 失败，而不是把这些测试当作通过。
