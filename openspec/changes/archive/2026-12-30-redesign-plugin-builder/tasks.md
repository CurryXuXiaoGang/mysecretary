## 1. 插件包和数据库

- [x] 1.1 迁移：新增 `backend/migrations/2026-12-25-plugin-daily-pool.sql`，给 `plugin_daily_content` 加可空列 `pool_pos integer`、`pool_round integer`，用 `ADD COLUMN IF NOT EXISTS`；实体同步。验证：`cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/user-plugins.migration.spec.ts` 新增用例通过（真的连库）——两列存在，连续执行两次不报错，原有的行还在、两列为空
- [x] 1.2 插件包检查：数字字段可带 `agg`（`sum` / `latest`）；本事只有例句时生成"什么时候用"（中英文句式），两样都没有时不合格；所有文字去掉首尾空格；`GET /plugins/mine/:id` 返回前去掉按例句生成的"什么时候用"。验证：`vitest run src/plugins/recipes/recipe-package.spec.ts src/plugins/recipes/user-plugins.http.spec.ts` 通过——规格「只写了例句」「名字只有空格」；没有 `agg` 的旧插件包照常合格；用户自己写过的"什么时候用"原样返回
- [x] 1.3 不合格原因换成大白话：`messages.ts` 的 `recipe.*` 中英文。验证：`recipe-package.spec.ts` 里逐条断言新文字；新增用例扫一遍 `recipe.*` 的全部文字，中文没有"内容池""提示词""记录本""插件页""模型"，英文没有 "pool"、"prompt"、"record book"、"plugin page"、"model"

## 2. 执行器

- [x] 2.1 详情页文字：`recipe-texts.ts`、`recipe-manifest.ts` 按规格「由插件包生成详情页文字」，有例句用例句写；同时有"建议任务"时"记一条"的能力说明写明只存下来、不建任务。验证：`vitest run src/plugins/recipes/recipe-manifest.spec.ts` 通过——固定文字与规格逐字一致，规格「没有例句的旧插件」；例句和"什么时候用"都取最长时，中英文能力说明不超过 200 个字符
- [x] 2.2 单独调用模型的输入：用户消息里加今天的日期和星期（按用户时区），记录按字段名给，"建议任务"带上还存着的全部记录（最多 50 条，超过时说明）。验证：`vitest run src/plugins/recipes/recipe-model.spec.ts src/plugins/recipes/recipe.provider.spec.ts` 通过——规格「知道今天是几号」场景；输入里没有 `f1` 这样的编号；外层说明和"没有工具"的原有断言不变
- [x] 2.3 看最近：按 `agg` 给每天的数，加起来的再给总数，都按这几天的全部记录算；卡片最后一句改成点"打开插件"看全部。验证：`recipe.provider.spec.ts` 新增用例——规格「只看最近一次的数字不加起来」「记得多的时候合计也是全的」（60 条，真的连库）
- [x] 2.4 让模型写：结果卡片的文字积木带 `copyable`，交给秘书的结果写明只回一句话；`plugin-output.ts` 的 `text` 积木允许这个标记。验证：`vitest run src/plugins/plugin-output.spec.ts src/plugins/recipes/recipe.provider.spec.ts` 通过——带标记的卡片通过检查且标记保留，别的卡片没有标记；结果里有"只回一句话"的说明（规格「写好的内容不重复一遍」，秘书是否照做在 9.2 看）
- [x] 2.5 收集箱：`suggest_tasks` 不附卡片，结果要求在回复里带序号逐条列出；有记录本和建议任务时自动多 `list_records`、`remove_records`。验证：`recipe.provider.spec.ts`、`recipe-records.service.spec.ts` 新增用例（真的连库）——规格「拿走建成任务的几条」「别人的编号拿不走」「问还有什么没安排」；能力总数不超过 5，登记检查通过
- [x] 2.6 自己写好的内容：按 `pool_pos`、`pool_round` 往后出，打乱时一轮不重复。验证：`recipe.provider.spec.ts`、`recipe-records.service.spec.ts` 新增用例（真的连库）——规格「从第一条开始」「没打开的日子不跳过」「内容池同一天是同一条」「当天改了内容不会跳过」；同时取两次只往后一条；打乱走完两轮，每轮每条各一次，两轮交界不重复
- [x] 2.7 汇总和 AI 每天写的卡片：汇总说昨天和那一周，按字段类型和 `agg`；让 AI 写时带最近 7 天写过的内容，卡片带 `copyable`。验证：`recipe.provider.spec.ts` 新增用例——规格「早上说的是昨天」「周一说上周」「每天现写的不重样」；是/否字段、只有文字字段、昨天没记、一周没记四种各一个用例
- [x] 2.8 插件页：简介后面一行可以怎么说；没有记录时写明说哪句话就会记；要记的只有一个文字字段时，记录和"已记下"卡片都不写字段名。验证：`recipe.provider.spec.ts` 新增用例——规格「还没有记录」；页面通过 `validatePage`；对照 design.md 线框 [F3] 编号 2、3

## 3. 接口

- [x] 3.1 用途和例子：新增 `recipe-purposes.ts`（四类用途、全部例子，中英文），`GET /plugins/builder` 用 `purposes` 换掉 `templates`，删掉 `recipe-templates.ts` 和它的测试。验证：`vitest run src/plugins/recipes/recipe-purposes.spec.ts src/plugins/recipes/user-plugins.http.spec.ts` 通过——每个例子的内容与规格「每一类问什么」一致；除"自己定""自己写"外，每个例子不改任何内容就能通过插件包检查（"每天给我一条"补上内容后）；文字不超过上限
- [x] 3.2 预览按场合返回：`POST /plugins/mine/preview` 返回 `scenes`，示例从例句里取数字、选项和冒号后面的内容。验证：`user-plugins.http.spec.ts` 新增用例——规格「示例和说的话对得上」「预览不扣点」；四类用途各一个用例，场合的顺序和内容对照 `mockups/plugin-builder-page.html`；三张表里没有多出数据
- [x] 3.3 试写：新增 `POST /plugins/mine/try`。验证：`user-plugins.http.spec.ts` 新增用例——规格「试写成功」「试写时点数不够」（402，不调模型）「试写失败不扣点」（502，文字写明没有扣点）；不在白名单返回 403；要求超长返回 400

## 4. 聊天

- [x] 4.1 建议任务规则加一句：建好之后，来自插件里存着的内容时把建好的那几条从插件里拿走，没建的留着；同时要求建议带序号写在回复里。中英文都改，更新两个中文基准文件。验证：`vitest run src/chat/prompts src/chat/llm.service.prompt.spec.ts` 通过，基准文件只有这一条规则变了（规格「建好的拿走，没建的留着」，秘书是否照做在 9.2 看）；英文说明里写好之后的回复（"Here it is."）不会被 `claim-guard` 当成声称办好（`claim-guard` 的测试加一条）

## 5. 前端：数据和卡片

- [x] 5.1 模型和接口：`BuilderInfo.purposes`、场合、`agg`、`TextBlock.copyable`；`ApiService` 加试写，预览换成场合；没有 `purposes` 时按不能新建处理。验证：`cd frontend && flutter test test/plugin_models_test.dart test/plugin_api_test.dart` 新增用例通过——不认识的用途、场合跳过不报错
- [x] 5.2 复制：聊天卡片和插件页里带标记的文字下方显示"复制"，点了提示"已复制"（用 `add-copy-actions` 的 `copyTextWithToast` 和文字键）。验证：`flutter test test/plugin_block_view_test.dart test/message_bubble_plugin_card_test.dart` 新增用例通过——规格「复制一段文字」「没有标明的文字」；对照 design.md 线框 [F2] 编号 3

## 6. 前端：新建和编辑插件

- [x] 6.1 `builder_flow.dart`：每类用途的步骤、每一步的检查、代填、按 `path` 找到那一步、认出是哪类用途。验证：新增 `test/plugin_builder_flow_test.dart` 通过——每条检查规则一个用例；规格「只写了名字和一项」「改过的不再自动变」；四类例子都能认回自己的用途，混着搭的认不出
- [x] 6.2 页面框架和第一步：选用途直接进第 2 步，进度和步数按这一类算，返回箭头和 Android 返回等同于"上一步"，没填好时按钮上方写还差什么。验证：`flutter test test/plugin_builder_page_test.dart`（随新流程重写）通过——规格「只问这一类需要的」「没填就点不了下一步」「App 不认识的用途」；对照 `mockups/plugin-builder-page.html` 编号 4、8
- [x] 6.3 记东西：例子、名字和代填的那一行、要记的几项（含"加起来 / 只看最近一次"）、两句话、每天看一眼。验证：同一测试文件新增用例——规格「点一个现成的例子」「输入时提示超长」；对照编号 5、6、7、9、10
- [x] 6.4 每天给我一条：内容从哪来、写内容和怎么出、写给 AI 的要求。验证：同一测试文件新增用例——两种来源各走一遍，条数和"够几天"正确；对照编号 14
- [x] 6.5 帮我写东西和试写：例子、要求、怎么说、试写一次（每天给我一条的 AI 要求那一步共用）。验证：同一测试文件新增用例——规格「切换例子不丢内容」「试写时点数不够」；写的时候按钮不可点，要求改了之后旧结果不再使用；对照编号 5、13
- [x] 6.6 先存着，回头再安排。验证：同一测试文件新增用例——规格「全部用预填的内容」；对照编号 9
- [x] 6.7 最后一步：按场合画，AI 写的内容用试写结果或占位文字；保存；后端返回的原因逐条显示，"去改"回到那一步。验证：同一测试文件新增用例——规格「后端发现的问题能直接去改」；四类用途的场合都画得出来；对照编号 11
- [x] 6.8 更多设置：一页全部选项，改完回到最后一步重新生成。验证：同一测试文件新增用例——规格「混着搭」；对照编号 12
- [x] 6.9 编辑：认出用途就从第 2 步开始，认不出直接进"更多设置"；有记录时锁住已有的项；删掉旧的七步组件。验证：同一测试文件新增用例——规格「按用途打开」「混着搭过的插件」「有记录时不能删字段」；`grep -rn "template_step\|abilities_step\|page_step\|preview_step" frontend/lib` 没有结果

## 7. 文字

- [x] 7.1 新建、编辑、插件详情页的中英文文字：删掉不再用的 `pluginBuilder*` 键。验证：`flutter test test/l10n_parity_test.dart` 通过；新增用例扫 `pluginBuilder*` 的全部文字，没有 1.3 里列的那几个词；`dart analyze --no-fatal-warnings` 没有错误和警告

## 8. 文档和收尾

- [x] 8.1 基线：`openspec/design.md` 第 3 节 `/plugins/new`、`/plugins/:id/edit` 两行改成按用途走，第 4c 节加"AI 写好的内容直接看得见的复制"；`openspec/arch.md` 的 `plugins` 一行"模板"改成"用途和例子"；`openspec/prd.md` 能力地图 `plugin` 行加本变更的规格位置。验证：`grep -n "七步" openspec/design.md` 没有结果，`grep -n "redesign-plugin-builder" openspec/prd.md` 有结果
- [x] 8.2 其他文档：`docs/agent-architecture.md`（两项自动的能力、建议任务规则）、`docs/architecture.md`（试写接口）、`docs/database.md` 和 `deploy/README.md`（两列、迁移文件）。验证：`grep -n "remove_records" docs/agent-architecture.md`、`grep -n "mine/try" docs/architecture.md`、`grep -n "2026-12-25-plugin-daily-pool" docs/database.md deploy/README.md` 都有结果
- [x] 8.3 收尾（执行时逐个任务审查攒下的几处）：AI 写出空的内容按没写出来处理，不出空卡片、不扣点；试写写完才发现余额不够扣时按点数不够处理；一条回复已有 3 张卡片时告诉秘书这张没显示、把内容写进回复；AI 写的内容和插件页标题截短时不把 emoji 切成两半；提示怎么记时用第一个写了例句的"记一条"；秘书拿走建好的几条时按内容对、对不上不拿，撤销时说明拿走的不会回来；补上英文原因、特殊字符、周日和跨年汇总等用例。整体审查之后又加：建议里写得不对的只去掉那一项、标题留下，没列完的写明还有没列的；AI 写的上限放到 2000 字，超了在末尾写明；问"这周""上周"从周一算起；只动了插件内容时不撤更早的任务修改，防编造的纠正提示也不催它去撤；AI 每天现写时，没写完又来取的等同一份；写好的内容里只有空格的行当作没有；读不出来的旧插件改完，旧记录还在原来的名目下。验证：`cd backend && ./node_modules/.bin/vitest run src/plugins src/chat/llm.service.plugins.spec.ts src/chat/prompts` 通过，新增用例先失败再通过（规格「写出来是空的」「第四张卡片」「撤销之后」，秘书是否照做在 9.2 看）
- [x] 8.4 前端收尾（执行时逐个任务审查攒下的几处）：从现成的例子改成别的内容后，简介跟着变，不再写着原来的；换了界面语言，第一步跟着换；因为有错展开的编辑区，改好了不自己收起；320 宽的小屏和大字号放得下；保存没成时滚回去、看得到原因；试写的结果、没写出来的原因和当时给的内容跟着点的那个例子走；用途卡读屏认得出是按钮；界面语言和插件语言不同时也能编辑、保存；"更多设置"里选"不记东西"不会卡住；以前建的插件什么都不改就保存，内容不变；每日卡片画出来了才算今天显示过；整体审查之后又加："整理成任务"默认带上存着的内容，点错"不记东西"再点回来不会没了，没带时最后一步如实画；英文插件的图标字母用联想键盘也打得进去；颜色点得准、读屏念得出；建满 20 个一进来就说；"新建插件"没取到时下次进来再取；每条检查规则都有用例。验证：`cd frontend && flutter test test/plugin_builder_flow_test.dart test/plugin_builder_page_test.dart test/plugin_models_test.dart test/plugin_api_test.dart test/l10n_parity_test.dart test/chat_daily_cards_test.dart test/chat_daily_cards_page_test.dart test/plugin_builder_provider_test.dart test/plugin_block_view_test.dart` 通过，新增用例先失败再通过（规格「能代填的先代填」「第一步选用途」「每一步当场检查」「试写一次」）

## 9. 整体验证与上线

- [x] 9.1 整体通过（前后端按顺序跑，不并行）：`cd backend && npm test && npm run lint && npm run build && npx tsc --noEmit -p tsconfig.build.json`，然后 `cd frontend && dart analyze --no-fatal-warnings && flutter test`，`openspec validate redesign-plugin-builder --strict`。验证：全部成功，lint 警告数不超过 main；用应用真实的模块配置连本机库启动后端，请求一次 `GET /plugins/builder` 和 `GET /plugins` 都成功（上次漏登记实体，只有真启动才看得出来）
- [ ] 9.2 真机验收（需要开发者，和 `add-plugin-recipes` 的 10.3 一起做）：装上新版 App，四类各建一个，每一类都一路用到第二天。逐条看：没填时每一步当场提示；周报能试写、能复制；收集箱整理时先列出来问、同意后才建、建好的拿走、没建的还在；第二天的卡片说的是昨天，自己写的内容从第一条开始；用"更多设置"混着搭一个，再编辑；浅色、深色各看一遍；切到英文界面建一个。验证：开发者逐条确认（归档时未完成：2026-12-30 主人让先归档，真机上还没有逐项确认，以后验收。）
- [x] 9.3 归档：顺序为 `add-plugin-framework` → `add-feishu-notes-plugin` → `add-goal-plans` → `add-plugin-recipes` → 本变更。验证：前四个都归档后才归档本变更；归档后 `openspec validate --all` 通过（2026-12-30）
