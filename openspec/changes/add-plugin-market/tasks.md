## 1. 市场的数据和服务

- [ ] 1.1 迁移、实体、申请上架（源插件、作者名、文字检查、记录项只许加、撤回、状态查询），验证：`market-submission` 测试和迁移可重复执行测试通过
- [ ] 1.2 `recipe` 种类（`source`、`parse`、`toProvider`、`reviewFacts`、`checkUpgrade`、`retire`、`trial`），验证：`recipe-kind` 测试通过
- [ ] 1.3 审核和下架（通过、不通过、版本对不上、两种下架、删原件、问题反映），验证：`market-review` 测试通过

## 2. 目录、装卸和接口

- [ ] 2.1 `PluginDirectory` 查 `m-` 插件、名单和上架检查、统计记 `custom`，验证：`market-directory` 测试通过
- [ ] 2.2 市场列表、作者、反映问题接口和详情的 `market` 字段，验证：`market.http` 测试通过

## 3. 审核页

- [ ] 3.1 `market-review` 页面和动作，验证：`review-page.http` 测试通过，非审核账户 404

## 4. 隔离和注销

- [ ] 4.1 进提示词的文字标来源、本轮拦截，验证：用假模型的恶意插件包测试，任务不变、读不到别人的记录
- [ ] 4.2 作者注销清除，验证：注销测试里作者编号、名字、提示词都查不到，装的人记录还在

- [ ] 4.3 计划停用：夜间不排不拆、任务详情 `planStopped`、两端提示，验证：`plan-continue` 和 `market.http` 测试通过
- [ ] 4.4 审核页「改了的地方」和常驻文字，验证：`market.http` 测试通过

## 5. 网页

- [ ] 5.1 列表页市场切换和搜索、详情页作者区和反映问题、审核入口，验证：对照 `mockups/plugin-list.html` ①–④ 和详情线框，vitest 通过
- [ ] 5.2 在浏览器里实际走一遍（电脑宽度和手机宽度），验证：截图

## 6. 手机

- [ ] 6.1 同 5.1，验证：对照同一份原型，`flutter test` 相关文件通过
- [ ] 6.2 在模拟器里实际走一遍，验证：截图

## 7. 收尾

- [ ] 7.1 配置示例、部署说明、prd.md、arch.md、docs（最后一次 rebase 之后），验证：`openspec validate --strict`、CI 全绿
