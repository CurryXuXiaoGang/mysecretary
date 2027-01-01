## 1. 接口

- [ ] 1.1 把后台令牌检查挪成守卫；`./node_modules/.bin/vitest run src/plugins/market/owner-todo.http.spec.ts` 仍全过
- [ ] 1.2 先写 `src/owner/owner-insights.http.spec.ts`（认证、字段、口径、off/none、上限、日志），跑一遍确认失败
- [ ] 1.3 实现三个接口和句子并注册到应用；`./node_modules/.bin/vitest run src/owner` 全过

## 2. 文档和检查

- [ ] 2.1 更新 `openspec/arch.md`、`openspec/prd.md`、`docs/architecture.md`、`docs/configuration.md`；对照代码读一遍
- [ ] 2.2 `openspec validate add-owner-insights --strict`、`tsc --noEmit -p tsconfig.build.json`、后端全量测试通过
- [ ] 2.3 独立评审一遍，处理意见
