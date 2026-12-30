每个任务先写会失败的测试，再写实现。

## 1. 后端：插件包和看得到的文字

- [x] 1.1 插件包加 `remind`（几点、哪几天、说什么）和检查：1–6 个不重复的 `HH:MM`、至少一天、话 1–100 个字符可以换行，存之前排好序；"什么都没有"的检查把提醒也算上；上限放进 `RECIPE_LIMITS`；原因中英文都有，用大白话。验证：`cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe-package.spec.ts` 通过——规格 `plugin/recipes`「只有到点提醒」「提醒没选时间」「什么都没有」；没有 `remind` 的旧插件包检查结果逐字不变
- [x] 1.2 新文件 `recipes/recipe-remind.ts`，纯函数：哪几天几点的写法（每天、工作日、周末、逐个写，中英文），和按用户时区往回找最近一次该响的时间（多算 5 分钟）。验证：`recipe-remind.spec.ts` 覆盖四种写法；23:30 问、次日 0:10 答是前一天；只在周五响、周一答是上周五；服务器比手机慢 1 分钟时算今天这次；跨年
- [x] 1.3 "它会"和插件页写明几点提醒；`GET /plugins`、`GET /plugins/:id` 每一项带 `reminder`，没有的和官方插件是 null，读不出来的也是 null。验证：`recipe-manifest.spec.ts`、`recipe.provider.spec.ts`、`plugins.catalog.http.spec.ts` 通过——规格 `plugin/recipes`「写明几点提醒」「工作日提醒两次」「只提醒的插件」，`plugin/catalog`「列表里带上提醒」；只有提醒的插件通过登记检查，不给秘书增加能力
- [x] 1.4 第一步多一类"到点叫我"（起来走走、喝口水、自己写）；"记东西"多一个例子"下班三问"；各例子带一句到点问的话；一句话用分号分成同样多段时，示例按顺序分给几项文字。验证：`recipe-purposes.spec.ts`、`recipe-sample.spec.ts` 通过——每个例子补上空着的内容后都是合格的插件包，中英文结构一致，文字里没有内容池、提示词、记录本、插件页、模型；规格 `plugin/builder`「一句话分给三项」
- [x] 1.5 最后一步的预览多一块"到点提醒你时"：哪几天几点、标题、那句话；能记一条的带一问一答和卡片，只记一个数时只回那个数。验证：`user-plugins.http.spec.ts` 通过——规格 `plugin/builder`「最后一步有提醒的样子」；不调模型、不扣点、不写库；没有提醒的插件预览逐字不变

## 2. 后端：回答插件的提问

- [x] 2.1 `POST /chat/messages` 的 `context` 多一种 `{ type: 'plugin', pluginId }`：查到装着、设了提醒的插件时，先存问的那句，再存用户的话。验证：`chat.context.http.spec.ts`、`chat.service.spec.ts` 和新的 `chat.plugin-question.spec.ts`（真的连库）——规格 `chat/page-context`「只回一个数」（两条的先后）、「插件已经删了」、「换一台设备也看得到」；别人的插件、没装的、没设提醒的都当普通消息；余额不够、编号不合格时一条都不存；客户端夹带的文字不用；`tsc --noEmit -p tsconfig.build.json` 通过
- [x] 2.2 提示词里告诉秘书：哪个插件、哪天几点问的、该用哪几个工具、没说日期记到哪天、说没有就不记、说别的事照常；只提醒的插件只回一句。中英文各一份。验证：`prompts/` 下的测试通过，不带上下文时提示词和现在逐字相同；用按剧本回话的假模型真的启动后端走一遍：装着喝水和体重两个插件，回答体重的提问，记进体重；0 点后回答记到前一天

## 3. App：到点响

- [x] 3.1 通知分两种：任务的 payload 不变，插件的是 `plugin:<编号>`；重排任务只清任务的；支持每天、每周重复，时区用名字加当天的偏移；Android 多一个"插件提醒"渠道，换语言时两个渠道一起改名；多行的话在 Android 上展开看得全。验证：`flutter test test/task_reminder_scheduler_test.dart test/local_notifications_platform_test.dart` 通过——规格 `notification/plugin-reminder`「和秘书说完话以后」「关掉任务提醒」；升级前排好的旧通知算任务
- [x] 3.2 由插件列表算出该响的，多的取消、该有的重设一遍；同一次打开里没变就不重设；iPhone 40 条、Android 300 条，放不下的整个不排；iPhone 上任务用剩下的名额；没有权限不排；这台手机关掉的不排。验证：新测试 `plugin_reminder_test.dart` 通过——规格「改了时间」「卸载以后不再响」「只在选的那几天响」「一天响几次」「不想响了」「放不下的插件说清楚」，`notification/task-reminder`「和插件提醒合用」；没变的提醒不会被取消；换时区后按新的时区排
- [x] 3.3 接到插件列表上：每次取回列表后安排；取不回来不动；测试模式和已经退出登录时不排也不清；退出登录、注销时一起清掉。验证：`plugins_provider_test.dart`、`auth_logout_reminders_test.dart` 通过——规格「没有网络时保留」「退出登录以后不再响」，`user/test-account-mode`「测试账户里的插件提醒」；退出登录之后才到的列表不会又排上

## 4. App：点开就回答

- [x] 4.1 `ChatContext` 多一种插件；发出时先补上问的那句再加用户的话；正在回复时到的历史接在前面，刚说的留着。验证：`chat_context_test.dart`、`chat_provider` 的测试通过；冷启动时历史晚到，用户刚发的话不会从屏幕上消失
- [x] 4.2 提问页 `/ask/:id` 和路由；点开通知按 payload 去任务详情或提问页，已经在提问页上就换掉。停在登录页、重新同意协议的页面时先等着，过了再打开（任务通知也是）。验证：新测试 `plugin_ask_page_test.dart`、`pending_task_opener_test.dart` 通过——规格「点开提醒直接回答」的每个场景，包括正在新建插件时点开、返回后填的字还在；对照 `mockups/ask-page.html` 编号 1–5，浅色和深色

## 5. App：设提醒

- [x] 5.1 草稿带上提醒（开关和内容分开记）；`builder_flow.dart` 加新用途、"记东西"第 5 步、检查、代填、认出用途、后端说不合格时回哪一步。验证：`flutter test test/plugin_builder_flow_test.dart` 通过——规格 `plugin/builder`「提醒的话跟着第一项变」「给体重开提醒」；周报加了提醒后按混着搭的处理；旧的几类步骤不变
- [x] 5.2 设提醒的界面：几点、哪几天、说什么、通知的样子、没有权限时的一行；打开时申请权限，不碰「任务提醒」开关。验证：`plugin_builder_page_test.dart` 通过——规格 `notification/plugin-reminder`「打开提醒时没允许」「不顺带打开任务提醒」；测试账户里写明不发通知、不申请权限；对照 `mockups/plugin-builder-page.html` 编号 2–6，320 宽和 2 倍字号不溢出
- [x] 5.3 "到点叫我"的两步、"更多设置"里的到点提醒、最后一步那一块。验证：`plugin_builder_page_test.dart` 通过——规格「只叫一声」「下班三问」「每周五问一次周报」；对照同一个原型编号 1、7、8、9
- [x] 5.4 插件详情页的开关和响不了的原因。验证：`plugin_catalog_pages_test.dart` 通过——规格「不想响了」「换了一台新手机」「放不下的插件说清楚」；对照 design.md [F3] 编号 1–3；没装、没设提醒的插件看不到这一行

## 6. 文档和整体验证

- [x] 6.1 基线文档：`openspec/prd.md`（原则 4、能力地图加 `plugin-reminder`、平台对照表加"插件到点提醒"）、`openspec/design.md`（页面表加 `/ask/:id`、新建插件页的步骤、聊天框从三处改成四处）、`openspec/arch.md`（`services/` 一行，关键决策加一行"插件提醒由系统重复，取回列表就重设"）。验证：写到的文件路径都存在，和代码逐项核对
- [x] 6.2 `README.md`、`docs/architecture.md`、`docs/agent-architecture.md` 写上插件提醒和新的上下文；顺手把"任务到点通知仅 Android"改对。验证：和代码逐项核对
- [x] 6.3 整体通过（前后端按顺序跑）：后端 `npm test`、`npm run lint`、`npm run build`、`npx tsc --noEmit -p tsconfig.build.json`；App `dart analyze --no-fatal-warnings`、`flutter test`；网页 `npm run lint`、`npm test`、`npm run build`；`openspec validate add-plugin-reminders --strict`。再在 iPhone 模拟器上连本机真的后端走一遍：建一个 2 分钟后提醒的插件，关掉 App，到点响，点开回一个数，插件里多一条。验证：全部成功，lint 警告数不超过 main；网页上看得到"几点提醒"和问过的那句

## 7. 验收和归档

- [ ] 7.1 真机验收（需要开发者）：装上新版 App，给体重设一个几分钟后的提醒，锁屏等它响，点开回"62.4"；第二天不打开 App，看还响不响；重启手机再看一次；在"任务提醒"关着时也响；喝水和体重都设提醒，各回一个数，看有没有记错；说"今天没称"不记；建一个"起来走走"；从"更多设置"给周报加周五提醒；在详情页关掉、再打开；把手机时区改成别的再回到 App，看提醒按新的当地时间响；切到英文看一遍。验证：开发者逐条确认（归档时未完成：2026-12-30 主人让先归档，真机上还没有逐项确认，以后验收。）
- [x] 7.2 归档：排在 `add-record-charts` 和 `add-ios-parity` 之后（改了它们的要求）。验证：前面的都归档后才归档本变更；归档后 `openspec validate --all` 通过（2026-12-30）
