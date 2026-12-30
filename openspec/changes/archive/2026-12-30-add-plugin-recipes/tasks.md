## 1. 数据库

- [x] 1.1 迁移和实体：新增 `backend/migrations/2026-12-24-user-plugins.sql`，建 `user_plugins`（`id varchar(10)` 主键、`user_id bigint`、`package jsonb`、`created_at`、`updated_at`，索引 `user_id`）、`plugin_records`（`id bigserial`、`user_id`、`plugin_id varchar(40)`、`day date`、`data jsonb`、`created_at`，索引 `(user_id, plugin_id, day desc)`）、`plugin_daily_content`（主键 `(user_id, plugin_id, day)`、`body text`、`settings_hash varchar(64)`、`created_at`），都用 `IF NOT EXISTS`；三个实体。验证：`cd backend && npx vitest run src/plugins/recipes/user-plugins.migration.spec.ts` 通过——三张表和索引存在，连续执行两次不报错
- [x] 1.2 注销清理：`account-purge.service.ts` 的清理列表加这三张表。验证：`npx vitest run src/users/account-purge.service.spec.ts` 新增用例通过——注销后这个用户在三张表里没有数据，其他用户的不受影响

## 2. 插件包

- [x] 2.1 插件包检查：`plugins/recipes/recipe-package.ts` 用 zod 实现规格「插件包的内容与检查」的全部规则，不合格时返回 `{ path, reason }` 列表，`reason` 用 `messages.ts` 的 `recipe.invalid.*` 按语言出中英文；编号生成 `u-` 加 8 位。验证：`npx vitest run src/plugins/recipes/recipe-package.spec.ts` 通过——每条规则各一个不合格样例，原因写对且中英文都有；合格样例通过
- [x] 2.2 生成登记内容：`recipe-manifest.ts` 的 `buildRecipeManifest()` 按规格「由插件包生成详情页文字」生成 `kind: 'recipe'`、"它会""它碰不到""数据存在哪"和扣点那一段（中英文）；`plugin-registry.ts` 导出单个插件可用的登记检查，并拒绝 `u-` 开头的官方插件编号；`PluginKind` 加 `recipe`。验证：`npx vitest run src/plugins/recipes/recipe-manifest.spec.ts src/plugins/plugin-registry.spec.ts` 通过——固定文字与规格逐字一致；生成的登记内容通过登记检查；规格里两个场景各一个用例
- [x] 2.3 模板：`recipe-templates.ts` 定义规格「模板」的五个模板（中英文）。验证：`npx vitest run src/plugins/recipes/recipe-templates.spec.ts` 通过——除了留空让用户填的项，每个模板补上示例内容后都能通过 2.1 的检查；打卡本的预填内容与规格一致

## 3. 记录本

- [x] 3.1 记录本服务：`recipe-records.service.ts` 按 `(user_id, plugin_id)` 读写记录，写入前按字段类型检查，5000 条上限；每日内容缓存按 `(user_id, plugin_id, day)` 存取，`settings_hash` 对不上时作废。验证：`npx vitest run src/plugins/recipes/recipe-records.service.spec.ts` 通过（真的连库）——规格 `plugin/storage`「插件记录本」两个场景、「每日内容缓存」场景；读不到别的插件的记录
- [x] 3.2 卸载和删除时清理：卸载删记录和缓存、保留插件包；删除删全部，同一个事务。验证：同一测试文件新增用例通过——规格「卸载、删除和注销时清理」的"卸载后再装是空的"

## 4. 执行器

- [x] 4.1 作者提示词单独运行：`recipe-model.ts` 的 `runAuthorPrompt()` 用注入的 `RECIPE_CHAT_MODEL`，消息只有外层说明、作者提示词、材料和可选的记录，不绑定任何工具；"让模型写"截到 800 字，"建议任务"解析并过滤最多 10 条。验证：`npx vitest run src/plugins/recipes/recipe-model.spec.ts` 通过——假模型收到的消息里没有秘书提示词、没有工具；规格「提示词里写了越权的话」场景；不合格建议被丢掉
- [x] 4.2 四种本事：`RecipeProvider` 的能力名、说明（≤ 200 字）、由字段拼出的参数和行为按规格「秘书的本事」；"记一条"算改动数据，日期只能是今天或之前 30 天。验证：`npx vitest run src/plugins/recipes/recipe.provider.spec.ts` 通过——规格「记一条」「看最近」「建议任务不写任务」三个场景；卡片通过 `validateChatCard`
- [x] 4.3 扣点：用模型的本事和每日卡片先查余额、成功后按输出扣点、失败不扣。验证：同一测试文件新增用例通过——规格「余额不够」「失败不扣点」两个场景
- [x] 4.4 每日卡片：内容池按顺序 / 随机（同一天同一条）、模型写（一天一次、用缓存）、记录本汇总（今天条数、数字字段今天和本周合计、是/否字段连续天数）。验证：同一测试文件新增用例通过——规格两个场景；汇总在跨周、今天还没记时算对
- [x] 4.5 插件页和动作：最近 50 条记录、点一条出删除确认（`pick_record` / `delete_record` / `cancel`）、内容池、一段说明；`onUninstall` 调 3.2 的清理。验证：同一测试文件新增用例通过——页面通过 `validatePage`；规格「删除一条记录要确认」场景
- [x] 4.6 读取自建插件和读不出来的插件包：`user-plugins.service.ts` 按用户读出插件包、做成 `RecipeProvider`，检查不合格的跳过并记 ERROR，不影响其他插件。验证：`npx vitest run src/plugins/recipes/user-plugins.service.spec.ts` 通过（真的连库）——规格「一个坏了不影响别的」场景

## 5. 接入插件框架

- [x] 5.1 `PluginDirectory`：`available(audience)` 返回官方可用的加这个用户的自建插件（跳过读不出来的），`getAvailable(id, audience)` 按编号查；自建插件只对主人可用，不看语言。验证：`npx vitest run src/plugins/plugin-directory.spec.ts` 通过——规格「别人看不到」场景；改了界面语言仍可用
- [x] 5.2 改调用点：`plugins.controller.ts`（目录、详情、安装、卸载、插件页、动作、连接开始和断开）、`plugin-runtime.ts`、`plugin-chat.bridge.ts`、`plugin-connection.service.ts` 改用 `PluginDirectory`；一次请求里自建插件只读一次库；目录项加 `mine`、`needsFix`。验证：`npx vitest run src/plugins` 全部通过（原有用例不改断言），新增：目录同时返回官方和自建插件、`mine` 正确（规格 `plugin/catalog` 两个场景）；别人的编号返回"插件不存在"；自建插件的能力出现在聊天工具里、每日卡片出现在每日卡片接口里

## 6. 接口

- [x] 6.1 `GET /plugins/builder`：返回 `canCreate`、模板、8 种颜色、上限（含单位 4、选项 8）；白名单配置 `user_plugins.allowed_user_ids`（编号数组或 `["*"]`）；接口写在 `plugins.controller.ts` 里、`@Get(':id')` 之前。验证：`npx vitest run src/plugins/recipes/user-plugins.http.spec.ts` 通过——白名单内外 `canCreate` 正确，`"*"` 时都为真；请求 `/plugins/builder` 拿到的是 builder 内容，不是"插件不存在"
- [x] 6.2 新建、预览：`POST /plugins/mine/preview`（不调模型、不扣点、不写库）和 `POST /plugins/mine`（检查、20 个上限、生成编号、自动安装）；不在白名单返回无权限。验证：同一测试文件新增用例通过——规格 `plugin/builder`「不在白名单调用接口被拒」「预览不扣点」「保存后自动装上」「到 20 个上限」
- [x] 6.3 编辑、删除：`GET/PUT/DELETE /plugins/mine/:id`，只有主人；`PUT` 按编辑规则（有记录时字段不能删、不能改类型），当天的每日缓存不在这里删，靠 3.1 的 `settings_hash` 自动作废；`DELETE` 不看白名单。验证：同一测试文件新增用例通过——规格「有记录时不能删字段」「确认后才删」（接口层：删除后插件和记录都不在）；别人的编号返回"插件不存在"
- [x] 6.4 测试账户按主人放行新建：`canCreate` 对测试账户（`isTest`）看 `test_account.owner_user_ids` 里有没有人在 `user_plugins.allowed_user_ids` 里（或名单是 `"*"`），`GET /plugins/builder`、预览、新建、编辑都按这个判断；`deploy/README.md`「自建插件」和 `docs/configuration.md` 写明测试账户不用写进名单。验证：`npx vitest run src/plugins/recipes/user-plugins.http.spec.ts` 新增用例通过——规格「主人能新建，测试账户也能」「主人都不能新建」

## 7. 聊天

- [x] 7.1 建议任务规则：系统提示词中英文各加一条"插件给出建议任务时，先逐条问用户，用户同意后再用 create_task 建"，放在联网搜索那一节之后、单独一节（不联网时编号 13，联网时 19），更新提示词基准文件。验证：`npx vitest run src/chat/llm.service.prompt.spec.ts src/chat/prompts` 通过——中英文都含这句，基准文件的差异只有新加的这一节（节标题和这一条规则）

## 8. 前端

- [x] 8.1 模型和接口：`PluginSummary` 加 `mine`、`needsFix`；新增 `RecipeDraft`（与插件包同构的 `toJson`/`fromJson`）和 `BuilderInfo`；`ApiService` 加六个接口。验证：`cd frontend && flutter test test/plugin_models_test.dart test/plugin_api_test.dart` 新增用例通过
- [x] 8.2 列表和详情：`canCreate` 时列表页右上角"新建插件"；"我建的""需要修改"标签（ARB 中英文）；自建插件详情页加"编辑""删除"，删除用内联确认（"删除后，这个插件和它记下的内容都会删除"）；设置里的"已安装插件"页不改。验证：`flutter test test/plugin_catalog_pages_test.dart` 新增用例通过；对照 design.md 线框 [F1] 核对编号 1、2、3，线框 [F2] 核对编号 4、5、6
- [x] 8.3 表单骨架和前两步：路由 `/plugins/new`、`/plugins/:id/edit`；`PluginBuilderPage` 按引导页的写法分七步；选模板、基本信息（颜色圆点、图标字输入、字数提示和本地预览）。验证：`flutter test test/plugin_builder_page_test.dart` 通过——选模板后预填正确；名字第 13 个字当场提示；对照 design.md 线框 [F3] 和 `mockups/plugin-builder-page.html` 核对编号 7、8、9
- [x] 8.4 记录本、本事、每日卡片、插件页四步：字段编辑（类型、单位、选项）、本事编辑（做法、什么时候用、可选的例句"你可以这样说"、提示词、带最近几天记录）、每日卡片来源、插件页显示什么；每步本地预览；编辑时有记录的字段不能删、不能改类型（按后端返回的提示）。验证：同一测试文件新增用例通过；对照线框 [F3] 和 `mockups/plugin-builder-page.html` 核对编号 10、11、12
- [x] 8.5 预览和保存：最后一步调预览接口，四个标签页显示详情页、插件页、每日卡片、聊天例句；保存成功进详情页，失败显示后端给的原因。验证：同一测试文件新增用例通过；对照线框 [F3] 和 `mockups/plugin-builder-page.html` 核对编号 13

## 9. 文档

- [x] 9.1 基线：`openspec/prd.md` 写明插件分官方插件和用户自建插件、自建插件先只开白名单；`openspec/design.md` 第 3 节页面清单加 `/plugins/new`、`/plugins/:id/edit`，第 5 节插件界面约定加自建插件的入口、"我建的""需要修改"标签和编辑删除；`openspec/arch.md` 的 `plugins` 职责加自建插件和记录本，红线"插件拿不到任务"补"秘书调用插件时传什么由秘书决定，作者提示词单独运行、没有工具"。验证：`grep -n "自建插件" openspec/prd.md openspec/design.md openspec/arch.md` 三个文件都有结果，`grep -n "/plugins/new" openspec/design.md` 有结果
- [x] 9.2 其他文档：`docs/database.md`（三张表）、`docs/architecture.md`（`PluginDirectory`、执行器）、`docs/agent-architecture.md`（自建插件的四种能力和建议任务规则）、`deploy/README.md`（迁移文件和 `user_plugins.allowed_user_ids`）。验证：`grep -n "plugin_records" docs/database.md`、`grep -n "allowed_user_ids" deploy/README.md`、`grep -n "suggest_tasks" docs/agent-architecture.md` 都有结果

## 10. 整体验证与上线

- [x] 10.1 整体通过（前后端按顺序跑，不并行）：`cd backend && npm test && npm run lint && npm run build`，然后 `cd frontend && dart analyze --no-fatal-warnings && flutter test`，`openspec validate add-plugin-recipes --strict`。验证：全部成功，lint 警告数不超过 main
- [x] 10.2 上线配置（需要开发者）：线上配置加 `user_plugins.allowed_user_ids`（先只填开发者自己的编号），上传前先拉线上真值对比。验证：开发者确认已上传，线上 `GET /plugins/builder` 对开发者账号 `canCreate` 为真（2026-12-24 上传生效；2026-12-29 那次把名单带丢过，当晚已加回，主人在网页和 App 上都能新建插件。）
- [ ] 10.3 真机验收（需要开发者）：用模板建出周报起草助手（问答助手）、习惯打卡墙（打卡本）、碎片任务收集箱（收集箱）、三餐热量日记（记录本）、每日一句，用几天；秘书在该用的时候调用、记录出现在插件页且能删、每日卡片每天一张；说"把收集箱整理一下"时秘书先列出建议、这一轮不建任何任务，回答"第一条和第三条，明天下午"后只建这两条（规格 `chat/assistant-behavior` 的两个场景）；换不在白名单的账号看不到"新建插件"和别人的插件。验证：开发者逐条确认（归档时未完成：2026-12-30 主人让先归档，真机上还没有逐项确认，以后验收。）
- [x] 10.4 归档：顺序为 `add-plugin-framework` → `add-feishu-notes-plugin` → `add-goal-plans` → 本变更。验证：前三个都归档后才归档本变更；归档后 `openspec validate --all` 通过（2026-12-30）
