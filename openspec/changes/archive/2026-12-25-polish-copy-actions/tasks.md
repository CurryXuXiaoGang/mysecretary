## 1. 后端：确认卡片带笔记全文

- [x] 1.1 在 `backend/src/plugins/feishu-notes/feishu-notes.provider.ts` 的 `add_note` 里，确认卡片在笔记比 100 字长时给那张卡片加 `copy_text`（笔记正文全部，不含标题和标签），不比 100 字长时不加。验证：`feishu-notes.provider.spec.ts` 新增用例通过——300 字的笔记，卡片 `body` 仍是前 100 字、`copy_text` 是 300 字全文且不含标题；60 字和恰好 100 字的笔记没有 `copy_text`；2000 字的笔记整张卡片过 `validateChatCard`；交给模型的返回结果（`result`）里没有 `copy_text`。先写测试看它失败，再改实现。
- [x] 1.2 后端整体检查。验证：在 `backend/` 下 `./node_modules/.bin/vitest run`（不要和前端测试并行跑）全部通过，`./node_modules/.bin/tsc --noEmit -p tsconfig.build.json` 无输出。

## 2. 前端：第一次回复后的提示

- [x] 2.1 在 `frontend/lib/l10n/app_zh.arb`、`app_en.arb` 各加一条提示文案 `copyHint`（中文「长按消息或卡片可以复制」，英文「Long-press a message or card to copy」），在 `frontend/` 下运行 `flutter gen-l10n`。验证：`frontend/test/l10n_parity_test.dart` 通过。
- [x] 2.2 新增 `frontend/lib/services/copy_hint.dart`：用 `shared_preferences` 读写本机布尔标记 `copy_hint_done`，提供「是否还该提示」「记为已提示」两个函数；读标记失败时按「不提示」处理。验证：新增 `frontend/test/copy_hint_test.dart` 通过——没有标记时该提示；写入后不该提示；预置标记为真时不该提示；读取抛错时不该提示。先写测试看它失败。
- [x] 2.3 在 `frontend/lib/widgets/copy_actions.dart` 里，`CopyOnLongPress` 弹出复制菜单时调用「记为已提示」。验证：`frontend/test/copy_actions_test.dart` 新增用例通过——长按弹出菜单后，标记变成已提示，之后「是否还该提示」为否；点菜单以外收起、不复制，标记也已写入（菜单弹出就算用过）。
- [x] 2.4 新增没有界面的提示宿主（放在 `frontend/lib/pages/chat/widgets/`，仿 `chat_speaker.dart`），并在 `chat_page.dart` 里包上：监听 `completedReplies`，增加后若 `state.error` 为空、当前页面可见、标记没写过，就用 `ScaffoldMessenger` 弹出 `copyHint` 约 3 秒并记为已提示。验证：新增 `frontend/test/copy_hint_host_test.dart` 通过——第一次正常答完弹出提示、约 3 秒后消失；第二次答完不再弹；重新 pump 一个新聊天页（模拟重启）仍不弹；预置标记（用过长按复制）时不弹；出错结束时不弹、下一次正常答完仍弹；聊天页被别的页面盖住（`TickerMode` 关闭）时答完不弹、也不写标记；英文界面是 `Long-press a message or card to copy`；日历页内嵌聊天框收到回复时（页面里没有宿主）不弹。对照 `design.md` 线框 B 的编号 3。

## 3. 前端：关于页的联系邮箱

- [x] 3.1 在 `frontend/lib/pages/about/about_page.dart` 里，让「联系我们」两行邮箱整行可点：右边加 `Icons.content_copy_outlined`（18px、`textSecondary`、提示文字「复制」），点一下用 `copyTextWithToast` 复制这一行的邮箱，不打开邮件应用；行高不变。验证：`frontend/test/about_page_test.dart` 新增用例通过——点「产品反馈」那一行，剪贴板（`test/support/clipboard_mock.dart`）是 `feedback@mysecretary.app` 且出现「已复制」；点「商务合作」那一行邮箱文字，剪贴板是 `business@mysecretary.app`；两行都有复制图标；英文界面图标提示是 `Copy`、提示是 `Copied` 且页面没有汉字（沿用原来的 `expectNoCjk`）。对照 `design.md` 线框 A 的编号 1、2。
- [x] 3.2 前端整体检查。验证：在 `frontend/` 下 `dart analyze` 无 error 和 warning，且我改的行上没有提示（这个路径含中文，不用 `flutter analyze`），`flutter test`（不要和后端测试并行跑）全部通过。

## 4. 文档

- [x] 4.1 更新 `openspec/prd.md` 第 3 节能力地图的 `user` 一行：说明里「长按气泡、插件卡片、文字块和备注旁的按钮一键复制」补上「关于页的联系邮箱」。验证：打开该行能看到新增内容，且不重复规格里的具体数字。
- [x] 4.2 更新 `openspec/design.md` 第 4c 节「复制交互约定」：补两条——关于页的联系邮箱行（整行可点、右边复制图标、不打开邮件应用）、第一次回复后的提示（聊天页、约 3 秒、每台设备一次、用过长按复制不再提示、出错不提示）。验证：两条都能在 4c 节找到，文字与规格一致，不新增颜色、字号、圆角令牌。
- [x] 4.3 校验本变更。验证：`openspec validate polish-copy-actions --strict` 通过。

## 5. 手机上验证

- [x] 5.1 部署后用手机（Android 和 iOS 能测哪个测哪个）逐条验证规格 `user/copy-text` 里本变更新增的场景：「关于」页点两行邮箱各复制到对的地址并弹「已复制」、不打开邮件应用；记一条超过 100 字的笔记后，确认卡片长按复制得到全文；一台全新安装（或清除数据）的设备，第一次在聊天页答完回复时弹出一次提示、之后不再弹；用过长按复制的设备不弹；中英文界面文案；深浅色下提示条颜色正常。验证：每条场景的实际结果写进给开发者的验证清单，全部符合才算完成。

> 2026-12-25 补记：`add-web-app-account` 把两个 `mysecretary.app` 邮箱（没有这个域名）换成了一行 `support@curryxu.com`，可点击复制的行为不变。上文提到两个旧邮箱和两行的地方按此理解，规格以本变更的 `specs/user/copy-text/spec.md` 为准。
