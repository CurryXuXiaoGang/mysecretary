## 1. 后端：卡片带专供复制的全文

- [x] 1.1 在 `backend/src/plugins/plugin-output.ts` 的卡片格式里加可选字段 `copy_text`（不超过 2000 字，仍计入整份 64 KB）。验证：`plugin-output.spec.ts` 新增用例全部通过——带 `copy_text` 的卡片通过且字段保留（页面和聊天卡片两种）；2001 字被拒绝；不带该字段的卡片行为不变；不认识的字段仍被丢弃。
- [x] 1.2 在 `backend/src/plugins/feishu-notes/feishu-notes.page.ts` 里，插件页的笔记卡片在笔记正文比 100 字长时填 `copy_text`（内容是正文全部，不含标题、标签、时间），全文按 UTF-8 字节合计不超过 24 KB，从列表里靠前（最新）的笔记开始放，放不下的不带。验证：`feishu-notes.page.spec.ts` 新增用例通过——长笔记带全文且不含标题；不超过 100 字的笔记不带；30 条各 2000 字的笔记时，带全文的是最靠前的若干条、全文合计不超过 24 KB；用「30 条笔记，每条标题 80 字、5 个各 20 字的标签、长链接」的最坏情况，整页过 `validatePage` 不报超 64 KB（过不了就调小 24 KB，并同步改 `design.md` 的 D7 和规格里的数字）。
- [x] 1.3 在 `backend/src/plugins/feishu-notes/feishu-notes.provider.ts` 里，聊天里的笔记卡片（搜笔记、看最近的笔记）在笔记正文比 200 字长时一律填 `copy_text`（正文全部），每条消息 3 张卡片整体过 `validateChatCard`。验证：`feishu-notes.provider.spec.ts` 新增用例通过——500 字的笔记带 500 字全文；100 字的笔记不带；3 张各 2000 字的卡片通过检查。
- [x] 1.4 后端整体检查。验证：在 `backend/` 下 `./node_modules/.bin/vitest run`（不要和前端测试并行跑）全部通过，`npx tsc --noEmit -p tsconfig.build.json` 无报错。

## 2. 前端：模型、文案和公共复制组件

- [x] 2.1 在 `frontend/lib/models/plugin_page.dart` 的 `PluginCard` 里读可选字段 `copy_text`，并实现「取卡片复制内容」的纯函数：有非空 `copyText` 就用它，否则标题、正文、链接网址各占一行，跳过空的，都没有则返回空。验证：`frontend/test/plugin_models_test.dart` 新增用例通过——有无 `copy_text` 都能解析；带全文时复制内容是全文；没全文时是三行，不含附注、标签和链接的显示文字；只有附注和标签的卡片返回空。
- [x] 2.2 在 `frontend/lib/l10n/app_zh.arb`、`app_en.arb` 各加「复制」（Copy）和「已复制」（Copied）两条文案，在 `frontend/` 下运行 `flutter gen-l10n`。验证：`frontend/test/l10n_parity_test.dart` 通过，两份键一致、英文里没有汉字。
- [x] 2.3 在 `frontend/lib/widgets/` 新增公共复制组件：包住一块内容，接收要复制的文字和是否可复制；文字为空或不可复制时不接任何手势；长按时触发一次轻触觉反馈，用 `showMenu` 在按下位置附近弹出只有一项「复制」的菜单（底色 `card`、1px `border`、圆角 `md`、elevation 0、无阴影、图标 `textSecondary`、文字 `AppText.body`）；点「复制」后写入剪贴板，先收掉已有提示再弹出约 1.5 秒的「已复制」；另提供一个直接复制并弹提示的函数给备注按钮用。验证：新增的组件测试通过——长按后出现「复制」；点它后剪贴板（用测试里模拟的剪贴板通道）是传入的文字且出现「已复制」；文字为空或不可复制时长按没有菜单；点菜单以外不复制；深色和浅色主题下菜单没有阴影、颜色取自 `context.colors`（对照 `design.md` 线框 A 的编号 1、2）。

## 3. 前端：接到各处

- [x] 3.1 在 `frontend/lib/pages/chat/widgets/message_bubble.dart` 里把整个气泡接上公共组件：复制 `message.content`（不是展示用的带光标字符串），`isStreaming` 为真或内容为空时不可复制。验证：`frontend/test/chat_message_list_test.dart` 或新增的气泡测试通过——复制助手回复得到含 `·` 任务行的三行原文，不含时间和光标；复制用户消息得到原文；流式中长按没有菜单、结束后有；文字为空的每日卡片消息长按没有菜单；日历页内嵌聊天框里的气泡行为相同（`calendar_inline_chat_test.dart` 里加一条）。
- [x] 3.2 在 `frontend/lib/pages/plugins/widgets/plugin_chat_card_view.dart` 里把气泡里的文字块、卡片列表里的每张卡片、提示条分别接上公共组件，复制内容用 2.1 的纯函数。验证：`frontend/test/message_bubble_plugin_card_test.dart` 新增用例通过——长按卡片复制的是这张卡片（带全文的复制全文，不带的复制三行），不含整条消息的文字；长按卡片以外的气泡文字复制整条消息；点卡片里的链接仍然打开链接。
- [x] 3.3 在 `frontend/lib/pages/plugins/widgets/plugin_block_view.dart` 里把插件页的文字块、卡片、提示条接上公共组件；按钮、输入框、搜索框、分组标题、空状态不接。验证：`frontend/test/plugin_block_view_test.dart` 新增用例通过——文字块、提示条、卡片长按有菜单，复制内容符合规格；带动作的卡片长按只弹菜单、不触发动作，点一下仍触发动作；长按按钮没有菜单。
- [x] 3.4 在 `frontend/lib/pages/calendar/task_detail_page.dart` 的「备注」标题行右侧加复制图标按钮（`Icons.content_copy_outlined`、18px、`textSecondary`、点击区域不小于 40×40、提示文字「复制」），点一下复制整段备注。验证：`frontend/test/task_detail_notes_link_test.dart` 新增用例通过——点按钮后剪贴板是整段备注原文并出现「已复制」；没有备注时没有备注区和按钮；备注里的 https 链接点击仍打开。对照 `design.md` 线框 C 的编号 4。
- [x] 3.5 前端整体检查。验证：在 `frontend/` 下 `dart analyze` 无新增报错（这个路径含中文，不用 `flutter analyze`），`flutter test`（不要和后端测试并行跑）全部通过。

## 4. 文档

- [x] 4.1 更新 `openspec/prd.md` 第 3 节能力地图的 `user` 一行，在规格列里补上 `copy-text`，说明里补一句「长按气泡、卡片、文字块和备注旁的按钮一键复制」。验证：打开该行能看到新增内容，且不重复规格里的具体数字。
- [x] 4.2 更新 `openspec/design.md`：新增一节「复制交互约定」（整块复制、长按弹只有「复制」的菜单、菜单样式取令牌无阴影、备注用按钮、提示用现有 `snackBarTheme`、流式输出时和内容为空时不提供），第 5 节「插件界面约定」补一句卡片可以带专供复制的全文，第 7 节相关规格索引加一行 `user/copy-text`。验证：三处都能在文件里找到，文字与规格一致，不新增颜色、字号、圆角令牌。
- [x] 4.3 校验本变更。验证：`openspec validate add-copy-actions --strict` 通过。

## 5. 手机上验证

- [ ] 5.1 部署后用手机（Android 和 iOS 能测哪个测哪个）逐条验证规格 `user/copy-text` 里的场景：聊天页长按助手回复和自己的消息复制、流式输出时长按无菜单；日历页展开内嵌聊天框后长按气泡复制；每日卡片消息长按；气泡里和插件页上的插件卡片、文字块、提示条长按复制；带动作的卡片长按只弹菜单；任务详情页点备注旁的按钮；记一条超过 100 字的飞书笔记，在插件页复制得到全文，而卡片上仍只显示前 100 字；最近笔记的聊天卡片复制得到全文；中英文界面菜单和提示文案；深色和浅色下菜单没有阴影。验证：每条场景的实际结果写进给开发者的验证清单，全部符合才算完成。
