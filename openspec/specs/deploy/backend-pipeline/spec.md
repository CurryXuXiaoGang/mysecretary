## Purpose

规定合并到 main 之后，后端相关的改动如何自动执行数据库迁移、部署到 AWS 并发布 release，让后端发版不再依赖某一台本机和管理员凭证。

## Requirements

### Requirement: 后端相关改动合并后自动部署

当合并到 main 的改动涉及后端相关路径时，系统 SHALL 自动部署后端。后端相关路径是：后端源码（不含 `*.spec.ts`）、后端依赖与构建配置（`package.json`、`package-lock.json`、`tsconfig*.json`、`nest-cli.json`）、`backend/Dockerfile`、容器入口脚本目录 `deploy/docker`（不含 `*.test.js`）、`.dockerignore`、应用栈模板 `deploy/cfn/app.yaml`，以及数据库迁移目录 `backend/migrations`。

改动只涉及其他路径时，系统 SHALL NOT 部署后端。秘书的栈模板 `deploy/cfn/site.yaml` 的改动 SHALL NOT 触发自动部署。

#### Scenario: 改了后端业务代码

- **WHEN** 一个修改了后端源码的 PR 被合并到 main
- **THEN** 后端 SHALL 被自动部署。

#### Scenario: 只改测试文件或文档

- **WHEN** 合并到 main 的改动只涉及 `*.spec.ts`、文档或前端文件
- **THEN** 后端 SHALL NOT 被部署。

#### Scenario: 只改基础栈模板

- **WHEN** 合并到 main 的改动只修改了 `deploy/cfn/site.yaml`
- **THEN** 后端 SHALL NOT 被部署，秘书的栈 SHALL NOT 被修改。

#### Scenario: 改了应用栈模板

- **WHEN** 合并到 main 的改动修改了 `deploy/cfn/app.yaml`
- **THEN** 后端 SHALL 被自动部署。

### Requirement: 自动部署与手动发布行为一致

自动部署 SHALL 复用现有的发布步骤：镜像标签为提交 SHA 的前 8 位，标签已存在于镜像仓库时 SHALL 跳过构建和推送，新版本通过健康检查后才替换旧版本，不健康时 SHALL 自动回滚。部署失败或发生回滚时，流水线 SHALL 以失败结束，并 SHALL NOT 发布 release。

#### Scenario: 新版本不健康

- **WHEN** 自动部署的新版本无法通过健康检查
- **THEN** 服务 SHALL 回滚到上一版本并持续提供服务，流水线 SHALL 失败，且 SHALL NOT 创建后端 release。

#### Scenario: 对同一提交重复触发

- **WHEN** 同一个提交的部署被触发了两次
- **THEN** 镜像 SHALL 只被推送一次，第二次 SHALL 不替换任何任务。

### Requirement: 数据库迁移先于代码发布并自动执行

自上一次成功的后端发布以来新增的迁移文件，系统 SHALL 在发布新镜像之前，按文件名顺序对生产数据库执行，SHALL NOT 要求人工批准。已经包含在上一次成功发布里的旧迁移文件 SHALL NOT 被重新执行。任何一个迁移失败时，系统 SHALL 中止本次部署，SHALL NOT 发布新镜像，并让流水线失败。

在开始执行任何迁移之前，系统 SHALL 检查所有待执行的迁移文件都不超过现有生产数据库 SQL 工具的大小上限；有文件超限时 SHALL 在执行任何迁移之前就失败，并指出是哪个文件。

在还没有任何一条后端 release 时（第一次自动部署），系统 SHALL NOT 执行任何已有的迁移文件，因为它们已经被手工执行过。

#### Scenario: 没有新迁移

- **WHEN** 合并的改动没有新增迁移文件
- **THEN** 系统 SHALL NOT 对生产数据库执行任何 SQL。

#### Scenario: 有新迁移

- **WHEN** 合并的改动新增了一个迁移文件
- **THEN** 该迁移 SHALL 在新镜像发布之前被执行，执行成功后才发布后端，且该文件名 SHALL 被写进本次 release 的说明。

#### Scenario: 迁移失败

- **WHEN** 某个迁移执行失败
- **THEN** 部署 SHALL 被中止，服务 SHALL 仍运行在旧版本上，流水线 SHALL 失败，且 SHALL NOT 创建后端 release。

#### Scenario: 上一次部署失败后的下一次部署

- **WHEN** 上一次部署因故失败，其中新增的迁移文件没有被记入成功发布，之后又合并了新的改动
- **THEN** 下一次部署 SHALL 把这些尚未成功发布的迁移文件一并执行。

#### Scenario: 迁移文件过大

- **WHEN** 待执行的迁移文件中有一个超过工具的大小上限
- **THEN** 流水线 SHALL 在执行任何迁移之前失败，并指出是哪个文件。

#### Scenario: 第一次自动部署

- **WHEN** 仓库里还没有任何后端 release，第一次自动部署运行
- **THEN** 已有的迁移文件 SHALL NOT 被执行。

### Requirement: 后端部署一次只进行一个

同一时间 SHALL 只有一个后端部署在运行。部署进行期间又有新的合并时，新的部署 SHALL 排队等待，SHALL NOT 取消正在进行的部署。最后一次合并的提交 SHALL 最终被部署。

#### Scenario: 连续两次合并

- **WHEN** 第一次部署还在进行时又合并了一个后端改动
- **THEN** 第一次部署 SHALL 完整结束，之后第二次部署 SHALL 开始，最终线上运行的 SHALL 是最后一次合并的提交。

### Requirement: 部署成功后发布后端 release

后端部署成功后，系统 SHALL 创建一条 GitHub Release，标签为 `backend-<镜像标签>`，且 SHALL NOT 将它标记为 Latest。release 说明 SHALL 包含：镜像标签、本次执行的迁移文件名（没有则注明没有）、以及自上一条后端 release 以来改动过后端相关路径的提交标题。只改了前端的提交 SHALL NOT 出现在后端 release 的说明里。

没有上一条后端 release 时，说明 SHALL 只包含本次提交，系统 SHALL NOT 因此失败。

#### Scenario: 部署成功

- **WHEN** 后端部署成功
- **THEN** 仓库里 SHALL 出现一条标签为 `backend-<镜像标签>` 的 release，说明里包含镜像标签和相关提交标题，且仓库的 Latest release SHALL 保持不变。

#### Scenario: 说明按路径过滤

- **WHEN** 上一条后端 release 之后既有后端提交也有只改前端的提交
- **THEN** 后端 release 的说明 SHALL 只列出改动了后端相关路径的提交标题。

#### Scenario: 第一条后端 release

- **WHEN** 仓库里还没有任何后端 release，第一次自动部署成功
- **THEN** release SHALL 被创建，说明里 SHALL 只包含本次提交的标题。

### Requirement: 网页改动随后端一起部署
合并到 main 的改动涉及网页目录 `web/`（不含测试文件）时，系统 SHALL 按后端部署流程部署，部署出的版本 SHALL 同时包含该提交的网页和后端；后端 release 的说明 SHALL 包含这类提交。网页构建失败时 SHALL NOT 发布新版本。

#### Scenario: 只改网页
- **WHEN** 一个只改了网页页面的 PR 合并到 main
- **THEN** 系统 SHALL 部署新版本，网页显示改动

#### Scenario: 网页构建失败
- **WHEN** 网页无法构建
- **THEN** 部署 SHALL 失败，线上 SHALL 保持旧版本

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
