## 1. 后端：图这种积木和算法

- [x] 1.1 `plugins/plugin-output.ts` 新增积木 `chart`（字段见 design.md 决定 1），插件页和聊天卡片都允许。验证：`cd backend && ./node_modules/.bin/vitest run src/plugins/plugin-output.spec.ts` 通过——三种图各一份合格的原样通过；规格 `plugin/page`「图里的日期不对」；日期乱序、同一天两个数、超过 62 天、折线没有刻度、刻度没包住数、`month` 带了刻度，各一例不合格；多余的字段被去掉；允许的积木正好九种，聊天卡片正好四种
- [x] 1.2 新文件 `plugins/recipes/recipe-chart.ts`：刻度，以及三种图每天的数（只看最近一次的取当天最后一次，加起来的取合计，是/否同一天有"是"就算做了）；连续几天的算法从 `recipe-stats.ts` 的 `summaryText` 里提出来共用。验证：新增 `recipe-chart.spec.ts` 通过——刻度用 design.md 决定 2 的规则覆盖整数、小数、负数、全都一样、全是 0 几组，每组都不超过 4 个、包住全部的数；规格 `plugin/recipes`「没记的那天空着」「打卡今天还没记」「月初打开也看得到前几周」；原有的每日汇总用例不改断言照样通过
- [x] 1.3 图上的文字：大字、小字、说明，中英文写进 `i18n/messages.ts` 的 `recipe.chart.*`；最多 3 张、按字段顺序取、只有一张不写字段名；每张各自先过一遍检查，算坏的丢掉并记警告日志（日志里没有记录内容）。验证：`recipe-chart.spec.ts` 新增用例——规格「体重画成一条线」「只记过一天」「好久没记」「记账只画金额」「要记的数很多」「记错了一个大得离谱的数」；英文插件的文字里没有汉字；`recipe-package.spec.ts` 里扫 `recipe.*` 用词的用例照样通过

## 2. 后端：插件页、看最近、最后一步用上图

- [x] 2.1 插件页在记录上面放图：图要的记录和列表的 50 条分开取，有是/否的往前取 366 天，其余只取要画的天数；没选"显示最近的记录"的插件不放图。验证：`vitest run src/plugins/recipes/recipe.provider.spec.ts` 新增用例——规格「图在记录上面」；真的连库记 60 条，柱子的合计算上了全部 60 条；每日卡片里没有图；算图不调模型、不扣点
- [x] 2.2 "看最近"的卡片：有图时只放图和最后一句，天数按问的来；结果加 `note` 写明图已在回复下方、不要逐天复述、不要用文字画图；能画图的插件用新的能力说明。验证：`recipe.provider.spec.ts`、`recipe-manifest.spec.ts` 新增用例——规格「问最近情况时给图」「问得比平时画的久」「没有能画的内容」；问的那几天没记、图里别的日子有数时也给图；结果里原有的每天的数、`thisWeek`、`lastWeek` 不变；中英文能力说明都不超过 200 个字符，英文固定说明不超过 138 个
- [x] 2.3 删除确认挪到点的那一条下面：把列表在那一条后面断开，图和别的记录留在原处；那一条已经不在列表里时放在列表最前面；插件已经改成不列记录的，照新的样子显示；点一条时图不多算一遍。验证：`recipe.provider.spec.ts` 新增用例——规格「点很靠下的一条」（第 30 条）、点第一条、点最后一条、点第 51 条；积木顺序对照 design.md 线框 [F1] 编号 5；确认删除和取消照旧
- [x] 2.4 最后一步的示例：往前两周左右、有高有低、空两三天，从用户那句话里的数推出来；每日卡片用同一批；插件页那一块只列最近 3 条。验证：`vitest run src/plugins/recipes/user-plugins.http.spec.ts` 通过——规格 `plugin/builder`「最后一步也有图」「示例和说的话对得上」「预览不扣点」；体重的示例和那句话里的数最多差最后一位的 3 个（62.5 时在 1% 以内）；只记文字的插件和收集箱的预览不变

## 3. App

- [x] 3.1 `models/plugin_page.dart` 认得 `chart`；不认识的 `kind` 按不认识的积木跳过。验证：`cd frontend && flutter test test/plugin_models_test.dart` 新增用例通过——三种图各解析一份；规格 `plugin/page`「不认识的图」；缺了 `title`、`suffix`、`unit` 不报错
- [x] 3.2 新组件 `pages/plugins/widgets/plugin_chart_view.dart`：大字、小字、说明，折线、柱子、格子，刻度和起止日期；每一天画在哪放在 `chart_layout.dart`。验证：新增 `test/plugin_chart_view_test.dart` 通过——规格「深色下也看得清」（三种图的浅色、深色各画一遍，颜色取自 `context.colors`）；负数的柱子往下画；宽 320 加 2 倍字号不溢出；左边留的宽度跟着最长的刻度走；对照 `mockups/plugin-page.html` 编号 1、2、3 和 design.md 线框 [F1]
- [x] 3.3 点一天、横着滑、长按复制、读屏；"没记""做了""没做"写进两份 ARB。验证：`plugin_chart_view_test.dart` 新增用例——规格「点一天看那天的数」「点没记的那天」「长按图复制」；还没到的日子点了没反应，哪天算没到看图的 `to`，不看手机日期（规格 `plugin/chat`「卡片里的图过几天再看」）；提示条在最左、最右一天都不出边界；竖着滑仍能滚动页面；读屏念得到每天的数；`flutter test test/l10n_parity_test.dart` 通过；对照编号 4
- [x] 3.4 插件页和聊天卡片画图；插件页的记录卡片撑满一行，和图对齐；提示条和紧跟着的按钮刚出现时滚到看得见、不压在系统导航栏下面（决定 7）。验证：`flutter test test/plugin_block_view_test.dart test/message_bubble_plugin_card_test.dart test/plugin_page_test.dart` 通过——插件页上图在记录上面；规格 `plugin/recipes`「点屏幕最下面的一条」，本来就看得见时页面不动；聊天卡片里长按图复制的是图上的文字，不是整条消息；每日卡片照旧；对照线框 [F1]、[F2]
- [x] 3.5 新建最后一步：点开插件的那一块先画图，记录只列 3 条；夹具 `plugin_scenes_zh.json` 换成后端真的返回的内容。验证：`flutter test test/plugin_builder_page_test.dart` 通过——"喝水"一路点到最后有柱子图和 3 条记录；"收集箱""每日一句"的这一块不变；对照线框 [F3]

## 4. 网页版

- [x] 4.1 新文件 `web/src/chat/Chart.tsx` 画同样的三种图，颜色用 `theme.css` 的变量，不加依赖。验证：`cd web && npx vitest run src/chat/Chart.test.tsx` 通过——三种图各画出该有的点、柱子、格子和刻度；不认识的 `kind` 什么都不画；对照 `mockups/plugin-page.html` 编号 1、2、3
- [x] 4.2 聊天卡片里画图：鼠标移到、点、左右键选到某一天显示那天的数；图上的文字能复制。验证：`npx vitest run src/chat` 通过——规格 `web/chat`「卡片里有图」；键盘能选到每一天；`npm run lint && npm run build` 通过；对照线框 [F4]

## 5. 文档和收尾

- [x] 5.1 基线文档：`openspec/design.md` 第 5 节"只能用八种积木"改成九种，加一条图的画法约定（三种图各配哪种内容、用哪些颜色和字号、不引图表库）；`openspec/prd.md` 能力地图的 `plugin` 行补上趋势图和规格位置。验证：`grep -n "八种积木" openspec/design.md` 没有结果；两份里写到的文件路径都存在
- [x] 5.2 `docs/agent-architecture.md` 里"看最近"一句写明会附图、结果里的 `note`。验证：和 `recipe.provider.ts` 的返回内容逐项核对
- [x] 5.3 收尾：各任务审查时攒下的小问题一起改。同一天混进一条超过 1 万亿的数时只去掉那一条；算刻度的循环有上限，两个很大又几乎一样的数刻度也不重复；画图要的记录没取到时只是没有图；警告日志里不带别的错误的文字；能力说明写成"有数可画时"才附图；英文"再记一天"的说法改顺。补上审查指出测试拦不住的地方。验证：`vitest run src/plugins src/chat/llm.service.plugins.spec.ts` 通过——规格「同一天里混进一个大得离谱的数」；真的连库点一条、确认、删掉走一遍
- [x] 5.4 App 收尾：各任务审查时攒下的小问题一起改。屏幕窄、字很大、刻度又很长时，头尾两个日期各自缩小、不叠在一起；系统开了粗体文字时，左边给刻度留的地方跟着变宽；量文字用的对象用完就释放；画图区变了也重画。补上审查指出测试拦不住的地方。验证：`flutter test test/plugin_chart_view_test.dart test/plugin_models_test.dart test/plugin_builder_page_test.dart` 通过——宽 320、字放大一倍、刻度到 100000、31 根柱子时文字都在图里；同一页两张图，点第二张收起第一张的提示
- [x] 5.5 整体审查提的几处一起改："看最近"的结果带上图上写的大字和说明，秘书说的和图对得上；能画图的插件这次没有图时写明没有；英文给一句现成的说法；App 读不出来的图跳过、不抛错；网页版竖着滑时横着抖了一下的不留提示，切到别的应用再回来不自己弹出最后一天。验证：`vitest run src/plugins/recipes src/chat/claim-guard.recipes.spec.ts` 通过——规格 `plugin/recipes`「问连续几天」「好几天没记再问」；`flutter test test/plugin_models_test.dart` 通过；`npx vitest run src/chat` 通过

- [x] 5.6 合进主线，把网页的插件页接上：主线多了第 3A 批（#123），网页有了自己的插件页，手机和网页收到新页面都会回到顶部。合并冲突；图的组件挪到 `web/src/plugins/`，插件页和聊天卡片共用；动作换来的页面在问用户一件事时留在原来的位置、滚到看得见，答完也留在原处；网页上的图和记录一样宽，「复制」不压住日期，点图不出现焦点框；规格 `plugin/page`、`web/plugins` 接着第 3A 批的改。验证：`flutter test test/plugin_page_test.dart test/plugin_page_connection_test.dart test/plugin_block_view_test.dart` 通过——规格 `plugin/page`「往下翻着点一条记录」；`npx vitest run src/pluginpage.test.tsx src/plugins src/chat` 通过——规格 `web/plugins`「删除自建插件的一条记录」「插件页上的图」「卡片里有图」；真的后端加真的浏览器，桌面宽、手机宽、测试模式各走一遍，对照 design.md [F4]、[F5]

## 6. 整体验证与上线

- [x] 6.1 整体通过（前后端按顺序跑，不并行）：`cd backend && npm test && npm run lint && npm run build && npx tsc --noEmit -p tsconfig.build.json`，然后 `cd frontend && dart analyze --no-fatal-warnings && flutter test`，再 `cd web && npm ci && npm run lint && npm test && npm run build`，`openspec validate add-record-charts --strict`。验证：全部成功，lint 警告数不超过 main；用应用真实的模块配置启动后端，新建一个喝水插件、记三天、取插件页，返回的第一张图三根柱子和记的数一样
- [ ] 6.2 真机验收（需要开发者）：装上新版 App，打开已经在用的插件，上面有图；体重、喝水、打卡各看一个，点几天看数；对秘书说"最近体重怎么样""把这个月喝水画个图"，卡片里有图、秘书不逐天念、不用字符画图；翻到很靠下、点屏幕最下面的一条删除；浅色、深色各看一遍；英文界面看一个；用浏览器打开网页版，看同一条回复和这个插件的页面，在网页上翻到下面删一条。验证：开发者逐条确认（归档时未完成：2026-12-30 主人让先归档，真机上还没有逐项确认，以后验收。）
- [x] 6.3 归档：顺序为 `add-plugin-framework` → `add-feishu-notes-plugin` → `add-goal-plans` → `add-plugin-recipes` → `redesign-plugin-builder` → `add-web-app-plugins` → 本变更。验证：前六个都归档后才归档本变更；归档后 `openspec validate --all` 通过（2026-12-30）
