## 1. 接口

- [x] 1.1 先写 HTTP 测试（认证各种拒绝、字段、顺序、上限、测试账户、日志不带内容），跑一遍确认失败
- [x] 1.2 实现接口并注册；`./node_modules/.bin/vitest run src/plugins/market` 全过
- [x] 1.3 在 `users/account-events.http.spec.ts` 补：后台令牌访问普通接口、注销通知接口都是 401

## 2. 文档和检查

- [x] 2.1 更新 `openspec/arch.md`、`docs/architecture.md`、`docs/configuration.md`；对照代码读一遍
- [x] 2.2 `openspec validate add-owner-console --strict`、`tsc --noEmit -p tsconfig.build.json`、后端全量测试通过（本机 `chat.plugin-question.spec.ts` 一条在干净的 main 上也失败，以流水线为准）
