## 1. 后端

- [x] 1.1 先写失败测试 `common/db-error.spec.ts`（真库：半个表情、类型转换、唯一约束、带引号字面值的语句、包在 cause 里）和真起应用的 HTTP 用例。验证：改代码前因日志含原文而失败
- [x] 1.2 实现 `common/db-error.ts` 并在 `app.setup.ts` 引入；收窄开发环境的 TypeORM 日志。验证：上述测试、后端全量测试、`tsc --noEmit -p tsconfig.build.json`、lint

## 2. 分诊

- [x] 2.1 在 `redact.test.mjs` 先写失败测试（小写多行、JSON 写法、认不出的写法扣留、普通措辞不误扣），再改 `redact.mjs`。验证：`node --test deploy/lambda/error-triage/*.test.mjs` 全过

## 3. 发布（合并之后）

- [x] 3.1 后端随合并自动部署。验证：流水线成功，健康检查通过 2027-01-01 归档时核对：#162 合并后的后端部署流水线成功。
- [x] 3.2 运维人员用管理员凭证运行 `deploy/deploy.sh ops`。验证：命令成功，分诊函数代码已更新 2027-01-01 归档时核对：线上分诊函数的代码哈希和当前源码打出的包一致。
