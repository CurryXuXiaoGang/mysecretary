# 实施计划：换语言后用过的方案继续可用

Spec：同目录 `specs/plugin/goal-plans/spec.md`、`specs/plugin/catalog/spec.md`；做法：`design.md`。

## Global Constraints

- 只改 `backend/`。不改 `web/`、`frontend/`，不加迁移、配置和接口。
- 「用过」= 该账户现在装着这份方案，或有任何一个任务（任何状态）记着它（`tasks.plan_id`）。所有查询带 `user_id`。
- 用过的方案换语言后内容保持方案原语言，不翻译。没用过的按语言过滤，请求返回 404。
- 飞书笔记和自建插件的可见规则不变。
- 先写失败的测试，确认按预期原因失败，再写实现。注释和测试名用中文，跟现有风格一致。
- 测试用 `cd backend && ./node_modules/.bin/vitest run <文件>`（别用 npx vitest）；本机有 Postgres，连库测试必须真的跑起来、不能是 skipped。
- 类型检查：`cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`；lint：`npm run lint`。
- 提交信息末尾加一行 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。不要 push。仓库公开，测试数据不放真实个人信息。

## Task 1: GoalPlanCatalog.usableFor 不再比较语言

**Files:** `backend/src/plugins/goal-plans/goal-plan.catalog.ts`；测试 `goal-plan.provider.spec.ts`、`backend/src/chat/llm.service.goal-plan.spec.ts`、`backend/src/batch-compute/batch-compute.service.spec.ts`。

`usableFor(planId, audience)` 改为：方案存在且该用户装着就返回方案，不管 `audience.language`。

```ts
  async usableFor(planId: string, audience: PluginAudience): Promise<GoalPlan | null> {
    const plan = this.get(planId);
    if (!plan) return null;
    const installed = await this.installations.isInstalled(audience.userId, planId);
    return installed ? plan : null;
  }
```

测试（聊天和夜间排期两处用**真的** `GoalPlanCatalog`，安装服务用替身，这样改实现前它们会红）：

- `goal-plan.provider.spec.ts` 里现有「usableFor: 语言不符 → null」改为「语言不同但装着 → 返回方案」；「语言不同且没装 → null」。
- 聊天：用户语言 `en`、装着中文方案、父目标记着它：`decompose_task` 子任务没指明练习时返回 `error` 且不建任务；指明了时任务标题、预估时长、备注是方案的中文原文。
- 夜间排期：用户语言 `en`、装着中文方案、目标记着它：照方案补出任务，标题和备注是方案原文（可参照该文件里已有的 FAKE_PLAN 用例，把 fake catalog 换成真的）。

## Task 2: 插件目录里用过的方案继续可见

**Files:** `plugins/plugin.types.ts`、`plugins/plugin-directory.ts`、`plugins/plugin-installations.service.ts`、`plugins/plugin-registry.ts`（仅测试账户分支需要时）、`plugins/goal-plans/goal-plan.provider.ts`；测试 `goal-plan.provider.spec.ts`、`plugin-directory.spec.ts`、一个走真 HTTP 的测试（参照 `plugins.catalog.http.spec.ts` 和 `plugins/testing/plugins-http-fixture.ts`；fixture 的实体清单可能要加 `Task`）。

接口：

```ts
// plugin.types.ts
export interface PluginAudience { userId: string; language: Language; usedPluginIds?: ReadonlySet<string> }

// plugin-installations.service.ts：装过的编号加任务上记过的方案编号，一条查询
async usedIds(userId: string): Promise<Set<string>>
// SELECT plugin_id AS id FROM plugin_installations WHERE user_id = $1
// UNION SELECT plan_id FROM tasks WHERE user_id = $1 AND plan_id IS NOT NULL

// goal-plan.provider.ts
isAvailableTo(a) { return a.language === this.plan.language || a.usedPluginIds?.has(this.plan.id) === true; }
```

- `PluginDirectory` 的 `available`、`getAvailable`（官方编号那条路）、`catalog` 在交给登记处前把 `usedPluginIds` 放进 audience。`u-` 开头的自建插件路径不需要查。
- `PluginRegistry.availableTo` 的测试账户分支现在按主人编号重新构造 audience，会丢掉 `usedPluginIds`：改成 `{ ...audience, userId }`。`usedPluginIds` 是测试账户自己的。不要在登记处对 `usedPluginIds` 做统一放行（那会绕过飞书笔记的白名单）。

测试覆盖增量规格的场景：

- 走 HTTP：中文装着、界面 `en` → 列表里有且已安装、名字仍中文、详情和插件页 200；装过又卸载、有目标记着、`en` → 列表里有（未安装）、能重新安装；没装也没任务、`en` → 不在列表、详情 404；别的用户装过或记过不算。
- 测试账户：按测试账户自己装过的算；主人装过、测试账户没装过时，测试账户在 `en` 下看不到。
- 飞书笔记和自建插件现有的可见性测试不改断言且通过。
