# 修手机 App 上的九处小毛病（fix-app-rough-edges）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 手机 App 不再让人以为秘书坏了：没得到回答说明原因、没网时不骗人、写一半的字不丢、问候和卡片不消失、从后台切回来就是最新的，还有几处显示上的小毛病。

**架构：** 照网页已有的做法搬，每处改在它自己那一层。聊天记录怎么合并是一个不依赖界面的函数（`chat_merge.dart`，和网页 `merge.ts` 同一套规则），原因和点数由 `ChatNotifier` 管；日历的「在取、没取到、真的没有」由 `CalendarNotifier` 管，取回来的原样和这里的勾选、删除分开存，页面只管画；登录还在但没连上是 `AuthState.offline`，路由守卫据此去新页面 `/offline`；切回来由 `main.dart` 统一发一个信号（`appReturnsProvider`），各页面自己重取。

**技术栈：** Flutter、Riverpod 2.6（StateNotifier）、go_router、dio 5、table_calendar、permission_handler；安卓原生 Kotlin、iPhone 原生 Swift 各一处；网页 React 三处。不加依赖。

**规格：** `openspec/changes/fix-app-rough-edges/` 下的 `proposal.md`、`design.md`、`tasks.md`、`mockups/offline.html` 和 `specs/`。执行者要一起读。

## 全局约束

- **改哪里：** 手机 App（`frontend/`），网页只改 `web/src/chat/` 的问候、合并记录、回复的时间三处，加文档。使用统计的页面清单三端各加一个名字（`/offline`），后端别的、数据库、部署配置都不动；不加依赖。
- **不弹权限框：** 从后台切回来时，日历、通知的权限一次都不申请。
- **测试账户里**不写系统日历、不排通知（`TestMode.active`）。
- **原因写给人看：** 服务端给了说明的用它的，别的用 `errorNetwork`「网络连接失败，请检查网络后重试」或 `errorGeneric`「操作失败，请稍后重试」，不露程序自己的英文。
- **文字：** 新的只有 `offlineTitle`「暂时连不上」和 `offlineKept`「你的登录还在，连上以后接着用。」，中英文 ARB 都要有；改完 ARB 跑 `flutter gen-l10n`，生成的三个 `app_localizations*.dart` 一起提交。`lib/` 里别的地方不能有中文字符串（`no_hardcoded_cjk_test.dart` 会查，注释和 `debugPrint` 除外）。
- **颜色、字号、圆角**只用 `lib/theme/app_theme.dart` 里已有的（`context.colors`、`AppText`、`AppRadius`）。
- **两边一致：** `chat_merge.dart` 和 `web/src/chat/merge.ts`、`greetings.dart` 和 `web/src/chat/greeting.ts` 是同一套规则，改一边要改另一边。
- **测试：** 先放测试，看着它因为缺功能而失败，再放实现。测试名里带 Scenario 的对应规格场景，不要改名。
- **命令：** `cd frontend`，`flutter test --no-pub`（整套约一分半）、`dart analyze .`（现在有 58 条旧提示，不能多；不用 `flutter analyze`，中文路径下会崩）。网页：`cd web`，`./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit --force`、`./node_modules/.bin/oxlint`。同一个目录里不要同时跑两个 `flutter test`，会抢编译目录。
- **提交：** 每个任务提交一次，只加自己改的文件，提交信息结尾带 `Co-Authored-By` 一行。不推送、不开 PR，由主会话做。

## 要改的文件

| 文件（`frontend/lib/` 下，别的写全） | 内容 | 任务 |
|---|---|---|
| `providers/chat_merge.dart`（新）、`models/chat_message.dart` | 重取的记录怎么并进来；只在手机上的消息长什么样 | 1 |
| `providers/chat_provider.dart` | 合并、原因（1、2），点数（4），切回来（10） | 1、2、4、10 |
| `providers/account_reset.dart` | 换账户、清空以后重来 | 1 |
| `pages/chat/widgets/chat_message_list.dart` | 原因写在哪一句下面，「重试」 | 2 |
| `providers/chat_draft_provider.dart`（新）、`pages/chat/widgets/chat_composer.dart`、`inline_chat.dart` | 没发出去的字；点数用完停用输入框 | 3、4 |
| `providers/billing_provider.dart` | 旧的余额不盖掉新的；服务端说用完了马上算零 | 4 |
| `providers/calendar_provider.dart` | 三种状态、晚到的不用（5），切回来、过零点（10），勾选和删除跟原样分开存（检查以后改的） | 5、10 |
| `pages/calendar/calendar_page.dart`、`task_detail_page.dart` | 三种样子（5），月历中文、时间写到分、上级目标顺序（6），切回来重取（10） | 5、6、10 |
| `l10n/date_text.dart`、`pages/chat/greetings.dart`、`pages/chat/chat_page.dart`、`web/src/chat/greeting.ts`、`store.tsx` | 时间写到分，什么时候问候 | 6、10 |
| `pages/login/offline_page.dart`（新）、`providers/auth_provider.dart`、`services/api_service.dart`、`api_error.dart`、`widgets/pending_task_opener.dart`、`main.dart` | 「连不上」页；登录还在不在 | 7 |
| `services/analytics/usage_events.dart`、`web/src/analytics/events.ts`、`backend/src/analytics/events.json` | 使用统计的页面清单加上「连不上」页，三份一样 | 7 |
| `pages/settings/settings_page.dart`、`providers/auth_provider.dart` | 没存上说明原因 | 8 |
| `pages/plugins/widgets/builder/builder_controller.dart` | 「更多设置」返回 | 9 |
| `providers/app_return_provider.dart`（新）、`main.dart`、`services/calendar_service.dart`、`calendar_permission.dart`、`pages/plugins/plugin_ask_page.dart`、`frontend/android/…/MainActivity.kt`、`frontend/ios/Runner/AppDelegate.swift` | 从后台切回来；日历权限由原生代码查、说了别弹就不弹 | 10 |
| `openspec/`、`docs/architecture.md` | 文档 | 11 |

## 和 tasks.md 的对应

| 计划 | 做完勾 tasks.md | 计划 | 做完勾 tasks.md |
|---|---|---|---|
| Task 1 | 1.1 | Task 7 | 3.1 |
| Task 2 | 1.2 | Task 8 | 3.2 |
| Task 3 | 1.3 | Task 9 | 3.3 |
| Task 4 | 1.4 | Task 10 | 4.1 |
| Task 5 | 2.1 | Task 11 | 5.1 |
| Task 6 | 2.2 | Task 12 | 5.2 |

5.3 是合并以后由主人做的，不在这份计划里。

## 写代码时定下的（提案没写，或者和提案不一样的）

- **安卓的日历权限，读和写一起要。** 引导页以前只申请「写」，而每次同步都要先读出以前写过的再删，没有「读」就一直失败，App 里也不说。在安卓 14 模拟器上用老代码重现过。给过「写」的老用户，装上新版系统直接补上「读」，不再弹窗。
- **回复断了却没人说的，30 秒算断。** 切走太久、换了网络时，连接断了系统常常不报错，会一直转圈。服务端每 2 秒有一次心跳，一连 30 秒什么都没收到就当断了。数的是 App 醒着的时间，切到后台不算。
- **切走时断的，先看服务端回好没有**，每 2 秒看一次：服务端还没收到这句的看约 8 秒，收到了的最多约 30 秒。其实回好了的，直接看到回复，不写「没网」，提问页也不再问一遍，系统日历和提醒照样跟上（但不弹权限请求）；一直没有才写原因，提问页重新问那一句。
- **切回来先确认还是同一个人登录着**（顺便把过期的令牌续好），再一起取别的。没取到隔 2 秒再试，最多 4 次：刚解锁时网络常常还没通。
- **「连不上」页切回来时连试 5 次**，每次隔 2 秒，道理一样；正在连的时候又切回来的，接着往后数，不丢掉。
- **续上了令牌、服务端还是不认的，到登录页**，不停在「连不上」页，不然永远出不来。手机里存的登录读不出来的（有的安卓换机以后会这样）也一样。
- **早上的问候没取到今天的任务，就先不说**，也不算说过，下次打开再说。以前会先记成「说过了」，那天就再也没有早上的问候。
- **刚说过「早上好」的这两小时，不接着问「进行到哪里了」。** 网页早就这样。
- **晚间总结的时间按分钟算**（以前只看小时：设成 21:30，21:00 就说了）；设在零点以后的，当天到不了，早上照常说早上好。手机和网页一样。
- **被任务详情盖着的聊天页先不问候**，回到聊天页再说，不然用户看不到就算说过了。
- **后取的先到，先取的晚到，不用晚到的。** 聊天记录、每天的任务、圆点、余额、个人资料都是。正在勾选、删除的，取回来的旧样子也照着改一遍，不会弹回去；没办成的，页面回到服务端的样子。
- **存设置以后没重取到新资料，不算没存上**；以前这种时候别的时间还会变回默认值（比如改了问候时间，睡眠时间变成 23:00），一起修了。
- **余额是负的也停用输入框**（退过款会这样）。
- **没做「重发」按钮**，和提案一样。
- **记住说的是哪一句。** 有没有得到回答、原因写在哪里，都按这一句看，不看「最后一条是谁说的」。最后审查时发现：手机上没发出去的那句，到电脑上说了别的再回来，红字就没了；同一条回复偶尔显示两份。两端一起改。
- **网页的问候，说成了才记「说过了」**，刚说过早上好的这两小时，刷新网页也不接着问进展。
- **App 刚打开时系统也会说一次「到前台了」**，常常晚到，不能当成离开过又回来（iPhone 模拟器上量过，三次里有两次）。
- **记录没取到的「重试」只取没取到的那一页。** 最新的写在最下面，更早的写在最上面；都不碰那句话自己的原因。
- **清空测试数据以前就去取的问候、每日卡片、记录，清空以后才到的不要。**
- **回复的时间按问的那一刻算。** 说完就切走、隔很久才读到「回完了」时，不然认不出服务端存的那条，同一条回复会有两份。网页也改了。
- **看过晚间总结又把它改晚的，不倒回去说「早上好」。** 手机和网页一样。
- **iPhone 有没有日历权限由原生代码自己查。** `permission_handler` 要从 `frontend` 目录编译才查得到，从 Xcode 直接运行装的一律说没给，那样切回来永远不写系统日历，也没有提示。
- **点输入框外面、在外面拖动就收起键盘。** 模拟器走查时发现 iPhone 上点了输入框就收不起来，底下的标签一直被挡着，「写到一半去看日历」根本走不到。
- **聊天页的喇叭没存上时翻回来**，和「我的」页的开关一致。这处原来就有，顺手改了。
- **「连不上」页也要进使用统计的页面清单**，后端、手机、网页三份一样，后端的测试拿两端的路由逐项对照。做这一页时故意没加（想着停在那里时还没登录上，本来就不记），开 PR 后被自动检查拦下来才补。停在那里确实什么都不记，但连上以后打开的第一页会写明是从那里来的，清单里没有就少了这一项。

## 这份计划验证过什么

代码先在仓库外的副本里按任务顺序跑过，再放进仓库。数量都是实际输出：手机整套 1754 条通过（开工前 1504 条），网页 1187 条通过，类型检查和规范检查没有新的提示。

**九处都先用小测试复现过再改。** 做的过程里又重现了几处以前不知道的：安卓日历权限只要了「写」，同步一直失败；存设置以后断网，别的时间变回默认值；iPhone 上点了输入框键盘就收不起来。

**故意改坏 177 处，每一处都会被测试抓到。** 比如：晚到的旧记录盖掉新的、切回来弹日历权限、没回好也把原因收起来、过了夜还停在昨天、没网当成退出、返回掉回「选用途」、勾一下就把写系统日历挡掉、人还在后台就写「没网」。漏过的都补了测试。

**随机打乱先后跑过 9950 轮**：日历 3700 轮（勾、删、取、同步互相穿插、随机失败，过零点，别的设备同时改），办完以后列表、圆点、系统日历和提醒都和服务端一致；聊天 6250 轮（说话、断开、切走切回、翻更早、清空、在电脑上插话），没有停不下来的「正在思考」，没有重复的消息，原因写在说的那一句下面（那一句已经不在列表里的除外，见 `design.md` 的已知情况）。

**手机和网页同一套规则的两处，用随机数据比过**：合并聊天记录 6000 组，问候 3000 天里打开 36000 次，两边一模一样。

**iPhone 模拟器连本机真实的后端走过一遍，全过**，逐项记录在 `tasks.md` 的 5.2。**安卓 14 模拟器上**：只给「写」时同步报 `Permission Denial: reading … CalendarProvider2`，换成新代码「读」自动补上，同步两次系统日历里只有一份；没给权限时切回来的那次同步直接返回，不弹框。

**还没验证的：** 真的 iPhone 和安卓手机上的样子，放在 5.3（主人验收）。

---

### Task 1：重取记录时合并，问候和卡片留在原处（tasks.md 1.1）

已经做完，代码以仓库为准，这里不再重复：`573c3fbb`（第一版）、`d577645a`、`bba7fcff`（检查以后改的），在 `frontend/lib/providers/chat_merge.dart`、`chat_provider.dart`、`frontend/lib/models/chat_message.dart`、`web/src/chat/merge.ts`、`store.tsx`。为什么这样做见 `design.md` 的 D5。

- 产出：`mergeLatest(prev, page, {initial}) → ({messages, reset})`、`chatPageSize`（20）；`ChatMessage.local({role, at, content, inputType, greeting, dailyCard})`、`ChatMessage.asked(question)`、`isLocal`、`isAsked`；`ChatNotifier.loadHistory({refresh})`、`addProactiveGreeting`、`addPluginDailyCards`、`resets`（清空过几次测试数据）。
- `chatProvider` 按登录的是谁重建；`account_reset.dart` 用 `ref.container` 去读、去作废依赖 `authProvider` 的几个，直接用 `ref` 会报循环依赖。

### Task 2：没得到回答时写明原因（tasks.md 1.2）

已经做完：`bac5eeff`（第一版）、`d577645a`（检查以后改的），在 `chat_provider.dart`、`frontend/lib/pages/chat/widgets/chat_message_list.dart`。见 `design.md` 的 D1。

- 产出：`ChatState.error`（最近那句为什么没得到回答，写给人看的）、`errorCode`（`insufficient_credits` 时 `error` 是空的）；`loadError`、`isRetrying`（最新的记录没取到、正在重试）、`olderError`（更早的没取到）；`ChatNotifier.retryHistory()`。

### Task 3：没发出去的字留着（tasks.md 1.3）

已经做完：`301e7160`（第一版）、`82fcf355`、`e32352e0`（检查和走查以后改的），在 `frontend/lib/providers/chat_draft_provider.dart`、`frontend/lib/pages/chat/widgets/chat_composer.dart`、`inline_chat.dart`。见 `design.md` 的 D4。

- 产出：`chatDraftProvider`（`ChatDraft { String text; final VoiceDraft voice }`）；`ChatComposer.keepsDraft`、`InlineChat.keepsDraft`，聊天页和日历页传 `true`。整条输入条是一个 `TextFieldTapRegion`，点外面收起键盘。

### Task 4：点数用完马上显示（tasks.md 1.4）

已经做完：`ba549fc9`，在 `chat_provider.dart`、`frontend/lib/providers/billing_provider.dart`、`chat_composer.dart`。见 `design.md` 的 D8。

- 产出：`ChatNotifier.onReplyEnded({required bool outOfCredits})`；`BillingNotifier.markEmpty()`；`outOfCreditsOf(ref)`。

### Task 5：日历分清在取、没取到、真的没有（tasks.md 2.1）

已经做完：`c2b6c88c`（第一版）、`7514fb08`（检查以后改的），在 `frontend/lib/providers/calendar_provider.dart`、`frontend/lib/pages/calendar/calendar_page.dart`。见 `design.md` 的 D2。

- 产出：`CalendarState.selectedDateLoaded`、`error`（选中那天为什么没取到）；`CalendarNotifier.init({marksMonth})`、`retry({marksMonth})`、`loadDateTasks(date, {quiet})`、`refreshSelectedDay({marksMonth})`、`syncFromChat()`、`syncTodayIfNeeded()`。
- 取回来的原样在 `_days`、`_marks`，勾选和删除在 `_edits`，`_show()` 合起来给页面看；晚到的不用（`_outdated`），写系统日历（`sync`）和排提醒（`reminders`）各记各的先后。

### Task 6：日期和时间跟着语言写，晚上不再说「早上好」（tasks.md 2.2，手机和网页）

已经做完：`23afef8d`（第一版）、`7514fb08`、`d577645a`（检查以后改的），在 `calendar_page.dart`、`task_detail_page.dart`、`frontend/lib/l10n/date_text.dart`、`frontend/lib/pages/chat/greetings.dart`、`web/src/chat/greeting.ts`。见 `design.md` 的 D9。

- 产出：`clockText(time)`、`clockRangeText(start, end)`；`Greeting`、`dueGreeting(now, {morning, night, said}) → ({Greeting kind, List<String> keys})?`；网页 `pickGreeting` 参数不变。

### Task 7：没连上网时打开 App（tasks.md 3.1）

已经做完：`f4547c58`（第一版）、`e32352e0`、`bba7fcff`（检查以后改的），在 `frontend/lib/pages/login/offline_page.dart`、`providers/auth_provider.dart`、`services/api_service.dart`、`services/api_error.dart`、`main.dart`；使用统计的三份页面清单是开 PR 以后补的。见 `design.md` 的 D3。

- 产出：`AuthState.offline`（登录还在、没连上的原因）；`ApiService.stillSignedIn(error)`；`failureReasonOf(error)`（登录服务自己出错的不说成没网，看请求上的 `renewalAnswered`）；`main.dart` 的 `restoreSignIn(container)`，启动的那几秒里离开过又回来的，记在 `reconnectOnOpenProvider`，这一页一出来就自己连；路由 `/offline`、`OfflinePage`，按钮的键是 `offline-retry`。

### Task 8：设置没存上时说明原因（tasks.md 3.2）

已经做完：`32f42ff2`（第一版）、`e32352e0`（检查以后改的），在 `frontend/lib/providers/auth_provider.dart`、`voice_reply_provider.dart`、`frontend/lib/pages/settings/settings_page.dart`。见 `design.md` 的 D7。

- 产出：`AuthNotifier.updateSettings(settings)` 只有没存上才抛错；存过设置以后，更早发出的 `refreshProfile` 晚到就不用。

### Task 9：「更多设置」里换掉又换回来（tasks.md 3.3）

已经做完：`e62bb62a`，只改 `BuilderController.back()`，和网页 `web/src/builder/state.ts` 的 `back` 一样。

### Task 10：从后台切回来就是最新的（tasks.md 4.1）

已经做完：`5636dc48`（第一版）、`7514fb08`、`d577645a`、`e32352e0`、`bba7fcff`（检查以后改的），在 `frontend/lib/main.dart`、`providers/app_return_provider.dart`、`chat_provider.dart`、`calendar_provider.dart`、`services/calendar_service.dart`、`calendar_permission.dart`、`MainActivity.kt`、`AppDelegate.swift`。见 `design.md` 的 D6、D11。

- 产出：`appReturnsProvider`（切回来一次加一）；`ChatNotifier.goingAway()`、`cameBack()`、`refresh()`、`refreshed`（聊天页等它取完再问候）、`ChatState.lastAnswered`；`CalendarNotifier.comeBack()`、`syncToday({ask})`；`CalendarService.syncTasks(tasks, {ask})`（`ask` 传给原生代码，`false` 时没给权限就直接返回，不弹）；`refreshProfile()` 返回取到没有。

### Task 11：文档（tasks.md 5.1）

已经做完：`b51ecd03`、`e32352e0`，改了 `openspec/design.md`、`openspec/config.yaml`、`docs/architecture.md`。

### 最后审查以后改的

整个分支审完，没有严重的，四处重要的和几处小的合成一批改了：`b4d02be8`。

- **有没有得到回答，按说的那一句看**（手机、网页）：`ChatState.lastSaid`、`lastAnswered`、`lastReceived`，网页是 `store.tsx` 的 `said`、`failure`；`mergeLatest` 把「哪条换成了哪条」交出来，编号跟着换。见 `design.md` 的 D1。
- **提问页**：切走时断的、真的没回好，重新问那一句，再回仍带着是哪个插件。
- **网页的问候**：`dueGreeting` 只说该说哪句和要记的键，说成了再记。
- **规格**：补一份 `notification/plugin-reminder`，没网时点开插件提醒停在「连不上」页。
- 小的：切走时断的、补看到回答以后同步系统日历不弹权限请求；「长按可以复制」不再弹错时候；刚打开 App 时系统说的「到前台了」不当成离开过又回来；删掉的插件马上从列表里拿掉。

### Task 12：模拟器连真实后端走一遍（tasks.md 5.2，主会话做）

已经做完，逐项记录在 `tasks.md` 的 5.2。
