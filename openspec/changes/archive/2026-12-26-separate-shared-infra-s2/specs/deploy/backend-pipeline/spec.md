## MODIFIED Requirements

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
